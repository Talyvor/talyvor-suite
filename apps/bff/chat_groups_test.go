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

// chatGroupRoutes is every route B68.84 mounts, with a body Lens would take.
var chatGroupRoutes = []struct{ method, path, body, lens string }{
	{"GET", "/api/chat/groups/Z3I-_x?device_id=dev_1&ws=other", ``, "/v1/chat/groups/Z3I-_x?device_id=dev_1"},
	{"GET", "/api/chat/groups/Z3I-_x/devices?device_id=dev_1", ``, "/v1/chat/groups/Z3I-_x/devices?device_id=dev_1"},
	{"GET", "/api/chat/groups/Z3I-_x/events?device_id=dev_1&after=9&limit=3", ``, "/v1/chat/groups/Z3I-_x/events?after=9&device_id=dev_1"},
	{"POST", "/api/chat/groups/Z3I-_x/roles", `{"device_id":"dev_1",  "person":"cp_2","role":"admin"}`, "/v1/chat/groups/Z3I-_x/roles"},
	{"PUT", "/api/chat/groups/Z3I-_x/profile", `{"device_id":"dev_1","name":"bmFtZQ","picture":"` + strings.Repeat("p", 100<<10) + `"}`, "/v1/chat/groups/Z3I-_x/profile"},
	{"POST", "/api/chat/groups/Z3I-_x/agents", `{"device_id":"dev_1","agent_id":"ag_1"}`, "/v1/chat/groups/Z3I-_x/agents"},
	{"PUT", "/api/chat/groups/Z3I-_x/agents/ag_1", `{"device_id":"dev_1",  "who_may_ask":"owner"}`, "/v1/chat/groups/Z3I-_x/agents/ag_1"}, // B68.103
	{"POST", "/api/chat/groups/Z3I-_x/invites", `{"device_id":"dev_1","days":7,"uses":10}`, "/v1/chat/groups/Z3I-_x/invites"},
	{"GET", "/api/chat/groups/Z3I-_x/invites?device_id=dev_1", ``, "/v1/chat/groups/Z3I-_x/invites?device_id=dev_1"},
	{"DELETE", "/api/chat/groups/Z3I-_x/invites/42?device_id=dev_1", ``, "/v1/chat/groups/Z3I-_x/invites/42?device_id=dev_1"},
	{"GET", "/api/chat/groups/Z3I-_x/join-requests?device_id=dev_1", ``, "/v1/chat/groups/Z3I-_x/join-requests?device_id=dev_1"},
	{"POST", "/api/chat/groups/Z3I-_x/join-requests/43/decline", `{"device_id":"dev_1"}`, "/v1/chat/groups/Z3I-_x/join-requests/43/decline"},
	{"POST", "/api/chat/invites/open", `{"token":"an-invite-token"}`, "/v1/chat/invites/open"},
	{"POST", "/api/chat/invites/join", `{"token":"an-invite-token", "device_id":"dev_1"}`, "/v1/chat/invites/join"},
}

// B68.84 — a chat's people and roles, its sealed name, its agents, its invite links and asks to join reach Lens's
// routes of the same shape on the person's own token and the device's own session, the body byte for byte, and Lens's
// answer comes back as it is.
func TestChatGroupsForwardThePersonsSessionAndTheBodyByteForByte(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	const token = "cdst_the-devices-own"
	for _, c := range chatGroupRoutes {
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

// B68.84 — an API key, a role session and a sign-up session get 403 here and never reach Lens.
func TestChatGroupsRefuseAnythingButThePersonsOwnSession(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	for _, bearer := range []string{"tlv_live_an-api-key", "role-sid", "joining-sid"} {
		for _, c := range chatGroupRoutes {
			if rec := chatCall(a, bearer, c.method, c.path, c.body); rec.Code != http.StatusForbidden {
				t.Errorf("%s on %s %s = %d %s, want 403", bearer, c.method, c.path, rec.Code, rec.Body.String())
			}
		}
	}
	if n := len(l.requests()); n != 0 {
		t.Errorf("a refused credential reached Lens %d times", n)
	}
}

// B68.84 — Lens's 403, 404, 409 and 503 reach the phone as they are, each in Lens's own body.
func TestChatGroupsLensRefusalsReachThePhoneAsTheyAre(t *testing.T) {
	l := newChatLens(t)
	answers := map[string]struct {
		code int
		body string
	}{
		"POST /v1/chat/groups/Z3I/roles":                    {http.StatusForbidden, `{"error":"economy: chat group: only an admin"}`},
		"GET /v1/chat/groups/Z3I":                           {http.StatusNotFound, `{"error":"not found"}`},
		"POST /v1/chat/invites/join":                        {http.StatusConflict, `{"error":"economy: chat invite: asked already"}`},
		"POST /v1/chat/invites/open":                        {http.StatusServiceUnavailable, `{"error":"try again shortly"}`},
		"DELETE /v1/chat/groups/Z3I/invites/42":             {http.StatusNotFound, `{"error":"not found"}`},
		"POST /v1/chat/groups/Z3I/join-requests/43/decline": {http.StatusConflict, `{"error":"economy: chat invite: answered already"}`},
	}
	for route, ans := range answers {
		l.answer[route] = func(w http.ResponseWriter) {
			w.WriteHeader(ans.code)
			_, _ = io.WriteString(w, ans.body)
		}
	}
	a := chatApp(t, l)
	for _, c := range []struct{ method, path, lens string }{
		{"POST", "/api/chat/groups/Z3I/roles", "POST /v1/chat/groups/Z3I/roles"},
		{"GET", "/api/chat/groups/Z3I?device_id=dev_1", "GET /v1/chat/groups/Z3I"},
		{"POST", "/api/chat/invites/join", "POST /v1/chat/invites/join"},
		{"POST", "/api/chat/invites/open", "POST /v1/chat/invites/open"},
		{"DELETE", "/api/chat/groups/Z3I/invites/42?device_id=dev_1", "DELETE /v1/chat/groups/Z3I/invites/42"},
		{"POST", "/api/chat/groups/Z3I/join-requests/43/decline", "POST /v1/chat/groups/Z3I/join-requests/43/decline"},
	} {
		want := answers[c.lens]
		if rec := chatCall(a, "person-sid", c.method, c.path, `{"device_id":"dev_1","token":"t"}`); rec.Code != want.code || rec.Body.String() != want.body {
			t.Errorf("%s %s = %d %s, want Lens's %d %s as it is", c.method, c.path, rec.Code, rec.Body.String(), want.code, want.body)
		}
	}
}

// B68.84 — no body, invite token or group id reaches a log line, even when Lens fails or is down.
func TestChatGroupsLogNoBodyTokenOrID(t *testing.T) {
	var logs bytes.Buffer
	log.SetOutput(&logs)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	l := newChatLens(t)
	l.answer["POST /v1/chat/invites/open"] = func(w http.ResponseWriter) { w.WriteHeader(http.StatusInternalServerError) }
	a := chatApp(t, l)
	const marker = "secret-invite-token-from-the-body"
	chatCall(a, "person-sid", "POST", "/api/chat/invites/open", `{"token":"`+marker+`"}`)
	l.srv.Close()
	chatCall(a, "person-sid", "POST", "/api/chat/invites/join", `{"token":"`+marker+`"}`)
	chatCall(a, "person-sid", "PUT", "/api/chat/groups/Z3I/profile", `{"device_id":"dev_1","name":"`+marker+`"}`)
	chatCall(a, "person-sid", "DELETE", "/api/chat/groups/Z3I/invites/42?device_id=dev_1", ``)
	if !strings.Contains(logs.String(), "bff: chat POST") || !strings.Contains(logs.String(), "bff: chat PUT") {
		t.Fatalf("logs = %q, want the failures logged by their route", logs.String())
	}
	for _, leak := range []string{marker, "Z3I", "dev_1", "/42"} {
		if strings.Contains(logs.String(), leak) {
			t.Errorf("%q reached the log: %q", leak, logs.String())
		}
	}
}
