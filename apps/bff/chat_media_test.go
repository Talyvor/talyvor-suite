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

// B68.75 — the media store: the ciphertext goes up byte for byte on the person's own token, Lens's 201 comes back as
// it is, and a fetch carries the media's token to Lens and streams the bytes back.
func TestChatMediaForwardsThePersonsSessionTheBytesAndTheToken(t *testing.T) {
	l := newChatLens(t)
	sealed := string([]byte{0, 1, 2, 0xff, '\n', 0x80}) + strings.Repeat("c", 30<<20)
	l.answer["POST /v1/chat/media"] = func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"id":"cm_1","token":"tok","bytes":31457286}`)
	}
	l.answer["GET /v1/chat/media/cm_1"] = func(w http.ResponseWriter) {
		w.Header().Set("Content-Type", "application/octet-stream")
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, sealed)
	}
	a := chatApp(t, l)

	rec := chatCall(a, "person-sid", "POST", "/api/chat/media?device_id=dev_1&ws=other", sealed)
	if rec.Code != http.StatusCreated || rec.Body.String() != `{"id":"cm_1","token":"tok","bytes":31457286}` {
		t.Errorf("upload = %d %s, want Lens's 201 as it is", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("upload Cache-Control = %q, want no-store: the answer carries the media's token", got)
	}
	got := l.requests()
	if len(got) != 1 {
		t.Fatalf("upload reached Lens %d times, want once", len(got))
	}
	if s := got[0]; s.method != "POST" || s.uri != "/v1/chat/media?device_id=dev_1" || s.auth != "Bearer jwt-for-ws-person" || s.body != sealed {
		t.Errorf("upload reached Lens as %s %s on %q with a %d-byte body, want POST /v1/chat/media?device_id=dev_1 on the person's token with the %d bytes sent",
			s.method, s.uri, s.auth, len(s.body), len(sealed))
	}

	req := chatRequest("person-sid", "GET", "/api/chat/media/cm_1?device_id=dev_1&ws=other", "")
	req.Header.Set("Chat-Media-Token", "the-media-token")
	rec = chatServe(a, req)
	if rec.Code != http.StatusOK || rec.Body.String() != sealed {
		t.Errorf("fetch = %d with a %d-byte answer, want Lens's 200 with its %d bytes", rec.Code, rec.Body.Len(), len(sealed))
	}
	if rec.Header().Get("Content-Type") != "application/octet-stream" || rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("fetch Content-Type %q Cache-Control %q, want application/octet-stream and no-store",
			rec.Header().Get("Content-Type"), rec.Header().Get("Cache-Control"))
	}
	if s := l.requests(); len(s) != 2 || s[1].uri != "/v1/chat/media/cm_1?device_id=dev_1" || s[1].auth != "Bearer jwt-for-ws-person" || s[1].mediaToken != "the-media-token" {
		t.Errorf("fetch reached Lens as %+v, want GET /v1/chat/media/cm_1?device_id=dev_1 once on the person's token with the phone's Chat-Media-Token", s)
	}
}

// chatRequest is chatCall's request, for a call that sets a header or a declared length of its own.
func chatRequest(bearer, method, path, body string) *http.Request {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+bearer)
	return req
}

// B68.75 — people: every route reaches Lens's route of the same shape on the person's own token, the body byte for
// byte, and Lens's answer comes back as it is; a message naming media goes up with its "media" list unchanged.
func TestChatPeopleForwardThePersonsSessionAndTheBodyByteForByte(t *testing.T) {
	l := newChatLens(t)
	l.answer["DELETE /v1/chat/blocks/cp_2"] = func(w http.ResponseWriter) { w.WriteHeader(http.StatusNoContent) }
	a := chatApp(t, l)
	for _, c := range []struct {
		method, path, body, lens string
		status                   int
	}{
		{"GET", "/api/chat/me", ``, "/v1/chat/me", http.StatusCreated},
		{"PUT", "/api/chat/me", `{"handle":"bea",  "name":"Bea"}`, "/v1/chat/me", http.StatusCreated},
		{"POST", "/api/chat/people/find", `{"phone_sha256":"ab12"}`, "/v1/chat/people/find", http.StatusCreated},
		{"GET", "/api/chat/contacts?ws=other", ``, "/v1/chat/contacts", http.StatusCreated},
		{"POST", "/api/chat/contacts", `{"person":"cp_2"}`, "/v1/chat/contacts", http.StatusCreated},
		{"POST", "/api/chat/contacts/cp_2/accept", ``, "/v1/chat/contacts/cp_2/accept", http.StatusCreated},
		{"POST", "/api/chat/contacts/cp_2/decline", ``, "/v1/chat/contacts/cp_2/decline", http.StatusCreated},
		{"POST", "/api/chat/blocks", `{"person":"cp_2"}`, "/v1/chat/blocks", http.StatusCreated},
		{"DELETE", "/api/chat/blocks/cp_2", ``, "/v1/chat/blocks/cp_2", http.StatusNoContent},
		{"POST", "/api/chat/groups/Z3I/messages", `{"device_id":"dev_1","message":"bQ","media":["cm_1","cm_2"]}`, "/v1/chat/groups/Z3I/messages", http.StatusCreated},
	} {
		before := len(l.requests())
		rec := chatCall(a, "person-sid", c.method, c.path, c.body)
		if rec.Code != c.status {
			t.Errorf("%s %s = %d %s, want Lens's %d", c.method, c.path, rec.Code, rec.Body.String(), c.status)
		}
		if c.status != http.StatusNoContent {
			if want := `{"lens":"` + c.method + " " + c.lens + `", "spacing kept":  true}`; rec.Body.String() != want {
				t.Errorf("%s %s answered %s, want Lens's body as it is", c.method, c.path, rec.Body.String())
			}
		}
		got := l.requests()
		if len(got) != before+1 {
			t.Errorf("%s %s reached Lens %d times, want once", c.method, c.path, len(got)-before)
			continue
		}
		if s := got[before]; s.method != c.method || s.uri != c.lens || s.auth != "Bearer jwt-for-ws-person" || s.body != c.body {
			t.Errorf("%s %s reached Lens as %s %s on %q with %q, want %s %s on the person's token with the body sent",
				c.method, c.path, s.method, s.uri, s.auth, s.body, c.method, c.lens)
		}
	}
}

// B68.75 — an API key, a role session and a sign-up session get 403 here and never reach Lens.
func TestChatMediaAndPeopleRefuseAnythingButThePersonsOwnSession(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	for _, bearer := range []string{"tlv_live_an-api-key", "role-sid", "joining-sid"} {
		for _, c := range []struct{ method, path string }{
			{"POST", "/api/chat/media?device_id=dev_1"},
			{"GET", "/api/chat/media/cm_1?device_id=dev_1"},
			{"GET", "/api/chat/me"},
			{"PUT", "/api/chat/me"},
			{"POST", "/api/chat/people/find"},
			{"GET", "/api/chat/contacts"},
			{"POST", "/api/chat/contacts"},
			{"POST", "/api/chat/contacts/cp_2/accept"},
			{"POST", "/api/chat/contacts/cp_2/decline"},
			{"POST", "/api/chat/blocks"},
			{"DELETE", "/api/chat/blocks/cp_2"},
		} {
			if rec := chatCall(a, bearer, c.method, c.path, `{"person":"cp_2"}`); rec.Code != http.StatusForbidden {
				t.Errorf("%s on %s %s = %d %s, want 403", bearer, c.method, c.path, rec.Code, rec.Body.String())
			}
		}
	}
	if got := l.requests(); len(got) != 0 {
		t.Errorf("a refused credential reached Lens %d times", len(got))
	}
}

// B68.75 — Lens's 413, 409, 404, 403 and 429 reach the phone as they are, with Retry-After, and an upload declaring
// more than 100 MB is 413 without reaching Lens.
func TestChatMediaAndPeopleLensRefusalsReachThePhoneAsTheyAre(t *testing.T) {
	l := newChatLens(t)
	refuse := func(status int, retry string) func(http.ResponseWriter) {
		return func(w http.ResponseWriter) {
			if retry != "" {
				w.Header().Set("Retry-After", retry)
			}
			w.WriteHeader(status)
			_, _ = io.WriteString(w, `{"error":"lens says no"}`)
		}
	}
	l.answer["POST /v1/chat/media"] = refuse(http.StatusRequestEntityTooLarge, "")
	l.answer["GET /v1/chat/media/cm_1"] = refuse(http.StatusNotFound, "")
	l.answer["PUT /v1/chat/me"] = refuse(http.StatusConflict, "")
	l.answer["POST /v1/chat/contacts"] = refuse(http.StatusForbidden, "")
	l.answer["POST /v1/chat/people/find"] = refuse(http.StatusTooManyRequests, "3600")
	a := chatApp(t, l)
	for _, c := range []struct {
		method, path string
		status       int
		retry        string
	}{
		{"POST", "/api/chat/media?device_id=dev_1", http.StatusRequestEntityTooLarge, ""},
		{"GET", "/api/chat/media/cm_1?device_id=dev_1", http.StatusNotFound, ""},
		{"PUT", "/api/chat/me", http.StatusConflict, ""},
		{"POST", "/api/chat/contacts", http.StatusForbidden, ""},
		{"POST", "/api/chat/people/find", http.StatusTooManyRequests, "3600"},
	} {
		rec := chatCall(a, "person-sid", c.method, c.path, `{"handle":"bea"}`)
		if rec.Code != c.status || rec.Body.String() != `{"error":"lens says no"}` || rec.Header().Get("Retry-After") != c.retry {
			t.Errorf("%s %s = %d Retry-After %q %s, want Lens's %d as it is", c.method, c.path, rec.Code, rec.Header().Get("Retry-After"), rec.Body.String(), c.status)
		}
	}
	before := len(l.requests())
	req := chatRequest("person-sid", "POST", "/api/chat/media?device_id=dev_1", "sealed")
	req.ContentLength = chatMediaBodyMax + 1
	if rec := chatServe(a, req); rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("an upload declaring more than 100 MB = %d, want 413", rec.Code)
	}
	if len(l.requests()) != before {
		t.Errorf("an upload declaring more than 100 MB reached Lens")
	}
}

// B68.75 — no body, media token, handle or id reaches a log line, even when Lens fails or is down.
func TestChatMediaAndPeopleLogNoBodyOrToken(t *testing.T) {
	var logs bytes.Buffer
	log.SetOutput(&logs)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	l := newChatLens(t)
	for _, k := range []string{"POST /v1/chat/media", "GET /v1/chat/media/cm_1", "POST /v1/chat/people/find"} {
		l.answer[k] = func(w http.ResponseWriter) { w.WriteHeader(http.StatusInternalServerError) }
	}
	a := chatApp(t, l)
	const marker = "sealed-bytes-from-the-body"
	calls := func() {
		chatCall(a, "person-sid", "POST", "/api/chat/media?device_id=dev_1", marker)
		req := chatRequest("person-sid", "GET", "/api/chat/media/cm_1?device_id=dev_1", "")
		req.Header.Set("Chat-Media-Token", "the-media-token")
		if rec := chatServe(a, req); rec.Code != http.StatusBadGateway {
			t.Errorf("a fetch Lens failed = %d, want 502", rec.Code)
		}
		chatCall(a, "person-sid", "POST", "/api/chat/people/find", `{"handle":"bea-the-handle"}`)
	}
	calls()
	l.srv.Close()
	calls()
	if !strings.Contains(logs.String(), "bff: chat media POST") || !strings.Contains(logs.String(), "bff: chat media GET") {
		t.Fatalf("logs = %q, want the failures logged by their method", logs.String())
	}
	for _, secret := range []string{marker, "the-media-token", "bea-the-handle", "dev_1", "cm_1"} {
		if strings.Contains(logs.String(), secret) {
			t.Errorf("%q reached the log: %q", secret, logs.String())
		}
	}
}

func chatServe(a *app, req *http.Request) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	a.ServeHTTP(rec, req)
	return rec
}
