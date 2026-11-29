package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// B28.42 — the note for the record reaches Lens (B28.317) with either decision: on approve beside always_allow, and on
// deny beside the reason the agent is told. Lens records who decided from the session, never from this body.
func TestDecisionNoteReachesLensOnApproveAndDeny(t *testing.T) {
	var mu sync.Mutex
	got := map[string]string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		mu.Lock()
		got[r.URL.Path[strings.LastIndex(r.URL.Path[:strings.LastIndex(r.URL.Path, "/")], "/")+1:]] = string(raw)
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"approved"}`))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	for path, body := range map[string]string{
		"/api/agents/approvals/ap_1/approve": `{"note":"agreed on the call"}`,
		"/api/agents/approvals/ap_2/deny":    `{"reason":"not this month","note":"over budget for Q4"}`,
	} {
		if rec := doJSON(a, http.MethodPost, path, body); rec.Code != http.StatusOK {
			t.Fatalf("%s = %d %s", path, rec.Code, rec.Body.String())
		}
	}
	mu.Lock()
	defer mu.Unlock()
	if got["ap_1/approve"] != `{"note":"agreed on the call"}` {
		t.Errorf("approve: Lens got %q, want the note", got["ap_1/approve"])
	}
	if got["ap_2/deny"] != `{"reason":"not this month","note":"over budget for Q4"}` {
		t.Errorf("deny: Lens got %q, want the reason and the note", got["ap_2/deny"])
	}
}
