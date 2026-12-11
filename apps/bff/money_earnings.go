package main

import (
	"encoding/json"
	"io"
	"net/http"
)

// money_earnings.go — B55.28: where a workspace is paid its earnings, and a room's owner paying the room's members by
// its terms (Lens B46.11, cmd/lens/money_earnings_handler.go), on the session's own token:
//
//	GET  /api/money/payout-details    the workspace's payout details, each asset's, and whether each is verified
//	PUT  /api/money/payout-details    {asset, holder, iban, bic} or {asset: "USDC", holder, network: "base", address}
//	GET  /api/money/earnings-payouts  the payouts the workspace made or was paid, newest first (B28.59: ?format=csv as a CSV)
//	POST /api/rooms/{id}/payouts      {amount_minor, currency, shares}, under an Idempotency-Key: the room's wallet pays
//	                                  its members as the room's terms split it; one without verified details is held.
//	                                  B68.70: once the workspace has a key, the body carries "assertion" (Lens B68.69)
//	POST /api/rooms/{id}/payouts/challenge  the same body and Idempotency-Key: the challenge that payout is signed over
//
// Lens decides who may (the workspace's owner or an admin; a room's payout, only its owner) and its sentence reaches
// the screen. Each body is rebuilt from the fields named here, and bank details are never logged: the relay logs only
// the method and the route.

// handleMoneyPayoutDetails — GET reads the workspace's payout details; PUT saves one asset's.
func (a *app) handleMoneyPayoutDetails(w http.ResponseWriter, r *http.Request, t tenant) {
	switch r.Method {
	case http.MethodGet:
		a.agentBankRelayPath(w, r, t, http.MethodGet, "/v1/money/payout-details", nil)
	case http.MethodPut:
		var in struct {
			Asset   string `json:"asset"`
			Holder  string `json:"holder"`
			IBAN    string `json:"iban,omitempty"`
			BIC     string `json:"bic,omitempty"`
			Network string `json:"network,omitempty"`
			Address string `json:"address,omitempty"`
			Country string `json:"country,omitempty"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<12)).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}
		// UPSTREAM-BINDS-ONLY lensPayoutDetailsBody: workspace_id, partner, status, updated_at
		body, _ := json.Marshal(in)
		a.agentBankRelayPath(w, r, t, http.MethodPut, "/v1/money/payout-details", body)
	default:
		methodNotAllowed(w, "GET, PUT")
	}
}

// handleMoneyEarningsPayouts — GET /api/money/earnings-payouts.
func (a *app) handleMoneyEarningsPayouts(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.listRelay(w, r, t, "/v1/money/earnings-payouts")
}

// handleRoomPayouts — POST /api/rooms/{id}/payouts. The relay forwards the screen's Idempotency-Key, which Lens
// requires, so a retried click pays once. B68.70: once the workspace has a passkey or a device key, Lens pays only with
// "assertion", that key's signature over the payout's own challenge (Lens B68.69), so it goes up exactly as sent; and
// POST /api/rooms/{id}/payouts/challenge relays the same body under the same key for the challenge Lens builds from it.
func (a *app) handleRoomPayouts(challenge bool) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		a.roomPayout(w, r, t, challenge)
	}
}

func (a *app) roomPayout(w http.ResponseWriter, r *http.Request, t tenant, challenge bool) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	rest := "/payouts"
	if challenge {
		rest += "/challenge"
	}
	path, ok := roomPath(w, r, rest, false)
	if !ok {
		return
	}
	var in struct {
		AmountMinor int64           `json:"amount_minor"`
		Currency    string          `json:"currency"`
		Shares      map[string]int  `json:"shares,omitempty"`
		Assertion   json.RawMessage `json:"assertion,omitempty"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 32<<10)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensRoomPayoutBody: none
	body, _ := json.Marshal(in)
	a.agentBankRelayPath(w, r, t, http.MethodPost, path, body)
}
