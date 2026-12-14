package main

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

// marketShareTestRef is a reference of the shape Lens gives out.
const marketShareTestRef = "mls_0123456789abcdef0123456789abcdef"

// marketShareLens is a chat Lens that also mints the session key a use runs on.
func marketShareLens(t *testing.T) *chatLens {
	l := newChatLens(t)
	l.answer["POST "+lensSessionKeyPath] = func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"key":"sk-person","expires_at":"`+time.Now().Add(time.Hour).UTC().Format(time.RFC3339)+`"}`)
	}
	return l
}

// B68.108 — sharing a listing, reading its card and hiring from it reach Lens B68.62's routes on the session's own
// workspace with exactly the fields sent, the use on the session key as the listing's own use, and Lens's answer
// comes back as it is, never stored.
func TestMarketSharesReachTheSessionsOwnWorkspaceExactly(t *testing.T) {
	l := marketShareLens(t)
	a := chatApp(t, l)
	for _, c := range []struct{ method, path, body, lens, auth string }{
		{http.MethodPost, "/api/marketplace/shares", `{"listing_id":"lst_1"}`, "/v1/workspaces/ws-person/marketplace/shares", "Bearer jwt-for-ws-person"},
		{http.MethodGet, "/api/marketplace/shares/" + marketShareTestRef, ``, "/v1/workspaces/ws-person/marketplace/shares/" + marketShareTestRef, "Bearer jwt-for-ws-person"},
		{http.MethodPost, "/api/marketplace/shares/" + marketShareTestRef + "/use", `{"version":2,"model":"claude-x","input":"plan my week","variables":{"tone":"brief"}}`,
			"/v1/workspaces/ws-person/marketplace/shares/" + marketShareTestRef + "/use", "Bearer sk-person"},
	} {
		rec := chatCall(a, "person-sid", c.method, c.path, c.body)
		got := l.requests()
		if len(got) == 0 {
			t.Fatalf("%s %s = %d and never reached Lens", c.method, c.path, rec.Code)
		}
		s := got[len(got)-1]
		if s.method != c.method || s.uri != c.lens || s.auth != c.auth || s.body != c.body {
			t.Errorf("%s %s reached Lens as %s %s on %q with %q, want %s %s on %q with exactly its fields",
				c.method, c.path, s.method, s.uri, s.auth, s.body, c.method, c.lens, c.auth)
		}
		if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"spacing kept":  true`) || rec.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s %s = %d %q Cache-Control %q, want Lens's answer as it is and no-store", c.method, c.path, rec.Code, rec.Body.String(), rec.Header().Get("Cache-Control"))
		}
	}
	uses := 0
	for _, s := range l.requests() {
		if strings.HasSuffix(s.uri, "/use") {
			uses++
		}
	}
	if uses != 1 {
		t.Fatalf("one Hire reached Lens's use %d times, want once", uses)
	}
}

// B68.108 — a role session gets 403 and never reaches Lens; a body naming another workspace, or anything beyond its
// route's fields, and a forged reference never reach Lens; Lens's 402 and 403 on a Hire come back as they are.
func TestMarketSharesRefuseOtherSessionsFieldsAndReferencesAndPassLensRefusals(t *testing.T) {
	l := marketShareLens(t)
	a := chatApp(t, l)
	use := "/api/marketplace/shares/" + marketShareTestRef + "/use"
	for _, c := range []struct{ method, path, body string }{
		{http.MethodPost, "/api/marketplace/shares", `{"listing_id":"lst_1"}`},
		{http.MethodGet, "/api/marketplace/shares/" + marketShareTestRef, ``},
		{http.MethodPost, use, `{"input":"hi"}`},
	} {
		if rec := chatCall(a, "role-sid", c.method, c.path, c.body); rec.Code != http.StatusForbidden || len(l.requests()) != 0 || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("a role session on %s %s = %d and reached Lens %d times, want 403, no-store and never", c.method, c.path, rec.Code, len(l.requests()))
		}
	}
	for _, c := range []struct {
		method, path, body string
		want               int
	}{
		{http.MethodPost, "/api/marketplace/shares", `{"listing_id":"lst_1","workspace_id":"ws-other"}`, http.StatusBadRequest},
		{http.MethodPost, "/api/marketplace/shares", `{}`, http.StatusBadRequest},
		{http.MethodPost, use, `{"input":"hi","workspace_id":"ws-other"}`, http.StatusBadRequest},
		{http.MethodPost, use, `{"input":"hi","max_price_usd_micros":-1}`, http.StatusBadRequest},
		{http.MethodGet, "/api/marketplace/shares/mls_0123456789ABCDEF0123456789ABCDEF", ``, http.StatusNotFound},
		{http.MethodGet, "/api/marketplace/shares/lst_1", ``, http.StatusNotFound},
		{http.MethodPost, "/api/marketplace/shares/mls_0123456789abcdef0123456789abcde/use", `{"input":"hi"}`, http.StatusNotFound},
	} {
		if rec := chatCall(a, "person-sid", c.method, c.path, c.body); rec.Code != c.want || len(l.requests()) != 0 || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s %s %s = %d and reached Lens %d times, want %d, no-store and never", c.method, c.path, c.body, rec.Code, len(l.requests()), c.want)
		}
	}
	for _, status := range []int{http.StatusPaymentRequired, http.StatusForbidden} {
		answer := `{"error":"economy: needs approval","approval":{"id":"apr_1"}}`
		l.answer["POST /v1/workspaces/ws-person/marketplace/shares/"+marketShareTestRef+"/use"] = func(w http.ResponseWriter) {
			w.WriteHeader(status)
			_, _ = io.WriteString(w, answer)
		}
		rec := chatCall(a, "person-sid", http.MethodPost, use, `{"input":"hi"}`)
		if rec.Code != status || rec.Body.String() != answer || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("Lens's %d on a Hire = %d %q Cache-Control %q, want it as it is and no-store", status, rec.Code, rec.Body.String(), rec.Header().Get("Cache-Control"))
		}
	}
}

// B68.108 — Hire carries the price its card showed as the use's ceiling (max_price_usd_micros, Lens B32.23), exactly as
// sent, 0 included; Lens's refusal of a use that would cost more comes back as it is and is never retried.
func TestMarketShareHireCarriesItsCeilingToLensAndItsRefusalBack(t *testing.T) {
	l := marketShareLens(t)
	a := chatApp(t, l)
	use := "/api/marketplace/shares/" + marketShareTestRef + "/use"
	lensUse := "/v1/workspaces/ws-person/marketplace/shares/" + marketShareTestRef + "/use"
	for _, body := range []string{`{"input":"hi","max_price_usd_micros":500000}`, `{"input":"hi","max_price_usd_micros":0}`} {
		rec := chatCall(a, "person-sid", http.MethodPost, use, body)
		got := l.requests()
		if rec.Code != http.StatusCreated || len(got) == 0 || got[len(got)-1].uri != lensUse || got[len(got)-1].body != body {
			t.Fatalf("a Hire with %s = %d and reached Lens as %+v, want Lens's answer and exactly that body", body, rec.Code, got)
		}
	}
	refusal := `{"error":"market: this use costs more than its max_price_usd_micros. Nothing ran and nothing was charged"}`
	l.answer["POST "+lensUse] = func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusConflict)
		_, _ = io.WriteString(w, refusal)
	}
	before := len(l.requests())
	rec := chatCall(a, "person-sid", http.MethodPost, use, `{"input":"hi","max_price_usd_micros":1}`)
	if rec.Code != http.StatusConflict || rec.Body.String() != refusal || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("Lens's refusal over the ceiling = %d %q, want 409 as it is and no-store", rec.Code, rec.Body.String())
	}
	if n := len(l.requests()) - before; n != 1 {
		t.Fatalf("a refused Hire reached Lens %d times, want once and never retried", n)
	}
}

// B68.108 — neither the reference nor the use's input is logged, when Lens fails as when it answers: only the pattern.
func TestMarketSharesLogOnlyTheRoutesPattern(t *testing.T) {
	l := marketShareLens(t)
	for _, p := range []string{"/v1/workspaces/ws-person/marketplace/shares/" + marketShareTestRef, "/v1/workspaces/ws-person/marketplace/shares/" + marketShareTestRef + "/use"} {
		l.answer["GET "+p] = func(w http.ResponseWriter) { w.WriteHeader(http.StatusInternalServerError) }
		l.answer["POST "+p] = func(w http.ResponseWriter) { w.WriteHeader(http.StatusInternalServerError) }
	}
	a := chatApp(t, l)
	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	chatCall(a, "person-sid", http.MethodGet, "/api/marketplace/shares/"+marketShareTestRef, ``)
	if rec := chatCall(a, "person-sid", http.MethodPost, "/api/marketplace/shares/"+marketShareTestRef+"/use", `{"input":"the secret plan"}`); rec.Code != http.StatusBadGateway {
		t.Fatalf("Lens's 500 on a Hire = %d, want 502", rec.Code)
	}
	if !strings.Contains(logged.String(), "marketplace/shares/{ref}/use") {
		t.Fatalf("the failed Hire logged %q, want its route's pattern", logged.String())
	}
	if strings.Contains(logged.String(), marketShareTestRef) || strings.Contains(logged.String(), "the secret plan") {
		t.Fatalf("the log holds the reference or the use's input: %q", logged.String())
	}
}
