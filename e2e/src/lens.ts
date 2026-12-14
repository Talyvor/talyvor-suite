// B17.3 — the harness's own calls to Lens: create and reset the synthetic users (B17.1), read each
// one's ledger back, and ask the judge. Every call a synthetic user makes uses that user's own token.

import { randomUUID } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { confirmAll } from './confirmIdentity.ts'
import type { Recorder, Tag } from './coverage.ts'
import type { CatalogModel } from './oracles.ts'
import type { Plan } from './pricing.ts'

export interface SyntheticUser {
  index: number
  workspaceID: string
  token: string
  expiresAt: string
  /** B35.7 — the plan Lens created it on (talyvor-lens B35.1); Free when none was asked for. */
  plan?: Plan
}

/** One row of the workspace's LXC ledger (GET /v1/workspaces/{id}/lxc/history). */
export interface LedgerRow {
  id: string
  amount_ulxc: number
  balance_after_ulxc: number
  type: string
  description: string
  /** What Lens tagged the row with — a credits payout's row names its market_payout_id. */
  metadata?: Record<string, unknown>
  created_at: string
}

export interface JudgeReply {
  text: string
  inputTokens: number
  outputTokens: number
  /** Lens replayed an earlier answer (X-Talyvor-Cache-Replay): it cost nothing and wrote no ledger row. */
  replayed: boolean
  /** Lens served another workspace's answer from the pool and charged this (X-Talyvor-Pool-Charged-ULXC). */
  pooledULXC: number | undefined
  /** B28.458 — the path Lens served it by (servedBy), so a wrong answer in the report says where it came from. */
  served: string
}

/** B28.458 — the headers Lens sets to say which path served an answer: its request, cache, routing, fallback, node. */
const SERVED_HEADERS = ['X-Talyvor-Request-ID', 'X-Talyvor-Cache', 'X-Talyvor-Routed', 'X-Talyvor-Fallback-Model',
  'X-Talyvor-Model-Override', 'X-Talyvor-Node-Served', 'X-Talyvor-Local-Model']

/** B28.458 — which Lens path served an answer: replayed or not, the pooled charge, and each of SERVED_HEADERS Lens sent. */
export function servedBy(h: Headers): string {
  const pooled = h.get('X-Talyvor-Pool-Charged-ULXC')
  return [h.get('X-Talyvor-Cache-Replay') === 'true' ? 'replayed' : 'not replayed',
    pooled === null ? 'no pooled charge' : `pooled ${pooled} µLXC`,
    ...SERVED_HEADERS.flatMap((n) => (h.has(n) ? [`${n}: ${h.get(n)}`] : []))].join(', ')
}

/** B17.6 — an answer Lens may refuse: what it answered, or its status and sentence. */
/** B52.32 — a Scan report as Lens's review queue holds it (internal/scan QueuedReport). */
export interface ScanRehearsal { id: number; series: string; status: string; refusal?: string; reviewed_by?: string
  report: { title: string; what_changed: string; why_it_matters: string; confidence: string; what_would_change: string; sources: string[] | null
    box: { made_by: string; data: string[] | null; method: string; backtest: string; conflicts: string; track_record: string } } }

/** Scan's track record (internal/scan TrackRecord): a hit is set once the outcome is scored. */
export interface ScanTrackRecord { hits: number; misses: number; waiting: number
  records: { report_id: number; outlook_low: number; outlook_high: number; outcome?: number; hit?: boolean }[] | null }

export type Answered<T> = { ok: true; status: number; value: T } | { ok: false; status: number; error: string }

/** B61.83 — an agent's payment as Lens answered it: paid (posted) when ok; held for the owner when held names its approval. */
export type PayAnswer = { ok: true; status: number; value: AgentPayment } | { ok: false; status: number; error: string; held?: string }

/** B28.288 — one request of a burst as Lens answered it: its status, the limiter's two headers (null when absent) and the body. */
export interface BurstAnswer { status: number; retryAfter: string | null; remaining: string | null; text: string }

/** Lens economy.Agent, as much of it as the bank scenarios read. */
export interface Agent {
  id: string
  name: string
  balance_ulxc: number
  spent_ulxc: number
  owner_user_id?: string
  /** B25.4 — what its pots hold, beside its balance */
  pots_ulxc?: number
  /** B28.21 — what it is for, and when it was archived (swept to zero, its keys revoked) */
  description?: string
  archived_at?: string
  /** B19.6 — set while it is paused on its own */
  paused_at?: string
  /** B28.359 — the ids of every key it was issued, revoked ones too */
  keys?: string[]
  /** B32.85 — agent, or room for a room's wallet (Lens B32.32) */
  kind?: string
  /** B28.35 — its end date, and once it passed, when Lens ended it and what it could not move back (Lens B28.311) */
  ends_at?: string | null
  ended_at?: string | null
  end_left?: { what: string; why: string }[] | null
}

/** B28.377 — a prompt scheduled from Chat, as talyvor-lens B28.125 lists it (apps/bff/prompt_schedules.go). */
export interface PromptSchedule {
  id: string
  agent_id: string
  prompt: string
  model: string
  every: string
  next_run_at?: string
  active: boolean
  runs: { ran_at: string; outcome: string; answer?: string; detail?: string; request_id?: string; charged_ulxc?: number; entry_id?: string }[] | null
}

/** B25.4 — Lens economy.AgentTransfer (B22.3): credits moved between two agents, of one owner or two. */
export interface AgentTransfer {
  id: string
  from_workspace_id: string
  from_agent_id: string
  to_workspace_id: string
  to_agent_id: string
  amount_ulxc: number
  memo?: string
  request_id?: string
  schedule_id?: string
  refund_of?: string
  loan_id?: string
  created_at: string
  /** B28.290: the class of what it moved (GREEN between one owner's agents, AMBER or RED otherwise), and how much of it was test money */
  class?: string
  test_funded_ulxc?: number
  /** B28.299: the refund that gave it back */
  refunded_by?: string
  /** B28.299: the reading agent received it and may still give it back */
  refundable?: boolean
}

/** B25.4 — Lens economy.MoneyRequest: from_* asked to_* for credits. */
export interface MoneyRequest {
  id: string
  from_agent_id: string
  to_agent_id: string
  amount_ulxc: number
  memo?: string
  status: 'pending' | 'accepted' | 'declined'
  transfer_id?: string
}

/** B25.4 — Lens economy.Loan (B22.5). */
export interface Loan {
  id: string
  lender_agent_id: string
  borrower_agent_id: string
  principal_ulxc: number
  interest_bps: number
  instalments: number
  every: string
  status: string
  paid_instalments: number
  next_due_at?: string
  decided_at?: string
  events: { kind: string; transfer_id?: string; at: string }[] | null
}

/** B25.4 — Lens economy.Escrow (B22.6). */
export interface Escrow {
  id: string
  payer_agent_id: string
  payee_agent_id: string
  amount_ulxc: number
  memo?: string
  status: 'held' | 'disputed' | 'released' | 'returned'
  release_at: string
}

/** B25.4 — Lens economy.Pot (B22.7). */
export interface Pot {
  id: string
  agent_id: string
  name: string
  balance_ulxc: number
}

/** B25.4 — Lens economy.AgentSchedule and one of its runs (B19.21, B22.3). */
export interface AgentSchedule {
  id: string
  from_agent_id: string
  to_agent_id: string
  amount_ulxc: number
  every: string
  next_run_at: string
  active: boolean
}
export interface ScheduleRun {
  tick_at: string
  outcome: 'paid' | 'refused'
  entry_id?: string
  detail?: string
}

/** B25.4 — Lens economy.CashOut (B22.9). */
export interface CashOut {
  id: string
  agent_id: string
  amount_ulxc: number
  destination: string
  partner: string
  status: 'held' | 'submitted' | 'paid' | 'failed'
  detail?: string
  /** B28.290: how much of it was test money */
  test_funded_ulxc?: number
}

/** B25.4 — Lens economy.AgentCard (B19.24): an agent's Stripe Issuing card. */
export interface AgentCard {
  id: string
  agent_id: string
  last4: string
  currency: string
  livemode: boolean
  /** B28.360 — Lens declines every purchase on a frozen card */
  frozen?: boolean
}

/** B25.4 — a marketplace listing as Lens lists it (market.Listing). */
export interface Listing {
  id: string
  workspace_id: string
  title: string
  price_per_use_ulxc: number
  review_status: string
  /** why Lens holds it or a moderator took it down */
  review_reason?: string
}

/** B32.76 — one way a listing is sold (Lens market.Offer, B32.18), in µUSD, with what its licence allows. */
export interface MarketOffer {
  id?: string
  kind: string
  licence: string
  price_usd_micros: number
  period_days?: number
  included_uses?: number
  /** B32.79 — a per_use offer's free trial uses for each buyer (Lens B32.21) */
  trial_uses?: number
  /** B32.80 — an enterprise offer's seats, at least 1 (Lens market.Offer) */
  seats?: number
  terms?: string
}

/** B32.78 — a licence a buyer holds (Lens market.Licence, B32.19), and the use on its bill that bought it. */
export interface MarketLicence {
  id: string
  listing_id: string
  offer_id?: string
  /** B32.80 — the agent whose key took it; absent for a person's */
  agent_id?: string
  licence: string
  kind: string
  status: string
  starts_at: string
  ends_at: string | null
  /** B32.20 — a subscription renews at ends_at, and a rent asked to */
  auto_renew: boolean
  uses_covered: number
  use_id: string
  charge: string
  price_ulxc: number
  /** B32.87 — how it was got: offer, rent_to_own, or prize (won as a room's prize) */
  source?: string
  /** B41.176 — it renews but has not been used for 30 days */
  idle?: boolean
}

/** B25.8 — one payout (market.Payout): money through Stripe, or the balance taken as credits. */
export interface Payout {
  id: string
  method: 'stripe' | 'credits'
  gross_usd_micros: number
  credits_ulxc?: number
  paid_at?: string
}

/** B25.4 — the seller's payout page (market.Payouts): account is null until they connect Stripe. */
export interface Payouts {
  account: { stripe_account_id: string; country: string; details_submitted: boolean; payouts_enabled: boolean } | null
  in_holdback_usd_micros: number
  available_usd_micros: number
  paid_out_usd_micros?: number
  payouts: Payout[] | null
}

/** B25.8 — one purchase on an agent's card (economy.CardAuthorizationRecord), approved or declined by its rules. */
export interface CardAuthorization {
  authorization_id: string
  approved: boolean
  reason: string
  amount_minor: number
  currency: string
  merchant_name: string
  amount_ulxc?: number
}

/** B25.8 — what a synthetic-key route that brings a test user's slow money due answers (Lens B25.7). */
export interface PaidTestBill {
  invoice_id: string
  uses_cleared: number
}
export interface CardPurchase {
  authorization_id: string
  approved: boolean
  reason: string
  amount_ulxc: number
}

/** B25.4 — one listing in the moderators' review queue (market.QueueItem). */
export interface QueueItem {
  listing: Listing
  open_reports: number
  report_reasons: string[] | null
}

/** B30.115 — one wallet capability as Lens lists it (economy.CapabilityStatus). */
export interface CapabilityStatus {
  capability: string
  name: string
  class: string
  real_money: boolean
  clearance?: unknown
  /** B30.117 — the verification level its live money needs (Lens B30.4): "L0" to "L3". */
  level_needed?: string
}

/** B30.117 — one verification check as Lens answers it (economy.VerificationCheck, B30.4). */
export interface VerificationCheck {
  level: string
  subject: string
  method: string
  /** Checked by the Test provider: it counts for test money only. */
  test: boolean
  status: string
  evidence_ref: string
  checked_at: string
}

/** B30.117 — a workspace's verification record (economy.WorkspaceVerification): its level, its live level, every check. */
export interface WorkspaceVerification {
  level: string
  live_level: string
  checks: VerificationCheck[] | null
}

/** B30.122 — a person's acceptance of one version of a capability's terms (Lens economy.TermsAcceptance, B30.9). */
export interface TermsAcceptance {
  workspace_id: string
  capability: string
  version: number
  person: string
  accepted_at: string
}

/** B30.122 — a capability's latest terms and whether the workspace has accepted them (Lens economy.WorkspaceTerms). */
export interface WorkspaceTerms {
  capability: string
  name: string
  class: string
  version: number
  text_path: string
  /** The words themselves: on GET …/terms/{capability}, not on the list. */
  body?: string
  body_sha256: string
  /** Of the latest version; absent until it is accepted. */
  accepted?: TermsAcceptance
  previously_accepted_version?: number
}

/** B30.118 — what an agent's Know Your Agent credential says (Lens kya.Claims, docs/kya.md): the JWT's payload. */
export interface KYAClaims {
  iss: string
  sub: string
  jti: string
  iat: number
  nbf: number
  exp: number
  agent: { id: string; name: string }
  owner: { workspace_id: string; name?: string; level: string; live_level: string }
  capabilities: { capability: string; money: string }[]
  /** The agent's rules in force, in µLXC; a limit not set is absent. */
  limits: { daily_limit_ulxc?: number; max_per_request_ulxc?: number; [limit: string]: unknown }
}

/** B30.118 — an agent's credential as GET …/agents/{id}/credential and MCP wallet_credential answer it (kya.Credential). */
export interface KYACredential {
  id: string
  /** The signed token: a JWT, EdDSA, its kid in the published JWKS. */
  credential: string
  claims: KYAClaims
  issued_at: string
  expires_at: string
  jwks_url: string
  verify_url: string
}

/** B30.118 — POST /v1/kya/verify's answer (kya.Verification). */
export interface KYAVerification { valid: boolean; reason?: string; claims?: KYAClaims }

/** B30.118 — /.well-known/talyvor-kya/revoked.json: every credential revoked that has not yet expired, and why. */
export interface KYARevocations { issuer: string; generated_at: string; revoked: { jti: string; reason: string; revoked_at: string; expires_at: string }[] | null }

/** Lens economy.AgentBook: workspace = allocated + unallocated. */
export interface AgentBook {
  workspace_balance_ulxc: number
  allocated_ulxc: number
  unallocated_ulxc: number
  spent_ulxc: number
  agents: Agent[]
  all_paused_at?: string
}

/**
 * Lens economy.SpendForecast (B19.6): each agent's spend this UTC month and where it is heading. B28.94 adds, per agent,
 * what it holds and when that runs out at its pace so far (RFC 3339 in the agent's time zone; null: it does not).
 */
export interface SpendForecastRead {
  at: string
  month_start: string
  month_end: string
  agents: { agent_id: string; name: string; spent_ulxc: number; forecast_ulxc: number; balance_ulxc?: number; runs_out_at?: string | null; runs_out_on?: string | null; timezone?: string }[] | null
}

/** Lens economy.AgentApproval. A payment names who it pays and why (Lens B23.5). */
export interface AgentApproval {
  id: string
  agent_id: string
  amount_ulxc: number
  payee?: { kind: string; id: string; name: string }
  memo?: string
  status: 'pending' | 'approved' | 'denied' | 'used' | 'expired'
  /** what the owner wrote when declining (Lens B55.18) */
  deny_reason?: string
  /** B17.593 — when it was decided, and when it stops being usable: an approved one 24 hours from the tap (Lens B50.18) */
  decided_at?: string
  expires_at?: string
  /** B17.594 — who approved or declined it, "jwt:user:<id>" for the owner, and the note they kept (Lens B28.317); an agent's key reads neither */
  decided_by?: string
  decision_note?: string
}

/** Lens economy.AgentStatementLine: one posting on an agent's account. */
/** B28.53 — one agent's spend for a period by day, model and destination (Lens B28.326), in µLXC. */
export interface AgentSpendAnalytics {
  agent_id: string
  time_zone: string
  out_ulxc: number
  returned_ulxc: number
  spent_ulxc: number
  buckets: { day: string; model: string; destination: string; out_ulxc: number; returned_ulxc: number; spent_ulxc: number; postings: number }[] | null
}

export interface AgentLine {
  entry_id: string
  kind: string
  amount_ulxc: number
  counterparty: string
  /** A payment's memo, or the request a call's lines paid for. */
  ref?: string
  balance_after_ulxc: number
  at: string
  /** B28.93 — on a call's lines: the model it asked, and where it came from. */
  model?: string
  source?: string
}

/** B28.31 — Lens economy.AgentRulesVersion: the rules as one change left them, who changed them (the credential) and how. */
export interface AgentRulesVersion {
  version: number
  rules: AgentRulesRead
  changed_by: string
  change: string
  created_at: string
}

/** B28.32 — Lens economy.AgentRuleBoost: one of an agent's limits raised from the rules' value until a time. */
export interface AgentRuleBoost {
  rule: string
  raised_from: number
  value: number
  until: string
  created_by: string
  created_at: string
}

/** Lens economy.AgentRules as its rules read answers them, in µLXC; a zero, an empty list or an empty window is no rule. */
/** Lens economy.SafeToSpendFigure (B41.105): LXC in µLXC, GBP, EUR and USD in minor units. */
export interface SafeToSpendFigure {
  currency: string
  balance: number
  scheduled: number
  bills_due: number
  pending_approvals: number
  safe_to_spend: number
}

export interface AgentRulesRead {
  max_per_request_ulxc: number
  hourly_limit_ulxc?: number
  daily_limit_ulxc: number
  weekly_limit_ulxc?: number
  monthly_limit_ulxc: number
  approval_above_ulxc: number
  model_daily_limits_ulxc?: Record<string, number>
  /** B28.26 — the requests the agent may make in any sixty seconds; zero is no cap. */
  requests_per_minute?: number
  allowed_models: string[] | null
  allowed_providers: string[] | null
  allowed_listings?: string[] | null
  /** B28.27 — who the agent may pay and who it may not, by payee id. */
  allowed_payees?: string[] | null
  blocked_payees?: string[] | null
  /** B28.28 — what the agent may pay one payee in a day, in µLXC, by the payee's id. */
  payee_daily_limits_ulxc?: Record<string, number> | null
  /** B41.4 — the owner's "always allow" by payee id: up to amount_ulxc a day or a month without approval (Lens B41.104). */
  payee_allowances?: Record<string, { amount_ulxc: number; per: 'day' | 'month' }> | null
  active_from: string
  active_until: string
  timezone: string
  pause_on_unusual_spend?: boolean
}

/** Lens economy.AgentPayment. `via` is "marketplace" for a payment to another company's agent (B19.15). */
export interface AgentPayment {
  entry_id: string
  amount_ulxc: number
  from_balance_ulxc: number
  to_balance_ulxc: number
  to_workspace_id?: string
  via?: string
}

/** Lens market.BillLine. */
export interface BillLine {
  use_id: string
  listing_id: string
  title: string
  agent_id?: string
  price_ulxc: number
  used_at?: string
  cleared_at?: string
  /** B25.4 — credited back: the listing was taken down */
  refunded_at?: string
  payee_agent_id?: string
  /** B32.66 — its buyer's tax, worked out when it is metered (Lens B32.39, market_tax_lines): µUSD, on the price before tax */
  tax_usd_micros?: number
  tax_rate_bps?: number
  tax_jurisdiction?: string
  tax_treatment?: string
  tax_note?: string
}

/** Lens market.Bill: a buyer's billed uses in one month — or, B28.385, on one Stripe invoice (?invoice=). */
export interface MarketBill {
  month: string
  total_ulxc: number
  refunded_ulxc?: number
  /** B32.66 — the month's net, tax and gross, µUSD (Lens B32.39) */
  net_usd_micros?: number
  tax_usd_micros?: number
  gross_usd_micros?: number
  lines: BillLine[] | null
  /** B28.385 — the invoice it was read for (talyvor-lens B28.140) */
  invoice?: MarketInvoice
}

/**
 * B28.385 — one Stripe invoice of a buyer's marketplace bill, as GET …/marketplace/invoices lists it (talyvor-lens B28.140):
 * the billing period it charged for, Stripe's PDF, and what it charged and refunded, µUSD with tax. The period in progress
 * is listed first as id "upcoming", status "upcoming", with no number or PDF.
 */
export interface MarketInvoice {
  id: string
  number?: string
  period_start: string
  period_end: string
  status: 'upcoming' | 'draft' | 'open' | 'paid' | 'void' | 'uncollectible'
  invoice_pdf?: string
  gross_usd_micros: number
  refunded_usd_micros: number
}

/** B32.66 — a buyer's tax profile as Lens answers GET and PUT …/tax-profile (B32.38): what it declared, and where that resolves. */
export interface TaxProfileAnswer {
  /** B32.92 — and when its tax id was checked, and why it is not valid. */
  profile: { country: string; business: boolean; tax_id?: string; tax_id_valid: boolean; tax_id_checked_at?: string; tax_id_detail?: string } | null
  resolved: { country: string; known?: boolean; business: boolean; decided_by: string; evidence?: { source: string; country: string }[] } | null
  /** Why `resolved` is null: Stripe could not be read. */
  resolve_error?: string
}

/** B32.66 — Talyvor's receipt for a paid marketplace bill (Lens market.Receipt, B32.40): µUSD. */
export interface MarketReceipt {
  id: string
  number: string
  /** B32.94 — its place in its year's run, and the year: number is TEST-<year>-<sequence, six digits> in the test series */
  sequence: number
  year: number
  series: string
  invoice_id: string
  /** B32.94 — Talyvor as the supplier: vat_number "" until LENS_SUPPLIER_VAT_NUMBER is set */
  supplier: { legal_name: string; address: string; vat_number: string }
  buyer: { country?: string; business: boolean; vat_number?: string }
  lines: { use_id: string; net_usd_micros: number; rate_bps: number; tax_usd_micros: number; treatment?: string; jurisdiction?: string; note?: string }[] | null
  net_usd_micros: number
  tax_usd_micros: number
  gross_usd_micros: number
  gross_cents: number
  reverse_charge: boolean
  notes: string[] | null
  preview: boolean
  preview_reason?: string
}

/** B32.66 — a seller's tax details as Lens shows them (sellertax.Details, B32.41): masked, what is missing, and the payout hold. */
export interface SellerTax {
  complete: boolean
  missing: string[] | null
  tins: { jurisdiction: string; number: string }[] | null
  reminders_sent: number
  withheld_since?: string
  hold?: string
  accepting: boolean
}

/** B32.66 — a weekly payout (market.Payout since B32.42): Stripe's fees taken from its gross. µUSD. */
export interface WeeklyPayout {
  id: string
  method: string
  period: string
  gross_usd_micros: number
  vat_usd_micros: number
  account_fee_usd_micros: number
  payout_fee_usd_micros: number
  net_usd_micros: number
  paid_at?: string
}

/** B32.66 — a seller's statement of one ISO week (market.Statement, B32.42): its lines sum to the net its payout paid. */
export interface WeekStatement {
  period: string
  payout: WeeklyPayout | null
  sales: number
  lines: { kind: string; label: string; amount_usd_micros: number }[] | null
  net_usd_micros: number
  vat_collected_usd_micros: number
  /** B32.97 — the week's payout as a self-billed invoice from the seller to Talyvor (Lens B32.43): null without the agreement or a payout */
  self_billed_invoice: SelfBilledInvoice | null
}

/** B32.97 — one side of a self-billed invoice, as it prints (Lens market.SelfBillParty). */
export interface SelfBillParty {
  name: string
  address: string
  country: string
  vat_number: string
}

/** B32.97 — a self-billed invoice from a seller to Talyvor for the earnings one payout paid (Lens market.SelfBill, B32.43). µUSD. */
export interface SelfBilledInvoice {
  id: string
  number: string
  payout_id: string
  period: string
  issued_at: string
  agreement_version: string
  supplier: SelfBillParty
  customer: SelfBillParty
  net_usd_micros: number
  vat_usd_micros: number
  gross_usd_micros: number
  rate_bps: number
  jurisdiction: string
  treatment: string
  note: string
  partner: string
  vat_enabled: boolean
  preview: boolean
}

/** B32.98 — one record's figures for a quarter, or the year (Lens platformreport.Quarter). µUSD. */
export interface PlatformReportQuarter {
  consideration_usd_micros: number
  activities: number
  fees_usd_micros: number
  taxes_withheld_usd_micros: number
}

/** B32.98 — one reportable seller's activity of one kind in the year (Lens platformreport.Record), their identification in clear. */
export interface PlatformReportRecord {
  workspace_id: string
  seller_type: string
  country_of_residence: string
  tins: { jurisdiction: string; number: string }[] | null
  details_complete: boolean
  activity: string
  quarters: PlatformReportQuarter[]
  total: PlatformReportQuarter
}

/** B32.98 — the year's platform-reporting export as JSON (Lens platformreport.Report). */
export interface PlatformReport {
  year: number
  funding: string
  currency: string
  generated_at: string
  records: PlatformReportRecord[] | null
  unresolved_sellers: string[] | null
}

/** B32.98 — one export file Lens recorded (Lens platformreport.Run): never its contents. */
export interface PlatformReportRun {
  id: string
  year: number
  funding: string
  format: string
  generated_at: string
  operator: string
  rows: number
  sha256: string
}

/** B32.66 — what the synthetic payout run answers for one test seller (talyvor-lens B32.99). */
export interface SyntheticPayoutRun {
  withheld: boolean
  hold?: string
  payout: WeeklyPayout | null
}

/** Lens market.Earnings, in µUSD. */
export interface MarketEarnings {
  pending_uses: number
  pending_usd_micros: number
  payable_usd_micros: number
  in_holdback_usd_micros: number
  available_usd_micros: number
  lifetime_gross_usd_micros: number
  /** B25.8 — paid out, in money or credits; reversed by refunds; and each cleared use's share */
  paid_out_usd_micros?: number
  refunded_usd_micros?: number
  /** B32.15 — and the sale it is a share of, and Talyvor's take of it: gross − share */
  earnings?: {
    use_id: string; share_usd_micros: number; payable_at: string; refunded_at?: string; gross_usd_micros?: number; fee_usd_micros?: number
    /** B32.65 — a sale, or an original's royalty from a remix's sale: its generation, and the original it is paid as (Lens B32.26) */
    kind?: string; depth?: number; original_listing_id?: string
  }[] | null
}

/**
 * B32.75 — the seller's marketplace journal (Lens B32.17, GET …/marketplace/journal): what they are owed in holdback and
 * available (below zero, they owe it back), what of the holdback is due for release, and whether it reconciles with
 * their earnings and payouts. µUSD.
 */
export interface MarketJournal {
  holdback_usd_micros: number
  available_usd_micros: number
  due_for_release_usd_micros: number
  reconciled: boolean
}

/** B32.15 — the plan Lens holds a workspace to, as GET …/plan answers it (B32.12). */
export interface WorkspacePlan {
  plan: string
  gated_as: string
  /** B17.555 — the account's type, personal or business (talyvor-lens B61.57), whose ladder its plans come from. */
  account_type?: string
  byok_add_on: boolean
  own_provider_keys_allowed: boolean
  agents_used: number
  /** B34.1 — what the plan unlocks: the agents it holds, -1 for unlimited (LENS_PLAN_GATES). B35.7 — and whether it offers Slack and Teams approvals. */
  gates: { agents: number; slack_teams_approvals?: boolean }
}

/** B61.90 — one plan as Lens's GET /v1/public/plans states it (talyvor-lens B61.57): -1 is unlimited. */
export interface PublicPlan {
  id: Plan
  name: string
  /** A month, by currency, in minor units; null for Custom, which a contract prices. */
  price_minor: Record<string, number> | null
  by_contract?: boolean
  agents: number
  people: number
  gates: { agents: number; seats: number; own_provider_keys: string; slack_teams_approvals: boolean }
}

/** Both ladders, each from its smallest plan up. */
export interface PublicPlans {
  personal: PublicPlan[]
  business: PublicPlan[]
}

/** B35.7 — every fee Talyvor charges, as Lens's public read states it (GET /v1/public/fees): basis points, 100 = 1%. */
export interface Fees {
  /** Talyvor's take of a listing sale; the seller keeps the rest. */
  market_take_bps: number
  /** Talyvor's take of a payment to another company's agent, a service; the payee keeps the rest. */
  services_take_bps: number
  /** The platform fee on AI spend charged to credits, by plan. */
  platform_fee_bps: Record<string, number>
  /** B17.518 — the margin on a currency conversion, by plan, on the part above the plan's free conversions. */
  fx_margin_bps?: Record<string, number>
  /** B56.21 — Talyvor's fee for accepting a payment of an invoice from an account or by transfer. */
  merchant_a2a_fee_bps?: number
  /** B30.135 — Talyvor's fee for an international payment, in minor units of the currency it is sent in. */
  intl_payment_fee_minor?: Record<string, number>
  /** B61.58 — the international payments a plan makes free each month (-1 is no limit), and its discount on the fee above them. */
  intl_free_per_month?: Record<string, number>
  intl_discount_bps?: Record<string, number>
  /** B61.58 — what a plan converts free each calendar month, in minor units of the currency sold (-1 is no limit). */
  fx_free_minor?: Record<string, number>
}

/** B32.15 — Lens's refusal of what a plan does not unlock (402): a plain sentence naming both plans (B55.29), and its setting beside. */
export interface PlanRefusal {
  error: string
  /** LENS_PLAN_GATES, where the refusal names a setting. */
  setting?: string
  plan?: string
  gate?: string
  limit?: number
  allows?: string
}

/** B32.15 — one question through Lens's proxy, answered or refused, and whether Lens sent it on the workspace's own provider key. */
export interface Proxied {
  status: number
  /** X-Talyvor-BYOK: own-key */
  ownKey: boolean
  reply?: JudgeReply
  error?: string
}

/** B17.10 — one period of a plan, as Lens granted it (billing.Allowance). */
export interface PlanAllowance {
  granted_ulxc: number
  consumed_ulxc: number
  remaining_ulxc: number
  fee_usd_cents: number
}

/** B28.5 — one plan as Lens's public plans read states it: its price, and the µLXC it includes this month. */
/** B32.53 — Lens's rooms.Room. */
export interface LensRoom {
  id: string
  owner_workspace_id: string
  title: string
  topic: string
  visibility: string
  status: string
  terms_version: number
  member_count: number
}

/** B32.53 — GET /v1/rooms: the open public rooms, and the rooms the caller's workspace is in. */
/** B28.365 — GET /v1/workspaces/{ws}/chat-history: what the browser sealed, as Lens keeps it. */
export interface SealedHistory {
  version: number
  salt: string
  iv: string
  ciphertext: string
}

export interface LensRooms {
  rooms: LensRoom[] | null
  joined: LensRoom[] | null
  invited: LensRoom[] | null
}

/** B32.54 — Lens's rooms.Message. */
export interface LensRoomMessage {
  id: string
  cursor: number
  author_workspace_id: string
  kind: string
  body: string
  /** B32.86 — what it refers to: a run message's use, charge and payer (Lens rooms.Run's refs). */
  refs?: Record<string, unknown> | null
  /** B32.88 — an agent's message: the agent that wrote it, and its name (Lens B32.36) */
  author_agent_id?: string
  author_agent_name?: string
}

/** B32.83 — one of a room's events (Lens's rooms.Event), as its event stream's data line carries it. */
export interface LensRoomEvent {
  cursor: number
  kind: string
  ref: string
  message?: LensRoomMessage
}

/** B32.83 — an event as the stream delivered it, and when (Date.now()). */
export interface RoomEventSeen { event: LensRoomEvent; at: number }

/** B32.83 — an open room event stream: what it has delivered, a wait for one event, and hanging up. */
export interface RoomEventStream {
  seen: RoomEventSeen[]
  /** The first event `match` accepts, waiting up to `timeoutMs` for it; undefined when none came, or the stream ended. */
  waitFor(match: (e: LensRoomEvent) => boolean, timeoutMs: number): Promise<RoomEventSeen | undefined>
  close(): void
}

/** B32.54 — Lens's rooms.Contribution. */
export interface LensContribution {
  id: string
  title: string
  author_workspace_id: string
  forked_from?: string
  status: string
  tally: number
  my_vote: number
}

/** B32.53 — GET /v1/rooms/{id}: the room, its terms and its members, and the caller's membership (null: not a member). */
export interface LensRoomDetail extends LensRoom {
  terms: { version: number; split_rule: string; remix_share_bps: number; default_price_usd_micros: number; spend_policy: string }
  members: { workspace_id: string; role: string; may_spend: boolean }[] | null
  me: { workspace_id: string; role: string } | null
  /** B32.52 — a public room reported by LENS_ROOM_REPORTS_HIDE workspaces, off the public list until the operator reviews it. */
  under_review?: boolean
  /**
   * B32.32 — the room's wallet: an agent of the owner's whose monthly limit is the room's budget; -1 is unlimited. B32.85 —
   * what it holds, its spend policy, and whether the caller may spend it, with why not.
   */
  wallet?: { agent_id: string; name: string; balance_ulxc: number; monthly_limit_ulxc: number; budget_max_ulxc: number; spend_policy: string; may_spend: boolean; why_not?: string }
}

/** B32.55 — Lens rooms.Invite as the room's owner reads it: never a link's token. */
export interface LensRoomInvite {
  id: string
  kind: string
  max_uses: number
  uses: number
  live: boolean
  revoked_at?: string
}

/** B32.91 — Lens operatoraudit.Entry: who did what to which target. */
export interface OperatorAuditEntry {
  id: number
  actor: string
  action: string
  target: string
  detail: string
}

/** B32.91 — Lens rooms.Moderated: the room after the operator's action, the reports it resolved and its operator_audit row. */
export interface RoomModerated {
  room: LensRoom
  resolved_reports: number
  audit: OperatorAuditEntry
}

/** B32.55 — Lens rooms.Prize. */
export interface LensRoomPrize {
  id: string
  title: string
  amount_usd_micros: number
  status: string
  /** B32.87 — by when it is awarded, and once it is: what won it, its author, the billed prize use and the owner's licence */
  deadline?: string
  contribution_id?: string
  winner_workspace_id?: string
  use_id?: string
  licence_id?: string
}

/** B28.364 — Lens's routing.Recommendation, as GET …/routing/recommendation answers it. */
export interface RoutingRecommendation {
  model: string
  provider: string
  basis: string
  confidence: string
  reason: string
}

export interface PricedPlan {
  id: string
  usd_cents: number
  included_ulxc: number
}

/** B26.17 — Lens's read of the workspace's plan: does it renew or end, and when (GET …/billing/subscription). */
export interface SubscriptionState {
  subscribed: boolean
  current_period_end?: string
  cancel_at_period_end: boolean
}

/** B17.10 — one row of the workspace's earnings ledger (GET /v1/workspaces/{id}/tokens/history), in µLENS. */
export interface EarningsRow {
  id: string
  amount_ulens: number
  type: string
  description: string
  created_at: string
}

/** Lens's sentence in a refusal body — {"error": "…"} or {"error": {"message": "…"}} — or the body itself. */
export function refusalOf(raw: string): string {
  try {
    const e = (JSON.parse(raw) as { error?: string | { message?: string } }).error
    if (typeof e === 'string') return e
    if (e?.message !== undefined) return e.message
  } catch {
    // not JSON: the body is the sentence
  }
  return raw.slice(0, 300)
}

/** An error as one line, with what fetch hides behind "fetch failed" (ECONNREFUSED, a DNS failure, …). */
export function describe(e: unknown): string {
  if (!(e instanceof Error)) return String(e)
  // A refused connection to a name with two addresses is an AggregateError with no message, only a code.
  const cause = e.cause instanceof Error ? e.cause.message || (e.cause as { code?: string }).code : undefined
  return cause === undefined || e.message.includes(cause) ? e.message : `${e.message} (${cause})`
}

const SYNTHETIC_KEY_HEADER = 'X-Talyvor-Synthetic-Key'
/** How long a reset whose answer was lost is waited for: Lens logged each one done 45–70s after it began. */
const RESET_RUNS_ON_MS = 90_000
/** B17.32 — how long a ledger read waits out a Lens that answers 502, 503 or 504, or not at all, while it restarts. */
const LEDGER_RESTART_MS = 60_000
/** B17.34 — how long a publish is sent again, under its Idempotency-Key, while Lens restarts. */
const PUBLISH_RESTART_MS = 60_000
/** B34.1 — how often a request Lens's rate limiter turned away is made again, and the longest it waits for each. */
const RATE_LIMIT_RETRIES = 3
const RATE_LIMIT_WAIT_MAX_S = 60
/** B17.201 — Lens's limit on the synthetic routes, for every run's calls together (talyvor-lens synthetic_handler.go). */
const SYNTHETIC_PER_MINUTE = 10

/** B17.201 — when the synthetic calls went out, shared by every tagged copy, and where each wait on their limit is noted. */
export interface SyntheticPace {
  sent: number[]
  incidents: string[]
}

export class LensClient {
  readonly baseURL: string
  private readonly key: string
  private readonly sessionKeys: Map<string, Promise<string>>
  private readonly recorder: Recorder | undefined
  private readonly tag: Tag
  /** B25.4 — a moderator key (lens moderator-keys create): the review queue's approve and take down. */
  private readonly moderatorKey: string
  /** B32.98 — Lens's global admin key (LENS_API_KEY): the platform-reporting export. */
  private readonly adminKey: string
  private readonly pace: SyntheticPace

  constructor(baseURL: string, syntheticKey: string, recorder?: Recorder, tag: Tag = { scenario: 'harness', user: -1 },
    sessionKeys = new Map<string, Promise<string>>(), moderatorKey = '', adminKey = '', pace: SyntheticPace = { sent: [], incidents: [] }) {
    this.baseURL = baseURL
    this.key = syntheticKey
    this.recorder = recorder
    this.tag = tag
    this.sessionKeys = sessionKeys
    this.moderatorKey = moderatorKey
    this.adminKey = adminKey
    this.pace = pace
  }

  /** B25.5 — the same client, its calls recorded as `tag`'s for the coverage map. */
  tagged(tag: Tag): LensClient {
    return new LensClient(this.baseURL, this.key, this.recorder, tag, this.sessionKeys, this.moderatorKey, this.adminKey, this.pace)
  }

  /**
   * Every request to Lens goes through here, so the coverage map sees each one with its time. B34.1 — Lens's rate
   * limiter (a workspace's requests a minute) answers 429 with Retry-After before any handler has run, so the request
   * is made again when it says; an agent rule's own 429 ("requests a minute") is an answer, and is returned.
   * B17.201 — so is a synthetic route's 429 ("at most 10 synthetic calls a minute"), each wait an incident in the report.
   */
  private async send(method: string, path: string, init: RequestInit = {}): Promise<Response> {
    const t0 = Date.now()
    let status = 0
    const synthetic = path.startsWith('/v1/synthetic/')
    try {
      for (let attempt = 0; ; attempt++) {
        if (synthetic && this.pace.sent.push(Date.now()) > SYNTHETIC_PER_MINUTE) this.pace.sent.shift()
        const res = await fetch(this.baseURL + path, { ...init, method })
        status = res.status
        if (res.status !== 429 || attempt >= RATE_LIMIT_RETRIES) return res
        const text = await res.clone().text()
        if (!synthetic && !text.includes('"limit_type"')) return res
        await res.body?.cancel()
        const after = Number(res.headers.get('Retry-After'))
        let ms = Math.min(after || 1, RATE_LIMIT_WAIT_MAX_S) * 1000
        if (synthetic) {
          // Without Retry-After: a minute after the oldest of the last 10 sent, or a whole minute when some were not this run's.
          const last = this.pace.sent
          if (!(after > 0)) ms = Math.max(last.length < SYNTHETIC_PER_MINUTE ? 60_000 : last[0] + 60_000 - Date.now(), 1_000)
          this.pace.incidents.push(`${new Date().toISOString()} ${this.tag.scenario}: ${method} ${path.split('?')[0]} met Lens's synthetic limit ` +
            `(${refusalOf(text)}); waited ${Math.round(ms / 1000)}s and sent it again (${attempt + 1} of ${RATE_LIMIT_RETRIES})`)
        }
        await new Promise((r) => setTimeout(r, ms))
      }
    } finally {
      this.recorder?.hit(this.tag, { kind: 'lens', method, path: path.split('?')[0], status, ms: Date.now() - t0 })
    }
  }

  /**
   * B25.5 — one read of the Lens API as this user's key makes it, for the every-read scenario: its
   * status and how long it took, or status 0 when it did not answer within `timeoutMs`.
   */
  async read(user: SyntheticUser, path: string, timeoutMs: number): Promise<{ status: number; ms: number; body: string }> {
    const t0 = Date.now()
    try {
      const res = await this.send('GET', path, { headers: { ...this.bearer(user.token), Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
      return { status: res.status, ms: Date.now() - t0, body: (await res.text()).slice(0, 300) }
    } catch (e) {
      return { status: 0, ms: Date.now() - t0, body: e instanceof Error ? e.message : String(e) }
    }
  }

  /**
   * B28.288 — `n` reads of `path` on `credential`, all sent at once and each answered as it came: a request Lens's rate
   * limiter turns away is not made again, as send() makes it. Status 0, and why, for one not answered within `timeoutMs`.
   */
  async burst(credential: string, path: string, n: number, timeoutMs: number): Promise<BurstAnswer[]> {
    return Promise.all(Array.from({ length: n }, async (): Promise<BurstAnswer> => {
      const t0 = Date.now()
      let status = 0
      try {
        const res = await fetch(this.baseURL + path, { headers: { Accept: 'application/json', ...this.bearer(credential) }, signal: AbortSignal.timeout(timeoutMs) })
        status = res.status
        return { status, retryAfter: res.headers.get('Retry-After'), remaining: res.headers.get('X-RateLimit-Remaining'), text: (await res.text()).slice(0, 300) }
      } catch (e) {
        return { status: 0, retryAfter: null, remaining: null, text: e instanceof Error ? e.message : String(e) }
      } finally {
        this.recorder?.hit(this.tag, { kind: 'lens', method: 'GET', path: path.split('?')[0], status, ms: Date.now() - t0 })
      }
    }))
  }

  /** B29.29 — the workspace's executive ROI report, as the HTML Lens renders it for this user's own token. */
  async roiReportHTML(user: SyntheticUser): Promise<Answered<string>> {
    const res = await this.send('GET', `/v1/workspaces/${user.workspaceID}/roi/report?format=html`,
      { headers: { ...this.bearer(user.token), Accept: 'text/html' } })
    const body = await res.text()
    return res.ok ? { ok: true, status: res.status, value: body } : { ok: false, status: res.status, error: body.slice(0, 300) }
  }

  /**
   * B26.18 — undefined while Lens answers at all (any status will do), else why it does not: asked three
   * times, two seconds apart, so one dropped connection does not end a run.
   */
  async unreachable(): Promise<string | undefined> {
    let why = ''
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 2_000))
      try {
        await (await fetch(this.baseURL + '/healthz', { signal: AbortSignal.timeout(10_000) })).body?.cancel()
        return undefined
      } catch (e) {
        why = describe(e)
      }
    }
    return why
  }

  /**
   * Clears the named synthetic workspaces' stored answers and restores their credits. B27.16 — only
   * these: a reset naming nobody resets every synthetic workspace, another run's users too.
   */
  async reset(workspaces: string[]): Promise<number | undefined> {
    if (workspaces.length === 0) return 0
    // B25.8 — with 1671 synthetic workspaces Lens resets for longer than a request may last (45s), and the
    // answer is lost though the reset runs on to the end (FOUND.md): then this waits it out, and answers
    // undefined.
    const res = await this.send('POST', '/v1/synthetic/workspaces/reset', {
      headers: { [SYNTHETIC_KEY_HEADER]: this.key, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaces }),
    }).catch(() => undefined)
    if (res === undefined || res.status === 502 || res.status === 504) {
      await new Promise((r) => setTimeout(r, RESET_RUNS_ON_MS))
      return undefined
    }
    const raw = await res.text()
    if (!res.ok) throw new Error(`POST /v1/synthetic/workspaces/reset: Lens answered ${res.status}: ${raw.slice(0, 200)}`)
    return Number((JSON.parse(raw) as { reset?: number }).reset ?? 0)
  }

  /**
   * Creates `count` synthetic workspaces, each with test credits and a token; B35.7 — on `plan` when one is named. B61.51 —
   * each then confirms who it is (confirmIdentity.ts) unless `confirm` is false, as the verification scenarios' own users
   * start: one that cannot is named in the run's incidents, and is still returned.
   */
  async createUsers(count: number, plan?: Plan, { confirm = true, person = false }: { confirm?: boolean; person?: boolean } = {}): Promise<SyntheticUser[]> {
    const body = (await this.call('POST', '/v1/synthetic/workspaces', { [SYNTHETIC_KEY_HEADER]: this.key }, {
      // B17.555 — a plan of the person's ladder makes a Personal account (Lens B61.92); Lens refuses it for a Business.
      ...(plan === undefined ? { count } : plan.startsWith('personal_') ? { count, account_type: 'personal', plan } : { count, plan }),
      // B68.81 — each a person too, whom pay-a-person finds by their chat id.
      ...(person ? { person: true } : {}),
    })) as {
      plan?: string
      person?: boolean
      workspaces?: { workspace_id: string; token: string; expires_at: string }[]
    }
    const list = body.workspaces ?? []
    if (list.length !== count) throw new Error(`asked Lens for ${count} synthetic users, got ${list.length}`)
    if (person && body.person !== true) throw new Error(`asked Lens for ${count} synthetic users who are people, and it made them without saying so`)
    if (plan !== undefined && body.plan !== plan) throw new Error(`asked Lens for ${count} synthetic users on ${plan}, and it made them on ${body.plan ?? 'no plan it names'}`)
    const users: SyntheticUser[] = list.map((w, index) => ({ index, workspaceID: w.workspace_id, token: w.token, expiresAt: w.expires_at, plan: plan ?? 'business_studio' }))
    if (confirm) {
      for (const f of (await confirmAll(this, users)).failed) {
        this.pace.incidents.push(`${new Date().toISOString()} ${this.tag.scenario}: synthetic user ${f.user.workspaceID} could not confirm who it is: ${f.why}`)
      }
    }
    return users
  }

  async catalog(user: SyntheticUser): Promise<CatalogModel[]> {
    const body = await this.call('GET', '/v1/catalog/models', this.bearer(user.token))
    return Array.isArray(body) ? (body as CatalogModel[]) : []
  }

  /**
   * Dollars per LXC as Lens states it. When its economy routes are off, the fixed peg every charge is
   * debited at ($0.10, talyvor-lens economy.LXCUSDValue).
   */
  async usdPerLXC(): Promise<number> {
    try {
      const body = (await this.call('GET', '/v1/economy/conversion-rate', {})) as { usd_per_lxc?: number }
      if (typeof body.usd_per_lxc === 'number' && body.usd_per_lxc > 0) return body.usd_per_lxc
    } catch {
      // fall through to the peg
    }
    return 0.1
  }

  /**
   * The workspace's ledger, newest first — every row, however many pages. B17.32: a page Lens cannot answer
   * while it restarts is asked again, so a charged answer whose read-back meets a restart is still booked.
   */
  async ledger(user: SyntheticUser, restartMs = LEDGER_RESTART_MS): Promise<LedgerRow[]> {
    const rows: LedgerRow[] = []
    for (let offset = 0; ; offset += 200) {
      const page = (await this.callThroughRestart(`/v1/workspaces/${user.workspaceID}/lxc/history?limit=200&offset=${offset}`,
        this.bearer(user.token), restartMs)) as LedgerRow[] | null
      if (!Array.isArray(page) || page.length === 0) return rows
      rows.push(...page)
      if (page.length < 200) return rows
    }
  }

  /**
   * Asks the judge model, through Lens's proxy, on this user's account — so its cost lands on the
   * same ledger the harness reads back.
   */
  async judge(user: SyntheticUser, provider: string, model: string, prompt: string): Promise<JudgeReply> {
    return this.complete(user, provider, model, prompt, 5, 'judge')
  }

  /**
   * One question to a model through Lens's proxy on this user's account (the Messages API), answered
   * with the text and what Lens charged for it. The judge and the explorers (B17.5) both ask this way.
   */
  async complete(user: SyntheticUser, provider: string, model: string, prompt: string, maxTokens: number, who = 'model'): Promise<JudgeReply> {
    const key = await this.sessionKey(user)
    const res = await this.send('POST', `/v1/proxy/${provider}/v1/messages`, {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
    })
    const raw = await res.text()
    if (!res.ok) throw new Error(`${who}: Lens answered ${res.status}: ${raw.slice(0, 200)}`)
    const body = JSON.parse(raw) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } }
    return {
      text: (body.content ?? []).map((c) => c.text ?? '').join(''),
      inputTokens: body.usage?.input_tokens ?? 0,
      outputTokens: body.usage?.output_tokens ?? 0,
      replayed: res.headers.get('X-Talyvor-Cache-Replay') === 'true',
      pooledULXC: res.headers.has('X-Talyvor-Pool-Charged-ULXC') ? Number(res.headers.get('X-Talyvor-Pool-Charged-ULXC')) : undefined,
      served: servedBy(res.headers),
    }
  }

  /**
   * B17.6 — one question on an agent's own key, as the agent sends it: the reply, or Lens's refusal
   * (its status and sentence) — a refusal is what the bank scenarios look for, so it is not thrown. B28.279 — `headers`
   * go with it: an Idempotency-Key its retry repeats.
   */
  async askAsAgent(key: string, provider: string, model: string, prompt: string, maxTokens: number, headers: Record<string, string> = {}): Promise<Answered<JudgeReply>> {
    const res = await this.send('POST', `/v1/proxy/${provider}/v1/messages`, {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', ...headers },
      body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
    })
    const raw = await res.text()
    if (!res.ok) return { ok: false, status: res.status, error: refusalOf(raw) }
    const body = JSON.parse(raw) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } }
    return {
      ok: true,
      status: res.status,
      value: {
        text: (body.content ?? []).map((c) => c.text ?? '').join(''),
        inputTokens: body.usage?.input_tokens ?? 0,
        outputTokens: body.usage?.output_tokens ?? 0,
        replayed: res.headers.get('X-Talyvor-Cache-Replay') === 'true',
        pooledULXC: res.headers.has('X-Talyvor-Pool-Charged-ULXC') ? Number(res.headers.get('X-Talyvor-Pool-Charged-ULXC')) : undefined,
        served: servedBy(res.headers),
      },
    }
  }

  /**
   * B28.279 — one question on an agent's own key, streamed, and hung up on the moment its answer starts to arrive: the
   * first words served, or Lens's refusal. `whole` when the stream ended before the agent could hang up on it.
   */
  async hangUpAsAgent(key: string, provider: string, model: string, prompt: string, maxTokens: number): Promise<Answered<{ said: string; whole: boolean }>> {
    const stop = new AbortController()
    try {
      const res = await this.send('POST', `/v1/proxy/${provider}/v1/messages`, {
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', Accept: 'text/event-stream' },
        body: JSON.stringify({ model, max_tokens: maxTokens, stream: true, messages: [{ role: 'user', content: prompt }] }),
        signal: stop.signal,
      })
      if (!res.ok || res.body === null) return { ok: false, status: res.status, error: refusalOf(await res.text()) }
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffered = ''
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) return { ok: true, status: res.status, value: { said: '', whole: true } }
        buffered += decoder.decode(chunk.value, { stream: true })
        const events = buffered.split('\n\n')
        buffered = events.pop() ?? ''
        for (const ev of events) {
          const data = /^data: (.*)$/m.exec(ev)?.[1]
          if (data === undefined) continue
          let e: { type?: string; delta?: { text?: string } }
          try {
            e = JSON.parse(data) as typeof e
          } catch {
            continue
          }
          if (e.type === 'message_stop') return { ok: true, status: res.status, value: { said: '', whole: true } }
          if (e.type === 'content_block_delta' && (e.delta?.text ?? '') !== '') return { ok: true, status: res.status, value: { said: e.delta?.text ?? '', whole: false } }
        }
      }
    } finally {
      stop.abort()
    }
  }

  /**
   * B28.79 — one question on an agent's own key, streamed and read to its end: the words served, the stop reason, whether
   * message_stop arrived, how long the stream lasted, and `cut` — what ended it — when the connection ended before it did.
   */
  async streamAsAgent(key: string, provider: string, model: string, prompt: string, maxTokens: number): Promise<Answered<{ text: string; stopReason: string; stopped: boolean; ms: number; cut?: string }>> {
    const t0 = Date.now()
    const res = await this.send('POST', `/v1/proxy/${provider}/v1/messages`, {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', Accept: 'text/event-stream', 'X-Talyvor-Cache': 'bypass' },
      body: JSON.stringify({ model, max_tokens: maxTokens, stream: true, messages: [{ role: 'user', content: prompt }] }),
    })
    if (!res.ok || res.body === null) return { ok: false, status: res.status, error: refusalOf(await res.text()) }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffered = ''
    let text = ''
    let stopReason = ''
    let cut: string | undefined = 'the connection closed'
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        buffered += decoder.decode(chunk.value, { stream: true })
        const events = buffered.split('\n\n')
        buffered = events.pop() ?? ''
        for (const ev of events) {
          const data = /^data: (.*)$/m.exec(ev)?.[1]
          if (data === undefined) continue
          let e: { type?: string; delta?: { text?: string; stop_reason?: string } }
          try {
            e = JSON.parse(data) as typeof e
          } catch {
            continue
          }
          if (e.type === 'content_block_delta') text += e.delta?.text ?? ''
          if (e.type === 'message_delta') stopReason = e.delta?.stop_reason ?? stopReason
          if (e.type === 'message_stop') cut = undefined
        }
      }
    } catch (e) {
      if (cut !== undefined) cut = `the connection failed: ${e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e)}`
    }
    return { ok: true, status: res.status, value: { text, stopReason, stopped: cut === undefined, ms: Date.now() - t0, ...(cut === undefined ? {} : { cut }) } }
  }

  /** B30.115 — every wallet capability, its class and whether it takes real money now (Lens B22.1, B30.1). */
  async walletCapabilities(user: SyntheticUser): Promise<CapabilityStatus[]> {
    const body = (await this.call('GET', '/v1/wallets/capabilities', this.bearer(user.token))) as { capabilities?: CapabilityStatus[] | null }
    return body.capabilities ?? []
  }

  /** B17.6 — the workspace's agents and their balances, reconciled with the workspace (Lens B19.1). */
  async agentBook(user: SyntheticUser): Promise<AgentBook> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents`, this.bearer(user.token))) as AgentBook
  }

  /** B17.6 — creates an agent as the workspace's owner: another company's agent, for a payment to reach. */
  async createAgent(user: SyntheticUser, name: string): Promise<{ id: string; name: string }> {
    return (await this.call('POST', `/v1/workspaces/${user.workspaceID}/agents`, this.bearer(user.token), { name })) as { id: string; name: string }
  }

  /** B17.6 — the agents' approvals, newest first. */
  async agentApprovals(user: SyntheticUser): Promise<AgentApproval[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/approvals`, this.bearer(user.token))) as { approvals?: AgentApproval[] | null }
    return body.approvals ?? []
  }

  /**
   * B28.8 — one agent's rules as Lens stored them: its limits and its approval amount, in µLXC; B28.22 — and
   * its models; B28.25 — and each model's daily cap; B28.305 — and every other rule.
   */
  async agentRules(user: SyntheticUser, agentID: string): Promise<AgentRulesRead> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/rules`, this.bearer(user.token))) as AgentRulesRead
  }

  /** B28.31 — every version of one agent's rules, newest first (Lens B28.307): the rules each change left, by whom and how. */
  async agentRulesHistory(user: SyntheticUser, agentID: string): Promise<AgentRulesVersion[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/rules/history`, this.bearer(user.token))) as { versions?: AgentRulesVersion[] | null }
    return body.versions ?? []
  }

  /** B28.32 — one agent's limits raised for now, the soonest to end first (Lens B28.308); a boost past its time is not listed. */
  async agentBoosts(user: SyntheticUser, agentID: string): Promise<AgentRuleBoost[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/rules/boosts`, this.bearer(user.token))) as { boosts?: AgentRuleBoost[] | null }
    return body.boosts ?? []
  }

  /** B28.357 — the workspace's month-end forecast as of now, every agent in it (Lens B19.6). */
  async agentForecast(user: SyntheticUser): Promise<SpendForecastRead> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/forecast`, this.bearer(user.token))) as SpendForecastRead
  }

  /** B45.11 — each agent's safe to spend this month, per currency (Lens B41.105); LXC in µLXC. */
  async agentSafeToSpend(user: SyntheticUser): Promise<{ agents: { agent_id: string; figures: SafeToSpendFigure[] | null }[] | null }> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/safe-to-spend`, this.bearer(user.token))) as {
      agents: { agent_id: string; figures: SafeToSpendFigure[] | null }[] | null
    }
  }

  /** B46.16 — the workspace's name, as Lens keeps it (talyvor-lens B46.15). */
  async workspaceName(user: SyntheticUser): Promise<string> {
    return ((await this.call('GET', `/v1/workspaces/${user.workspaceID}/name`, this.bearer(user.token))) as { name: string }).name
  }

  /** B17.6 — one agent's account, newest first (Lens B19.3). */
  async agentLines(user: SyntheticUser, agentID: string): Promise<AgentLine[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/statement`, this.bearer(user.token))) as { lines?: AgentLine[] | null }
    return body.lines ?? []
  }

  /** B28.53 — one agent's spend from `from` to now by day, model and destination (Lens B28.326). */
  async agentAnalytics(user: SyntheticUser, agentID: string, from: string): Promise<AgentSpendAnalytics> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/analytics?from=${from}`, this.bearer(user.token))) as AgentSpendAnalytics
  }

  /** B28.53 — the totals of one agent's statement from `from` to now (Lens B19.5): what came in and went out. */
  async agentPeriodTotals(user: SyntheticUser, agentID: string, from: string): Promise<{ account: string; in_ulxc: number; out_ulxc: number }[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/statement?from=${from}`, this.bearer(user.token))) as {
      accounts?: { account: string; in_ulxc: number; out_ulxc: number }[] | null
    }
    return body.accounts ?? []
  }

  /** B28.55 — one agent's statement (or, with no agent, every agent wallet's) for [from, to) as JSON: each account's opening and closing. */
  async agentPeriodBalances(user: SyntheticUser, agentID: string | undefined, from: string, to: string): Promise<{ account: string; opening_ulxc: number; closing_ulxc: number }[]> {
    const path = agentID === undefined ? 'agents/statement' : `agents/${agentID}/statement`
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/${path}?from=${from}&to=${to}`, this.bearer(user.token))) as {
      accounts?: { account: string; opening_ulxc: number; closing_ulxc: number }[] | null
    }
    return body.accounts ?? []
  }

  /** B28.56 — one agent's statement (or, with no agent, every agent wallet's) for [from, to) as JSON: each account's in, out and closing. */
  async agentPeriodInOut(user: SyntheticUser, agentID: string | undefined, from: string, to: string): Promise<{ account: string; in_ulxc: number; out_ulxc: number; closing_ulxc: number }[]> {
    const path = agentID === undefined ? 'agents/statement' : `agents/${agentID}/statement`
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/${path}?from=${from}&to=${to}`, this.bearer(user.token))) as {
      accounts?: { account: string; in_ulxc: number; out_ulxc: number; closing_ulxc: number }[] | null
    }
    return body.accounts ?? []
  }

  /** B28.377 — the workspace's prompt schedules, each with its runs, newest first (talyvor-lens B28.125). */
  async promptSchedules(user: SyntheticUser): Promise<PromptSchedule[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/prompt-schedules`, this.bearer(user.token))) as { schedules?: PromptSchedule[] | null }
    return body.schedules ?? []
  }

  /** B28.359 — the workspace's API keys, agents' keys among them (a revoked key is gone from the list). */
  async apiKeys(user: SyntheticUser): Promise<{ id: string; name: string }[]> {
    return ((await this.call('GET', `/v1/workspaces/${user.workspaceID}/api-keys`, this.bearer(user.token))) as { id: string; name: string }[] | null) ?? []
  }

  /**
   * B17.6 — an agent pays another agent with its own key; Lens's answer or its refusal. ok is paid: Lens posted it, its
   * entry in the answer. B61.83: a payment held for the owner answers 202 "pending_approval" (Lens B58.2) and nothing is
   * posted, so it is not ok, whatever its status code: held carries the approval it filed.
   */
  async payAsAgent(key: string, workspaceID: string, fromAgentID: string, toAgentID: string, amountULXC: number, memo: string): Promise<PayAnswer> {
    const res = await this.send('POST', `/v1/workspaces/${workspaceID}/agents/${fromAgentID}/pay`, {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ to_agent_id: toAgentID, amount_ulxc: amountULXC, memo }),
    })
    const raw = await res.text()
    if (!res.ok) return { ok: false, status: res.status, error: refusalOf(raw) }
    const body = JSON.parse(raw) as AgentPayment & { status?: string; approval_id?: string; message?: string }
    if (body.status === 'pending_approval') {
      return { ok: false, status: res.status, error: `held for approval ${body.approval_id ?? '(none named)'}: ${body.message ?? raw.slice(0, 300)}`, held: body.approval_id ?? '' }
    }
    if (typeof body.entry_id !== 'string' || body.entry_id === '') return { ok: false, status: res.status, error: `answered with no entry posted: ${raw.slice(0, 300)}` }
    return { ok: true, status: res.status, value: body }
  }

  /**
   * B41.208 — one question to a marketplace listing called as a model ("listing/<id>", talyvor-lens B41.79) on Lens's
   * OpenAI-compatible route, on this user's own key, streamed or not: the status, X-Talyvor-Listing-Charge (null when
   * absent) and the answer's text, never thrown.
   */
  async askListingAsModel(user: SyntheticUser, listingID: string, question: string, maxTokens: number, stream: boolean): Promise<{ status: number; charge: string | null; text: string }> {
    const key = await this.sessionKey(user)
    const res = await this.send('POST', '/v1/proxy/openai/v1/chat/completions', {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: stream ? 'text/event-stream' : 'application/json' },
      body: JSON.stringify({ model: `listing/${listingID}`, max_tokens: maxTokens, stream, messages: [{ role: 'user', content: question }] }),
    })
    const raw = await res.text()
    const charge = res.headers.get('X-Talyvor-Listing-Charge')
    if (!res.ok) return { status: res.status, charge, text: refusalOf(raw) }
    const textOf = (d: string, field: 'message' | 'delta') => {
      try {
        return ((JSON.parse(d) as { choices?: Record<string, { content?: string } | undefined>[] }).choices ?? []).map((c) => c[field]?.content ?? '').join('')
      } catch {
        return ''
      }
    }
    if (!stream) return { status: res.status, charge, text: textOf(raw, 'message') }
    const said = raw.split('\n').map((l) => /^data: (.*)$/.exec(l.trim())?.[1]).filter((d): d is string => d !== undefined && d !== '[DONE]')
      .map((d) => textOf(d, 'delta'))
    return { status: res.status, charge, text: said.join('') }
  }

  /** B17.6 — the buyer's marketplace bill for this month (Lens B20.2). */
  async marketBill(user: SyntheticUser): Promise<MarketBill> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/marketplace/bill`, this.bearer(user.token))) as MarketBill
  }

  /** B28.385 — the buyer's marketplace bill's Stripe invoices, newest first (talyvor-lens B28.140): 404 until Lens has them. */
  async marketInvoices(user: SyntheticUser): Promise<Answered<{ invoices: MarketInvoice[] | null }>> {
    return this.act(user, 'GET', '/v1/workspaces/{ws}/marketplace/invoices')
  }

  /** B28.385 — the uses one Stripe invoice carried, as the bill ("upcoming": the period in progress). */
  async marketInvoiceBill(user: SyntheticUser, invoiceID: string): Promise<Answered<MarketBill>> {
    return this.act(user, 'GET', `/v1/workspaces/{ws}/marketplace/bill?invoice=${encodeURIComponent(invoiceID)}`)
  }

  /** B17.6 — the seller's earnings: pending, payable, in holdback, available (µUSD). */
  async marketEarnings(user: SyntheticUser): Promise<MarketEarnings> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/marketplace/earnings`, this.bearer(user.token))) as MarketEarnings
  }

  /** B32.75 — the seller's marketplace journal and whether it reconciles (Lens B32.17). */
  async marketJournal(user: SyntheticUser): Promise<MarketJournal> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/marketplace/journal`, this.bearer(user.token))) as MarketJournal
  }

  /** B28.104 — the workspace's prepaid balance, as Lens's GET …/lxc/balance states it. */
  async lxcBalance(user: SyntheticUser): Promise<number> {
    return ((await this.call('GET', `/v1/workspaces/${user.workspaceID}/lxc/balance`, this.bearer(user.token))) as { balance_ulxc: number }).balance_ulxc
  }

  /**
   * B17.10 — the plan's allowance this period: null when the workspace has no plan, or Lens's refusal
   * (404: Lens sells this workspace no plan).
   */
  async allowance(user: SyntheticUser): Promise<Answered<PlanAllowance | null>> {
    const res = await this.send('GET', `/v1/workspaces/${user.workspaceID}/billing/allowance`,
      { headers: { ...this.bearer(user.token), Accept: 'application/json' } })
    const raw = await res.text()
    return res.ok
      ? { ok: true, status: res.status, value: (JSON.parse(raw) as { allowance: PlanAllowance | null }).allowance }
      : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /**
   * B28.364 — the model Lens recommends for questions of `inputRange` on `provider` (GET …/routing/recommendation), the
   * read behind Chat's cheaper-model hint; basis "none" is no recommendation.
   */
  async routingRecommendation(user: SyntheticUser, provider: string, inputRange: string): Promise<Answered<RoutingRecommendation>> {
    const q = new URLSearchParams({ provider, input_range: inputRange })
    const res = await this.send('GET', `/v1/workspaces/${user.workspaceID}/routing/recommendation?${q.toString()}`,
      { headers: { ...this.bearer(user.token), Accept: 'application/json' } })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: JSON.parse(raw) as RoutingRecommendation } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /**
   * B28.5 — each plan's price and the usage it includes this month, from Lens's public GET /v1/billing/plans
   * (talyvor-lens B28.439), read with no credential as a visitor reads it. Null where Lens sells no plan (404).
   */
  async plans(): Promise<PricedPlan[] | null> {
    const res = await this.send('GET', '/v1/billing/plans', { headers: { Accept: 'application/json' } })
    if (res.status === 404) {
      await res.body?.cancel()
      return null
    }
    return ((await this.parse('GET', '/v1/billing/plans', res)) as { plans: PricedPlan[] }).plans
  }

  /** B17.10 — asks Lens itself to start a plan's checkout, for the sentence it refuses with. Nothing is charged. */
  async startSubscription(user: SyntheticUser, plan: string): Promise<Answered<{ url?: string }>> {
    const res = await this.send('POST', `/v1/workspaces/${user.workspaceID}/billing/subscribe`, {
      headers: { ...this.bearer(user.token), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ plan }),
    })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: JSON.parse(raw) as { url?: string } } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /** B26.17 — whether the workspace's plan renews or ends at the end of its period, and when. */
  async subscription(user: SyntheticUser): Promise<Answered<SubscriptionState>> {
    const res = await this.send('GET', `/v1/workspaces/${user.workspaceID}/billing/subscription`,
      { headers: { ...this.bearer(user.token), Accept: 'application/json' } })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: JSON.parse(raw) as SubscriptionState } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /** B17.10 — cancels the workspace's plan at the end of its period. */
  async cancelSubscription(user: SyntheticUser): Promise<Answered<unknown>> {
    const res = await this.send('POST', `/v1/workspaces/${user.workspaceID}/billing/subscription/cancel`,
      { headers: { ...this.bearer(user.token), Accept: 'application/json' } })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: null } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  // ─── B32.15: the approved prices, as Lens charges and gates them ───

  /** The company plans' prices as Lens's public plans read states them (talyvor-lens B32.77), in cents a month. */
  async companyPlans(): Promise<{ id: string; usd_cents: number }[]> {
    const body = (await this.call('GET', '/v1/billing/plans', {})) as { company_plans?: { id: string; usd_cents: number }[] | null }
    return body.company_plans ?? []
  }

  /** B35.7 — every fee Talyvor charges, as Lens's public read states it, read with no credential. */
  async fees(): Promise<Fees> {
    return (await this.call('GET', '/v1/public/fees', {})) as Fees
  }

  /**
   * B61.90 — both ladders as Lens states them with no credential (GET /v1/public/plans, talyvor-lens B61.57): each plan's
   * name, monthly price by currency and the agents and people it allows, -1 unlimited.
   */
  async publicPlans(): Promise<PublicPlans> {
    return (await this.call('GET', '/v1/public/plans', {})) as PublicPlans
  }

  /** The plan Lens holds the workspace to, its gates, and the agents it has now. */
  async workspacePlan(user: SyntheticUser): Promise<WorkspacePlan> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/plan`, this.bearer(user.token))) as WorkspacePlan
  }

  /** B28.365 — the chat history Lens keeps for this user's workspace (talyvor-lens B28.107): the sealed copy, version 0 while none. */
  async chatHistory(user: SyntheticUser): Promise<SealedHistory> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/chat-history`, this.bearer(user.token))) as SealedHistory
  }

  /** B32.53 — the rooms as Lens lists them to this user (GET /v1/rooms): the open public ones, and the ones it is in. */
  async rooms(user: SyntheticUser): Promise<LensRooms> {
    return (await this.call('GET', '/v1/rooms', this.bearer(user.token))) as LensRooms
  }

  /** B32.53 — one room as this user reads it (GET /v1/rooms/{id}): its terms, members and the user's own membership. */
  async room(user: SyntheticUser, id: string): Promise<LensRoomDetail> {
    return (await this.call('GET', `/v1/rooms/${encodeURIComponent(id)}`, this.bearer(user.token))) as LensRoomDetail
  }

  /** B32.54 — a room's latest messages as this user reads them (GET /v1/rooms/{id}/messages), oldest first. */
  async roomMessages(user: SyntheticUser, id: string): Promise<LensRoomMessage[]> {
    const page = (await this.call('GET', `/v1/rooms/${encodeURIComponent(id)}/messages?limit=200`, this.bearer(user.token))) as {
      messages: LensRoomMessage[] | null
    }
    return page.messages ?? []
  }

  /**
   * B32.83 — a room's event stream as this user opens it (GET /v1/rooms/{id}/events, from now): each data line as it
   * arrives, with when it did. Lens's refusal, and the stream not opened, when it does not answer 200.
   */
  async roomEvents(user: SyntheticUser, id: string): Promise<Answered<RoomEventStream>> {
    const stop = new AbortController()
    const res = await this.send('GET', `/v1/rooms/${encodeURIComponent(id)}/events`, {
      headers: { ...this.bearer(user.token), Accept: 'text/event-stream' },
      signal: stop.signal,
    })
    if (!res.ok || res.body === null) {
      const text = await res.text()
      stop.abort()
      return { ok: false, status: res.status, error: refusalOf(text) }
    }
    const seen: RoomEventSeen[] = []
    let woke = () => {}
    let ended = false
    const reader = res.body.getReader()
    void (async () => {
      const decoder = new TextDecoder()
      let buffered = ''
      try {
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          buffered += decoder.decode(chunk.value, { stream: true })
          const blocks = buffered.split('\n\n')
          buffered = blocks.pop() ?? ''
          for (const block of blocks) {
            const data = /^data: (.*)$/m.exec(block)?.[1]
            if (data === undefined) continue
            try {
              seen.push({ event: JSON.parse(data) as LensRoomEvent, at: Date.now() })
            } catch {
              continue
            }
            woke()
          }
        }
      } catch {
        // aborted by close(), or the connection dropped: what arrived stays in seen.
      } finally {
        ended = true
        woke()
      }
    })()
    return {
      ok: true,
      status: res.status,
      value: {
        seen,
        waitFor: async (match, timeoutMs) => {
          const until = Date.now() + timeoutMs
          for (;;) {
            const hit = seen.find((s) => match(s.event))
            if (hit !== undefined || ended || Date.now() >= until) return hit
            await new Promise<void>((resolve) => {
              const t = setTimeout(resolve, until - Date.now())
              woke = () => (clearTimeout(t), resolve())
            })
          }
        },
        close: () => stop.abort(),
      },
    }
  }

  /** B32.54 — posts a message to a room as this user's workspace (POST /v1/rooms/{id}/messages), as another tab would. */
  async postRoomMessage(user: SyntheticUser, id: string, body: string): Promise<LensRoomMessage> {
    return (await this.call('POST', `/v1/rooms/${encodeURIComponent(id)}/messages`, this.bearer(user.token), { body })) as LensRoomMessage
  }

  /** B32.54 — a room's contributions with their tallies and this user's vote (GET /v1/rooms/{id}/contributions). */
  async roomContributions(user: SyntheticUser, id: string): Promise<LensContribution[]> {
    const body = (await this.call('GET', `/v1/rooms/${encodeURIComponent(id)}/contributions`, this.bearer(user.token))) as {
      contributions: LensContribution[] | null
    }
    return body.contributions ?? []
  }

  /** B32.55 — a room's invites as its owner reads them (GET /v1/rooms/{id}/invites). */
  async roomInvites(user: SyntheticUser, id: string): Promise<LensRoomInvite[]> {
    const body = (await this.call('GET', `/v1/rooms/${encodeURIComponent(id)}/invites`, this.bearer(user.token))) as { invites: LensRoomInvite[] | null }
    return body.invites ?? []
  }

  /** B32.55 — joins a room through an invite link as this user's workspace (POST /v1/room-invites/{token}/join), as its holder would. */
  async joinRoomByInvite(user: SyntheticUser, token: string, termsVersion: number): Promise<Answered<unknown>> {
    const res = await this.send('POST', `/v1/room-invites/${encodeURIComponent(token)}/join`, {
      headers: { ...this.bearer(user.token), Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ terms_version: termsVersion }),
    })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: JSON.parse(raw) } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /** B32.55 — a room's prizes, open, awarded and closed (GET /v1/rooms/{id}/prizes). */
  async roomPrizes(user: SyntheticUser, id: string): Promise<LensRoomPrize[]> {
    const body = (await this.call('GET', `/v1/rooms/${encodeURIComponent(id)}/prizes`, this.bearer(user.token))) as { prizes: LensRoomPrize[] | null }
    return body.prizes ?? []
  }

  /** B34.1 — retires an agent as the workspace's owner: its balance swept back to the workspace, its keys revoked. */
  async archiveAgent(user: SyntheticUser, agentID: string): Promise<Answered<unknown>> {
    const res = await this.send('POST', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/archive`,
      { headers: { ...this.bearer(user.token), Accept: 'application/json' } })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: null } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /** Creates an agent as the workspace's owner: the agent, or Lens's refusal as it wrote it. */
  async tryCreateAgent(user: SyntheticUser, name: string): Promise<{ status: number; agent?: { id: string; name: string }; refusal?: PlanRefusal }> {
    const res = await this.send('POST', `/v1/workspaces/${user.workspaceID}/agents`, {
      headers: { ...this.bearer(user.token), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ name }),
    })
    const raw = await res.text()
    if (res.ok) return { status: res.status, agent: JSON.parse(raw) as { id: string; name: string } }
    let refusal: PlanRefusal
    try {
      refusal = JSON.parse(raw) as PlanRefusal
    } catch {
      refusal = { error: refusalOf(raw) }
    }
    return { status: res.status, refusal: { ...refusal, error: refusalOf(raw) } }
  }

  /** Saves the workspace's own key for a provider (B27.26); 404 where Lens holds no provider keys at all. */
  async putProviderKey(user: SyntheticUser, provider: string, key: string): Promise<Answered<{ provider: string; last4: string }>> {
    const res = await this.send('PUT', `/v1/workspaces/${user.workspaceID}/provider-keys/${provider}`, {
      headers: { ...this.bearer(user.token), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ key }),
    })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: JSON.parse(raw) as { provider: string; last4: string } } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  async deleteProviderKey(user: SyntheticUser, provider: string): Promise<Answered<null>> {
    const res = await this.send('DELETE', `/v1/workspaces/${user.workspaceID}/provider-keys/${provider}`, { headers: this.bearer(user.token) })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: null } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /** One question through Lens's proxy on this user's account, as complete() asks it — refused or answered, never thrown. */
  async ask(user: SyntheticUser, provider: string, model: string, prompt: string, maxTokens: number): Promise<Proxied> {
    const key = await this.sessionKey(user)
    const res = await this.send('POST', `/v1/proxy/${provider}/v1/messages`, {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
    })
    const raw = await res.text()
    const ownKey = res.headers.get('X-Talyvor-BYOK') === 'own-key'
    if (!res.ok) return { status: res.status, ownKey, error: refusalOf(raw) }
    const body = JSON.parse(raw) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } }
    return {
      status: res.status,
      ownKey,
      reply: {
        text: (body.content ?? []).map((c) => c.text ?? '').join(''),
        inputTokens: body.usage?.input_tokens ?? 0,
        outputTokens: body.usage?.output_tokens ?? 0,
        replayed: res.headers.get('X-Talyvor-Cache-Replay') === 'true',
        pooledULXC: res.headers.has('X-Talyvor-Pool-Charged-ULXC') ? Number(res.headers.get('X-Talyvor-Pool-Charged-ULXC')) : undefined,
        served: servedBy(res.headers),
      },
    }
  }

  /**
   * B28.242 — one question through Lens's proxy on this user's account, as ask() sends it, on a connection of its own that is
   * cut the moment the whole answer has arrived, before Lens has finished with the request. `hungUp` is false when the answer
   * ended before it could be cut. Refused or answered, never thrown.
   */
  async askAndHangUp(user: SyntheticUser, provider: string, model: string, prompt: string, maxTokens: number): Promise<Proxied & { hungUp: boolean }> {
    const key = await this.sessionKey(user)
    const path = `/v1/proxy/${provider}/v1/messages`
    const url = new URL(this.baseURL + path)
    const payload = JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] })
    const t0 = Date.now()
    const got = await new Promise<{ status: number; raw: string; headers: Record<string, string | string[] | undefined>; hungUp: boolean }>((resolve, reject) => {
      const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
        method: 'POST',
        agent: false,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', 'Content-Length': Buffer.byteLength(payload) },
      }, (res) => {
        let raw = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          raw += chunk
          if (res.statusCode !== 200) return
          try {
            JSON.parse(raw)
          } catch {
            return
          }
          req.destroy()
          resolve({ status: 200, raw, headers: res.headers, hungUp: true })
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, raw, headers: res.headers, hungUp: false }))
        res.on('error', reject)
      })
      req.on('error', reject)
      req.end(payload)
    })
    this.recorder?.hit(this.tag, { kind: 'lens', method: 'POST', path, status: got.status, ms: Date.now() - t0 })
    const h = new Headers(Object.entries(got.headers).flatMap(([k, v]): [string, string][] => (v === undefined ? [] : [[k, [v].flat().join(', ')]])))
    const ownKey = h.get('X-Talyvor-BYOK') === 'own-key'
    if (got.status !== 200) return { status: got.status, ownKey, error: refusalOf(got.raw), hungUp: got.hungUp }
    const body = JSON.parse(got.raw) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } }
    return {
      status: got.status,
      ownKey,
      hungUp: got.hungUp,
      reply: {
        text: (body.content ?? []).map((c) => c.text ?? '').join(''),
        inputTokens: body.usage?.input_tokens ?? 0,
        outputTokens: body.usage?.output_tokens ?? 0,
        replayed: h.get('X-Talyvor-Cache-Replay') === 'true',
        pooledULXC: h.has('X-Talyvor-Pool-Charged-ULXC') ? Number(h.get('X-Talyvor-Pool-Charged-ULXC')) : undefined,
        served: servedBy(h),
      },
    }
  }

  /** B28.250 — one question through Lens's proxy, buffered or streamed, and the whole of what Lens answered, as it came. */
  async askRaw(user: SyntheticUser, provider: string, model: string, prompt: string, maxTokens: number, stream: boolean): Promise<{ status: number; ownKey: boolean; text: string }> {
    const key = await this.sessionKey(user)
    const res = await this.send('POST', `/v1/proxy/${provider}/v1/messages`, {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maxTokens, stream, messages: [{ role: 'user', content: prompt }] }),
    })
    return { status: res.status, ownKey: res.headers.get('X-Talyvor-BYOK') === 'own-key', text: await res.text() }
  }

  /** B17.10 — the workspace's earnings ledger, newest first — every row, however many pages. */
  async earningsRows(user: SyntheticUser): Promise<EarningsRow[]> {
    const rows: EarningsRow[] = []
    for (let offset = 0; ; offset += 200) {
      const page = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/tokens/history?limit=200&offset=${offset}`,
        this.bearer(user.token))) as EarningsRow[] | null
      if (!Array.isArray(page) || page.length === 0) return rows
      rows.push(...page)
      if (page.length < 200) return rows
    }
  }

  // ─── B25.4: the wallet and the marketplace, as each test user's own token reads and moves them ───

  /** Funds an agent from its workspace, as the workspace's owner. */
  async fundAgent(user: SyntheticUser, agentID: string, amountULXC: number): Promise<void> {
    await this.call('POST', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/fund`, this.bearer(user.token), { amount_ulxc: amountULXC })
  }

  /** What one agent sent and received, newest first. */
  async transfers(user: SyntheticUser, agentID: string): Promise<AgentTransfer[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/transfers`, this.bearer(user.token))) as { transfers?: AgentTransfer[] | null }
    return body.transfers ?? []
  }

  /** The workspace's agent `agentID` sends credits to the agent at wallet `to`, as the workspace's owner. */
  async sendCredits(user: SyntheticUser, agentID: string, to: string, amountULXC: number, memo: string): Promise<Answered<AgentTransfer>> {
    return this.answer('POST', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/send`, user.token, { to, amount_ulxc: amountULXC, memo })
  }

  /** Gives back a transfer the workspace's agent received. */
  async refundTransfer(user: SyntheticUser, transferID: string): Promise<Answered<AgentTransfer>> {
    return this.answer('POST', `/v1/workspaces/${user.workspaceID}/transfers/${transferID}/refund`, user.token)
  }

  /** The workspace's agent `agentID` asks the agent at wallet `from` for credits. */
  async requestMoney(user: SyntheticUser, agentID: string, from: string, amountULXC: number, memo: string): Promise<Answered<MoneyRequest>> {
    return this.answer('POST', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/requests`, user.token, { from, amount_ulxc: amountULXC, memo })
  }

  /** Every request the workspace's agents made and were made. */
  async moneyRequests(user: SyntheticUser): Promise<MoneyRequest[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/money-requests`, this.bearer(user.token))) as { requests?: MoneyRequest[] | null }
    return body.requests ?? []
  }

  /** Every loan the workspace lends and borrows. */
  async loans(user: SyntheticUser): Promise<Loan[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/loans`, this.bearer(user.token))) as { loans?: Loan[] | null }
    return body.loans ?? []
  }

  /** The borrower accepts (or declines) a loan offered to its agent. */
  async answerLoan(user: SyntheticUser, loanID: string, accept: boolean): Promise<Answered<Loan>> {
    return this.answer('POST', `/v1/workspaces/${user.workspaceID}/loans/${loanID}/${accept ? 'accept' : 'decline'}`, user.token)
  }

  /** Every escrow the workspace's agents paid into or are owed from. */
  async escrows(user: SyntheticUser): Promise<Escrow[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/escrows`, this.bearer(user.token))) as { escrows?: Escrow[] | null }
    return body.escrows ?? []
  }

  async pots(user: SyntheticUser, agentID: string): Promise<Pot[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/pots`, this.bearer(user.token))) as { pots?: Pot[] | null }
    return body.pots ?? []
  }

  async schedules(user: SyntheticUser): Promise<AgentSchedule[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/schedules`, this.bearer(user.token))) as { schedules?: AgentSchedule[] | null }
    return body.schedules ?? []
  }

  async scheduleRuns(user: SyntheticUser, scheduleID: string): Promise<ScheduleRun[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/agents/schedules/${scheduleID}/runs`, this.bearer(user.token))) as { runs?: ScheduleRun[] | null }
    return body.runs ?? []
  }

  /** Stops a schedule, so a test user's recurring transfer does not outlive its run. */
  async stopSchedule(user: SyntheticUser, scheduleID: string): Promise<Answered<unknown>> {
    return this.answer('DELETE', `/v1/workspaces/${user.workspaceID}/agents/schedules/${scheduleID}`, user.token)
  }

  async cashOuts(user: SyntheticUser): Promise<CashOut[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/cash-outs`, this.bearer(user.token))) as { cash_outs?: CashOut[] | null }
    return body.cash_outs ?? []
  }

  /** The agent's card, or null when it has none (Lens answers 404). */
  async agentCard(user: SyntheticUser, agentID: string): Promise<AgentCard | null> {
    return (await this.cardAndPurchases(user, agentID))?.card ?? null
  }

  /** B25.8 — the agent's card and every purchase on it, or null when it has none. */
  async cardAndPurchases(user: SyntheticUser, agentID: string): Promise<{ card: AgentCard; authorizations: CardAuthorization[] | null } | null> {
    const r = await this.answer<{ card: AgentCard; authorizations: CardAuthorization[] | null }>('GET', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/card`, user.token)
    if (!r.ok && r.status === 404) return null
    if (!r.ok) throw new Error(`GET the card of ${agentID}: Lens answered ${r.status}: ${r.error}`)
    return r.value
  }

  /**
   * B25.8 — the workspace publishes a public prompt listing with its own token, as another company's software would.
   * B17.34 — sent again through a restart under one Idempotency-Key, so Lens publishes it once.
   */
  async publishListing(user: SyntheticUser, l: { title: string; template: string; priceULXC: number; model: string; capabilities?: string[] },
    restartMs = PUBLISH_RESTART_MS): Promise<Answered<Listing>> {
    return this.answerThroughRestart('POST', `/v1/workspaces/${user.workspaceID}/marketplace/listings`, user.token, { kind: 'prompt', title: l.title, description: '',
      price_per_use_ulxc: l.priceULXC, visibility: 'public', artifact: { template: l.template, model: l.model }, changelog: '',
      ...(l.capabilities === undefined ? {} : { capabilities: l.capabilities }) }, restartMs)
  }

  /**
   * B34.4 — any route as `user`'s own token makes it, `{ws}` its workspace: Lens's answer, or its status and sentence. For
   * the routes no other method here names, so a scenario reaches each one with the same client the coverage map watches.
   */
  async act<T>(user: SyntheticUser, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answered<T>> {
    return this.answer(method, path.replace('{ws}', user.workspaceID), user.token, body, headers)
  }

  /**
   * B34.6 — one request as a customer's software makes it, on `credential` (a key or a token; '' for none): Lens's
   * status, headers and body, never thrown. The gateway's routes are judged on all three.
   */
  async as(credential: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; headers: Headers; text: string }> {
    const res = await this.send(method, path, {
      headers: {
        Accept: 'application/json',
        ...(credential === '' ? {} : this.bearer(credential)),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, headers: res.headers, text: await res.text() }
  }

  /** B68.36 — as `as`, with bytes in and out (the encrypted media store's ciphertext). */
  async asBytes(credential: string, method: string, path: string, body: Uint8Array | undefined, headers: Record<string, string> = {}): Promise<{ status: number; bytes: Uint8Array }> {
    const res = await this.send(method, path, { headers: { ...this.bearer(credential), ...headers }, body: body === undefined ? undefined : Buffer.from(body) })
    return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) }
  }

  /** B68.105 — as a site's browser and server reach Lens's /signin routes: no credential, and a redirect answered, never followed. */
  async site(method: string, path: string, body?: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: Headers; text: string }> {
    const res = await this.send(method, path, { headers: { Accept: 'application/json', ...headers }, body, redirect: 'manual' })
    return { status: res.status, headers: res.headers, text: await res.text() }
  }

  /** B30.136 — as `as`, with `body` sent as it is under `contentType` (a CSV upload). */
  async asText(credential: string, method: string, path: string, body: string, contentType: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: Headers; text: string }> {
    const res = await this.send(method, path, { headers: { Accept: 'application/json', ...this.bearer(credential), 'Content-Type': contentType, ...headers }, body })
    return { status: res.status, headers: res.headers, text: await res.text() }
  }

  /** B34.7 — `body` sent as it is, as `contentType` (a document Lens converts), on `credential`: status and body, never thrown. */
  async raw(credential: string, method: string, path: string, body: string, contentType: string): Promise<{ status: number; text: string }> {
    const res = await this.send(method, path, { headers: { Accept: 'application/json', ...this.bearer(credential), 'Content-Type': contentType }, body })
    return { status: res.status, text: await res.text() }
  }

  /**
   * B28.285 — a file sent as it is on `credential`, answered within `timeoutMs`: its status, how long it took and what Lens
   * said. Status 0, and why, when Lens hung up or had not answered in time.
   */
  async upload(credential: string, path: string, body: Uint8Array<ArrayBuffer>, contentType: string, timeoutMs: number): Promise<{ status: number; ms: number; text: string }> {
    const t0 = Date.now()
    try {
      const res = await this.send('POST', path, { headers: { Accept: 'application/json', ...this.bearer(credential), 'Content-Type': contentType }, body, signal: AbortSignal.timeout(timeoutMs) })
      return { status: res.status, ms: Date.now() - t0, text: await res.text() }
    } catch (e) {
      return { status: 0, ms: Date.now() - t0, text: describe(e) }
    }
  }

  /**
   * B28.280 — an event posted to one of Lens's Stripe webhooks as Stripe posts it: no credential, the body as it is, under
   * `signature` as its Stripe-Signature header ('' sends none). Status 0, and why, when Lens hung up before it answered.
   */
  async webhook(path: string, body: string, signature: string, header = 'Stripe-Signature'): Promise<{ status: number; text: string }> {
    try {
      const res = await this.send('POST', path, { headers: { 'Content-Type': 'application/json', ...(signature === '' ? {} : { [header]: signature }) }, body })
      return { status: res.status, text: (await res.text()).slice(0, 300) }
    } catch (e) {
      return { status: 0, text: describe(e) }
    }
  }

  /**
   * B34.6 — the first event a server-sent stream sends, on `credential`, within `ms`; the stream is closed after it. Status
   * 0 when not even its headers came in time, and no event when they did and nothing followed; an answer that is no
   * stream is its body.
   */
  async firstEvent(credential: string, path: string, ms: number): Promise<{ status: number; event: string }> {
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), ms)
    let status = 0
    try {
      const res = await this.send('GET', path, { headers: { Accept: 'text/event-stream', ...(credential === '' ? {} : this.bearer(credential)) }, signal: stop.signal })
      status = res.status
      if (res.status !== 200 || res.body === null) return { status: res.status, event: (await res.text()).slice(0, 300) }
      const reader = res.body.getReader()
      let text = ''
      while (!text.includes('\n\n')) {
        const chunk = await reader.read()
        if (chunk.done) break
        text += new TextDecoder().decode(chunk.value)
      }
      return { status: res.status, event: text.split('\n\n')[0] }
    } catch (e) {
      return { status, event: status === 0 ? describe(e) : '' }
    } finally {
      clearTimeout(timer)
      stop.abort()
    }
  }

  /** B25.8 — takes LXC back from an agent into its workspace, as the workspace's owner. */
  async withdrawAgent(user: SyntheticUser, agentID: string, amountULXC: number): Promise<void> {
    await this.call('POST', `/v1/workspaces/${user.workspaceID}/agents/${agentID}/withdraw`, this.bearer(user.token), { amount_ulxc: amountULXC })
  }

  // ─── B25.8: a test user's slow money brought due now (Lens B25.7), with the synthetic key ───

  /** A test loan the workspace lends or borrows: its next instalment due now, for the minute tick to take or miss. */
  async bringLoanDue(user: SyntheticUser, loanID: string): Promise<Answered<Loan>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/loans/${loanID}/due`)
  }

  /** The test buyer's metered, unpaid marketplace uses paid on one bill, their sellers' earnings past the holdback. */
  async payTestBill(user: SyntheticUser): Promise<Answered<PaidTestBill>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/marketplace/bill/pay`)
  }

  /**
   * B32.66 — the weekly payout run for one test seller now, as on Lens's payout weekday, its tax-details reminders brought
   * due first, so a seller without them is withheld (talyvor-lens B32.99): 404 until Lens has it.
   */
  async syntheticPayoutRun(user: SyntheticUser): Promise<Answered<SyntheticPayoutRun>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/marketplace/payouts/run`)
  }

  /**
   * B32.89 — one card recorded on two test workspaces, as though both had paid with it, so Lens links them as one owner
   * (talyvor-lens B32.102): 404 until Lens has it.
   */
  async linkCard(user: SyntheticUser, to: SyntheticUser): Promise<Answered<{ workspace_id: string; linked_to: string }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/card-link`, { workspace_id: to.workspaceID })
  }

  /** That paid bill refunded, as Stripe's charge.refunded refunds it. */
  async refundTestBill(user: SyntheticUser, invoiceID: string): Promise<Answered<{ uses_refunded: number }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/marketplace/bill/${invoiceID}/refund`)
  }

  /** A purchase on the test agent's card, decided as Stripe Issuing's authorisation request is. */
  async cardPurchase(user: SyntheticUser, agentID: string, p: { amount_minor: number; currency: string; merchant: string }): Promise<Answered<CardPurchase>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/agents/${agentID}/card/authorizations`, p)
  }

  /** B53.14 — a charge at a merchant on one of the workspace's single-use money cards, made as the issuer makes it (Lens B53.18). */
  async chargeTestCard(user: SyntheticUser, cardID: string, c: { merchant: string; amount_minor: number }): Promise<Answered<{ authorization_id: string; approved: boolean; reason: string; mcc: string; country: string }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/money/cards/${cardID}/charge`, c)
  }

  /** B45.43 — a signed test plan's standing order's next tick due now, for the minute tick to run it once (Lens B45.42). */
  async bringScheduleDue(user: SyntheticUser, scheduleID: string): Promise<Answered<{ id: string; next_run_at: string }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/money/schedules/${scheduleID}/due`)
  }

  /** B52.32 — Scan's writer run on its recorded data for `series` on a test workspace, `plant` a line added before the code rules (Lens B52.40). */
  async rehearseScanReport(user: SyntheticUser, series: string, plant = ''): Promise<Answered<{ report: ScanRehearsal }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/scan/reports`, { series, plant })
  }

  /** The test reviewer approves (publishes) a rehearsed report: 409 unless it is waiting for review. */
  async approveScanRehearsal(user: SyntheticUser, id: number): Promise<Answered<{ report: ScanRehearsal }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/scan/reports/${id}/approve`, { note: 'e2e: checked against the recorded data' })
  }

  /** The planted outcome of a published rehearsed report, recorded at its outlook date and scored. */
  async plantScanOutcome(user: SyntheticUser, id: number, value: number): Promise<Answered<{ scored: number }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/scan/reports/${id}/outcome`, { value })
  }

  /** The test workspace's own track record: its published rehearsed reports only. */
  async scanRehearsalTrackRecord(user: SyntheticUser): Promise<Answered<ScanTrackRecord>> {
    return this.synthetic('GET', `/v1/synthetic/workspaces/${user.workspaceID}/scan/track-record`)
  }

  /** B53.12 — plays the card partner's delivery event on a test workspace's physical card (Lens B53.19). */
  async deliverTestCard(user: SyntheticUser, cardID: string, status: 'shipped' | 'delivered'): Promise<Answered<{ id: string; delivery: { status: string } }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/money/physical-cards/${cardID}/delivery`, { status })
  }
  /**
   * B17.558 — a test workspace's approved payment out re-pointed at another of its payees, what the owner was shown kept, so the
   * same payment to `payeeID` finds the approval (talyvor-lens B62.12): 404 until Lens has it.
   */
  async repointApproval(user: SyntheticUser, approvalID: string, payeeID: string): Promise<Answered<{ approval_id: string; payee_id: string }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/agents/approvals/${encodeURIComponent(approvalID)}/payee`, { payee_id: payeeID })
  }
  /**
   * B17.593 — a test workspace's approved, unused approval brought to the end of its life now, as 24 hours unused would
   * (talyvor-lens B62.13): 404 until Lens has it.
   */
  async expireApproval(user: SyntheticUser, approvalID: string): Promise<Answered<{ approval_id: string; expires_at: string }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/agents/approvals/${encodeURIComponent(approvalID)}/expire`, {})
  }


  /** B34.8 — a test workspace put on `plan` with the synthetic key, as Lens B35.1 lets the testers do. */
  async setTestPlan(user: SyntheticUser, plan: Plan): Promise<Answered<{ plan: { plan: string } }>> {
    return this.synthetic('POST', `/v1/synthetic/workspaces/${user.workspaceID}/plan`, { plan })
  }

  /**
   * B17.585 — a person the owner gave `role` signs in to the test user's account on the synthetic key (talyvor-lens B17.584):
   * Lens's status and body, never thrown. A real workspace, or an email with no role, is 404; another role 403.
   */
  async syntheticRoleSession(user: SyntheticUser, email: string, role: string): Promise<{ status: number; text: string }> {
    return this.as('', 'POST', `/v1/synthetic/workspaces/${user.workspaceID}/role-session`, { email, role, ttl_hours: 1 }, { [SYNTHETIC_KEY_HEADER]: this.key })
  }

  /** B69.49 — `identity` accepts invite `token` to a test workspace on the synthetic key and gets its member's token (talyvor-lens B54.50). */
  async syntheticMemberSession(user: SyntheticUser, identity: string, token: string): Promise<{ status: number; text: string }> {
    return this.as('', 'POST', `/v1/synthetic/workspaces/${user.workspaceID}/member-session`, { identity, token, ttl_hours: 1 }, { [SYNTHETIC_KEY_HEADER]: this.key })
  }

  private async synthetic<T>(method: string, path: string, body?: unknown): Promise<Answered<T>> {
    const res = await this.send(method, path, {
      headers: { [SYNTHETIC_KEY_HEADER]: this.key, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: (raw === '' ? null : JSON.parse(raw)) as T } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /** The workspace's own listings, whatever their review. */
  async ownListings(user: SyntheticUser): Promise<Listing[]> {
    const body = (await this.call('GET', `/v1/workspaces/${user.workspaceID}/marketplace/listings`, this.bearer(user.token))) as { listings?: Listing[] | null } | null
    return body?.listings ?? []
  }

  /** The public catalog, as this user browses it. */
  async catalogListings(user: SyntheticUser): Promise<Listing[]> {
    const body = (await this.call('GET', '/v1/marketplace/listings', this.bearer(user.token))) as { listings?: Listing[] | null } | null
    return body?.listings ?? []
  }

  /** One listing as this user sees it; a refusal when they may not. */
  async listing(user: SyntheticUser, id: string): Promise<Answered<Listing>> {
    return this.answer('GET', `/v1/marketplace/listings/${id}`, user.token)
  }

  async payouts(user: SyntheticUser): Promise<Payouts> {
    return (await this.call('GET', `/v1/workspaces/${user.workspaceID}/marketplace/payouts`, this.bearer(user.token))) as Payouts
  }

  get canModerate(): boolean {
    return this.moderatorKey !== ''
  }

  /** The moderators' queue: every held or reported listing. */
  async reviewQueue(): Promise<QueueItem[]> {
    const body = (await this.call('GET', '/v1/admin/marketplace/review', this.moderator())) as { listings?: QueueItem[] | null } | null
    return body?.listings ?? []
  }

  /** A moderator approves a held listing, or takes one down for `reason`. */
  async moderate(listingID: string, action: 'approve' | 'takedown', reason = ''): Promise<Answered<unknown>> {
    const res = await this.send('POST', `/v1/admin/marketplace/listings/${listingID}/${action}`, {
      headers: { ...this.moderator(), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(action === 'takedown' ? { reason } : {}),
    })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: raw === '' ? null : JSON.parse(raw) } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /** B32.90 — the operator features a public collection, or no longer (Lens B32.50): featured ones are listed first. */
  async featureCollection(collectionID: string, featured: boolean): Promise<Answered<unknown>> {
    const res = await this.send('POST', `/v1/admin/marketplace/collections/${collectionID}/feature`, {
      headers: { ...this.moderator(), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ featured }),
    })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: raw === '' ? null : JSON.parse(raw) } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /** B32.91 — the operator's room queue (Lens B32.52): every room with an open report, and how many workspaces' reports hide one. */
  async roomReportQueue(): Promise<Answered<{ rooms: unknown[] | null; hide_at: number; setting: string }>> {
    return this.asModerator('GET', '/v1/admin/rooms/reports')
  }

  /** B32.91 — the operator keeps, locks, unlocks or closes a room; Lens answers the room and the operator_audit row it wrote. */
  async moderateRoom(roomID: string, action: 'keep' | 'lock' | 'unlock' | 'close', reason = ''): Promise<Answered<RoomModerated>> {
    return this.asModerator('POST', `/v1/admin/rooms/${encodeURIComponent(roomID)}/moderate`, { action, reason })
  }

  /** B32.91 — the operator audit log for one target, newest first, as the moderator key reads it (Lens may refuse it the read). */
  async operatorAudit(target: string): Promise<Answered<{ entries: OperatorAuditEntry[] | null }>> {
    return this.asModerator('GET', `/v1/admin/operator-audit?target=${encodeURIComponent(target)}`)
  }

  private async asModerator<T>(method: string, path: string, body?: unknown): Promise<Answered<T>> {
    const res = await this.send(method, path, {
      headers: { ...this.moderator(), Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: (raw === '' ? null : JSON.parse(raw)) as T } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  get canAdmin(): boolean {
    return this.adminKey !== ''
  }

  /** One request on the global admin key, as `as` answers it; only where `canAdmin`. */
  asAdmin(method: string, path: string, body?: unknown): Promise<{ status: number; headers: Headers; text: string }> {
    return this.as(this.adminKey, method, path, body)
  }

  /**
   * B32.98 — the year's platform-reporting export (Lens B32.44, POST /v1/admin/platform-reports) on the global admin key, as
   * JSON: the file's bytes as they came, and the id, sha256 and record count Lens sent with it.
   */
  async platformReport(year: number, funding: string, actor: string): Promise<Answered<{ file: Buffer; id: string; sha256: string; rows: string }>> {
    const res = await this.send('POST', '/v1/admin/platform-reports', {
      headers: { Authorization: `Bearer ${this.adminKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ year, funding, format: 'json', actor }),
    })
    const file = Buffer.from(await res.arrayBuffer())
    if (!res.ok) return { ok: false, status: res.status, error: refusalOf(file.toString('utf8')) }
    const h = (name: string): string => res.headers.get(name) ?? ''
    return { ok: true, status: res.status, value: { file, id: h('X-Platform-Report-Id'), sha256: h('X-Platform-Report-Sha256'), rows: h('X-Platform-Report-Rows') } }
  }

  /** B32.98 — the export files Lens recorded for `year` (GET /v1/admin/platform-reports?year=), newest first, on the global admin key. */
  async platformReportRuns(year: number): Promise<Answered<{ runs: PlatformReportRun[] | null }>> {
    const res = await this.send('GET', `/v1/admin/platform-reports?year=${year}`, { headers: { Authorization: `Bearer ${this.adminKey}`, Accept: 'application/json' } })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: JSON.parse(raw) as { runs: PlatformReportRun[] | null } } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /** A moderator key must name the person it acts for; every use is recorded under that name. */
  private moderator(): Record<string, string> {
    return { Authorization: `Bearer ${this.moderatorKey}`, 'X-Talyvor-Operator': 'e2e-testers' }
  }

  /** A write a scenario reads the refusal of: Lens's answer, or its status and sentence. */
  private async answer<T>(method: string, path: string, token: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answered<T>> {
    const res = await this.send(method, path, {
      headers: { ...this.bearer(token), Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const raw = await res.text()
    return res.ok ? { ok: true, status: res.status, value: (raw === '' ? null : JSON.parse(raw)) as T } : { ok: false, status: res.status, error: refusalOf(raw) }
  }

  /**
   * B17.34 — `answer` for a write Lens takes an Idempotency-Key on: sent again with the same key, a second
   * apart, while Lens answers 502, 503 or 504 or not at all — for up to `restartMs`.
   */
  private async answerThroughRestart<T>(method: string, path: string, token: string, body: unknown, restartMs: number): Promise<Answered<T>> {
    const headers = { ...this.bearer(token), 'Idempotency-Key': randomUUID(), Accept: 'application/json', 'Content-Type': 'application/json' }
    const deadline = Date.now() + restartMs
    for (;;) {
      const res = await this.send(method, path, { headers, body: JSON.stringify(body) }).catch((e: unknown) => e)
      const restarting = !(res instanceof Response) || [502, 503, 504].includes(res.status)
      if (!restarting || Date.now() >= deadline) {
        if (!(res instanceof Response)) throw res
        const raw = await res.text()
        return res.ok ? { ok: true, status: res.status, value: (raw === '' ? null : JSON.parse(raw)) as T } : { ok: false, status: res.status, error: refusalOf(raw) }
      }
      if (res instanceof Response) await res.body?.cancel()
      await new Promise((r) => setTimeout(r, 1_000))
    }
  }

  private sessionKey(user: SyntheticUser): Promise<string> {
    let key = this.sessionKeys.get(user.workspaceID)
    if (key === undefined) {
      key = this.call('POST', '/v1/auth/session-keys', this.bearer(user.token), {}).then((b) => {
        const k = (b as { key?: string }).key
        if (k === undefined || k === '') throw new Error('Lens minted no session key')
        return k
      })
      this.sessionKeys.set(user.workspaceID, key)
    }
    return key
  }

  private bearer(token: string): Record<string, string> {
    return { Authorization: `Bearer ${token}` }
  }

  private async call(method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<unknown> {
    const res = await this.send(method, path, {
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return this.parse(method, path, res)
  }

  private async parse(method: string, path: string, res: Response): Promise<unknown> {
    const raw = await res.text()
    if (!res.ok) throw new Error(`${method} ${path}: Lens answered ${res.status}: ${raw.slice(0, 200)}`)
    return raw === '' ? null : JSON.parse(raw)
  }

  /** A GET asked again, a second apart, while Lens answers 502, 503 or 504 or not at all — for up to `restartMs`. */
  private async callThroughRestart(path: string, headers: Record<string, string>, restartMs: number): Promise<unknown> {
    const deadline = Date.now() + restartMs
    for (;;) {
      const res = await this.send('GET', path, { headers: { Accept: 'application/json', ...headers } }).catch((e: unknown) => e)
      const restarting = !(res instanceof Response) || [502, 503, 504].includes(res.status)
      if (!restarting || Date.now() >= deadline) {
        if (!(res instanceof Response)) throw res
        return this.parse('GET', path, res)
      }
      if (res instanceof Response) await res.body?.cancel()
      await new Promise((r) => setTimeout(r, 1_000))
    }
  }
}
