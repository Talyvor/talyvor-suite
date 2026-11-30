package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// B28.480 — once the workspace has a passkey or the phone's key, Lens creates a schedule, applies an edit that lets it
// pay more and resumes one only with an assertion over the challenge for that same body (Lens B28.477). The BFF relays
// the three challenges with the body the act is then sent (never an assertion), and forwards the assertion on the act
// itself. Pausing still sends nothing.
func TestB28480ScheduleChallengesAndAssertionsReachLens(t *testing.T) {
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
		_, _ = w.Write([]byte(`{"id":"sch_1","challenge":"Y2g","allow_credentials":["Y3JlZDE"]}`))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	assertion := `{"credential_id":"Y3JlZDE","client_data_json":"Y2Q","authenticator_data":"YWQ","signature":"c2ln"}`
	create := `{"to_agent_id":"agt_2","to_listing_id":"","to_payee_id":"","amount_ulxc":5000000,"amount_minor":0,"currency":"","memo":"rent","every":"week","first_run_at":null,"end_at":null}`
	edit := `{"to_agent_id":"agt_3","amount_ulxc":9000000,"every":"day","memo":"rent"}`
	for _, c := range []struct{ path, body string }{
		{"/api/agents/agt_1/schedule-challenge", create[:len(create)-1] + `,"assertion":` + assertion + `}`},
		{"/api/agents/agt_1/schedules", create[:len(create)-1] + `,"assertion":` + assertion + `}`},
		{"/api/agents/schedules/sch_1/edit-challenge", edit[:len(edit)-1] + `,"assertion":` + assertion + `}`},
		{"/api/agents/schedules/sch_1/edit", edit[:len(edit)-1] + `,"assertion":` + assertion + `}`},
		{"/api/agents/schedules/sch_1/resume-challenge", `{"assertion":` + assertion + `}`},
		{"/api/agents/schedules/sch_1/resume", `{"assertion":` + assertion + `}`},
		{"/api/agents/schedules/sch_1/pause", `{"assertion":` + assertion + `}`},
	} {
		if rec := doJSON(a, http.MethodPost, c.path, c.body); rec.Code != http.StatusOK {
			t.Fatalf("%s = %d %s", c.path, rec.Code, rec.Body.String())
		}
	}

	mu.Lock()
	defer mu.Unlock()
	for key, want := range map[string]string{
		"POST /agents/agt_1/schedules/challenge":        create,
		"POST /agents/agt_1/schedules":                  create[:len(create)-1] + `,"assertion":` + assertion + `}`,
		"POST /agents/schedules/sch_1/challenge":        `{"to_agent_id":"agt_3","amount_ulxc":9000000,"memo":"rent","every":"day"}`,
		"PATCH /agents/schedules/sch_1":                 `{"to_agent_id":"agt_3","amount_ulxc":9000000,"memo":"rent","every":"day","assertion":` + assertion + `}`,
		"POST /agents/schedules/sch_1/resume/challenge": "",
		"POST /agents/schedules/sch_1/resume":           `{"assertion":` + assertion + `}`,
		"POST /agents/schedules/sch_1/pause":            "",
	} {
		if b, ok := got[key]; !ok || b != want {
			t.Errorf("%s reached Lens %v with %q, want %q", key, ok, b, want)
		}
	}
}
