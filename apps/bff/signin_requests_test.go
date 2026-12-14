package main

import (
	"io"
	"net/http"
	"testing"
)

// B68.98 — the phone's sign-in asks (Lens B68.58) reach Lens's routes of the same shape on the person's own token, the
// body byte for byte, and Lens's answer comes back as it is.
func TestSignInRequestsForwardThePersonsSessionAndTheBodyByteForByte(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	for _, c := range []struct{ method, path, body, lens string }{
		{"GET", "/api/signin/requests/sr_1", ``, "/v1/signin/requests/sr_1"},
		{"POST", "/api/signin/requests/sr_1/approve", `{"device_id":"dev_1","signature":"c2ln"}`, "/v1/signin/requests/sr_1/approve"},
		{"POST", "/api/signin/requests/sr_1/refuse", ``, "/v1/signin/requests/sr_1/refuse"},
	} {
		rec := chatCall(a, "person-sid", c.method, c.path, c.body)
		got := l.requests()
		if len(got) == 0 {
			t.Fatalf("%s %s = %d and never reached Lens", c.method, c.path, rec.Code)
		}
		s := got[len(got)-1]
		if rec.Code != http.StatusCreated || rec.Body.String() != `{"lens":"`+c.method+" "+c.lens+`", "spacing kept":  true}` {
			t.Errorf("%s %s = %d %q, want Lens's answer as it is", c.method, c.path, rec.Code, rec.Body.String())
		}
		if s.method != c.method || s.uri != c.lens || s.auth != "Bearer jwt-for-ws-person" || s.body != c.body {
			t.Errorf("%s %s reached Lens as %s %s on %q with %q, want %s %s on the person's token with the body as it is",
				c.method, c.path, s.method, s.uri, s.auth, s.body, c.method, c.lens)
		}
	}
}

// B68.98 — another person's request is Lens's 404, passed to the phone; a role session gets 403 and never reaches Lens.
func TestSignInRequestsPassLensRefusalsAndRefuseOtherSessions(t *testing.T) {
	l := newChatLens(t)
	l.answer["POST /v1/signin/requests/sr_theirs/approve"] = func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusNotFound)
		_, _ = io.WriteString(w, `{"error":"economy: sign-in request not found"}`)
	}
	a := chatApp(t, l)
	if rec := chatCall(a, "role-sid", "GET", "/api/signin/requests/sr_1", ``); rec.Code != http.StatusForbidden || len(l.requests()) != 0 {
		t.Fatalf("a role session = %d and reached Lens %d times, want 403 and never", rec.Code, len(l.requests()))
	}
	rec := chatCall(a, "person-sid", "POST", "/api/signin/requests/sr_theirs/approve", `{"device_id":"dev_1","signature":"c2ln"}`)
	if rec.Code != http.StatusNotFound || rec.Body.String() != `{"error":"economy: sign-in request not found"}` || len(l.requests()) != 1 {
		t.Fatalf("another person's request = %d %q after %d Lens calls, want Lens's 404 as it is after one", rec.Code, rec.Body.String(), len(l.requests()))
	}
}
