package main

import (
	"context"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"time"
)

// chat_media.go — B68.75: Talyvor Chat's media store for the phone (talyvor-mobile B68.30), through to Lens's routes of
// the same shape (Lens B68.24, cmd/lens/chat_media_handler.go):
//
//	POST /api/chat/media?device_id=             the ciphertext as an application/octet-stream body, up to 100 MB;
//	                                            Lens answers 201 {"id", "token", "bytes"}
//	GET  /api/chat/media/{mediaID}?device_id=   with the media's token in the Chat-Media-Token header: the ciphertext
//
// For the person signed in with their own session only (requireChatPerson, as B68.71's routes). The bytes stream
// through both ways, never held whole here, and Lens's answer comes back as it is — its status, its body and its
// Retry-After — so past 100 MB is the phone's 413 and a wrong token its 404. Nothing here logs a body, a token or an
// id: the media is a person's photos and voice notes, sealed, and the token opens it.

// chatMediaBodyMax is Lens's own cap (economy.ChatMediaMaxBytes).
const chatMediaBodyMax = 100 << 20

// chatMediaMaxDuration bounds one upload or fetch, as Lens's chatMediaMaxDuration does: 100 MB over a phone's network
// outlives the server's 15 s read and 30 s write bounds and the shared client's 10 s.
const chatMediaMaxDuration = 10 * time.Minute

// chatMediaContext lifts the connection's deadlines for one upload or fetch and answers a context ending with them.
func chatMediaContext(w http.ResponseWriter, r *http.Request) (context.Context, context.CancelFunc) {
	deadline := time.Now().Add(chatMediaMaxDuration)
	rc := http.NewResponseController(w)
	_ = rc.SetReadDeadline(deadline)
	_ = rc.SetWriteDeadline(deadline)
	return context.WithDeadline(r.Context(), deadline)
}

// chatMediaBody is the phone's body capped at Lens's 100 MB, remembering whether it ran past it on the way up.
type chatMediaBody struct {
	r      io.Reader
	tooBig bool
}

func (b *chatMediaBody) Read(p []byte) (int, error) {
	n, err := b.r.Read(p)
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		b.tooBig = true
	}
	return n, err
}

// handleChatMediaUpload streams the ciphertext to Lens's POST /v1/chat/media with only device_id.
func (a *app) handleChatMediaUpload(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.ContentLength > chatMediaBodyMax {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "that is more than Talyvor Chat takes in one go"})
		return
	}
	ctx, cancel := chatMediaContext(w, r)
	defer cancel()
	body := &chatMediaBody{r: http.MaxBytesReader(w, r.Body, chatMediaBodyMax)}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.cfg.lensBaseURL+chatMediaPath("/v1/chat/media", r), body)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream request"})
		return
	}
	req.ContentLength = r.ContentLength                // Lens reads the declared length; unknown goes up chunked
	req.Header.Set("Authorization", "Bearer "+t.token) // the session's own token, server-side only
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/octet-stream")
	chatDeviceToken(req, r)
	// The stream client: no whole-exchange bound, so 100 MB is not cut off at the shared client's 10 seconds.
	resp, err := a.streamClient.Do(req)
	if body.tooBig {
		if err == nil {
			_ = resp.Body.Close()
		}
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "that is more than Talyvor Chat takes in one go"})
		return
	}
	a.chatMediaAnswer(w, http.MethodPost, resp, err, "application/json")
}

// handleChatMediaFetch streams Lens's GET /v1/chat/media/{mediaID} back, the phone's Chat-Media-Token passed through.
func (a *app) handleChatMediaFetch(w http.ResponseWriter, r *http.Request, t tenant) {
	path, ok := chatLensPath(w, r, "/v1/chat/media/{mediaID}")
	if !ok {
		return
	}
	ctx, cancel := chatMediaContext(w, r)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.cfg.lensBaseURL+chatMediaPath(path, r), nil)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream request"})
		return
	}
	req.Header.Set("Authorization", "Bearer "+t.token) // the session's own token, server-side only
	req.Header.Set("Accept", "application/octet-stream, application/json")
	if token := r.Header.Get("Chat-Media-Token"); token != "" {
		req.Header.Set("Chat-Media-Token", token)
	}
	chatDeviceToken(req, r)
	resp, err := a.streamClient.Do(req)
	a.chatMediaAnswer(w, http.MethodGet, resp, err, "application/octet-stream")
}

// chatMediaPath is Lens's path with the one query key its media routes read.
func chatMediaPath(path string, r *http.Request) string {
	if v := r.URL.Query().Get("device_id"); v != "" {
		path += "?" + url.Values{"device_id": {v}}.Encode()
	}
	return path
}

// chatMediaAnswer answers what Lens answered: a 2xx or 4xx with its status, body and Retry-After as they are — a 200's
// body as ok, the ciphertext, with its length; anything else as Lens's JSON — and a 502 for the rest. Only the method
// is logged.
func (a *app) chatMediaAnswer(w http.ResponseWriter, method string, resp *http.Response, err error, ok string) {
	if err != nil {
		log.Printf("bff: chat media %s: lens unreachable", method)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream unreachable"})
		return
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode < 200 || resp.StatusCode >= 500 {
		log.Printf("bff: chat media %s: lens answered %d", method, resp.StatusCode)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
		return
	}
	ct := "application/json"
	if resp.StatusCode == http.StatusOK {
		ct = ok
		if n := resp.Header.Get("Content-Length"); n != "" && ok == "application/octet-stream" {
			w.Header().Set("Content-Length", n)
		}
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "no-store") // an upload's answer carries the media's token
	if ra := resp.Header.Get("Retry-After"); ra != "" {
		w.Header().Set("Retry-After", ra)
	}
	w.WriteHeader(resp.StatusCode)
	// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- Lens's ciphertext as application/octet-stream or its JSON as application/json, and every response carries nosniff (setSecurityHeaders)
	_, _ = io.Copy(w, io.LimitReader(resp.Body, chatMediaBodyMax+(1<<20)))
}
