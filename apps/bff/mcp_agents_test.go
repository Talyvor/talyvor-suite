package main

import (
	"encoding/json"
	"net/http"
	"reflect"
	"regexp"
	"strings"
	"testing"
)

// agentsApp is mcpApp with a connection granted every scope, its Lens credential in hand, and the BFF holding Lens's
// Connect mint key.
func agentsApp(t *testing.T) (*app, *fakeLensForMCP, string) {
	t.Helper()
	a, lens, _ := mcpApp(t)
	a.cfg.lensConnectMintKey = "mint-key"
	token := seedOAuthToken(a)
	a.oauth.grants.update("g-seed", func(g oauthGrant) oauthGrant {
		g.Scope, g.ClientName = strings.Join(oauthScopeNames(), " "), "Claude"
		g.Who.lensToken = "jwt-for-ws-ada"
		return g
	})
	return a, lens, token
}

func (f *fakeLensForMCP) count(prefix string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	n := 0
	for _, c := range f.calls {
		if strings.HasPrefix(c, prefix) {
			n++
		}
	}
	return n
}

func structured(r map[string]any) map[string]any {
	m, _ := r["structuredContent"].(map[string]any)
	return m
}

func text(r map[string]any) string {
	var out []string
	for _, c := range r["content"].([]any) {
		if s, ok := c.(map[string]any)["text"].(string); ok {
			out = append(out, s)
		}
	}
	return strings.Join(out, "\n")
}

// TestConnectSendPayment is B52.6's payment: inside the agent's limits it pays once on a Connect token minted for that
// agent alone; above them Lens files an approval, nothing is paid and the assistant is given the link; with the
// prepare-only setting on, or without the mint key, nothing is minted and nothing is paid.
func TestConnectSendPayment(t *testing.T) {
	a, lens, token := agentsApp(t)
	pay := map[string]any{"agent_id": "agt-1", "to_agent_id": "agt-2", "amount_minor": 400, "currency": "GBP", "memo": "GPU hour", "idempotency_key": "k-1"}

	r := toolCall(t, a, token, "send_payment", pay)
	if r["isError"] != false || structured(r)["status"] != "paid" {
		t.Fatalf("inside the limits: %v", r)
	}
	if got := lens.count("POST /v1/workspaces/ws-ada/agents/agt-1/pay Bearer jwt-connect k-1"); got != 1 {
		t.Fatalf("the payment must go once on the Connect token with the idempotency key; calls %v", lens.calls)
	}
	mint := lens.sent["POST /v1/auth/connect-token"]
	if mint["workspace_id"] != "ws-ada" || mint["user_id"] != "ws-ada" || mint["client_id"] != "c-seed" || mint["agent_id"] != "agt-1" ||
		len(mint["scopes"].([]any)) != 1 || mint["scopes"].([]any)[0] != "payments:send" {
		t.Fatalf("the Connect token must be for this person, this assistant and this agent only, to pay: %v", mint)
	}
	if memo := lens.sent["POST /v1/workspaces/ws-ada/agents/agt-1/pay"]["memo"]; memo != "GPU hour (asked by Claude)" {
		t.Fatalf("the payment must name the assistant that asked: memo %q", memo)
	}

	pay["amount_minor"], pay["idempotency_key"] = 5000, "k-2"
	r = toolCall(t, a, token, "send_payment", pay)
	if s := structured(r); r["isError"] != false || s["status"] != "pending_approval" || s["approval_id"] != "apr-1" ||
		s["approval_url"] != oauthOrigin+"/approvals" || !strings.Contains(text(r), "Nothing has been paid") {
		t.Fatalf("above the limits the assistant is told it waits for approval, with the link: %v", r)
	}

	a.cfg.connectPrepareOnly, a.cfg.lensConnectMintKey = false, ""
	before := len(lens.calls)
	pay["amount_minor"], pay["idempotency_key"] = 400, "k-3"
	if r = toolCall(t, a, token, "send_payment", pay); r["isError"] != true || len(lens.calls) != before {
		t.Fatalf("without the mint key nothing is minted or paid: %v %v", r, lens.calls[before:])
	}
}

// TestConnectPrepareOnlyFilesAnApproval is B52.42: with the prepare-only setting, send_payment and pay_invoice mint their
// token with payments:prepare alone, so Lens files one approval for a payment inside the rules and pays nothing, and the
// assistant is given the approval and its link.
func TestConnectPrepareOnlyFilesAnApproval(t *testing.T) {
	a, lens, token := agentsApp(t)
	a.cfg.connectPrepareOnly = true
	pay := map[string]any{"agent_id": "agt-1", "to_agent_id": "agt-2", "amount_minor": 400, "currency": "GBP", "idempotency_key": "k-p"}
	r := toolCall(t, a, token, "send_payment", pay)
	if s := structured(r); r["isError"] != false || s["status"] != "pending_approval" || s["approval_id"] != "apr-prep" ||
		s["approval_url"] != oauthOrigin+"/approvals" || !strings.Contains(text(r), "Nothing has been paid") {
		t.Fatalf("prepare-only send_payment inside the limits files an approval: %v", r)
	}
	if mint := lens.sent["POST /v1/auth/connect-token"]; len(mint["scopes"].([]any)) != 1 || mint["scopes"].([]any)[0] != "payments:prepare" {
		t.Fatalf("prepare-only mints payments:prepare alone: %v", mint)
	}
	if got := lens.count("POST /v1/workspaces/ws-ada/agents/agt-1/pay Bearer jwt-connect-prepare k-p"); got != 1 {
		t.Fatalf("the payment goes once, on the payments:prepare token: %v", lens.calls)
	}

	r = toolCall(t, a, token, "pay_invoice", map[string]any{"request_id": "mr-in", "idempotency_key": "k-pi"})
	if s := structured(r); r["isError"] != false || s["status"] != "pending_approval" || s["approval_id"] != "apr-mr" || s["approval_url"] != oauthOrigin+"/approvals" {
		t.Fatalf("prepare-only pay_invoice files an approval: %v", r)
	}
	if got := lens.count("POST /v1/workspaces/ws-ada/money-requests/mr-in/accept Bearer jwt-connect-prepare k-pi"); got != 1 {
		t.Fatalf("the request is answered once, on the payments:prepare token: %v", lens.calls)
	}
}

// TestConnectPayInvoice is B52.42's pay_invoice: a request made of one of the person's agents is paid once, from that
// agent, on a Connect token minted for it alone; above its rules the assistant is given the approval and its link; a
// request the person's agents made, or one already answered, is paid by nobody and reaches no mint.
func TestConnectPayInvoice(t *testing.T) {
	a, lens, token := agentsApp(t)
	r := toolCall(t, a, token, "pay_invoice", map[string]any{"request_id": "mr-in", "idempotency_key": "k-i"})
	if s := structured(r); r["isError"] != false || s["status"] != "paid" || s["request"].(map[string]any)["transfer_id"] != "tr-1" {
		t.Fatalf("pay_invoice inside the rules pays: %v", r)
	}
	if got := lens.count("POST /v1/workspaces/ws-ada/money-requests/mr-in/accept Bearer jwt-connect k-i"); got != 1 {
		t.Fatalf("the request is paid once on the Connect token with the idempotency key: %v", lens.calls)
	}
	if mint := lens.sent["POST /v1/auth/connect-token"]; mint["agent_id"] != "agt-1" || mint["client_id"] != "c-seed" || mint["scopes"].([]any)[0] != "payments:send" {
		t.Fatalf("the token pays from the agent the request was made of, for this assistant: %v", mint)
	}

	lens.acceptAbove = true
	r = toolCall(t, a, token, "pay_invoice", map[string]any{"request_id": "mr-in", "idempotency_key": "k-i2"})
	if s := structured(r); r["isError"] != false || s["status"] != "pending_approval" || s["approval_id"] != "apr-mr" ||
		s["approval_url"] != oauthOrigin+"/approvals" || !strings.Contains(text(r), "Nothing has been paid") {
		t.Fatalf("above the rules the assistant is given the approval and its link: %v", r)
	}

	// A request the person's agents made, or none, reaches no mint; one already accepted is asked again, and Lens answers
	// it only for the Idempotency-Key that paid it.
	mints := lens.count("POST /v1/auth/connect-token")
	for _, id := range []string{"mr-out", "mr-none", "mr-done"} {
		if r = toolCall(t, a, token, "pay_invoice", map[string]any{"request_id": id, "idempotency_key": "k-" + id}); r["isError"] != true {
			t.Fatalf("%s is not waiting on the person's agents: %v", id, r)
		}
	}
	if lens.count("POST /v1/auth/connect-token") != mints+1 || lens.count("POST /v1/workspaces/ws-ada/money-requests/mr-out") != 0 ||
		lens.count("POST /v1/workspaces/ws-ada/money-requests/mr-done/accept Bearer jwt-connect k-mr-done") != 1 {
		t.Fatalf("only the request made of the person's agent reaches Lens: %v", lens.calls)
	}
}

// TestConnectSendPaymentNeedsItsScope: a connection without payments:send is refused before anything reaches Lens.
func TestConnectSendPaymentNeedsItsScope(t *testing.T) {
	a, lens, token := agentsApp(t)
	a.oauth.grants.update("g-seed", func(g oauthGrant) oauthGrant { g.Scope = "wallets:read payments:prepare"; return g })
	body := `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"send_payment","arguments":{"agent_id":"agt-1","to_agent_id":"agt-2","amount_minor":1,"currency":"GBP","idempotency_key":"k"}}}`
	rec := serve(a, "POST", "/mcp", "", body, map[string]string{"Authorization": "Bearer " + token}, nil)
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Header().Get("WWW-Authenticate"), "payments:send") || len(lens.calls) != 0 {
		t.Fatalf("send_payment without payments:send: %d %q, Lens calls %v", rec.Code, rec.Header().Get("WWW-Authenticate"), lens.calls)
	}
}

// TestAgentCeilingOwnerOrAdminOnly: Lens decides who may set the limit for new agents. A session Lens does not take
// for the workspace's owner or an admin is refused and nothing is saved; the owner's save asks Lens on its own token.
func TestAgentCeilingOwnerOrAdminOnly(t *testing.T) {
	a, lens, _ := agentsApp(t)
	ck := &http.Cookie{Name: sessionCookieName, Value: "sid-ada"}
	ceiling := `{"currency":"GBP","max_per_payment_minor":1000,"daily_limit_minor":5000,"monthly_limit_minor":10000}`

	lens.notOwner = true
	if rec := serve(a, "PUT", "/api/connect/agent-ceiling", oauthOrigin, ceiling, nil, ck); rec.Code != http.StatusForbidden {
		t.Fatalf("not the owner or an admin: %d %s", rec.Code, rec.Body.String())
	}
	if got := jsonOf(t, serve(a, "GET", "/api/connect/agent-ceiling", "", "", nil, ck)); len(got) != 0 {
		t.Fatalf("a refused save must keep nothing: %v", got)
	}

	lens.notOwner = false
	if rec := serve(a, "PUT", "/api/connect/agent-ceiling", oauthOrigin, ceiling, nil, ck); rec.Code != http.StatusOK {
		t.Fatalf("the owner: %d %s", rec.Code, rec.Body.String())
	}
	if got := lens.count("GET /v1/money/access Bearer jwt-for-ws-ada"); got != 2 {
		t.Fatalf("each save must ask Lens on the session's own token; calls %v", lens.calls)
	}
}

// TestConnectCreateAgentUnderTheCeiling: create_agent is refused until the person sets the ceiling in the app, and
// above it; under it the agent is made, described and given exactly those limits.
func TestConnectCreateAgentUnderTheCeiling(t *testing.T) {
	a, lens, token := agentsApp(t)
	ck := &http.Cookie{Name: sessionCookieName, Value: "sid-ada"} // agentsApp's person
	args := map[string]any{"name": "Research buyer", "purpose": "Buys datasets", "currency": "GBP", "max_per_payment_minor": 1000, "daily_limit_minor": 5000, "monthly_limit_minor": 20000}

	if r := toolCall(t, a, token, "create_agent", args); r["isError"] != true || !strings.Contains(text(r), "/settings/connect") || len(lens.calls) != 0 {
		t.Fatalf("with no ceiling set: %v, Lens calls %v", r, lens.calls)
	}
	ceiling := `{"currency":"GBP","max_per_payment_minor":1000,"daily_limit_minor":5000,"monthly_limit_minor":10000}`
	if rec := serve(a, "PUT", "/api/connect/agent-ceiling", "https://evil.example", ceiling, nil, ck); rec.Code != http.StatusForbidden {
		t.Fatalf("another site sets the ceiling: %d %s", rec.Code, rec.Body.String())
	}
	if rec := serve(a, "PUT", "/api/connect/agent-ceiling", oauthOrigin, `{"currency":"GBP","max_per_payment_minor":1000,"daily_limit_minor":5000,"monthly_limit_minor":10000}`, nil, ck); rec.Code != http.StatusOK {
		t.Fatalf("setting the ceiling: %d %s", rec.Code, rec.Body.String())
	}
	if got := jsonOf(t, serve(a, "GET", "/api/connect/agent-ceiling", "", "", nil, ck)); got["monthly_limit_minor"] != float64(10000) || got["currency"] != "GBP" {
		t.Fatalf("the ceiling reads back: %v", got)
	}
	before := len(lens.calls) // the save asked Lens who may set it
	if r := toolCall(t, a, token, "create_agent", args); r["isError"] != true || !strings.Contains(text(r), "monthly_limit_minor") || len(lens.calls) != before {
		t.Fatalf("a monthly limit above the ceiling: %v, Lens calls %v", r, lens.calls[before:])
	}

	args["monthly_limit_minor"] = 10000
	r := toolCall(t, a, token, "create_agent", args)
	if r["isError"] != false || structured(r)["id"] != "agt-new" {
		t.Fatalf("under the ceiling: %v", r)
	}
	if lens.sent["POST /v1/workspaces/ws-ada/agents"]["name"] != "Research buyer" ||
		lens.sent["PATCH /v1/workspaces/ws-ada/agents/agt-new"]["description"] != "Buys datasets" {
		t.Fatalf("the agent's name and purpose: %v", lens.sent)
	}
	rules := lens.sent["PUT /v1/workspaces/ws-ada/agents/agt-new/rules"]
	if rules["currency"] != "GBP" || rules["max_per_payment_minor"] != float64(1000) || rules["daily_limit_minor"] != float64(5000) || rules["monthly_limit_minor"] != float64(10000) {
		t.Fatalf("the agent's starting limits: %v", rules)
	}
}

// TestConnectSetAgentLimits: a lower limit applies at once, every other rule kept; a higher one, or none at all, is not
// applied and waits for the person in Talyvor.
func TestConnectSetAgentLimits(t *testing.T) {
	a, lens, token := agentsApp(t)
	r := toolCall(t, a, token, "set_agent_limits", map[string]any{"agent_id": "agt-1", "currency": "GBP", "max_per_payment_minor": 200, "daily_limit_minor": 9000, "monthly_limit_minor": 0})
	if r["isError"] != false {
		t.Fatalf("set_agent_limits: %v", r)
	}
	rules := lens.sent["PUT /v1/workspaces/ws-ada/agents/agt-1/rules"]
	if rules["max_per_payment_minor"] != float64(200) || rules["daily_limit_minor"] != float64(2000) || rules["monthly_limit_minor"] != float64(0) ||
		rules["approval_above_minor"] != float64(300) || rules["daily_limit_ulxc"] != float64(20000000) || len(rules["allowed_models"].([]any)) != 1 {
		t.Fatalf("only the lower limit changes, every other rule kept: %v", rules)
	}
	s := structured(r)
	waiting, _ := s["waiting"].(map[string]any)
	if s["applied"].(map[string]any)["max_per_payment_minor"] != float64(200) || waiting["daily_limit_minor"] != float64(9000) ||
		s["proposal_id"] != "rp-1" || s["approval_url"] != oauthOrigin+"/approvals" || !strings.Contains(text(r), oauthOrigin+"/approvals") {
		t.Fatalf("the raise waits for the person's passkey, with the link: %v", r)
	}
	// B52.42: the raise is filed as a proposal on the person's own credential, over the rules as lowered, with every
	// other rule kept; it is never PUT.
	if got := lens.count("POST /v1/workspaces/ws-ada/agents/agt-1/rules/proposals Bearer jwt-for-ws-ada"); got != 1 {
		t.Fatalf("one proposal on the person's credential: %v", lens.calls)
	}
	proposed, _ := lens.sent["POST /v1/workspaces/ws-ada/agents/agt-1/rules/proposals"]["rules"].(map[string]any)
	if proposed["daily_limit_minor"] != float64(9000) || proposed["max_per_payment_minor"] != float64(200) || proposed["approval_above_minor"] != float64(300) ||
		proposed["max_commitment_ulxc"] != float64(7000) || len(proposed["allowed_models"].([]any)) != 1 {
		t.Fatalf("the proposal is the rules in force, lowered, with the raise: %v", proposed)
	}

	before := lens.count("PUT ")
	proposals := lens.count("POST /v1/workspaces/ws-ada/agents/agt-1/rules/proposals")
	if r = toolCall(t, a, token, "set_agent_limits", map[string]any{"agent_id": "agt-1", "currency": "GBP", "daily_limit_minor": 0}); r["isError"] != false ||
		lens.count("PUT ") != before || lens.count("POST /v1/workspaces/ws-ada/agents/agt-1/rules/proposals") != proposals+1 {
		t.Fatalf("removing a limit is a raise: it saves nothing and is filed for the passkey: %v", r)
	}
	if lens.sent["POST /v1/workspaces/ws-ada/agents/agt-1/rules/proposals"]["rules"].(map[string]any)["daily_limit_minor"] != float64(0) {
		t.Fatalf("the proposal removes the daily limit: %v", lens.sent)
	}
}

// rulesTheBFFDoesNotName are rules Lens keeps that no limit tool names, and one it may add later.
const rulesTheBFFDoesNotName = `"payee_allowances":{"agt-2":{"daily_ulxc":50}},"max_commitment_ulxc":7000,` +
	`"allowed_licences":["cc-by"],"may_subscribe":true,"rule_from_tomorrow":{"x":[1]}`

// TestConnectLimitsKeepEveryOtherRule: lowering a limit from the chat, or giving a new agent its first ones, sends every
// rule the BFF does not name back to Lens as it read it, so no commitment cap, licence or always-allowed payee is erased.
func TestConnectLimitsKeepEveryOtherRule(t *testing.T) {
	var want map[string]any
	if err := json.Unmarshal([]byte("{"+rulesTheBFFDoesNotName+"}"), &want); err != nil {
		t.Fatal(err)
	}
	a, lens, token := agentsApp(t)
	a.oauth.ceilings.Store("ws-ada", connectCeiling{Currency: "GBP", MaxPerPaymentMinor: 1000, DailyLimitMinor: 5000, MonthlyLimitMinor: 10000})
	if r := toolCall(t, a, token, "set_agent_limits", map[string]any{"agent_id": "agt-1", "currency": "GBP", "daily_limit_minor": 1500}); r["isError"] != false {
		t.Fatalf("set_agent_limits: %v", r)
	}
	if r := toolCall(t, a, token, "create_agent", map[string]any{"name": "Buyer", "purpose": "Buys", "currency": "GBP", "max_per_payment_minor": 100,
		"daily_limit_minor": 200, "monthly_limit_minor": 300}); r["isError"] != false {
		t.Fatalf("create_agent: %v", r)
	}
	for _, put := range []string{"PUT /v1/workspaces/ws-ada/agents/agt-1/rules", "PUT /v1/workspaces/ws-ada/agents/agt-new/rules"} {
		for k, v := range want {
			if got := lens.sent[put][k]; !reflect.DeepEqual(got, v) {
				t.Errorf("%s: %s sent as %v, Lens holds %v", put, k, got, v)
			}
		}
	}
}

// TestConnectAgentReadsAndTopUp: pause, the statement, the requests waiting on the person's agents, and the top-up link,
// which charges nothing and reaches no Lens route.
func TestConnectAgentReadsAndTopUp(t *testing.T) {
	a, lens, token := agentsApp(t)
	if r := toolCall(t, a, token, "pause_agent", map[string]any{"agent_id": "agt-1", "reason": "over budget"}); r["isError"] != false ||
		lens.sent["POST /v1/workspaces/ws-ada/agents/agt-1/pause"]["reason"] != "Paused by Claude: over budget" {
		t.Fatalf("pause_agent: %v %v", r, lens.sent)
	}
	if r := toolCall(t, a, token, "get_statement", map[string]any{"agent_id": "agt-1"}); r["isError"] != false || structured(r)["agent_id"] != "agt-1" {
		t.Fatalf("get_statement: %v", r)
	}
	r := toolCall(t, a, token, "list_incoming_requests", nil)
	reqs, _ := structured(r)["requests"].([]any)
	if r["isError"] != false || len(reqs) != 1 || reqs[0].(map[string]any)["id"] != "mr-in" {
		t.Fatalf("only the pending requests made of the person's agents: %v", r)
	}
	before := len(lens.calls)
	if r = toolCall(t, a, token, "open_topup", nil); r["isError"] != false || structured(r)["url"] != oauthOrigin+"/billing" || len(lens.calls) != before {
		t.Fatalf("open_topup: %v", r)
	}

	listed := rpc(t, a, token, "tools/list", nil)["tools"].([]any)
	hints := map[string]map[string]any{}
	for _, x := range listed {
		hints[x.(map[string]any)["name"].(string)] = x.(map[string]any)["annotations"].(map[string]any)
	}
	if hints["send_payment"]["destructiveHint"] != true || hints["open_topup"]["readOnlyHint"] != true || hints["create_agent"]["readOnlyHint"] != false {
		t.Fatalf("annotations: %v", hints)
	}
}

// mcpSaysLXC is LXC, or a field in µLXC, anywhere in what the connector shows an assistant.
var mcpSaysLXC = regexp.MustCompile(`(?i)ulxc|µlxc|\blxc\b`)

// TestConnectSpeaksTheAccountsCurrency is B61.19: no tool's schema says LXC or names a µLXC field, and the agent tools
// take and answer amounts in the account's currency. A payment inside the limits is made once in it and one above them
// waits; a new agent's limits and a lowered limit are in the rules' currency, and a limit named in another is refused.
func TestConnectSpeaksTheAccountsCurrency(t *testing.T) {
	a, lens, token := agentsApp(t)
	listed, _ := json.Marshal(rpc(t, a, token, "tools/list", nil)["tools"])
	if m := mcpSaysLXC.FindString(string(listed)); m != "" {
		t.Fatalf("the tools' schemas say %q: %s", m, listed)
	}
	noLXC := func(tool string, r map[string]any) {
		t.Helper()
		if got, _ := json.Marshal(r); mcpSaysLXC.Match(got) {
			t.Errorf("%s answers in LXC: %s", tool, got)
		}
	}

	const payPath = "POST /v1/workspaces/ws-ada/agents/agt-1/pay"
	paid := toolCall(t, a, token, "send_payment", map[string]any{"idempotency_key": "k-gbp", "agent_id": "agt-1", "to_agent_id": "agt-2",
		"amount_minor": 400, "currency": "GBP", "memo": "GPU hour"})
	payment, _ := structured(paid)["payment"].(map[string]any)
	if sent := lens.sent[payPath]; paid["isError"] != false || structured(paid)["status"] != "paid" || payment["amount_minor"] != float64(400) ||
		payment["currency"] != "GBP" || sent["amount_minor"] != float64(400) || sent["currency"] != "GBP" || sent["amount_ulxc"] != nil {
		t.Fatalf("inside the limits it pays £4.00 from the agent's pounds: sent %v, answered %v", sent, paid)
	}
	if n := lens.count(payPath + " Bearer jwt-connect k-gbp"); n != 1 {
		t.Fatalf("the payment must be made once under its key; calls %v", lens.calls)
	}
	noLXC("send_payment", paid)

	held := toolCall(t, a, token, "send_payment", map[string]any{"idempotency_key": "k-gbp-2", "agent_id": "agt-1", "to_agent_id": "agt-2",
		"amount_minor": 5000, "currency": "GBP"})
	if s := structured(held); held["isError"] != false || s["status"] != "pending_approval" || s["approval_id"] != "apr-1" ||
		s["amount_minor"] != float64(5000) || s["currency"] != "GBP" || !strings.Contains(text(held), "Nothing has been paid") {
		t.Fatalf("above the limits it waits for the person, in pounds: %v", held)
	}
	noLXC("send_payment", held)

	a.oauth.ceilings.Store("ws-ada", connectCeiling{Currency: "GBP", MaxPerPaymentMinor: 1000, DailyLimitMinor: 5000, MonthlyLimitMinor: 10000})
	created := toolCall(t, a, token, "create_agent", map[string]any{"name": "Buyer", "purpose": "Buys", "currency": "GBP",
		"max_per_payment_minor": 100, "daily_limit_minor": 200, "monthly_limit_minor": 300})
	rules := lens.sent["PUT /v1/workspaces/ws-ada/agents/agt-new/rules"]
	if created["isError"] != false || lens.sent["POST /v1/workspaces/ws-ada/agents"]["fiat_currency"] != "GBP" || rules["currency"] != "GBP" ||
		rules["max_per_payment_minor"] != float64(100) || rules["daily_limit_minor"] != float64(200) || rules["monthly_limit_minor"] != float64(300) {
		t.Fatalf("a new agent opens in pounds with its limits in pence: rules %v, answered %v", rules, created)
	}
	noLXC("create_agent", created)

	lowered := toolCall(t, a, token, "set_agent_limits", map[string]any{"agent_id": "agt-1", "currency": "GBP", "daily_limit_minor": 1500})
	rules = lens.sent["PUT /v1/workspaces/ws-ada/agents/agt-1/rules"]
	if lowered["isError"] != false || rules["currency"] != "GBP" || rules["daily_limit_minor"] != float64(1500) || rules["max_per_payment_minor"] != float64(500) ||
		structured(lowered)["currency"] != "GBP" {
		t.Fatalf("lowering the daily limit to £15.00: rules %v, answered %v", rules, lowered)
	}
	noLXC("set_agent_limits", lowered)

	puts := lens.count("PUT ")
	if r := toolCall(t, a, token, "set_agent_limits", map[string]any{"agent_id": "agt-1", "currency": "EUR", "daily_limit_minor": 100}); r["isError"] != true ||
		!strings.Contains(text(r), "GBP") || lens.count("PUT ") != puts {
		t.Fatalf("a limit named in euros on rules held in pounds is refused, naming pounds: %v", r)
	}
}
