package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

// B69.29 — a plan shared by link. The owner's switches reach Lens on the session's workspace as {"prices", "who"} and
// nothing else; a person outside Talyvor reads the plan and opens its page with no session, and neither sets a cookie;
// only the fields the page draws are passed on, whatever else Lens's answer carried; once the link is off both 404.

func TestPlanShareSwitchesReachLensWithOnlyTheirTwoKeys(t *testing.T) {
	a, calls := threadStub(t, func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, `{"share":null}`) })

	for _, body := range []string{
		`{}`,
		`{"prices":true}`,
		`{"prices":true,"who":false,"booking_codes":true}`,
		`{"prices":true,"who":false,"workspace_id":"ws-other"}`,
		`{"prices":"yes","who":false}`,
	} {
		if rec := doJSON(a, http.MethodPost, "/api/plans/pl-1/shares", body); rec.Code != http.StatusBadRequest {
			t.Fatalf("POST %s = %d %s; want 400 before Lens is asked", body, rec.Code, rec.Body.String())
		}
	}
	if n := len(calls()); n != 0 {
		t.Fatalf("a refused share reached Lens %d times", n)
	}
	for _, c := range []struct{ method, body string }{
		{http.MethodGet, ""},
		{http.MethodPost, `{"prices":false,"who":true}`},
		{http.MethodDelete, ""},
	} {
		if rec := doJSON(a, c.method, "/api/plans/pl-1/shares?workspace_id=ws-other", c.body); rec.Code != http.StatusOK {
			t.Fatalf("%s /api/plans/pl-1/shares = %d %s; want Lens's answer", c.method, rec.Code, rec.Body.String())
		}
	}
	got := calls()
	ws := sessionWorkspace(t, got[0])
	for i, want := range []threadLensCall{
		{method: http.MethodGet, path: "/v1/workspaces/" + ws + "/plans/pl-1/shares"},
		{method: http.MethodPost, path: "/v1/workspaces/" + ws + "/plans/pl-1/shares", body: `{"prices":false,"who":true}`},
		{method: http.MethodDelete, path: "/v1/workspaces/" + ws + "/plans/pl-1/shares"},
	} {
		if got[i].method != want.method || got[i].path != want.path || got[i].body != want.body || got[i].query != "" {
			t.Fatalf("Lens call %d = %+v; want %s %s with %q", i, got[i], want.method, want.path, want.body)
		}
	}
}

func TestThePageOutsideTalyvorShowsOnlyWhatTheOwnerChoseAndIsGoneOnceOff(t *testing.T) {
	const token = "sharedplantokensharedplantoken00"
	var mu sync.Mutex
	live, auths := true, []string{}
	// Lens's answer with Prices and Who is going on, and every field the page must never carry beside them.
	const lensAnswer = `{"title":"Paris for two","days":["2026-12-11","2026-12-12"],` +
		`"items":[{"day":"2026-12-11","kind":"stay","title":"Maison Verre, 2 nights","chosen":true,"price":{"amount_minor":29800,"currency":"EUR"},` +
		`"ref":"HT-REF-9931","booking_code":"BOOK-7F2Q","ticket":"TKT-0001","payment_id":"pay_123","id":"it-1","service":"harbour"}],` +
		`"totals":[{"currency":"EUR","total_minor":29800,"each_person_minor":14900,"items":1}],` +
		`"shared_by":"Maya","shared_at":"2026-12-12T09:46:00Z","updated_at":"2026-12-12T09:46:00Z",` +
		`"workspace_id":"ws-1","agent_id":"ag-1","plan_id":"pl-1","traveller":{"passport":"ends 42"},"payments":[{"id":"pay_123"}]}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		mu.Lock()
		defer mu.Unlock()
		auths = append(auths, r.Header.Get("Authorization")+r.Header.Get("Cookie"))
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path != "/v1/public/plan-shares/"+token || !live {
			w.WriteHeader(http.StatusNotFound)
			_, _ = io.WriteString(w, `{"error":"plan not found"}`)
			return
		}
		_, _ = io.WriteString(w, lensAnswer)
	}))
	t.Cleanup(srv.Close)
	dist := t.TempDir()
	if err := os.WriteFile(filepath.Join(dist, "index.html"), []byte("<!doctype html><div id=root></div>"), 0o644); err != nil {
		t.Fatal(err)
	}
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: dist, authMode: authModeDisabled}, nil)
	stranger := func(path string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		a.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil)) // no cookie, no header: a person outside Talyvor
		if c := rec.Header().Values("Set-Cookie"); len(c) != 0 {
			t.Fatalf("GET %s set a cookie: %q", path, c)
		}
		if rec.Header().Get("X-Robots-Tag") != "noindex" {
			t.Fatalf("GET %s = X-Robots-Tag %q; want noindex", path, rec.Header().Get("X-Robots-Tag"))
		}
		return rec
	}

	rec := stranger("/api/public/plans/" + token)
	body := rec.Body.String()
	if rec.Code != http.StatusOK || !strings.Contains(body, `"Paris for two"`) || !strings.Contains(body, `"amount_minor":29800`) || !strings.Contains(body, `"shared_by":"Maya"`) {
		t.Fatalf("the public read = %d %s; want the plan with what the owner chose", rec.Code, body)
	}
	for _, never := range []string{"HT-REF-9931", "BOOK-7F2Q", "TKT-0001", "pay_123", "it-1", "harbour", "ws-1", "ag-1", "pl-1", "passport", "ends 42", "traveller", "payment", "booking_code", `"ref"`, `"id"`, `"items":1`} {
		if strings.Contains(body, never) {
			t.Fatalf("the public read carries %q: %s", never, body)
		}
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("the public read = Cache-Control %q; want no-store", rec.Header().Get("Cache-Control"))
	}
	if rec = stranger("/plan/" + token); rec.Code != http.StatusOK {
		t.Fatalf("opening a live link = %d; want the page", rec.Code)
	}
	mu.Lock()
	for _, a := range auths {
		if a != "" {
			t.Fatalf("Lens was asked for the public plan with a credential or a cookie: %q", a)
		}
	}
	live = false
	mu.Unlock()

	for _, path := range []string{"/api/public/plans/" + token, "/plan/" + token, "/plan/not-a-token", "/api/public/plans/x"} {
		if rec = stranger(path); rec.Code != http.StatusNotFound {
			t.Fatalf("GET %s once off = %d; want 404", path, rec.Code)
		}
	}
	if rec = stranger("/api/public/plans/" + token); strings.Contains(rec.Body.String(), "Paris") {
		t.Fatalf("a link switched off still answers the plan: %s", rec.Body.String())
	}
}
