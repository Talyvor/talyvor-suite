package main

import (
	"net/http"
	"net/url"
)

// fund_requests.go — B28.471: a fund request the owner's SDK or an assistant filed (Lens B28.73), opened from its link
// (/agents/<agent id>?fund_request=<id>) and decided by the person signed in.
//
//	GET  /api/fund-requests/{id}           the request, as it stands: amount, agent, who asked, how it was decided
//	POST /api/fund-requests/{id}/approve   funds the agent: one posting, its ref the request's key
//	POST /api/fund-requests/{id}/decline   nothing moves
//
// Lens decides everything on the session's own token — a person signed in, never a key. Approve and decline send no
// body: the amount and the agent are the request's, never the browser's. Not under /api/agents/: its {id} routes
// (/api/agents/{id}/fund) would take /api/agents/fund-requests/fund.

// handleFundRequest — GET /api/fund-requests/{id}.
func (a *app) handleFundRequest(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	if id, ok := pathID(w, "fund request id", r.PathValue("id")); ok {
		a.agentBankRelay(w, r, t, http.MethodGet, "/agents/fund-requests/"+url.PathEscape(id), nil)
	}
}

// handleFundRequestDecision — POST /api/fund-requests/{id}/approve and …/decline.
func (a *app) handleFundRequestDecision(decision string) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		if id, ok := pathID(w, "fund request id", r.PathValue("id")); ok {
			a.agentBankRelay(w, r, t, http.MethodPost, "/agents/fund-requests/"+url.PathEscape(id)+"/"+decision, nil)
		}
	}
}
