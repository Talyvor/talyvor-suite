package main

import (
	"io"
	"net/http"
	"testing"
)

// B69.28 — the service routes pass to Lens's B69.1 routes on the session's workspace with its token, and only the keys
// each Lens route takes reach it; Lens's refusal of a widening without a signature comes back as it is.

func TestServicesPassOnTheSessionsWorkspaceWithOnlyTheirKeys(t *testing.T) {
	a, calls := threadStub(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodDelete {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		_, _ = io.WriteString(w, `{"services":[]}`)
	})
	assertion := `"assertion":{"credential_id":"c1","client_data_json":"d","authenticator_data":"a","signature":"s"}`
	for _, c := range []struct {
		method, path, body string
		code               int
	}{
		{http.MethodGet, "/api/services?workspace_id=ws-other", "", http.StatusOK},
		{http.MethodPost, "/api/services/duffel/tell-me-when", `{"workspace_id":"ws-other"}`, http.StatusOK},
		{http.MethodGet, "/api/agents/ag-1/services", "", http.StatusOK},
		{http.MethodPost, "/api/agents/ag-1/services/sandbox/challenge", `{"abilities":["search"],"limit_minor":30000,"currency":"EUR","agent_id":"ag-2"}`, http.StatusOK},
		{http.MethodPut, "/api/agents/ag-1/services/sandbox/connection", `{"abilities":["search"],"limit_minor":30000,"currency":"EUR",` + assertion + `,"revoked_at":null}`, http.StatusOK},
		{http.MethodPut, "/api/agents/ag-1/services/sandbox/connection", `{"abilities":["search"],"limit_minor":10000,"currency":"EUR"}`, http.StatusOK},
		{http.MethodDelete, "/api/agents/ag-1/services/sandbox/connection", "", http.StatusNoContent},
	} {
		if rec := doJSON(a, c.method, c.path, c.body); rec.Code != c.code {
			t.Fatalf("%s %s = %d %s, want Lens's %d", c.method, c.path, rec.Code, rec.Body.String(), c.code)
		}
	}
	got := calls()
	if len(got) != 7 {
		t.Fatalf("Lens received %d calls, want 7", len(got))
	}
	base := "/v1/workspaces/" + sessionWorkspace(t, got[0])
	want := []threadLensCall{
		{method: http.MethodGet, path: base + "/services"},
		{method: http.MethodPost, path: base + "/services/duffel/tell-me-when"},
		{method: http.MethodGet, path: base + "/agents/ag-1/services"},
		{method: http.MethodPost, path: base + "/agents/ag-1/services/sandbox/challenge", body: `{"abilities":["search"],"limit_minor":30000,"currency":"EUR"}`},
		{method: http.MethodPut, path: base + "/agents/ag-1/services/sandbox", body: `{"abilities":["search"],"limit_minor":30000,"currency":"EUR",` + assertion + `}`},
		{method: http.MethodPut, path: base + "/agents/ag-1/services/sandbox", body: `{"abilities":["search"],"limit_minor":10000,"currency":"EUR"}`},
		{method: http.MethodDelete, path: base + "/agents/ag-1/services/sandbox"},
	}
	for i, w := range want {
		if got[i].method != w.method || got[i].path != w.path || got[i].query != w.query || got[i].body != w.body {
			t.Fatalf("Lens call %d = %+v, want %s %s with %q", i, got[i], w.method, w.path, w.body)
		}
	}
}

func TestAWideningLensRefusesUnsignedComesBackRefused(t *testing.T) {
	a, calls := threadStub(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		_, _ = io.WriteString(w, `{"error":"economy: passkey required"}`)
	})
	rec := doJSON(a, http.MethodPut, "/api/agents/ag-1/services/sandbox/connection", `{"abilities":["search"],"limit_minor":60000,"currency":"EUR"}`)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("an unsigned widening Lens refused = %d %s, want Lens's 403", rec.Code, rec.Body.String())
	}
	if got := calls(); len(got) != 1 || got[0].body != `{"abilities":["search"],"limit_minor":60000,"currency":"EUR"}` {
		t.Fatalf("Lens received %+v, want the one unsigned PUT as it was sent, with no assertion made up", got)
	}
	if rec := doJSON(a, http.MethodPatch, "/api/agents/ag-1/services/sandbox/connection", `{}`); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("PATCH a connection = %d, want 405", rec.Code)
	}
	if n := len(calls()); n != 1 {
		t.Fatalf("Lens received %d calls, want still 1", n)
	}
}
