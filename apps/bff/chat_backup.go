package main

import (
	"bytes"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
)

// chat_backup.go — B68.73: Talyvor Chat's sealed backup for the phone (talyvor-mobile B68.29), through to Lens's route
// of the same shape (Lens B68.25, cmd/lens/chat_backup_handler.go):
//
//	PUT    /api/chat/backup?device_id=&base_version=   the sealed bytes as an application/octet-stream body, up to 24 MB
//	GET    /api/chat/backup?device_id=                 the sealed bytes
//	DELETE /api/chat/backup?device_id=                 removes them
//
// For the person signed in with their own session only (requireChatPerson, as B68.71's routes). The body goes up byte
// for byte and Lens's answer comes back as it is — its status, its body, Chat-Backup-Version and Retry-After — so a
// write another device beat is the phone's 409, and none yet its 404. Nothing here logs a body or an id: the backup is
// the person's keys and history, sealed.

// chatBackupBodyMax is Lens's own cap (economy.ChatBackupMaxBytes).
const chatBackupBodyMax = 24 << 20

// handleChatBackup forwards PUT, GET and DELETE to Lens's /v1/chat/backup with only the query keys Lens reads.
func (a *app) handleChatBackup(w http.ResponseWriter, r *http.Request, t tenant) {
	keys := []string{"device_id"}
	var body []byte
	if r.Method == http.MethodPut {
		keys = append(keys, "base_version")
		if r.ContentLength > chatBackupBodyMax {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "that backup is more than Talyvor Chat keeps"})
			return
		}
		var err error
		body, err = io.ReadAll(http.MaxBytesReader(w, r.Body, chatBackupBodyMax))
		if err != nil {
			var tooBig *http.MaxBytesError
			if errors.As(err, &tooBig) {
				writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "that backup is more than Talyvor Chat keeps"})
				return
			}
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "the body could not be read"})
			return
		}
	}
	q := url.Values{}
	for _, k := range keys {
		if v := r.URL.Query().Get(k); v != "" {
			q.Set(k, v)
		}
	}
	path := "/v1/chat/backup"
	if len(q) > 0 {
		path += "?" + q.Encode()
	}

	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(r.Context(), r.Method, a.cfg.lensBaseURL+path, rd)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream request"})
		return
	}
	req.Header.Set("Authorization", "Bearer "+t.token) // the session's own token, server-side only
	req.Header.Set("Accept", "application/octet-stream, application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/octet-stream")
	}
	chatDeviceToken(req, r)
	resp, err := a.client.Do(req)
	if err != nil {
		log.Printf("bff: chat backup %s: lens unreachable", r.Method)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream unreachable"})
		return
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode < 200 || resp.StatusCode >= 500 {
		log.Printf("bff: chat backup %s: lens answered %d", r.Method, resp.StatusCode)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
		return
	}
	// The sealed bytes are Lens's octet-stream; every other answer is its JSON.
	ct := "application/json"
	if r.Method == http.MethodGet && resp.StatusCode == http.StatusOK {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "no-store")
	for _, h := range []string{"Chat-Backup-Version", "Retry-After"} {
		if v := resp.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- Lens's sealed bytes as application/octet-stream or its JSON as application/json, and every response carries nosniff (setSecurityHeaders)
	_, _ = io.Copy(w, io.LimitReader(resp.Body, chatBackupBodyMax+(1<<20)))
}
