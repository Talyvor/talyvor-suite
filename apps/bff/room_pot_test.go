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
