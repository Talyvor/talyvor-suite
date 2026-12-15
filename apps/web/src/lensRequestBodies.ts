/**
 * THE SIX REQUEST BODIES THIS BFF BUILDS FOR talyvor-lens, AND THE POPULATION THEY COME OUT OF.
 *
 * This module is the shared half of two guards: `lensRequestBodyRegister.test.ts` holds every
 * body here to a `cannot` entry in `deploy/decision-expiry.sh`, and `aiRequestBodyRegister.test.ts`
 * next door subtracts this table from its own marshal census so the bodies it does NOT cover stay
 * counted rather than dropped. Both numbers used to be literals in a comment; they are derived here.
 *
 * ⚠ WHY THIS FAMILY IS DIFFERENT FROM THE DOCS ONE NEXT DOOR. Every body in `aiRequestBodyRegister`
 * is a NAMED Go struct, so its keys are findable by name. These six are anonymous maps and structs
 * — `json.Marshal(map[string]int64{"usd_cents": …})` and friends — which is exactly why the sibling
 * census puts them in its `anonymous` bucket and cannot name them. An anonymous literal is not a
 * lesser claim about another repository; it is the same claim with nowhere to hang a test.
 */

import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "../../..");
export const BFF_DIR = resolve(ROOT, "apps/bff");

export interface LensBody {
  /** the lens route this body is POSTed/PUT to, as the register spells it */
  route: string;
  /** repo-relative path of the file that BUILDS the body */
  file: string;
  /**
   * How the keys are written at the marshal site. `map-literal` is a one-line
   * `map[string]T{"k": v}`; `anon-struct` is a struct literal (or a decoded `var in struct`)
   * whose json tags are the keys.
   */
  kind: "map-literal" | "anon-struct";
  /**
   * The line the parse anchors on. It must occur EXACTLY ONCE in the file — asserted, because an
   * anchor that matches twice silently parses the wrong one and an anchor that matches zero times
   * parses nothing, which a set comparison would read as agreement.
   */
  anchor: string;
  /**
   * For `anon-struct` only: the enclosing func, so the struct is located inside it rather than by
   * the first `var in struct {` in the file. `keys.go` and `tenant.go` both hold more than one.
   */
  fn?: string;
  /** the talyvor-lens file the settle command greps */
  upstreamFile: string;
  /**
   * The FIXED-STRING anchor the settle command hands to `grep -F`. It is a column rather than a
   * derived value because it is the half a deployer actually runs — if it drifts from the route
   * above, the entry settles a different question, and that is what this table is for.
   */
  upstreamAnchor: string;
  /** the name the register entry and the UPSTREAM-BINDS-ONLY declaration both use */
  subject: string;
}

/**
 * ⚠ THE ORDER IS THE ORDER OF THE MEASURED VERDICT TABLE (see lensRequestBodyRegister.test.ts's
 * header): loud first, silent second. It is not alphabetical on purpose — the three routes whose
 * rename is SILENT are the reason this file exists.
 */
export const LENS_BODIES: LensBody[] = [
  {
    route: "POST /v1/workspaces/{wsID}/billing/checkout",
    file: "apps/bff/billing.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]int64{"usd_cents": in.USDCents})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor:
      'bill.post(authed, "/v1/workspaces/{wsID}/billing/checkout", func',
    subject: "lensCheckoutBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/lxc/convert",
    file: "apps/bff/convert.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]int64{"lxc_amount_ulxc": in.LXCAmountULXC})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor:
      'econ.post(authed, "/v1/workspaces/{wsID}/lxc/convert", func',
    subject: "lensConvertBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/api-keys",
    file: "apps/bff/keys.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMintKey(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor: 'authed.Post("/v1/workspaces/{wsID}/api-keys", func',
    subject: "lensMintKeyBody",
  },
  {
    route: "POST /v1/provision",
    file: "apps/bff/tenant.go",
    kind: "anon-struct",
    fn: "func (a *app) provision(",
    anchor: "json.Marshal(struct {",
    upstreamFile: "cmd/lens/provision_handler.go",
    upstreamAnchor: "type provisionRequest struct",
    subject: "lensProvisionBody",
  },
  {
    route: "PUT /v1/workspaces/{wsID}/distill",
    file: "apps/bff/distill.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"distill_policy": policy})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor: 'authed.Put("/v1/workspaces/{wsID}/distill", func',
    subject: "lensDistillBody",
  },
  {
    route: "PUT /v1/workspaces/{wsID}/cache-poolable",
    file: "apps/bff/tenant.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]bool{"cache_poolable": poolable})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor: 'authed.Put("/v1/workspaces/{wsID}/cache-poolable", func',
    subject: "lensCachePoolableBody",
  },
  // B8.2 — the Features screen's two switches.
  {
    route: "PUT /v1/workspaces/{wsID}/tare",
    file: "apps/bff/features.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"tare_policy": *in.TarePolicy})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor: 'authed.Put("/v1/workspaces/{wsID}/tare", func',
    subject: "lensTareBody",
  },
  {
    route: "PUT /v1/workspaces/{wsID}/cost-optimize-routing",
    file: "apps/bff/features.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]bool{"cost_optimize_routing": *in.CostOptimizeRouting})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor:
      'authed.Put("/v1/workspaces/{wsID}/cost-optimize-routing", func',
    subject: "lensCostRoutingBody",
  },
  // B27.37 — the Tare prose model's opt-in, beside the Tare policy.
  {
    route: "PUT /v1/workspaces/{wsID}/tare-model",
    file: "apps/bff/features.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]bool{"enabled": *in.TareModel})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor: 'authed.Put("/v1/workspaces/{wsID}/tare-model", func',
    subject: "lensTareModelBody",
  },
  // B27.38 — the Tare training opt-in, with the signed-in owner as "by".
  {
    route: "PUT /v1/workspaces/{wsID}/tare-training",
    file: "apps/bff/features.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"enabled": *in.TareTraining, "by": by})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor: 'authed.Put("/v1/workspaces/{wsID}/tare-training", func',
    subject: "lensTareTrainingBody",
  },
  // B11.2 — the shared-document-conversions consent, a switch Lens had and nothing called.
  {
    route: "PUT /v1/workspaces/{wsID}/distill-poolable",
    file: "apps/bff/features.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]bool{"distill_poolable": *in.DistillPoolable})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor: 'authed.Put("/v1/workspaces/{wsID}/distill-poolable", func',
    subject: "lensDistillPoolableBody",
  },
  // B18.22 — request logging, and the workspace's spending limit (created, then changed).
  {
    route: "PUT /v1/workspaces/{wsID}/logging",
    file: "apps/bff/features.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]string{"logging_policy": *in.LoggingPolicy})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor: 'authed.Put("/v1/workspaces/{wsID}/logging", func',
    subject: "lensLoggingBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/budgets",
    file: "apps/bff/features.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]any{"scope": "workspace", "period": "monthly"',
    upstreamFile: "internal/budgets/budgets.go",
    upstreamAnchor: 'authed.Post("/v1/workspaces/{wsID}/budgets", func',
    subject: "lensBudgetCreateBody",
  },
  {
    route: "PATCH /v1/workspaces/{wsID}/budgets/{id}",
    file: "apps/bff/features.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"period": b.Period',
    upstreamFile: "internal/budgets/budgets.go",
    upstreamAnchor: 'authed.Patch("/v1/workspaces/{wsID}/budgets/{id}", func',
    subject: "lensBudgetUpdateBody",
  },
  // B13.3 — the plan a subscriber picks on /plans.
  {
    route: "POST /v1/workspaces/{wsID}/billing/subscribe",
    file: "apps/bff/billing.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"plan": in.Plan})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor:
      'subs.post(authed, "/v1/workspaces/{wsID}/billing/subscribe", func',
    subject: "lensSubscribeBody",
  },
  // B18.20 — the plan a subscriber moves to on /plans.
  {
    route: "POST /v1/workspaces/{wsID}/billing/subscription/plan",
    file: "apps/bff/billing.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"plan": change.Plan})',
    upstreamFile: "cmd/lens/main.go",
    upstreamAnchor:
      'subs.post(authed, "/v1/workspaces/{wsID}/billing/subscription/plan", func',
    subject: "lensPlanChangeBody",
  },
  // B27.27 — a BYOK subscriber's own provider key, added or replaced on Settings.
  {
    route: "PUT /v1/workspaces/{wsID}/provider-keys/{provider}",
    file: "apps/bff/provider_keys.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"key": in.Key})',
    upstreamFile: "cmd/lens/provider_keys_routes.go",
    upstreamAnchor:
      "func newProviderKeyPutHandler(s *byok.Store) http.HandlerFunc {",
    subject: "lensProviderKeyBody",
  },
  // B68.66 — the Slack, Teams or Discord webhook sent approvals and receipts, saved on Settings.
  {
    route: "PUT /v1/workspaces/{wsID}/approval-chat",
    file: "apps/bff/approval_chat.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"kind": in.Kind, "url": in.URL,',
    upstreamFile: "cmd/lens/approval_chat_routes.go",
    upstreamAnchor: "func newApprovalChatPutHandler(s *approvalchat.Store) http.HandlerFunc {",
    subject: "lensApprovalChatBody",
  },
  // B21.4 — Features' Stored answers: deleting them, and asking Talyvor to delete everything.
  {
    route: "DELETE /v1/workspaces/{wsID}/stored-answers",
    file: "apps/bff/stored_answers.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]string{"scope": in.Scope, "confirm": in.Confirm})',
    upstreamFile: "internal/storedanswers/http.go",
    upstreamAnchor:
      "func DeleteHandler(store Deleter, wsm WorkspaceLookup) http.HandlerFunc {",
    subject: "lensStoredAnswersDeleteBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/deletion-requests",
    file: "apps/bff/stored_answers.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"note": "Asked from Features"})',
    upstreamFile: "internal/storedanswers/http.go",
    upstreamAnchor: "func FileRequestHandler(store Deleter) http.HandlerFunc {",
    subject: "lensDeletionRequestBody",
  },
  // B46.16 — sign-up names the workspace.
  {
    route: "PUT /v1/workspaces/{wsID}/name",
    file: "apps/bff/workspace_name.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"name": in.Name})',
    upstreamFile: "cmd/lens/workspace_name_handler.go",
    upstreamAnchor:
      'r.Put("/v1/workspaces/{wsID}/name", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensWorkspaceNameBody",
  },
  // B52.36 — Settings → Members makes an invite link into the workspace.
  {
    route: "POST /v1/workspaces/{wsID}/member-invites",
    file: "apps/bff/workspace_members.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"max_uses": in.MaxUses, "expires_at": in.ExpiresAt})',
    upstreamFile: "cmd/lens/workspace_members_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/member-invites", keyOwnerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMemberInviteBody",
  },
  // B28.70 — Settings → Team and roles gives an email a role.
  {
    route: "PUT /v1/workspaces/{wsID}/roles",
    file: "apps/bff/workspace_roles.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"email": strings.TrimSpace(in.Email), "role": in.Role})',
    upstreamFile: "cmd/lens/workspace_roles_handler.go",
    upstreamAnchor:
      'r.Put("/v1/workspaces/{wsID}/roles", keyOwnerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensWorkspaceRoleBody",
  },
  // B19.4 — the Agent Bank: creating an agent (B57.124: with its helper's colour; B61.102: or its picture; B48.18: fiat, crypto or both), issuing it a key, moving LXC, its rules, paying.
  {
    route: "POST /v1/workspaces/{wsID}/agents",
    file: "apps/bff/agent_bank.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"name": in.Name, "colour": in.Colour, "picture": in.Picture, "fiat_currency": in.FiatCurrency, "wallet_kind": in.WalletKind})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentCreateBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/keys",
    file: "apps/bff/agent_bank.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"name": keyName})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/keys", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentKeyBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/fund",
    file: "apps/bff/agent_bank.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]int64{"amount_ulxc": in.AmountULXC})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      "move := func(fn func(ctx context.Context, workspaceID, agentID string, amount int64) (int64, error)) http.HandlerFunc {",
    subject: "lensAgentMoveBody",
  },
  // B68.6 — the owner writes to an agent in its thread (Lens B68.2).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/messages",
    file: "apps/bff/agent_threads.go",
    kind: "map-literal",
    anchor: 'map[string]any{"body": words, "attachments": in.Attachments, "links": in.Links}',
    upstreamFile: "cmd/lens/agent_thread_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/messages", threadOwnerSide(bank, func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensThreadMessageBody",
  },
  // B69.27 — the owner chooses, shortlists or un-chooses an item of a plan (Lens B69.3).
  {
    route: "PATCH /v1/workspaces/{wsID}/plans/{planID}/items/{itemID}",
    file: "apps/bff/agent_plans.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"state": in.State})',
    upstreamFile: "cmd/lens/agent_plans_handler.go",
    upstreamAnchor:
      'r.Patch("/v1/workspaces/{wsID}/plans/{planID}/items/{itemID}", planOwnerSide(bank, func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPlanItemStateBody",
  },
  // B69.45 — the owner answers one of the agent's questions in its thread (Lens B69.44).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/questions/{questionID}/answer",
    file: "apps/bff/agent_threads.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]int{"answer": *in.Answer})',
    upstreamFile: "cmd/lens/agent_thread_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/questions/{questionID}/answer", threadOwnerSide(bank, func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensThreadQuestionAnswerBody",
  },
  // B69.28 — whether giving an agent exactly this at a service widens what it holds, and the challenge (Lens B69.1).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/services/{serviceID}/challenge",
    file: "apps/bff/agent_services.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentServiceChallenge(",
    anchor: "var in struct {",
    upstreamFile: "internal/economy/agent_services.go",
    upstreamAnchor: "type ServiceGrant struct",
    subject: "lensAgentServiceChallengeBody",
  },
  // B69.28 — connect, widen or narrow an agent's service; a widening carries the passkey's assertion (Lens B69.1).
  {
    route: "PUT /v1/workspaces/{wsID}/agents/{agentID}/services/{serviceID}",
    file: "apps/bff/agent_services.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentServiceConnection(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_services_handler.go",
    upstreamAnchor: "readGrant := func(w http.ResponseWriter, req *http.Request) (economy.ServiceGrant, *passkey.Assertion, bool) {",
    subject: "lensAgentServiceGrantBody",
  },
  // B69.29 — the owner switches a plan's link on, or changes what its page shows (Lens B69.4).
  {
    route: "POST /v1/workspaces/{wsID}/plans/{planID}/shares",
    file: "apps/bff/plan_shares.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]bool{"prices": *in.Prices, "who": *in.Who})',
    upstreamFile: "internal/economy/plan_shares.go",
    upstreamAnchor: "type PlanShareFields struct",
    subject: "lensPlanShareBody",
  },
  // B68.89 — the Sign in with Talyvor page's wait, and a business registering a site (Lens B68.58).
  {
    route: "POST /signin/requests/{requestID}/wait",
    file: "apps/bff/signin_sites.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"wait": in.Wait})',
    upstreamFile: "cmd/lens/sign_in_handler.go",
    upstreamAnchor: 'r.Post("/signin/requests/{requestID}/wait", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensSignInWaitBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/signin-sites",
    file: "apps/bff/signin_sites.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"name": in.Name, "logo_url": in.LogoURL, "redirect_uris": in.RedirectURIs})',
    upstreamFile: "internal/economy/sign_in.go",
    upstreamAnchor: "type SignInSiteRequest struct",
    subject: "lensSignInSiteBody",
  },
  // B69.33 — the owner keeps a traveller in Lens's locked store (Lens B69.7).
  {
    route: "POST /v1/workspaces/{wsID}/travellers",
    file: "apps/bff/travel_details.go",
    kind: "anon-struct",
    fn: "func (a *app) handleTravellers(",
    anchor: "var in struct {",
    upstreamFile: "internal/partners/servicebook.go",
    upstreamAnchor: "type TravellerDetails struct",
    subject: "lensTravellerBody",
  },
  // B69.50 — the owner's passkey assertion over one traveller's show challenge (Lens B69.48).
  {
    route: "POST /v1/workspaces/{wsID}/travellers/{travellerID}/show",
    file: "apps/bff/travel_details.go",
    kind: "anon-struct",
    fn: "func (a *app) handleTravellerShow(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/travellers_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/travellers/{travellerID}/show", travellerOwnerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensTravellerShowBody",
  },
  {
    route: "PUT /v1/workspaces/{wsID}/agents/{agentID}/rules",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func agentRulesFields(",
    anchor: "var in struct {",
    upstreamFile: "internal/economy/agent_rules.go",
    upstreamAnchor: "type AgentRules struct {",
    subject: "lensAgentRulesBody",
  },
  // B55.14 — a looser save carries its assertion beside the rules (Lens B55.13).
  {
    route: "PUT /v1/workspaces/{wsID}/agents/{agentID}/rules",
    file: "apps/bff/agent_bank.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]any{"rules": json.RawMessage(rules), "assertion": signed.Assertion})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Put("/v1/workspaces/{wsID}/agents/{agentID}/rules", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentRulesSignedBody",
  },
  // B55.14 — what a change would do to an agent's rules, and the challenge a looser one is signed over.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/rules/challenge",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentRulesChallenge(",
    anchor: "var in struct {",
    upstreamFile: "internal/economy/agent_rules_loosen.go",
    upstreamAnchor: "type RulesProposal struct {",
    subject: "lensAgentRulesChallengeBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/pay",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentPay(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/pay", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentPayBody",
  },
  // B19.24 — issuing an agent its test-mode card: the cardholder's name, email and billing address.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/card",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentCard(",
    anchor: "var in struct {",
    upstreamFile: "internal/agentcard/agentcard.go",
    upstreamAnchor: "type Cardholder struct {",
    subject: "lensAgentCardBody",
  },
  // B19.20 — pausing every agent, and one, with the reason.
  {
    route: "POST /v1/workspaces/{wsID}/agents/pause-all",
    file: "apps/bff/agent_bank.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"reason": in.Reason})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/pause-all", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentPauseAllBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/pause",
    file: "apps/bff/agent_bank.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"reason": why.Reason})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/pause", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentPauseBody",
  },
  // B52.6 — Talyvor Connect: an assistant pays from an agent on a Connect token Lens binds to it, and creates, describes,
  // limits and pauses agents on the person's own credential (apps/bff/mcp_agents.go).
  {
    route: "POST /v1/auth/connect-token",
    file: "apps/bff/mcp_agents.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]any{"workspace_id": t.workspaceID, "user_id": t.workspaceID, "client_id": g.ClientID, "agent_id": agentID, "scopes": []string{scope}})',
    upstreamFile: "cmd/lens/connect_token_handler.go",
    upstreamAnchor: "func newConnectTokenMintHandler(authManager *auth.Manager, agents connectAgents) http.HandlerFunc {",
    subject: "lensConnectTokenBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/pay",
    file: "apps/bff/mcp_agents.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"to_agent_id": to, "amount_minor": amount, "currency": currency, "memo": memo})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/pay", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentPayBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents",
    file: "apps/bff/mcp_agents.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"name": name, "wallet_kind": kind, "fiat_currency": fiat})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentCreateBody",
  },
  {
    route: "PATCH /v1/workspaces/{wsID}/agents/{agentID}",
    file: "apps/bff/mcp_agents.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"description": purpose})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Patch("/v1/workspaces/{wsID}/agents/{agentID}", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentUpdateBody",
  },
  // putAgentLimits's PUT …/rules is not a row: it sends back the rules Lens just read, every key as Lens wrote it, so
  // it names no key set of its own (Lens's PUT refuses an unknown key 400).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/pause",
    file: "apps/bff/mcp_agents.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"reason": reason})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/pause", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentPauseBody",
  },
  // B19.21 — a scheduled payment, and an automatic top-up. B28.480: built once for the schedule and its challenge, with the
  // assertion Lens B28.477 asks for once the workspace has a key.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/schedules",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func scheduleCreateBody(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/schedules", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentScheduleBody",
  },
  // B28.77 — an edit of a schedule (Lens B28.347's ScheduleEdit): only the fields the owner changed.
  {
    route: "PATCH /v1/workspaces/{wsID}/agents/schedules/{scheduleID}",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func scheduleEditBody(",
    anchor: "var in struct {",
    // Lens decodes the body into economy.ScheduleEdit, so its keys are bound there; the handler adds only the assertion (B28.477).
    upstreamFile: "internal/economy/agent_schedules.go",
    upstreamAnchor: "type ScheduleEdit struct",
    subject: "lensAgentScheduleEditBody",
  },
  {
    route: "PUT /v1/workspaces/{wsID}/agents/{agentID}/topup",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentTopUp(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Put("/v1/workspaces/{wsID}/agents/{agentID}/topup", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentTopUpBody",
  },
  // B28.377 — a prompt scheduled from Chat, asked at its time on the agent's wallet. B28.125 builds the handler in
  // talyvor-lens beside the payment schedules; until it lands the settle command finds no anchor and fails, as it must.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/prompt-schedules",
    file: "apps/bff/prompt_schedules.go",
    kind: "anon-struct",
    fn: "func (a *app) handlePromptSchedule(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/prompt-schedules", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPromptScheduleBody",
  },
  // B28.127 — a chat shared as a link: the copy of its questions and answers Lens keeps until the link is turned off.
  // The talyvor-lens item after B28.127 mounts the handler; until it lands the settle command finds no anchor and fails,
  // as it must.
  {
    route: "POST /v1/workspaces/{wsID}/chat-shares",
    file: "apps/bff/chat_shares.go",
    kind: "anon-struct",
    fn: "func chatShareRequest(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/chat_shares_handler.go",
    upstreamAnchor: 'r.Post("/v1/workspaces/{wsID}/chat-shares", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensChatShareBody",
  },
  // B20.3 — the marketplace: publishing a listing, and using one.
  {
    route: "POST /v1/workspaces/{wsID}/marketplace/listings",
    file: "apps/bff/marketplace.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketListings(",
    anchor: "var in struct {",
    upstreamFile: "internal/market/market.go",
    upstreamAnchor: "type Draft struct {",
    subject: "lensMarketPublishBody",
  },
  // B54.49 — its ceiling, max_price_usd_micros, is the price the page showed (Lens B32.23).
  {
    route: "POST /v1/workspaces/{wsID}/marketplace/listings/{listingID}/use",
    file: "apps/bff/marketplace.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketUse(",
    anchor: "var in struct {",
    upstreamFile: "internal/market/use.go",
    upstreamAnchor: "type UseRequest struct {",
    subject: "lensMarketUseBody",
  },
  // B68.108 — a listing shared in a chat (Lens B68.62), and Hire from its card: the marketplace's use, as above, with
  // the price the card showed as its ceiling (max_price_usd_micros, Lens B32.23).
  {
    route: "POST /v1/workspaces/{wsID}/marketplace/shares",
    file: "apps/bff/market_chat_shares.go",
    kind: "anon-struct",
    fn: "func (a *app) marketShare(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/market_chat_share_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/marketplace/shares", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMarketShareBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/marketplace/shares/{ref}/use",
    file: "apps/bff/market_chat_shares.go",
    kind: "anon-struct",
    fn: "func (a *app) marketShareUse(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/market_chat_share_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/marketplace/shares/{ref}/use", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMarketShareUseBody",
  },
  // B20.11 — reporting a listing to Talyvor's review.
  {
    route: "POST /v1/marketplace/listings/{listingID}/reports",
    file: "apps/bff/marketplace.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketReport(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/market_handler.go",
    upstreamAnchor:
      'r.Post("/v1/marketplace/listings/{listingID}/reports", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMarketReportBody",
  },
  // B32.59 — a licence renewed from the Licences page: the same offer licensed again.
  {
    route:
      "POST /v1/workspaces/{wsID}/marketplace/listings/{listingID}/licences",
    file: "apps/bff/marketplace.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketLicense(",
    anchor: "var in struct {",
    upstreamFile: "internal/market/licences.go",
    upstreamAnchor: "type LicenceRequest struct {",
    subject: "lensMarketLicenceBody",
  },
  // B32.58 — Remix this, and declaring a held copy's original as a parent: the remix licence accepted.
  {
    route: "POST /v1/workspaces/{wsID}/marketplace/listings/{listingID}/remix",
    file: "apps/bff/marketplace.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketRemix(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/market_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/marketplace/listings/{listingID}/remix", marketOwnerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMarketRemixBody",
  },
  // B28.162 — a seller uploads a new version of their listing, with a changelog.
  {
    route: "POST /v1/workspaces/{wsID}/marketplace/listings/{listingID}/versions",
    file: "apps/bff/marketplace.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketVersion(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/market_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/marketplace/listings/{listingID}/versions", marketOwnerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMarketVersionBody",
  },
  // B41.85 — a seller rates and labels their listing, and a workspace saves its content filter.
  {
    route: "PUT /v1/workspaces/{wsID}/marketplace/listings/{listingID}/content-labels",
    file: "apps/bff/marketplace.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketContentLabels(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/market_handler.go",
    upstreamAnchor:
      'r.Put("/v1/workspaces/{wsID}/marketplace/listings/{listingID}/content-labels", marketOwnerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMarketContentLabelsBody",
  },
  {
    route: "PUT /v1/workspaces/{wsID}/marketplace/content-filter",
    file: "apps/bff/marketplace.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketContentFilter(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/market_handler.go",
    upstreamAnchor:
      'r.Put("/v1/workspaces/{wsID}/marketplace/content-filter", marketOwnerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMarketContentFilterBody",
  },
  // B32.60 — a seller saves their tax details.
  {
    route: "PUT /v1/workspaces/{wsID}/marketplace/seller-tax",
    file: "apps/bff/marketplace.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketSellerTax(",
    anchor: "var in struct {",
    upstreamFile: "internal/sellertax/sellertax.go",
    upstreamAnchor: "type Input struct {",
    subject: "lensSellerTaxBody",
  },
  // B20.12 — the operator takes a listing down, with a reason.
  {
    route: "POST /v1/admin/marketplace/listings/{listingID}/takedown",
    file: "apps/bff/market_review.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketTakedown(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/market_handler.go",
    upstreamAnchor:
      "func newMarketTakedownHandler(store *market.Store, refunder market.Refunder) http.Handler {",
    subject: "lensMarketTakedownBody",
  },
  // B27.29 — every operator action is recorded in Lens's operator trail.
  {
    route: "POST /v1/admin/operator-audit/record",
    file: "apps/bff/operator_audit.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]string{"action": act.action, "target": act.target, "detail": act.detail})',
    upstreamFile: "cmd/lens/operator_audit_handler.go",
    upstreamAnchor:
      "func newOperatorAuditRecordHandler(store operatorAuditStore) http.Handler {",
    subject: "lensOperatorAuditRecordBody",
  },
  // B20.6 — a seller connects a Stripe account to be paid.
  {
    route: "POST /v1/workspaces/{wsID}/marketplace/payouts/connect",
    file: "apps/bff/marketplace.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMarketPayoutsConnect(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/market_payout_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/marketplace/payouts/connect", marketOwnerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMarketPayoutConnectBody",
  },
  // B19.10 — approvals with Face ID and pushes on the phone (Lens B19.16 keeps passkeys and subscriptions).
  {
    route: "POST /v1/workspaces/{wsID}/agents/passkeys",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handlePasskeys(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/passkeys", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPasskeyRegisterBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/approvals/{approvalID}/approve",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentDecision(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor: "decide := func(approve bool) http.HandlerFunc {",
    subject: "lensApprovalDecisionBody",
  },
  // B54.34 — approving with always allow asks for a challenge over that allowance too (Lens B54.29).
  {
    route: "POST /v1/workspaces/{wsID}/agents/approvals/{approvalID}/challenge",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleApprovalChallenge(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/approvals/{approvalID}/challenge", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensApprovalChallengeBody",
  },
  // B55.3 — a key waiting from another device, let in by a key the workspace has (Lens B55.1).
  {
    route: "POST /v1/workspaces/{wsID}/agents/keys/enrolments/{id}/approve",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleKeyEnrolmentAction(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/key_enrolments_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/keys/enrolments/{id}/approve", keyOwnerOnly(ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensKeyEnrolmentApproveBody",
  },
  // B55.54 — a new recovery code signed with a key the workspace has, and a key got back when every key was removed
  // (Lens B55.48). The recover row's body is also what …/keys/recover/complete is sent, without the code.
  {
    route: "POST /v1/workspaces/{wsID}/keys/recovery-code",
    file: "apps/bff/key_recovery.go",
    kind: "anon-struct",
    fn: "func (a *app) handleRecoveryCode(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/key_recovery_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/keys/recovery-code", keyOwnerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensRecoveryCodeBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/keys/recover",
    file: "apps/bff/key_recovery.go",
    kind: "anon-struct",
    fn: "func (a *app) relayRecoveryKey(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/key_recovery_handler.go",
    upstreamAnchor: "type recoveryKeyBody struct",
    subject: "lensKeyRecoverBody",
  },
  // B41.8 — resuming an agent, or every agent, signed with Face ID once the workspace has a passkey (Lens B41.108).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/resume",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func resumeBody(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor: "authorizeResume := func(w http.ResponseWriter, req *http.Request, agentID string) bool {",
    subject: "lensAgentResumeBody",
  },
  // B59.12 — changing the workspace's kind of money, signed over the challenge for that kind (Lens B59.46); the
  // challenge (POST …/account/money-kind/challenge) is the same body without the assertion.
  {
    route: "PUT /v1/workspaces/{wsID}/account/money-kind",
    file: "apps/bff/workspace_account.go",
    kind: "anon-struct",
    fn: "func (a *app) handleWorkspaceMoneyKind(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/workspace_money_kind_handler.go",
    upstreamAnchor: 'r.Put("/v1/workspaces/{wsID}/account/money-kind", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensWorkspaceMoneyKindBody",
  },
  // B28.40 — a Business account's second approver, signed over the challenge for that line (Lens B28.315); the
  // challenge (POST …/second-approver/challenge) is the same body without the assertion.
  {
    route: "PUT /v1/workspaces/{wsID}/second-approver",
    file: "apps/bff/second_approver.go",
    kind: "anon-struct",
    fn: "func (a *app) handleSecondApprover(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/second_approver_handler.go",
    upstreamAnchor: 'r.Put("/v1/workspaces/{wsID}/second-approver", businessOwnerOnly(func(w http.ResponseWriter, req *http.Request, by string) {',
    subject: "lensSecondApproverBody",
  },
  // B61.59 — the owner changes the account's plan from Settings, Plan (Lens B61.57).
  {
    route: "PUT /v1/workspaces/{wsID}/plan",
    file: "apps/bff/workspace_plan.go",
    kind: "anon-struct",
    fn: "func (a *app) handleWorkspacePlanChange(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/plan_gates_handler.go",
    upstreamAnchor: "func newWorkspacePlanChangeHandler(pool *pgxpool.Pool, paidRefused bool) http.HandlerFunc {",
    subject: "lensWorkspacePlanChangeBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/push/subscriptions",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handlePushSubscriptions(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/push/subscriptions", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPushSubscribeBody",
  },
  {
    route: "DELETE /v1/workspaces/{wsID}/agents/push/subscriptions",
    file: "apps/bff/agent_bank.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"endpoint": in.Endpoint})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Delete("/v1/workspaces/{wsID}/agents/push/subscriptions", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPushUnsubscribeBody",
  },
  // B22.10 — Agent Wallets' money between owners (Lens B22.3, B22.5).
  {
    route: "PUT /v1/workspaces/{wsID}/agents/{agentID}/handle",
    file: "apps/bff/wallet_money.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentHandle(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_transfers_handler.go",
    upstreamAnchor:
      'r.Put("/v1/workspaces/{wsID}/agents/{agentID}/handle", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentHandleBody",
  },
  // Sending and requesting decode one shared struct upstream: each settle command pins its tags and
  // that its own route decodes it.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/send",
    file: "apps/bff/wallet_money.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentSend(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_transfers_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/send", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentSendBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/requests",
    file: "apps/bff/wallet_money.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentRequest(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_transfers_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/requests", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentRequestBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/loans",
    file: "apps/bff/wallet_money.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentLoan(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/company_loans_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/loans", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentLoanBody",
  },
  // B22.12 — Agent Wallets' escrow, pots, simulated orders and cash-out (Lens B22.6, B22.7, B22.8, B22.9).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/escrows",
    file: "apps/bff/wallet_holdings.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentEscrow(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_escrows_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/escrows", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentEscrowBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/escrows/{escrowID}/dispute",
    file: "apps/bff/wallet_holdings.go",
    kind: "anon-struct",
    fn: "func (a *app) handleEscrowDispute(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_escrows_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/escrows/{escrowID}/dispute", payerAct(func(req *http.Request, wsID, escrowID string) (economy.Escrow, error) {',
    subject: "lensEscrowDisputeBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/pots",
    file: "apps/bff/wallet_holdings.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentPots(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_pots_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/pots", agentOrOwner(func(w http.ResponseWriter, req *http.Request, ws, agentID string) {',
    subject: "lensAgentPotBody",
  },
  // One marshal site serves …/in and …/out: Lens mounts both from one loop over the same decoder.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/pots/{potID}/in",
    file: "apps/bff/wallet_holdings.go",
    kind: "anon-struct",
    fn: "func (a *app) handlePotMove(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_pots_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/pots/{potID}/"+dir, agentOrOwner(func(w http.ResponseWriter, req *http.Request, ws, agentID string) {',
    subject: "lensPotMoveBody",
  },
  {
    route: "PUT /v1/workspaces/{wsID}/agents/{agentID}/pots/{potID}/lock",
    file: "apps/bff/wallet_holdings.go",
    kind: "anon-struct",
    fn: "func (a *app) handlePotLock(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_pots_handler.go",
    upstreamAnchor:
      'r.Put("/v1/workspaces/{wsID}/agents/{agentID}/pots/{potID}/lock", agentOrOwner(func(w http.ResponseWriter, req *http.Request, ws, agentID string) {',
    subject: "lensPotLockBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/portfolios",
    file: "apps/bff/wallet_holdings.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentPortfolios(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/sim_trading_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/portfolios", agentOrOwner(func(w http.ResponseWriter, req *http.Request, ws, agentID string) {',
    subject: "lensPortfolioBody",
  },
  // Lens decodes the named economy.SimOrderInput; its settle command pins that struct's tags and that this
  // route decodes it. mode is never sent, so every order is simulated.
  {
    route:
      "POST /v1/workspaces/{wsID}/agents/{agentID}/portfolios/{pfID}/orders",
    file: "apps/bff/wallet_holdings.go",
    kind: "anon-struct",
    fn: "func (a *app) handlePortfolioOrder(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/sim_trading_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/portfolios/{pfID}/orders", agentOrOwner(func(w http.ResponseWriter, req *http.Request, ws, agentID string) {',
    subject: "lensSimOrderBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/cash-outs",
    file: "apps/bff/wallet_holdings.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentCashOut(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_cash_outs_handler.go",
    // B28.339 moved the body into a struct the challenge shares; its tags sit there, not under the route.
    upstreamAnchor: "type cashOutBody struct {",
    subject: "lensAgentCashOutBody",
  },
  // B28.21 — renaming and describing an agent; B57.124: choosing its helper.
  {
    route: "PATCH /v1/workspaces/{wsID}/agents/{agentID}",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgent(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Patch("/v1/workspaces/{wsID}/agents/{agentID}", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentUpdateBody",
  },
  // B28.35 — the challenge a later end date for an agent, or none, is signed over (Lens B28.311).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/end-date/challenge",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentEndDateChallenge(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/end-date/challenge", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentEndDateChallengeBody",
  },
  // B28.30 — would the agent's rules let this request through? Lens judges it and moves nothing.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/rules/simulate",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentRulesSimulate(",
    anchor: "var in struct {",
    upstreamFile: "internal/economy/agent_rule_simulator.go",
    upstreamAnchor: "type SimulatedRequest struct {",
    subject: "lensAgentRulesSimulateBody",
  },
  // B28.31 — put an agent's rules back exactly as they were at an earlier version.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/rules/rollback",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentRulesRollback(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/rules/rollback", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentRulesRollbackBody",
  },
  // B28.44 — a person approves an agent's request for a higher daily limit (Lens B28.319), signed as any raise is.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/rules/proposals/{proposalID}/approve",
    file: "apps/bff/limit_requests.go",
    kind: "anon-struct",
    fn: "func (a *app) handleLimitRequestAction(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/rules/proposals/{proposalID}/approve", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensRulesProposalApproveBody",
  },
  // B52.42 — a raise from a connected assistant, filed for the person's passkey (apps/bff/mcp_agents.go).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/rules/proposals",
    file: "apps/bff/mcp_agents.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]map[string]json.RawMessage{"rules": rules})',
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/rules/proposals", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensRulesProposalBody",
  },
  // B28.32 — raise one of an agent's limits until a time.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/rules/boosts",
    file: "apps/bff/agent_bank.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentRuleBoosts(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/rules/boosts", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentRuleBoostBody",
  },
  // B28.349 — Chat lists and calls Lens's read-only wallet MCP tools (tools/list, tools/call) on its JSON-RPC route.
  {
    route: "POST /mcp",
    file: "apps/bff/chat_tools.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]any{"jsonrpc": "2.0", "id": id, "method": method, "params": params})',
    upstreamFile: "internal/mcp/server.go",
    upstreamAnchor: "type rpcRequest struct {",
    subject: "lensMCPBody",
  },
  // B23.12 — the chat's thumbs-down: Lens removes the stored answer the request was served.
  {
    route: "POST /v1/feedback",
    file: "apps/bff/feedback.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]string{"request_id": in.RequestID, "signal": in.Signal})',
    upstreamFile: "internal/proxy/answer_feedback.go",
    upstreamAnchor: "func AnswerFeedbackHandler(",
    subject: "lensFeedbackBody",
  },
  // B28.370 — Chat's prompt library saves a named prompt in the workspace.
  {
    route: "POST /v1/prompts",
    file: "apps/bff/chat_prompts.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]string{"name": in.Name, "content": in.Content, "description": in.Description})',
    upstreamFile: "internal/prompts/manager.go",
    upstreamAnchor: "type Prompt struct {",
    subject: "lensPromptCreateBody",
  },
  // B44.1 — talyvor.com's waitlist: one signup, on the provision secret (B44.6).
  {
    route: "POST /v1/waitlist",
    file: "apps/bff/waitlist.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]string{"email": email, "page": in.Page, "utm_source": in.UTMSource, "utm_medium": in.UTMMedium, "utm_campaign": in.UTMCampaign, "ref": ref})',
    upstreamFile: "cmd/lens/waitlist_handler.go",
    upstreamAnchor: "type waitlistRequest struct {",
    subject: "lensWaitlistBody",
  },
  // B32.63 — the operator loads a tax rates file (Lens B32.101 adds the route).
  {
    route: "POST /v1/admin/tax/rates/import",
    file: "apps/bff/operator_tax.go",
    kind: "anon-struct",
    fn: "func (a *app) handleTaxRatesImport(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/tax_admin_handler.go",
    upstreamAnchor: "func newTaxRatesImportHandler(store taxAdmin) http.Handler {",
    subject: "lensTaxRatesImportBody",
  },
  // B32.63 — the operator records one of Talyvor's tax registrations (Lens B32.101 adds the route).
  {
    route: "POST /v1/admin/tax/registrations",
    file: "apps/bff/operator_tax.go",
    kind: "anon-struct",
    fn: "func (a *app) handleTaxRegistrationAdd(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/tax_admin_handler.go",
    upstreamAnchor: "func newTaxRegistrationAddHandler(store taxAdmin) http.Handler {",
    subject: "lensTaxRegistrationBody",
  },
  // B32.63 — the operator runs the year's platform report (Lens B32.44).
  {
    route: "POST /v1/admin/platform-reports",
    file: "apps/bff/operator_tax.go",
    kind: "anon-struct",
    fn: "func (a *app) handlePlatformReportRun(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/platform_report_handler.go",
    upstreamAnchor: "func newPlatformReportExportHandler(g *platformreport.Generator) http.Handler {",
    subject: "lensPlatformReportBody",
  },
  // B30.116 — the owner's verification checks on the Verification screen (Lens B30.4). All three decode one
  // economy.VerificationRequest upstream: each settle command pins its tags and that its own route decodes it.
  {
    route: "POST /v1/workspaces/{wsID}/verification/contact",
    file: "apps/bff/verification.go",
    kind: "anon-struct",
    fn: "func (a *app) handleVerificationContact(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/verification_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/verification/contact", check(economy.LevelContact))',
    subject: "lensVerificationContactBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/verification/identity",
    file: "apps/bff/verification.go",
    kind: "anon-struct",
    fn: "func (a *app) handleVerificationIdentity(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/verification_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/verification/identity", check(economy.LevelIdentity))',
    subject: "lensVerificationIdentityBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/verification/company",
    file: "apps/bff/verification.go",
    kind: "anon-struct",
    fn: "func (a *app) handleVerificationCompany(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/verification_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/verification/company", check(economy.LevelCompany))',
    subject: "lensVerificationCompanyBody",
  },
  // B30.103 — accepting a capability's terms (Lens B30.9), and Talyvor's check of an agent's credential (Lens B30.5).
  {
    route: "POST /v1/workspaces/{wsID}/terms/{capability}/accept",
    file: "apps/bff/capability_terms.go",
    kind: "anon-struct",
    fn: "func (a *app) handleTermsAccept(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/capability_terms_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/terms/{capability}/accept", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensTermsAcceptBody",
  },
  {
    route: "POST /v1/kya/verify",
    file: "apps/bff/kya.go",
    kind: "anon-struct",
    fn: "func (a *app) handleKYAVerify(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/kya_handler.go",
    upstreamAnchor:
      'r.Post("/v1/kya/verify", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensKYAVerifyBody",
  },
  // B30.97 — invoices from an agent's account (Lens B30.20) and the accounts they are paid into (Lens B30.13).
  {
    route: "POST /v1/money/accounts",
    file: "apps/bff/money_invoices.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"currency": in.Currency, "agent_id": in.AgentID})',
    upstreamFile: "cmd/lens/money_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/accounts", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMoneyAccountOpenBody",
  },
  {
    route: "POST /v1/money/invoices",
    file: "apps/bff/money_invoices.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyInvoices(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_invoices_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/invoices", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMoneyInvoiceCreateBody",
  },
  {
    route: "POST /v1/pay/{token}/agent",
    file: "apps/bff/money_invoices.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"agent_id": in.AgentID, "funding": in.Funding})',
    upstreamFile: "cmd/lens/money_invoices_handler.go",
    upstreamAnchor:
      'r.Post("/v1/pay/{token}/agent", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensInvoicePayByAgentBody",
  },
  // B30.96 — the Pay screen: a saved payee and its confirmation (Lens B30.16), a payment out (B30.17), a mandate (B30.19).
  {
    route: "POST /v1/money/payees",
    file: "apps/bff/money_pay.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyPayees(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_payees_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/payees", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPayeeCreateBody",
  },
  // B41.39 — a budget by category, set on the Budgets screen (Lens B41.139).
  {
    route: "PUT /v1/money/budgets",
    file: "apps/bff/money_search.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyBudgets(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_budgets_handler.go",
    upstreamAnchor:
      'r.Put("/v1/money/budgets", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensSpendBudgetBody",
  },
  // B28.66 — where alerts go, added on Agent Wallets (Lens B28.338).
  {
    route: "POST /v1/money/alerts/channels",
    file: "apps/bff/money_search.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyAlertChannels(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/alert_channels_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/alerts/channels", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAlertChannelBody",
  },
  // B28.74 — a signed webhook for wallet events, added in Settings › Wallet webhooks (Lens B28.344).
  {
    route: "POST /v1/money/event-webhooks",
    file: "apps/bff/money_webhooks.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyEventWebhooks(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/wallet_webhooks_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/event-webhooks", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensWalletWebhookBody",
  },
  // B28.61 — a low-balance alert for an agent, set on the agent's page (Lens B28.334).
  {
    route: "PUT /v1/money/low-balance",
    file: "apps/bff/money_search.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyLowBalance(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_low_balance_handler.go",
    upstreamAnchor:
      'r.Put("/v1/money/low-balance", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensBalanceThresholdBody",
  },
  // B28.33 — an agent's monthly allowance, set on the agent's page (Lens B28.309, built by B30.27).
  {
    route: "PUT /v1/money/allowances",
    file: "apps/bff/money_search.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyAllowances(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_allowances_handler.go",
    upstreamAnchor:
      'r.Put("/v1/money/allowances", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMoneyAllowanceBody",
  },
  // B28.34 — an agent's budget for one task, given on the agent's page (Lens B28.310).
  {
    route: "POST /v1/money/task-budgets",
    file: "apps/bff/money_search.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyTaskBudgets(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_task_budgets_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/task-budgets", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMoneyTaskBudgetBody",
  },
  // B52.28 — a Scan agent's watch, set on Scan agents (Lens B52.27).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/scan-watches",
    file: "apps/bff/scan.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentScanWatch(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/scan_watches_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/scan-watches", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensScanWatchBody",
  },
  // B53.8 — a merchant's category, corrected on the Spending screen (Lens B53.3).
  {
    route: "PUT /v1/money/spending/merchants",
    file: "apps/bff/money_search.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneySpendingMerchants(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_spending_handler.go",
    upstreamAnchor:
      'r.Put("/v1/money/spending/merchants", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensSpendCategoryBody",
  },
  // B53.8 — the notice settings, set on the Spending screen (Lens B53.7).
  {
    route: "PUT /v1/money/notices/settings",
    file: "apps/bff/money_search.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyNoticeSettings(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_notices_handler.go",
    upstreamAnchor:
      'r.Put("/v1/money/notices/settings", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensSpendNoticeSettingsBody",
  },
  // B53.16 — the payday and income, set on the Spending screen's month plan (Lens B53.15).
  {
    route: "PUT /v1/money/plan/income",
    file: "apps/bff/money_search.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyPlanIncome(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_plan_handler.go",
    upstreamAnchor:
      'r.Put("/v1/money/plan/income", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensSpendIncomeBody",
  },
  // B53.12 — the physical card's order, activation and replacement (for Lens B53.19, unbuilt when these were added).
  {
    route: "POST /v1/money/physical-cards",
    file: "apps/bff/physical_card.go",
    kind: "anon-struct",
    fn: "func (a *app) handlePhysicalCards(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_physical_cards_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/physical-cards", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPhysicalCardOrderBody",
  },
  {
    route: "POST /v1/money/physical-cards/{id}/activate",
    file: "apps/bff/physical_card.go",
    kind: "anon-struct",
    fn: "func (a *app) handlePhysicalCardActivate(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_physical_cards_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/physical-cards/{id}/activate", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPhysicalCardActivateBody",
  },
  {
    route: "POST /v1/money/physical-cards/{id}/replace",
    file: "apps/bff/physical_card.go",
    kind: "anon-struct",
    fn: "func (a *app) handlePhysicalCardReplace(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_physical_cards_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/physical-cards/{id}/replace", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPhysicalCardReplaceBody",
  },
  // B59.31 — a Business workspace's company details and the people with control (Lens B59.30).
  {
    route: "PUT /v1/workspaces/{wsID}/business",
    file: "apps/bff/workspace_business.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"company_name": in.CompanyName,',
    upstreamFile: "internal/economy/business_details.go",
    upstreamAnchor: "type BusinessDetails struct",
    subject: "lensWorkspaceBusinessBody",
  },
  // B59.25 — a card payment disputed with a reason (Lens B59.24).
  {
    route: "POST /v1/money/card-disputes",
    file: "apps/bff/money_card_disputes.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"payment_id": in.PaymentID, "reason": in.Reason})',
    upstreamFile: "cmd/lens/card_disputes_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/card-disputes", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensCardDisputeOpenBody",
  },
  // B28.49 — an agent's single-use cards, asked for as one batch for one job (Lens B46.10).
  {
    route: "POST /v1/money/cards",
    file: "apps/bff/money_cards.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"agent_id": in.AgentID, "purpose": in.Purpose, "currency": in.Currency, "cards": cards})',
    upstreamFile: "internal/economy/money_cards.go",
    upstreamAnchor: "type CardBatch struct",
    subject: "lensMoneyCardBatchBody",
  },
  // B59.28 — help and complaints, closing the account and the workspace's data, each a request (Lens B59.27).
  {
    route: "POST /v1/workspaces/{wsID}/requests",
    file: "apps/bff/workspace_requests.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"kind": in.Kind, "message": in.Message})',
    upstreamFile: "cmd/lens/support_requests_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/requests", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensWorkspaceRequestBody",
  },
  // B61.38 — the Help chat's "Send to our team" files the chat so far as the same support request.
  {
    route: "POST /v1/workspaces/{wsID}/requests",
    file: "apps/bff/help_chat.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"kind": "support", "message": text})',
    upstreamFile: "cmd/lens/support_requests_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/requests", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensHelpTeamRequestBody",
  },
  {
    route: "POST /v1/money/payees/{id}/confirm",
    file: "apps/bff/money_pay.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]*passkeyAssertion{"assertion": in.Assertion})',
    upstreamFile: "cmd/lens/money_payees_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/payees/{id}/confirm", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPayeeConfirmBody",
  },
  // B41.11 — the owner's passkey says they called a new payee on a number they already had (Lens B41.111).
  {
    route: "POST /v1/money/payees/{id}/called",
    file: "apps/bff/money_pay.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"assertion": in.Assertion})',
    upstreamFile: "cmd/lens/money_payees_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/payees/{id}/called", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPayeeCalledBody",
  },
  // B41.12 — the owner changes a saved payee's bank details with a passkey (Lens B41.112).
  {
    route: "POST /v1/money/payees/{id}/details",
    file: "apps/bff/money_pay.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyPayeeDetails(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_payees_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/payees/{id}/details", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPayeeDetailsBody",
  },
  {
    route: "POST /v1/money/payments",
    file: "apps/bff/money_pay.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyPayments(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_payments_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/payments", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMoneyPaymentBody",
  },
  // B59.19 — Instant transfer on the web: the quote, then the send from an agent's account (Lens B59.14, B59.15).
  {
    route: "POST /v1/workspaces/{wsID}/money/instant-transfers/quote",
    file: "apps/bff/instant_transfer.go",
    kind: "anon-struct",
    fn: "func (a *app) handleInstantTransferQuote(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/instant_transfer_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/money/instant-transfers/quote", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensInstantQuoteBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/money/instant-transfers",
    file: "apps/bff/instant_transfer.go",
    kind: "anon-struct",
    fn: "func (a *app) handleInstantTransferSend(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/instant_transfer_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/money/instant-transfers", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensInstantSendBody",
  },
  // B48.36 — Send USDC from an agent's crypto wallet (Lens B48.9): the quote and the send carry one body, and the owner's
  // approve its test amount. B48.50: the send and the approve also carry the owner's passkey assertion (Lens B48.49).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/crypto-sends",
    file: "apps/bff/crypto_sends.go",
    kind: "anon-struct",
    fn: "func cryptoSendBody(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_crypto_sends_handler.go",
    upstreamAnchor:
      "signedBody := func(w http.ResponseWriter, req *http.Request) (economy.CryptoSendRequest, *passkey.Assertion, bool) {",
    subject: "lensCryptoSendBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/crypto-sends/{sendID}/approve",
    file: "apps/bff/crypto_sends.go",
    kind: "anon-struct",
    fn: "func cryptoSendAnswerBody(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_crypto_sends_handler.go",
    upstreamAnchor:
      "answerBody := func(w http.ResponseWriter, req *http.Request) (testMinor int64, a *passkey.Assertion, ok bool) {",
    subject: "lensCryptoSendApproveBody",
  },
  // B48.57 — many sends signed once, each line its own send (Lens B48.13): the challenge and the batch carry one body.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/crypto-batches",
    file: "apps/bff/crypto_sends.go",
    kind: "anon-struct",
    fn: "func cryptoBatchBody(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_crypto_sends_handler.go",
    upstreamAnchor:
      "batchBody := func(w http.ResponseWriter, req *http.Request) (economy.CryptoBatchRequest, *passkey.Assertion, bool) {",
    subject: "lensCryptoBatchBody",
  },
  // B48.50 — the owner's saved addresses (Lens B48.49), which a send names instead of the 0x address.
  {
    route: "POST /v1/workspaces/{wsID}/crypto-addresses",
    file: "apps/bff/crypto_sends.go",
    kind: "anon-struct",
    fn: "func (a *app) handleCryptoAddresses(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/crypto_address_book_handler.go",
    upstreamAnchor: "var in struct{ Name, Address string }",
    subject: "lensCryptoAddressBody",
  },
  // B48.47 — an agent's crypto wallet topped up or cashed out (Lens B48.8), and asked to be paid (Lens B48.10).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/wallet-moves/quote",
    file: "apps/bff/agent_wallet_moves.go",
    kind: "anon-struct",
    fn: "func (a *app) handleWalletMoveQuote(",
    anchor: "var in struct {",
    upstreamFile: "internal/economy/agent_wallet_moves.go",
    upstreamAnchor: "type WalletMoveRequest struct {",
    subject: "lensWalletMoveQuoteBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/wallet-moves/{moveID}/confirm",
    file: "apps/bff/agent_wallet_moves.go",
    kind: "anon-struct",
    fn: "func (a *app) handleWalletMoveConfirm(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/wallet-moves/{moveID}/confirm", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensWalletMoveConfirmBody",
  },
  // B28.478 — a fund request's approval carries only the passkey's assertion over its challenge (Lens B50.67).
  {
    route: "POST /v1/workspaces/{wsID}/agents/fund-requests/{requestID}/approve",
    file: "apps/bff/fund_requests.go",
    kind: "anon-struct",
    fn: "func (a *app) handleFundRequestDecision(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_fund_requests_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/fund-requests/{requestID}/approve", signedInOrRole(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensFundRequestApproveBody",
  },
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/crypto-requests",
    file: "apps/bff/agent_wallet_moves.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentCryptoRequests(",
    anchor: "var in struct {",
    upstreamFile: "internal/economy/crypto_payment_requests.go",
    upstreamAnchor: "type CryptoRequestIn struct {",
    subject: "lensCryptoRequestBody",
  },
  // B48.26 — the owner's Refund or Keep on an overpaid request to be paid.
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/crypto-requests/{requestID}/overpayment",
    file: "apps/bff/agent_wallet_moves.go",
    kind: "anon-struct",
    fn: "func (a *app) handleCryptoRequestOverpayment(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/crypto_requests_handler.go",
    upstreamAnchor:
      'r.Post("/v1/workspaces/{wsID}/agents/{agentID}/crypto-requests/{requestID}/overpayment", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensCryptoOverpaymentBody",
  },
  // B48.48 — an agent's Limits and permissions, prepared and then kept signed by the owner's passkey (Lens B48.3).
  {
    route: "POST /v1/workspaces/{wsID}/agents/{agentID}/spend-permission/prepare",
    file: "apps/bff/agent_spend_permission.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentSpendPermissionPrepare(",
    anchor: "var in struct {",
    upstreamFile: "internal/money/smartaccount/permission.go",
    upstreamAnchor: "type Permission struct {",
    subject: "lensSpendPermissionPrepareBody",
  },
  {
    route: "PUT /v1/workspaces/{wsID}/agents/{agentID}/spend-permission",
    file: "apps/bff/agent_spend_permission.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAgentSpendPermission(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/agent_accounts_handler.go",
    upstreamAnchor:
      'r.Put("/v1/workspaces/{wsID}/agents/{agentID}/spend-permission", ownerOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensSpendPermissionSetBody",
  },
  // B59.52 — Wallets' top up, withdraw and convert, for the web and the phone (Lens B17.255 and B59.51).
  {
    route: "POST /v1/money/accounts/{id}/test-money",
    file: "apps/bff/money_wallets.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyAccountTopUp(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/accounts/{id}/test-money", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensTestMoneyBody",
  },
  // B61.33 — Pay, to a person on Talyvor: the lookup, and the payment and its challenge (Lens B61.32).
  {
    route: "POST /v1/money/people/find",
    file: "apps/bff/money_people.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyPeopleFind(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/people_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/people/find", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPersonFindBody",
  },
  {
    route: "POST /v1/money/people/pay",
    file: "apps/bff/money_people.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyPeoplePay(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/people_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/people/pay", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPersonPaymentBody",
  },
  // B68.45 — an add to a group's pot, signed as a payment to a person is, and its owner's return (Lens B68.41).
  {
    route: "POST /v1/rooms/{roomID}/pot/add",
    file: "apps/bff/room_pot.go",
    kind: "anon-struct",
    fn: "func (a *app) roomPotAdd(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/room_pots_handler.go",
    upstreamAnchor:
      'money.Post("/v1/rooms/{roomID}/pot/add", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensRoomPotAddBody",
  },
  // B68.99 — the phone's Pay from the pot (Lens B68.41): pay-a-person's body from the room's wallet, never signed here.
  {
    route: "POST /v1/rooms/{roomID}/pot/pay",
    file: "apps/bff/room_pot.go",
    kind: "anon-struct",
    fn: "func (a *app) handleRoomPotPay(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/room_pots_handler.go",
    upstreamAnchor:
      'money.Post("/v1/rooms/{roomID}/pot/pay", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensRoomPotPayBody",
  },
  {
    route: "POST /v1/rooms/{roomID}/pot/return",
    file: "apps/bff/room_pot.go",
    kind: "anon-struct",
    fn: "func (a *app) handleRoomPotReturn(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/room_pots_handler.go",
    upstreamAnchor:
      'money.Post("/v1/rooms/{roomID}/pot/return", roomActorOnly(func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensRoomPotReturnBody",
  },
  // B68.101 — the phone's gift drop in a group and its challenge (Lens B68.42): the draft field by field, never funding.
  {
    route: "POST /v1/chat/groups/{groupID}/gifts",
    file: "apps/bff/chat_gift_drops.go",
    kind: "anon-struct",
    fn: "func (a *app) chatGiftDrop(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/chat_gift_drops_handler.go",
    upstreamAnchor:
      'money.Post("/v1/chat/groups/{groupID}/gifts", chatPerson(func(w http.ResponseWriter, req *http.Request, ws, user string) {',
    subject: "lensChatGiftDropBody",
  },
  // B61.84 — Add money and Take back between the company's account and an agent's (Lens B61.66).
  {
    route: "POST /v1/money/accounts/{id}/funding",
    file: "apps/bff/money_wallets.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyAccountFunding(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/accounts/{id}/funding", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAgentFundingBody",
  },
  // B28.75 — Sandbox agent: one click makes an agent holding Sandbox money (Lens B28.345).
  {
    route: "POST /v1/money/sandbox-agent",
    file: "apps/bff/money_wallets.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneySandboxAgent(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_accounts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/sandbox-agent", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensSandboxAgentBody",
  },
  {
    route: "POST /v1/money/accounts/{id}/withdraw",
    file: "apps/bff/money_wallets.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyAccountWithdraw(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_wallets_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/accounts/{id}/withdraw", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensWithdrawBody",
  },
  {
    route: "POST /v1/money/convert/quote",
    file: "apps/bff/money_wallets.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyConvertQuote(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_wallets_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/convert/quote", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensSideConvertQuoteBody",
  },
  {
    route: "POST /v1/money/convert",
    file: "apps/bff/money_wallets.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyConvert(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_wallets_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/convert", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensSideConvertBody",
  },
  {
    route: "POST /v1/money/mandates",
    file: "apps/bff/money_pay.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyMandates(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_mandates_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/mandates", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMandateGrantBody",
  },
  // B58.6 — a payout batch approved with the owner's passkey or phone key over its own challenge (Lens B58.5).
  {
    route: "POST /v1/money/payouts/{id}/approve",
    file: "apps/bff/money_pay.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyPayoutApprove(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_payouts_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/payouts/{id}/approve", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPayoutApproveBody",
  },
  // B55.56 — the challenge the owner's grant, or approval of an agent's request, is signed over, and the signed approval (Lens B55.24).
  {
    route: "POST /v1/money/mandates/challenge",
    file: "apps/bff/money_pay.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyMandateChallenge(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_mandates_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/mandates/challenge", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMandateChallengeBody",
  },
  {
    route: "POST /v1/money/mandates/{id}/approve",
    file: "apps/bff/money_pay.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyMandateDecide(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_mandates_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/mandates/{id}/approve", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMandateApproveBody",
  },
  // B40.7 — the MCP server at /mcp: an assistant drafts an invoice (Lens B30.20) and prepares payment requests (Lens B40.3).
  {
    route: "POST /v1/money/invoices",
    file: "apps/bff/mcp.go",
    kind: "anon-struct",
    fn: '{name: "draft_invoice", title: "Draft an invoice",',
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_invoices_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/invoices", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensMCPInvoiceDraftBody",
  },
  {
    route: "POST /v1/money/payment-requests",
    file: "apps/bff/mcp.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]any{"client": "mcp:" + g.ClientID, "items": items(a)})',
    upstreamFile: "cmd/lens/payment_requests_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/payment-requests", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPaymentRequestBody",
  },
  // B45.39 — pay all due over /mcp: the named bills, or every bill due, as one payment request (Lens B41.102).
  {
    route: "POST /v1/money/bills/pay",
    file: "apps/bff/mcp.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]any{"client": "mcp:" + g.ClientID, "bill_ids": ids})',
    upstreamFile: "cmd/lens/money_bills_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/bills/pay", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensBillsPayBody",
  },
  // B40.35 — an assistant's drafted permission mandate, checked by Lens's prepare and signed by the person (Lens B40.2).
  {
    route: "POST /v1/money/permission-mandates/prepare",
    file: "apps/bff/mcp_drafts.go",
    kind: "anon-struct",
    fn: "func mcpDraftMandate(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/permission_mandates_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/permission-mandates/prepare", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPermissionMandatePrepareBody",
  },
  {
    route: "POST /v1/money/permission-mandates",
    file: "apps/bff/mcp_drafts.go",
    kind: "anon-struct",
    fn: "func (a *app) handleAssistantMandateSign(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/permission_mandates_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/permission-mandates", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPermissionMandateCreateBody",
  },
  // B40.9 — the approval screen: the statement over the ticked items, then the passkey's approval of it (Lens B40.5).
  {
    route: "POST /v1/money/payment-requests/{id}/approval",
    file: "apps/bff/money_requests.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyPaymentRequestApproval(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/payment_requests_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/payment-requests/{id}/approval", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPaymentRequestApprovalBody",
  },
  {
    route: "POST /v1/money/payment-requests/{id}/approve",
    file: "apps/bff/money_requests.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyPaymentRequestApprove(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/payment_requests_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/payment-requests/{id}/approve", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPaymentRequestApproveBody",
  },
  // B41.2 — pay all due: the ticked bills as one payment request (Lens B41.102), approved on the B40.9 card.
  {
    route: "POST /v1/money/bills/pay",
    file: "apps/bff/money_bills.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"client": "chat", "bill_ids": in.BillIDs})',
    upstreamFile: "cmd/lens/money_bills_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/bills/pay", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensBillsPayBody",
  },
  // B40.12 — Chat's voice: an answer read aloud (Lens B40.10), and a payment asked for in words, prepared (Lens B40.3).
  {
    route: "POST /v1/audio/speech",
    file: "apps/bff/chat_voice.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]string{"input": in.Input})',
    upstreamFile: "internal/proxy/speech.go",
    upstreamAnchor: "func (p *Proxy) HandleSpeech(",
    subject: "lensSpeechBody",
  },
  {
    route: "POST /v1/money/payment-requests",
    file: "apps/bff/chat_voice.go",
    kind: "map-literal",
    anchor: 'json.Marshal(map[string]any{"client": client, "items": in.Items})',
    upstreamFile: "cmd/lens/payment_requests_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/payment-requests", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPaymentRequestBody",
  },
  // B40.31 — the phone app's device key, registered and given its push token (Lens B40.4, B40.15).
  {
    route: "POST /v1/money/devices",
    file: "apps/bff/money_devices.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyDevices(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/device_keys_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/devices", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensDeviceKeyRegisterBody",
  },
  {
    route: "POST /v1/money/devices/{id}/push-token",
    file: "apps/bff/money_devices.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyDevicePushToken(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/device_keys_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/devices/{id}/push-token", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensDevicePushTokenBody",
  },
  // B28.68 — a lost phone locked out from the web (Lens B41.116).
  {
    route: "POST /v1/money/lockdown",
    file: "apps/bff/money_lockdown.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyLockdown(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/lockdown_handler.go",
    upstreamAnchor:
      'r.Post("/v1/money/lockdown", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensLockdownBody",
  },
  // B41.14 — a daily cap on what one assistant may prepare (Lens B41.114).
  {
    route: "PUT /v1/money/assistant-limits",
    file: "apps/bff/money_assistant_limits.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyAssistantLimits(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/payment_requests_handler.go",
    upstreamAnchor:
      'r.Put("/v1/money/assistant-limits", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensAssistantLimitBody",
  },
  // B55.28 — where a workspace is paid, and a room's payout by its terms (Lens B46.11).
  {
    route: "PUT /v1/money/payout-details",
    file: "apps/bff/money_earnings.go",
    kind: "anon-struct",
    fn: "func (a *app) handleMoneyPayoutDetails(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_earnings_handler.go",
    upstreamAnchor:
      'r.Put("/v1/money/payout-details", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensPayoutDetailsBody",
  },
  {
    route: "POST /v1/rooms/{roomID}/payouts",
    file: "apps/bff/money_earnings.go",
    kind: "anon-struct",
    fn: "func (a *app) roomPayout(",
    anchor: "var in struct {",
    upstreamFile: "cmd/lens/money_earnings_handler.go",
    upstreamAnchor:
      'r.Post("/v1/rooms/{roomID}/payouts", func(w http.ResponseWriter, req *http.Request) {',
    subject: "lensRoomPayoutBody",
  },
  // B54.21 — the BFF tells Lens a connection ended, so its Connect tokens stop paying (apps/bff/connect_revocations.go).
  {
    route: "POST /v1/auth/connect-revocations",
    file: "apps/bff/connect_revocations.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]string{"user_id": o.userID, "client_id": o.clientID})',
    upstreamFile: "cmd/lens/connect_revocation_handler.go",
    upstreamAnchor:
      "func newConnectRevocationHandler(authManager *auth.Manager, store connectRevoker) http.HandlerFunc {",
    subject: "lensConnectRevocationBody",
  },
  // B52.38 — a person deletes their account in Settings; Lens deletes every account of the identity (Lens B52.37).
  {
    route: "POST /v1/account/delete",
    file: "apps/bff/account_delete.go",
    kind: "map-literal",
    anchor:
      'json.Marshal(map[string]string{"identity": a.identityOf(s.sub)})',
    upstreamFile: "cmd/lens/account_delete_handler.go",
    upstreamAnchor:
      "func newAccountDeleteHandler(secret string, d accountDeleteDeps) http.HandlerFunc {",
    subject: "lensAccountDeleteBody",
  },
];

/**
 * The anonymous marshal sites in apps/bff that are NOT in the table above, pinned by the file they
 * live in and what they actually are. All three are in `lens.go` and NONE of them sends a key set
 * to talyvor-lens — they are named here rather than counted, because "nine anonymous sites" was a
 * single number covering three different things and the number is what made them look alike.
 *
 * ⚠ ONE OF THEM ASSERTS NO KEY SET AT ALL, WHICH IS WHY NAMING BEAT COUNTING. `lens.go`'s
 * `json.Marshal(ws)` marshals a bare STRING — the workspace id — on its way into
 * `fields["workspace_id"]`. The cross-repo claim on that line is the map KEY assigned next to it,
 * not the marshal; the sibling census counted it as a body because it counts `json.Marshal(`.
 */
export const NON_LENS_ANON_SITES = [
  {
    file: "chat_tools.go",
    what: "withoutArguments (B28.374) re-marshals a Lens, Track or Docs MCP tool’s inputSchema after deleting the arguments the BFF sets from the session (workspace_id, team_id) — a RESPONSE projection for GET /api/chat/tools, so it sends no key set and is exempt rather than uncovered. The JSON-RPC body chat_tools.go does send is the lensMCPBody row, built once in mcpRequestID for all three products and for B28.122’s connectors (chat_connectors.go), which send the same envelope with an id of their own per request.",
  },
  {
    file: "track_projects.go",
    what: "trackProjects (B4.2) marshals trackProjectCreateBody for talyvor-track’s project Create — team_id, name, identifier and description, four of model.Project’s json tags, chosen here so the browser cannot set status, priority or dates. A Track key set, not a lens one. ASKED BY THE `TrackProject` MIRROR ENTRY: it pins model.Project’s whole json-tag set, and Track’s project Create decodes into model.Project.",
  },
  {
    file: "track_boards.go",
    what: "trackBoards (B27.30) marshals trackBoardCreateBody for talyvor-track’s issue-board link Create — project_id alone, trimmed here so a blank one means “every issue”. A Track key set, not a lens one. ASKED BY THE `TrackBoardLink` MIRROR ENTRY: it pins issueboard.Share’s whole json-tag set, and Track’s link Create decodes into issueboard.Share.",
  },
  {
    file: "track_cycles.go",
    what: "trackCycles (B4.1) marshals trackCycleCreateBody for talyvor-track’s cycle Create — name, start_date and end_date, three of model.Cycle’s json tags, chosen here so the browser cannot set status or number. A Track key set, not a lens one. ASKED BY THE `TrackCycle` MIRROR ENTRY: it pins model.Cycle’s whole json-tag set, and Track’s cycle Create decodes into model.Cycle, so the three keys sent here are three of the tags that entry holds.",
  },
  {
    file: "lens.go",
    what:
      "stripPageContentList re-marshals a talyvor-docs page LIST after deleting content/content_text — a RESPONSE projection, so its cross-repo claim is the two deleted key names, not a key set it sends. " +
      "ASKED, INCIDENTALLY, BY THE `DocsPage` MIRROR ENTRY: it pins model.Page’s whole json-tag set, which contains BOTH `content` and `content_text` (measured at docs f5f9257a), so a rename upstream reds it. " +
      "THE PREMISE THAT COVERAGE RESTS ON IS THAT THE PAGE LIST SERVES model.Page ROWS — if that route ever served a slimmer projection struct, the mirror would stay green while `delete` became a silent no-op and the full ProseMirror document shipped to every tree view. THAT PREMISE IS NOW PINNED IN ITS OWN RIGHT (deploy/decision-expiry.sh, \"page LIST still serves model.Page rows\"), AND IT SPANS TWO LAYERS RATHER THAN ONE: for two merges the entry read only `Store.List`'s return type, so a projection added in `page.Handler.List` — or that handler renamed, or its file DELETED — left the command exiting 0 on a false premise. Measured through the real stripPageContentList: a projected row went in at 120 bytes and came out at 120, both deletes matching nothing. The command now reads the handler's store call, the identifier it serves, and the store's return type in ONE comparison.",
  },
  {
    file: "lens.go",
    what: "docsSpaceCreateBody marshals the workspace id as a BARE STRING (json.Marshal(ws)) — no key set is asserted on this line at all, so there is nothing for the register to ask and this one is exempt rather than uncovered",
  },
  {
    file: "lens.go",
    what:
      "docsSpaceCreateBody re-marshals the browser’s own object with workspace_id pinned — the claim is the talyvor-docs key `workspace_id`, and the rest of the object is authored by the browser. " +
      "ASKED BY THE `DocsSpace` MIRROR ENTRY, WHICH WAS NOT WRITTEN FOR IT: that entry pins model.Space’s tag set, and Docs’ space Create DECODES INTO model.Space — so the response mirror happens to cover a request key on an AUTHZ path. " +
      'THAT PREMISE IS NOW PINNED IN ITS OWN RIGHT (deploy/decision-expiry.sh, "space CREATE binds model.Space"), because a create handler that bound its own request struct would move the authz key with the mirror still green — and every key that is not `workspace_id` is forwarded VERBATIM, so the browser’s value under a new name is already on the wire.',
  },
  {
    file: "features.go",
    what: "handleFeatureGuardrails (B18.22) re-marshals talyvor-lens’s OWN guardrail policy, read from GET /v1/workspaces/{ws}/guardrails, with one flag changed — because Lens’s POST replaces the whole policy. The key set is whatever Lens answered, echoed back, so there is no key set of this repo’s to ask about and this site is exempt; the two flag names it sets, enable_injection and enable_pii, are the ones readFeatures already reads off the same policy.",
  },
  {
    file: "mcp_agents.go",
    what: "putAgentLimits (B52.6) re-marshals talyvor-lens’s OWN agent rules, read from GET /v1/workspaces/{ws}/agents/{agent}/rules, with only the limits it lowers changed — because Lens’s PUT replaces the whole rule set and refuses an unknown key. The key set is whatever Lens answered, echoed back raw, so there is no key set of this repo’s to ask about and this site is exempt; the three limit names it sets are agentLimits, the ones agent_bank.go’s lensAgentRulesBody row already asks about.",
  },
  {
    file: "agent_task.go",
    what: "runTask (B28.359) marshals a task handed to an agent from Chat as a model request — OpenAI’s chat-completions shape, or Anthropic’s messages shape with max_tokens — and sends it on the agent’s key to Lens’s /v1/proxy/{provider}/…, which passes it to the provider exactly as it passes Chat’s own streamed requests (chatApi.ts requestBody builds the same shapes in the browser). The keys are the provider’s published request schema, not a key set any talyvor-lens route binds, so there is nothing for the register to ask talyvor-lens about and this site is exempt.",
  },
  {
    file: "phone_signin.go",
    what: "lensDoor (B61.25) marshals whichever body one of the phone door's handlers built and posts it to Lens's sign-in routes (/v1/auth/phone/*, /v1/auth/passcode/check, /v1/auth/passkey/*) on the provision secret. Those ARE key sets talyvor-lens binds — the request structs in cmd/lens/phone_signin_routes.go and passkey_signin_routes.go — and no row here asks about them yet: this site is exempt from the table because it is one relay for eight bodies, not because there is nothing to ask. A renamed key upstream reads as absent, and on every one of these routes absent is a refusal (no caller_address, no ticket, no person_id, a passcode needed), never a silent default; b6125_phone_signin_test.go drives each body against a stand-in of those structs.",
  },
  {
    file: "workspace_members.go",
    what: "provisionSecretPost (B52.36) marshals whichever body its caller built and posts it to Lens's member routes on the provision secret: {identity, token} to /v1/provision/invites/accept and /v1/provision/invites/preview (B52.46), and {identity} to /v1/provision/workspaces. Those ARE key sets talyvor-lens binds — the inline structs in cmd/lens/workspace_members_handler.go mountMemberProvisionRoutes — and this site is exempt from the table because it is one relay for three bodies, not because there is nothing to ask. A renamed identity is Lens's 400 \"identity required\" and a renamed token is a 404, never a silent default; workspace_members_test.go reads both keys as Lens received them.",
  },
  {
    file: "session_seal.go",
    what: "sessionSealer.seal (B17.40) marshals sealedSession, the session sealed into its own cookie id so a restart does not sign anyone out. It is encrypted and only this BFF ever reads it back — no request body, sent to no repository, so there is no key set to ask about and this site is exempt.",
  },
  {
    file: "phone_check_seal.go",
    what: "checkSealer.seal (B61.115) marshals sealedCheck, a confirmed number's check sealed into its own id so a restart does not send the person back to the number. It is encrypted and only this BFF ever reads it back — no request body, sent to no repository, so there is no key set to ask about and this site is exempt.",
  },
  {
    file: "mcp_drafts.go",
    what: "mcpCreatePayeeRequest (B40.35) marshals mcpPayeeDetails, an assistant's create_payee_request arguments, to KEEP them in the BFF's memory for the person — no request body, sent to no repository. The person's Save sends them through POST /api/money/payees, whose own marshal is the lensPayeeCreateBody row, so the key set Lens binds is asked there and this site is exempt.",
  },
  {
    file: "mcp_drafts.go",
    what: "keepDraft (B40.35) marshals assistantDraft, the waiting request, as the tool's answer to the assistant over /mcp — a RESPONSE, sent to no repository, so there is no key set to ask about and this site is exempt.",
  },
  {
    file: "mcp_drafts.go",
    what: "mcpPrepareRecurring (B45.37) marshals a BARE STRING — the person's email, as prepare_recurring_payments' owner_name — into one argument of the lensMCPBody envelope, whatever the assistant sent. No key set is asserted on this line, so there is nothing for the register to ask and this site is exempt.",
  },
  {
    file: "mcp.go",
    what: "mcpBillsDue (B40.36) re-marshals Lens's GET /v1/money/bills as bills_due's answer to the assistant over /mcp — the due bills less their printed bank details, with a total per currency. A RESPONSE, sent to no repository, so there is no key set to ask about and this site is exempt.",
  },
  {
    file: "mcp.go",
    what: "mcpCallTool (B45.41) marshals what a tool that answers itself returned (ask_taly's reply, transcribe's text) as its answer to the assistant over /mcp — a RESPONSE, sent to no repository, so there is no key set to ask about and this site is exempt.",
  },
  {
    file: "mcp_taly.go",
    what: "mcpApprovals (B45.41) re-marshals Lens's GET /v1/money/payment-requests?status=pending_approval as list_approvals's answer to the assistant over /mcp — a RESPONSE, sent to no repository, so this site is exempt.",
  },
  {
    file: "mcp_taly.go",
    what: "talyAsk (B45.41) marshals an Anthropic Messages request (model, max_tokens, system, messages, tools) for Lens's model proxy, POST /v1/proxy/anthropic/v1/messages, which relays it to the provider as it relays Chat's own (stream.go) — the provider's key set, not one Lens binds, so this site is exempt.",
  },
  {
    file: "help_chat.go",
    what: "helpCall (B61.38) marshals an Anthropic Messages request (model, max_tokens, system, messages) for Lens's model proxy, POST /v1/proxy/anthropic/v1/messages, on Talyvor's own key, as talyAsk does — the provider's key set, not one Lens binds, so this site is exempt.",
  },
] as const;

const cache = new Map<string, string>();
export function source(file: string): string {
  const hit = cache.get(file);
  if (hit !== undefined) return hit;
  const text = readFileSync(resolve(ROOT, file), "utf8");
  cache.set(file, text);
  return text;
}

/**
 * The keys a one-line `map[string]T{"k": v, …}` literal sends.
 *
 * Returns null when the anchor does not occur EXACTLY ONCE, so a moved or duplicated marshal is a
 * red rather than an empty set that compares equal to another empty set.
 */
function mapLiteralKeys(b: LensBody): string[] | null {
  const lines = source(b.file).split("\n");
  const hits = lines.filter((l) => l.includes(b.anchor));
  if (hits.length !== 1) return null;
  const keys = [...hits[0].matchAll(/"([a-z_][a-z0-9_]*)":/g)].map((m) => m[1]);
  return keys.length > 0 ? keys : null;
}

/**
 * The json keys an anonymous struct literal sends, located INSIDE its enclosing func.
 *
 * The block ends at the first line whose trimmed form starts with `}` — which is `}` for a
 * `var in struct {` and `}{Identity: …}` for a literal that is immediately constructed. The tag
 * class stops at the comma, so `json:"expires_at,omitempty"` yields `expires_at`.
 *
 * ⚠ `omitempty` IS NOT SUBTRACTED, AND THAT IS DELIBERATE. `tenant.go` declares
 * `display_name,omitempty` and never assigns it, so that key is never on the wire — but the struct
 * tag is still this repository ASSERTING that talyvor-lens binds a key by that name. A rename
 * upstream falsifies the assertion whether or not a value was ever sent, and the day someone
 * populates the field is not the day the guard should start looking.
 */
function anonStructKeys(b: LensBody): string[] | null {
  const lines = source(b.file).split("\n");
  // ⚠ THE SENTINEL IS WRITTEN AS AN ESCAPE AND MUST STAY ONE. It used to be the RAW NUL
  // byte, and a single 0x00 makes a whole file opaque to grep: `grep -c export lensRequestBodies.ts`
  // printed NOTHING and exited 1, and `grep -rn anonymousMarshalSites apps/web/src` returned this
  // module's three CALLERS and not the line that DEFINES it. Measured across the tree at
  // `81b9e52b`: plain grep found `export` in 141 files under apps/web/src and `git grep` found it
  // in 142 — this file, missing from every plain-grep census, silently, with rc=0. `git grep`
  // reads it fine, which is why nobody noticed: this repository's documented commands use it.
  // The VALUE below is unchanged — U+0000 either way — only the byte on disk is.
  const NEVER_MATCHES = "\u0000";
  const fnHits = lines
    .map((l, i) => [l, i] as const)
    .filter(([l]) => l.includes(b.fn ?? NEVER_MATCHES));
  if (fnHits.length !== 1) return null;
  const from = fnHits[0][1];
  const rel = lines.slice(from).findIndex((l) => l.includes(b.anchor));
  if (rel === -1) return null;
  const out: string[] = [];
  for (let i = from + rel + 1; i < lines.length; i += 1) {
    if (lines[i].trim().startsWith("}")) return out.length > 0 ? out : null;
    const m = /`json:"([a-z_][a-z0-9_]*)/.exec(lines[i]);
    if (m) out.push(m[1]);
  }
  return null;
}

/** The key set this repository sends on that route, parsed from the source that sends it. */
export function sentKeys(b: LensBody): string[] | null {
  return b.kind === "map-literal" ? mapLiteralKeys(b) : anonStructKeys(b);
}

/**
 * Keys talyvor-lens binds that this repo deliberately does NOT send, declared in the file that
 * builds the body. Same convention the sibling guard uses: `none` is spelled out, and an absent
 * declaration is a red rather than an empty set.
 *
 * ⚠ SAME-LINE ONLY, for the reason the sibling records: a Go `//` comment has no terminator, so a
 * class that admits the newline runs into the next line and swallows it.
 */
export function bindsOnly(b: LensBody): string[] | null {
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- test-support module imported only by vitest guards (it reads files with node:fs): the subject is a constant in this file, never a person's input
  const re = new RegExp(
    `UPSTREAM-BINDS-ONLY ${b.subject}:([a-z0-9_,* \\t]*)`,
    "g",
  );
  const hits = [...source(b.file).matchAll(re)];
  if (hits.length !== 1) return null;
  const names = hits[0][1]
    .replace(/\*/g, " ")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  if (names.length === 1 && names[0] === "none") return [];
  if (names.length === 0 || names.some((n) => !/^[a-z_][a-z0-9_]*$/.test(n)))
    return null;
  return names;
}

/**
 * The double-quoted arguments of every `cannot` call in the register: DECISION, PREMISE, COMMAND.
 * Unescaped by bash's own rule for a double-quoted string — a backslash escapes only `$`, a
 * backtick, `"` and `\`, and before anything else it stays a literal backslash, which is what keeps
 * a grep pattern's `\*` a `\*`.
 *
 * ⚠ THIS LIVED IN `aiRequestBodyRegister.test.ts` AND WAS MOVED HERE RATHER THAN COPIED. Two
 * guards now read the same register, and two parsers for one file is exactly how the halves of a
 * claim start disagreeing quietly — the register would answer one guard's question and not the
 * other's, and each would report a pass.
 */
export function cannotCalls(shell: string): string[][] {
  const joined = shell.replace(/\\\n\s*/g, " ");
  const out: string[][] = [];
  for (const line of joined.split("\n")) {
    if (!line.startsWith("cannot ")) continue;
    const args: string[] = [];
    let i = 0;
    while (i < line.length) {
      if (line[i] !== '"') {
        i += 1;
        continue;
      }
      i += 1;
      let buf = "";
      while (i < line.length && line[i] !== '"') {
        if (line[i] === "\\") {
          if (!'$`"\\'.includes(line[i + 1] ?? "")) buf += line[i];
          i += 1;
          if (i < line.length) {
            buf += line[i];
            i += 1;
          }
          continue;
        }
        buf += line[i];
        i += 1;
      }
      i += 1;
      args.push(buf);
    }
    if (args.length >= 3) out.push(args);
  }
  return out;
}

/**
 * Every `json.Marshal(` in the BFF's non-test Go whose argument is NOT a named struct literal
 * declared in the package — the sibling census's `anonymous` bucket, recomputed here so the two
 * guards partition ONE population instead of each counting its own.
 */
export function anonymousMarshalSites(): string[] {
  const out: string[] = [];
  for (const f of readdirSync(BFF_DIR).sort()) {
    if (!f.endsWith(".go") || f.endsWith("_test.go")) continue;
    const text = readFileSync(resolve(BFF_DIR, f), "utf8");
    for (const m of text.matchAll(/json\.Marshal\(/g)) {
      const rest = text.slice(m.index + m[0].length).split("\n")[0];
      const hit = /^([A-Za-z_][A-Za-z0-9_]*)\{/.exec(rest);
      if (hit && hit[1] !== "struct") continue;
      out.push(`${f}:${text.slice(0, m.index).split("\n").length}`);
    }
  }
  return out;
}
