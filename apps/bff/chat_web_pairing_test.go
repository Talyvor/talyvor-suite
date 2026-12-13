package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// B68.56 — the pairing routes reach Lens's of the same shape on the person's own token, the body byte for byte; the
// start carries the browser's User-Agent and the address Caddy saw, so the phone shows the computer and where.
func TestChatWebPairingForwardsThePersonsSessionTheBrowserAndItsAddress(t *testing.T) {
	l := newChatLens(t)
	l.answer["POST /v1/chat/web-pairings"] = func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"pairing_id":"wp_1",  "status":"waiting"}`)
	}
	a := chatApp(t, l)

	body := `{"ciphersuite":1,"signature_key":"c2s","credential":"Y3I"}`
	req := httptest.NewRequest("POST", "/api/chat/web-pairings", strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer person-sid")
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15")
	req.Header.Set("X-Forwarded-For", "198.51.100.1, 203.0.113.9")
	rec := httptest.NewRecorder()
	a.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated || rec.Body.String() != `{"pairing_id":"wp_1",  "status":"waiting"}` {
		t.Fatalf("start = %d %q, want Lens's 201 as it is", rec.Code, rec.Body.String())
	}
	got := l.requests()
	if s := got[len(got)-1]; s.uri != "/v1/chat/web-pairings" || s.auth != "Bearer jwt-for-ws-person" || s.body != body {
		t.Fatalf("start reached Lens as %s %s on %q with %q, want the body on the person's token", s.method, s.uri, s.auth, s.body)
	}
	if h := l.headers[len(l.headers)-1]; !strings.Contains(h.Get("User-Agent"), "Macintosh") || h.Get("X-Forwarded-For") != "203.0.113.9" {
		t.Fatalf("Lens saw User-Agent %q and X-Forwarded-For %q, want the browser's and Caddy's entry alone", h.Get("User-Agent"), h.Get("X-Forwarded-For"))
	}

	for _, c := range []struct{ method, path, body, lens string }{
		{"GET", "/api/chat/web-pairings/wp_1", ``, "/v1/chat/web-pairings/wp_1"},
		{"POST", "/api/chat/web-pairings/wp_1/approve", `{"device_id":"dev_1","signature":"c2ln"}`, "/v1/chat/web-pairings/wp_1/approve"},
	} {
		rec := chatCall(a, "person-sid", c.method, c.path, c.body)
		got := l.requests()
		if s := got[len(got)-1]; rec.Code != http.StatusCreated || s.method != c.method || s.uri != c.lens || s.auth != "Bearer jwt-for-ws-person" || s.body != c.body {
			t.Errorf("%s %s = %d, reached Lens as %s %s on %q, want %s %s on the person's token", c.method, c.path, rec.Code, s.method, s.uri, s.auth, c.method, c.lens)
		}
	}
}

// B68.56 — a role session gets 403 here and never reaches Lens; an expired or used pairing's 410 reaches the browser.
func TestChatWebPairingRefusesOtherSessionsAndPassesLensRefusals(t *testing.T) {
	l := newChatLens(t)
	l.answer["GET /v1/chat/web-pairings/wp_old"] = func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusGone)
		_, _ = io.WriteString(w, `{"error":"that pairing is used or expired"}`)
	}
	a := chatApp(t, l)
	if rec := chatCall(a, "role-sid", "POST", "/api/chat/web-pairings", `{}`); rec.Code != http.StatusForbidden || len(l.requests()) != 0 {
		t.Fatalf("a role session = %d and reached Lens %d times, want 403 and never", rec.Code, len(l.requests()))
	}
	if rec := chatCall(a, "person-sid", "GET", "/api/chat/web-pairings/wp_old", ``); rec.Code != http.StatusGone {
		t.Fatalf("a used pairing = %d, want Lens's 410", rec.Code)
	}
}
