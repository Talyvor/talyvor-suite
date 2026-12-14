package main

import (
	"bytes"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"slices"
	"strings"
)

// chat_devices.go — B68.71: Talyvor Chat's devices and delivery for the phone (talyvor-mobile B68.28), through to Lens's
// routes of the same shape (Lens B68.21, cmd/lens/chat_devices_handler.go, and B68.22, chat_delivery_handler.go):
//
//	POST /api/chat/devices/challenge                       the challenge adding a device is signed over
//	POST /api/chat/devices                                 add a device, signed by a passkey or one of the person's devices
//	GET  /api/chat/devices                                 the person's devices, revoked ones included
//	POST /api/chat/devices/{id}/revoke                     revoked at once
//	POST /api/chat/devices/{id}/key-packages               MLS key packages for that device, up to 2 MB
//	GET  /api/chat/people/{userID}/devices                 someone's live devices
//	POST /api/chat/people/{userID}/key-packages/claim      the same with one key package per device
//	POST /api/chat/groups                                  a group a device made
//	POST /api/chat/groups/{groupID}/messages               an MLS message (a Commit with its Welcome), up to 512 KB
//	GET  /api/chat/groups/{groupID}/messages?device_id=&after=&limit=
//	GET  /api/chat/devices/{id}/welcomes?after=
//	POST /api/chat/devices/{id}/session/challenge          B50.75: the challenge that device signs to open a session
//	POST /api/chat/devices/{id}/session                    {"challenge","signature"} → {"token","expires_at"}
//
// Since Lens B50.73 a call naming a device carries that device's session token in Chat-Device-Token: it goes up as the
// device sent it, on these routes, the backup and the media store (chatDeviceToken), and is never kept or logged here.
//
// For the person signed in with their own session only, as Lens's chatPerson admits: an API key, an OAuth token, a role
// session or a sign-up session not yet an account answers 403 here and never reaches Lens. The body goes up byte for
// byte and Lens's answer comes back as it is — its status, its body and its Retry-After — so a Commit Lens refuses for
// a late epoch is the phone's 409. Lens decides everything else. Nothing here logs a body or an id: the bodies carry
// keys and ciphertext, and the ids say who writes to whom.

// Each route's body cap, Lens's own (its MaxBytesReader on the same route).
const (
	chatSmallBodyMax       = 4 << 10
	chatDeviceBodyMax      = 16 << 10
	chatKeyPackagesBodyMax = 2 << 20
	chatMessageBodyMax     = 512 << 10
)

// chatAnswerMax bounds what is copied back: a page is at most 200 messages of 64 KiB or 200 Welcomes of 256 KiB,
// base64url, in JSON.
const chatAnswerMax = 96 << 20

// chatDeviceTokenHeader carries a chat device's session token (Lens B50.73, economy.ChatDeviceTokenHeader).
const chatDeviceTokenHeader = "Chat-Device-Token" //nolint:gosec // G101: a header's name, not a credential

// chatDeviceToken passes the device's session token the caller sent, if any, on to Lens's request up.
func chatDeviceToken(up, from *http.Request) {
	if token := from.Header.Get(chatDeviceTokenHeader); token != "" {
		up.Header.Set(chatDeviceTokenHeader, token)
	}
}

// chatNotOwnSession is Lens's own sentence for the same refusal.
const chatNotOwnSession = "chat devices are the person's own: sign in to add, list or revoke them"

// requireChatPerson admits the person signed in with their own session to a route serving methods, then gates the
// workspace as requireTenant does. A method the route does not serve is its 405 whoever asks.
func (a *app) requireChatPerson(next func(http.ResponseWriter, *http.Request, tenant), methods ...string) http.HandlerFunc {
	gated := a.requireTenant(next)
	return func(w http.ResponseWriter, r *http.Request) {
		if !slices.Contains(methods, r.Method) {
			methodNotAllowed(w, strings.Join(methods, ", "))
			return
		}
		if a.chatNotPerson(r) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": chatNotOwnSession})
			return
		}
		gated(w, r)
	}
}

// chatNotPerson is true for a credential that is not the person's own session: any Authorization that does not name a
// session (an API key, an assistant's token), a role session in someone else's account, or a sign-up session.
func (a *app) chatNotPerson(r *http.Request) bool {
	if r.Header.Get("Authorization") != "" {
		if a.auth == nil {
			return true
		}
		if _, _, ok := a.auth.bearerSession(r); !ok {
			return true
		}
	}
	if a.auth != nil {
		if s, ok := a.auth.sessionFrom(r); ok && (s.role != "" || s.joining) {
			return true
		}
	}
	return false
}

// chatPost is a POST to Lens's route lens, its body read up to max and sent as it is.
func (a *app) chatPost(lens string, max int64) func(http.ResponseWriter, *http.Request, tenant) {
	return a.chatSend(http.MethodPost, lens, max)
}

// chatSend is method to Lens's route lens, its body read up to max and sent as it is.
func (a *app) chatSend(method, lens string, max int64) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		path, ok := chatLensPath(w, r, lens)
		if !ok {
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, max))
		if err != nil {
			var tooBig *http.MaxBytesError
			if errors.As(err, &tooBig) {
				writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "that is more than Talyvor Chat takes in one go"})
				return
			}
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "the body could not be read"})
			return
		}
		a.chatRelay(w, r, t, method, path, lens, body)
	}
}

// chatGet is a GET to Lens's route lens, with only the query keys that route reads.
func (a *app) chatGet(lens string, keys ...string) func(http.ResponseWriter, *http.Request, tenant) {
	return a.chatQuery(http.MethodGet, lens, keys...)
}

// chatDelete is a DELETE to Lens's route lens, with no body and only the query keys that route reads (B68.84).
func (a *app) chatDelete(lens string, keys ...string) func(http.ResponseWriter, *http.Request, tenant) {
	return a.chatQuery(http.MethodDelete, lens, keys...)
}

// chatQuery is method to Lens's route lens, with no body and only the query keys that route reads.
func (a *app) chatQuery(method, lens string, keys ...string) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		path, ok := chatLensPath(w, r, lens)
		if !ok {
			return
		}
		q := url.Values{}
		for _, k := range keys {
			if v := r.URL.Query().Get(k); v != "" {
				q.Set(k, v)
			}
		}
		if len(q) > 0 {
			path += "?" + q.Encode()
		}
		a.chatRelay(w, r, t, method, path, lens, nil)
	}
}

// chatGetOrPost is one path with both: a GET to Lens's route as chatGet, any other method the route serves as send.
func chatGetOrPost(get, post func(http.ResponseWriter, *http.Request, tenant)) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method == http.MethodGet {
			get(w, r, t)
			return
		}
		post(w, r, t)
	}
}

// chatLensPath fills the Lens route's path values from the request's, or answers 400.
func chatLensPath(w http.ResponseWriter, r *http.Request, lens string) (string, bool) {
	for _, name := range []string{"deviceID", "userID", "groupID", "personID", "mediaID", "callID", "inviteID", "requestID", "dropID", "agentID"} {
		pattern := "{" + name + "}"
		if !strings.Contains(lens, pattern) {
			continue
		}
		v, ok := pathID(w, name, r.PathValue(name))
		if !ok {
			return "", false
		}
		lens = strings.Replace(lens, pattern, url.PathEscape(v), 1)
	}
	return lens, true
}

// chatRelay sends body to Lens on the session's own token and answers what Lens answered: a 2xx or 4xx with its status,
// body and Retry-After as they are; a 502 for anything else. shown is the route's pattern, the only thing logged.
func (a *app) chatRelay(w http.ResponseWriter, r *http.Request, t tenant, method, path, shown string, body []byte) {
	a.chatRelayWith(w, r, t, method, path, shown, body, nil)
}

// chatRelayWith is chatRelay with headers of the caller's own that Lens reads (B68.56: the browser and its address).
func (a *app) chatRelayWith(w http.ResponseWriter, r *http.Request, t tenant, method, path, shown string, body []byte, extra http.Header) {
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(r.Context(), method, a.cfg.lensBaseURL+path, rd)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream request"})
		return
	}
	for k, v := range extra {
		req.Header[k] = v
	}
	req.Header.Set("Authorization", "Bearer "+t.token) // the session's own token, server-side only
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	chatDeviceToken(req, r)
	resp, err := a.client.Do(req)
	if err != nil {
		log.Printf("bff: chat %s %s: lens unreachable", method, shown)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream unreachable"})
		return
	}
	defer func() { _ = resp.Body.Close() }()
	passed := resp.StatusCode == http.StatusServiceUnavailable && chatPasses503(r) // B68.82: "Calls aren't on yet."
	if resp.StatusCode < 200 || (resp.StatusCode >= 500 && !passed) {
		log.Printf("bff: chat %s %s: lens answered %d", method, shown, resp.StatusCode)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if ra := resp.Header.Get("Retry-After"); ra != "" {
		w.Header().Set("Retry-After", ra)
	}
	w.WriteHeader(resp.StatusCode)
	// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- Lens's JSON sent as application/json, and every response carries nosniff (setSecurityHeaders)
	_, _ = io.Copy(w, io.LimitReader(resp.Body, chatAnswerMax))
}
