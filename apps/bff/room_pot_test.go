package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// B68.45 — a group's pot reaches Lens as pay-a-person does: the challenge and the signed add carry the same fields,
// funding never (whatever the browser sends), the assertion only on the add; the owner's return goes up under the
// browser's Idempotency-Key, and the pot is read on the session's token.
func TestRoomPotRelaysReachLensAsPayAPersonDoes(t *testing.T) {
	var mu sync.Mutex
	got := []string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		mu.Lock()
		got = append(got, r.Method+" "+r.URL.Path+" key="+r.Header.Get("Idempotency-Key")+" "+string(raw))
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{}`))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	add := `"amount_minor":10000,"currency":"EUR","account_id":"acct_1","note":"","idempotency_key":"k1"`
	assertion := `{"credential_id":"cred1","client_data_json":"Y2Q","authenticator_data":"YWQ","signature":"c2ln"}`
	for _, c := range []struct{ method, path, key, body string }{
		{http.MethodGet, "/api/rooms/room_1/pot", "", ""},
		{http.MethodPost, "/api/rooms/room_1/pot/add/challenge", "", `{` + add + `,"funding":"live","assertion":` + assertion + `}`},
		{http.MethodPost, "/api/rooms/room_1/pot/add", "", `{` + add + `,"funding":"live","assertion":` + assertion + `}`},
		{http.MethodPost, "/api/rooms/room_1/pot/return", "ret-1", `{"close":false}`},
	} {
		req := httptest.NewRequest(c.method, c.path, strings.NewReader(c.body))
		req.Header.Set("Content-Type", "application/json")
		if c.key != "" {
			req.Header.Set("Idempotency-Key", c.key)
		}
		rec := httptest.NewRecorder()
		a.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s %s = %d %s", c.method, c.path, rec.Code, rec.Body.String())
		}
	}
	mu.Lock()
	defer mu.Unlock()
	want := []string{
		`GET /v1/rooms/room_1/pot key= `,
		`POST /v1/rooms/room_1/pot/add/challenge key= {` + add + `}`,
		`POST /v1/rooms/room_1/pot/add key= {` + add + `,"assertion":` + assertion + `}`,
		`POST /v1/rooms/room_1/pot/return key=ret-1 {"close":false}`,
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("Lens saw:\n  %s\nwant:\n  %s", strings.Join(got, "\n  "), strings.Join(want, "\n  "))
	}
}

// B68.99 — Pay from the pot reaches Lens's /pot/pay with exactly to, amount_minor, currency, note and idempotency_key,
// on the session's own token: never funding, the account or an assertion, whatever the phone sends. Lens decides who
// may spend, so another workspace's room is Lens's 404, passed through as it is.
func TestRoomPotPayRelaysFiveFieldsOnTheSessionsToken(t *testing.T) {
	var mu sync.Mutex
	got := []string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		mu.Lock()
		got = append(got, r.Method+"|"+r.URL.Path+"|"+r.Header.Get("Authorization")+"|"+string(raw))
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/v1/rooms/room_other/pot/pay" {
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"error":"room not found"}`))
			return
		}
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"id":"pp_1"}`))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	pay := `"to":"cp_ana","amount_minor":2500,"currency":"EUR","note":"tickets","idempotency_key":"k1"`
	sent := `{` + pay + `,"funding":"live","account_id":"acct_1","assertion":{"credential_id":"c1"},"workspace_id":"ws_x"}`
	if rec := doJSON(a, http.MethodPost, "/api/rooms/room_1/pot/pay", sent); rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"pp_1"`) {
		t.Fatalf("pay = %d %s, want Lens's 201", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/rooms/room_other/pot/pay", `{`+pay+`}`); rec.Code != http.StatusNotFound {
		t.Fatalf("another workspace's room = %d %s, want Lens's 404", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodGet, "/api/rooms/room_1/pot/pay", ``); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET pay = %d, want 405 before Lens", rec.Code)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(got) != 2 {
		t.Fatalf("Lens saw %d calls, want 2:\n  %s", len(got), strings.Join(got, "\n  "))
	}
	for i, room := range []string{"room_1", "room_other"} {
		method, rest, _ := strings.Cut(got[i], "|")
		path, rest, _ := strings.Cut(rest, "|")
		auth, body, _ := strings.Cut(rest, "|")
		if method != http.MethodPost || path != "/v1/rooms/"+room+"/pot/pay" {
			t.Errorf("call %d = %s %s, want POST /v1/rooms/%s/pot/pay", i, method, path, room)
		}
		if !strings.HasPrefix(auth, "Bearer jwt-for-") {
			t.Errorf("call %d went up on %q, want the session's own token", i, auth)
		}
		if body != `{`+pay+`}` {
			t.Errorf("call %d body = %s, want {%s}", i, body, pay)
		}
	}
}
