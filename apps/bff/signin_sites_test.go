package main

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

// B68.89 — Sign in with Talyvor on the web. The page's wait reaches Lens with no credential, the request id only in
// Lens's path and the wait token only in the body, and nothing that is not shaped like them is sent on; a business's
// sites reach Lens on the session's workspace with only the three fields Lens reads.

func TestSignInWaitReachesLensWithNoCredentialAndTheTokenOnlyInTheBody(t *testing.T) {
	const answer = `{"status":"approved","redirect_to":"https://shop.test/cb?code=c1&state=s1"}`
	a, calls := threadStub(t, func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, answer) })
	const id, wait = "sir_AAAAAAAAAAAAAAAAAAAAAA", "siw_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"

	for _, body := range []string{
		`{}`,
		`{"request_id":"` + id + `"}`,
		`{"request_id":"../../v1/workspaces","wait":"` + wait + `"}`,
		`{"request_id":"sir_a/b","wait":"` + wait + `"}`,
		`{"request_id":"` + id + `","wait":"not-a-wait-token"}`,
	} {
		if rec := doJSON(a, http.MethodPost, "/api/public/signin/wait", body); rec.Code != http.StatusNotFound {
			t.Fatalf("POST %s = %d %s; want 404 before Lens is asked", body, rec.Code, rec.Body.String())
		}
	}
	if n := len(calls()); n != 0 {
		t.Fatalf("a malformed wait reached Lens %d times", n)
	}

	rec := doJSON(a, http.MethodPost, "/api/public/signin/wait", `{"request_id":"`+id+`","wait":"`+wait+`","workspace_id":"ws-other"}`)
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != answer {
		t.Fatalf("POST /api/public/signin/wait = %d %s; want Lens's answer", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("the wait = Cache-Control %q; want no-store", rec.Header().Get("Cache-Control"))
	}
	got := calls()
	if len(got) != 1 {
		t.Fatalf("Lens received %d calls, want 1", len(got))
	}
	c := got[0]
	if c.method != http.MethodPost || c.path != "/signin/requests/"+id+"/wait" || c.query != "" || c.auth != "" || c.body != `{"wait":"`+wait+`"}` {
		t.Fatalf("Lens received %+v; want POST /signin/requests/%s/wait with no credential and only {\"wait\"}", c, id)
	}
	if strings.Contains(c.path, wait) {
		t.Fatalf("the wait token reached Lens in the address: %s", c.path)
	}
}

func TestSignInSitesReachLensOnTheSessionsWorkspaceWithOnlyTheirFields(t *testing.T) {
	a, calls := threadStub(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodDelete:
			w.WriteHeader(http.StatusNoContent)
		case http.MethodPost:
			w.WriteHeader(http.StatusCreated)
			_, _ = io.WriteString(w, `{"client_id":"sis_1","name":"Shop","redirect_uris":["https://shop.test/cb"],"test":true}`)
		default:
			_, _ = io.WriteString(w, `{"sites":[],"real_sites":false}`)
		}
	})

	if rec := doJSON(a, http.MethodGet, "/api/signin-sites?workspace_id=ws-other", ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"real_sites":false`) {
		t.Fatalf("GET /api/signin-sites = %d %s; want Lens's list", rec.Code, rec.Body.String())
	}
	rec := doJSON(a, http.MethodPost, "/api/signin-sites", `{"name":"Shop","logo_url":"https://shop.test/logo.png","redirect_uris":["https://shop.test/cb"],"workspace_id":"ws-other","real":true}`)
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"client_id":"sis_1"`) {
		t.Fatalf("POST /api/signin-sites = %d %s; want Lens's 201 and the site", rec.Code, rec.Body.String())
	}
	if rec = doJSON(a, http.MethodDelete, "/api/signin-sites/sis_1", ""); rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE /api/signin-sites/sis_1 = %d %s; want 204", rec.Code, rec.Body.String())
	}
	got := calls()
	ws := sessionWorkspace(t, got[0])
	for i, want := range []threadLensCall{
		{method: http.MethodGet, path: "/v1/workspaces/" + ws + "/signin-sites"},
		{method: http.MethodPost, path: "/v1/workspaces/" + ws + "/signin-sites", body: `{"logo_url":"https://shop.test/logo.png","name":"Shop","redirect_uris":["https://shop.test/cb"]}`},
		{method: http.MethodDelete, path: "/v1/workspaces/" + ws + "/signin-sites/sis_1"},
	} {
		if got[i].method != want.method || got[i].path != want.path || got[i].body != want.body || got[i].query != "" || got[i].auth != "Bearer jwt-for-"+ws {
			t.Fatalf("Lens call %d = %+v; want %s %s with %q on the session's token", i, got[i], want.method, want.path, want.body)
		}
	}
}
