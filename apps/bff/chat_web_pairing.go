package main

import (
	"errors"
	"io"
	"net/http"
	"net/url"
)

// B68.56 — linking a browser as one of the person's chat devices (Lens B68.55, cmd/lens/chat_web_pairing_handler.go):
//
//	POST /api/chat/web-pairings                      the browser's fresh public keys → Lens's pairing, valid 2 minutes
//	GET  /api/chat/web-pairings/{pairingID}          the browser waiting on it, and the phone that scanned it
//	POST /api/chat/web-pairings/{pairingID}/approve  the phone's chat device's signature over the pairing and the key
//
// The person's own session only, as every chat device route (chat_devices.go). Starting a pairing also tells Lens the
// browser's User-Agent and the address Caddy saw, so the phone that scans it shows the computer and where it asked
// from (screen 9's Device and Where): Lens reads the address from X-Forwarded-For only from a private peer like this
// one. Only public keys travel; nothing here logs a body or an id.

// chatWebPairingPath is Lens's pairing route under it, with the request's {pairingID}; 400 for one that can't be an id.
func chatWebPairingPath(w http.ResponseWriter, r *http.Request, under string) (string, bool) {
	id, ok := pathID(w, "pairingID", r.PathValue("pairingID"))
	if !ok {
		return "", false
	}
	return "/v1/chat/web-pairings/" + url.PathEscape(id) + under, true
}

// chatWebPairingRead — GET /api/chat/web-pairings/{pairingID}: where the pairing is.
func (a *app) chatWebPairingRead(w http.ResponseWriter, r *http.Request, t tenant) {
	if path, ok := chatWebPairingPath(w, r, ""); ok {
		a.chatRelay(w, r, t, http.MethodGet, path, "/v1/chat/web-pairings/{pairingID}", nil)
	}
}

// chatWebPairingApprove — POST /api/chat/web-pairings/{pairingID}/approve: the phone's signed yes, byte for byte.
func (a *app) chatWebPairingApprove(w http.ResponseWriter, r *http.Request, t tenant) {
	path, ok := chatWebPairingPath(w, r, "/approve")
	if !ok {
		return
	}
	if body, ok := chatWebPairingBody(w, r, chatSmallBodyMax); ok {
		a.chatRelay(w, r, t, http.MethodPost, path, "/v1/chat/web-pairings/{pairingID}/approve", body)
	}
}

// chatWebPairingBody reads a body up to max, or answers 413 or 400.
func chatWebPairingBody(w http.ResponseWriter, r *http.Request, max int64) ([]byte, bool) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, max))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "that is more than Talyvor Chat takes in one go"})
			return nil, false
		}
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "the body could not be read"})
		return nil, false
	}
	return body, true
}

// chatWebPairingBodyMax is Lens's own cap on the route.
const chatWebPairingBodyMax = 8 << 10

func (a *app) chatWebPairing(w http.ResponseWriter, r *http.Request, t tenant) {
	body, ok := chatWebPairingBody(w, r, chatWebPairingBodyMax)
	if !ok {
		return
	}
	asked := http.Header{"X-Forwarded-For": {waitlistClientIP(r)}}
	if ua := r.UserAgent(); ua != "" {
		asked.Set("User-Agent", ua)
	}
	a.chatRelayWith(w, r, t, http.MethodPost, "/v1/chat/web-pairings", "/v1/chat/web-pairings", body, asked)
}
