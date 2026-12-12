package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
)

// agent_services.go — B69.28: connect a service and "Its services" on the agent card, on the web (talyvor-chat
// CHAT-DESIGN.md section 10, screen 14; Lens B69.1).
//
//	GET    /api/services                                     Lens's list of services, and whether this workspace asked
//	                                                         to be told when each opens
//	POST   /api/services/{sid}/tell-me-when                  "Tell me when" a service with no door yet opens
//	GET    /api/agents/{id}/services                         the agent's connections in force
//	POST   /api/agents/{id}/services/{sid}/challenge         {"abilities", "limit_minor", "currency"}: whether it widens
//	                                                         what the agent holds there, and the challenge it is signed over
//	PUT    /api/agents/{id}/services/{sid}/connection        the same and, when it widens, "assertion": connect, widen or
//	                                                         narrow (Lens: PUT …/agents/{agentID}/services/{serviceID})
//	DELETE /api/agents/{id}/services/{sid}/connection        disconnect, at once
//
// Each passes to /v1/workspaces/{ws}/… with the session's workspace token, the workspace the session's. Only the keys
// each Lens route takes reach it. Lens decides: a wider connection (a first one, a new ability, a higher limit) is
// refused 403 without the passkey's assertion once the workspace has a key; a narrower one and a disconnect apply at
// once. The per-service routes end in /challenge and /connection: /api/agents/{id}/services/{sid} would overlap
// /api/agents/approvals/{id}/approve. Nothing here moves money.

// serviceSuffix is the Lens suffix for one service of one of this workspace's agents, or false having answered 400.
func serviceSuffix(w http.ResponseWriter, r *http.Request, rest string) (string, bool) {
	sid, ok := pathID(w, "service id", r.PathValue("sid"))
	if !ok {
		return "", false
	}
	return agentSuffix(w, r, "services/"+url.PathEscape(sid)+rest)
}

// handleServices — GET /api/services.
func (a *app) handleServices(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/services", nil)
}

// handleServiceTellMeWhen — POST /api/services/{sid}/tell-me-when.
func (a *app) handleServiceTellMeWhen(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	sid, ok := pathID(w, "service id", r.PathValue("sid"))
	if !ok {
		return
	}
	a.agentBankRelay(w, r, t, http.MethodPost, "/services/"+url.PathEscape(sid)+"/tell-me-when", nil)
}

// handleAgentServices — GET /api/agents/{id}/services.
func (a *app) handleAgentServices(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	if suffix, ok := agentSuffix(w, r, "services"); ok {
		a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
	}
}

// handleAgentServiceChallenge — POST /api/agents/{id}/services/{sid}/challenge: whether giving the agent exactly this
// widens what it holds there, and the challenge that is signed over. Lens saves nothing here.
func (a *app) handleAgentServiceChallenge(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := serviceSuffix(w, r, "/challenge")
	if !ok {
		return
	}
	var in struct {
		Abilities  []string `json:"abilities"`
		LimitMinor int64    `json:"limit_minor"`
		Currency   string   `json:"currency"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": `send {"abilities", "limit_minor", "currency"}`})
		return
	}
	// UPSTREAM-BINDS-ONLY lensAgentServiceChallengeBody: none
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
}

// handleAgentServiceConnection — PUT /api/agents/{id}/services/{sid}/connection connects, widens or narrows; DELETE
// disconnects, at once.
func (a *app) handleAgentServiceConnection(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPut && r.Method != http.MethodDelete {
		methodNotAllowed(w, http.MethodPut+", "+http.MethodDelete)
		return
	}
	suffix, ok := serviceSuffix(w, r, "")
	if !ok {
		return
	}
	if r.Method == http.MethodDelete {
		a.agentBankRelay(w, r, t, http.MethodDelete, suffix, nil)
		return
	}
	var in struct {
		Abilities  []string `json:"abilities"`
		LimitMinor int64    `json:"limit_minor"`
		Currency   string   `json:"currency"`
		// Wider than what the agent holds there: the passkey's assertion over …/challenge's challenge (Lens B69.1).
		Assertion *passkeyAssertion `json:"assertion,omitempty"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": `send {"abilities", "limit_minor", "currency"}, and "assertion" when it widens`})
		return
	}
	// UPSTREAM-BINDS-ONLY lensAgentServiceGrantBody: none
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPut, suffix, body)
}
