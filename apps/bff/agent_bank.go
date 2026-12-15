package main

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// agent_bank.go — B19.4: the Agent Bank screen. Lens's agent accounts (B19.1), their spending rules
// and the approvals those rules ask a person for (B19.2), and payments between one company's agents
// (B19.3), reached with this session's own token:
//
//	GET  /api/agents                                   the agents and their balances, reconciled with the workspace
//	POST /api/agents                    {"name", "colour"?, "picture"?}   create an agent; B57.124: its helper's colour; B61.102: or its picture
//	                                    B48.18: {"wallet_kind"?: "fiat"|"crypto"|"both"} the wallets it opens with
//	POST /api/agents/{id}/fund          {"amount_ulxc"}   move the workspace's LXC to the agent
//	POST /api/agents/{id}/withdraw      {"amount_ulxc"}   take it back
//	POST /api/agents/{id}/keys          {"name"}       issue the agent a proxy key of its own, shown once
//	GET  /api/agents/{id}/rules, PUT {rules}           the agent's spending rules; PUT {"rules", "assertion"} when looser (B55.14)
//	POST /api/agents/{id}/rules-challenge {"rules"}|{"rollback_to"}|{"template"}|{"boost"}   B55.14: looser or not, the
//	                                                   changes in words, and the challenge a looser save is signed over
//	POST /api/agents/{id}/rules/simulate {"amount_ulxc", "model"?, "provider"?, "payee"?, "at"?}   B28.30: would they let it through? moves nothing
//	GET  /api/agents/{id}/rules/history                B28.31: every version of the rules, newest first, who changed them and how
//	POST /api/agents/{id}/rules/rollback {"version", "assertion"?}   B28.31: put the rules back exactly as they were at that version
//	GET  /api/agents/{id}/rules/boosts                 B28.32: the limits raised for now, and until when
//	POST /api/agents/{id}/rules/boosts {"rule", "value", "until", "assertion"?}   B28.32: raise a limit until a time; it reverts by itself
//	DELETE /api/agents/{id}/rules/boosts/{rule}        B28.32: end a boost before its time
//	GET  /api/agents/{id}/wallet                       B46.9: its wallet on the money layer — balance and how to pay into it
//	GET  /api/agents/{id}/wallets                      B48.18: every wallet it owns, one of each kind it is (Lens B48.1)
//	GET  /api/agents/{id}/summary                      B57.20: its page in one read (Lens B57.12), every figure from one moment
//	GET  /api/agents/{id}/statement                    the agent's account, newest first
//	GET  /api/agents/{id}/statement?from=&to=&format=json|csv|pdf|journal|xlsx   B19.22: its statement for a period, to download (B28.55: PDF; B28.56: a journal for Xero or QuickBooks; B61.136: Excel)
//	GET  /api/agents/{id}/statement?kind=&q=&limit=&cursor=     B28.51: that statement searched, filtered and paged
//	GET  /api/agents/{id}/analytics?from=&to=          B28.53: its spend for a period by day, model and destination
//	GET  /api/agents/statement?from=&to=&format=json|csv|pdf|journal|xlsx   B19.22: every account in the bank, for a period
//	POST /api/agents/{id}/claim                        B19.23: the signed-in person becomes an ownerless agent's owner
//	PATCH /api/agents/{id}              {"name"?, "description"?, "colour"?, "face"?, "picture"?, "ends_at"?, "assertion"?}   B28.21: rename it, describe it; B57.124: its helper; B57.22: its face; B61.102: its picture; B28.35: its end date
//	POST /api/agents/{id}/end-date-challenge  {"ends_at"}  B28.35: the challenge a later end date, or none, is signed over
//	POST /api/agents/{id}/archive                      B28.21: retire it — its balance back to the workspace, its keys revoked
//	GET  /api/agents/{id}/card                         B19.24: its test-mode card and every purchase on it (404: none; B61.149: {"card": null} with X-Talyvor-No-Card: empty)
//	POST /api/agents/{id}/card          {cardholder}   B19.24: issue it one, the cardholder's name and billing address
//	POST /api/agents/{id}/pay           {"to_agent_id", "amount_ulxc", "memo"}   pay another of this workspace's agents
//	GET  /api/agents/approvals                         what the agents' rules sent to a person, newest first (B28.59: ?format=csv as a CSV)
//	POST /api/agents/approvals/{id}/approve, …/deny    decide one; approve {"always_allow": {"amount_ulxc", "per"}} also saves it for the payee (B41.4); deny {"reason"} says why (B55.19)
//	GET  /api/payment-proofs/{id}                      B62.3: the proof of one payment the rules let through (Lens B62.1), by its money entry or reference
//
// Lens decides who may move money (the workspace's owner or an admin) and judges every rule. A
// refusal comes back with Lens's status AND its sentence — which rule, what the agent holds, which
// approval to approve — because that sentence is the screen's whole answer to "why not?". Lens
// redacts its own 5xx bodies, so only a 4xx sentence is relayed. Every body sent up is rebuilt from
// the fields each handler names, so nothing else a browser sends reaches Lens — but one header: the
// Idempotency-Key a Fund or Take back (B17.26), a pot's Move in or Move out (B17.33) or a marketplace licence's
// renewal (B32.59, marketplace.go) is retried under through a restart, which Lens reads on those five routes and
// nowhere else.

// agentBankRelay sends body (nil for none) to a workspace-scoped Lens agent route and answers what
// Lens answered: its JSON on success, its status and sentence on a 4xx, a 502 otherwise.
func (a *app) agentBankRelay(w http.ResponseWriter, r *http.Request, t tenant, method, suffix string, body []byte) {
	a.agentBankRelayPath(w, r, t, method, lensWorkspacePath(t, suffix), body)
}

// agentBankRelayPath is agentBankRelay for any Lens path, still with the session's own token (B22.10:
// /v1/wallets/… is not under the workspace).
func (a *app) agentBankRelayPath(w http.ResponseWriter, r *http.Request, t tenant, method, path string, body []byte) {
	a.lensRelay(w, r, t.token, method, path, body, strings.TrimPrefix(path, lensWorkspacePath(t, "")))
}

// lensRelay is agentBankRelayPath on any bearer — "" for a Lens route that takes no credential, such as an invoice's
// public pay page (B30.97, money_invoices.go). shown names the route in the log without its workspace or token.
func (a *app) lensRelay(w http.ResponseWriter, r *http.Request, bearer, method, path string, body []byte, shown string) {
	a.lensRelayTyped(w, r, bearer, method, path, body, "application/json", shown)
}

// lensRelayTyped is lensRelay with the body's own Content-Type — text/csv for a payout batch uploaded as a file (B30.96).
func (a *app) lensRelayTyped(w http.ResponseWriter, r *http.Request, bearer, method, path string, body []byte, contentType, shown string) {
	a.lensRelayHeaders(w, r, bearer, method, path, body, contentType, shown, nil)
}

// lensRelayHeaders is lensRelayTyped with headers of the BFF's own for Lens: the session's sign-in time on the key
// recovery routes (B55.54, key_recovery.go). Never a header the browser sent.
func (a *app) lensRelayHeaders(w http.ResponseWriter, r *http.Request, bearer, method, path string, body []byte, contentType, shown string, extra http.Header) {
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(r.Context(), method, a.cfg.lensBaseURL+path, rd)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream request"})
		return
	}
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer) // the SESSION's workspace token, server-side only
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", contentType)
	}
	if k := r.Header.Get("Idempotency-Key"); k != "" && len(k) <= 128 {
		req.Header.Set("Idempotency-Key", k)
	}
	for k, v := range extra {
		req.Header[k] = v
	}
	resp, err := a.client.Do(req)
	if err != nil {
		log.Printf("bff: agent bank %s %s: %v", method, shown, err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream unreachable"})
		return
	}
	defer func() { _ = resp.Body.Close() }()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	switch {
	case resp.StatusCode == http.StatusNoContent: // B28.32: ending a boost answers nothing
		w.WriteHeader(http.StatusNoContent)
	case resp.StatusCode >= 200 && resp.StatusCode < 300 && json.Valid(raw):
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(resp.StatusCode)
		// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- Lens's body sent as application/json, and every response carries nosniff (setSecurityHeaders)
		_, _ = w.Write(raw)
	case resp.StatusCode >= 400 && resp.StatusCode < 500:
		var refusal struct {
			Error string `json:"error"`
			Code  string `json:"code"`
			Field string `json:"field"`
		}
		if json.Unmarshal(raw, &refusal) != nil || refusal.Error == "" {
			refusal.Error = "Lens refused this"
		}
		writeJSON(w, resp.StatusCode, refusalBody(refusal.Error, refusal.Code, refusal.Field))
	default:
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
	}
}

// refusalBody is a refusal Lens worded for the person: its sentence, and (B61.110) its code and the field it names
// when Lens gave them, like country_not_served on the country, so the page puts the sentence on that field. A code or
// field that is not a short snake_case word is left out.
func refusalBody(sentence, code, field string) map[string]string {
	out := map[string]string{"error": sentence}
	if refusalWord(code) {
		out["code"] = code
	}
	if refusalWord(field) {
		out["field"] = field
	}
	return out
}

func refusalWord(s string) bool {
	if s == "" || len(s) > 64 {
		return false
	}
	for _, r := range s {
		if (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '_' {
			return false
		}
	}
	return true
}

// handleAgents — GET /api/agents reads the book; POST creates an agent.
func (a *app) handleAgents(w http.ResponseWriter, r *http.Request, t tenant) {
	switch r.Method {
	case http.MethodGet:
		a.agentBankRelay(w, r, t, http.MethodGet, "/agents", nil)
	case http.MethodPost:
		var in struct {
			Name   string `json:"name"`
			Colour string `json:"colour"` // B57.124: the helper the owner picked; Lens picks one when it is ""
			// B61.102: one of the gallery's pictures, which sets its colour; "" names none.
			Picture string `json:"picture"`
			// B61.87: the currency its own account opens in, the account's, which its rules are typed in; Lens picks one when "".
			FiatCurrency string `json:"fiat_currency"`
			// B48.18: fiat, crypto or both, the wallets it opens with; Lens opens the workspace's kind when "" and
			// refuses one outside it.
			WalletKind string `json:"wallet_kind"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}
		if in.Name == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "an agent needs a name"})
			return
		}
		// UPSTREAM-BINDS-ONLY lensAgentCreateBody: face, owner_user_id, role, role_word, template
		body, _ := json.Marshal(map[string]string{"name": in.Name, "colour": in.Colour, "picture": in.Picture, "fiat_currency": in.FiatCurrency, "wallet_kind": in.WalletKind})
		a.agentBankRelay(w, r, t, http.MethodPost, "/agents", body)
	default:
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPost)
	}
}

// agentSuffix is the Lens suffix for one of this workspace's agents, or false having answered 400.
func agentSuffix(w http.ResponseWriter, r *http.Request, action string) (string, bool) {
	id, ok := pathID(w, "agent id", r.PathValue("id"))
	if !ok {
		return "", false
	}
	return "/agents/" + url.PathEscape(id) + "/" + action, true
}

// handleAgentMove — POST /api/agents/{id}/fund and /withdraw.
func (a *app) handleAgentMove(action string) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		suffix, ok := agentSuffix(w, r, action)
		if !ok {
			return
		}
		var in struct {
			AmountULXC int64 `json:"amount_ulxc"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}
		// UPSTREAM-BINDS-ONLY lensAgentMoveBody: none
		body, _ := json.Marshal(map[string]int64{"amount_ulxc": in.AmountULXC})
		a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
	}
}

// handleAgentKeys — POST /api/agents/{id}/keys issues the agent a proxy key. Lens answers the key
// once; the screen shows it once and keeps nothing.
func (a *app) handleAgentKeys(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "keys")
	if !ok {
		return
	}
	var in struct {
		Name string `json:"name"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, agentKeyBody(in.Name))
}

// agentKeyBody is the body Lens's agent key route reads: the key's name. B28.359's task from Chat issues its key with it too.
func agentKeyBody(keyName string) []byte {
	// UPSTREAM-BINDS-ONLY lensAgentKeyBody: none
	body, _ := json.Marshal(map[string]string{"name": keyName})
	return body
}

// handleAgentRules — GET and PUT /api/agents/{id}/rules.
func (a *app) handleAgentRules(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet && r.Method != http.MethodPut {
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPut)
		return
	}
	suffix, ok := agentSuffix(w, r, "rules")
	if !ok {
		return
	}
	if r.Method == http.MethodGet {
		a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
		return
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, 1<<16))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	// B55.14: a looser change comes as {"rules", "assertion"} (Lens B55.13); otherwise the rules alone, which have no
	// "rules" field of their own.
	var signed struct {
		Rules     json.RawMessage   `json:"rules"`
		Assertion *passkeyAssertion `json:"assertion"`
	}
	if json.Unmarshal(raw, &signed) == nil && signed.Rules != nil {
		raw = signed.Rules
	}
	rules, ok := agentRulesFields(w, raw)
	if !ok {
		return
	}
	if signed.Rules == nil || signed.Assertion == nil {
		a.agentBankRelay(w, r, t, http.MethodPut, suffix, rules)
		return
	}
	// UPSTREAM-BINDS-ONLY lensAgentRulesSignedBody: none
	body, _ := json.Marshal(map[string]any{"rules": json.RawMessage(rules), "assertion": signed.Assertion})
	a.agentBankRelay(w, r, t, http.MethodPut, suffix, body)
}

// agentRulesFields rebuilds an agent's rules from raw, field by field, as Lens's economy.AgentRules reads them; a body
// that is not rules is answered 400 here.
func agentRulesFields(w http.ResponseWriter, raw []byte) ([]byte, bool) {
	// Lens's economy.AgentRules. Lens decodes it with DisallowUnknownFields, so a field named here
	// that Lens does not have is a 400, never a rule silently dropped.
	var in struct {
		// B61.87 — the µLXC limits are relayed only as a client names them: a save in the rules' currency names none,
		// and Lens refuses a µLXC limit on rules held in pounds or euros.
		MaxPerRequestULXC *int64 `json:"max_per_request_ulxc,omitempty"`
		DailyLimitULXC    *int64 `json:"daily_limit_ulxc,omitempty"`
		MonthlyLimitULXC  *int64 `json:"monthly_limit_ulxc,omitempty"`
		// B28.24 — absent (null) keeps the cap Lens holds, as AllowedListings does; zero clears it.
		HourlyLimitULXC *int64 `json:"hourly_limit_ulxc,omitempty"`
		WeeklyLimitULXC *int64 `json:"weekly_limit_ulxc,omitempty"`
		// B28.25 — a daily cap per model, keyed by the model as the agent asks for it. Absent (null) keeps
		// the caps Lens holds; sent, it replaces them whole, so a model left out has no cap.
		ModelDailyLimitsULXC map[string]int64 `json:"model_daily_limits_ulxc"`
		// B28.26 — the questions the agent may ask in any sixty seconds. Absent (null) keeps the cap Lens
		// holds; zero clears it.
		RequestsPerMinute *int64   `json:"requests_per_minute"`
		ApprovalAboveULXC *int64   `json:"approval_above_ulxc,omitempty"`
		AllowedModels     []string `json:"allowed_models"`
		AllowedProviders  []string `json:"allowed_providers"`
		// B19.19 — the marketplace listings the agent may use; empty allows any. Absent (null) keeps
		// what Lens holds, so a client that does not send it cannot clear it.
		AllowedListings []string `json:"allowed_listings"`
		// B28.27 — who the agent may pay and who it may not, by payee id (an agent, a listing, a company or
		// a card merchant). Absent (null) keeps the lists Lens holds; an empty list clears one.
		AllowedPayees []string `json:"allowed_payees"`
		BlockedPayees []string `json:"blocked_payees"`
		// B28.28 — what the agent may pay one payee in a day, keyed by the payee's id as the lists above name
		// it. Absent (null) keeps the caps Lens holds; sent, it replaces them whole, so a payee left out has no cap.
		PayeeDailyLimitsULXC map[string]int64 `json:"payee_daily_limits_ulxc"`
		// B41.4 — the same over the month (Lens B41.104); absent keeps, sent replaces whole.
		PayeeMonthlyLimitsULXC map[string]int64 `json:"payee_monthly_limits_ulxc"`
		// B57.23 — the owner's "always allow" by payee (Lens B41.104), now a field on the rules page. Absent (null) keeps
		// what Lens holds; sent, it replaces them whole. Lens judges an added or raised one as loosening.
		PayeeAllowances map[string]payeeAllowance `json:"payee_allowances"`
		ActiveFrom      string                    `json:"active_from"`
		ActiveUntil     string                    `json:"active_until"`
		Timezone        string                    `json:"timezone"`
		// B41.9 — quiet hours (Lens B41.109), "HH:MM" in Timezone: every payment the agent starts in them waits for
		// approval. Absent keeps what Lens holds; "" and "" clears them.
		QuietFrom  *string `json:"quiet_from,omitempty"`
		QuietUntil *string `json:"quiet_until,omitempty"`
		// B41.10 — country and currency rules (Lens B41.110): the payee's country (ISO code, "EU" or "*") or its account's
		// currency to allow, ask or block. Absent (null) keeps what Lens holds; {} clears one.
		PayeeCountries  map[string]string `json:"payee_countries"`
		PayeeCurrencies map[string]string `json:"payee_currencies"`
		// B19.6 — Lens replaces every other rule on a save, so this is carried back as it was read.
		PauseOnUnusualSpend bool `json:"pause_on_unusual_spend"`
		// B59.19 — "Can use Instant transfer" (Lens B59.15), off by default. Absent (null) keeps what Lens holds, so a
		// save from a screen that does not show the switch never turns it off.
		MayInstantTransfer *bool `json:"may_instant_transfer"`
		// B61.64 — "Merchants and categories" (Lens B61.43): the merchant categories the agent may pay in by card and
		// those it may never pay in. Absent (null) keeps what Lens holds; an empty list clears one.
		AllowedMerchantCategories []string `json:"allowed_merchant_categories"`
		BlockedMerchantCategories []string `json:"blocked_merchant_categories"`
		// B61.87 — the currency the rules are held in and each limit in its minor units (Lens B61.12). Absent, Lens reads
		// the µLXC limits as before; a change of currency names every limit in the new one, as Lens requires.
		Currency           string `json:"currency,omitempty"`
		MaxPerPaymentMinor *int64 `json:"max_per_payment_minor,omitempty"`
		HourlyLimitMinor   *int64 `json:"hourly_limit_minor,omitempty"`
		DailyLimitMinor    *int64 `json:"daily_limit_minor,omitempty"`
		WeeklyLimitMinor   *int64 `json:"weekly_limit_minor,omitempty"`
		MonthlyLimitMinor  *int64 `json:"monthly_limit_minor,omitempty"`
		ApprovalAboveMinor *int64 `json:"approval_above_minor,omitempty"`
	}
	if err := json.Unmarshal(raw, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return nil, false
	}
	// UPSTREAM-BINDS-ONLY lensAgentRulesBody: allowed_currencies, allowed_licences, fx_daily_limit_minor, fx_daily_limit_ulxc, max_commitment_ulxc, may_subscribe, payee_daily_limits_minor, payee_monthly_limits_minor
	body, _ := json.Marshal(in)
	return body, true
}

// ruleBoostBody is a boost as Lens's economy.AgentRuleBoost is asked for one: the limit, raised to, until when.
type ruleBoostBody struct {
	Rule  string    `json:"rule"`
	Value int64     `json:"value"`
	Until time.Time `json:"until"`
}

// handleAgentRulesChallenge — POST /api/agents/{id}/rules-challenge (Lens: …/rules/challenge; B55.14): what a change would do to the agent's
// rules — looser or not, and each rule it changes in the words rules history uses — and, when looser, the challenge its
// save is signed over and the passkeys that may sign it. Lens (B55.13) judges a save, a rollback, a template or a boost
// by the rules it puts in force, and saves nothing here.
func (a *app) handleAgentRulesChallenge(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "rules/challenge")
	if !ok {
		return
	}
	// Lens's economy.RulesProposal: exactly one is set, and Lens says so when not.
	var in struct {
		Rules      json.RawMessage `json:"rules,omitempty"`
		RollbackTo int             `json:"rollback_to,omitempty"`
		Template   string          `json:"template,omitempty"`
		Boost      *ruleBoostBody  `json:"boost,omitempty"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if in.Rules != nil {
		if in.Rules, ok = agentRulesFields(w, in.Rules); !ok {
			return
		}
	}
	// UPSTREAM-BINDS-ONLY lensAgentRulesChallengeBody: none
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
}

// simulatedPayee is Lens's economy.Payee: who a simulated payment goes to — an agent, a listing, a company or
// a card merchant, by its id.
type simulatedPayee struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
}

// payeeAllowance is Lens's economy.PayeeAllowance (B41.104): what an agent may pay one payee in a day or a month
// without approval — the owner's "always allow" (B41.4).
type payeeAllowance struct {
	AmountULXC int64  `json:"amount_ulxc"`
	Per        string `json:"per"`
}

// handleAgentRulesSimulate — POST /api/agents/{id}/rules/simulate (B28.30): would the agent's rules let this
// request through? Lens (B28.306) judges it as it judges a real one, against what the agent has really spent,
// and moves nothing. It answers the verdict (allowed, refused or approval_required), the reason and the
// agent's balance.
func (a *app) handleAgentRulesSimulate(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "rules/simulate")
	if !ok {
		return
	}
	// Lens's economy.SimulatedRequest. With a payee it is a payment to that payee; without one a question to
	// model through provider. at (when it is asked, for the active hours and the periods) is now when absent.
	var in struct {
		AmountULXC int64           `json:"amount_ulxc"`
		Model      string          `json:"model"`
		Provider   string          `json:"provider"`
		Payee      *simulatedPayee `json:"payee"`
		At         *time.Time      `json:"at"`
		// B41.4: judged as though this allowance for the payee were saved (Lens B41.104); it is not.
		AlwaysAllow *payeeAllowance `json:"always_allow,omitempty"`
		// B61.87: a payment from one of the agent's accounts, in its currency's minor units (Lens B61.12); amount_ulxc is
		// then 0.
		AmountMinor int64  `json:"amount_minor,omitempty"`
		Currency    string `json:"currency,omitempty"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensAgentRulesSimulateBody: licence
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
}

// handleAgentWallet — GET /api/agents/{id}/wallet (B46.9): the agent's wallet on the money layer (Lens B46.4) — its
// balance and the details its partner gives for paying into it.
func (a *app) handleAgentWallet(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	suffix, ok := agentSuffix(w, r, "wallet")
	if !ok {
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
}

// handleAgentWallets — GET /api/agents/{id}/wallets (B48.18): its wallets, one of each kind it is, each with its balance
// and how to pay into it, as Lens B48.1 reads them. Lens refuses another workspace's agent (404).
func (a *app) handleAgentWallets(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	suffix, ok := agentSuffix(w, r, "wallets")
	if !ok {
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
}

// handleAgentSummary — GET /api/agents/{id}/summary (B57.20): everything the agent's page shows, as Lens B57.12 reads it
// in one transaction — the agent, safe to spend, the month, what waits for approval, its newest statement lines, its rules
// version, its card and last decline in words, and its currency accounts. Lens refuses another workspace's agent (404).
func (a *app) handleAgentSummary(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	suffix, ok := agentSuffix(w, r, "summary")
	if !ok {
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
}

// handleAgentRulesHistory — GET /api/agents/{id}/rules/history (B28.31): every version of the agent's rules, newest
// first — the first is the rules in force — each with who changed them and how (set, template <id>, rollback to <n>).
// Lens (B28.307) records a version in the transaction of every change that alters the rules.
func (a *app) handleAgentRulesHistory(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	suffix, ok := agentSuffix(w, r, "rules/history")
	if !ok {
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
}

// handleAgentRulesRollback — POST /api/agents/{id}/rules/rollback {"version"} (B28.31): Lens (B28.307) writes that
// version's rules back over the agent's, exactly, and records the rollback as a new version by whoever asked. It
// answers the rules now in force.
func (a *app) handleAgentRulesRollback(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "rules/rollback")
	if !ok {
		return
	}
	var in struct {
		Version int `json:"version"`
		// B55.14: a rollback that loosens the rules is signed over its challenge (Lens B55.13).
		Assertion *passkeyAssertion `json:"assertion,omitempty"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<10)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensAgentRulesRollbackBody: none
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
}

// handleAgentRuleBoosts — GET and POST /api/agents/{id}/rules/boosts (B28.32). GET lists the agent's limits raised for
// now, the soonest to end first. POST {"rule", "value", "until"} raises one of its limits to value until that time:
// Lens (B28.308) judges the rules at each request's time with the boosts in force laid over them, so from until on the
// limit is the rules' again with nothing to undo. Lens refuses a limit the rules do not set, a value not above it, or
// a time not in the future, with its sentence.
func (a *app) handleAgentRuleBoosts(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet && r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "rules/boosts")
	if !ok {
		return
	}
	if r.Method == http.MethodGet {
		a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
		return
	}
	var in struct {
		Rule  string    `json:"rule"`
		Value int64     `json:"value"`
		Until time.Time `json:"until"`
		// B55.14: a boost always loosens the rules, so it is signed once the workspace has a key (Lens B55.13).
		Assertion *passkeyAssertion `json:"assertion,omitempty"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<10)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensAgentRuleBoostBody: none
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
}

// handleAgentRuleBoostEnd — DELETE /api/agents/{id}/rules/boosts/{rule} (B28.32): ends the agent's boost on that limit
// now, before its time; the limit is the rules' again. Lens answers 404 when no boost on it is in force.
func (a *app) handleAgentRuleBoostEnd(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodDelete {
		methodNotAllowed(w, http.MethodDelete)
		return
	}
	suffix, ok := agentSuffix(w, r, "rules/boosts")
	if !ok {
		return
	}
	rule, ok := pathID(w, "limit", r.PathValue("rule"))
	if !ok {
		return
	}
	a.agentBankRelay(w, r, t, http.MethodDelete, suffix+"/"+url.PathEscape(rule), nil)
}

// handleAgentStatement — GET /api/agents/{id}/statement: the agent's last 100 lines. With ?from=, ?to=
// or ?format= (B19.22) it is the agent's statement for that period instead, as JSON, a CSV, (B28.55) a PDF or (B28.56) a journal; with ?kind=,
// ?q= or ?cursor= (B28.51) too, so a search, a filter or a page past the newest lines reads the period statement; and
// with ?group=day (B57.24), the lines by model and day.
func (a *app) handleAgentStatement(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	suffix, ok := agentSuffix(w, r, "statement")
	if !ok {
		return
	}
	if q := r.URL.Query(); q.Has("from") || q.Has("to") || q.Has("format") || q.Has("kind") || q.Has("q") || q.Has("cursor") || q.Has("group") {
		a.agentStatementRelay(w, r, t, suffix)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
}

// handleBankStatement — GET /api/agents/statement?from=&to=&format=: B19.22, every account in the
// workspace's agent bank for the period.
func (a *app) handleBankStatement(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentStatementRelay(w, r, t, "/agents/statement")
}

// handleAgentAnalytics — GET /api/agents/{id}/analytics (B28.53): the agent's spend for [from, to) by day, model
// and destination (Lens B28.326), whose buckets' out_ulxc sum to its statement's for the same period. Only from and
// to are sent up.
func (a *app) handleAgentAnalytics(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	suffix, ok := agentSuffix(w, r, "analytics")
	if !ok {
		return
	}
	in, up := r.URL.Query(), url.Values{}
	for _, k := range []string{"from", "to"} {
		if v := in.Get(k); v != "" {
			up.Set(k, v)
		}
	}
	path := lensWorkspacePath(t, suffix)
	if len(up) > 0 {
		path += "?" + up.Encode()
	}
	a.agentBankRelayPath(w, r, t, http.MethodGet, path, nil)
}

// maxStatementBytes bounds a period statement the BFF passes on; a longer one asks for a shorter period.
const maxStatementBytes = 32 << 20

// agentStatementRelay asks Lens for a period statement (Lens B19.5) and answers with it: JSON, or the
// CSV file (or, B28.55, the PDF; B28.56, the journal CSV) with Lens's filename. Only from, to and format are sent up, and (B28.51) kind, q, limit and cursor, with
// which Lens keeps the lines of those kinds holding q and pages them newest first; Lens reads the dates (a
// YYYY-MM-DD date is midnight UTC, the period is [from, to)) and its sentence on a bad one is relayed. B57.24: group
// too, which may only be day (Lens B57.13: each model's questions on a day one line), and a limit of 1 to 500; any
// other is refused here.
func (a *app) agentStatementRelay(w http.ResponseWriter, r *http.Request, t tenant, suffix string) {
	q := r.URL.Query()
	if g := q.Get("group"); g != "" && g != "day" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "group must be day"})
		return
	}
	if v := q.Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err != nil || n < 1 || n > maxStatementLines {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "limit must be between 1 and 500"})
			return
		}
	}
	a.statementRelay(w, r, t, lensWorkspacePath(t, suffix), "from", "to", "format", "kind", "q", "group", "limit", "cursor")
}

// listRelay is agentBankRelayPath for a GET of a list Lens also writes as a CSV (B28.59, Lens B28.332): with
// ?format=csv the same list comes back as Lens's file, one row per item of its JSON list, with Lens's filename. No
// other query key is sent up.
func (a *app) listRelay(w http.ResponseWriter, r *http.Request, t tenant, path string) {
	if r.URL.Query().Get("format") == "csv" {
		a.statementRelay(w, r, t, path, "format")
		return
	}
	a.agentBankRelayPath(w, r, t, http.MethodGet, path, nil)
}

// maxStatementLines is the most lines one page of a statement asks Lens for (B57.24).
const maxStatementLines = 500

// statementRelay is agentStatementRelay for any Lens statement path, sending up only the query keys named (B56.15: a
// currency account's statement, /v1/money/accounts/{id}/statement, takes from, to and format).
func (a *app) statementRelay(w http.ResponseWriter, r *http.Request, t tenant, path string, keys ...string) {
	suffix := strings.TrimPrefix(path, lensWorkspacePath(t, ""))
	in, up := r.URL.Query(), url.Values{}
	for _, k := range keys {
		if v := in.Get(k); v != "" {
			up.Set(k, v)
		}
	}
	target := a.cfg.lensBaseURL + path
	if len(up) > 0 {
		target += "?" + up.Encode()
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, target, nil)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream request"})
		return
	}
	req.Header.Set("Authorization", "Bearer "+t.token) // the SESSION's workspace token, server-side only
	resp, err := a.client.Do(req)
	if err != nil {
		log.Printf("bff: agent statement %s: %v", suffix, err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream unreachable"})
		return
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxStatementBytes+1))
	asFile := map[string]string{"csv": "text/csv; charset=utf-8", "journal": "text/csv; charset=utf-8", "pdf": "application/pdf",
		"xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}[up.Get("format")]
	switch {
	case err != nil:
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
	case resp.StatusCode >= 200 && resp.StatusCode < 300 && len(raw) > maxStatementBytes:
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "This statement is too long to download at once — choose a shorter period."})
	case resp.StatusCode >= 200 && resp.StatusCode < 300 && asFile != "":
		w.Header().Set("Content-Type", asFile)
		if cd := resp.Header.Get("Content-Disposition"); cd != "" {
			w.Header().Set("Content-Disposition", cd)
		}
		w.WriteHeader(resp.StatusCode)
		// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- the statement CSV under text/csv, PDF under application/pdf or workbook under the xlsx type, and every response carries nosniff (setSecurityHeaders)
		_, _ = w.Write(raw)
	case resp.StatusCode >= 200 && resp.StatusCode < 300 && json.Valid(raw):
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(resp.StatusCode)
		// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- Lens's body sent as application/json, and every response carries nosniff (setSecurityHeaders)
		_, _ = w.Write(raw)
	case resp.StatusCode >= 400 && resp.StatusCode < 500:
		var refusal struct {
			Error string `json:"error"`
			Code  string `json:"code"`
			Field string `json:"field"`
		}
		if json.Unmarshal(raw, &refusal) != nil || refusal.Error == "" {
			refusal.Error = "Lens refused this"
		}
		writeJSON(w, resp.StatusCode, refusalBody(refusal.Error, refusal.Code, refusal.Field))
	default:
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
	}
}

// handleAgentClaim — POST /api/agents/{id}/claim (B19.23): Lens B19.11 gives an agent with no owner no
// balance until a person claims it; the owner is whoever the session's credential names. No body.
func (a *app) handleAgentClaim(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	if suffix, ok := agentSuffix(w, r, "claim"); ok {
		a.agentBankRelay(w, r, t, http.MethodPost, suffix, nil)
	}
}

// handleAgent — PATCH /api/agents/{id} (B28.21): renames the agent and/or sets what it is for, and (B57.124) its
// helper's colour, (B57.22) its face, and (B61.102) its picture. Any of them; an absent name or description is sent as
// null and an absent colour, face or picture not at all, which Lens leaves as it is. Lens answers the agent.
func (a *app) handleAgent(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPatch {
		methodNotAllowed(w, http.MethodPatch)
		return
	}
	id, ok := pathID(w, "agent id", r.PathValue("id"))
	if !ok {
		return
	}
	var in struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
		Colour      *string `json:"colour,omitempty"`  // B57.124: its helper; left out, Lens keeps the colour it has
		Face        *string `json:"face,omitempty"`    // B57.22: circle, squircle, hexagon or flower; left out, Lens keeps it
		Picture     *string `json:"picture,omitempty"` // B61.102: one of the gallery's; Lens sets the colour it is drawn in
		// B28.35: an RFC 3339 time gives it an end date, null clears it; left out, Lens keeps the date it has. A later
		// date or none carries the passkey's assertion over …/end-date/challenge (Lens B28.311).
		EndsAt    json.RawMessage   `json:"ends_at,omitempty"`
		Assertion *passkeyAssertion `json:"assertion,omitempty"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if in.Name == nil && in.Description == nil && in.Colour == nil && in.Face == nil && in.Picture == nil && in.EndsAt == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "send a new name, a description, a colour, a face, a picture, an end date, or any of them"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensAgentUpdateBody: role, role_word
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPatch, "/agents/"+url.PathEscape(id), body)
}

// handleAgentEndDateChallenge — POST /api/agents/{id}/end-date-challenge {"ends_at": "<RFC 3339 time>" or null} (Lens:
// …/end-date/challenge, B28.311): the challenge giving the agent exactly that later end date, or none, is signed over,
// and the passkeys that may sign it. A first or earlier date needs none: it applies at once.
func (a *app) handleAgentEndDateChallenge(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "end-date/challenge")
	if !ok {
		return
	}
	var in struct {
		EndsAt *time.Time `json:"ends_at"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<12)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": `send {"ends_at": "<RFC 3339 time>" or null}`})
		return
	}
	// UPSTREAM-BINDS-ONLY lensAgentEndDateChallengeBody: none
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
}

// handleAgentArchive — POST /api/agents/{id}/archive (B28.21): Lens retires the agent in one step — its
// whole balance back to the workspace as one withdraw entry, its proxy keys revoked, its top-up and
// schedules stopped — and answers what it did: swept_ulxc, revoked_keys, archived_at.
func (a *app) handleAgentArchive(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	if suffix, ok := agentSuffix(w, r, "archive"); ok {
		a.agentBankRelay(w, r, t, http.MethodPost, suffix, nil)
	}
}

// handleAgentCard — GET and POST /api/agents/{id}/card (B19.24): Lens B19.12's virtual card, Stripe
// Issuing in test mode. GET is the card and every authorisation on it, approved or declined with Lens's
// reason and the ECB rate it was converted at; Lens answers 404 when the agent has none. POST issues one:
// Stripe needs a cardholder — the person, and the billing address a merchant may ask for.
func (a *app) handleAgentCard(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet && r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "card")
	if !ok {
		return
	}
	if r.Method == http.MethodGet {
		if r.Header.Get("X-Talyvor-No-Card") == "empty" {
			a.agentCardOrNone(w, r, t, suffix)
			return
		}
		a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
		return
	}
	// Lens agentcard.Cardholder.
	var in struct {
		FirstName  string `json:"first_name"`
		LastName   string `json:"last_name"`
		Email      string `json:"email"`
		Phone      string `json:"phone_number"` // E.164; Lens falls back to an unallocated number in test mode when empty (B27.21)
		Line1      string `json:"line1"`
		Line2      string `json:"line2"`
		City       string `json:"city"`
		PostalCode string `json:"postal_code"`
		Country    string `json:"country"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensAgentCardBody: none
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
}

// agentCardOrNone — B61.149: GET /api/agents/{id}/card with X-Talyvor-No-Card: empty. An agent with no card is an
// answer, not an error: Lens's 404 "this agent has no card" comes back 200 {"card": null, "authorizations": []}, so the
// screens that list agents ask no request that fails. Every other answer is Lens's, as the plain read relays it. The
// phone still reads the 404 (talyvor-mobile bff-client), which is why the empty answer is asked for, not the default.
func (a *app) agentCardOrNone(w http.ResponseWriter, r *http.Request, t tenant, suffix string) {
	held := &heldReply{header: http.Header{}}
	a.agentBankRelay(held, r, t, http.MethodGet, suffix, nil)
	if held.status == http.StatusNotFound && strings.Contains(held.body.String(), "has no card") {
		writeJSON(w, http.StatusOK, map[string]any{"card": nil, "authorizations": []any{}})
		return
	}
	for k, v := range held.header {
		w.Header()[k] = v
	}
	w.WriteHeader(held.status)
	// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- the relay's own JSON body, and every response carries nosniff (setSecurityHeaders)
	_, _ = w.Write(held.body.Bytes())
}

// heldReply keeps a relay's answer so agentCardOrNone can read it before the browser does.
type heldReply struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (h *heldReply) Header() http.Header { return h.header }

func (h *heldReply) WriteHeader(status int) {
	if h.status == 0 {
		h.status = status
	}
}

func (h *heldReply) Write(p []byte) (int, error) {
	if h.status == 0 {
		h.status = http.StatusOK
	}
	return h.body.Write(p)
}

// handleAgentCardFreeze — POST /api/agents/{id}/card/freeze and /card/unfreeze (B28.360, for B28.97): Lens stops
// every purchase on the agent's card, or lets them through again. A purchase on a frozen card is declined with
// Lens's reason and nothing leaves the wallet; the card Lens answers carries `frozen`, as GET …/card reads it back.
func (a *app) handleAgentCardFreeze(freeze bool) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		action := "card/unfreeze"
		if freeze {
			action = "card/freeze"
		}
		if suffix, ok := agentSuffix(w, r, action); ok {
			a.agentBankRelay(w, r, t, http.MethodPost, suffix, nil)
		}
	}
}

// handleAgentCardEnd — POST /api/agents/{id}/card/replace and /card/cancel (B28.47, Lens B28.321). Replace: Lens
// issues a new card to the same cardholder, carrying the old one's freeze and merchant lock, and cancels the old one;
// 201, the new card. Cancel: the card is cancelled for good and the agent holds none until it is issued another; 200,
// the cancelled card. A purchase on a cancelled card is declined and nothing leaves the agent.
func (a *app) handleAgentCardEnd(action string) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		if suffix, ok := agentSuffix(w, r, "card/"+action); ok {
			a.agentBankRelay(w, r, t, http.MethodPost, suffix, nil)
		}
	}
}

// handleAgentPay — POST /api/agents/{id}/pay: the agent pays another of this workspace's agents,
// judged by the payer's rules. A payment above its approval amount is refused naming the approval
// it filed; once a person approves that, the same payment sent again goes through, once.
func (a *app) handleAgentPay(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "pay")
	if !ok {
		return
	}
	var in struct {
		ToAgentID  string `json:"to_agent_id"`
		AmountULXC int64  `json:"amount_ulxc"`
		Memo       string `json:"memo"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensAgentPayBody: amount_minor, currency, funding
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
}

// handleAgentApprovals — GET /api/agents/approvals.
func (a *app) handleAgentApprovals(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.listRelay(w, r, t, lensWorkspacePath(t, "/agents/approvals"))
}

// handlePaymentProof — GET /api/payment-proofs/{id} (B62.3): what the owner was shown and signed, the rule, the key
// and what was sent. Lens answers it to the workspace's owner only, and 404 for a payment of another workspace or one
// with no record.
func (a *app) handlePaymentProof(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/agents/payment-proofs/"+url.PathEscape(r.PathValue("id")), nil)
}

// handleAgentDecision — POST /api/agents/approvals/{id}/approve and /deny.
func (a *app) handleAgentDecision(decision string) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		id, ok := pathID(w, "approval id", r.PathValue("id"))
		if !ok {
			return
		}
		// B19.10: once the workspace has a passkey, Lens takes the decision only with an assertion over
		// this approval's challenge. A decision without one is sent as before — Lens says whether it may.
		// B41.4: always_allow (Lens B41.104) approves and saves an allowance for the payee; Lens judges it.
		// B55.19: reason (Lens B55.18) is why the owner declined, shown to the agent; Lens takes it on deny only.
		// B28.42: note (Lens B28.317) is for the record, with either decision; Lens trims it, caps it and names who decided.
		var in struct {
			Assertion   *passkeyAssertion `json:"assertion,omitempty"`
			AlwaysAllow *payeeAllowance   `json:"always_allow,omitempty"`
			Reason      *string           `json:"reason,omitempty"`
			Note        *string           `json:"note,omitempty"`
		}
		if r.ContentLength != 0 {
			if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil && err != io.EOF {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
				return
			}
		}
		if decision != "deny" {
			in.Reason = nil
		}
		var body []byte
		if in.Assertion != nil || in.AlwaysAllow != nil || in.Reason != nil || in.Note != nil {
			// UPSTREAM-BINDS-ONLY lensApprovalDecisionBody: none
			body, _ = json.Marshal(in)
		}
		a.agentBankRelay(w, r, t, http.MethodPost, "/agents/approvals/"+url.PathEscape(id)+"/"+decision, body)
	}
}

// B19.10 — approvals with Face ID, on the phone. Lens (B19.16) keeps the owner's passkeys, the challenge
// each approval is signed over, and each device's push subscription, because the BFF keeps nothing
// across a restart; these relay the browser's ceremony and subscription to it, rebuilt field by field.
//
//	POST   /api/agents/passkeys/challenge          a registration challenge and the RP ID
//	GET    /api/agents/passkeys                    the workspace's passkeys
//	POST   /api/agents/passkeys                    {credential_id, name, public_key, client_data_json, authenticator_data, assertion?}
//	DELETE /api/agents/passkeys                    {credential_id}: B55.16, removed at once unless it is the last key (409)
//	GET    /api/agents/keys                        B55.16: every active passkey and phone key, by name
//	POST   /api/agents/approvals/{id}/challenge    the challenge approving or denying one approval is signed over
//	                                               {"always_allow"?}: approving with always allow signs it too (B54.34)
//	GET    /api/agents/push/public-key             the key a browser subscribes to pushes with
//	POST   /api/agents/push/subscriptions          {endpoint, keys: {p256dh, auth}}
//	DELETE /api/agents/push/subscriptions          {endpoint}
//
// Approve and deny (handleAgentDecision) carry {"assertion": {…}} once the workspace has a passkey.

// passkeyAssertion is a passkey's signature over an approval's challenge, all base64url.
type passkeyAssertion struct {
	CredentialID      string `json:"credential_id"`
	ClientDataJSON    string `json:"client_data_json"`
	AuthenticatorData string `json:"authenticator_data"`
	Signature         string `json:"signature"`
	// B40.37: a phone's device key signs instead (Lens's passkey.Assertion, B40.4); forwarded unchanged.
	DeviceID  string `json:"device_id,omitempty"`
	Challenge string `json:"challenge,omitempty"`
}

// handlePasskeyChallenge — POST /api/agents/passkeys/challenge.
func (a *app) handlePasskeyChallenge(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodPost, "/agents/passkeys/challenge", nil)
}

// handlePasskeys — GET /api/agents/passkeys lists them; POST registers one.
func (a *app) handlePasskeys(w http.ResponseWriter, r *http.Request, t tenant) {
	switch r.Method {
	case http.MethodGet:
		a.agentBankRelay(w, r, t, http.MethodGet, "/agents/passkeys", nil)
	case http.MethodPost:
		var in struct {
			CredentialID      string `json:"credential_id"`
			Name              string `json:"name"`
			PublicKey         string `json:"public_key"`
			ClientDataJSON    string `json:"client_data_json"`
			AuthenticatorData string `json:"authenticator_data"`
			// B50.22: once the workspace has a key, one of them signs this registration's challenge (Lens B50.20).
			Assertion *passkeyAssertion `json:"assertion,omitempty"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}
		// UPSTREAM-BINDS-ONLY lensPasskeyRegisterBody: none
		body, _ := json.Marshal(in)
		a.agentBankRelay(w, r, t, http.MethodPost, "/agents/passkeys", body)
	case http.MethodDelete:
		// B55.16: the id rides in the body, as a push subscription's endpoint does, because /api/agents/passkeys/{id}
		// would collide with every /api/agents/{id}/… route. Lens needs no signature (stopping is instant) and refuses
		// the workspace's last key, or one that owns an agent's account, with its sentence.
		var in struct {
			CredentialID string `json:"credential_id"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<12)).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}
		id, ok := pathID(w, "passkey id", in.CredentialID)
		if !ok {
			return
		}
		a.agentBankRelay(w, r, t, http.MethodDelete, "/agents/passkeys/"+url.PathEscape(id), nil)
	default:
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPost+", "+http.MethodDelete)
	}
}

// handleApprovalKeys — GET /api/agents/keys (B55.16): Lens's active passkeys and phone keys, each by name.
func (a *app) handleApprovalKeys(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/agents/keys", nil)
}

// handleApprovalChallenge — POST /api/agents/approvals/{id}/challenge.
func (a *app) handleApprovalChallenge(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	id, ok := pathID(w, "approval id", r.PathValue("id"))
	if !ok {
		return
	}
	// B54.34: approving with always_allow signs that allowance too (Lens B54.29), so its challenge is asked for with it.
	var in struct {
		AlwaysAllow *payeeAllowance `json:"always_allow,omitempty"`
	}
	if r.ContentLength != 0 {
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil && err != io.EOF {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}
	}
	var body []byte
	if in.AlwaysAllow != nil {
		// UPSTREAM-BINDS-ONLY lensApprovalChallengeBody: none
		body, _ = json.Marshal(in)
	}
	a.agentBankRelay(w, r, t, http.MethodPost, "/agents/approvals/"+url.PathEscape(id)+"/challenge", body)
}

// B55.3 — a key let in from another device (Lens B55.1). A passkey or phone key registered with no assertion in a workspace
// that has a key answers 202 {"enrolment": {"id", "code", "expires_at"}} and waits for a key the workspace has to let it in.
//
//	GET  /api/agents/keys/enrolments                the keys waiting
//	GET  /api/agents/keys/enrolments/{id}           one, whatever its status
//	POST /api/agents/keys/enrolments/{id}/challenge the challenge letting it in is signed over
//	POST /api/agents/keys/enrolments/{id}/approve   {assertion} by a passkey or phone key the workspace has
//	POST /api/agents/keys/enrolments/{id}/decline   it can never be let in after

// handleKeyEnrolments — GET /api/agents/keys/enrolments.
func (a *app) handleKeyEnrolments(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/agents/keys/enrolments", nil)
}

// handleKeyEnrolment — GET /api/agents/keys/enrolments/{id}.
func (a *app) handleKeyEnrolment(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	if id, ok := pathID(w, "enrolment id", r.PathValue("id")); ok {
		a.agentBankRelay(w, r, t, http.MethodGet, "/agents/keys/enrolments/"+url.PathEscape(id), nil)
	}
}

// handleKeyEnrolmentAction — POST /api/agents/keys/enrolments/{id}/challenge, …/approve and …/decline.
func (a *app) handleKeyEnrolmentAction(action string) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		id, ok := pathID(w, "enrolment id", r.PathValue("id"))
		if !ok {
			return
		}
		var body []byte
		if action == "approve" {
			var in struct {
				Assertion *passkeyAssertion `json:"assertion"`
			}
			if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil || in.Assertion == nil {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "letting a key in needs a key the workspace has to sign it"})
				return
			}
			// UPSTREAM-BINDS-ONLY lensKeyEnrolmentApproveBody: none
			body, _ = json.Marshal(in)
		}
		a.agentBankRelay(w, r, t, http.MethodPost, "/agents/keys/enrolments/"+url.PathEscape(id)+"/"+action, body)
	}
}

// handlePushPublicKey — GET /api/agents/push/public-key.
func (a *app) handlePushPublicKey(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/agents/push/public-key", nil)
}

// handlePushSubscriptions — POST /api/agents/push/subscriptions subscribes this device; DELETE forgets it.
func (a *app) handlePushSubscriptions(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost && r.Method != http.MethodDelete {
		methodNotAllowed(w, http.MethodPost+", "+http.MethodDelete)
		return
	}
	var in struct {
		Endpoint string `json:"endpoint"`
		Keys     struct {
			P256dh string `json:"p256dh"`
			Auth   string `json:"auth"`
		} `json:"keys"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil || in.Endpoint == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "a push subscription needs its endpoint"})
		return
	}
	if r.Method == http.MethodDelete {
		// UPSTREAM-BINDS-ONLY lensPushUnsubscribeBody: none
		body, _ := json.Marshal(map[string]string{"endpoint": in.Endpoint})
		a.agentBankRelay(w, r, t, http.MethodDelete, "/agents/push/subscriptions", body)
		return
	}
	// UPSTREAM-BINDS-ONLY lensPushSubscribeBody: keys
	// ("keys" IS sent: it is the object p256dh and auth travel in. The register reads leaf json tags,
	// so the container is declared here instead of read.)
	body, _ := json.Marshal(in)
	a.agentBankRelay(w, r, t, http.MethodPost, "/agents/push/subscriptions", body)
}

// B19.20 — the bank's safety controls: one switch that stops every agent (Lens B19.7), pausing one agent,
// the unusual-spend alerts and the month-end forecast (Lens B19.6).
//
//	GET  /api/agents/alerts                      unusual-spend alerts, newest first, and the rule that raises them
//	GET  /api/agents/forecast                    each agent's and the workspace's month-end spend
//	GET  /api/agents/safe-to-spend               B45.11: each agent's and the company's safe to spend this month (Lens B41.105)
//	GET  /api/agents/briefing                    B41.6: this morning's briefing — approvals, blocked, bills due, yesterday's spend (Lens B41.106)
//	POST /api/agents/pause-all   {"reason"}      every agent, those created later included
//	POST /api/agents/resume-all                  lifts it; an agent paused on its own stays paused
//	POST /api/agents/{id}/pause  {"reason"}      one agent
//	POST /api/agents/{id}/resume
//	POST /api/agents/{id}/resume-challenge, /api/agents/resume-all/challenge
//	                                             B41.8: once the workspace has a passkey or device key, resume and
//	                                             resume-all carry {"assertion"} over this challenge (Lens B41.108)

// handleAgentAlerts — GET /api/agents/alerts.
func (a *app) handleAgentAlerts(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/agents/alerts", nil)
}

// handleAgentForecast — GET /api/agents/forecast, as of now.
func (a *app) handleAgentForecast(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/agents/forecast", nil)
}

// handleAgentsSafeToSpend — GET /api/agents/safe-to-spend, as of now.
func (a *app) handleAgentsSafeToSpend(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/agents/safe-to-spend", nil)
}

// handleAgentsBriefing — GET /api/agents/briefing, this morning's, as of now.
func (a *app) handleAgentsBriefing(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/agents/briefing", nil)
}

// handleAgentsPauseAll — POST /api/agents/pause-all {"reason"} and /api/agents/resume-all.
func (a *app) handleAgentsPauseAll(pause bool) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		if !pause {
			if body, ok := resumeBody(w, r); ok {
				a.agentBankRelay(w, r, t, http.MethodPost, "/agents/resume-all", body)
			}
			return
		}
		var in struct {
			Reason string `json:"reason"`
		}
		if r.ContentLength != 0 {
			if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil && err != io.EOF {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
				return
			}
		}
		// UPSTREAM-BINDS-ONLY lensAgentPauseAllBody: none
		body, _ := json.Marshal(map[string]string{"reason": in.Reason})
		a.agentBankRelay(w, r, t, http.MethodPost, "/agents/pause-all", body)
	}
}

// handleAgentPause — POST /api/agents/{id}/pause {"reason"} and /api/agents/{id}/resume.
func (a *app) handleAgentPause(pause bool) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		action := "resume"
		if pause {
			action = "pause"
		}
		suffix, ok := agentSuffix(w, r, action)
		if !ok {
			return
		}
		if !pause {
			if body, ok := resumeBody(w, r); ok {
				a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
			}
			return
		}
		var why struct {
			Reason string `json:"reason"`
		}
		if r.ContentLength != 0 {
			if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&why); err != nil && err != io.EOF {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
				return
			}
		}
		// UPSTREAM-BINDS-ONLY lensAgentPauseBody: none
		body, _ := json.Marshal(map[string]string{"reason": why.Reason})
		a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
	}
}

// resumeBody rebuilds a resume's optional {"assertion"}: stopping is instant, restarting is signed (B41.8, Lens
// B41.108). A resume without one is sent as before — Lens says whether the workspace's keys let it through.
func resumeBody(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	var in struct {
		Assertion *passkeyAssertion `json:"assertion,omitempty"`
	}
	if r.ContentLength != 0 {
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil && err != io.EOF {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return nil, false
		}
	}
	if in.Assertion == nil {
		return nil, true
	}
	// UPSTREAM-BINDS-ONLY lensAgentResumeBody: none
	body, _ := json.Marshal(in)
	return body, true
}

// handleResumeChallenge — POST /api/agents/{id}/resume-challenge (Lens: …/resume/challenge), and /api/agents/resume-all/challenge when all.
func (a *app) handleResumeChallenge(all bool) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		if all {
			a.agentBankRelay(w, r, t, http.MethodPost, "/agents/resume-all/challenge", nil)
			return
		}
		if suffix, ok := agentSuffix(w, r, "resume/challenge"); ok {
			a.agentBankRelay(w, r, t, http.MethodPost, suffix, nil)
		}
	}
}

// B19.21 — scheduled payments and automatic top-ups (Lens B19.8; a schedule that pays a marketplace
// listing, B19.17). Lens runs both every minute and pays each tick once.
//
//	GET  /api/agents/schedules                     every schedule in the workspace (B28.59: ?format=csv as a CSV)
//	POST /api/agents/{id}/schedules                {to_agent_id | to_listing_id, amount_ulxc, memo, every, first_run_at}
//	GET  /api/agents/schedules/{sid}/runs          each tick: paid, or refused and why
//	POST /api/agents/schedules/{sid}/stop          stops it (Lens: DELETE …/agents/schedules/{sid})
//	POST /api/agents/schedules/{sid}/edit          B28.77: {to_agent_id | to_payee_id, amount_ulxc | amount_minor, memo, every,
//	                                               next_run_at, end_at}, an absent field kept (Lens: PATCH …/agents/schedules/{sid})
//	POST /api/agents/schedules/{sid}/pause         B28.77: no tick runs and nothing is paid until it is resumed
//	POST /api/agents/schedules/{sid}/resume        B28.77: from its next tick still to come; the missed ones are not paid
//	POST /api/agents/{id}/schedule-challenge       B28.477: once the workspace has a passkey or the phone's key, creating
//	POST /api/agents/schedules/{sid}/edit-challenge   a schedule, an edit that lets it pay more and resuming one carry
//	POST /api/agents/schedules/{sid}/resume-challenge {"assertion"} over the challenge for that same body (Lens …/challenge)
//	GET, PUT, DELETE /api/agents/{id}/topup        {below_ulxc, to_ulxc}; GET is Lens's 404 when there is none

// handleAgentSchedules — GET /api/agents/schedules.
func (a *app) handleAgentSchedules(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.listRelay(w, r, t, lensWorkspacePath(t, "/agents/schedules"))
}

// handleAgentSchedule — POST /api/agents/{id}/schedules: the agent pays another agent, or a listing, every
// hour, day, week or month.
func (a *app) handleAgentSchedule(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "schedules")
	if !ok {
		return
	}
	if body, ok := scheduleCreateBody(w, r, true); ok {
		a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
	}
}

// handleAgentScheduleChallenge — POST /api/agents/{id}/schedule-challenge (Lens: …/schedules/challenge, B28.477): the
// challenge creating exactly this schedule is signed over, and the passkeys that may sign it. The body is the one
// POST /api/agents/{id}/schedules is then sent, without its assertion.
func (a *app) handleAgentScheduleChallenge(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "schedules/challenge")
	if !ok {
		return
	}
	if body, ok := scheduleCreateBody(w, r, false); ok {
		a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
	}
}

// scheduleCreateBody rebuilds a new schedule field by field, as creating it and its challenge both send it, so the two
// sign alike. B48.57: to_crypto with network is a standing order of amount_minor USDC out of the agent's crypto wallet. B30.96: to_payee_id is a standing order to a saved outside payee (Lens B30.18): amount_minor of currency a
// tick until end_at. B28.477: once the workspace has a key, creating it carries {"assertion"} over the challenge for this
// same body; the challenge never carries one.
func scheduleCreateBody(w http.ResponseWriter, r *http.Request, signed bool) ([]byte, bool) {
	var in struct {
		ToAgentID   string            `json:"to_agent_id"`
		ToListingID string            `json:"to_listing_id"`
		ToPayeeID   string            `json:"to_payee_id"`
		AmountULXC  int64             `json:"amount_ulxc"`
		AmountMinor int64             `json:"amount_minor"`
		Currency    string            `json:"currency"`
		Memo        string            `json:"memo"`
		Every       string            `json:"every"`
		FirstRunAt  *string           `json:"first_run_at"`
		EndAt       *string           `json:"end_at"`
		ToCrypto    string            `json:"to_crypto,omitempty"` // B48.57: USDC out of the agent's crypto wallet (Lens B48.13)
		Network     string            `json:"network,omitempty"`
		Assertion   *passkeyAssertion `json:"assertion,omitempty"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return nil, false
	}
	if !signed {
		in.Assertion = nil
	}
	// UPSTREAM-BINDS-ONLY lensAgentScheduleBody: none
	body, _ := json.Marshal(in)
	return body, true
}

// scheduleSuffix is the Lens suffix for one of this workspace's schedules, or false having answered 400.
func scheduleSuffix(w http.ResponseWriter, r *http.Request) (string, bool) {
	id, ok := pathID(w, "schedule id", r.PathValue("sid"))
	if !ok {
		return "", false
	}
	return "/agents/schedules/" + url.PathEscape(id), true
}

// handleAgentScheduleRuns — GET /api/agents/schedules/{sid}/runs.
func (a *app) handleAgentScheduleRuns(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	if suffix, ok := scheduleSuffix(w, r); ok {
		a.agentBankRelay(w, r, t, http.MethodGet, suffix+"/runs", nil)
	}
}

// handleAgentScheduleStop — POST /api/agents/schedules/{sid}/stop.
func (a *app) handleAgentScheduleStop(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	if suffix, ok := scheduleSuffix(w, r); ok {
		a.agentBankRelay(w, r, t, http.MethodDelete, suffix, nil)
	}
}

// handleAgentScheduleEdit — POST /api/agents/schedules/{sid}/edit: the owner changes a running or paused schedule's
// payee, amount, memo, cadence, next tick or end (Lens B28.347). Only the fields sent reach Lens; Lens keeps the rest.
func (a *app) handleAgentScheduleEdit(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := scheduleSuffix(w, r)
	if !ok {
		return
	}
	if body, ok := scheduleEditBody(w, r, true); ok {
		a.agentBankRelay(w, r, t, http.MethodPatch, suffix, body)
	}
}

// handleAgentScheduleEditChallenge — POST /api/agents/schedules/{sid}/edit-challenge (Lens: …/schedules/{sid}/challenge,
// B28.477): the challenge an edit that lets the schedule pay more is signed over, for exactly the edit
// POST …/edit is then sent, without its assertion.
func (a *app) handleAgentScheduleEditChallenge(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := scheduleSuffix(w, r)
	if !ok {
		return
	}
	if body, ok := scheduleEditBody(w, r, false); ok {
		a.agentBankRelay(w, r, t, http.MethodPost, suffix+"/challenge", body)
	}
}

// scheduleEditBody rebuilds an edit with only the fields sent, as the edit and its challenge both send it. B28.477: an
// edit that changes the payee, raises the amount, makes the cadence faster, brings the next tick forward or moves the end
// later carries {"assertion"} once the workspace has a key; the challenge never carries one.
func scheduleEditBody(w http.ResponseWriter, r *http.Request, signed bool) ([]byte, bool) {
	var in struct {
		ToAgentID   *string           `json:"to_agent_id,omitempty"`
		ToPayeeID   *string           `json:"to_payee_id,omitempty"`
		AmountULXC  *int64            `json:"amount_ulxc,omitempty"`
		AmountMinor *int64            `json:"amount_minor,omitempty"`
		Memo        *string           `json:"memo,omitempty"`
		Every       *string           `json:"every,omitempty"`
		NextRunAt   *string           `json:"next_run_at,omitempty"`
		EndAt       *string           `json:"end_at,omitempty"`
		Assertion   *passkeyAssertion `json:"assertion,omitempty"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return nil, false
	}
	if !signed {
		in.Assertion = nil
	}
	// UPSTREAM-BINDS-ONLY lensAgentScheduleEditBody: none
	body, _ := json.Marshal(in)
	return body, true
}

// handleAgentSchedulePause — POST /api/agents/schedules/{sid}/pause and …/resume (Lens B28.347).
func (a *app) handleAgentSchedulePause(action string) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, http.MethodPost)
			return
		}
		suffix, ok := scheduleSuffix(w, r)
		if !ok {
			return
		}
		// B28.477: resuming carries {"assertion"} over …/resume-challenge's challenge once the workspace has a key, as
		// resuming an agent does; pausing never does.
		var body []byte
		if action == "resume" {
			if body, ok = resumeBody(w, r); !ok {
				return
			}
		}
		a.agentBankRelay(w, r, t, http.MethodPost, suffix+"/"+action, body)
	}
}

// handleAgentScheduleResumeChallenge — POST /api/agents/schedules/{sid}/resume-challenge (Lens: …/resume/challenge,
// B28.477): the challenge resuming the schedule is signed over. No body goes up.
func (a *app) handleAgentScheduleResumeChallenge(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	if suffix, ok := scheduleSuffix(w, r); ok {
		a.agentBankRelay(w, r, t, http.MethodPost, suffix+"/resume/challenge", nil)
	}
}

// handleAgentTopUp — GET, PUT and DELETE /api/agents/{id}/topup.
func (a *app) handleAgentTopUp(w http.ResponseWriter, r *http.Request, t tenant) {
	suffix, ok := agentSuffix(w, r, "topup")
	if !ok {
		return
	}
	switch r.Method {
	case http.MethodGet, http.MethodDelete:
		a.agentBankRelay(w, r, t, r.Method, suffix, nil)
	case http.MethodPut:
		var in struct {
			BelowULXC int64 `json:"below_ulxc"`
			ToULXC    int64 `json:"to_ulxc"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}
		// UPSTREAM-BINDS-ONLY lensAgentTopUpBody: none
		body, _ := json.Marshal(in)
		a.agentBankRelay(w, r, t, http.MethodPut, suffix, body)
	default:
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPut+", "+http.MethodDelete)
	}
}
