package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// testPublicOrigin is the app origin these tests enforce against.
const testPublicOrigin = "https://app.talyvor.com"

// originUpstream records what actually crossed to upstream, so "the write was not refused" can be
// checked as an ARRIVAL rather than inferred from a status code the BFF chose for itself.
//
// ⚠ THE BOOTSTRAP AND THE PROVISION CALL ARE EXCLUDED ON PURPOSE, and this is the distinction the
// whole assertion turns on. A Track write whose session has no workspace answers 503 having sent
// exactly one thing upstream: POST /v1/bootstrap. Counting that as "reached upstream" is how six
// of the twelve rows below looked covered while none of their own writes ever left the process.
type originUpstream struct {
	mu   sync.Mutex
	reqs []string
}

func (u *originUpstream) record(method, path string) {
	if path == provisionPath || path == "/v1/bootstrap" {
		return
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	u.reqs = append(u.reqs, method+" "+path)
}

func (u *originUpstream) reset() {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.reqs = nil
}

// writes returns the unsafe-method requests this upstream received since the last reset.
func (u *originUpstream) writes() []string {
	u.mu.Lock()
	defer u.mu.Unlock()
	var out []string
	for _, r := range u.reqs {
		if m, _, ok := strings.Cut(r, " "); ok && m != http.MethodGet && m != http.MethodHead {
			out = append(out, r)
		}
	}
	return out
}

// sameOriginApp is an oidc-mode app with a seeded session and a public origin, pointed at a
// fake upstream that accepts anything — so a route that reaches upstream is observably NOT
// refused, and the only 403 a test can see is the Origin guard's own.
func sameOriginApp(t *testing.T) (*app, string) {
	t.Helper()
	a, sid, _ := sameOriginAppRecording(t)
	return a, sid
}

// sameOriginAppRecording is sameOriginApp plus the upstream recorder.
//
// ⚠ THE SESSION CARRIES A TRACK WORKSPACE, and it did not before. Without one, Track's idempotent
// bootstrap runs on every Track/Docs request, this fixture's blanket `{"ok":true}` contains no
// workspace, and all six Track/Docs writes answer 503 before their own upstream call — measured,
// not supposed. Every test on this fixture asserts about 403-ness and was satisfied either way,
// which is exactly why nobody noticed that half the swept table could not reach the thing it is
// asserted to reach.
func sameOriginAppRecording(t *testing.T) (*app, string, *originUpstream) {
	t.Helper()
	rec := &originUpstream{}
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == provisionPath {
			serveFakeProvision(w, r)
			return
		}
		rec.record(r.Method, r.URL.Path)
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/budgets") {
			// B18.22: the budget write reads the workspace's budgets first — a list, and here none.
			_, _ = w.Write([]byte(`[]`))
			return
		}
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	t.Cleanup(up.Close)
	cfg := config{
		lensBaseURL: up.URL, provisionSecret: testProvisionSecret,
		trackBaseURL: up.URL, trackGatewaySecret: "s3cret-gateway-value-long",
		docsBaseURL: up.URL, docsGatewaySecret: "s3cret-gateway-value-long",
		authMode: authModeOIDC, oidcIssuer: "https://idp.example.com",
		publicBaseURL: testPublicOrigin, sessionTTL: time.Hour,
		// B20.12: an operator holding a moderator key, so the review queue's writes reach Lens here too.
		operatorSubs: []string{"u1"}, moderatorKey: "tlv_mod_sameorigin_fixture",
	}
	auth := newAuthenticator(cfg)
	seedProvisionedSession(auth, "so-sid", "u1", "ng@example.com", "u-test-workspace")
	s, _ := auth.sessions.get("so-sid")
	s.trackWorkspaceID = "track-ws-7"
	auth.sessions.put("so-sid", s)
	a := newApp(cfg, auth)
	a.cfg.webDist = t.TempDir()
	// B28.122: a connector is the person's own MCP server; here every connector's address is this recording upstream.
	a.connectorOut = connectorsAt(up.URL)
	return a, "so-sid", rec
}

// readBFFSource concatenates the package's non-test .go files. The structural assertion is
// about the SOURCE — where the duplication lived — so it reads the source.
func readBFFSource(t *testing.T) string {
	t.Helper()
	var b strings.Builder
	ents, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range ents {
		n := e.Name()
		if !strings.HasSuffix(n, ".go") || strings.HasSuffix(n, "_test.go") {
			continue
		}
		by, err := os.ReadFile(filepath.Clean(n))
		if err != nil {
			t.Fatal(err)
		}
		b.Write(by)
	}
	return b.String()
}

// sameorigin_test.go — the write-path Origin check, made uniform and made a property of the
// ROUTER rather than of each handler's memory.
//
// ⚠ THIS IS NOT A VULNERABILITY BEING PATCHED. The session cookie is SameSite=Lax, so a
// cross-site POST does not carry it and the request is unauthenticated before Origin is ever
// consulted (see auth.go). The Origin check is a SECOND layer for the cases Lax does not
// cover — a same-site subdomain, a future cookie-policy change, a browser that treats Lax
// differently — and, mostly, it is CONSISTENCY: two of the eight write paths were missing it,
// and "which writes are guarded" should not be a fact you have to grep for.
//
// TWO HELPERS EXISTED, WITH DIFFERENT BEHAVIOUR, AND THAT IS THE REAL DEFECT:
//
//	requireSameOrigin (keys.go)  writes its own 403 AND short-circuits in disabled mode
//	originAllowed     (tenant.go) is a bare predicate with NO disabled-mode exemption
//
// publicBaseURL is assigned only inside the oidc branch of loadConfig, so in disabled mode it
// is "". A browser always sends Origin on a POST, so `Origin == ""` is false and every route
// using the SECOND helper answered 403 in disabled mode — pooling, distill, and the Track
// comment POST were unusable for a self-hoster running without OIDC. That is a live functional
// bug, not a hardening nicety, and it is exactly what a second implementation of one rule
// produces.

// mutatingRoute is one write path the app exposes to a browser.
type mutatingRoute struct {
	method, path, body string
	// exempt marks a route that MUST NOT get the Origin check — see the exemption test.
	exempt bool
	why    string
}

// everyMutatingRoute is the swept list. A new write route added without a line here fails
// TestEveryMutatingRoute_IsGuardedOrExplicitlyExempt, so the sweep cannot silently go stale.
//
// ⚠ THAT SENTENCE WAS TRUE OF NOTHING UNTIL `cited_guard_test.go` WENT LOOKING. The test it names
// did not exist: three tests iterate this list, and not one of them compared it against the
// router, so a write route added without a line here would simply not have been swept — by the
// three tests whose whole subject is which writes are guarded. The list happened to be COMPLETE
// when this was found (measured at 0f25561 by driving every unsafe method on every mounted
// pattern through a.ServeHTTP: twelve accepted product writes, all twelve listed), so nothing was
// unguarded. Nothing kept it that way either. The test is written below.
func everyMutatingRoute() []mutatingRoute {
	return []mutatingRoute{
		{method: http.MethodPost, path: "/api/pooling", body: `{"cache_poolable":true}`},
		{method: http.MethodPost, path: "/api/distill", body: `{"distill_policy":"disabled"}`},
		{method: http.MethodPost, path: "/api/features/tare", body: `{"tare_policy":"disabled"}`},
		{method: http.MethodPost, path: "/api/features/cost-optimize-routing", body: `{"cost_optimize_routing":false}`},
		{method: http.MethodPost, path: "/api/features/tare-model", body: `{"tare_model":false}`},
		{method: http.MethodPost, path: "/api/features/tare-training", body: `{"tare_training":false}`},
		{method: http.MethodPost, path: "/api/features/distill-poolable", body: `{"distill_poolable":false}`},
		{method: http.MethodPost, path: "/api/features/guardrails", body: `{"injection":false}`},
		{method: http.MethodPost, path: "/api/features/logging", body: `{"logging_policy":"metadata"}`},
		{method: http.MethodPost, path: "/api/features/budget", body: `{"limit_usd":50,"enforcement":"hard_block"}`},
		{method: http.MethodPost, path: "/api/features/pattern-mining", body: `{"opted_in":false}`},
		{method: http.MethodPost, path: "/api/ai/feedback", body: `{"request_id":"r1","signal":"negative"}`},
		{method: http.MethodPost, path: "/api/waitlist", body: `{"email":"a@example.com"}`}, // B44.1
		{method: http.MethodPost, path: "/api/features/stored-answers/delete", body: `{"scope":"shared","confirm":"ws"}`},
		{method: http.MethodPost, path: "/api/features/deletion-requests", body: `{}`},
		{method: http.MethodPut, path: "/api/workspace/name", body: `{"name":"a"}`},                                                      // B46.16
		{method: http.MethodPost, path: "/api/workspace/member-invites", body: `{"max_uses":1}`},                                         // B52.36
		{method: http.MethodDelete, path: "/api/workspace/member-invites/x1"},                                                            // B52.36
		{method: http.MethodDelete, path: "/api/workspace/members/x1"},                                                                   // B52.36
		{method: http.MethodPost, path: "/api/invites/preview", body: `{"token":"t"}`},                                                   // B52.46
		{method: http.MethodPost, path: "/api/invites/accept", body: `{"token":"t"}`},                                                    // B52.36
		{method: http.MethodPut, path: "/api/workspace/roles", body: `{"email":"a@example.com","role":"viewer"}`},                        // B28.70
		{method: http.MethodDelete, path: "/api/workspace/roles"},                                                                        // B28.70
		{method: http.MethodPut, path: "/api/workspace/second-approver", body: `{"user_id":"p1","above_minor":500000,"currency":"GBP"}`}, // B28.40
		{method: http.MethodPost, path: "/api/workspace/second-approver/challenge", body: `{"user_id":"p1","above_minor":500000,"currency":"GBP"}`},
		{method: http.MethodPost, path: "/api/workspace/requests", body: `{"kind":"support","message":"a"}`}, // B59.28
		{method: http.MethodPut, path: "/api/workspace/business", body: `{"company_name":"a"}`},              // B59.31
		{method: http.MethodPost, path: "/api/agents", body: `{"name":"a"}`},
		{method: http.MethodPost, path: "/api/agents/x1/fund", body: `{"amount_ulxc":1}`},
		{method: http.MethodPost, path: "/api/agents/x1/withdraw", body: `{"amount_ulxc":1}`},
		{method: http.MethodPost, path: "/api/agents/x1/keys", body: `{"name":"k"}`},
		{method: http.MethodPost, path: "/api/agents/x1/tasks", body: `{"task":"t","provider":"openai","model":"m"}`},                                                                   // B28.359
		{method: http.MethodPost, path: "/api/agents/x1/messages", body: `{"body":"hi"}`},                                                                                               // B68.6
		{method: http.MethodPost, path: "/api/agents/x1/read", body: `{}`},                                                                                                              // B68.6
		{method: http.MethodPost, path: "/api/agents/x1/questions/x1/answer", body: `{"answer":0}`},                                                                                     // B69.45
		{method: http.MethodPost, path: "/api/agents/x1/attachments", body: `{}`},                                                                                                       // B69.27
		{method: http.MethodPatch, path: "/api/plans/x1/items/x1", body: `{"state":"chosen"}`},                                                                                          // B69.27
		{method: http.MethodPost, path: "/api/plans/x1/shares", body: `{"prices":true,"who":false}`},                                                                                    // B69.29
		{method: http.MethodDelete, path: "/api/plans/x1/shares"},                                                                                                                       // B69.29
		{method: http.MethodPost, path: "/api/travellers", body: `{"given_names":"Maya","surname":"Lind"}`},                                                                             // B69.33
		{method: http.MethodDelete, path: "/api/travellers/x1"},                                                                                                                         // B69.33
		{method: http.MethodPost, path: "/api/travellers/x1/show/challenge"},                                                                                                            // B69.50
		{method: http.MethodPost, path: "/api/travellers/x1/show", body: `{"assertion":{"signature":"c2ln"}}`},                                                                          // B69.50
		{method: http.MethodPost, path: "/api/services/x1/tell-me-when", body: `{}`},                                                                                                    // B69.28
		{method: http.MethodPost, path: "/api/agents/x1/services/x1/challenge", body: `{"abilities":["search"],"limit_minor":1,"currency":"EUR"}`},                                      // B69.28
		{method: http.MethodPut, path: "/api/agents/x1/services/x1/connection", body: `{"abilities":["search"],"limit_minor":1,"currency":"EUR"}`},                                      // B69.28
		{method: http.MethodDelete, path: "/api/agents/x1/services/x1/connection", body: ``},                                                                                            // B69.28
		{method: http.MethodPost, path: "/api/agents/x1/card/freeze", body: `{}`},                                                                                                       // B28.360
		{method: http.MethodPost, path: "/api/agents/x1/card/unfreeze", body: `{}`},                                                                                                     // B28.360
		{method: http.MethodPost, path: "/api/agents/x1/card/replace", body: `{}`},                                                                                                      // B28.47
		{method: http.MethodPost, path: "/api/agents/x1/card/cancel", body: `{}`},                                                                                                       // B28.47
		{method: http.MethodPost, path: "/api/agents/x1/prompt-schedules", body: `{"prompt":"p","provider":"openai","model":"m","every":"once","first_run_at":"2099-01-01T00:00:00Z"}`}, // B28.377
		{method: http.MethodPost, path: "/api/agents/prompt-schedules/x1/stop", body: `{}`},                                                                                             // B28.377
		{method: http.MethodPut, path: "/api/agents/x1/rules", body: `{"daily_limit_ulxc":1}`},
		{method: http.MethodPost, path: "/api/agents/x1/pay", body: `{"to_agent_id":"agt_2","amount_ulxc":1}`},
		{method: http.MethodPost, path: "/api/agents/approvals/x1/approve", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/approvals/x1/deny", body: `{}`},
		{method: http.MethodPost, path: "/api/marketplace/listings", body: `{"kind":"prompt","title":"t","artifact":{"template":"x"}}`},
		{method: http.MethodPost, path: "/api/marketplace/listings/x1/use", body: `{"input":"x"}`},
		{method: http.MethodPost, path: "/api/billing/subscription/cancel", body: `{}`},
		{method: http.MethodPost, path: "/api/billing/subscription/resume", body: `{}`},
		{method: http.MethodPost, path: "/api/billing/subscription/plan", body: `{"plan":"pro"}`},
		{method: http.MethodPost, path: "/api/billing/subscription/byok", body: `{}`},
		{method: http.MethodDelete, path: "/api/billing/subscription/byok", body: `{}`},
		{method: http.MethodPost, path: "/api/documents", body: `x`},
		{method: http.MethodPost, path: "/api/members", body: `{"email":"a@example.com","role":"member"}`},
		{method: http.MethodPost, path: "/api/agents/pause-all", body: `{"reason":"r"}`},
		{method: http.MethodPost, path: "/api/agents/resume-all", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/x1/pause", body: `{"reason":"r"}`},
		{method: http.MethodPost, path: "/api/agents/x1/resume", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/x1/resume-challenge", body: `{}`},                 // B41.8
		{method: http.MethodPost, path: "/api/agents/x1/rules-challenge", body: `{}`},                  // B55.14
		{method: http.MethodPost, path: "/api/agents/x1/end-date-challenge", body: `{"ends_at":null}`}, // B28.35
		{method: http.MethodPost, path: "/api/agents/resume-all/challenge", body: `{}`},
		{method: http.MethodPut, path: "/api/workspace/account/money-kind", body: `{"money_kind":"hybrid","assertion":{"credential_id":"k"}}`}, // B59.12
		{method: http.MethodPut, path: "/api/plan", body: `{"plan":"personal_crew"}`},                                                          // B61.59
		{method: http.MethodPost, path: "/api/workspace/account/money-kind/challenge", body: `{"money_kind":"hybrid"}`},
		{method: http.MethodPost, path: "/api/agents/x1/schedules", body: `{"to_agent_id":"agt_2","amount_ulxc":1,"every":"day"}`},
		{method: http.MethodPost, path: "/api/agents/schedules/x1/stop", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/schedules/x1/edit", body: `{}`},             // B28.77
		{method: http.MethodPost, path: "/api/agents/schedules/x1/pause", body: `{}`},            // B28.77
		{method: http.MethodPost, path: "/api/agents/schedules/x1/resume", body: `{}`},           // B28.77
		{method: http.MethodPost, path: "/api/agents/x1/schedule-challenge", body: `{}`},         // B28.480
		{method: http.MethodPost, path: "/api/agents/schedules/x1/edit-challenge", body: `{}`},   // B28.480
		{method: http.MethodPost, path: "/api/agents/schedules/x1/resume-challenge", body: `{}`}, // B28.480
		{method: http.MethodPut, path: "/api/agents/x1/topup", body: `{"below_ulxc":1,"to_ulxc":2}`},
		// B20.12 — the operator's review queue. This fixture's session is an operator (see sameOriginAppRecording).
		{method: http.MethodPost, path: "/api/admin/marketplace/listings/x1/approve", body: `{}`},
		{method: http.MethodPost, path: "/api/admin/marketplace/listings/x1/takedown", body: `{"reason":"r"}`},
		{method: http.MethodPost, path: "/api/admin/marketplace/parked-uses/x1/retry"},
		// B32.63 — the Tax page's three writes.
		{method: http.MethodPost, path: "/api/admin/tax/rates/import", body: `{"csv":"x"}`},
		{method: http.MethodPost, path: "/api/admin/tax/registrations", body: `{"jurisdiction":"GB"}`},
		{method: http.MethodPost, path: "/api/verification/contact", body: `{"email":"o@example.com"}`},
		{method: http.MethodPost, path: "/api/verification/identity", body: `{"name":"a"}`},
		{method: http.MethodPost, path: "/api/verification/company", body: `{"name":"a"}`},
		{method: http.MethodPost, path: "/api/terms/x1/accept", body: `{"version":1}`},
		{method: http.MethodPost, path: "/api/kya/verify", body: `{"credential":"a.b.c"}`},
		// B30.97 — invoices and their pay page. The card button is public (no session) and still same-Origin: it is a write.
		{method: http.MethodPost, path: "/api/money/accounts", body: `{"currency":"GBP","agent_id":"x1"}`},
		{method: http.MethodPost, path: "/api/money/accounts/x1/funding", body: `{"direction":"to_agent","amount_minor":1000}`}, // B61.84
		{method: http.MethodPost, path: "/api/money/sandbox-agent", body: `{"currency":"EUR","amount_minor":2500}`},             // B28.75
		{method: http.MethodPost, path: "/api/money/invoices", body: `{"account_id":"x1","customer_name":"a","lines":[{"description":"d","quantity":1,"unit_amount_minor":1}],"due_date":"2026-12-31"}`},
		{method: http.MethodPost, path: "/api/money/invoices/x1/send", body: `{}`},
		{method: http.MethodPost, path: "/api/money/invoices/x1/void", body: `{}`},
		{method: http.MethodPost, path: "/api/money/pay/abcdefghijklmnopqrstuvwx/agent", body: `{"agent_id":"x1"}`},
		{method: http.MethodPost, path: "/api/public/pay/abcdefghijklmnopqrstuvwx/card", body: `{}`},
		// B30.96 — the Pay screen: payees, payments out, mandates and bulk payouts.
		{method: http.MethodPost, path: "/api/money/payees", body: `{"name":"a","country":"GB","sort_code":"040004","account_number":"12345678"}`},
		{method: http.MethodPost, path: "/api/money/payees/x1/challenge", body: `{}`},
		{method: http.MethodPost, path: "/api/money/payees/x1/confirm", body: `{"assertion":{"credential_id":"c","client_data_json":"a","authenticator_data":"b","signature":"s"}}`},
		{method: http.MethodPost, path: "/api/money/payees/x1/called/challenge", body: `{}`},                                                            // B41.11
		{method: http.MethodPut, path: "/api/money/budgets", body: `{"category":"ai_software","period":"month","amount_minor":10000,"currency":"GBP"}`}, // B41.39
		{method: http.MethodDelete, path: "/api/money/budgets/x1"},
		{method: http.MethodPost, path: "/api/money/alerts/channels", body: `{"kind":"push"}`}, // B28.66
		{method: http.MethodDelete, path: "/api/money/alerts/channels/x1"},
		{method: http.MethodPost, path: "/api/public/signin/wait", body: `{"request_id":"sir_abcdefghijklmnopqrstuv","wait":"siw_abcdefghijklmnopqrstuv"}`}, // B68.89
		{method: http.MethodPost, path: "/api/signin-sites", body: `{"name":"n","logo_url":"","redirect_uris":["https://app.test/cb"]}`},
		{method: http.MethodDelete, path: "/api/signin-sites/x1"},
		{method: http.MethodPost, path: "/api/money/event-webhooks", body: `{"url":"https://example.com/hook"}`}, // B28.74
		{method: http.MethodPost, path: "/api/money/event-webhooks/x1/rotate"},
		{method: http.MethodDelete, path: "/api/money/event-webhooks/x1"},
		{method: http.MethodPut, path: "/api/money/low-balance", body: `{"agent_id":"a1","currency":"GBP","threshold_minor":2000}`}, // B28.61
		{method: http.MethodDelete, path: "/api/money/low-balance/x1"},
		{method: http.MethodPut, path: "/api/money/allowances", body: `{"agent_id":"a1","currency":"GBP","amount_minor":2000,"day_of_month":1}`}, // B28.33
		{method: http.MethodDelete, path: "/api/money/allowances/x1"},
		{method: http.MethodPost, path: "/api/money/task-budgets", body: `{"agent_id":"a1","task":"t","currency":"GBP","amount_minor":2000,"expires_at":"2026-12-01T00:00:00Z"}`}, // B28.34
		{method: http.MethodPost, path: "/api/money/task-budgets/x1/end"},
		{method: http.MethodPost, path: "/api/agents/x1/scan-watches", body: `{"series":["eia.stocks.cushing-crude"],"rule":"range"}`},                                   // B52.28
		{method: http.MethodDelete, path: "/api/scan/watches/x1"},                                                                                                        // B52.28                                                                                      // B41.39
		{method: http.MethodPut, path: "/api/money/spending/merchants", body: `{"merchant":"m","category":"eating_out"}`},                                                // B53.8
		{method: http.MethodPut, path: "/api/money/notices/settings", body: `{"timezone":"UTC","quiet_from":"","quiet_until":"","off":[]}`},                              // B53.8
		{method: http.MethodPut, path: "/api/money/plan/income", body: `{"payday":28,"amount_minor":250000,"currency":"GBP","payer":""}`},                                // B53.16
		{method: http.MethodPost, path: "/api/money/physical-cards", body: `{"name_on_card":"A","address":{"line1":"1","city":"L","postcode":"N1 9GU","country":"GB"}}`}, // B53.12
		{method: http.MethodPost, path: "/api/money/physical-cards/x1/activate", body: `{"last4":"4242"}`},                                                               // B53.12
		{method: http.MethodPost, path: "/api/money/physical-cards/x1/replace", body: `{"reason":"lost"}`},                                                               // B53.12
		{method: http.MethodPost, path: "/api/money/card-disputes", body: `{"payment_id":"x1","reason":"a"}`},                                                            // B59.25
		{method: http.MethodPost, path: "/api/money/cards", body: `{"agent_id":"a1","purpose":"p","currency":"GBP","cards":[{"merchant":"m","cap_minor":100}]}`},         // B28.49
		{method: http.MethodPost, path: "/api/money/cards/x1/approve", body: `{}`},                                                                                       // B28.49
		{method: http.MethodPost, path: "/api/money/payees/x1/called", body: `{"assertion":{"credential_id":"c","client_data_json":"a","authenticator_data":"b","signature":"s"}}`},
		{method: http.MethodPost, path: "/api/money/payees/x1/details/challenge", body: `{"sort_code":"400000","account_number":"12345678"}`}, // B41.12
		{method: http.MethodPost, path: "/api/money/payees/x1/details", body: `{"sort_code":"400000","account_number":"12345678","assertion":{"credential_id":"c","client_data_json":"a","authenticator_data":"b","signature":"s"}}`},
		{method: http.MethodPost, path: "/api/money/payment-requests/x1/approval", body: `{"positions":[1]}`},
		{method: http.MethodPost, path: "/api/money/payment-requests", body: `{"voice":true,"items":[{"payee_id":"p1","currency":"GBP","amount_minor":1}]}`},
		{method: http.MethodPost, path: "/api/chat/voice/speech", body: `{"input":"hi"}`},
		{method: http.MethodPost, path: "/api/chat/voice/transcriptions", body: `{}`},
		{method: http.MethodPost, path: "/api/money/payment-requests/x1/cancel", body: `{}`},
		{method: http.MethodPost, path: "/api/money/payment-requests/x1/approve", body: `{"statement":"{}","assertion":{"credential_id":"c","client_data_json":"a","authenticator_data":"b","signature":"s"}}`},
		{method: http.MethodPost, path: "/api/money/devices/challenge", body: `{}`},
		{method: http.MethodPost, path: "/api/money/devices", body: `{"platform":"ios","name":"n","public_key":"p","challenge":"c","signature":"s","attestation":"a"}`},
		{method: http.MethodPost, path: "/api/money/devices/x1/revoke", body: `{}`},
		{method: http.MethodPost, path: "/api/money/permission-mandates/x1/revoke", body: `{}`}, // B41.15
		// B41.14
		{method: http.MethodPut, path: "/api/money/assistant-limits", body: `{"client":"chat","currency":"GBP","per_day_minor":100}`},
		{method: http.MethodPost, path: "/api/money/devices/x1/push-token", body: `{"push_token":"t"}`},
		{method: http.MethodPost, path: "/api/money/lockdown", body: `{"device_ids":["x1"],"reason":"lost phone"}`}, // B28.68
		{method: http.MethodPost, path: "/api/money/lockdown/lift", body: `{}`},
		{method: http.MethodPost, path: "/api/money/payments", body: `{"account_id":"x1","payee_id":"x1","amount_minor":100,"currency":"GBP","reference":"r","idempotency_key":"k"}`},
		{method: http.MethodPost, path: "/api/money/payments/challenge", body: `{"account_id":"x1","payee_id":"x1","amount_minor":100,"currency":"GBP","reference":"r","idempotency_key":"k"}`}, // B54.35
		{method: http.MethodPost, path: "/api/money/instant-transfers/quote", body: `{"send_minor":100,"send_currency":"USD","receive_currency":"EUR","to":"talyvor_account"}`},                 // B59.19
		{method: http.MethodPost, path: "/api/agents/x1/instant-transfers", body: `{"quote_id":"itq_1","to_account_id":"macc_1"}`},                                                              // B59.19
		{method: http.MethodPost, path: "/api/agents/x1/crypto-sends/quote", body: `{"to":"0x1","network":"base","token":"USDC","amount_minor":100}`},                                           // B48.36
		{method: http.MethodPost, path: "/api/agents/x1/crypto-sends", body: `{"to":"0x1","network":"base","token":"USDC","amount_minor":100}`},                                                 // B48.36
		{method: http.MethodPost, path: "/api/agents/x1/crypto-sends/s1/approve", body: `{"test_amount_minor":1}`},                                                                              // B48.36
		{method: http.MethodPost, path: "/api/agents/x1/crypto-sends/s1/decline", body: `{}`},                                                                                                   // B48.36
		{method: http.MethodPost, path: "/api/agents/x1/crypto-sends/challenge", body: `{"to":"0x1","network":"base","token":"USDC","amount_minor":100}`},                                       // B48.50
		{method: http.MethodPost, path: "/api/agents/x1/crypto-sends/s1/approve/challenge", body: `{}`},                                                                                         // B48.50
		{method: http.MethodPost, path: "/api/agents/x1/crypto-batches", body: `{"network":"base","token":"USDC","lines":[{"to":"0x1","amount_minor":100}]}`},                                   // B48.57
		{method: http.MethodPost, path: "/api/crypto-addresses", body: `{"name":"Treasury","address":"0x1"}`},                                                                                   // B48.50
		{method: http.MethodDelete, path: "/api/crypto-addresses/x1"},                                                                                                                           // B48.50
		{method: http.MethodPost, path: "/api/agents/x1/wallet-moves/quote", body: `{"route":"card","amount_minor":100,"currency":"GBP"}`},                                                      // B48.47
		{method: http.MethodPost, path: "/api/agents/x1/wallet-moves/s1/challenge", body: `{}`},                                                                                                 // B48.47
		{method: http.MethodPost, path: "/api/agents/x1/wallet-moves/s1/confirm", body: `{}`},                                                                                                   // B48.47
		{method: http.MethodPost, path: "/api/agents/x1/crypto-requests", body: `{"token":"USDC","network":"base","amount_minor":1}`},                                                           // B48.47
		{method: http.MethodPost, path: "/api/agents/x1/crypto-requests/x1/overpayment", body: `{"decision":"keep"}`},                                                                           // B48.26
		{method: http.MethodPost, path: "/api/agents/x1/spend-permission/prepare", body: `{"tokens":[],"expires":"2027-01-01T00:00:00Z"}`},                                                      // B48.48
		{method: http.MethodPut, path: "/api/agents/x1/spend-permission", body: `{"canonical":"{}","assertion":{}}`},                                                                            // B48.48
		{method: http.MethodPost, path: "/api/money/accounts/x1/top-up", body: `{"amount_minor":100}`},                                                                                          // B59.52
		{method: http.MethodPost, path: "/api/money/accounts/x1/withdraw/challenge", body: `{"payee_id":"x1","amount_minor":100}`},                                                              // B59.52
		{method: http.MethodPost, path: "/api/money/accounts/x1/withdraw", body: `{"payee_id":"x1","amount_minor":100}`},                                                                        // B59.52
		{method: http.MethodPost, path: "/api/money/convert/quote", body: `{"sell_currency":"GBP","buy_currency":"USDC","sell_minor":100}`},                                                     // B59.52
		{method: http.MethodPost, path: "/api/money/convert/challenge", body: `{"quote_id":"x1"}`},                                                                                              // B59.52
		{method: http.MethodPost, path: "/api/money/convert", body: `{"quote_id":"x1"}`},                                                                                                        // B59.52
		// B61.33 — Pay, to a person.
		{method: http.MethodPost, path: "/api/money/people/find", body: `{"to":"grace.h"}`},
		{method: http.MethodPost, path: "/api/money/people/pay", body: `{"to":"grace.h","amount_minor":100,"currency":"GBP","idempotency_key":"k"}`},
		{method: http.MethodPost, path: "/api/money/people/pay/challenge", body: `{"to":"grace.h","amount_minor":100,"currency":"GBP","idempotency_key":"k"}`},
		{method: http.MethodPost, path: "/api/money/mandates", body: `{"grant":{"account_id":"x1","payee_business_id":"b","payee_id":"x1","payee_name":"n","max_per_pull_minor":1,"max_per_month_minor":1,"expires_at":"2099-01-01T00:00:00Z"}}`},
		{method: http.MethodPost, path: "/api/money/mandates/challenge", body: `{"mandate_id":"x1"}`},                  // B55.56
		{method: http.MethodPost, path: "/api/money/mandates/x1/approve", body: `{"assertion":{"credential_id":"c"}}`}, // B55.56
		{method: http.MethodPost, path: "/api/money/mandates/x1/decline", body: `{}`},                                  // B55.56
		{method: http.MethodPost, path: "/api/money/mandates/x1/revoke", body: `{}`},
		{method: http.MethodPost, path: "/api/money/payouts", body: `{}`},
		{method: http.MethodPost, path: "/api/money/bills", body: `{}`},
		{method: http.MethodPost, path: "/api/money/bills/pay", body: `{"bill_ids":["bill_1"]}`},
		{method: http.MethodPost, path: "/api/money/payouts/x1/approve", body: `{}`},
		{method: http.MethodPost, path: "/api/money/payouts/x1/approve/challenge", body: `{}`}, // B58.6
		{method: http.MethodPost, path: "/api/admin/platform-reports", body: `{"year":2026}`},
		{method: http.MethodDelete, path: "/api/agents/x1/topup", body: `{}`},
		{method: http.MethodPost, path: "/api/marketplace/listings/x1/reports", body: `{"reason":"other"}`},
		{method: http.MethodPost, path: "/api/agents/x1/claim", body: `{}`},
		{method: http.MethodPatch, path: "/api/agents/x1", body: `{"name":"Renamed"}`},
		{method: http.MethodPost, path: "/api/agents/x1/archive", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/x1/rules/simulate", body: `{"amount_ulxc":1}`},
		{method: http.MethodPost, path: "/api/agents/x1/rules/rollback", body: `{"version":1}`},
		{method: http.MethodPost, path: "/api/agents/x1/limit-requests/x1/challenge", body: `{}`}, // B28.44
		{method: http.MethodPost, path: "/api/agents/x1/limit-requests/x1/approve", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/x1/limit-requests/x1/decline", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/x1/rules/boosts", body: `{"rule":"daily_limit_ulxc","value":2,"until":"2026-10-06T18:00:00Z"}`},
		{method: http.MethodDelete, path: "/api/agents/x1/rules/boosts/x1"},
		{method: http.MethodPost, path: "/api/chat/tools/call", body: `{"name":"wallet_agents_spend","arguments":{}}`},
		{method: http.MethodPost, path: "/api/chat/prompts", body: `{"name":"french","content":"Answer in French."}`},
		{method: http.MethodPost, path: "/api/chat/connectors/tools", body: `{"url":"https://mcp.example.com/mcp"}`},
		{method: http.MethodPost, path: "/api/chat/connectors/call", body: `{"url":"https://mcp.example.com/mcp","name":"t","arguments":{}}`},
		{method: http.MethodPut, path: "/api/chat/history-sync", body: `{"base_version":0,"salt":"s","iv":"i","ciphertext":"c"}`},
		{method: http.MethodDelete, path: "/api/chat/history-sync"},
		{method: http.MethodPost, path: "/api/chat/shares", body: `{"conversation_id":"c1","title":"t","messages":[{"role":"user","content":"q"}]}`}, // B28.127
		{method: http.MethodDelete, path: "/api/chat/shares/x1"},                                                                                     // B28.127
		{method: http.MethodPost, path: "/api/chat/devices/challenge", body: `{"signature_key":"c2s"}`},                                              // B68.71
		{method: http.MethodPost, path: "/api/chat/devices", body: `{"name":"n","signature_key":"c2s","credential":"Y3I","challenge":"c"}`},          // B68.71
		{method: http.MethodPost, path: "/api/chat/devices/x1/revoke"},                                                                               // B68.71
		{method: http.MethodPost, path: "/api/chat/devices/x1/key-packages", body: `{"key_packages":["a3A"]}`},                                       // B68.71
		{method: http.MethodPost, path: "/api/chat/devices/x1/session/challenge"},                                                                    // B50.75
		{method: http.MethodPost, path: "/api/chat/devices/x1/session", body: `{"challenge":"c","signature":"c2ln"}`},                                // B50.75
		{method: http.MethodPost, path: "/api/chat/people/x1/key-packages/claim"},                                                                    // B68.71
		{method: http.MethodPost, path: "/api/chat/groups", body: `{"device_id":"d1","group_id":"Z3I"}`},                                             // B68.71
		{method: http.MethodPost, path: "/api/chat/groups/x1/messages", body: `{"device_id":"d1","message":"bQ"}`},                                   // B68.71
		{method: http.MethodPost, path: "/api/chat/web-pairings", body: `{"ciphersuite":1,"signature_key":"c2s","credential":"Y3I"}`},                // B68.56
		{method: http.MethodPost, path: "/api/chat/web-pairings/x1/approve", body: `{"device_id":"d1","signature":"c2ln"}`},                          // B68.56
		{method: http.MethodPost, path: "/api/signin/requests/x1/approve", body: `{"device_id":"d1","signature":"c2ln"}`},                            // B68.98
		{method: http.MethodPost, path: "/api/signin/requests/x1/refuse"},                                                                            // B68.98
		{method: http.MethodPost, path: "/api/agent-connects/read", body: `{"code":"c"}`},                                                            // B68.107
		{method: http.MethodPost, path: "/api/agent-connects", body: `{"code":"c","assertion":{"signature":"c2ln"}}`},                                // B68.107
		{method: http.MethodPost, path: "/api/marketplace/shares", body: `{"listing_id":"lst_1"}`},                                                   // B68.108
		{method: http.MethodPost, path: "/api/marketplace/shares/mls_0123456789abcdef0123456789abcdef/use", body: `{"input":"hi"}`},                  // B68.108
		{method: http.MethodPut, path: "/api/chat/backup", body: "sealed"},                                                                           // B68.73
		{method: http.MethodDelete, path: "/api/chat/backup"},                                                                                        // B68.73
		{method: http.MethodPost, path: "/api/chat/media", body: `sealed`},                                                                           // B68.75
		{method: http.MethodPut, path: "/api/chat/me", body: `{"handle":"bea"}`},                                                                     // B68.75
		{method: http.MethodPost, path: "/api/chat/people/find", body: `{"handle":"bea"}`},                                                           // B68.75
		{method: http.MethodPost, path: "/api/chat/contacts", body: `{"person":"cp_1"}`},                                                             // B68.75
		{method: http.MethodPost, path: "/api/chat/contacts/x1/accept"},                                                                              // B68.75
		{method: http.MethodPost, path: "/api/chat/contacts/x1/decline"},                                                                             // B68.75
		{method: http.MethodPost, path: "/api/chat/blocks", body: `{"person":"cp_1"}`},                                                               // B68.75
		{method: http.MethodPost, path: "/api/chat/calls", body: `{"device_id":"d1","group_id":"Z3I"}`},                                              // B68.82
		{method: http.MethodPost, path: "/api/chat/calls/x1/join", body: `{"device_id":"d1"}`},                                                       // B68.82
		{method: http.MethodPost, path: "/api/chat/calls/x1/end", body: `{"device_id":"d1"}`},                                                        // B68.82
		{method: http.MethodPut, path: "/api/chat/devices/x1/voip", body: `{"token":"t"}`},                                                           // B68.82
		{method: http.MethodPut, path: "/api/chat/devices/x1/push", body: `{"platform":"ios","token":"t","off":false}`},                              // B68.82
		{method: http.MethodPut, path: "/api/chat/devices/x1/muted", body: `{"groups":[]}`},                                                          // B68.82
		{method: http.MethodPost, path: "/api/chat/groups/x1/roles", body: `{"device_id":"d1","person":"cp_1","role":"admin"}`},                      // B68.84
		{method: http.MethodPut, path: "/api/chat/groups/x1/profile", body: `{"device_id":"d1","name":"bg"}`},                                        // B68.84
		{method: http.MethodPost, path: "/api/chat/groups/x1/agents", body: `{"device_id":"d1","agent_id":"a1"}`},                                    // B68.84
		{method: http.MethodPut, path: "/api/chat/groups/x1/agents/x1", body: `{"device_id":"d1","who_may_ask":"everyone"}`},                         // B68.103
		{method: http.MethodPost, path: "/api/chat/groups/x1/invites", body: `{"device_id":"d1","days":7,"uses":1}`},                                 // B68.84
		{method: http.MethodDelete, path: "/api/chat/groups/x1/invites/x1"},                                                                          // B68.84
		{method: http.MethodPost, path: "/api/chat/groups/x1/join-requests/x1/decline", body: `{"device_id":"d1"}`},                                  // B68.84
		{method: http.MethodPost, path: "/api/chat/invites/open", body: `{"token":"t"}`},                                                             // B68.84
		{method: http.MethodPost, path: "/api/chat/invites/join", body: `{"token":"t"}`},                                                             // B68.84
		{method: http.MethodDelete, path: "/api/chat/blocks/x1"},                                                                                     // B68.75
		{method: http.MethodPost, path: "/api/chat/groups/x1/gifts/challenge", body: `{"total_minor":4,"currency":"EUR","shares":2}`},                // B68.101
		{method: http.MethodPost, path: "/api/chat/groups/x1/gifts", body: `{"total_minor":4,"currency":"EUR","shares":2}`},                          // B68.101
		{method: http.MethodPost, path: "/api/chat/gifts/x1/claim"},                                                                                  // B68.101
		// B22.10 — money between owners.
		{method: http.MethodPut, path: "/api/agents/x1/handle", body: `{"handle":"acme"}`},
		{method: http.MethodPost, path: "/api/agents/x1/send", body: `{"to":"@bea","amount_ulxc":1,"memo":""}`},
		{method: http.MethodPost, path: "/api/agents/x1/requests", body: `{"from":"@bea","amount_ulxc":1,"memo":""}`},
		{method: http.MethodPost, path: "/api/wallets/requests/x1/accept", body: `{}`},
		{method: http.MethodPost, path: "/api/wallets/requests/x1/decline", body: `{}`},
		{method: http.MethodPost, path: "/api/wallets/transfers/x1/refund", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/x1/loans", body: `{"to":"@co","principal_ulxc":1,"interest_bps":0,"instalments":1,"every":"day","late_fee_ulxc":0,"memo":""}`},
		{method: http.MethodPost, path: "/api/wallets/loans/x1/accept", body: `{}`},
		{method: http.MethodPost, path: "/api/wallets/loans/x1/decline", body: `{}`},
		{method: http.MethodPost, path: "/api/wallets/loans/x1/withdraw", body: `{}`},
		// B22.12 — escrow, pots, simulated orders and cash-out.
		{method: http.MethodPost, path: "/api/agents/x1/escrows", body: `{"to":"@bea","amount_ulxc":1,"release_at":"2030-01-01T00:00:00Z","memo":""}`},
		{method: http.MethodPost, path: "/api/wallets/escrows/x1/confirm", body: `{}`},
		{method: http.MethodPost, path: "/api/wallets/escrows/x1/dispute", body: `{"reason":"late"}`},
		{method: http.MethodPost, path: "/api/agents/x1/pots", body: `{"name":"a","kind":"goal","target_ulxc":0,"locked_until":null}`},
		{method: http.MethodPost, path: "/api/agents/x1/pots/x1/in", body: `{"amount_ulxc":1}`},
		{method: http.MethodPost, path: "/api/agents/x1/pots/x1/out", body: `{"amount_ulxc":1}`},
		{method: http.MethodPut, path: "/api/agents/x1/pots/x1/lock", body: `{"locked_until":null}`},
		{method: http.MethodPost, path: "/api/agents/x1/portfolios", body: `{"name":"a","cash_uusd":1}`},
		{method: http.MethodPost, path: "/api/agents/x1/portfolios/x1/orders", body: `{"instrument":"EUR","side":"buy","type":"market","quantity_micros":1}`},
		{method: http.MethodPost, path: "/api/agents/x1/portfolios/x1/orders/x1/cancel", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/x1/cash-outs", body: `{"amount_ulxc":1,"destination":"test"}`},
		{method: http.MethodPost, path: "/api/agents/x1/cash-out-challenge", body: `{"amount_ulxc":1,"destination":"test"}`}, // B28.67
		// B19.24 — issuing an agent its test-mode card.
		{method: http.MethodPost, path: "/api/agents/x1/card", body: `{"first_name":"a","last_name":"b","line1":"c","city":"d","postal_code":"e"}`},
		{method: http.MethodPost, path: "/api/marketplace/payouts/connect", body: `{"country":"GB"}`},
		{method: http.MethodPost, path: "/api/marketplace/payouts/credits", body: `{}`},
		// B32.59 — a licence's cancel and its renewal.
		{method: http.MethodPost, path: "/api/marketplace/licences/x1/cancel", body: `{}`},
		{method: http.MethodPost, path: "/api/marketplace/listings/x1/licences", body: `{"offer_id":"x1"}`},
		// B32.58 — accepting a listing's remix licence.
		{method: http.MethodPost, path: "/api/marketplace/listings/x1/remix", body: `{"version":0}`},
		{method: http.MethodPost, path: "/api/marketplace/listings/x1/versions", body: `{"artifact":{"template":"x"},"changelog":"x"}`}, // B28.162
		// B32.60 — saving the seller's tax details.
		{method: http.MethodPut, path: "/api/marketplace/seller-tax", body: `{"seller_type":"individual"}`},
		// B41.85 — a seller's relabel, the workspace's content filter, and a block and its undo.
		{method: http.MethodPut, path: "/api/marketplace/listings/x1/content-labels", body: `{"age_rating":"all"}`},
		{method: http.MethodPut, path: "/api/marketplace/content-filter", body: `{"max_age_rating":"all"}`},
		{method: http.MethodPut, path: "/api/marketplace/blocked-listings/x1"},
		{method: http.MethodDelete, path: "/api/marketplace/blocked-listings/x1"},
		// B32.53 — opening a room and joining one.
		{method: http.MethodPost, path: "/api/rooms", body: `{"title":"t","visibility":"public"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/join", body: `{"terms_version":1}`},
		// B32.54 — the room screen: a message, a contribution, its fork, a vote, a decision and a run.
		{method: http.MethodPost, path: "/api/rooms/x1/messages", body: `{"body":"hello"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/contributions", body: `{"kind":"prompt","title":"t","artifact":{"template":"x"}}`},
		{method: http.MethodPatch, path: "/api/rooms/x1/contributions/x1", body: `{"status":"accepted"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/contributions/x1/fork", body: `{"title":"t"}`},
		{method: http.MethodPut, path: "/api/rooms/x1/contributions/x1/vote", body: `{"value":1}`},
		{method: http.MethodPost, path: "/api/rooms/x1/runs", body: `{"target":"x1","input":"go","pay":"room"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/ask", body: `{"question":"q","model":"m","pay":"self"}`},
		// B32.55 — room settings: members, terms, invite links, prizes and joining through a link.
		{method: http.MethodPatch, path: "/api/rooms/x1/members/x1", body: `{"may_spend":true}`},
		{method: http.MethodPut, path: "/api/rooms/x1/terms", body: `{"split_rule":"equal"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/invites", body: `{"max_uses":1,"expires_at":"2099-01-01T00:00:00Z"}`},
		{method: http.MethodDelete, path: "/api/rooms/x1/invites/x1"},
		{method: http.MethodPost, path: "/api/rooms/x1/prizes", body: `{"title":"t","amount_usd_micros":1}`},
		{method: http.MethodPost, path: "/api/rooms/x1/prizes/x1/award", body: `{"contribution_id":"x1"}`},
		{method: http.MethodPost, path: "/api/room-invites/x1/join", body: `{"terms_version":1}`},
		// B55.28 — a room's payout by its terms, and the workspace's payout details.
		{method: http.MethodPost, path: "/api/rooms/x1/payouts", body: `{"amount_minor":1,"currency":"USD"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/payouts/challenge", body: `{"amount_minor":1,"currency":"USD"}`}, // B68.70
		// B68.45 — a group's pot: the add, its challenge and the owner's return.
		{method: http.MethodPost, path: "/api/rooms/x1/pot/add", body: `{"amount_minor":1,"currency":"EUR"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/pot/add/challenge", body: `{"amount_minor":1,"currency":"EUR"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/pot/return", body: `{}`},
		{method: http.MethodPost, path: "/api/rooms/x1/pot/pay", body: `{"to":"x","amount_minor":1,"currency":"EUR"}`}, // B68.99
		{method: http.MethodPut, path: "/api/money/payout-details", body: `{"asset":"USD","holder":"x"}`},
		// B41.48 — owner hand-over, the takeover notice, its answer, the vote for a lead and forking the room.
		{method: http.MethodPost, path: "/api/rooms/x1/owner", body: `{"workspace_id":"x1"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/takeover"},
		{method: http.MethodDelete, path: "/api/rooms/x1/takeover"},
		{method: http.MethodPut, path: "/api/rooms/x1/takeover/vote", body: `{"candidate_workspace_id":"x1"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/fork"},
		// B41.41 — the owner sets shared ownership.
		{method: http.MethodPut, path: "/api/rooms/x1/shared-ownership", body: `{"enabled":true}`},
		// B41.42 — the owner publishes the rate card; a contribution claims a size.
		{method: http.MethodPut, path: "/api/rooms/x1/rate-card", body: `{"pool_points":1}`},
		{method: http.MethodPut, path: "/api/rooms/x1/contributions/x1/size", body: `{"size":"M"}`},
		// B41.44 — a contribution's reviewers are drawn, and a drawn reviewer scores it.
		{method: http.MethodPost, path: "/api/rooms/x1/contributions/x1/reviewers"},
		{method: http.MethodPut, path: "/api/rooms/x1/contributions/x1/review", body: `{"score_bps":10000}`},
		// B41.46 — the owner raises the room's Gate thresholds.
		{method: http.MethodPut, path: "/api/rooms/x1/gate-thresholds", body: `{"used_people":150}`},
		// B41.50 — a member signs the contributor agreement.
		{method: http.MethodPost, path: "/api/rooms/x1/agreement", body: `{"version":"draft-1","signed_name":"A"}`},
		// B41.47 — the owner freezes the leaderboard, a member objects, a panelist votes.
		{method: http.MethodPost, path: "/api/rooms/x1/leaderboard/freeze"},
		{method: http.MethodPost, path: "/api/rooms/x1/objections", body: `{"contribution_id":"x1","points":-1,"reason":"r"}`},
		{method: http.MethodPut, path: "/api/rooms/x1/objections/x1/vote", body: `{"uphold":true}`},
		// B41.52 — the owner posts a task, a member claims it and lets it go.
		{method: http.MethodPost, path: "/api/rooms/x1/tasks", body: `{"title":"t","description":"","size":"M"}`},
		{method: http.MethodPost, path: "/api/rooms/x1/tasks/x1/claim"},
		{method: http.MethodDelete, path: "/api/rooms/x1/tasks/x1/claim"},
		{method: http.MethodPost, path: "/api/agents/approvals/x1/challenge", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/passkeys/challenge", body: `{}`},
		// B55.3 — a key waiting from another device is let in or turned away.
		{method: http.MethodPost, path: "/api/agents/keys/enrolments/x1/challenge", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/keys/enrolments/x1/approve", body: `{"assertion":{"credential_id":"c","client_data_json":"j","authenticator_data":"a","signature":"s"}}`},
		{method: http.MethodPost, path: "/api/agents/keys/enrolments/x1/decline", body: `{}`},
		{method: http.MethodPost, path: "/api/fund-requests/x1/challenge", body: `{}`},
		{method: http.MethodPost, path: "/api/fund-requests/x1/approve", body: `{}`},
		{method: http.MethodPost, path: "/api/fund-requests/x1/decline", body: `{}`},
		// B55.54 — a new recovery code, and a key back when every key was removed.
		{method: http.MethodPost, path: "/api/agents/keys/recovery-code/challenge", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/keys/recovery-code", body: `{"assertion":{"credential_id":"c","client_data_json":"j","authenticator_data":"a","signature":"s"}}`},
		{method: http.MethodPost, path: "/api/agents/keys/recover", body: `{"code":"c","passkey":{"credential_id":"c","name":"n","public_key":"p","client_data_json":"j","authenticator_data":"a"}}`},
		{method: http.MethodPost, path: "/api/agents/keys/recover/start", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/keys/recover/cancel", body: `{}`},
		{method: http.MethodPost, path: "/api/agents/keys/recover/complete", body: `{"passkey":{"credential_id":"c","name":"n","public_key":"p","client_data_json":"j","authenticator_data":"a"}}`},
		{method: http.MethodPost, path: "/api/agents/passkeys", body: `{"credential_id":"c","name":"n","public_key":"p","client_data_json":"j","authenticator_data":"a"}`},
		{method: http.MethodDelete, path: "/api/agents/passkeys", body: `{"credential_id":"c"}`}, // B55.16
		{method: http.MethodPost, path: "/api/agents/push/subscriptions", body: `{"endpoint":"https://fcm.googleapis.com/fcm/send/x","keys":{"p256dh":"p","auth":"a"}}`},
		{method: http.MethodDelete, path: "/api/agents/push/subscriptions", body: `{"endpoint":"https://fcm.googleapis.com/fcm/send/x"}`},
		{method: http.MethodPost, path: "/api/features/tare/preview", body: `{"content":"{\"a\":1}","kind":"json"}`},
		{method: http.MethodPost, path: "/api/features/conversion/preview", body: `<p>hi</p>`},
		{method: http.MethodPost, path: "/api/keys", body: `{"name":"k","scopes":["proxy"]}`},
		{method: http.MethodDelete, path: "/api/keys/abc", body: ``},
		// ⚠ `usd_cents` AND `lxc_amount_ulxc`, NOT `amount_usd` AND `lxc`. Both rows named a field
		// their handler does not read, so both decoded to zero and answered 400 BEFORE dialling —
		// the two MONEY routes in this table were the two that never reached upstream at all. The
		// wrong names survived because no assertion here has ever looked past the status code.
		{method: http.MethodPost, path: "/api/lxc/checkout", body: `{"usd_cents":5000}`},
		{method: http.MethodPost, path: "/api/billing/subscribe", body: `{"plan":"plus"}`},
		{method: http.MethodPut, path: "/api/provider-keys/openai", body: `{"key":"sk-test-abcdefgh"}`},
		{method: http.MethodDelete, path: "/api/provider-keys/openai", body: ``},
		{method: http.MethodPut, path: "/api/approval-chat", body: `{"kind":"slack","url":"https://hooks.slack.com/services/T0/B0/x","approvals":true,"receipts":false}`},
		{method: http.MethodDelete, path: "/api/approval-chat", body: ``},
		{method: http.MethodPost, path: "/api/lens/convert", body: `{"lxc_amount_ulxc":100000}`},
		{method: http.MethodPost, path: "/api/track/issues", body: `{"title":"t"}`},
		{method: http.MethodPost, path: "/api/track/projects", body: `{"team_id":"t","name":"n","identifier":"N"}`},
		{method: http.MethodPost, path: "/api/track/boards", body: `{}`},
		{method: http.MethodDelete, path: "/api/track/boards/x1", body: ``},
		{method: http.MethodDelete, path: "/api/track/workspaces/x1", body: `{"confirm":"acme"}`},
		{method: http.MethodPost, path: "/api/track/workspaces/x1/restore", body: ``},
		{method: http.MethodPost, path: "/api/track/webhooks", body: `{"url":"https://hooks.example.com/t"}`},
		{method: http.MethodDelete, path: "/api/track/webhooks/x1", body: ``},
		{method: http.MethodPost, path: "/api/docs/webhooks", body: `{"url":"https://hooks.example.com/d"}`},
		{method: http.MethodDelete, path: "/api/docs/webhooks/x1", body: ``},
		{method: http.MethodPost, path: "/api/docs/webhooks/x1/rotate", body: ``},
		{method: http.MethodPut, path: "/api/docs/email-branding", body: `{"header_color":"#1E40AF"}`},
		{method: http.MethodPost, path: "/api/docs/spaces/s1/pages/p1/approval", body: `{"reviewers":["m-1"]}`},
		{method: http.MethodPut, path: "/api/docs/spaces/s1/pages/p1/pin", body: ``},
		{method: http.MethodDelete, path: "/api/docs/spaces/s1/pages/p1/pin", body: ``},
		{method: http.MethodPost, path: "/api/track/teams/x1/cycles", body: `{"name":"c","start_date":"2026-10-01T00:00:00Z","end_date":"2026-10-15T00:00:00Z"}`},
		{method: http.MethodPatch, path: "/api/track/issues/i1", body: `{"status":"todo"}`},
		{method: http.MethodPost, path: "/api/track/issues/i1/comments", body: `{"body":"c"}`},
		{method: http.MethodPost, path: "/api/docs/spaces", body: `{"name":"s"}`},
		{method: http.MethodPost, path: "/api/docs/spaces/s1/pages", body: `{"title":"p"}`},
		{method: http.MethodPatch, path: "/api/docs/spaces/s1/pages/p1", body: `{"title":"p2"}`},
		{method: http.MethodPost, path: "/api/docs/spaces/s1/pages/p1/share", body: `{}`},
		{method: http.MethodPost, path: "/api/docs/teams", body: `{"name":"t"}`},
		{method: http.MethodPut, path: "/api/docs/teams/x1/members/x1", body: ``},
		{method: http.MethodDelete, path: "/api/docs/teams/x1/members/x1", body: ``},
		{method: http.MethodPost, path: "/api/docs/spaces/s1/pages/p1/permissions", body: `{"subject_type":"team","subject_id":"t1","access":"edit"}`},
		// The first AI control. It writes nothing in Docs, but it SPENDS: every ask is a metered
		// Lens completion billed to the caller's workspace, so a cross-origin one is a stranger
		// spending someone else's balance. That is the reason it is a write path here.
		{method: http.MethodPost, path: "/api/docs/ai/ask", body: `{"question":"q"}`},
		// Summarise — a write path here for the same reason ask is: it writes nothing in Docs and
		// it SPENDS, and this one's charge lands on a named document.
		//
		// ⚠ THE BODY CANNOT BE `{}`, AND THAT IS THE TRAP THIS TABLE ALREADY FELL INTO ONCE. The
		// two money rows above named fields their handlers do not read, decoded to zero and
		// answered 400 BEFORE dialling — so they were swept for a refusal they would have produced
		// with the Origin rule deleted. This route refuses an empty or whitespace-only `text` for
		// its own measured reason (docs_ai.go: upstream bills for it), so an empty body here would
		// reproduce that defect exactly: the same-origin half asserts the row's own write ARRIVES
		// upstream, and it cannot arrive if this handler refuses it first.
		{method: http.MethodPost, path: "/api/docs/pages/p1/summarize", body: `{"text":"real page text"}`},
		{method: http.MethodPost, path: "/api/docs/pages/p1/rewrite", body: `{"action":"shorter","text":"selected text"}`},
		{method: http.MethodPost, path: "/api/docs/pages/p1/write", body: `{"prompt":"a checklist","context":"page text"}`},

		// Same reasoning one route over, and with one more field: translate refuses a blank
		// LANGUAGE as well as blank text, for its own measured reason (docs_ai.go: upstream turns
		// a blank language into English and bills for it). A body missing either would be refused
		// here before the Origin rule was ever consulted, and the same-origin half asserts the
		// row's write ARRIVES upstream — so this row carries both fields.
		{method: http.MethodPost, path: "/api/docs/pages/p1/translate", body: `{"text":"real page text","language":"French"}`},

		// SUGGEST-TITLE — swept for the same reason as the three AI rows above: it writes nothing
		// in Docs and it SPENDS, on a named document.
		//
		// ⚠ ITS BODY FIELD IS `text` HERE AND `content` ON THE WIRE, and this row must carry the
		// name THIS route reads or it would be refused before the Origin rule was consulted —
		// the same trap the summarise row above records. docs_suggesttitle_test.go is what pins
		// the rename; this row only has to survive it.
		{method: http.MethodPost, path: "/api/docs/pages/p1/suggest-title", body: `{"text":"real page text"}`},

		// CHANGELOG GENERATION — and it is a write path here in the LITERAL sense the four AI rows
		// above are not. Ask, summarise and translate write nothing in Docs and are swept because
		// they SPEND; this one spends nothing (measured: it reaches Lens never, it groups Track
		// issues by label) and instead INSERTs a durable changelog_entries row that a later
		// `…/publish` puts into the workspace's public RSS feed. A cross-origin generate is a
		// stranger writing a release note into someone else's product.
		//
		// ⚠ THE BODY CARRIES A REAL ISSUE ID FOR THE REASON THE TWO ROWS ABOVE CARRY REAL FIELDS,
		// AND THIS TABLE HAS NOW FALLEN INTO THAT TRAP THREE TIMES. My first run of this sweep
		// reported the route as "answered 400" — my OWN empty-issue-list refusal, produced before
		// the Origin rule was ever consulted, exactly the shape the two money rows above recorded.
		// A row swept for a refusal its own handler produces is swept for nothing: it would stay
		// green with the Origin rule deleted. The same-origin half asserts this row's write
		// ARRIVES upstream, and it cannot arrive if this handler refuses it first.
		{method: http.MethodPost, path: "/api/docs/spaces/s1/pages/p1/changelog/generate", body: `{"version":"v1.0.0","issue_ids":["iss-a"]}`},

		// FIND DUPLICATES — swept for the reason ask/summarise/translate are: it writes nothing in
		// Track and it SPENDS. Measured (tab-9f27, talyvor-track's own handler over real Postgres
		// and a recording fake Lens): each press is one `claude-haiku-4-6` completion carrying
		// `X-Talyvor-Feature: <the issue's identifier>`, so the charge lands on that issue's
		// `ai_cost_usd`. A cross-origin press is a stranger spending someone else's balance.
		//
		// ⚠ THE EMPTY BODY IS CORRECT HERE AND IS THE ONE CASE WHERE THE TRAP RECORDED ABOVE DOES
		// NOT APPLY — checked rather than assumed. The three rows above carry real fields because
		// their handlers refuse an empty body BEFORE the Origin rule is consulted, which would
		// sweep them for a refusal they produce themselves. This handler decodes no body at all
		// (upstream's FindDuplicates decodes none either — measured), so there is no self-produced
		// refusal to hide behind: with the Origin rule deleted this row's POST ARRIVES upstream,
		// which is what the same-origin half asserts.
		{method: http.MethodPost, path: "/api/track/issues/i1/find-duplicates", body: ``},

		// TRIAGE — swept for find-duplicates' reason and for one of its own. It spends: each press
		// is one `claude-haiku-4-6` completion carrying `X-Talyvor-Feature: <the issue's
		// identifier>` (measured, tab-7f6b, against talyvor-track's own engine at `655a0a0`), so
		// the charge lands on that issue's `ai_cost_usd`. AND upstream's `?apply=true` turns the
		// same POST into a write of the issue's priority and labels — this BFF forwards no query so
		// that is unreachable, but the Origin rule is what keeps a cross-origin page from spending
		// someone else's balance on the read.
		//
		// ⚠ EMPTY BODY, for find-duplicates' reason: this handler decodes no body at all (nor does
		// upstream's Triage — measured), so there is no self-produced refusal for the sweep to hide
		// behind. With the Origin rule deleted this row's POST ARRIVES upstream.
		{method: http.MethodPost, path: "/api/track/issues/i1/triage", body: ``},

		// EXEMPT — a machine caller has no Origin to send, so requiring one would break it.
		// None exists in this BFF today; the row documents the rule and the test asserts the
		// list is honest rather than assuming emptiness.
		// (No webhook or service-to-service write path is mounted here — every /api/* route is
		// session-gated and browser-driven. If one is added, mark it exempt HERE and say why.)
	}
}

// notSweptWrite names a mounted pattern whose unsafe methods are deliberately outside the swept
// list, with the reason. An entry is a decision someone has to write down; the absence of one is
// what makes a new write route fail the completeness check below.
//
// ⚠ THE OPERATOR ENTRIES ARE SELF-EXPIRING, WHICH IS THE ONLY REASON A PREFIX-SHAPED EXEMPTION IS
// ACCEPTABLE HERE. Every /api/admin/* pattern answers 403 to a session that is not an operator —
// requireOperator refuses BEFORE any method dispatch, so all four unsafe verbs look "accepted" to
// a status-based probe while no handler behind them writes anything: they are all adminNotWired.
// The exemption is conditioned on that still being true (asserted below), so the day one of them
// is wired to a real handler, the exemption stops applying and the route must be swept or
// re-justified. A bare "/api/admin/ is exempt" would have hidden exactly that day.
var notSweptWrite = map[string]string{
	"/oauth/authorize": "B40.6 — Origin-GATED, but it answers in the BFF and writes nothing upstream, so this table's arrival " +
		"assertion cannot hold for it; TestOAuthFlowAsClaudeRunsIt posts a consent from another site and asserts the 403",
	"/oauth/register":        "B40.6 — exempt from the Origin rule (oauthMachinePath): an assistant's server sends no Origin, and the call creates nothing a person has agreed to",
	"/oauth/token":           "B40.6 — exempt (oauthMachinePath): an assistant's server calls it with the PKCE verifier or refresh token as its credential",
	"/oauth/revoke":          "B40.6 — exempt (oauthMachinePath): the token being revoked is its own credential",
	"/auth/synthetic/mobile": "B57.86 — exempt (originExemptPath) only with no Origin: the phone harness sends none, and the operator key is the credential; another site's Origin is refused (B50.36, TestSyntheticPhoneSignInRefusesAnotherSite)",
	"/api/connect/agent-ceiling": "B52.6 — Origin-GATED, but it is kept in the BFF and writes nothing upstream, so this table's arrival " +
		"assertion cannot hold for it; TestConnectCreateAgentUnderTheCeiling puts one from another site and asserts the 403",
	"/api/help/ask":  "B61.38 — Origin-GATED, but the chat is kept in the BFF and the model call goes on Talyvor's own key, so this table's arrival assertion cannot hold for it; TestHelpWritesRefuseAnotherSite asserts the 403",
	"/api/help/chat": "B61.38 — Origin-GATED, but DELETE forgets the chat the BFF keeps and writes nothing upstream; TestHelpWritesRefuseAnotherSite asserts the 403",
	"/api/help/team": "B61.38 — Origin-GATED, and it files to Lens only once a chat exists, which this table's fixture has none of; TestHelpWritesRefuseAnotherSite asserts the 403",
	"/mcp":           "B40.6 — exempt (oauthMachinePath): an assistant's bearer token, never the cookie, is what it accepts",
	"/api/accounts": "B61.8 — Origin-GATED, but its one upstream write is POST /v1/provision, which this table's arrival " +
		"assertion excludes on purpose; TestB618_SwitchingToAnotherPersonsAccountOrFromAnotherSiteIsRefused posts it from another site and asserts the 403",
	"/api/roles/email/code":  "B28.70 — Origin-GATED, but the code is kept in the BFF and mailed, nothing written upstream; TestB2870_TheEmailCodeRoutesRefuseAnotherSite posts it from another site and asserts the 403 and that no mail went",
	"/api/roles/email/check": "B28.70 — Origin-GATED, but the proved address is kept in the BFF, nothing written upstream; TestB2870_TheEmailCodeRoutesRefuseAnotherSite posts it from another site and asserts the 403",
	"/api/accounts/switch": "B61.8 — the same: its one upstream call is POST /v1/provision; " +
		"TestB618_SwitchingToAnotherPersonsAccountOrFromAnotherSiteIsRefused posts it from another site and asserts the 403 and that the session did not move",
	"/auth/logout": "a browser POST the app issues at itself; it is swept by TestLogout_RefusesCrossOrigin, " +
		"which drives it directly rather than through this table because it has no JSON body and no upstream.",
	"/auth/phone/start":                "B61.25 — Origin-GATED (exempt only with no Origin, the phone app's), and its one upstream is Lens's /v1/auth/*, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/phone/finish":               "B61.25 — Origin-GATED (exempt only with no Origin, the phone app's), and its one upstream is Lens's /v1/auth/*, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/phone/signin":               "B61.25 — Origin-GATED (exempt only with no Origin, the phone app's), and its one upstream is Lens's /v1/auth/*, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/phone/join":                 "B61.25 — Origin-GATED (exempt only with no Origin, the phone app's), and its one upstream is Lens's /v1/auth/*, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/passkey/challenge":          "B61.25 — Origin-GATED (exempt only with no Origin, the phone app's), and its one upstream is Lens's /v1/auth/*, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/passkey/finish":             "B61.25 — Origin-GATED (exempt only with no Origin, the phone app's), and its one upstream is Lens's /v1/auth/*, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/signup/account":             "B61.25 — Origin-GATED, and its one upstream is Lens's /v1/auth/* or /v1/provision, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/signup/email/code":          "B61.160 — Origin-GATED, and its one upstream is none (the code is the BFF's); TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/signup/email/check":         "B61.160 — Origin-GATED, and its one upstream is Lens's /v1/people/finding/change for a sign-up session, which this table's fixture does not hold; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/passkey/register/challenge": "B61.25 — Origin-GATED, and its one upstream is Lens's /v1/auth/* or /v1/provision, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/passkey/register":           "B61.25 — Origin-GATED, and its one upstream is Lens's /v1/auth/* or /v1/provision, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/lock":                       "B61.25 — Origin-GATED, and its one upstream is Lens's /v1/auth/* or /v1/provision, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/unlock/challenge":           "B61.25 — Origin-GATED, and its one upstream is Lens's /v1/auth/* or /v1/provision, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/unlock":                     "B61.25 — Origin-GATED, and its one upstream is Lens's /v1/auth/* or /v1/provision, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/api/people/finding":              "B61.93 — Origin-GATED, and it reaches Lens only for a session holding a person, which this table's fixture does not; TestB6193_CrossSiteChangeIsRefused posts it from another site with a person's session and asserts the 403 and that nothing reached Lens",
	"/auth/passkey/keys/remove":        "B61.105 — Origin-GATED, and its one upstream is Lens's /v1/auth/*, which this table's fixture does not answer; TestB61105_ACrossSitePostIsRefused posts it from another site with the person's cookie and asserts the 403 and that nothing reached Lens",
	"/auth/passcode/change":            "B61.105 — Origin-GATED, and its one upstream is Lens's /v1/auth/*, which this table's fixture does not answer; TestB61105_ACrossSitePostIsRefused posts it from another site with the person's cookie and asserts the 403 and that nothing reached Lens",
	"/auth/phone/change-number":        "B61.105 — Origin-GATED, and its one upstream is Lens's /v1/auth/*, which this table's fixture does not answer; TestB61105_ACrossSitePostIsRefused posts it from another site with the person's cookie and asserts the 403 and that nothing reached Lens",
	"/auth/passcode/replace":           "B61.108 — Origin-GATED (exempt only with no Origin, the phone app's), and its one upstream is Lens's /v1/auth/*, which this table's fixture does not answer; TestB6125_DoorRefusesAnotherSite posts it from another site and asserts the 403 and that nothing reached Lens",
	"/auth/logout-everywhere": "B52.9 — Origin-GATED, but it answers in the BFF and writes nothing upstream; " +
		"TestSignOutEverywhereEndsEveryAssistant posts it from another site and asserts the 403 and that nothing ended",
	"/auth/account/delete": "B52.38 — Origin-GATED, and its one upstream is Lens's /v1/account/delete, which this table's fixture does not answer; " +
		"TestDeleteAccountEndsEveryAssistant posts it from another site and asserts the 403 and that nothing reached Lens",
	"/api/admin/billing/purchases":   "operator read surface, adminNotWired — see the note above",
	"/api/admin/economy/flags":       "operator read surface, adminNotWired — see the note above",
	"/api/admin/keel/findings":       "operator read surface, adminNotWired — see the note above",
	"/api/admin/held-mints":          "operator read surface, adminNotWired — see the note above",
	"/api/admin/distill/attribution": "operator read surface, adminNotWired — see the note above",

	// ⚠ THE STREAM LANE IS SWEPT, JUST NOT BY THIS TABLE, AND THE REASON IS MECHANICAL RATHER THAN
	// A JUDGEMENT ABOUT RISK — it is the most expensive write on this BFF (a caller-chosen model on
	// a caller-chosen prompt, billed to the workspace).
	//
	// TWO THINGS STOP IT GOING THROUGH everyMutatingRoute(). First, routeShape normalises only the
	// fixed id tokens (x1|s1|p1|i1|abc), so it cannot express a MULTI-SEGMENT wildcard: the
	// completeness probe turns the pattern into /api/ai/stream/x1/x1 while any usable row must name
	// a real provider and a real upstream path, and the two shapes can never match. Second — and
	// this is the trap this table has already fallen into once — the handler refuses an unknown
	// provider with 400 BEFORE the Origin rule is consulted, so a row built from the probe path
	// would be swept for a refusal it produces entirely by itself.
	//
	// It is swept directly instead, in BOTH directions, by stream_test.go:
	//   · TestStream_ForeignOriginIsRefused — a foreign Origin gets 403 AND the upstream records
	//     zero calls, so the refusal is before the spend and not after it.
	//   · TestStream_UsesANarrowSessionKeyNotTheWorkspaceSessionToken — the same request with the
	//     app's own Origin ARRIVES upstream, which is what stops the line above passing against a
	//     route that refuses everything.
	// B27.27 — swept by the two /api/provider-keys/openai rows in everyMutatingRoute(): routeShape cannot turn
	// a provider name into {id}, and the handler refuses a provider outside Lens's list with 400, so a
	// probe-shaped row (/api/provider-keys/x1) would be swept for a refusal of its own.
	"/api/provider-keys/{provider}": "swept as /api/provider-keys/openai (PUT and DELETE) in everyMutatingRoute(); " +
		"routeShape cannot express a provider name, and x1 is refused by the handler's own provider check.",
	"/api/ai/stream/{provider}/{rest...}": "streaming inference; swept directly by TestStream_ForeignOriginIsRefused " +
		"(refusal, upstream untouched) and TestStream_UsesANarrowSessionKeyNotTheWorkspaceSessionToken (same-origin " +
		"arrival). It cannot go through this table: routeShape cannot express {rest...}, and the handler's own " +
		"unknown-provider 400 precedes the Origin rule, so a probe-shaped row would sweep nothing.",
}

// mountedPatterns is the POPULATION every sweep in this package is built on — the same-origin
// sweep, the two leak sweeps, the key sweep, and TestEveryMutatingRoute_IsGuardedOrExplicitlyExempt
// all take their route list from here. Everything those tests can prove is bounded by what this
// function can see, so its blind spots are their blind spots.
//
// ⚠ IT USED TO BE A REGEX OVER ONE FILE'S SOURCE TEXT, AND ITS DOCSTRING CALLED THAT "the pattern
// the router actually mounts". Those are not the same population, and the gap was measured, not
// argued: `regexp.MustCompile(`+"`"+`a\.mux\.Handle(?:Func)?\("([^"]+)"`+"`"+`)` over lens.go only can see a
// mount that is (a) in lens.go, (b) on a receiver spelled exactly `+"`"+`a.mux`+"`"+`, and (c) written with the
// pattern as an inline string literal. A route failing ANY of those three is live and invisible.
//
// MEASURED at b79320e3 by mounting one real WRITE route through a const —
//
//	const shadowRoute = "/api/shadow"
//	a.mux.HandleFunc(shadowRoute, a.requireTenant(a.handleKeys))
//
// — which POST reaches (400 from the handler, not 404 from the router), which mountedPatterns did
// NOT return, and which left `+"`"+`go test ./...`+"`"+` across the whole of apps/bff GREEN. The gate that exists
// to make that impossible — "a new write route cannot be added without either being swept or being
// explicitly, reasonedly, excused" — takes its population from here, so it excused it by never
// seeing it. The existing `+"`"+`len(patterns) < 20`+"`"+` floor is a floor on TOTAL blindness and says nothing
// about partial blindness: 54 patterns were found while a 55th was live.
//
// SO IT NOW PARSES THE PACKAGE, and the two changes are deliberate:
//
//   - EVERY non-test .go file in the package, not lens.go alone, and any receiver, not `+"`"+`a.mux`+"`"+`
//     alone. Where the mount lives and what the mux variable is called stop being load-bearing.
//   - A pattern argument that is NOT a string literal is a REFUSAL, naming the file:line — never a
//     silent skip. That is the whole point: a route this function cannot resolve is a route the
//     sweeps cannot sweep, and the only safe way to report one is loudly. If a future non-route
//     `+"`"+`.Handle(...)`+"`"+` call trips this, that is a false positive by design — make its argument a
//     literal or exclude the site deliberately, but do not make this function skip quietly.
//
// It is still a source census and not the router's own table: net/http.ServeMux exposes no way to
// enumerate its patterns (only Handler(*Request), which needs a concrete path to ask about). The
// claim in this docstring is now the claim the code actually supports.
func mountedPatterns(t *testing.T) []string {
	t.Helper()
	fset := token.NewFileSet()
	pkgs, err := parser.ParseDir(fset, ".", func(fi fs.FileInfo) bool {
		return strings.HasSuffix(fi.Name(), ".go") && !strings.HasSuffix(fi.Name(), "_test.go")
	}, 0)
	if err != nil {
		t.Fatalf("mountedPatterns: parsing the package: %v", err)
	}

	var out, unresolved []string
	seen := map[string]bool{}
	for _, pkg := range pkgs {
		for _, file := range pkg.Files {
			ast.Inspect(file, func(n ast.Node) bool {
				call, ok := n.(*ast.CallExpr)
				if !ok || len(call.Args) == 0 {
					return true
				}
				sel, ok := call.Fun.(*ast.SelectorExpr)
				if !ok || (sel.Sel.Name != "Handle" && sel.Sel.Name != "HandleFunc") {
					return true
				}
				lit, ok := call.Args[0].(*ast.BasicLit)
				if !ok || lit.Kind != token.STRING {
					unresolved = append(unresolved,
						fmt.Sprintf("%s: %s(...) with a non-literal pattern", fset.Position(call.Pos()), sel.Sel.Name))
					return true
				}
				p, err := strconv.Unquote(lit.Value)
				if err != nil {
					unresolved = append(unresolved, fmt.Sprintf("%s: unquote %s: %v", fset.Position(lit.Pos()), lit.Value, err))
					return true
				}
				if !seen[p] {
					seen[p] = true
					out = append(out, p)
				}
				return true
			})
		}
	}

	// ⚠ REFUSE, DO NOT SKIP. A route whose pattern this census cannot resolve is a route every
	// sweep in this package would silently omit, which is the exact defect this rewrite exists to
	// close. Failing here is the only report that cannot be missed.
	if len(unresolved) > 0 {
		t.Fatalf("mountedPatterns: %d route mount(s) whose pattern is not a string literal, so no "+
			"sweep in this package can cover them:\n  %s\n"+
			"Make the pattern an inline literal, or exclude the site deliberately — do not let this "+
			"function skip it quietly.", len(unresolved), strings.Join(unresolved, "\n  "))
	}
	sort.Strings(out)
	return out
}

// routeShape normalises a concrete path to its pattern shape, so `/api/keys/abc` (this table's
// id) and `/api/keys/x1` (the probe's) are the same route.
func routeShape(method, path string) string {
	return method + " " + regexp.MustCompile(`/(x1|s1|p1|i1|abc)(/|$)`).ReplaceAllString(path, "/{id}$2")
}

// (0) THE COMPLETENESS CHECK — the one this file's list has always claimed and never had.
//
// It drives every unsafe method against every mounted pattern through a.ServeHTTP and asks which
// ones a handler ACCEPTS (anything that is not 405 Method Not Allowed and not a 404). Each accepted
// write must be in everyMutatingRoute() or in notSweptWrite with a reason. A new write route
// therefore cannot be added without either being swept or being explicitly, reasonedly, excused.
func TestEveryMutatingRoute_IsGuardedOrExplicitlyExempt(t *testing.T) {
	a, sid := sameOriginApp(t)

	swept := map[string]bool{}
	for _, rt := range everyMutatingRoute() {
		swept[routeShape(rt.method, rt.path)] = true
	}

	patterns := mountedPatterns(t)
	// A floor on the POPULATION, as a literal: if the pattern scan ever reads nothing — a rename of
	// the mux variable, a move of the route table out of lens.go — every assertion below is
	// vacuously satisfied and this test would pass while checking no route at all.
	if len(patterns) < 20 {
		t.Fatalf("mounted patterns found = %d, want at least 20 — the route-table scan read almost nothing", len(patterns))
	}

	accepted := 0
	var unswept []string
	for _, pat := range patterns {
		path := regexp.MustCompile(`\{[^}]*\}`).ReplaceAllString(pat, "x1")
		if strings.HasSuffix(path, "/") {
			continue // the /api/ catch-all and the SPA root are not routes with verbs of their own
		}
		for _, m := range []string{http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete} {
			req := httptest.NewRequest(m, path, strings.NewReader(`{}`))
			req.Header.Set("Origin", testPublicOrigin)
			req.Header.Set("Content-Type", "application/json")
			req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: sid})
			rec := httptest.NewRecorder()
			a.ServeHTTP(rec, req)
			if rec.Code == http.StatusMethodNotAllowed || rec.Code == http.StatusNotFound {
				continue // the route refuses this verb, or nothing is mounted there
			}
			accepted++
			if swept[routeShape(m, path)] {
				continue
			}
			if _, excused := notSweptWrite[pat]; excused {
				continue
			}
			unswept = append(unswept, m+" "+pat+" (answered "+strconv.Itoa(rec.Code)+")")
		}
	}

	// The probe must find writes to check. Compared against a literal, never against
	// len(everyMutatingRoute()) — a floor measured from the thing it protects passes at zero.
	if accepted < 12 {
		t.Fatalf("accepted unsafe-method routes = %d, want at least 12 — the probe found almost no writes, "+
			"so the sweep below checked almost nothing", accepted)
	}
	if len(unswept) > 0 {
		sort.Strings(unswept)
		t.Fatalf("write route(s) the Origin sweep does not cover — add a line to everyMutatingRoute(), "+
			"or an entry to notSweptWrite with the reason:\n  %s", strings.Join(unswept, "\n  "))
	}
}

// The operator exemption is only honest while those routes write nothing. This is what expires it.
func TestOperatorExemptionHoldsOnlyWhileAdminIsNotWired(t *testing.T) {
	src, err := os.ReadFile("lens.go")
	if err != nil {
		t.Fatal(err)
	}
	admin := regexp.MustCompile(`a\.mux\.HandleFunc\("(/api/admin/[^"]+)",\s*a\.requireOperator\(([^)]*)\)\)`)
	found := 0
	for _, m := range admin.FindAllStringSubmatch(string(src), -1) {
		found++
		if _, excused := notSweptWrite[m[1]]; !excused {
			continue // not claiming the exemption, so nothing to expire
		}
		if strings.TrimSpace(m[2]) != "a.adminNotWired" {
			t.Errorf("%s is exempted from the write sweep as an unwired operator read, but it is now "+
				"wired to %s — sweep it in everyMutatingRoute() or restate the exemption", m[1], m[2])
		}
	}
	// 5 since B18.25 wired /api/admin/workspaces (GET only, so the write sweep skips it on its 405).
	if found < 5 {
		t.Fatalf("operator routes matched = %d, want at least 5 — this scan stopped seeing the operator "+
			"surface, so the expiry it enforces is inert", found)
	}
}

// (1) THE SWEEP. Every mutating route must REFUSE a cross-origin write. Before this change
// /api/track/issues (POST) and /api/track/issues/{id} (PATCH) did not, so a Track issue could
// be created or retitled by a cross-origin form while every other write refused.
func TestEveryMutatingRoute_RefusesCrossOrigin(t *testing.T) {
	for _, rt := range everyMutatingRoute() {
		if rt.exempt {
			continue
		}
		t.Run(rt.method+" "+rt.path, func(t *testing.T) {
			a, sid := sameOriginApp(t)
			req := httptest.NewRequest(rt.method, rt.path, strings.NewReader(rt.body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Origin", "https://evil.example.com")
			req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: sid})
			rr := httptest.NewRecorder()
			a.ServeHTTP(rr, req)

			assertSecurityHeaders(t, rr.Header())
			if rr.Code != http.StatusForbidden {
				t.Errorf("cross-origin %s %s = %d, want 403 — every browser write must refuse "+
					"an Origin that is not the app origin: %s", rt.method, rt.path, rr.Code, rr.Body.String())
			}
		})
	}
}

// B50.6 — the browser's Sec-Fetch-Site is a second, unforgeable account of where a write came from: a sibling
// subdomain or another site is refused on every route even when the Origin header reads as the app's own.
func TestEveryMutatingRoute_RefusesCrossSiteFetchMetadata(t *testing.T) {
	for _, rt := range everyMutatingRoute() {
		if rt.exempt {
			continue
		}
		for _, site := range []string{"cross-site", "same-site", "none"} {
			t.Run(rt.method+" "+rt.path+" "+site, func(t *testing.T) {
				a, sid := sameOriginApp(t)
				req := httptest.NewRequest(rt.method, rt.path, strings.NewReader(rt.body))
				req.Header.Set("Content-Type", "application/json")
				req.Header.Set("Origin", testPublicOrigin)
				req.Header.Set("Sec-Fetch-Site", site)
				req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: sid})
				rr := httptest.NewRecorder()
				a.ServeHTTP(rr, req)
				if rr.Code != http.StatusForbidden {
					t.Errorf("Sec-Fetch-Site %s %s %s = %d, want 403: %s", site, rt.method, rt.path, rr.Code, rr.Body.String())
				}
				assertSecurityHeaders(t, rr.Header())
			})
		}
	}
}

// assertSecurityHeaders — B50.6: every response the BFF writes, a refusal or an upstream's relayed body, carries
// the security headers (setSecurityHeaders runs in ServeHTTP before anything else). The policy's text is only
// required to be there: a route may tighten it (the marketplace receipt's sandbox), and X-Frame-Options still refuses
// framing.
func assertSecurityHeaders(t *testing.T, h http.Header) {
	t.Helper()
	for name, want := range map[string]string{
		"Content-Security-Policy": "default-src ",
		"X-Frame-Options":         "DENY",
		"Referrer-Policy":         "same-origin",
		"X-Content-Type-Options":  "nosniff",
	} {
		if got := h.Get(name); !strings.Contains(got, want) {
			t.Errorf("%s: %q, want it to carry %q", name, got, want)
		}
	}
}

// (2) THE OTHER DIRECTION, which is what makes (1) meaningful. A same-origin write must still
// reach upstream. A guard that refuses everything would pass (1) and be useless.
//
// ⚠⚠ THAT SENTENCE WAS THE CLAIM AND IT WAS ENFORCED BY NOTHING. The assertion was
// `rr.Code == 403 && strings.Contains(body, "origin")` — a refusal recognised by the guard's own
// ERROR TEXT, and nothing anywhere pins that text. MEASURED at 5888b31 rather than argued, with
// verdicts read from `--- FAIL:` lines over the whole package
// (~/talyvor-queue/w11-samewrite-controls-b3d7.py):
//
//	D1  the rule made to refuse EVERY write AND its message reworded → this test PASSED, and so
//	    did every other test in this file whose subject is that rule. 42 tests went red and all
//	    42 are route tests that happened to notice their own route break.
//	D2  the same refuse-everything rule, message UNCHANGED → CAUGHT here. So the assertion is
//	    armed only while the wording matches.
//	D3  the message reworded ALONE, rule correct → ZERO tests fail. The wording is a free edit,
//	    which is what makes D1 a realistic accident rather than a contrived one.
//
// ⚠ AND THE POSITIVE HALF WAS ABSENT TOO. "Must still reach upstream" was never checked, and
// SIX OF THESE TWELVE ROWS DID NOT: the two money rows named a field their handler does not read
// and answered 400 before dialling, and the four Track/Docs rows — six method×route shapes —
// stopped at Track's bootstrap because this fixture's session had no workspace. Both are fixed
// above, and the claim is now an assertion: the row's OWN write must arrive upstream.
//
// The refusal check is now on the STATUS, not on the words. A 403 on a same-origin write is a
// failure whatever it says.
func TestEveryMutatingRoute_AllowsSameOrigin(t *testing.T) {
	for _, rt := range everyMutatingRoute() {
		if rt.exempt {
			continue
		}
		t.Run(rt.method+" "+rt.path, func(t *testing.T) {
			a, sid, up := sameOriginAppRecording(t)
			up.reset()
			req := httptest.NewRequest(rt.method, rt.path, strings.NewReader(rt.body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Origin", testPublicOrigin)
			req.Header.Set("Sec-Fetch-Site", "same-origin") // what a browser sends with the app's own write
			req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: sid})
			rr := httptest.NewRecorder()
			a.ServeHTTP(rr, req)
			assertSecurityHeaders(t, rr.Header())

			if rr.Code == http.StatusForbidden {
				t.Errorf("same-origin %s %s was refused (%d): %s — the guard must not refuse the "+
					"app's own writes, and this check is deliberately not keyed on the refusal's "+
					"wording: a guard that refuses everything in different words is the exact "+
					"failure this test exists to catch", rt.method, rt.path, rr.Code, rr.Body.String())
			}

			// ⚠ THE ARRIVAL ASSERTION — the half the comment above has always claimed. A status
			// code is the BFF's own account of itself; this is the upstream's. Without it a change
			// that stops every write reaching Lens leaves this test green, which is one layer
			// subtler than the refuse-everything guard it was written to catch.
			if w := up.writes(); len(w) == 0 {
				t.Errorf("same-origin %s %s answered %d but sent NO write upstream: %s — a write "+
					"the app's own origin is allowed to make must actually cross to Lens/Track/Docs, "+
					"or this row is asserting nothing about the route it names",
					rt.method, rt.path, rr.Code, rr.Body.String())
			}
		})
	}
}

// (3) A MISSING Origin header is refused too. Non-browser clients (curl, a script) send none;
// they are not the audience for a session-cookie API, and accepting a missing Origin would let
// any HTML form that suppresses the header through.
func TestMutatingRoute_MissingOriginIsRefused(t *testing.T) {
	a, sid := sameOriginApp(t)
	req := httptest.NewRequest(http.MethodPost, "/api/track/issues", strings.NewReader(`{"title":"t"}`))
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: sid})
	rr := httptest.NewRecorder()
	a.ServeHTTP(rr, req)
	if rr.Code != http.StatusForbidden {
		t.Errorf("write with NO Origin header = %d, want 403", rr.Code)
	}
}

// (4) READS ARE UNTOUCHED. The guard is a WRITE-path layer; applying it to GET would break
// every normal navigation and every link into the app.
func TestGetIsNotOriginGuarded(t *testing.T) {
	a, sid := sameOriginApp(t)
	for _, p := range []string{"/api/context", "/api/track/issues", "/api/keys"} {
		req := httptest.NewRequest(http.MethodGet, p, nil)
		req.Header.Set("Origin", "https://evil.example.com")
		req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: sid})
		rr := httptest.NewRecorder()
		a.ServeHTTP(rr, req)
		if rr.Code == http.StatusForbidden && strings.Contains(rr.Body.String(), "cross-origin") {
			t.Errorf("GET %s was origin-refused — reads must not be guarded", p)
		}
	}
}

// (5) DISABLED MODE. publicBaseURL is assigned only in the oidc branch, so it is "" here.
// The check must be INERT — not "compare against empty", which refuses every browser write.
//
// RED before this change: /api/pooling, /api/distill and the Track comment POST used the
// helper WITHOUT the disabled-mode exemption, so they answered 403 to a real browser on a
// loopback self-host.
//
// ⚠ AND THE CONSEQUENCE MUST BE STATED, NOT JUST TESTED: with the check inert, a deployment
// running BFF_AUTH_MODE=disabled has NO Origin layer at all. That is deliberate — the mode
// hard-fails on any non-loopback bind, so the loopback bind is the boundary — but it means a
// self-hoster who reaches that port from elsewhere (an SSH tunnel, a reverse proxy they added)
// has no CSRF layer beyond the cookie's SameSite. deploy/README.md says so as of this change.
func TestDisabledMode_OriginCheckIsInert_NotEmptyStringComparison(t *testing.T) {
	a := newApp(config{
		lensBaseURL:     "http://127.0.0.1:1",
		provisionSecret: testProvisionSecret,
		webDist:         t.TempDir(),
		authMode:        authModeDisabled,
	}, nil)

	for _, rt := range everyMutatingRoute() {
		if rt.exempt {
			continue
		}
		req := httptest.NewRequest(rt.method, rt.path, strings.NewReader(rt.body))
		req.Header.Set("Content-Type", "application/json")
		// A browser ALWAYS sends Origin on a write. In disabled mode it is the loopback host.
		req.Header.Set("Origin", "http://127.0.0.1:8787")
		rr := httptest.NewRecorder()
		a.ServeHTTP(rr, req)

		if rr.Code == http.StatusForbidden && strings.Contains(strings.ToLower(rr.Body.String()), "origin") {
			t.Errorf("disabled mode: %s %s refused as cross-origin (%d) — publicBaseURL is \"\" in "+
				"this mode, so comparing against it rejects every real browser write: %s",
				rt.method, rt.path, rr.Code, rr.Body.String())
		}
	}
}

// (6) ONE IMPLEMENTATION, NOT TWO. The structural half of the fix: after this change there is
// exactly one function that decides the rule, so the two cannot drift into different
// disabled-mode behaviour again. Asserted on the source, because that is where the drift was.
func TestOnlyOneOriginRuleExists(t *testing.T) {
	src := readBFFSource(t)
	// tenant.go's bare predicate is gone; requireSameOrigin is the single decider.
	if strings.Contains(src, "func (a *app) originAllowed(") {
		t.Errorf("originAllowed still exists alongside requireSameOrigin — two implementations of " +
			"one rule is what produced the disabled-mode divergence; there must be exactly one")
	}
	if n := strings.Count(src, `r.Header.Get("Origin")`); n != 1 {
		t.Errorf("Origin is read in %d places, want exactly 1 (inside the single guard) — a second "+
			"reader is a second rule", n)
	}
}

// (7) LOGOUT IS A WRITE TOO. handleLogout's own comment reasons about SameSite protecting it
// from a foreign page; the Origin gate makes that a second, explicit layer. Before the gate
// moved to ServeHTTP, /auth/logout had no Origin check of any kind.
func TestLogout_RefusesCrossOrigin(t *testing.T) {
	a, sid := sameOriginApp(t)
	req := httptest.NewRequest(http.MethodPost, "/auth/logout", nil)
	req.Header.Set("Origin", "https://evil.example.com")
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: sid})
	rr := httptest.NewRecorder()
	a.ServeHTTP(rr, req)
	if rr.Code != http.StatusForbidden {
		t.Errorf("cross-origin logout = %d, want 403 — a foreign page must not be able to log "+
			"someone out", rr.Code)
	}
	// …and the session must survive a refused logout.
	if _, ok := a.auth.sessions.get(sid); !ok {
		t.Errorf("the session was destroyed by a REFUSED cross-origin logout")
	}
}
