package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
)

// limit_requests.go — B28.44: an agent asks, through MCP, for a higher daily limit (Lens B28.319's agent_request_limit),
// and a person approves or declines it here. Lens keeps the request pending and changes nothing until a person approves
// it; approving raises only the daily limit of the rules in force then, signed with the passkey as any raise is (B55.13).
//
//	GET  /api/agents/limit-requests                                   the rules proposals waiting for a person (Lens …/agents/rules-proposals)
//	POST /api/agents/{id}/limit-requests/{rid}/challenge              what approving changes, and the challenge it is signed over
//	POST /api/agents/{id}/limit-requests/{rid}/approve {"assertion"?} approve it: the daily limit is raised
//	POST /api/agents/{id}/limit-requests/{rid}/decline                decline it: nothing changes, and the agent may ask again
//
// Lens decides who may approve (the workspace's owner or an admin; never the agent's own key) and refuses another
// workspace's request; every call goes up on the session's own workspace with the session's own token.

// handleLimitRequests — GET /api/agents/limit-requests.
func (a *app) handleLimitRequests(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/agents/rules-proposals", nil)
}

// handleLimitRequestAction — POST /api/agents/{id}/limit-requests/{rid}/challenge, …/approve and …/decline.
func (a *app) handleLimitRequestAction(action string) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		rid, ok := pathID(w, "request id", r.PathValue("rid"))
		if !ok {
			return
		}
		suffix, ok := agentSuffix(w, r, "rules/proposals/"+url.PathEscape(rid)+"/"+action)
		if !ok {
			return
		}
		var body []byte
		if action == "approve" {
			// The only field Lens reads: the passkey's assertion over the challenge, when the workspace signs.
			var in struct {
				Assertion *passkeyAssertion `json:"assertion,omitempty"`
			}
			if err := json.NewDecoder(io.LimitReader(r.Body, 1<<14)).Decode(&in); err != nil && err != io.EOF {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
				return
			}
			// UPSTREAM-BINDS-ONLY lensRulesProposalApproveBody: none
			body, _ = json.Marshal(in)
		}
		a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
	}
}
