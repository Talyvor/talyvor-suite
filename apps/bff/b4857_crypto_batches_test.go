package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// B48.57 — a standing order out of the agent's crypto wallet carries to_crypto and network up to Lens on its challenge
// and its creation alike (Lens B48.13 signs over both); a batch's challenge, its send and its read reach Lens's
// crypto-batches routes under the batch's own Idempotency-Key, with only the fields the screen names, and only the send
// carries the owner's assertion up.
func TestB4857_CryptoStandingOrdersAndBatchesReachLens(t *testing.T) {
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
		_, _ = w.Write([]byte(`{"id":"cb_1"}`))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	const assertion = `{"credential_id":"cred_1","client_data_json":"cd","authenticator_data":"ad","signature":"sig"}`
	order := `{"to_agent_id":"","to_listing_id":"","to_crypto":"northwind.eth","network":"base","amount_ulxc":0,"amount_minor":2500000,"memo":"rent","every":"week","first_run_at":"2026-12-22T09:00:00Z","end_at":null,"assertion":` + assertion + `}`
	batch := `{"network":"base","token":"USDC","lines":[{"to":"0x00000000000000000000000000000000000000a1","amount_minor":1000000,"memo":"x"},{"to":"northwind.eth","amount_minor":2000000}],"by":"agent:x","assertion":` + assertion + `}`
	for _, c := range []struct{ method, path, key, body string }{
		{http.MethodPost, "/api/agents/agt_remy/schedule-challenge", "", order},
		{http.MethodPost, "/api/agents/agt_remy/schedules", "", order},
		{http.MethodPost, "/api/agents/agt_remy/crypto-batches/challenge", "batch-1", batch},
		{http.MethodPost, "/api/agents/agt_remy/crypto-batches", "batch-1", batch},
		{http.MethodGet, "/api/agents/agt_remy/crypto-batches/cb_1", "", ``},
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
		"POST /agents/agt_remy/schedules/challenge key= ",
		"POST /agents/agt_remy/schedules key= ",
		"POST /agents/agt_remy/crypto-batches/challenge key=batch-1 ",
		"POST /agents/agt_remy/crypto-batches key=batch-1 ",
		"GET /agents/agt_remy/crypto-batches/cb_1 key= ",
	}
	if len(got) != len(want) {
		t.Fatalf("Lens saw %d calls, want %d:\n  %s", len(got), len(want), strings.Join(got, "\n  "))
	}
	for i, call := range got {
		method, rest, _ := strings.Cut(want[i], " ")
		if !strings.HasPrefix(call, method+" /v1/workspaces/") || !strings.Contains(call, rest) {
			t.Errorf("call %d = %s, want %s", i, call, want[i])
		}
	}
	for _, i := range []int{0, 1} {
		for _, f := range []string{`"to_crypto":"northwind.eth"`, `"network":"base"`, `"amount_minor":2500000`, `"every":"week"`} {
			if !strings.Contains(got[i], f) {
				t.Errorf("the standing order's call %d lacks %s: %s", i, f, got[i])
			}
		}
	}
	if strings.Contains(got[0], `"assertion"`) || !strings.Contains(got[1], `"assertion":{"credential_id":"cred_1"`) {
		t.Errorf("only the creation carries the assertion:\n  %s\n  %s", got[0], got[1])
	}
	for _, i := range []int{2, 3} {
		for _, f := range []string{`"network":"base"`, `"token":"USDC"`, `{"to":"0x00000000000000000000000000000000000000a1","amount_minor":1000000}`, `{"to":"northwind.eth","amount_minor":2000000}`} {
			if !strings.Contains(got[i], f) {
				t.Errorf("the batch's call %d lacks %s: %s", i, f, got[i])
			}
		}
		if strings.Contains(got[i], `"by"`) || strings.Contains(got[i], `"memo"`) {
			t.Errorf("the batch's call %d carries a field the handler does not name: %s", i, got[i])
		}
	}
	if strings.Contains(got[2], `"assertion"`) || !strings.Contains(got[3], `"assertion":{"credential_id":"cred_1"`) {
		t.Errorf("only the batch's send carries the assertion:\n  %s\n  %s", got[2], got[3])
	}
}
