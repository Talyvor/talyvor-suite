package main

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

// B68.82 — Talyvor Chat's calls and a chat device's call and push tokens reach Lens's routes of the same shape on the
// person's own token and the device's own session, the body byte for byte, and Lens's answer comes back as it is.
func TestChatCallsForwardThePersonsSessionAndTheBodyByteForByte(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	const token = "cdst_the-devices-own"
	for _, c := range []struct{ method, path, body, lens string }{
		{"GET", "/api/chat/calls", ``, "/v1/chat/calls"},
		{"POST", "/api/chat/calls", `{"device_id":"dev_1",  "group_id":"Z3I-_x"}`, "/v1/chat/calls"},
		{"POST", "/api/chat/calls/call_1/join", `{"device_id":"dev_1"}`, "/v1/chat/calls/call_1/join"},
		{"POST", "/api/chat/calls/call_1/end", `{"device_id":"dev_1"}`, "/v1/chat/calls/call_1/end"},
		{"GET", "/api/chat/groups/Z3I-_x/calls?device_id=dev_1&ws=other", ``, "/v1/chat/groups/Z3I-_x/calls?device_id=dev_1"},
		{"PUT", "/api/chat/devices/dev_1/voip", `{"token":"a-voip-token"}`, "/v1/chat/devices/dev_1/voip"},
		{"PUT", "/api/chat/devices/dev_1/push", `{"platform":"android","token":"a-push-token","off":false}`, "/v1/chat/devices/dev_1/push"},
		{"PUT", "/api/chat/devices/dev_1/muted", `{"groups":["` + strings.Repeat("Z3I", 40<<10) + `"]}`, "/v1/chat/devices/dev_1/muted"},
	} {
		before := len(l.requests())
		req := httptest.NewRequest(c.method, c.path, strings.NewReader(c.body))
		req.Header.Set("Authorization", "Bearer person-sid")
		req.Header.Set("Chat-Device-Token", token)
		rec := httptest.NewRecorder()
		a.ServeHTTP(rec, req)
		path, _, _ := strings.Cut(c.lens, "?")
		if want := `{"lens":"` + c.method + " " + path + `", "spacing kept":  true}`; rec.Code != http.StatusCreated || rec.Body.String() != want {
			t.Errorf("%s %s = %d %q, want Lens's 201 %q as it is", c.method, c.path, rec.Code, rec.Body.String(), want)
			continue
		}
		got := l.requests()
		if len(got) != before+1 {
			t.Errorf("%s %s reached Lens %d times, want once", c.method, c.path, len(got)-before)
			continue
		}
		if s := got[before]; s.method != c.method || s.uri != c.lens || s.auth != "Bearer jwt-for-ws-person" || s.body != c.body || s.deviceToken != token {
			t.Errorf("%s %s reached Lens as %s %s on %q with a %d-byte body and device token %q, want %s %s on the person's token with the %d bytes sent and the device's token",
				c.method, c.path, s.method, s.uri, s.auth, len(s.body), s.deviceToken, c.method, c.lens, len(c.body))
		}
	}
}

// B68.82 — an API key, a role session and a sign-up session get 403 here and never reach Lens.
func TestChatCallsRefuseAnythingButThePersonsOwnSession(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	for _, bearer := range []string{"tlv_live_an-api-key", "role-sid", "joining-sid"} {
		for _, c := range []struct{ method, path string }{
			{"GET", "/api/chat/calls"}, {"POST", "/api/chat/calls"}, {"POST", "/api/chat/calls/call_1/join"},
			{"POST", "/api/chat/calls/call_1/end"}, {"GET", "/api/chat/groups/Z3I/calls?device_id=dev_1"},
			{"PUT", "/api/chat/devices/dev_1/voip"}, {"PUT", "/api/chat/devices/dev_1/push"}, {"PUT", "/api/chat/devices/dev_1/muted"},
		} {
			if rec := chatCall(a, bearer, c.method, c.path, `{}`); rec.Code != http.StatusForbidden {
				t.Errorf("%s on %s %s = %d %s, want 403", bearer, c.method, c.path, rec.Code, rec.Body.String())
			}
		}
	}
	if n := len(l.requests()); n != 0 {
		t.Errorf("a refused credential reached Lens %d times", n)
	}
}

// B68.82 — Lens's 403, 404, 410 and 503 "Calls aren't on yet." reach the phone as they are, each in Lens's own body.
func TestChatCallsLensRefusalsReachThePhoneAsTheyAre(t *testing.T) {
	l := newChatLens(t)
	answers := map[string]struct {
		code int
		body string
	}{
		"POST /v1/chat/calls":                {http.StatusServiceUnavailable, `{"error":"Calls aren't on yet."}`},
		"POST /v1/chat/calls/call_1/join":    {http.StatusGone, `{"error":"economy: chat call: that call is over"}`},
		"POST /v1/chat/calls/call_1/end":     {http.StatusForbidden, `{"error":"economy: chat call: refused"}`},
		"PUT /v1/chat/devices/dev_9/voip":    {http.StatusNotFound, `{"error":"not found"}`},
		"PUT /v1/chat/devices/dev_9/push":    {http.StatusNotFound, `{"error":"not found"}`},
		"GET /v1/chat/groups/Z3I/calls":      {http.StatusForbidden, `{"error":"economy: chat call: refused"}`},
		"POST /v1/chat/calls/call_2/join":    {http.StatusServiceUnavailable, `{"error":"Calls aren't on yet."}`},
		"PUT /v1/chat/devices/dev_9/muted":   {http.StatusNotFound, `{"error":"not found"}`},
		"POST /v1/chat/devices/dev_9/revoke": {http.StatusServiceUnavailable, `{"error":"down"}`},
	}
	for route, ans := range answers {
		l.answer[route] = func(w http.ResponseWriter) {
			w.WriteHeader(ans.code)
			_, _ = io.WriteString(w, ans.body)
		}
	}
	a := chatApp(t, l)
	for _, c := range []struct{ method, path, lens string }{
		{"POST", "/api/chat/calls", "POST /v1/chat/calls"},
		{"POST", "/api/chat/calls/call_1/join", "POST /v1/chat/calls/call_1/join"},
		{"POST", "/api/chat/calls/call_2/join", "POST /v1/chat/calls/call_2/join"},
		{"POST", "/api/chat/calls/call_1/end", "POST /v1/chat/calls/call_1/end"},
		{"GET", "/api/chat/groups/Z3I/calls?device_id=dev_1", "GET /v1/chat/groups/Z3I/calls"},
		{"PUT", "/api/chat/devices/dev_9/voip", "PUT /v1/chat/devices/dev_9/voip"},
		{"PUT", "/api/chat/devices/dev_9/push", "PUT /v1/chat/devices/dev_9/push"},
		{"PUT", "/api/chat/devices/dev_9/muted", "PUT /v1/chat/devices/dev_9/muted"},
	} {
		want := answers[c.lens]
		if rec := chatCall(a, "person-sid", c.method, c.path, `{"device_id":"dev_1"}`); rec.Code != want.code || rec.Body.String() != want.body {
			t.Errorf("%s %s = %d %s, want Lens's %d %s as it is", c.method, c.path, rec.Code, rec.Body.String(), want.code, want.body)
		}
	}
	// A Lens 503 anywhere but the call routes is still the BFF's own 502, as before.
	if rec := chatCall(a, "person-sid", "POST", "/api/chat/devices/dev_9/revoke", ``); rec.Code != http.StatusBadGateway {
		t.Errorf("a revoke Lens answered 503 = %d, want 502", rec.Code)
	}
}

// B68.82 — no body, token, call id or group id reaches a log line, even when Lens fails or is down.
func TestChatCallsLogNoBodyTokenOrID(t *testing.T) {
	var logs bytes.Buffer
	log.SetOutput(&logs)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	l := newChatLens(t)
	l.answer["PUT /v1/chat/devices/dev_1/voip"] = func(w http.ResponseWriter) { w.WriteHeader(http.StatusInternalServerError) }
	a := chatApp(t, l)
	const marker = "secret-push-token-from-the-body"
	chatCall(a, "person-sid", "PUT", "/api/chat/devices/dev_1/voip", `{"token":"`+marker+`"}`)
	l.srv.Close()
	chatCall(a, "person-sid", "POST", "/api/chat/calls/call_1/join", `{"device_id":"dev_1"}`)
	chatCall(a, "person-sid", "PUT", "/api/chat/devices/dev_1/push", `{"platform":"ios","token":"`+marker+`"}`)
	chatCall(a, "person-sid", "GET", "/api/chat/groups/Z3I/calls?device_id=dev_1", ``)
	if !strings.Contains(logs.String(), "bff: chat PUT") || !strings.Contains(logs.String(), "bff: chat POST") {
		t.Fatalf("logs = %q, want the failures logged by their route", logs.String())
	}
	for _, leak := range []string{marker, "call_1", "Z3I", "dev_1"} {
		if strings.Contains(logs.String(), leak) {
			t.Errorf("%q reached the log: %q", leak, logs.String())
		}
	}
}
