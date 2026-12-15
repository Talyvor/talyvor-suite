package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// app is the whole HTTP surface: a session-gated read-only Lens proxy under /api,
// the auth endpoints under /auth, plus the built web bundle for everything else —
// one origin, no CORS.
type app struct {
	cfg    config
	auth   *authenticator // nil ⇔ authMode=disabled (loopback-only, inc2 posture)
	mux    *http.ServeMux
	client *http.Client

	// devMu/devCached hold the loopback-dev tenant (authMode=disabled only). In oidc mode every
	// tenant comes from a session and these are never touched.
	devMu     sync.Mutex
	devCached tenant

	// lastAccounts is the account each person was last on (identity → account id), so a sign-in by phone or key lands
	// there (B61.25, B61.8). In memory: after a restart a sign-in lands on the first account, as it did before.
	lastAccounts sync.Map

	// streamClient serves the SSE relay ONLY, and it deliberately has no http.Client.Timeout —
	// that field bounds reading the body, so it truncates every completion longer than it. See
	// stream.go. `client` keeps its 10s whole-exchange bound, which is right for the JSON reads it
	// serves and wrong for a stream.
	streamClient *http.Client

	// sessionKeys caches the narrow {proxy} Lens credential per session (talyvor-lens #460), so a
	// chat message does not cost a mint round-trip and a database write upstream.
	skMu        sync.Mutex
	sessionKeys map[string]sessionKeyLease

	// public caches /api/pricing's Lens reads, so an anonymous route does not dial Lens per hit.
	public pricingReads

	// waitlist counts talyvor.com waitlist submits per IP for the last hour (waitlist.go).
	waitlist waitlistHits

	// fx caches the ECB's euro reference rates for /api/fx (fx.go); fxSource is where they are read.
	fx       fxReads
	fxSource string

	// connectorOut is how Chat's external MCP connectors are reached: public addresses only (chat_connectors.go).
	connectorOut http.RoundTripper

	// oauth is Talyvor Connect's authorization server for outside assistants (oauth.go).
	oauth *oauthServer

	// help keeps each workspace's Help chat and counts its questions a day (help_chat.go).
	help *helpStore

	// roles keeps the email codes waiting and, without a database, the proved addresses (B28.70, workspace_roles.go).
	roles roleProofs

	// mail sends what a moved number owes the person's addresses (number_moves.go); nil while BFF_SMTP_* is unset.
	mail mailer

	// trackSpendSynced is when each Track workspace last asked Track to credit its Chat spend (track_spend.go).
	trackSpendSynced sync.Map

	// areas reads which areas a workspace has (areas.go); newApp sets it from areasReader.
	areas func(context.Context, tenant) ([]string, error)
}

func newApp(cfg config, auth *authenticator) *app {
	a := &app{
		cfg:          cfg,
		auth:         auth,
		mux:          http.NewServeMux(),
		client:       &http.Client{Timeout: 10 * time.Second, Transport: newRestartTolerantTransport(http.DefaultTransport, cfg.lensRestartWait)},
		streamClient: newStreamClient(cfg.lensRestartWait),
		sessionKeys:  map[string]sessionKeyLease{},
		fxSource:     ecbDailyURL,
		connectorOut: newConnectorTransport(),
		oauth:        newOAuthServer(),
		help:         newHelpStore(),
	}
	a.areas = areasReader(a)

	// Talyvor Connect (B40.6, oauth.go): an outside assistant signs in as a person and reaches /mcp.
	a.mux.HandleFunc("/.well-known/oauth-protected-resource", a.oauthOn(a.handleProtectedResourceMetadata))
	a.mux.HandleFunc("/.well-known/oauth-protected-resource/mcp", a.oauthOn(a.handleProtectedResourceMetadata))
	a.mux.HandleFunc("/.well-known/oauth-authorization-server", a.oauthOn(a.handleAuthServerMetadata))
	a.mux.HandleFunc("/oauth/register", a.oauthOn(a.perIP(limitRegisterIP, a.handleOAuthRegister))) // B52.3 — connect_limits.go
	a.mux.HandleFunc("/oauth/authorize", a.oauthOn(a.perIP(limitAuthorizeIP, a.handleOAuthAuthorize)))
	a.mux.HandleFunc("/oauth/token", a.oauthOn(a.perIP(limitTokenIP, a.handleOAuthToken)))
	a.mux.HandleFunc("/oauth/revoke", a.oauthOn(a.handleOAuthRevoke))
	a.mux.HandleFunc("/mcp", a.oauthOn(a.perIP(limitMCPIP, a.handleMCP)))
	a.mux.HandleFunc("/api/connect/assistants", a.oauthOn(a.requireSession(a.handleConnectedAssistants))) // B40.8 — oauth_connected.go
	a.mux.HandleFunc("/api/connect/assistants/{id}/revoke", a.oauthOn(a.requireSession(a.handleConnectedAssistantRevoke)))
	a.mux.HandleFunc("/api/connect/agent-ceiling", a.oauthOn(a.requireTenant(a.handleAgentCeiling))) // B52.6 — mcp_agents.go
	a.mux.HandleFunc("/.well-known/openai-apps-challenge", a.handleOpenAIAppsChallenge)              // B52.8 — connect_directory.go

	// The auth surface. Registered in every mode: in disabled mode sign-in answers
	// an explicit 404 (not a silent SPA fallback) and /auth/me reports the mode so
	// the UI can tell the difference. Google sign-in is gone (B61.29).
	a.mux.HandleFunc("/auth/logout", a.handleLogout)
	a.mux.HandleFunc("/auth/logout-everywhere", a.handleLogoutEverywhere) // B52.9 — signout_everywhere.go
	a.mux.HandleFunc("/auth/account/delete", a.handleAccountDelete)       // B52.38 — account_delete.go
	a.mux.HandleFunc("/auth/me", a.handleMe)
	// B61.25 — the door by phone number, the passcode and the passkey; the phone app's lock.
	// See phone_signin.go.
	a.mux.HandleFunc("/auth/phone/start", a.doorPerIP(a.handlePhoneStart))
	a.mux.HandleFunc("/auth/phone/finish", a.doorPerIP(a.handlePhoneFinish))
	a.mux.HandleFunc("/auth/phone/signin", a.doorPerIP(a.handlePhoneSignIn))
	a.mux.HandleFunc("/auth/phone/join", a.doorPerIP(a.handlePhoneJoin))
	a.mux.HandleFunc("/auth/signup/account", a.handleSignupAccount)
	a.mux.HandleFunc("/auth/signup/email/code", a.doorPerIP(a.handleSignupEmailCode))   // B61.160 — signup_email.go
	a.mux.HandleFunc("/auth/signup/email/check", a.doorPerIP(a.handleSignupEmailCheck)) // B61.160
	a.mux.HandleFunc("/auth/passkey/challenge", a.doorPerIP(a.handleKeySignInChallenge))
	a.mux.HandleFunc("/auth/passkey/finish", a.doorPerIP(a.handleKeySignInFinish))
	a.mux.HandleFunc("/auth/passkey/register/challenge", a.handlePasskeyRegisterChallenge)
	a.mux.HandleFunc("/auth/passkey/register", a.handlePasskeyRegister)
	a.mux.HandleFunc("/auth/lock", a.handleLock)
	a.mux.HandleFunc("/auth/unlock/challenge", a.doorPerIP(a.handleUnlockChallenge))
	a.mux.HandleFunc("/auth/unlock", a.doorPerIP(a.handleUnlock))
	// B61.93 — Settings, Privacy: the session's own person's Talyvor name and who can find them. See people_finding.go.
	a.mux.HandleFunc("/api/people/finding", a.handlePeopleFinding)
	// B61.105 — Settings, Security: the person's keys, their passcode and their number. See phone_signin.go.
	a.mux.HandleFunc("/auth/passkey/keys", a.handlePasskeyKeys)
	a.mux.HandleFunc("/auth/passkey/keys/remove", a.doorPerIP(a.handlePasskeyKeyRemove))
	a.mux.HandleFunc("/auth/passcode/change", a.doorPerIP(a.handlePasscodeChange))
	a.mux.HandleFunc("/auth/phone/change-number", a.doorPerIP(a.handlePhoneChangeNumber))
	// B61.108 — a forgotten passcode, set again with the number and a key. See phone_signin.go.
	a.mux.HandleFunc("/auth/passcode/replace", a.doorPerIP(a.handlePasscodeReplace))
	// B17.2 — a synthetic test user signs in with the operator key; 404 unless LENS_SYNTHETIC_KEY
	// is set. See synthetic.go.
	a.mux.HandleFunc("/auth/synthetic", a.handleSyntheticSignIn)
	// B57.86 — the same, for the phone app: a Bearer session instead of a cookie.
	a.mux.HandleFunc("/auth/synthetic/mobile", a.handleSyntheticMobileSignIn)
	// Any other /auth/ path is no route. Google sign-in's (/auth/login, /auth/callback, /auth/mobile/session,
	// /auth/google/move) are gone (B61.29): a stale link to one answers 404, never the app's page.
	a.mux.HandleFunc("/auth/", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "no such endpoint"})
	})

	// /api/version is one of the TWO /api/ routes with no session gate. It reports which commit this
	// binary was built from and which bundle it is serving, and it is deliberately readable
	// without logging in — see handleVersion and TestVersionEndpointIsNotBehindTheSession. Go's
	// ServeMux prefers the more specific pattern, so this wins over the /api/ catch-all below.
	a.mux.HandleFunc("/api/version", a.handleVersion)
	// B5.2 — what anything costs, for a buyer who has no account yet. The second public /api/ route,
	// for the same reason as the first: the reader is by definition not signed in. See pricing.go.
	a.mux.HandleFunc("/api/pricing", a.handlePricing)
	// B28.211 — the container probe. Without it /healthz fell through to the SPA and answered
	// index.html with a 200, so a probe passed whether or not the process could route a request.
	a.mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	// /api/context is the only endpoint that never calls upstream and never touches the
	// key: it tells the UI which workspace it is looking at, and nothing more.
	a.mux.HandleFunc("/api/context", a.requireSession(a.handleContext))

	// The read-only Lens proxies, ALL behind requireSession. Each is pinned to a fixed
	// upstream path built from the CONFIGURED workspace id — never from client input — so
	// this can never be turned into an open proxy. Only limit/offset pass through, sanitised.
	a.mux.HandleFunc("/api/lxc/balance", a.wsProxyFixed("/lxc/balance"))
	a.mux.HandleFunc("/api/tokens/balance", a.wsProxyFixed("/tokens/balance"))
	a.mux.HandleFunc("/api/tokens/history", a.wsProxyPaged("/tokens/history"))
	// W4.6.1 step 7 — what this workspace has EARNED. Deliberately a SEPARATE route from
	// /api/tokens/balance rather than a field added to it: talyvor-lens #472 measured that
	// balance's `lifetime_earned` is lifetime CREDITED (every credit raises it, 27x on a
	// five-row fixture, unbounded across stake/unstake round trips), and putting an honest
	// earnings figure into the same payload as a misleading one invites a reader to average them.
	// wsProxyFixed builds the workspace segment from the SESSION, so a caller cannot ask for
	// somebody else's earnings — same rule as every Lens read here.
	a.mux.HandleFunc("/api/earnings", a.wsProxyFixed("/earnings"))
	a.mux.HandleFunc("/api/lxc/history", a.wsProxyPaged("/lxc/history"))
	a.mux.HandleFunc("/api/workspaces", a.requireSession(a.proxyFixed("/v1/workspaces")))

	// CAPABILITY-GATED endpoints. Lens registers these routes only when their flag is on;
	// when off the route is absent and Lens returns a generic 404 that is wire-identical to
	// a real not-found. The BFF is the only component that knows which of its endpoints map
	// to a gated Lens feature, so it carries that knowledge and translates the 404 into an
	// explicit "disabled" signal (see proxyGated). Others (economy, attestation, pattern
	// mining) are added here the same way when a screen needs them.
	a.mux.HandleFunc("/api/bonds", a.requireSession(a.proxyGated("/v1/bonds", "bonds")))
	// B1.6 — a subscriber's plan this period: the allowance, what has been used of it, and what
	// the team's answers earned back (Lens caps that at the fee). Lens registers the route only
	// where subscriptions are sold, so absent reads as {enabled:false}, never as a fault.
	a.mux.HandleFunc("/api/billing/allowance", a.requireSession(a.wsProxyGated("/billing/allowance", "subscriptions")))
	// B18.61 — the subscription itself (renews or ends, and when), and cancelling it at the end of the
	// period or resuming it before then. Same gate as the allowance. See billing.go.
	a.mux.HandleFunc("/api/billing/subscription", a.requireSession(a.wsProxyGated("/billing/subscription", "subscriptions")))
	a.mux.HandleFunc("/api/billing/subscription/cancel", a.requireTenant(a.handleSubscriptionChange("cancel")))
	a.mux.HandleFunc("/api/billing/subscription/resume", a.requireTenant(a.handleSubscriptionChange("resume")))
	a.mux.HandleFunc("/api/billing/subscription/plan", a.requireTenant(a.handlePlanChange)) // B18.20, Lens B18.14
	a.mux.HandleFunc("/api/billing/subscription/byok", a.requireTenant(a.handleBYOKAddon))  // B32.14, Lens B32.10
	// B13.3 — start a Stripe Checkout for one of the three plans. Session-gated, same-Origin,
	// the workspace from the SESSION and the plan from a fixed list. See billing.go.
	a.mux.HandleFunc("/api/billing/subscribe", a.requireTenant(a.handleSubscribe))
	// B27.27 — "Your provider keys" for a BYOK subscriber (Lens B27.26). Lens registers the routes only
	// while it holds custody (LENS_PROVIDER_SECRET_KEK), so absent reads as {enabled:false}. See provider_keys.go.
	a.mux.HandleFunc("/api/provider-keys", a.requireSession(a.wsProxyGated("/provider-keys", "provider_keys")))
	a.mux.HandleFunc("/api/provider-keys/{provider}", a.requireTenant(a.handleProviderKey))
	// B68.66 — "Talyvor in other chats": the Slack, Teams or Discord webhook sent approvals and receipts (Lens
	// B56.16, B68.65), registered there only with custody, so absent reads as {enabled:false}. See approval_chat.go.
	a.mux.HandleFunc("/api/approval-chat", a.requireTenant(a.handleApprovalChat))

	// PRODUCT UPSTREAMS (inc6). Track and Docs gate /v1 behind their gatewayauth
	// boundary: a request must carry X-Gateway-Auth equal to their GATEWAY_AUTH_SECRET
	// (verified constant-time) BEFORE any identity header is trusted; only then is
	// X-User-Email — the workspace-membership join key — believed. The BFF plays the
	// gateway's role for its session-authenticated user: transit proof + the SESSION's
	// identity attached server-side, invisible to the browser. Membership and tier
	// enforcement stay upstream — a Track/Docs 403 passes through honestly. Upstream
	// paths are fixed at registration (Docs pinned to the CONFIGURED workspace id),
	// so this cannot be turned into an open proxy — same rule as the Lens routes.
	a.mux.HandleFunc("/api/track/workspaces", a.requireSession(a.proxyProduct(
		"track", cfg.trackBaseURL, cfg.trackGatewaySecret, "/v1/workspaces")))
	// B18.53 — an owner deletes a Track workspace (confirmed by its slug), sees it among the
	// deleted ones with the day it goes for good, and restores it. See track_workspaces.go.
	a.mux.HandleFunc("/api/track/workspaces/deleted", a.trackDeletedWorkspaces())
	a.mux.HandleFunc("/api/track/workspaces/{id}", a.trackDeleteWorkspace())
	a.mux.HandleFunc("/api/track/workspaces/{id}/restore", a.trackRestoreWorkspace())
	// B39.23 — the session's Track workspace's webhooks: register one, remove one. See track_webhooks.go.
	a.mux.HandleFunc("/api/track/webhooks", a.trackCreateWebhook())
	a.mux.HandleFunc("/api/track/webhooks/{id}", a.trackDeleteWebhook())
	a.mux.HandleFunc("/api/docs/spaces", a.requireSession(a.docsSpaces()))

	// Docs Tier-1 id-routes: space detail, page list, page detail. These take ids
	// (client input), so the upstream path is BUILT from a validated segment, not
	// pinned to a literal — and they use the PLAIN proxy path so a genuine 404
	// stays a 404 (proxyGated would launder it into "capability off"; its doc
	// comment flags exactly this case). Upstream scopes each id to the workspace by
	// the session user's membership + View tier; a 403/404 passes through honestly.
	// The page LIST projects away the heavy `content`/`content_text` fields (see
	// docsPageList) — a tree view has no business transferring whole documents.
	// ASK-AI. The first browser-reachable AI control in this product — see docs_ai.go, and
	// docs_ai_test.go for why this route's 503 must stay distinguishable from the BFF's own.
	// Registered ABOVE the id-routes only for reading order; ServeMux prefers the more specific
	// literal regardless, so `/api/docs/ai/ask` can never be taken for a `{spaceID}` of "ai".
	a.mux.HandleFunc("/api/docs/ai/ask", a.docsAskAI())
	// SEARCH. Registered next to ask-AI because it is the other half of the same W1.7 scope — the
	// two AI features that need no editor — and above the id-routes for the same reading-order
	// reason. It is NOT an /ai/ path: Docs mounts search in its own package and its semantic half
	// is one of two sources inside it. See docs_search.go for the two parameters this route
	// refuses rather than forwards, and for what the response cannot say about that half.
	a.mux.HandleFunc("/api/docs/search", a.docsSearch())
	// SUMMARISE. The third W1.7 control that needs no editor, and the FIRST one whose cost lands
	// on a page rather than on the workspace at large. It is deliberately NOT `/api/docs/ai/…`:
	// upstream is one transform route with four actions, and this BFF exposes exactly one of them,
	// on the page it is billed to — so the address names the page, and the action is a constant in
	// docs_ai.go rather than something a caller can pick. Its OWN prefix (`/api/docs/pages/…`)
	// carries no {spaceID}, because the upstream operation takes no space: an id here that the
	// upstream never sees would be decoration a reader could mistake for a scope.
	a.mux.HandleFunc("/api/docs/pages/{pageID}/summarize", a.docsSummarizePage())
	// B2.3 — shorten / lengthen / fix grammar on the editor's selection. See docs_ai.go.
	a.mux.HandleFunc("/api/docs/pages/{pageID}/rewrite", a.docsRewriteSelection())
	a.mux.HandleFunc("/api/docs/pages/{pageID}/write", a.docsWriteWithAI())

	// TRANSLATE. The fourth W1.7 control, and the second whose cost lands on a page. Same address
	// shape and same reasons as summarise above — the page is in the path because that is what the
	// charge binds to, and no {spaceID} because the upstream operation takes no space.
	//
	// ⚠ IT IS A SEPARATE UPSTREAM ROUTE, NOT A FIFTH TRANSFORM ACTION. talyvor-docs registers
	// `/workspaces/{wsID}/ai/translate` beside `/ai/transform` (internal/ai/handler.go#Handler.Mount)
	// and it takes a `language` the other four do not, so it cannot be folded into the fixed-action
	// constant summarise uses.
	a.mux.HandleFunc("/api/docs/pages/{pageID}/translate", a.docsTranslatePage())

	// SUGGEST-TITLE. The sixth W1.7 control, the third whose cost lands on a page, and the FIRST
	// whose output is meant to be written back — into `title`, a column of its own, so it does not
	// touch the `content_text` question that still blocks shorter/longer/grammar. Same address
	// shape and same reasons as its two neighbours above.
	//
	// ⚠ IT IS A SEPARATE UPSTREAM ROUTE, LIKE TRANSLATE: talyvor-docs registers
	// `/workspaces/{wsID}/ai/suggest-title` beside `/ai/transform`, and it binds `content` where
	// every neighbour binds `text`. See docs_ai.go#docsSuggestTitleBody for the measurement.
	//
	// ⚠ IT SUGGESTS AND DOES NOT APPLY. The write is the existing PATCH on the page route below.
	a.mux.HandleFunc("/api/docs/pages/{pageID}/suggest-title", a.docsSuggestTitlePage())

	// CHANGELOG GENERATION. The fifth W1.7 control, and the ONE the item's own list gets wrong:
	// it names changelog generation among eight "metered Lens calls". MEASURED, it reaches Lens
	// never — it groups Track issues by label. What it spends is not money but a durable,
	// publishable ROW, which is why its refusal is about having something to generate FROM rather
	// than about not spending. See docs_changelog.go.
	//
	// ⚠ ITS ADDRESS IS SPACE-SCOPED, ALONE AMONG THE FIVE. Ask/search/summarise/translate are all
	// workspace-scoped upstream; Docs gates this one with pageEnf on {pageID} inside {spaceID}
	// (internal/changelog/handler.go#Handler.Mount), so both ids are real scope here and not
	// decoration. Registered above the id-routes for reading order only — ServeMux prefers the
	// longer pattern regardless, so this can never be taken for a page-detail request.
	a.mux.HandleFunc("/api/docs/spaces/{spaceID}/pages/{pageID}/changelog/generate",
		a.docsChangelogGenerate())

	a.mux.HandleFunc("/api/docs/spaces/{spaceID}", a.requireSession(a.docsSpaceDetail()))
	a.mux.HandleFunc("/api/docs/spaces/{spaceID}/pages", a.requireSession(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			a.docsCreatePage()(w, r)
			return
		}
		a.docsPageList()(w, r)
	}))
	// B18.27 — pinned pages, kept by Docs so they follow the person. See docs_pins.go.
	a.mux.HandleFunc("/api/docs/pins", a.docsPins())
	a.mux.HandleFunc("/api/docs/membership", a.docsMembership()) // B27.15 — see docs_membership.go
	a.mux.HandleFunc("/api/docs/spaces/{spaceID}/pages/{pageID}/pin", a.docsPagePin())
	a.mux.HandleFunc("/api/docs/spaces/{spaceID}/pages/{pageID}/export", a.docsExportPage()) // B29.30 — see docs_export.go
	// B28.447 — a page shared as a link a stranger reads signed out, and the page's live-edit socket. See docs_share.go
	// and docs_collab.go.
	a.mux.HandleFunc("/api/docs/spaces/{spaceID}/pages/{pageID}/share", a.docsSharePageLink())
	a.mux.HandleFunc("/api/public/docs/{token}", a.publicDocsShare())
	// B44.1 — talyvor.com's waitlist: anyone joins, only the operator reads it. See waitlist.go.
	a.mux.HandleFunc("/api/waitlist", a.handleWaitlist)
	a.mux.Handle("/docs/s/{token}", a.docsSharePage())
	a.mux.HandleFunc("/api/docs/collab/{pageID}/ws", a.docsCollab())
	// B28.450 — a page shared with a team, and who is on the team. See docs_teams.go.
	a.mux.HandleFunc("/api/docs/teams", a.docsTeams())
	a.mux.HandleFunc("/api/docs/teams/{teamID}/members/{memberID}", a.docsTeamMember())
	a.mux.HandleFunc("/api/docs/spaces/{spaceID}/pages/{pageID}/permissions", a.docsPagePermissions())
	// B39.24 — the session's Docs workspace's webhooks, and asking for a page's approval. See docs_webhooks.go.
	a.mux.HandleFunc("/api/docs/webhooks", a.docsWebhooks())
	a.mux.HandleFunc("/api/docs/webhooks/{id}", a.docsDeleteWebhook())
	a.mux.HandleFunc("/api/docs/webhooks/{id}/rotate", a.docsRotateWebhook()) // B39.25
	a.mux.HandleFunc("/api/docs/email-branding", a.docsEmailBranding())       // B39.34 — see docs_branding.go
	a.mux.HandleFunc("/api/docs/spaces/{spaceID}/pages/{pageID}/approval", a.docsRequestApproval())
	a.mux.HandleFunc("/api/docs/spaces/{spaceID}/pages/{pageID}", a.requireSession(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPatch {
			a.docsUpdatePage()(w, r)
			return
		}
		a.docsPageDetail()(w, r)
	}))

	// Key management (shared-unblock PR). GET lists by prefix — Lens's list shape
	// carries no secret (KeyHash is json:"-" upstream). POST is THE BFF'S FIRST
	// WRITE PATH: it mints a credential and deliberately returns it exactly once.
	// See keys.go for the CSRF posture (Lax + strict same-Origin) and the
	// no-store / never-logged discipline around that one response.
	// ── THE OPERATOR SURFACE ──────────────────────────────────────────────────────────────────
	// Cross-tenant reads, behind requireOperator (NOT requireTenant — see operator.go for why the
	// workspace resolver is never asked here rather than given a bypass).
	//
	// ⚠ ONE PREFIX, ONE GATE. Every operator route hangs off /api/admin/ and every one of them goes
	// through requireOperator. Adding edge-infra's health endpoints later is a new pattern under
	// this prefix with the same wrapper — no restructuring, and no route can be added to the
	// operator surface without passing the boundary, because the prefix and the gate are applied
	// together here.
	// B18.25 — the operator screen: every workspace's spend, held LENS and last activity. See operator_workspaces.go.
	a.mux.HandleFunc("/api/admin/workspaces", onlyMethod(http.MethodGet, a.requireOperator(a.handleOperatorWorkspaces)))
	a.mux.HandleFunc("/api/admin/billing/purchases", a.requireOperator(a.adminNotWired))
	a.mux.HandleFunc("/api/admin/economy/flags", a.requireOperator(a.adminNotWired))
	a.mux.HandleFunc("/api/admin/keel/findings", a.requireOperator(a.adminNotWired))
	a.mux.HandleFunc("/api/admin/held-mints", a.requireOperator(a.adminNotWired))
	a.mux.HandleFunc("/api/admin/distill/attribution", a.requireOperator(a.adminNotWired))
	// B20.12 — the marketplace review queue, on Lens's moderator key. See market_review.go.
	a.mux.HandleFunc("/api/admin/marketplace/review", onlyMethod(http.MethodGet, a.requireOperator(a.handleMarketReviewQueue)))
	a.mux.HandleFunc("/api/admin/marketplace/listings/{id}/approve", onlyMethod(http.MethodPost, a.requireOperator(a.handleMarketApprove)))
	a.mux.HandleFunc("/api/admin/marketplace/listings/{id}/takedown", onlyMethod(http.MethodPost, a.requireOperator(a.handleMarketTakedown)))
	// B27.19 — parked marketplace uses, read on the operator read key and retried on the moderator key. See market_parked.go.
	a.mux.HandleFunc("/api/admin/marketplace/parked-uses", onlyMethod(http.MethodGet, a.requireOperator(a.handleParkedUses)))
	a.mux.HandleFunc("/api/admin/marketplace/parked-uses/{id}/retry", onlyMethod(http.MethodPost, a.requireOperator(a.handleParkedUseRetry)))
	// B27.29 — the operator trail: every action above, who took it and when (operator_audit.go).
	a.mux.HandleFunc("/api/admin/operator-audit", onlyMethod(http.MethodGet, a.requireOperator(a.handleOperatorAudit)))
	a.mux.HandleFunc("/api/admin/operator-audit/export", onlyMethod(http.MethodGet, a.requireOperator(a.handleOperatorAuditExport)))
	// B32.63 — the Tax page: rates, registrations, a quarter's tax and the platform report (operator_tax.go).
	a.mux.HandleFunc("/api/admin/tax/status", onlyMethod(http.MethodGet, a.requireOperator(a.handleTaxStatus)))
	a.mux.HandleFunc("/api/admin/tax/rates", onlyMethod(http.MethodGet, a.requireOperator(a.handleTaxRates)))
	a.mux.HandleFunc("/api/admin/tax/rates/import", onlyMethod(http.MethodPost, a.requireOperator(a.handleTaxRatesImport)))
	a.mux.HandleFunc("/api/admin/tax/registrations", onlyGetOrPost(a.requireOperator(a.handleTaxRegistrations)))
	a.mux.HandleFunc("/api/admin/tax/return", onlyMethod(http.MethodGet, a.requireOperator(a.handleTaxReturn)))
	a.mux.HandleFunc("/api/admin/platform-reports", onlyGetOrPost(a.requireOperator(a.handlePlatformReports)))
	// B30.104 — the Compliance page: the daily reconciliation and the safeguarding view (operator_reconciliation.go).
	a.mux.HandleFunc("/api/admin/reconciliation", onlyMethod(http.MethodGet, a.requireOperator(a.handleReconciliation)))
	a.mux.HandleFunc("/api/admin/safeguarding", onlyMethod(http.MethodGet, a.requireOperator(a.handleSafeguarding)))

	// W4.6.1 step 3 — STREAMING inference to the browser. Its own handler rather than `forward`
	// because forward is GET-only, sets Accept: application/json, io.Copy's without a Flush, and
	// runs on a client whose 10s whole-exchange Timeout truncates body reads. {provider} is a
	// closed allowlist checked before any upstream call.
	a.mux.HandleFunc("/api/ai/stream/{provider}/{rest...}", a.handleAIStream())
	// B18.58 — which of those providers this deployment's Lens holds a key for (providers.go).
	a.mux.HandleFunc("/api/ai/providers", a.handleAIProviders())
	// B18.24 — a document the chat attaches, up to 25 MB, stored in Lens for the chat to reference by id.
	// B28.380 — and listed (GET), and one deleted for good (DELETE /api/documents/{id}).
	a.mux.HandleFunc("/api/documents", a.requireTenant(a.handleDocuments))
	a.mux.HandleFunc("/api/documents/{id}", a.requireTenant(a.handleDocumentDelete))
	// B23.12 — the chat's thumbs-down: Lens removes the answer marked wrong. See feedback.go.
	a.mux.HandleFunc("/api/ai/feedback", a.requireTenant(a.handleAIFeedback))
	// B28.349 — Chat asks what the agents spent through Lens's wallet MCP tools, read-only ones only. See chat_tools.go.
	a.mux.HandleFunc("/api/chat/tools", a.requireTenant(a.handleChatTools))
	a.mux.HandleFunc("/api/chat/tools/call", a.requireTenant(a.handleChatToolCall))
	// B28.122 — the person's own MCP connectors: their tools listed, and a call the model made run. See chat_connectors.go.
	a.mux.HandleFunc("/api/chat/connectors/tools", a.requireSession(a.handleConnectorTools))
	a.mux.HandleFunc("/api/chat/connectors/call", a.requireSession(a.handleConnectorCall))
	// B28.370 — the prompt library: the workspace's named prompts in Lens, listed and saved. See chat_prompts.go.
	a.mux.HandleFunc("/api/chat/prompts", a.requireTenant(a.handleChatPrompts))
	// B28.365 — the person's history, sealed in their browser, synced across their devices when they turn it on.
	a.mux.HandleFunc("/api/chat/history-sync", a.requireTenant(a.handleChatHistorySync))
	// B28.127 — a chat shared as a link a stranger reads signed out, until it is turned off. See chat_shares.go.
	a.mux.HandleFunc("/api/chat/shares", a.requireTenant(a.handleChatShares))
	a.mux.HandleFunc("/api/chat/shares/{id}", a.requireTenant(a.handleChatShareRevoke))
	// B40.12 — talking to Talyvor in Chat: the recording transcribed and the answer spoken, through Lens. See chat_voice.go.
	a.mux.HandleFunc("/api/chat/voice/transcriptions", a.requireTenant(a.handleVoiceTranscription))
	a.mux.HandleFunc("/api/chat/voice/speech", a.requireTenant(a.handleVoiceSpeech))
	// B68.71 — Talyvor Chat's devices and delivery for the phone, the person's own session only. See chat_devices.go.
	a.mux.HandleFunc("/api/chat/devices/challenge", a.requireChatPerson(a.chatPost("/v1/chat/devices/challenge", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/chat/devices", a.requireChatPerson(chatGetOrPost(a.chatGet("/v1/chat/devices"), a.chatPost("/v1/chat/devices", chatDeviceBodyMax)), http.MethodGet, http.MethodPost))
	a.mux.HandleFunc("/api/chat/devices/{deviceID}/revoke", a.requireChatPerson(a.chatPost("/v1/chat/devices/{deviceID}/revoke", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/chat/devices/{deviceID}/key-packages", a.requireChatPerson(a.chatPost("/v1/chat/devices/{deviceID}/key-packages", chatKeyPackagesBodyMax), http.MethodPost))
	// B50.75 — a device's own session with Lens (B50.73), its token sent on every call naming the device.
	a.mux.HandleFunc("/api/chat/devices/{deviceID}/session/challenge", a.requireChatPerson(a.chatPost("/v1/chat/devices/{deviceID}/session/challenge", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/chat/devices/{deviceID}/session", a.requireChatPerson(a.chatPost("/v1/chat/devices/{deviceID}/session", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/chat/devices/{deviceID}/welcomes", a.requireChatPerson(a.chatGet("/v1/chat/devices/{deviceID}/welcomes", "after"), http.MethodGet))
	a.mux.HandleFunc("/api/chat/people/{userID}/devices", a.requireChatPerson(a.chatGet("/v1/chat/people/{userID}/devices"), http.MethodGet))
	a.mux.HandleFunc("/api/chat/people/{userID}/key-packages/claim", a.requireChatPerson(a.chatPost("/v1/chat/people/{userID}/key-packages/claim", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/chat/groups", a.requireChatPerson(a.chatPost("/v1/chat/groups", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/messages", a.requireChatPerson(chatGetOrPost(
		a.chatGet("/v1/chat/groups/{groupID}/messages", "device_id", "after", "limit"), a.chatPost("/v1/chat/groups/{groupID}/messages", chatMessageBodyMax)), http.MethodGet, http.MethodPost))
	// B68.56 — a browser linked as a chat device by the person's phone (Lens B68.55). See chat_web_pairing.go.
	a.mux.HandleFunc("/api/chat/web-pairings", a.requireChatPerson(a.chatWebPairing, http.MethodPost))
	a.mux.HandleFunc("/api/chat/web-pairings/{pairingID}", a.requireChatPerson(a.chatWebPairingRead, http.MethodGet))
	a.mux.HandleFunc("/api/chat/web-pairings/{pairingID}/approve", a.requireChatPerson(a.chatWebPairingApprove, http.MethodPost))
	// B68.98 — Sign in with Talyvor's asks for the phone that scanned one (Lens B68.58, cmd/lens/sign_in_handler.go): what
	// the site asks for, the phone's chat device's signed yes byte for byte, and Cancel. The person's own session only.
	a.mux.HandleFunc("/api/signin/requests/{requestID}", a.requireChatPerson(a.chatGet("/v1/signin/requests/{requestID}"), http.MethodGet))
	a.mux.HandleFunc("/api/signin/requests/{requestID}/approve", a.requireChatPerson(a.chatPost("/v1/signin/requests/{requestID}/approve", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/signin/requests/{requestID}/refuse", a.requireChatPerson(a.chatPost("/v1/signin/requests/{requestID}/refuse", chatSmallBodyMax), http.MethodPost))
	// B68.107 — Connect an agent from the phone's scanned code (Lens B68.60): read it, then connect it signed. The person's
	// own session and workspace only. See agent_connects.go.
	a.mux.HandleFunc("/api/agent-connects/read", agentConnectNoStore(a.requireChatPerson(a.agentConnectRead, http.MethodPost)))
	a.mux.HandleFunc("/api/agent-connects", agentConnectNoStore(a.requireChatPerson(a.agentConnect, http.MethodPost)))
	// B68.108 — a listing shared in a chat, its card and Hire (Lens B68.62). The person's own session and workspace
	// only. See market_chat_shares.go.
	a.mux.HandleFunc("/api/marketplace/shares", marketShareNoStore(a.requireChatPerson(a.marketShare, http.MethodPost)))
	a.mux.HandleFunc("/api/marketplace/shares/{ref}", marketShareNoStore(a.requireChatPerson(a.marketShareCard, http.MethodGet)))
	a.mux.HandleFunc("/api/marketplace/shares/{ref}/use", marketShareNoStore(a.requireChatPerson(a.marketShareUse, http.MethodPost)))
	// B68.89 — Sign in with Talyvor: the page a site sends the browser to waits here with no session, and a business's
	// owner registers, lists and removes its sites (Lens B68.58). See signin_sites.go.
	a.mux.HandleFunc("/api/public/signin/wait", a.publicSignInWait)
	a.mux.HandleFunc("/api/signin-sites", a.requireTenant(a.handleSignInSites))
	a.mux.HandleFunc("/api/signin-sites/{siteID}", a.requireTenant(a.handleSignInSite))
	// B68.73 — Talyvor Chat's sealed backup for the phone, the person's own session only. See chat_backup.go.
	a.mux.HandleFunc("/api/chat/backup", a.requireChatPerson(a.handleChatBackup, http.MethodPut, http.MethodGet, http.MethodDelete))
	// B68.75 — Talyvor Chat's media store (see chat_media.go) and people (Lens B68.23: my handle, finding someone,
	// contacts and blocks) for the phone, the person's own session only.
	a.mux.HandleFunc("/api/chat/media", a.requireChatPerson(a.handleChatMediaUpload, http.MethodPost))
	a.mux.HandleFunc("/api/chat/media/{mediaID}", a.requireChatPerson(a.handleChatMediaFetch, http.MethodGet))
	a.mux.HandleFunc("/api/chat/me", a.requireChatPerson(chatGetOrPost(a.chatGet("/v1/chat/me"), a.chatSend(http.MethodPut, "/v1/chat/me", chatSmallBodyMax)), http.MethodGet, http.MethodPut))
	a.mux.HandleFunc("/api/chat/people/find", a.requireChatPerson(a.chatPost("/v1/chat/people/find", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/chat/contacts", a.requireChatPerson(chatGetOrPost(a.chatGet("/v1/chat/contacts"), a.chatPost("/v1/chat/contacts", chatSmallBodyMax)), http.MethodGet, http.MethodPost))
	a.mux.HandleFunc("/api/chat/contacts/{personID}/accept", a.requireChatPerson(a.chatPost("/v1/chat/contacts/{personID}/accept", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/chat/contacts/{personID}/decline", a.requireChatPerson(a.chatPost("/v1/chat/contacts/{personID}/decline", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/chat/blocks", a.requireChatPerson(a.chatPost("/v1/chat/blocks", chatSmallBodyMax), http.MethodPost))
	a.mux.HandleFunc("/api/chat/blocks/{personID}", a.requireChatPerson(a.chatSend(http.MethodDelete, "/v1/chat/blocks/{personID}", chatSmallBodyMax), http.MethodDelete))
	// B68.82 — Talyvor Chat's calls, and a chat device's call and push tokens, for the phone. See chat_calls.go.
	a.mux.HandleFunc("/api/chat/calls", a.requireChatPerson(chatCallsOff(chatGetOrPost(
		a.chatGet("/v1/chat/calls"), a.chatPost("/v1/chat/calls", chatSmallBodyMax))), http.MethodGet, http.MethodPost))
	a.mux.HandleFunc("/api/chat/calls/{callID}/join", a.requireChatPerson(chatCallsOff(a.chatPost("/v1/chat/calls/{callID}/join", chatSmallBodyMax)), http.MethodPost))
	a.mux.HandleFunc("/api/chat/calls/{callID}/end", a.requireChatPerson(chatCallsOff(a.chatPost("/v1/chat/calls/{callID}/end", chatSmallBodyMax)), http.MethodPost))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/calls", a.requireChatPerson(chatCallsOff(a.chatGet("/v1/chat/groups/{groupID}/calls", "device_id")), http.MethodGet))
	a.mux.HandleFunc("/api/chat/devices/{deviceID}/voip", a.requireChatPerson(chatCallsOff(a.chatSend(http.MethodPut, "/v1/chat/devices/{deviceID}/voip", chatSmallBodyMax)), http.MethodPut))
	a.mux.HandleFunc("/api/chat/devices/{deviceID}/push", a.requireChatPerson(a.chatSend(http.MethodPut, "/v1/chat/devices/{deviceID}/push", chatPushBodyMax), http.MethodPut))
	a.mux.HandleFunc("/api/chat/devices/{deviceID}/muted", a.requireChatPerson(a.chatSend(http.MethodPut, "/v1/chat/devices/{deviceID}/muted", chatMutedBodyMax), http.MethodPut))
	// B68.84 — Talyvor Chat's groups, admins, invite links and agents for the phone. See chat_groups.go.
	a.mux.HandleFunc("/api/chat/groups/{groupID}", a.requireChatPerson(chatCallsOff(a.chatGet("/v1/chat/groups/{groupID}", "device_id")), http.MethodGet))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/devices", a.requireChatPerson(chatCallsOff(a.chatGet("/v1/chat/groups/{groupID}/devices", "device_id")), http.MethodGet))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/events", a.requireChatPerson(chatCallsOff(a.chatGet("/v1/chat/groups/{groupID}/events", "device_id", "after")), http.MethodGet))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/roles", a.requireChatPerson(chatCallsOff(a.chatPost("/v1/chat/groups/{groupID}/roles", chatSmallBodyMax)), http.MethodPost))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/profile", a.requireChatPerson(chatCallsOff(a.chatSend(http.MethodPut, "/v1/chat/groups/{groupID}/profile", chatProfileBodyMax)), http.MethodPut))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/agents", a.requireChatPerson(chatCallsOff(a.chatPost("/v1/chat/groups/{groupID}/agents", chatSmallBodyMax)), http.MethodPost))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/agents/{agentID}", a.requireChatPerson(chatCallsOff(a.chatSend(http.MethodPut, "/v1/chat/groups/{groupID}/agents/{agentID}", chatSmallBodyMax)), http.MethodPut)) // B68.103
	a.mux.HandleFunc("/api/chat/groups/{groupID}/invites", a.requireChatPerson(chatCallsOff(chatGetOrPost(
		a.chatGet("/v1/chat/groups/{groupID}/invites", "device_id"), a.chatPost("/v1/chat/groups/{groupID}/invites", chatSmallBodyMax))), http.MethodGet, http.MethodPost))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/invites/{inviteID}", a.requireChatPerson(chatCallsOff(a.chatDelete("/v1/chat/groups/{groupID}/invites/{inviteID}", "device_id")), http.MethodDelete))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/join-requests", a.requireChatPerson(chatCallsOff(a.chatGet("/v1/chat/groups/{groupID}/join-requests", "device_id")), http.MethodGet))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/join-requests/{requestID}/decline", a.requireChatPerson(chatCallsOff(a.chatPost("/v1/chat/groups/{groupID}/join-requests/{requestID}/decline", chatSmallBodyMax)), http.MethodPost))
	a.mux.HandleFunc("/api/chat/invites/open", a.requireChatPerson(chatCallsOff(a.chatPost("/v1/chat/invites/open", chatSmallBodyMax)), http.MethodPost))
	a.mux.HandleFunc("/api/chat/invites/join", a.requireChatPerson(chatCallsOff(a.chatPost("/v1/chat/invites/join", chatSmallBodyMax)), http.MethodPost))
	// B68.101 — gift drops in a group for the phone (Lens B68.42), the person's own session only. See chat_gift_drops.go.
	a.mux.HandleFunc("/api/chat/groups/{groupID}/gifts/challenge", a.requireChatPerson(a.chatGiftDrop(true), http.MethodPost))
	a.mux.HandleFunc("/api/chat/groups/{groupID}/gifts", a.requireChatPerson(a.chatGiftDrop(false), http.MethodPost))
	a.mux.HandleFunc("/api/chat/gifts/{dropID}", a.requireChatPerson(a.chatGet("/v1/chat/gifts/{dropID}"), http.MethodGet))
	a.mux.HandleFunc("/api/chat/gifts/{dropID}/claim", a.requireChatPerson(a.chatQuery(http.MethodPost, "/v1/chat/gifts/{dropID}/claim"), http.MethodPost))
	// B58.10 — "Hey Taly"'s voice key for a signed-in phone, so the app ships none. See voice_key.go.
	a.mux.HandleFunc("/api/voice/key", a.requireTenant(a.handleVoiceKey))
	a.mux.HandleFunc("/api/public/chats/{token}", a.publicChatShare())
	a.mux.Handle("/share/{token}", a.sharePage())

	// W4.6.1 step 6 — THE MODEL CATALOG, so the chat screen can offer what this DEPLOYMENT serves
	// rather than a list someone typed into the front end.
	//
	// ⚠ THE ALTERNATIVE WAS A HARDCODED LIST AND IT IS THE FAILURE MODE THIS PROJECT KEEPS FINDING:
	// a front end that documents a set the server does not have. Lens's `/v1/catalog/models` is the
	// declared single source of truth for provider, pricing, capabilities and context, and it is
	// read-only introspection — its own comment says pricing should be "transparent, not hidden".
	//
	// ⚠ AND THE SCREEN DOES NOT SHOW ALL OF IT. Lens's STREAMING dispatch is
	// `if provider == "openai" { ServeOpenAI } else { ServeAnthropic }`, so a model whose provider
	// is neither would be streamed through a parser written for a different wire format. The
	// narrowing is done in the browser, next to the parser whose limits cause it, and it is stated
	// on screen. This route passes the catalog through UNFILTERED — a proxy that quietly returned a
	// subset would make the deployment's real catalog unreadable from here, and the next surface
	// that wants it (pricing, tiers) would inherit a filter it never asked for.
	a.mux.HandleFunc("/api/models", a.proxyFixed("/v1/catalog/models"))
	// B10.5 — the models a provider lists that Lens cannot price yet: never offered, never free,
	// shown on Features until a person confirms the price.
	a.mux.HandleFunc("/api/models/waiting", a.proxyFixed("/v1/catalog/discovered"))

	a.mux.HandleFunc("/api/keys", a.requireTenant(a.handleKeys))
	// Revoke. A separate id-route rather than a DELETE on the collection: the collection has no
	// meaning to delete, and ServeMux prefers the more specific pattern, so /api/keys keeps its
	// GET, POST surface unchanged.
	a.mux.HandleFunc("/api/keys/{id}", a.requireTenant(a.handleKeyByID))

	// The cross-tenant sharing choice — ONE route for both the signup prompt and the settings
	// control, so the two screens cannot drift into disagreeing about what is stored. A workspace
	// is created DECLINED and the person is asked whether to turn sharing on, so nobody's answers
	// can be served to another company before they have been told. See tenant.go.
	a.mux.HandleFunc("/api/pooling", a.requireTenant(a.handlePoolingChoice))
	// DOCUMENT CONVERSION (distill) — the disclosure's control and evidence. Lens defaults every
	// workspace to distill_policy='always', so this is already happening to every customer; the
	// route to stop it has been live and uncalled. Same posture as /api/pooling: session-gated,
	// same-Origin on the write, key attached server-side, and the response states what Lens
	// RECORDED. See distill.go — distill_poolable is deliberately NOT exposed here.
	a.mux.HandleFunc("/api/distill", a.requireTenant(a.handleDistill))
	// B8.2 — the Features screen: every capability setting on the workspace (read), and the two
	// switches Lens already had a route for and nothing called. See features.go.
	a.mux.HandleFunc("/api/features", a.requireTenant(a.handleFeatures))
	// B59.38 — which areas the workspace has; the phone shows an area only when it is listed. See workspace_areas.go.
	a.mux.HandleFunc("/api/workspace/areas", a.requireTenant(a.handleWorkspaceAreas))
	// B61.8 — your accounts, the session moving to another of them, and opening another. See accounts.go.
	a.mux.HandleFunc("/api/accounts", a.requireSession(a.handleAccounts))
	a.mux.HandleFunc("/api/accounts/switch", a.requireSession(a.handleAccountSwitch))
	a.mux.HandleFunc("/api/workspace/account", a.requireTenant(a.handleWorkspaceAccount))                              // B59.10 — the type and kind of money. See workspace_account.go.
	a.mux.HandleFunc("/api/workspace/account/money-kind", a.requireTenant(a.handleWorkspaceMoneyKind(false)))          // B59.12 — changing it, signed
	a.mux.HandleFunc("/api/workspace/account/money-kind/challenge", a.requireTenant(a.handleWorkspaceMoneyKind(true))) // B59.12
	// B59.28 — help and complaints, closing the account and the workspace's data. See workspace_requests.go.
	a.mux.HandleFunc("/api/workspace/requests", a.requireTenant(a.handleWorkspaceRequests))
	// B61.38 — Help is a chat, answered by AI on Talyvor's own key, with the team one press away (help_chat.go).
	a.mux.HandleFunc("/api/help/chat", a.requireTenant(a.handleHelpChat))
	a.mux.HandleFunc("/api/help/ask", a.requireTenant(a.handleHelpAsk))
	a.mux.HandleFunc("/api/help/team", a.requireTenant(a.handleHelpTeam))
	a.mux.HandleFunc("/api/workspace/requests/{id}/export", a.requireTenant(a.handleWorkspaceRequestExport))
	a.mux.HandleFunc("/api/workspace/business", a.requireTenant(a.handleWorkspaceBusiness)) // B59.31 — a Business workspace's company details and people with control. See workspace_business.go.
	a.mux.HandleFunc("/api/features/tare", a.requireTenant(a.handleFeatureTare))
	a.mux.HandleFunc("/api/features/cost-optimize-routing", a.requireTenant(a.handleFeatureCostRouting))
	// B11.2 — the shared-conversions switch Lens had and nothing called, and Tare's recorded savings.
	a.mux.HandleFunc("/api/features/distill-poolable", a.requireTenant(a.handleFeatureDistillPoolable))
	a.mux.HandleFunc("/api/features/tare-savings", a.requireTenant(a.handleFeatureTareSavings))
	// B18.22 — the switches Lens had and the screen lacked: detection, request logging, a spending limit.
	a.mux.HandleFunc("/api/features/guardrails", a.requireTenant(a.handleFeatureGuardrails))
	a.mux.HandleFunc("/api/features/logging", a.requireTenant(a.handleFeatureLogging))
	a.mux.HandleFunc("/api/features/budget", a.requireTenant(a.handleFeatureBudget))
	// B18.55 — the pattern-mining switch, now that Lens says whether a workspace is opted in (B18.54).
	a.mux.HandleFunc("/api/features/pattern-mining", a.requireTenant(a.handleFeaturePatternMining))
	// B27.37 — the Tare prose model's opt-in (talyvor-lens B27.35), beside the Tare policy.
	a.mux.HandleFunc("/api/features/tare-model", a.requireTenant(a.handleFeatureTareModel))
	// B27.38 — whether Talyvor may learn from this workspace's prose (talyvor-lens B27.36), its own switch.
	a.mux.HandleFunc("/api/features/tare-training", a.requireTenant(a.handleFeatureTareTraining))
	// B28.364 — the model Lens recommends for a question's size, behind Chat's cheaper-model hint. See routing.go.
	a.mux.HandleFunc("/api/routing/recommendation", a.requireTenant(a.handleRoutingRecommendation))
	// B21.4 — what the workspace has stored, deleting it, and asking Talyvor to delete everything.
	// See stored_answers.go.
	a.mux.HandleFunc("/api/features/stored-answers", a.requireTenant(a.handleStoredAnswers))
	a.mux.HandleFunc("/api/features/stored-answers/delete", a.requireTenant(a.handleStoredAnswersDelete))
	a.mux.HandleFunc("/api/features/deletion-requests", a.requireTenant(a.handleDeletionRequests))
	// B46.16 — the workspace's name, asked at sign-up and shown in the sidebar. See workspace_name.go.
	a.mux.HandleFunc("/api/workspace/name", a.requireTenant(a.handleWorkspaceName))
	// B52.36 — invite links into the workspace, who joined by one, and accepting one. See workspace_members.go.
	a.mux.HandleFunc("/api/workspace/member-invites", a.requireTenant(a.handleMemberInvites))
	a.mux.HandleFunc("/api/workspace/member-invites/{id}", a.requireTenant(a.handleMemberInvite))
	a.mux.HandleFunc("/api/workspace/members", a.requireTenant(a.handleWorkspaceMembers))
	a.mux.HandleFunc("/api/workspace/members/{id}", a.requireTenant(a.handleWorkspaceMember))
	a.mux.HandleFunc("/api/invites/preview", a.requireSession(a.handleInvitePreview))
	a.mux.HandleFunc("/api/invites/accept", a.requireSession(a.handleInviteAccept))
	// B28.70 — the owner's roles, and proving an email a role was given to (workspace_roles.go).
	a.mux.HandleFunc("/api/workspace/roles", a.requireTenant(a.handleWorkspaceRoles))
	a.mux.HandleFunc("/api/roles", a.requireSession(a.handleRoles))
	a.mux.HandleFunc("/api/roles/email/code", a.requireSession(a.handleRoleEmailCode))
	a.mux.HandleFunc("/api/roles/email/check", a.requireSession(a.handleRoleEmailCheck))
	// B28.40 — a Business account's second approver, and the challenge setting it is signed over (second_approver.go).
	a.mux.HandleFunc("/api/workspace/second-approver", a.requireTenant(a.handleSecondApprover(false)))
	a.mux.HandleFunc("/api/workspace/second-approver/challenge", a.requireTenant(a.handleSecondApprover(true)))
	// B19.4 — the Agent Bank: agents, their balances and rules, payments between them, and the
	// approvals inbox. See agent_bank.go.
	a.mux.HandleFunc("/api/agents", a.requireTenant(a.handleAgents))
	a.mux.HandleFunc("/api/agents/approvals", a.requireTenant(a.handleAgentApprovals))
	a.mux.HandleFunc("/api/agents/approvals/{id}/approve", a.requireTenant(a.handleAgentDecision("approve")))
	a.mux.HandleFunc("/api/agents/approvals/{id}/deny", a.requireTenant(a.handleAgentDecision("deny")))
	a.mux.HandleFunc("/api/payment-proofs/{id}", a.requireTenant(a.handlePaymentProof)) // B62.3
	// B19.10 — approvals with Face ID and a push on the phone (Lens B19.16 keeps the passkeys and subscriptions).
	a.mux.HandleFunc("/api/agents/approvals/{id}/challenge", a.requireTenant(a.handleApprovalChallenge))
	a.mux.HandleFunc("/api/agents/passkeys", a.requireTenant(a.handlePasskeys))
	a.mux.HandleFunc("/api/agents/passkeys/challenge", a.requireTenant(a.handlePasskeyChallenge))
	a.mux.HandleFunc("/api/agents/keys/enrolments", a.requireTenant(a.handleKeyEnrolments))
	a.mux.HandleFunc("/api/agents/keys/enrolments/{id}", a.requireTenant(a.handleKeyEnrolment))
	a.mux.HandleFunc("/api/agents/keys/enrolments/{id}/challenge", a.requireTenant(a.handleKeyEnrolmentAction("challenge")))
	a.mux.HandleFunc("/api/agents/keys/enrolments/{id}/approve", a.requireTenant(a.handleKeyEnrolmentAction("approve")))
	a.mux.HandleFunc("/api/agents/keys/enrolments/{id}/decline", a.requireTenant(a.handleKeyEnrolmentAction("decline")))
	// B55.54 — a recovery code, and a key back when every key of the workspace was removed (Lens B55.48).
	a.mux.HandleFunc("/api/agents/keys/recovery-code/challenge", a.requireTenant(a.handleRecoveryCode("/challenge")))
	a.mux.HandleFunc("/api/agents/keys/recovery-code", a.requireTenant(a.handleRecoveryCode("")))
	a.mux.HandleFunc("/api/agents/keys/recover", a.requireTenant(a.handleKeyRecover))
	a.mux.HandleFunc("/api/agents/keys/recover/start", a.requireTenant(a.handleKeyRecoverAction("start")))
	a.mux.HandleFunc("/api/agents/keys/recover/cancel", a.requireTenant(a.handleKeyRecoverAction("cancel")))
	a.mux.HandleFunc("/api/agents/keys/recover/complete", a.requireTenant(a.handleKeyRecoverAction("complete")))
	a.mux.HandleFunc("/api/agents/keys", a.requireTenant(a.handleApprovalKeys)) // B55.16
	a.mux.HandleFunc("/api/agents/push/public-key", a.requireTenant(a.handlePushPublicKey))
	a.mux.HandleFunc("/api/agents/push/subscriptions", a.requireTenant(a.handlePushSubscriptions))
	a.mux.HandleFunc("/api/agents/{id}/fund", a.requireTenant(a.handleAgentMove("fund")))
	a.mux.HandleFunc("/api/agents/{id}/withdraw", a.requireTenant(a.handleAgentMove("withdraw")))
	a.mux.HandleFunc("/api/agents/{id}/keys", a.requireTenant(a.handleAgentKeys))
	a.mux.HandleFunc("/api/agents/{id}/tasks", a.requireTenant(a.handleAgentTask)) // B28.359: a task from Chat, on the agent's wallet
	// B68.6 — Talyvor Chat: the chat list and each agent's thread (Lens B68.2 to B68.5). See agent_threads.go.
	a.mux.HandleFunc("/api/chats", a.requireTenant(a.handleChats))
	a.mux.HandleFunc("/api/agents/{id}/thread", a.requireTenant(a.handleAgentThread))
	a.mux.HandleFunc("/api/agents/{id}/messages", a.requireTenant(a.handleAgentMessages))
	a.mux.HandleFunc("/api/agents/{id}/read", a.requireTenant(a.handleAgentThreadRead))
	a.mux.HandleFunc("/api/agents/{id}/questions/{qid}/answer", a.requireTenant(a.handleAgentQuestionAnswer)) // B69.45
	// B69.27 — Services and Plans, stage 1: plans, and photos, files and links in an agent's chat (Lens B69.3, B69.5).
	a.mux.HandleFunc("/api/plans", a.requireTenant(a.handlePlans))
	a.mux.HandleFunc("/api/plans/{id}", a.requireTenant(a.handlePlan))
	a.mux.HandleFunc("/api/plans/{id}/items/{itemID}", a.requireTenant(a.handlePlanItem))
	a.mux.HandleFunc("/api/plans/{id}/compare", a.requireTenant(a.handlePlanCompare))
	// B69.29 — a plan shared by link, and the page outside Talyvor a person opens signed out (Lens B69.4). See plan_shares.go.
	a.mux.HandleFunc("/api/plans/{id}/shares", a.requireTenant(a.handlePlanShares))
	a.mux.HandleFunc("/api/public/plans/{token}", a.publicPlanShare())
	a.mux.Handle("/plan/{token}", a.planPage())
	// B69.33 — a booked plan's tickets and booking codes, and traveller details (Lens B69.7, B69.8). See travel_details.go.
	a.mux.HandleFunc("/api/plans/{id}/bookings", a.requireTenant(a.handlePlanBookings))
	a.mux.HandleFunc("/api/plans/{id}/bookings/{bid}/tickets/{tid}", a.requireTenant(a.handleBookingTicket))
	a.mux.HandleFunc("/api/travellers", a.requireTenant(a.handleTravellers))
	a.mux.HandleFunc("/api/travellers/{tid}", a.requireTenant(a.handleTraveller))
	a.mux.HandleFunc("/api/traveller-sends", a.requireTenant(a.handleTravellerSends))
	// B69.50 — "Show with your passkey" on a traveller (Lens B69.48).
	a.mux.HandleFunc("/api/travellers/{tid}/show/challenge", a.requireTenant(a.handleTravellerShowChallenge))
	a.mux.HandleFunc("/api/travellers/{tid}/show", a.requireTenant(a.handleTravellerShow))
	a.mux.HandleFunc("/api/agents/{id}/attachments", a.requireTenant(a.handleAgentAttachments))
	a.mux.HandleFunc("/api/agents/{id}/attachments/{aid}/file", a.requireTenant(a.handleAgentAttachment))
	// B69.28 — connect a service to an agent, and its services on the agent card (Lens B69.1).
	a.mux.HandleFunc("/api/services", a.requireTenant(a.handleServices))
	a.mux.HandleFunc("/api/services/{sid}/tell-me-when", a.requireTenant(a.handleServiceTellMeWhen))
	a.mux.HandleFunc("/api/agents/{id}/services", a.requireTenant(a.handleAgentServices))
	a.mux.HandleFunc("/api/agents/{id}/services/{sid}/challenge", a.requireTenant(a.handleAgentServiceChallenge))
	a.mux.HandleFunc("/api/agents/{id}/services/{sid}/connection", a.requireTenant(a.handleAgentServiceConnection))
	a.mux.HandleFunc("/api/agents/{id}/rules", a.requireTenant(a.handleAgentRules))
	// B28.44 — an agent's own request for a higher daily limit (Lens B28.319), approved or declined by a person.
	a.mux.HandleFunc("/api/agents/limit-requests", a.requireTenant(a.handleLimitRequests))
	a.mux.HandleFunc("/api/agents/{id}/limit-requests/{rid}/challenge", a.requireTenant(a.handleLimitRequestAction("challenge")))
	a.mux.HandleFunc("/api/agents/{id}/limit-requests/{rid}/approve", a.requireTenant(a.handleLimitRequestAction("approve")))
	a.mux.HandleFunc("/api/agents/{id}/limit-requests/{rid}/decline", a.requireTenant(a.handleLimitRequestAction("decline")))
	a.mux.HandleFunc("/api/agents/{id}/rules/simulate", a.requireTenant(a.handleAgentRulesSimulate))     // B28.30
	a.mux.HandleFunc("/api/agents/{id}/rules/history", a.requireTenant(a.handleAgentRulesHistory))       // B28.31
	a.mux.HandleFunc("/api/agents/{id}/rules/rollback", a.requireTenant(a.handleAgentRulesRollback))     // B28.31
	a.mux.HandleFunc("/api/agents/{id}/rules-challenge", a.requireTenant(a.handleAgentRulesChallenge))   // B55.14
	a.mux.HandleFunc("/api/agents/{id}/rules/boosts", a.requireTenant(a.handleAgentRuleBoosts))          // B28.32
	a.mux.HandleFunc("/api/agents/{id}/rules/boosts/{rule}", a.requireTenant(a.handleAgentRuleBoostEnd)) // B28.32
	a.mux.HandleFunc("/api/agents/{id}/wallet", a.requireTenant(a.handleAgentWallet))                    // B46.9
	a.mux.HandleFunc("/api/agents/{id}/wallets", a.requireTenant(a.handleAgentWallets))                  // B48.18
	// B48.36 — Send USDC from the agent's crypto wallet (Lens B48.9). See crypto_sends.go.
	a.mux.HandleFunc("/api/agents/{id}/smart-account", a.requireTenant(a.handleAgentSmartAccount))
	a.mux.HandleFunc("/api/agents/{id}/crypto-sends", a.requireTenant(a.handleCryptoSends))
	a.mux.HandleFunc("/api/agents/{id}/crypto-sends/quote", a.requireTenant(a.handleCryptoSendQuote))
	a.mux.HandleFunc("/api/agents/{id}/crypto-batches", a.requireTenant(a.handleCryptoBatches)) // B48.57
	a.mux.HandleFunc("/api/agents/{id}/crypto-sends/{sid}/approve", a.requireTenant(a.handleCryptoSendApprove))
	a.mux.HandleFunc("/api/agents/{id}/crypto-sends/{sid}/decline", a.requireTenant(a.handleCryptoSendDecline))
	// B48.50 — ENS names, the saved address book, and the owner's passkey on their send and their yes (Lens B48.49).
	// …/crypto-sends/challenge, as the phone calls it, overlaps /api/agents/approvals/{id}/challenge, and the mux refuses
	// both. Every other five-segment /api/agents route is more specific than this one, which answers only that path and
	// B48.44's …/wallet-moves/{mid} and B48.57's …/crypto-batches/{challenge or bid}, and is the same 404 as before for
	// anything else (crypto_sends.go).
	a.mux.HandleFunc("/api/agents/{id}/{kind}/{action}", a.cryptoSendChallengeOrNotFound)
	a.mux.HandleFunc("/api/agents/{id}/crypto-sends/{sid}/approve/challenge", a.requireTenant(a.handleCryptoSendApproveChallenge))
	a.mux.HandleFunc("/api/crypto-addresses", a.requireTenant(a.handleCryptoAddresses))
	a.mux.HandleFunc("/api/crypto-addresses/{id}", a.requireTenant(a.handleCryptoAddress))
	// B48.47 — top up, cash out, activity, statements and requests to be paid, on the agent's crypto wallet (Lens B48.8,
	// B48.14, B48.10). See agent_wallet_moves.go.
	// B28.471 — a fund request the owner's SDK filed, opened from its link and decided by the person signed in (Lens
	// B28.73). See fund_requests.go.
	a.mux.HandleFunc("/api/fund-requests/{id}", a.requireTenant(a.handleFundRequest))
	a.mux.HandleFunc("/api/fund-requests/{id}/challenge", a.requireTenant(a.handleFundRequestChallenge))
	a.mux.HandleFunc("/api/fund-requests/{id}/approve", a.requireTenant(a.handleFundRequestDecision("approve")))
	a.mux.HandleFunc("/api/fund-requests/{id}/decline", a.requireTenant(a.handleFundRequestDecision("decline")))
	a.mux.HandleFunc("/api/agents/{id}/wallet-moves", a.requireTenant(a.handleWalletMoves))
	a.mux.HandleFunc("/api/agents/{id}/wallet-moves/quote", a.requireTenant(a.handleWalletMoveQuote))
	a.mux.HandleFunc("/api/agents/{id}/wallet-moves/{mid}/challenge", a.requireTenant(a.handleWalletMoveChallenge))
	a.mux.HandleFunc("/api/agents/{id}/wallet-moves/{mid}/confirm", a.requireTenant(a.handleWalletMoveConfirm))
	a.mux.HandleFunc("/api/agents/{id}/wallet/activity", a.requireTenant(a.handleAgentWalletActivity))
	a.mux.HandleFunc("/api/agents/{id}/wallet/statement", a.requireTenant(a.handleAgentWalletStatement))
	a.mux.HandleFunc("/api/agents/{id}/crypto-requests", a.requireTenant(a.handleAgentCryptoRequests))
	a.mux.HandleFunc("/api/agents/{id}/crypto-requests/{rid}/overpayment", a.requireTenant(a.handleCryptoRequestOverpayment)) // B48.26
	a.mux.HandleFunc("/api/public/crypto-requests/{rid}", a.publicCryptoRequest)                                              // B48.26
	a.mux.HandleFunc("/api/wallet/statement", a.requireTenant(a.handleOwnerWalletStatement))                                  // B48.19
	// B48.48 — an agent's Limits and permissions, each change signed with the owner's passkey (Lens B48.3). See
	// agent_spend_permission.go.
	a.mux.HandleFunc("/api/agents/{id}/spend-permission", a.requireTenant(a.handleAgentSpendPermission))
	a.mux.HandleFunc("/api/agents/{id}/spend-permission/prepare", a.requireTenant(a.handleAgentSpendPermissionPrepare))
	a.mux.HandleFunc("/api/agents/{id}/summary", a.requireTenant(a.handleAgentSummary)) // B57.20
	a.mux.HandleFunc("/api/agents/{id}/statement", a.requireTenant(a.handleAgentStatement))
	a.mux.HandleFunc("/api/agents/statement", a.requireTenant(a.handleBankStatement))       // B19.22
	a.mux.HandleFunc("/api/agents/{id}/analytics", a.requireTenant(a.handleAgentAnalytics)) // B28.53
	a.mux.HandleFunc("/api/agents/{id}/pay", a.requireTenant(a.handleAgentPay))
	a.mux.HandleFunc("/api/agents/{id}/claim", a.requireTenant(a.handleAgentClaim))                     // B19.23
	a.mux.HandleFunc("/api/agents/{id}/card", a.requireTenant(a.handleAgentCard))                       // B19.24
	a.mux.HandleFunc("/api/agents/{id}/card/freeze", a.requireTenant(a.handleAgentCardFreeze(true)))    // B28.360
	a.mux.HandleFunc("/api/agents/{id}/card/unfreeze", a.requireTenant(a.handleAgentCardFreeze(false))) // B28.360
	a.mux.HandleFunc("/api/agents/{id}/card/replace", a.requireTenant(a.handleAgentCardEnd("replace"))) // B28.47
	a.mux.HandleFunc("/api/agents/{id}/card/cancel", a.requireTenant(a.handleAgentCardEnd("cancel")))   // B28.47
	// B28.21 — rename and describe an agent, and archive it. See agent_bank.go.
	a.mux.HandleFunc("/api/agents/{id}", a.requireTenant(a.handleAgent))
	a.mux.HandleFunc("/api/agents/{id}/archive", a.requireTenant(a.handleAgentArchive))
	// B52.28 — Scan: the published reports, the public track record, and Scan agents' watches and their alerts. See scan.go.
	a.mux.HandleFunc("/api/scan/reports", a.requireTenant(a.handleScanReports))
	a.mux.HandleFunc("/api/scan/reports/{id}", a.requireTenant(a.handleScanReport))
	a.mux.HandleFunc("/api/scan/track-record", a.requireTenant(a.handleScanTrackRecord))
	a.mux.HandleFunc("/api/scan/watches", a.requireTenant(a.handleScanWatches))
	a.mux.HandleFunc("/api/scan/watches/{id}", a.requireTenant(a.handleScanWatchStop))
	a.mux.HandleFunc("/api/agents/{id}/scan-watches", a.requireTenant(a.handleAgentScanWatch))
	// B19.20 — pause every agent or one, unusual-spend alerts and the month-end forecast.
	a.mux.HandleFunc("/api/agents/alerts", a.requireTenant(a.handleAgentAlerts))
	a.mux.HandleFunc("/api/agents/forecast", a.requireTenant(a.handleAgentForecast))
	a.mux.HandleFunc("/api/agents/safe-to-spend", a.requireTenant(a.handleAgentsSafeToSpend)) // B45.11
	a.mux.HandleFunc("/api/agents/briefing", a.requireTenant(a.handleAgentsBriefing))         // B41.6
	a.mux.HandleFunc("/api/agents/pause-all", a.requireTenant(a.handleAgentsPauseAll(true)))
	a.mux.HandleFunc("/api/agents/resume-all", a.requireTenant(a.handleAgentsPauseAll(false)))
	a.mux.HandleFunc("/api/agents/{id}/pause", a.requireTenant(a.handleAgentPause(true)))
	a.mux.HandleFunc("/api/agents/{id}/resume", a.requireTenant(a.handleAgentPause(false)))
	a.mux.HandleFunc("/api/agents/{id}/resume-challenge", a.requireTenant(a.handleResumeChallenge(false)))  // B41.8
	a.mux.HandleFunc("/api/agents/{id}/end-date-challenge", a.requireTenant(a.handleAgentEndDateChallenge)) // B28.35
	a.mux.HandleFunc("/api/agents/resume-all/challenge", a.requireTenant(a.handleResumeChallenge(true)))    // B41.8
	// B19.21 — scheduled payments and automatic top-ups.
	a.mux.HandleFunc("/api/agents/schedules", a.requireTenant(a.handleAgentSchedules))
	a.mux.HandleFunc("/api/agents/{id}/schedules", a.requireTenant(a.handleAgentSchedule))
	a.mux.HandleFunc("/api/agents/schedules/{sid}/runs", a.requireTenant(a.handleAgentScheduleRuns))
	a.mux.HandleFunc("/api/agents/schedules/{sid}/stop", a.requireTenant(a.handleAgentScheduleStop))
	a.mux.HandleFunc("/api/agents/schedules/{sid}/edit", a.requireTenant(a.handleAgentScheduleEdit))              // B28.77
	a.mux.HandleFunc("/api/agents/schedules/{sid}/pause", a.requireTenant(a.handleAgentSchedulePause("pause")))   // B28.77
	a.mux.HandleFunc("/api/agents/schedules/{sid}/resume", a.requireTenant(a.handleAgentSchedulePause("resume"))) // B28.77
	// B28.477 — creating a schedule, an edit that lets it pay more and resuming one are signed once the workspace has a key.
	a.mux.HandleFunc("/api/agents/{id}/schedule-challenge", a.requireTenant(a.handleAgentScheduleChallenge))
	a.mux.HandleFunc("/api/agents/schedules/{sid}/edit-challenge", a.requireTenant(a.handleAgentScheduleEditChallenge))
	a.mux.HandleFunc("/api/agents/schedules/{sid}/resume-challenge", a.requireTenant(a.handleAgentScheduleResumeChallenge))
	// B28.377 — prompts scheduled from Chat, asked at their time on an agent's wallet (prompt_schedules.go).
	a.mux.HandleFunc("/api/agents/prompt-schedules", a.requireTenant(a.handlePromptSchedules))
	a.mux.HandleFunc("/api/agents/{id}/prompt-schedules", a.requireTenant(a.handlePromptSchedule))
	a.mux.HandleFunc("/api/agents/prompt-schedules/{sid}/stop", a.requireTenant(a.handlePromptScheduleStop))
	a.mux.HandleFunc("/api/agents/{id}/topup", a.requireTenant(a.handleAgentTopUp))
	// B22.10 — money between owners: sending and requesting between any agents, the company credit line,
	// loans between companies, and each capability's class. See wallet_money.go.
	a.mux.HandleFunc("/api/wallets/capabilities", a.requireTenant(a.handleWalletCapabilities))
	a.mux.HandleFunc("/api/wallets/address/{address}", a.requireTenant(a.handleWalletAddress))
	a.mux.HandleFunc("/api/agents/{id}/handle", a.requireTenant(a.handleAgentHandle))
	a.mux.HandleFunc("/api/agents/{id}/send", a.requireTenant(a.handleAgentSend))
	a.mux.HandleFunc("/api/agents/{id}/requests", a.requireTenant(a.handleAgentRequest))
	a.mux.HandleFunc("/api/agents/{id}/transfers", a.requireTenant(a.handleAgentTransfers))
	a.mux.HandleFunc("/api/wallets/requests", a.requireTenant(a.handleMoneyRequests))
	a.mux.HandleFunc("/api/wallets/requests/{rid}/accept", a.requireTenant(a.handleMoneyRequestAnswer("accept")))
	a.mux.HandleFunc("/api/wallets/requests/{rid}/decline", a.requireTenant(a.handleMoneyRequestAnswer("decline")))
	a.mux.HandleFunc("/api/wallets/transfers/{tid}/refund", a.requireTenant(a.handleTransferRefund))
	a.mux.HandleFunc("/api/wallets/credit-line", a.requireTenant(a.handleCreditLine))
	a.mux.HandleFunc("/api/wallets/loans", a.requireTenant(a.handleLoans))
	a.mux.HandleFunc("/api/agents/{id}/loans", a.requireTenant(a.handleAgentLoan))
	a.mux.HandleFunc("/api/wallets/loans/{lid}/accept", a.requireTenant(a.handleLoanAction("accept")))
	a.mux.HandleFunc("/api/wallets/loans/{lid}/decline", a.requireTenant(a.handleLoanAction("decline")))
	a.mux.HandleFunc("/api/wallets/loans/{lid}/withdraw", a.requireTenant(a.handleLoanAction("withdraw")))
	// B30.116 — the owner's verification levels: the record, and each level's check. See verification.go.
	a.mux.HandleFunc("/api/verification", a.requireTenant(a.handleVerification))
	a.mux.HandleFunc("/api/verification/contact", a.requireTenant(a.handleVerificationContact))
	a.mux.HandleFunc("/api/verification/identity", a.requireTenant(a.handleVerificationIdentity))
	a.mux.HandleFunc("/api/verification/company", a.requireTenant(a.handleVerificationCompany))
	// B30.103 — each capability's terms, and each agent's credential with Talyvor's check of it. See
	// capability_terms.go and kya.go.
	a.mux.HandleFunc("/api/terms", a.requireTenant(a.handleTerms))
	a.mux.HandleFunc("/api/terms/{capability}", a.requireTenant(a.handleTermsFor))
	a.mux.HandleFunc("/api/terms/{capability}/accept", a.requireTenant(a.handleTermsAccept))
	a.mux.HandleFunc("/api/agents/{id}/credential", a.requireTenant(a.handleAgentCredential))
	a.mux.HandleFunc("/api/kya/verify", a.requireTenant(a.handleKYAVerify))
	// B30.97 — invoices from an agent's currency account and their public pay page (Lens B30.20). See money_invoices.go.
	a.mux.HandleFunc("/api/money/accounts", a.requireTenant(a.handleMoneyAccounts))
	a.mux.HandleFunc("/api/money/accounts/{id}/statement", a.requireTenant(a.handleMoneyAccountStatement)) // B56.15
	// B59.52 — Wallets' top up, withdraw and convert (Lens B17.255 and B59.51). See money_wallets.go.
	a.mux.HandleFunc("/api/money/accounts/{id}/top-up", a.requireTenant(a.handleMoneyAccountTopUp))
	a.mux.HandleFunc("/api/money/accounts/{id}/withdraw", a.requireTenant(a.handleMoneyAccountWithdraw(false)))
	a.mux.HandleFunc("/api/money/accounts/{id}/withdraw/challenge", a.requireTenant(a.handleMoneyAccountWithdraw(true)))
	a.mux.HandleFunc("/api/money/convert/quote", a.requireTenant(a.handleMoneyConvertQuote))
	a.mux.HandleFunc("/api/money/convert", a.requireTenant(a.handleMoneyConvert(false)))
	a.mux.HandleFunc("/api/money/convert/challenge", a.requireTenant(a.handleMoneyConvert(true)))
	// B61.84 — the owner gives an agent money from the company's account, and takes it back (Lens B61.66).
	a.mux.HandleFunc("/api/money/accounts/{id}/funding", a.requireTenant(a.handleMoneyAccountFunding))
	// B28.75 — one click makes a sandbox agent holding Sandbox money (Lens B28.345).
	a.mux.HandleFunc("/api/money/sandbox-agent", a.requireTenant(a.handleMoneySandboxAgent))
	a.mux.HandleFunc("/api/money/invoices", a.requireTenant(a.handleMoneyInvoices))
	a.mux.HandleFunc("/api/money/invoices/{id}/send", a.requireTenant(a.handleMoneyInvoiceMove("send")))
	a.mux.HandleFunc("/api/money/invoices/{id}/void", a.requireTenant(a.handleMoneyInvoiceMove("void")))
	a.mux.HandleFunc("/api/money/pay/{token}/agent", a.requireTenant(a.handleInvoicePayByAgent))
	// The pay page's two routes take NO session: the payer is whoever holds the link, and Lens is called with no credential.
	a.mux.HandleFunc("/api/public/pay/{token}", a.publicPayPage)
	a.mux.HandleFunc("/api/public/pay/{token}/card", a.publicPayByCard)
	// B59.19 — Instant transfer, for a Hybrid account (Lens B59.14 to B59.17). See instant_transfer.go.
	a.mux.HandleFunc("/api/money/instant-transfers/quote", a.requireTenant(a.handleInstantTransferQuote))
	a.mux.HandleFunc("/api/money/instant-transfers/{id}", a.requireTenant(a.handleInstantTransfer))
	a.mux.HandleFunc("/api/agents/{id}/instant-transfers", a.requireTenant(a.handleInstantTransferSend))
	// B30.96 — the Pay screen: saved payees, payments out, mandates and bulk payouts (Lens B30.16, B30.17, B30.19, B30.21). See money_pay.go.
	a.mux.HandleFunc("/api/money/payees", a.requireTenant(a.handleMoneyPayees))
	a.mux.HandleFunc("/api/money/payees/{id}/challenge", a.requireTenant(a.handleMoneyPayeeChallenge))
	a.mux.HandleFunc("/api/money/payees/{id}/confirm", a.requireTenant(a.handleMoneyPayeeConfirm))
	a.mux.HandleFunc("/api/money/payees/{id}/called/challenge", a.requireTenant(a.handleMoneyPayeeCalled(true))) // B41.11
	a.mux.HandleFunc("/api/money/payees/{id}/called", a.requireTenant(a.handleMoneyPayeeCalled(false)))
	a.mux.HandleFunc("/api/money/payees/{id}/details/challenge", a.requireTenant(a.handleMoneyPayeeDetails(true))) // B41.12
	a.mux.HandleFunc("/api/money/payees/{id}/details", a.requireTenant(a.handleMoneyPayeeDetails(false)))
	a.mux.HandleFunc("/api/money/payments", a.requireTenant(a.handleMoneyPayments(false)))
	a.mux.HandleFunc("/api/money/payments/challenge", a.requireTenant(a.handleMoneyPayments(true))) // B54.35
	// B28.74 — signed webhooks for wallet events (Lens B28.344). See money_webhooks.go.
	a.mux.HandleFunc("/api/money/event-webhooks", a.requireTenant(a.handleMoneyEventWebhooks))
	a.mux.HandleFunc("/api/money/event-webhooks/events", a.requireTenant(a.handleMoneyEventWebhookEvents))
	a.mux.HandleFunc("/api/money/event-webhooks/{id}", a.requireTenant(a.handleMoneyEventWebhook))
	a.mux.HandleFunc("/api/money/event-webhooks/{id}/rotate", a.requireTenant(a.handleMoneyEventWebhookRotate))

	// B61.33 — Pay, to a person on Talyvor by their name, phone number or email (Lens B61.32). See money_people.go.
	a.mux.HandleFunc("/api/money/people/find", a.requireTenant(a.handleMoneyPeopleFind))
	a.mux.HandleFunc("/api/money/people/pay", a.requireTenant(a.handleMoneyPeoplePay(false)))
	a.mux.HandleFunc("/api/money/people/pay/challenge", a.requireTenant(a.handleMoneyPeoplePay(true)))
	a.mux.HandleFunc("/api/money/search", a.requireTenant(a.handleMoneySearch))                        // B41.7, money_search.go
	a.mux.HandleFunc("/api/money/budgets/alerts", a.requireTenant(a.handleMoneyBudgetAlerts))          // B28.62, money_search.go
	a.mux.HandleFunc("/api/money/alerts/channels", a.requireTenant(a.handleMoneyAlertChannels))        // B28.66, money_search.go
	a.mux.HandleFunc("/api/money/alerts/channels/{id}", a.requireTenant(a.handleMoneyAlertChannel))    // B28.66, money_search.go
	a.mux.HandleFunc("/api/money/alerts/deliveries", a.requireTenant(a.handleMoneyAlertDeliveries))    // B28.66, money_search.go
	a.mux.HandleFunc("/api/money/low-balance", a.requireTenant(a.handleMoneyLowBalance))               // B28.61, money_search.go
	a.mux.HandleFunc("/api/money/low-balance/alerts", a.requireTenant(a.handleMoneyLowBalanceAlerts))  // B28.61, money_search.go
	a.mux.HandleFunc("/api/money/low-balance/{id}", a.requireTenant(a.handleMoneyLowBalanceOne))       // B28.61, money_search.go
	a.mux.HandleFunc("/api/money/allowances", a.requireTenant(a.handleMoneyAllowances))                // B28.33, money_search.go
	a.mux.HandleFunc("/api/money/allowances/{id}", a.requireTenant(a.handleMoneyAllowance))            // B28.33, money_search.go
	a.mux.HandleFunc("/api/money/allowances/{id}/runs", a.requireTenant(a.handleMoneyAllowanceRuns))   // B28.33, money_search.go
	a.mux.HandleFunc("/api/money/task-budgets", a.requireTenant(a.handleMoneyTaskBudgets))             // B28.34, money_search.go
	a.mux.HandleFunc("/api/money/task-budgets/{id}/end", a.requireTenant(a.handleMoneyTaskBudgetEnd))  // B28.34, money_search.go
	a.mux.HandleFunc("/api/money/budgets", a.requireTenant(a.handleMoneyBudgets))                      // B41.39, money_search.go
	a.mux.HandleFunc("/api/money/budgets/{id}", a.requireTenant(a.handleMoneyBudget))                  // B41.39, money_search.go
	a.mux.HandleFunc("/api/money/spending/subscriptions", a.requireTenant(a.handleMoneySubscriptions)) // B41.20, money_search.go
	a.mux.HandleFunc("/api/money/spending", a.requireTenant(a.handleMoneySpending))                    // B53.8, money_search.go
	a.mux.HandleFunc("/api/money/spending/unusual", a.requireTenant(a.handleMoneySpendingUnusual))     // B53.8, money_search.go
	a.mux.HandleFunc("/api/money/spending/merchants", a.requireTenant(a.handleMoneySpendingMerchants)) // B53.8, money_search.go
	a.mux.HandleFunc("/api/money/coach", a.requireTenant(a.handleMoneyCoach))                          // B53.8, money_search.go
	a.mux.HandleFunc("/api/money/notices", a.requireTenant(a.handleMoneyNotices))                      // B53.8, money_search.go
	a.mux.HandleFunc("/api/money/notices/settings", a.requireTenant(a.handleMoneyNoticeSettings))      // B53.8, money_search.go
	a.mux.HandleFunc("/api/money/plan", a.requireTenant(a.handleMoneyPlan))                            // B53.16, money_search.go
	a.mux.HandleFunc("/api/money/plan/income", a.requireTenant(a.handleMoneyPlanIncome))               // B53.16, money_search.go
	a.mux.HandleFunc("/api/plan", a.requireTenant(a.handleWorkspacePlan))                              // B57.18 — Home's "3 of 3 on Free". See workspace_plan.go.
	// B53.12 — the owner's physical card (physical_card.go); Lens answers 404 to all three while its switch is off.
	a.mux.HandleFunc("/api/money/physical-cards", a.requireTenant(a.handlePhysicalCards))
	a.mux.HandleFunc("/api/money/physical-cards/{id}/activate", a.requireTenant(a.handlePhysicalCardActivate))
	a.mux.HandleFunc("/api/money/physical-cards/{id}/replace", a.requireTenant(a.handlePhysicalCardReplace))
	// B59.25 — card disputes, merchant refunds and the card export (Lens B59.24). See money_card_disputes.go.
	a.mux.HandleFunc("/api/money/card-disputes", a.requireTenant(a.handleMoneyCardDisputes))
	a.mux.HandleFunc("/api/money/card-refunds", a.requireTenant(a.handleMoneyCardRefunds))
	a.mux.HandleFunc("/api/money/card-exports", a.requireTenant(a.handleMoneyCardExport))
	a.mux.HandleFunc("/api/money/card-spends", a.requireTenant(a.handleMoneyCardSpends)) // B59.54, money_card_spends.go
	// B28.49 — an agent's single-use cards and the owner's approval of them (Lens B46.10). See money_cards.go.
	a.mux.HandleFunc("/api/money/cards", a.requireTenant(a.handleMoneyCards))
	a.mux.HandleFunc("/api/money/cards/{id}/approve", a.requireTenant(a.handleMoneyCardApprove))

	a.mux.HandleFunc("/api/money/mandates", a.requireTenant(a.handleMoneyMandates))
	a.mux.HandleFunc("/api/money/mandates/challenge", a.requireTenant(a.handleMoneyMandateChallenge))
	a.mux.HandleFunc("/api/money/mandates/{id}/approve", a.requireTenant(a.handleMoneyMandateDecide(true)))
	a.mux.HandleFunc("/api/money/mandates/{id}/decline", a.requireTenant(a.handleMoneyMandateDecide(false)))
	a.mux.HandleFunc("/api/money/mandates/{id}/revoke", a.requireTenant(a.handleMoneyMandateRevoke))
	// B41.1 — the bills inbox: an uploaded invoice becomes a bill (Lens B41.101). See money_bills.go.
	a.mux.HandleFunc("/api/money/bills", a.requireTenant(a.handleMoneyBills))
	a.mux.HandleFunc("/api/money/bills/{id}", a.requireTenant(a.handleMoneyBill))
	a.mux.HandleFunc("/api/money/bills/pay", a.requireTenant(a.handleMoneyBillsPay)) // B41.2
	// B40.35 — payees and mandates an assistant asked for, saved or signed only by the person. See mcp_drafts.go.
	a.mux.HandleFunc("/api/money/assistant-requests", a.requireTenant(a.handleAssistantRequests))
	a.mux.HandleFunc("/api/money/assistant-requests/{id}/dismiss", a.requireTenant(a.handleAssistantRequestDismiss))
	a.mux.HandleFunc("/api/money/assistant-requests/{id}/prepare", a.requireTenant(a.handleAssistantMandatePrepare))
	a.mux.HandleFunc("/api/money/assistant-requests/{id}/sign", a.requireTenant(a.handleAssistantMandateSign))
	// B40.9 — the approval screen: a prepared request, approved once with a passkey. See money_requests.go.
	a.mux.HandleFunc("/api/money/payment-requests", a.requireTenant(a.handleMoneyPaymentRequests)) // B40.12, chat_voice.go
	a.mux.HandleFunc("/api/money/payment-requests/{id}", a.requireTenant(a.handleMoneyPaymentRequest))
	a.mux.HandleFunc("/api/money/payment-requests/{id}/approval", a.requireTenant(a.handleMoneyPaymentRequestApproval))
	a.mux.HandleFunc("/api/money/payment-requests/{id}/approve", a.requireTenant(a.handleMoneyPaymentRequestApprove))
	a.mux.HandleFunc("/api/money/payment-requests/{id}/cancel", a.requireTenant(a.handleMoneyPaymentRequestCancel))
	a.mux.HandleFunc("/api/money/devices/challenge", a.requireTenant(a.handleMoneyDeviceChallenge)) // B40.31, money_devices.go
	a.mux.HandleFunc("/api/money/devices", a.requireTenant(a.handleMoneyDevices))
	a.mux.HandleFunc("/api/money/devices/{id}/revoke", a.requireTenant(a.handleMoneyDeviceRevoke))
	a.mux.HandleFunc("/api/money/devices/{id}/push-token", a.requireTenant(a.handleMoneyDevicePushToken))
	a.mux.HandleFunc("/api/money/lockdown", a.requireTenant(a.handleMoneyLockdown)) // B28.68, money_lockdown.go
	a.mux.HandleFunc("/api/money/lockdown/lift", a.requireTenant(a.handleMoneyLockdownLift))
	a.mux.HandleFunc("/api/money/access", a.requireTenant(a.handleMoneyAccess)) // B41.15, money_access.go
	// B41.14, money_assistant_limits.go
	a.mux.HandleFunc("/api/money/assistant-limits", a.requireTenant(a.handleMoneyAssistantLimits))
	a.mux.HandleFunc("/api/money/permission-mandates/{id}/revoke", a.requireTenant(a.handleMoneyPermissionMandateRevoke))
	a.mux.HandleFunc("/api/money/payouts", a.requireTenant(a.handleMoneyPayouts))
	a.mux.HandleFunc("/api/money/payouts/{id}", a.requireTenant(a.handleMoneyPayout))
	a.mux.HandleFunc("/api/money/payouts/{id}/approve", a.requireTenant(a.handleMoneyPayoutApprove(false)))
	a.mux.HandleFunc("/api/money/payouts/{id}/approve/challenge", a.requireTenant(a.handleMoneyPayoutApprove(true))) // B58.6
	// B22.12 — escrow, pots, simulated investing and cash-out. See wallet_holdings.go.
	a.mux.HandleFunc("/api/agents/{id}/escrows", a.requireTenant(a.handleAgentEscrow))
	a.mux.HandleFunc("/api/wallets/escrows", a.requireTenant(a.handleEscrows))
	a.mux.HandleFunc("/api/wallets/escrows/{eid}/confirm", a.requireTenant(a.handleEscrowConfirm))
	a.mux.HandleFunc("/api/wallets/escrows/{eid}/dispute", a.requireTenant(a.handleEscrowDispute))
	a.mux.HandleFunc("/api/agents/{id}/pots", a.requireTenant(a.handleAgentPots))
	a.mux.HandleFunc("/api/agents/{id}/pots/{pid}/in", a.requireTenant(a.handlePotMove("in")))
	a.mux.HandleFunc("/api/agents/{id}/pots/{pid}/out", a.requireTenant(a.handlePotMove("out")))
	a.mux.HandleFunc("/api/agents/{id}/pots/{pid}/lock", a.requireTenant(a.handlePotLock))
	a.mux.HandleFunc("/api/wallets/quotes", a.requireTenant(a.handleSimQuotes))
	a.mux.HandleFunc("/api/agents/{id}/portfolios", a.requireTenant(a.handleAgentPortfolios))
	a.mux.HandleFunc("/api/agents/{id}/portfolios/{pfid}/orders", a.requireTenant(a.handlePortfolioOrder))
	a.mux.HandleFunc("/api/agents/{id}/portfolios/{pfid}/orders/{oid}/cancel", a.requireTenant(a.handlePortfolioOrderCancel))
	a.mux.HandleFunc("/api/wallets/cash-outs", a.requireTenant(a.handleCashOuts))
	a.mux.HandleFunc("/api/agents/{id}/cash-outs", a.requireTenant(a.handleAgentCashOut(false)))
	a.mux.HandleFunc("/api/agents/{id}/cash-out-challenge", a.requireTenant(a.handleAgentCashOut(true))) // B28.67
	// B20.3 — the marketplace: browse, publish, use a listing, and what the seller earned. See marketplace.go.
	a.mux.HandleFunc("/api/marketplace/listings", a.requireTenant(a.handleMarketListings))
	a.mux.HandleFunc("/api/marketplace/listings/{id}", a.requireTenant(a.handleMarketListing))
	a.mux.HandleFunc("/api/marketplace/listings/{id}/use", a.requireTenant(a.handleMarketUse))
	a.mux.HandleFunc("/api/marketplace/listings/{id}/trust", a.requireTenant(a.handleMarketTrust))      // B32.57
	a.mux.HandleFunc("/api/marketplace/listings/{id}/remix", a.requireTenant(a.handleMarketRemix))      // B32.58
	a.mux.HandleFunc("/api/marketplace/listings/{id}/versions", a.requireTenant(a.handleMarketVersion)) // B28.162
	a.mux.HandleFunc("/api/marketplace/listings/{id}/reports", a.requireTenant(a.handleMarketReport))   // B20.11
	a.mux.HandleFunc("/api/marketplace/search", a.requireTenant(a.handleMarketSearch))                  // B32.61
	a.mux.HandleFunc("/api/marketplace/ask", a.requireTenant(a.handleMarketAsk))                        // B41.71
	a.mux.HandleFunc("/api/marketplace/capabilities", a.requireTenant(a.handleMarketCapabilities))      // B32.61
	a.mux.HandleFunc("/api/marketplace/collections", a.requireTenant(a.handleMarketCollections))        // B32.61
	a.mux.HandleFunc("/api/marketplace/collections/{id}", a.requireTenant(a.handleMarketCollection))    // B32.61
	a.mux.HandleFunc("/api/marketplace/mine", a.requireTenant(a.handleMarketMine))
	a.mux.HandleFunc("/api/marketplace/earnings", a.requireTenant(a.handleMarketEarnings))
	a.mux.HandleFunc("/api/marketplace/bill", a.requireTenant(a.handleMarketBill))         // B20.10
	a.mux.HandleFunc("/api/marketplace/invoices", a.requireTenant(a.handleMarketInvoices)) // B28.385
	a.mux.HandleFunc("/api/marketplace/payouts", a.requireTenant(a.handleMarketPayouts))   // B20.6
	a.mux.HandleFunc("/api/marketplace/payouts/connect", a.requireTenant(a.handleMarketPayoutsConnect))
	a.mux.HandleFunc("/api/marketplace/payouts/credits", a.requireTenant(a.handleMarketPayoutsCredits))
	// B32.59 — your licences (renew and cancel) and the receipts for your paid bills. See marketplace.go.
	a.mux.HandleFunc("/api/marketplace/licences", a.requireTenant(a.handleMarketLicences))
	a.mux.HandleFunc("/api/marketplace/licences/{id}/cancel", a.requireTenant(a.handleMarketLicenceCancel))
	a.mux.HandleFunc("/api/marketplace/listings/{id}/licences", a.requireTenant(a.handleMarketLicense))
	a.mux.HandleFunc("/api/marketplace/receipts", a.requireTenant(a.handleMarketReceipts))
	a.mux.HandleFunc("/api/marketplace/receipts/{id}", a.requireTenant(a.handleMarketReceipt))
	// B32.60 — the seller's tax details and their weekly statements. See marketplace.go.
	a.mux.HandleFunc("/api/marketplace/seller-tax", a.requireTenant(a.handleMarketSellerTax))
	a.mux.HandleFunc("/api/marketplace/statements", a.requireTenant(a.handleMarketStatements))
	// B41.85 — content labels and age ratings: the seller's, and the workspace's filter and blocks. See marketplace.go.
	a.mux.HandleFunc("/api/marketplace/listings/{id}/content-labels", a.requireTenant(a.handleMarketContentLabels))
	a.mux.HandleFunc("/api/marketplace/content-filter", a.requireTenant(a.handleMarketContentFilter))
	a.mux.HandleFunc("/api/marketplace/blocked-listings/{id}", a.requireTenant(a.handleMarketBlockedListing))
	// B32.53 — rooms: the open chats Chat lists, opening one and joining one. See rooms.go.
	a.mux.HandleFunc("/api/rooms", a.requireTenant(a.handleRooms))
	a.mux.HandleFunc("/api/rooms/{id}", a.requireTenant(a.handleRoom))
	a.mux.HandleFunc("/api/rooms/{id}/join", a.requireTenant(a.handleRoomJoin))
	// B32.54 — the room screen: messages and their event stream, contributions and votes, and runs. See rooms.go.
	a.mux.HandleFunc("/api/rooms/{id}/messages", a.requireTenant(a.handleRoomMessages))
	a.mux.HandleFunc("/api/rooms/{id}/events", a.requireTenant(a.handleRoomEvents))
	a.mux.HandleFunc("/api/rooms/{id}/contributions", a.requireTenant(a.handleRoomContributions))
	a.mux.HandleFunc("/api/rooms/{id}/contributions/{cid}", a.requireTenant(a.handleRoomContribution))
	a.mux.HandleFunc("/api/rooms/{id}/contributions/{cid}/fork", a.requireTenant(a.handleRoomFork))
	a.mux.HandleFunc("/api/rooms/{id}/contributions/{cid}/vote", a.requireTenant(a.handleRoomVote))
	a.mux.HandleFunc("/api/rooms/{id}/runs", a.requireTenant(a.handleRoomRun))
	a.mux.HandleFunc("/api/rooms/{id}/ask", a.requireTenant(a.handleRoomAsk))
	// B32.55 — room settings: members and roles, terms, invite links and prizes. See rooms.go.
	a.mux.HandleFunc("/api/rooms/{id}/members/{ws}", a.requireTenant(a.handleRoomMember))
	a.mux.HandleFunc("/api/rooms/{id}/terms", a.requireTenant(a.handleRoomTerms))
	a.mux.HandleFunc("/api/rooms/{id}/invites", a.requireTenant(a.handleRoomInvites))
	a.mux.HandleFunc("/api/rooms/{id}/invites/{iid}", a.requireTenant(a.handleRoomInvite))
	a.mux.HandleFunc("/api/rooms/{id}/prizes", a.requireTenant(a.handleRoomPrizes))
	a.mux.HandleFunc("/api/rooms/{id}/prizes/{pid}/award", a.requireTenant(a.handleRoomPrizeAward))
	// B41.48 — owner hand-over, the takeover notice and vote, and forking the room. See rooms.go.
	a.mux.HandleFunc("/api/rooms/{id}/owner", a.requireTenant(a.handleRoomOwner))
	a.mux.HandleFunc("/api/rooms/{id}/takeover", a.requireTenant(a.handleRoomTakeover))
	a.mux.HandleFunc("/api/rooms/{id}/takeover/vote", a.requireTenant(a.handleRoomTakeoverVote))
	a.mux.HandleFunc("/api/rooms/{id}/fork", a.requireTenant(a.handleRoomForkRoom))
	a.mux.HandleFunc("/api/rooms/{id}/shared-ownership", a.requireTenant(a.handleRoomSharedOwnership))          // B41.41
	a.mux.HandleFunc("/api/rooms/{id}/rate-card", a.requireTenant(a.handleRoomRateCard))                        // B41.42
	a.mux.HandleFunc("/api/rooms/{id}/contributions/{cid}/size", a.requireTenant(a.handleRoomContributionSize)) // B41.42
	a.mux.HandleFunc("/api/rooms/{id}/points", a.requireTenant(a.handleRoomPoints))                             // B41.43
	a.mux.HandleFunc("/api/rooms/{id}/leaderboard", a.requireTenant(a.handleRoomLeaderboard))                   // B41.45
	a.mux.HandleFunc("/api/rooms/{id}/gate", a.requireTenant(a.handleRoomGate))                                 // B41.46
	a.mux.HandleFunc("/api/rooms/{id}/gate-thresholds", a.requireTenant(a.handleRoomGateThresholds))            // B41.46
	a.mux.HandleFunc("/api/rooms/{id}/contributions/{cid}/reviews", a.requireTenant(a.handleRoomReviews))       // B41.44
	a.mux.HandleFunc("/api/rooms/{id}/contributions/{cid}/reviewers", a.requireTenant(a.handleRoomReviewers))   // B41.44
	a.mux.HandleFunc("/api/rooms/{id}/contributions/{cid}/review", a.requireTenant(a.handleRoomReview))         // B41.44
	a.mux.HandleFunc("/api/rooms/{id}/agreement", a.requireTenant(a.handleRoomAgreement))                       // B41.50
	a.mux.HandleFunc("/api/rooms/{id}/leaderboard/freeze", a.requireTenant(a.handleRoomLeaderboardFreeze))      // B41.47
	a.mux.HandleFunc("/api/rooms/{id}/objections", a.requireTenant(a.handleRoomObjections))                     // B41.47
	a.mux.HandleFunc("/api/rooms/{id}/objections/{oid}/vote", a.requireTenant(a.handleRoomObjectionVote))       // B41.47
	a.mux.HandleFunc("/api/rooms/{id}/tasks", a.requireTenant(a.handleRoomTasks))                               // B41.52
	a.mux.HandleFunc("/api/rooms/{id}/tasks/{tid}/claim", a.requireTenant(a.handleRoomTaskClaim))               // B41.52
	// B55.28 — payout details, the earnings payouts and a room's payout by its terms. See money_earnings.go.
	a.mux.HandleFunc("/api/money/payout-details", a.requireTenant(a.handleMoneyPayoutDetails))
	a.mux.HandleFunc("/api/money/earnings-payouts", a.requireTenant(a.handleMoneyEarningsPayouts))
	a.mux.HandleFunc("/api/rooms/{id}/payouts", a.requireTenant(a.handleRoomPayouts(false)))
	a.mux.HandleFunc("/api/rooms/{id}/payouts/challenge", a.requireTenant(a.handleRoomPayouts(true))) // B68.70
	// B68.45 — a group's pot on its Room's page: read it, add to it signed as pay-a-person is, and its owner returns it.
	a.mux.HandleFunc("/api/rooms/{id}/pot", a.requireTenant(a.handleRoomPot))
	a.mux.HandleFunc("/api/rooms/{id}/pot/add", a.requireTenant(a.handleRoomPotAdd(false)))
	a.mux.HandleFunc("/api/rooms/{id}/pot/add/challenge", a.requireTenant(a.handleRoomPotAdd(true)))
	a.mux.HandleFunc("/api/rooms/{id}/pot/pay", a.requireTenant(a.handleRoomPotPay))
	a.mux.HandleFunc("/api/rooms/{id}/pot/return", a.requireTenant(a.handleRoomPotReturn))
	a.mux.HandleFunc("/api/room-invites/{token}", a.requireTenant(a.handleRoomInvitePreview))
	a.mux.HandleFunc("/api/room-invites/{token}/join", a.requireTenant(a.handleRoomInviteJoin))
	// B11.3 — the Try-it pages: Tare and document conversion run on the person's input through Lens's
	// previews, with no model call and no charge. See tryit.go.
	a.mux.HandleFunc("/api/features/tare/preview", a.requireTenant(a.handleTryTare))
	a.mux.HandleFunc("/api/features/conversion/preview", a.requireTenant(a.handleTryConversion))

	// LXC top-up (this PR) — the BFF's SECOND write path, and the front door for
	// the only way a customer can buy LXC. GET serves the allowed amounts (so the
	// screen hardcodes no price); POST starts a Stripe Checkout Session against
	// the CONFIGURED workspace and hands back the session URL. Same posture as the
	// mint above — session-gated, strict same-Origin, key attached server-side,
	// no-store on the response. See billing.go for the allow-list mirroring and
	// for why a 404 from Lens means "billing is off" on this route specifically.
	a.mux.HandleFunc("/api/lxc/topup-options", a.requireTenant(a.handleTopUpOptions))
	a.mux.HandleFunc("/api/lxc/checkout", a.requireTenant(a.handleLXCCheckout))
	// B28.22 — the ECB's euro rates, so the wallet screens can show an LXC amount in pounds or euros.
	a.mux.HandleFunc("/api/fx", a.requireTenant(a.handleFX))

	// LENS → LXC conversion: the exit earned LENS did not have. Both behind requireTenant, so
	// the workspace is the SESSION's; the write additionally requires a same-origin post. See
	// convert.go for the rate, the minimum and why the screen must say it is ONE-WAY.
	a.mux.HandleFunc("/api/lens/convert-quote", a.requireTenant(a.handleConvertQuote))
	a.mux.HandleFunc("/api/lens/convert", a.requireTenant(a.handleConvert))

	// USAGE — the cache panel's real numbers, and per-model usage in the same call.
	// Lens has served this all along (internal/api/server.go: "per-model usage +
	// serve_source cache hit rate (trial core), one call"); nothing here called it, so two
	// screens drew an invented hit rate from a fixture instead. Wiring it deletes the only
	// fabricated numbers left on the Lens screens.
	//
	// NOTE the upstream path carries NO workspace segment, unlike every other Lens route
	// above. /v1/api/usage scopes itself from the AUTHENTICATED KEY (its effectiveWorkspaceID),
	// and the key is precisely what this BFF attaches server-side — so the tenant pinning is
	// done by the credential rather than by a config-built path. Client input never reaches
	// the upstream path OR its query: only `days` passes, clamped (proxyWindowed). In
	// particular ?workspace_id= — the parameter an ADMIN key would use upstream to target
	// another tenant — is DROPPED, so this route cannot be aimed elsewhere even if the
	// deployment's key were ever upgraded to an admin one.
	a.mux.HandleFunc("/api/usage", a.requireSession(a.proxyWindowed("/v1/api/usage")))

	// Lens's spend broken down by the FEATURE TAG — the join key six cost sentences in this app
	// print and, until this route, no screen in the product could resolve.
	//
	// ⚠ THE SAME LEDGER /api/spend/month ALREADY SHOWS, GROUPED — not a third source. MEASURED at
	// talyvor-lens `469a255751c8a124fb132d875ecd0ca32664f88e`: `handleSpendBy("feature")` sums
	// `token_events.cost_usd` (internal/api/server.go#Server.handleSpendBy) and the month card's upstream,
	// `SpendTracker.currentSpend`, sums the SAME column of the SAME table
	// (internal/tenant/store.go#monthSpendSQL). The two differ in WINDOW only — rolling
	// `days` here, calendar month there — which is why the screen must not present one as a
	// decomposition of the other.
	//
	// ⚠ SAME TENANCY ARGUMENT AS /api/usage ABOVE, AND IT IS THE WHOLE ARGUMENT: the upstream path
	// carries no workspace segment because `/v1/api/spend/by-feature` scopes itself from the
	// AUTHENTICATED KEY (`effectiveWorkspaceID`), and that key is the SESSION's workspace-scoped
	// one, attached server-side. `?workspace_id=` — the parameter an ADMIN key would use upstream
	// to target another tenant — is DROPPED by proxyWindowed, which forwards `days` and nothing
	// else, so this route cannot be aimed elsewhere even if the deployment's key were upgraded.
	//
	// ⚠ ZERO ROWS IS `null`, NOT `[]`, AND IT IS FORWARDED VERBATIM. Upstream accumulates into a
	// nil `[]map[string]any` and encodes it, so a workspace that has spent nothing in the window
	// receives the literal `null`. Re-encoding it here as `[]` would erase the only difference
	// between Lens's documented no-rows answer and a shape this app does not recognise — the
	// reader on the other side classifies on exactly that.
	a.mux.HandleFunc("/api/spend/by-feature", a.requireSession(a.proxyWindowed("/v1/api/spend/by-feature")))

	// Track Tier-1 (this PR): issues list + issue detail + comments + teams,
	// completing the track area's gap list (its item 4, the roster, is
	// /api/members below). All pinned to the CONFIGURED track workspace; the
	// issues LIST forwards a DECIDED query allowlist (see track.go — unknown
	// keys, duplicates and the upstream's documented-but-unparsed `labels`
	// are refused, not silently dropped); id-routes guard the segment before
	// any dial and use the PLAIN proxy so a genuine 404 stays a 404.
	// GET lists, POST creates — one path, method-dispatched inside each handler so an
	// unsupported verb answers 405 rather than falling through to the other product's route.
	a.mux.HandleFunc("/api/track/issues", a.requireSession(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			a.trackCreateIssue()(w, r)
			return
		}
		a.trackIssues()(w, r)
	}))
	// Track's issue search — a literal segment, and it has to BEAT the `{id}` wildcard below or a
	// search is served as a request for the issue whose id is the string "search". net/http's
	// specificity rule gives literals precedence; that is ASSERTED in track_search_test.go rather
	// than trusted, because when it loses the symptom is a 404 that reads as "no such issue".
	a.mux.HandleFunc("/api/track/issues/search", a.trackIssueSearch())
	a.mux.HandleFunc("/api/track/issues/{id}", a.requireSession(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPatch {
			a.trackUpdateIssue()(w, r)
			return
		}
		a.trackIssueDetail()(w, r)
	}))
	a.mux.HandleFunc("/api/track/issues/{id}/comments", a.requireSession(a.trackIssueComments()))
	// Track's AI thread summary — a GET, and the first browser control for any Track AI feature.
	// See track_ai.go for the three shapes it can answer with and why the body is not re-encoded.
	//
	// ⚠ NO OUTER requireSession HERE, AND THAT IS DELIBERATE — `/api/docs/ai/ask` above is
	// registered the same way. trackIssueSummary() wraps ITSELF, so a second wrapper is a no-op.
	// MEASURED, not assumed: control C1 of w17-tracksummary-controls-9e42.py deleted the outer
	// wrapper from this line and NOTHING in the package went red, because the inner one was still
	// doing the work. Two lines above, `/comments` and `/teams` ARE double-wrapped — so for those
	// two the `requireSession` written in this table is decoration, and a reader who takes this
	// column as the authority on which routes are gated is reading a claim nothing enforces. Not
	// changed here: that is a separate finding about six existing routes, not this one's to ride.
	a.mux.HandleFunc("/api/track/issues/{id}/summary", a.trackIssueSummary())
	// Track's duplicate finder — a POST, and the first Track AI feature here that is one. It
	// writes nothing upstream and it SPENDS (one metered Lens completion per press, attributed to
	// this issue), so it is a write path in everyMutatingRoute()'s sense and behind the Origin
	// gate. Registered bare for the same measured reason as the two routes above: the handler
	// wraps ITSELF, so a second wrapper here would be a no-op that reads like a guard.
	a.mux.HandleFunc("/api/track/issues/{id}/find-duplicates", a.trackFindDuplicates())
	// Track's triage suggestion — a POST, and the fourth Track AI feature to reach a browser. It
	// forwards NO QUERY, which is not a detail: upstream's `?apply=true` overwrites the issue's
	// priority and labels with the model's suggestion and discards the write error, so the read is
	// built and the write is left unreachable rather than made a button. See track_triage.go.
	// Registered bare for the same measured reason as the three routes above: the handler wraps
	// ITSELF, so a second wrapper here would be a no-op that reads like a guard.
	a.mux.HandleFunc("/api/track/issues/{id}/triage", a.trackTriage())
	a.mux.HandleFunc("/api/track/teams", a.requireSession(a.trackTeams()))
	a.mux.HandleFunc("/api/track/teams/{teamID}/cycles", a.trackCycles()) // B4.1 — track_cycles.go
	a.mux.HandleFunc("/api/track/teams/{teamID}/cycles/{id}/progress", a.trackCycleProgress())
	a.mux.HandleFunc("/api/track/projects", a.trackProjects()) // B4.2 — track_projects.go
	// B27.30 — public issue boards (track_boards.go). The links are the session's workspace's; the
	// board itself is read by a stranger, so /api/public/boards/{token} is the one route here that
	// reaches Track with no session — and with no gateway secret or identity either.
	a.mux.HandleFunc("/api/track/boards", a.trackBoards())
	a.mux.HandleFunc("/api/track/boards/{id}", a.trackBoardRevoke())
	a.mux.HandleFunc("/api/public/boards/{token}", a.publicBoard())

	// The Track roster and Lens month-spend, both pinned at registration from
	// config — client input never shapes an upstream path.
	// The roster of the SESSION's Track workspace (GET); POST adds a member there (B32.72).
	a.mux.HandleFunc("/api/members", a.trackMembers())
	a.mux.HandleFunc("/api/spend/month", a.wsProxyFixed("/spend/current-month"))
	// B27.32 — this month's MEASURED saving: Lens sums the workspace's own spend rows (what each
	// request would have cost at the model it asked for with no cache, minus what it was charged).
	a.mux.HandleFunc("/api/savings/month", a.wsProxyFixed("/savings/current-month"))

	// Unknown /api/* → 401 without a session, JSON 404 with one (never fall through to
	// the SPA and hand back index.html).
	a.mux.HandleFunc("/api/", a.requireSession(a.handleAPINotFound))

	// B28.454 — the chat canvas's own document, sandboxed with a policy of its own (canvas.go).
	a.mux.HandleFunc("/canvas", serveCanvas)

	// B67.4 — real files for a search engine, not the app's page (site_files.go).
	a.mux.HandleFunc("/robots.txt", a.robotsTxt)
	a.mux.HandleFunc("/sitemap.xml", a.sitemapXML)

	// Everything else is the SPA (client-side routes resolve to index.html).
	a.mux.Handle("/", a.spaHandler())
	return a
}

// ServeHTTP runs the ONE write-path Origin gate, then the mux.
//
// ⚠ THIS IS NOT PATCHING A LIVE HOLE. The session cookie is SameSite=Lax, so a cross-site POST
// never carries it and the request is already unauthenticated before Origin is consulted. This
// is defence in depth (a same-site subdomain, a future cookie-policy change) and, mostly,
// CONSISTENCY.
//
// WHY IT IS HERE RATHER THAN IN EACH HANDLER. It used to be per-route, and two of twelve write
// paths did not have it — POST /api/track/issues and PATCH /api/track/issues/{id} — which is
// what a per-route guard does eventually. Worse, there were TWO implementations of the one
// rule with DIFFERENT behaviour: keys.go's exempted disabled mode, tenant.go's did not, and
// publicBaseURL is assigned only in the oidc branch of loadConfig. So in disabled mode the
// second one compared every browser's Origin against "" and refused it — pooling, distill and
// the Track comment POST were unusable on a loopback self-host. One rule, one place, so that
// divergence is unrepresentable.
//
// It runs BEFORE the mux deliberately: the guard must not depend on a handler being reached,
// and a cross-origin write to an unknown path should be refused rather than routed.
func (a *app) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	setSecurityHeaders(w.Header())
	if !a.sameOriginWriteAllowed(r) {
		writeJSON(w, http.StatusForbidden, map[string]string{
			"error": "cross-origin write refused: the Origin header must be the app origin"})
		return
	}
	// B61.25 — a sign-up session reaches only sign-up, and a locked phone session only unlock (phone_signin.go).
	if a.lockedOrJoining(w, r) {
		return
	}
	// B59.2 — a route of an area this workspace does not have is not there (areas.go).
	if a.areaHidden(r) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "no such endpoint"})
		return
	}
	a.mux.ServeHTTP(w, r)
}

// originExemptPath names paths that MUST NOT require an Origin header. A machine caller — a
// webhook, a service-to-service POST — has no Origin to send, so requiring one would break it
// rather than protect it.
//
// Every /api/* route in this BFF is session-gated and browser-driven, and /auth/logout is a
// browser POST that the app itself issues. The only exemptions are the OAuth endpoints an
// assistant's server calls (oauthMachinePath), each authenticating its caller without a cookie.
// Anything added here goes in WITH a reason, and it must carry its own authentication — an
// Origin exemption is not a pass on authenticating the caller.
func originExemptPath(path string) bool {
	return oauthMachinePath(path) ||
		path == syntheticMobilePath || // the phone harness; the operator key is its proof, and no cookie is read or set
		phoneDoorPath(path) // B61.25: the phone app before it has a session; the code, the passcode or the key is its proof
}

// sameOriginWriteAllowed is the SINGLE decider. Reads are never gated: applying this to GET
// would break every navigation and every link into the app.
//
// A MISSING Origin is refused, not waved through. Browsers always send it on a write; a request
// without one is a script or a form that suppressed it, and neither is the audience for a
// session-cookie API.
//
// In disabled mode there is no public origin to compare against (publicBaseURL is ""), so the
// check is INERT and the loopback bind is the boundary — that mode hard-fails on any
// non-loopback bind. ⚠ A deployment running BFF_AUTH_MODE=disabled therefore has NO Origin
// layer; see deploy/README.md.
func (a *app) sameOriginWriteAllowed(r *http.Request) bool {
	switch r.Method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
	default:
		// A WebSocket upgrade is a GET, and then a channel that writes (B28.447, docs_collab.go): gated like a write.
		if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
			return true // reads and preflights are not write paths
		}
	}
	if a.cfg.authMode == authModeDisabled {
		return true
	}
	// B50.36 — the phone harness sends no Origin; a page on another site always does, and then the door is gated like any write.
	origin := requestOrigin(r)
	// B61.25 — the same for the phone door: without an Origin it answers a Bearer token and sets no cookie; a browser's
	// write always names its Origin, and that must be this app's.
	if originExemptPath(r.URL.Path) && (r.URL.Path != syntheticMobilePath && !phoneDoorPath(r.URL.Path) || origin == "") {
		return true
	}
	// A Bearer session is the phone app's, and it is then the request's only identity
	// (sessionAndIDFrom): a cross-site page can neither set that header nor borrow a cookie through it.
	if a.auth != nil {
		if _, _, ok := a.auth.bearerSession(r); ok {
			return true
		}
	}
	// B50.6 — a browser also names where the request came from, and a page cannot forge it: anything but the app's
	// own origin is refused even when the Origin matches (a proxy or extension that rewrote it). Absent on old browsers.
	if s := r.Header.Get("Sec-Fetch-Site"); s != "" && s != "same-origin" {
		return false
	}
	return origin == a.cfg.publicBaseURL
}

// requestOrigin is the request's Origin header, read here alone: the guard above decides by it, and the phone door
// (phone_signin.go) only asks whether there was one, after the guard let the request through.
func requestOrigin(r *http.Request) string { return r.Header.Get("Origin") }

// writeJSON emits a small JSON object. Used only for BFF-originated responses (context,
// errors); upstream bodies are streamed verbatim by copyUpstream.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (a *app) handleContext(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	// Deliberately NOT the key — only the non-secret coordinates the UI needs.
	writeJSON(w, http.StatusOK, map[string]string{
		"workspace_id":  sessionWorkspaceID(a, r),
		"lens_base_url": a.cfg.lensBaseURL,
		// The customer-facing origin, for the setup page's copy-paste blocks. Empty when
		// LENS_PUBLIC_BASE_URL is unset — the UI must branch on that rather than print
		// lens_base_url, which is a loopback/compose address no customer can reach.
		"lens_public_base_url": a.cfg.lensPublicBaseURL,
	})
}

func (a *app) handleAPINotFound(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "no such endpoint"})
}

func methodNotAllowed(w http.ResponseWriter, allow string) {
	w.Header().Set("Allow", allow)
	writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed: only " + allow})
}

// proxyFixed forwards GET → a fixed upstream path with no query parameters.
func (a *app) proxyFixed(upstreamPath string) http.HandlerFunc {
	return a.requireTenant(func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodGet {
			methodNotAllowed(w, http.MethodGet)
			return
		}
		a.forward(w, r, t, upstreamPath, "")
	})
}

// proxyPaged forwards GET → a fixed upstream path, passing through ONLY limit and
// offset, each sanitised. No other client query parameter reaches Lens.
func (a *app) proxyPaged(upstreamPath string) http.HandlerFunc {
	return a.requireTenant(func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodGet {
			methodNotAllowed(w, http.MethodGet)
			return
		}
		limit := clampInt(r.URL.Query().Get("limit"), 20, 1, 200)
		offset := clampInt(r.URL.Query().Get("offset"), 0, 0, 1<<31-1)
		raw := "limit=" + strconv.Itoa(limit) + "&offset=" + strconv.Itoa(offset)
		a.forward(w, r, t, upstreamPath, raw)
	})
}

// proxyWindowed forwards GET → a fixed upstream path, passing through ONLY `days`,
// clamped. A windowed read needs its window to reach the upstream or the caption above the
// number ("last 30 days") describes a different window than the one measured — so the
// parameter is forwarded rather than fixed, and clamped rather than trusted. Everything
// else the client sends is dropped, exactly as proxyPaged drops all but limit/offset.
func (a *app) proxyWindowed(upstreamPath string) http.HandlerFunc {
	return a.requireTenant(func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodGet {
			methodNotAllowed(w, http.MethodGet)
			return
		}
		// Lens's own default is 30 days (queryInt(r, "days", 30)); mirroring it here means
		// the BFF contract states the upstream's truth rather than a second opinion. The
		// 365 cap is this BFF's: a year is the longest window any screen offers.
		days := clampInt(r.URL.Query().Get("days"), 30, 1, 365)
		a.forward(w, r, t, upstreamPath, "days="+strconv.Itoa(days))
	})
}

// clampInt parses s and clamps it to [lo, hi]; a missing or unparseable value yields def.
func clampInt(s string, def, lo, hi int) int {
	if s == "" {
		return def
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		return def
	}
	if n < lo {
		return lo
	}
	if n > hi {
		return hi
	}
	return n
}

// doGet issues the upstream GET with the workspace key attached server-side. The key is
// set on the OUTBOUND request only; it is never written to any response.
func (a *app) doGet(ctx context.Context, t tenant, upstreamPath, rawQuery string) (*http.Response, error) {
	u := a.cfg.lensBaseURL + upstreamPath
	if rawQuery != "" {
		u += "?" + rawQuery
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	// The SESSION's workspace-scoped JWT — minted by Lens for this person's workspace only, held
	// server-side, never emitted. Lens resolves the workspace from the signed claim, so this
	// credential cannot read another tenant even if a path were built wrongly.
	req.Header.Set("Authorization", "Bearer "+t.token)
	req.Header.Set("Accept", "application/json")
	return a.client.Do(req)
}

// writeUpstreamFailure answers a failed product call, SEPARATING "nothing is listening" from
// "it is running and took longer than the client's whole-exchange bound".
//
// ⚠ WHY THE DISTINCTION IS NOT COSMETIC, AND WHY IT LIVES HERE RATHER THAN AT EVERY 502 IN THIS
// FILE. `forwardProduct` is the single `a.client.Do` that every metered AI surface goes through:
// all nine of them (four Docs write surfaces, docs-search, three Track issue surfaces,
// track-search) reach their upstream from this one line. Those are the routes where a model is
// doing the work, so they are the routes where the ten-second bound on `a.client` is a bound on
// MODEL LATENCY rather than on a network hiccup — stream.go's header measured that bound and
// called it "truncating every completion longer than that, which is most of them", then removed
// it from the one AI route that bills nobody. The Lens-side 502s in this file are balance,
// ledger and key reads; nothing behind them runs a model, so they are deliberately unchanged.
//
// ⚠ THE SHAPE IS THE ONE docs_ai_test.go ALREADY ARGUED FOR ONE STATUS DOWN. Two different 503s
// reach the browser on the ask route and mean opposite things, and only `code` separates them;
// its header records a day lost to a diagnosis read off a status alone. `502 unreachable` had
// exactly that problem: emitted both when nothing is there — where it is true — and when the
// upstream is healthy and still working, where it is false in the most expensive direction,
// because seven of the nine metered cards read it and tell the reader nothing was asked of the
// model.
//
// ⚠ WHAT THIS DOES NOT DO, ON PURPOSE. It does not change the bound (a threshold), and it does
// not change what any card says (a product decision about a money claim — see the queue entry).
// It puts the fact on the wire so whoever takes that decision has something to key on.
//
// ⚠ A CANCELLED REQUEST — the reader navigating away — is `context.Canceled`, not a deadline, and
// falls in the unreachable arm. That is not a claim anybody reads: there is no longer a browser
// on the other end of this response.
func writeUpstreamFailure(w http.ResponseWriter, product string, err error) {
	var ne net.Error
	if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &ne) && ne.Timeout()) {
		writeJSON(w, http.StatusBadGateway, map[string]string{
			"error": product + " upstream timed out",
			"code":  "UPSTREAM_TIMEOUT",
		})
		return
	}
	writeJSON(w, http.StatusBadGateway, map[string]string{"error": product + " upstream unreachable"})
}

// forward streams the upstream status, content-type and body back verbatim. Upstream
// status is preserved so a real not-found or error surfaces honestly rather than masked.
// (Capability-gated endpoints use proxyGated instead — a 404 there is "disabled", not a
// fault.)
func (a *app) forward(w http.ResponseWriter, r *http.Request, t tenant, upstreamPath, rawQuery string) {
	resp, err := a.doGet(r.Context(), t, upstreamPath, rawQuery)
	if err != nil {
		log.Printf("bff: upstream %s: %v", upstreamPath, err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream unreachable"})
		return
	}
	defer resp.Body.Close()

	relayContentType(w.Header(), resp.Header)
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

// proxyGated forwards GET → a fixed upstream path for a CAPABILITY-GATED Lens feature.
// Because a flag-off route and a real not-found are indistinguishable on the wire (both a
// generic 404 — verified against the running binary), the BFF resolves the ambiguity with
// the knowledge only it has (this endpoint proxies a gated feature):
//
//	upstream 404 → 200 {capability, enabled:false}                 // off — information, not a fault
//	upstream 200 → 200 {capability, enabled:true, data:<upstream>} // on — the real payload, wrapped
//	anything else → the upstream status as an error                // a genuine failure
//
// The client never special-cases a status code; it reads `enabled`.
//
// CAVEAT: this translation reads ANY upstream 404 as "capability off". That is safe
// only while every gated endpoint proxies a PARAMETERLESS collection path (as all
// current users do): a fixed path either exists (flag on) or is unregistered (flag
// off), so 404 is unambiguous. The moment a gated endpoint takes a path parameter
// (/v1/bonds/{id}), a genuine not-found — real feature, missing id — would be
// laundered into "disabled". Such an endpoint must NOT use proxyGated; it needs a
// discriminator (e.g. probe the collection root, or a Lens capability header).
func (a *app) proxyGated(upstreamPath, capability string) http.HandlerFunc {
	return a.requireTenant(func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodGet {
			methodNotAllowed(w, http.MethodGet)
			return
		}
		a.forwardGated(w, r, t, upstreamPath, capability)
	})
}

// wsProxyGated is proxyGated for a WORKSPACE-scoped Lens read. The caveat above does not bite:
// the one path parameter is the workspace id, taken from the SESSION and never from the client,
// and Lens answers a workspace the credential does not own with 403 (and no credential with 401),
// never 404. So on a pinned suffix a 404 still means only "this route is not registered here".
func (a *app) wsProxyGated(suffix, capability string) http.HandlerFunc {
	return a.requireTenant(func(w http.ResponseWriter, r *http.Request, t tenant) {
		if r.Method != http.MethodGet {
			methodNotAllowed(w, http.MethodGet)
			return
		}
		a.forwardGated(w, r, t, lensWorkspacePath(t, suffix), capability)
	})
}

// maxUpstreamReadBytes bounds an upstream response the BFF buffers before answering (the gated
// read and the product transform path). A streamed pass-through is not buffered and not capped.
const maxUpstreamReadBytes = 8 << 20

// errUpstreamTooLarge is readUpstreamCapped's refusal: the upstream sent more than the cap.
var errUpstreamTooLarge = errors.New("upstream response exceeds maxUpstreamReadBytes")

// readUpstreamCapped reads at most one byte past maxUpstreamReadBytes, so an oversized upstream
// is refused without being held in memory.
func readUpstreamCapped(r io.Reader) ([]byte, error) {
	body, err := io.ReadAll(io.LimitReader(r, maxUpstreamReadBytes+1))
	if err != nil {
		return nil, err
	}
	if len(body) > maxUpstreamReadBytes {
		return nil, errUpstreamTooLarge
	}
	return body, nil
}

func (a *app) forwardGated(w http.ResponseWriter, r *http.Request, t tenant, upstreamPath, capability string) {
	resp, err := a.doGet(r.Context(), t, upstreamPath, "")
	if err != nil {
		log.Printf("bff: upstream %s: %v", upstreamPath, err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream unreachable"})
		return
	}
	defer resp.Body.Close()

	switch resp.StatusCode {
	case http.StatusNotFound:
		writeJSON(w, http.StatusOK, map[string]any{"capability": capability, "enabled": false})
	case http.StatusOK:
		body, err := readUpstreamCapped(resp.Body)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream read"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"capability": capability, "enabled": true, "data": json.RawMessage(body)})
	default:
		writeJSON(w, resp.StatusCode, map[string]string{"error": "lens upstream error", "capability": capability})
	}
}

// proxyProduct forwards GET → a fixed path on a gatewayauth-gated product upstream
// (Track/Docs), attaching the transit proof and the SESSION's identity server-side.
// An unconfigured upstream answers an explicit 503 — the route exists in every
// deployment so the contract is visible; the environment decides which products are
// wired. Config guarantees these upstreams exist only in oidc mode, so there is
// always a real authenticated identity to forward.
func (a *app) proxyProduct(product, baseURL, secret, upstreamPath string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			methodNotAllowed(w, http.MethodGet)
			return
		}
		a.forwardProduct(w, r, product, baseURL, secret, upstreamPath, "", http.MethodGet, nil, nil)
	}
}

// forwardProduct is the SINGLE credential-attaching path for every gatewayauth-gated
// product route (Track/Docs). Keeping it one function means the transit-proof + identity
// attachment — and the guarantee that neither reaches the browser — lives in exactly one
// place. It attaches the proof + the SESSION's identity server-side, forwards
// GET → baseURL+upstreamPath(+?rawQuery), and preserves the upstream status HONESTLY: a
// 404 stays a 404, a 403 stays a 403 (NOT laundered — that is why these routes use this
// and not proxyGated). When transform is non-nil and the upstream is 200, the body is
// passed through it before being written (used only to project heavy fields off a list
// row); otherwise the body is streamed verbatim.
// forwardProduct is the ONE place a product credential is attached. It now carries the METHOD and
// an optional BODY so a write goes through the same path as a read: a sibling helper would have
// meant two places that attach X-Gateway-Auth and the session identity, and the whole argument for
// this function is that there is exactly one.
//
// method is the verb sent upstream. body is nil for reads; for writes it is the caller's request
// body, forwarded VERBATIM — the upstream owns its own validation, and re-encoding here would
// invent a second schema to drift from.
func (a *app) forwardProductWith(w http.ResponseWriter, r *http.Request, product, baseURL, secret, upstreamPath, rawQuery, method string, body io.Reader, transform func([]byte) ([]byte, error), extra http.Header) {
	if baseURL == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{
			"error": product + " upstream not configured on this BFF"})
		return
	}
	if a.auth == nil {
		// Unreachable by construction (loadConfig forbids products outside oidc
		// mode); fail closed anyway rather than forward an invented identity.
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{
			"error": product + " upstream requires oidc auth"})
		return
	}
	sess, ok := a.auth.sessionFrom(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{
			"error": "authentication required — sign in at /signin"})
		return
	}
	u := baseURL + upstreamPath
	if rawQuery != "" {
		u += "?" + rawQuery
	}
	req, err := http.NewRequestWithContext(r.Context(), method, u, body)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": product + " upstream request"})
		return
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("X-Gateway-Auth", secret)   // ← transit proof, server-side only
	req.Header.Set("X-User-Email", sess.email) // the workspace-membership join key
	req.Header.Set("X-User-Id", sess.sub)
	req.Header.Set("X-Auth-Iss", a.cfg.oidcIssuer)
	if sess.workspaceID != "" { // the Lens workspace Docs and Track bill this caller's AI cost to
		req.Header.Set("X-Talyvor-Workspace", sess.workspaceID)
	}
	for k, v := range extra { // server-side headers only, and never one of the five above
		if req.Header.Get(k) == "" {
			req.Header[k] = v
		}
	}
	resp, err := a.client.Do(req)
	if err != nil {
		log.Printf("bff: %s upstream %s: %v", product, upstreamPath, err)
		writeUpstreamFailure(w, product, err)
		return
	}
	defer resp.Body.Close()

	if transform != nil && resp.StatusCode == http.StatusOK {
		body, err := readUpstreamCapped(resp.Body)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": product + " upstream read"})
			return
		}
		out, err := transform(body)
		if err != nil {
			// An unexpected upstream shape — answer a gateway error rather than
			// forward something we could not project as intended.
			log.Printf("bff: %s transform %s: %v", product, upstreamPath, err)
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": product + " upstream shape"})
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- JSON this handler marshalled itself, under application/json
		_, _ = w.Write(out)
		return
	}

	relayContentType(w.Header(), resp.Header)
	// A download's filename is the upstream's (Docs' page export names the file after the page).
	if cd := resp.Header.Get("Content-Disposition"); cd != "" && w.Header().Get("Content-Disposition") == "" {
		w.Header().Set("Content-Disposition", cd)
	}
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

// forwardProduct is forwardProductWith with no extra headers — every product route but the member add.
func (a *app) forwardProduct(w http.ResponseWriter, r *http.Request, product, baseURL, secret, upstreamPath, rawQuery, method string, body io.Reader, transform func([]byte) ([]byte, error)) {
	a.forwardProductWith(w, r, product, baseURL, secret, upstreamPath, rawQuery, method, body, transform, nil)
}

// pathID reads a product (Track/Docs) id path parameter and refuses shapes that could rewrite the
// pinned upstream path — an empty segment, a traversal, or an embedded slash (the
// segments are client input). ServeMux already splits on '/', but %2F / %2e%2e can decode
// into one, so this is defence-in-depth; a valid opaque id then goes through
// url.PathEscape at the call site. On rejection it answers 400 and reports false.
func pathID(w http.ResponseWriter, name, v string) (string, bool) {
	bad := v == "" || v == "." || v == ".." || strings.Contains(v, "..") || strings.ContainsAny(v, "/\\")
	if !bad {
		for _, c := range v {
			if c < 0x20 || c == 0x7f {
				bad = true
				break
			}
		}
	}
	if bad {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid " + name})
		return "", false
	}
	return v, true
}

// docsSpaceDetail — GET /api/docs/spaces/{spaceID} → GET /v1/spaces/{spaceID}. Space
// detail is View-gated upstream and scoped to the pinned workspace by the session user's
// membership; a 404 outside it stays a 404 (plain proxy, not proxyGated). Streamed verbatim.
func (a *app) docsSpaceDetail() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			methodNotAllowed(w, http.MethodGet)
			return
		}
		spaceID, ok := pathID(w, "spaceID", r.PathValue("spaceID"))
		if !ok {
			return
		}
		if _, ok := a.docsWorkspaceFor(w, r); !ok {
			return
		}
		a.forwardProduct(w, r, "docs", a.cfg.docsBaseURL, a.cfg.docsGatewaySecret,
			"/v1/spaces/"+url.PathEscape(spaceID), "", http.MethodGet, nil, nil)
	}
}

// docsPageListOffsetRefusal is the 400 for an `offset` on the page list. It names the upstream
// fact rather than the policy, because the policy expires the day the fact does: talyvor-docs
// internal/page/handler.go#List parses `limit` alone, and internal/page/store.go's PageFilter.Offset
// — bound into the statement's OFFSET — is written by NOTHING in that repository, so the value is 0
// on every call. Wire that handler and this refusal should be lifted, not kept.
const docsPageListOffsetRefusal = "offset is not implemented upstream — talyvor-docs' page-list " +
	"handler reads only limit, so an offset would return the FIRST page with a 200 and no way to " +
	"tell; omit it (this route does not page)"

// docsPageList — GET /api/docs/spaces/{spaceID}/pages → GET /v1/spaces/{spaceID}/pages.
// The upstream returns []model.Page carrying the FULL ProseMirror `content` (and the
// `content_text` extraction) on EVERY row — listing a space would ship every page's whole
// document to draw a sidebar tree. The BFF projects BOTH fields away here (stripPageContentList);
// the full document is served by the page-DETAIL route. limit mirrors the upstream store's
// own semantics (default 100, cap 500).
//
// ⚠ `offset` IS REFUSED, NOT FORWARDED — AND IT USED TO BE FORWARDED KNOWINGLY. This comment
// said "the upstream List HANDLER reads only `limit` … so offset is forwarded for
// contract-completeness but is a no-op upstream today", and the wire carried
// `limit=100&offset=50` to an upstream that has never read the second half. track.go states this
// repo's rule for exactly that shape and enacts it for `labels`: "A parameter the upstream
// ignores is worse than one it rejects: the reply RENDERS AS FILTERED while being unfiltered …
// not a silent no-op (and not a forward that pretends to work)." Two routes in one BFF answered
// the same question in opposite directions; this one now gives the answer the repo already gave.
// See docs_pagelist_offset_test.go for the upstream census and for the other three forwarding
// routes, whose parameters ARE read.
//
// ⚠ CONSEQUENCE, STATED SO IT IS NOT MISTAKEN FOR PAGING: a space's page list is ONE page of at
// most 500 rows (100 by default) and there is no second page to ask for. A space with more pages
// than that cannot be listed in full through this route, by anyone, until the upstream handler
// reads an offset.
func (a *app) docsPageList() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			methodNotAllowed(w, http.MethodGet)
			return
		}
		spaceID, ok := pathID(w, "spaceID", r.PathValue("spaceID"))
		if !ok {
			return
		}
		// The KEY's presence is the claim, whatever its value: `offset=0` asks for the page this
		// route does serve, but a caller that sends it believes the route pages. Refused before
		// any dial — an upstream asked at all would answer with a first page the caller reads as
		// a later one.
		if _, sent := r.URL.Query()["offset"]; sent {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": docsPageListOffsetRefusal})
			return
		}
		limit := clampInt(r.URL.Query().Get("limit"), 100, 1, 500)
		raw := "limit=" + strconv.Itoa(limit)
		if _, ok := a.docsWorkspaceFor(w, r); !ok {
			return
		}
		a.forwardProduct(w, r, "docs", a.cfg.docsBaseURL, a.cfg.docsGatewaySecret,
			"/v1/spaces/"+url.PathEscape(spaceID)+"/pages", raw, http.MethodGet, nil, stripPageContentList)
	}
}

// docsPageDetail — GET /api/docs/spaces/{spaceID}/pages/{pageID} →
// GET /v1/spaces/{spaceID}/pages/{pageID}. Page detail requires BOTH ids: there is no
// top-level /v1/pages/{pageID} detail route upstream (only /v1/pages/{pageID}/links). This
// is where the full page content legitimately belongs, so it streams verbatim. View-gated;
// 404-not-403 outside the workspace stays a 404.
func (a *app) docsPageDetail() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			methodNotAllowed(w, http.MethodGet)
			return
		}
		spaceID, ok := pathID(w, "spaceID", r.PathValue("spaceID"))
		if !ok {
			return
		}
		pageID, ok := pathID(w, "pageID", r.PathValue("pageID"))
		if !ok {
			return
		}
		if _, ok := a.docsWorkspaceFor(w, r); !ok {
			return
		}
		a.forwardProduct(w, r, "docs", a.cfg.docsBaseURL, a.cfg.docsGatewaySecret,
			"/v1/spaces/"+url.PathEscape(spaceID)+"/pages/"+url.PathEscape(pageID), "", http.MethodGet, nil, nil)
	}
}

// stripPageContentList projects the heavy `content` (full ProseMirror JSON) and
// `content_text` (its plaintext extraction) off every row of a []model.Page list body,
// preserving every other field byte-for-byte (json.RawMessage values are untouched). A
// tree view needs title/depth/position/parent, never the document. Returns an error if the
// body is not a JSON array — an unexpected upstream shape the caller turns into a 502
// rather than forward. An empty list round-trips to `[]`.
func stripPageContentList(body []byte) ([]byte, error) {
	var rows []map[string]json.RawMessage
	if err := json.Unmarshal(body, &rows); err != nil {
		return nil, err
	}
	for _, row := range rows {
		delete(row, "content")
		delete(row, "content_text")
	}
	if rows == nil {
		rows = []map[string]json.RawMessage{}
	}
	return json.Marshal(rows)
}

// ⚠ THE TWO FILES IN THE BUNDLE A DEPLOY REPLACES IN PLACE.
//
// Everything Vite emits into assets/ carries a content hash in its NAME, so a new build cannot
// collide with a cached copy of an old one — that is what the hash is for. These two keep their
// names across every deploy and it is their CONTENT that changes, which makes them the only
// files a browser can serve stale.
//
// They were served with no freshness information at all — measured against the real binary,
// only Last-Modified. A browser then computes freshness heuristically FROM that Last-Modified
// (RFC 9111 §4.2.2), so the older a running deploy's bundle is, the longer the window in which
// a returning reader keeps the previous one. MEASURED IN CHROME against a matched control that
// differed in this one header: with it absent the browser issued NO request on a normal
// navigation and rendered the previous copy; with `no-cache` it asked and rendered the new one.
//
// The consequence is a blank page, not a lag: `pnpm build` empties dist, so a stale index.html
// asks for an assets/index-<oldhash>.js that no longer exists — and the fallback below answers
// a missing file with index.html, so the browser is handed HTML where it asked for a module.
//
// `no-cache`, not `no-store`: neither is a secret, and a stored copy is fine as long as the
// browser asks before using it. This is the same decision keys.go, billing.go, auth.go and
// version.go already make explicitly on every response that must not be stale — including
// /api/version, which carries the SAME FACT as version.json from the other half of this binary.
// See spa_cache_test.go for the measured rows.
// sw.js and manifest.webmanifest (B19.10) sit at fixed paths too, and a stale service worker is worse than
// a stale page: it keeps handling pushes with the old code until the browser asks again.
var unhashedBundleNames = map[string]bool{"index.html": true, "version.json": true, "sw.js": true, "manifest.webmanifest": true}

func isUnhashedBundleFile(cleanPath string) bool {
	return unhashedBundleNames[filepath.Base(cleanPath)]
}

func setMustRevalidate(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-cache")
}

// ⚠ A PATH THE BUILD OWNS IS ANSWERED BY THE BUILD OR BY 404 — NEVER BY THE SPA.
//
// The fallback below exists so a client-side route survives a hard refresh. It used to answer
// EVERY path that is not a file, which meant a request for a bundle file that is not there came
// back `200 text/html` — index.html, where the browser asked for a module. Measured against this
// binary with the real dist: `GET /assets/index-OLDHASH1.js` → 200, text/html, 1695 bytes; the
// same for a missing .css, a missing .woff2, and `/assets/` itself.
//
// That is the shape of two ordinary deploys: a browser holding the PREVIOUS index.html (see the
// freshness note above — `pnpm build` empties dist, so the hashes it names are gone), and a
// half-finished rsync that lands index.html without assets/. Measured in Chrome against a bundle
// whose index.html names hashes that are not on disk: four requests, ALL 200, `#root` empty, zero
// stylesheet rules, one console line about a MIME type. A white screen with nothing on the wire
// to see it by — which is why deploy/FULL-STACK-DEPLOY.md had to write "every curl check in this
// document passes, and the app is a white screen" instead of a check that catches it.
//
// WHY A PREFIX AND NOT AN EXTENSION. `/track/issues/42.5` is a page. Anything that reads the tail
// of a path for a dot 404s a client route, so the rule is about WHERE the build writes, not what
// a name looks like: `assets/` is Vite's assetsDir, every file in it is named by a hash of its own
// content, and the set of valid names there IS what is on disk. deploy/decision-expiry.sh holds
// the premise that vite.config.ts still leaves assetsDir at its default.
//
// `/index.html` IS DELIBERATELY NOT IN THE SET. The fallback is index.html: if it is missing,
// http.ServeFile already 404s, and a second guard on the same path would be an invariant held
// twice that no control could breach. `/version.json` IS in it — that one has no such second
// door, and apps/web/vite.config.ts and deploy/README.md both work around its absence today
// ("must PARSE as JSON", because `curl -f` succeeds against a bundle carrying no version at all).
//
// This is the same decision /api/* already gets one screen up: scoped away from the fallback so
// an unknown path 404s honestly instead of handing back a document.
const bundleAssetsDir = "assets"

// buildOwnedFiles are bundle files the build emits at a stable path — not content-hashed, so
// they are not under assetsDir, and not client routes either. A request for one of these is a
// request for a FILE, and the honest answer when it is absent is that it is absent.
var buildOwnedFiles = map[string]bool{"/version.json": true, "/sw.js": true, "/manifest.webmanifest": true}

func isBuildOwnedPath(cleanPath string) bool {
	if cleanPath == "/"+bundleAssetsDir || strings.HasPrefix(cleanPath, "/"+bundleAssetsDir+"/") {
		return true
	}
	return buildOwnedFiles[cleanPath]
}

// spaHandler serves the built web bundle, falling back to index.html for any path that
// is not an existing file (so client-side routes like /ledger survive a hard refresh) —
// except the paths the build owns, which 404. See isBuildOwnedPath above.
func (a *app) spaHandler() http.Handler {
	dist := filepath.Clean(a.cfg.webDist)
	index := filepath.Join(dist, "index.html")
	fs := http.FileServer(http.Dir(dist))
	if _, err := os.Stat(index); err != nil {
		log.Printf("bff: WARNING web bundle not found at %s — API works, app will 404 until you `pnpm build`", index)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		clean := filepath.Clean("/" + r.URL.Path) // rooted first, so ".." cannot climb above dist
		full := filepath.Join(dist, clean)
		// Contain within dist (defence in depth; http.FileServer already cleans).
		if full != dist && !strings.HasPrefix(full, dist+string(os.PathSeparator)) {
			http.NotFound(w, r)
			return
		}
		if st, err := os.Stat(full); err == nil && !st.IsDir() {
			if isUnhashedBundleFile(clean) {
				setMustRevalidate(w)
			} else if hashedSiteMedia.MatchString(clean) {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			}
			fs.ServeHTTP(w, r)
			return
		}
		if isBuildOwnedPath(clean) {
			http.NotFound(w, r) // a bundle file that is not on disk does not exist; do not hand back a document
			return
		}
		if page, err := os.ReadFile(index); err == nil {
			policy := appPagePolicy(page)
			if isPublicSitePath(clean) {
				policy = publicSitePolicy(policy)
			}
			w.Header().Set("Content-Security-Policy", policy)
		}
		setMustRevalidate(w)        // the fallback is index.html, which every deploy replaces in place
		http.ServeFile(w, r, index) // client route (or missing bundle → 404 from ServeFile)
	})
}

// maxDocsBody caps a page body relayed upstream. Docs validates its own payload; this only stops
// an unbounded body being buffered on the way through.
const maxDocsBody = 512 << 10

// docsSpaces — GET and POST /api/docs/spaces in the SESSION's workspace. This replaced a path built
// ONCE at registration from the pinned DOCS_WORKSPACE_ID, which meant every signed-in person read one
// shared wiki.
//
// ⚠ POST EXISTS BECAUSE THE PRODUCT WAS UNREACHABLE WITHOUT IT. Every create-page form lives inside a
// space, so a workspace with zero spaces had no way in — the empty list was a dead end on the live
// deploy. GET-only here is what made a create form on the space list impossible.
func (a *app) docsSpaces() http.HandlerFunc {
	return a.requireSession(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodPost {
			methodNotAllowed(w, "GET, POST")
			return
		}
		ws, ok := a.docsWorkspaceFor(w, r)
		if !ok {
			return
		}
		if r.Method == http.MethodGet {
			a.forwardProduct(w, r, "docs", a.cfg.docsBaseURL, a.cfg.docsGatewaySecret,
				docsWorkspacePath(ws, "/spaces"), "", http.MethodGet, nil, nil)
			return
		}
		body, ok := docsSpaceCreateBody(w, r, ws)
		if !ok {
			return
		}
		// ⚠ NOT docsWorkspacePath. Docs registers create as POST /v1/spaces — the workspace arrives in
		// the BODY, not the path (internal/space/handler.go; only List is under /workspaces/{wsID}).
		// Sending this to the list path would 404 or 405, not create anything.
		a.forwardProduct(w, r, "docs", a.cfg.docsBaseURL, a.cfg.docsGatewaySecret,
			"/v1/spaces", "", http.MethodPost, body, nil)
	})
}

// docsSpaceCreateBody rewrites a create-space body to carry the SESSION's workspace.
//
// ⚠ THIS IS THE ONE PLACE THE BFF DOES NOT FORWARD A DOCS BODY VERBATIM, and the divergence is
// deliberate. Elsewhere (docsCreatePage) the workspace is in the PATH, which the BFF builds, so the
// body can pass through untouched. On this route Docs reads workspace_id from the body and authorizes
// it against membership — so a body relayed verbatim would let the browser NAME the workspace it
// creates in. Membership means Docs would refuse a workspace the caller does not belong to, but a
// user in two workspaces could still create in the wrong one, and the field an attacker edits should
// not exist in the request at all. The session is the authority; the client never sends it.
//
// Everything ELSE passes through as sent. Decoding into a fixed struct would silently drop any field
// Docs supports and this file has not heard of — the same silently-ignored-default failure, moved one
// layer out. So the body stays a generic object and only workspace_id is overwritten.
func docsSpaceCreateBody(w http.ResponseWriter, r *http.Request, ws string) (io.Reader, bool) {
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxDocsBody))
	if err != nil {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "request body too large"})
		return nil, false
	}
	fields := map[string]json.RawMessage{}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &fields); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "request body must be a JSON object"})
			return nil, false
		}
	}
	pinned, err := json.Marshal(ws)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "could not pin workspace"})
		return nil, false
	}
	fields["workspace_id"] = pinned
	out, err := json.Marshal(fields)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "could not encode request"})
		return nil, false
	}
	return strings.NewReader(string(out)), true
}

// docsRelayBody reads a page-write body under maxDocsBody and answers for itself.
//
// ⚠ THE POINT IS *WHO ANSWERS*, NOT THE CAP. Handing `http.MaxBytesReader(w, r.Body, …)`
// straight to forwardProduct as the request body also caps the body — but the cap then trips
// mid-forward, and the forward reports what it sees: the upstream call failed. MEASURED
// (W4.46) on 75091a8, an oversize page create answered **502 {"error":"docs upstream
// unreachable"}** — the wrong CLASS (5xx says "retry, our fault"; the caller must shrink the
// body) naming the wrong SYSTEM (Docs is healthy and never received the request).
//
// This is the same fix, and the same reasoning, as the five AI routes already carry; see
// TestDocsAsk_OversizeQuestionIs413AndNotAnUpstreamDiagnosis. Reading first is what lets the
// BFF answer 413 itself, and it also guarantees an oversize body is never forwarded at all.
//
// ⚠ strings.NewReader(string(raw)), not bytes.NewReader(raw), and the reason is not style:
// `bytes` is not otherwise imported here, and ADDING an import shifts every line in this
// file by one. apps/web/src/pointerAudit.test.ts audits `file:line` pointers into this file
// and five of them broke on exactly that — measured in CI, not predicted. The sibling helper
// docsSpaceCreateBody above already spells it this way, so matching it costs one copy of a
// body already bounded at 512 KiB and keeps the diff to the lines this change is about.
func docsRelayBody(w http.ResponseWriter, r *http.Request) (io.Reader, bool) {
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxDocsBody))
	if err != nil {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "request body too large"})
		return nil, false
	}
	return strings.NewReader(string(raw)), true
}

// docsCreatePage — POST /api/docs/spaces/{spaceID}/pages. Body forwarded VERBATIM: Docs owns its
// schema (Create requires AccessEdit on the space), and re-encoding here would invent a second
// schema to drift from.
func (a *app) docsCreatePage() http.HandlerFunc {
	return a.requireSession(func(w http.ResponseWriter, r *http.Request) {
		spaceID, ok := pathID(w, "spaceID", r.PathValue("spaceID"))
		if !ok {
			return
		}
		if _, ok := a.docsWorkspaceFor(w, r); !ok {
			return
		}
		body, ok := docsRelayBody(w, r)
		if !ok {
			return
		}
		a.forwardProduct(w, r, "docs", a.cfg.docsBaseURL, a.cfg.docsGatewaySecret,
			"/v1/spaces/"+url.PathEscape(spaceID)+"/pages", "",
			http.MethodPost, body, nil)
	})
}

// docsUpdatePage — PATCH /api/docs/spaces/{spaceID}/pages/{pageID}. Requires AccessEdit upstream;
// a foreign id is a 404 there and passes through untouched.
func (a *app) docsUpdatePage() http.HandlerFunc {
	return a.requireSession(func(w http.ResponseWriter, r *http.Request) {
		spaceID, ok := pathID(w, "spaceID", r.PathValue("spaceID"))
		if !ok {
			return
		}
		pageID, ok := pathID(w, "pageID", r.PathValue("pageID"))
		if !ok {
			return
		}
		if _, ok := a.docsWorkspaceFor(w, r); !ok {
			return
		}
		body, ok := docsRelayBody(w, r)
		if !ok {
			return
		}
		a.forwardProduct(w, r, "docs", a.cfg.docsBaseURL, a.cfg.docsGatewaySecret,
			"/v1/spaces/"+url.PathEscape(spaceID)+"/pages/"+url.PathEscape(pageID),
			"", http.MethodPatch, body, nil)
	})
}
