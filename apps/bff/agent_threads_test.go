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

// B68.6 — Talyvor Chat's routes pass to Lens's B68.2 to B68.5 routes on the session's workspace with its token, and
// only the keys each Lens route takes reach it. The stub answers as lens #1294 (head b313f5c4) does.

type threadLensCall struct{ method, path, query, auth, body string }

func threadStub(t *testing.T, answer func(w http.ResponseWriter, r *http.Request)) (*app, func() []threadLensCall) {
	t.Helper()
	var mu sync.Mutex
	var got []threadLensCall
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		mu.Lock()
		got = append(got, threadLensCall{r.Method, r.URL.Path, r.URL.RawQuery, r.Header.Get("Authorization"), string(raw)})
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		answer(w, r)
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)
	return a, func() []threadLensCall {
		mu.Lock()
		defer mu.Unlock()
		return append([]threadLensCall(nil), got...)
	}
}

// sessionWorkspace is the workspace in the path of Lens's first call, and checks it carried the session's token.
func sessionWorkspace(t *testing.T, c threadLensCall) string {
	t.Helper()
	ws := strings.Split(strings.TrimPrefix(c.path, "/v1/workspaces/"), "/")[0]
	if ws == "" || ws == "ws-other" || c.auth != "Bearer jwt-for-"+ws {
		t.Fatalf("Lens was asked %s with %q, want the session's workspace and its own token", c.path, c.auth)
	}
	return ws
}

func TestChatsPassesLensChatListOnTheSessionsWorkspace(t *testing.T) {
	list := `{"chats":[{"kind":"agent","id":"ag-1","name":"Scout","waiting":1,"unread":2,"preview":"Needs your yes · €412.00"},{"kind":"help","id":"help","name":"Talyvor Help"}]}`
	a, calls := threadStub(t, func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, list) })

	rec := doJSON(a, http.MethodGet, "/api/chats?workspace_id=ws-other", "")
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != list {
		t.Fatalf("GET /api/chats = %d %s, want Lens's list as it answered", rec.Code, rec.Body.String())
	}
	got := calls()
	if len(got) != 1 {
		t.Fatalf("Lens received %d calls, want 1", len(got))
	}
	ws := sessionWorkspace(t, got[0])
	if got[0].method != http.MethodGet || got[0].path != "/v1/workspaces/"+ws+"/chats" || got[0].query != "" {
		t.Fatalf("Lens received %+v, want GET /v1/workspaces/%s/chats with no query", got[0], ws)
	}
	if rec = doJSON(a, http.MethodPost, "/api/chats", `{}`); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST /api/chats = %d, want 405", rec.Code)
	}
}

func TestAgentThreadPassesOnlyCursorAndLimit(t *testing.T) {
	page := `{"items":[{"kind":"message","author":"owner","body":"hi"}],"next_cursor":"c2"}`
	a, calls := threadStub(t, func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, page) })

	rec := doJSON(a, http.MethodGet, "/api/agents/ag-1/thread?cursor=c1&limit=20&workspace_id=ws-other&user_id=u9", "")
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != page {
		t.Fatalf("GET thread = %d %s, want Lens's page", rec.Code, rec.Body.String())
	}
	got := calls()
	ws := sessionWorkspace(t, got[0])
	if got[0].path != "/v1/workspaces/"+ws+"/agents/ag-1/thread" || got[0].query != "cursor=c1&limit=20" {
		t.Fatalf("Lens received %s?%s, want …/agents/ag-1/thread?cursor=c1&limit=20 and no other key", got[0].path, got[0].query)
	}
}

func TestAgentMessagesReadsAPageAndSendsOnlyTheBody(t *testing.T) {
	a, calls := threadStub(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			w.WriteHeader(http.StatusCreated)
			_, _ = io.WriteString(w, `{"id":"m-1","author":"owner","body":"Book the van"}`)
			return
		}
		_, _ = io.WriteString(w, `{"messages":[],"next_cursor":""}`)
	})

	if rec := doJSON(a, http.MethodGet, "/api/agents/ag-1/messages?limit=5&author=agent", ""); rec.Code != http.StatusOK {
		t.Fatalf("GET messages = %d %s, want 200", rec.Code, rec.Body.String())
	}
	// A key Lens must not get — who wrote it, another workspace, another agent — is dropped, never sent.
	rec := doJSON(a, http.MethodPost, "/api/agents/ag-1/messages",
		`{"body":"Book the van","author":"agent","workspace_id":"ws-other","agent_id":"ag-2"}`)
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"id":"m-1"`) {
		t.Fatalf("POST messages = %d %s, want Lens's 201 and its message", rec.Code, rec.Body.String())
	}
	got := calls()
	if len(got) != 2 {
		t.Fatalf("Lens received %d calls, want 2", len(got))
	}
	ws := sessionWorkspace(t, got[0])
	want := "/v1/workspaces/" + ws + "/agents/ag-1/messages"
	if got[0].method != http.MethodGet || got[0].path != want || got[0].query != "limit=5" {
		t.Fatalf("Lens received %+v, want GET %s?limit=5", got[0], want)
	}
	if got[1].method != http.MethodPost || got[1].path != want || got[1].body != `{"body":"Book the van"}` {
		t.Fatalf("Lens received %+v, want POST %s with only {\"body\"}", got[1], want)
	}
	if rec = doJSON(a, http.MethodPost, "/api/agents/ag-1/messages", `{"text":"hi"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("POST without a body key = %d, want 400 before Lens is asked", rec.Code)
	}
	if n := len(calls()); n != 2 {
		t.Fatalf("Lens received %d calls, want still 2", n)
	}
}

func TestAgentThreadReadSendsNothingAndRelaysLensRefusal(t *testing.T) {
	a, calls := threadStub(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "/agents/ag-key/") {
			w.WriteHeader(http.StatusForbidden)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "an agent's key cannot use the owner's routes"})
			return
		}
		_, _ = io.WriteString(w, `{"agent_id":"ag-1","read_at":"2026-11-30T17:00:00Z"}`)
	})

	rec := doJSON(a, http.MethodPost, "/api/agents/ag-1/read", `{"user_id":"u9","read_at":"2030-01-01T00:00:00Z"}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"read_at"`) {
		t.Fatalf("POST read = %d %s, want Lens's read marker", rec.Code, rec.Body.String())
	}
	got := calls()
	ws := sessionWorkspace(t, got[0])
	if got[0].method != http.MethodPost || got[0].path != "/v1/workspaces/"+ws+"/agents/ag-1/read" || got[0].body != "" {
		t.Fatalf("Lens received %+v, want POST …/agents/ag-1/read with no body", got[0])
	}
	if rec = doJSON(a, http.MethodPost, "/api/agents/ag-key/read", ""); rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "owner's routes") {
		t.Fatalf("a refused read = %d %s, want Lens's 403 and its sentence", rec.Code, rec.Body.String())
	}
}

// B69.45 — an answer to the agent's question passes to Lens's B69.44 route on the session's workspace, as {"answer"}
// alone; a body with no answer is refused before Lens is asked.
func TestAnAnswerToTheAgentsQuestionPassesOnlyTheAnswer(t *testing.T) {
	a, calls := threadStub(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"questions":{"id":"7"},"message":{"id":"m-1"}}`)
	})
	if rec := doJSON(a, http.MethodPost, "/api/agents/ag-1/questions/12/answer", `{"answer":1,"workspace_id":"ws-other","by":"someone"}`); rec.Code != http.StatusOK {
		t.Fatalf("POST an answer = %d %s, want Lens's 200", rec.Code, rec.Body.String())
	}
	got := calls()
	if len(got) != 1 {
		t.Fatalf("Lens received %d calls, want 1", len(got))
	}
	ws := sessionWorkspace(t, got[0])
	if got[0].method != http.MethodPost || got[0].path != "/v1/workspaces/"+ws+"/agents/ag-1/questions/12/answer" || got[0].body != `{"answer":1}` {
		t.Fatalf("Lens call = %+v, want POST …/agents/ag-1/questions/12/answer with {\"answer\":1}", got[0])
	}
	for _, body := range []string{`{}`, `{"answer":-1}`, `{"answer":"Two of us"}`} {
		if rec := doJSON(a, http.MethodPost, "/api/agents/ag-1/questions/12/answer", body); rec.Code != http.StatusBadRequest {
			t.Fatalf("POST %s = %d, want 400 before Lens is asked", body, rec.Code)
		}
	}
	if rec := doJSON(a, http.MethodGet, "/api/agents/ag-1/questions/12/answer", ""); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET = %d, want 405", rec.Code)
	}
	if n := len(calls()); n != 1 {
		t.Fatalf("Lens received %d calls, want still 1", n)
	}
}
