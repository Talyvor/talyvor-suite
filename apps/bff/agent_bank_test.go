package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// fakeLensAgentBank records every agent-bank request Lens receives and answers the way Lens's
// B19.1–B19.3 routes do: a daily limit refused with its sentence (403), a fund answered with the
// new balance, and a 500 whose body Lens has already redacted.
type fakeLensAgentBank struct {
	mu   sync.Mutex
	got  []string // method, path and body of every request
	keys []string // the Idempotency-Key of every request
}

func newFakeLensAgentBank(t *testing.T) (*app, *fakeLensAgentBank) {
	t.Helper()
	f := &fakeLensAgentBank{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		f.mu.Lock()
		f.got = append(f.got, r.Method+" "+r.URL.Path+" "+string(raw))
		f.keys = append(f.keys, r.Header.Get("Idempotency-Key"))
		f.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch {
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/pay"):
			w.WriteHeader(http.StatusForbidden)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "economy: the agent's spending rules refuse this request: the agent has spent 0 LXC of its daily limit of 5 LXC, and this payment would cost up to 6 LXC"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_held/pay"): // B58.1: Lens's answer for a payment held for the owner (B58.2)
			w.WriteHeader(http.StatusAccepted)
			_ = json.NewEncoder(w).Encode(map[string]any{"status": "pending_approval", "approval_id": "apr_x", "amount_ulxc": 6_000_000,
				"message": "economy: payment of 6 LXC is above the agent's approval amount. Approval apr_x must be approved before it is sent"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/fund"):
			_ = json.NewEncoder(w).Encode(map[string]any{"agent_id": "agt_1", "balance_ulxc": 10_000_000})
		case strings.HasSuffix(r.URL.Path, "/resume/challenge"), strings.HasSuffix(r.URL.Path, "/agents/resume-all/challenge"),
			strings.HasSuffix(r.URL.Path, "/end-date/challenge"):
			_ = json.NewEncoder(w).Encode(map[string]any{"challenge": "ch_1", "allow_credentials": []string{"cred_1"}, "user_verification": "required"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/resume"):
			_ = json.NewEncoder(w).Encode(map[string]any{"agent_id": "agt_1", "paused": false})
		case strings.HasSuffix(r.URL.Path, "/agents/pause-all"), strings.HasSuffix(r.URL.Path, "/agents/resume-all"):
			_ = json.NewEncoder(w).Encode(map[string]any{"all_paused": strings.HasSuffix(r.URL.Path, "pause-all")})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/card/replace"): // B28.47: Lens B28.321's new card
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "ic_2", "agent_id": "agt_1", "last4": "5555"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/card/cancel"):
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "ic_2", "agent_id": "agt_1", "last4": "5555", "cancelled_at": "2026-11-25T08:00:00Z"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/card/freeze"), strings.HasSuffix(r.URL.Path, "/agents/agt_1/card/unfreeze"):
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "ic_1", "agent_id": "agt_1", "last4": "4242", "frozen": strings.HasSuffix(r.URL.Path, "/freeze")})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/card") && r.Method == http.MethodGet:
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "economy: this agent has no card"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/card"):
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "ic_1", "agent_id": "agt_1", "last4": "4242", "livemode": false})
		case strings.HasSuffix(r.URL.Path, "/transfers/xfr_1/refund"):
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "xfr_2", "from_agent_id": "agt_1", "to_agent_id": "agt_bea", "amount_ulxc": 1_500_000, "refund_of": "xfr_1"})
		case strings.HasSuffix(r.URL.Path, "/transfers/xfr_given/refund"):
			w.WriteHeader(http.StatusConflict)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "economy: this transfer was already refunded"})
		case strings.HasSuffix(r.URL.Path, "/agents/briefing"):
			_ = json.NewEncoder(w).Encode(map[string]any{"items": []map[string]any{{"kind": "approval", "id": "apr_1", "amount": 30_000_000,
				"currency": "LXC", "text": "30 LXC waits for your approval"}}, "quiet": false, "line": "1 approval waiting."})
		case strings.HasSuffix(r.URL.Path, "/agents/safe-to-spend"):
			_ = json.NewEncoder(w).Encode(map[string]any{"agents": []map[string]any{{"agent_id": "agt_1", "name": "Researcher",
				"figures": []map[string]any{{"currency": "LXC", "balance": 100_000_000, "safe_to_spend": 50_000_000}}}}})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/summary"): // B57.20: Lens B57.12's one read of an agent's page
			_ = json.NewEncoder(w).Encode(map[string]any{"as_of": "2026-11-11T13:00:15Z", "agent": map[string]any{"id": "agt_1", "name": "Research", "balance_ulxc": 960_000_000},
				"safe_to_spend": []map[string]any{{"currency": "LXC", "balance": 960_000_000, "pending_approvals": 200_000_000, "safe_to_spend": 760_000_000}},
				"card":          map[string]any{"status": "frozen", "last_declined": map[string]any{"words": "Declined: not one of its payees"}}})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_gone/summary"):
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "economy: agent not found"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/wallets"): // B48.18: Lens B48.1's wallets of a "both" agent
			_ = json.NewEncoder(w).Encode(map[string]any{"agent_id": "agt_1", "wallet_kind": "both", "fiat_currency": "EUR", "wallets": []map[string]any{
				{"agent_id": "agt_1", "asset": "EUR", "balance_minor": 1_000, "mode": "TEST", "receive": map[string]any{"asset": "EUR"}},
				{"agent_id": "agt_1", "asset": "USDC", "balance_minor": 2_500_000, "mode": "TEST", "receive": map[string]any{"asset": "USDC"}}}})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/wallet"):
			_ = json.NewEncoder(w).Encode(map[string]any{"agent_id": "agt_1", "asset": "USDC", "balance_minor": 2_500_000, "mode": "LIVE",
				"receive": map[string]any{"asset": "USDC", "network": "base", "address": "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed"}})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/rules/history"):
			_ = json.NewEncoder(w).Encode(map[string]any{"versions": []map[string]any{
				{"version": 2, "rules": map[string]any{"daily_limit_ulxc": 1_000_000}, "changed_by": "jwt:user:ws_1", "change": "template researcher", "created_at": "2026-10-05T09:01:00Z"},
				{"version": 1, "rules": map[string]any{"daily_limit_ulxc": 5_000_000}, "changed_by": "jwt:user:ws_1", "change": "set", "created_at": "2026-10-05T09:00:00Z"},
			}})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/rules/challenge"):
			_ = json.NewEncoder(w).Encode(map[string]any{"looser": true, "changes": []string{"Daily limit: was 5 LXC, now 9 LXC"}, "challenge": "ch_rules", "allow_credentials": []string{"cred_1"}, "user_verification": "required"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/cash-outs/challenge"): // B28.67: Lens B28.339's cash-out challenge
			_ = json.NewEncoder(w).Encode(map[string]any{"challenge": "ch_cash", "allow_credentials": []string{"cred_1"}, "user_verification": "required"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/cash-outs"):
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "co_1", "agent_id": "agt_1", "amount_ulxc": 40_000_000, "status": "held"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/rules/rollback"):
			_ = json.NewEncoder(w).Encode(map[string]any{"daily_limit_ulxc": 5_000_000})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/rules/boosts") && r.Method == http.MethodPost:
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{"rule": "daily_limit_ulxc", "raised_from": 10_000_000, "value": 50_000_000, "until": "2026-10-06T18:00:00Z", "created_by": "jwt:user:ws_1", "created_at": "2026-10-06T09:00:00Z"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/rules/boosts"):
			_ = json.NewEncoder(w).Encode(map[string]any{"boosts": []map[string]any{{"rule": "daily_limit_ulxc", "raised_from": 10_000_000, "value": 50_000_000, "until": "2026-10-06T18:00:00Z", "created_by": "jwt:user:ws_1", "created_at": "2026-10-06T09:00:00Z"}}})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/rules/boosts/daily_limit_ulxc"):
			w.WriteHeader(http.StatusNoContent)
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/rules/simulate"):
			_ = json.NewEncoder(w).Encode(map[string]any{"verdict": "refused", "reason": "the agent has spent 0 LXC of its daily limit of 5 LXC, and this request would cost up to 6 LXC", "amount_ulxc": 6_000_000, "balance_ulxc": 10_000_000})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/archive"):
			_ = json.NewEncoder(w).Encode(map[string]any{"agent_id": "agt_1", "swept_ulxc": 750_000, "revoked_keys": []string{"key_1"}})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1") && r.Method == http.MethodPatch:
			_, _ = w.Write(raw)
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/claim"):
			_ = json.NewEncoder(w).Encode(map[string]any{"agent_id": "agt_1", "owner_user_id": "ws_1"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/pause"):
			_ = json.NewEncoder(w).Encode(map[string]any{"agent_id": "agt_1", "paused": true})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/schedules"):
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write(raw)
		case strings.HasSuffix(r.URL.Path, "/agents/schedules/sch_1") && r.Method == http.MethodPatch: // B28.77: Lens B28.347's edit
			_, _ = w.Write(raw)
		case strings.HasSuffix(r.URL.Path, "/agents/schedules/sch_1/pause"):
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "sch_1", "active": true, "paused": true})
		case strings.HasSuffix(r.URL.Path, "/agents/schedules/sch_1/resume"):
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "sch_1", "active": true, "paused": false})
		case strings.HasSuffix(r.URL.Path, "/agents/schedules/sch_1"):
			_ = json.NewEncoder(w).Encode(map[string]any{"schedule_id": "sch_1", "active": false})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/topup") && r.Method == http.MethodGet:
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "the agent has no automatic top-up"})
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/topup"):
			_, _ = w.Write(raw)
		case strings.HasSuffix(r.URL.Path, "/name") && r.Method == http.MethodPut: // B46.16
			_, _ = w.Write(raw)
		case strings.HasSuffix(r.URL.Path, "/agents/agt_1/rules"):
			_, _ = w.Write(raw)
		case strings.HasSuffix(r.URL.Path, "/agents/payment-proofs/me_1"): // B62.3: Lens B62.1's record of one payment
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "pp_1", "rule": "approval_above", "key_kind": "device", "verified": true,
				"sent": map[string]any{"amount_minor": 15_000, "currency": "EUR", "task": "Renew the data licence"}})
		case strings.HasSuffix(r.URL.Path, "/agents/approvals"):
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "internal server error"})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)
	return newApp(config{
		addr:            "127.0.0.1:0",
		lensBaseURL:     srv.URL,
		provisionSecret: testProvisionSecret,
		webDist:         t.TempDir(),
		authMode:        authModeDisabled,
	}, nil), f
}

// B19.4 — the screen's writes reach Lens on the session's own workspace, with only the fields Lens
// reads: a workspace id or anything else a browser adds is dropped.
func TestAgentBankForwardsToTheSessionsWorkspaceWithRebuiltBodies(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/fund", `{"amount_ulxc":10000000,"workspace_id":"ws_other"}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"balance_ulxc":10000000`) {
		t.Fatalf("fund = %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000,"secret":"x"}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"daily_limit_ulxc":5000000`) || strings.Contains(rec.Body.String(), "secret") {
		t.Fatalf("rules = %d %s", rec.Code, rec.Body.String())
	}
	if len(f.got) != 2 {
		t.Fatalf("Lens received %d requests, want 2: %q", len(f.got), f.got)
	}
	ws := strings.Split(strings.TrimPrefix(strings.Fields(f.got[0])[1], "/v1/workspaces/"), "/")[0]
	if ws == "" || ws == "ws_other" {
		t.Fatalf("the fund reached workspace %q, want the session's", ws)
	}
	if want := "POST /v1/workspaces/" + ws + "/agents/agt_1/fund {\"amount_ulxc\":10000000}"; f.got[0] != want {
		t.Fatalf("Lens received %q, want %q", f.got[0], want)
	}
	if !strings.HasPrefix(f.got[1], "PUT /v1/workspaces/"+ws+"/agents/agt_1/rules {\"daily_limit_ulxc\":5000000,") ||
		strings.Contains(f.got[1], "secret") {
		t.Fatalf("Lens received %q", f.got[1])
	}
}

// B61.87 — a save in the rules' own currency reaches Lens with the currency and each limit in its minor units, and no
// µLXC limit the client did not name: Lens refuses one on rules held in pounds or euros.
func TestAgentRulesInTheirCurrencyReachLensWithNoULXCLimit(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodPut, "/api/agents/agt_1/rules",
		`{"currency":"GBP","max_per_payment_minor":5000,"hourly_limit_minor":0,"daily_limit_minor":12550,"weekly_limit_minor":0,"monthly_limit_minor":300000,"approval_above_minor":2500}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("rules = %d %s", rec.Code, rec.Body.String())
	}
	got := f.got[len(f.got)-1]
	for _, want := range []string{`"currency":"GBP"`, `"max_per_payment_minor":5000`, `"hourly_limit_minor":0`, `"daily_limit_minor":12550`,
		`"weekly_limit_minor":0`, `"monthly_limit_minor":300000`, `"approval_above_minor":2500`} {
		if !strings.Contains(got, want) {
			t.Fatalf("Lens received %q, want %s in it", got, want)
		}
	}
	if strings.Contains(got, "_limit_ulxc") || strings.Contains(got, "max_per_request_ulxc") || strings.Contains(got, "approval_above_ulxc") {
		t.Fatalf("Lens received a µLXC limit nobody named: %q", got)
	}
	doJSON(a, http.MethodPost, "/api/agents/agt_1/rules/simulate", `{"amount_minor":2501,"currency":"EUR","payee":{"kind":"agent","id":"agt_bea"}}`)
	if got := f.got[len(f.got)-1]; !strings.Contains(got, `"amount_minor":2501,"currency":"EUR"`) {
		t.Fatalf("Lens received %q, want the amount in euro cents", got)
	}
}

// B61.87 — New agent opens the agent's own account in the account's currency.
func TestAgentCreateNamesTheAccountsCurrency(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPost, "/api/agents", `{"name":"Atlas","fiat_currency":"GBP"}`)
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 1 || !strings.HasSuffix(f.got[0], `/agents {"colour":"","fiat_currency":"GBP","name":"Atlas","picture":"","wallet_kind":""}`) {
		t.Fatalf("Lens got %q; want the agent created in pounds", f.got)
	}
}

// B17.26 — a Fund's Idempotency-Key reaches Lens, so the screen's retry through a restart moves once.
func TestAgentBankForwardsAMovesIdempotencyKey(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	req := httptest.NewRequest(http.MethodPost, "/api/agents/agt_1/fund", strings.NewReader(`{"amount_ulxc":10000000}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", "move-1")
	rec := httptest.NewRecorder()
	a.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || len(f.keys) != 1 || f.keys[0] != "move-1" {
		t.Fatalf("fund = %d, Lens received Idempotency-Key %q, want 200 and [move-1]", rec.Code, f.keys)
	}
}

// B19.4 — a refusal reaches the screen with Lens's status and its sentence, which names the rule; a
// Lens 5xx is a 502 that says nothing more.
func TestAgentBankRelaysLensRefusalSentence(t *testing.T) {
	a, _ := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/pay", `{"to_agent_id":"agt_2","amount_ulxc":6000000}`)
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "daily limit of 5 LXC") {
		t.Fatalf("pay over the daily limit = %d %s, want Lens's 403 and its sentence", rec.Code, rec.Body.String())
	}
	rec = doJSON(a, http.MethodGet, "/api/agents/approvals", "")
	if rec.Code != http.StatusBadGateway || strings.Contains(rec.Body.String(), "internal server error") {
		t.Fatalf("a Lens 500 = %d %s, want a 502 of the BFF's own", rec.Code, rec.Body.String())
	}
}

// B58.1 — a payment Lens holds for the owner answers 202, and the browser gets that status with the hold's fields, so
// the web can say it waits in Approvals and never that it was paid.
func TestAgentBankRelaysAHeldPayment(t *testing.T) {
	a, _ := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_held/pay", `{"to_agent_id":"agt_2","amount_ulxc":6000000}`)
	var got struct {
		Status     string `json:"status"`
		ApprovalID string `json:"approval_id"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || rec.Code != http.StatusAccepted || got.Status != "pending_approval" || got.ApprovalID != "apr_x" {
		t.Fatalf("a held pay = %d %s, want 202 with status pending_approval and approval_id apr_x", rec.Code, rec.Body.String())
	}
}

// B19.19 — the listings an agent may use reach Lens with its other rules; a save that does not name them
// sends null, which Lens reads as "keep the listings it holds", never as "allow any".
func TestAgentRulesCarryTheAllowedListings(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000,"allowed_listings":["lst_1"],"pause_on_unusual_spend":true}`)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000}`)
	if len(f.got) != 2 {
		t.Fatalf("Lens received %d requests, want 2: %q", len(f.got), f.got)
	}
	if !strings.Contains(f.got[0], `"allowed_listings":["lst_1"]`) || !strings.Contains(f.got[0], `"pause_on_unusual_spend":true`) {
		t.Fatalf("Lens received %q, want the listing and the pause switch", f.got[0])
	}
	if !strings.Contains(f.got[1], `"allowed_listings":null`) {
		t.Fatalf("Lens received %q, want allowed_listings null when the save does not name them", f.got[1])
	}
}

// B28.24 — the hourly and weekly caps reach Lens with the other rules; a save that does not name them
// leaves them out (B61.87; null before), which Lens reads as "keep the caps it holds", never as "no cap".
func TestAgentRulesCarryTheHourlyAndWeeklyCaps(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"hourly_limit_ulxc":1000000,"weekly_limit_ulxc":20000000}`)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000}`)
	if len(f.got) != 2 {
		t.Fatalf("Lens received %d requests, want 2: %q", len(f.got), f.got)
	}
	if !strings.Contains(f.got[0], `"hourly_limit_ulxc":1000000`) || !strings.Contains(f.got[0], `"weekly_limit_ulxc":20000000`) {
		t.Fatalf("Lens received %q, want both caps", f.got[0])
	}
	if strings.Contains(f.got[1], `"hourly_limit_ulxc"`) || strings.Contains(f.got[1], `"weekly_limit_ulxc"`) {
		t.Fatalf("Lens received %q, want both caps left out when the save does not name them", f.got[1])
	}
}

// B28.25 — the per-model daily caps reach Lens as a map; a save that does not name them sends null, which
// Lens reads as "keep the caps it holds", never as "no caps".
func TestAgentRulesCarryTheModelDailyCaps(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"model_daily_limits_ulxc":{"claude-opus-4-1":1,"claude-haiku-4-5":2000000}}`)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000}`)
	if len(f.got) != 2 {
		t.Fatalf("Lens received %d requests, want 2: %q", len(f.got), f.got)
	}
	if !strings.Contains(f.got[0], `"model_daily_limits_ulxc":{"claude-haiku-4-5":2000000,"claude-opus-4-1":1}`) {
		t.Fatalf("Lens received %q, want both models' caps", f.got[0])
	}
	if !strings.Contains(f.got[1], `"model_daily_limits_ulxc":null`) {
		t.Fatalf("Lens received %q, want the model caps null when the save does not name them", f.got[1])
	}
}

// B28.26 — the owner's cap on requests a minute reaches Lens; a save that does not name it sends null, which
// Lens reads as "keep the cap it holds", never as "no cap".
func TestAgentRulesCarryTheRequestsPerMinuteCap(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"requests_per_minute":60}`)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000}`)
	if len(f.got) != 2 {
		t.Fatalf("Lens received %d requests, want 2: %q", len(f.got), f.got)
	}
	if !strings.Contains(f.got[0], `"requests_per_minute":60`) {
		t.Fatalf("Lens received %q, want the cap of 60 a minute", f.got[0])
	}
	if !strings.Contains(f.got[1], `"requests_per_minute":null`) {
		t.Fatalf("Lens received %q, want the cap null when the save does not name it", f.got[1])
	}
}

// B28.27 — the payee lists reach Lens with the other rules; a save that does not name them sends null, which
// Lens reads as "keep the lists it holds", never as "pay anyone".
func TestAgentRulesCarryThePayeeLists(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"allowed_payees":["agt_2"],"blocked_payees":["agt_3","merchant_9"]}`)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000}`)
	if len(f.got) != 2 {
		t.Fatalf("Lens received %d requests, want 2: %q", len(f.got), f.got)
	}
	if !strings.Contains(f.got[0], `"allowed_payees":["agt_2"]`) || !strings.Contains(f.got[0], `"blocked_payees":["agt_3","merchant_9"]`) {
		t.Fatalf("Lens received %q, want both payee lists", f.got[0])
	}
	if !strings.Contains(f.got[1], `"allowed_payees":null`) || !strings.Contains(f.got[1], `"blocked_payees":null`) {
		t.Fatalf("Lens received %q, want both payee lists null when the save does not name them", f.got[1])
	}
}

// B61.64 — Merchants and categories reach Lens with the other rules, the save and its challenge alike; a save that does
// not name them sends null, which Lens (B61.43) reads as "keep what it holds", never as "any merchant".
func TestAgentRulesCarryTheMerchantCategories(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"allowed_merchant_categories":["software"],"blocked_merchant_categories":["gambling","5734"]}`)
	doJSON(a, http.MethodPost, "/api/agents/agt_1/rules-challenge", `{"rules":{"allowed_merchant_categories":[]}}`)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000}`)
	if len(f.got) != 3 {
		t.Fatalf("Lens received %d requests, want 3: %q", len(f.got), f.got)
	}
	if !strings.Contains(f.got[0], `"allowed_merchant_categories":["software"]`) || !strings.Contains(f.got[0], `"blocked_merchant_categories":["gambling","5734"]`) {
		t.Fatalf("Lens received %q, want both merchant category lists", f.got[0])
	}
	if !strings.Contains(f.got[1], `"allowed_merchant_categories":[]`) {
		t.Fatalf("Lens received %q, want the challenge to carry the allowed categories cleared", f.got[1])
	}
	if !strings.Contains(f.got[2], `"allowed_merchant_categories":null`) || !strings.Contains(f.got[2], `"blocked_merchant_categories":null`) {
		t.Fatalf("Lens received %q, want both merchant category lists null when the save does not name them", f.got[2])
	}
}

// B41.9 — quiet hours reach Lens with the other rules, the save and its challenge alike, and "" and "" clears them; a
// save that does not name them sends neither, which Lens (B41.109) reads as "keep the quiet hours it holds".
func TestAgentRulesCarryTheQuietHours(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"quiet_from":"22:00","quiet_until":"07:00","timezone":"Europe/London"}`)
	doJSON(a, http.MethodPost, "/api/agents/agt_1/rules-challenge", `{"rules":{"quiet_from":"","quiet_until":""}}`)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000}`)
	if len(f.got) != 3 {
		t.Fatalf("Lens received %d requests, want 3: %q", len(f.got), f.got)
	}
	if !strings.Contains(f.got[0], `"quiet_from":"22:00","quiet_until":"07:00"`) {
		t.Fatalf("Lens received %q, want the quiet hours", f.got[0])
	}
	if !strings.Contains(f.got[1], `"quiet_from":"","quiet_until":""`) {
		t.Fatalf("Lens received %q, want the challenge to carry the quiet hours cleared", f.got[1])
	}
	if strings.Contains(f.got[2], `quiet_`) {
		t.Fatalf("Lens received %q, want no quiet hours when the save does not name them", f.got[2])
	}
}

// B41.10 — the country and currency rules reach Lens with the other rules, the save and its challenge alike, and {}
// clears one; a save that does not name them sends null, which Lens (B41.110) reads as "keep the rules it holds".
func TestAgentRulesCarryTheCountryAndCurrencyRules(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"payee_countries":{"GB":"allow","EU":"allow","*":"ask"},"payee_currencies":{"USD":"block"}}`)
	doJSON(a, http.MethodPost, "/api/agents/agt_1/rules-challenge", `{"rules":{"payee_countries":{},"payee_currencies":{}}}`)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000}`)
	if len(f.got) != 3 {
		t.Fatalf("Lens received %d requests, want 3: %q", len(f.got), f.got)
	}
	if !strings.Contains(f.got[0], `"payee_countries":{"*":"ask","EU":"allow","GB":"allow"},"payee_currencies":{"USD":"block"}`) {
		t.Fatalf("Lens received %q, want the country and currency rules", f.got[0])
	}
	if !strings.Contains(f.got[1], `"payee_countries":{},"payee_currencies":{}`) {
		t.Fatalf("Lens received %q, want the challenge to carry the country and currency rules cleared", f.got[1])
	}
	if !strings.Contains(f.got[2], `"payee_countries":null,"payee_currencies":null`) {
		t.Fatalf("Lens received %q, want null country and currency rules when the save does not name them", f.got[2])
	}
}

// B28.28 — the per-payee daily caps reach Lens with the other rules; a save that does not name them sends null, which
// Lens reads as "keep the caps it holds", never as "no caps".
func TestAgentRulesCarryThePayeeDailyCaps(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"payee_daily_limits_ulxc":{"agt_2":500000}}`)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000}`)
	if len(f.got) != 2 {
		t.Fatalf("Lens received %d requests, want 2: %q", len(f.got), f.got)
	}
	if !strings.Contains(f.got[0], `"payee_daily_limits_ulxc":{"agt_2":500000}`) {
		t.Fatalf("Lens received %q, want the payee's daily cap", f.got[0])
	}
	if !strings.Contains(f.got[1], `"payee_daily_limits_ulxc":null`) {
		t.Fatalf("Lens received %q, want the payee caps null when the save does not name them", f.got[1])
	}
}

// B57.23 — Always allow is a field on the rules page: the allowances a save names reach Lens (Lens B41.104 replaces them
// whole, and judges an added one as loosening), and a save that does not name them sends null, which Lens reads as "keep
// the allowances it holds". Before B57.23 the BFF dropped them, so only an approval could set one.
func TestAgentRulesCarryThePayeeAllowances(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"payee_allowances":{"agt_2":{"amount_ulxc":4000000000,"per":"month"}}}`)
	doJSON(a, http.MethodPut, "/api/agents/agt_1/rules", `{"daily_limit_ulxc":5000000}`)
	doJSON(a, http.MethodPost, "/api/agents/agt_1/rules-challenge", `{"rules":{"payee_allowances":{}}}`)
	if len(f.got) != 3 {
		t.Fatalf("Lens received %d requests, want 3: %q", len(f.got), f.got)
	}
	if !strings.Contains(f.got[0], `"payee_allowances":{"agt_2":{"amount_ulxc":4000000000,"per":"month"}}`) {
		t.Fatalf("Lens received %q, want the payee's allowance", f.got[0])
	}
	if !strings.Contains(f.got[1], `"payee_allowances":null`) {
		t.Fatalf("Lens received %q, want the allowances null when the save does not name them", f.got[1])
	}
	if !strings.Contains(f.got[2], `"payee_allowances":{}`) {
		t.Fatalf("Lens received %q, want the challenge to carry the allowances it is asked about", f.got[2])
	}
}

// B19.20 — pausing every agent, and one, reaches Lens on the session's workspace with only the reason;
// resuming every agent sends nothing but the request.
func TestAgentPauseSendsOnlyTheReason(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	if rec := doJSON(a, http.MethodPost, "/api/agents/pause-all", `{"reason":"audit","workspace_id":"ws_other"}`); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"all_paused":true`) {
		t.Fatalf("pause-all = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/resume-all", ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"all_paused":false`) {
		t.Fatalf("resume-all = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/pause", `{"reason":"odd spend"}`); rec.Code != http.StatusOK {
		t.Fatalf("pause = %d %s", rec.Code, rec.Body.String())
	}
	ws := strings.Split(strings.TrimPrefix(strings.Fields(f.got[0])[1], "/v1/workspaces/"), "/")[0]
	want := []string{
		"POST /v1/workspaces/" + ws + `/agents/pause-all {"reason":"audit"}`,
		"POST /v1/workspaces/" + ws + "/agents/resume-all ",
		"POST /v1/workspaces/" + ws + `/agents/agt_1/pause {"reason":"odd spend"}`,
	}
	if ws == "" || ws == "ws_other" || strings.Join(f.got, "|") != strings.Join(want, "|") {
		t.Fatalf("Lens received %q, want %q", f.got, want)
	}
}

// B19.21 — a schedule and a top-up reach Lens on the session's workspace with only the fields Lens reads;
// stopping a schedule is Lens's DELETE; an agent with no top-up is Lens's 404 and its sentence.
func TestAgentSchedulesAndTopUpReachLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/schedules", `{"to_agent_id":"agt_2","amount_ulxc":1000000,"every":"week","memo":"rent","x":1}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("schedule = %d %s", rec.Code, rec.Body.String())
	}
	if rec = doJSON(a, http.MethodPost, "/api/agents/schedules/sch_1/stop", ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"active":false`) {
		t.Fatalf("stop = %d %s", rec.Code, rec.Body.String())
	}
	if rec = doJSON(a, http.MethodGet, "/api/agents/agt_1/topup", ""); rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "no automatic top-up") {
		t.Fatalf("no top-up = %d %s", rec.Code, rec.Body.String())
	}
	if rec = doJSON(a, http.MethodPut, "/api/agents/agt_1/topup", `{"below_ulxc":5000000,"to_ulxc":8000000}`); rec.Code != http.StatusOK {
		t.Fatalf("top-up = %d %s", rec.Code, rec.Body.String())
	}
	ws := strings.Split(strings.TrimPrefix(strings.Fields(f.got[0])[1], "/v1/workspaces/"), "/")[0]
	want := []string{
		"POST /v1/workspaces/" + ws + `/agents/agt_1/schedules {"to_agent_id":"agt_2","to_listing_id":"","to_payee_id":"","amount_ulxc":1000000,"amount_minor":0,"currency":"","memo":"rent","every":"week","first_run_at":null,"end_at":null}`,
		"DELETE /v1/workspaces/" + ws + "/agents/schedules/sch_1 ",
		"GET /v1/workspaces/" + ws + "/agents/agt_1/topup ",
		"PUT /v1/workspaces/" + ws + `/agents/agt_1/topup {"below_ulxc":5000000,"to_ulxc":8000000}`,
	}
	if ws == "" || strings.Join(f.got, "|") != strings.Join(want, "|") {
		t.Fatalf("Lens received %q, want %q", f.got, want)
	}
}

// B28.77 — editing a schedule is Lens's PATCH with only the fields sent (a cleared memo still sent, an absent field kept);
// pausing and resuming reach Lens's own routes with no body, on the session's workspace.
func TestAgentScheduleEditPauseResumeReachLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	if rec := doJSON(a, http.MethodPost, "/api/agents/schedules/sch_1/edit", `{"amount_ulxc":2500000,"every":"month","memo":"","workspace_id":"ws_other"}`); rec.Code != http.StatusOK {
		t.Fatalf("edit = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/schedules/sch_1/pause", `{"x":1}`); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"paused":true`) {
		t.Fatalf("pause = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/schedules/sch_1/resume", ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"paused":false`) {
		t.Fatalf("resume = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodGet, "/api/agents/schedules/sch_1/pause", ""); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET pause = %d, want 405", rec.Code)
	}
	ws := strings.Split(strings.TrimPrefix(strings.Fields(f.got[0])[1], "/v1/workspaces/"), "/")[0]
	want := []string{
		"PATCH /v1/workspaces/" + ws + `/agents/schedules/sch_1 {"amount_ulxc":2500000,"memo":"","every":"month"}`,
		"POST /v1/workspaces/" + ws + "/agents/schedules/sch_1/pause ",
		"POST /v1/workspaces/" + ws + "/agents/schedules/sch_1/resume ",
	}
	if ws == "" || ws == "ws_other" || strings.Join(f.got, "|") != strings.Join(want, "|") {
		t.Fatalf("Lens received %q, want %q", f.got, want)
	}
}

// B19.22 — a period statement, for one agent or the whole bank, reaches Lens with only from, to and
// format, and comes back as Lens wrote it: the CSV file with its name, or Lens's sentence on a bad date.
func TestAgentStatementDownloadsForAPeriod(t *testing.T) {
	var got []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		got = append(got, r.URL.Path+"?"+r.URL.RawQuery)
		if r.URL.Query().Get("from") == "2026-09-31" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"error":"from must be an RFC 3339 time or a YYYY-MM-DD date"}`))
			return
		}
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="agent-statement-2026-08-01-2026-09-01.csv"`)
		_, _ = w.Write([]byte("posting_id,entry_id,at,account,kind,amount_ulxc,counterparty,ref,balance_after_ulxc\n" +
			",,2026-08-01T00:00:00Z,agent:agt_1,opening,,,,0\n" +
			",,2026-09-01T00:00:00Z,agent:agt_1,closing,,,,5000000\n"))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	for _, path := range []string{"/api/agents/agt_1/statement", "/api/agents/statement"} {
		rec := doJSON(a, http.MethodGet, path+"?from=2026-08-01&to=2026-09-01&format=csv&workspace_id=ws_other", "")
		if rec.Code != http.StatusOK || !strings.HasPrefix(rec.Header().Get("Content-Type"), "text/csv") ||
			!strings.Contains(rec.Header().Get("Content-Disposition"), "agent-statement-2026-08-01-2026-09-01.csv") ||
			!strings.Contains(rec.Body.String(), "opening") || !strings.Contains(rec.Body.String(), "closing,,,,5000000") {
			t.Fatalf("%s = %d %v %s", path, rec.Code, rec.Header(), rec.Body.String())
		}
	}
	rec := doJSON(a, http.MethodGet, "/api/agents/statement?from=2026-09-31", "")
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "YYYY-MM-DD") {
		t.Fatalf("bad date = %d %s", rec.Code, rec.Body.String())
	}
	if len(got) != 3 || !strings.HasSuffix(got[0], "/agents/agt_1/statement?format=csv&from=2026-08-01&to=2026-09-01") ||
		!strings.HasSuffix(got[1], "/agents/statement?format=csv&from=2026-08-01&to=2026-09-01") {
		t.Fatalf("Lens got %v", got)
	}
}

// B28.55 — a period statement asked for as a PDF (Lens B28.328) comes back as Lens wrote it: the PDF, under
// application/pdf, with Lens's filename, byte for byte.
func TestAgentStatementDownloadsAsPDF(t *testing.T) {
	pdf := "%PDF-1.4\n(opening) Tj (15.500001 LXC) Tj\n%%EOF\n"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		if r.URL.Query().Get("format") != "pdf" {
			http.Error(w, "not asked for a PDF", http.StatusTeapot)
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", `attachment; filename="agent-statement-2026-09-01-2026-10-01.pdf"`)
		_, _ = w.Write([]byte(pdf))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	for _, path := range []string{"/api/agents/agt_1/statement", "/api/agents/statement"} {
		rec := doJSON(a, http.MethodGet, path+"?from=2026-09-01&to=2026-10-01&format=pdf", "")
		if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/pdf" ||
			rec.Header().Get("Content-Disposition") != `attachment; filename="agent-statement-2026-09-01-2026-10-01.pdf"` || rec.Body.String() != pdf {
			t.Fatalf("%s = %d %v %q", path, rec.Code, rec.Header(), rec.Body.String())
		}
	}
}

// B61.136 — a statement asked for as Excel (Lens B61.132) comes back as Lens wrote it: the workbook, under the xlsx
// type, with Lens's filename, byte for byte, on a currency account's statement and an agent's.
func TestStatementDownloadsAsXLSX(t *testing.T) {
	xlsx := "PK\x03\x04\x14\x00\x00\x00\x08\x00[Content_Types].xml\x00\xff\xfePK\x05\x06\x00\x00"
	const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		if r.URL.Query().Get("format") != "xlsx" {
			http.Error(w, "not asked for a workbook", http.StatusTeapot)
			return
		}
		w.Header().Set("Content-Type", xlsxType)
		w.Header().Set("Content-Disposition", `attachment; filename="statement-2026-10-01-2026-11-01.xlsx"`)
		_, _ = w.Write([]byte(xlsx))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	for _, path := range []string{"/api/money/accounts/acct_usd/statement", "/api/agents/agt_1/statement"} {
		rec := doJSON(a, http.MethodGet, path+"?from=2026-10-01&to=2026-11-01&format=xlsx", "")
		if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != xlsxType ||
			rec.Header().Get("Content-Disposition") != `attachment; filename="statement-2026-10-01-2026-11-01.xlsx"` || rec.Body.String() != xlsx {
			t.Fatalf("%s = %d %v %q", path, rec.Code, rec.Header(), rec.Body.String())
		}
	}
}

// B28.56 — a period statement asked for as a journal (Lens B28.329) comes back as Lens wrote it: the journal CSV,
// under text/csv, with Lens's filename, byte for byte.
func TestAgentStatementDownloadsAsJournal(t *testing.T) {
	journal := "journal_no,date,account,description,debit_lxc,credit_lxc,cost_centre,ref\r\n" +
		"ent_1,2026-09-03,agent:agt_1,fund,2.000000,,agt_1,\r\nent_1,2026-09-03,workspace,fund,,2.000000,agt_1,\r\n"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		if r.URL.Query().Get("format") != "journal" {
			http.Error(w, "not asked for a journal", http.StatusTeapot)
			return
		}
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="agent-journal-2026-09-01-2026-10-01.csv"`)
		_, _ = w.Write([]byte(journal))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	for _, path := range []string{"/api/agents/agt_1/statement", "/api/agents/statement"} {
		rec := doJSON(a, http.MethodGet, path+"?from=2026-09-01&to=2026-10-01&format=journal", "")
		if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "text/csv; charset=utf-8" ||
			rec.Header().Get("Content-Disposition") != `attachment; filename="agent-journal-2026-09-01-2026-10-01.csv"` || rec.Body.String() != journal {
			t.Fatalf("%s = %d %v %q", path, rec.Code, rec.Header(), rec.Body.String())
		}
	}
}

// B28.51 — a search, a filter by kind or a page past the newest lines reaches Lens's period statement with its kind,
// q, limit and cursor, and nothing else the browser sent.
func TestAgentStatementSearchFilterAndPageReachLens(t *testing.T) {
	var got []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		got = append(got, r.URL.Path+"?"+r.URL.RawQuery)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"to":"2026-11-09T04:00:00Z","lines":[],"next_cursor":"1.2.0"}`))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	for _, query := range []string{"kind=withdraw&limit=100", "q=rent&workspace_id=ws_other", "from=2026-11-01&to=2026-11-09T04:00:00Z&kind=spend,hold&q=claude&limit=100&cursor=1.2.0&group=day"} {
		rec := doJSON(a, http.MethodGet, "/api/agents/agt_1/statement?"+query, "")
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"next_cursor":"1.2.0"`) {
			t.Fatalf("%s = %d %s", query, rec.Code, rec.Body.String())
		}
	}
	want := []string{
		"/agents/agt_1/statement?kind=withdraw&limit=100",
		"/agents/agt_1/statement?q=rent",
		"/agents/agt_1/statement?cursor=1.2.0&from=2026-11-01&group=day&kind=spend%2Chold&limit=100&q=claude&to=2026-11-09T04%3A00%3A00Z",
	}
	if len(got) != len(want) {
		t.Fatalf("Lens got %v, want %v", got, want)
	}
	for i := range want {
		if !strings.HasSuffix(got[i], want[i]) {
			t.Fatalf("Lens got %v, want %v", got, want)
		}
	}
}

// B57.24 — Statements reads an agent's lines by model and day (Lens B57.13): group=day, a limit of 1 to 500 and the
// cursor reach Lens's period statement, on the agent's and the workspace's; any other group or limit is refused here
// and never reaches Lens.
func TestAgentStatementByDayReachesLens(t *testing.T) {
	var got []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		got = append(got, r.URL.Path+"?"+r.URL.RawQuery)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"group":"day","lines":[],"next_cursor":"1.2.1"}`))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	for _, path := range []string{"/api/agents/agt_1/statement?group=day", "/api/agents/agt_1/statement?from=2026-11-01&group=day&limit=500&cursor=1.2.1", "/api/agents/statement?group=day&limit=1"} {
		rec := doJSON(a, http.MethodGet, path, "")
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"next_cursor":"1.2.1"`) {
			t.Fatalf("%s = %d %s", path, rec.Code, rec.Body.String())
		}
	}
	for _, query := range []string{"group=week", "group=day&limit=0", "group=day&limit=501", "group=day&limit=ten"} {
		rec := doJSON(a, http.MethodGet, "/api/agents/agt_1/statement?"+query, "")
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("%s = %d %s", query, rec.Code, rec.Body.String())
		}
	}
	want := []string{
		"/agents/agt_1/statement?group=day",
		"/agents/agt_1/statement?cursor=1.2.1&from=2026-11-01&group=day&limit=500",
		"/agents/statement?group=day&limit=1",
	}
	if len(got) != len(want) {
		t.Fatalf("Lens got %v, want %v", got, want)
	}
	for i := range want {
		if !strings.HasSuffix(got[i], want[i]) {
			t.Fatalf("Lens got %v, want %v", got, want)
		}
	}
}

// B28.53 — an agent's spend by day, model and destination reaches Lens's analytics with its period, and nothing else
// the browser sent; Lens's buckets come back as they are.
func TestAgentAnalyticsReachLensWithItsPeriod(t *testing.T) {
	var got []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		got = append(got, r.Method+" "+r.URL.Path+"?"+r.URL.RawQuery)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"agent_id":"agt_1","out_ulxc":7,"buckets":[{"day":"2026-11-09","model":"m","destination":"spend","out_ulxc":7}]}`))
	}))
	t.Cleanup(srv.Close)
	a := newApp(config{addr: "127.0.0.1:0", lensBaseURL: srv.URL, provisionSecret: testProvisionSecret, webDist: t.TempDir(), authMode: authModeDisabled}, nil)

	rec := doJSON(a, http.MethodGet, "/api/agents/agt_1/analytics?from=2026-11-02&to=2026-11-09T04:00:00Z&workspace_id=ws_other&format=csv", "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"destination":"spend","out_ulxc":7`) {
		t.Fatalf("analytics = %d %s", rec.Code, rec.Body.String())
	}
	if len(got) != 1 || !strings.HasPrefix(got[0], "GET /v1/workspaces/") ||
		!strings.HasSuffix(got[0], "/agents/agt_1/analytics?from=2026-11-02&to=2026-11-09T04%3A00%3A00Z") {
		t.Fatalf("Lens got %v", got)
	}
}

// B19.23 — claiming an ownerless agent reaches Lens as a POST with no body: Lens names the owner from
// the session's credential, so nothing a browser sends can name someone else.
func TestAgentClaimReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/claim", `{"owner_user_id":"someone_else"}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"owner_user_id":"ws_1"`) {
		t.Fatalf("claim = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 1 || !strings.HasSuffix(f.got[0], "/agents/agt_1/claim ") || !strings.HasPrefix(f.got[0], "POST ") {
		t.Fatalf("Lens got %q", f.got)
	}
}

// B62.3 — a payment's page reads its proof from Lens on the session's own workspace, and Lens's 404 for a payment with
// no record (or another workspace's) comes back as a 404.
func TestPaymentProofReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodGet, "/api/payment-proofs/me_1", "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"verified":true`) || !strings.Contains(rec.Body.String(), `"task":"Renew the data licence"`) {
		t.Fatalf("proof = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodGet, "/api/payment-proofs/me_other", ""); rec.Code != http.StatusNotFound {
		t.Fatalf("another payment's proof = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 2 || !strings.HasPrefix(f.got[0], "GET /v1/workspaces/") || !strings.HasSuffix(f.got[0], "/agents/payment-proofs/me_1 ") {
		t.Fatalf("Lens got %q", f.got)
	}
}

// B28.21 — renaming and describing an agent sends Lens only the two fields (null for the one not given, which
// Lens leaves as it is), and archiving it reaches Lens's archive route and answers what Lens swept.
func TestAgentRenameAndArchiveReachLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	if rec := doJSON(a, http.MethodPatch, "/api/agents/agt_1", `{"description":"Summarises the weekly reports","workspace_id":"ws_other"}`); rec.Code != http.StatusOK {
		t.Fatalf("describe = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPatch, "/api/agents/agt_1", `{}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("an empty change = %d %s; want 400 before Lens", rec.Code, rec.Body.String())
	}
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/archive", `{"agent_id":"agt_2"}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"swept_ulxc":750000`) {
		t.Fatalf("archive = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 2 {
		t.Fatalf("Lens got %q; want the describe and the archive", f.got)
	}
	if want := `/agents/agt_1 {"name":null,"description":"Summarises the weekly reports"}`; !strings.HasPrefix(f.got[0], "PATCH /v1/workspaces/") || !strings.HasSuffix(f.got[0], want) {
		t.Fatalf("Lens got %q; want PATCH …%s", f.got[0], want)
	}
	if !strings.HasPrefix(f.got[1], "POST /v1/workspaces/") || !strings.HasSuffix(f.got[1], "/agents/agt_1/archive ") {
		t.Fatalf("Lens got %q; want POST …/agents/agt_1/archive with no body", f.got[1])
	}
}

// B28.35 — an agent's end date reaches Lens as its owner set it: a date, null to clear it, and the passkey's assertion
// when one signed it; the challenge a later date or none is signed over names exactly that date.
func TestAgentEndDateReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	if rec := doJSON(a, http.MethodPatch, "/api/agents/agt_1", `{"ends_at":"2026-12-31T17:00:00Z"}`); rec.Code != http.StatusOK {
		t.Fatalf("give it an end date = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/end-date-challenge", `{"ends_at":null}`); rec.Code != http.StatusOK {
		t.Fatalf("the challenge for none = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPatch, "/api/agents/agt_1", `{"ends_at":null,"assertion":{"credential_id":"k1","client_data_json":"c","authenticator_data":"d","signature":"s"}}`); rec.Code != http.StatusOK {
		t.Fatalf("clear it, signed = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	want := []string{
		`/agents/agt_1 {"name":null,"description":null,"ends_at":"2026-12-31T17:00:00Z"}`,
		`/agents/agt_1/end-date/challenge {"ends_at":null}`,
		`/agents/agt_1 {"name":null,"description":null,"ends_at":null,"assertion":{"credential_id":"k1","client_data_json":"c","authenticator_data":"d","signature":"s"}}`,
	}
	if len(f.got) != len(want) {
		t.Fatalf("Lens got %q; want …%q", f.got, want)
	}
	for i := range want {
		if !strings.HasSuffix(f.got[i], want[i]) {
			t.Fatalf("Lens got %q; want …%q", f.got[i], want[i])
		}
	}
}

// B57.124 — the helper the owner picks reaches Lens as the agent's colour, on create and on edit; an edit that
// leaves the helper alone sends no colour, so Lens keeps the one it has.
func TestAgentHelperColourReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPost, "/api/agents", `{"name":"Atlas","colour":"cobalt"}`) // the fake has no create answer: what Lens got is the check
	if rec := doJSON(a, http.MethodPatch, "/api/agents/agt_1", `{"colour":"rose"}`); rec.Code != http.StatusOK {
		t.Fatalf("pick Ollie = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	// B61.87: a create that names no currency sends it empty, which Lens reads as it reads none.
	want := []string{`/agents {"colour":"cobalt","fiat_currency":"","name":"Atlas","picture":"","wallet_kind":""}`, `/agents/agt_1 {"name":null,"description":null,"colour":"rose"}`}
	if len(f.got) != 2 || !strings.HasSuffix(f.got[0], want[0]) || !strings.HasSuffix(f.got[1], want[1]) {
		t.Fatalf("Lens got %q; want …%q", f.got, want)
	}
}

// B61.102 — one of the twenty pictures reaches Lens as the agent's picture, on create and on edit; Lens sets its colour.
func TestAgentPictureReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPost, "/api/agents", `{"name":"Atlas","picture":"chef"}`)
	if rec := doJSON(a, http.MethodPatch, "/api/agents/agt_1", `{"picture":"gardener"}`); rec.Code != http.StatusOK {
		t.Fatalf("pick the gardener = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	want := []string{`/agents {"colour":"","fiat_currency":"","name":"Atlas","picture":"chef","wallet_kind":""}`, `/agents/agt_1 {"name":null,"description":null,"picture":"gardener"}`}
	if len(f.got) != 2 || !strings.HasSuffix(f.got[0], want[0]) || !strings.HasSuffix(f.got[1], want[1]) {
		t.Fatalf("Lens got %q; want …%q", f.got, want)
	}
}

// B57.22 — the name-and-look picker's colour and face reach Lens on PATCH; a face alone is a change too.
func TestAgentColourAndFaceReachLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	if rec := doJSON(a, http.MethodPatch, "/api/agents/agt_1", `{"name":"Research","description":"","colour":"lime","face":"hexagon"}`); rec.Code != http.StatusOK {
		t.Fatalf("save the look = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPatch, "/api/agents/agt_1", `{"face":"flower"}`); rec.Code != http.StatusOK {
		t.Fatalf("a face alone = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	want := []string{`/agents/agt_1 {"name":"Research","description":"","colour":"lime","face":"hexagon"}`, `/agents/agt_1 {"name":null,"description":null,"face":"flower"}`}
	if len(f.got) != 2 || !strings.HasSuffix(f.got[0], want[0]) || !strings.HasSuffix(f.got[1], want[1]) {
		t.Fatalf("Lens got %q; want …%q", f.got, want)
	}
}

// B28.30 — "would this pass my rules?" reaches Lens's simulator with only the request's fields (a browser's
// workspace id goes nowhere) and answers Lens's verdict and reason.
func TestRuleSimulationReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/rules/simulate",
		`{"amount_ulxc":6000000,"payee":{"kind":"agent","id":"agt_bea"},"at":"2026-10-05T09:00:00Z","workspace_id":"ws_other"}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"verdict":"refused"`) || !strings.Contains(rec.Body.String(), "daily limit of 5 LXC") {
		t.Fatalf("simulate = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	want := `/agents/agt_1/rules/simulate {"amount_ulxc":6000000,"model":"","provider":"","payee":{"kind":"agent","id":"agt_bea"},"at":"2026-10-05T09:00:00Z"}`
	if len(f.got) != 1 || !strings.HasPrefix(f.got[0], "POST /v1/workspaces/") || !strings.HasSuffix(f.got[0], want) || strings.Contains(f.got[0], "ws_other") {
		t.Fatalf("Lens got %q; want POST …%s", f.got, want)
	}
}

// B41.4 — "Approve and always allow this": the approval card's preview and its approval reach Lens with
// always_allow, rebuilt, and a browser's extra fields go nowhere.
func TestAlwaysAllowReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPost, "/api/agents/agt_1/rules/simulate",
		`{"amount_ulxc":1000000,"payee":{"kind":"agent","id":"agt_bea"},"always_allow":{"amount_ulxc":3000000,"per":"month","x":1}}`)
	// B54.34: Lens signs the allowance too (B54.29), so the challenge is asked for with the one the approval saves.
	doJSON(a, http.MethodPost, "/api/agents/approvals/apr_1/challenge", `{"always_allow":{"amount_ulxc":3000000,"per":"month","x":1},"workspace_id":"ws_other"}`)
	doJSON(a, http.MethodPost, "/api/agents/approvals/apr_1/approve", `{"always_allow":{"amount_ulxc":3000000,"per":"month"},"workspace_id":"ws_other"}`)
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 3 {
		t.Fatalf("Lens got %q; want the preview, the challenge and the approval", f.got)
	}
	if want := `"always_allow":{"amount_ulxc":3000000,"per":"month"}}`; !strings.HasSuffix(f.got[0], want) {
		t.Fatalf("Lens got %q; want the simulation to end %s", f.got[0], want)
	}
	if want := `/agents/approvals/apr_1/challenge {"always_allow":{"amount_ulxc":3000000,"per":"month"}}`; !strings.HasSuffix(f.got[1], want) || strings.Contains(f.got[1], "ws_other") {
		t.Fatalf("Lens got %q; want POST …%s", f.got[1], want)
	}
	if want := `/agents/approvals/apr_1/approve {"always_allow":{"amount_ulxc":3000000,"per":"month"}}`; !strings.HasSuffix(f.got[2], want) {
		t.Fatalf("Lens got %q; want POST …%s", f.got[2], want)
	}
}

// B46.9 — the agent's wallet reaches Lens's money-layer wallet and answers its balance and receive details.
func TestAgentWalletReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodGet, "/api/agents/agt_1/wallet", "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"address":"0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed"`) {
		t.Fatalf("wallet = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 1 || !strings.HasPrefix(f.got[0], "GET /v1/workspaces/") || !strings.HasSuffix(f.got[0], "/agents/agt_1/wallet ") {
		t.Fatalf("Lens got %q; want GET …/agents/agt_1/wallet", f.got)
	}
}

// B48.18 — New agent's "Fiat, crypto or both?" reaches Lens, and the agent's wallets are Lens's, one of each kind.
func TestAgentCreateOfAKindAndItsWallets(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	doJSON(a, http.MethodPost, "/api/agents", `{"name":"Atlas","wallet_kind":"both"}`)
	rec := doJSON(a, http.MethodGet, "/api/agents/agt_1/wallets", "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"asset":"EUR"`) || !strings.Contains(rec.Body.String(), `"asset":"USDC"`) {
		t.Fatalf("wallets = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/wallets", "{}"); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST wallets = %d; want 405", rec.Code)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 2 || !strings.HasSuffix(f.got[0], `/agents {"colour":"","fiat_currency":"","name":"Atlas","picture":"","wallet_kind":"both"}`) ||
		!strings.HasPrefix(f.got[1], "GET /v1/workspaces/") || !strings.HasSuffix(f.got[1], "/agents/agt_1/wallets ") {
		t.Fatalf("Lens got %q; want the agent created as both, then GET …/agents/agt_1/wallets", f.got)
	}
}

// B57.20 — an agent's page in one read: GET /api/agents/{id}/summary reaches Lens B57.12's summary for the session's own
// workspace and answers it as Lens did; an agent not in the workspace is Lens's 404, and a write is refused here.
func TestAgentSummaryReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodGet, "/api/agents/agt_1/summary", "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"safe_to_spend":760000000`) || !strings.Contains(rec.Body.String(), `"words":"Declined: not one of its payees"`) {
		t.Fatalf("summary = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodGet, "/api/agents/agt_gone/summary", ""); rec.Code != http.StatusNotFound {
		t.Fatalf("another workspace's agent = %d %s, want 404", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/summary", "{}"); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST summary = %d, want 405", rec.Code)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 2 || !strings.HasPrefix(f.got[0], "GET /v1/workspaces/") || !strings.HasSuffix(f.got[0], "/agents/agt_1/summary ") {
		t.Fatalf("Lens got %q; want GET …/agents/agt_1/summary", f.got)
	}
}

// B28.31 — the rules' history reaches Lens's rules/history and answers its versions; a rollback reaches Lens's
// rules/rollback with only the version (a browser's workspace id goes nowhere) and answers the rules now in force.
func TestRulesHistoryAndRollbackReachLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodGet, "/api/agents/agt_1/rules/history", "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"change":"template researcher"`) {
		t.Fatalf("history = %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSON(a, http.MethodPost, "/api/agents/agt_1/rules/rollback", `{"version":1,"workspace_id":"ws_other"}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"daily_limit_ulxc":5000000`) {
		t.Fatalf("rollback = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 2 || !strings.HasPrefix(f.got[0], "GET /v1/workspaces/") || !strings.HasSuffix(f.got[0], "/agents/agt_1/rules/history ") ||
		!strings.HasPrefix(f.got[1], "POST /v1/workspaces/") || !strings.HasSuffix(f.got[1], `/agents/agt_1/rules/rollback {"version":1}`) ||
		strings.Contains(f.got[1], "ws_other") {
		t.Fatalf("Lens got %q; want GET …/rules/history and POST …/rules/rollback {\"version\":1}", f.got)
	}
}

// B55.14 — what a change would do reaches Lens's rules/challenge with exactly one of the rules (field by field), a version,
// a template or a boost; a looser save, rollback or boost then carries its assertion, and a browser's extra fields go nowhere.
func TestRulesChallengeAndSignedChangesReachLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	const as = `{"credential_id":"cred_1","client_data_json":"cd","authenticator_data":"ad","signature":"sig"}`
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/rules-challenge", `{"rules":{"daily_limit_ulxc":9000000,"junk":1},"workspace_id":"ws_other"}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"looser":true`) || !strings.Contains(rec.Body.String(), `"challenge":"ch_rules"`) {
		t.Fatalf("challenge = %d %s", rec.Code, rec.Body.String())
	}
	for _, body := range []string{`{"rollback_to":3,"x":1}`, `{"template":"researcher"}`, `{"boost":{"rule":"daily_limit_ulxc","value":50000000,"until":"2026-10-06T18:00:00Z","x":1}}`} {
		if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/rules-challenge", body); rec.Code != http.StatusOK {
			t.Fatalf("challenge %s = %d %s", body, rec.Code, rec.Body.String())
		}
	}
	for _, c := range []struct{ method, path, body string }{
		{http.MethodPut, "/api/agents/agt_1/rules", `{"rules":{"daily_limit_ulxc":9000000},"assertion":` + as + `,"workspace_id":"ws_other"}`},
		{http.MethodPost, "/api/agents/agt_1/rules/rollback", `{"version":1,"assertion":` + as + `}`},
		{http.MethodPost, "/api/agents/agt_1/rules/boosts", `{"rule":"daily_limit_ulxc","value":50000000,"until":"2026-10-06T18:00:00Z","assertion":` + as + `}`},
	} {
		if rec := doJSON(a, c.method, c.path, c.body); rec.Code >= 300 {
			t.Fatalf("%s %s = %d %s", c.method, c.path, rec.Code, rec.Body.String())
		}
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 7 {
		t.Fatalf("Lens got %q; want four challenges and three signed changes", f.got)
	}
	ends := []string{
		`/agents/agt_1/rules/challenge {"rules":{"daily_limit_ulxc":9000000,`,
		`/agents/agt_1/rules/challenge {"rollback_to":3}`,
		`/agents/agt_1/rules/challenge {"template":"researcher"}`,
		`/agents/agt_1/rules/challenge {"boost":{"rule":"daily_limit_ulxc","value":50000000,"until":"2026-10-06T18:00:00Z"}}`,
		`/agents/agt_1/rules {"assertion":` + as + `,"rules":{"daily_limit_ulxc":9000000,`,
		`/agents/agt_1/rules/rollback {"version":1,"assertion":` + as + `}`,
		`/agents/agt_1/rules/boosts {"rule":"daily_limit_ulxc","value":50000000,"until":"2026-10-06T18:00:00Z","assertion":` + as + `}`,
	}
	for i, want := range ends {
		got := f.got[i]
		if i == 0 || i == 4 {
			if _, after, ok := strings.Cut(got, "/agents/agt_1/rules"); !ok || !strings.HasPrefix("/agents/agt_1/rules"+after, want) {
				t.Fatalf("Lens got %q; want it to start %q", got, want)
			}
		} else if !strings.HasSuffix(got, want) {
			t.Fatalf("Lens got %q; want it to end %q", got, want)
		}
		if strings.Contains(got, "ws_other") || strings.Contains(got, "junk") || strings.Contains(got, `"x"`) {
			t.Fatalf("Lens got %q; a browser's extra field went up", got)
		}
	}
}

// B28.67 — a cash-out asks Lens for its challenge over the amount and where it goes, then is sent with the passkey's or
// the phone's signature exactly as the screen sent it (Lens B28.339 refuses an unsigned one and writes no posting); a
// browser's extra fields go nowhere, and the challenge never carries a signature.
func TestCashOutChallengeAndSignatureReachLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	const cash = `"amount_ulxc":40000000,"destination":"Own account"`
	const as = `{"credential_id":"cred_1","client_data_json":"cd","authenticator_data":"ad","signature":"sig"}`
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/cash-out-challenge", `{`+cash+`,"assertion":`+as+`,"workspace_id":"ws_other"}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"challenge":"ch_cash"`) || !strings.Contains(rec.Body.String(), `"allow_credentials":["cred_1"]`) {
		t.Fatalf("challenge = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/cash-outs", `{`+cash+`,"assertion":`+as+`,"workspace_id":"ws_other"}`); rec.Code >= 300 {
		t.Fatalf("cash-out = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	want := []string{
		`/agents/agt_1/cash-outs/challenge {` + cash + `}`,
		`/agents/agt_1/cash-outs {` + cash + `,"assertion":` + as + `}`,
	}
	if len(f.got) != len(want) {
		t.Fatalf("Lens got %q; want the challenge and the signed cash-out", f.got)
	}
	for i, end := range want {
		if !strings.HasPrefix(f.got[i], http.MethodPost+" ") || !strings.HasSuffix(f.got[i], end) {
			t.Fatalf("Lens got %q; want POST … %q", f.got[i], end)
		}
	}
}

// B28.32 — a limit boost reaches Lens's rules/boosts with only the limit, the value and the time (a browser's workspace
// id goes nowhere) and answers Lens's boost; the list answers Lens's, and ending one reaches Lens's DELETE for that limit.
func TestRuleBoostsReachLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/rules/boosts", `{"rule":"daily_limit_ulxc","value":50000000,"until":"2026-10-06T18:00:00Z","workspace_id":"ws_other"}`)
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"raised_from":10000000`) {
		t.Fatalf("boost = %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSON(a, http.MethodGet, "/api/agents/agt_1/rules/boosts", "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"until":"2026-10-06T18:00:00Z"`) {
		t.Fatalf("boosts = %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSON(a, http.MethodDelete, "/api/agents/agt_1/rules/boosts/daily_limit_ulxc", "")
	if rec.Code != http.StatusNoContent {
		t.Fatalf("end boost = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	want := []string{
		`POST /agents/agt_1/rules/boosts {"rule":"daily_limit_ulxc","value":50000000,"until":"2026-10-06T18:00:00Z"}`,
		`GET /agents/agt_1/rules/boosts `,
		`DELETE /agents/agt_1/rules/boosts/daily_limit_ulxc `,
	}
	if len(f.got) != len(want) {
		t.Fatalf("Lens got %q; want %q", f.got, want)
	}
	for i, w := range want {
		if !strings.HasPrefix(f.got[i], strings.SplitN(w, " ", 2)[0]+" /v1/workspaces/") || !strings.HasSuffix(f.got[i], strings.SplitN(w, " ", 2)[1]) || strings.Contains(f.got[i], "ws_other") {
			t.Fatalf("Lens got %q; want %q", f.got[i], w)
		}
	}
}

// B28.23 — giving back a received transfer reaches Lens's refund route for that transfer with no body (a browser's
// fields go nowhere), answers Lens's refund, and one already given back comes back as Lens's 409 and sentence.
func TestTransferRefundReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodPost, "/api/wallets/transfers/xfr_1/refund", `{"amount_ulxc":1}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"refund_of":"xfr_1"`) {
		t.Fatalf("refund = %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSON(a, http.MethodPost, "/api/wallets/transfers/xfr_given/refund", `{}`)
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "already refunded") {
		t.Fatalf("a second refund = %d %s; want Lens's 409 and its sentence", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 2 || !strings.HasPrefix(f.got[0], "POST /v1/workspaces/") || !strings.HasSuffix(f.got[0], "/transfers/xfr_1/refund ") {
		t.Fatalf("Lens got %q; want POST …/transfers/xfr_1/refund with no body, then the second", f.got)
	}
}

// B28.360 — freezing and unfreezing an agent's card reach Lens on the session's workspace as the card's own freeze
// and unfreeze, carrying nothing a browser sends; Lens's card, frozen or not, comes back as Lens answered it.
func TestAgentCardFreezeReachesLensAsTheCardsOwnAction(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/card/freeze", `{"workspace_id":"ws_other"}`); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"frozen":true`) {
		t.Fatalf("freeze = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/card/unfreeze", ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"frozen":false`) {
		t.Fatalf("unfreeze = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodGet, "/api/agents/agt_1/card/freeze", ""); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET freeze = %d, want 405", rec.Code)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	ws := strings.Split(strings.TrimPrefix(strings.Fields(f.got[0])[1], "/v1/workspaces/"), "/")[0]
	want := []string{
		"POST /v1/workspaces/" + ws + "/agents/agt_1/card/freeze ",
		"POST /v1/workspaces/" + ws + "/agents/agt_1/card/unfreeze ",
	}
	if ws == "" || ws == "ws_other" || strings.Join(f.got, "|") != strings.Join(want, "|") {
		t.Fatalf("Lens received %q, want %q", f.got, want)
	}
}

// B28.47 — replacing and cancelling an agent's card reach Lens on the session's workspace as the card's own replace and
// cancel, carrying nothing a browser sends; Lens's new card comes back 201 and the cancelled one 200, as Lens answered.
func TestAgentCardReplaceAndCancelReachLensAsTheCardsOwnAction(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/card/replace", `{"workspace_id":"ws_other"}`); rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"last4":"5555"`) {
		t.Fatalf("replace = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/card/cancel", ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"cancelled_at"`) {
		t.Fatalf("cancel = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodGet, "/api/agents/agt_1/card/cancel", ""); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET cancel = %d, want 405", rec.Code)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	ws := strings.Split(strings.TrimPrefix(strings.Fields(f.got[0])[1], "/v1/workspaces/"), "/")[0]
	want := []string{
		"POST /v1/workspaces/" + ws + "/agents/agt_1/card/replace ",
		"POST /v1/workspaces/" + ws + "/agents/agt_1/card/cancel ",
	}
	if ws == "" || ws == "ws_other" || strings.Join(f.got, "|") != strings.Join(want, "|") {
		t.Fatalf("Lens received %q, want %q", f.got, want)
	}
}

// B19.24 — an agent's card: issuing it sends Lens the cardholder and nothing else a browser adds, and a
// card-less agent's 404 comes back with Lens's sentence, which the screen reads as "no card yet". B27.21:
// the holder's phone is one of those fields; Lens hands it to Stripe as the cardholder's phone_number.
func TestAgentCardReachesLensWithOnlyTheCardholder(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodPost, "/api/agents/agt_1/card",
		`{"first_name":"Ada","last_name":"Lovelace","email":"ada@example.com","phone_number":"+447700900123","line1":"1 High St","city":"London","postal_code":"N1 1AA","country":"GB","workspace_id":"ws_other"}`)
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"last4":"4242"`) {
		t.Fatalf("issue = %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(a, http.MethodGet, "/api/agents/agt_1/card", ``); rec.Code != http.StatusNotFound ||
		!strings.Contains(rec.Body.String(), "has no card") {
		t.Fatalf("read = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 2 || !strings.HasPrefix(f.got[0], "POST ") || !strings.Contains(f.got[0], "/agents/agt_1/card ") {
		t.Fatalf("Lens got %q", f.got)
	}
	var sent map[string]string
	if err := json.Unmarshal([]byte(f.got[0][strings.Index(f.got[0], "{"):]), &sent); err != nil {
		t.Fatal(err)
	}
	if _, leaked := sent["workspace_id"]; leaked || sent["first_name"] != "Ada" || sent["postal_code"] != "N1 1AA" ||
		sent["phone_number"] != "+447700900123" || len(sent) != 9 {
		t.Fatalf("Lens was sent %v; want exactly the nine cardholder fields, the phone among them", sent)
	}
}

// B41.6 — Home's briefing reaches Lens's daily briefing (B41.106) on the session's workspace, as of now, and answers its items.
func TestBriefingReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodGet, "/api/agents/briefing", "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"line":"1 approval waiting."`) {
		t.Fatalf("briefing = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 1 || !strings.HasPrefix(f.got[0], "GET /v1/workspaces/") || !strings.HasSuffix(f.got[0], "/agents/briefing ") {
		t.Fatalf("Lens got %q; want GET …/agents/briefing", f.got)
	}
}

// B45.11 — Home's safe to spend reaches Lens's safe-to-spend (B41.105) on the session's workspace and answers its figures.
func TestSafeToSpendReachesLens(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	rec := doJSON(a, http.MethodGet, "/api/agents/safe-to-spend", "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"safe_to_spend":50000000`) {
		t.Fatalf("safe-to-spend = %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.got) != 1 || !strings.HasPrefix(f.got[0], "GET /v1/workspaces/") || !strings.HasSuffix(f.got[0], "/agents/safe-to-spend ") {
		t.Fatalf("Lens got %q; want GET …/agents/safe-to-spend", f.got)
	}
}

// B41.8 — resuming carries the owner's passkey signature to Lens (B41.108), rebuilt to {"assertion"} alone, and the
// challenges it is signed over are relayed on the session's workspace.
func TestAgentResumeCarriesTheAssertion(t *testing.T) {
	a, f := newFakeLensAgentBank(t)
	signed := `{"assertion":{"credential_id":"cred_1","client_data_json":"cdj","authenticator_data":"ad","signature":"sig"},"workspace_id":"ws_other"}`
	for _, path := range []string{"/api/agents/agt_1/resume-challenge", "/api/agents/agt_1/resume", "/api/agents/resume-all/challenge", "/api/agents/resume-all"} {
		body := ""
		if !strings.HasSuffix(path, "/challenge") {
			body = signed
		}
		if rec := doJSON(a, http.MethodPost, path, body); rec.Code != http.StatusOK {
			t.Fatalf("%s = %d %s", path, rec.Code, rec.Body.String())
		}
	}
	ws := strings.Split(strings.TrimPrefix(strings.Fields(f.got[0])[1], "/v1/workspaces/"), "/")[0]
	assertion := `{"assertion":{"credential_id":"cred_1","client_data_json":"cdj","authenticator_data":"ad","signature":"sig"}}`
	want := []string{
		"POST /v1/workspaces/" + ws + "/agents/agt_1/resume/challenge ",
		"POST /v1/workspaces/" + ws + "/agents/agt_1/resume " + assertion,
		"POST /v1/workspaces/" + ws + "/agents/resume-all/challenge ",
		"POST /v1/workspaces/" + ws + "/agents/resume-all " + assertion,
	}
	if ws == "" || ws == "ws_other" || strings.Join(f.got, "|") != strings.Join(want, "|") {
		t.Fatalf("Lens received %q, want %q", f.got, want)
	}
}

// B61.149 — a screen that lists an agent with no card asks for it with X-Talyvor-No-Card: empty, and "none" comes back
// as an answer, not a 404. Without the header (the phone's read) it is still Lens's 404, as above.
func TestAgentWithNoCardIsAnEmptyAnswerWhenAsked(t *testing.T) {
	a, _ := newFakeLensAgentBank(t)
	req := httptest.NewRequest(http.MethodGet, "/api/agents/agt_1/card", nil)
	req.Header.Set("X-Talyvor-No-Card", "empty")
	rec := httptest.NewRecorder()
	a.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"authorizations":[],"card":null}` {
		t.Fatalf("read = %d %s, want 200 {\"authorizations\":[],\"card\":null}", rec.Code, rec.Body.String())
	}
}
