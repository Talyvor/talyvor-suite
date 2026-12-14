package main

import (
	"io"
	"net/http"
	"testing"
)

// B68.107 — the phone's Connect an agent (B68.61) reaches Lens B68.60's routes on the session's own workspace with
// exactly the fields it sent, and Lens's answer comes back as it is, never stored.
func TestAgentConnectsReachTheSessionsOwnWorkspaceWithExactlyTheirFields(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	for _, c := range []struct{ path, body, lens string }{
		{"/api/agent-connects/read", `{"code":"talyvor-agent-v1:abc"}`, "/v1/workspaces/ws-person/agent-connects/read"},
		{"/api/agent-connects", `{"code":"talyvor-agent-v1:abc","assertion":{"credential_id":"Y3I","signature":"c2ln"}}`, "/v1/workspaces/ws-person/agent-connects"},
	} {
		rec := chatCall(a, "person-sid", http.MethodPost, c.path, c.body)
		got := l.requests()
		if len(got) == 0 {
			t.Fatalf("POST %s = %d and never reached Lens", c.path, rec.Code)
		}
		s := got[len(got)-1]
		if s.method != http.MethodPost || s.uri != c.lens || s.auth != "Bearer jwt-for-ws-person" || s.body != c.body {
			t.Errorf("POST %s reached Lens as %s %s on %q with %q, want POST %s on the person's token with exactly its fields",
				c.path, s.method, s.uri, s.auth, s.body, c.lens)
		}
		if rec.Code != http.StatusCreated || rec.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("POST %s = %d Cache-Control %q, want Lens's answer as it is and no-store", c.path, rec.Code, rec.Header().Get("Cache-Control"))
		}
	}
}

// B68.107 — a role session gets 403 and never reaches Lens; a body with anything beyond the route's fields (a
// workspace of its own choosing included) is refused here; Lens's refusals reach the phone as they are, no-store.
func TestAgentConnectsRefuseOtherSessionsAndOtherFieldsAndPassLensRefusals(t *testing.T) {
	l := newChatLens(t)
	l.answer["POST /v1/workspaces/ws-person/agent-connects"] = func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusGone)
		_, _ = io.WriteString(w, `{"error":"economy: agent code expired"}`)
	}
	a := chatApp(t, l)
	for _, path := range []string{"/api/agent-connects/read", "/api/agent-connects"} {
		if rec := chatCall(a, "role-sid", http.MethodPost, path, `{"code":"c"}`); rec.Code != http.StatusForbidden || len(l.requests()) != 0 || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("a role session on %s = %d and reached Lens %d times, want 403, no-store and never", path, rec.Code, len(l.requests()))
		}
	}
	for _, c := range []struct{ path, body string }{
		{"/api/agent-connects/read", `{"code":"c","workspace_id":"ws-other"}`},
		{"/api/agent-connects/read", `{}`},
		{"/api/agent-connects", `{"code":"c"}`},
		{"/api/agent-connects", `{"code":"c","assertion":{"signature":"c2ln"},"asks":[{"kind":"balance"}]}`},
	} {
		if rec := chatCall(a, "person-sid", http.MethodPost, c.path, c.body); rec.Code != http.StatusBadRequest || len(l.requests()) != 0 {
			t.Fatalf("POST %s %s = %d and reached Lens %d times, want 400 and never", c.path, c.body, rec.Code, len(l.requests()))
		}
	}
	rec := chatCall(a, "person-sid", http.MethodPost, "/api/agent-connects", `{"code":"c","assertion":{"signature":"c2ln"}}`)
	if rec.Code != http.StatusGone || rec.Body.String() != `{"error":"economy: agent code expired"}` || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("an expired code = %d %q Cache-Control %q, want Lens's 410 as it is and no-store", rec.Code, rec.Body.String(), rec.Header().Get("Cache-Control"))
	}
}
