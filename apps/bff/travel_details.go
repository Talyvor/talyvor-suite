package main

// travel_details.go — B69.33: tickets and booking codes in a booked plan, and traveller details in Settings
// (talyvor-chat CHAT-DESIGN.md section 10, screens 18 and 20), on Lens B69.7 and B69.8.
//
//	GET    /api/plans/{id}/bookings                         → GET    /v1/workspaces/{ws}/plans/{id}/bookings
//	GET    /api/plans/{id}/bookings/{bid}/tickets/{tid}     → GET    …/plans/{id}/bookings/{bid}/tickets/{tid}: the file
//	GET    /api/travellers                                  → GET    /v1/workspaces/{ws}/travellers: each one masked
//	POST   /api/travellers                                  → POST   /v1/workspaces/{ws}/travellers: kept sealed
//	DELETE /api/travellers/{tid}                            → DELETE /v1/workspaces/{ws}/travellers/{tid}
//	GET    /api/traveller-sends                             → GET    /v1/workspaces/{ws}/traveller-sends: "Who received them"
//	POST   /api/travellers/{tid}/show/challenge             → POST   …/travellers/{tid}/show/challenge: B69.50, naming one traveller
//	POST   /api/travellers/{tid}/show  {"assertion"}        → POST   …/travellers/{tid}/show: that traveller's details, once
//
// Each passes with the session's workspace token; Lens decides who reads them (the owner, signed in; every key and every
// role that may not, 403), and that refusal is passed on with nothing else. Every answer is no-store, so no cache keeps
// a booking code or a traveller. A traveller's details are passed on as the keys Lens binds and no others, and are never
// logged: a refused body is answered with the shape, never what was in it. Nothing here moves money.

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
)

// ticketMaxBytes bounds a ticket's file: a PDF, a PNG or a pass of a few hundred kilobytes.
const ticketMaxBytes = 10 << 20

// ticketTypes are the types Lens keeps a ticket in (partners.ticketMagic, read from its bytes). Anything else is not
// passed on.
var ticketTypes = map[string]bool{"application/pdf": true, "image/png": true, "application/vnd.apple.pkpass": true}

// ticketNames are the file names a ticket is downloaded as: the BFF's own, never the service's.
var ticketNames = map[string]string{"application/pdf": "ticket.pdf", "image/png": "ticket.png", "application/vnd.apple.pkpass": "ticket.pkpass"}

func noStore(w http.ResponseWriter) { w.Header().Set("Cache-Control", "private, no-store") }

// handlePlanBookings — GET /api/plans/{id}/bookings: each booked item, its booking code and its tickets.
func (a *app) handlePlanBookings(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	noStore(w)
	if suffix, ok := planSuffix(w, r, "/bookings"); ok {
		a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
	}
}

// handleBookingTicket — GET /api/plans/{id}/bookings/{bid}/tickets/{tid}: the ticket's file, in the type Lens read from
// its bytes, never run as a page.
func (a *app) handleBookingTicket(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	noStore(w)
	bid, ok := pathID(w, "booking id", r.PathValue("bid"))
	if !ok {
		return
	}
	tid, ok := pathID(w, "ticket id", r.PathValue("tid"))
	if !ok {
		return
	}
	suffix, ok := planSuffix(w, r, "/bookings/"+url.PathEscape(bid)+"/tickets/"+url.PathEscape(tid))
	if !ok {
		return
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, a.cfg.lensBaseURL+lensWorkspacePath(t, suffix), nil)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream request"})
		return
	}
	req.Header.Set("Authorization", "Bearer "+t.token)
	resp, err := a.client.Do(req)
	if err != nil {
		log.Printf("bff: booking ticket: %v", err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream unreachable"})
		return
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, ticketMaxBytes+1))
	if err != nil || len(raw) > ticketMaxBytes {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
		return
	}
	kind := resp.Header.Get("Content-Type")
	switch {
	case resp.StatusCode == http.StatusOK && ticketTypes[kind]:
	case resp.StatusCode >= 400 && resp.StatusCode < 500:
		var refusal struct {
			Error string `json:"error"`
		}
		if json.Unmarshal(raw, &refusal) != nil || refusal.Error == "" {
			refusal.Error = "Lens refused this"
		}
		writeJSON(w, resp.StatusCode, map[string]string{"error": refusal.Error})
		return
	default:
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
		return
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Header().Set("Content-Length", strconv.Itoa(len(raw)))
	if kind != "image/png" { // a PNG is the ticket's code, drawn on the tickets page; the rest are downloaded
		w.Header().Set("Content-Disposition", `attachment; filename="`+ticketNames[kind]+`"`)
	}
	w.WriteHeader(http.StatusOK)
	// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- a ticket in the type Lens read from its bytes (allow-listed above), with nosniff and a sandboxing CSP
	_, _ = w.Write(raw)
}

// handleTravellers — GET /api/travellers reads them masked; POST keeps one.
func (a *app) handleTravellers(w http.ResponseWriter, r *http.Request, t tenant) {
	noStore(w)
	switch r.Method {
	case http.MethodGet:
		a.agentBankRelay(w, r, t, http.MethodGet, "/travellers", nil)
	case http.MethodPost:
		var in struct {
			GivenNames     string `json:"given_names"`
			Surname        string `json:"surname"`
			DateOfBirth    string `json:"date_of_birth,omitempty"`
			Nationality    string `json:"nationality,omitempty"`
			PassportNumber string `json:"passport_number,omitempty"`
			PassportExpiry string `json:"passport_expiry,omitempty"`
		}
		dec := json.NewDecoder(io.LimitReader(r.Body, 8<<10))
		dec.DisallowUnknownFields()
		if dec.Decode(&in) != nil {
			// Never the decoder's own words: they can quote what was sent.
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": `a traveller is {"given_names", "surname", "date_of_birth", "nationality", "passport_number", "passport_expiry"}, every value text`})
			return
		}
		// UPSTREAM-BINDS-ONLY lensTravellerBody: loyalty
		body, _ := json.Marshal(in)
		a.agentBankRelay(w, r, t, http.MethodPost, "/travellers", body)
	default:
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPost)
	}
}

// handleTraveller — DELETE /api/travellers/{tid}: the traveller and their details are deleted.
func (a *app) handleTraveller(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodDelete {
		methodNotAllowed(w, http.MethodDelete)
		return
	}
	noStore(w)
	if id, ok := pathID(w, "traveller id", r.PathValue("tid")); ok {
		a.agentBankRelay(w, r, t, http.MethodDelete, "/travellers/"+url.PathEscape(id), nil)
	}
}

// handleTravellerSends — GET /api/traveller-sends: which service received whose details, for which plan, and when.
func (a *app) handleTravellerSends(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	noStore(w)
	a.agentBankRelay(w, r, t, http.MethodGet, "/traveller-sends", nil)
}

// handleTravellerShowChallenge — POST /api/travellers/{tid}/show/challenge (B69.50, Lens B69.48): a challenge naming
// this one traveller, for "Show with your passkey". Lens answers 409 when the workspace has no key.
func (a *app) handleTravellerShowChallenge(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	noStore(w)
	if id, ok := pathID(w, "traveller id", r.PathValue("tid")); ok {
		a.agentBankRelay(w, r, t, http.MethodPost, "/travellers/"+url.PathEscape(id)+"/show/challenge", nil)
	}
}

// handleTravellerShow — POST /api/travellers/{tid}/show {"assertion"} (B69.50, Lens B69.48): the passkey's assertion
// over that challenge goes to Lens as it came, and Lens answers the traveller's details once. They are never logged: the
// relay logs a route without its ids, and a refused body is answered with its shape.
func (a *app) handleTravellerShow(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	noStore(w)
	id, ok := pathID(w, "traveller id", r.PathValue("tid"))
	if !ok {
		return
	}
	// The only field Lens reads: the passkey's assertion over this traveller's show challenge.
	var in struct {
		Assertion *passkeyAssertion `json:"assertion"`
	}
	dec := json.NewDecoder(io.LimitReader(r.Body, 64<<10))
	dec.DisallowUnknownFields()
	if dec.Decode(&in) != nil || in.Assertion == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": `body must be {"assertion": {...}}, signed over this traveller's show challenge`})
		return
	}
	// UPSTREAM-BINDS-ONLY lensTravellerShowBody: none
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPost, "/travellers/"+url.PathEscape(id)+"/show", body)
}
