package main

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// B69.27 — the plan, compare and attachment routes pass to Lens's B69.3 and B69.5 routes on the session's workspace
// with its token, and only the keys each Lens route takes reach it.

func TestPlansPassOnTheSessionsWorkspaceWithOnlyTheirKeys(t *testing.T) {
	a, calls := threadStub(t, func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, `{"id":"pl-1","items":[]}`) })

	for _, c := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/plans?workspace_id=ws-other&agent_id=ag-2", ""},
		{http.MethodGet, "/api/plans/pl-1", ""},
		{http.MethodPatch, "/api/plans/pl-1/items/it-2", `{"state":"chosen","price":{"amount_minor":1},"workspace_id":"ws-other"}`},
		{http.MethodGet, "/api/plans/pl-1/compare?a=it-1&b=it-2&workspace_id=ws-other", ""},
	} {
		if rec := doJSON(a, c.method, c.path, c.body); rec.Code != http.StatusOK {
			t.Fatalf("%s %s = %d %s, want Lens's 200", c.method, c.path, rec.Code, rec.Body.String())
		}
	}
	got := calls()
	if len(got) != 4 {
		t.Fatalf("Lens received %d calls, want 4", len(got))
	}
	ws := sessionWorkspace(t, got[0])
	base := "/v1/workspaces/" + ws
	want := []threadLensCall{
		{method: http.MethodGet, path: base + "/plans"},
		{method: http.MethodGet, path: base + "/plans/pl-1"},
		{method: http.MethodPatch, path: base + "/plans/pl-1/items/it-2", body: `{"state":"chosen"}`},
		{method: http.MethodGet, path: base + "/plans/pl-1/compare", query: "a=it-1&b=it-2"},
	}
	for i, w := range want {
		if got[i].method != w.method || got[i].path != w.path || got[i].query != w.query || got[i].body != w.body {
			t.Fatalf("Lens call %d = %+v, want %s %s?%s with %q", i, got[i], w.method, w.path, w.query, w.body)
		}
	}
	if rec := doJSON(a, http.MethodPatch, "/api/plans/pl-1/items/it-2", `{"state":"booked"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("PATCH with a state Lens has no such thing as = %d, want 400 before Lens is asked", rec.Code)
	}
	if rec := doJSON(a, http.MethodPost, "/api/plans", `{}`); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST /api/plans = %d, want 405: an agent makes a plan, the apps never do", rec.Code)
	}
	if n := len(calls()); n != 4 {
		t.Fatalf("Lens received %d calls, want still 4", n)
	}
}

func TestAMessageCarriesItsAttachmentsAndLinksOnlyWhenItHasThem(t *testing.T) {
	a, calls := threadStub(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"id":"m-1"}`)
	})
	if rec := doJSON(a, http.MethodPost, "/api/agents/ag-1/messages", `{"attachments":["at-1"],"links":["https://example.com/a"],"author":"agent"}`); rec.Code != http.StatusCreated {
		t.Fatalf("POST a photo and a link with no words = %d %s, want Lens's 201", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/ag-1/messages", `{"body":"Paris for two","attachments":[]}`); rec.Code != http.StatusCreated {
		t.Fatalf("POST words = %d %s, want Lens's 201", rec.Code, rec.Body.String())
	}
	got := calls()
	if len(got) != 2 || got[0].body != `{"attachments":["at-1"],"body":"","links":["https://example.com/a"]}` || got[1].body != `{"body":"Paris for two"}` {
		t.Fatalf("Lens received %+v, want the attachments and links only on the message that has them", got)
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/ag-1/messages", `{"links":[]}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("POST with nothing in it = %d, want 400 before Lens is asked", rec.Code)
	}
}

func TestAttachmentsPassTheFileAndBringBackOnlyAPhotoOrAPDF(t *testing.T) {
	photo := []byte("\xff\xd8\xff\xdbjpeg bytes")
	a, calls := threadStub(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPost:
			w.WriteHeader(http.StatusCreated)
			_, _ = io.WriteString(w, `{"id":"at-1","kind":"photo","type":"image/jpeg","bytes":13}`)
		case strings.HasSuffix(r.URL.Path, "/at-1"):
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write(photo)
		case strings.HasSuffix(r.URL.Path, "/at-page"):
			w.Header().Set("Content-Type", "text/html")
			_, _ = io.WriteString(w, "<script>alert(1)</script>")
		default:
			w.WriteHeader(http.StatusNotFound)
			_, _ = io.WriteString(w, `{"error":"no such attachment"}`)
		}
	})

	up := httptest.NewRequest(http.MethodPost, "/api/agents/ag-1/attachments", bytes.NewReader(photo))
	up.Header.Set("Content-Type", "image/jpeg")
	rec := httptest.NewRecorder()
	a.mux.ServeHTTP(rec, up)
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"id":"at-1"`) {
		t.Fatalf("POST attachment = %d %s, want Lens's 201 and its id", rec.Code, rec.Body.String())
	}
	got := calls()
	ws := sessionWorkspace(t, got[0])
	if got[0].path != "/v1/workspaces/"+ws+"/agents/ag-1/attachments" || got[0].body != string(photo) {
		t.Fatalf("Lens received %+v, want the file's bytes as they were sent", got[0])
	}

	big := httptest.NewRequest(http.MethodPost, "/api/agents/ag-1/attachments", bytes.NewReader(make([]byte, attachmentMaxBytes+1)))
	rec = httptest.NewRecorder()
	a.mux.ServeHTTP(rec, big)
	if rec.Code != http.StatusRequestEntityTooLarge || len(calls()) != 1 {
		t.Fatalf("POST 10 MB and a byte = %d after %d calls, want 413 before Lens is asked", rec.Code, len(calls()))
	}

	rec = doJSON(a, http.MethodGet, "/api/agents/ag-1/attachments/at-1/file", "")
	if rec.Code != http.StatusOK || rec.Body.String() != string(photo) || rec.Header().Get("Content-Type") != "image/jpeg" ||
		rec.Header().Get("X-Content-Type-Options") != "nosniff" || !strings.Contains(rec.Header().Get("Content-Security-Policy"), "sandbox") ||
		rec.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("GET photo = %d %q %v, want the photo as Lens kept it, nosniff, sandboxed and never cached", rec.Code, rec.Body.String(), rec.Header())
	}
	if rec = doJSON(a, http.MethodGet, "/api/agents/ag-1/attachments/at-page/file", ""); rec.Code != http.StatusBadGateway || strings.Contains(rec.Body.String(), "script") {
		t.Fatalf("GET a page = %d %q, want 502 and nothing of it passed on", rec.Code, rec.Body.String())
	}
	if rec = doJSON(a, http.MethodGet, "/api/agents/ag-1/attachments/at-gone/file", ""); rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "no such attachment") {
		t.Fatalf("GET a missing one = %d %q, want Lens's 404 and its words", rec.Code, rec.Body.String())
	}
}
