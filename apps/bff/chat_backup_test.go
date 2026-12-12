package main

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"testing"
)

// B68.73 — each method reaches Lens's route of the same shape on the person's own token, the sealed bytes go up and come
// back byte for byte, and Chat-Backup-Version reaches the phone.
func TestChatBackupForwardsThePersonsSessionAndTheBytes(t *testing.T) {
	l := newChatLens(t)
	sealed := string([]byte{0, 1, 2, 0xff, '\n', 0x80}) + strings.Repeat("s", 20<<20)
	l.answer["PUT /v1/chat/backup"] = func(w http.ResponseWriter) {
		w.Header().Set("Chat-Backup-Version", "4")
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, `{"version":4}`)
	}
	l.answer["GET /v1/chat/backup"] = func(w http.ResponseWriter) {
		w.Header().Set("Chat-Backup-Version", "4")
		w.Header().Set("Content-Type", "application/octet-stream")
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, sealed)
	}
	l.answer["DELETE /v1/chat/backup"] = func(w http.ResponseWriter) {
		w.Header().Set("Chat-Backup-Version", "5")
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, `{"version":5}`)
	}
	a := chatApp(t, l)
	for _, c := range []struct{ method, path, body, lens, version, answer, contentType string }{
		{"PUT", "/api/chat/backup?device_id=dev_1&base_version=3&ws=other", sealed, "/v1/chat/backup?base_version=3&device_id=dev_1", "4", `{"version":4}`, "application/json"},
		{"GET", "/api/chat/backup?device_id=dev_1", ``, "/v1/chat/backup?device_id=dev_1", "4", sealed, "application/octet-stream"},
		{"DELETE", "/api/chat/backup?device_id=dev_1", ``, "/v1/chat/backup?device_id=dev_1", "5", `{"version":5}`, "application/json"},
	} {
		before := len(l.requests())
		rec := chatCall(a, "person-sid", c.method, c.path, c.body)
		if rec.Code != http.StatusOK || rec.Body.String() != c.answer {
			t.Errorf("%s %s = %d with a %d-byte answer, want Lens's 200 with its %d bytes", c.method, c.path, rec.Code, rec.Body.Len(), len(c.answer))
		}
		if got := rec.Header().Get("Chat-Backup-Version"); got != c.version {
			t.Errorf("%s Chat-Backup-Version = %q, want %q", c.method, got, c.version)
		}
		if got := rec.Header().Get("Content-Type"); got != c.contentType {
			t.Errorf("%s Content-Type = %q, want %q", c.method, got, c.contentType)
		}
		got := l.requests()
		if len(got) != before+1 {
			t.Errorf("%s reached Lens %d times, want once", c.method, len(got)-before)
			continue
		}
		if s := got[before]; s.method != c.method || s.uri != c.lens || s.auth != "Bearer jwt-for-ws-person" || s.body != c.body {
			t.Errorf("%s reached Lens as %s %s on %q with a %d-byte body, want %s %s on the person's token with the %d bytes sent",
				c.method, s.method, s.uri, s.auth, len(s.body), c.method, c.lens, len(c.body))
		}
	}
}

// B68.73 — an API key, a role session and a sign-up session get 403 here and never reach Lens.
func TestChatBackupRefusesAnythingButThePersonsOwnSession(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	for _, bearer := range []string{"tlv_live_an-api-key", "role-sid", "joining-sid"} {
		for _, method := range []string{"PUT", "GET", "DELETE"} {
			if rec := chatCall(a, bearer, method, "/api/chat/backup?device_id=dev_1&base_version=0", "sealed"); rec.Code != http.StatusForbidden {
				t.Errorf("%s on %s = %d %s, want 403", bearer, method, rec.Code, rec.Body.String())
			}
		}
	}
	if got := l.requests(); len(got) != 0 {
		t.Errorf("a refused credential reached Lens %d times", len(got))
	}
}

// B68.73 — Lens's 409, 404, 413 and 429 reach the phone as they are, with Chat-Backup-Version and Retry-After, and a
// body past 24 MB is 413 without reaching Lens.
func TestChatBackupLensRefusalsReachThePhoneAsTheyAre(t *testing.T) {
	l := newChatLens(t)
	l.answer["PUT /v1/chat/backup"] = func(w http.ResponseWriter) {
		w.Header().Set("Chat-Backup-Version", "7")
		w.WriteHeader(http.StatusConflict)
		_, _ = io.WriteString(w, `{"error":"economy: chat backup: another device wrote first"}`)
	}
	l.answer["GET /v1/chat/backup"] = func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusNotFound)
		_, _ = io.WriteString(w, `{"error":"no backup"}`)
	}
	l.answer["DELETE /v1/chat/backup"] = func(w http.ResponseWriter) {
		w.Header().Set("Retry-After", "30")
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = io.WriteString(w, `{"error":"slow down"}`)
	}
	a := chatApp(t, l)
	rec := chatCall(a, "person-sid", "PUT", "/api/chat/backup?device_id=dev_1&base_version=3", "sealed")
	if rec.Code != http.StatusConflict || rec.Header().Get("Chat-Backup-Version") != "7" || rec.Body.String() != `{"error":"economy: chat backup: another device wrote first"}` {
		t.Errorf("a stale write = %d version %q %s, want Lens's 409 with version 7", rec.Code, rec.Header().Get("Chat-Backup-Version"), rec.Body.String())
	}
	if rec = chatCall(a, "person-sid", "GET", "/api/chat/backup?device_id=dev_1", ""); rec.Code != http.StatusNotFound || rec.Body.String() != `{"error":"no backup"}` {
		t.Errorf("no backup = %d %s, want Lens's 404", rec.Code, rec.Body.String())
	}
	rec = chatCall(a, "person-sid", "DELETE", "/api/chat/backup?device_id=dev_1", "")
	if rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") != "30" {
		t.Errorf("past the rate limit = %d Retry-After %q, want Lens's 429 with Retry-After 30", rec.Code, rec.Header().Get("Retry-After"))
	}
	before := len(l.requests())
	if rec = chatCall(a, "person-sid", "PUT", "/api/chat/backup?device_id=dev_1&base_version=3", strings.Repeat("x", chatBackupBodyMax+1)); rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("a backup past 24 MB = %d, want 413", rec.Code)
	}
	if len(l.requests()) != before {
		t.Errorf("a backup past 24 MB reached Lens")
	}
	l.answer["PUT /v1/chat/backup"] = func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusRequestEntityTooLarge)
		_, _ = io.WriteString(w, `{"error":"too large"}`)
	}
	if rec = chatCall(a, "person-sid", "PUT", "/api/chat/backup?device_id=dev_1&base_version=3", "sealed"); rec.Code != http.StatusRequestEntityTooLarge || rec.Body.String() != `{"error":"too large"}` {
		t.Errorf("Lens's 413 = %d %s, want it as it is", rec.Code, rec.Body.String())
	}
	if rec = chatCall(a, "person-sid", "POST", "/api/chat/backup?device_id=dev_1", "sealed"); rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST = %d, want 405", rec.Code)
	}
}

// B68.73 — no sealed byte or device id reaches a log line, even when Lens fails or is down.
func TestChatBackupLogsNoBody(t *testing.T) {
	var logs bytes.Buffer
	log.SetOutput(&logs)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	l := newChatLens(t)
	l.answer["PUT /v1/chat/backup"] = func(w http.ResponseWriter) { w.WriteHeader(http.StatusInternalServerError) }
	a := chatApp(t, l)
	const marker = "sealed-bytes-from-the-body"
	if rec := chatCall(a, "person-sid", "PUT", "/api/chat/backup?device_id=dev_1&base_version=0", marker); rec.Code != http.StatusBadGateway {
		t.Errorf("Lens's 500 = %d, want 502", rec.Code)
	}
	l.srv.Close()
	chatCall(a, "person-sid", "PUT", "/api/chat/backup?device_id=dev_1&base_version=0", marker)
	if !strings.Contains(logs.String(), "bff: chat backup PUT") {
		t.Fatalf("logs = %q, want the two failures logged by their method", logs.String())
	}
	if strings.Contains(logs.String(), marker) || strings.Contains(logs.String(), "dev_1") {
		t.Errorf("a body or an id reached the log: %q", logs.String())
	}
}
