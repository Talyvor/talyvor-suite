package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// B28.44 — an agent's request for a higher daily limit (Lens B28.319) is listed, its approval is signed and sent with
// only the assertion, and a decline reaches Lens, all on the session's own workspace; Lens's refusal comes back as
// Lens said it.
func TestLimitRequestsReachLensOnTheSessionsWorkspace(t *testing.T) {
	var mu sync.Mutex
	var got []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		mu.Lock()
		got = append(got, r.Method+" "+r.URL.Path+" "+string(raw))
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch {
		case strings.HasSuffix(r.URL.Path, "/agents/rules-proposals"):
			_ = json.NewEncoder(w).Encode(map[string]any{"proposals": []map[string]any{{"id": "rprop_1", "status": "pending", "agent_id": "agt_1",
				"filed_by": "agent", "daily_limit_minor": 2000, "currency": "USD", "reason": "A larger crawl today", "created_at": "2026-11-29T02:00:00Z"}}})
		case strings.HasSuffix(r.URL.Path, "/rules/proposals/rprop_1/challenge"):
			_ = json.NewEncoder(w).Encode(map[string]any{"looser": true, "changes": []string{"Daily limit $5.00 → $20.00"},
				"challenge": "ch_limit", "allow_credentials": []string{"cred_1"}})
		case strings.HasSuffix(r.URL.Path, "/rules/proposals/rprop_1/approve"):
			_ = json.NewEncoder(w).Encode(map[string]any{"currency": "USD", "daily_limit_minor": 2000})
		case strings.HasSuffix(r.URL.Path, "/rules/proposals/rprop_1/decline"):
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "rprop_1", "status": "declined"})
		case strings.HasSuffix(r.URL.Path, "/rules/proposals/rprop_unsigned/approve"):
			w.WriteHeader(http.StatusForbidden)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "economy: loosening the rules needs the owner's passkey"})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	const as = `{"credential_id":"cred_1","client_data_json":"cd","authenticator_data":"ad","signature":"sig"}`
	for _, c := range []struct{ method, path, body, want string }{
		{http.MethodGet, "/api/agents/limit-requests", "", `"reason":"A larger crawl today"`},
		{http.MethodPost, "/api/agents/agt_1/limit-requests/rprop_1/challenge", `{"workspace_id":"ws_other"}`, `"challenge":"ch_limit"`},
		{http.MethodPost, "/api/agents/agt_1/limit-requests/rprop_1/approve", `{"assertion":` + as + `,"daily_limit_minor":999999,"workspace_id":"ws_other"}`, `"daily_limit_minor":2000`},
		{http.MethodPost, "/api/agents/agt_1/limit-requests/rprop_1/decline", `{"workspace_id":"ws_other"}`, `"status":"declined"`},
	} {
		rec := doJSON(a, c.method, c.path, c.body)
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), c.want) {
			t.Fatalf("%s %s = %d %s; want 200 with %s", c.method, c.path, rec.Code, rec.Body.String(), c.want)
		}
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/limit-requests/rprop_unsigned/approve", `{}`); rec.Code != http.StatusForbidden ||
		!strings.Contains(rec.Body.String(), "needs the owner's passkey") {
		t.Fatalf("unsigned approve = %d %s; want Lens's 403 and its sentence", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/limit-requests/..%2Fx/approve", `{}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("a bad request id = %d %s; want 400", rec.Code, rec.Body.String())
	}

	mu.Lock()
	defer mu.Unlock()
	want := []struct{ prefix, suffix string }{
		{"GET /v1/workspaces/", "/agents/rules-proposals "},
		{"POST /v1/workspaces/", "/agents/agt_1/rules/proposals/rprop_1/challenge "},
		{"POST /v1/workspaces/", "/agents/agt_1/rules/proposals/rprop_1/approve {\"assertion\":" + as + "}"},
		{"POST /v1/workspaces/", "/agents/agt_1/rules/proposals/rprop_1/decline "},
		{"POST /v1/workspaces/", "/agents/agt_1/rules/proposals/rprop_unsigned/approve {}"},
	}
	if len(got) != len(want) {
		t.Fatalf("Lens got %q; want %d calls", got, len(want))
	}
	for i, w := range want {
		if !strings.HasPrefix(got[i], w.prefix) || !strings.HasSuffix(got[i], w.suffix) || strings.Contains(got[i], "ws_other") {
			t.Errorf("Lens call %d = %q; want %s…%s on the session's workspace", i, got[i], w.prefix, w.suffix)
		}
	}
}
