package main

import (
	"encoding/json"
	"io"
	"net/http"
)

// workspace_plan.go — B57.18: the session's workspace's plan and how many agents it takes.
//
//	GET /api/plan → GET /v1/workspaces/{ws}/plan
//	    {"plan", "agents", "agents_used"}: the plan Lens has the workspace on, the agents that plan allows (-1 is
//	    unlimited) and the agents it has now (Lens plan_gates_handler.go)
//	    "seats": the members that plan takes (-1 is unlimited), Lens's gates.seats (B57.44)
//	    "name", "account_type", "on_contract", "price_minor": the plan as people read it, the ladder it is chosen from
//	    (personal or business), whether a contract sets it, and its monthly price by currency, null on Custom (B61.59)
//	    "allowances": what the plan sends and converts free this month, what of it is used and left (-1 is no limit) and
//	    the fee above it (Lens B61.58), for Pay's "Free. You have 3 free payments left this month." (B61.116). An
//	    answer whose allowances are not counts leaves them out, so Pay says nothing rather than a guess.
//	    "answers_included", "answers_used": the agent answers the plan includes this month (-1 is no limit) and how many
//	    are used (Lens B68.94), for Settings, Plan's "143 of 200 used this month" (B68.95); left out unless both are counts.
//
//	PUT /api/plan {"plan"} → PUT /v1/workspaces/{ws}/plan (B61.59): the owner moves the account to another plan of its
//	    own ladder. Lens decides; its refusal (a move down under too many agents, a paid plan while none can be
//	    charged, a plan of the other ladder) reaches Settings, Plan in its own words.
//
// Home draws "3 of 3 on Free" from it, and Members says "Free has 1 seat" from it before anyone tries to add a person. The workspace is the session's (lensWorkspacePath), never one the request names.
// An answer with no plan or with counts that are not counts is a failed read, never passed on as a guess.
func (a *app) handleWorkspacePlan(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method == http.MethodPut {
		a.handleWorkspacePlanChange(w, r, t)
		return
	}
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPut)
		return
	}
	failed := map[string]string{"error": "could not read this workspace's plan"}
	raw, err := a.lensGet(r.Context(), t, lensWorkspacePath(t, "/plan"))
	if err != nil {
		writeJSON(w, upstreamStatusOr(err, http.StatusBadGateway), failed)
		return
	}
	var got struct {
		Plan        string           `json:"plan"`
		Name        string           `json:"name"`
		AccountType string           `json:"account_type"`
		OnContract  bool             `json:"on_contract"`
		PriceMinor  map[string]int64 `json:"price_minor"`
		Gates       struct {
			Agents *int64 `json:"agents"`
			Seats  *int64 `json:"seats"`
		} `json:"gates"`
		AgentsUsed      *int64          `json:"agents_used"`
		Allowances      []planAllowance `json:"allowances"`
		AnswersIncluded *int64          `json:"answers_included"`
		AnswersUsed     *int64          `json:"answers_used"`
	}
	if err := json.Unmarshal(raw, &got); err != nil || got.Plan == "" || got.Gates.Agents == nil || *got.Gates.Agents < -1 ||
		got.AgentsUsed == nil || *got.AgentsUsed < 0 || got.Gates.Seats == nil || *got.Gates.Seats < -1 ||
		got.Name == "" || (got.AccountType != "personal" && got.AccountType != "business") || !wholePrices(got.PriceMinor) {
		writeJSON(w, http.StatusBadGateway, failed)
		return
	}
	if got.AnswersIncluded == nil || *got.AnswersIncluded < -1 || got.AnswersUsed == nil || *got.AnswersUsed < 0 {
		got.AnswersIncluded, got.AnswersUsed = nil, nil
	}
	writeJSON(w, http.StatusOK, struct {
		Plan            string           `json:"plan"`
		Name            string           `json:"name"`
		AccountType     string           `json:"account_type"`
		OnContract      bool             `json:"on_contract"`
		PriceMinor      map[string]int64 `json:"price_minor"`
		Agents          int64            `json:"agents"`
		AgentsUsed      int64            `json:"agents_used"`
		Seats           int64            `json:"seats"`
		Allowances      []planAllowance  `json:"allowances,omitempty"`
		AnswersIncluded *int64           `json:"answers_included,omitempty"`
		AnswersUsed     *int64           `json:"answers_used,omitempty"`
	}{got.Plan, got.Name, got.AccountType, got.OnContract, got.PriceMinor, *got.Gates.Agents, *got.AgentsUsed, *got.Gates.Seats,
		countedAllowances(got.Allowances), got.AnswersIncluded, got.AnswersUsed})
}

// planAllowance is one of the plan's allowances this month as Lens's PlanAllowance answers it: fx (per currency sold,
// in minor units, fee_bps above it), local or international (in payments, fee_minor by currency above them).
type planAllowance struct {
	Allowance string           `json:"allowance"`
	Currency  string           `json:"currency,omitempty"`
	Free      *int64           `json:"free"`
	Used      *int64           `json:"used"`
	Left      *int64           `json:"left"`
	FeeBPS    *int64           `json:"fee_bps,omitempty"`
	FeeMinor  map[string]int64 `json:"fee_minor,omitempty"`
}

// countedAllowances is all, or nil when any of it is not a count: a name, free and left of -1 (no limit) or more, used
// of 0 or more, and fees of 0 or more.
func countedAllowances(all []planAllowance) []planAllowance {
	for _, a := range all {
		if a.Allowance == "" || a.Free == nil || *a.Free < -1 || a.Used == nil || *a.Used < 0 || a.Left == nil || *a.Left < -1 ||
			(a.FeeBPS != nil && *a.FeeBPS < 0) || !wholePrices(a.FeeMinor) {
			return nil
		}
	}
	return all
}

// wholePrices reports whether a plan's monthly prices are each a currency with 0 or more minor units. nil is Custom,
// which a contract prices.
func wholePrices(prices map[string]int64) bool {
	for currency, n := range prices {
		if currency == "" || n < 0 {
			return false
		}
	}
	return true
}

// handleWorkspacePlanChange — PUT /api/plan {"plan"}: the plan change, on the session's own workspace. Only the plan's
// id is sent; whether it may be chosen is Lens's to say, and its refusal is passed on in its words.
func (a *app) handleWorkspacePlanChange(w http.ResponseWriter, r *http.Request, t tenant) {
	var in struct {
		Plan string `json:"plan"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil || in.Plan == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": `body must be {"plan": a plan's id}`})
		return
	}
	// UPSTREAM-BINDS-ONLY lensWorkspacePlanChangeBody: members
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPut, "/plan", body)
}
