package main

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

// chatLensSeen is one request the fake Lens took.
type chatLensSeen struct{ method, uri, auth, body, mediaToken, deviceToken string }

// chatLens is a fake Lens answering every /v1/chat route with a body naming the request, or what answer says for it.
type chatLens struct {
	srv    *httptest.Server
	mu     sync.Mutex
	seen   []chatLensSeen
	answer map[string]func(w http.ResponseWriter)
	// B68.56: each request's headers, beside seen, for what the browser's pairing tells Lens.
	headers []http.Header
}

func newChatLens(t *testing.T) *chatLens {
	t.Helper()
	l := &chatLens{answer: map[string]func(http.ResponseWriter){}}
	l.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		l.mu.Lock()
		l.seen = append(l.seen, chatLensSeen{r.Method, r.URL.RequestURI(), r.Header.Get("Authorization"), string(raw), r.Header.Get("Chat-Media-Token"), r.Header.Get("Chat-Device-Token")})
		l.headers = append(l.headers, r.Header.Clone())
		answer := l.answer[r.Method+" "+r.URL.Path]
		l.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		if answer != nil {
			answer(w)
			return
		}
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"lens":"`+r.Method+" "+r.URL.Path+`", "spacing kept":  true}`)
	}))
	t.Cleanup(l.srv.Close)
	return l
}

func (l *chatLens) requests() []chatLensSeen {
	l.mu.Lock()
	defer l.mu.Unlock()
	return append([]chatLensSeen(nil), l.seen...)
}

// chatApp is a signed-in BFF on Lens l: "person-sid" is the person's own phone session, "role-sid" a role session in
// someone else's account, "joining-sid" a sign-up session with no account yet.
func chatApp(t *testing.T, l *chatLens) *app {
	t.Helper()
	cfg := config{lensBaseURL: l.srv.URL, provisionSecret: testProvisionSecret, authMode: authModeOIDC,
		oidcIssuer: "https://idp.example.com", publicBaseURL: "https://app.talyvor.com", sessionTTL: time.Hour}
	auth := newAuthenticator(cfg)
	seedProvisionedSession(auth, "person-sid", "sub-person", "person@example.com", "ws-person")
	seedProvisionedSession(auth, "role-sid", "sub-role", "role@example.com", "ws-other")
	s, _ := auth.sessions.get("role-sid")
	s.role, s.roleEmail = "viewer", "role@example.com"
	auth.sessions.put("role-sid", s)
	seedProvisionedSession(auth, "joining-sid", "sub-joining", "joining@example.com", "ws-joining")
	s, _ = auth.sessions.get("joining-sid")
	s.joining = true
	auth.sessions.put("joining-sid", s)
	a := newApp(cfg, auth)
	a.cfg.webDist = t.TempDir()
	return a
}

func chatCall(a *app, bearer, method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	a.ServeHTTP(rec, req)
	return rec
}

// B68.71 — every route reaches Lens's route of the same shape on the person's own token, the body byte for byte, and
// Lens's answer comes back byte for byte.
func TestChatDevicesForwardThePersonsSessionAndTheBodyByteForByte(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	for _, c := range []struct{ method, path, body, lens string }{
		{"POST", "/api/chat/devices/challenge", `{"signature_key":"c2s"}`, "/v1/chat/devices/challenge"},
		{"POST", "/api/chat/devices", `{"name":"Phone","ciphersuite":1,"signature_key":"c2s","credential":"Y3I","challenge":"ch","assertion":{"x":1},  "extra":"kept"}`, "/v1/chat/devices"},
		{"GET", "/api/chat/devices", ``, "/v1/chat/devices"},
		{"POST", "/api/chat/devices/dev_1/revoke", ``, "/v1/chat/devices/dev_1/revoke"},
		{"POST", "/api/chat/devices/dev_1/key-packages", `{"key_packages":["` + strings.Repeat("a", 1<<20) + `"]}`, "/v1/chat/devices/dev_1/key-packages"},
		{"GET", "/api/chat/people/u_2/devices", ``, "/v1/chat/people/u_2/devices"},
		{"POST", "/api/chat/people/u_2/key-packages/claim", ``, "/v1/chat/people/u_2/key-packages/claim"},
		{"POST", "/api/chat/groups", `{"device_id":"dev_1","group_id":"Z3I"}`, "/v1/chat/groups"},
		{"POST", "/api/chat/groups/Z3I-_x/messages", `{"device_id":"dev_1","message":"` + strings.Repeat("m", 300<<10) + `","welcome":"d2U"}`, "/v1/chat/groups/Z3I-_x/messages"},
		{"GET", "/api/chat/groups/Z3I-_x/messages?device_id=dev_1&after=7&limit=50&ws=other", ``, "/v1/chat/groups/Z3I-_x/messages?after=7&device_id=dev_1&limit=50"},
		{"GET", "/api/chat/devices/dev_1/welcomes?after=3", ``, "/v1/chat/devices/dev_1/welcomes?after=3"},
	} {
		before := len(l.requests())
		rec := chatCall(a, "person-sid", c.method, c.path, c.body)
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
		if s := got[before]; s.method != c.method || s.uri != c.lens || s.auth != "Bearer jwt-for-ws-person" || s.body != c.body {
			t.Errorf("%s %s reached Lens as %s %s on %q with a %d-byte body, want %s %s on the person's token with the %d bytes sent",
				c.method, c.path, s.method, s.uri, s.auth, len(s.body), c.method, c.lens, len(c.body))
		}
	}
}

// B68.71 — an API key, a role session and a sign-up session get 403 here and never reach Lens.
func TestChatDevicesRefuseAnythingButThePersonsOwnSession(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	for _, bearer := range []string{"tlv_live_an-api-key", "role-sid", "joining-sid"} {
		for _, c := range []struct{ method, path string }{
			{"GET", "/api/chat/devices"}, {"POST", "/api/chat/devices"}, {"POST", "/api/chat/groups/Z3I/messages"},
			{"POST", "/api/chat/people/u_2/key-packages/claim"},
		} {
			if rec := chatCall(a, bearer, c.method, c.path, `{}`); rec.Code != http.StatusForbidden {
				t.Errorf("%s on %s %s = %d %s, want 403", bearer, c.method, c.path, rec.Code, rec.Body.String())
			}
		}
	}
	for _, s := range l.requests() {
		if strings.HasPrefix(s.uri, "/v1/chat/") {
			t.Errorf("a refused credential reached Lens: %s %s", s.method, s.uri)
		}
	}
	if rec := chatCall(a, "", "GET", "/api/chat/devices", ``); rec.Code != http.StatusUnauthorized {
		t.Errorf("signed out = %d, want 401", rec.Code)
	}
}

// B68.71 — a Commit Lens answers 409 is the phone's 409, and a 429 keeps its Retry-After, each in Lens's own body.
func TestChatDeliveryLensRefusalsReachThePhoneAsTheyAre(t *testing.T) {
	l := newChatLens(t)
	l.answer["POST /v1/chat/groups/Z3I/messages"] = func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusConflict)
		_, _ = io.WriteString(w, `{"error":"economy: chat delivery: that Commit is for an epoch the group has left"}`)
	}
	l.answer["POST /v1/chat/people/u_2/key-packages/claim"] = func(w http.ResponseWriter) {
		w.Header().Set("Retry-After", "60")
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = io.WriteString(w, `{"error":"slow down"}`)
	}
	a := chatApp(t, l)
	rec := chatCall(a, "person-sid", "POST", "/api/chat/groups/Z3I/messages", `{"device_id":"dev_1","message":"Y29tbWl0"}`)
	if rec.Code != http.StatusConflict || rec.Body.String() != `{"error":"economy: chat delivery: that Commit is for an epoch the group has left"}` {
		t.Errorf("a late Commit = %d %s, want Lens's 409 as it is", rec.Code, rec.Body.String())
	}
	rec = chatCall(a, "person-sid", "POST", "/api/chat/people/u_2/key-packages/claim", ``)
	if rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") != "60" || rec.Body.String() != `{"error":"slow down"}` {
		t.Errorf("past the rate limit = %d Retry-After %q %s, want Lens's 429 with Retry-After 60", rec.Code, rec.Header().Get("Retry-After"), rec.Body.String())
	}
}

// B68.71 — no body, key or ciphertext reaches a log line, even when Lens is down.
func TestChatDevicesLogNoBody(t *testing.T) {
	var logs bytes.Buffer
	log.SetOutput(&logs)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	l := newChatLens(t)
	l.answer["POST /v1/chat/devices"] = func(w http.ResponseWriter) { w.WriteHeader(http.StatusInternalServerError) }
	a := chatApp(t, l)
	const marker = "ciphertext-from-the-body"
	chatCall(a, "person-sid", "POST", "/api/chat/devices", `{"signature_key":"`+marker+`"}`)
	l.srv.Close()
	chatCall(a, "person-sid", "POST", "/api/chat/groups/Z3I/messages", `{"device_id":"dev_1","message":"`+marker+`"}`)
	if !strings.Contains(logs.String(), "bff: chat POST") {
		t.Fatalf("logs = %q, want the two failures logged by their route", logs.String())
	}
	if strings.Contains(logs.String(), marker) || strings.Contains(logs.String(), "Z3I") || strings.Contains(logs.String(), "dev_1") {
		t.Errorf("a body or an id reached the log: %q", logs.String())
	}
}

// B50.75 — a device opens its session through the BFF (Lens B50.73), and every call naming a device carries that
// device's session token up to Lens as it was sent; a call that sends none sends none.
func TestChatDeviceSessionRoutesAndTheTokenReachLens(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	for _, c := range []struct{ method, path, body, lens string }{
		{"POST", "/api/chat/devices/dev_1/session/challenge", ``, "/v1/chat/devices/dev_1/session/challenge"},
		{"POST", "/api/chat/devices/dev_1/session", `{"challenge":"ch","signature":"c2ln"}`, "/v1/chat/devices/dev_1/session"},
	} {
		rec := chatCall(a, "person-sid", c.method, c.path, c.body)
		got := l.requests()
		if rec.Code != http.StatusCreated || len(got) == 0 || got[len(got)-1].uri != c.lens || got[len(got)-1].body != c.body ||
			got[len(got)-1].auth != "Bearer jwt-for-ws-person" {
			t.Errorf("%s %s = %d %s, want Lens's %s on the person's token with the body as sent", c.method, c.path, rec.Code, rec.Body.String(), c.lens)
		}
	}
	if rec := chatCall(a, "role-sid", "POST", "/api/chat/devices/dev_1/session/challenge", ``); rec.Code != http.StatusForbidden {
		t.Errorf("a role session opening a device session = %d, want 403", rec.Code)
	}

	const token = "cdst_the-devices-own"
	for _, c := range []struct{ method, path, body string }{
		{"POST", "/api/chat/groups", `{"device_id":"dev_1","group_id":"Z3I"}`},
		{"POST", "/api/chat/groups/Z3I/messages", `{"device_id":"dev_1","message":"bQ"}`},
		{"GET", "/api/chat/groups/Z3I/messages?device_id=dev_1&after=0", ``},
		{"GET", "/api/chat/devices/dev_1/welcomes?after=0", ``},
		{"POST", "/api/chat/devices/dev_1/revoke", ``},
		{"GET", "/api/chat/backup?device_id=dev_1", ``},
		{"PUT", "/api/chat/backup?device_id=dev_1", `sealed`},
		{"POST", "/api/chat/media?device_id=dev_1", `sealed`},
		{"GET", "/api/chat/media/m_1?device_id=dev_1", ``},
	} {
		for _, sent := range []string{token, ""} {
			req := httptest.NewRequest(c.method, c.path, strings.NewReader(c.body))
			req.Header.Set("Authorization", "Bearer person-sid")
			if sent != "" {
				req.Header.Set("Chat-Device-Token", sent)
			}
			before := len(l.requests())
			a.ServeHTTP(httptest.NewRecorder(), req)
			got := l.requests()
			if len(got) != before+1 {
				t.Errorf("%s %s reached Lens %d times, want once", c.method, c.path, len(got)-before)
				continue
			}
			if got[before].deviceToken != sent {
				t.Errorf("%s %s sent with Chat-Device-Token %q reached Lens with %q", c.method, c.path, sent, got[before].deviceToken)
			}
		}
	}
}
