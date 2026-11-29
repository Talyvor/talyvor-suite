package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// B28.471 — a fund request the owner's SDK filed (Lens B28.73) is read, approved and declined on the session's own
// token, and nothing the browser sends reaches Lens's approve or decline: a person signed in decides, with no body.
func TestB28471FundRequestRoutesRelayToLens(t *testing.T) {
	var mu sync.Mutex
	got := map[string]string{}
	bearer := map[string]string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		mu.Lock()
		got[r.Method+" "+r.URL.Path] = string(raw)
		bearer[r.Method+" "+r.URL.Path] = r.Header.Get("Authorization")
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"afr_1","agent_id":"agt_1","amount_ulxc":5000000,"status":"pending"}`))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	for _, c := range []struct{ method, path, body, lens string }{
		{http.MethodGet, "/api/fund-requests/afr_1", "", "GET /agents/fund-requests/afr_1"},
		{http.MethodPost, "/api/fund-requests/afr_1/approve", `{"amount_ulxc":9}`, "POST /agents/fund-requests/afr_1/approve"},
		{http.MethodPost, "/api/fund-requests/afr_1/decline", `{"amount_ulxc":9}`, "POST /agents/fund-requests/afr_1/decline"},
	} {
		rec := doJSON(a, c.method, c.path, c.body)
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"afr_1"`) {
			t.Fatalf("%s %s = %d %s, want Lens's request back", c.method, c.path, rec.Code, rec.Body.String())
		}
		mu.Lock()
		body, found, auth := "", false, ""
		for p, b := range got {
			if strings.HasPrefix(p, strings.Fields(c.lens)[0]+" /v1/workspaces/") && strings.HasSuffix(p, strings.Fields(c.lens)[1]) {
				body, found, auth = b, true, bearer[p]
			}
		}
		mu.Unlock()
		if !found {
			t.Fatalf("%s %s never reached Lens's %s; Lens saw %v", c.method, c.path, c.lens, got)
		}
		if body != "" {
			t.Errorf("%s %s sent Lens %q, want no body", c.method, c.path, body)
		}
		if !strings.HasPrefix(auth, "Bearer ") {
			t.Errorf("%s %s reached Lens without the session's token", c.method, c.path)
		}
	}

	if rec := doJSON(a, http.MethodGet, "/api/fund-requests/afr_1/approve", ""); rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("GET on approve = %d, want 405", rec.Code)
	}
	if rec := doJSON(a, http.MethodPost, "/api/fund-requests/a..b/approve", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("an id with .. = %d, want 400", rec.Code)
	}
}

// B28.478 — once the workspace holds a key, Lens approves a fund request only with an assertion over its challenge
// (Lens B50.67). The BFF relays the challenge with no body, and approve forwards the assertion alone: an amount or an
// agent the browser adds never reaches Lens. Decline still sends nothing.
func TestB28478FundRequestApproveForwardsOnlyTheAssertion(t *testing.T) {
	var mu sync.Mutex
	got := map[string]string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		mu.Lock()
		got[r.Method+" "+r.URL.Path[strings.Index(r.URL.Path, "/agents/"):]] = string(raw)
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"afr_1","challenge":"Y2g","allow_credentials":["Y3JlZDE"]}`))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	if rec := doJSON(a, http.MethodPost, "/api/fund-requests/afr_1/challenge", `{"amount_ulxc":9}`); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"challenge":"Y2g"`) {
		t.Fatalf("challenge = %d %s, want Lens's challenge back", rec.Code, rec.Body.String())
	}
	signed := `{"assertion":{"credential_id":"Y3JlZDE","client_data_json":"Y2Q","authenticator_data":"YWQ","signature":"c2ln","extra":"x"},"amount_ulxc":9,"agent_id":"agt_2"}`
	if rec := doJSON(a, http.MethodPost, "/api/fund-requests/afr_1/approve", signed); rec.Code != http.StatusOK {
		t.Fatalf("approve = %d %s", rec.Code, rec.Body.String())
	}
	doJSON(a, http.MethodPost, "/api/fund-requests/afr_1/decline", signed)

	mu.Lock()
	defer mu.Unlock()
	if b, ok := got["POST /agents/fund-requests/afr_1/challenge"]; !ok || b != "" {
		t.Errorf("challenge reached Lens %v with body %q, want once with no body", ok, b)
	}
	want := `{"assertion":{"credential_id":"Y3JlZDE","client_data_json":"Y2Q","authenticator_data":"YWQ","signature":"c2ln"}}`
	if b := got["POST /agents/fund-requests/afr_1/approve"]; b != want {
		t.Errorf("approve sent Lens %q, want only the assertion %q", b, want)
	}
	if b := got["POST /agents/fund-requests/afr_1/decline"]; b != "" {
		t.Errorf("decline sent Lens %q, want no body", b)
	}
}
