package main

import (
	"encoding/json"
	"io"
	"net/http"
)

// room_pot.go — B68.45: a group's pot on its Room's page (Lens B68.41, CHAT-DESIGN.md screen 6), on this session's
// own token:
//
//	GET  /api/rooms/{id}/pot                 the pot as a member reads it: its currency, goal and split line, what it
//	                                         holds and who added what — never anyone's balance; 404 for a room without one
//	POST /api/rooms/{id}/pot/add/challenge   {amount_minor, currency, account_id, note, idempotency_key}  the challenge
//	                                         the add is signed over: exactly pay-a-person's, over the same fields
//	POST /api/rooms/{id}/pot/add             {the same add, assertion}  the member's add, paid to the pot's owner into
//	                                         the room's wallet through pay-a-person and recorded as their share
//	POST /api/rooms/{id}/pot/pay             {to, amount_minor, currency, note, idempotency_key}  pay a person from the
//	                                         pot, B68.99: the owner, or a member the owner lets spend, under the wallet's
//	                                         rules and approvals; Lens decides who may
//	POST /api/rooms/{id}/pot/return          {close}  the owner pays each payer back their part of what is left, under
//	                                         the Idempotency-Key header
//
// The add's body is pay-a-person's (money_people.go) without its to: Lens names the pot's owner. funding is never sent,
// so Lens pays test money until its capability is cleared for live money. Lens decides who may add and return.

// handleRoomPot — GET /api/rooms/{id}/pot.
func (a *app) handleRoomPot(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	path, ok := roomPath(w, r, "/pot", false)
	if !ok {
		return
	}
	a.agentBankRelayPath(w, r, t, http.MethodGet, path, nil)
}

// handleRoomPotAdd — POST /api/rooms/{id}/pot/add adds to the pot; POST /api/rooms/{id}/pot/add/challenge relays the
// add as it will be sent, without the signature, for the challenge it is signed over.
func (a *app) handleRoomPotAdd(challenge bool) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		a.roomPotAdd(w, r, t, challenge)
	}
}

func (a *app) roomPotAdd(w http.ResponseWriter, r *http.Request, t tenant, challenge bool) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	rest := "/pot/add"
	if challenge {
		rest += "/challenge"
	}
	path, ok := roomPath(w, r, rest, false)
	if !ok {
		return
	}
	var in struct {
		AmountMinor    int64           `json:"amount_minor"`
		Currency       string          `json:"currency"`
		AccountID      string          `json:"account_id"`
		Note           string          `json:"note"`
		IdempotencyKey string          `json:"idempotency_key"`
		Assertion      json.RawMessage `json:"assertion,omitempty"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if challenge {
		in.Assertion = nil
	}
	// UPSTREAM-BINDS-ONLY lensRoomPotAddBody: funding, to
	body, _ := json.Marshal(in)
	a.agentBankRelayPath(w, r, t, http.MethodPost, path, body)
}

// handleRoomPotPay — POST /api/rooms/{id}/pot/pay pays a person from the pot (B68.99, the phone's Pay from the pot).
func (a *app) handleRoomPotPay(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	path, ok := roomPath(w, r, "/pot/pay", false)
	if !ok {
		return
	}
	var in struct {
		To             string `json:"to"`
		AmountMinor    int64  `json:"amount_minor"`
		Currency       string `json:"currency"`
		Note           string `json:"note"`
		IdempotencyKey string `json:"idempotency_key"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensRoomPotPayBody: account_id, assertion, funding
	body, _ := json.Marshal(in)
	a.agentBankRelayPath(w, r, t, http.MethodPost, path, body)
}

// handleRoomPotReturn — POST /api/rooms/{id}/pot/return {close}.
func (a *app) handleRoomPotReturn(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	path, ok := roomPath(w, r, "/pot/return", false)
	if !ok {
		return
	}
	var in struct {
		Close bool `json:"close"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<12)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensRoomPotReturnBody: idempotency_key
	body, _ := json.Marshal(in)
	a.agentBankRelayPath(w, r, t, http.MethodPost, path, body)
}
