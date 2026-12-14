package main

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"strings"
	"testing"
)

// B69.33 — a booked plan's tickets and codes, and traveller details, pass to Lens's B69.7 and B69.8 routes on the
// session's workspace; every answer is no-store; a traveller carries only the keys Lens binds and no field is logged;
// Lens's refusal of a role that may not read them is passed on with nothing else.

func TestTravelDetailsPassOnTheSessionsWorkspaceNoStoreAndUnlogged(t *testing.T) {
	var logged bytes.Buffer
	prev := log.Writer()
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(prev) })

	a, calls := threadStub(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/tickets/tk-1"):
			w.Header().Set("Content-Type", "application/pdf")
			_, _ = io.WriteString(w, "%PDF-1.4 ticket")
		case strings.HasSuffix(r.URL.Path, "/tickets/tk-2"):
			w.Header().Set("Content-Type", "text/html")
			_, _ = io.WriteString(w, "<script>")
		case r.Method == http.MethodDelete:
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodPost:
			w.WriteHeader(http.StatusCreated)
			_, _ = io.WriteString(w, `{"id":"tr-1","first_name":"Maya","passport":"Passport on file, ends 42"}`)
		default:
			_, _ = io.WriteString(w, `{"bookings":[{"id":"bk-1","booking_code":"HT-4K7Q2"}]}`)
		}
	})

	for _, c := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/plans/pl-1/bookings", ""},
		{http.MethodGet, "/api/travellers", ""},
		{http.MethodPost, "/api/travellers", `{"given_names":"Maya","surname":"Lind","date_of_birth":"1990-05-14","nationality":"SE","passport_number":"X0000042","passport_expiry":"2031-01-31"}`},
		{http.MethodDelete, "/api/travellers/tr-1", ""},
		{http.MethodGet, "/api/traveller-sends", ""},
		{http.MethodGet, "/api/plans/pl-1/bookings/bk-1/tickets/tk-1", ""},
	} {
		rec := doJSON(a, c.method, c.path, c.body)
		if rec.Code >= 300 {
			t.Fatalf("%s %s = %d %s, want Lens's answer", c.method, c.path, rec.Code, rec.Body.String())
		}
		if cc := rec.Header().Get("Cache-Control"); !strings.Contains(cc, "no-store") {
			t.Fatalf("%s %s Cache-Control = %q, want no-store: no cache keeps a booking code or a traveller", c.method, c.path, cc)
		}
	}
	got := calls()
	if len(got) != 6 {
		t.Fatalf("Lens received %d calls, want 6", len(got))
	}
	base := "/v1/workspaces/" + sessionWorkspace(t, got[0])
	want := []threadLensCall{
		{method: http.MethodGet, path: base + "/plans/pl-1/bookings"},
		{method: http.MethodGet, path: base + "/travellers"},
		{method: http.MethodPost, path: base + "/travellers", body: `{"given_names":"Maya","surname":"Lind","date_of_birth":"1990-05-14","nationality":"SE","passport_number":"X0000042","passport_expiry":"2031-01-31"}`},
		{method: http.MethodDelete, path: base + "/travellers/tr-1"},
		{method: http.MethodGet, path: base + "/traveller-sends"},
		{method: http.MethodGet, path: base + "/plans/pl-1/bookings/bk-1/tickets/tk-1"},
	}
	for i, w := range want {
		if got[i].method != w.method || got[i].path != w.path || got[i].body != w.body {
			t.Fatalf("Lens call %d = %+v, want %s %s with %q", i, got[i], w.method, w.path, w.body)
		}
	}

	if rec := doJSON(a, http.MethodPost, "/api/travellers", `{"given_names":"Maya","surname":"Lind","workspace_id":"ws-other","passport_number":"X0000042"}`); rec.Code != http.StatusBadRequest || strings.Contains(rec.Body.String(), "X0000042") {
		t.Fatalf("POST with a key Lens does not bind = %d %s, want 400 that quotes nothing sent", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodGet, "/api/plans/pl-1/bookings/bk-1/tickets/tk-2", ""); rec.Code != http.StatusBadGateway {
		t.Fatalf("a ticket in a type Lens never keeps = %d, want 502 and nothing passed on", rec.Code)
	}
	for _, secret := range []string{"X0000042", "1990-05-14", "Lind", "HT-4K7Q2"} {
		if strings.Contains(logged.String(), secret) {
			t.Fatalf("the BFF logged %q:\n%s", secret, logged.String())
		}
	}
}

func TestATicketDownloadsAsAFileNeverAPage(t *testing.T) {
	a, _ := threadStub(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/pdf")
		_, _ = io.WriteString(w, "%PDF-1.4 ticket")
	})
	rec := doJSON(a, http.MethodGet, "/api/plans/pl-1/bookings/bk-1/tickets/tk-1", "")
	if rec.Code != http.StatusOK || rec.Body.String() != "%PDF-1.4 ticket" {
		t.Fatalf("GET a ticket = %d %q, want the file as Lens kept it", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("Content-Disposition") != `attachment; filename="ticket.pdf"` || rec.Header().Get("X-Content-Type-Options") != "nosniff" ||
		!strings.Contains(rec.Header().Get("Content-Security-Policy"), "sandbox") {
		t.Fatalf("ticket headers = %v, want an attachment with nosniff and a sandboxing CSP", rec.Header())
	}
}

func TestARoleThatMayNotReadTravellersGetsNothing(t *testing.T) {
	a, _ := threadStub(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		_, _ = io.WriteString(w, `{"error":"only the workspace's owner, signed in, keeps its travellers","travellers":[{"first_name":"Maya"}]}`)
	})
	for _, p := range []string{"/api/travellers", "/api/traveller-sends", "/api/plans/pl-1/bookings"} {
		rec := doJSON(a, http.MethodGet, p, "")
		if rec.Code != http.StatusForbidden || strings.Contains(rec.Body.String(), "Maya") {
			t.Fatalf("GET %s refused by Lens = %d %s, want 403 with Lens's sentence only", p, rec.Code, rec.Body.String())
		}
	}
}
