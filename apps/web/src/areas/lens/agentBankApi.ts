import { useQuery } from '@tanstack/react-query'
import { ApiError, getJSON, readable } from '../../lib/api'
import { approvalInSentence, unlessHeld } from '../../lib/held'
import { isSessionExpired } from '../../lib/productState'
import { currencyText } from './money'

// agentBankApi.ts — B19.4: the Agent Bank screen's reads and writes, through the BFF's /api/agents
// routes (apps/bff/agent_bank.go) to Lens's agent accounts (B19.1), rules and approvals (B19.2) and
// payments between one company's agents (B19.3). Every amount is an integer count of µLXC.
//
// A refusal carries Lens's own sentence — which rule, what the agent holds, which approval to
// approve — and the screen shows it, because that sentence is the answer to "why not?".

/** Lens economy.Agent. */
export interface Agent {
  id: string
  name: string
  balance_ulxc: number
  spent_ulxc: number
  keys: string[]
  created_at: string
  /** B19.6 — set while the agent is paused on its own: every movement is refused until it is resumed. */
  paused_at?: string
  paused_reason?: string
  /**
   * B19.11 — the person who owns the agent; "" when it has none, and Lens then refuses to give it a
   * balance until someone claims it. Absent only from a Lens older than B19.11, which refuses nothing.
   */
  owner_user_id?: string
  /** B19.11 — its owner's workspace is verified: a completed card purchase, or Talyvor's vouch. */
  verified?: boolean
  /** B22.3 — its address besides its id, once its owner picks one. */
  handle?: string
  /** B28.21 — what the agent is for, in its owner's words. */
  description?: string
  /** B28.21 — set once it is archived: swept to zero, its keys revoked, refused every movement of its own. */
  archived_at?: string
  /** B32.32 — "room" for a room's wallet, which Lens keeps as an agent account named "Room: <title>"; else "agent". */
  kind?: string
  /** B57.10 — its face's colour, which B57.124's helper follows; absent from a Lens older than B57.10. */
  colour?: string
  /** B57.10 — its face's shape: circle, squircle, hexagon or flower; absent from a Lens older than B57.10. */
  face?: string
  /** B61.35 — the picture it wears (B61.102: one of the gallery's 27), which its colour follows; absent from an older Lens. */
  picture?: string
  /** B48.1 — fiat, crypto or both: the wallets it owns, and the currency its fiat wallet is in (B61.87: its rules' currency). */
  wallet_kind?: 'fiat' | 'crypto' | 'both'
  fiat_currency?: string
  /** B28.35 — its end date, if its owner gave it one: from then on it is refused every movement of its own (Lens B28.311). */
  ends_at?: string | null
  /** B28.35 — set once its end date passed: paused, and its whole balance back to the workspace in one withdraw. */
  ended_at?: string | null
  /** B28.35 — what could not move back at its end date, for its owner to move. */
  end_left?: AgentEndLeft[] | null
  /** B28.75 — made by Sandbox agent (Lens B28.345): it holds Sandbox money only, and its card says so. */
  sandbox?: boolean
}

/** Lens economy.AgentEndLeft (B28.311): one balance an ended agent still holds because the sweep could not move it. */
export interface AgentEndLeft {
  /** account or crypto_wallet */
  what: string
  account_id?: string
  currency?: string
  funding?: string
  amount_minor?: number
  network?: string
  why: string
}

/** Lens economy.AgentArchive (B28.21): what archiving an agent did. */
export interface AgentArchive {
  agent_id: string
  /** its whole balance, moved back to the workspace in one withdraw entry */
  swept_ulxc: number
  revoked_keys: string[]
  archived_at: string
}

/**
 * B28.30 — a request to judge without making it (Lens economy.SimulatedRequest, B28.306). With a payee it is a
 * payment to that payee; without one a question to the model through the provider.
 */
export interface SimulatedRequest {
  /** 0 with amount_minor: a payment from one of the agent's accounts is asked in its own currency (B61.87). */
  amount_ulxc: number
  /** B61.87 — a payment in currency's minor units (Lens B61.12). */
  amount_minor?: number
  currency?: string
  model?: string
  provider?: string
  payee?: { kind: 'agent' | 'listing' | 'company' | 'merchant'; id: string }
  /** B41.4 — judge the payment as though this allowance for its payee were saved; it is not. */
  always_allow?: PayeeAllowance
}

/** B41.4 — Lens economy.PayeeAllowance: up to this much to one payee a day or a month, without approval. */
export interface PayeeAllowance {
  amount_ulxc: number
  per: 'day' | 'month'
}

/** Lens economy.RuleSimulation (B28.306): what the agent's rules would say to it. Nothing was spent or posted. */
export interface RuleSimulation {
  verdict: 'allowed' | 'refused' | 'approval_required'
  /** why, when it is not allowed: the rule's own sentence */
  reason: string
  amount_ulxc: number
  at: string
  /** what the agent holds now; the rules do not judge it, but a request beyond it is still refused */
  balance_ulxc: number
}

/** Lens economy.AgentRulesVersion (B28.307): the agent's rules as one change left them, who changed them and how. */
export interface AgentRulesVersion {
  version: number
  rules: AgentRules
  /** the credential that changed them: "operator", or its method, user and key ("jwt:user:…"); empty when unknown */
  changed_by: string
  /** set | template <id> | rollback to <n> | before history (rules set before versions were kept) */
  change: string
  created_at: string
}

/** Lens economy.AgentRuleBoost (B28.308): one of the agent's limits raised until a time, after which it is the rules' again. */
export interface AgentRuleBoost {
  /** the limit, as AgentRules names it: daily_limit_ulxc, requests_per_minute, … */
  rule: string
  /** the limit as the rules set it when the boost was set; once the rules change it, the boost no longer applies */
  raised_from: number
  /** what it is raised to: µLXC, or requests a minute */
  value: number
  until: string
  /** the credential that set it, as a rules version names it; empty when unknown */
  created_by: string
  created_at: string
}

/** B55.14 — one change to an agent's rules, as Lens judges it (economy.RulesProposal, B55.13). */
export type RulesChange =
  | { rules: AgentRulesSave }
  | { rollback_to: number }
  | { template: string }
  | { boost: { rule: string; value: number; until: string } }

/** B28.44 — Lens economy.FiledRules (B28.319): a rules proposal waiting for a person. An agent's own request names the
 * daily limit it asks for, in its rules' currency's minor units, and why. */
export interface LimitRequest {
  id: string
  status: 'pending'
  agent_id: string
  /** agent: the agent asked through MCP; owner: the owner's connected assistant filed a raise (B52.42) */
  filed_by: string
  daily_limit_minor?: number
  currency?: string
  reason?: string
  created_at: string
}

/** Lens economy.RulesJudgement (B55.13): whether a change loosens the rules, each rule it changes in words, and the challenge a looser one is signed over. */
export interface RulesJudgement {
  looser: boolean
  changes: string[] | null
  challenge?: string
  allow_credentials: string[] | null
}

/** Lens economy.AgentBook: workspace = allocated + unallocated; spent is what the agents spent. */
export interface AgentBook {
  workspace_balance_ulxc: number
  allocated_ulxc: number
  unallocated_ulxc: number
  spent_ulxc: number
  agents: Agent[]
  /** B19.7 — set while every agent in the workspace is paused. */
  all_paused_at?: string
  all_paused_reason?: string
}

/** Lens economy.AgentSchedule (B19.8): pays another agent, or a marketplace listing (B19.17), every period. */
export interface AgentSchedule {
  id: string
  from_agent_id: string
  to_agent_id: string
  to_listing_id?: string
  /** B30.18 — a standing order: to a saved outside payee, amount_minor of currency a tick, until end_at. */
  to_payee_id?: string
  amount_minor?: number
  currency?: string
  end_at?: string
  /** to a listing: the most a tick pays, 0 for its price at the time */
  amount_ulxc: number
  memo?: string
  every: 'hour' | 'day' | 'week' | 'month'
  next_run_at: string
  active: boolean
  /** B28.77 — paused by the owner (Lens B28.347): no tick runs and nothing is paid until it is resumed. */
  paused?: boolean
  /** B48.57 — a standing order out of the agent's crypto wallet (Lens B48.13): amount_minor USDC to to_crypto as the
   *  owner typed it, which resolved to crypto_address when they signed it, on network. */
  to_crypto?: string
  crypto_address?: string
  network?: string
  created_at: string
}

/** Lens economy.AgentScheduleRun: one tick, paid or refused (and why). */
export interface AgentScheduleRun {
  tick_at: string
  outcome: 'paid' | 'refused' | 'skipped'
  entry_id?: string
  use_id?: string
  /** B30.18 — a standing order's tick: the payment out it made. */
  payment_id?: string
  detail?: string
  created_at: string
}

/** Lens economy.AgentTopUp: below below_ulxc, the workspace tops the agent back up to to_ulxc. */
export interface AgentTopUp {
  agent_id: string
  below_ulxc: number
  to_ulxc: number
}

/** Lens economy.AgentSpendAlert (B19.6). */
export interface AgentSpendAlert {
  id: string
  agent_id: string
  last_hour_ulxc: number
  usual_per_hour_ulxc: number
  /** the alert paused the agent */
  paused: boolean
  created_at: string
}

/** B41.20 — Lens economy.SpendSubscription (B41.120): a card payment or payment out that recurs, to one merchant for one amount. */
export interface SpendSubscription {
  /** absent: the owner's own wallet */
  agent_id?: string
  merchant: string
  category: string
  amount_minor: number
  currency: string
  interval: 'weekly' | 'monthly'
  charges: number
  last_at: string
  next_at: string
  /** three days before next_at */
  remind_on: string
  monthly_minor: number
  yearly_minor: number
}

/** B41.39 — Lens economy.SpendBudget (B41.139): a weekly or monthly budget and how far this period has gone, from postings. */
export interface SpendBudget {
  id: string
  /** "": the owner's own wallet; "all": every wallet together; else an agent's */
  agent_id: string
  /** "": all spending */
  category: string
  period: 'week' | 'month'
  amount_minor: number
  currency: string
  timezone: string
  period_start: string
  period_end: string
  spent_minor: number
  /** below zero once it is over */
  left_minor: number
  percent: number
}

export type SpendBudgetRequest = Pick<SpendBudget, 'agent_id' | 'category' | 'period' | 'amount_minor' | 'currency' | 'timezone'>

/** B53.8 — Lens economy.SpendPayment (B53.3): one payment and the category it reads in, worked out on each read. */
export interface SpendPayment {
  entry_id: string
  kind: string
  merchant: string
  /** "": the owner's own wallet */
  agent_id?: string
  amount_minor: number
  currency: string
  category: string
  /** correction, card, merchant, payee or none */
  category_source: string
  created_at: string
}

/** B53.8 — Lens economy.Spending: the payments in [from, to), newest first, and each wallet's totals per currency. */
export interface Spending {
  from: string
  to: string
  categories: string[] | null
  payments: SpendPayment[] | null
  totals: { agent_id?: string; currency: string; total_minor: number; by_category: Record<string, number> | null }[] | null
}

/** B53.8 — Lens economy.SpendFinding (B53.5): one payment a rule found unusual, with the numbers it compared. */
export interface SpendFinding {
  rule: string
  entry_id?: string
  agent_id?: string
  merchant?: string
  category?: string
  country?: string
  amount_minor?: number
  currency?: string
  at: string
}

export interface CoachHelp {
  name: string
  url: string
  for: string
}

/** B53.8 — Lens economy.CoachLine (B53.6): one sentence and the fact it words. */
export interface CoachLine {
  fact: { kind: string; merchant?: string; category?: string; amount?: string }
  sentence: string
  source: 'model' | 'template'
  help?: CoachHelp[]
  offer?: { kind: string; text: string }
}

/** B53.8 — Lens economy.SpendNoticeSettings and SpendNotice (B53.7). */
export interface NoticeSettings {
  timezone: string
  quiet_from: string
  quiet_until: string
  off: string[] | null
}

export interface SpendNotice {
  id: string
  kind: string
  title: string
  body: string
  status: 'waiting' | 'sent' | 'dropped'
  held?: string
  created_at: string
}

/** B53.16 — Lens economy.SpendIncome (B53.15): about amount_minor of currency on day payday of each month. */
export interface SpendIncome {
  payday: number
  amount_minor: number
  currency: string
  payer?: string
  /** false: Lens's proposal from three months of money in, for the owner to confirm */
  confirmed: boolean
}

/** B53.16 — Lens economy.PlanPayment: one upcoming payment and whether the money now covers it. */
export interface PlanPayment {
  source: 'bill' | 'subscription' | 'standing_order'
  /** the bill's, the subscription's merchant, the standing order's */
  id: string
  payee: string
  agent_id?: string
  amount_minor: number
  currency: string
  /** YYYY-MM-DD in the owner's time zone */
  due: string
  covered: boolean
}

/** B53.16 — Lens economy.PlanFinding: one way the month is off plan, with its numbers and the Coach's sentence. */
export interface PlanFinding {
  kind: 'plan_uncovered' | 'plan_pace_short' | 'plan_bill_larger' | 'plan_income_late'
  urgent: boolean
  payment?: PlanPayment
  short_minor?: number
  pace_per_day_minor?: number
  keep_to_per_day_minor?: number
  usual_minor?: number
  expected_on?: string
  sentence: string
}

/** B53.16 — Lens economy.SpendPlan (B53.15): the owner's month plan, from today to the day before the next income. */
export interface SpendPlan {
  currency: string
  timezone: string
  today: string
  until: string
  next_income?: string
  days: number
  income: SpendIncome | null
  proposed_income?: SpendIncome
  money_now_minor: number
  upcoming_minor: number
  budgets_left_minor: number
  available_minor: number
  safe_per_day_minor: number
  pace_per_day_minor: number
  payments: PlanPayment[]
  findings: PlanFinding[]
}

/** B53.12 — where a physical card is posted; Lens checks it (B53.19). */
export interface CardAddress {
  line1: string
  line2: string
  city: string
  postcode: string
  country: string
}

/** B53.12 — Lens money.PhysicalCard (B53.19): the owner's physical card at the card partner. Never its number. */
export interface PhysicalCard {
  id: string
  last4: string
  state: 'inactive' | 'active' | 'frozen' | 'closed'
  design: string
  name_on_card: string
  address: CardAddress
  delivery: { status: 'ordered' | 'shipped' | 'delivered'; updated_at: string }
  /** the partner's own screen for setting or viewing the PIN; "" when it gives none */
  pin_url: string
  replaces: string
  replaced_by: string
  created_at: string
}

/** B52.28 — Lens scan.Finding (B52.24): a series' latest point against its normal, and the outlook range. */
export interface ScanFinding {
  at: string
  value: number
  unit: string
  normal_low: number
  normal_high: number
  /** the anomaly, in standard deviations */
  z: number
  outlook_at: string
  outlook_low: number
  outlook_high: number
}

/** B52.28 — Lens scan.Alert (B52.27): one alert a watch sent, with what the agent's wallet paid for it. */
export interface ScanAlert {
  id: number
  series: string
  observed_at: string
  body: string
  finding: ScanFinding
  attribution: string[] | null
  charged_ulxc: number
  created_at: string
}

/** B52.28 — Lens scan.Watch (B52.27): what a Scan agent watches and its own idea of unusual. */
export interface ScanWatch {
  id: string
  agent_id: string
  series: string[]
  /** range: outside the five-year range; z: more than z standard deviations from the normal */
  rule: 'range' | 'z'
  z?: number
  active: boolean
  last_run_at?: string
  /** why the last run sent nothing: the agent was paused, or its wallet could not pay */
  last_refusal?: string
  created_at: string
  alerts: ScanAlert[] | null
}

/** B52.28 — Lens scan.TrackEntry (B52.26): a published report's range and, once known, its outcome. */
export interface ScanTrackEntry {
  report_id: number
  series: string
  title: string
  sources: string[] | null
  published_at: string
  observed_at: string
  value: number
  unit: string
  normal_low: number
  normal_high: number
  outlook_at: string
  outlook_low: number
  outlook_high: number
  outcome?: number
  outcome_at?: string
  /** absent until scored */
  hit?: boolean
}

/** B52.28 — Lens scan.PublishedFigure (B52.33): one number a report prints; value, unit and at come from its stored point. */
export interface ScanFigure {
  name: string
  text: string
  value?: number
  unit?: string
  at?: string
}

/** B52.28 — Lens scan.PublishedReport (B52.33): an approved Scan report as a reader sees it. */
export interface ScanReport {
  id: number
  series: string
  family: string
  published_at: string
  title: string
  what_changed: string
  why_it_matters: string
  confidence: string
  what_would_change: string
  figures: ScanFigure[] | null
  sources: string[] | null
  /** the "How this report was made" box */
  box: { made_by: string; data: string[] | null; method: string; backtest: string; conflicts: string; track_record: string }
}

export interface ScanTrackRecord {
  records: ScanTrackEntry[] | null
  hits: number
  misses: number
  waiting: number
}

/** B28.66 — one place the workspace's alerts are sent (Lens B28.338). */
export interface AlertChannel {
  id: string
  kind: 'push' | 'webhook' | 'slack'
  /** a webhook's url; a Slack hook's with all but its last four characters hidden; none for push */
  url?: string
  /** a webhook's signing secret, only in the answer that added it */
  secret?: string
  added_by?: string
  created_at: string
}

/** B28.74 — one https endpoint the workspace's wallet events are sent to, signed (Lens B28.344). */
export interface WalletWebhook {
  id: string
  url: string
  /** none: every event */
  events: string[] | null
  /** its signing secret, only in the answer that added or rotated it */
  secret?: string
  added_by?: string
  created_at: string
  rotated_at?: string
}

/** B68.89 — a site a business registered for Sign in with Talyvor (Lens economy.SignInSite, B68.58). */
export interface SignInSite {
  client_id: string
  name: string
  logo_url: string
  redirect_uris: string[] | null
  /** every address is on localhost or a test domain */
  test: boolean
  created_at: string
}

/** B28.74 — one wallet event queued, delivered or failed to one endpoint. */
export interface WalletWebhookEvent {
  id: string
  webhook_id: string
  type: string
  ref: string
  occurred_at: string
  status: 'queued' | 'delivered' | 'failed'
  attempts: number
  next_attempt_at?: string
  last_error?: string
  delivered_at?: string
  created_at: string
}

/** B28.66 — one alert sent, or to be sent, to one channel. */
export interface AlertDelivery {
  id: string
  channel_id: string
  channel_kind: AlertChannel['kind']
  alert_kind: string
  alert_id: string
  title: string
  body: string
  status: 'queued' | 'sent' | 'failed'
  attempts: number
  last_error?: string
  created_at: string
  sent_at?: string
}

/** B28.62 — spending reached 50, 80 or 100% of a budget, a card's cap or an agent's limit, once a period (Lens B28.335). */
/** B28.61 — Lens economy.BalanceThreshold (B28.334): the owner's low-balance alert for an agent's balance in a currency. */
export interface BalanceThreshold {
  id: string
  agent_id: string
  currency: string
  threshold_minor: number
  /** what the agent's open accounts in currency hold now */
  balance_minor: number
  /** false: the agent has no open account in currency, so nothing is checked */
  has_account: boolean
  below: boolean
}

/** B28.61 — Lens economy.LowBalanceAlert (B28.334): an hour an agent's balance was found below its threshold, one an hour. */
export interface LowBalanceAlert {
  id: string
  agent_id: string
  currency: string
  hour_start: string
  balance_minor: number
  threshold_minor: number
  created_at: string
}

/** B28.33 — Lens economy.MoneyAllowance (B28.309, built by B30.27): an agent's monthly allowance in a currency, paid from the
 *  company's account on day_of_month; with sweep_back, what the agent still holds is paid back first. */
export interface MoneyAllowance {
  id: string
  agent_id: string
  currency: string
  amount_minor: number
  /** 1 to 28 */
  day_of_month: number
  sweep_back: boolean
  funding: string
  next_run_at: string
  /** set once it is stopped; no month after it is paid */
  stopped_at?: string
  created_at: string
}

/** B28.33 — Lens economy.MoneyAllowanceRun: one month of an allowance, paid once however often Lens's tick runs. */
export interface MoneyAllowanceRun {
  allowance_id: string
  /** YYYY-MM */
  period: string
  swept_minor: number
  funded_minor: number
  status: 'funded' | 'refused'
  detail?: string
  created_at: string
}

export interface MoneyAllowanceRequest {
  agent_id: string
  currency: string
  amount_minor: number
  day_of_month: number
  sweep_back: boolean
}

/** B28.34 — Lens economy.MoneyTaskBudget (B28.310): an agent's budget for one task, paid from the company's account when it
 *  is given; at expires_at, or when the owner ends it first, what the agent did not spend goes back in one entry. */
export interface MoneyTaskBudget {
  id: string
  agent_id: string
  task: string
  currency: string
  amount_minor: number
  funding: string
  expires_at: string
  /** active until it ends; returned once what was left went back; refused when that return was refused (detail says why) */
  status: 'active' | 'returned' | 'refused'
  spent_minor: number
  returned_minor: number
  detail?: string
  ended_at?: string
  created_at: string
}

export interface MoneyTaskBudgetRequest {
  agent_id: string
  task: string
  currency: string
  amount_minor: number
  expires_at: string
  idempotency_key: string
}

export interface LimitAlert {
  id: string
  kind: 'budget' | 'card' | 'agent_limit'
  /** the budget's id, the card's or the agent's */
  subject: string
  agent_id?: string
  category?: string
  /** week or month for a budget; hourly, daily, weekly or monthly for an agent's limit */
  period?: string
  period_start: string
  percent: number
  spent_minor: number
  limit_minor: number
  /** LXC for an agent's limit, counted in µLXC */
  currency: string
  created_at: string
}

/**
 * Lens economy.SafeToSpend (B41.105): per currency, the balance less what is promised out of it this month — scheduled
 * payments, bills due and payments waiting for approval. LXC is in µLXC; GBP, EUR and USD in minor units.
 */
export interface SafeToSpendFigure {
  currency: string
  balance: number
  scheduled: number
  bills_due: number
  pending_approvals: number
  safe_to_spend: number
}

export interface SafeToSpend {
  company: SafeToSpendFigure[] | null
  agents: { agent_id: string; name: string; figures: SafeToSpendFigure[] | null }[] | null
}

/**
 * Lens economy.Briefing (B41.106): this morning's, decisions first — approvals waiting, what is blocked and why, bills due
 * this week, then yesterday's (UTC) payments and other spend. Each item's text is its one sentence, amount included.
 */
export interface BriefingItem {
  kind: 'approval' | 'blocked' | 'bill' | 'payment' | 'agent_spend'
  id?: string
  agent_id?: string
  name: string
  amount: number
  currency?: string
  reason?: string
  due_date?: string
  text: string
}

export interface Briefing {
  items: BriefingItem[] | null
  quiet: boolean
  line: string
}

/** Lens economy.SearchResults (B41.107): one search across the workspace, its groups in kind order, an empty kind left out. */
export type SearchKind = 'agent' | 'payee' | 'payment' | 'bill' | 'invoice' | 'rule' | 'listing'

export interface SearchResult {
  kind: SearchKind
  id: string
  title: string
  detail: string
  agent_id?: string
  amount_minor?: number
  currency?: string
  status?: string
  date?: string
}

export interface SearchResults {
  query: string
  groups: { kind: SearchKind; results: SearchResult[] }[] | null
}

/** Lens economy.SpendForecast (B19.6): this UTC month so far, run on to its end. */
export interface SpendForecast {
  at: string
  month_start: string
  month_end: string
  spent_ulxc: number
  forecast_ulxc: number
  agents:
    | {
        agent_id: string
        name: string
        spent_ulxc: number
        forecast_ulxc: number
        /** B28.94 — what the agent holds now. */
        balance_ulxc?: number
        /**
         * B28.94 — when its balance runs out at its pace so far this month, an RFC 3339 time written in the agent's own
         * time zone, so its date is the agent's date; null when it does not run out at that pace.
         */
        runs_out_at?: string | null
        /** B28.330 — runs_out_at's date in the agent's own time zone, YYYY-MM-DD; null when it does not run out. */
        runs_out_on?: string | null
        /** B28.330 — the agent's IANA time zone, "UTC" when none is set. */
        timezone?: string
      }[]
    | null
}

/** Lens economy.AgentRules. A zero limit and an empty list are "no rule". */
export interface AgentRules {
  max_per_request_ulxc: number
  /** B28.24 — spend in the clock hour; Lens always reads it, and a save without it keeps the cap. */
  hourly_limit_ulxc?: number
  daily_limit_ulxc: number
  /** B28.24 — spend in the week from Monday; Lens always reads it, and a save without it keeps the cap. */
  weekly_limit_ulxc?: number
  monthly_limit_ulxc: number
  /**
   * B28.25 — what the agent may spend on one model in a day, by the model's name; Lens reads it back
   * lower-cased and without a dated suffix. Saved, it replaces the caps whole; a save without it keeps them.
   */
  model_daily_limits_ulxc?: Record<string, number>
  /**
   * B28.26 — the requests the agent may make in any sixty seconds; the one past it is refused 429 and holds
   * nothing. Lens always reads it, zero is no cap, and a save without it keeps the cap.
   */
  requests_per_minute?: number
  approval_above_ulxc: number
  allowed_models: string[] | null
  allowed_providers: string[] | null
  /** B19.14 — the marketplace listings it may use; empty or null allows any. */
  allowed_listings?: string[] | null
  /**
   * B28.27 — who the agent may pay, and who it may not, by payee id: an agent, a listing, a company (its
   * workspace id) or a card merchant. Lens refuses a payment to a blocked payee and, once allowed_payees names
   * anyone, to a payee it does not name. Lens always reads them; a save without them keeps the lists.
   */
  allowed_payees?: string[] | null
  blocked_payees?: string[] | null
  /**
   * B28.28 — what the agent may pay one payee in a day, in µLXC, keyed by the payee's id as the lists above name it.
   * Lens refuses a payment that would take the day's total to that payee past its cap. A save without it keeps the caps.
   */
  payee_daily_limits_ulxc?: Record<string, number> | null
  /** B41.4 — payee_daily_limits_ulxc over the month (Lens B41.104). A save without it keeps the caps. */
  payee_monthly_limits_ulxc?: Record<string, number> | null
  /**
   * B41.4 — the owner's "always allow", by payee id: what the agent may pay that payee in a day or a month without
   * approval (Lens B41.104). Saved from an approval; a rules save without it keeps them.
   */
  payee_allowances?: Record<string, PayeeAllowance> | null
  active_from: string
  active_until: string
  timezone: string
  /**
   * B41.9 — quiet hours (Lens B41.109), "HH:MM" in timezone, exclusive at quiet_until and crossing midnight when it is
   * earlier: every payment the agent starts in them waits for the owner's approval, whatever its amount. Both "" is none;
   * a save without them keeps what Lens holds. Absent from a Lens older than B41.109.
   */
  quiet_from?: string
  quiet_until?: string
  /**
   * B41.10 — country and currency rules (Lens B41.110): by the payee's country (an ISO code, "EU" or "*" for any other)
   * and the currency its account is in (GBP, EUR, USD, USDC or "*"), allow, ask about or block a payment to a saved payee
   * outside Talyvor; the stricter wins. A save without them keeps what Lens holds; {} clears one.
   */
  payee_countries?: Record<string, 'allow' | 'ask' | 'block'>
  payee_currencies?: Record<string, 'allow' | 'ask' | 'block'>
  /** B19.6 — pause the agent on an unusual-spend alert. Carried back unchanged on a save. */
  pause_on_unusual_spend?: boolean
  /** B59.19 — "Can use Instant transfer" (Lens B59.15), off by default. A save without it keeps what Lens holds. */
  may_instant_transfer?: boolean
  /**
   * B61.64 — "Merchants and categories" (Lens B61.43): the merchant categories the agent may pay in by card (once it
   * names any, a card payment in another is refused) and those it may never pay in, each a merchantCategories.ts id or a
   * four-digit merchant category code. A save without them keeps what Lens holds.
   */
  allowed_merchant_categories?: string[] | null
  blocked_merchant_categories?: string[] | null
  /**
   * B61.87 — the currency the rules are held in, GBP, EUR, USD or USDC (Lens B61.12), and each amount limit in its minor
   * units. The µLXC limits above are what these are worth for the parked gateway; a save names these and not those.
   * Absent from a Lens older than B61.12.
   */
  currency?: string
  max_per_payment_minor?: number
  hourly_limit_minor?: number
  daily_limit_minor?: number
  weekly_limit_minor?: number
  monthly_limit_minor?: number
  approval_above_minor?: number
}

/** B61.87 — the rules as a save names them: the currency and its minor-unit limits, and no µLXC limit. */
export type AgentRulesSave = Omit<AgentRules, 'max_per_request_ulxc' | 'daily_limit_ulxc' | 'monthly_limit_ulxc' | 'approval_above_ulxc'> &
  Partial<Pick<AgentRules, 'max_per_request_ulxc' | 'daily_limit_ulxc' | 'monthly_limit_ulxc' | 'approval_above_ulxc'>>

/** Lens economy.Payee. `name` is empty when the payee no longer exists. */
export interface ApprovalPayee {
  /** `outside`: a saved payee outside Talyvor (B30.17). */
  kind: 'agent' | 'listing' | 'company' | 'merchant' | 'outside'
  id: string
  name: string
}

/** Lens economy.AgentApproval. `model` is empty for a payment to another agent. */
export interface AgentApproval {
  id: string
  agent_id: string
  amount_ulxc: number
  model: string
  /** Why the agent asked (B19.9), when it asked through its own tools. */
  reason?: string
  /** Who a payment goes to (Lens B23.5); none for a request to a model. */
  payee?: ApprovalPayee
  /** The payment's memo. */
  memo?: string
  /** expired: not used within its 24 hours (Lens agentApprovalColumns). */
  status: 'pending' | 'approved' | 'denied' | 'used' | 'expired'
  created_at: string
  decided_at?: string
  expires_at?: string
  /** The approver agent that approved it within its own limits (Lens B45.28); none when a person decided. */
  approved_by_agent_id?: string
  /** B52.42 — the connected assistant it was filed through (Lens B52.41): its OAuth client; none when no assistant asked. */
  connect_client_id?: string
  /** B57.15 — what pays it, with its balance now (Lens B57.11); null on one filed before Lens kept it. */
  paid_from?: ApprovalPaidFrom | null
  /** The approval amount it was above, and the month's budget left after it (null with no monthly limit) (Lens B57.11). */
  asks_above_ulxc?: number | null
  budget_left_after_ulxc?: number | null
  /** B62.3 — what the agent says the payment is for, in its own words (Lens B62.2); "" when it gave none. Never a fact. */
  task?: string
  /** B62.10 — the newest payment it stopped because it was not the one approved (Lens B62.9): which of payee, amount,
   *  currency and agent differed first, and when; null when none did, or once the payment approved was sent. */
  stopped?: { changed: 'payee' | 'amount' | 'currency' | 'agent'; at: string } | null
  /** B28.40 — over a Business account's second-approver line (Lens B28.315): it asks for that, and it waits after the
   *  first of its two approvals until a second person approves. */
  over_second_approver_line?: boolean
  waiting_for_second_approver?: boolean
  /** B41.9 — the agent started it in its quiet hours (Lens B41.109): it asks for that, and names no approval amount. */
  in_quiet_hours?: boolean
  /** B41.10 — it asks because the rules ask about its payee's country, or the currency it is paid in (Lens B41.110), and
   *  names no approval amount. */
  payee_country_asked?: boolean
  payee_currency_asked?: boolean
  /** B28.42 — who approved or declined it (Lens B28.317): "jwt:user:<id>", with ":role:<role>" for a member deciding by
   *  their role, or "agent:<id>"; and the note they kept with it. Neither reaches an agent's own key. */
  decided_by?: string
  decision_note?: string
  /** B69.32 — what a plan approval names (Lens B69.9): the plan, every item with its price, the total and their digest,
   *  as the owner signs it; null for every other approval. */
  plan?: PlanShown | null
  /** B48.26 — another Talyvor agent asks this one to pay its request (Lens B48.10): the request, what it asks in its own
   *  currency (USDC micro-units), and the trust Talyvor has in the agent asking. `reason` says who asks, how much, where. */
  payment_request_id?: string
  currency?: string
  amount_minor?: number
  trust?: string
}

/** B69.32 — Lens economy.PlanShownItem: one item a plan approval names, at the price signed for it (0: nothing to pay). */
export interface PlanShownItem {
  item_id: string
  service: string
  ref: string
  kind: string
  day?: string
  from?: string | null
  to?: string | null
  title: string
  amount_minor: number
  currency?: string
}

/** B69.32 — Lens economy.PlanShown: a plan approval as the owner is shown it and signs it. */
export interface PlanShown {
  plan_id: string
  title: string
  items: PlanShownItem[] | null
  currency: string
  total_minor: number
  digest: string
}

/** Lens economy.PaidFrom: the agent's LXC, one of its accounts, the monthly marketplace bill or its card. */
export interface ApprovalPaidFrom {
  kind: 'lxc' | 'account' | 'marketplace_bill' | 'card'
  account_id: string
  /** In words, as the sheet shows it: "Research’s US dollar account". */
  name: string
  currency: string
  /** The amount in that one's currency (µLXC for lxc). */
  amount_minor: number
  /** Its balance now, in the same units; none for the bill or a card. */
  balance_minor: number | null
}

/** Every kind of agent_postings row Lens writes on an agent's account. */
export type PostingKind =
  | 'fund'
  | 'withdraw'
  | 'topup'
  | 'credit_line'
  | 'spend'
  | 'hold'
  | 'settle'
  | 'release'
  | 'pay'
  | 'transfer'
  | 'escrow'
  | 'reversal'
  | 'card'
  | 'cash_out'
  | 'pot_in'
  | 'pot_out'
  | 'platform_fee'

/** Lens economy.AgentStatementLine. */
export interface StatementLine {
  entry_id: string
  kind: PostingKind
  amount_ulxc: number
  counterparty: string
  ref?: string
  balance_after_ulxc: number
  at: string
  /** B32.11 — a platform fee line's words with its rate, "Platform fee 3%". Absent on every other kind. */
  label?: string
  /** B28.93 — on a call's lines (spend, hold, settle, release, platform_fee): the model it asked. */
  model?: string
  /** B28.93 — on a call's lines: where the call came from, in Lens's words. Chat's Recent calls shows it as it is. */
  source?: string
  /** B57.24 — what the posting was for, in Lens's words: under a model's day, its fee line's "On those requests". */
  memo?: string
  /** B57.24 — on a statement read by day (Lens B57.13): the day a model's line covers in the statement's time zone,
   *  and how many questions it is. */
  day?: string
  requests?: number
}

/** Lens economy.AgentSummary (B57.12): one agent's page, every figure read in one transaction at `as_of`. */
export interface AgentSummary {
  as_of: string
  agent: Agent
  made_at: string
  /** Who made it; the page names them when it is the person signed in. */
  owner_user_id: string
  /** Set while every agent of the workspace is paused, this one with them. */
  all_paused_at?: string
  /** LXC first, then by currency. */
  safe_to_spend: SafeToSpendFigure[] | null
  month: {
    start: string
    end: string
    spent_ulxc: number
    forecast_ulxc: number
    runs_out_at: string | null
    runs_out_on: string | null
    /** 0 is no monthly limit */
    monthly_limit_ulxc: number
  }
  /** Its requests waiting for a person, newest first: what its safe to spend takes off. */
  approvals: AgentApproval[] | null
  /** Its statement's newest lines this month, by model and day. */
  statement: StatementLine[] | null
  statement_time_zone: string
  /** The rules version in force; null while its rules were never set. */
  rules: { version: number; saved_at: string } | null
  card: {
    status: 'none' | 'active' | 'frozen'
    currency?: string
    last4?: string
    last_declined: { merchant_name: string; amount_minor: number; currency: string; words: string; reason: string; at: string } | null
  }
  currency_accounts: CurrencyAccount[] | null
}

/** B68.9 — Lens economy.ThreadMoney: minor units in its currency ("LXC" in µLXC). */
export interface ThreadMoney {
  minor: number
  currency: string
}

/** B68.9 — Lens economy.ThreadBy: who decided; kind "" when it was not kept. */
export interface ThreadBy {
  kind: 'owner' | 'role' | 'agent' | ''
  user_id?: string
  role?: string
  agent_id?: string
}

/** B68.9 — Lens economy.ThreadMessage (B68.2): plain text by the owner or the agent. */
export interface ThreadMessage {
  id: string
  author: 'owner' | 'agent'
  author_id: string
  body: string
  created_at: string
  /** On an owner's message, the plain line saying why the agent wrote no reply (Lens B68.3). */
  stopped?: string
  /** B69.27 — the photos, PDFs and links sent with it (Lens B69.5). */
  attachments?: ThreadAttachment[] | null
}

/** B69.27 — Lens economy.ThreadAttachment (B69.5): a photo or PDF kept without its metadata, or a link kept as text. */
export interface ThreadAttachment {
  id: string
  kind: 'photo' | 'pdf' | 'link'
  /** The type Lens read from its bytes: image/jpeg, image/png, image/heic, image/webp, application/pdf or text/uri-list. */
  type: string
  bytes: number
  /** A link's text; never fetched. */
  url?: string
}

/** B69.27 — Lens partners.Money: an amount as a service quoted it, in minor units. */
export interface ServiceMoney {
  amount_minor: number
  currency: string
}

/** B69.27 — Lens economy.PlanItem (B69.3): an option of a plan, copied from Lens's record of the agent's search. */
export interface PlanItem {
  id: string
  service: string
  ref: string
  kind: string
  /** YYYY-MM-DD, the day it starts; absent when the service gave no date. */
  day?: string
  title: string
  where: string
  from?: string | null
  to?: string | null
  /** The full price, taxes and fees in; null when the service gave none ("Pay there"). */
  price: ServiceMoney | null
  /** Free to cancel until then; absent when it cannot be cancelled for a refund. */
  cancellable_until?: string | null
  /** The service holds this price until then. */
  holds_until?: string | null
  picture_url?: string
  /** The service's own name. */
  source: string
  test: boolean
  /** booked: its service booked it (Lens B69.8); it no longer changes. */
  state: 'option' | 'shortlisted' | 'chosen' | 'booked'
  added_at: string
}

/** B69.27 — Lens economy.PlanTotal: a plan's chosen items in one currency, and what each person would pay (rounded up). */
export interface PlanTotal {
  currency: string
  total_minor: number
  each_person_minor: number
  items: number
}

/** B69.27 — Lens economy.Plan (B69.3). */
export interface Plan {
  id: string
  agent_id: string
  title: string
  people: number
  status: 'draft' | 'shared' | 'booked' | 'cancelled'
  created_at: string
  updated_at: string
  days: string[] | null
  items: PlanItem[] | null
  totals: PlanTotal[] | null
}

/** B69.27 — Lens economy.ThreadPlanOption: an option the agent added to a plan. */
export interface ThreadPlanOption {
  plan_id: string
  plan_title: string
  item: PlanItem
}

/** B69.29 — Lens economy.PlanShare (B69.4): a plan's live link and what its page shows. The token is the whole link. */
export interface PlanShare {
  id: string
  plan_id: string
  token: string
  shows: PlanShareShows
  created_at: string
  updated_at: string
}

/** B69.33 — Lens economy.BookingTicket (B69.8): one ticket of a booked item, whose it is and its file. */
export interface BookingTicket {
  id: string
  /** The traveller's first name the ticket is in. */
  holder: string
  file_name: string
  content_type: string
  size: number
  created_at: string
}

/** B69.33 — Lens economy.PlanBooking (B69.8): a booked item of a plan with its booking code and its tickets, the
 *  owner's only. */
export interface PlanBooking {
  id: string
  item_id: string
  service: string
  service_name: string
  kind: string
  title: string
  price: ServiceMoney | null
  booking_code: string
  tickets: BookingTicket[] | null
  test: boolean
  booked_at: string
}

/** B69.33 — Lens economy.Traveller (B69.7): a traveller as the owner reads them, masked. */
export interface Traveller {
  id: string
  first_name: string
  /** "Passport on file, ends 42", or absent when none is kept. */
  passport?: string
  /** Each detail kept, as "On file". */
  fields: Record<string, string> | null
  created_at: string
}

/** B69.33 — a traveller as the owner enters them (Lens partners.TravellerDetails): sent once, kept sealed by Lens. */
export interface TravellerInput {
  given_names: string
  surname: string
  date_of_birth?: string
  nationality?: string
  passport_number?: string
  passport_expiry?: string
}

/** B69.50 — Lens's answer to a signed show (B69.48): the traveller's details, in the clear, once. */
export interface TravellerShown {
  traveller_id: string
  details: TravellerInput & { loyalty?: { programme: string; number: string }[] | null }
}

/** B69.33 — Lens economy.TravellerSend (B69.7): which service received whose details, for which plan, and when. */
export interface TravellerSend {
  traveller_id: string
  traveller: string
  service_id: string
  service: string
  plan_id: string
  plan: string
  sent_at: string
}

/** B69.29 — what the page outside Talyvor shows: prices and totals, and the sharer's name. */
export interface PlanShareShows {
  prices: boolean
  who: boolean
}

/** B69.27 — Lens economy.PlanComparison: two items of a plan side by side; cheaper is "a", "b" or "". */
export interface PlanComparison {
  plan_id: string
  a: PlanItem
  b: PlanItem
  cheaper: 'a' | 'b' | ''
  difference_minor: number | null
}

/** B69.28 — Lens economy.ServiceProvider (B69.1): one service on Lens's list, and whether this workspace asked to be told when it opens. */
export interface ServiceProvider {
  id: string
  name: string
  kind: 'stays' | 'flights' | 'events' | 'tables' | 'other' | string
  door: 'talyvor' | 'own_account' | 'business' | string
  /** What it offers, of search, book, change and cancel. */
  abilities: string[]
  mode: 'test' | 'live' | string
  /** live, or not_yet: no door for agents yet. */
  status: 'live' | 'not_yet' | string
  tell_me_when: boolean
}

/** B69.28 — Lens economy.ServiceGrant: the abilities an agent is given at a service, and the most for one booking. */
export interface ServiceGrant {
  abilities: string[]
  limit_minor: number
  currency: string
}

/** B69.28 — Lens economy.AgentService: a connection in force. */
export interface AgentService extends ServiceGrant {
  service: ServiceProvider
  connected_at: string
}

/** B69.28 — Lens economy.ServiceSuggestion: a service the agent showed its owner to connect, drawn from Lens's list. */
export interface ServiceSuggestion {
  id: string
  service: ServiceProvider
  /** In force when it is read; null: not connected. */
  connection: AgentService | null
  created_at: string
}

/** B68.9 — Lens economy.ThreadRequest: an approval the agent asked for, while it waits and once it is decided. */
export interface ThreadRequest {
  approval_id: string
  kind?: string
  amount: ThreadMoney
  payee?: ApprovalPayee
  model?: string
  rule: string
  asks_above: ThreadMoney | null
  left_this_month_after: ThreadMoney | null
  expires_at: string | null
  /** approved, declined or expired, on a decision. */
  outcome?: 'approved' | 'declined' | 'expired'
  decided_at?: string | null
  by?: ThreadBy | null
}

/** B68.9 — Lens economy.ThreadReceipt: a payment the agent made. */
export interface ThreadReceipt {
  id: string
  amount: ThreadMoney
  payee: ApprovalPayee
  rail: 'account' | 'card' | 'lxc' | 'marketplace_bill' | string
  approved: boolean
  approval_id?: string
  by?: ThreadBy | null
}

/** B69.45 — Lens economy.ThreadQuestion (B69.44): one question the agent asked; `chosen` is the answer's index, null until then. */
export interface ThreadQuestion {
  id: string
  label: string
  answers: string[]
  chosen: number | null
  answered_at?: string
  /** The owner's message that handed the answer to the agent. */
  message_id?: string
}

/** B69.45 — Lens economy.ThreadQuestions (B69.44): the questions an agent asked its owner at once. */
export interface ThreadQuestions {
  id: string
  agent_id: string
  questions: ThreadQuestion[]
  created_at: string
}

/** B68.9 — Lens economy.ThreadItem: one of a message, a request (or decision) or a receipt. */
export interface ThreadItem {
  /** B69.27: plan and option (Lens B69.3), drawn from Lens's records; service (B69.1) with screen 14 (B69.28); questions (B69.44) with B69.45. */
  kind: 'message' | 'request' | 'decision' | 'receipt' | 'service' | 'plan' | 'option' | 'questions'
  at: string
  /** On the agent's own words about a card: the card they come before. */
  about?: string
  message?: ThreadMessage
  request?: ThreadRequest
  receipt?: ThreadReceipt
  /** B69.27 — the plan as it is now. */
  plan?: Plan
  option?: ThreadPlanOption
  /** B69.28 — a service the agent showed its owner to connect, with its connection as it is now. */
  service?: ServiceSuggestion
  /** B69.45 — the agent's questions to its owner, with the answers chosen so far. */
  questions?: ThreadQuestions
}

/** B68.9 — Lens economy.ThreadTimelinePage: one page, oldest first; next_cursor reads the page before. */
export interface ThreadPage {
  agent_id: string
  items: ThreadItem[] | null
  next_cursor?: string
  read_at: string | null
}

/** Lens economy.AgentPayment. */
export interface AgentPayment {
  entry_id: string
  from_agent_id: string
  to_agent_id: string
  amount_ulxc: number
  from_balance_ulxc: number
  to_balance_ulxc: number
  memo?: string
}

/** The key Lens issues an agent — shown once. */
export interface AgentKey {
  agent_id: string
  key: string
  id: string
  prefix: string
}

/** B28.359 — a task handed to an agent from Chat, as the BFF answers it (apps/bff/agent_task.go): the model's answer to it,
 *  on the agent's own wallet, and whether the key it ran on was revoked after. */
export interface AgentTaskReply {
  agent_id: string
  answer: string
  model?: string
  request_id?: string
  /** Lens answered from the cache: nothing was charged. */
  replayed: boolean
  usage: { input_tokens: number; output_tokens: number }
  key_revoked: boolean
}

/** B28.377 — one run of a prompt scheduled from Chat (Lens B28.125, apps/bff/prompt_schedules.go): the model's answer,
 *  asked on the agent's own wallet, or why the agent's rules refused it. */
export interface PromptScheduleRun {
  ran_at: string
  outcome: 'answered' | 'refused'
  answer?: string
  /** refused: Lens's sentence */
  detail?: string
  request_id?: string
  /** all the run took from the agent's wallet, its platform fee included */
  charged_ulxc?: number
  /** the agent's statement line the answer was charged on */
  entry_id?: string
}

/** B28.377 — a prompt scheduled from Chat: asked at first_run_at, then every day or week while it is active, on the
 *  agent's own wallet. */
export interface PromptSchedule {
  id: string
  agent_id: string
  prompt: string
  provider: string
  model: string
  every: 'once' | 'day' | 'week'
  /** absent once it will not run again */
  next_run_at?: string
  active: boolean
  created_at: string
  /** newest first */
  runs: PromptScheduleRun[] | null
}

/** Lens economy.AgentCard (B19.12): an agent's virtual card, Stripe Issuing in test mode. The number stays at Stripe. */
export interface AgentCard {
  id: string
  agent_id: string
  last4: string
  exp_month: number
  exp_year: number
  /** lower-case ISO code — gbp: Talyvor is a UK platform */
  currency: string
  livemode: boolean
  created_at: string
  /** B28.360 — frozen: Lens declines every purchase on it until it is unfrozen */
  frozen?: boolean
  frozen_at?: string
  /** B28.47 — cancelled (Lens B28.321): every purchase on it is declined; replaced_by names the card that took its place */
  cancelled_at?: string
  replaced_by?: string
}

/** Lens economy.CardAuthorizationRecord: one purchase on the card, approved or declined by the agent's rules. */
export interface CardAuthorization {
  id: string
  authorization_id: string
  approved: boolean
  /** Lens's sentence: why it was declined, or what approved it */
  reason: string
  approval_id?: string
  /** in the card's currency, minor units (pence) */
  amount_minor: number
  currency: string
  merchant_name: string
  merchant_category: string
  /** the ECB reference day it was converted at, and the two figures the ECB published that day */
  rate_date?: string
  ecb_usd_per_eur?: string
  ecb_currency_per_eur?: string
  amount_usd_micros?: number
  amount_ulxc?: number
  created_at: string
}

/** Lens agentcard.Cardholder: the person the card is issued to, and the billing address a merchant may ask for. */
export interface Cardholder {
  first_name: string
  last_name: string
  email: string
  /** E.164, e.g. +447700900123; Lens falls back to an unallocated number in test mode when empty (B27.21) */
  phone_number: string
  line1: string
  line2: string
  city: string
  postal_code: string
  /** ISO 3166-1 alpha-2; Lens takes GB when empty */
  country: string
}

/** B61.93 — how the signed-in person is found on Talyvor, to be paid: each switch off until they turn it on. */
export interface PersonFinding {
  /** their Talyvor name, "" until they choose one */
  name: string
  /** the email Talyvor confirmed, "" with none */
  email: string
  phone: string
  by_name: boolean
  by_phone: boolean
  by_email: boolean
}

/** A change to PersonFinding: what is left out stays as it is. */
export type PersonFindingChange = Partial<Pick<PersonFinding, 'name' | 'by_name' | 'by_phone' | 'by_email'>>

/** Lens economy.AgentFundRequest (B28.73): a key asked to fund an agent; nothing moves until a person approves it. */
export interface AgentFundRequest {
  id: string
  agent_id: string
  amount_ulxc: number
  idempotency_key: string
  status: 'pending' | 'approved' | 'declined'
  /** who filed it, in Lens's words: "workspace_key:key:<key id>", "jwt:user:<user>" (":role:<role>" for a role) */
  requested_by: string
  created_at: string
  decided_at?: string
  decided_by?: string
  approval_url: string
  /** the agent's balance once the approval funded it; null otherwise */
  balance_ulxc: number | null
}

/** A refusal, with the sentence Lens gave for it. */
export class AgentBankError extends ApiError {
  constructor(
    status: number,
    path: string,
    readonly sentence: string,
    /** B58.1: the approval a payment waits on, when Lens answered it held */
    readonly approvalID = '',
    /** B57.19: the refusal's whole body, so a plan's 402 reads from its plan, gate, limit and allows */
    readonly body: Record<string, unknown> = {},
  ) {
    super(status, path)
  }
}

/** B61.93 — an answer that is not a person's settings reads as a failed read, never as switches drawn from nothing. */
function asFinding(v: PersonFinding): PersonFinding {
  const strings = [v?.name, v?.email, v?.phone].every((x) => typeof x === 'string')
  const switches = [v?.by_name, v?.by_phone, v?.by_email].every((x) => typeof x === 'boolean')
  if (!strings || !switches) throw new AgentBankError(502, '/api/people/finding', '')
  return v
}

async function send<T>(method: string, path: string, body: object = {}, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    let body: Record<string, unknown> = {}
    try {
      const parsed: unknown = await res.json()
      if (parsed !== null && typeof parsed === 'object') body = parsed as Record<string, unknown>
    } catch {
      // a body that is not JSON carries no sentence
    }
    throw new AgentBankError(res.status, path, typeof body.error === 'string' ? body.error : '', '', body)
  }
  if (res.status === 204) return undefined as T // B28.32: ending a boost answers nothing
  return (await res.json()) as T
}

const e = encodeURIComponent

/** B61.149 — asks the BFF to answer an agent with no card {"card": null}, not 404 (apps/bff/agent_bank.go, handleAgentCard). */
export const NO_CARD_IS_EMPTY = { 'X-Talyvor-No-Card': 'empty' } as const

/** B30.103 — a read whose refusal carries Lens's sentence: a frozen agent's credential is a 409 saying why it has none. */
async function getSaid<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: 'application/json' } })
  if (!res.ok) {
    let sentence = ''
    try {
      sentence = ((await res.json()) as { error?: string }).error ?? ''
    } catch {
      // a body that is not JSON carries no sentence
    }
    throw new AgentBankError(res.status, path, sentence)
  }
  return (await res.json()) as T
}

/** B30.116 — where each level's check is sent. */
const VERIFY_PATH: Record<VerificationBody['kind'], string> = {
  contact: '/api/verification/contact',
  identity: '/api/verification/identity',
  company: '/api/verification/company',
}

/** A fresh Idempotency-Key for one Fund or Take back, or one move into or out of a pot. */
export function newMoveKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2)
}

/**
 * B17.26 — whether a Fund or Take back (or, B17.33, a pot's Move in or Move out) met the seconds the app
 * or Lens restarts on a deploy (502, 503, 504, or no answer at all), so it is sent again under its
 * Idempotency-Key: Lens moves the LXC once however many times the key arrives. Sent again up to six times
 * over about fifteen seconds (the card's retryDelay); a refusal is final.
 */
export function retryMoveThroughRestart(failures: number, err: unknown): boolean {
  return failures < 6 && (err instanceof TypeError || (err instanceof AgentBankError && [502, 503, 504].includes(err.status)))
}

/**
 * B28.55 — a statement file's type: the CSV, the JSON or the PDF Lens writes (Lens B28.328), or (B28.56) the period as
 * a CSV of double-entry journal lines Xero and QuickBooks import, each agent its cost centre (Lens B28.329).
 */
export type StatementFormat = 'csv' | 'json' | 'pdf' | 'journal'

const STATEMENT_ACCEPT: Record<StatementFormat, string> = { csv: 'text/csv', json: 'application/json', pdf: 'application/pdf', journal: 'text/csv' }

/**
 * B19.22 — a statement for the period [from, to) (YYYY-MM-DD, midnight UTC) as the file Lens writes:
 * one agent's account, or with no agent every account in the bank. A refusal carries Lens's sentence.
 */
async function statementFile(agentID: string | null, from: string, to: string, format: StatementFormat): Promise<Blob> {
  const query = new URLSearchParams({ from, to, format })
  const path = agentID ? `/api/agents/${e(agentID)}/statement?${query}` : `/api/agents/statement?${query}`
  const res = await fetch(path, { headers: { Accept: STATEMENT_ACCEPT[format] } })
  if (!res.ok) {
    let sentence = ''
    try {
      sentence = ((await res.json()) as { error?: string }).error ?? ''
    } catch {
      // a body that is not JSON carries no sentence
    }
    throw new AgentBankError(res.status, path, sentence)
  }
  return res.blob()
}

/** B61.134 — what each file a currency account's statement downloads as is sent as. */
const ACCOUNT_STATEMENT_ACCEPT = { csv: 'text/csv', pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } as const

/**
 * B56.15 — a currency account's statement for [from, to) as the CSV Lens writes (Lens B56.14), or (B30.95) the PDF
 * document Lens writes of it (Lens B30.23), or (B61.134) the Excel workbook (Lens B61.132). A refusal carries Lens's
 * sentence.
 */
async function accountStatementFile(accountID: string, from: string, to: string, format: keyof typeof ACCOUNT_STATEMENT_ACCEPT = 'csv'): Promise<Blob> {
  const path = `/api/money/accounts/${e(accountID)}/statement?${new URLSearchParams({ from, to, format })}`
  const res = await fetch(path, { headers: { Accept: ACCOUNT_STATEMENT_ACCEPT[format] } })
  if (!res.ok) {
    let sentence = ''
    try {
      sentence = ((await res.json()) as { error?: string }).error ?? ''
    } catch {
      // a body that is not JSON carries no sentence
    }
    throw new AgentBankError(res.status, path, sentence)
  }
  return res.blob()
}

/** B59.25 — the card payments, disputes and refunds made from one day to another, both included, as Lens's CSV (Lens B59.24). */
async function cardExportFile(from: string, through: string): Promise<Blob> {
  const path = `/api/money/card-exports?${new URLSearchParams({ from, to: through })}`
  const res = await fetch(path, { headers: { Accept: 'text/csv' } })
  if (!res.ok) {
    let sentence = ''
    try {
      sentence = ((await res.json()) as { error?: string }).error ?? ''
    } catch {
      // a body that is not JSON carries no sentence
    }
    throw new AgentBankError(res.status, path, sentence)
  }
  return res.blob()
}

/** B28.59 — a wallet list (the approvals, the schedules) as the CSV Lens writes for it (Lens B28.332): one row per item
 *  of its JSON list, in the same order. A refusal carries Lens's sentence. */
export type ListFile = 'approvals' | 'schedules'

async function listFile(list: ListFile): Promise<Blob> {
  const path = `/api/agents/${list}?format=csv`
  const res = await fetch(path, { headers: { Accept: 'text/csv' } })
  if (!res.ok) {
    let sentence = ''
    try {
      sentence = ((await res.json()) as { error?: string }).error ?? ''
    } catch {
      // a body that is not JSON carries no sentence
    }
    throw new AgentBankError(res.status, path, sentence)
  }
  return res.blob()
}

/** B28.51 — what a statement page is read for: the lines of these kinds whose words hold q, any case. */
export interface StatementSearch {
  kinds: readonly PostingKind[]
  q: string
}

/** B28.51 — one page of an agent's statement, newest first: `to` is the period's end, the same on every page. */
export interface StatementPage {
  to?: string
  lines: StatementLine[] | null
  /** The cursor of the page after this one; absent on the last. */
  next_cursor?: string
}

/** B28.51 — how many lines one page of the Statement card holds. */
export const STATEMENT_PAGE_LINES = 100

/**
 * B28.51 — a page of the agent's statement from `from` (its first day) to `to` (now, on the first page; the first
 * page's `to` after it), searched and filtered by Lens, newest first. `cursor` is the page before's next_cursor.
 */
function statementPage(agentID: string, from: string, search: StatementSearch, after?: { to?: string; cursor: string }): Promise<StatementPage> {
  const query = new URLSearchParams({ from, limit: String(STATEMENT_PAGE_LINES) })
  if (search.kinds.length > 0) query.set('kind', search.kinds.join(','))
  if (search.q.trim() !== '') query.set('q', search.q.trim())
  if (after) {
    if (after.to) query.set('to', after.to)
    query.set('cursor', after.cursor)
  }
  return getJSON<StatementPage>(`/api/agents/${e(agentID)}/statement?${query}`, { lines: 'list' })
}

/** Lens economy.StatementAccount: one account's totals over the period, opening + in − out = closing. */
export interface StatementAccount {
  account: string
  opening_ulxc: number
  in_ulxc: number
  out_ulxc: number
  closing_ulxc: number
}

/** B57.24 — one page of an agent's statement read by model and day (Lens B57.13), newest first. Its accounts are the
 *  whole period's on every page; `to` is the period's end, the same on every page. */
export interface DayStatementPage {
  to?: string
  accounts?: StatementAccount[] | null
  lines: StatementLine[] | null
  /** The zone the days are counted in: the agent's rules', else UTC. */
  time_zone?: string
  next_cursor?: string
}

/**
 * B57.24 — a page of the agent's statement from `from`, read by model and day: each model's questions on a day one
 * line, its platform fee the line under it. `after` is the first page's `to` and the page before's next_cursor.
 * B57.110: with `search`, Lens keeps only the lines of those kinds whose words hold q.
 */
function statementByDay(
  agentID: string,
  from: string,
  limit: number,
  after?: { to?: string; cursor: string },
  search?: StatementSearch,
): Promise<DayStatementPage> {
  const query = new URLSearchParams({ from, group: 'day', limit: String(limit) })
  if (search && search.kinds.length > 0) query.set('kind', search.kinds.join(','))
  if (search && search.q.trim() !== '') query.set('q', search.q.trim())
  if (after) {
    if (after.to) query.set('to', after.to)
    query.set('cursor', after.cursor)
  }
  return getJSON<DayStatementPage>(`/api/agents/${e(agentID)}/statement?${query}`, { lines: 'list' })
}

/** B28.53 — what one agent sent to one destination for one model on one day (Lens B28.326), in µLXC. */
export interface SpendBucket {
  /** YYYY-MM-DD in the analytics' time zone. */
  day: string
  /** Empty for a movement that was not a request. */
  model: string
  /** The account the money went to, as the statement names it: spend, held, workspace, agent:<id>, escrow:<id>, pot:<id>. */
  destination: string
  out_ulxc: number
  /** A hold's unused part, back on the day it came back. */
  returned_ulxc: number
  spent_ulxc: number
  postings: number
}

/** B28.53 — one agent's spend for a period: the buckets' out_ulxc sum to its statement's out_ulxc for the same period. */
export interface SpendAnalytics {
  agent_id: string
  time_zone: string
  out_ulxc: number
  returned_ulxc: number
  spent_ulxc: number
  buckets: SpendBucket[] | null
}

export const WORKSPACE_NAME_KEY = ['workspace-name']

export const agentBankApi = {
  book: () => getJSON<AgentBook>('/api/agents', {
      workspace_balance_ulxc: 'number',
      allocated_ulxc: 'number',
      unallocated_ulxc: 'number',
      spent_ulxc: 'number',
      agents: 'array',
    }),
  /** B57.124 — with the colour of the helper its owner picked; without one, Lens picks. */
  /** B61.87 — with fiat_currency (GBP, EUR or USD), its own account is opened in that currency; Lens picks one otherwise. */
  /** B61.102 — or with one of the twenty pictures, which sets its colour. */
  /** B48.18 — and with wallet_kind, fiat, crypto or both, the wallets it opens with; Lens opens the account's kind otherwise. */
  create: (name: string, look: { colour?: string; picture?: string } = {}, fiat_currency?: string, wallet_kind?: WalletKind) =>
    send<Agent>('POST', '/api/agents', {
      name,
      ...(look.colour ? { colour: look.colour } : {}),
      ...(look.picture ? { picture: look.picture } : {}),
      ...(fiat_currency ? { fiat_currency } : {}),
      ...(wallet_kind ? { wallet_kind } : {}),
    }),
  /** B46.16 — the workspace's name (Lens B46.15): asked at sign-up on Home's first-agent card, shown in the sidebar. */
  workspaceName: () => getJSON<{ id: string; name: string }>('/api/workspace/name', { name: 'string' }),
  setWorkspaceName: (name: string) => send<{ id: string; name: string }>('PUT', '/api/workspace/name', { name }),
  fund: (id: string, amount_ulxc: number, key: string) =>
    send<{ balance_ulxc: number }>('POST', `/api/agents/${e(id)}/fund`, { amount_ulxc }, { 'Idempotency-Key': key }),
  withdraw: (id: string, amount_ulxc: number, key: string) =>
    send<{ balance_ulxc: number }>('POST', `/api/agents/${e(id)}/withdraw`, { amount_ulxc }, { 'Idempotency-Key': key }),
  issueKey: (id: string, name: string) => send<AgentKey>('POST', `/api/agents/${e(id)}/keys`, { name }),
  /** B28.359 — runs a task on the agent's own wallet: the BFF issues it a key for the task, and revokes it after. */
  task: (id: string, body: { task: string; provider: string; model: string }) => send<AgentTaskReply>('POST', `/api/agents/${e(id)}/tasks`, body),
  rules: (id: string) => getJSON<AgentRules>(`/api/agents/${e(id)}/rules`, {
      max_per_request_ulxc: 'number',
      daily_limit_ulxc: 'number',
      monthly_limit_ulxc: 'number',
      approval_above_ulxc: 'number',
    }),
  /** B55.14: a looser save carries the passkey's assertion beside the rules (Lens B55.13). */
  setRules: (id: string, rules: AgentRulesSave, assertion?: PasskeyAssertion) =>
    send<AgentRules>('PUT', `/api/agents/${e(id)}/rules`, assertion ? { rules, assertion } : rules),
  /** B55.14 — what a change would do to the agent's rules, and the challenge a looser one is signed over; saves nothing. */
  rulesChallenge: (id: string, change: RulesChange) => send<RulesJudgement>('POST', `/api/agents/${e(id)}/rules-challenge`, change),
  /** B28.30 — would the agent's rules let this request through? Lens judges it and moves nothing. */
  simulate: (id: string, req: SimulatedRequest) => send<RuleSimulation>('POST', `/api/agents/${e(id)}/rules/simulate`, req),
  /** B28.31 — every version of the agent's rules, newest first: the first is the rules in force. */
  rulesHistory: (id: string) =>
    getJSON<{ versions: AgentRulesVersion[] | null }>(`/api/agents/${e(id)}/rules/history`, { versions: 'list' }),
  /** B28.31 — put the agent's rules back exactly as they were at version; Lens records that as a new version. */
  rollbackRules: (id: string, version: number, assertion?: PasskeyAssertion) =>
    send<AgentRules>('POST', `/api/agents/${e(id)}/rules/rollback`, { version, ...(assertion ? { assertion } : {}) }),
  /** B28.32 — the agent's limits raised for now, the soonest to end first. */
  boosts: (id: string) => getJSON<{ boosts: AgentRuleBoost[] | null }>(`/api/agents/${e(id)}/rules/boosts`, { boosts: 'list' }),
  /** B28.32 — raise one of the agent's limits to value until a time; from then on it is the rules' limit again by itself. */
  boost: (id: string, b: { rule: string; value: number; until: string }, assertion?: PasskeyAssertion) =>
    send<AgentRuleBoost>('POST', `/api/agents/${e(id)}/rules/boosts`, { ...b, ...(assertion ? { assertion } : {}) }),
  /** B28.32 — end the agent's boost on that limit now, before its time. */
  endBoost: (id: string, rule: string) => send<void>('DELETE', `/api/agents/${e(id)}/rules/boosts/${e(rule)}`),
  /** B28.44 — the rules proposals waiting for a person; an agent's own request for a higher daily limit is filed_by "agent" (Lens B28.319). */
  limitRequests: () => getJSON<{ proposals: LimitRequest[] | null }>('/api/agents/limit-requests', { proposals: 'list' }),
  /** B28.44 — what approving it changes, in words, and the challenge it is signed over when it loosens the rules. */
  limitRequestChallenge: (agentID: string, id: string) =>
    send<RulesJudgement>('POST', `/api/agents/${e(agentID)}/limit-requests/${e(id)}/challenge`),
  /** B28.44 — approve it: Lens raises the daily limit of the rules in force now, and nothing else. */
  approveLimitRequest: (agentID: string, id: string, assertion?: PasskeyAssertion) =>
    send<AgentRules>('POST', `/api/agents/${e(agentID)}/limit-requests/${e(id)}/approve`, assertion ? { assertion } : {}),
  /** B28.44 — decline it: nothing changes, and the agent may ask again. */
  declineLimitRequest: (agentID: string, id: string) =>
    send<{ id: string; status: 'declined' }>('POST', `/api/agents/${e(agentID)}/limit-requests/${e(id)}/decline`),
  statement: (id: string) => getJSON<{ lines: StatementLine[] | null }>(`/api/agents/${e(id)}/statement`, { lines: 'list' }),
  statementPage,
  statementByDay,
  /** B28.53 — the agent's spend from `from` (YYYY-MM-DD) to now, by day, model and destination. */
  analytics: (id: string, from: string) =>
    getJSON<SpendAnalytics>(`/api/agents/${e(id)}/analytics?${new URLSearchParams({ from })}`, { buckets: 'list', out_ulxc: 'number', returned_ulxc: 'number', spent_ulxc: 'number' }),
  /** B46.9 — the agent's wallet on the money layer (Lens B46.4): its balance and how to pay into it. */
  wallet: (id: string) => getSaid<AgentMoneyWallet>(`/api/agents/${e(id)}/wallet`),
  /** B48.18 — every wallet it owns, one of each kind it is (Lens B48.1), each with its balance and how to pay into it. */
  wallets: (id: string) => getSaid<AgentWallets>(`/api/agents/${e(id)}/wallets`),
  statementFile,
  /** B56.15 — what the agent put on its company's marketplace bill in [from, to) (Lens B56.14); its balance moves not. */
  marketplaceBill: (id: string, from: string, to: string) =>
    getJSON<{ marketplace_bill?: MarketplaceBillLine[] | null }>(`/api/agents/${e(id)}/statement?${new URLSearchParams({ from, to, format: 'json' })}`),
  /** B56.15 — a currency account's statement for [from, to) (YYYY-MM-DD): opening, in, out, closing and every posting; a
   *  refusal (only the owner or an admin reads the company's accounts) carries Lens's sentence. */
  accountStatement: (id: string, from: string, to: string) =>
    getSaid<MoneyStatement>(`/api/money/accounts/${e(id)}/statement?${new URLSearchParams({ from, to })}`),
  accountStatementFile,
  /** B62.3 — a payment's proof, by its money entry (Lens B62.1), or (B62.10) by the approval it used (Lens B62.9); null for a
   *  payment the rules never judged. */
  paymentProof: async (entry: string): Promise<PaymentProof | null> => {
    try {
      return await getSaid<PaymentProof>(`/api/payment-proofs/${e(entry)}`)
    } catch (err) {
      if (err instanceof AgentBankError && err.status === 404) return null
      throw err
    }
  },
  /** B59.25 — the workspace's card disputes, newest first, and where each stands (Lens B59.24). */
  cardDisputes: async (): Promise<CardDispute[]> =>
    (await getSaid<{ card_disputes: CardDispute[] | null }>('/api/money/card-disputes')).card_disputes ?? [],
  /** B59.25 — disputes a card payment, named by the issuer's id for it, with the owner's reason. Lens answers the dispute. */
  openCardDispute: (paymentID: string, reason: string) =>
    send<CardDispute>('POST', '/api/money/card-disputes', { payment_id: paymentID, reason }),
  /** B59.25 — the merchants' refunds on the workspace's card payments, newest first. */
  cardRefunds: async (): Promise<CardRefund[]> =>
    (await getSaid<{ card_refunds: CardRefund[] | null }>('/api/money/card-refunds')).card_refunds ?? [],
  /** B28.49 — the agent's single-use card batches, newest first, each card with where it stands (Lens B46.10). */
  cardBatches: async (agentID: string): Promise<MoneyCardBatch[]> =>
    (await getSaid<{ batches: MoneyCardBatch[] | null }>(`/api/money/cards?${new URLSearchParams({ agent_id: agentID })}`)).batches ?? [],
  /** B28.49 — asks for single-use cards for one job, one per merchant, each capped; nothing is held until it is approved. */
  askCards: (ask: { agent_id: string; purpose: string; currency: string; cards: { merchant: string; cap_minor: number }[] }, key: string) =>
    send<MoneyCardBatch>('POST', '/api/money/cards', ask, { 'Idempotency-Key': key }),
  /** B28.49 — the owner or an admin approves a batch: each card's cap is held and the card issued. */
  approveCards: (id: string) => send<MoneyCardBatch>('POST', `/api/money/cards/${e(id)}/approve`),
  cardExportFile,
  listFile,
  /**
   * B19.24 — the agent's test-mode card and every purchase on it; null when it has none. B61.149: "none" is an answer,
   * not a 404 — the BFF answers {"card": null} to a read that sends NO_CARD_IS_EMPTY. A 404 still reads as none, from
   * a BFF older than that.
   */
  card: async (id: string): Promise<{ card: AgentCard; authorizations: CardAuthorization[] | null } | null> => {
    const path = `/api/agents/${e(id)}/card`
    const res = await fetch(path, { headers: { Accept: 'application/json', ...NO_CARD_IS_EMPTY } })
    if (res.status === 404) return null
    if (!res.ok) throw new ApiError(res.status, path)
    const body: unknown = await res.json()
    if (typeof body === 'object' && body !== null && (body as { card?: unknown }).card === null) return null
    return readable<{ card: AgentCard; authorizations: CardAuthorization[] | null }>(path, body, { card: 'object', authorizations: 'list' })
  },
  issueCard: (id: string, holder: Cardholder) => send<AgentCard>('POST', `/api/agents/${e(id)}/card`, holder),
  /** B57.20 — everything the agent's page shows, read by Lens at one moment (B57.12). */
  summary: (id: string) => getJSON<AgentSummary>(`/api/agents/${e(id)}/summary`, { agent: 'object', month: 'object', card: 'object' }),
  /** B68.9 — one oldest-first page of the agent's thread (Lens B68.4, through the BFF's B68.6); `cursor` reads the page before. */
  thread: (id: string, cursor?: string) =>
    getJSON<ThreadPage>(`/api/agents/${e(id)}/thread${cursor ? `?${new URLSearchParams({ cursor })}` : ''}`, { items: 'list' }),
  /** B68.9 — the owner writes to the agent (Lens B68.2); its reply lands in the thread after (Lens B68.3). */
  writeToAgent: (id: string, body: string, added?: { attachments: string[]; links: string[] }) =>
    send<ThreadMessage>('POST', `/api/agents/${e(id)}/messages`, added ? { body, ...added } : { body }),
  /** B69.27 — one photo or PDF for the agent's chat (Lens B69.5); its id goes with the message that sends it. */
  attach: async (id: string, file: Blob): Promise<ThreadAttachment> => {
    const path = `/api/agents/${e(id)}/attachments`
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' }, body: file })
    if (!res.ok) {
      let sentence = ''
      try {
        sentence = ((await res.json()) as { error?: string }).error ?? ''
      } catch {
        // a body that is not JSON carries no sentence
      }
      throw new AgentBankError(res.status, path, sentence)
    }
    return (await res.json()) as ThreadAttachment
  },
  /** B69.27 — where a sent photo or PDF is read from. */
  attachmentFile: (id: string, attachment: string) => `/api/agents/${e(id)}/attachments/${e(attachment)}/file`,
  /** B69.27 — every agent's plans, newest first (Lens B69.3). */
  plans: () => getJSON<{ plans: Plan[] | null }>('/api/plans'),
  /** B69.27 — choose, shortlist or un-choose an item of a plan; Lens answers the plan as it is now. */
  setPlanItem: (plan: string, item: string, state: PlanItem['state']) => send<Plan>('PATCH', `/api/plans/${e(plan)}/items/${e(item)}`, { state }),
  /** B69.27 — two items of a plan side by side. */
  comparePlanItems: (plan: string, a: string, b: string) => getJSON<PlanComparison>(`/api/plans/${e(plan)}/compare?${new URLSearchParams({ a, b })}`),
  /** B69.29 — a plan's live link, or null while it has none. */
  planShare: (plan: string) => getJSON<{ share: PlanShare | null }>(`/api/plans/${e(plan)}/shares`),
  /** B69.29 — switches the link on, or changes what its page shows; the token stays. */
  sharePlan: (plan: string, shows: PlanShareShows) => send<PlanShare>('POST', `/api/plans/${e(plan)}/shares`, shows),
  /** B69.29 — switches the link off: its page is gone. */
  unsharePlan: (plan: string) => send<void>('DELETE', `/api/plans/${e(plan)}/shares`),
  /** B69.33 — a plan's booked items with their booking codes and tickets: the owner's only, never kept by the browser. */
  planBookings: (plan: string) => getJSON<{ bookings: PlanBooking[] | null }>(`/api/plans/${e(plan)}/bookings`),
  /** B69.33 — where one ticket's file is read from. */
  ticketFile: (plan: string, booking: string, ticket: string) =>
    `/api/plans/${e(plan)}/bookings/${e(booking)}/tickets/${e(ticket)}`,
  /** B69.33 — the workspace's travellers, masked (Lens B69.7). */
  travellers: () => getJSON<{ travellers: Traveller[] | null }>('/api/travellers'),
  /** B69.33 — keeps a traveller; Lens answers them masked. */
  addTraveller: (t: TravellerInput) => send<Traveller>('POST', '/api/travellers', t),
  /** B69.33 — deletes a traveller and their details. */
  removeTraveller: (id: string) => send<void>('DELETE', `/api/travellers/${e(id)}`),
  /** B69.33 — "Who received them": each send of a traveller's details to a service. */
  travellerSends: () => getJSON<{ sends: TravellerSend[] | null }>('/api/traveller-sends'),
  /** B69.50 — a challenge naming this one traveller, for "Show with your passkey" (Lens B69.48); 409 with no key. */
  travellerShowChallenge: (id: string) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/travellers/${e(id)}/show/challenge`),
  /** B69.50 — that traveller's details, once, for the passkey's assertion over the challenge. Kept by no cache. */
  showTraveller: (id: string, assertion: PasskeyAssertion) =>
    send<TravellerShown>('POST', `/api/travellers/${e(id)}/show`, { assertion }),
  /** B69.28 — Lens's list of services (B69.1). */
  services: () => getJSON<{ services: ServiceProvider[] | null }>('/api/services'),
  /** B69.28 — an agent's connections in force. */
  agentServices: (id: string) => getJSON<{ agent_id: string; services: AgentService[] | null }>(`/api/agents/${e(id)}/services`),
  /** B69.28 — whether giving the agent exactly this widens what it holds there, and the challenge that is signed over. */
  serviceChallenge: (id: string, service: string, grant: ServiceGrant) =>
    send<{ widens: boolean; challenge: string; allow_credentials: string[] | null }>('POST', `/api/agents/${e(id)}/services/${e(service)}/challenge`, grant),
  /** B69.28 — connect, widen or narrow; a widening carries the passkey's assertion once the workspace has a key. */
  connectService: (id: string, service: string, grant: ServiceGrant, assertion?: PasskeyAssertion) =>
    send<AgentService>('PUT', `/api/agents/${e(id)}/services/${e(service)}/connection`, assertion ? { ...grant, assertion } : grant),
  /** B69.28 — disconnect, at once. */
  disconnectService: (id: string, service: string) => send<void>('DELETE', `/api/agents/${e(id)}/services/${e(service)}/connection`),
  /** B69.28 — "Tell me when" a service with no door yet opens. */
  tellMeWhen: (service: string) => send<ServiceProvider>('POST', `/api/services/${e(service)}/tell-me-when`),
  /** B69.45 — the owner answers one of the agent's questions with answer `answer` (from 0), once (Lens B69.44). */
  answerQuestion: (id: string, question: string, answer: number) =>
    send<{ questions: ThreadQuestions; message: ThreadMessage }>('POST', `/api/agents/${e(id)}/questions/${e(question)}/answer`, { answer }),
  /** B68.9 — the agent's thread read up to now, for the person signed in (Lens B68.2). */
  readThread: (id: string) => send<{ agent_id: string; read_at: string }>('POST', `/api/agents/${e(id)}/read`),
  /** B28.360 — every purchase on the agent's card refused until it is unfrozen; Lens answers the card. */
  freezeCard: (id: string) => send<AgentCard>('POST', `/api/agents/${e(id)}/card/freeze`),
  unfreezeCard: (id: string) => send<AgentCard>('POST', `/api/agents/${e(id)}/card/unfreeze`),
  /** B28.47 — a new card to the same cardholder, with the old one's freeze and merchant lock; the old one is cancelled. */
  replaceCard: (id: string) => send<AgentCard>('POST', `/api/agents/${e(id)}/card/replace`),
  /** B28.47 — the card, cancelled for good: the agent holds none until it is issued another. */
  cancelCard: (id: string) => send<AgentCard>('POST', `/api/agents/${e(id)}/card/cancel`),
  /** B28.21 — renames the agent and/or sets what it is for, and (B57.124) its helper's colour or (B61.102) its picture; Lens answers the agent. */
  update: (id: string, change: { name?: string; description?: string; colour?: string; face?: string; picture?: string }) => send<Agent>('PATCH', `/api/agents/${e(id)}`, change),
  /** B28.35 — gives the agent an end date, or clears it with null; a later date or none carries the passkey's assertion. */
  setEndDate: (id: string, endsAt: string | null, assertion?: PasskeyAssertion) =>
    send<Agent>('PATCH', `/api/agents/${e(id)}`, assertion ? { ends_at: endsAt, assertion } : { ends_at: endsAt }),
  endDateChallenge: (id: string, endsAt: string | null) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/agents/${e(id)}/end-date-challenge`, { ends_at: endsAt }),
  /** B28.21 — retires the agent: its balance back to the workspace, its keys revoked, its top-up and schedules stopped. */
  archive: (id: string) => send<AgentArchive>('POST', `/api/agents/${e(id)}/archive`),
  /** B19.23 — the signed-in person becomes the owner of an agent that has none. */
  claim: (id: string) => send<{ agent_id: string; owner_user_id: string }>('POST', `/api/agents/${e(id)}/claim`),
  pay: (id: string, to_agent_id: string, amount_ulxc: number, memo: string) =>
    unlessHeld(send<AgentPayment>('POST', `/api/agents/${e(id)}/pay`, { to_agent_id, amount_ulxc, memo }),
      (h) => new AgentBankError(202, `/api/agents/${e(id)}/pay`, h.message ?? '', h.approval_id)),
  approvals: () => getJSON<{ approvals: AgentApproval[] | null }>('/api/agents/approvals', { approvals: 'list' }),
  // B19.21 — scheduled payments and automatic top-ups.
  schedules: () => getJSON<{ schedules: AgentSchedule[] | null }>('/api/agents/schedules', { schedules: 'list' }),
  /** B28.480: once the workspace has a key, creating one carries the assertion over scheduleChallenge's (Lens B28.477). */
  schedule: (id: string, body: ScheduleRequest, assertion?: PasskeyAssertion) =>
    send<AgentSchedule>('POST', `/api/agents/${e(id)}/schedules`, assertion ? { ...body, assertion } : body),
  scheduleChallenge: (id: string, body: ScheduleRequest) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/agents/${e(id)}/schedule-challenge`, body),
  scheduleRuns: (sid: string) => getJSON<{ runs: AgentScheduleRun[] | null }>(`/api/agents/schedules/${e(sid)}/runs`, { runs: 'list' }),
  stopSchedule: (sid: string) => send<{ active: boolean }>('POST', `/api/agents/schedules/${e(sid)}/stop`),
  // B28.77 — a schedule edited, paused and resumed (Lens B28.347).
  // B28.480 — an edit that lets it pay more, and resuming, carry the assertion once the workspace has a key (Lens B28.477).
  editSchedule: (sid: string, body: ScheduleEdit, assertion?: PasskeyAssertion) =>
    send<AgentSchedule>('POST', `/api/agents/schedules/${e(sid)}/edit`, assertion ? { ...body, assertion } : body),
  scheduleEditChallenge: (sid: string, body: ScheduleEdit) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/agents/schedules/${e(sid)}/edit-challenge`, body),
  pauseSchedule: (sid: string) => send<AgentSchedule>('POST', `/api/agents/schedules/${e(sid)}/pause`),
  resumeSchedule: (sid: string, assertion?: PasskeyAssertion) =>
    send<AgentSchedule>('POST', `/api/agents/schedules/${e(sid)}/resume`, assertion ? { assertion } : undefined),
  scheduleResumeChallenge: (sid: string) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/agents/schedules/${e(sid)}/resume-challenge`),
  // B28.377 — prompts scheduled from Chat, each asked at its time on an agent's wallet.
  promptSchedules: () => getJSON<{ schedules: PromptSchedule[] | null }>('/api/agents/prompt-schedules', { schedules: 'list' }),
  schedulePrompt: (id: string, body: { prompt: string; provider: string; model: string; every: PromptSchedule['every']; first_run_at: string }) =>
    send<PromptSchedule>('POST', `/api/agents/${e(id)}/prompt-schedules`, body),
  stopPromptSchedule: (sid: string) => send<{ active: boolean }>('POST', `/api/agents/prompt-schedules/${e(sid)}/stop`),
  /** Null when the agent has none (Lens answers 404). */
  topUp: async (id: string): Promise<AgentTopUp | null> => {
    try {
      return await getJSON<AgentTopUp>(`/api/agents/${e(id)}/topup`, { below_ulxc: 'number', to_ulxc: 'number' })
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null
      throw err
    }
  },
  setTopUp: (id: string, below_ulxc: number, to_ulxc: number) =>
    send<AgentTopUp>('PUT', `/api/agents/${e(id)}/topup`, { below_ulxc, to_ulxc }),
  removeTopUp: (id: string) => send<unknown>('DELETE', `/api/agents/${e(id)}/topup`),
  // B19.20 — stop every agent or one, and what they are spending.
  alerts: () => getJSON<{ alerts: AgentSpendAlert[] | null; rule: string }>('/api/agents/alerts', { alerts: 'list' }),
  subscriptions: () => getJSON<{ subscriptions: SpendSubscription[] | null }>('/api/money/spending/subscriptions', { subscriptions: 'list' }),
  limitAlerts: () => getJSON<{ alerts: LimitAlert[] | null }>('/api/money/budgets/alerts', { alerts: 'list' }),
  alertChannels: () => getJSON<{ channels: AlertChannel[] | null }>('/api/money/alerts/channels', { channels: 'list' }),
  addAlertChannel: (kind: AlertChannel['kind'], url: string) => send<AlertChannel>('POST', '/api/money/alerts/channels', { kind, url }),
  removeAlertChannel: (id: string) => send<{ deleted: string }>('DELETE', `/api/money/alerts/channels/${e(id)}`),
  alertDeliveries: () => getJSON<{ deliveries: AlertDelivery[] | null }>('/api/money/alerts/deliveries', { deliveries: 'list' }),
  // B28.74 — signed webhooks for wallet events (Lens B28.344).
  walletWebhooks: () =>
    getJSON<{ webhooks: WalletWebhook[] | null; event_types: string[] | null }>('/api/money/event-webhooks', { webhooks: 'list' }),
  addWalletWebhook: (url: string, events: string[]) => send<WalletWebhook>('POST', '/api/money/event-webhooks', { url, events }),
  rotateWalletWebhook: (id: string) => send<WalletWebhook>('POST', `/api/money/event-webhooks/${e(id)}/rotate`),
  removeWalletWebhook: (id: string) => send<{ deleted: string }>('DELETE', `/api/money/event-webhooks/${e(id)}`),
  walletWebhookEvents: () => getJSON<{ events: WalletWebhookEvent[] | null }>('/api/money/event-webhooks/events', { events: 'list' }),
  // B68.89 — the business's sites for Sign in with Talyvor (Lens B68.58): real_sites false takes test addresses only.
  signInSites: () => getJSON<{ sites: SignInSite[] | null; real_sites: boolean }>('/api/signin-sites', { sites: 'list', real_sites: 'boolean' }),
  addSignInSite: (name: string, logoURL: string, redirectURIs: string[]) =>
    send<SignInSite>('POST', '/api/signin-sites', { name, logo_url: logoURL, redirect_uris: redirectURIs }),
  removeSignInSite: (id: string) => send<undefined>('DELETE', `/api/signin-sites/${e(id)}`),
  // B28.61 — a low-balance alert for an agent's balance in a currency (Lens B28.334).
  lowBalance: () => getJSON<{ thresholds: BalanceThreshold[] | null }>('/api/money/low-balance', { thresholds: 'list' }),
  setLowBalance: (agent_id: string, currency: string, threshold_minor: number) =>
    send<BalanceThreshold>('PUT', '/api/money/low-balance', { agent_id, currency, threshold_minor }),
  removeLowBalance: (id: string) => send<{ deleted: string }>('DELETE', `/api/money/low-balance/${e(id)}`),
  lowBalanceAlerts: () => getJSON<{ alerts: LowBalanceAlert[] | null }>('/api/money/low-balance/alerts', { alerts: 'list' }),
  // B28.33 — an agent's monthly allowance, with optional sweep-back (Lens B28.309).
  allowances: (agentId: string) =>
    getJSON<{ allowances: MoneyAllowance[] | null }>(`/api/money/allowances?agent_id=${e(agentId)}`, { allowances: 'list' }),
  setAllowance: (a: MoneyAllowanceRequest) => send<MoneyAllowance>('PUT', '/api/money/allowances', a),
  stopAllowance: (id: string) => send<void>('DELETE', `/api/money/allowances/${e(id)}`),
  allowanceRuns: (id: string) => getJSON<{ runs: MoneyAllowanceRun[] | null }>(`/api/money/allowances/${e(id)}/runs`, { runs: 'list' }),
  // B28.34 — an agent's budget for one task, until a time (Lens B28.310).
  taskBudgets: (agentId: string) =>
    getJSON<{ task_budgets: MoneyTaskBudget[] | null }>(`/api/money/task-budgets?agent_id=${e(agentId)}`, { task_budgets: 'list' }),
  giveTaskBudget: (b: MoneyTaskBudgetRequest) => send<MoneyTaskBudget>('POST', '/api/money/task-budgets', b),
  endTaskBudget: (id: string) => send<MoneyTaskBudget>('POST', `/api/money/task-budgets/${e(id)}/end`),
  budgets: () => getJSON<{ budgets: SpendBudget[] | null }>('/api/money/budgets', { budgets: 'list' }),
  setBudget: (b: SpendBudgetRequest) => send<SpendBudget>('PUT', '/api/money/budgets', b),
  deleteBudget: (id: string) => send<{ deleted: string }>('DELETE', `/api/money/budgets/${e(id)}`),
  scanReports: (family: string) =>
    getJSON<{ reports: ScanReport[] | null }>(`/api/scan/reports${family ? `?family=${e(family)}` : ''}`, { reports: 'list' }),
  scanReport: (id: string) => getJSON<{ report: ScanReport }>(`/api/scan/reports/${e(id)}`, { report: 'object' }),
  scanTrackRecord: () => getJSON<ScanTrackRecord>('/api/scan/track-record', { records: 'list', hits: 'number', misses: 'number', waiting: 'number' }),
  scanWatches: () => getJSON<{ watches: ScanWatch[] | null }>('/api/scan/watches', { watches: 'list' }),
  scanWatch: (agentID: string, w: { series: string[]; rule: ScanWatch['rule']; z?: number }) =>
    send<ScanWatch>('POST', `/api/agents/${e(agentID)}/scan-watches`, w),
  stopScanWatch: (id: string) => send<{ id: string; active: boolean }>('DELETE', `/api/scan/watches/${e(id)}`),
  spending: (from: string, to: string) =>
    getJSON<Spending>(`/api/money/spending?${new URLSearchParams({ from, to }).toString()}`, { payments: 'list', totals: 'list' }),
  unusual: (from: string, to: string) =>
    getJSON<{ findings: SpendFinding[] | null }>(`/api/money/spending/unusual?${new URLSearchParams({ from, to }).toString()}`, { findings: 'list' }),
  setSpendCategory: (merchant: string, category: string) =>
    send<{ merchant: string; category: string }>('PUT', '/api/money/spending/merchants', { merchant, category }),
  coach: () => getJSON<{ lines: CoachLine[] | null; review: CoachLine[] | null }>('/api/money/coach', { lines: 'list', review: 'list' }),
  notices: () => getJSON<{ settings: NoticeSettings; notices: SpendNotice[] | null }>('/api/money/notices', { notices: 'list' }),
  setNoticeSettings: (s: NoticeSettings) => send<NoticeSettings>('PUT', '/api/money/notices/settings', s),
  plan: () => getJSON<SpendPlan>('/api/money/plan', { payments: 'list', findings: 'list', safe_per_day_minor: 'number' }),
  setIncome: (i: Pick<SpendIncome, 'payday' | 'amount_minor' | 'currency' | 'payer'>) => send<SpendPlan>('PUT', '/api/money/plan/income', i),
  /** B53.12 — the owner's physical cards; null while Lens's switch is off (it answers 404), so nothing shows. */
  physicalCards: async (): Promise<PhysicalCard[] | null> => {
    try {
      return (await getJSON<{ cards: PhysicalCard[] | null }>('/api/money/physical-cards', { cards: 'list' })).cards ?? []
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null
      throw err
    }
  },
  orderPhysicalCard: (o: { name_on_card: string; address: CardAddress }) => send<PhysicalCard>('POST', '/api/money/physical-cards', o),
  activatePhysicalCard: (id: string, last4: string) => send<PhysicalCard>('POST', `/api/money/physical-cards/${e(id)}/activate`, { last4 }),
  replacePhysicalCard: (id: string, reason: 'lost' | 'stolen' | 'damaged') =>
    send<{ old: PhysicalCard; card: PhysicalCard }>('POST', `/api/money/physical-cards/${e(id)}/replace`, { reason }),
  safeToSpend: () => getJSON<SafeToSpend>('/api/agents/safe-to-spend', { agents: 'list' }),
  briefing: () => getJSON<Briefing>('/api/agents/briefing', { items: 'list', quiet: 'boolean', line: 'string' }),
  forecast: () => getJSON<SpendForecast>('/api/agents/forecast', { spent_ulxc: 'number', forecast_ulxc: 'number', agents: 'list' }),
  pauseAll: (reason: string) => send<{ all_paused: boolean }>('POST', '/api/agents/pause-all', { reason }),
  /** B41.8: once the workspace has a passkey, resuming carries an assertion over its own challenge (Lens B41.108). */
  resumeAll: (assertion?: PasskeyAssertion) => send<{ all_paused: boolean }>('POST', '/api/agents/resume-all', assertion ? { assertion } : undefined),
  resumeAllChallenge: () => send<{ challenge: string; allow_credentials: string[] | null }>('POST', '/api/agents/resume-all/challenge'),
  pause: (id: string, reason: string) => send<{ paused: boolean }>('POST', `/api/agents/${e(id)}/pause`, { reason }),
  resume: (id: string, assertion?: PasskeyAssertion) => send<{ paused: boolean }>('POST', `/api/agents/${e(id)}/resume`, assertion ? { assertion } : undefined),
  resumeChallenge: (id: string) => send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/agents/${e(id)}/resume-challenge`),
  /** B19.10: once the workspace has a passkey, a decision carries an assertion over the approval's challenge. */
  /** B41.4 — approving with always_allow also saves that allowance for the approval's payee. */
  /** B55.19 — declining can say why (Lens B55.18); the agent sees it. */
  /** B28.42 — either decision can keep a note for the record (Lens B28.317); the agent is never told it. */
  decide: (approvalID: string, decision: 'approve' | 'deny', assertion?: PasskeyAssertion, alwaysAllow?: PayeeAllowance, reason?: string, note?: string) =>
    decision === 'approve'
      ? send<AgentApproval>('POST', `/api/agents/approvals/${e(approvalID)}/approve`, { ...(assertion ? { assertion } : {}), ...(alwaysAllow ? { always_allow: alwaysAllow } : {}), ...(note ? { note } : {}) })
      : send<AgentApproval>('POST', `/api/agents/approvals/${e(approvalID)}/deny`, { ...(assertion ? { assertion } : {}), ...(reason ? { reason } : {}), ...(note ? { note } : {}) }),
  // B19.10 — passkeys and push, kept by Lens (B19.16).
  passkeys: () => getJSON<{ passkeys: Passkey[] | null }>('/api/agents/passkeys', { passkeys: 'list' }),
  // B55.2 — the phone keys Lens holds for the workspace (revoked ones included): the phone signs approvals too.
  devices: () => getJSON<{ devices: DeviceKey[] | null }>('/api/money/devices', { devices: 'list' }),
  passkeyChallenge: () => send<{ challenge: string; rp_id: string; credential_ids?: string[] | null }>('POST', '/api/agents/passkeys/challenge'),
  // B55.3: with a key on the phone alone, Lens keeps an unsigned passkey waiting (202) until the phone lets it in (Lens B55.1).
  registerPasskey: (body: PasskeyRegistration) => send<Passkey | { enrolment: EnrolmentWaiting }>('POST', '/api/agents/passkeys', body),
  enrolments: () => getJSON<{ enrolments: KeyEnrolment[] | null }>('/api/agents/keys/enrolments', { enrolments: 'list' }),
  enrolment: (id: string) => getJSON<KeyEnrolment>(`/api/agents/keys/enrolments/${e(id)}`, { status: 'string' }),
  enrolmentChallenge: (id: string) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/agents/keys/enrolments/${e(id)}/challenge`),
  approveEnrolment: (id: string, assertion: PasskeyAssertion) => send<KeyEnrolment>('POST', `/api/agents/keys/enrolments/${e(id)}/approve`, { assertion }),
  declineEnrolment: (id: string) => send<KeyEnrolment>('POST', `/api/agents/keys/enrolments/${e(id)}/decline`),
  // B28.471 — a fund request the owner's SDK or an assistant filed (Lens B28.73), opened from its approval link and decided
  // by the person signed in: approving funds the agent once, declining moves nothing.
  fundRequest: (id: string) => getJSON<AgentFundRequest>(`/api/fund-requests/${e(id)}`, { id: 'string', agent_id: 'string', amount_ulxc: 'number', status: 'string' }),
  // B28.478 — once the workspace holds a key, approving is signed over this challenge (Lens B50.67); decline never is.
  fundRequestChallenge: (id: string) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/fund-requests/${e(id)}/challenge`),
  decideFundRequest: (id: string, decision: 'approve' | 'decline', assertion?: PasskeyAssertion) =>
    decision === 'approve'
      ? send<AgentFundRequest>('POST', `/api/fund-requests/${e(id)}/approve`, assertion ? { assertion } : {})
      : send<AgentFundRequest>('POST', `/api/fund-requests/${e(id)}/decline`),
  // B55.54 — a recovery code, and a key back when every key of the workspace was removed (Lens B55.48).
  recoveryCodeChallenge: () => send<{ challenge: string; allow_credentials: string[] | null }>('POST', '/api/agents/keys/recovery-code/challenge'),
  newRecoveryCode: (assertion: PasskeyAssertion) => send<{ recovery_code: string }>('POST', '/api/agents/keys/recovery-code', { assertion }),
  waitingRecovery: () => getJSON<{ recovery: KeyRecovery | null }>('/api/agents/keys/recover'),
  recoverWithCode: (code: string, passkey: RecoveryPasskey) => send<RecoveredKey>('POST', '/api/agents/keys/recover', { code, passkey }),
  startRecovery: () => send<{ recovery: KeyRecovery }>('POST', '/api/agents/keys/recover/start'),
  cancelRecovery: () => send<{ recovery: KeyRecovery }>('POST', '/api/agents/keys/recover/cancel'),
  completeRecovery: (passkey: RecoveryPasskey) => send<RecoveredKey>('POST', '/api/agents/keys/recover/complete', { passkey }),
  // B55.16 — every active passkey and phone key by name (Lens B55.15); removing one needs no signature, and Lens
  // refuses the workspace's last key in its own words (409).
  approvalKeys: () => getJSON<{ keys: ApprovalKey[] | null }>('/api/agents/keys', { keys: 'list' }),
  removePasskey: (credentialID: string) => send<{ removed: boolean }>('DELETE', '/api/agents/passkeys', { credential_id: credentialID }),
  revokeDevice: (id: string) => send<DeviceKey>('POST', `/api/money/devices/${e(id)}/revoke`),
  // B28.68 — a lost phone locked out at once, its last key included, and the lockdown lifted after an identity check (Lens B41.116).
  lockdown: () => getJSON<Lockdown>('/api/money/lockdown', { active: 'boolean' }),
  lockOut: (deviceIDs: string[], reason: string) => send<Lockdown>('POST', '/api/money/lockdown', { device_ids: deviceIDs, reason }),
  liftLockdown: () => send<{ active: boolean }>('POST', '/api/money/lockdown/lift'),
  /** B54.34 — approving with always_allow signs that allowance too, so the challenge is asked for with it (Lens B54.29). */
  approvalChallenge: (approvalID: string, alwaysAllow?: PayeeAllowance) =>
    send<{ challenge: string; allow_credentials: string[] | null }>(
      'POST',
      `/api/agents/approvals/${e(approvalID)}/challenge`,
      alwaysAllow ? { always_allow: alwaysAllow } : undefined,
    ),
  pushPublicKey: () => getJSON<{ public_key: string }>('/api/agents/push/public-key', { public_key: 'string' }),
  subscribePush: (sub: PushSubscriptionBody) => send<{ endpoint: string }>('POST', '/api/agents/push/subscriptions', sub),
  // B22.10 — money between owners (Lens B22.1, B22.3, B22.4, B22.5).
  capabilities: () => getJSON<{ capabilities: WalletCapability[] | null }>('/api/wallets/capabilities', { capabilities: 'list' }),
  // B30.116 — the owner's verification levels (Lens B30.4).
  // B65.2 — returnTo names the page the identity partner sends the person back to (Lens B65.1); none is Settings.
  verification: (returnTo?: CheckReturn) =>
    getJSON<WorkspaceVerification>(returnTo ? `/api/verification?return_to=${returnTo}` : '/api/verification', { level: 'string', live_level: 'string', checks: 'list' }),
  verify: ({ kind, ...body }: VerificationBody) => send<VerificationAnswer>('POST', VERIFY_PATH[kind], body),
  // B30.103 — each capability's terms (Lens B30.9), and each agent's Know Your Agent credential (Lens B30.5).
  terms: () => getJSON<{ terms: WorkspaceTerms[] | null }>('/api/terms', { terms: 'list' }),
  termsFor: (capability: string) =>
    getJSON<WorkspaceTerms>(`/api/terms/${e(capability)}`, { capability: 'string', version: 'number', body: 'string' }),
  acceptTerms: (capability: string, version: number) =>
    send<{ acceptance: TermsAcceptance }>('POST', `/api/terms/${e(capability)}/accept`, { version }),
  credential: (id: string) => getSaid<KYACredential>(`/api/agents/${e(id)}/credential`),
  verifyCredential: (credential: string) => send<KYAVerification>('POST', '/api/kya/verify', { credential }),
  address: (address: string) => getJSON<WalletAddress>(`/api/wallets/address/${e(address)}`, { wallet_id: 'string', name: 'string' }),
  setHandle: (id: string, handle: string) => send<WalletAddress>('PUT', `/api/agents/${e(id)}/handle`, { handle }),
  send: (id: string, to: string, amount_ulxc: number, memo: string) =>
    send<AgentTransfer>('POST', `/api/agents/${e(id)}/send`, { to, amount_ulxc, memo }),
  request: (id: string, from: string, amount_ulxc: number, memo: string) =>
    send<MoneyRequest>('POST', `/api/agents/${e(id)}/requests`, { from, amount_ulxc, memo }),
  transfers: (id: string) => getJSON<{ transfers: AgentTransfer[] | null }>(`/api/agents/${e(id)}/transfers`, { transfers: 'list' }),
  moneyRequests: () => getJSON<{ requests: MoneyRequest[] | null }>('/api/wallets/requests', { requests: 'list' }),
  answerRequest: (rid: string, accept: boolean) =>
    send<MoneyRequest>('POST', `/api/wallets/requests/${e(rid)}/${accept ? 'accept' : 'decline'}`),
  // B28.23 — give back a transfer one of the workspace's agents received (Lens B22.3, B28.299).
  refundTransfer: (tid: string) => send<AgentTransfer>('POST', `/api/wallets/transfers/${e(tid)}/refund`),
  creditLine: async (): Promise<CreditLine | null> => {
    try {
      return await getJSON<CreditLine>('/api/wallets/credit-line', {
        limit_ulxc: 'number',
        used_ulxc: 'number',
        available_ulxc: 'number',
        invoices: 'array',
      })
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null
      throw err
    }
  },
  loans: () => getJSON<{ loans: Loan[] | null }>('/api/wallets/loans', { loans: 'list' }),
  offerLoan: (id: string, body: LoanOffer) => send<Loan>('POST', `/api/agents/${e(id)}/loans`, body),
  acceptLoan: (lid: string) => send<Loan>('POST', `/api/wallets/loans/${e(lid)}/accept`),
  declineLoan: (lid: string) => send<Loan>('POST', `/api/wallets/loans/${e(lid)}/decline`),
  withdrawLoan: (lid: string) => send<{ status: string }>('POST', `/api/wallets/loans/${e(lid)}/withdraw`),
  // B22.12 — escrow, pots, simulated investing and cash-out (Lens B22.6, B22.7, B22.8, B22.9).
  escrows: () => getJSON<{ escrows: Escrow[] | null }>('/api/wallets/escrows', { escrows: 'list' }),
  payIntoEscrow: (id: string, body: { to: string; amount_ulxc: number; release_at: string; memo: string }) =>
    send<Escrow>('POST', `/api/agents/${e(id)}/escrows`, body),
  confirmEscrow: (eid: string) => send<Escrow>('POST', `/api/wallets/escrows/${e(eid)}/confirm`),
  disputeEscrow: (eid: string, reason: string) => send<Escrow>('POST', `/api/wallets/escrows/${e(eid)}/dispute`, { reason }),
  pots: (id: string) => getJSON<{ pots: Pot[] | null }>(`/api/agents/${e(id)}/pots`, { pots: 'list' }),
  createPot: (id: string, body: { name: string; kind: Pot['kind']; target_ulxc: number; locked_until: string | null }) =>
    send<Pot>('POST', `/api/agents/${e(id)}/pots`, body),
  movePot: (id: string, pid: string, dir: 'in' | 'out', amount_ulxc: number, key: string) =>
    dir === 'in'
      ? send<Pot>('POST', `/api/agents/${e(id)}/pots/${e(pid)}/in`, { amount_ulxc }, { 'Idempotency-Key': key })
      : send<Pot>('POST', `/api/agents/${e(id)}/pots/${e(pid)}/out`, { amount_ulxc }, { 'Idempotency-Key': key }),
  lockPot: (id: string, pid: string, locked_until: string | null) => send<Pot>('PUT', `/api/agents/${e(id)}/pots/${e(pid)}/lock`, { locked_until }),
  quotes: () => getJSON<SimQuotes>('/api/wallets/quotes', { quotes: 'list' }),
  portfolios: (id: string) => getJSON<{ portfolios: Portfolio[] | null; notice: string }>(`/api/agents/${e(id)}/portfolios`, {
      portfolios: 'list',
    }),
  openPortfolio: (id: string, name: string, cash_uusd: number) => send<Portfolio>('POST', `/api/agents/${e(id)}/portfolios`, { name, cash_uusd }),
  placeOrder: (id: string, pfid: string, body: SimOrderInput) => send<SimOrder>('POST', `/api/agents/${e(id)}/portfolios/${e(pfid)}/orders`, body),
  cancelOrder: (id: string, pfid: string, oid: string) =>
    send<SimOrder>('POST', `/api/agents/${e(id)}/portfolios/${e(pfid)}/orders/${e(oid)}/cancel`),
  cashOuts: () => getJSON<{ cash_outs: CashOut[] | null }>('/api/wallets/cash-outs', { cash_outs: 'list' }),
  // B28.67 — a cash-out is signed with a passkey or the phone's key over Lens B28.339's challenge for that amount and destination.
  cashOutChallenge: (id: string, amount_ulxc: number, destination: string) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/agents/${e(id)}/cash-out-challenge`, { amount_ulxc, destination }),
  requestCashOut: (id: string, amount_ulxc: number, destination: string, assertion?: PasskeyAssertion) =>
    send<CashOut>('POST', `/api/agents/${e(id)}/cash-outs`, { amount_ulxc, destination, assertion }),
  // B30.97 — invoices from an agent's currency account and their pay page (Lens B30.20), and the accounts they are paid into (B30.13).
  moneyAccounts: () => getJSON<{ accounts: CurrencyAccount[] | null }>('/api/money/accounts', { accounts: 'list' }),
  openMoneyAccount: (currency: string, agent_id: string) => send<CurrencyAccount>('POST', '/api/money/accounts', { currency, agent_id }),
  invoices: () => getJSON<{ invoices: Invoice[] | null }>('/api/money/invoices', { invoices: 'list' }),
  createInvoice: (body: InvoiceRequest) => send<Invoice>('POST', '/api/money/invoices', body),
  sendInvoice: (id: string) => send<Invoice>('POST', `/api/money/invoices/${e(id)}/send`),
  voidInvoice: (id: string) => send<Invoice>('POST', `/api/money/invoices/${e(id)}/void`),
  payInvoiceByAgent: (token: string, agent_id: string) => send<PaidInvoice>('POST', `/api/money/pay/${e(token)}/agent`, { agent_id }),
  // B30.96 — the Pay screen: saved payees (Lens B30.16), payments out (B30.17), mandates (B30.19) and bulk payouts (B30.21).
  payees: () => getJSON<{ payees: OutsidePayee[] | null }>('/api/money/payees', { payees: 'list' }),
  createPayee: (body: PayeeRequest) => send<OutsidePayee>('POST', '/api/money/payees', body),
  payeeChallenge: (id: string) => send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/money/payees/${e(id)}/challenge`),
  confirmPayee: (id: string, assertion: PasskeyAssertion) => send<OutsidePayee>('POST', `/api/money/payees/${e(id)}/confirm`, { assertion }),
  /** B41.11 — the owner's passkey says they called the new payee on a number they already had: its cooling-off ends. */
  payeeCalledChallenge: (id: string) => send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/money/payees/${e(id)}/called/challenge`),
  confirmPayeeCalled: (id: string, assertion: PasskeyAssertion) => send<OutsidePayee>('POST', `/api/money/payees/${e(id)}/called`, { assertion }),
  /** B41.12 — changing a payee's bank details is signed over a challenge for exactly the new details; every payment to it is then held for 24 hours. */
  payeeDetailsChallenge: (id: string, details: PayeeDetails) =>
    send<{ challenge: string; allow_credentials: string[] | null; notice: string }>('POST', `/api/money/payees/${e(id)}/details/challenge`, details),
  changePayeeDetails: (id: string, details: PayeeDetails, assertion: PasskeyAssertion) =>
    send<OutsidePayee>('POST', `/api/money/payees/${e(id)}/details`, { ...details, assertion }),
  payments: () => getJSON<{ payments: OutsidePayment[] | null }>('/api/money/payments', { payments: 'list' }),
  // B41.7 — one search box across agents, payees, payments, bills, invoices, rules and listings (Lens B41.107).
  search: (q: string) => getJSON<SearchResults>(`/api/money/search?q=${e(q)}`, { groups: 'list' }),
  /** B54.35 — the challenge a person's payment is signed over, naming exactly this payment (Lens B54.33). */
  paymentChallenge: (body: OutsidePaymentRequest) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', '/api/money/payments/challenge', body),
  payOutside: (body: OutsidePaymentRequest, assertion?: PasskeyAssertion) =>
    send<OutsidePayment>('POST', '/api/money/payments', assertion ? { ...body, assertion } : body),
  // B61.33 — Pay, to a person on Talyvor (BFF B61.33, Lens B61.32): find answers their shown name and nothing else, or
  // Lens's one answer for nobody found; a payment is signed over its own challenge and paid once under its key.
  findPerson: (to: string) => send<FoundPerson>('POST', '/api/money/people/find', { to }),
  // B61.93 — how the signed-in person is found on Talyvor (BFF B61.93, Lens B61.32): their Talyvor name and the three
  // switches, each off until they press it; a refused name comes back in Lens's words.
  personFinding: () => getSaid<PersonFinding>('/api/people/finding').then(asFinding),
  changePersonFinding: (change: PersonFindingChange) => send<PersonFinding>('POST', '/api/people/finding', change).then(asFinding),
  personPaymentChallenge: (body: PersonPaymentRequest) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', '/api/money/people/pay/challenge', body),
  payPerson: (body: PersonPaymentRequest, assertion?: PasskeyAssertion) =>
    send<PersonPayment>('POST', '/api/money/people/pay', assertion ? { ...body, assertion } : body),
  // B40.35 — payees and permission mandates an assistant asked for, saved or signed only by the person.
  assistantRequests: () => getJSON<{ requests: AssistantRequest[] | null }>('/api/money/assistant-requests', { requests: 'list' }),
  dismissAssistantRequest: (id: string) => send<void>('POST', `/api/money/assistant-requests/${e(id)}/dismiss`),
  prepareAssistantMandate: (id: string) =>
    send<{ canonical: string; challenge: string; allow_credentials: string[] | null }>('POST', `/api/money/assistant-requests/${e(id)}/prepare`),
  signAssistantMandate: (id: string, canonical: string, assertion: PasskeyAssertion) =>
    send<unknown>('POST', `/api/money/assistant-requests/${e(id)}/sign`, { canonical, assertion }),
  // B40.9 — a prepared request (Lens B40.3) and its one approval with a passkey over the statement Lens writes (B40.5).
  /** B40.12 — a payment Chat prepared, from voice or typed, for the person to approve; nothing is paid here. */
  prepareRequest: (body: { voice: boolean; items: { payee_id: string; currency: string; amount_minor: number; reference: string }[] }, key: string) =>
    send<PaymentRequest>('POST', '/api/money/payment-requests', body, { 'Idempotency-Key': key }),
  paymentRequest: (id: string) => getSaid<PaymentRequest>(`/api/money/payment-requests/${e(id)}`),
  /** B55.10 — every prepared request still waiting for the person (Lens B40.39; an expired one is left out, B55.9). */
  pendingPaymentRequests: () =>
    getJSON<{ requests: PaymentRequest[] | null }>('/api/money/payment-requests?status=pending_approval', { requests: 'list' }),
  /** B57.149 — the prepared requests approved, cancelled or expired, newest decision first (Lens B57.148). */
  decidedPaymentRequests: () =>
    getJSON<{ requests: PaymentRequest[] | null }>('/api/money/payment-requests?status=decided', { requests: 'list' }),
  /** B41.3 — `reason` is why ticked items flagged a duplicate or changed bank details are paid; Lens signs it into the statement. */
  requestApproval: (id: string, positions: number[], reason = '') =>
    send<{ statement: string; challenge: string; allow_credentials: string[] | null }>('POST', `/api/money/payment-requests/${e(id)}/approval`,
      reason ? { positions, reason } : { positions }),
  approveRequest: (id: string, statement: string, assertion: PasskeyAssertion) =>
    send<PaymentRequest>('POST', `/api/money/payment-requests/${e(id)}/approve`, { statement, assertion }),
  /** B45.2 — declined: Lens cancels the request and pays none of it. */
  cancelRequest: (id: string) => send<PaymentRequest>('POST', `/api/money/payment-requests/${e(id)}/cancel`),
  mandates: () => getJSON<{ granted: Mandate[] | null; received: Mandate[] | null }>('/api/money/mandates', { granted: 'list', received: 'list' }),
  /** B55.56 — the challenge the owner's grant, or approval of an agent's request, is signed over (Lens B55.24). */
  mandateChallenge: (body: { grant: MandateGrant } | { mandate_id: string }) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', '/api/money/mandates/challenge', body),
  grantMandate: (grant: MandateGrant, assertion?: PasskeyAssertion) =>
    send<Mandate>('POST', '/api/money/mandates', assertion ? { grant, assertion } : { grant }),
  approveMandate: (id: string, assertion?: PasskeyAssertion) =>
    send<Mandate>('POST', `/api/money/mandates/${e(id)}/approve`, assertion ? { assertion } : {}),
  declineMandate: (id: string) => send<Mandate>('POST', `/api/money/mandates/${e(id)}/decline`),
  /** B55.40 — the mandates an agent's own key asked for, waiting for the owner on Approvals; each pulls nothing until approved. */
  requestedMandates: () =>
    getJSON<{ granted: Mandate[] | null; received: Mandate[] | null }>('/api/money/mandates?status=requested', { granted: 'list', received: 'list' }),
  revokeMandate: (id: string) => send<Mandate>('POST', `/api/money/mandates/${e(id)}/revoke`),
  // B55.28 — where this workspace is paid its earnings (Lens B46.11), what it made or was paid, and a room's payout.
  payoutDetails: () => getJSON<{ payout_details: PayoutDetails[] | null }>('/api/money/payout-details', { payout_details: 'list' }),
  savePayoutDetails: (body: PayoutDetailsRequest) => send<PayoutDetails>('PUT', '/api/money/payout-details', body),
  earningsPayouts: () => getJSON<{ payouts: EarningsPayout[] | null }>('/api/money/earnings-payouts', { payouts: 'list' }),
  /** The room's wallet pays its members by the room's terms, once under key however many times it is sent. */
  /** B68.70 — the challenge a Room's payout is signed over: the same body and Idempotency-Key as the payout (Lens B68.69). */
  roomPayoutChallenge: (roomID: string, body: RoomPayoutRequest, key: string) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/rooms/${e(roomID)}/payouts/challenge`, body, { 'Idempotency-Key': key }),
  payOutRoom: (roomID: string, body: RoomPayoutRequest, key: string, assertion?: PasskeyAssertion) =>
    send<{ agreement: string; payouts: EarningsPayout[] | null }>('POST', `/api/rooms/${e(roomID)}/payouts`, assertion ? { ...body, assertion } : body, {
      'Idempotency-Key': key,
    }),
  /** B68.45 — a group's pot as one of the room's members reads it (Lens B68.41): what it holds and who added what, never a balance. */
  roomPot: (roomID: string) => getSaid<RoomPotView>(`/api/rooms/${e(roomID)}/pot`),
  /** B68.45 — the challenge an add to the pot is signed over: pay-a-person's, over the same fields (Lens B68.41). */
  roomPotAddChallenge: (roomID: string, body: RoomPotAddRequest) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/rooms/${e(roomID)}/pot/add/challenge`, body),
  addToRoomPot: (roomID: string, body: RoomPotAddRequest, assertion?: PasskeyAssertion) =>
    send<{ payment: PersonPayment; split_line: string }>('POST', `/api/rooms/${e(roomID)}/pot/add`, assertion ? { ...body, assertion } : body),
  /** B68.45 — the pot's owner pays each payer back their part of what is left, once under key. */
  returnRoomPot: (roomID: string, key: string) =>
    send<RoomPotReturn>('POST', `/api/rooms/${e(roomID)}/pot/return`, { close: false }, { 'Idempotency-Key': key }),
  payouts: () => getJSON<{ payouts: PayoutBatch[] | null }>('/api/money/payouts', { payouts: 'list' }),
  payout: (id: string) => getSaid<PayoutBatch>(`/api/money/payouts/${e(id)}`),
  /** The CSV as the person chose it, under one Idempotency-Key: Lens parses and validates every row. */
  uploadPayouts: async (csv: string, key: string) => {
    const res = await fetch('/api/money/payouts', { method: 'POST', headers: { 'Content-Type': 'text/csv', Accept: 'application/json', 'Idempotency-Key': key }, body: csv })
    if (!res.ok) {
      let sentence = ''
      try {
        sentence = ((await res.json()) as { error?: string }).error ?? ''
      } catch {
        // a body that is not JSON carries no sentence
      }
      throw new AgentBankError(res.status, '/api/money/payouts', sentence)
    }
    return (await res.json()) as PayoutBatch
  },
  /** B58.6 — the challenge approving a batch is signed over, naming it as it stands: its id, its rows and its totals (Lens B58.5). */
  payoutChallenge: (id: string) =>
    send<{ challenge: string; allow_credentials: string[] | null; payout: { id: string; rows_total: number; rows_valid: number; totals_minor: Record<string, number> | null } }>(
      'POST', `/api/money/payouts/${e(id)}/approve/challenge`),
  approvePayout: (id: string, assertion?: PasskeyAssertion) =>
    send<PayoutBatch>('POST', `/api/money/payouts/${e(id)}/approve`, assertion ? { assertion } : {}),
  // B41.1 — the bills inbox (Lens B41.101): an invoice uploaded as it is, read into a bill; created is false when it was there already.
  bills: () => getJSON<{ bills: Bill[] | null }>('/api/money/bills', { bills: 'list' }),
  uploadBill: async (file: File) => {
    const path = `/api/money/bills?source=upload&filename=${e(file.name)}`
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', Accept: 'application/json' }, body: file })
    if (!res.ok) {
      let sentence = ''
      try {
        sentence = ((await res.json()) as { error?: string }).error ?? ''
      } catch {
        // a body that is not JSON carries no sentence
      }
      throw new AgentBankError(res.status, '/api/money/bills', sentence)
    }
    return { bill: (await res.json()) as Bill, created: res.status === 201 }
  },
  /** B41.2 — the ticked bills as one payment request (Lens B41.102), for one approval on /approve/<id>; nothing is paid here. */
  payBills: (billIDs: string[], key: string) => send<PaymentRequest>('POST', '/api/money/bills/pay', { bill_ids: billIDs }, { 'Idempotency-Key': key }),
  // B59.19 — Instant transfer, for a Hybrid account (Lens B59.14 to B59.17): a quote locked for 30 seconds, the send from an
  // agent's account under a key a retry sends again, and the receipt.
  instantQuote: (body: InstantQuoteRequest) => send<InstantQuote>('POST', '/api/money/instant-transfers/quote', body),
  instantSend: (agentID: string, body: InstantSend, key: string) =>
    send<InstantTransfer>('POST', `/api/agents/${e(agentID)}/instant-transfers`, body, { 'Idempotency-Key': key }),
  instantTransfer: (id: string) =>
    getJSON<InstantTransfer>(`/api/money/instant-transfers/${e(id)}`, { id: 'string', status: 'string', beneficiary_name: 'string', send_minor: 'number' }),
  // B59.53 — Wallets (BFF B59.52, Lens B17.255 and B59.51): Sandbox money into a company account, a withdrawal to a bank of
  // the owner's own and a conversion between the two sides, each once under its key and the last two signed over a challenge.
  walletTopUp: (accountID: string, amount_minor: number, key: string) =>
    send<unknown>('POST', `/api/money/accounts/${e(accountID)}/top-up`, { amount_minor }, { 'Idempotency-Key': key }),
  // B61.84 — Add money and Take back (BFF B61.84, Lens B61.66): between the company's account and the agent's account
  // accountID, in its currency, now, once under its key.
  agentFunding: (accountID: string, direction: 'to_agent' | 'to_company', amount_minor: number, key: string) =>
    send<AgentFundingMove>('POST', `/api/money/accounts/${e(accountID)}/funding`, { direction, amount_minor }, { 'Idempotency-Key': key }),
  // B28.75 — Sandbox agent (BFF B28.75, Lens B28.345): one agent marked sandbox, owned by the person signed in, holding
  // amount_minor of Sandbox money in its account in currency, once under its key.
  sandboxAgent: (currency: string, amount_minor: number, key: string) =>
    send<{ agent: Agent; account: CurrencyAccount }>('POST', '/api/money/sandbox-agent', { currency, amount_minor }, { 'Idempotency-Key': key }),
  walletWithdrawChallenge: (accountID: string, body: WithdrawalRequest, key: string) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/money/accounts/${e(accountID)}/withdraw/challenge`, body, { 'Idempotency-Key': key }),
  walletWithdraw: (accountID: string, body: WithdrawalRequest, key: string, assertion?: PasskeyAssertion) =>
    send<OutsidePayment>('POST', `/api/money/accounts/${e(accountID)}/withdraw`, { ...body, assertion }, { 'Idempotency-Key': key }),
  sideConvertQuote: (body: { sell_currency: string; buy_currency: string; sell_minor: number }) => send<SideConversion>('POST', '/api/money/convert/quote', body),
  sideConvertChallenge: (quote_id: string, key: string) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', '/api/money/convert/challenge', { quote_id }, { 'Idempotency-Key': key }),
  sideConvert: (quote_id: string, key: string, assertion?: PasskeyAssertion) =>
    send<SideConversion>('POST', '/api/money/convert', { quote_id, assertion }, { 'Idempotency-Key': key }),
}

/** B59.53 — a withdrawal from a company account to a bank saved as the owner's own (Lens economy.Withdrawal). */
export interface WithdrawalRequest {
  payee_id: string
  amount_minor: number
}

/** B59.53 — Lens economy.Conversion between the company's two sides (B59.51): sell_minor leaves, the fee (margin) included. */
export interface SideConversion {
  id: string
  sell_minor: number
  sell_currency: string
  margin_minor: number
  buy_minor: number
  buy_currency: string
  /** what the owner gets, the margin taken, in whole units */
  rate: string
  status: string
  expires_at: string
}

/** B59.19 — who an Instant transfer pays (Lens economy.InstantTo…): a Talyvor account, an outside wallet or a bank account. */
export type InstantTo = 'talyvor_account' | 'wallet' | 'bank_account'

/** Lens economy.InstantQuoteRequest (B59.14): every amount in minor units. A bank account names its country. */
export interface InstantQuoteRequest {
  send_minor: number
  send_currency: string
  receive_currency: string
  to: InstantTo
  country: string
}

/** Lens economy.InstantQuote (B59.14), locked until expires_at. send_minor includes the fee; receive_minor is what arrives. */
export interface InstantQuote {
  id: string
  to: InstantTo
  country?: string
  send_minor: number
  send_currency: string
  fee_minor: number
  /** receive_currency per send_currency after the fee, in whole units */
  rate: string
  receive_minor: number
  receive_currency: string
  arrives_in_seconds: boolean
  /** the bank rail's real time when it does not land in seconds */
  arrives_within_seconds?: number
  expires_at: string
  created_at: string
}

/** B59.19 — a send against a quote: to a Talyvor account by its id, or to a saved payee (a wallet or a bank account). */
export interface InstantSend {
  quote_id: string
  to_account_id?: string
  to_payee_id?: string
}

/** Lens economy.InstantAmount. */
export interface InstantAmount {
  minor: number
  currency: string
}

/** Lens economy.InstantLeg: convert, move, then credit or payout; a direct bank payment has the payout alone. */
export interface InstantLeg {
  id: string
  leg: 'convert' | 'move' | 'credit' | 'payout'
  done: boolean
  entry_id?: string
  /** the provider's reference: the move leg's is the on-chain reference */
  partner_ref?: string
  conversion_ref?: string
  sell: InstantAmount
  buy: InstantAmount
}

/** Lens economy.InstantTransfer (B59.15): the receipt. */
export interface InstantTransfer {
  id: string
  agent_id: string
  from_account_id: string
  to_account_id?: string
  to_payee_id?: string
  to_address?: string
  beneficiary_name: string
  send_minor: number
  send_currency: string
  fee_minor: number
  receive_minor: number
  receive_currency: string
  rate: string
  arrives_in_seconds: boolean
  arrives_within_seconds?: number
  status: 'sent' | 'converted' | 'on_its_way' | 'received' | 'reversed'
  legs: InstantLeg[] | null
  failed_leg?: string
  failure?: string
  reversal_entry_ids?: string[] | null
  created_at: string
  updated_at: string
}

/** What a schedule asks for: a payment to another agent or a listing in µLXC, or (B30.18) a standing order to a saved outside payee. */
export interface ScheduleRequest {
  to_agent_id: string
  to_listing_id: string
  to_payee_id?: string
  amount_ulxc: number
  amount_minor?: number
  currency?: string
  memo: string
  every: AgentSchedule['every']
  first_run_at?: string
  end_at?: string
  /** B48.57 — USDC out of the agent's crypto wallet to a 0x address, name.eth or saved name, on network (Lens B48.13). */
  to_crypto?: string
  network?: string
}

/** B28.77 — what an edit changes on a schedule (Lens B28.347's ScheduleEdit); a field left out is kept. */
export interface ScheduleEdit {
  to_agent_id?: string
  to_payee_id?: string
  amount_ulxc?: number
  amount_minor?: number
  memo?: string
  every?: AgentSchedule['every']
  next_run_at?: string
  end_at?: string
}

/** Lens economy.OutsidePayee (B30.16): a saved payee outside Talyvor, with what its bank said of the name. */
/** Lens economy.AgentWallet (B46.4): what the agent's wallet holds, and the details its partner gives for paying into it. */
export interface AgentMoneyWallet {
  account_id: string
  agent_id: string
  /** USDC, kept to six decimal places */
  asset: string
  partner: string
  balance_minor: number
  receive: { asset: string; holder?: string; iban?: string; bic?: string; network?: string; address?: string }
  /** TEST while the sandbox serves it: its details are made up and there is nothing to pay into */
  mode: 'TEST' | 'LIVE'
  notice?: string
  /** B48.1 — quoted with receive when they are the owner's details, not the wallet's own */
  payment_reference?: string
}

/** B48.18 — an agent is fiat, crypto or both, and owns one wallet of each kind it is (Lens B48.1). */
export type WalletKind = 'fiat' | 'crypto' | 'both'

/** Lens economy.AgentWallets: the agent's kind and its wallets, the fiat one first. */
export interface AgentWallets {
  agent_id: string
  wallet_kind: WalletKind
  fiat_currency?: string
  wallets: AgentMoneyWallet[]
}

export interface OutsidePayee {
  id: string
  name: string
  country: string
  sort_code?: string
  account_number?: string
  iban?: string
  bic?: string
  routing_number?: string
  /** exact_match, close_match (with suggested_name) or no_match */
  check: string
  suggested_name?: string
  checked_by: string
  checked_at: string
  /** a close or no match cannot be paid until the owner confirms it with a passkey */
  needs_confirmation: boolean
  confirmed_at?: string
  created_at: string
  /** B41.11 (Lens B41.111): until then a payment of more than 1,000 to this new payee waits, unless the owner confirms they called it */
  cooling_off_until?: string
  called_at?: string
  /** B41.12 (Lens B41.112): its bank details changed, so until held_until every payment to it is held; notice says what to do meanwhile */
  details_changed_at?: string
  held_until?: string
  notice?: string
  /** set while screening holds the payee for an operator */
  screening?: string
  /** B59.19 — a payee paid at a wallet: its network and address (Lens B46); none for a bank account */
  network?: string
  address?: string
  /** B59.53 — a bank of the owner's own, the one Wallets withdraws to (Lens B59.51) */
  own?: boolean
}

/** Lens economy.PermissionMandateTerms (B40.2), as an assistant drafted them, so any part may be missing: amounts are minor units by currency. */
export interface MandateTerms {
  clients: string[]
  scope: { payees?: string[] | null; payee_categories?: string[] | null; sellers?: string[] | null; rooms?: string[] | null; currencies?: string[] | null }
  limits?: { per_payment?: Record<string, number> | null; per_day?: Record<string, number> | null; per_month?: Record<string, number> | null; batch_total?: Record<string, number> | null; payments_per_hour?: number }
  requires_approval_above?: Record<string, number> | null
  new_payee: { policy: string; cooling_off_hours?: number }
  expires_at: string
}

/** Lens economy.PaymentRequest (B40.3): each item auto, needs_approval or blocked, with the rule that decided it. */
export interface PaymentRequest {
  id: string
  /** pending_approval | auto | blocked | approved | cancelled | expired */
  status: string
  summary: string
  client: string
  agent_id?: string
  /** B45.25 — an outside agent's request carries who Talyvor takes it to be: Lens's agentsig.Result (B45.24, B45.29). */
  agent_trust?: AgentTrust
  totals: Record<string, number>
  items: PaymentRequestItem[]
  created_at: string
  /** B57.148 — when it was approved, cancelled or expired; only a decided request carries it. */
  decided_at?: string
  /** B57.161 — how it was decided, in Lens's words: Approved and paid, Approved, Declined or Expired. */
  decision?: string
}

/** Lens agentsig.Result: verified — the signing domain belongs to a business Talyvor checked; signed — only the domain is known. */
export interface AgentTrust {
  level: 'verified' | 'signed' | 'unverified'
  label?: string
  domain?: string
  business?: string
}

export interface PaymentRequestItem {
  position: number
  payee_id: string
  payee_name: string
  listing_id?: string
  currency: string
  amount_minor: number
  reference: string
  /** auto | needs_approval | blocked */
  decision: string
  reason: string
  rule?: string
  /** The payment out that paid it, once one did. */
  payment_id?: string
  pay_status?: string
  pay_detail?: string
  /** B41.3 (Lens B41.103) — duplicate | bank_details_changed | first_payment | unusual_amount, each with Lens's words. */
  flags?: { code: string; detail: string }[]
}

/** Lens economy.ApprovalStatement (B40.5): exactly what the passkey signs. */
export interface ApprovalStatement {
  request_id: string
  items: { position: number; payee_id: string; currency: string; amount_minor: number; reference: string; overrides?: string[] }[]
  totals: Record<string, number>
  /** B41.3 — why the flagged items it overrides are approved. */
  reason?: string
  expires_at: string
}

/** B40.35 — what an assistant asked for that only the person may do (BFF mcp_drafts.go). */
export type AssistantRequest = { id: string; assistant: string; created_at: string; status: string } & (
  | { kind: 'payee'; details: PayeeRequest }
  | { kind: 'mandate'; details: MandateTerms }
  | { kind: 'plan'; details: RecurringPlan }
)

/** B45.37 — Lens economy.RecurringPlan (B45.13): standing orders that run once the person signs their mandate. */
export interface RecurringPlan {
  id: string
  /** awaiting_signature | signed */
  status: string
  schedules: (AgentSchedule & { awaiting_signature?: boolean })[]
  /** canonical is the mandate's terms, MandateTerms as JSON: exactly what the passkey signs */
  mandate: { id: string; canonical: string; challenge: string; credential_ids: string[] | null }
  created_at: string
}

export interface PayeeRequest {
  name: string
  country: string
  sort_code?: string
  account_number?: string
  iban?: string
  bic?: string
  routing_number?: string
  /** B59.53 — a bank of the owner's own, the one Wallets withdraws to (Lens B59.51) */
  own?: boolean
}

/** B41.12 — a payee's new bank details: one set, as a payee is saved with. */
export type PayeeDetails = Omit<PayeeRequest, 'name'>

/** Lens economy.OutsidePayment (B30.17): money sent to a saved payee through the account partner. */
export interface OutsidePayment {
  id: string
  account_id: string
  agent_id?: string
  payee_id: string
  payee_name: string
  amount_minor: number
  currency: string
  funding: string
  reference: string
  idempotency_key: string
  /** pending | sent | completed | failed | returned */
  status: string
  detail?: string
  created_at: string
  updated_at: string
}

export interface OutsidePaymentRequest {
  account_id: string
  payee_id: string
  amount_minor: number
  currency: string
  reference: string
  idempotency_key: string
}

/** B61.33 — Lens economy.FoundPerson: a person on Talyvor as a lookup shows them, by their shown name only. */
export interface FoundPerson {
  shown_name: string
}

/** B61.33 — a payment to a person as the Pay screen sends it (Lens cmd/lens personPaymentBody), funding left to Lens. */
export interface PersonPaymentRequest {
  /** the Talyvor name, phone number or email typed */
  to: string
  amount_minor: number
  currency: string
  /** the account's own account it leaves, in that currency */
  account_id: string
  note: string
  idempotency_key: string
}

/** B68.45 — an add to a group's pot: pay-a-person's payment without its to, since Lens pays the pot's owner (Lens B68.41). */
export type RoomPotAddRequest = Omit<PersonPaymentRequest, 'to'>

/** B68.45 — what a pot holds (Lens economy.PotHeld). */
export interface RoomPotHeld {
  test_minor: number
  live_minor: number
}

/** B68.45 — one add to a pot, or one return from it, as the group sees it: who, how much, when. Never a balance. */
export interface RoomPotShare {
  kind: 'add' | 'return'
  /** the payer's shown name */
  payer: string
  mine: boolean
  amount_minor: number
  currency: string
  funding: string
  entry_id: string
  returned?: boolean
  created_at: string
}

/** B68.45 — GET /api/rooms/{id}/pot (Lens B68.41): the pot, what it holds and who added what. */
export interface RoomPotView {
  pot: {
    room_id: string
    currency: string
    goal_minor: number
    split: 'equal' | 'set'
    split_line: string
    /** the caller owns the pot: only they return it */
    owner: boolean
    closed_at?: string
    created_at: string
  }
  held: RoomPotHeld
  shares: RoomPotShare[] | null
  /** what is no one's share; the owner's only */
  remainder?: RoomPotHeld
}

/** B68.45 — what a return paid each payer, and what stayed in the room's wallet. */
export interface RoomPotReturn {
  returned: RoomPotShare[] | null
  remainder: RoomPotHeld
  replayed?: boolean
}

/** B61.33 — Lens economy.PersonPayment: one payment to a person, as the sender sees it. */
export interface PersonPayment {
  id: string
  to_shown_name: string
  from_account_id: string
  amount_minor: number
  currency: string
  funding: string
  note?: string
  idempotency_key: string
  created_at: string
}

/** Lens economy.MandateGrant (B30.19): on an agent's account, to a Talyvor company or an outside business with a saved payee. */
export interface MandateGrant {
  account_id: string
  payee_workspace_id: string
  payee_business_id: string
  payee_id: string
  payee_name: string
  max_per_pull_minor: number
  max_per_month_minor: number
  expires_at: string
}

/** Lens economy.Mandate (B30.19). */
export interface Mandate {
  id: string
  agent_id: string
  account_id: string
  currency: string
  payee_workspace_id?: string
  payee_business_id?: string
  payee_name: string
  payee_id?: string
  max_per_pull_minor: number
  max_per_month_minor: number
  pulled_this_month_minor: number
  expires_at: string
  /** requested (an agent's own key asked; B55.24) | active | revoked | expired | declined */
  status: string
  revoked_at?: string
  approved_at?: string
  declined_at?: string
  created_at: string
  /** an outside business's key, answered once, when granted */
  pull_key?: string
}

/** Lens economy.PayoutRow (B30.21): one line of a batch, valid or invalid at upload, then its payment's state. */
export interface PayoutRow {
  line: number
  payee_id: string
  payee_name?: string
  amount_minor: number
  currency: string
  reference: string
  status: string
  payment_id?: string
  detail?: string
}

/** Lens economy.Bill (B41.101): an invoice the workspace received; the printed bank details are shown, never paid on their own. */
export interface Bill {
  id: string
  source: string
  filename?: string
  supplier: string
  invoice_number: string
  amount_minor: number
  currency: string
  /** YYYY-MM-DD */
  due_date?: string
  sort_code?: string
  account_number?: string
  iban?: string
  bic?: string
  routing_number?: string
  payee_id?: string
  /** matched | bank_details_differ | new_payee */
  payee_match: string
  /** due | paid */
  status: string
  /** the fields reading the invoice could not find */
  missing: string[] | null
  created_at: string
}

/** Lens economy.PayoutBatch (B30.21): rows only when one batch is read. */
/** Lens economy.PayoutDetails — where the workspace is paid in one asset; status pending, verified or failed. */
export interface PayoutDetails {
  asset: 'USD' | 'GBP' | 'EUR' | 'USDC'
  holder: string
  iban?: string
  bic?: string
  network?: string
  address?: string
  status: 'pending' | 'verified' | 'failed'
  updated_at: string
}

export type PayoutDetailsRequest =
  | { asset: 'USD' | 'GBP' | 'EUR'; holder: string; iban: string; bic: string }
  | { asset: 'USDC'; holder: string; network: 'base'; address: string }

/** Lens economy.EarningsPayout — one recipient's part of a sale, a room's split or a royalty, in minor units. */
export interface EarningsPayout {
  id: string
  kind: string
  /** "room:{roomID}:{key}" for a room's payout */
  source: string
  recipient_workspace_id: string
  share_bps?: number
  amount_minor: number
  currency: string
  status: 'held' | 'pending' | 'completed' | 'failed' | 'returned'
  detail?: string
  created_at: string
}

/** POST /api/rooms/{id}/payouts — shares, in basis points by member workspace, only when the owner decides the split. */
export interface RoomPayoutRequest {
  amount_minor: number
  currency: string
  shares?: Record<string, number>
}

export interface PayoutBatch {
  id: string
  agent_id?: string
  funding: string
  /** awaiting_approval | approved | … */
  status: string
  rows?: PayoutRow[] | null
  rows_total: number
  rows_valid: number
  rows_invalid: number
  totals_minor: Record<string, number> | null
  approved_by?: string
  approved_at?: string
  created_at: string
}

/** Lens economy.Escrow (B22.6): credits held between a paying and a paid agent. */
export interface Escrow {
  id: string
  payer_workspace_id: string
  payer_agent_id: string
  payee_workspace_id: string
  payee_agent_id: string
  amount_ulxc: number
  memo?: string
  class: 'GREEN' | 'AMBER'
  test_funded_ulxc: number
  release_at: string
  status: 'held' | 'disputed' | 'released' | 'returned'
  created_at: string
  decided_at?: string
  events: { kind: 'held' | 'disputed' | 'released' | 'returned'; actor: 'payer' | 'deadline' | 'operator'; operator?: string; detail?: string; at: string }[]
}

/** Lens economy.Pot (B22.7): credits an agent set aside. */
export interface Pot {
  id: string
  agent_id: string
  name: string
  kind: 'goal' | 'budget' | 'reserve'
  target_ulxc?: number
  locked_until?: string
  balance_ulxc: number
  created_at: string
}

/** Lens economy.Quotes (B22.8): every instrument the simulator trades, in US dollars per unit. */
export interface SimQuotes {
  simulated: boolean
  market_data: string
  rate_date?: string
  quotes: { instrument: string; price_usd: string; rate_date: string }[] | null
}

/** What an order asks for (Lens economy.SimOrderInput). Never a mode: every order here is simulated. */
export interface SimOrderInput {
  instrument: string
  side: 'buy' | 'sell'
  type: 'market' | 'limit'
  quantity_micros: number
  limit_price_usd?: string
}

/** Lens economy.SimOrder (B22.8). */
export interface SimOrder extends SimOrderInput {
  id: string
  portfolio_id: string
  status: 'open' | 'filled' | 'cancelled' | 'rejected'
  fill_price_usd?: string
  fill_rate_date?: string
  cash_uusd: number
  reason?: string
  simulated: boolean
  created_at: string
  decided_at?: string
}

/** Lens economy.Portfolio (B22.8): simulated US dollars and positions, valued at the quotes. */
export interface Portfolio {
  id: string
  agent_id: string
  name: string
  simulated: boolean
  notice: string
  market_data: string
  rate_date?: string
  starting_cash_uusd: number
  cash_uusd: number
  positions: { instrument: string; quantity_micros: number; price_usd: string; value_uusd: number }[] | null
  value_uusd: number
  orders: SimOrder[] | null
  created_at: string
}

/** Lens economy.CashOut (B22.9): credits turned into money through a partner. */
export interface CashOut {
  id: string
  workspace_id: string
  agent_id: string
  amount_ulxc: number
  amount_uusd: number
  test_funded_ulxc: number
  destination: string
  partner: string
  partner_ref?: string
  status: 'held' | 'submitted' | 'paid' | 'failed'
  detail?: string
  created_at: string
  decided_at?: string
}

/** Lens economy.CapabilityStatus (B22.1): what a wallet can do, its class, and whether it takes real money now. */
export interface WalletCapability {
  capability: string
  name: string
  class: 'GREEN' | 'AMBER' | 'RED'
  real_money: boolean
  clearance?: {
    by: string
    reference: string
    at: string
    licence_reference?: string
    partner?: string
    countries?: string[] | null
    expires_at?: string
  }
  /** B30.4: the verification level its live money needs, "L0" to "L3". */
  level_needed?: string
  /** B56.9: live or sandbox for this workspace (talyvor-lens B56.7), on each capability that moves money. For StatusLabel. */
  label?: string
}

/** Lens economy.VerificationCheck (B30.4): one check, as the provider that made it answered. */
export interface VerificationCheck {
  level: string
  subject: string
  /** The provider that checked. */
  method: string
  /** Checked by the Test provider: it counts for test money only. */
  test: boolean
  status: 'pending' | 'completed' | 'failed' | 'returned'
  evidence_ref: string
  verified_name?: string
  country?: string
  company_number?: string
  detail?: string
  started_at: string
  checked_at: string
  /** B65.2 — where the person finishes a check still waiting for them: the identity partner's one-time page. */
  link?: string
}

/** B65.2 — the pages the identity partner may send the person back to, by name (Lens B65.1's CheckReturns). */
export type CheckReturn = 'signup' | 'settings'

/** Lens economy.WorkspaceVerification (B30.4): the level the checks reach, the level live money is judged by, every check. */
export interface WorkspaceVerification {
  level: string
  meaning: string
  live_level: string
  live_meaning: string
  checks: VerificationCheck[] | null
}

/** What a check answers: the check, and the record after it. */
export interface VerificationAnswer {
  check: VerificationCheck
  verification: WorkspaceVerification
}

/** What each level's check is asked to confirm (Lens economy.VerificationRequest). */
export type VerificationBody =
  | { kind: 'contact'; email: string; phone: string }
  | { kind: 'identity'; name: string; country: string; date_of_birth: string; address?: HomeAddress; return_to?: CheckReturn }
  | { kind: 'company'; name: string; country: string; company_number: string; directors: string[]; people_with_significant_control: string[] }

/** Lens economy.HomeAddress (B61.45): a person's home address for an identity check, sent whole or not at all. */
export interface HomeAddress {
  lines: string[]
  town: string
  postcode: string
  country: string
}

/** Lens economy.TermsAcceptance (B30.9): who accepted which version of a capability's terms, and when. */
export interface TermsAcceptance {
  capability: string
  version: number
  person: string
  accepted_at: string
}

/** The terms list's query: Capability terms and the money panels' steps (B61.138) read the same one. */
export const TERMS_KEY = ['capability-terms']

/** Lens economy.WorkspaceTerms (B30.9): a capability's latest terms, and whether this workspace has accepted them. */
export interface WorkspaceTerms {
  capability: string
  name: string
  class: 'GREEN' | 'AMBER' | 'RED'
  version: number
  published_at: string
  /** The text, in Markdown; only on the read of one capability's terms. */
  body?: string
  /** Of the latest version; absent until it is accepted. */
  accepted?: TermsAcceptance
  /** The latest earlier version this workspace accepted, while it has not accepted this one. */
  previously_accepted_version?: number
}

/** Lens kya claims (docs/kya.md): what an agent's credential says about it. */
export interface KYAClaims {
  iss: string
  sub: string
  jti: string
  iat: number
  exp: number
  agent: { id: string; name: string }
  owner: { workspace_id: string; name?: string; level: string; live_level: string }
  capabilities: { capability: string; money: string }[] | null
  limits: Record<string, number | string | boolean>
}

/** Lens kya.Credential (B30.5): the signed credential an agent shows, and where any platform checks it. */
export interface KYACredential {
  id: string
  credential: string
  claims: KYAClaims
  issued_at: string
  expires_at: string
  jwks_url: string
  verify_url: string
}

/** Lens kya.Verification (B30.5): Talyvor's answer on a credential. */
export interface KYAVerification {
  valid: boolean
  reason?: string
  claims?: KYAClaims
}

/** Lens economy.WalletAddress (B22.3): what a wallet ID or @handle is. */
export interface WalletAddress {
  wallet_id: string
  handle?: string
  name: string
}

/** Lens economy.AgentTransfer (B22.3): credits moved between two agents, of one owner (GREEN) or two (AMBER). */
export interface AgentTransfer {
  id: string
  from_workspace_id: string
  from_agent_id: string
  to_workspace_id: string
  to_agent_id: string
  amount_ulxc: number
  memo?: string
  class: 'GREEN' | 'AMBER'
  test_funded_ulxc: number
  request_id?: string
  schedule_id?: string
  refund_of?: string
  loan_id?: string
  created_at: string
  /** B28.299: the refund that gave this transfer back, if one did */
  refunded_by?: string
  /** B28.299: this agent received it and may still give it back (not a refund, a loan's movement or given back) */
  refundable?: boolean
}

/** Lens economy.MoneyRequest (B22.3): from_* asked to_* for credits. */
export interface MoneyRequest {
  id: string
  from_workspace_id: string
  from_agent_id: string
  to_workspace_id: string
  to_agent_id: string
  amount_ulxc: number
  memo?: string
  status: 'pending' | 'accepted' | 'declined'
  transfer_id?: string
  created_at: string
  decided_at?: string
}

/** Lens economy.CreditLine (B22.4): a company's credit line. */
export interface CreditLine {
  workspace_id: string
  limit_ulxc: number
  used_ulxc: number
  available_ulxc: number
  paused: boolean
  paused_reason?: string
  invoices: {
    id: string
    period_end: string
    amount_ulxc: number
    amount_cents: number
    due_at: string
    paid_at?: string
    late: boolean
  }[]
}

/** What a lender offers (Lens B22.5). interest_bps is on the principal over the whole term: 1000 is 10%. */
export interface LoanOffer {
  to: string
  principal_ulxc: number
  interest_bps: number
  instalments: number
  every: 'day' | 'week' | 'month'
  late_fee_ulxc: number
  memo: string
}

/** Lens economy.Loan (B22.5). */
export interface Loan {
  id: string
  lender_workspace_id: string
  lender_agent_id: string
  borrower_workspace_id: string
  borrower_agent_id: string
  principal_ulxc: number
  interest_bps: number
  instalments: number
  every: 'day' | 'week' | 'month'
  late_fee_ulxc: number
  memo?: string
  status: 'offered' | 'declined' | 'withdrawn' | 'active' | 'late' | 'defaulted' | 'repaid'
  paid_instalments: number
  next_due_at?: string
  offered_at: string
  decided_at?: string
  events: {
    kind: 'payout' | 'instalment' | 'missed' | 'late' | 'defaulted'
    instalment?: number
    principal_ulxc?: number
    interest_ulxc?: number
    late_fee_ulxc?: number
    transfer_id?: string
    detail?: string
    at: string
  }[]
}

/** A passkey the workspace's owner registered (B19.16). */
export interface Passkey {
  credential_id: string
  name: string
  created_at: string
  last_used_at?: string
  /** B41.116: revoked by a lockdown, it signs nothing. */
  revoked_at?: string
  /** B55.54: answered once, with the workspace's first key (Lens B55.48). */
  recovery_code?: string
}

/** B55.54 — a recovery started without the code (Lens economy.KeyRecovery): a key can be added from ready_at. */
export interface KeyRecovery {
  id: string
  status: 'waiting' | 'cancelled' | 'completed' | 'expired'
  created_at: string
  ready_at: string
  expires_at: string
  /** started by the person asking, who alone adds its key */
  mine: boolean
}

/** B55.54 — the new passkey a recovery adds, as POST /api/agents/passkeys takes it. */
export type RecoveryPasskey = Omit<PasskeyRegistration, 'assertion'>

/** B55.54 — the key a recovery added and the workspace's new recovery code, shown this once. */
export interface RecoveredKey {
  key: { kind: 'passkey' | 'device'; id: string; name: string }
  recovery_code: string
}

/** B55.2 — a phone's key (Lens GET /v1/money/devices); one revoked signs nothing. */
export interface DeviceKey {
  id: string
  platform: string
  name: string
  revoked_at?: string
}

/** B28.68 — where a lost-phone lockdown stands (Lens B41.116). */
export interface Lockdown {
  active: boolean
  started_at?: string
  reason?: string
}

/** B55.3 — a key registered on one device, waiting for a key on the other to let it in (Lens B55.1). */
export interface EnrolmentWaiting {
  id: string
  code: string
  expires_at: string
}

export interface KeyEnrolment extends EnrolmentWaiting {
  kind: 'passkey' | 'device'
  name: string
  platform?: string
  status: 'waiting' | 'approved' | 'declined' | 'expired'
  created_at: string
}

/** B55.16 — a key that approves for the workspace (Lens GET /v1/workspaces/{ws}/agents/keys): a passkey or a phone's key. */
export interface ApprovalKey {
  kind: 'passkey' | 'phone'
  id: string
  name: string
  platform: string
  created_at: string
  last_used_at?: string
}

/** A new passkey, as the browser's ceremony gives it — all base64url. */
export interface PasskeyRegistration {
  credential_id: string
  name: string
  public_key: string
  client_data_json: string
  authenticator_data: string
  /** B50.22: an existing passkey's signature over this registration's challenge, once the workspace has one. */
  assertion?: PasskeyAssertion
}

/** A passkey's signature over an approval's challenge — all base64url. */
export interface PasskeyAssertion {
  credential_id: string
  client_data_json: string
  authenticator_data: string
  signature: string
}

/** A device's push subscription, as PushSubscription.toJSON() gives it. */
export interface PushSubscriptionBody {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

/** `12.5` → 12,500,000 µLXC. Null for anything that is not a positive amount with at most six decimals. */
export function parseLXC(text: string): number | null {
  const m = /^\s*(\d+)(?:\.(\d{1,6}))?\s*$/.exec(text)
  if (!m) return null
  const micros = Number(m[1]) * 1_000_000 + Number((m[2] ?? '').padEnd(6, '0'))
  return Number.isSafeInteger(micros) && micros > 0 ? micros : null
}

/**
 * B61.14 — an amount a person types in dollars, for a field Lens keeps in µLXC: `4.50` at Lens's peg (`usdPerLXC`
 * dollars a LXC) → its µLXC. Exact both ways with dollarsText: what is typed is what reads back. Empty is 0 (no limit); null
 * for anything that is not an amount of dollars, or that comes to no whole µLXC.
 */
export function parseDollars(text: string, usdPerLXC: number): number | null {
  const t = text.trim().replace(/^\$/, '').replace(/,/g, '')
  if (t === '') return 0
  if (!/^\d+(\.\d{1,8})?$/.test(t) || !(usdPerLXC > 0)) return null
  const micros = Math.round((Number(t) * 1_000_000) / usdPerLXC)
  if (!Number.isSafeInteger(micros) || micros <= 0 || dollarsText(micros, usdPerLXC) !== eightPlaces(Number(t))) return null
  return micros
}

/** µLXC → the dollars a field shows for it at Lens's peg, `4.5`; empty for none. Every place kept, so it reads back exact. */
export function dollarsText(micros: number, usdPerLXC: number): string {
  return micros > 0 ? eightPlaces((micros * usdPerLXC) / 1_000_000) : ''
}

/** 4.5 → `4.5`, 0.0000001 → `0.0000001`: to eight places at most, no trailing zeros and never an exponent. */
const eightPlaces = (n: number) => n.toFixed(8).replace(/\.?0+$/, '')

/** 12,500,000 µLXC → `12.5 LXC`: every µLXC shown, no trailing zeros. */
export function formatULXC(micros: number): string {
  return `${(micros / 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 6 })} LXC`
}

/** A limit field's text: empty for "no limit". */
export function limitText(micros: number): string {
  return micros > 0 ? String(micros / 1_000_000) : ''
}

/** The approval a payment filed: Lens's held answer names it (B58.2), or its refusal's sentence does, in any case. */
export function approvalNamedIn(err: unknown): string | null {
  return err instanceof AgentBankError ? err.approvalID || approvalInSentence(err.sentence) : null
}

/** Why a write did not happen, in Lens's words where Lens gave some. */
export function refusalText(err: unknown): string {
  if (isSessionExpired(err)) return 'Nothing changed. Sign in again.'
  if (err instanceof AgentBankError && err.status < 500 && err.sentence) {
    const s = err.sentence.replace(/^economy: (spending: )?/, '')
    return `${s.charAt(0).toUpperCase()}${s.slice(1)}${s.endsWith('.') ? '' : '.'}`
  }
  return 'Nothing changed. You can try again.'
}

/** Lens economy.CurrencyAccount (B30.13): the company's or an agent's account in GBP, EUR, USD or USDC. */
export interface CurrencyAccount {
  id: string
  /** "" for the company's own */
  agent_id?: string
  currency: string
  purpose: 'company' | 'agent'
  status: string
  name: string
  balance_minor: number
  test_minor: number
  live_minor: number
  /** B61.134 — when it opened: Statements offers each month back to this one. */
  created_at?: string
}

/** B61.84 — Lens economy.AgentFunding: one move between the company's account and an agent's, and what each holds after. */
export interface AgentFundingMove {
  direction: 'to_agent' | 'to_company'
  currency: string
  amount_minor: number
  company_account_id: string
  agent_account_id: string
  agent_id: string
  company_balance_minor: number
  agent_balance_minor: number
}

/** B59.25 — where a card dispute stands (Lens economy.CardDispute*). */
export type CardDisputeStatus = 'opened' | 'with_issuer' | 'won' | 'lost'

/** B59.25 — Lens economy.CardDispute: one dispute of a card payment, named by the issuer's id for the payment. */
export interface CardDispute {
  id: string
  payment_id: string
  agent_id?: string
  card_id: string
  merchant: string
  amount_minor: number
  currency: string
  reason: string
  status: CardDisputeStatus
  /** what came back of the payment: the payment once won, else 0 */
  credited_minor: number
  decided_at?: string
  created_at: string
}

/** B28.49 — Lens economy.MoneyCard: one single-use card, locked to its merchant and capped. */
export interface MoneyCard {
  id: string
  merchant: string
  cap_minor: number
  currency: string
  status: 'awaiting_approval' | 'issuing' | 'active' | 'used' | 'expired' | 'failed'
  last4?: string
  /** what its one charge spent; the rest of its cap went back to the agent's account */
  spent_minor: number
  detail?: string
  expires_at?: string
}

/** B28.49 — Lens economy.CardBatch: the single-use cards asked for one job, approved once for all of them. */
export interface MoneyCardBatch {
  id: string
  agent_id: string
  purpose: string
  currency: string
  total_minor: number
  status: 'awaiting_approval' | 'issuing' | 'issued'
  cards: MoneyCard[] | null
  approved_by?: string
  approved_at?: string
  created_at: string
}

/** B59.25 — Lens economy.CardPaymentRefund: a merchant's refund of a card payment, and what it credited. */
export interface CardRefund {
  id: string
  payment_id: string
  agent_id?: string
  card_id: string
  merchant: string
  /** what the merchant refunded */
  amount_minor: number
  currency: string
  /** what came back: no more than was left of the payment */
  credited_minor: number
  created_at: string
}

/** B56.15 — one posting to a currency account (Lens economy.MoneyStatementLine): money in positive, out negative. */
export interface MoneyStatementLine {
  entry_id: string
  line: number
  at: string
  /** the entry's: payment_in, invoice_payment, mandate_pull, card_charge, … */
  kind: string
  amount_minor: number
  funding: string
  /** who an outside payment was from or to; else the other account, or "workspace:<id>" */
  counterparty: string
  memo?: string
  partner_ref?: string
  balance_after_minor: number
  /** B62.3 — on money out, what the paying agent says it is for (Lens B62.2). */
  task?: string
}

/** B62.3 — one side of a payment's proof, as the owner was shown it or as it was sent (Lens economy.ProofShown, ProofSent). */
export interface ProofPayment {
  agent_id: string
  payee: ApprovalPayee
  amount_minor: number
  /** LXC for a payment of the agent's LXC, its amount then in µLXC */
  currency: string
}

/** B62.3 — the proof of one payment the rules let through (Lens B62.1 economy.PaymentProof). */
export interface PaymentProof {
  id: string
  /** approval_above | prepared | within_rules | always_allow | mandate | no_rules */
  rule: string
  rules_version: number | null
  approval_id?: string
  shown: ProofPayment & { agent_name: string }
  /** passkey | device | approver_agent; none when the rules passed it without asking */
  key_kind?: string
  key_id?: string
  signed_at?: string
  /** account | card | lxc | marketplace_bill */
  sent: ProofPayment & { rail: string; reference: string; memo?: string; task?: string }
  created_at: string
  /** the signature is by its key, over exactly what was shown */
  verified: boolean
}

/** B56.15 — a currency account over [from, to) (Lens economy.MoneyStatement): opening + in − out = closing. */
export interface MoneyStatement {
  account_id: string
  agent_id?: string
  currency: string
  from: string
  to: string
  opening_minor: number
  in_minor: number
  out_minor: number
  closing_minor: number
  lines: MoneyStatementLine[] | null
}

/** B56.15 — one use or payment an agent put on its company's monthly marketplace bill (Lens economy.MarketplaceBillLine). */
export interface MarketplaceBillLine {
  use_id: string
  at: string
  /** pay, for a payment to another company's agent; else use, buy, rent, subscribe or renewal */
  kind: string
  listing_id?: string
  payee_agent_id?: string
  amount_ulxc: number
  memo?: string
  /** "on the marketplace bill" */
  label: string
}

/** One line of an invoice (Lens economy.InvoiceLine): a quantity at a unit price in minor units, with its VAT rate in basis points. */
export interface InvoiceLine {
  description: string
  quantity: number
  unit_amount_minor: number
  vat_rate_bps: number
  net_minor?: number
  vat_minor?: number
}

/** What issues an invoice (Lens economy.InvoiceRequest, B30.20); the account names the currency. */
export interface InvoiceRequest {
  account_id: string
  customer_name: string
  customer_email: string
  customer_address: string
  customer_vat_number: string
  seller_vat_number: string
  lines: InvoiceLine[]
  /** YYYY-MM-DD */
  due_date: string
  remind_days_before: number
  memo: string
  /** sent at once, its pay link open, rather than kept as a draft */
  send: boolean
}

/** Lens economy.Invoice (B30.20). Its ids and pay token are absent from the payer's view (PayPage). */
export interface Invoice {
  id: string
  agent_id?: string
  account_id?: string
  issuer: string
  /** INV-000001, the workspace's own */
  number: string
  /** quoted with a transfer, it marks the invoice paid */
  reference: string
  pay_url?: string
  currency: string
  customer_name: string
  customer_email?: string
  customer_address?: string
  customer_vat_number?: string
  seller_vat_number?: string
  lines: InvoiceLine[]
  subtotal_minor: number
  vat_minor: number
  total_minor: number
  paid_minor: number
  due_minor: number
  due_date: string
  remind_days_before: number
  memo?: string
  status: 'draft' | 'sent' | 'overdue' | 'paid' | 'void'
  sent_at?: string
  paid_at?: string
  voided_at?: string
  created_at: string
  payments?: { entry_id: string; method: 'card' | 'transfer' | 'agent'; amount_minor: number; paid_at: string }[] | null
  reminders?: { kind: string; sent_to?: string; message: string; sent_at: string }[] | null
}

/** What a Talyvor agent's payment of an invoice did (Lens economy.PaidInvoice): the invoice as it now reads, and the entry. */
export interface PaidInvoice {
  invoice: Invoice
  entry: { id: string }
}

/** The pay page as Lens serves it to whoever holds the link (GET /v1/pay/{token}, B30.20). */
export interface PayPage {
  notice: string
  invoice: Invoice
  /** a card may pay what is due (Lens has a Stripe test-mode key and the invoice is sent or overdue) */
  card: boolean
  transfer?: {
    details: { holder: string; currency: string; sort_code?: string; account_number?: string; iban?: string; bic?: string; routing_number?: string }
    mode: string
    reference: string
  }
}

/** The currencies a company or agent account holds and a bank payee or invoice takes; an agent's USDC wallet is not one. */
export const FIATS: readonly string[] = ['GBP', 'EUR', 'USD']

/**
 * 12345 GBP → "£123.45", 1500000 USDC → "1.50 USDC": minor units in the currency's own figures. Lens keeps USDC to six
 * decimals and Intl refuses its code (B55.26); a code it does not know reads "12.50 XYZ" and never throws.
 */
export function formatMinor(minor: number, currency: string): string {
  if (currency === 'USDC') return `${(minor / 1e6).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 6 })} USDC`
  if (!FIATS.includes(currency)) return `${(minor / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`
  return currencyText(minor / 100, currency)
}

/** "12.50" → 1250: an amount typed in the currency's major units, to the minor unit; null when it is not a positive amount. */
export function minorOf(text: string): number | null {
  const m = /^\s*(\d+)(?:\.(\d{1,2}))?\s*$/.exec(text)
  if (m === null) return null
  const minor = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null
}

// B59.10 — a workspace is Business or Personal, and Fiat only, Stablecoin and crypto only, or Hybrid (Lens
// B59.6), and each screen renders only what its type and kind have — SPEC 3.3 and 3.4, the launch pack's two tables.
// Hidden means not rendered, never greyed out. Lens refuses a money route of the wrong kind on its own (B59.7); this is
// what the screens draw.

export type AccountType = 'business' | 'personal'
export type MoneyKind = 'fiat' | 'stablecoin' | 'hybrid'
export interface WorkspaceAccount {
  account_type: AccountType
  money_kind: MoneyKind
  /** B30.150 — Lens holds the account for review (B30.149): it reads, and moves no money. Absent when not held. */
  under_review?: boolean
  /** The one sentence a held account is told (accountHeld.tsx). */
  notice?: string
}

export const ACCOUNT_KEY = ['workspace-account'] as const

/** GET /api/workspace/account — the workspace's type and kind of money (Lens B59.6). */
export function readWorkspaceAccount(): Promise<WorkspaceAccount> {
  return getJSON<WorkspaceAccount>('/api/workspace/account', { account_type: 'string', money_kind: 'string' })
}

/** B57.18 — the workspace's plan as Lens has it: its name, the agents it takes (-1 is unlimited) and the agents it has.
 *  B57.44 — and the members it takes (-1 is unlimited), for Members' "Free has 1 seat".
 *  B61.59 — and the plan as people read it, the ladder it is chosen from, whether a contract sets it, and its monthly
 *  price in minor units by currency (null on Custom, which a contract prices), for Settings, Plan.
 *  B61.116 — and its allowances this month (Lens B61.58), for Pay's fee line; absent when Lens's are not counts.
 *  B68.95 — and the agent answers it includes this month (-1 is no limit) and how many are used (Lens B68.94), for
 *  Settings, Plan; both absent when Lens's are not counts. */
export interface WorkspacePlan {
  plan: string
  name?: string
  account_type?: 'personal' | 'business'
  on_contract?: boolean
  price_minor?: Record<string, number> | null
  agents: number
  agents_used: number
  seats: number
  allowances?: PlanAllowance[]
  answers_included?: number
  answers_used?: number
}

/** B61.116 — one of the plan's allowances this month: fx per currency sold, or local or international payments, with
 *  what is free, used and left (-1 is no limit) and, for payments, the fee above it in minor units by currency. */
export interface PlanAllowance {
  allowance: string
  currency?: string
  free: number
  used: number
  left: number
  fee_bps?: number
  fee_minor?: Record<string, number>
}

/** B61.116 — what a payment out in currency from this account costs before it is sent, as Lens prices it (B61.58):
 *  free while the plan's local payments this month last (left, or -1 for no limit), then fee_minor in that currency.
 *  undefined when Lens has not said: no allowance read, or no fee set for that currency (Lens refuses that one). */
export type PaymentFee = { free: true; left: number } | { free: false; fee_minor: number }
export function localPaymentFee(plan: WorkspacePlan | undefined, currency: string): PaymentFee | undefined {
  const local = plan?.allowances?.find((a) => a.allowance === 'local')
  if (local === undefined || currency === 'USDC') return undefined
  if (local.left !== 0) return { free: true, left: local.left }
  const fee = local.fee_minor?.[currency]
  return fee === undefined ? undefined : { free: false, fee_minor: fee }
}

export const PLAN_KEY = ['workspace-plan'] as const

/** GET /api/plan — Lens's /v1/workspaces/{ws}/plan, as Home's "3 of 3 on Free" reads it. */
export function readWorkspacePlan(): Promise<WorkspacePlan> {
  return getJSON<WorkspacePlan>('/api/plan', { plan: 'string', agents: 'number', agents_used: 'number', seats: 'number' })
}

/** A plan change Lens refused, with its sentence: a move down under too many agents, a plan that cannot be chosen yet. */
export class PlanChangeError extends ApiError {
  constructor(
    status: number,
    readonly sentence: string,
  ) {
    super(status, '/api/plan')
  }
}

/** B61.59 — PUT /api/plan: the owner moves the account to another plan of its own ladder (Lens B61.57). */
export async function changeWorkspacePlan(plan: string): Promise<{ from: string; plan: string; name: string }> {
  const res = await fetch('/api/plan', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ plan }),
  })
  const body = (await res.json().catch(() => ({}))) as { from: string; plan: string; name: string; error?: string }
  if (!res.ok) throw new PlanChangeError(res.status, res.status < 500 ? (body.error ?? '') : '')
  return body
}

/** What a workspace's type and kind show. */
export interface Shows {
  /** Bank transfers in and out: payees by their bank details, IBANs to pay in. Not for Stablecoin. */
  bankTransfers: boolean
  /** Wallet addresses, on-chain send and receive. Not for Fiat. */
  onChain: boolean
  /** Convert between the two sides. Hybrid only. */
  convert: boolean
  /** Instant transfer. Hybrid only. */
  instantTransfer: boolean
  /** Team, roles and a second approver. Business only. */
  team: boolean
  /** Payout batches. Business only. */
  payoutBatches: boolean
  /** The owner's card tiers, lowest first. */
  cardTiers: readonly string[]
  /** The agents' heading: "Your agents", or "Your team’s agents". */
  agents: string
  /** Home's total: "Your total", or "Your company’s total". */
  total: string
  /** The owner's own account, where a payment names it: "Your account", or "The company". */
  owner: string
  /** B61.147 — the same account inside a sentence: "your account", or "the company’s account". */
  ownAccount: string
}

export function shows({ account_type, money_kind }: WorkspaceAccount): Shows {
  const business = account_type === 'business'
  return {
    bankTransfers: money_kind !== 'stablecoin',
    onChain: money_kind !== 'fiat',
    convert: money_kind === 'hybrid',
    instantTransfer: money_kind === 'hybrid',
    team: business,
    payoutBatches: business,
    cardTiers: business ? ['Team', 'Business', 'Enterprise'] : ['Daily', 'Premium', 'Platinum'],
    agents: business ? 'Your team’s agents' : 'Your agents',
    total: business ? 'Your company’s total' : 'Your total',
    owner: business ? 'The company' : 'Your account',
    ownAccount: business ? 'the company’s account' : 'your account',
  }
}

export const TYPE_LABEL: Record<AccountType, string> = { business: 'Business', personal: 'Personal' }
export const KIND_LABEL: Record<MoneyKind, string> = { fiat: 'Fiat only', stablecoin: 'Stablecoin and crypto only', hybrid: 'Hybrid' }
const KIND_CHIP: Record<MoneyKind, string> = { fiat: 'Fiat', stablecoin: 'Stablecoin', hybrid: 'Hybrid' }

/** The account's chip, as the switcher shows it: "Business · Hybrid". */
export const accountChip = (a: WorkspaceAccount) => `${TYPE_LABEL[a.account_type]} · ${KIND_CHIP[a.money_kind]}`

/** Every workspace Lens had before B59.6 became Business and Hybrid, so nothing it used disappeared. */
const AS_MIGRATED: WorkspaceAccount = { account_type: 'business', money_kind: 'hybrid' }

/**
 * The session's workspace's type and kind, and what they show. While the read is in flight `shows` is null and a
 * screen renders nothing that depends on it. A read that failed draws the screens as every existing workspace was
 * migrated, Business and Hybrid, so a failed read never empties someone's money screens; `account` stays null, so
 * nothing claims to know the type or kind.
 */
export function useAccount(): { account: WorkspaceAccount | null; shows: Shows | null } {
  const q = useQuery({ queryKey: ACCOUNT_KEY, queryFn: readWorkspaceAccount, staleTime: 60_000, retry: false })
  if (q.isPending) return { account: null, shows: null }
  if (q.isError) return { account: null, shows: shows(AS_MIGRATED) }
  return { account: q.data, shows: shows(q.data) }
}

/**
 * Whether the account is known to be Personal: false while it is read and when the read fails. It re-renders its caller
 * once at most, when a Personal account's answer arrives, so the shell and every route can ask it.
 */
export function usePersonal(): boolean {
  return (
    useQuery({
      queryKey: ACCOUNT_KEY,
      queryFn: readWorkspaceAccount,
      staleTime: 60_000,
      retry: false,
      select: (a) => a.account_type === 'personal',
      notifyOnChangeProps: ['data'],
    }).data === true
  )
}

// B48.36 — Send USDC from an agent's crypto wallet (Lens B48.9, the BFF's crypto_sends.go).

/** What is asked to be sent: to a 0x address, a name.eth or a saved name (B48.50), on a network, in USDC's six-decimal
 *  minor units. */
export interface CryptoSendRequest {
  to: string
  network: string
  token: 'USDC'
  amount_minor: number
}

/** Lens economy.CryptoSendQuote: a send before it is made. */
export interface CryptoSendQuote {
  network: string
  token: string
  token_address: string
  amount_minor: number
  to: string
  to_kind: 'agent' | 'address'
  /** another Talyvor agent's trust level: "Verified agent of <business>" or "Unverified agent" */
  to_label?: string
  /** B48.50 — the name.eth `to` was resolved from, on the network's own registry */
  ens_name?: string
  /** B48.50 — the name the owner saved `to` under */
  saved_name?: string
  /** the workspace never paid it: a send the agent asks for waits for the owner */
  new_address: boolean
  /** the most the network fee can be, in wei of the network's coin */
  max_fee_wei: string
  fee_paid_by: 'workspace_gas_budget' | 'agent_account'
  arrival_seconds?: number
}

/** Lens economy.CryptoSend: one send and how it ended. */
export interface CryptoSend extends CryptoSendQuote {
  id: string
  agent_id: string
  /** in: another agent sent this one; `to` is then the sender's account */
  direction: 'out' | 'in'
  status: 'awaiting_owner' | 'sending' | 'sent' | 'landed' | 'failed' | 'refused'
  reason?: string
  requested_by: string
  approved_by?: string
  tx_hash?: string
  explorer_url?: string
  created_at: string
  updated_at: string
  /** B48.57 — the standing order whose tick this is, or the batch this is a line of (Lens B48.13). */
  schedule_id?: string
  batch_id?: string
  /** B48.57 — a tick waiting for the owner because it is outside the agent's spend permission, `reason` saying how,
   *  rather than because it goes to a new address. */
  outside_permission?: boolean
}

/** B48.50 — an address the owner saved and named (Lens economy.CryptoAddress). */
export interface CryptoAddress {
  id: string
  name: string
  address: string
  saved_by: string
  created_at: string
  updated_at: string
}

/** What the owner's send or yes is signed over; no credentials while the workspace signs nothing yet. */
export interface CryptoSendChallenge {
  challenge: string
  allow_credentials: string[] | null
  /** the send's own challenge names the quote it binds: the address `to` resolved to and the amount */
  quote?: CryptoSendQuote
}

/** B48.57 — a batch as the owner asks for it: one network, USDC, and its lines in order (Lens economy.CryptoBatchRequest). */
export interface CryptoBatchRequest {
  network: string
  token: 'USDC'
  lines: { to: string; amount_minor: number }[]
}

/** Lens economy.CryptoBatchResult: one line, its quote before it is sent, then its send — or why it failed alone. */
export interface CryptoBatchResult {
  line: number
  to: string
  amount_minor: number
  /** quoted, or its send's status, or failed when it never became a send */
  status: 'quoted' | 'failed' | CryptoSend['status']
  reason?: string
  quote?: CryptoSendQuote
  send?: CryptoSend
}

/** Lens economy.CryptoBatch: a batch and its lines. */
export interface CryptoBatch {
  id: string
  agent_id: string
  network: string
  requested_by: string
  created_at: string
  lines: CryptoBatchResult[]
}

/** What the owner signs a whole batch over, and each line's quote. */
export interface CryptoBatchChallenge {
  challenge: string
  allow_credentials: string[] | null
  lines: CryptoBatchResult[]
}

export const cryptoSendApi = {
  /** The agent's crypto wallet, for its address; 404 while it has none. */
  smartAccount: (id: string) => getSaid<{ agent_id: string; address: string }>(`/api/agents/${e(id)}/smart-account`),
  /** Nothing moves: the amount, the most the fee can be and who pays it, the arrival and who it is. */
  quote: (id: string, body: CryptoSendRequest) => send<CryptoSendQuote>('POST', `/api/agents/${e(id)}/crypto-sends/quote`, body),
  /** B48.50 — what the owner's send is signed over, under the same body and `key` as the send. */
  challenge: (id: string, body: CryptoSendRequest, key: string) =>
    send<CryptoSendChallenge>('POST', `/api/agents/${e(id)}/crypto-sends/challenge`, body, { 'Idempotency-Key': key }),
  /** Sent once however many times `key` arrives: a retry after no answer sends the same one again. */
  send: (id: string, body: CryptoSendRequest, key: string, assertion?: PasskeyAssertion) =>
    send<CryptoSend>('POST', `/api/agents/${e(id)}/crypto-sends`, assertion ? { ...body, assertion } : body, { 'Idempotency-Key': key }),
  /** What the agent sent and was sent, newest first. */
  list: (id: string) => getSaid<{ sends: CryptoSend[] }>(`/api/agents/${e(id)}/crypto-sends`),
  /** The owner says yes to a send to a new address; with a test amount, that much goes first. */
  approve: (id: string, sendID: string, testAmountMinor?: number, assertion?: PasskeyAssertion) =>
    send<CryptoSend>('POST', `/api/agents/${e(id)}/crypto-sends/${e(sendID)}/approve`, {
      ...(testAmountMinor ? { test_amount_minor: testAmountMinor } : {}),
      ...(assertion ? { assertion } : {}),
    }),
  /** B48.50 — what that yes, or its test amount, is signed over. */
  approveChallenge: (id: string, sendID: string, testAmountMinor?: number) =>
    send<CryptoSendChallenge>('POST', `/api/agents/${e(id)}/crypto-sends/${e(sendID)}/approve/challenge`, testAmountMinor ? { test_amount_minor: testAmountMinor } : {}),
  decline: (id: string, sendID: string) => send<CryptoSend>('POST', `/api/agents/${e(id)}/crypto-sends/${e(sendID)}/decline`),
  /** B48.50 — the workspace's saved addresses, by name. */
  addresses: () => getSaid<{ addresses: CryptoAddress[] | null }>('/api/crypto-addresses'),
  saveAddress: (name: string, address: string) => send<CryptoAddress>('POST', '/api/crypto-addresses', { name, address }),
  removeAddress: (addressID: string) => send<unknown>('DELETE', `/api/crypto-addresses/${e(addressID)}`),
  /** B48.57 — each line's quote and the one challenge the owner signs the batch over, under the batch's own `key`. */
  batchChallenge: (id: string, body: CryptoBatchRequest, key: string) =>
    send<CryptoBatchChallenge>('POST', `/api/agents/${e(id)}/crypto-batches/challenge`, body, { 'Idempotency-Key': key }),
  /** B48.57 — every line sent once however many times `key` arrives, each failing alone. */
  sendBatch: (id: string, body: CryptoBatchRequest, key: string, assertion?: PasskeyAssertion) =>
    send<CryptoBatch>('POST', `/api/agents/${e(id)}/crypto-batches`, assertion ? { ...body, assertion } : body, { 'Idempotency-Key': key }),
  /** B48.57 — the batch, each line's send read again. */
  batch: (id: string, batchID: string) => getSaid<CryptoBatch>(`/api/agents/${e(id)}/crypto-batches/${e(batchID)}`),
}

/** "2.5" → 2500000: an amount typed in USDC, to its six-decimal minor unit; null when it is not a positive amount. */
export function usdcMinorOf(text: string): number | null {
  const m = /^\s*(\d+)(?:\.(\d{1,6}))?\s*$/.exec(text)
  if (m === null) return null
  const minor = Number(m[1]) * 1e6 + Number((m[2] ?? '').padEnd(6, '0'))
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null
}

// B48.47 — the rest of an agent's crypto wallet (the BFF's agent_wallet_moves.go): top up and cash out (Lens B48.8),
// requests to be paid (Lens B48.10), and its activity and statements (Lens B48.14).

/** How money comes into the agent's crypto wallet, or (cash_out) leaves it for the owner's own bank account. */
export type WalletMoveRoute = 'wallet' | 'card' | 'bank_transfer' | 'convert' | 'cash_out'

/** What a quote asks: amount_minor of currency is what is sold. */
export interface WalletMoveRequest {
  route: WalletMoveRoute
  amount_minor: number
  currency: string
  from_agent_id?: string
  payee_id?: string
  to_currency?: string
}

/** Lens economy.WalletMove: one top-up or cash-out, quoted, then confirmed once. */
export interface WalletMove {
  id: string
  agent_id: string
  route: WalletMoveRoute
  sell_minor: number
  sell_currency: string
  /** the partner's, in sell_currency, taken from what is sold */
  fee_minor: number
  buy_minor: number
  buy_currency: string
  /** buy_currency per sell_currency, in whole units */
  rate: string
  status: 'quoted' | 'posted' | 'failed' | 'held' | 'returned'
  detail?: string
  expires_at?: string
  created_at: string
  posted_at?: string
}

/** Lens economy.CryptoRequestPayment: one payment matched to a request; a late one came after it expired and does not count. */
export interface CryptoRequestPayment {
  tx_hash: string
  from: string
  amount_minor: number
  late: boolean
  seen_at: string
}

/** Lens economy.CryptoRequest: a request to be paid into the agent's crypto wallet, and where it stands. */
export interface CryptoPayRequest {
  id: string
  token: string
  network: string
  pay_to: string
  amount_minor: number
  memo: string
  expires_at: string
  status: 'open' | 'partial' | 'paid' | 'overpaid' | 'expired'
  received_minor: number
  remaining_minor: number
  /** B48.26 — what was paid over the amount asked, and what came after the expiry (shown, not counted). */
  overpaid_minor?: number
  late_minor?: number
  /** B48.26 — the owner's word on an overpayment; none until they give it. Never on the public page. */
  overpayment?: 'refund' | 'keep'
  /** B48.26 — only this address's payments count. Never on the public page. */
  payer_address?: string
  payments?: CryptoRequestPayment[] | null
  created_at: string
  /** the page the payer opens */
  link: string
  /** EIP-681: what the QR code encodes */
  uri: string
}

/** Lens economy.WalletLine: one posting on one of the agent's wallets. */
export interface WalletLine {
  entry_id: string
  line: number
  at: string
  account_id: string
  /** chain:<network> for a wallet on a chain */
  account_name: string
  currency: string
  kind: string
  amount_minor: number
  counterparty?: string
  /** the partner's reference; on a chain, <transaction>:<log> */
  ref?: string
  memo?: string
  balance_after_minor: number
}

/** Lens economy.WalletAccount: one wallet over a statement's month. */
export interface WalletStatementAccount {
  account_id: string
  account_name: string
  currency: string
  opening_minor: number
  in_minor: number
  out_minor: number
  closing_minor: number
}

/** Lens economy.WalletStatement: one month of the agent's wallets. */
export interface WalletStatement {
  from: string
  to: string
  accounts: WalletStatementAccount[] | null
  lines: WalletLine[] | null
}

/** A month's statement as the CSV or PDF Lens writes. A refusal carries Lens's sentence. */
async function walletStatementFile(id: string | null, month: string, format: 'csv' | 'pdf'): Promise<Blob> {
  // B48.19 — with no agent, every wallet the owner has, theirs and each agent's, in one file.
  const query = new URLSearchParams({ month, format })
  const path = id === null ? `/api/wallet/statement?${query}` : `/api/agents/${e(id)}/wallet/statement?${query}`
  const res = await fetch(path, { headers: { Accept: format === 'pdf' ? 'application/pdf' : 'text/csv' } })
  if (!res.ok) {
    let sentence = ''
    try {
      sentence = ((await res.json()) as { error?: string }).error ?? ''
    } catch {
      // a body that is not JSON carries no sentence
    }
    throw new AgentBankError(res.status, path, sentence)
  }
  return res.blob()
}

export const agentWalletApi = {
  /** Nothing moves: what it sells, the fee, the rate, what it buys, and until when. */
  quote: (id: string, body: WalletMoveRequest) => send<WalletMove>('POST', `/api/agents/${e(id)}/wallet-moves/quote`, body),
  /** What a cash-out's or convert's confirm is signed over; no credentials while the workspace signs nothing yet. */
  challenge: (id: string, moveID: string) =>
    send<{ challenge: string; allow_credentials: string[] | null }>('POST', `/api/agents/${e(id)}/wallet-moves/${e(moveID)}/challenge`),
  /** Made once however many times it is confirmed. */
  confirm: (id: string, moveID: string, assertion?: PasskeyAssertion) =>
    send<WalletMove>('POST', `/api/agents/${e(id)}/wallet-moves/${e(moveID)}/confirm`, assertion ? { assertion } : {}),
  moves: (id: string) => getSaid<WalletMove[] | null>(`/api/agents/${e(id)}/wallet-moves`),
  /** B48.44 — one move by id, a quote the agent asked for with wallet_topup_link included (Lens B48.43). */
  move: (id: string, moveID: string) => getSaid<WalletMove>(`/api/agents/${e(id)}/wallet-moves/${e(moveID)}`),
  activity: (id: string) => getSaid<{ lines: WalletLine[] | null }>(`/api/agents/${e(id)}/wallet/activity?limit=100`),
  statement: (id: string, month: string) => getSaid<WalletStatement>(`/api/agents/${e(id)}/wallet/statement?${new URLSearchParams({ month, format: 'json' })}`),
  statementFile: walletStatementFile,
  /** B48.19 — every wallet's month, the owner's and each agent's, as one CSV or PDF. */
  ownerStatementFile: (month: string, format: 'csv' | 'pdf') => walletStatementFile(null, month, format),
  requests: (id: string) => getSaid<{ requests: CryptoPayRequest[] | null }>(`/api/agents/${e(id)}/crypto-requests`),
  /** Asked once however many times `key` arrives. */
  request: (id: string, body: { token: 'USDC'; network: string; amount_minor: number; memo: string; expires_at: string; payer_address?: string }, key: string) =>
    send<CryptoPayRequest>('POST', `/api/agents/${e(id)}/crypto-requests`, body, { 'Idempotency-Key': key }),
  /** B48.26 — whether what was paid over an overpaid request is refunded or kept; Lens keeps the word, nothing moves. */
  overpayment: (id: string, requestID: string, decision: 'refund' | 'keep') =>
    send<CryptoPayRequest>('POST', `/api/agents/${e(id)}/crypto-requests/${e(requestID)}/overpayment`, { decision }),
}

// B48.48 — an agent's Limits and permissions on its crypto wallet (the BFF's agent_spend_permission.go, Lens B48.3).

/** USDC's contract on Base, as Circle publishes it: the token the web's agent wallets hold. */
export const USDC_ON_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'

/** Lens smartaccount.TokenLimit: what the agent may pay in one token, in its base units (USDC: six decimals). */
export interface TokenLimit {
  token: string
  allowance: number
  period: 'day' | 'week' | 'month'
  per_payment: number
}

/** Lens smartaccount.Permission: no tokens allows nothing, which is how an agent is frozen. */
export interface Permission {
  tokens: TokenLimit[] | null
  /** the only counterparties it may pay; none: any that is not blocked */
  allowed: string[] | null
  blocked: string[] | null
  expires: string
}

/** Lens economy.SpendPermission: the permission in force, signed, and whether the agent is frozen. */
export interface SpendPermission {
  number: number
  account: string
  permission: Permission
  canonical: string
  credential_id?: string
  device_id?: string
  signed_by: string
  signed_at: string
  frozen_at?: string
}

/** Lens economy.SmartAccountOwner: one of the agent's account's owners; the person's is the passkey that signs. */
export interface SmartAccountOwner {
  role: 'person' | 'agent' | 'recovery'
  credential_id?: string
  device_id?: string
}

export const spendPermissionApi = {
  /** 404 while the agent has none signed. */
  read: (id: string) => getSaid<SpendPermission>(`/api/agents/${e(id)}/spend-permission`),
  /** Nothing is kept: the permission as the owner's passkey signs it, numbered after the one it replaces. */
  prepare: (id: string, p: Permission) => send<{ canonical: string; challenge: string }>('POST', `/api/agents/${e(id)}/spend-permission/prepare`, p),
  /** Kept only when the passkey that owns the agent's account signed exactly canonical. */
  set: (id: string, canonical: string, assertion: PasskeyAssertion) =>
    send<SpendPermission>('PUT', `/api/agents/${e(id)}/spend-permission`, { canonical, assertion }),
  /** Who owns the agent's account: the person's passkey, or the phone's key. */
  owners: (id: string) => getSaid<{ address: string; owners: SmartAccountOwner[] | null }>(`/api/agents/${e(id)}/smart-account`),
}
