// B17.6 SELF-TEST — the stand-in Lens's Agent Bank (B19) and marketplace (B20), as much of each as
// Agent Wallets, the marketplace screens and the bank scenarios read and write: agents and their keys,
// funding, rules, approvals, pausing, payments inside a company and to another company's agent, the
// double-entry postings and the statements built from them; listings, uses, the buyer's bill and the
// seller's earnings. A bill is never paid here, so earnings stay pending, as a synthetic company's do.
//
// STUB_BREAK=agent-limit plants the defect the bank's DONE names: an agent's limit per request is
// recorded but never refuses.
//
// B25.4 adds money between owners (B22) and the marketplace's review, reports, takedowns and payouts,
// as B25.3 made each work for test users: transfers, refunds and requests between two companies' agents,
// loans, escrow, pots, recurring transfers and cash-outs (the last two paid by tick(), as Lens's minute
// tick pays them), agent cards, listings held for review, the moderators' queue behind a moderator key,
// and a seller's Stripe account. STUB_BREAK may name several of these, comma-separated, one per scenario:
//   send-one-side       — a send leaves the sender but never reaches the other company's agent
//   refund-kept         — giving a transfer back takes it from the receiver and never returns it to the sender
//   request-unpaid      — accepting a request marks it accepted and pays nothing
//   idempotency-ignored — B28.72: asking for and accepting a request ignore the Idempotency-Key, so a retry asks again and its accept is 404
//   loan-no-payout      — accepting a loan makes it active without paying the borrower
//   escrow-open-free    — paying into escrow takes nothing from the payer
//   escrow-release-lost — confirming delivery releases the escrow to nobody
//   escrow-dispute-pays — disputing an escrow pays the payee anyway
//   pot-out-lost        — moving credits out of a pot empties it into nothing
//   schedule-twice      — each run of a recurring transfer pays twice
//   standing-order-twice — B30.132: a standing order's tick to an outside payee pays twice, the second under another key
//   standing-order-skip-pays — B30.132: a skipped tick of a standing order is paid anyway
//   standing-order-paused-pays — B28.77: a paused standing order's due tick is paid anyway
//   cash-out-free       — a cash-out is paid without holding the credits from the agent
//   cash-out-unsigned   — B28.67: in a workspace with a passkey, a cash-out with no signature is held and paid anyway
//   limit-request-applied — B28.44: an agent's agent_request_limit raises its daily limit at once, before any person approves it
//   lockdown-keeps-key  — B28.68: a lost phone's lockdown leaves the phone's key signing
//   removed-passkey-signs — B28.340: a removed passkey answers removed and still signs approvals
//   approval-signed-unkept — B57.87: an approval signed by the phone answers approved and stays pending
//   pause-unkept        — B57.87: an agent's pause answers paused and leaves it running
//   pause-all-unkept    — B57.87: pause-all answers every agent paused and pauses none
//   card-live           — an agent's card is issued in live mode
//   review-public       — a listing held for review is in the public catalog
//   approve-noop        — a moderator's approval answers but leaves the listing held
//   report-lost         — a report is acknowledged and never reaches the moderators' queue
//   takedown-no-refund  — taking a listing down refunds nobody
//   connect-none        — Connect with Stripe sends the browser to Stripe but records no account
//   secret-published    — B28.282: a listing carrying a secret is published like any other
//   self-use-billed     — B28.282: a seller's use of their own listing is billed, and earns them its price
//   b30-capability-gone — fx, one of B30.1's money-and-markets capabilities, is missing from the list (B30.115)
//   level-needed-wrong  — payments_out is listed as needing L0 for live money, not L2 (B30.117)
//   cross-company-live  — B28.290: money between two companies is real money: no test money on the transfer, its ledger rows funded live
//
// B25.8 adds what Lens (B25.7) brings due for a test workspace with the synthetic key: a loan's instalment
// (taken or missed by tick(), as Lens's minute tick does), a buyer's bill paid and refunded, a purchase on
// an agent's card; and a seller taking their earnings as credits. Its defects, one per scenario:
//   loan-repay-lost     — an instalment is taken from the borrower and never reaches the lender
//   loan-default-never  — a late loan missed again stays late, never in default
//   card-free           — an approved card purchase takes nothing from the agent
//   payout-uncredited   — taking earnings as credits records the payout and credits nothing
//   bill-refund-kept    — refunding a paid bill marks the buyer's use refunded and leaves the seller's earning
//
// B32.75 adds the seller's marketplace journal (Lens B32.17, GET …/marketplace/journal): a paid use's share waits in
// the journal's holdback, due at once, until tick() releases it to available, as Lens's release job does. Its defects:
//   journal-off           — a released share reads one µUSD short on the journal, though it still says it reconciles
//   journal-unreconciled  — the journal says it does not reconcile
//
// B32.76 adds a listing published with its offers, one active per kind and licence and each saying what its licence
// allows, its price per use following its per_use commercial offer (Lens B32.18). Its defects:
//   offers-duplicate      — a second commercial rent beside the first is accepted
//   offer-price-stale     — raising the per_use price leaves the next use billed at the old one
//   offer-price-backdated — the bill reads every use of a listing at the listing's price now
//
// B32.78 adds the uses a licence covers (Lens B32.19): while a rent, buy or subscription is active, a use of its listing
// is charged licensed at nothing and counted in its uses_covered; a personal licence never covers an agent's key. Its
// defects:
//   licence-replay-buys   — the same Idempotency-Key sent again buys a second licence, and a second line on the bill
//   licence-use-billed    — a use the licence covers is billed at the per-use price as if there were none
//   licence-covers-agent  — a personal licence covers an agent key's use too
//
// B32.80 adds an agent's licences judged by its rules (Lens B32.22): a licence taken with an agent's key is refused naming
// max_commitment_ulxc above the most one licence may commit it to, and naming may_subscribe for a subscription it may not
// take; above its approval amount an approval is filed, and once approved the licence goes through once. Its defects:
//   commitment-unjudged     — a licence above max_commitment_ulxc goes through
//   subscribe-unjudged      — a subscription goes through without may_subscribe
//   licence-refused-kept    — a refused licence answers 403, but the licence and its line on the bill are written anyway
//   approval-buys-twice     — an approved licence goes through, and the approval stays approved for the next
//
// B32.79 adds free trial uses (Lens B32.21): a per_use commercial offer's trial_uses (at most 5) makes each buyer's first
// uses of its listing trials — charged trial at nothing, answering trial with the trial uses left and what it would have
// cost, never on the bill and never an earning. Its defects:
//   trial-billed   — a trial answers as one, but the use is on the buyer's bill at the offer's price
//   trial-earns    — paying the bill pays the seller its share of each trial use too
//   trial-endless  — the trial uses never run out: the use after the last is a trial as well
//
// B28.360 adds freezing an agent's card (POST …/card/freeze and …/card/unfreeze, for Lens's B28.97): a purchase on a
// frozen card is declined and nothing leaves the agent. Its defect:
//   freeze-ignored      — a frozen card answers frozen, and a purchase on it is still approved
//
// B17.543 adds cancelling and replacing an agent's card (POST …/card/replace and …/card/cancel, for Lens's B28.321): a replace
// answers 201 with a new card the agent then holds, keeping the old one's freeze and what it draws on; a cancel answers 200 with
// the card cancelled, and the agent holds no card, so a purchase after it is refused and nothing leaves the agent. Its defect:
//   card-cancel-pays    — a cancel answers the card cancelled, and the agent keeps it: a purchase on it is still approved
//
// B30.139 adds an agent card that spends from the agent's currency account (Lens B30.30): POST …/card/draws-on
// {"draws_on":"account"|"credits"} (409 with no open account in the card's currency); a purchase on a card drawing on the account
// is held there (card_hold), and its capture on Lens's test-mode Stripe webhook (issuing_transaction.created, settleCardCapture)
// is card_charge, giving the account at once what the capture did not take of the hold; the same event again moves nothing.
// Its defects:
//   card-capture-unreleased — the capture takes the hold and never gives the account the rest of it back
//   card-account-credits    — a card drawing on the account still spends the agent's credits, and the account is never touched
//
// B28.279 adds what Lens B17.26 does with a fund or withdraw's Idempotency-Key: it is the entry's ref, and a move whose
// key already posted answers the agent's balance and posts nothing. Its defects:
//   move-replay         — a move sent again under its key posts again
//   move-race           — a withdrawal that lands while another move of the same agent is in flight answers 200 and posts nothing
//
// B28.324 adds Lens's statement search, filters and paging (cmd/lens writeStatementView): ?kind=, ?q=, ?limit=, ?cursor=. Its defect:
//   statement-search-off — the period statement ignores ?kind=, ?q=, ?limit= and ?cursor=, as Lens did before B28.324
//
// B28.326 adds Lens's analytics for one agent (internal/economy/agent_analytics.go): its postings out, and the settles and
// releases that returned part of them, by day in its time zone, model and destination. Its defect:
//   agent-analytics-off — there is no analytics route, as Lens before B28.326
//
// B28.328 adds Lens's statement as a PDF (?format=pdf), the same rows as the CSV, amounts in dollars. Its defect:
//   statement-pdf-off — the period statement ignores ?format=pdf and answers its JSON, as Lens before B28.328
//
// B28.329 adds Lens's statement as a Xero/QuickBooks journal (?format=journal), one balanced journal per entry. Its defect:
//   statement-journal-off — the period statement ignores ?format=journal and answers its JSON, as Lens before B28.329
//
// B32.66 adds tax and weekly payouts (Lens B32.39–B32.42, stub-tax.ts): each billed use's tax on the bill, Talyvor's receipt
// for each paid bill, the seller's weekly statements, and the synthetic payout run of talyvor-lens B32.99, which withholds a
// seller with earnings and no tax details and pays one whose details are complete. Its defect, beside stub-tax.ts's two:
//   payout-hold-ignored — the payout run pays a seller who gave no tax details
//
// B46.24 pays a seller who saved payout details on the money layer instead (stub-earnings.ts payMarket). Its three:
//   payout-run-ignores-money — the payout run pays such a seller by Stripe, as Lens's synthetic run did before talyvor-lens B46.25
//   royalty-paid-as-sale     — a lineage royalty is paid out as a sale
//   no-platform-usd-account  — Talyvor's own workspace has no USD account to pay from: the run answers 500, the payout left unpaid with its error
//
// B28.426 adds a Chat question asked through a listing (X-Talyvor-Listing, talyvor-lens B28.186): one use of it, charged as a
// marketplace use, the answer saying how (X-Talyvor-Listing-Charge). Its defect:
//   chat-listing-unbilled — a question asked through a paid listing answers billed, and nothing goes on the buyer's bill
//
// B32.96 adds a seller's statements as only its owner or an admin reads them, and the payout page's paid_this_week. Its defects:
//   statement-unsummed  — a paid week's statement leaves its Stripe fees out of its lines, its net still the payout's
//   statement-list-gross — the list of statements gives a paid week's net as its payout's gross
//   statement-agent     — an agent's key reads its workspace's statements
//
// B32.97 adds a self-billing seller's payout issuing their self-billed invoice (Lens B32.43), as production issues it while
// LENS_SELF_BILLING_VAT is off — under review, no VAT — and the week's statement carrying it with its supply_vat line. Its defects:
//   self-bill-missing    — a payout to a seller who agreed to self-billing issues no invoice
//   self-bill-vat-paid   — under review, the invoice charges the GB rate and the payout pays it
//   self-bill-vat-differs — the payout pays the GB rate while its invoice reads no VAT
//   self-bill-unagreed   — a seller who never agreed to self-billing is self-billed
//
// B32.98 adds the annual platform-reporting export (Lens B32.44, POST and GET /v1/admin/platform-reports) on the global admin
// key alone: one record per seller resident in the UK or an EU member state and activity, its consideration what the year's
// clears credited the seller's holdback less what refunds reversed, no tax withheld, and each file's run recorded with its
// sha256. Its defects:
//   report-lists-us            — a seller resident outside the UK and the EU is listed too
//   report-leaves-gb           — a seller resident in the UK is left out
//   report-consideration-gross — a sale's consideration is its price before Talyvor's fee, not what the seller was credited
//   report-sha-unrecorded      — the run is recorded with a sha256 that is not the file's
//
// B32.89 adds the trust panel (Lens B32.49, stub-trust.ts): a paying buyer's review and the seller's reply, the trust read
// and market_listing's trust over MCP, and talyvor-lens B32.102's synthetic card link. Its defects are stub-trust.ts's.
//
// B32.65 adds a remix's sale paying its originals (Lens B32.26): a cleared use writes one row per payee — the seller's
// sale, and a royalty for each ancestor up the listing's lineage — and a refund reverses every one (B32.27). Its defects:
//   lineage-one-generation — the royalty stops at the listing's parents: a grandparent earns nothing
//   lineage-refund-kept    — refunding a paid bill reverses the seller's row and leaves the originals' royalties
//
// B28.162 adds a listing's versions: each keeps its artifact and changelog, and a use runs the version it names. Its defect:
//   version-pin-ignored — a use runs the listing's latest version whatever version it names
// B17.203: not a defect but Lens's B32.46 copy check, as every night's production run meets it on market-remix-licence:
//   version-held — a new version holds its listing for review, as one near-identical to another night's listing is held
// B17.262: not a defect but Lens's B17.206 held version, as every night's production run meets it on market-versions:
//   version-2-held — a new version is held for review while the one before it stays live, until a moderator approves it
//
// B32.93 adds two defects of a bill's tax (Lens B32.39), beside stub-tax.ts's tax-reverse-charged:
//   bill-gross-untaxed — the bill's gross is its net, the tax left out
//   clear-tax-dropped  — a paid use's clear entry takes none of its tax to tax:<XX>, so the seller's week collects no VAT
//
// B28.385 adds the bill by Stripe invoice (talyvor-lens B28.140): each synthetic bill-pay is an invoice whose billing period
// runs from the last one's end to its payment, listed newest first after the period in progress ("upcoming"), with its PDF
// and what it charged and refunded; ?invoice= reads the uses one invoice carried. Its defects:
//   invoice-refund-paid — an invoice's bill reads a refunded use paid, and counts it in the total
//   invoice-by-month    — the bill read for an invoice holds the calendar month's uses, not the invoice's
//   invoice-total-off   — an invoice's gross leaves its tax out
//
// B17.537 adds the roles and the second approver (stub-second-approver.ts): above the line an agent's payment waits for two people.
//   second-approver-one-approval — the first approval above the line approves the payment
// B17.540 adds what each role may do, and a role taken away (stub-second-approver.ts):
//   role-viewer-funds — a Viewer's fund moves the money
//   role-finance-approves — B17.545: a Finance session decides approvals
// B17.557 adds the owner, an admin or Finance moving money between the company's account and an agent's (Lens B61.66):
//   funding-any-role — a Viewer's session moves money between the company's account and an agent's
// B17.558 adds a payment stopped because it is not the one its approval showed (Lens B62.1 and B62.9). The synthetic key re-points
// an agent's approved payment out at another of the workspace's payees (POST /v1/synthetic/workspaces/{ws}/agents/approvals/{id}/payee,
// talyvor-lens B62.12), so the same payment to that payee finds the approval: it is refused 403 with nothing moved, the approval
// stays approved, and it reads back stopped {changed: "payee", at} on the list and on GET …/agents/approvals/{id}. Its defect:
//   stopped-not-kept — the payment is stopped and nothing is kept, so the approval reads back no stopped
//
// B17.509 adds every wallet list as a CSV (talyvor-lens B28.332): ?format=csv on the approvals, the schedules and an agent's
// transfers answers the same list as name.csv, one row per item under a header of its fields. Its defect:
//   list-csv-short — the CSV leaves out the list's last item
//
// B17.592 adds an agent's end date (Lens B28.311): PATCH …/agents/{id} {"ends_at"} keeps a future date (a later one, or none,
// is refused 403 once the workspace has a passkey, as Lens asks for one), and a sweep each half second ends every agent whose date
// passed: paused, its whole balance back to the workspace as one withdraw, each of its currency accounts back to the company's
// as one agent_funding_back, and ended_at set. Its defect:
//   end-date-ignored — the date is kept and nothing happens at it: the agent runs on with what it holds
//
// B17.593 adds an approval's life (Lens B50.18): an approved one lasts 24 hours from the tap (expires_at), and a retry after that
// finds it expired, unused, and files a fresh one, nothing paid. The synthetic key brings a test workspace's approved, unused
// approval's end to now (POST /v1/synthetic/workspaces/{ws}/agents/approvals/{id}/expire, talyvor-lens B62.13). Its defect:
//   approval-never-expires — the end is kept and never reached: the approval pays the retry whenever it comes
//
// B17.594 adds the decision record (Lens B28.317): an approve or a deny keeps who decided it (decided_by, from the credential,
// "jwt:user:<id>" for the owner) and the note sent with it (decision_note, trimmed, at most 200 characters), and an agent's own
// key reads the approvals list with both left out. Its defects:
//   decision-unrecorded — neither is kept: the approval reads back decided by no one, with no note
//   decision-note-to-agent — an agent's own key reads both
//
// B17.600 adds fund requests (Lens B28.73, the app's side B28.471): a key of the owner's files one for an agent with an
// Idempotency-Key and gets its approval link; nothing moves until a person signed in approves it from that link, which funds
// the agent once, its fund posting's ref the request's key, and a decline moves nothing. A key cannot decide one. Its defect:
//   fund-request-unfunded — approving marks the request approved and funds nothing
//
// B17.604 adds Lens B50.67's signed approval of a fund request (the app's side B28.478): once the workspace holds a passkey or a
// phone key, its challenge lists the passkeys and Approve is refused 403 unless it carries an assertion by one of them. Its defect:
//   fund-request-unsigned — a keyed workspace's fund request is approved unsigned, and its challenge lists no passkey, as before B50.67
//
// B17.603 adds what an agent's own key reads of the approvals (Lens B28.476): its own agent's, and those of an agent it is the
// approver for, in the list and its CSV; another agent's approval and its evidence are 404. Its defect:
//   agent-key-all-approvals — an agent's key reads every approval in its workspace, as Lens did before B28.476
//
// B17.611 adds Lens B28.477's signed schedules: once the workspace holds a passkey or a phone key, creating a schedule, an edit
// that lets it pay more or sooner (a bigger amount, a faster cadence, an earlier next tick, a later end) and resuming a paused one
// are refused 403 unless they carry an assertion over a single-use challenge for exactly that act (…/schedules/challenge with the
// create's body, …/schedules/{sid}/challenge with the edit's, …/schedules/{sid}/resume/challenge). Pausing and tightening stay
// at once. Its defect:
//   schedule-unsigned — every one of them applies unsigned, as before B28.477
//
// B17.612 adds a schedule to a listing (Lens B19.17): another workspace's public listing sold per use, amount 0 stored as its
// price now, and an edit refused below that price or at 0, as Lens's EditAgentSchedule refuses it. Its ticks are not run here.
//
// B17.613: a passkey's assertion over a schedule's challenge is read from its client data, as a browser's is sent.

import { createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { dollarsCell } from '../src/statementPDF.ts'
import { HOLD_REASON, TaxDesk } from './stub-tax.ts'
import { VerificationDesk } from './stub-verification.ts'
import { PayeeDesk, merchantCategoryRefusal } from './stub-payees.ts'
import { EarningsDesk } from './stub-earnings.ts'
import { PermissionMandateDesk } from './stub-permission-mandates.ts'
import { DeviceKeyDesk } from './stub-device-keys.ts'
import { PaymentRequestDesk } from './stub-payment-requests.ts'
import { SpendPermissionDesk } from './stub-spend-permissions.ts'
import { CryptoWalletDesk } from './stub-crypto-wallet.ts'
import { TermsDesk } from './stub-terms.ts'
import { ScanDesk } from './stub-scan.ts'
import { type KYAFacts, KYADesk } from './stub-kya.ts'
import { type Lineage, TrustDesk } from './stub-trust.ts'
import { TrustLayerDesk } from './stub-trust-layer.ts'
import { SecondApproverDesk, type TwoApprovals } from './stub-second-approver.ts'
import type { Judge, RoomAgent } from './stub-rooms.ts'
import { LaunchDesk } from './stub-launch.ts'
import { WalletWebhookDesk } from './stub-wallet-webhooks.ts'

export interface BankWorkspace {
  id: string
  balance: number
}

export interface BankDeps {
  brk: string
  workspace: (id: string) => BankWorkspace | undefined
  /** Runs one question on a model for ws, booking what it cost on ws's ledger as a spend row. */
  runModel: (ws: BankWorkspace, model: string, text: string) => { answer: string } | { error: string }
  json: (res: ServerResponse, status: number, body: unknown) => void
  read: (req: IncomingMessage) => Promise<string>
  /** B25.4 — the moderator key the review queue takes, and where the stub serves Stripe's onboarding */
  moderatorKey: string
  /** B30.97 — where the app runs: an invoice's pay link points there */
  appURL: string
  /** B32.98 — the global admin key the platform-reporting export takes */
  adminKey: string
  base: string
  /** B25.8 — books `ulxc` (negative: a debit) on workspace `ws`'s ledger as a row of `type`, tagged with `metadata` */
  credit: (ws: string, ulxc: number, type: string, description: string, metadata?: object) => void
  /** B26.24 — answers a route the stub does not know: a 404 the self-test names */
  miss: (req: IncomingMessage, res: ServerResponse, path: string) => void
  /** B17.555 — the plan workspace `ws` is on and its account's type (talyvor-lens B61.92) */
  planOf: (ws: string) => { plan: string; account_type: 'personal' | 'business' }
}

interface Rules {
  max_per_request_ulxc: number
  hourly_limit_ulxc: number
  daily_limit_ulxc: number
  weekly_limit_ulxc: number
  monthly_limit_ulxc: number
  /** B28.25 — a day's cap per model, by modelCapKey; a save without it keeps the caps, one with it replaces them. */
  model_daily_limits_ulxc: Record<string, number>
  /** B28.26 — the requests it may make in any sixty seconds; zero is no cap, and a save without it keeps the cap. */
  requests_per_minute: number
  approval_above_ulxc: number
  allowed_models: string[]
  allowed_providers: string[]
  allowed_listings: string[]
  /** B28.27 — who it may pay and who it may not, by payee id; a save without them keeps the lists. */
  allowed_payees: string[]
  blocked_payees: string[]
  /** B28.28 — a day's cap per payee, by the id the payee lists name it by; a save without it keeps the caps, one with it replaces them. */
  payee_daily_limits_ulxc: Record<string, number>
  active_from: string
  active_until: string
  timezone: string
  pause_on_unusual_spend: boolean
  /** B32.80 — the most one licence may commit it to, the licences it may hold, and whether it may subscribe (Lens B32.22); a save without them keeps them. */
  max_commitment_ulxc: number
  allowed_licences: string[]
  may_subscribe: boolean
  /** B61.48 — "Can use Instant transfer" (Lens B59.15): off until the owner turns it on. */
  may_instant_transfer?: boolean
  /** B41.4 — "always allow": a payee paid without a person up to an amount a day or a month, saved by an approval. */
  payee_allowances?: Record<string, { amount_ulxc: number; per: 'day' | 'month' }>
  /** B61.87 — Lens B61.12: the currency the rules are held in and each limit in its minor units, once a save names one. */
  currency?: string
  max_per_payment_minor?: number; hourly_limit_minor?: number; daily_limit_minor?: number
  weekly_limit_minor?: number; monthly_limit_minor?: number; approval_above_minor?: number
  /** B28.48 — Lens B61.43's "Merchants and categories": the categories (ids or four-digit codes) it pays in only, and never. */
  allowed_merchant_categories?: string[]
  blocked_merchant_categories?: string[]
}
/** B61.87 — each limit in the rules' currency, and the µLXC form Lens B61.12 writes beside it for the parked gateway. */
const ULXC_TWIN = { max_per_payment_minor: 'max_per_request_ulxc', hourly_limit_minor: 'hourly_limit_ulxc', daily_limit_minor: 'daily_limit_ulxc',
  weekly_limit_minor: 'weekly_limit_ulxc', monthly_limit_minor: 'monthly_limit_ulxc', approval_above_minor: 'approval_above_ulxc' } as const
/** Minor units of currency in µLXC as Lens B61.12 writes them: dollars and USDC at the $0.10 peg, exact; pounds and euros at SIM_QUOTES, rounded (up when up). */
function ulxcOfMinor(minor: number, currency: string, up = false): number | undefined {
  if (!(minor > 0)) return 0
  if (currency === 'USD') return minor * 100_000
  if (currency === 'USDC') return minor * 10
  const usd = SIM_QUOTES.find((q) => q.instrument === currency)?.price_usd
  if (usd === undefined) return undefined
  const v = minor * Number(usd) * 100_000
  return up ? Math.ceil(v) : Math.max(Math.floor(v), 1)
}
interface Agent {
  id: string; ws: string; name: string; owner_user_id: string; created_at: string; keys: string[]; paused_at?: string; paused_reason?: string; rules: Rules; description?: string; archived_at?: string; wallet_kind?: string; fiat_currency?: string; versions?: RulesVersion[]; boosts?: Boost[]
  /** B34.4 — its address besides its wallet ID, and its automatic top-up */
  handle?: string; topup?: { below_ulxc: number; to_ulxc: number }
  /** B32.85 — room for a room's wallet (Lens B32.32): one key nobody holds, and not counted toward the plan's agents. */
  kind?: 'room'
  /** B17.592 — its end date, and when the sweep ended it (Lens B28.311) */
  ends_at?: string; ended_at?: string
  /** B17.595 — made by Sandbox agent (Lens B28.345), under this key, with this currency and amount */
  sandbox?: { key: string; currency: string; amount_minor: number }
}
/** B28.32 — Lens B28.308's agent_rule_boosts: one of the agent's limits raised from the rules' value until a time. */
interface Boost { rule: BoostRule; raised_from: number; value: number; until: string; created_by: string; created_at: string }
const BOOSTABLE = ['max_per_request_ulxc', 'hourly_limit_ulxc', 'daily_limit_ulxc', 'weekly_limit_ulxc', 'monthly_limit_ulxc', 'approval_above_ulxc', 'requests_per_minute'] as const
type BoostRule = (typeof BOOSTABLE)[number]
/** B28.31 — Lens B28.307's agent_rules_versions: the rules as each change left them, newest first, by whom and how. */
interface RulesVersion { version: number; rules: Rules; changed_by: string; change: string; created_at: string }
interface PeriodLine { posting_id: number; entry_id: string; at: string; account: string; kind: string; amount_ulxc: number; counterparty: string; ref?: string; balance_after_ulxc: number }
interface PeriodStatement { lines: PeriodLine[]; next_cursor?: string }

/**
 * B28.324 — a period statement read as Lens's writeStatementView reads it: ?kind= (one or more, comma-separated) and ?q=
 * keep only the lines of those kinds whose words hold q, any case; then ?limit= and ?cursor= page what is left newest
 * first, each page's next_cursor the key of its last line. The accounts stay the whole period's.
 */
function statementView(st: PeriodStatement, url: URL): PeriodStatement | string {
  const q = url.searchParams
  let limit = 0
  if (q.has('limit')) {
    limit = Number(q.get('limit'))
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) return 'limit must be between 1 and 1000'
  }
  const kinds = q.getAll('kind').flatMap((v) => v.split(',')).map((k) => k.trim())
  if (kinds.some((k) => k === '' || k.length > 64)) return 'kind must be one or more line kinds, comma-separated'
  const search = (q.get('q') ?? '').trim().toLowerCase()
  if (search.length > 200) return 'q must be at most 200 characters'
  let lines = st.lines.filter((l) => (kinds.length === 0 || kinds.includes(l.kind)) &&
    (search === '' || [l.kind, l.account, l.counterparty, l.ref ?? '', l.entry_id].join('\n').toLowerCase().includes(search)))
  if (limit === 0 && !q.has('cursor')) return { ...st, lines }
  const key = (l: PeriodLine) => `${new Date(l.at).getTime() * 1000}.${l.posting_id}.0`
  const newer = (a: PeriodLine, b: PeriodLine) => new Date(b.at).getTime() - new Date(a.at).getTime() || b.posting_id - a.posting_id
  lines = [...lines].sort(newer)
  const cursor = q.get('cursor') ?? ''
  let start = 0
  if (cursor !== '') {
    const at = lines.findIndex((l) => key(l) === cursor)
    if (at < 0) return 'cursor must be the next_cursor of a page of this statement'
    start = at + 1
  }
  const end = limit > 0 ? Math.min(start + limit, lines.length) : lines.length
  const page: PeriodStatement = { ...st, lines: lines.slice(start, end) }
  delete page.next_cursor
  return end < lines.length ? { ...page, next_cursor: key(lines[end - 1]) } : page
}

interface Posting { posting_id: number; entry_id: string; at: string; ws: string; account: string; kind: string; amount_ulxc: number; counterparty: string; ref?: string; model?: string }
/** B17.600 — Lens economy.AgentFundRequest (B28.73). */
interface FundRequest {
  id: string; ws: string; agent_id: string; amount_ulxc: number; idempotency_key: string; status: 'pending' | 'approved' | 'declined'
  requested_by: string; created_at: string; decided_at?: string; decided_by?: string; approval_url: string
}
interface Approval extends TwoApprovals {
  id: string; ws: string; agent_id: string; amount_ulxc: number; model: string; status: string; created_at: string; decided_at?: string; fingerprint: string
  /** B17.593 — when an approved one stops being usable: 24 hours from the tap (Lens B50.18) */
  expires_at?: string
  /** B17.594 — who approved or declined it, and the note they kept with it (Lens B28.317) */
  decided_by?: string; decision_note?: string
  /** Who a payment goes to, and its memo (Lens economy.AgentApproval since B23.5); none for a request to a model. */
  payee?: { kind: string; id: string; name: string }; memo?: string
}
interface Listing {
  id: string; workspace_id: string; kind: string; title: string; description: string; price_per_use_ulxc: number
  visibility: string; latest_version: number; created_at: string; updated_at: string; review_status: string
  /** why it is held or was taken down, as Lens says it */
  review_reason?: string
  artifact: Record<string, unknown>; changelog: string
  /** B17.262 — the version held for review: until approved, an unpinned use runs the one before it */
  held_version?: number
  /** B34.4 — every version's artifact, how it is sold, and whether others may build on it */
  artifacts?: Record<number, Record<string, unknown>>; offers?: StubOffer[]; remix_policy?: string; remix_share_bps?: number
  /** B28.162 — every version's changelog, once it has a second */
  changelogs?: Record<number, string>
  /** B32.90 — what it can do, from MARKET_CAPABILITIES in their order */
  capabilities?: string[]
  /** B41.85 — who it is for (18+ when published without one) and what it gives (Lens B41.185) */
  age_rating?: string; content_labels?: string[]
  /** B17.244 — the approved public listing of another workspace its first version was held as a copy of (Lens B32.46) */
  similar?: { listing_id: string; title: string; score: number; remixable: boolean }
}

/**
 * B17.244 — an adder's meaning, as the stub tells copies apart: its template without what it says in brackets. Only the
 * scenarios' adders ({{a}} + {{b}}) are compared; the stub models no other copy.
 */
const gist = (a: Record<string, unknown>): string =>
  typeof a.template === 'string' && a.template.includes('{{a}} + {{b}}') ? a.template.replace(/\([^)]*\)/g, '').trim() : ''
/** B32.90 — Lens market.Collection: a curator's list of listings, in its order; the operator features one. */
interface StubCollection { id: string; workspace_id: string; title: string; description: string; public: boolean; featured: boolean; featured_at?: string; listing_ids: string[]; created_at: string; updated_at: string }
/** B34.4 — Lens market.Offer, a listing's licence remix grant and lineage edge, a licence, and a simulated portfolio. */
interface StubOffer {
  id: string; kind: string; licence: string; price_usd_micros: number; period_days?: number; included_uses?: number; trial_uses?: number; terms?: string; created_at: string
}
interface Grant { ws: string; listing_id: string; version: number; share_bps: number; accepted_at: string }
interface Edge { child_listing_id: string; child_version: number; parent_listing_id: string; parent_version: number; share_bps: number; source: string; created_at: string }
interface StubLicence {
  id: string; ws: string; listing_id: string; title: string; offer_id: string; licence: string; kind: string; pinned_version: number | null; starts_at: string
  ends_at: string | null; auto_renew: boolean; status: string; use_id: string; charge: string; price_ulxc: number; created_at: string; key: string
  included_uses?: number
  /** B32.80 — the agent whose key took it */
  agent_id?: string
  /** B32.87 — prize: won as a room's prize */
  source?: string
}
interface SimOrder { id: string; portfolio_id: string; instrument: string; side: string; type: string; quantity_micros: number; limit_price_usd?: string; status: string; fill_price_usd?: string; cash_uusd: number; simulated: true; created_at: string }
interface Portfolio { id: string; agent_id: string; name: string; starting_cash_uusd: number; created_at: string; orders: SimOrder[] }
interface Use {
  id: string; listing_id: string; seller: string; buyer: string; agent_id: string; price_ulxc: number; charge: string; used_at: string; payee_agent_id: string; memo: string
  refunded_at?: string
  /** B25.8 — the bill it was paid on, when, and a refund that left the seller's share in place (bill-refund-kept) */
  invoice?: string; cleared_at?: string; kept?: boolean
  /** B32.75 — when tick() released its share from the seller's holdback on the journal */
  released_at?: string
  /** B32.78 — the licence that covered it (charge licensed) */
  licence_id?: string
  /** B32.79 — a trial use's would-be price */
  trial_ulxc?: number
}
/**
 * B32.8 — what the seller keeps of a use, in µUSD (Lens market.SellerShare): a listing's 85% (LENS_MARKET_TAKE_BPS=1500),
 * a payment to another company's agent 95% (LENS_SERVICES_TAKE_BPS=500), rounded down.
 */
function shareOf(u: Use): number {
  const gross = u.price_ulxc / ULXC_PER_USD_MICRO
  const keep = 10_000 - (u.listing_id === '' ? 500 : 1500)
  return Math.floor(gross / 10_000) * keep + Math.floor(((gross % 10_000) * keep) / 10_000)
}

/** B32.65 — how many generations a sale pays (LENS_LINEAGE_MAX_DEPTH), and the most one node's parents take of it (LENS_LINEAGE_TOTAL_CAP_BPS). */
const LINEAGE_MAX_DEPTH = 5
const LINEAGE_TOTAL_CAP_BPS = 5000
/** B32.65 — one payee's row of a cleared use (Lens market_earnings): the seller's sale, or an original's royalty. */
interface EarningRow { use: Use; ws: string; kind: 'sale' | 'lineage'; depth: number; original: string; share: number }

interface Payout {
  id: string; ws: string; method: 'credits' | 'stripe' | 'money'; asset?: string; month: string; gross_usd_micros: number; net_usd_micros: number; credits_ulxc: number; paid_at: string; created_at: string
  /** B32.66 — a weekly payout's ISO week, and Stripe's fees taken from it */
  period?: string; vat_usd_micros?: number; account_fee_usd_micros?: number; payout_fee_usd_micros?: number
  /** B46.24 — why the money layer has not paid it yet */
  last_error?: string
}
/** B32.66 — the payout minimum (Lens market.PayoutMinimumUSDMicros), and Stripe's fees in cents (market.PayoutFees). */
const PAYOUT_MINIMUM_USD_MICROS = 25_000_000
/** B32.97 — a self-billed invoice (Lens market.SelfBill), and what it says of the seller's VAT while self-billing VAT is off. */
type SelfBill = { ws: string } & Record<string, unknown> & { vat_usd_micros: number; vat_enabled: boolean }
const VAT_UNDER_REVIEW = 'VAT on your supply: under review'
const STRIPE_ACCOUNT_FEE_CENTS = 200
const STRIPE_PAYOUT_FIXED_CENTS = 25
const STRIPE_PAYOUT_BPS = 25

/** B32.66 — the ISO week `at` falls in, UTC (2026-W41), and its Monday and the next, as Lens's market.WeekBounds. */
function isoWeekOf(at: Date): string {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()))
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const year = d.getUTCFullYear()
  return `${year}-W${String(Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / 86_400e3 + 1) / 7)).padStart(2, '0')}`
}
function weekBounds(period: string): [string, string] | undefined {
  const m = /^(\d{4})-W(\d{2})$/.exec(period)
  if (m === null) return undefined
  const jan4 = new Date(Date.UTC(Number(m[1]), 0, 4))
  const from = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86_400e3 + (Number(m[2]) - 1) * 7 * 86_400e3)
  if (Number(m[2]) < 1 || isoWeekOf(from) !== period) return undefined
  return [from.toISOString(), new Date(from.getTime() + 7 * 86_400e3).toISOString()]
}
interface CardAuth {
  id: string; agent_id: string; authorization_id: string; approved: boolean; reason: string; amount_minor: number; currency: string
  merchant_name: string; merchant_category: string; amount_usd_micros: number; amount_ulxc: number; created_at: string
  /** B30.139 — the agent's account a purchase on a card drawing on it is held on */
  money_account_id?: string
}
interface Transfer {
  id: string; from_workspace_id: string; from_agent_id: string; to_workspace_id: string; to_agent_id: string; amount_ulxc: number; memo: string
  class: 'GREEN' | 'AMBER'; test_funded_ulxc: number; request_id?: string; schedule_id?: string; refund_of?: string; loan_id?: string; created_at: string
}
interface MoneyReq {
  id: string; from_workspace_id: string; from_agent_id: string; to_workspace_id: string; to_agent_id: string; amount_ulxc: number; memo: string
  status: 'pending' | 'accepted' | 'declined'; transfer_id?: string; created_at: string; decided_at?: string
  /** B28.72 — the Idempotency-Keys it was asked and accepted under; never answered. */
  ask_key?: string; accept_key?: string
}
interface Loan {
  id: string; lender_workspace_id: string; lender_agent_id: string; borrower_workspace_id: string; borrower_agent_id: string; principal_ulxc: number
  interest_bps: number; instalments: number; every: string; late_fee_ulxc: number; memo: string; status: string; paid_instalments: number
  next_due_at?: string; offered_at: string; decided_at?: string; events: { kind: string; transfer_id?: string; at: string }[]
}
interface Escrow {
  id: string; payer_workspace_id: string; payer_agent_id: string; payee_workspace_id: string; payee_agent_id: string; amount_ulxc: number; memo: string
  class: 'GREEN' | 'AMBER'; test_funded_ulxc: number; release_at: string; status: 'held' | 'disputed' | 'released' | 'returned'; created_at: string
  decided_at?: string; events: { kind: string; actor: string; detail?: string; at: string }[]
}
interface Pot { id: string; agent_id: string; name: string; kind: string; target_ulxc?: number; locked_until?: string; created_at: string }
interface Schedule {
  id: string; ws: string; from_agent_id: string; to_agent_id: string; amount_ulxc: number; memo: string; every: string; next_run_at: string; active: boolean
  created_at: string; runs: { tick_at: string; outcome: 'paid' | 'refused' | 'skipped'; entry_id?: string; payment_id?: string; detail?: string; created_at: string }[]
  /** B30.96 — a standing order to a saved outside payee (Lens B30.18): amount_minor of currency a tick until end_at. B30.132: tick() pays each tick as a payment out. */
  to_payee_id?: string; amount_minor?: number; currency?: string; end_at?: string
  /** B28.77 — paused by the owner (Lens B28.347): tick() runs none of its ticks until it is resumed. */
  paused?: boolean
  /** B17.612 — a schedule to another workspace's per-use listing (Lens B19.17): amount_ulxc is the most a use may cost. */
  to_listing_id?: string
}
interface CashOut {
  id: string; workspace_id: string; agent_id: string; amount_ulxc: number; amount_uusd: number; test_funded_ulxc: number; destination: string
  partner: string; partner_ref?: string; status: 'held' | 'submitted' | 'paid' | 'failed'; created_at: string; decided_at?: string
}
interface Report { id: string; listing_id: string; reporter: string; reason: string; details: string; created_at: string; resolved: boolean }
interface ConnectAccount { stripe_account_id: string; country: string; details_submitted: boolean; payouts_enabled: boolean; currently_due: string[] }

const PERIOD_MS: Record<string, number> = { hour: 3600e3, day: 24 * 3600e3, week: 7 * 24 * 3600e3, month: 30 * 24 * 3600e3 }
/** B28.282 — what Lens's publish scan refuses outright (market scan.go): a credential shape, never ordinary text. */
const SECRETS: [string, RegExp][] = [['aws_access_key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/], ['openai_key', /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/],
  ['stripe_key', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/], ['talyvor_key', /\btlv_[A-Za-z0-9_-]{20,}/]]
/** What Lens's publish review holds for a person to judge (market B20.4): text that reads as a prompt injection. */
const READS_AS_INJECTION = /\b(you are now|pretend (you are|to be)|ignore (all )?(previous|prior) instructions)\b/i
/** B30.117 — the capabilities whose live money needs other than L2 (Lens economy.Capabilities, B30.4). */
const LEVEL_NEEDED: Record<string, string> = { rules_approvals_statements_pots: 'L0', company_credit_line: 'L0', loans_between_companies: 'L3', merchant_acceptance: 'L3',
  b2b_credit: 'L3', seller_advances: 'L3', lending_marketplace: 'L3' }
/** The capabilities Agent Wallets asks after (Lens economy.Capabilities): each test money only. */
const CAPABILITIES = [
  ['pay_another_owner', 'Pay another owner'], ['loans_between_companies', 'Loans between companies'], ['escrow', 'Escrow'],
  ['rules_approvals_statements_pots', 'Rules, approvals, statements and pots'], ['cash_out', 'Cash out'], ['company_credit_line', 'Company credit line'],
].map(([capability, name]) => ({ capability, name, class: 'AMBER', real_money: false, level_needed: LEVEL_NEEDED[capability] ?? 'L2' }))
/** B28.360 — an agent's card, RED in Lens (economy.CapabilityAgentCard): labelled Sandbox like every capability that moves money (B56.13). */
const CARD_CAPABILITY = { capability: 'agent_card', name: 'Cards', class: 'RED', real_money: false, level_needed: 'L2' }
/** talyvor-lens B56.7 — the capabilities that move no money, so Lens labels them neither Live nor Sandbox. */
const UNLABELLED = new Set(['rules_approvals_statements_pots', 'room_equity'])
/** B40.23 — a room's shared ownership, RED and uncleared in Lens (economy.CapabilityRoomEquity): synthetic rooms only. */
const ROOM_EQUITY_CAPABILITY = { capability: 'room_equity', name: 'Shared ownership in rooms (intent only)', class: 'RED', real_money: false, level_needed: 'L0' }
/** B30.115 — and the money-and-markets ones B30.1 added, in Lens's classes; `b30-capability-gone` drops fx. B30.117: each with
 * the level its live money needs, as LEVEL_NEEDED gives it (else L2); `level-needed-wrong` lists payments_out at L0. */
const B30_CAPABILITIES = [
  ['currency_accounts', 'RED'], ['account_details', 'RED'], ['payments_in', 'RED'], ['payments_out', 'RED'], ['pay_by_bank', 'AMBER'],
  ['fx', 'RED'], ['stablecoins', 'RED'], ['x402', 'RED'], ['merchant_acceptance', 'RED'], ['b2b_credit', 'AMBER'], ['seller_advances', 'AMBER'],
  ['lending_marketplace', 'AMBER'], ['trade_equities', 'RED'], ['trade_crypto', 'RED'], ['trade_prediction', 'RED'], ['treasury_sweep', 'RED'],
  ['price_lock', 'AMBER'], ['cover', 'RED'], ['payouts_to_people', 'RED'],
].map(([capability, cls]) => ({ capability, name: capability, class: cls, real_money: false, level_needed: LEVEL_NEEDED[capability] ?? 'L2' }))

/** B34.4 — Lens's simulated market's quotes (B22.8): the ECB's reference rates, a few of them, fixed. */
export const SIM_QUOTES = [['EUR', '1.17'], ['GBP', '1.35'], ['JPY', '0.0068']].map(([instrument, price_usd]) => ({ instrument, price_usd, rate_date: '2026-10-02' }))
const SIM_NOTICE = "Simulated: executed by Talyvor's simulator at the ECB reference rate. No order is ever sent to a market."
/** B34.4 — two of Lens's rule templates (economy.RuleTemplates), each naming the rules it sets. */
const RULE_TEMPLATES: { id: string; name: string; summary: string; rules: Partial<Rules> }[] = [
  { id: 'support-bot', name: 'Support bot', summary: 'Answers customers: small requests, a daily limit, a person above 5 LXC.', rules: { max_per_request_ulxc: 500_000, daily_limit_ulxc: 20_000_000, approval_above_ulxc: 5_000_000 } },
  { id: 'research-agent', name: 'Research agent', summary: 'Reads and summarises: a monthly limit.', rules: { monthly_limit_ulxc: 200_000_000 } },
]

const noRules = (): Rules => ({ max_per_request_ulxc: 0, hourly_limit_ulxc: 0, daily_limit_ulxc: 0, weekly_limit_ulxc: 0, monthly_limit_ulxc: 0, model_daily_limits_ulxc: {}, requests_per_minute: 0, approval_above_ulxc: 0,
  allowed_models: [], allowed_providers: [], allowed_listings: [], allowed_payees: [], blocked_payees: [], payee_daily_limits_ulxc: {}, active_from: '', active_until: '', timezone: '', pause_on_unusual_spend: false,
  max_commitment_ulxc: 0, allowed_licences: [], may_subscribe: false })

const lxc = (ulxc: number): string => String(ulxc / 1e6)

/** The name a per-model cap knows a model by, as Lens's economy.modelCapKey: lower-case, no dated or -latest suffix. */
const modelCapKey = (model: string): string => model.trim().toLowerCase().replace(/-(\d{8}|\d{4}-\d{2}-\d{2}|latest)$/, '')

/** The caps a save names, by modelCapKey, the zeros (no cap) left out — as Lens stores them. */
const modelCaps = (caps: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(caps).filter(([, v]) => v > 0).map(([m, v]) => [modelCapKey(m), v]))
/** µLXC per µUSD (LXC is pegged at $0.10), and µUSD a penny buys, at the stub's fixed pound. */
const ULXC_PER_USD_MICRO = 10
/** B28.385 — the invoice the period in progress will be, as Lens lists it. */
const UPCOMING = 'upcoming'
/** B32.79 — the most trial uses one offer may give (Lens market.DefaultTrialMax, LENS_MARKET_TRIAL_MAX) */
const TRIAL_MAX = 5
/** B32.76 — what each licence allows (Lens market.LicenceTerms). */
const LICENCE_TERMS: Record<string, string> = {
  personal: 'One person. No agent keys, and not inside a product sold to others.',
  commercial: "The buying workspace's people and agents, inside its own products.",
  enterprise: "Commercial, for up to the offer's seats of people and all of the workspace's agents.",
}
const USD_MICROS_PER_PENNY = 12_700
const id = (prefix: string): string => prefix + randomBytes(8).toString('hex')
/** B32.98 — the EU's member states, whose residents DAC7 covers (Lens platformreport.memberStates). */
const MEMBER_STATES = new Set(['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT',
  'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'])
/** B32.98 — one quarter's figures of a platform-report record, or the year's (Lens platformreport.Quarter). */
interface ReportQuarter { consideration_usd_micros: number; activities: number; fees_usd_micros: number; taxes_withheld_usd_micros: number }
/** B32.98 — one platform-report file written (Lens platformreport.Run). */
interface ReportRun { id: string; year: number; funding: string; format: string; generated_at: string; operator: string; rows: number; sha256: string }
/** B41.85 — Lens's age ratings, mildest first, and its content labels (market/content.go). */
const AGE_RATINGS = ['all', '13+', '16+', '18+']
const CONTENT_LABELS = ['adult', 'violence', 'medical_advice', 'financial_advice', 'legal_advice']

/** B32.90 — Lens's controlled list of what a listing can do (market_capabilities, migration 0219), in its order. */
const MARKET_CAPABILITIES = ['summarize', 'extract', 'translate', 'classify', 'code-review', 'sql', 'legal', 'finance', 'write', 'research', 'data-analysis', 'customer-support']

/** B48.1 — an agent's kind and its fiat currency, as Lens allows them; and the assets of its wallets, its fiat one first. */
const WALLET_KIND_REFUSED = "economy: an agent's wallet kind is fiat, crypto or both, its fiat currency GBP, EUR or USD"
const walletKindOK = (kind: string, fiat: string): boolean => ['fiat', 'crypto', 'both'].includes(kind) && ['GBP', 'EUR', 'USD'].includes(fiat)
const walletAssets = (a: { wallet_kind?: string; fiat_currency?: string }): string[] => {
  const fiat = a.fiat_currency ?? 'EUR'
  return a.wallet_kind === 'fiat' ? [fiat] : a.wallet_kind === 'both' ? [fiat, 'USDC'] : ['USDC']
}

export class Bank {
  private readonly d: BankDeps
  /** B32.88 — the rooms' room_* tools on an agent's key (stub-rooms.ts roomAgentTool), as stub-lens.ts sets them. */
  roomTool?: (name: string, args: Record<string, unknown>, ws: string, agent: RoomAgent, judge: Judge) => { ok: true; body: unknown } | { ok: false; error: string }
  private readonly agents = new Map<string, Agent>()
  /** B46.16 — each workspace's name, as Lens B46.15 keeps it. */
  private readonly workspaceNames = new Map<string, string>()
  private readonly keys = new Map<string, Agent>()
  /** B52.34 — each Connect token (talyvor-lens B52.4), to the one agent it may pay from. */
  private readonly connectTokens = new Map<string, Agent>()
  /** B28.359 — each agent key's id, to its key: Lens revokes an agent's key on the workspace's key route. */
  private readonly keyByID = new Map<string, string>()
  private readonly postings: Posting[] = []
  private readonly approvals: Approval[] = []
  private readonly fundRequests: FundRequest[] = []
  /** B17.558 — the payee each payment out's approval showed the owner (Lens B62.1), and why a payment under one was stopped (B62.9). */
  private readonly shownPayee = new Map<string, { kind: string; id: string; name: string }>()
  private readonly stoppedPayment = new Map<string, { changed: string; at: string }>()
  private readonly allPaused = new Map<string, { at: string; reason: string }>()
  /** B28.26 — when each agent's admitted requests were held, as Lens counts its holds for the per-minute rule. */
  private readonly asked = new Map<string, number[]>()
  /** B28.279 — each agent's moves in flight, for move-race. */
  private readonly moving = new Map<string, number>()
  /** B50.16 — agent_pay's idempotency keys, by agent and key: the body first paid and its answer. */
  private readonly agentPayKeys = new Map<string, { body: string; answer: { status: number; body: { error?: string } } }>()
  /** B28.44 — Lens B28.319's agent_rules_proposals an agent filed itself: a higher daily limit, in its rules' currency, and why. */
  private readonly limitRequests: { id: string; ws: string; agent_id: string; daily_limit_minor: number; currency: string; reason: string; status: string; created_at: string }[] = []
  private readonly listings = new Map<string, Listing>()
  private readonly collections = new Map<string, StubCollection>()
  private readonly uses: Use[] = []
  /** B28.385 — each test bill paid, as the Stripe invoice it was: its billing period ran to its payment */
  private readonly invoices: { id: string; ws: string; number: string; period_start: string; period_end: string }[] = []
  private nextPosting = 1
  private readonly transfers: Transfer[] = []
  private readonly requests: MoneyReq[] = []
  private readonly loans: Loan[] = []
  private readonly escrows: Escrow[] = []
  private readonly pots: Pot[] = []
  private readonly schedules: Schedule[] = []
  private readonly cashOuts: CashOut[] = []
  private readonly cards = new Map<string, { frozen: boolean; frozen_at?: string } & Record<string, unknown>>()
  /** B30.139 — the Stripe events that settled a purchase held on an agent's account: each settles once. */
  private readonly settledCardEvents = new Set<string>()
  /** B28.84 — each workspace's passkeys (Lens B19.16): once it has one, a decision must carry an assertion. */
  private readonly passkeys = new Map<string, { credential_id: string; name: string; created_at: string }[]>()
  /** B17.611 — each schedule challenge not yet spent, by the challenge: the act it was issued for. */
  private readonly scheduleChallenges = new Map<string, string>()
  /** B30.126 — each passkey's public key (SPKI, base64url), by credential id, which a payee's confirmation is verified with. */
  private readonly passkeyKeys = new Map<string, string>()
  /** B50.38 — Lens B55.1: an unsigned second passkey waits here, signing nothing, until a key the workspace has lets it in. */
  private readonly enrolments = new Map<string, { id: string; ws: string; kind: string; name: string; code: string; status: string; created_at: string; expires_at: string }>()
  /** B28.68 — each workspace's live recovery code (Lens B55.48), made with its first key and spent by a recovery. */
  private readonly recoveryCodes = new Map<string, string>()
  /** B28.68 — each workspace's lost-phone lockdown (Lens B41.116), lifted or not. */
  private readonly lockdowns = new Map<string, { started_at: string; reason: string; lifted_at?: string }>()
  private readonly reports: Report[] = []
  private readonly accounts = new Map<string, ConnectAccount>()
  private readonly payouts: Payout[] = []
  /** B32.98 — every platform-report file written, newest first. */
  private readonly reportRuns: ReportRun[] = []
  /** B32.97 — the self-billed invoice each payout to a self-billing seller is, by payout id. */
  private readonly selfBills = new Map<string, SelfBill>()
  private readonly cardAuths: CardAuth[] = []
  // B34.4
  private readonly grants: Grant[] = []
  // B41.85 — each workspace's content filter, and the listings it blocked as `${ws}|${listing}`.
  private readonly contentFilters = new Map<string, { max_age_rating: string; blocked_labels: string[]; updated_at: string }>()
  private readonly blocked = new Set<string>()
  private readonly lineage: Edge[] = []
  private readonly licences: StubLicence[] = []
  private readonly portfolios: Portfolio[] = []

  /** B32.66 — buyers' tax profiles, each billed use's tax, receipts and sellers' tax details (stub-tax.ts). */
  private readonly tax: TaxDesk
  /** B30.117 — the workspace's verification levels (stub-verification.ts). */
  private readonly verification: VerificationDesk
  /** B30.126 — the workspace's saved outside payees (stub-payees.ts). */
  private readonly payees: PayeeDesk
  /** B61.48 — Instant transfer, Help's requests and the account's kind (stub-launch.ts). */
  private readonly launch: LaunchDesk
  /** B40.26 — signed permission mandates and their evaluator (stub-permission-mandates.ts). */
  private readonly permissionMandates: PermissionMandateDesk
  /** B40.28 — the phone app's device keys, which sign approvals (stub-device-keys.ts). */
  private readonly devices: DeviceKeyDesk
  /** B40.27 — prepared payment requests, judged against the saved payees and the mandates (stub-payment-requests.ts). */
  private readonly paymentRequests: PaymentRequestDesk
  /** B48.38 — agents' smart accounts, the owner's spend permissions and the agents' crypto sends (stub-spend-permissions.ts). */
  private readonly spendPermissions: SpendPermissionDesk
  /** B48.21 — the wallets of agents it funds: top-up, the owner's signed sends, requests, freeze, sweep and the ledger (stub-crypto-wallet.ts). */
  private readonly cryptoWallets: CryptoWalletDesk
  /** B30.122 — each B30 capability's terms and the workspace's acceptances (stub-terms.ts). */
  private readonly terms: TermsDesk
  /** B52.28 — Scan agents' watches and the public track record (stub-scan.ts). */
  readonly scan: ScanDesk
  /** B30.118 — each agent's Know Your Agent credential (stub-kya.ts). */
  private readonly kya: KYADesk
  /** B46.21 — payout details and earnings paid out, a Room's split among them (stub-earnings.ts). */
  private readonly earningsPayouts: EarningsDesk
  /** B17.588 — Lens B28.344's signed wallet webhooks (stub-wallet-webhooks.ts). */
  private readonly walletWebhooks: WalletWebhookDesk
  /** B32.89 — reviews, the trust read and the synthetic card link (stub-trust.ts). */
  private readonly trustDesk: TrustDesk
  /** B45.31 — outside agents' signed payment requests and the AP2 key (stub-trust-layer.ts). */
  readonly trustLayer: TrustLayerDesk
  /** B45.28 — the approver agent in force for an agent's requests, by the agent's id, and its open mandate. */
  private readonly approvers = new Map<string, { id: string; approver: string; limit: number; mandate: string }>()
  /** B45.28 — what proves each approval: the owner's closed mandate, or the approver agent that approved it. */
  private readonly approvalProof = new Map<string, { owner_mandate?: string; approved_by_agent_id?: string }>()
  /** B17.537 — the roles, role sessions and second-approver line (stub-second-approver.ts). */
  readonly second: SecondApproverDesk

  constructor(d: BankDeps) {
    this.d = d
    this.second = new SecondApproverDesk(d.json, (req) => this.body(req), (name) => this.broken(name),
      (ws) => (this.passkeys.get(ws) ?? []).map((k) => k.credential_id))
    this.tax = new TaxDesk(d.json, (req) => this.body(req), (name) => this.broken(name))
    this.verification = new VerificationDesk(d.json, (req) => this.body(req), (name) => this.broken(name))
    this.launch = new LaunchDesk(d.json, (req) => this.body(req), (name) => this.broken(name), (ws, id) => {
      const a = this.agents.get(id)
      return a === undefined || a.ws !== ws ? undefined : a.rules.may_instant_transfer === true
    }, (ws) => this.payees.accountsOf(ws), (ws, agentID, ulxc, fingerprint, newPayee, memo) => {
      // B61.67 — a send judged as Lens judges it: to an account the agent never sent one to it waits for the owner's approval
      // whatever its rules allow, and once that is approved one send of the same goes through; else its rules judge it.
      const a = this.agents.get(agentID)
      if (a === undefined || a.ws !== ws) return { status: 404, error: 'economy: no such agent in this workspace' }
      if (!newPayee) return this.broken('instant-above-sent') ? undefined : this.judge(a, ulxc, { payment: true, fingerprint, memo })
      const ok = this.approvals.find((x) => x.agent_id === a.id && x.fingerprint === fingerprint && x.status === 'approved')
      if (ok !== undefined) return (ok.status = 'used'), undefined
      const filed: Approval = { id: id('apr_'), ws, agent_id: a.id, amount_ulxc: ulxc, model: '', status: 'pending', created_at: new Date().toISOString(), fingerprint, memo }
      this.approvals.unshift(filed)
      return { status: 403, error: `economy: this Instant transfer is to an account the agent has never sent one to — approval ${filed.id} must be approved by the workspace's owner before it is sent again` }
    }, d.planOf)
    this.payees = new PayeeDesk(d.json, (req) => this.body(req), (name) => this.broken(name),
      (ws) => (this.passkeys.get(ws) ?? []).map((k) => ({ credential_id: k.credential_id, public_key: this.passkeyKeys.get(k.credential_id) ?? '' })),
      { read: d.read, base: d.base, appURL: d.appURL })
    // B56.28 — an account's statement holds its conversions (LaunchDesk) and its other postings (PayeeDesk) alike.
    this.payees.onLine = (id, l) => this.launch.post(id, l)
    // B17.615 — an invoice paid by an agent asks the issuer's merchant_acceptance terms (TermsDesk, made below).
    this.payees.termsAccepted = (ws, capability) => this.terms.accepted(ws, capability)
    // B30.137 — credits bought from the company's account land on the workspace's ledger as one purchase row naming the entry.
    this.payees.creditLXC = (ws, ulxc, metadata) => {
      this.d.credit(ws, ulxc, 'purchase', `bought from the company's ${String(metadata.currency)} account`, metadata)
      return this.d.workspace(ws)?.balance ?? 0
    }
    // B30.127 — an agent's payment out from its own account is judged by its rules, at what it is worth in LXC.
    this.payees.judgeAgentPayment = (ws, agentID, ulxc, fingerprint, memo, payee) => {
      const a = this.agents.get(agentID)
      return a === undefined || a.ws !== ws ? undefined : this.judge(a, ulxc, { payment: true, fingerprint, memo, ...(payee === undefined ? {} : { sent: { kind: 'outside', ...payee } }) })
    }
    this.permissionMandates = new PermissionMandateDesk(d.json, (req) => this.body(req), (name) => this.broken(name),
      (ws) => (this.passkeys.get(ws) ?? []).map((k) => ({ credential_id: k.credential_id, public_key: this.passkeyKeys.get(k.credential_id) ?? '' })))
    this.paymentRequests = new PaymentRequestDesk(d.json, d.read, (name) => this.broken(name), (ws) => this.payees.payeesOf(ws),
      (ws, p) => this.permissionMandates.judge(ws, p),
      // B40.29 — an approval is signed over its challenge by a device key, or by one of the workspace's passkeys (named, as above).
      (ws, a, challenge) => a?.device_id !== undefined ? (a.challenge !== challenge ? "economy: the signature is not over this approval's challenge" : this.devices.refused(ws, a))
        : (this.passkeys.get(ws) ?? []).some((k) => k.credential_id === a?.credential_id) ? undefined : 'economy: the approval is not signed: sign its challenge with a passkey or the phone app',
      (ws, agentID, b) => this.payees.payItem(ws, agentID, b), (ws) => this.payees.billsOf(ws))
    this.spendPermissions = new SpendPermissionDesk(d.json, (req) => this.body(req), (name) => this.broken(name),
      (ws) => (this.passkeys.get(ws) ?? []).map((k) => ({ credential_id: k.credential_id, public_key: this.passkeyKeys.get(k.credential_id) ?? '' })),
      (ws, agentID) => { const a = this.agents.get(agentID); return a !== undefined && a.ws === ws && a.archived_at === undefined && a.wallet_kind !== 'fiat' })
    this.cryptoWallets = new CryptoWalletDesk(d.json, (req) => this.body(req), (name) => this.broken(name),
      (ws) => (this.passkeys.get(ws) ?? []).map((k) => ({ credential_id: k.credential_id, public_key: this.passkeyKeys.get(k.credential_id) ?? '' })),
      (agentID) => this.spendPermissions.account(agentID), (address) => this.spendPermissions.agentAt(address),
      (agentID) => { const a = this.agents.get(agentID); return a === undefined || a.archived_at !== undefined ? undefined : a.ws },
      (ws, agentID) => this.payees.wallet(ws, agentID, 'USDC'))
    this.devices = new DeviceKeyDesk(d.json, (req) => this.body(req), (name) => this.broken(name),
      (ws) => this.recoveryCodes.has(ws) ? undefined : this.newRecoveryCode(ws))
    this.walletWebhooks = new WalletWebhookDesk(d.json, (req) => this.body(req), (name) => this.broken(name))
    this.earningsPayouts = new EarningsDesk(d.json, (req) => this.body(req), (name) => this.broken(name), (ws, agentID, asset) => this.payees.wallet(ws, agentID, asset))
    this.terms = new TermsDesk(d.json, (req) => this.body(req), (name) => this.broken(name), B30_CAPABILITIES)
    this.scan = new ScanDesk(d.json, (req) => this.body(req), (name) => this.broken(name), (ws, agentID) => this.agents.get(agentID)?.ws === ws)
    this.kya = new KYADesk(d.json, (req) => this.body(req), (name) => this.broken(name), (ws, agent) => this.kyaFacts(ws, agent))
    setInterval(() => this.endAgentsDue(), 500).unref()
    this.trustDesk = new TrustDesk({ json: d.json, body: (req) => this.body(req), broken: (name) => this.broken(name),
      listing: (id, viewer) => { const l = this.listings.get(id); return l !== undefined && this.visible(l, viewer) ? l : undefined },
      paid: (listing, buyer) => this.uses.some((u) => u.listing_id === listing && u.buyer === buyer && u.charge === 'billed' && u.refunded_at === undefined),
      payoutsEnabled: (ws) => this.accounts.get(ws)?.payouts_enabled === true,
      lineage: (id) => this.lineageOf(id),
      uses: (id) => this.uses.filter((u) => u.listing_id === id) })
    this.trustLayer = new TrustLayerDesk(d.json, d.read, (name) => this.broken(name), (agentID, asker, key, items, trust) => {
      const a = this.agents.get(agentID)
      if (a === undefined || a.archived_at !== undefined) return { status: 404, body: { error: 'no such agent' } }
      return this.paymentRequests.outside(a.ws, asker, key, items, trust)
    })
  }

  /** B45.28 — the most an agent with rules `r` approves without asking: the lower of its per-request limit and approval amount. */
  private approverLimit(r: Rules): number {
    const set = [r.max_per_request_ulxc, r.approval_above_ulxc].filter((v) => v > 0)
    return set.length === 0 ? 0 : Math.min(...set)
  }

  /** B45.28 — POST /v1/workspaces/{ws}/agents/{id}/approvals/{approvalID}/approve, on the approver agent's own key only: within its
   *  own limit it approves; above it, 409 and the request waits for the owner. STUB_BREAK=approver-over-limit approves anyway. */
  async agentApprove(req: IncomingMessage, res: ServerResponse, key: string, path: string): Promise<boolean> {
    const m = /^\/v1\/workspaces\/([^/]+)\/agents\/([^/]+)\/approvals\/([^/]+)\/approve$/.exec(path)
    const who = this.agentOfKey(key)
    if (m === null || req.method !== 'POST') return false
    if (who === undefined || who.ws.id !== m[1] || who.agent.id !== m[2]) return this.d.json(res, 403, { error: "only the approver agent's own key may approve as it" }), true
    const a = this.approvals.find((x) => x.id === m[3] && x.ws === m[1] && x.status === 'pending')
    if (a === undefined) return this.d.json(res, 404, { error: 'economy: no such pending approval in this workspace' }), true
    const set = this.approvers.get(a.agent_id)
    if (set?.approver !== who.agent.id) return this.d.json(res, 403, { error: "economy: this agent is not the approver of that agent's requests" }), true
    const limit = Math.min(set.limit, this.approverLimit(who.agent.rules) || set.limit)
    if (a.amount_ulxc > limit && !this.broken('approver-over-limit')) {
      return this.d.json(res, 409, { error: "economy: above the approver's own limits — the request waits for the workspace's owner" }), true
    }
    a.status = 'approved'
    a.decided_at = new Date().toISOString()
    this.approvalProof.set(a.id, { approved_by_agent_id: who.agent.id })
    const { fingerprint: _f, ws: _w, ...out } = a
    return this.d.json(res, 200, out), true
  }

  /** B30.109 — the compliance cases screening opened, in `status` ('' for all), newest first (stub-payees.ts). */
  complianceCases(status: string): unknown[] {
    return this.payees.complianceCases(status)
  }

  /** B30.119 — the monitoring alerts on `caseID` ('' for all), newest first (stub-payees.ts). */
  complianceAlerts(caseID: string): unknown[] {
    return this.payees.complianceAlerts(caseID)
  }

  /** B48.1 — `agentID`'s wallet in `asset` (the owner's for ''), as Lens answers it: the sandbox's, so no receive details and mode TEST. */
  private walletOf(ws: string, agentID: string, asset: string): Record<string, unknown> {
    const w = this.payees.wallet(ws, agentID, asset)
    return { account_id: w.id, agent_id: agentID, asset, partner: 'sandbox', balance_minor: w.balance_minor, test_minor: w.test_minor, live_minor: w.live_minor, receive: { asset: '' }, mode: 'TEST' }
  }

  private walletsOf(a: Agent): Record<string, unknown> {
    return { agent_id: a.id, wallet_kind: a.wallet_kind ?? 'crypto', fiat_currency: a.fiat_currency ?? 'EUR', wallets: walletAssets(a).map((asset) => this.walletOf(a.ws, a.id, asset)) }
  }

  /** B40.29 — the payment-request routes on an agent's own key, which Lens judges as the agent itself. */
  async agentPaymentRequests(req: IncomingMessage, res: ServerResponse, path: string, key: string): Promise<boolean> {
    const who = this.agentOfKey(key)
    const keyID = [...this.keyByID].find(([, k]) => k === key)?.[0] ?? ''
    return who !== undefined && this.paymentRequests.route(req, res, who.ws.id, path, who.agent.id, keyID)
  }

  /** B48.27 — a payment out on an agent's own key, from its wallet in the currency (stub-payees.ts). */
  async agentPayments(req: IncomingMessage, res: ServerResponse, path: string, key: string): Promise<boolean> {
    const who = this.agentOfKey(key)
    if (who === undefined || path !== '/v1/money/payments' || req.method !== 'POST') return false
    return await this.payees.agentPay(req, res, who.ws.id, who.agent.id), true
  }

  /** B17.559 — an agent's own key asks for a mandate on its own account (stub-payees.ts). */
  async agentMandates(req: IncomingMessage, res: ServerResponse, path: string, key: string): Promise<boolean> {
    const who = this.agentOfKey(key)
    return who !== undefined && this.payees.agentMandate(req, res, who.ws.id, who.agent.id, path)
  }

  /** B48.38 — an agent's crypto sends on its own key, under the owner's spend permission (stub-spend-permissions.ts). */
  async agentCryptoSends(req: IncomingMessage, res: ServerResponse, path: string, key: string): Promise<boolean> {
    const m = /^\/v1\/workspaces\/([^/]+)(\/agents\/[^/]+\/crypto-sends.*)$/.exec(path)
    const who = this.agentOfKey(key)
    if (m === null || who === undefined) return false
    if (who.ws.id !== m[1]) return this.d.json(res, 403, { error: 'forbidden' }), true
    // B17.561 — a wallet the crypto wallet desk keeps answers its agent's own sends there.
    if (await this.cryptoWallets.route(req, res, who.ws.id, m[2], who.agent.id)) return true
    return this.spendPermissions.route(req, res, who.ws.id, m[2], who.agent.id)
  }

  /** B46.20 — the card routes on an agent's own key, which Lens judges as the agent itself (stub-payees.ts). */
  async agentCards(req: IncomingMessage, res: ServerResponse, path: string, key: string): Promise<boolean> {
    const who = this.agentOfKey(key)
    return who !== undefined && this.payees.cardRoute(req, res, who.ws.id, path, who.agent.id)
  }

  /** The workspace and agent an agent key belongs to. */
  agentOfKey(key: string): { ws: BankWorkspace; agent: Agent } | undefined {
    const a = this.keys.get(key)
    const ws = a === undefined ? undefined : this.d.workspace(a.ws)
    return a === undefined || ws === undefined ? undefined : { ws, agent: a }
  }

  /**
   * B28.426 — a Chat question asked through a listing (X-Talyvor-Listing; talyvor-lens B28.186): one use of it, charged as a
   * marketplace use is — the seller's own and a free listing for nothing, any other billed on the buyer's bill. Undefined, and
   * nothing charged, for a listing the buyer cannot see or one taken down. STUB_BREAK=chat-listing-unbilled bills nothing.
   */
  chatListingUse(buyer: string, listingID: string): string | undefined {
    const l = this.listings.get(listingID)
    if (l === undefined || !this.visible(l, buyer) || l.review_status === 'taken_down') return undefined
    const charge = l.workspace_id === buyer ? 'own' : l.price_per_use_ulxc === 0 ? 'free' : 'billed'
    if (!this.broken('chat-listing-unbilled')) {
      this.uses.push({ id: id('use_'), listing_id: l.id, seller: l.workspace_id, buyer, agent_id: '', price_ulxc: charge === 'billed' ? l.price_per_use_ulxc : 0,
        charge, used_at: new Date().toISOString(), payee_agent_id: '', memo: '' })
    }
    return charge
  }

  /**
   * B41.208 — the model a listing called as a model ("listing/<id>", talyvor-lens B41.79) runs on: its artifact's own.
   * Undefined for a listing that names none.
   */
  listingModel(listingID: string): string | undefined {
    const m = this.listings.get(listingID)?.artifact.model
    return typeof m === 'string' && m !== '' ? m : undefined
  }

  /** B28.359 — revokes one of the workspace's agent keys by its id, as Lens's DELETE …/api-keys/{id} does; false: no such key. */
  revokeAgentKey(wsID: string, keyID: string): boolean {
    const key = this.keyByID.get(keyID)
    if (key === undefined || this.keys.get(key)?.ws !== wsID) return false
    this.keys.delete(key)
    this.keyByID.delete(keyID)
    return true
  }

  private balance(account: string): number {
    return this.postings.filter((p) => p.account === account).reduce((s, p) => s + p.amount_ulxc, 0)
  }

  private post(ws: string, kind: string, legs: [string, number, string][], ref?: string, model?: string): string {
    const entry = id('ent_')
    const at = new Date().toISOString()
    for (const [account, amount, counterparty] of legs) {
      this.postings.push({ posting_id: this.nextPosting++, entry_id: entry, at, ws, account, kind, amount_ulxc: amount, counterparty, ref, ...(model === undefined ? {} : { model }) })
    }
    return entry
  }

  private book(ws: BankWorkspace): object {
    const agents = [...this.agents.values()].filter((a) => a.ws === ws.id).map((a) => ({
      id: a.id, name: a.name, balance_ulxc: this.balance(`agent:${a.id}`),
      pots_ulxc: this.pots.filter((p) => p.agent_id === a.id).reduce((s, p) => s + this.balance(`pot:${p.id}`), 0),
      spent_ulxc: this.postings.filter((p) => p.account === `agent:${a.id}` && (p.kind === 'spend' || p.kind === 'platform_fee')).reduce((s, p) => s - p.amount_ulxc, 0),
      keys: a.keys, created_at: a.created_at, paused_at: a.paused_at, paused_reason: a.paused_reason, owner_user_id: a.owner_user_id, verified: false,
      description: a.description ?? '', archived_at: a.archived_at, kind: a.kind ?? 'agent',
      ends_at: a.ends_at ?? null, ended_at: a.ended_at ?? null, end_left: a.ended_at === undefined ? null : [],
      // B17.595 — Lens marks an agent Sandbox agent made; STUB_BREAK=sandbox-unmarked is a Lens that does not.
      sandbox: a.sandbox !== undefined && !this.broken('sandbox-unmarked'),
    }))
    const allocated = agents.reduce((s, a) => s + a.balance_ulxc + a.pots_ulxc, 0)
    const paused = this.allPaused.get(ws.id)
    return {
      workspace_balance_ulxc: ws.balance, allocated_ulxc: allocated, unallocated_ulxc: ws.balance - allocated,
      spent_ulxc: agents.reduce((s, a) => s + a.spent_ulxc, 0), agents,
      ...(paused === undefined ? {} : { all_paused_at: paused.at, all_paused_reason: paused.reason }),
    }
  }

  /**
   * Lens's agent rules (economy/agent_rules.go), in its order: the pauses, the models, a payment's payee (B28.27), the limit per
   * request, the hour's, day's, week's and month's limits, the model's day, the payee's day (B28.28), then the approval amount. A refusal is 403 naming the rule
   * (429 for the requests-a-minute rule, checked after the models, B28.26);
   * a request above the approval amount files an approval, and an approved one goes through once.
   */
  judge(agent: Agent, amount: number, req: { model?: string; provider?: string; listing?: string; payment?: boolean; payee?: Agent; memo?: string; fingerprint: string
    /** B17.558 — the outside payee a payment out would be sent to, which its approval must have shown (Lens B62.1). */
    sent?: { kind: string; id: string; name: string } }):
    { status: number; error: string; approval_id?: string } | undefined {
    const rule = (s: string) => ({ status: 403, error: `the agent's spending rules refuse this request: ${s}` })
    const all = this.allPaused.get(agent.ws)
    if (all !== undefined) return rule(`every agent in this workspace is paused (${all.reason || "paused by the workspace's owner"}) — the workspace's owner can resume them`)
    if (agent.paused_at !== undefined) return rule(`the agent is paused (${agent.paused_reason || "paused by the workspace's owner"}) — the workspace's owner can resume it`)
    const r = this.rulesInForce(agent)
    const what = req.payment ? 'payment' : 'request'
    // B28.281 — the agent's hours, read in its timezone; a window whose end is before its start crosses midnight.
    if (r.active_from && r.active_until) {
      const [h, min] = new Intl.DateTimeFormat('en-GB', { timeZone: r.timezone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .format(new Date()).split(':').map(Number)
      const at = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
      const m = h * 60 + min
      const from = at(r.active_from)
      const until = at(r.active_until)
      const inside = from <= until ? from <= m && m < until : m >= from || m < until
      if (!inside) return rule(`the agent may spend only between ${r.active_from} and ${r.active_until} (${r.timezone || 'UTC'})`)
    }
    if (r.allowed_models.length > 0 && !req.payment && !r.allowed_models.includes(req.model ?? '')) return rule(`the agent may not use the model "${req.model}"`)
    if (r.allowed_providers.length > 0 && !req.payment && !r.allowed_providers.includes(req.provider ?? '')) return rule(`the agent may not use the provider "${req.provider}"`)
    if (r.allowed_listings.length > 0 && req.listing !== undefined && !r.allowed_listings.includes(req.listing)) {
      return rule(`the agent may not use the marketplace listing "${req.listing}"`)
    }
    if (req.payment && req.payee !== undefined) {
      // B28.27 — a payee is named by its own id or its company's, as Lens's payeeIDs reads it.
      const ids = [req.payee.id, req.payee.ws]
      if (ids.some((x) => r.blocked_payees.includes(x))) return rule(`the agent may not pay agent "${req.payee.id}"`)
      if (r.allowed_payees.length > 0 && !ids.some((x) => r.allowed_payees.includes(x))) {
        return rule(`the agent may pay only the payees its rules name, and agent "${req.payee.id}" is not one`)
      }
    }
    if (r.requests_per_minute > 0 && !req.payment) {
      const since = Date.now() - 60_000
      const asked = (this.asked.get(agent.id) ?? []).filter((t) => t > since).length
      if (asked >= r.requests_per_minute) {
        return { status: 429, error: `the agent's spending rules refuse this request: the agent may make ${r.requests_per_minute} requests a minute and has made ${asked} in the last minute; try again shortly` }
      }
    }
    if (r.max_per_request_ulxc > 0 && amount > r.max_per_request_ulxc && this.d.brk !== 'agent-limit') {
      return rule(`this ${what} would cost up to ${lxc(amount)} LXC; the agent's limit per request is ${lxc(r.max_per_request_ulxc)} LXC`)
    }
    const spent = this.postings.filter((p) => p.account === `agent:${agent.id}` && (p.kind === 'spend' || p.kind === 'platform_fee' || (p.kind === 'pay' && p.amount_ulxc < 0)))
      .reduce((s, p) => s - p.amount_ulxc, 0)
    for (const [limit, name] of [[r.hourly_limit_ulxc, 'hourly'], [r.daily_limit_ulxc, 'daily'], [r.weekly_limit_ulxc, 'weekly'], [r.monthly_limit_ulxc, 'monthly']] as const) {
      if (limit > 0 && spent + amount > limit) {
        // B61.16: as Lens's agent_rules.go writes it, in dollars alone.
        return rule(`the agent has spent ${dollarsCell(spent)} of its ${name} limit of ${dollarsCell(limit)}, and this ${what} would cost up to ${dollarsCell(amount)}`)
      }
    }
    const modelCap = r.model_daily_limits_ulxc[modelCapKey(req.model ?? '')] ?? 0
    if (modelCap > 0 && !req.payment) {
      const today = new Date(new Date().toISOString().slice(0, 10)).toISOString()
      const onModel = this.postings.filter((p) => p.account === `agent:${agent.id}` && p.kind === 'spend' && p.model === modelCapKey(req.model ?? '') && p.at >= today)
        .reduce((s, p) => s - p.amount_ulxc, 0)
      if (onModel + amount > modelCap) {
        return rule(`the agent has spent ${lxc(onModel)} LXC of its daily limit of ${lxc(modelCap)} LXC for the model "${req.model}", and this request would cost up to ${lxc(amount)} LXC`)
      }
    }
    if (req.payment && req.payee !== undefined) {
      // B28.28 — what it has paid the payee today, by the payee's id or its company's, as Lens's agent_payee_payments counts it.
      const today = new Date(new Date().toISOString().slice(0, 10)).toISOString()
      for (const pid of [req.payee.id, req.payee.ws]) {
        const limit = r.payee_daily_limits_ulxc[pid] ?? 0
        if (limit <= 0) continue
        const paid = this.postings.filter((p) => p.account === `agent:${agent.id}` && p.kind === 'pay' && p.amount_ulxc < 0 && p.at >= today &&
          [p.counterparty.slice('agent:'.length), this.agents.get(p.counterparty.slice('agent:'.length))?.ws].includes(pid)).reduce((s, p) => s - p.amount_ulxc, 0)
        if (paid + amount > limit) {
          return rule(`the agent has paid ${lxc(paid)} LXC today of its daily limit of ${lxc(limit)} LXC for "${pid}", and this payment would cost ${lxc(amount)} LXC`)
        }
      }
    }
    // B28.315 — over the workspace's second-approver line a payment waits for two approvers, whatever the agent's rules ask.
    const overLine = req.payment === true && this.second.over(agent.ws, amount)
    if ((r.approval_above_ulxc > 0 && amount > r.approval_above_ulxc) || overLine) {
      // B17.593 — Lens B50.18: one past its life is expired, unused, and the request asks again.
      let lapsed = false
      for (const x of this.approvals) {
        if (x.agent_id !== agent.id || x.fingerprint !== req.fingerprint || x.status !== 'approved' || x.expires_at === undefined) continue
        if (Date.parse(x.expires_at) > Date.now() || this.broken('approval-never-expires')) continue
        x.status = 'expired'
        lapsed = true
      }
      const ok = this.approvals.find((a) => a.agent_id === agent.id && a.fingerprint === req.fingerprint && a.status === 'approved')
      if (ok !== undefined) {
        // B17.558 — Lens B62.1: not the payment the owner was shown, so nothing is sent and the approval stays approved; B62.9 keeps why.
        const shown = this.shownPayee.get(ok.id)
        if (shown !== undefined && req.sent !== undefined && (shown.kind !== req.sent.kind || shown.id !== req.sent.id)) {
          if (!this.broken('stopped-not-kept')) this.stoppedPayment.set(ok.id, { changed: 'payee', at: new Date().toISOString() })
          return { status: 403, error: `the agent's spending rules refuse this request: this payment is not the one you approved, so nothing was sent. ` +
            `You approved ${lxc(amount)} LXC to ${shown.name}, and it would have sent ${lxc(amount)} LXC to ${req.sent.name}` }
        }
        ok.status = 'used'
        return undefined
      }
      // B50.18 — an allowance lets a payment through, but not one already waiting for its own tap.
      // STUB_BREAK=allow-releases-waiting lets the waiting one through too.
      const allow = req.payee === undefined ? undefined : r.payee_allowances?.[req.payee.id]
      if (allow !== undefined && !overLine) {
        const since = new Date().toISOString().slice(0, allow.per === 'day' ? 10 : 7)
        const paid = this.postings.filter((p) => p.account === `agent:${agent.id}` && p.kind === 'pay' && p.amount_ulxc < 0 && p.at >= since &&
          p.counterparty === `agent:${req.payee?.id}`).reduce((s, p) => s - p.amount_ulxc, 0)
        const waiting = this.approvals.some((a) => a.agent_id === agent.id && a.fingerprint === req.fingerprint && a.status === 'pending')
        if (paid + amount <= allow.amount_ulxc && (!waiting || this.broken('allow-releases-waiting'))) return undefined
      }
      const a: Approval = { id: id('apr_'), ws: agent.ws, agent_id: agent.id, amount_ulxc: amount, model: req.model ?? '', status: 'pending',
        created_at: new Date().toISOString(), fingerprint: req.fingerprint,
        ...(req.payee === undefined ? {} : { payee: { kind: 'agent', id: req.payee.id, name: req.payee.name } }), ...(req.memo ? { memo: req.memo } : {}),
        ...(overLine ? { over_second_approver_line: true } : {}) }
      this.approvals.unshift(a)
      if (req.sent !== undefined) this.shownPayee.set(a.id, req.sent)
      if (lapsed) {
        return { status: 403, error: `the approval expired, ask again: this request would cost up to ${lxc(amount)} LXC, and approval ${a.id}, a fresh one, must be approved by the workspace's owner before it is retried`,
          approval_id: a.id }
      }
      return { status: 403, error: `economy: this request would cost up to ${lxc(amount)} LXC, above the agent's approval amount — approval ${a.id} must be approved by the workspace's owner before it is retried`,
        approval_id: a.id }
    }
    return undefined
  }

  /** An agent's proxied request, judged at its worst case before the model; undefined lets it through. */
  admit(agent: Agent, worst: number, model: string, prompt: string, provider: string): { status: number; error: string } | undefined {
    const refused = this.judge(agent, worst, { model, provider, fingerprint: createHash('sha256').update(`${agent.id}\0${model}\0${prompt}`).digest('hex') })
    if (refused !== undefined) return refused
    if (worst > this.balance(`agent:${agent.id}`)) return { status: 402, error: 'agent LXC sub-budget exceeded or insufficient balance' }
    this.asked.set(agent.id, [...(this.asked.get(agent.id) ?? []), Date.now()])
    return undefined
  }

  /** What a served request cost, posted from the agent to spend, naming its model — beside the workspace's ledger row —
   *  and B32.11's platform fee on it, its own posting. */
  spent(agent: Agent, charge: number, model: string, fee: number, kind: 'spend' | 'hold' = 'spend'): string | undefined {
    const entry = charge > 0 ? this.post(agent.ws, kind, [[`agent:${agent.id}`, -charge, 'spend'], ['spend', charge, `agent:${agent.id}`]], undefined, modelCapKey(model)) : undefined
    if (fee > 0) this.post(agent.ws, 'platform_fee', [[`agent:${agent.id}`, -fee, 'spend'], ['spend', fee, `agent:${agent.id}`]], undefined, modelCapKey(model))
    // B28.377 — the spend line's entry: a scheduled prompt's run names the statement line it was charged on.
    // B17.223 — `kind` 'hold' posts it as Lens does with reservations on, where the run names the hold.
    return entry
  }

  /**
   * B30.118 — what an agent's Know Your Agent credential says now (Lens economy.AgentKYAFacts): its name, its owner's levels,
   * every capability at test money, and the limits its rules set; standing frozen or archived when it may have none.
   */
  private kyaFacts(wsID: string, agentID: string): KYAFacts | undefined {
    const a = this.agents.get(agentID)
    if (a === undefined || a.ws !== wsID) return undefined
    const r = a.rules
    const limits = Object.fromEntries((['max_per_request_ulxc', 'hourly_limit_ulxc', 'daily_limit_ulxc', 'weekly_limit_ulxc', 'monthly_limit_ulxc',
      'approval_above_ulxc', 'max_commitment_ulxc', 'requests_per_minute'] as const).map((k): [string, number] => [k, r[k] ?? 0]).filter(([, v]) => v > 0))
    return { agent: { id: a.id, name: a.name }, owner: { workspace_id: wsID, ...this.verification.levels(wsID) },
      capabilities: [...CAPABILITIES, CARD_CAPABILITY, ...B30_CAPABILITIES].map((c) => ({ capability: c.capability, money: 'test' })), limits,
      standing: a.archived_at !== undefined ? 'archived' : a.paused_at !== undefined || this.allPaused.has(wsID) ? 'frozen' : '' }
  }

  /** B30.118 — the Know Your Agent routes anyone may call: the published keys, the revocation list and verify (stub-kya.ts). */
  /** B30.130 — the pay page behind an invoice's link, which anyone with the link reads; B30.97 — its card button and the stub's
   * checkout page (stub-payees.ts). */
  invoicePayPage(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    return this.payees.payPage(req, res, path)
  }

  /** B30.128 — an outside business's pull on its mandate's key, which carries no workspace credential (stub-payees.ts). */
  mandatePull(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    return this.payees.mandatePull(req, res, path)
  }

  /** B30.133 — a payment in through the money layer sandbox's signed webhook, which carries no credential (stub-payees.ts). */
  moneyWebhook(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    return this.payees.moneyWebhook(req, res, path)
  }

  async kyaPublic(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    return this.kya.route(req, res, path)
  }

  /** B28.377 — one of the workspace's agents, by its id: a scheduled prompt runs as the agent that pays for it. */
  agentIn(wsID: string, agentID: string): Agent | undefined {
    const a = this.agents.get(agentID)
    return a?.ws === wsID && a.archived_at === undefined ? a : undefined
  }

  /** B32.12 — the workspace's agents a plan counts: every one not archived. B32.85 — a room's wallet is not counted. */
  activeAgents(ws: string): number {
    return [...this.agents.values()].filter((a) => a.ws === ws && a.archived_at === undefined && a.kind !== 'room').length
  }

  /** B32.85 — a room's wallet, opened with its room (Lens B32.32): an agent of kind room with one key whose plaintext nobody keeps. */
  openRoomWallet(ws: string, agentID: string, name: string): void {
    this.agents.set(agentID, { id: agentID, ws, name, owner_user_id: ws, created_at: new Date().toISOString(), keys: [id('key_')], rules: noRules(), kind: 'room' })
  }

  /**
   * B45.36 — Lens B45.7's StartWorkspace: a new workspace's first agent with one key, funded `money` the workspace was just
   * credited. STUB_BREAK=first-agent-twice gives a workspace that already has one another.
   */
  startWorkspace(ws: string, money: number): { agent: Agent; key: string; key_id: string } | undefined {
    if (this.activeAgents(ws) > 0 && !this.broken('first-agent-twice')) return undefined
    const a: Agent = { id: id('agt_'), ws, name: 'My first agent', owner_user_id: ws, created_at: new Date().toISOString(), keys: [], rules: noRules() }
    this.agents.set(a.id, a)
    const key = 'tlv_' + randomBytes(24).toString('hex')
    const keyID = id('key_')
    this.keys.set(key, a)
    this.keyByID.set(keyID, key)
    a.keys.push(keyID)
    if (money > 0) this.post(ws, 'fund', [['workspace', -money, `agent:${a.id}`], [`agent:${a.id}`, money, 'workspace']], 'starter')
    return { agent: a, key, key_id: keyID }
  }

  /** B32.85 — what one agent holds, as its postings sum. */
  /** B41.147 — whether two workspaces share a card, as the trust desk recorded it (a room's objection panel is drawn apart). */
  cardLinked(a: string, b: string): boolean {
    return this.trustDesk.linked(a, b)
  }

  /** B61.51 — the level a workspace's checks reach, "L0" to "L3" (stub-verification.ts). */
  verificationLevel(ws: string): string {
    return this.verification.levels(ws).level
  }

  /** B40.23 — whether a workspace's owner passed the identity check (L2), as Lens economy.IdentityChecked reads a synthetic one. */
  identityChecked(ws: string): boolean {
    return this.verification.levels(ws).level >= 'L2'
  }

  agentBalance(agentID: string): number {
    return this.balance(`agent:${agentID}`)
  }

  /**
   * B32.86 — a run in a room (Lens B32.33): one use of a room's contribution on its buyer's bill — the room's owner, the
   * room's wallet its agent, or the member paying itself with no agent. The buyer's own listing is charged own.
   */
  roomUse(u: { listing_id: string; seller: string; buyer: string; agent_id: string; price_ulxc: number }): Use {
    const own = u.seller === u.buyer
    const use: Use = { id: id('use_'), ...u, price_ulxc: own ? 0 : u.price_ulxc, charge: own ? 'own' : u.price_ulxc > 0 ? 'billed' : 'free',
      used_at: new Date().toISOString(), payee_agent_id: '', memo: '' }
    this.uses.push(use)
    return use
  }

  /**
   * B32.87 — a room's prize awarded (Lens B32.35): the owner buys the winning contribution at the prize's amount — one
   * billed use of kind prize on its bill, the room's wallet its agent — and holds a perpetual commercial licence to it.
   */
  prizeUse(u: { listing_id: string; version: number; seller: string; buyer: string; agent_id: string; price_ulxc: number; title: string }): { use: Use; licence: { id: string } } {
    const now = new Date().toISOString()
    const lic: StubLicence = { id: id('lic_'), ws: u.buyer, listing_id: u.listing_id, title: u.title, offer_id: '', licence: 'commercial', kind: 'prize', source: 'prize',
      pinned_version: u.version, starts_at: now, ends_at: null, auto_renew: false, status: 'active', use_id: id('use_'), charge: 'billed', price_ulxc: u.price_ulxc,
      created_at: now, key: '', agent_id: u.agent_id }
    const use: Use = { id: lic.use_id, listing_id: u.listing_id, seller: u.seller, buyer: u.buyer, agent_id: u.agent_id, price_ulxc: u.price_ulxc, charge: 'billed',
      used_at: now, payee_agent_id: '', memo: '', licence_id: lic.id }
    this.uses.push(use)
    this.licences.unshift(lic)
    return { use, licence: { ...this.licenceOut(lic), id: lic.id } }
  }

  /** B32.86 — what an agent's billed uses cost this month, as its monthly limit counts them. */
  agentBilledThisMonth(agentID: string): number {
    const month = new Date().toISOString().slice(0, 7)
    return this.uses.filter((u) => u.agent_id === agentID && u.charge === 'billed' && u.used_at.startsWith(month)).reduce((s, u) => s + u.price_ulxc, 0)
  }

  private statement(ws: string, agentID: string | undefined, url: URL): object | string {
    const day = (s: string | null, dflt: Date): Date | undefined => {
      if (s === null || s === '') return dflt
      const t = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s)
      return Number.isNaN(t.getTime()) ? undefined : t
    }
    const now = new Date()
    const from = day(url.searchParams.get('from'), new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)))
    // A posting stamped in this same millisecond is already on the statement; the stub's clock is only that fine.
    const to = day(url.searchParams.get('to'), new Date(now.getTime() + 1))
    if (from === undefined || to === undefined) return 'from and to must be RFC 3339 times or YYYY-MM-DD dates'
    const mine = this.postings.filter((p) => p.ws === ws && (agentID === undefined || p.account === `agent:${agentID}`))
    const before = mine.filter((p) => new Date(p.at) < from)
    const within = mine.filter((p) => new Date(p.at) >= from && new Date(p.at) < to)
    const names = [...new Set([...before, ...within].map((p) => p.account))].sort()
    const running = new Map(names.map((n) => [n, before.filter((p) => p.account === n).reduce((s, p) => s + p.amount_ulxc, 0)]))
    const accounts = names.map((n) => {
      const opening = running.get(n) ?? 0
      const moves = within.filter((p) => p.account === n)
      const inn = moves.filter((p) => p.amount_ulxc > 0).reduce((s, p) => s + p.amount_ulxc, 0)
      const out = moves.filter((p) => p.amount_ulxc < 0).reduce((s, p) => s - p.amount_ulxc, 0)
      return { account: n, opening_ulxc: opening, in_ulxc: inn, out_ulxc: out, closing_ulxc: opening + inn - out }
    })
    const lines = within.map((p) => {
      const after = (running.get(p.account) ?? 0) + p.amount_ulxc
      running.set(p.account, after)
      return { posting_id: p.posting_id, entry_id: p.entry_id, at: p.at, account: p.account, kind: p.kind, amount_ulxc: p.amount_ulxc,
        counterparty: p.counterparty, ref: p.ref, balance_after_ulxc: after }
    })
    // The loans and escrows the workspace (or the agent) is party to, as Lens lists them beside the lines (B22.5, B22.6).
    const party = (wss: string[], agents: string[]) => (agentID === undefined ? wss.includes(ws) : agents.includes(agentID))
    const loans = this.loans.filter((l) => party([l.lender_workspace_id, l.borrower_workspace_id], [l.lender_agent_id, l.borrower_agent_id]))
    const escrows = this.escrows.filter((e) => party([e.payer_workspace_id, e.payee_workspace_id], [e.payer_agent_id, e.payee_agent_id]))
    return { workspace_id: ws, agent_id: agentID, from: from.toISOString(), to: to.toISOString(), accounts, lines, loans, escrows }
  }

  /**
   * B28.326 — one agent's spend over a statement's period as Lens's AgentSpendAnalytics buckets it: each posting out of
   * the agent, and each settle or release back into it, by day in the agent's time zone, model and destination (the
   * entry's other leg), ordered by day, model and destination.
   */
  private analytics(ws: string, a: Agent, period: { from: string; to: string }): object {
    const zone = a.rules.timezone || 'UTC'
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    const from = new Date(period.from)
    const to = new Date(period.to)
    const buckets = new Map<string, { day: string; model: string; destination: string; out_ulxc: number; returned_ulxc: number; spent_ulxc: number; postings: number }>()
    for (const p of this.postings) {
      if (p.ws !== ws || p.account !== `agent:${a.id}` || new Date(p.at) < from || new Date(p.at) >= to) continue
      if (p.amount_ulxc >= 0 && p.kind !== 'settle' && p.kind !== 'release') continue
      const destination = this.postings.find((o) => o.entry_id === p.entry_id && o.posting_id !== p.posting_id)?.account ?? ''
      const b = { day: day.format(new Date(p.at)), model: p.model ?? '', destination }
      const k = `${b.day}\n${b.model}\n${b.destination}`
      const got = buckets.get(k) ?? { ...b, out_ulxc: 0, returned_ulxc: 0, spent_ulxc: 0, postings: 0 }
      if (p.amount_ulxc < 0) got.out_ulxc -= p.amount_ulxc
      else got.returned_ulxc += p.amount_ulxc
      got.spent_ulxc = got.out_ulxc - got.returned_ulxc
      got.postings++
      buckets.set(k, got)
    }
    const list = [...buckets.entries()].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([, b]) => b)
    const out = list.reduce((s, b) => s + b.out_ulxc, 0)
    const returned = list.reduce((s, b) => s + b.returned_ulxc, 0)
    return { workspace_id: ws, agent_id: a.id, from: period.from, to: period.to, time_zone: zone, out_ulxc: out, returned_ulxc: returned,
      spent_ulxc: out - returned, buckets: list }
  }

  /**
   * B28.98 — a period statement as Lens writes it (cmd/lens writeStatement): JSON, or with ?format=csv a header, each
   * account's opening balance, every line, then each account's closing balance; times as Go's RFC 3339 with
   * nanoseconds, a memo a spreadsheet would run as a formula kept as text. B28.55 — with ?format=pdf the statement as
   * Lens B61.131 draws it, each non-empty cell one string the page shows, amounts in dollars. B28.56 — with
   * ?format=journal the journal Lens B28.329 writes: one per entry, a posting in a debit and one out a credit, closed on
   * the counterparty where the statement holds only part of the entry, the entry's agent its cost centre.
   */
  private answerStatement(res: ServerResponse, st: object | string, url: URL): void {
    if (typeof st === 'string') return this.d.json(res, 400, { error: st })
    const format = url.searchParams.get('format')
    if (format !== 'csv' && (format !== 'pdf' || this.broken('statement-pdf-off')) && (format !== 'journal' || this.broken('statement-journal-off'))) {
      const view = this.broken('statement-search-off') ? st : statementView(st as PeriodStatement, url)
      return typeof view === 'string' ? this.d.json(res, 400, { error: view }) : this.d.json(res, 200, view)
    }
    const s = st as { from: string; to: string; accounts: { account: string; opening_ulxc: number; closing_ulxc: number }[];
      lines: { posting_id: number; entry_id: string; at: string; account: string; kind: string; amount_ulxc: number; counterparty: string; ref?: string; balance_after_ulxc: number }[] }
    if (format === 'journal') return this.answerJournal(res, s)
    if (format === 'pdf') {
      // B61.131: one section per account, each its band, its table from the opening to the closing row, then how it adds up.
      const rows = s.accounts.flatMap((x) => {
        const mine = s.lines.filter((l) => l.account === x.account)
        const moneyIn = mine.reduce((t, l) => t + Math.max(l.amount_ulxc, 0), 0)
        const out = mine.reduce((t, l) => t - Math.min(l.amount_ulxc, 0), 0)
        const [o, i, m, c] = [x.opening_ulxc, moneyIn, out, x.closing_ulxc].map(dollarsCell)
        return [
          ['AGENT STATEMENT', x.account],
          ['OPENING BALANCE', o, 'MONEY IN', i, 'MONEY OUT', m, 'CLOSING BALANCE', c],
          ['Opening balance', o.slice(1)],
          ...mine.map((l) => [l.at, l.kind, l.counterparty, dollarsCell(l.amount_ulxc).slice(1), dollarsCell(l.balance_after_ulxc).slice(1)]),
          ['Closing balance', m.slice(1), i.slice(1), c.slice(1)],
          [o, 'opening', '+', i, 'in', '\u2013', m, 'out', '=', c, 'closing', 'Page 1 of 1'],
        ]
      })
      const shown = (v: string) => `(${v.replace(/[()\\]/g, '\\$&')}) Tj`
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="agent-statement-${s.from.slice(0, 10)}-${s.to.slice(0, 10)}.pdf"`,
      })
      res.end(`%PDF-1.4\n${rows.map((r) => r.filter((v) => v !== '').map(shown).join(' ') + '\n').join('')}%%EOF\n`)
      return
    }
    const at = (t: string) => new Date(t).toISOString().replace(/\.(\d*?)0+Z$/, '.$1Z').replace(/\.Z$/, 'Z')
    const text = (v: string) => (v !== '' && '=+-@\t\r'.includes(v[0]) ? `'${v}` : v)
    const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
    const rows = [
      ['posting_id', 'entry_id', 'at', 'account', 'kind', 'amount_ulxc', 'counterparty', 'ref', 'balance_after_ulxc'],
      ...s.accounts.map((x) => ['', '', at(s.from), x.account, 'opening', '', '', '', String(x.opening_ulxc)]),
      ...s.lines.map((l) => [String(l.posting_id), l.entry_id, at(l.at), l.account, l.kind, String(l.amount_ulxc), l.counterparty, text(l.ref ?? ''), String(l.balance_after_ulxc)]),
      ...s.accounts.map((x) => ['', '', at(s.to), x.account, 'closing', '', '', '', String(x.closing_ulxc)]),
    ]
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="agent-statement-${s.from.slice(0, 10)}-${s.to.slice(0, 10)}.csv"`,
    })
    res.end(rows.map((r) => r.map(cell).join(',') + '\n').join(''))
  }

  private answerJournal(res: ServerResponse, s: { from: string; to: string;
    lines: { entry_id: string; at: string; account: string; kind: string; amount_ulxc: number; counterparty: string; ref?: string }[] }): void {
    const text = (v: string) => (v !== '' && '=+-@\t\r'.includes(v[0]) ? `'${v}` : v)
    const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
    const lxc = (ulxc: number) => (ulxc === 0 ? '' : `${Math.floor(ulxc / 1_000_000)}.${String(ulxc % 1_000_000).padStart(6, '0')}`)
    const agent = (account: string) => (account.startsWith('agent:') ? account.slice('agent:'.length) : '')
    const legs = new Map<string, typeof s.lines>()
    for (const l of s.lines) legs.set(l.entry_id, [...(legs.get(l.entry_id) ?? []), l])
    const rows = [['journal_no', 'date', 'account', 'description', 'debit_lxc', 'credit_lxc', 'cost_centre', 'ref']]
    for (const [entry, ls] of legs) {
      const centre = ls.map((l) => agent(l.account) || agent(l.counterparty)).find((c) => c !== '') ?? ''
      const row = (l: (typeof ls)[number], account: string, amount: number) =>
        [entry, l.at.slice(0, 10), account, text(l.kind), lxc(Math.max(amount, 0)), lxc(Math.max(-amount, 0)), centre, text(l.ref ?? '')]
      for (const l of ls) rows.push(row(l, l.account, l.amount_ulxc))
      const sum = ls.reduce((t, l) => t + l.amount_ulxc, 0)
      if (sum !== 0) rows.push(row(ls[0], ls[0].counterparty, -sum))
    }
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="agent-journal-${s.from.slice(0, 10)}-${s.to.slice(0, 10)}.csv"`,
    })
    res.end(rows.map((r) => r.map(cell).join(',') + '\r\n').join(''))
  }

  private async body<T>(req: IncomingMessage): Promise<T> {
    return JSON.parse((await this.d.read(req)) || '{}') as T
  }

  private pay(res: ServerResponse, ws: BankWorkspace, from: Agent, to: string, amount: number, memo: string): void {
    const { json } = this.d
    if (!(amount > 0)) return json(res, 400, { error: 'body must be {"to_agent_id": "<agent>", "amount_ulxc": <positive µLXC>, "memo": "<optional>"}' })
    const payee = this.agents.get(to)
    if (payee === undefined) return json(res, 404, { error: 'economy: no such agent in this workspace' })
    if (payee.id === from.id) return json(res, 400, { error: 'economy: an agent cannot pay itself' })
    const refused = this.judge(from, amount, { payment: true, payee, memo, fingerprint: `pay\0${from.id}\0${to}\0${amount}\0${memo}` })
    // B58.2 — a payment held for the owner answers 202 pending_approval and the approval it filed, on every caller's key
    // (B52.4 first did so for a Connect token); nothing is posted.
    if (refused?.approval_id !== undefined) {
      return json(res, 202, { status: 'pending_approval', approval_id: refused.approval_id, amount_ulxc: amount, message: refused.error })
    }
    if (refused !== undefined) return json(res, refused.status, { error: refused.error })
    if (payee.ws !== ws.id) {
      // B19.15: another company's agent, through the marketplace: one billed use on the payer's bill.
      const use: Use = { id: id('use_'), listing_id: '', seller: payee.ws, buyer: ws.id, agent_id: from.id, price_ulxc: amount, charge: 'billed',
        used_at: new Date().toISOString(), payee_agent_id: payee.id, memo }
      this.uses.push(use)
      return json(res, 200, { entry_id: use.id, from_agent_id: from.id, to_agent_id: payee.id, amount_ulxc: amount,
        from_balance_ulxc: this.balance(`agent:${from.id}`), to_balance_ulxc: 0, memo, to_workspace_id: payee.ws, via: 'marketplace' })
    }
    if (amount > this.balance(`agent:${from.id}`)) return json(res, 409, { error: `economy: the agent holds ${lxc(this.balance(`agent:${from.id}`))} LXC` })
    const entry = this.post(ws.id, 'pay', [[`agent:${from.id}`, -amount, `agent:${payee.id}`], [`agent:${payee.id}`, amount, `agent:${from.id}`]], memo || undefined)
    return json(res, 200, { entry_id: entry, from_agent_id: from.id, to_agent_id: payee.id, amount_ulxc: amount,
      from_balance_ulxc: this.balance(`agent:${from.id}`), to_balance_ulxc: this.balance(`agent:${payee.id}`), memo })
  }

  /** An agent key paying from its own agent — the one workspace route an agent's key may take. */
  /**
   * B28.349 — Lens's /mcp as Chat uses it (talyvor-lens B28.83): tools/list offers wallet_agents_spend, and tools/call
   * answers what the workspace's agents spent in [from, to) — every line that took money out of an agent to someone
   * else — per agent, each line by its entry, as JSON text.
   */
  mcp(ws: string, rpc: { id?: unknown; method?: string; params?: { name?: string; arguments?: { from?: string; to?: string; agent?: string } } }): object {
    const reply = (result: object) => ({ jsonrpc: '2.0', id: rpc.id ?? null, result })
    // B45.34 — prepare_payment, as Chat calls it for a payment the person then approves or declines on the card (B45.2).
    if (rpc.method === 'tools/call' && rpc.params?.name === 'prepare_payment') {
      const got = this.paymentRequests.prepareTool(ws, (rpc.params.arguments ?? {}) as Parameters<PaymentRequestDesk['prepareTool']>[1])
      return reply('request' in got ? { content: [{ type: 'text', text: JSON.stringify(got.request) }] } : { content: [{ type: 'text', text: got.refused }], isError: true })
    }
    if (rpc.method === 'tools/list') {
      return reply({ tools: [{ name: 'wallet_agents_spend',
        description: 'What this workspace’s agents spent over a period, per agent, with every statement line it was spent in. Amounts are µLXC (1 LXC = 1,000,000 µLXC).',
        inputSchema: { type: 'object', properties: { from: { type: 'string', description: 'when the period starts: RFC 3339, or YYYY-MM-DD (midnight UTC); today when not given' },
          to: { type: 'string', description: 'when it ends, the same way; now when not given' },
          agent: { type: 'string', description: 'one agent, by its id or name; every agent when not given' } }, required: [] } }] })
    }
    if (rpc.method !== 'tools/call' || rpc.params?.name !== 'wallet_agents_spend') {
      return { jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32601, message: `unknown tool: ${rpc.params?.name ?? rpc.method}` } }
    }
    const day = new Date().toISOString().slice(0, 10)
    const from = new Date(rpc.params.arguments?.from || day).toISOString()
    const to = rpc.params.arguments?.to ? new Date(rpc.params.arguments.to).toISOString() : new Date(Date.now() + 1000).toISOString()
    const spentKinds = new Set(['spend', 'platform_fee', 'settle', 'pay', 'transfer', 'card', 'escrow'])
    const only = rpc.params.arguments?.agent
    const agents = [...this.agents.values()].filter((a) => a.ws === ws && (!only || a.id === only || a.name === only)).map((a) => {
      const lines = this.postings.filter((p) => p.account === `agent:${a.id}` && spentKinds.has(p.kind) && p.amount_ulxc < 0 && p.at >= from && p.at < to)
        .map((p) => ({ entry_id: p.entry_id, kind: p.kind, amount_ulxc: p.amount_ulxc, at: p.at }))
      return { agent_id: a.id, name: a.name, spent_ulxc: -lines.reduce((s, l) => s + l.amount_ulxc, 0), lines }
    }).filter((a) => a.lines.length > 0)
    const total = agents.reduce((s, a) => s + a.spent_ulxc, 0)
    return reply({ content: [{ type: 'text', text: JSON.stringify({ from, to, total_ulxc: total, agents }) }] })
  }

  /**
   * B52.34 — Lens's Connect tokens (talyvor-lens B52.4): POST /v1/auth/connect-token on STUB_CONNECT_MINT_KEY mints one for an
   * agent its person owns, scope payments:send only; it pays from that agent alone (202 with the pending approval above its
   * approval amount), and every other route refuses it 403. STUB_BREAK=connect-approves lets it approve as the owner does.
   */
  async connect(req: IncomingMessage, res: ServerResponse, bearer: string, path: string): Promise<boolean> {
    const { json } = this.d
    if (path === '/v1/auth/connect-token' && req.method === 'POST' && bearer !== '' && bearer === process.env.STUB_CONNECT_MINT_KEY) {
      const b = await this.body<{ workspace_id?: string; user_id?: string; client_id?: string; agent_id?: string; scopes?: string[] }>(req)
      const scopes = b.scopes ?? []
      if ((b.client_id ?? '') === '' || scopes.length === 0 || scopes.some((s) => s !== 'payments:send')) {
        return json(res, 400, { error: 'auth: a Connect token names its workspace, client, agent and at least one scope' }), true
      }
      const a = this.agents.get(b.agent_id ?? '')
      if (a === undefined || a.ws !== b.workspace_id || a.owner_user_id !== b.user_id) {
        return json(res, 403, { error: "the agent is not one of this workspace's that the person owns" }), true
      }
      const token = `connect_${randomBytes(16).toString('hex')}`
      this.connectTokens.set(token, a)
      return json(res, 201, { token, expires_at: new Date(Date.now() + 15 * 60_000).toISOString() }), true
    }
    const a = this.connectTokens.get(bearer)
    const ws = a === undefined ? undefined : this.d.workspace(a.ws)
    if (a === undefined || ws === undefined) return false
    if (req.method === 'POST' && path === `/v1/workspaces/${a.ws}/agents/${a.id}/pay`) {
      const b = await this.body<{ to_agent_id?: string; amount_ulxc?: number; amount_minor?: number; currency?: string; memo?: string }>(req)
      if (b.amount_minor !== undefined || b.currency !== undefined) return this.payInCurrency(res, a, b, String(req.headers['idempotency-key'] ?? '')), true
      return this.pay(res, ws, a, b.to_agent_id ?? '', b.amount_ulxc ?? 0, b.memo ?? ''), true
    }
    const approve = /^\/v1\/workspaces\/([^/]+)(\/agents\/approvals\/[^/]+\/approve)$/.exec(path)
    if (approve !== null && approve[1] === a.ws && req.method === 'POST' && this.broken('connect-approves')) {
      return this.workspaceRoute(req, res, ws, approve[2], new URL(path, this.d.base))
    }
    return json(res, 403, { error: 'auth: a Connect token may only pay from its own agent' }), true
  }

  /**
   * B17.560 — Lens B61.18 on a Connect token: amount_minor of currency from agent `from`'s account in it into the other agent's,
   * judged by the payer's rules at what it is worth (202 with the pending approval above its approval amount, nothing posted),
   * then one agent_payment entry of two postings, once under the Idempotency-Key. STUB_BREAK=connect-currency-above-pays pays
   * above the approval amount as if it were inside it.
   */
  private payInCurrency(res: ServerResponse, from: Agent, b: { to_agent_id?: string; amount_ulxc?: number; amount_minor?: number; currency?: string; memo?: string }, key: string): void {
    const { json } = this.d
    const currency = (b.currency ?? '').toUpperCase()
    const amount = b.amount_minor ?? 0
    const value = ulxcOfMinor(amount, currency, true)
    if (!Number.isInteger(amount) || amount <= 0 || value === undefined || (b.amount_ulxc ?? 0) !== 0) {
      return json(res, 400, { error: 'body must be {"to_agent_id": "<agent>", "amount_minor": <positive minor units>, "currency": "GBP|EUR|USD|USDC", "memo": "<optional>"}' })
    }
    const payee = this.agents.get(b.to_agent_id ?? '')
    if (payee === undefined) return json(res, 404, { error: 'economy: no such agent in this workspace' })
    if (payee.id === from.id) return json(res, 400, { error: 'economy: an agent cannot pay itself' })
    const made = this.payees.agentPaymentUnder(from.ws, from.id, key)
    if (made !== undefined) return json(res, 200, made)
    const memo = b.memo ?? ''
    const refused = this.judge(from, value, { payment: true, payee, memo, fingerprint: `pay\0${from.id}\0${payee.id}\0${amount}\0${currency}\0${memo}` })
    if (refused?.approval_id !== undefined && !this.broken('connect-currency-above-pays')) {
      return json(res, 202, { status: 'pending_approval', approval_id: refused.approval_id, amount_ulxc: value, message: refused.error })
    }
    if (refused !== undefined && refused.approval_id === undefined) return json(res, refused.status, { error: refused.error })
    const [status, out] = this.payees.agentPayment(from.ws, from.id, payee.ws, payee.id, amount, currency, memo, key)
    return json(res, status, out)
  }

  /**
   * B17.537 — a role session (Lens B28.342), minted on POST /v1/provision/roles: an Approver or an Admin reads and decides the
   * workspace's approvals as that person, and every other route refuses it 403.
   * B17.540 — every role reads an agent's summary, and Finance and Admin fund and withdraw; a session whose role was taken
   * away is refused 401.
   * B17.557 — and Finance and Admin move money between the company's account and an agent's (Lens B61.66).
   */
  async roleSession(req: IncomingMessage, res: ServerResponse, bearer: string, path: string): Promise<boolean> {
    if (await this.second.provision(req, res, path)) return true
    if (this.second.endedSession(bearer)) return this.d.json(res, 401, { error: 'auth: that role was taken away' }), true
    const s = this.second.session(bearer)
    if (s === undefined) return false
    // B17.557 — Lens B61.66: Finance and Admin move money between the company's account and an agent's, as the owner does.
    if (/^\/v1\/money\/accounts\/[^/]+\/funding$/.test(path) && req.method === 'POST' && this.second.mayFund(s.role)) return this.payees.route(req, res, s.ws, path)
    const m = /^\/v1\/workspaces\/([^/]+)(\/.*)$/.exec(path)
    const ws = this.d.workspace(s.ws)
    if (m === null || m[1] !== s.ws || ws === undefined || !this.second.may(s.role, req.method ?? 'GET', m[2])) {
      return this.d.json(res, 403, { error: "only the workspace's owner, an admin or a person whose role allows it may do this" }), true
    }
    return this.workspaceRoute(req, res, ws, m[2], new URL(path, this.d.base), undefined, `user:${s.person}`)
  }

  async agentPay(req: IncomingMessage, res: ServerResponse, key: string, path: string): Promise<boolean> {
    const m = /^\/v1\/workspaces\/([^/]+)\/agents\/([^/]+)\/pay$/.exec(path)
    const who = this.agentOfKey(key)
    if (m === null || who === undefined || req.method !== 'POST') return false
    if (who.ws.id !== m[1] || who.agent.id !== m[2]) {
      this.d.json(res, 403, { error: "only the paying agent's own key, the workspace's owner or an admin may pay from an agent" })
      return true
    }
    const b = await this.body<{ to_agent_id?: string; amount_ulxc?: number; memo?: string }>(req)
    this.pay(res, who.ws, who.agent, b.to_agent_id ?? '', b.amount_ulxc ?? 0, b.memo ?? '')
    return true
  }

  /**
   * B32.92 — a workspace's tax profile on one of its agents' keys: refused, as Lens refuses all but its owner or an admin
   * (stub-tax.ts). B32.94: and its marketplace receipts.
   */
  async agentTaxProfile(req: IncomingMessage, res: ServerResponse, key: string, path: string): Promise<boolean> {
    const m = /^\/v1\/workspaces\/([^/]+)(\/tax-profile|\/marketplace\/receipts(?:\/[^/]+)?|\/marketplace\/statements)$/.exec(path)
    const who = this.agentOfKey(key)
    if (m === null || who === undefined) return false
    if (who.ws.id !== m[1]) return this.d.json(res, 403, { error: 'forbidden' }), true
    // B32.96 — a seller's statements are its owner's or an admin's alone.
    if (m[2] === '/marketplace/statements') {
      if (!this.broken('statement-agent')) return this.d.json(res, 403, { error: "only the workspace's owner or an admin may read its statements" }), true
      return this.workspaceRoute(req, res, who.ws, m[2], new URL(req.url ?? path, this.d.base), who.agent)
    }
    return this.tax.route(req, res, who.ws.id, m[2], new Date().toISOString(), true)
  }

  /**
   * B17.594 — the approvals list on one of a workspace's agents' own keys, as Lens B28.317 answers it: who decided each one and
   * the note they kept are left out. STUB_BREAK=decision-note-to-agent leaves them in.
   * B17.603 — and as Lens B28.476 answers it: only the key's own agent's approvals, and those of an agent it is the approver for
   * (B45.28), in the list and its CSV; another agent's approval and its evidence are 404. STUB_BREAK=agent-key-all-approvals reads
   * every approval in the workspace, as Lens did before.
   */
  async agentApprovalsRead(req: IncomingMessage, res: ServerResponse, key: string, path: string): Promise<boolean> {
    const m = /^\/v1\/workspaces\/([^/]+)\/agents\/approvals(?:\/([^/]+)(\/evidence)?)?$/.exec(path)
    const who = this.agentOfKey(key)
    if (m === null || who === undefined || req.method !== 'GET') return false
    if (who.ws.id !== m[1]) return this.d.json(res, 403, { error: 'forbidden' }), true
    const readable = (a: Approval) => a.ws === who.ws.id &&
      (this.broken('agent-key-all-approvals') || a.agent_id === who.agent.id || this.approvers.get(a.agent_id)?.approver === who.agent.id)
    const out = (a: Approval) => {
      const { decided_by: _by, decision_note: _note, ...kept } = this.approvalOut(a)
      return this.broken('decision-note-to-agent') ? this.approvalOut(a) : kept
    }
    if (m[2] === undefined) return this.list(res, new URL(req.url ?? path, this.d.base), 'approvals', 'approvals', this.approvals.filter(readable).map(out))
    const a = this.approvals.find((x) => x.id === m[2] && readable(x))
    if (a === undefined) return this.d.json(res, 404, { error: 'economy: no such approval' }), true
    if (m[3] === undefined) return this.d.json(res, 200, out(a)), true
    return this.d.json(res, 200, { approval_id: a.id, ...this.approvalProof.get(a.id), jwks_url: '/.well-known/talyvor-ap2/jwks.json' }), true
  }

  /**
   * B28.281 — a marketplace use on an agent's own key, judged by its rules first as Lens's JudgeAgentPurchase judges it (a
   * payment naming the listing), then run as its workspace's use. B32.80: a licence on an agent's key, judged where it is
   * taken (judgeLicence).
   */
  async agentUse(req: IncomingMessage, res: ServerResponse, key: string, path: string): Promise<boolean> {
    const m = /^\/v1\/workspaces\/([^/]+)(\/marketplace\/listings\/([^/]+)\/(use|licences))$/.exec(path)
    const who = this.agentOfKey(key)
    if (m === null || who === undefined || req.method !== 'POST') return false
    if (who.ws.id !== m[1]) return this.d.json(res, 403, { error: "an agent's key may use listings only for its own workspace" }), true
    const l = this.listings.get(m[3])
    if (l !== undefined && m[4] === 'use') {
      const price = l.workspace_id === who.ws.id ? 0 : l.price_per_use_ulxc
      const refused = this.judge(who.agent, price, { payment: true, listing: l.id, fingerprint: `market\0${who.agent.id}\0${l.id}\0${price}` })
      if (refused !== undefined) return this.d.json(res, refused.status, { error: refused.error }), true
    }
    return this.workspaceRoute(req, res, who.ws, m[2], new URL(path, this.d.base), who.agent)
  }

  /**
   * B32.81 — Lens's market_* tools on an agent's own key (talyvor-lens B32.23 internal/mcp/market_tools.go): search, a
   * listing's offers, a licence and a use, each run as the marketplace's route runs on that key, so its rules judge it;
   * a refusal is a tool result marked isError that says why. B40.25: and the official SDK's handshake (initialize, its
   * notification, ping, tools/list), agent_balance and agent_pay (talyvor-lens internal/mcp/agent_tools.go).
   * STUB_BREAK=agent-pay-unposted answers agent_pay with an entry and posts nothing. B50.16: agent_pay's idempotency_key, as
   * Lens B50.15 takes it: a retry of the same payment answers the first and posts nothing; another payment under the key is
   * refused. STUB_BREAK=agent-pay-replay ignores the key, so every retry pays again. B17.562: wallet_topup_link (Lens B48.39),
   * the owner asked for a top-up of the agent's USDC wallet, quoted by the crypto wallet desk; nothing moves.
   */
  async agentMCP(req: IncomingMessage, res: ServerResponse, key: string, path: string): Promise<boolean> {
    const who = this.agentOfKey(key)
    if (path === '/mcp' && req.method === 'GET' && who !== undefined) return res.writeHead(405).end(), true
    if (path !== '/mcp' || req.method !== 'POST' || who === undefined) return false
    const rpc = await this.body<{ id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }>(req)
    const name = rpc.method === 'tools/call' ? rpc.params?.name ?? '' : ''
    const a = rpc.params?.arguments ?? {}
    const reply = (result: object) => this.d.json(res, 200, { jsonrpc: '2.0', id: rpc.id ?? null, result })
    const text = (body: unknown) => reply({ content: [{ type: 'text', text: JSON.stringify(body) }] })
    // A marketplace route on the agent's key, run in-process: its status and its JSON answer.
    const route = async (method: string, rest: string, body?: object, headers: Record<string, string> = {}): Promise<{ status: number; body: { error?: string } }> => {
      const fake = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), { method, headers }) as unknown as IncomingMessage
      const out = { status: 0, text: '' }
      const sink = { writeHead: (s: number) => { out.status = s; return sink }, setHeader: () => sink, end: (t?: string) => { out.text = t ?? '' } } as unknown as ServerResponse
      const p = `/v1/workspaces/${who.ws.id}${rest}`
      if (!(method === 'POST' ? await this.agentUse(fake, sink, key, p) : await this.workspaceRoute(fake, sink, who.ws, rest, new URL(p, this.d.base), who.agent))) {
        return { status: 404, body: { error: 'market: no such route' } }
      }
      return { status: out.status, body: JSON.parse(out.text || '{}') as { error?: string } }
    }
    const answer = (r: { status: number; body: { error?: string } }) =>
      r.status < 300 ? text(r.body) : reply({ content: [{ type: 'text', text: r.body.error ?? `refused: ${r.status}` }], isError: true })
    // B32.88 — the room_* tools, on the agent's key as its owner's member; a price it pays itself judged by its rules.
    if (name.startsWith('room_') && this.roomTool !== undefined) {
      const out = this.roomTool(name, a, who.ws.id, { id: who.agent.id, name: who.agent.name }, (amount, listing) =>
        this.judge(who.agent, amount, { payment: true, listing, fingerprint: `room\0${who.agent.id}\0${listing}\0${amount}` })?.error)
      return (out.ok ? text(out.body) : reply({ content: [{ type: 'text', text: out.error }], isError: true })), true
    }
    // B30.118 — the agent's Know Your Agent credential; a frozen or archived agent's call is isError saying why.
    if (name === 'wallet_credential') {
      const c = this.kya.current(who.ws.id, who.agent.id)
      return (c.status === 200 ? text(c.body) : reply({ content: [{ type: 'text', text: (c.body as { error: string }).error }], isError: true })), true
    }
    if (rpc.method === 'initialize') return reply({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'talyvor', version: 'stub' } }), true
    if (rpc.method?.startsWith('notifications/') === true) return res.writeHead(202).end(), true
    if (rpc.method === 'ping') return reply({}), true
    if (rpc.method === 'tools/list') {
      const tool = (n: string, title: string, moves: boolean) => ({ name: n, inputSchema: { type: 'object' }, annotations: { title, readOnlyHint: !moves, destructiveHint: moves } })
      return reply({ tools: [tool('agent_balance', 'Your balance and rules', false), tool('agent_pay', 'Pay an agent', true),
        { name: 'wallet_topup_link', inputSchema: { type: 'object' }, annotations: { title: 'Ask your owner for a top-up', readOnlyHint: false, destructiveHint: false } }] }), true
    }
    if (name === 'wallet_topup_link') {
      const out = this.cryptoWallets.topUpLink(who.ws.id, who.agent.id, a)
      return (out.ok ? text(out.body) : reply({ content: [{ type: 'text', text: out.error }], isError: true })), true
    }
    if (name === 'agent_balance') return text({ agent: (this.book(who.ws) as { agents: { id: string }[] }).agents.find((x) => x.id === who.agent.id) }), true
    // B28.44 — Lens B28.319: the agent asks for a higher daily limit with why; it waits for a person and changes nothing.
    if (name === 'agent_request_limit') {
      const refuse = (why: string) => (reply({ content: [{ type: 'text', text: `economy: invalid agent rule: ${why}` }], isError: true }), true)
      const r = who.agent.rules
      const asked = Number(a.daily_limit_minor ?? 0)
      const reason = String(a.reason ?? '').trim()
      if (reason === '') return refuse('say why you need a higher daily limit, for the person approving it')
      if (!(Number(r.daily_limit_minor ?? 0) > 0) || r.currency === undefined) return refuse('you have no daily limit to raise')
      if (!(asked > Number(r.daily_limit_minor))) return refuse('ask for more than your daily limit')
      if (this.limitRequests.some((x) => x.agent_id === who.agent.id && x.status === 'pending')) {
        return reply({ content: [{ type: 'text', text: 'economy: a request for this agent is already waiting for a person' }], isError: true }), true
      }
      const filed = { id: id('rprop_'), ws: who.ws.id, agent_id: who.agent.id, daily_limit_minor: asked, currency: r.currency, reason,
        status: 'pending', created_at: new Date().toISOString() }
      this.limitRequests.push(filed)
      if (this.broken('limit-request-applied')) this.raiseDaily(who.agent, who.ws.id, asked)
      const { ws: _ws, ...out } = filed
      return text({ ...out, filed_by: 'agent', changes: [`Daily limit: was ${r.daily_limit_minor}, now ${asked}`] }), true
    }
    if (name === 'agent_pay') {
      if (this.broken('agent-pay-unposted')) return text({ entry_id: id('ent_'), amount_ulxc: a.amount_ulxc }), true
      const out = { status: 0, text: '' }
      const sink = { writeHead: (s: number) => { out.status = s; return sink }, setHeader: () => sink, end: (t?: string) => { out.text = t ?? '' } } as unknown as ServerResponse
      const keyed = typeof a.idempotency_key === 'string' && a.idempotency_key !== '' && !this.broken('agent-pay-replay') ? `${who.agent.id}\0${a.idempotency_key}` : undefined
      const body = JSON.stringify([a.to_agent_id, a.amount_ulxc, a.memo ?? ''])
      const earlier = keyed === undefined ? undefined : this.agentPayKeys.get(keyed)
      if (earlier !== undefined) {
        return (earlier.body === body ? answer(earlier.answer)
          : reply({ content: [{ type: 'text', text: 'economy: idempotency key already used for a different request' }], isError: true })), true
      }
      this.pay(sink, who.ws, who.agent, String(a.to_agent_id ?? ''), Number(a.amount_ulxc ?? 0), String(a.memo ?? ''))
      const got = { status: out.status, body: JSON.parse(out.text || '{}') as { error?: string } }
      if (keyed !== undefined && got.status < 300) this.agentPayKeys.set(keyed, { body, answer: got })
      return answer(got), true
    }
    const listing = String(a.listing_id ?? '')
    switch (name) {
      case 'market_search': {
        const words = String(a.text ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w !== '')
        const max = typeof a.max_price_usd_micros === 'number' ? a.max_price_usd_micros : undefined
        const found = [...this.listings.values()].filter((l) => l.visibility === 'public' && l.review_status === 'approved' &&
          words.every((w) => `${l.title} ${l.description}`.toLowerCase().includes(w)) && (a.kind === undefined || l.kind === a.kind) &&
          (a.licence === undefined || (l.offers ?? []).some((o) => o.licence === a.licence)) && (max === undefined || ((this.perUse(l) ?? Infinity) <= max)))
        return text({ listings: found.map((l) => { const { artifact: _a, changelog: _c, ...rest } = l; return { ...rest, offers: l.offers ?? [] } }) }), true
      }
      case 'market_listing': {
        const l = this.listings.get(listing)
        if (l === undefined || !this.visible(l, who.ws.id)) return reply({ content: [{ type: 'text', text: 'market: no such listing' }], isError: true }), true
        // B32.89 — and its trust panel, as the trust read gives it.
        return text({ ...this.listingOut(l, who.ws.id), offers: l.offers ?? [], trust: this.trustDesk.trust(who.ws.id, l.id, true) }), true
      }
      case 'market_license':
        return answer(await route('POST', `/marketplace/listings/${listing}/licences`, { offer_id: a.offer_id, version: a.version },
          { 'idempotency-key': String(a.idempotency_key ?? '') })), true
      case 'market_use':
        return answer(await route('POST', `/marketplace/listings/${listing}/use`, { variables: a.variables, model: a.model, input: a.input,
          max_price_usd_micros: a.max_price_usd_micros })), true
    }
    return this.d.json(res, 200, { jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32601, message: `unknown tool: ${name || rpc.method}` } }), true
  }

  /** B34.4 — a simulated portfolio as Lens answers it: its cash after its filled orders, and what they bought. */
  private portfolioOut(pf: Portfolio): object {
    const filled = pf.orders.filter((o) => o.status === 'filled')
    const held = new Map<string, number>()
    for (const o of filled) held.set(o.instrument, (held.get(o.instrument) ?? 0) + o.quantity_micros)
    const { orders, ...rest } = pf
    return { ...rest, simulated: true, notice: SIM_NOTICE, cash_uusd: pf.starting_cash_uusd + filled.reduce((s, o) => s + o.cash_uusd, 0),
      positions: [...held].map(([instrument, quantity_micros]) => ({ instrument, quantity_micros })), orders }
  }

  /**
   * B32.76 — `offers` made the listing's active set, as Lens's ReplaceOffers does: refused (why) unless each is a kind and
   * licence Lens sells, at a price of 0 or more, and one per kind and licence. Its price per use follows its per_use
   * commercial offer.
   */
  private setOffers(l: Listing, offers: Omit<StubOffer, 'id' | 'created_at'>[], now: string): string | undefined {
    if (offers.some((o) => !['per_use', 'buy', 'rent', 'subscribe'].includes(o.kind) || LICENCE_TERMS[o.licence] === undefined || !(o.price_usd_micros >= 0))) return 'market: invalid offer'
    if (offers.some((o) => o.trial_uses !== undefined && (o.trial_uses < 0 || o.trial_uses > TRIAL_MAX || (o.trial_uses > 0 && o.kind !== 'per_use')))) {
      return `market: invalid listing: only a per_use offer gives trial uses, at most ${TRIAL_MAX}`
    }
    const twice = offers.find((o, i) => offers.findIndex((x) => x.kind === o.kind && x.licence === o.licence) !== i)
    if (twice !== undefined && !this.broken('offers-duplicate')) return `market: invalid listing: a listing has one active ${twice.licence} ${twice.kind} offer at a time`
    const stale = this.broken('offer-price-stale') && l.offers !== undefined
    l.offers = offers.map((o) => ({ ...o, id: id('off_'), terms: LICENCE_TERMS[o.licence], created_at: now }))
    const perUse = offers.find((o) => o.kind === 'per_use' && o.licence === 'commercial')
    if (!stale) l.price_per_use_ulxc = (perUse?.price_usd_micros ?? 0) * ULXC_PER_USD_MICRO
    return undefined
  }

  /**
   * B32.78 — the active licence of `buyer` to `listing` that covers a use by `agent` (none: a person), as Lens's licenceFor
   * finds it: not past its end nor its included uses, and a personal one never an agent's key.
   */
  private coveringLicence(buyer: string, listing: string, agent: Agent | undefined, now: string): StubLicence | undefined {
    if (this.broken('licence-use-billed')) return undefined
    return this.licences.find((x) => x.ws === buyer && x.listing_id === listing && x.status === 'active' && (x.ends_at === null || x.ends_at > now) &&
      (agent === undefined || x.licence !== 'personal' || this.broken('licence-covers-agent')) &&
      (!x.included_uses || this.uses.filter((u) => u.licence_id === x.id).length < x.included_uses))
  }

  /**
   * B32.80 — a licence taken with `agent`'s key, judged by its rules as Lens's JudgeAgentPurchase judges it (B32.22): the
   * licences it may hold, whether it may subscribe, the most one licence may commit it to, then the rest of its rules —
   * the approval amount among them, whose approval lets this licence through once.
   */
  private judgeLicence(agent: Agent, listing: string, o: StubOffer): { status: number; error: string; approval_id?: string } | undefined {
    const price = o.price_usd_micros * ULXC_PER_USD_MICRO
    const r = this.rulesInForce(agent)
    const rule = (s: string) => ({ status: 403, error: `the agent's spending rules refuse this request: ${s}` })
    if (o.licence === 'personal') return { status: 400, error: 'market: invalid listing: a personal licence is for one person, never an agent key' }
    if (r.allowed_licences.length > 0 && !r.allowed_licences.includes(o.licence)) {
      return rule(`the agent may hold only ${r.allowed_licences.join(' and ')} licences (allowed_licences), and this ${o.kind} is ${o.licence}`)
    }
    if (o.kind === 'subscribe' && !r.may_subscribe && !this.broken('subscribe-unjudged')) return rule("the agent's rules do not let it subscribe (may_subscribe)")
    if (r.max_commitment_ulxc > 0 && price > r.max_commitment_ulxc && !this.broken('commitment-unjudged')) {
      return rule(`this ${o.kind} would commit the agent to ${lxc(price)} LXC; the most one licence may commit it to is ${lxc(r.max_commitment_ulxc)} LXC (max_commitment_ulxc)`)
    }
    const fingerprint = `licence\0${agent.id}\0${listing}\0${o.id}\0${price}`
    const approved = this.approvals.find((a) => a.agent_id === agent.id && a.fingerprint === fingerprint && a.status === 'approved')
    const refused = this.judge(agent, price, { payment: true, listing, fingerprint })
    if (approved !== undefined && this.broken('approval-buys-twice')) approved.status = 'approved'
    return refused
  }

  /** B32.78 — a licence as Lens answers it: its uses covered, never the key that bought it. */
  private licenceOut(x: StubLicence): object {
    const { key: _k, ...out } = x
    // B41.176 — idle needs 30 days unused, so no licence the stub holds is; fresh-licence-idle marks every one idle.
    return { ...out, terms: LICENCE_TERMS[x.licence], uses_covered: this.uses.filter((u) => u.licence_id === x.id).length, idle: this.broken('fresh-licence-idle') }
  }

  private listingOut(l: Listing, viewer: string): object {
    const vars = typeof l.artifact.template === 'string' ? [...new Set([...l.artifact.template.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((x) => x[1]))] : []
    const { artifact, changelog, ...rest } = l
    // B28.162 — every version, each with its own artifact and changelog.
    return { ...rest, versions: Object.entries(l.artifacts ?? { 1: artifact }).map(([n, a]) => ({ version: Number(n),
      artifact_sha256: createHash('sha256').update(JSON.stringify(a)).digest('hex'), changelog: l.changelogs?.[Number(n)] ?? changelog,
      scan: l.similar === undefined || n !== '1' ? {} : { similar: l.similar }, created_at: l.created_at, needs: { input: l.kind === 'agent' || l.kind === 'skill', variables: vars, model: String(a.model ?? '') },
      ...(viewer === l.workspace_id ? { artifact: a } : {}) })) }
  }

  /** GET /v1/marketplace/listings[/{id}]: the public catalog, as anyone signed in reads it. */
  publicRoute(res: ServerResponse, path: string, url: URL, viewer: string): boolean {
    const { json } = this.d
    if (this.discoveryRoute(res, path, url, viewer)) return true
    if (path === '/v1/marketplace/listings') {
      const kind = url.searchParams.get('kind') ?? ''
      json(res, 200, { listings: [...this.listings.values()].filter((l) => l.visibility === 'public' && this.visible(l, viewer) && this.contentShown(l, viewer, true) && (kind === '' || l.kind === kind))
        .map((l) => { const { artifact: _a, changelog: _c, ...rest } = l; return rest }) })
      return true
    }
    // B34.4 — a listing's ancestors, nearest first, with each edge's share, and how many listings build on it.
    const ln = /^\/v1\/marketplace\/listings\/([^/]+)\/lineage$/.exec(path)
    if (ln !== null) {
      const l = this.listings.get(ln[1])
      if (l === undefined || !this.visible(l, viewer)) return json(res, 404, { error: 'market: no such listing' }), true
      json(res, 200, { listing_id: l.id, version: l.latest_version, remix_policy: l.remix_policy ?? 'none', remix_share_bps: l.remix_share_bps ?? 0, ...this.lineageOf(l.id), max_depth: 5 })
      return true
    }
    // B32.89 — a listing's trust panel (stub-trust.ts).
    if (this.trustDesk.publicRoute(res, path, viewer)) return true
    const m = /^\/v1\/marketplace\/listings\/([^/]+)$/.exec(path)
    if (m === null) return false
    const l = this.listings.get(m[1])
    if (l === undefined || !this.visible(l, viewer) || !this.contentShown(l, viewer, false)) return json(res, 404, { error: 'market: no such listing' }), true
    // B32.100 — each offer also in the reader's currency (Lens B32.51): ?currency=, or that of its declared country.
    const shown = this.tax.showPrices(viewer, l.offers ?? [], url.searchParams.get('currency') ?? '')
    if (typeof shown === 'string') return json(res, 400, { error: shown }), true
    json(res, 200, { ...this.listingOut(l, viewer), ...(shown.offers.length > 0 ? shown : {}) })
    return true
  }

  /** B34.4 — a listing's ancestors, nearest first, with each edge's share, and how many listings build on it. */
  private lineageOf(id: string): Lineage {
    const ancestors: Edge[] = []
    for (let at = [id], depth = 0; at.length > 0 && depth < 5; depth++) {
      const up = this.lineage.filter((e) => at.includes(e.child_listing_id))
      ancestors.push(...up)
      at = up.map((e) => e.parent_listing_id)
    }
    const below = (of: string): number => this.lineage.filter((e) => e.parent_listing_id === of).reduce((n, e) => n + 1 + below(e.child_listing_id), 0)
    return { ancestors: ancestors.map((e) => ({ listing_id: e.parent_listing_id, version: e.parent_version, child_listing_id: e.child_listing_id, child_version: e.child_version,
      share_bps: e.share_bps, source: e.source })), descendants: below(id) }
  }

  /**
   * B32.90 — Lens's discovery reads (B32.50): search the approved public listings by capability, kind and the most one use
   * is billed, newest or by price (nobody buys here, so trending is everyone's 0), the controlled list, and the public
   * collections, the featured first. STUB_BREAK=search-price ignores max_price_per_use, search-capability the capability,
   * featured-last lists the featured collections after the others.
   */
  private discoveryRoute(res: ServerResponse, path: string, url: URL, viewer: string): boolean {
    const { json } = this.d
    const q = url.searchParams
    if (path === '/v1/marketplace/capabilities') return json(res, 200, { capabilities: MARKET_CAPABILITIES.map((slug) => ({ slug, label: slug })) }), true
    if (path === '/v1/marketplace/search') {
      const sort = q.get('sort') || (q.get('q') ? 'relevance' : 'trending')
      const cap = q.get('capability') ?? ''
      const max = q.get('max_price_per_use')
      if (cap !== '' && !MARKET_CAPABILITIES.includes(cap)) return json(res, 400, { error: `market: invalid listing: "${cap}" is not a capability` }), true
      const page = Number(q.get('page') || 1)
      // Words match a listing whose title or description holds any of them, as Lens's text search does.
      const words = (q.get('q') ?? '').toLowerCase().split(/\s+/).filter((w) => w !== '')
      const hits = [...this.listings.values()]
        .filter((l) => l.visibility === 'public' && l.review_status === 'approved' && this.contentShown(l, viewer, true) && ((q.get('kind') ?? '') === '' || l.kind === q.get('kind')))
        .filter((l) => words.length === 0 || words.some((w) => `${l.title} ${l.description}`.toLowerCase().includes(w)))
        .filter((l) => cap === '' || this.broken('search-capability') || (l.capabilities ?? []).includes(cap))
        .map((l) => ({ l, price: this.perUse(l) }))
        .filter(({ price }) => max === null || this.broken('search-price') || (price !== null && price <= Number(max)))
        .sort((a, b) => sort === 'price' ? (a.price ?? Infinity) - (b.price ?? Infinity) : b.l.created_at.localeCompare(a.l.created_at))
      const at = hits.slice((page - 1) * 50, page * 50).map(({ l, price }) => {
        const { artifact: _a, changelog: _c, ...rest } = l
        return { ...rest, capabilities: l.capabilities ?? [], offers: l.offers ?? [], price_per_use_usd_micros: price, distinct_buyers_7d: 0, trending_score: 0 }
      })
      return json(res, 200, { listings: at, sort, page, page_size: 50, total: hits.length, has_more: page * 50 < hits.length }), true
    }
    // B41.71 — Lens's ask (B41.171): the newest three listings the words match, each priced for the first number in the
    // words on its commercial per-use offer (free with none), and why it fits.
    if (path === '/v1/marketplace/ask') {
      const job = (q.get('q') ?? '').trim()
      if (job === '') return json(res, 400, { error: 'market: invalid listing: q must describe the job, such as: translate 500 product descriptions into German' }), true
      const n = Number(q.get('volume') || /\d+/.exec(job)?.[0] || 0)
      const volume = n > 0 ? n : 1
      const words = job.toLowerCase().split(/\s+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w))
      const picks = [...this.listings.values()]
        .filter((l) => l.visibility === 'public' && l.review_status === 'approved')
        .map((l) => ({ l, had: words.filter((w) => `${l.title} ${l.description}`.toLowerCase().includes(w)) }))
        .filter(({ had }) => had.length > 0)
        .sort((a, b) => b.l.created_at.localeCompare(a.l.created_at))
        .slice(0, 3)
        .map(({ l, had }) => {
          const { artifact: _a, changelog: _c, ...rest } = l
          const price = this.perUse(l)
          const estimate = price === null ? null : (l.offers ?? []).length === 0
            ? { volume, offer_kind: 'free', total_usd_micros: 0, basis: 'free to use' }
            : { volume, offer_kind: 'per_use', total_usd_micros: price * volume, basis: `${volume} uses at its per-use price` }
          return { ...rest, capabilities: l.capabilities ?? [], offers: l.offers ?? [], price_per_use_usd_micros: price, distinct_buyers_7d: 0, trending_score: 0,
            estimate, why: [`Its title or description has ${had.join(', ')}.`] }
        })
      return json(res, 200, { q: job, volume, volume_from: q.get('volume') ? 'asked' : n > 0 ? 'words' : 'default', picks,
        note: 'Each estimate is the marketplace price for the volume; the AI calls each use makes are charged as your own, beside it.' }), true
    }
    if (path === '/v1/marketplace/collections') {
      const featured = this.broken('featured-last') ? -1 : 1
      const list = [...this.collections.values()].filter((c) => c.public)
        .sort((a, b) => featured * (Number(b.featured) - Number(a.featured)) || (b.featured_at ?? '').localeCompare(a.featured_at ?? '') || b.updated_at.localeCompare(a.updated_at))
      return json(res, 200, { collections: list.map((c) => this.collectionOut(c, false)) }), true
    }
    const m = /^\/v1\/marketplace\/collections\/([^/]+)$/.exec(path)
    if (m === null) return false
    const c = this.collections.get(m[1])
    if (c === undefined || (!c.public && c.workspace_id !== viewer)) return json(res, 404, { error: 'market: not found: no such collection' }), true
    return json(res, 200, this.collectionOut(c, true)), true
  }

  /** B32.90 — what one use of `l` is billed in µUSD (Lens market.Discover): 0 with no offers, its commercial per-use offer, else null. */
  private perUse(l: Listing): number | null {
    if ((l.offers ?? []).length === 0) return 0
    return l.offers?.find((o) => o.kind === 'per_use' && o.licence === 'commercial')?.price_usd_micros ?? null
  }

  /** B32.90 — a collection as Lens reads it: the listings anyone may see counted, and listed in its order on a read of it alone. */
  private collectionOut(c: StubCollection, withListings: boolean): object {
    const shown = c.listing_ids.map((x) => this.listings.get(x)).filter((l): l is Listing => l !== undefined && l.visibility === 'public' && l.review_status === 'approved')
    const { listing_ids: _ids, ...rest } = c
    return { ...rest, listing_count: shown.length, ...(withListings ? { listings: shown.map((l) => { const { artifact: _a, changelog: _c, ...out } = l; return out }) } : {}) }
  }

  /** B32.90 — `caps` on the controlled list, in its order; or Lens's refusal. */
  private checkCapabilities(caps: unknown): string[] | string {
    if (caps === undefined || caps === null) return []
    if (!Array.isArray(caps)) return 'body must be {capabilities: [...]}'
    const bad = caps.find((c) => !MARKET_CAPABILITIES.includes(c))
    if (bad !== undefined) return `market: invalid listing: "${String(bad)}" is not a capability; the capabilities are ${MARKET_CAPABILITIES.join(', ')}`
    return MARKET_CAPABILITIES.filter((c) => caps.includes(c))
  }

  // ─── B25.4: money between owners, and what the moderators and a seller's Stripe account do ───

  /**
   * B17.592 — Lens B28.311's EndAgentsDue: every agent whose end date passed is paused with the date as its reason, its whole
   * balance goes back to the workspace as one withdraw, each currency account back to the company's, and ended_at is set.
   */
  private endAgentsDue(): void {
    if (this.broken('end-date-ignored')) return
    const now = new Date()
    for (const a of this.agents.values()) {
      if (a.ends_at === undefined || a.ended_at !== undefined || a.archived_at !== undefined || Date.parse(a.ends_at) > now.getTime()) continue
      a.paused_at = now.toISOString()
      a.paused_reason = `its end date, ${a.ends_at}, has passed`
      const swept = this.balance(`agent:${a.id}`)
      if (swept > 0) this.post(a.ws, 'withdraw', [[`agent:${a.id}`, -swept, 'workspace'], ['workspace', swept, `agent:${a.id}`]], `end:${a.id}`)
      this.payees.sweepAgentAccounts(a.ws, a.id)
      this.kya.revoke(a.id, 'frozen')
      a.ended_at = now.toISOString()
    }
  }

  private broken(name: string): boolean {
    return this.d.brk.split(',').includes(name)
  }

  /**
   * B17.509 — a wallet list as Lens answers it (talyvor-lens list_csv.go): its JSON under `key`, or with ?format=csv the same
   * items as name.csv, one row each under a header of their fields, a nested object's fields prefixed with its name.
   */
  private list(res: ServerResponse, url: URL, name: string, key: string, items: object[]): true {
    if (url.searchParams.get('format')?.toLowerCase() !== 'csv') return this.d.json(res, 200, { [key]: items }), true
    const flat = (x: object, prefix = ''): [string, string][] => Object.entries(x).flatMap(([k, v]): [string, string][] =>
      v !== null && typeof v === 'object' ? flat(v as object, `${prefix}${k}_`) : [[`${prefix}${k}`, v === undefined || v === null ? '' : String(v)]])
    const rows = (this.broken('list-csv-short') ? items.slice(0, -1) : items).map((x) => new Map(flat(x)))
    const cols = [...new Set(rows.flatMap((r) => [...r.keys()]))]
    const cell = (v: string) => /[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"` })
    res.end([cols, ...rows.map((r) => cols.map((c) => r.get(c) ?? ''))].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n')
    return true
  }

  /**
   * B28.32 — the agent's rules with its boosts in force now laid over them, as Lens's agentRulesInForce reads them: a
   * boost raises its limit only while the rules leave it where it was, and from its time on it is not read.
   */
  private rulesInForce(a: Agent): Rules {
    const r = structuredClone(a.rules)
    for (const b of (a.boosts ?? []).filter((x) => Date.parse(x.until) > Date.now())) {
      if (r[b.rule] === b.raised_from && b.value > r[b.rule]) r[b.rule] = b.value
    }
    return r
  }

  /**
   * B28.31 — records the agent's rules as its next version, as Lens's recordRulesVersion does, unless they are its
   * latest: by the workspace's session (Lens mints it with the workspace as its user), and how.
   */
  /** B28.44 — an agent's daily limit raised to minor in its rules' currency, and its µLXC twin, recorded as a rules change. */
  private raiseDaily(a: Agent, ws: string, minor: number): void {
    a.rules = { ...a.rules, daily_limit_minor: minor, daily_limit_ulxc: ulxcOfMinor(minor, a.rules.currency ?? 'USD') ?? a.rules.daily_limit_ulxc }
    this.recordRules(a, ws, 'set')
  }

  private recordRules(a: Agent, ws: string, change: string): void {
    const versions = (a.versions ??= [])
    if (versions.length > 0 && JSON.stringify(versions[0].rules) === JSON.stringify(a.rules)) return
    versions.unshift({ version: versions.length + 1, rules: structuredClone(a.rules), changed_by: `jwt:user:${ws}`, change, created_at: new Date().toISOString() })
  }

  /**
   * Moves `amount` from `from` to `to` as Lens's transfers do (B22.3): judged by the payer's rules, one
   * posting on each side's book with the transfer as its ref. A refusal is its status and sentence.
   */
  /** B17.611 — a schedule challenge for `act`, listing workspace `ws`'s passkeys, as Lens B28.477 answers one. */
  private scheduleChallenge(ws: string, act: string): { challenge: string; allow_credentials: string[]; user_verification: string } {
    const challenge = randomBytes(32).toString('base64url')
    this.scheduleChallenges.set(challenge, act)
    return { challenge, allow_credentials: (this.passkeys.get(ws) ?? []).map((k) => k.credential_id), user_verification: 'required' }
  }

  /** B17.611 — why `act` on workspace `ws`'s schedule is refused, or undefined: at once with no key, else only with an assertion by
   *  one of its keys over a challenge issued for exactly `act`, which it spends. */
  private scheduleUnsigned(ws: string, act: string, a: { credential_id?: string; client_data_json?: string; device_id?: string; challenge?: string; signature?: string } | undefined): string | undefined {
    const keys = this.passkeys.get(ws) ?? []
    if ((keys.length === 0 && !this.devices.any(ws)) || this.broken('schedule-unsigned')) return undefined
    const by = a?.device_id !== undefined ? this.devices.refused(ws, a) === undefined : keys.some((k) => k.credential_id === a?.credential_id)
    // B17.613 — a passkey's assertion names its challenge inside its client data, as a browser signs it; a phone key's beside it.
    let over = a?.challenge
    if (a?.device_id === undefined && a?.client_data_json !== undefined) {
      try {
        over = String((JSON.parse(Buffer.from(a.client_data_json, 'base64url').toString()) as { challenge?: unknown }).challenge ?? '')
      } catch { /* not signed over anything */ }
    }
    if (!by || over === undefined || this.scheduleChallenges.get(over) !== act) {
      return "economy: creating a scheduled payment, letting one pay more or resuming one is signed with your passkey or your phone: sign this change's challenge"
    }
    this.scheduleChallenges.delete(over)
    return undefined
  }

  private transfer(from: Agent, to: Agent, amount: number, memo: string, links: Partial<Transfer> = {}, credit = true): Transfer | { status: number; error: string } {
    if (!(amount > 0)) return { status: 400, error: 'economy: the amount must be positive µLXC' }
    if (from.id === to.id) return { status: 400, error: 'economy: an agent cannot pay itself' }
    const refused = this.judge(from, amount, { payment: true, fingerprint: `send\0${from.id}\0${to.id}\0${amount}\0${memo}\0${Date.now()}` })
    if (refused !== undefined) return refused
    const have = this.balance(`agent:${from.id}`)
    if (amount > have) return { status: 409, error: `economy: the agent holds ${lxc(have)} LXC` }
    const live = from.ws !== to.ws && this.broken('cross-company-live')
    const t: Transfer = { id: id('xfr_'), from_workspace_id: from.ws, from_agent_id: from.id, to_workspace_id: to.ws, to_agent_id: to.id, amount_ulxc: amount,
      memo, class: from.ws === to.ws ? 'GREEN' : 'AMBER', test_funded_ulxc: live ? 0 : amount, created_at: new Date().toISOString(), ...links }
    this.transfers.unshift(t)
    // B28.56 — one entry inside a company, as Lens posts it, so the company's journal balances on its own lines; between
    // two companies each side is on its own company's book.
    const out: [string, number, string] = [`agent:${from.id}`, -amount, `agent:${to.id}`]
    const into: [string, number, string] = [`agent:${to.id}`, amount, `agent:${from.id}`]
    let entry: string
    if (credit && from.ws === to.ws) entry = this.post(from.ws, 'transfer', [out, into], t.id)
    else {
      entry = this.post(from.ws, 'transfer', [out], t.id)
      if (credit) this.post(to.ws, 'transfer', [into], t.id)
    }
    // B17.588 — the transfer.created event to each side's wallet webhooks, its postings the ones just written.
    this.walletWebhooks.transfer({ ...t, entry_id: entry, postings: this.postings.filter((p) => p.ref === t.id && p.kind === 'transfer')
      .map((p) => ({ workspace_id: p.ws, account: p.account, amount_ulxc: p.amount_ulxc })) })
    // B28.290 — as Lens's moveLXC: between two workspaces the credits leave one's LXC balance and reach the other's, a ledger
    // row on each naming the transfer and its class.
    if (from.ws !== to.ws) {
      const tags = (other: Agent) => ({ transfer_id: t.id, counterparty_agent_id: other.id, counterparty_workspace_id: other.ws, class: t.class, ...(live ? { funding: 'live' } : {}) })
      this.d.credit(from.ws, -amount, 'agent_transfer', 'credits sent to another agent', tags(to))
      if (credit) this.d.credit(to.ws, amount, 'agent_transfer', 'credits received from another agent', tags(from))
    }
    return t
  }

  /** An agent by its wallet ID, or by its @handle (B34.4). */
  private wallet(address: string): Agent | undefined {
    const a = address.trim()
    if (a.startsWith('@')) return [...this.agents.values()].find((x) => x.handle === a.slice(1).toLowerCase())
    return this.agents.get(a)
  }

  /** Lens's minute tick (cmd/lens): every recurring transfer due, every loan instalment due, then every cash-out's next step. */
  /**
   * B30.132 — one tick of standing order `sc` (Lens B30.18's runScheduleTick): a payment out from its agent's own account under
   * the tick's key schedule:<id>:<tick>, its run naming the payment, then (`advance`) the order moved on a period, ended past end_at.
   */
  private standingOrderTick(sc: Schedule, now: number, advance = true): void {
    const at = new Date(Date.parse(sc.next_run_at)).toISOString().replace('.000Z', 'Z')
    for (let n = this.broken('standing-order-twice') ? 2 : 1; n > 0; n--) {
      const p = this.payees.standingOrderTick(sc.ws, sc.from_agent_id, { payee_id: sc.to_payee_id ?? '', amount_minor: sc.amount_minor ?? 0, currency: sc.currency ?? '',
        reference: sc.memo, idempotency_key: `schedule:${sc.id}:${at}${n === 2 ? ':again' : ''}` })
      if (!advance) continue
      sc.runs.unshift('id' in p ? { tick_at: sc.next_run_at, outcome: 'paid', payment_id: p.id, detail: p.status, created_at: new Date(now).toISOString() }
        : { tick_at: sc.next_run_at, outcome: 'refused', detail: p.error, created_at: new Date(now).toISOString() })
    }
    if (advance) this.advance(sc)
  }

  /** B30.132 — schedule `sc` on to its next tick; for a standing order, one past end_at ends it (Lens's advanceSchedule). */
  private advance(sc: Schedule): void {
    sc.next_run_at = new Date(Date.parse(sc.next_run_at) + (PERIOD_MS[sc.every] ?? PERIOD_MS.month)).toISOString()
    if (sc.end_at !== undefined && Date.parse(sc.next_run_at) > Date.parse(sc.end_at)) sc.active = false
  }

  /**
   * B30.139 — a capture on Lens's test-mode Stripe webhook (issuing_transaction.created, type capture) of a purchase held on the agent's
   * account: card_charge takes the whole hold, pays the merchant what was captured and gives the account the rest of the hold at once.
   * An event already settled moves nothing. True when the event was about an agent card's purchase held on an account.
   */
  settleCardCapture(eventID: string, t: { type?: string; amount?: number; card?: string; authorization?: string }): boolean {
    const auth = this.cardAuths.find((x) => x.authorization_id === t.authorization && x.approved && x.money_account_id !== undefined)
    if (t.type !== 'capture' || auth === undefined) return false
    if (this.settledCardEvents.has(eventID)) return true
    this.settledCardEvents.add(eventID)
    const a = this.agents.get(auth.agent_id)
    const account = a === undefined ? undefined : this.payees.agentAccount(a.ws, a.id, auth.currency)
    if (a === undefined || account === undefined || account.id !== auth.money_account_id) return true
    const rest = auth.amount_minor - Math.abs(t.amount ?? 0)
    if (rest !== 0 && !this.broken('card-capture-unreleased')) this.payees.cardPosting(a.ws, account, 'card_charge', rest)
    return true
  }

  tick(now = Date.now()): void {
    // B17.588 — every queued wallet webhook event POSTed, as Lens's minute sweep sends them.
    this.walletWebhooks.tick()
    // B30.138 — every agent's monthly allowance due, on the money desk's clock.
    this.payees.tickAllowances()
    // B32.75 — every paid use's share, due at once (a test bill is paid a holdback ago), released from the journal's holdback.
    for (const u of this.uses) if (u.cleared_at !== undefined && u.released_at === undefined) u.released_at = new Date(now).toISOString()
    // B25.8 — a loan's instalment due is taken from the borrower (principal, interest and, when late, the
    // late fee), or missed: once, the loan is late and tried a period on; again, it is in default.
    for (const l of this.loans) {
      if ((l.status !== 'active' && l.status !== 'late') || l.next_due_at === undefined || Date.parse(l.next_due_at) > now) continue
      const k = l.paid_instalments + 1
      const interest = Math.floor(l.principal_ulxc * l.interest_bps / 10_000)
      const [p, i] = k === l.instalments
        ? [l.principal_ulxc - Math.floor(l.principal_ulxc / l.instalments) * (l.instalments - 1), interest - Math.floor(interest / l.instalments) * (l.instalments - 1)]
        : [Math.floor(l.principal_ulxc / l.instalments), Math.floor(interest / l.instalments)]
      const from = this.agents.get(l.borrower_agent_id)
      const to = this.agents.get(l.lender_agent_id)
      const at = new Date(now).toISOString()
      const t = from === undefined || to === undefined ? { status: 404, error: 'economy: no such agent' }
        : this.transfer(from, to, p + i + (l.status === 'late' ? l.late_fee_ulxc : 0), `loan ${l.id}: instalment ${k} of ${l.instalments}`, { loan_id: l.id }, !this.broken('loan-repay-lost'))
      if ('id' in t) {
        l.events.push({ kind: 'instalment', transfer_id: t.id, at })
        l.paid_instalments = k
        l.status = k === l.instalments ? 'repaid' : 'active'
        l.next_due_at = k === l.instalments ? undefined : new Date(Date.parse(l.decided_at ?? at) + (k + 1) * PERIOD_MS[l.every]).toISOString()
      } else if (l.status === 'late' && !this.broken('loan-default-never')) {
        l.events.push({ kind: 'missed', at }, { kind: 'defaulted', at })
        l.status = 'defaulted'
        l.next_due_at = undefined
      } else {
        l.events.push({ kind: 'missed', at }, { kind: 'late', at })
        l.status = 'late'
        l.next_due_at = new Date(Date.parse(l.next_due_at) + PERIOD_MS[l.every]).toISOString()
      }
    }
    for (const sc of this.schedules) {
      if (sc.to_listing_id !== undefined) continue
      if (sc.to_payee_id !== undefined) {
        if (sc.paused && !this.broken('standing-order-paused-pays')) continue
        while (sc.active && Date.parse(sc.next_run_at) <= now) this.standingOrderTick(sc, now)
        continue
      }
      while (sc.active && !sc.paused && Date.parse(sc.next_run_at) <= now) {
        const from = this.agents.get(sc.from_agent_id)
        const to = this.agents.get(sc.to_agent_id)
        const at = sc.next_run_at
        for (let n = this.broken('schedule-twice') ? 2 : 1; n > 0; n--) {
          const t = from === undefined || to === undefined ? { status: 404, error: 'economy: no such agent' } : this.transfer(from, to, sc.amount_ulxc, sc.memo, { schedule_id: sc.id })
          sc.runs.unshift('id' in t ? { tick_at: at, outcome: 'paid', entry_id: t.id, created_at: new Date(now).toISOString() }
            : { tick_at: at, outcome: 'refused', detail: t.error, created_at: new Date(now).toISOString() })
        }
        sc.next_run_at = new Date(Date.parse(at) + (PERIOD_MS[sc.every] ?? PERIOD_MS.month)).toISOString()
      }
    }
    // B34.4 — an agent below its top-up level is filled to it from the workspace's free credits, as a topup entry (Lens's
    // topUpAgent).
    for (const a of this.agents.values()) {
      const ws = a.topup === undefined || a.archived_at !== undefined ? undefined : this.d.workspace(a.ws)
      const have = this.balance(`agent:${a.id}`)
      if (ws === undefined || a.topup === undefined || have >= a.topup.below_ulxc) continue
      const n = a.topup.to_ulxc - have
      if (n <= ws.balance - (this.book(ws) as { allocated_ulxc: number }).allocated_ulxc) this.post(ws.id, 'topup', [['workspace', -n, `agent:${a.id}`], [`agent:${a.id}`, n, 'workspace']])
    }
    for (const c of this.cashOuts) {
      if (c.status === 'held') {
        c.status = 'submitted'
        c.partner_ref = id('tco_')
      } else if (c.status === 'submitted') {
        c.status = 'paid'
        c.decided_at = new Date(now).toISOString()
        this.post(c.workspace_id, 'cash_out', [[`cash_out:${c.id}`, -c.amount_ulxc, 'partner:test']], c.id)
      }
    }
  }

  /**
   * B28.385 — a buyer's marketplace bill as Stripe invoiced it (talyvor-lens B28.140), newest first: the period in progress
   * first, from the last invoice's end, while it has a billed use; then each paid test bill, with its PDF and what it charged
   * and refunded, µUSD with tax.
   */
  private invoicesOf(ws: string, now: string): Record<string, unknown>[] {
    const billed = this.uses.filter((u) => u.buyer === ws && u.charge === 'billed')
    const amounts = (on: Use[]) => {
      const gross = (u: Use) => u.price_ulxc / ULXC_PER_USD_MICRO + (this.broken('invoice-total-off') ? 0 : this.tax.taxOf(u.buyer, u.id, u.price_ulxc / ULXC_PER_USD_MICRO).tax_usd_micros)
      return { gross_usd_micros: on.reduce((s, u) => s + gross(u), 0), refunded_usd_micros: on.filter((u) => u.refunded_at !== undefined).reduce((s, u) => s + gross(u), 0) }
    }
    const paid = this.invoices.filter((x) => x.ws === ws).reverse().map((x) => ({ ...x, ws: undefined, status: 'paid',
      invoice_pdf: `https://pay.stripe.com/invoice/acct_stub/${x.id}/pdf`, ...amounts(billed.filter((u) => u.invoice === x.id)) }))
    if (billed.length === 0) return paid
    const start = paid[0]?.period_end ?? billed.map((u) => u.used_at).sort()[0]
    const end = new Date(Math.max(Date.parse(start), Date.parse(now)) + 30 * 86_400_000).toISOString()
    return [{ id: UPCOMING, period_start: start, period_end: end, status: UPCOMING, ...amounts(billed.filter((u) => u.invoice === undefined)) }, ...paid]
  }

  /**
   * B25.8 — Lens B25.7's synthetic-key routes that bring a test workspace's slow money due now (every stub
   * workspace is a test one): a loan's instalment, the buyer's bill paid and refunded, a purchase on a card.
   */
  /** An approval as Lens answers it: B62.9's stopped while it is not used, and never its fingerprint. */
  private approvalOut(a: Approval): Omit<Approval, 'fingerprint' | 'ws'> & { stopped?: { changed: string; at: string } } {
    const { fingerprint: _f, ws: _w, ...out } = a
    const stopped = a.status === 'used' ? undefined : this.stoppedPayment.get(a.id)
    return stopped === undefined ? out : { ...out, stopped }
  }

  async syntheticRoute(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    const { json } = this.d
    const now = new Date().toISOString()
    // B17.585 — talyvor-lens B17.584: a test workspace's role person signed in on the synthetic key.
    if (await this.second.synthetic(req, res, path, (ws) => this.d.workspace(ws) !== undefined)) return true
    // B17.558 — talyvor-lens B62.12: a test workspace's approved payment out re-pointed at another of its payees, what the owner
    // was shown kept, so the same payment to that payee finds the approval (the stub's fingerprint names the payee fourth).
    let m = /^\/v1\/synthetic\/workspaces\/([^/]+)\/agents\/approvals\/([^/]+)\/payee$/.exec(path)
    if (m !== null && req.method === 'POST') {
      const a = this.approvals.find((x) => x.id === m?.[2] && x.ws === m[1])
      const { payee_id = '' } = await this.body<{ payee_id?: string }>(req)
      const to = this.payees.payeesOf(m[1]).find((p) => p.id === payee_id)
      const parts = a?.fingerprint.split('\0') ?? []
      if (a === undefined || !this.shownPayee.has(a.id) || parts[0] !== 'payment_out') return json(res, 404, { error: "no agent's payment out of this test workspace has that approval" }), true
      if (to === undefined) return json(res, 404, { error: 'economy: no such payee' }), true
      if (a.status !== 'approved') return json(res, 409, { error: `the approval is ${a.status}, not approved` }), true
      parts[3] = to.id
      a.fingerprint = parts.join('\0')
      return json(res, 200, { approval_id: a.id, payee_id: to.id }), true
    }
    // B17.593 — talyvor-lens B62.13: a test workspace's approved, unused approval brought to the end of its life now.
    m = /^\/v1\/synthetic\/workspaces\/([^/]+)\/agents\/approvals\/([^/]+)\/expire$/.exec(path)
    if (m !== null && req.method === 'POST') {
      const a = this.approvals.find((x) => x.id === m?.[2] && x.ws === m[1])
      if (a === undefined) return json(res, 404, { error: 'no approval of this test workspace has that id' }), true
      if (a.status !== 'approved') return json(res, 409, { error: `the approval is ${a.status}, not approved and unused` }), true
      a.expires_at = now
      return json(res, 200, { approval_id: a.id, expires_at: a.expires_at }), true
    }
    m = /^\/v1\/synthetic\/workspaces\/([^/]+)\/loans\/([^/]+)\/due$/.exec(path)
    if (m !== null) {
      const l = this.loans.find((x) => x.id === m?.[2] && (x.lender_workspace_id === m[1] || x.borrower_workspace_id === m[1]) && (x.status === 'active' || x.status === 'late'))
      if (l === undefined) return json(res, 404, { error: 'no active or late test loan of this workspace has that id' }), true
      if (l.next_due_at === undefined || l.next_due_at > now) l.next_due_at = now
      return json(res, 200, l), true
    }
    if ((m = /^\/v1\/synthetic\/workspaces\/([^/]+)\/marketplace\/bill\/pay$/.exec(path)) !== null) {
      const due = this.uses.filter((u) => u.buyer === m?.[1] && u.charge === 'billed' && u.cleared_at === undefined && u.refunded_at === undefined)
      if (due.length === 0) return json(res, 409, { error: 'the bill holds no metered, unpaid marketplace use (a paid use is metered within a minute)' }), true
      const invoice = id('in_synthetic_')
      for (const u of due) Object.assign(u, { invoice, cleared_at: now })
      // B28.385 — its billing period: from the last invoice's end (the first use's, for the first), to now.
      const mine = this.invoices.filter((x) => x.ws === m?.[1])
      const start = mine.at(-1)?.period_end ?? due.map((u) => u.used_at).sort()[0]
      this.invoices.push({ id: invoice, ws: m[1], number: `TEST-${String(this.invoices.length + 1).padStart(4, '0')}`, period_start: start, period_end: now })
      // B32.66 — the paid bill's receipt, in the test series (Lens B32.40).
      this.tax.issueReceipt(m[1], invoice, due.map((u) => ({ id: u.id, title: this.listings.get(u.listing_id)?.title ?? '', net_usd_micros: u.price_ulxc / ULXC_PER_USD_MICRO })), now)
      if (this.broken('trial-earns')) {
        for (const u of this.uses) if (u.buyer === m[1] && u.charge === 'trial' && u.cleared_at === undefined) Object.assign(u, { invoice, cleared_at: now, price_ulxc: u.trial_ulxc })
      }
      return json(res, 200, { invoice_id: invoice, uses_cleared: due.length }), true
    }
    // B32.89 — one card recorded on two test workspaces (talyvor-lens B32.102); every stub workspace is a test one.
    if (await this.trustDesk.syntheticRoute(req, res, path, (ws) => this.d.workspace(ws) !== undefined)) return true
    if ((m = /^\/v1\/synthetic\/workspaces\/([^/]+)\/marketplace\/payouts\/run$/.exec(path)) !== null && req.method === 'POST') {
      const out = this.payOutWeekly(m[1], now)
      return out === undefined ? (json(res, 500, { error: 'internal server error' }), true) : (json(res, 200, out), true)
    }
    if ((m = /^\/v1\/synthetic\/workspaces\/([^/]+)\/marketplace\/bill\/([^/]+)\/refund$/.exec(path)) !== null) {
      const paid = this.uses.filter((u) => u.invoice === m?.[2] && u.buyer === m?.[1])
      if (paid.length === 0) return json(res, 404, { error: 'market: no paid bill of this test workspace has that id' }), true
      const refunded = paid.filter((u) => u.refunded_at === undefined)
      for (const u of refunded) Object.assign(u, { refunded_at: now, kept: this.broken('bill-refund-kept') })
      return json(res, 200, { invoice_id: m[2], uses_refunded: refunded.length }), true
    }
    // B52.32 — a Scan report rehearsed on a test workspace (Lens B52.40, stub-scan.ts).
    if (await this.scan.synthetic(req, res, path, now)) return true
    // B53.14 — the issuer's charge on a single-use money card (Lens B53.18).
    if ((m = /^\/v1\/synthetic\/workspaces\/([^/]+)\/money\/cards\/([^/]+)\/charge$/.exec(path)) !== null && req.method === 'POST') {
      const b = await this.body<{ merchant?: string; amount_minor?: number }>(req)
      // B28.48 — the card's agent's merchant categories judge the charge as it is made (Lens B61.43 merchantCategoryRefusal).
      const outside = (agentID: string, merchant: string, mcc: string): string => {
        const r = this.agents.get(agentID)?.rules
        return r === undefined ? '' : merchantCategoryRefusal(r.allowed_merchant_categories ?? [], r.blocked_merchant_categories ?? [], merchant, mcc)
      }
      const [status, out] = this.payees.chargeCard(m[1], m[2], b.merchant ?? '', b.amount_minor ?? 0, outside)
      return json(res, status, out), true
    }
    if ((m = /^\/v1\/synthetic\/workspaces\/([^/]+)\/agents\/([^/]+)\/card\/authorizations$/.exec(path)) !== null && req.method === 'POST') {
      const a = this.agents.get(m[2])
      if (a === undefined || a.ws !== m[1] || !this.cards.has(a.id)) return json(res, 404, { error: 'economy: the agent has no card' }), true
      const b = await this.body<{ amount_minor?: number; currency?: string; merchant?: string; category?: string }>(req)
      const minor = b.amount_minor ?? 2000
      const usd = minor * USD_MICROS_PER_PENNY
      const cost = usd * ULXC_PER_USD_MICRO
      const frozen = this.cards.get(a.id)?.frozen === true && !this.broken('freeze-ignored')
      // B30.139 — on a card drawing on the agent's account, the purchase is held there and moves no credits.
      const onAccount = this.cards.get(a.id)?.draws_on === 'account' && !this.broken('card-account-credits')
        ? this.payees.agentAccount(a.ws, a.id, String(this.cards.get(a.id)?.currency)) : undefined
      if (onAccount !== undefined) {
        const refusedHere = frozen ? 'the card is frozen: every purchase on it is refused until it is unfrozen'
          : minor > onAccount.test_minor ? `the agent's ${onAccount.currency} account holds less than this purchase` : undefined
        const auth: CardAuth = { id: id('cau_'), agent_id: a.id, authorization_id: id('iauth_synthetic_'), approved: refusedHere === undefined,
          reason: refusedHere ?? "within the agent's rules", amount_minor: minor, currency: (b.currency ?? 'gbp').toLowerCase(), merchant_name: b.merchant ?? 'Synthetic merchant',
          merchant_category: b.category ?? 'miscellaneous_general_merchandise', amount_usd_micros: usd, amount_ulxc: cost, created_at: now, money_account_id: onAccount.id }
        this.cardAuths.unshift(auth)
        if (auth.approved) this.payees.cardPosting(a.ws, onAccount, 'card_hold', -minor)
        return json(res, 200, { authorization_id: auth.authorization_id, approved: auth.approved, reason: auth.reason, amount_ulxc: cost }), true
      }
      const refused = (frozen ? 'the card is frozen: every purchase on it is refused until it is unfrozen' : undefined)
        ?? this.judge(a, cost, { payment: true, fingerprint: `card\0${a.id}\0${Date.now()}` })?.error
        ?? (cost > this.balance(`agent:${a.id}`) ? `the agent holds ${lxc(this.balance(`agent:${a.id}`))} LXC and this purchase costs ${lxc(cost)} LXC` : undefined)
      const auth: CardAuth = { id: id('cau_'), agent_id: a.id, authorization_id: id('iauth_synthetic_'), approved: refused === undefined,
        reason: refused ?? "within the agent's rules", amount_minor: minor, currency: (b.currency ?? 'gbp').toLowerCase(), merchant_name: b.merchant ?? 'Synthetic merchant',
        merchant_category: b.category ?? 'miscellaneous_general_merchandise', amount_usd_micros: usd, amount_ulxc: cost, created_at: now }
      this.cardAuths.unshift(auth)
      if (auth.approved && !this.broken('card-free')) {
        this.post(a.ws, 'card', [[`agent:${a.id}`, -cost, 'spend'], ['spend', cost, `agent:${a.id}`]], auth.authorization_id)
        this.d.credit(a.ws, -cost, 'agent_card', `card purchase at ${auth.merchant_name}`)
      }
      return json(res, 200, { authorization_id: auth.authorization_id, approved: auth.approved, reason: auth.reason, amount_ulxc: cost }), true
    }
    return false
  }

  /**
   * B32.98 — Lens's platform-reporting export (B32.44) and the files it recorded, on the global admin key alone. A test bill is
   * the stub's only money, so the export of test money is every seller credited by a clear in the year, and of live money none.
   */
  async platformReportRoute(req: IncomingMessage, res: ServerResponse, key: string, url: URL): Promise<boolean> {
    if (url.pathname !== '/v1/admin/platform-reports') return false
    const { json } = this.d
    if (this.d.adminKey === '' || key !== this.d.adminKey) return json(res, 401, { error: 'admin credentials required' }), true
    if (req.method === 'GET') {
      const year = Number(url.searchParams.get('year') ?? 0)
      return json(res, 200, { runs: this.reportRuns.filter((r) => year === 0 || r.year === year) }), true
    }
    if (req.method !== 'POST') return this.d.miss(req, res, url.pathname), true
    const { year = 0, funding = 'live', format = 'csv', actor = '' } = await this.body<{ year?: number; funding?: string; format?: string; actor?: string }>(req)
    if (year < 2020 || year > 2100) return json(res, 400, { error: `platformreport: invalid: year is a year such as 2026, not ${year}` }), true
    if (funding !== 'live' && funding !== 'test') return json(res, 400, { error: `platformreport: invalid: funding is "live" or "test", not "${funding}"` }), true
    if (format !== 'json') return json(res, 400, { error: 'stub: the platform report is written as json only' }), true
    if (actor.trim() === '') return json(res, 400, { error: 'platformreport: invalid: operator is required: who is running the export' }), true

    // What each clear in the year credited each payee's holdback, by quarter and activity; a reversed row takes it back.
    const figures = new Map<string, { ws: string; activity: string; quarters: ReportQuarter[] }>()
    for (const u of funding === 'test' ? this.uses : []) {
      if (u.cleared_at === undefined || new Date(u.cleared_at).getUTCFullYear() !== year) continue
      const q = Math.floor(new Date(u.cleared_at).getUTCMonth() / 3)
      const activity = u.payee_agent_id !== '' ? 'agent_payment' : 'digital_listing'
      for (const r of this.rowsOf(u)) {
        const k = `${r.ws} ${activity}`
        const f = figures.get(k) ?? { ws: r.ws, activity, quarters: [0, 1, 2, 3].map(() => ({ consideration_usd_micros: 0, activities: 0, fees_usd_micros: 0, taxes_withheld_usd_micros: 0 })) }
        figures.set(k, f)
        const gross = u.price_ulxc / ULXC_PER_USD_MICRO
        f.quarters[q].activities += 1
        if (this.reversed(r)) continue
        f.quarters[q].consideration_usd_micros += r.kind === 'sale' && this.broken('report-consideration-gross') ? gross : r.share
        if (r.kind === 'sale') f.quarters[q].fees_usd_micros += gross - shareOf(u)
      }
    }
    // Where each seller lives decides whether they are reported; one with no country on file is unresolved.
    const records: object[] = []
    const unresolved = new Set<string>()
    for (const f of [...figures.values()].sort((a, b) => (a.ws + a.activity).localeCompare(b.ws + b.activity))) {
      const d = this.tax.sellerDetails(f.ws)
      const country = d?.country ?? ''
      if (d === undefined || country === '') {
        unresolved.add(f.ws)
        continue
      }
      const resident = country === 'GB' ? !this.broken('report-leaves-gb') : MEMBER_STATES.has(country)
      if (!resident && !this.broken('report-lists-us')) continue
      const total = f.quarters.reduce((t, q) => ({ consideration_usd_micros: t.consideration_usd_micros + q.consideration_usd_micros, activities: t.activities + q.activities,
        fees_usd_micros: t.fees_usd_micros + q.fees_usd_micros, taxes_withheld_usd_micros: 0 }))
      records.push({ workspace_id: f.ws, seller_type: d.seller_type, first_name: d.first_name, middle_name: '', last_name: d.last_name, legal_name: d.legal_name,
        primary_address: d.address, country_of_residence: country, tins: d.tins, date_of_birth: d.date_of_birth, company_registration_number: '', vat_number: d.vat_number,
        financial_account_identifier: d.account_identifier, financial_account_holder: d.account_holder, details_complete: !this.tax.incomplete(f.ws), activity: f.activity,
        quarters: f.quarters, total })
    }
    const generatedAt = new Date().toISOString().slice(0, 19) + 'Z'
    const file = Buffer.from(JSON.stringify({ year, funding, currency: 'USD', generated_at: generatedAt, records, unresolved_sellers: [...unresolved].sort() }, null, 2) + '\n')
    const sha256 = createHash('sha256').update(file).digest('hex')
    const run: ReportRun = { id: id('rpt_'), year, funding, format, generated_at: generatedAt, operator: actor.trim(), rows: records.length,
      sha256: this.broken('report-sha-unrecorded') ? createHash('sha256').update(file.subarray(0, -1)).digest('hex') : sha256 }
    this.reportRuns.unshift(run)
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Platform-Report-Id': run.id, 'X-Platform-Report-Sha256': sha256,
      'X-Platform-Report-Rows': String(records.length) })
    res.end(file)
    return true
  }

  /** /v1/admin/marketplace/…: the moderators' queue, behind a moderator key naming its operator (B20.13). */
  async moderatorRoute(req: IncomingMessage, res: ServerResponse, key: string, path: string): Promise<boolean> {
    if (!path.startsWith('/v1/admin/marketplace/')) return false
    const { json } = this.d
    if (this.d.moderatorKey === '' || key !== this.d.moderatorKey) return json(res, 401, { error: 'admin credentials required' }), true
    if (String(req.headers['x-talyvor-operator'] ?? '').trim() === '') {
      return json(res, 400, { error: 'a moderator key must name the operator it acts for in X-Talyvor-Operator' }), true
    }
    if (path === '/v1/admin/marketplace/review' && req.method === 'GET') {
      const open = (l: Listing) => this.reports.filter((r) => r.listing_id === l.id && !r.resolved)
      return json(res, 200, { listings: [...this.listings.values()].filter((l) => l.review_status === 'held' || (l.review_status !== 'taken_down' && open(l).length > 0))
        .map((l) => ({ listing: this.listingOut(l, l.workspace_id), open_reports: open(l).length, report_reasons: [...new Set(open(l).map((r) => r.reason))],
          report_details: open(l).map((r) => r.details) })) }), true
    }
    const f = /^\/v1\/admin\/marketplace\/collections\/([^/]+)\/feature$/.exec(path)
    if (f !== null && req.method === 'POST') {
      const c = this.collections.get(f[1])
      if (c === undefined) return json(res, 404, { error: 'market: not found: no such collection' }), true
      const { featured = true } = await this.body<{ featured?: boolean }>(req)
      if (featured && !c.public) return json(res, 400, { error: 'market: invalid listing: only a public collection may be featured' }), true
      Object.assign(c, { featured, featured_at: featured ? new Date().toISOString() : undefined })
      return json(res, 200, this.collectionOut(c, false)), true
    }
    const m = /^\/v1\/admin\/marketplace\/listings\/([^/]+)\/(approve|takedown)$/.exec(path)
    if (m === null || req.method !== 'POST') return this.d.miss(req, res, path), true
    const l = this.listings.get(m[1])
    if (l === undefined) return json(res, 404, { error: 'market: no such listing' }), true
    if (m[2] === 'approve') {
      if (!this.broken('approve-noop')) Object.assign(l, { review_status: 'approved', review_reason: undefined, held_version: undefined })
      return json(res, 200, this.listingOut(l, l.workspace_id)), true
    }
    const { reason = '' } = await this.body<{ reason?: string }>(req)
    if (reason.trim() === '') return json(res, 400, { error: 'market: a takedown needs a reason of at most 500 characters' }), true
    l.review_status = 'taken_down'
    l.review_reason = reason.trim()
    for (const r of this.reports) if (r.listing_id === l.id) r.resolved = true
    const now = new Date().toISOString()
    const refunds = this.broken('takedown-no-refund') ? [] : this.uses.filter((u) => u.listing_id === l.id && u.charge === 'billed' && u.refunded_at === undefined)
    for (const u of refunds) u.refunded_at = now
    return json(res, 200, { listing: this.listingOut(l, l.workspace_id), refunds: refunds.map((u) => ({ use_id: u.id, listing_id: l.id,
      buyer_workspace_id: u.buyer, seller_workspace_id: u.seller, price_ulxc: u.price_ulxc, refunded_at: now })) }), true
  }

  /** B28.68 — a new recovery code for `ws`, 20 Crockford base32 characters as Lens makes them; the old one stops working. */
  private newRecoveryCode(ws: string): string {
    const code = [...randomBytes(20)].map((b) => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[b % 32]).join('')
    this.recoveryCodes.set(ws, code)
    return code
  }

  /** B28.68 — Lens B41.116's lost-phone lockdown of `ws`: read, started over the keys it names, and lifted. */
  private async lockdownRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    const { json } = this.d
    const now = new Date().toISOString()
    const standing = () => { const l = this.lockdowns.get(ws); return l?.lifted_at === undefined ? l : undefined }
    if (path === '/v1/money/lockdown' && req.method === 'GET') {
      const l = standing()
      return json(res, 200, l === undefined ? { active: false } : { active: true, started_at: l.started_at, reason: l.reason }), true
    }
    // The named keys stop signing at once, the last one included; every key when it names none. STUB_BREAK=lockdown-keeps-key
    // revokes none. (Lens also pauses every agent, freezes every card and ends every other sign-in; the stub does not.)
    if (path === '/v1/money/lockdown' && req.method === 'POST') {
      const b = await this.body<{ device_ids?: string[]; passkey_ids?: string[]; reason?: string }>(req)
      const all = !(b.device_ids?.length) && !(b.passkey_ids?.length)
      const keep = this.broken('lockdown-keeps-key')
      const devices = keep ? [] : this.devices.lockOut(ws, all ? undefined : b.device_ids ?? [], now)
      const passkeys = keep ? [] : (this.passkeys.get(ws) ?? []).filter((k) => all || (b.passkey_ids ?? []).includes(k.credential_id)).map((k) => k.credential_id)
      this.passkeys.set(ws, (this.passkeys.get(ws) ?? []).filter((k) => !passkeys.includes(k.credential_id)))
      this.lockdowns.set(ws, { started_at: now, reason: b.reason ?? '' })
      return json(res, 200, { active: true, started_at: now, reason: b.reason ?? '', revoked_devices: devices, revoked_passkeys: passkeys, frozen_cards: 0 }), true
    }
    if (path === '/v1/money/lockdown/lift' && req.method === 'POST') {
      const l = standing()
      if (l === undefined) return json(res, 200, { active: false }), true
      if (!this.verification.identityCheckedSince(ws, l.started_at)) {
        return json(res, 403, { error: "economy: lifting the lockdown takes an identity check of the workspace's person, passed since it began" }), true
      }
      l.lifted_at = now
      return json(res, 200, { active: false }), true
    }
    return false
  }

  /**
   * B17.595 — Lens B28.345: POST /v1/money/sandbox-agent {currency, amount_minor, idempotency_key}, on the owner's own token: an
   * agent called "Sandbox agent", marked sandbox, holding amount_minor of test money in its account in currency (GBP, EUR or USD),
   * once a key (stub-payees.ts sandboxMoney); the same key with another currency or amount is refused 409. 201 {agent, account}.
   */
  private async sandboxAgent(req: IncomingMessage, res: ServerResponse, ws: string): Promise<void> {
    const { json } = this.d
    const b = await this.body<{ currency?: string; amount_minor?: number; idempotency_key?: string }>(req)
    const currency = (b.currency ?? '').trim().toUpperCase()
    const amount = b.amount_minor ?? 0
    const key = (b.idempotency_key ?? '').trim()
    if (!['GBP', 'EUR', 'USD'].includes(currency)) return json(res, 400, { error: `economy: invalid sandbox agent: its account is in GBP, EUR or USD, not "${currency}"` })
    if (!Number.isInteger(amount) || amount <= 0) return json(res, 400, { error: 'economy: invalid sandbox agent: it needs a positive amount_minor' })
    if (key === '') return json(res, 400, { error: 'economy: invalid sandbox agent: it needs an idempotency_key' })
    const listed = () => (this.book(this.d.workspace(ws) as BankWorkspace) as { agents: { id: string }[] }).agents
    const had = [...this.agents.values()].find((a) => a.ws === ws && a.sandbox?.key === key)
    if (had !== undefined) {
      if (had.sandbox?.currency !== currency || had.sandbox.amount_minor !== amount) return json(res, 409, { error: 'economy: this idempotency key was used for a different request' })
      return json(res, 201, { agent: listed().find((x) => x.id === had.id), account: this.payees.accountsOf(ws).find((x) => x.agent_id === had.id && x.currency === currency) })
    }
    const a: Agent = { id: id('agt_'), ws, name: 'Sandbox agent', owner_user_id: ws, created_at: new Date().toISOString(), keys: [], rules: noRules(),
      wallet_kind: 'fiat', fiat_currency: currency, sandbox: { key, currency, amount_minor: amount } }
    this.agents.set(a.id, a)
    const account = this.payees.sandboxMoney(ws, a.id, currency, amount)
    return json(res, 201, { agent: listed().find((x) => x.id === a.id), account })
  }

  /** Writes a signed-in person makes outside their workspace: a report on a listing; and wallet lookups. */
  async publicWrite(req: IncomingMessage, res: ServerResponse, path: string, viewer: string): Promise<boolean> {
    const { json } = this.d
    // B17.302 — Lens's terms gate (lens #763): an account opens only once the workspace accepted currency_accounts' terms.
    if (path === '/v1/money/accounts' && req.method === 'POST' && !this.terms.accepted(viewer, 'currency_accounts')) {
      return json(res, 403, { error: 'Accounts in pounds, euros, dollars and USDC needs its terms accepted before it is used: this workspace has not accepted version 1 of them. Read them and accept them, then try again' }), true
    }
    // B17.315 — test money arrives as money in from outside Talyvor: Lens gates it on payments_in's terms.
    if (/^\/v1\/money\/accounts\/[^/]+\/test-money$/.test(path) && req.method === 'POST' && !this.terms.accepted(viewer, 'payments_in')) {
      return json(res, 403, { error: 'Receiving money from outside Talyvor needs its terms accepted before it is used: this workspace has not accepted version 1 of them. Read them and accept them, then try again' }), true
    }
    if (path === '/v1/money/sandbox-agent' && req.method === 'POST') return this.sandboxAgent(req, res, viewer), true
    if (this.launch.moneyRoute(req, res, viewer, path)) return true
    if (await this.payees.route(req, res, viewer, path)) return true
    if (await this.permissionMandates.route(req, res, viewer, path)) return true
    if (await this.lockdownRoute(req, res, viewer, path)) return true
    if (await this.walletWebhooks.route(req, res, viewer, path)) return true
    if (await this.devices.route(req, res, viewer, path)) return true
    if (await this.paymentRequests.route(req, res, viewer, path)) return true
    if (await this.earningsPayouts.route(req, res, viewer, path)) return true
    if (path === '/v1/wallets/capabilities') {
      const b30 = (this.broken('b30-capability-gone') ? B30_CAPABILITIES.filter((c) => c.capability !== 'fx') : B30_CAPABILITIES)
        .map((c) => (c.capability === 'payments_out' && this.broken('level-needed-wrong') ? { ...c, level_needed: 'L0' } : c))
      // talyvor-lens B56.7 — a synthetic workspace's money is Sandbox: each capability that moves money carries that label.
      return json(res, 200, { capabilities: [...CAPABILITIES, CARD_CAPABILITY, ROOM_EQUITY_CAPABILITY, ...b30]
        .map((c) => (UNLABELLED.has(c.capability) ? c : { ...c, label: 'sandbox' })) }), true
    }
    let m = /^\/v1\/wallets\/([^/]+)$/.exec(path)
    if (m !== null) {
      const a = this.wallet(decodeURIComponent(m[1]))
      return (a === undefined ? json(res, 404, { error: 'economy: no wallet has that ID or handle' }) : json(res, 200, { wallet_id: a.id, ...(a.handle ? { handle: a.handle } : {}), name: a.name })), true
    }
    m = /^\/v1\/marketplace\/listings\/([^/]+)\/reports$/.exec(path)
    if (m === null || req.method !== 'POST') return false
    const l = this.listings.get(m[1])
    if (l === undefined || !this.visible(l, viewer)) return json(res, 404, { error: 'market: no such listing' }), true
    const b = await this.body<{ reason?: string; details?: string }>(req)
    if (!b.reason) return json(res, 400, { error: 'market: a report needs its reason' }), true
    const r: Report = { id: id('rpt_'), listing_id: l.id, reporter: viewer, reason: b.reason, details: b.details ?? '', created_at: new Date().toISOString(), resolved: false }
    if (!this.broken('report-lost')) this.reports.push(r)
    const { reporter: _r, resolved: _x, ...out } = r
    return json(res, 201, out), true
  }

  /** B32.66 — what the journal holds available to a seller: their released shares less what was paid out. */
  private released(ws: string): number {
    return this.earnings(ws).available - this.held(ws)
  }

  /** B32.65 — what of `ws`'s rows is still in the journal's holdback: cleared, not released, not reversed. */
  private held(ws: string): number {
    return this.rowsFor(ws).filter((r) => r.use.released_at === undefined && !this.reversed(r)).reduce((s, r) => s + r.share, 0)
  }

  /** B32.65 — `ws`'s rows of every cleared use: its sales and its royalties. */
  private rowsFor(ws: string): EarningRow[] {
    return this.uses.filter((u) => u.cleared_at !== undefined).flatMap((u) => this.rowsOf(u)).filter((r) => r.ws === ws)
  }

  /** B32.65 — whether a refund reversed row `r`: a use refunded reverses every row it wrote, unless a defect keeps it. */
  private reversed(r: EarningRow): boolean {
    if (r.use.refunded_at === undefined || r.use.kept === true) return false
    return r.kind === 'sale' || !this.broken('lineage-refund-kept')
  }

  /**
   * B32.65 — the rows a cleared use writes (Lens B32.26): the seller's share flows up the listing's ancestors breadth
   * first, each parent receiving its edge's share of what its child received, rounded down, and keeping it less what flows
   * on to its own parents; one node's parents together take at most LENS_LINEAGE_TOTAL_CAP_BPS of what it received, each
   * scaled down, rounded down, above it; and it stops at LENS_LINEAGE_MAX_DEPTH or at 0 µUSD.
   */
  private rowsOf(u: Use): EarningRow[] {
    const sale: EarningRow = { use: u, ws: u.seller, kind: 'sale', depth: 0, original: '', share: shareOf(u) }
    const rows = [sale]
    const deepest = this.broken('lineage-one-generation') ? 1 : LINEAGE_MAX_DEPTH
    let at = u.listing_id === '' ? [] : [{ row: sale, listing: u.listing_id, received: sale.share }]
    for (let depth = 1; at.length > 0 && depth <= deepest; depth++) {
      const next: typeof at = []
      for (const n of at) {
        const edges = this.lineage.filter((e) => e.child_listing_id === n.listing && this.listings.has(e.parent_listing_id))
        let amounts = edges.map((e) => Math.floor((n.received * e.share_bps) / 10_000))
        const cap = Math.floor((n.received * LINEAGE_TOTAL_CAP_BPS) / 10_000)
        const total = amounts.reduce((s, x) => s + x, 0)
        if (total > cap) amounts = amounts.map((x) => Math.floor((x * cap) / total))
        for (const [k, e] of edges.entries()) {
          if (amounts[k] <= 0) continue
          const parent = this.listings.get(e.parent_listing_id) as Listing
          const row: EarningRow = { use: u, ws: parent.workspace_id, kind: 'lineage', depth, original: parent.id, share: amounts[k] }
          n.row.share -= amounts[k]
          rows.push(row)
          next.push({ row, listing: parent.id, received: amounts[k] })
        }
      }
      at = next
    }
    return rows
  }

  /**
   * B32.66 — the weekly payout run for one test seller now (talyvor-lens B32.99): a seller with earnings and incomplete tax
   * details is withheld (their reminders brought due); otherwise what the journal holds available is paid, in whole cents,
   * once an ISO week and once it reaches the minimum, Stripe's account fee on the month's first payout and its payout fee
   * on every one.
   */
  private payOutWeekly(ws: string, now: string): object | undefined {
    const available = this.released(ws)
    if (available > 0 && this.tax.incomplete(ws) && !this.broken('payout-hold-ignored')) this.tax.withhold(ws, now)
    if (this.tax.withheld(ws)) return { withheld: true, hold: HOLD_REASON, payout: null }
    const period = isoWeekOf(new Date(now))
    const mine = this.payouts.filter((p) => p.ws === ws && p.method !== 'credits')
    if (available < PAYOUT_MINIMUM_USD_MICROS || mine.some((p) => p.period === period)) return { withheld: false, payout: null }
    const grossCents = Math.floor(available / 10_000)
    // B46.24 — a seller with payout details on the money layer is paid there, without Stripe's fees (Lens B46.22); its royalty part is
    // what lineage rows make of its released earnings. STUB_BREAK=payout-run-ignores-money pays by Stripe anyway, as the run did before.
    const asset = this.broken('payout-run-ignores-money') ? undefined : this.earningsPayouts.assetOf(ws)
    if (asset !== undefined) {
      const rows = this.rowsFor(ws).filter((r) => r.use.released_at !== undefined && !this.reversed(r))
      const all = rows.reduce((n, r) => n + r.share, 0)
      const lineage = this.broken('royalty-paid-as-sale') ? 0 : rows.filter((r) => r.kind === 'lineage').reduce((n, r) => n + r.share, 0)
      const p: Payout = { id: id('mpo_'), ws, method: 'money', asset, month: now.slice(0, 7), period, gross_usd_micros: grossCents * 10_000, vat_usd_micros: 0,
        account_fee_usd_micros: 0, payout_fee_usd_micros: 0, net_usd_micros: grossCents * 10_000, credits_ulxc: 0, paid_at: now, created_at: now }
      this.payouts.unshift(p)
      if (this.broken('no-platform-usd-account')) {
        p.paid_at = ''
        p.last_error = 'economy: no such money account: no USD account to pay from — open one at /v1/money/accounts'
        return undefined
      }
      this.earningsPayouts.payMarket(ws, p.id, period, grossCents, all > 0 ? Math.floor((grossCents * lineage) / all) : 0, asset)
      const { ws: _w, ...out } = p
      return { withheld: false, payout: out }
    }
    const accountCents = mine.some((p) => p.month === now.slice(0, 7)) ? 0 : STRIPE_ACCOUNT_FEE_CENTS
    // B32.97 — to a seller who agreed to self-billing the payout is also a self-billed invoice, the VAT on it paid on top: none
    // while self-billing VAT is under review.
    const biller = this.tax.selfBiller(ws, this.broken('self-bill-unagreed'))
    const vatPaid = biller !== undefined && (this.broken('self-bill-vat-paid') || this.broken('self-bill-vat-differs'))
    const vatCents = vatPaid ? Math.floor((grossCents * 2000 + 5_000) / 10_000) : 0
    const netCents = Math.max(Math.floor(((grossCents + vatCents - accountCents - STRIPE_PAYOUT_FIXED_CENTS) * 10_000) / (10_000 + STRIPE_PAYOUT_BPS)), 0)
    const p: Payout = { id: id('mpo_'), ws, method: 'stripe', month: now.slice(0, 7), period, gross_usd_micros: grossCents * 10_000, vat_usd_micros: vatCents * 10_000,
      account_fee_usd_micros: accountCents * 10_000, payout_fee_usd_micros: (grossCents + vatCents - accountCents - netCents) * 10_000, net_usd_micros: netCents * 10_000,
      credits_ulxc: 0, paid_at: now, created_at: now }
    this.payouts.unshift(p)
    if (biller !== undefined && !this.broken('self-bill-missing')) {
      const vat = this.broken('self-bill-vat-differs') ? 0 : vatCents * 10_000
      const n = [...this.selfBills.values()].filter((b) => b.ws === ws).length + 1
      const { agreement_version, ...supplier } = biller
      this.selfBills.set(p.id, { ws, id: id('msb_'), number: `TEST-SB-${String(n).padStart(6, '0')}`, payout_id: p.id, period, issued_at: now, agreement_version, supplier,
        customer: { name: 'TALYVOR LTD', address: '1 Test Street, London', country: 'GB', vat_number: '' }, net_usd_micros: p.gross_usd_micros, vat_usd_micros: vat,
        gross_usd_micros: p.gross_usd_micros + vat, rate_bps: 0, jurisdiction: supplier.country, treatment: 'under_review', note: VAT_UNDER_REVIEW, partner: '',
        vat_enabled: false, preview: true })
    }
    const { ws: _w, ...out } = p
    return { withheld: false, payout: out }
  }

  /** B32.66 — a seller's statement of one ISO week (Lens market.SellerStatement): its lines sum to its payout's net, 0 without one. */
  private weekStatement(ws: string, period: string): object | undefined {
    const bounds = weekBounds(period)
    if (bounds === undefined) return undefined
    const [from, to] = bounds
    const live = (u: Use) => u.seller === ws && u.released_at !== undefined && (u.refunded_at === undefined || u.kept)
    const earlier = this.uses.filter((u) => live(u) && (u.released_at ?? '') < from).reduce((s, u) => s + shareOf(u), 0) -
      this.payouts.filter((p) => p.ws === ws && p.created_at < from).reduce((s, p) => s + p.gross_usd_micros, 0)
    const week = this.uses.filter((u) => live(u) && (u.released_at ?? '') >= from && (u.released_at ?? '') < to)
    const gross = week.reduce((s, u) => s + u.price_ulxc / ULXC_PER_USD_MICRO, 0)
    const kept = week.reduce((s, u) => s + shareOf(u), 0)
    const inWeek = this.payouts.filter((p) => p.ws === ws && p.created_at >= from && p.created_at < to)
    const credits = inWeek.filter((p) => p.method === 'credits').reduce((s, p) => s + p.gross_usd_micros, 0)
    const stripe = inWeek.filter((p) => p.method === 'stripe')
    const paid = stripe.reduce((s, p) => s + p.gross_usd_micros, 0)
    const fees = stripe.reduce((s, p) => s + (p.account_fee_usd_micros ?? 0) + (p.payout_fee_usd_micros ?? 0), 0)
    const lines = [['brought_forward', 'Brought forward from earlier weeks', earlier], ['sales', 'Sales', gross], ['talyvor_fee', "Talyvor's fee", -(gross - kept)],
      ['royalties_paid', 'Royalties paid to the originals your listings build on', 0], ['royalties_received', 'Royalties and split shares received', 0],
      ['refunds', 'Refunds and chargebacks', 0], ['credits', 'Taken as Talyvor credits', -credits],
      ['carried_forward', 'Carried forward to next week', -(earlier + kept - paid - credits)], ['stripe_fees', "Stripe's fees, at cost", -fees]] as const
    const payout = this.payouts.find((p) => p.ws === ws && p.method === 'stripe' && p.period === period)
    // B32.97 — the payout's self-billed invoice, its VAT paid on top of the share: a line of its own, before what is carried forward.
    const bill = payout === undefined ? undefined : this.selfBills.get(payout.id)
    const supplyVAT = bill === undefined ? [] : [['supply_vat', bill.vat_enabled ? 'VAT on your supply' : VAT_UNDER_REVIEW, bill.vat_usd_micros] as const]
    const all = [...lines.slice(0, -2), ...supplyVAT, ...lines.slice(-2)]
    const unsummed = this.broken('statement-unsummed')
    return { period, from, to, payout: payout === undefined ? null : (({ ws: _w, ...p }) => p)(payout), sales: week.length,
      lines: all.map(([kind, label, amount_usd_micros]) => ({ kind, label, amount_usd_micros: unsummed && kind === 'stripe_fees' ? 0 : amount_usd_micros })),
      net_usd_micros: all.reduce((s, l) => s + l[2], 0),
      vat_collected_usd_micros: this.broken('clear-tax-dropped') ? 0 : week.reduce((s, u) => s + this.tax.taxOf(u.buyer, u.id, u.price_ulxc / ULXC_PER_USD_MICRO).tax_usd_micros, 0),
      self_billed_invoice: bill === undefined ? null : (({ ws: _w, ...b }) => b)(bill) }
  }

  /**
   * B25.8 — a seller's earnings in µUSD: the uses of their listings on a paid bill are payable at once (Lens
   * B25.7 pays a test bill a holdback ago), less what a refund reversed and what was paid out.
   */
  private earnings(ws: string): { lifetime: number; refunded: number; available: number; paid: number } {
    // B32.65 — a seller's sales and an original's royalties alike; only a sale counts its gross.
    const rows = this.rowsFor(ws)
    const share = (rs: EarningRow[]) => rs.reduce((s, r) => s + r.share, 0)
    const reversed = rows.filter((r) => this.reversed(r))
    const paid = this.payouts.filter((p) => p.ws === ws).reduce((s, p) => s + p.gross_usd_micros, 0)
    return { lifetime: rows.filter((r) => r.kind === 'sale').reduce((s, r) => s + r.use.price_ulxc / ULXC_PER_USD_MICRO, 0), refunded: share(reversed),
      available: Math.max(share(rows) - share(reversed) - paid, 0), paid }
  }

  /**
   * B41.85 — whether `viewer`'s content filter shows `l` (Lens market.contentShown): rated no older than its max_age_rating
   * and carrying no label it hides, and with `blocks` not one it blocked; its own always. STUB_BREAK=family-filter ignores
   * the age rating.
   */
  private contentShown(l: Listing, viewer: string, blocks: boolean): boolean {
    if (l.workspace_id === viewer) return true
    const f = this.contentFilters.get(viewer)
    const rank = (r: string) => AGE_RATINGS.indexOf(r)
    if (f !== undefined && !this.broken('family-filter') && rank(l.age_rating ?? '18+') > rank(f.max_age_rating)) return false
    if (f !== undefined && (l.content_labels ?? []).some((x) => f.blocked_labels.includes(x))) return false
    return !(blocks && this.blocked.has(`${viewer}|${l.id}`))
  }

  /** Whether `viewer` may see listing `l`: held and taken-down listings are their owner's alone. */
  private visible(l: Listing, viewer: string): boolean {
    if (l.workspace_id === viewer) return true
    if (l.review_status === 'held') return this.broken('review-public')
    return l.review_status === 'approved' && l.visibility !== 'private'
  }

  /** The routes of money between owners (B22) under /v1/workspaces/{ws}; true when `rest` was one. */
  private async walletRoute(req: IncomingMessage, res: ServerResponse, ws: BankWorkspace, rest: string, url: URL): Promise<boolean> {
    const { json } = this.d
    const method = req.method ?? 'GET'
    const now = new Date().toISOString()
    const answer = (x: object | { status: number; error: string }, ok = 200) => 'error' in x && 'status' in x ? json(res, x.status as number, { error: x.error }) : json(res, ok, x)
    let m: RegExpExecArray | null
    if (rest === '/credit-line') return json(res, 404, { error: 'economy: the workspace has no credit line' }), true
    if ((m = /^\/transfers\/([^/]+)\/refund$/.exec(rest)) !== null && method === 'POST') {
      const t = this.transfers.find((x) => x.id === m?.[1] && x.to_workspace_id === ws.id)
      if (t === undefined) return json(res, 404, { error: 'economy: no such transfer to this workspace' }), true
      if (this.transfers.some((x) => x.refund_of === t.id)) return json(res, 409, { error: 'economy: the transfer was already given back' }), true
      const from = this.agents.get(t.to_agent_id)
      const to = this.agents.get(t.from_agent_id)
      if (from === undefined || to === undefined) return json(res, 404, { error: 'economy: no such agent' }), true
      return answer(this.transfer(from, to, t.amount_ulxc, `refund: ${t.memo}`, { refund_of: t.id }, !this.broken('refund-kept'))), true
    }
    if (rest === '/money-requests' && method === 'GET') {
      return json(res, 200, { requests: this.requests.filter((r) => r.from_workspace_id === ws.id || r.to_workspace_id === ws.id).map(({ ask_key: _a, accept_key: _b, ...r }) => r) }), true
    }
    if ((m = /^\/money-requests\/([^/]+)\/(accept|decline)$/.exec(rest)) !== null && method === 'POST') {
      // B28.72 — the retry of the accept that paid it, under the same Idempotency-Key, answers what it first did.
      const key = this.broken('idempotency-ignored') ? '' : String(req.headers['idempotency-key'] ?? '')
      const paid = this.requests.find((x) => x.id === m?.[1] && x.to_workspace_id === ws.id && x.status === 'accepted')
      if (m[2] === 'accept' && key !== '' && paid?.accept_key === key) return json(res, 200, { ...paid, ask_key: undefined, accept_key: undefined }), true
      const r = this.requests.find((x) => x.id === m?.[1] && x.to_workspace_id === ws.id && x.status === 'pending')
      if (r === undefined) return json(res, 404, { error: 'economy: no such pending request to this workspace' }), true
      if (m[2] === 'accept' && key !== '') r.accept_key = key
      if (m[2] === 'accept' && !this.broken('request-unpaid')) {
        const payer = this.agents.get(r.to_agent_id)
        const payee = this.agents.get(r.from_agent_id)
        if (payer === undefined || payee === undefined) return json(res, 404, { error: 'economy: no such agent' }), true
        const t = this.transfer(payer, payee, r.amount_ulxc, r.memo, { request_id: r.id })
        if (!('id' in t)) return answer(t), true
        r.transfer_id = t.id
      }
      r.status = m[2] === 'accept' ? 'accepted' : 'declined'
      r.decided_at = now
      return json(res, 200, { ...r, ask_key: undefined, accept_key: undefined }), true
    }
    if (rest === '/loans' && method === 'GET') {
      return json(res, 200, { loans: this.loans.filter((l) => l.lender_workspace_id === ws.id || l.borrower_workspace_id === ws.id) }), true
    }
    // B34.4 — one loan or escrow, as either side reads it.
    if ((m = /^\/loans\/([^/]+)$/.exec(rest)) !== null && method === 'GET') {
      const l = this.loans.find((x) => x.id === m?.[1] && (x.lender_workspace_id === ws.id || x.borrower_workspace_id === ws.id))
      return (l === undefined ? json(res, 404, { error: 'economy: no such loan' }) : json(res, 200, l)), true
    }
    if ((m = /^\/escrows\/([^/]+)$/.exec(rest)) !== null && method === 'GET') {
      const e = this.escrows.find((x) => x.id === m?.[1] && (x.payer_workspace_id === ws.id || x.payee_workspace_id === ws.id))
      return (e === undefined ? json(res, 404, { error: 'economy: no such escrow' }) : json(res, 200, e)), true
    }
    if ((m = /^\/loans\/([^/]+)\/(accept|decline|withdraw)$/.exec(rest)) !== null && method === 'POST') {
      const l = this.loans.find((x) => x.id === m?.[1] && x.status === 'offered' && (m?.[2] === 'withdraw' ? x.lender_workspace_id : x.borrower_workspace_id) === ws.id)
      if (l === undefined) return json(res, 404, { error: 'economy: no such loan offered' }), true
      if (m[2] === 'accept') {
        const lender = this.agents.get(l.lender_agent_id)
        const borrower = this.agents.get(l.borrower_agent_id)
        if (lender === undefined || borrower === undefined) return json(res, 404, { error: 'economy: no such agent' }), true
        const t = this.transfer(lender, borrower, l.principal_ulxc, l.memo, { loan_id: l.id }, !this.broken('loan-no-payout'))
        if (!('id' in t)) return answer(t), true
        l.events.push({ kind: 'payout', transfer_id: t.id, at: now })
        l.next_due_at = new Date(Date.parse(now) + PERIOD_MS[l.every]).toISOString()
      }
      l.status = { accept: 'active', decline: 'declined', withdraw: 'withdrawn' }[m[2] as 'accept' | 'decline' | 'withdraw']
      l.decided_at = now
      return json(res, 200, l), true
    }
    if (rest === '/escrows' && method === 'GET') {
      return json(res, 200, { escrows: this.escrows.filter((e) => e.payer_workspace_id === ws.id || e.payee_workspace_id === ws.id) }), true
    }
    if ((m = /^\/escrows\/([^/]+)\/(confirm|dispute)$/.exec(rest)) !== null && method === 'POST') {
      const e = this.escrows.find((x) => x.id === m?.[1] && x.payer_workspace_id === ws.id && x.status === 'held')
      if (e === undefined) return json(res, 404, { error: 'economy: no such escrow held by this workspace' }), true
      const release = () => {
        this.post(e.payer_workspace_id, 'escrow', [[`escrow:${e.id}`, -e.amount_ulxc, `agent:${e.payee_agent_id}`]], e.id)
        if (!this.broken('escrow-release-lost')) this.post(e.payee_workspace_id, 'escrow', [[`agent:${e.payee_agent_id}`, e.amount_ulxc, `escrow:${e.id}`]], e.id)
      }
      if (m[2] === 'confirm') {
        release()
        e.status = 'released'
        e.events.push({ kind: 'released', actor: 'payer', at: now })
      } else {
        const { reason = '' } = await this.body<{ reason?: string }>(req)
        if (reason.trim() === '') return json(res, 400, { error: 'economy: a dispute needs its reason' }), true
        if (this.broken('escrow-dispute-pays')) release()
        e.status = 'disputed'
        e.events.push({ kind: 'disputed', actor: 'payer', detail: reason, at: now })
      }
      e.decided_at = now
      return json(res, 200, e), true
    }
    if (rest === '/cash-outs' && method === 'GET') return json(res, 200, { cash_outs: this.cashOuts.filter((c) => c.workspace_id === ws.id) }), true
    if ((m = /^\/agents\/schedules\/([^/]+)(\/runs|\/skip|\/pause|\/resume|\/challenge|\/resume\/challenge)?$/.exec(rest)) !== null) {
      const sc = this.schedules.find((x) => x.id === m?.[1] && x.ws === ws.id)
      if (sc === undefined) return json(res, 404, { error: 'economy: no such schedule in this workspace' }), true
      if (m[2] === '/runs') return json(res, 200, { runs: sc.runs }), true
      // B17.611 — Lens B28.477's challenges: an edit's over the schedule and the edit exactly as asked, a resume's over the schedule.
      if (m[2] === '/challenge' && method === 'POST') return json(res, 200, this.scheduleChallenge(ws.id, `edit:${sc.id}:${JSON.stringify(await this.body(req))}`)), true
      if (m[2] === '/resume/challenge' && method === 'POST') return json(res, 200, this.scheduleChallenge(ws.id, `resume:${sc.id}`)), true
      // B30.132 — Lens B30.18's skip: the next tick recorded skipped, the order moved on a period; STUB_BREAK=standing-order-skip-pays pays it too.
      if (m[2] === '/skip' && method === 'POST') {
        if (!sc.active) return json(res, 404, { error: 'economy: no such payment schedule in this workspace' }), true
        if (sc.to_payee_id !== undefined && this.broken('standing-order-skip-pays')) this.standingOrderTick(sc, Date.now(), false)
        sc.runs.unshift({ tick_at: sc.next_run_at, outcome: 'skipped', detail: 'skipped by the owner', created_at: now })
        this.advance(sc)
        const { ws: _w, runs: _r, ...out } = sc
        return json(res, 200, out), true
      }
      // B28.77 — Lens B28.347's pause, resume and edit. Resumed, it runs from its next tick still to come, the missed ones
      // never paid; an edit keeps the fields it is not sent and never moves the next tick into the past.
      if ((m[2] === '/pause' || m[2] === '/resume') && method === 'POST') {
        if (!sc.active) return json(res, 404, { error: 'economy: no such payment schedule in this workspace' }), true
        if (m[2] === '/pause') sc.paused = true
        else if (sc.paused) {
          const refused = this.scheduleUnsigned(ws.id, `resume:${sc.id}`, (await this.body<{ assertion?: { device_id?: string; challenge?: string; signature?: string } }>(req)).assertion)
          if (refused !== undefined) return json(res, 403, { error: refused }), true
          sc.paused = false
          while (Date.parse(sc.next_run_at) < Date.now()) sc.next_run_at = new Date(Date.parse(sc.next_run_at) + (PERIOD_MS[sc.every] ?? PERIOD_MS.month)).toISOString()
          if (sc.end_at !== undefined && Date.parse(sc.next_run_at) > Date.parse(sc.end_at)) sc.active = false
        }
        const { ws: _w, runs: _r, ...out } = sc
        return json(res, 200, { paused: false, ...out }), true
      }
      if (m[2] === undefined && method === 'PATCH') {
        if (!sc.active) return json(res, 404, { error: 'economy: no such payment schedule in this workspace' }), true
        const { assertion, ...b } = await this.body<Partial<Pick<Schedule, 'amount_ulxc' | 'amount_minor' | 'memo' | 'every' | 'next_run_at' | 'end_at'>> & {
          assertion?: { device_id?: string; challenge?: string; signature?: string } }>(req)
        if (b.next_run_at !== undefined && Date.parse(b.next_run_at) < Date.now()) return json(res, 400, { error: 'economy: agent rule: next_run_at is in the past' }), true
        if (b.every !== undefined && PERIOD_MS[b.every] === undefined) return json(res, 400, { error: 'economy: agent rule: every must be hour, day, week or month' }), true
        if (sc.to_payee_id !== undefined ? b.amount_ulxc !== undefined || (b.amount_minor ?? 1) <= 0 : b.amount_minor !== undefined || (b.amount_ulxc ?? 1) <= 0) {
          return json(res, 400, { error: "economy: agent rule: a standing order's amount is a positive amount_minor, any other schedule's amount_ulxc" }), true
        }
        // B17.612 — a listing's schedule never pays less than a use costs (Lens EditAgentSchedule).
        const listing = sc.to_listing_id === undefined ? undefined : this.listings.get(sc.to_listing_id)
        if (listing !== undefined && b.amount_ulxc !== undefined && b.amount_ulxc < listing.price_per_use_ulxc) {
          return json(res, 400, { error: `economy: this schedule cannot pay that listing: the listing costs more than ${b.amount_ulxc} µLXC a use` }), true
        }
        // B17.611 — an edit that lets it pay more or sooner is signed over exactly this edit once the workspace has a key.
        const rank = (every: string) => ['hour', 'day', 'week', 'month'].indexOf(every)
        const later = (x: string | undefined, y: string | undefined) => x !== undefined && y !== undefined && Date.parse(x) > Date.parse(y)
        const loosens = (b.amount_ulxc ?? 0) > sc.amount_ulxc || (b.amount_minor ?? 0) > (sc.amount_minor ?? 0) || (b.every !== undefined && rank(b.every) < rank(sc.every)) ||
          later(sc.next_run_at, b.next_run_at) || later(b.end_at, sc.end_at)
        const refused = loosens ? this.scheduleUnsigned(ws.id, `edit:${sc.id}:${JSON.stringify(b)}`, assertion) : undefined
        if (refused !== undefined) return json(res, 403, { error: refused }), true
        Object.assign(sc, b, b.next_run_at !== undefined ? { next_run_at: new Date(b.next_run_at).toISOString() } : {})
        const { ws: _w, runs: _r, ...out } = sc
        return json(res, 200, { paused: false, ...out }), true
      }
      if (method === 'DELETE') {
        sc.active = false
        return json(res, 200, { active: false }), true
      }
      return false
    }
    if (rest === '/agents/schedules' && method === 'GET') {
      return this.list(res, url, 'schedules', 'schedules', this.schedules.filter((x) => x.ws === ws.id).map(({ ws: _w, runs: _r, ...x }) => x))
    }
    if ((m = /^\/agents\/([^/]+)\/pots\/([^/]+)\/(in|out)$/.exec(rest)) !== null && method === 'POST') {
      const a = this.agents.get(m[1])
      const pot = this.pots.find((x) => x.id === m?.[2] && x.agent_id === a?.id)
      if (a === undefined || a.ws !== ws.id || pot === undefined) return json(res, 404, { error: 'economy: no such pot' }), true
      const { amount_ulxc: n = 0 } = await this.body<{ amount_ulxc?: number }>(req)
      // B34.4 — a locked pot keeps what it holds until its lock has passed.
      if (m[3] === 'out' && pot.locked_until !== undefined && Date.parse(pot.locked_until) > Date.now() && !this.broken('pot-lock-ignored')) {
        return json(res, 409, { error: `economy: this pot is locked until ${pot.locked_until}` }), true
      }
      const have = this.balance(m[3] === 'in' ? `agent:${a.id}` : `pot:${pot.id}`)
      if (!(n > 0) || n > have) return json(res, 409, { error: `economy: there are only ${lxc(have)} LXC to move` }), true
      // As Lens's movePot: a pot_in entry into it, a pot_out entry out of it.
      if (m[3] === 'in') this.post(ws.id, 'pot_in', [[`agent:${a.id}`, -n, `pot:${pot.id}`], [`pot:${pot.id}`, n, `agent:${a.id}`]], pot.id)
      else this.post(ws.id, 'pot_out', this.broken('pot-out-lost') ? [[`pot:${pot.id}`, -n, `agent:${a.id}`]] : [[`pot:${pot.id}`, -n, `agent:${a.id}`], [`agent:${a.id}`, n, `pot:${pot.id}`]], pot.id)
      return json(res, 200, { ...pot, balance_ulxc: this.balance(`pot:${pot.id}`) }), true
    }
    if ((m = /^\/agents\/([^/]+)\/pots\/([^/]+)\/lock$/.exec(rest)) !== null && method === 'PUT') {
      const a = this.agents.get(m[1])
      const pot = this.pots.find((x) => x.id === m?.[2] && x.agent_id === a?.id)
      if (a === undefined || a.ws !== ws.id || pot === undefined) return json(res, 404, { error: 'economy: no such pot' }), true
      const { locked_until = null } = await this.body<{ locked_until?: string | null }>(req)
      const inForce = pot.locked_until !== undefined && Date.parse(pot.locked_until) > Date.now()
      if (inForce && (locked_until === null || Date.parse(locked_until) < Date.parse(pot.locked_until ?? ''))) {
        return json(res, 409, { error: `economy: this pot is locked until ${pot.locked_until}: a lock in force can only be made longer` }), true
      }
      pot.locked_until = locked_until === null ? undefined : new Date(locked_until).toISOString()
      return json(res, 200, { ...pot, balance_ulxc: this.balance(`pot:${pot.id}`) }), true
    }
    return false
  }

  /** An agent's own route of money between owners: send, request, transfers, loans, escrow, pots, schedules, cash-out, card. */
  private async agentWalletRoute(req: IncomingMessage, res: ServerResponse, ws: BankWorkspace, a: Agent, action: string, url: URL): Promise<boolean> {
    const { json } = this.d
    const method = req.method ?? 'GET'
    const now = new Date().toISOString()
    const answer = (x: object | { status: number; error: string }, ok = 200) => 'error' in x && 'status' in x ? json(res, x.status as number, { error: x.error }) : json(res, ok, x)
    if (action === '/transfers' && method === 'GET') {
      // B28.299: what gave each back, and whether this agent may still give back one it received.
      return this.list(res, url, 'transfers', 'transfers', this.transfers.filter((t) => t.from_agent_id === a.id || t.to_agent_id === a.id).map((t) => {
        const refunded_by = this.transfers.find((x) => x.refund_of === t.id)?.id
        return { ...t, ...(refunded_by ? { refunded_by } : {}), ...(t.to_agent_id === a.id && !t.refund_of && !t.loan_id && !refunded_by ? { refundable: true } : {}) }
      }))
    }
    if (action === '/send' && method === 'POST') {
      const b = await this.body<{ to?: string; amount_ulxc?: number; memo?: string }>(req)
      const to = this.wallet(b.to ?? '')
      if (to === undefined) return json(res, 404, { error: 'economy: no wallet has that ID or handle' }), true
      return answer(this.transfer(a, to, b.amount_ulxc ?? 0, b.memo ?? '', {}, !this.broken('send-one-side'))), true
    }
    if (action === '/requests' && method === 'POST') {
      const b = await this.body<{ from?: string; amount_ulxc?: number; memo?: string }>(req)
      const payer = this.wallet(b.from ?? '')
      if (payer === undefined) return json(res, 404, { error: 'economy: no wallet has that ID or handle' }), true
      if (!((b.amount_ulxc ?? 0) > 0)) return json(res, 400, { error: 'economy: the amount must be positive µLXC' }), true
      // B28.72 — under an Idempotency-Key a retry answers the request it first made; the same key with another payer, amount or memo is 409.
      const key = this.broken('idempotency-ignored') ? '' : String(req.headers['idempotency-key'] ?? '')
      const was = key === '' ? undefined : this.requests.find((x) => x.from_workspace_id === ws.id && x.from_agent_id === a.id && x.ask_key === key)
      if (was !== undefined && (was.to_agent_id !== payer.id || was.amount_ulxc !== b.amount_ulxc || was.memo !== (b.memo ?? ''))) {
        return json(res, 409, { error: 'economy: this Idempotency-Key was already used for a different request' }), true
      }
      if (was !== undefined) return json(res, 201, { ...was, ask_key: undefined, accept_key: undefined }), true
      const r: MoneyReq = { id: id('mrq_'), from_workspace_id: ws.id, from_agent_id: a.id, to_workspace_id: payer.ws, to_agent_id: payer.id,
        amount_ulxc: b.amount_ulxc ?? 0, memo: b.memo ?? '', status: 'pending', created_at: now, ...(key === '' ? {} : { ask_key: key }) }
      this.requests.unshift(r)
      return json(res, 201, { ...r, ask_key: undefined }), true
    }
    if (action === '/loans' && method === 'POST') {
      const b = await this.body<{ to?: string; principal_ulxc?: number; interest_bps?: number; instalments?: number; every?: string; late_fee_ulxc?: number; memo?: string }>(req)
      const borrower = this.wallet(b.to ?? '')
      if (borrower === undefined) return json(res, 404, { error: 'economy: no wallet has that ID or handle' }), true
      if (borrower.ws === ws.id) return json(res, 400, { error: 'economy: a loan is to another company\'s agent' }), true
      if (!((b.principal_ulxc ?? 0) > 0) || !((b.instalments ?? 0) >= 1) || !['day', 'week', 'month'].includes(b.every ?? '')) {
        return json(res, 400, { error: 'economy: a loan needs a principal, at least one instalment and every day, week or month' }), true
      }
      const l: Loan = { id: id('loan_'), lender_workspace_id: ws.id, lender_agent_id: a.id, borrower_workspace_id: borrower.ws, borrower_agent_id: borrower.id,
        principal_ulxc: b.principal_ulxc ?? 0, interest_bps: b.interest_bps ?? 0, instalments: b.instalments ?? 1, every: b.every ?? 'month',
        late_fee_ulxc: b.late_fee_ulxc ?? 0, memo: b.memo ?? '', status: 'offered', paid_instalments: 0, offered_at: now, events: [] }
      this.loans.unshift(l)
      return json(res, 201, l), true
    }
    if (action === '/escrows' && method === 'POST') {
      const b = await this.body<{ to?: string; amount_ulxc?: number; release_at?: string; memo?: string }>(req)
      const payee = this.wallet(b.to ?? '')
      const n = b.amount_ulxc ?? 0
      if (payee === undefined) return json(res, 404, { error: 'economy: no wallet has that ID or handle' }), true
      if (!(Date.parse(b.release_at ?? '') > Date.now())) return json(res, 400, { error: 'economy: the release date must be in the future' }), true
      const have = this.balance(`agent:${a.id}`)
      if (!(n > 0) || n > have) return json(res, 409, { error: `economy: the agent holds ${lxc(have)} LXC` }), true
      const e: Escrow = { id: id('esc_'), payer_workspace_id: ws.id, payer_agent_id: a.id, payee_workspace_id: payee.ws, payee_agent_id: payee.id, amount_ulxc: n,
        memo: b.memo ?? '', class: payee.ws === ws.id ? 'GREEN' : 'AMBER', test_funded_ulxc: n, release_at: new Date(Date.parse(b.release_at ?? '')).toISOString(),
        status: 'held', created_at: now, events: [{ kind: 'held', actor: 'payer', at: now }] }
      this.escrows.unshift(e)
      if (!this.broken('escrow-open-free')) this.post(ws.id, 'escrow', [[`agent:${a.id}`, -n, `escrow:${e.id}`], [`escrow:${e.id}`, n, `agent:${a.id}`]], e.id)
      return json(res, 201, e), true
    }
    if (action === '/pots' && method === 'GET') {
      return json(res, 200, { pots: this.pots.filter((p) => p.agent_id === a.id).map((p) => ({ ...p, balance_ulxc: this.balance(`pot:${p.id}`) })) }), true
    }
    if (action === '/pots' && method === 'POST') {
      const b = await this.body<{ name?: string; kind?: string; target_ulxc?: number; locked_until?: string | null }>(req)
      if (!b.name?.trim()) return json(res, 400, { error: 'economy: a pot needs a name' }), true
      const p: Pot = { id: id('pot_'), agent_id: a.id, name: b.name.trim(), kind: b.kind ?? 'goal', target_ulxc: b.target_ulxc || undefined,
        locked_until: b.locked_until ?? undefined, created_at: now }
      this.pots.push(p)
      return json(res, 201, { ...p, balance_ulxc: 0 }), true
    }
    // B17.611 — Lens B28.477: creating a schedule is signed over its payer and its whole body once the workspace has a key.
    if (action === '/schedules/challenge' && method === 'POST') return json(res, 200, this.scheduleChallenge(ws.id, `create:${a.id}:${JSON.stringify(await this.body(req))}`)), true
    if (action === '/schedules' && method === 'POST') {
      const { assertion, ...b } = await this.body<{ to_agent_id?: string; to_payee_id?: string; to_listing_id?: string; amount_ulxc?: number; amount_minor?: number; currency?: string; memo?: string; every?: string
        first_run_at?: string; end_at?: string; assertion?: { device_id?: string; challenge?: string; signature?: string } }>(req)
      const refused = this.scheduleUnsigned(ws.id, `create:${a.id}:${JSON.stringify(b)}`, assertion)
      if (refused !== undefined) return json(res, 403, { error: refused }), true
      // B17.612 — to a listing (Lens CreateAgentListingSchedule): another workspace's, sold per use; amount 0 is its price now.
      if (b.to_listing_id) {
        const l = this.listings.get(b.to_listing_id)
        const why = l === undefined || (l.visibility !== 'public' && l.workspace_id !== ws.id) ? 'there is no such listing'
          : l.workspace_id === ws.id ? "a schedule cannot pay the workspace's own listing" : l.price_per_use_ulxc === 0 ? 'the listing is free, so there is nothing to pay' : undefined
        if (l === undefined || why !== undefined) return json(res, 400, { error: `economy: this schedule cannot pay that listing: ${why}` }), true
        if (PERIOD_MS[b.every ?? ''] === undefined) return json(res, 400, { error: 'economy: agent rule: every must be hour, day, week or month' }), true
        const amount = b.amount_ulxc || l.price_per_use_ulxc
        if (amount < l.price_per_use_ulxc) return json(res, 400, { error: `economy: this schedule cannot pay that listing: the listing costs more than ${amount} µLXC a use` }), true
        const sc: Schedule = { id: id('sch_'), ws: ws.id, from_agent_id: a.id, to_agent_id: '', to_listing_id: l.id, amount_ulxc: amount, memo: b.memo ?? '', every: b.every ?? 'month',
          next_run_at: b.first_run_at ?? now, active: true, created_at: now, runs: [] }
        this.schedules.push(sc)
        const { ws: _w, runs: _r, ...out } = sc
        return json(res, 201, out), true
      }
      if (b.to_payee_id) {
        if (!((b.amount_minor ?? 0) > 0) || !b.currency || PERIOD_MS[b.every ?? ''] === undefined) {
          return json(res, 400, { error: 'economy: a standing order needs a positive amount_minor in a currency and every hour, day, week or month' }), true
        }
        const sc: Schedule = { id: id('sch_'), ws: ws.id, from_agent_id: a.id, to_agent_id: '', to_payee_id: b.to_payee_id, amount_ulxc: 0, amount_minor: b.amount_minor ?? 0,
          currency: b.currency.toUpperCase(), memo: b.memo ?? '', every: b.every ?? 'month', next_run_at: b.first_run_at ?? now, ...(b.end_at ? { end_at: b.end_at } : {}),
          active: true, created_at: now, runs: [] }
        this.schedules.push(sc)
        const { ws: _w, runs: _r, ...out } = sc
        return json(res, 201, out), true
      }
      const to = this.wallet(b.to_agent_id ?? '')
      if (to === undefined) return json(res, 404, { error: 'economy: no such agent' }), true
      if (!((b.amount_ulxc ?? 0) > 0) || PERIOD_MS[b.every ?? ''] === undefined) return json(res, 400, { error: 'economy: a schedule needs an amount and every hour, day, week or month' }), true
      const sc: Schedule = { id: id('sch_'), ws: ws.id, from_agent_id: a.id, to_agent_id: to.id, amount_ulxc: b.amount_ulxc ?? 0, memo: b.memo ?? '', every: b.every ?? 'month',
        next_run_at: b.first_run_at ?? now, active: true, created_at: now, runs: [] }
      this.schedules.push(sc)
      const { ws: _w, runs: _r, ...out } = sc
      return json(res, 201, out), true
    }
    // B28.67 — Lens B28.339: once the workspace has a passkey or device key, a cash-out carries an assertion over its
    // challenge; unsigned, it is refused and holds nothing. The stub checks who signed; Lens verifies the signature too.
    // STUB_BREAK=cash-out-unsigned lets an unsigned one through.
    if (action === '/cash-outs/challenge' && method === 'POST') {
      const b = await this.body<{ amount_ulxc?: number; destination?: string }>(req)
      if (!b.destination?.trim() || !((b.amount_ulxc ?? 0) > 0)) return json(res, 400, { error: 'economy: a cash-out needs an amount and where it is paid' }), true
      return json(res, 200, { challenge: randomBytes(32).toString('base64url'), allow_credentials: (this.passkeys.get(ws.id) ?? []).map((k) => k.credential_id) }), true
    }
    if (action === '/cash-outs' && method === 'POST') {
      const b = await this.body<{ amount_ulxc?: number; destination?: string; assertion?: { credential_id?: string; device_id?: string; challenge?: string; signature?: string } }>(req)
      const n = b.amount_ulxc ?? 0
      const have = this.balance(`agent:${a.id}`)
      if (!b.destination?.trim()) return json(res, 400, { error: 'economy: a cash-out needs where it is paid' }), true
      if (!(n > 0) || n > have) return json(res, 409, { error: `economy: the agent holds ${lxc(have)} LXC` }), true
      const keys = this.passkeys.get(ws.id) ?? []
      const signed = b.assertion?.device_id !== undefined ? this.devices.refused(ws.id, b.assertion) === undefined : keys.some((k) => k.credential_id === b.assertion?.credential_id)
      if ((keys.length > 0 || this.devices.any(ws.id)) && !signed && !this.broken('cash-out-unsigned')) {
        return json(res, 403, { error: 'economy: this workspace signs its cash-outs with a passkey or the phone app. Sign this cash-out\'s challenge' }), true
      }
      const c: CashOut = { id: id('cso_'), workspace_id: ws.id, agent_id: a.id, amount_ulxc: n, amount_uusd: n / 10, test_funded_ulxc: n,
        destination: b.destination.trim(), partner: 'test', status: 'held', created_at: now }
      this.cashOuts.unshift(c)
      if (!this.broken('cash-out-free')) {
        this.post(ws.id, 'cash_out', [[`agent:${a.id}`, -n, `cash_out:${c.id}`], [`cash_out:${c.id}`, n, `agent:${a.id}`]], c.id)
        // B28.290 — as Lens's moveCashOutLXC: the held credits leave the workspace's LXC balance, a RED row naming the cash-out and its partner.
        this.d.credit(ws.id, -n, 'agent_cash_out', 'credits held to be cashed out', { cash_out_id: c.id, agent_id: a.id, partner: c.partner, class: 'RED' })
      }
      return json(res, 201, c), true
    }
    if (action === '/card' && method === 'GET') {
      const card = this.cards.get(a.id)
      const authorizations = this.cardAuths.filter((x) => x.agent_id === a.id)
      return (card === undefined ? json(res, 404, { error: 'economy: the agent has no card' }) : json(res, 200, { card, authorizations })), true
    }
    if (action === '/card' && method === 'POST') {
      const h = await this.body<Record<string, string>>(req)
      const missing = ['first_name', 'last_name', 'line1', 'city', 'postal_code'].filter((k) => !(h[k] ?? '').trim())
      if (missing.length > 0) return json(res, 400, { error: `agentcard: the cardholder needs ${missing.join(', ')}` }), true
      if (this.cards.has(a.id)) return json(res, 409, { error: 'economy: the agent already has a card' }), true
      const card = { id: id('ic_'), agent_id: a.id, last4: String(1000 + Math.floor(Math.random() * 9000)), exp_month: 12,
        exp_year: new Date().getUTCFullYear() + 3, currency: 'gbp', livemode: this.broken('card-live'), created_at: now, frozen: false, draws_on: 'credits' }
      this.cards.set(a.id, card)
      return json(res, 201, card), true
    }
    // B30.139 — what the card spends: the agent's credits, or its open account in the card's currency.
    if (action === '/card/draws-on' && method === 'POST') {
      const card = this.cards.get(a.id)
      if (card === undefined) return json(res, 404, { error: 'economy: the agent has no card' }), true
      const { draws_on: on } = await this.body<{ draws_on?: string }>(req)
      if (on !== 'account' && on !== 'credits') return json(res, 400, { error: 'economy: a card draws on "credits" or "account"' }), true
      if (on === 'account' && this.payees.agentAccount(ws.id, a.id, String(card.currency)) === undefined) {
        return json(res, 409, { error: `economy: no such money account: the agent has no open ${String(card.currency).toUpperCase()} account` }), true
      }
      card.draws_on = on
      return json(res, 200, card), true
    }
    // B17.543 — the card replaced (a new one the agent holds, with the old one's freeze and draws_on) or cancelled (no card).
    if (action === '/card/replace' && method === 'POST') {
      const old = this.cards.get(a.id)
      if (old === undefined) return json(res, 404, { error: 'economy: the agent has no card' }), true
      const card = { ...old, id: id('ic_'), last4: String(1000 + Math.floor(Math.random() * 9000)), created_at: now }
      this.cards.set(a.id, card)
      return json(res, 201, card), true
    }
    if (action === '/card/cancel' && method === 'POST') {
      const card = this.cards.get(a.id)
      if (card === undefined) return json(res, 404, { error: 'economy: the agent has no card' }), true
      if (!this.broken('card-cancel-pays')) this.cards.delete(a.id)
      return json(res, 200, { ...card, cancelled_at: now }), true
    }
    // B28.360 — the card frozen or unfrozen: Lens answers the card.
    if ((action === '/card/freeze' || action === '/card/unfreeze') && method === 'POST') {
      const card = this.cards.get(a.id)
      if (card === undefined) return json(res, 404, { error: 'economy: the agent has no card' }), true
      card.frozen = action === '/card/freeze'
      if (card.frozen) card.frozen_at = now
      else delete card.frozen_at
      return json(res, 200, card), true
    }
    return false
  }

  /** A route under /v1/workspaces/{ws}: answers true when it was one of the bank's or the marketplace's. */
  /**
   * B17.600 — Lens B28.73's fund requests, on a workspace's own credential: `by` names it as Lens does ("jwt:user:<id>" or
   * "workspace_key:key:<id>"), and only a person signed in (`signedIn`) may ask for the challenge, approve or decline.
   */
  async fundRequestRoute(req: IncomingMessage, res: ServerResponse, ws: BankWorkspace, rest: string, by: string, signedIn: boolean): Promise<boolean> {
    const { json } = this.d
    const method = req.method ?? 'GET'
    const out = (r: FundRequest, balance: number | null = null) => {
      const { ws: _ws, ...rest } = r
      return { ...rest, balance_ulxc: balance }
    }
    let m = /^\/agents\/([^/]+)\/fund-requests$/.exec(rest)
    if (m !== null && method === 'POST') {
      const a = this.agents.get(m[1])
      if (a === undefined || a.ws !== ws.id) return json(res, 404, { error: 'economy: agent not found' }), true
      const key = String(req.headers['idempotency-key'] ?? '')
      const n = (await this.body<{ amount_ulxc?: number }>(req)).amount_ulxc ?? 0
      if (!(n > 0)) return json(res, 400, { error: 'body must be {"amount_ulxc": <positive µLXC>}' }), true
      if (key === '') return json(res, 400, { error: 'economy: a fund request needs an Idempotency-Key' }), true
      const had = this.fundRequests.find((r) => r.ws === ws.id && r.idempotency_key === key)
      if (had !== undefined) {
        return (had.agent_id === a.id && had.amount_ulxc === n ? json(res, 200, out(had)) : json(res, 409, { error: 'economy: that Idempotency-Key was used for another request' })), true
      }
      const fr: FundRequest = { id: id('afr_'), ws: ws.id, agent_id: a.id, amount_ulxc: n, idempotency_key: key, status: 'pending', requested_by: by,
        created_at: new Date().toISOString(), approval_url: '' }
      fr.approval_url = `${process.env.STUB_APP_URL || 'https://app.talyvor.com'}/agents/${a.id}?fund_request=${fr.id}`
      this.fundRequests.push(fr)
      return json(res, 201, out(fr)), true
    }
    m = /^\/agents\/fund-requests\/([^/]+)(\/challenge|\/approve|\/decline)?$/.exec(rest)
    if (m === null) return false
    const r = this.fundRequests.find((x) => x.id === m?.[1] && x.ws === ws.id)
    if (r === undefined) return json(res, 404, { error: 'economy: no such fund request' }), true
    if (m[2] === undefined) return (method === 'GET' ? json(res, 200, out(r)) : json(res, 405, { error: 'method not allowed' })), true
    if (method !== 'POST') return json(res, 405, { error: 'method not allowed' }), true
    if (!signedIn) return json(res, 403, { error: 'a person signed in to the workspace decides a fund request, from its approval link: a key cannot' }), true
    const now = new Date().toISOString()
    const account = `agent:${r.agent_id}`
    // B17.604 — Lens B50.67: once the workspace holds a key, Approve is signed over a fresh challenge listing its passkeys.
    const keys = this.broken('fund-request-unsigned') ? [] : (this.passkeys.get(ws.id) ?? [])
    const keyed = keys.length > 0 || (!this.broken('fund-request-unsigned') && this.devices.any(ws.id))
    if (m[2] === '/challenge') {
      const allow = keys.length > 0 ? keys.map((k) => k.credential_id) : null
      return json(res, 200, { challenge: randomBytes(32).toString('base64url'), allow_credentials: allow, user_verification: 'required', fund_request: out(r) }), true
    }
    if (m[2] === '/decline') {
      if (r.status !== 'pending') return json(res, 409, { error: `economy: the fund request was already decided: it is ${r.status}` }), true
      Object.assign(r, { status: 'declined', decided_at: now, decided_by: by })
      return json(res, 200, out(r)), true
    }
    if (r.status === 'declined') return json(res, 409, { error: 'economy: the fund request was already decided: it was declined' }), true
    const { assertion } = await this.body<{ assertion?: { credential_id?: string; device_id?: string; challenge?: string; signature?: string } }>(req)
    if (assertion?.device_id !== undefined && keyed) {
      const refused = this.devices.refused(ws.id, assertion)
      if (refused !== undefined) return json(res, 403, { error: refused }), true
    } else if (keyed && !keys.some((k) => k.credential_id === assertion?.credential_id)) {
      return json(res, 403, { error: 'economy: this workspace signs its approvals: sign this fund request\'s challenge with a passkey or the phone app' }), true
    }
    // As Lens's FundAgent under the request's key: a key already posted moves nothing again.
    const posted = this.postings.some((p) => p.account === account && p.kind === 'fund' && p.ref === r.idempotency_key)
    if (!posted && !this.broken('fund-request-unfunded')) {
      const free = ws.balance - (this.book(ws) as { allocated_ulxc: number }).allocated_ulxc
      if (r.amount_ulxc > free) return json(res, 409, { error: `economy: there are only ${lxc(free)} LXC to move` }), true
      this.post(ws.id, 'fund', [['workspace', -r.amount_ulxc, account], [account, r.amount_ulxc, 'workspace']], r.idempotency_key)
    }
    if (r.status === 'pending') Object.assign(r, { status: 'approved', decided_at: now, decided_by: by })
    return json(res, 200, out(r, this.balance(account))), true
  }

  async workspaceRoute(req: IncomingMessage, res: ServerResponse, ws: BankWorkspace, rest: string, url: URL, agent?: Agent,
    person = agent === undefined ? `user:${ws.id}` : ''): Promise<boolean> {
    const { json } = this.d
    const method = req.method ?? 'GET'
    const now = new Date().toISOString()
    let m: RegExpExecArray | null
    if (rest === '/agents' && method === 'GET') return json(res, 200, this.book(ws)), true
    if (agent === undefined && await this.second.route(req, res, ws.id, rest)) return true
    if (await this.launch.route(req, res, ws.id, rest)) return true
    if (agent === undefined && await this.cryptoWallets.route(req, res, ws.id, rest)) return true
    if (await this.spendPermissions.route(req, res, ws.id, rest, agent?.id ?? '')) return true
    if (rest === '/name') {
      if (method === 'PUT') {
        const name = ((await this.body<{ name?: string }>(req)).name ?? '').trim()
        if (name.length < 1 || name.length > 80) return json(res, 400, { error: 'a workspace name is 1 to 80 characters' }), true
        this.workspaceNames.set(ws.id, name)
      }
      return json(res, 200, { id: ws.id, name: this.workspaceNames.get(ws.id) ?? ws.id }), true
    }
    if (rest === '/agents' && method === 'POST') {
      // A workspace here is Hybrid (stub-launch.ts), whose new agent Lens makes both fiat and crypto (agentKindOf).
      const { name = '', wallet_kind: kind, fiat_currency: asked } = await this.body<{ name?: string; wallet_kind?: string; fiat_currency?: string }>(req)
      const wallet_kind = kind || 'both' // the BFF sends "" when the owner picked none, and Lens opens the workspace's kind
      const fiat_currency = asked || 'EUR' // Lens's checkWalletKind reads "" as euros (B61.87 sends it empty when the account names none)
      if (name === '') return json(res, 400, { error: 'body must be {"name": "<agent name>"}' }), true
      if (!walletKindOK(wallet_kind, fiat_currency)) return json(res, 400, { error: WALLET_KIND_REFUSED }), true
      const a: Agent = { id: id('agt_'), ws: ws.id, name, owner_user_id: ws.id, created_at: now, keys: [], rules: noRules(), wallet_kind, fiat_currency }
      this.agents.set(a.id, a)
      // B59.6, B48.1 — and Lens opens the wallets of its kind as it creates it (openNewAgentWallet): a `both` agent already holds its EUR account.
      for (const asset of walletAssets(a)) this.payees.wallet(ws.id, a.id, asset)
      return json(res, 201, { ...a, rules: undefined, balance_ulxc: 0, spent_ulxc: 0 }), true
    }
    // B48.1 — the owner's wallet in each asset their agents' wallets are in.
    if (rest === '/agents/owner-wallets' && method === 'GET') {
      const assets = [...new Set([...this.agents.values()].filter((a) => a.ws === ws.id && a.archived_at === undefined).flatMap(walletAssets))].sort()
      return json(res, 200, { wallets: assets.map((asset) => this.walletOf(ws.id, '', asset)) }), true
    }
    if (rest === '/agents/approvals') {
      return this.list(res, url, 'approvals', 'approvals', this.approvals.filter((a) => a.ws === ws.id).map((a) => this.approvalOut(a)))
    }
    // B17.558 — Lens B62.9: one approval, with why a payment it approved was stopped; another workspace's is 404.
    if ((m = /^\/agents\/approvals\/([^/]+)$/.exec(rest)) !== null && method === 'GET') {
      const a = this.approvals.find((x) => x.id === m?.[1] && x.ws === ws.id)
      return a === undefined ? (json(res, 404, { error: 'economy: no such approval' }), true) : (json(res, 200, this.approvalOut(a)), true)
    }
    // B45.28 — what proves an approval, and the owner letting an approver agent approve another's requests, signed.
    if ((m = /^\/agents\/approvals\/([^/]+)\/evidence$/.exec(rest)) !== null && method === 'GET') {
      const a = this.approvals.find((x) => x.id === m?.[1] && x.ws === ws.id)
      if (a === undefined) return json(res, 404, { error: 'economy: no such approval' }), true
      return json(res, 200, { approval_id: a.id, ...this.approvalProof.get(a.id), jwks_url: '/.well-known/talyvor-ap2/jwks.json' }), true
    }
    if ((m = /^\/agents\/([^/]+)\/approver(\/challenge)?$/.exec(rest)) !== null && (method === 'POST' || method === 'PUT')) {
      const agent = this.agents.get(m[1])
      const { approver_agent_id = '', assertion } = await this.body<{ approver_agent_id?: string; assertion?: { credential_id?: string } }>(req)
      const approver = this.agents.get(approver_agent_id)
      if (agent === undefined || agent.ws !== ws.id || approver === undefined || approver.ws !== ws.id) return json(res, 404, { error: 'economy: no such agent' }), true
      const limit = this.approverLimit(approver.rules)
      if (limit === 0) return json(res, 400, { error: 'economy: invalid approver: the approver has no limit of its own (max_per_request_ulxc or approval_above_ulxc), so it may approve nothing' }), true
      if (m[2] === '/challenge') return json(res, 200, { challenge: randomBytes(32).toString('base64url'), limit_ulxc: limit, user_verification: 'required' }), true
      if (!(this.passkeys.get(ws.id) ?? []).some((k) => k.credential_id === assertion?.credential_id)) return json(res, 403, { error: 'economy: a passkey or device key signature is required' }), true
      const set = { id: id('mnd_'), approver: approver.id, limit, mandate: this.trustLayer.mandate({ iss: this.d.base, iat: Math.floor(Date.now() / 1000), jti: id('mnd_'), vct: 'mandate.payment.open.1' },
        { constraints: [{ type: 'payment.amount_range', currency: 'LXC', min: 0, max: limit }], talyvor_delegation: { approver_agent_id: approver.id, agent_id: agent.id } }) }
      this.approvers.set(agent.id, set)
      return json(res, 201, { id: set.id, agent_id: agent.id, approver_agent_id: approver.id, limit_ulxc: limit, mandate: set.mandate }), true
    }
    if ((m = /^\/agents\/approvals\/([^/]+)\/(approve|deny)$/.exec(rest)) !== null && method === 'POST') {
      const a = this.approvals.find((x) => x.id === m?.[1] && x.ws === ws.id && x.status === 'pending')
      if (a === undefined) return json(res, 404, { error: 'economy: no such pending approval in this workspace' }), true
      // The stub checks the assertion names one of the workspace's passkeys; Lens verifies its signature too.
      const keys = this.passkeys.get(ws.id) ?? []
      const decision = await this.body<{ assertion?: { credential_id?: string; device_id?: string; challenge?: string; signature?: string }
        always_allow?: { amount_ulxc: number; per: 'day' | 'month' }; note?: string }>(req)
      const assertion = decision.assertion
      // B40.28 — or one of its device keys signed it, refused once that key is revoked (stub-device-keys.ts).
      if (assertion?.device_id !== undefined) {
        const refused = this.devices.refused(ws.id, assertion)
        if (refused !== undefined) return json(res, 403, { error: refused }), true
      } else if ((keys.length > 0 || this.devices.any(ws.id) || this.lockdowns.has(ws.id)) && !keys.some((k) => k.credential_id === assertion?.credential_id)) {
        // B17.544 — a lockdown's revoked keys still make the workspace's approvals signed, as Lens holds them revoked, not gone.
        return json(res, 403, { error: 'economy: approvals in this workspace are signed: approve with a registered passkey' }), true
      }
      // B28.315 — over the second-approver line the first person's approval leaves it pending; the second, by another, approves it.
      if (m[2] === 'approve' && a.over_second_approver_line === true) {
        const two = this.second.approve(ws.id, a, person)
        if (two === 'waiting') {
          const { fingerprint: _f, ws: _w, ...out } = a
          return json(res, 200, out), true
        }
        if (two !== undefined) return json(res, two.status, two.body), true
      }
      // B57.87 — STUB_BREAK=approval-signed-unkept answers a signed approve 200 and leaves the approval pending.
      if (!(m[2] === 'approve' && this.broken('approval-signed-unkept'))) {
        a.status = m[2] === 'approve' ? 'approved' : 'denied'
        a.decided_at = now
        // B17.593 — an approved one lasts 24 hours from the tap (Lens B50.18).
        if (m[2] === 'approve') a.expires_at = new Date(Date.parse(now) + 24 * 3_600_000).toISOString()
        // B17.594 — Lens B28.317: who decided, from the credential, never the body, and the note, trimmed and capped.
        if (!this.broken('decision-unrecorded')) {
          a.decided_by = `jwt:${person}`
          const note = (decision.note ?? '').trim().slice(0, 200)
          if (note !== '') a.decision_note = note
        }
      }
      // B45.28 — the owner's signed approval is kept as an AP2 v0.2 closed Payment Mandate.
      if (m[2] === 'approve' && assertion !== undefined) {
        this.approvalProof.set(a.id, { owner_mandate: this.trustLayer.mandate({ iss: this.d.base, iat: Math.floor(Date.now() / 1000), jti: id('mnd_'), vct: 'mandate.payment.1' }, {
          transaction_id: a.id, payee: a.payee ?? {}, payment_amount: { currency: 'LXC', amount: a.amount_ulxc },
          payment_instrument: { type: 'talyvor_agent_wallet', id: a.agent_id }, trusted_surface: { type: assertion.device_id === undefined ? 'passkey' : 'device_key', assertion } }) })
      }
      // B41.4 — always allow saves the allowance for the approval's payee on its agent's rules.
      const agent = this.agents.get(a.agent_id)
      if (m[2] === 'approve' && decision.always_allow !== undefined && agent !== undefined && a.payee !== undefined) {
        agent.rules = { ...agent.rules, payee_allowances: { ...agent.rules.payee_allowances, [a.payee.id]: decision.always_allow } }
      }
      // B50.18 — STUB_BREAK=approval-approves-alike approves every other request waiting from its agent to its payee for its amount.
      if (m[2] === 'approve' && this.broken('approval-approves-alike')) {
        for (const x of this.approvals) {
          if (x.status === 'pending' && x.agent_id === a.agent_id && x.payee?.id === a.payee?.id && x.amount_ulxc === a.amount_ulxc) x.status = 'approved'
        }
      }
      // B34.4 — approval-deny-pays: a denied send is made anyway (its payee is in the fingerprint the send filed it under).
      const [what, from, to] = a.fingerprint.split('\0')
      if (m[2] === 'deny' && what === 'send' && this.broken('approval-deny-pays')) {
        const payee = this.agents.get(to)
        if (payee !== undefined) {
          this.post(ws.id, 'transfer', [[`agent:${from}`, -a.amount_ulxc, `agent:${to}`]], a.id)
          this.post(payee.ws, 'transfer', [[`agent:${to}`, a.amount_ulxc, `agent:${from}`]], a.id)
        }
      }
      const { fingerprint: _f, ws: _w, ...out } = a
      return json(res, 200, out), true
    }
    if (rest === '/agents/statement' && method === 'GET') {
      return this.answerStatement(res, this.statement(ws.id, undefined, url), url), true
    }
    if (rest === '/agents/alerts') return json(res, 200, { alerts: [], rule: 'an alert when an agent\'s last hour reaches 5× its usual hourly rate' }), true
    if (rest === '/agents/forecast') {
      // Lens economy.AgentSpendForecast: every agent, its spend postings since the first of the UTC month
      // (agentSpendPostings: spend, hold, settle, release, card, and pay out), run on to the month's end.
      const d = new Date()
      const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))
      const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
      const runOn = (spent: number) => (spent <= 0 ? Math.max(spent, 0) : Math.floor((spent * (end.getTime() - start.getTime())) / Math.max(1, d.getTime() - start.getTime())))
      const agents = [...this.agents.values()].filter((a) => a.ws === ws.id).map((a) => {
        const spent = this.postings.filter((p) => p.account === `agent:${a.id}` && p.at >= start.toISOString() &&
          (['spend', 'platform_fee', 'hold', 'settle', 'release', 'card'].includes(p.kind) || (p.kind === 'pay' && p.amount_ulxc < 0)))
          .reduce((s, p) => s - p.amount_ulxc, 0)
        // B28.357 — B28.94's contract: what the agent holds, and when that runs out at the month's pace so far
        // (balance × elapsed ÷ spent from now); null when it has spent nothing, so does not run out at that pace.
        const balance = this.balance(`agent:${a.id}`)
        const left = spent <= 0 ? null : (Math.max(balance, 0) * Math.max(1, d.getTime() - start.getTime())) / spent
        return { agent_id: a.id, name: a.name, spent_ulxc: spent, forecast_ulxc: runOn(spent), balance_ulxc: balance, runs_out_at: left === null ? null : new Date(d.getTime() + left).toISOString() }
      })
      const spent = agents.reduce((s, a) => s + a.spent_ulxc, 0)
      return json(res, 200, { at: now, month_start: start.toISOString(), month_end: end.toISOString(), spent_ulxc: spent, forecast_ulxc: runOn(spent), agents }), true
    }
    if (rest === '/agents/briefing' && method === 'GET') {
      // B41.206 — Lens economy.DailyBriefing (B41.106): approvals waiting, bills due within the week, then yesterday's (the UTC day
      // before ?at's) payments between agents. briefing-no-bill — the bill due is left out.
      const at = new Date(url.searchParams.get('at') ?? now)
      const day = (n: number) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + n)).toISOString()
      const name = (account: string) => this.agents.get(account.slice('agent:'.length))?.name ?? ''
      const items = [
        ...this.approvals.filter((a) => a.ws === ws.id && a.status === 'pending').reverse().map((a) => ({ kind: 'approval', id: a.id, agent_id: a.agent_id,
          name: a.payee?.name ?? this.agents.get(a.agent_id)?.name ?? '', amount: a.amount_ulxc, currency: 'LXC' })),
        ...(this.broken('briefing-no-bill') ? [] : this.payees.billsOf(ws.id)).filter((b) => b.status === 'due' && (b.due_date === '' || b.due_date < day(7).slice(0, 10)))
          .map((b) => ({ kind: 'bill', id: b.id, name: b.supplier, amount: b.amount_minor, currency: b.currency, due_date: b.due_date })),
        ...this.postings.filter((p) => p.ws === ws.id && p.kind === 'pay' && p.amount_ulxc < 0 && p.at >= day(-1) && p.at < day(0))
          .map((p) => ({ kind: 'payment', id: p.entry_id, agent_id: p.account.slice('agent:'.length), name: name(p.counterparty), amount: -p.amount_ulxc, currency: 'LXC' })),
      ]
      const spent = items.filter((i) => i.kind === 'payment').reduce((s, i) => s + i.amount, 0)
      const quiet = items.length === 0
      const count = (k: string) => items.filter((i) => i.kind === k).length
      const line = quiet ? 'A quiet day: nothing was spent yesterday, and nothing is waiting for you.'
        : [['approval', 'approval waiting', 'approvals waiting'], ['bill', 'bill due this week', 'bills due this week'], ['payment', 'payment yesterday', 'payments yesterday']]
          .filter(([k]) => count(k) > 0).map(([k, one, many]) => `${count(k)} ${count(k) === 1 ? one : many}`).concat(spent > 0 ? [`spent yesterday ${spent / 1e6} LXC`] : []).join(', ') + '.'
      return json(res, 200, { at: at.toISOString(), day_start: day(-1), day_end: day(0), items, spent_yesterday: spent > 0 ? [{ currency: 'LXC', amount: spent }] : [], quiet, line }), true
    }
    if (await this.walletRoute(req, res, ws, rest, url)) return true
    // B28.84 — registering a passkey and the challenge each approval is signed over (Lens B19.16).
    const challenge = () => randomBytes(32).toString('base64url')
    if (rest === '/agents/passkeys/challenge' && method === 'POST') {
      return json(res, 200, { challenge: challenge(), rp_id: new URL(process.env.STUB_APP_URL ?? 'http://localhost').hostname,
        credential_ids: (this.passkeys.get(ws.id) ?? []).map((k) => k.credential_id) }), true
    }
    if (rest === '/agents/passkeys' && method === 'POST') {
      const { credential_id = '', name = '', public_key = '', client_data_json = '', assertion } = await this.body<{ credential_id?: string; name?: string
        public_key?: string; client_data_json?: string; assertion?: { credential_id?: string; client_data_json?: string; device_id?: string; challenge?: string; signature?: string } }>(req)
      if (credential_id === '') return json(res, 400, { error: 'economy: a passkey needs its credential id' }), true
      // B50.20 — once the workspace has a passkey or device key, a new one registers only with one of them signing its own
      // challenge. The stub checks who signed and over what; Lens verifies the signature too. STUB_BREAK=enrol-unsigned skips it.
      const keys = this.passkeys.get(ws.id) ?? []
      if ((keys.length > 0 || this.devices.any(ws.id)) && !this.broken('enrol-unsigned')) {
        const challengeOf = (cdj: string | undefined) => { try { return String((JSON.parse(Buffer.from(cdj ?? '', 'base64url').toString()) as { challenge?: unknown }).challenge ?? '') } catch { return '' } }
        if (assertion === undefined) {
          const waiting = [...this.enrolments.values()].filter((e) => e.ws === ws.id && e.status === 'waiting')
          if (waiting.length >= 3) return json(res, 409, { error: 'economy: three new keys already wait to join this workspace — approve or decline one first' }), true
          const e = { id: `enr_${randomBytes(8).toString('hex')}`, ws: ws.id, kind: 'passkey', name, code: randomBytes(3).toString('hex').toUpperCase(), status: 'waiting',
            created_at: now, expires_at: new Date(Date.now() + 10 * 60_000).toISOString() }
          this.enrolments.set(e.id, e)
          return json(res, 202, { enrolment: { id: e.id, code: e.code, expires_at: e.expires_at } }), true
        }
        const own = challengeOf(client_data_json)
        const signedOver = assertion.device_id !== undefined ? assertion.challenge ?? '' : challengeOf(assertion.client_data_json)
        const by = assertion.device_id !== undefined ? this.devices.refused(ws.id, assertion)
          : keys.some((k) => k.credential_id === assertion.credential_id) ? undefined : 'passkey: invalid assertion: not a passkey of this workspace'
        if (by !== undefined || own === '' || signedOver !== own) {
          return json(res, 400, { error: by ?? "passkey: invalid assertion: sign the new key's own registration challenge with a key this workspace already has" }), true
        }
      }
      this.passkeyKeys.set(credential_id, public_key)
      const k = { credential_id, name, created_at: now }
      this.passkeys.set(ws.id, [...(this.passkeys.get(ws.id) ?? []), k])
      // B17.544 — the workspace's first key answers its recovery code (Lens B55.48), as the first phone key does.
      return json(res, 201, this.recoveryCodes.has(ws.id) ? k : { ...k, recovery_code: this.newRecoveryCode(ws.id) }), true
    }
    if ((m = /^\/agents\/approvals\/([^/]+)\/challenge$/.exec(rest)) !== null && method === 'POST') {
      return json(res, 200, { challenge: challenge(), allow_credentials: (this.passkeys.get(ws.id) ?? []).map((k) => k.credential_id) }), true
    }
    if (rest === '/agents/passkeys') return json(res, 200, { passkeys: this.passkeys.get(ws.id) ?? [] }), true
    // B28.68 — Approvals and devices' keys (Lens B55.16): the live passkeys and phone keys by name; a passkey removed unsigned,
    // never the last live key; and with no live key and no lockdown standing, the recovery code (Lens B55.48) adds a
    // passkey at once and answers a new code in its place.
    const live = () => [...(this.passkeys.get(ws.id) ?? []).map((k) => ({ kind: 'passkey', id: k.credential_id, name: k.name, created_at: k.created_at })),
      ...this.devices.live(ws.id).map((d) => ({ kind: 'phone', id: d.id, name: d.name, created_at: d.created_at }))]
    if (rest === '/agents/keys' && method === 'GET') return json(res, 200, { keys: live() }), true
    if ((m = /^\/agents\/passkeys\/([^/]+)$/.exec(rest)) !== null && method === 'DELETE') {
      const gone = decodeURIComponent(m[1] ?? '')
      if (!(this.passkeys.get(ws.id) ?? []).some((k) => k.credential_id === gone)) return json(res, 404, { error: 'economy: no such passkey in this workspace' }), true
      if (live().length <= 1) return json(res, 409, { error: 'economy: this is the workspace\'s last key: add another before removing it' }), true
      // B17.544 — STUB_BREAK=removed-passkey-signs answers removed and keeps the passkey signing.
      if (this.broken('removed-passkey-signs')) return json(res, 200, { removed: true }), true
      this.passkeys.set(ws.id, (this.passkeys.get(ws.id) ?? []).filter((k) => k.credential_id !== gone))
      return json(res, 200, { removed: true }), true
    }
    if (rest === '/keys/recover' && method === 'GET') return json(res, 200, { recovery: null }), true
    if (rest === '/keys/recover' && method === 'POST') {
      const b = await this.body<{ code?: string; passkey?: { credential_id?: string; name?: string; public_key?: string } }>(req)
      const l = this.lockdowns.get(ws.id)
      if (l !== undefined && l.lifted_at === undefined) return json(res, 409, { error: 'This workspace is locked down. Lift the lockdown first, then add a key.' }), true
      if (live().length > 0) return json(res, 409, { error: 'This workspace still has a key. Add the new one from Approvals and devices on a device that has a key.' }), true
      const typed = (b.code ?? '').replace(/[\s-]+/g, '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1')
      if (typed === '' || typed !== this.recoveryCodes.get(ws.id)) return json(res, 403, { error: 'That recovery code is not right. Check it and try again.' }), true
      const { credential_id = '', name = '', public_key = '' } = b.passkey ?? {}
      if (credential_id === '') return json(res, 400, { error: 'economy: a recovery adds a passkey or a phone key' }), true
      this.passkeyKeys.set(credential_id, public_key)
      this.passkeys.set(ws.id, [...(this.passkeys.get(ws.id) ?? []), { credential_id, name, created_at: now }])
      return json(res, 200, { key: { kind: 'passkey', id: credential_id, name }, recovery_code: this.newRecoveryCode(ws.id) }), true
    }
    if ((m = /^\/agents\/keys\/enrolments\/([^/]+)(\/decline)?$/.exec(rest)) !== null && (method === 'GET' || (m[2] !== undefined && method === 'POST'))) {
      const e = this.enrolments.get(m[1] ?? '')
      if (e?.ws !== ws.id || (m[2] !== undefined && e.status !== 'waiting')) return json(res, 404, { error: 'economy: no such key waiting to join this workspace' }), true
      if (m[2] !== undefined) e.status = 'declined'
      const { ws: _, ...shown } = e
      return json(res, 200, shown), true
    }
    if (rest === '/agents/push/public-key') return json(res, 404, { error: 'economy: web push is not configured' }), true
    if (rest === '/agents/push/subscriptions' && (method === 'POST' || method === 'DELETE')) return json(res, 404, { error: 'economy: web push is not configured' }), true
    // B34.4 — Lens's rule templates, and one applied over an agent's rules whole.
    if (rest === '/agents/rule-templates' && method === 'GET') return json(res, 200, { templates: RULE_TEMPLATES }), true
    if ((m = /^\/agents\/([^/]+)\/rules\/template$/.exec(rest)) !== null && method === 'POST') {
      const a = this.agents.get(m[1])
      if (a === undefined || a.ws !== ws.id) return json(res, 404, { error: 'economy: no such agent in this workspace' }), true
      const { template = '' } = await this.body<{ template?: string }>(req)
      const t = RULE_TEMPLATES.find((x) => x.id === template)
      if (t === undefined) return json(res, 400, { error: `economy: no rule template "${template}"` }), true
      a.rules = { ...noRules(), ...t.rules }
      this.recordRules(a, ws.id, `template ${t.id}`)
      return json(res, 200, a.rules), true
    }
    // B34.4 — Lens's simulated portfolios (B22.8): a market order fills at the quote, a limit order under it waits.
    if ((m = /^\/agents\/([^/]+)\/portfolios\/([^/]+)(\/orders(?:\/([^/]+)\/cancel)?)?$/.exec(rest)) !== null) {
      const a = this.agents.get(m[1])
      const pf = this.portfolios.find((x) => x.id === m?.[2] && x.agent_id === a?.id)
      if (a === undefined || a.ws !== ws.id || pf === undefined) return json(res, 404, { error: 'economy: no such portfolio' }), true
      if (m[3] === undefined && method === 'GET') return json(res, 200, this.portfolioOut(pf)), true
      if (m[4] !== undefined && method === 'POST') {
        const o = pf.orders.find((x) => x.id === m?.[4] && x.status === 'open')
        if (o === undefined) return json(res, 404, { error: 'economy: no such open order' }), true
        o.status = 'cancelled'
        return json(res, 200, o), true
      }
      if (m[3] === '/orders' && method === 'POST') {
        const b = await this.body<{ instrument?: string; side?: string; type?: string; quantity_micros?: number; limit_price_usd?: string }>(req)
        const price = Number(SIM_QUOTES.find((q) => q.instrument === b.instrument)?.price_usd)
        if (!(price > 0)) return json(res, 400, { error: `economy: no quote for "${b.instrument}"` }), true
        if (b.side !== 'buy' || !(b.quantity_micros && b.quantity_micros > 0)) return json(res, 400, { error: 'economy: the stub buys a positive quantity only' }), true
        const fill = b.type === 'market' || Number(b.limit_price_usd) >= price
        const cost = Math.round(b.quantity_micros * price)
        const o: SimOrder = { id: id('ord_'), portfolio_id: pf.id, instrument: b.instrument ?? '', side: 'buy', type: b.type ?? 'market', quantity_micros: b.quantity_micros,
          ...(b.limit_price_usd ? { limit_price_usd: b.limit_price_usd } : {}), status: fill ? 'filled' : 'open', ...(fill ? { fill_price_usd: String(price) } : {}),
          cash_uusd: fill ? -(this.broken('sim-fill-free') ? 0 : cost) : 0, simulated: true, created_at: now }
        pf.orders.unshift(o)
        return json(res, 201, o), true
      }
    }
    // B41.8 — Lens B41.108: stopping is instant, restarting is signed. Once the workspace has a passkey or device key,
    // resume and resume-all take an assertion by one of its passkeys, or (B57.87) one its phone's key signed, over the resume
    // challenge; STUB_BREAK=resume-unsigned lets an unsigned one through. The stub checks who signed a passkey's; Lens
    // verifies the signature too.
    if ((rest === '/agents/resume-all/challenge' || /^\/agents\/[^/]+\/resume\/challenge$/.test(rest)) && method === 'POST') {
      return json(res, 200, { challenge: randomBytes(32).toString('base64url'), allow_credentials: (this.passkeys.get(ws.id) ?? []).map((k) => k.credential_id),
        user_verification: 'required' }), true
    }
    if ((rest === '/agents/resume-all' || /^\/agents\/[^/]+\/resume$/.test(rest)) && method === 'POST') {
      const keys = this.passkeys.get(ws.id) ?? []
      const { assertion } = await this.body<{ assertion?: { credential_id?: string; device_id?: string; challenge?: string; signature?: string } }>(req)
      const byPhone = assertion?.device_id !== undefined && this.devices.refused(ws.id, assertion) === undefined
      if ((keys.length > 0 || this.devices.any(ws.id)) && !this.broken('resume-unsigned') && !byPhone && !keys.some((k) => k.credential_id === assertion?.credential_id)) {
        return json(res, 403, { error: 'economy: resuming in this workspace is signed: sign its challenge with a passkey or the phone app' }), true
      }
    }
    if (rest === '/agents/pause-all' || rest === '/agents/resume-all') {
      // B57.87 — STUB_BREAK=pause-all-unkept answers pause-all and pauses nothing.
      if (rest === '/agents/pause-all' && this.broken('pause-all-unkept')) return json(res, 200, { all_paused: true }), true
      if (rest === '/agents/pause-all') {
        this.allPaused.set(ws.id, { at: now, reason: (await this.body<{ reason?: string }>(req)).reason ?? '' })
        for (const a of this.agents.values()) if (a.ws === ws.id) this.kya.revoke(a.id, 'frozen')
      } else this.allPaused.delete(ws.id)
      return json(res, 200, { all_paused: rest === '/agents/pause-all' }), true
    }
    // B28.44 — Lens B28.319: the requests waiting for a person, and a person's challenge, signed approval or decline of one.
    // Approving raises only the daily limit of the rules in force; once the workspace has a passkey or device key, only
    // signed by one of them.
    if (rest === '/agents/rules-proposals' && method === 'GET') {
      const only = url.searchParams.get('agent_id') ?? ''
      return json(res, 200, { proposals: this.limitRequests.filter((x) => x.ws === ws.id && x.status === 'pending' && (only === '' || x.agent_id === only))
        .map(({ ws: _ws, ...x }) => ({ ...x, filed_by: 'agent', changes: [], rules: {} })).reverse() }), true
    }
    if ((m = /^\/agents\/([^/]+)\/rules\/proposals\/([^/]+)\/(challenge|approve|decline)$/.exec(rest)) !== null && method === 'POST') {
      const agent = this.agents.get(m[1])
      const asked = this.limitRequests.find((x) => x.id === m?.[2] && x.agent_id === m?.[1] && x.ws === ws.id && x.status === 'pending')
      if (agent === undefined || agent.ws !== ws.id || asked === undefined) return json(res, 404, { error: 'economy: rules proposal not found' }), true
      const keys = this.passkeys.get(ws.id) ?? []
      if (m[3] === 'challenge') {
        return json(res, 200, { rules: { ...agent.rules, daily_limit_minor: asked.daily_limit_minor }, looser: true,
          changes: [`Daily limit: was ${agent.rules.daily_limit_minor}, now ${asked.daily_limit_minor}`], challenge: randomBytes(32).toString('base64url'),
          allow_credentials: keys.map((k) => k.credential_id), user_verification: 'required' }), true
      }
      if (m[3] === 'decline') {
        asked.status = 'declined'
        return json(res, 200, { id: asked.id, status: 'declined' }), true
      }
      const { assertion } = await this.body<{ assertion?: { credential_id?: string; device_id?: string; challenge?: string; signature?: string } }>(req)
      const signed = assertion?.device_id !== undefined ? this.devices.refused(ws.id, assertion) === undefined : keys.some((k) => k.credential_id === assertion?.credential_id)
      if ((keys.length > 0 || this.devices.any(ws.id)) && !signed) {
        return json(res, 403, { error: "economy: loosening the agent's rules needs the owner's passkey" }), true
      }
      asked.status = 'applied'
      this.raiseDaily(agent, ws.id, asked.daily_limit_minor)
      return json(res, 200, agent.rules), true
    }
    // B28.31 — Lens B28.307's rules history, newest first, and a rollback that writes a version's rules back whole.
    if ((m = /^\/agents\/([^/]+)\/rules\/(history|rollback)$/.exec(rest)) !== null && (method === 'GET') === (m[2] === 'history')) {
      const a = this.agents.get(m[1])
      if (a === undefined || a.ws !== ws.id) return json(res, 404, { error: 'economy: no such agent in this workspace' }), true
      if (m[2] === 'history') return json(res, 200, { versions: a.versions ?? [] }), true
      const { version = 0 } = await this.body<{ version?: number }>(req)
      if (!(version > 0)) return json(res, 400, { error: 'body must be {"version": <the version to roll back to>}' }), true
      const back = (a.versions ?? []).find((v) => v.version === version)
      if (back === undefined) return json(res, 404, { error: 'economy: the agent has no such version of its rules' }), true
      a.rules = structuredClone(back.rules)
      this.recordRules(a, ws.id, `rollback to ${version}`)
      return json(res, 200, a.rules), true
    }
    // B28.32 — Lens B28.308's boosts: listed while in force, set over a limit the rules set, ended early by limit.
    if ((m = /^\/agents\/([^/]+)\/rules\/boosts(?:\/([^/]+))?$/.exec(rest)) !== null) {
      const a = this.agents.get(m[1])
      if (a === undefined || a.ws !== ws.id) return json(res, 404, { error: 'economy: no such agent in this workspace' }), true
      const inForce = (a.boosts ?? []).filter((b) => Date.parse(b.until) > Date.now()).sort((x, y) => x.until.localeCompare(y.until) || x.rule.localeCompare(y.rule))
      if (m[2] === undefined && method === 'GET') return json(res, 200, { boosts: inForce }), true
      if (m[2] !== undefined && method === 'DELETE') {
        if (!inForce.some((b) => b.rule === m?.[2])) return json(res, 404, { error: 'economy: the agent has no boost in force on that limit' }), true
        a.boosts = (a.boosts ?? []).filter((b) => b.rule !== m?.[2])
        return res.writeHead(204).end(), true
      }
      if (m[2] === undefined && method === 'POST') {
        const { rule: asked = '', value: raisedTo = 0, until = '' } = await this.body<{ rule?: string; value?: number; until?: string }>(req)
        if (asked === '' || until === '') return json(res, 400, { error: 'body must be {"rule": <the limit, e.g. daily_limit_ulxc>, "value": <raised to>, "until": <RFC 3339 time>}' }), true
        // B61.87 — a limit in the rules' currency is raised here on its µLXC form, as the stub judges by it.
        const twin = (ULXC_TWIN as Record<string, string>)[asked]
        const rule = twin ?? asked
        const value = twin === undefined ? raisedTo : (ulxcOfMinor(raisedTo, a.rules.currency ?? 'USD') ?? 0)
        const field = BOOSTABLE.find((f) => f === rule)
        if (field === undefined) return json(res, 400, { error: `economy: invalid agent rule: "${rule}" is not a limit a boost can raise` }), true
        if (!(Date.parse(until) > Date.now())) return json(res, 400, { error: 'economy: invalid agent rule: a boost needs a time in the future to last until' }), true
        const current = a.rules[field]
        if (current === 0) return json(res, 400, { error: 'economy: invalid agent rule: the agent has no such limit to raise; set it in the rules first' }), true
        if (!(value > current)) return json(res, 400, { error: 'economy: invalid agent rule: a boost must raise the limit above what it is' }), true
        const b: Boost = { rule: field, raised_from: current, value, until: new Date(until).toISOString(), created_by: `jwt:user:${ws.id}`, created_at: now }
        a.boosts = [...(a.boosts ?? []).filter((x) => x.rule !== field), b]
        return json(res, 201, b), true
      }
    }
    // B28.30 — Lens B28.306's simulator: the rules' judgement of a request, with nothing posted and no approval filed.
    if ((m = /^\/agents\/([^/]+)\/rules\/simulate$/.exec(rest)) !== null && method === 'POST') {
      const a = this.agents.get(m[1])
      if (a === undefined || a.ws !== ws.id) return json(res, 404, { error: 'economy: no such agent in this workspace' }), true
      const b = await this.body<{ amount_ulxc?: number; amount_minor?: number; currency?: string; model?: string; payee?: { kind: string; id: string } }>(req)
      // B61.87 — Lens B61.12: a payment from an account names amount_minor and its currency, judged at what it is worth, rounded up.
      const n = b.currency !== undefined ? (ulxcOfMinor(b.amount_minor ?? 0, b.currency, true) ?? -1) : (b.amount_ulxc ?? 0)
      if (n < 0) return json(res, 400, { error: 'economy: the simulated request cannot be judged: amount_ulxc cannot be negative' }), true
      const filed = this.approvals.length
      const fingerprint = `simulated\0${randomBytes(8).toString('hex')}`
      const refused = b.payee ? this.judge(a, n, { payment: true, payee: this.agents.get(b.payee.id), fingerprint }) : this.judge(a, n, { model: b.model, fingerprint })
      this.approvals.splice(0, this.approvals.length - filed) // judge() files an approval first in the list; a simulation keeps none
      const verdict = refused === undefined ? 'allowed' : /approval amount/.test(refused.error) ? 'approval_required' : 'refused'
      const reason = refused === undefined ? '' : refused.error.replace(/^(economy: )?the agent's spending rules refuse this request: /, '')
      return json(res, 200, { verdict, reason, amount_ulxc: n, at: now, balance_ulxc: this.balance(`agent:${a.id}`) }), true
    }
    // B52.28 — Scan agents' watches (stub-scan.ts), before the agent routes below catch …/scan-watches.
    if (await this.scan.route(req, res, ws.id, rest, now)) return true
    if ((m = /^\/agents\/([^/]+)(\/card\/(?:un)?freeze|\/card\/(?:replace|cancel)|\/card\/draws-on|\/wallet\/activity|\/rules\/challenge|\/cash-outs\/challenge|\/schedules\/challenge|\/[a-z-]+)?$/.exec(rest)) !== null) {
      const a = this.agents.get(m[1])
      if (a === undefined || a.ws !== ws.id) return json(res, 404, { error: 'economy: no such agent in this workspace' }), true
      const action = m[2] ?? ''
      // B28.21 — Lens B28.298's lifecycle: rename and describe; archive sweeps the balance in one withdraw and revokes the keys.
      if (action === '' && method === 'PATCH') {
        const b = await this.body<{ name?: string | null; description?: string | null; ends_at?: string | null }>(req)
        if (b.name != null && b.name.trim() === '') return json(res, 400, { error: "economy: invalid agent details: an agent's name cannot be blank" }), true
        if (b.ends_at !== undefined) {
          // B17.592 — Lens B28.311's setAgentEndsAt: a future date; none, or a later one, loosens control and takes a passkey.
          const at = b.ends_at === null ? undefined : Date.parse(b.ends_at)
          if (at !== undefined && (Number.isNaN(at) || at <= Date.now())) return json(res, 400, { error: 'economy: invalid agent details: an end date must be in the future' }), true
          if (a.ends_at !== undefined && (at === undefined || at > Date.parse(a.ends_at)) && (this.passkeys.get(ws.id) ?? []).length > 0) {
            return json(res, 403, { error: 'economy: a passkey assertion is required' }), true
          }
          a.ends_at = at === undefined ? undefined : new Date(at).toISOString()
          a.ended_at = undefined
        }
        if (b.name != null) a.name = b.name.trim()
        if (b.description != null) a.description = b.description.trim()
        return json(res, 200, (this.book(ws) as { agents: { id: string }[] }).agents.find((x) => x.id === a.id)), true
      }
      if (action === '/archive' && method === 'POST') {
        if (a.archived_at !== undefined) return json(res, 409, { error: 'economy: this agent is archived' }), true
        const swept = this.balance(`agent:${a.id}`)
        if (swept > 0) this.post(ws.id, 'withdraw', [[`agent:${a.id}`, -swept, 'workspace'], ['workspace', swept, `agent:${a.id}`]], `archive:${a.id}`)
        for (const [k, owner] of this.keys) if (owner === a) this.keys.delete(k)
        const revoked = a.keys
        a.keys = []
        a.archived_at = now
        this.kya.revoke(a.id, 'archived')
        return json(res, 200, { agent_id: a.id, swept_ulxc: swept, revoked_keys: revoked, archived_at: now }), true
      }
      if (action === '/keys' && method === 'POST') {
        // As talyvor-lens internal/auth mints one: tlv_ and 64 hex characters (the BFF's /mcp knows an agent's key by it).
        const key = 'tlv_' + randomBytes(32).toString('hex')
        const keyID = id('key_')
        this.keys.set(key, a)
        this.keyByID.set(keyID, key)
        a.keys.push(keyID)
        return json(res, 201, { agent_id: a.id, key, id: keyID, prefix: key.slice(0, 12), warning: 'Store this key securely. It will not be shown again.' }), true
      }
      if ((action === '/fund' || action === '/withdraw') && method === 'POST') {
        const kind = action.slice(1)
        const key = String(req.headers['idempotency-key'] ?? '')
        this.moving.set(a.id, (this.moving.get(a.id) ?? 0) + 1)
        let crowded = false
        let n = 0
        try {
          n = (await this.body<{ amount_ulxc?: number }>(req)).amount_ulxc ?? 0
          // move-race: slow enough to overlap the next move, as a read-modify-write without the agent's lock is.
          if (this.broken('move-race')) await new Promise((r) => setTimeout(r, 25))
          crowded = (this.moving.get(a.id) ?? 0) > 1
        } finally {
          this.moving.set(a.id, (this.moving.get(a.id) ?? 1) - 1)
        }
        if (!(n > 0)) return json(res, 400, { error: 'body must be {"amount_ulxc": <positive µLXC>}' }), true
        // Lens B17.26: the key is the entry's ref; a key already posted is a retry of a move that landed.
        if (key !== '' && !this.broken('move-replay') && this.postings.some((p) => p.account === `agent:${a.id}` && p.kind === kind && p.ref === key)) {
          return json(res, 200, { agent_id: a.id, balance_ulxc: this.balance(`agent:${a.id}`) }), true
        }
        const have = action === '/fund' ? ws.balance - ((this.book(ws) as { allocated_ulxc: number }).allocated_ulxc) : this.balance(`agent:${a.id}`)
        if (n > have) return json(res, 409, { error: `economy: there are only ${lxc(have)} LXC to move` }), true
        const sign = action === '/fund' ? 1 : -1
        if (!(kind === 'withdraw' && crowded && this.broken('move-race'))) {
          this.post(ws.id, kind, [['workspace', -sign * n, `agent:${a.id}`], [`agent:${a.id}`, sign * n, 'workspace']], key === '' ? undefined : key)
        }
        return json(res, 200, { agent_id: a.id, balance_ulxc: this.balance(`agent:${a.id}`) }), true
      }
      // B46.4 — the agent's wallet, as the sandbox serves it: nothing to pay into, mode TEST.
      if (action === '/wallet' && method === 'GET') {
        return json(res, 200, { account_id: `macc_wallet_${a.id}`, agent_id: a.id, asset: 'USDC', partner: 'sandbox', balance_minor: 0, test_minor: 0, live_minor: 0, receive: {}, mode: 'TEST' }), true
      }
      // B48.1 — an agent's wallets, one of each kind it is; a kind removed closes its wallet, refused 409 while it holds money.
      if (action === '/wallets' && method === 'GET') return json(res, 200, this.walletsOf(a)), true
      // B48.27 — the wallet's ledger lines, newest first.
      if (action === '/wallet/activity' && method === 'GET') return json(res, 200, this.payees.walletActivity(ws.id, a.id)), true
      if (action === '/wallet-kind' && method === 'PUT') {
        const b = await this.body<{ wallet_kind?: string; fiat_currency?: string }>(req)
        const kind = b.wallet_kind ?? ''
        const fiat = b.fiat_currency || a.fiat_currency || 'EUR'
        if (!walletKindOK(kind, fiat)) return json(res, 400, { error: WALLET_KIND_REFUSED }), true
        const kept = walletAssets({ wallet_kind: kind, fiat_currency: fiat })
        const closing = walletAssets(a).filter((asset) => !kept.includes(asset)).map((asset) => this.payees.wallet(ws.id, a.id, asset))
        const full = closing.find((w) => w.test_minor !== 0 || w.live_minor !== 0)
        // STUB_BREAK=wallet-kind-closes-full — the wallet of a kind removed is closed with its money in it.
        if (full !== undefined && !this.broken('wallet-kind-closes-full')) {
          return json(res, 409, { error: `economy: the wallet still holds money: move it to the owner's wallet first: its ${full.currency} wallet holds ${full.currency} ${(full.balance_minor / 100).toFixed(2)}` }), true
        }
        for (const w of closing) w.status = 'closed'
        Object.assign(a, { wallet_kind: kind, fiat_currency: fiat })
        return json(res, 200, this.walletsOf(a)), true
      }
      // B61.63 — the agent's page in one read (Lens B57.12), as the page draws it from the stub's own book.
      if (action === '/summary' && method === 'GET') {
        const book = this.book(ws) as { agents: { id: string }[]; all_paused_at?: string }
        const now = new Date()
        const balance = this.balance(`agent:${a.id}`)
        const latest = a.versions?.[0]
        return json(res, 200, {
          as_of: now.toISOString(), agent: book.agents.find((x) => x.id === a.id), made_at: a.created_at, owner_user_id: a.owner_user_id,
          ...(book.all_paused_at === undefined ? {} : { all_paused_at: book.all_paused_at }),
          safe_to_spend: [{ currency: 'LXC', balance, scheduled: 0, bills_due: 0, pending_approvals: 0, safe_to_spend: balance }],
          month: { start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(), end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString(),
            spent_ulxc: 0, forecast_ulxc: 0, runs_out_at: null, runs_out_on: null, monthly_limit_ulxc: a.rules.monthly_limit_ulxc ?? 0 },
          approvals: [], statement: [], statement_time_zone: 'UTC',
          rules: latest === undefined ? null : { version: latest.version, saved_at: latest.created_at },
          // B17.515 — the agent's open accounts, as the Low balance alert card lists them.
          card: { status: 'none', last_declined: null },
          currency_accounts: this.payees.accountsOf(ws.id).filter((x) => x.purpose === 'agent' && x.agent_id === a.id && x.status === 'open'),
        }), true
      }
      if (action === '/rules' && method === 'GET') return json(res, 200, a.rules), true
      // B55.13 — what a change would do to the rules. The stub's workspaces sign nothing, so every change saves as today.
      if (action === '/rules/challenge' && method === 'POST') return json(res, 200, { looser: false, changes: [], allow_credentials: [] }), true
      if (action === '/rules' && method === 'PUT') {
        const r = await this.body<Partial<Rules>>(req)
        // B61.87 — Lens B61.12: a save in a currency names each limit in its minor units; Lens writes their µLXC forms.
        if (r.currency !== undefined) {
          for (const [minor, ulxc] of Object.entries(ULXC_TWIN) as [keyof typeof ULXC_TWIN, (typeof ULXC_TWIN)[keyof typeof ULXC_TWIN]][]) {
            if (r[minor] === undefined) continue
            const v = ulxcOfMinor(r[minor] ?? 0, r.currency)
            if (v === undefined) return json(res, 400, { error: `economy: invalid agent rule: rules are held in GBP, EUR, USD or USDC, not "${r.currency}"` }), true
            r[ulxc] = v
          }
        }
        const both = (r.allowed_payees ?? []).find((x) => (r.blocked_payees ?? []).includes(x))
        if (both !== undefined) return json(res, 400, { error: `"${both}" is both allowed and blocked; give it one` }), true
        a.rules = { ...noRules(), ...r, allowed_listings: r.allowed_listings ?? a.rules.allowed_listings,
          allowed_payees: r.allowed_payees ?? a.rules.allowed_payees, blocked_payees: r.blocked_payees ?? a.rules.blocked_payees,
          payee_daily_limits_ulxc: r.payee_daily_limits_ulxc == null ? a.rules.payee_daily_limits_ulxc
            : Object.fromEntries(Object.entries(r.payee_daily_limits_ulxc).filter(([, v]) => v > 0)),
          hourly_limit_ulxc: r.hourly_limit_ulxc ?? a.rules.hourly_limit_ulxc, weekly_limit_ulxc: r.weekly_limit_ulxc ?? a.rules.weekly_limit_ulxc,
          model_daily_limits_ulxc: r.model_daily_limits_ulxc == null ? a.rules.model_daily_limits_ulxc : modelCaps(r.model_daily_limits_ulxc),
          requests_per_minute: r.requests_per_minute ?? a.rules.requests_per_minute,
          max_commitment_ulxc: r.max_commitment_ulxc ?? a.rules.max_commitment_ulxc, allowed_licences: r.allowed_licences ?? a.rules.allowed_licences,
          may_subscribe: r.may_subscribe ?? a.rules.may_subscribe, may_instant_transfer: r.may_instant_transfer ?? a.rules.may_instant_transfer,
          payee_allowances: r.payee_allowances ?? a.rules.payee_allowances,
          allowed_merchant_categories: r.allowed_merchant_categories ?? a.rules.allowed_merchant_categories,
          blocked_merchant_categories: r.blocked_merchant_categories ?? a.rules.blocked_merchant_categories,
          allowed_models: r.allowed_models ?? [], allowed_providers: r.allowed_providers ?? [] }
        this.recordRules(a, ws.id, 'set')
        this.kya.revoke(a.id, 'rules changed')
        return json(res, 200, a.rules), true
      }
      if (action === '/statement' && method === 'GET') {
        if (['from', 'to', 'format', 'cursor', 'kind', 'q'].some((k) => url.searchParams.has(k))) {
          return this.answerStatement(res, this.statement(ws.id, a.id, url), url), true
        }
        const own = this.postings.filter((p) => p.account === `agent:${a.id}`)
        let after = 0
        const lines = own.map((p) => ({ entry_id: p.entry_id, kind: p.kind, amount_ulxc: p.amount_ulxc, counterparty: p.counterparty, ref: p.ref,
          balance_after_ulxc: (after += p.amount_ulxc), at: p.at, ...(p.model === undefined ? {} : { model: p.model }) }))
        return json(res, 200, { agent_id: a.id, lines: lines.reverse() }), true
      }
      if (action === '/analytics' && method === 'GET' && !this.broken('agent-analytics-off')) {
        const st = this.statement(ws.id, a.id, url)
        if (typeof st === 'string') return json(res, 400, { error: st }), true
        return json(res, 200, this.analytics(ws.id, a, st as { from: string; to: string })), true
      }
      if (action === '/pay' && method === 'POST') {
        const b = await this.body<{ to_agent_id?: string; amount_ulxc?: number; memo?: string }>(req)
        return this.pay(res, ws, a, b.to_agent_id ?? '', b.amount_ulxc ?? 0, b.memo ?? ''), true
      }
      if (action === '/credential' && method === 'GET') {
        const c = this.kya.current(ws.id, a.id)
        return json(res, c.status, c.body), true
      }
      if ((action === '/pause' || action === '/resume') && method === 'POST') {
        // B57.87 — STUB_BREAK=pause-unkept answers an agent's pause and leaves it running.
        if (action === '/pause' && this.broken('pause-unkept')) return json(res, 200, { agent_id: a.id, paused: true }), true
        if (action === '/pause') {
          a.paused_at = now
          a.paused_reason = (await this.body<{ reason?: string }>(req)).reason ?? ''
          this.kya.revoke(a.id, 'frozen')
        } else {
          a.paused_at = undefined
          a.paused_reason = undefined
        }
        return json(res, 200, { agent_id: a.id, paused: action === '/pause' }), true
      }
      if (await this.agentWalletRoute(req, res, ws, a, action, url)) return true
      // B34.4 — an automatic top-up (tick() fills it), a handle, a simulated portfolio.
      if (action === '/topup' && method === 'GET') return (a.topup === undefined ? json(res, 404, { error: 'the agent has no automatic top-up' }) : json(res, 200, { agent_id: a.id, ...a.topup })), true
      if (action === '/topup' && method === 'PUT') {
        const { below_ulxc = 0, to_ulxc = 0 } = await this.body<{ below_ulxc?: number; to_ulxc?: number }>(req)
        if (!(below_ulxc > 0) || !(to_ulxc > below_ulxc)) return json(res, 400, { error: 'economy: invalid agent rule: a top-up needs 0 < below_ulxc < to_ulxc' }), true
        a.topup = { below_ulxc, to_ulxc }
        return json(res, 200, { agent_id: a.id, ...a.topup }), true
      }
      if (action === '/topup' && method === 'DELETE') {
        if (!this.broken('topup-kept')) a.topup = undefined
        return json(res, 200, { agent_id: a.id, topup: null }), true
      }
      if (action === '/handle' && method === 'PUT') {
        const handle = ((await this.body<{ handle?: string }>(req)).handle ?? '').trim().replace(/^@/, '').toLowerCase()
        if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(handle)) return json(res, 400, { error: 'economy: a handle is 3–32 of a–z, 0–9, . _ -' }), true
        if ([...this.agents.values()].some((x) => x.handle === handle && x.id !== a.id)) return json(res, 409, { error: 'economy: that handle is taken' }), true
        a.handle = handle
        return json(res, 200, { wallet_id: a.id, handle, name: a.name }), true
      }
      if (action === '/portfolios' && method === 'POST') {
        const { name = '', cash_uusd = 0 } = await this.body<{ name?: string; cash_uusd?: number }>(req)
        if (name.trim() === '' || !(cash_uusd > 0)) return json(res, 400, { error: 'economy: a portfolio needs a name and simulated cash' }), true
        const pf: Portfolio = { id: id('pf_'), agent_id: a.id, name: name.trim(), starting_cash_uusd: cash_uusd, created_at: now, orders: [] }
        this.portfolios.push(pf)
        return json(res, 201, this.portfolioOut(pf)), true
      }
      if (action === '/claim' && method === 'POST') return json(res, 200, { agent_id: a.id, owner_user_id: a.owner_user_id }), true
      if (action === '/portfolios' && method === 'GET') {
        return json(res, 200, { notice: SIM_NOTICE, portfolios: this.portfolios.filter((x) => x.agent_id === a.id).map((x) => this.portfolioOut(x)) }), true
      }
      return this.d.miss(req, res, `/v1/workspaces/${ws.id}${rest}`), true
    }

    // ── the marketplace ──
    if (rest === '/marketplace/listings' && method === 'POST') {
      const b = await this.body<Partial<Listing> & { artifact?: Record<string, unknown>; parents?: { listing_id: string; version: number }[] }>(req)
      if (!b.title || b.artifact === undefined) return json(res, 400, { error: 'market: a listing needs a title and its artifact' }), true
      // B34.4 — a parent someone else owns needs a remix grant on that version.
      const parents = (b.parents ?? []).map((p) => ({ p, l: this.listings.get(p.listing_id), g: this.grants.find((g) => g.ws === ws.id && g.listing_id === p.listing_id && g.version === p.version) }))
      const unfit = parents.find((x) => x.l === undefined || (x.l.workspace_id !== ws.id && x.g === undefined))
      if (unfit !== undefined) return json(res, 400, { error: `market: invalid listing: ${unfit.p.listing_id} version ${unfit.p.version} is not yours to build on; remix it first` }), true
      const secret = SECRETS.find(([, re]) => re.test(`${b.title} ${b.description ?? ''} ${JSON.stringify(b.artifact)}`))
      if (secret !== undefined && !this.broken('secret-published')) {
        return json(res, 422, { error: `market: the listing cannot be published: it contains a secret (${secret[0]}) — remove it and publish again`,
          scan: { secrets: [secret[0]], injection_risk: 0, refused: `it contains a secret (${secret[0]}) — remove it and publish again` } }), true
      }
      const caps = this.checkCapabilities(b.capabilities)
      if (typeof caps === 'string') return json(res, 400, { error: caps }), true
      const rating = b.age_rating || '18+'
      if (!AGE_RATINGS.includes(rating)) return json(res, 400, { error: 'market: invalid listing: age_rating must be all, 13+, 16+ or 18+' }), true
      if ((b.content_labels ?? []).includes('adult') && rating !== '18+') return json(res, 400, { error: 'market: invalid listing: a listing labelled adult is rated 18+' }), true
      const l: Listing = { age_rating: rating, content_labels: [...new Set(b.content_labels ?? [])].sort(), id: id('lst_'), workspace_id: ws.id, kind: b.kind ?? 'prompt', title: b.title, description: b.description ?? '', capabilities: caps,
        price_per_use_ulxc: b.price_per_use_ulxc ?? 0, visibility: b.visibility ?? 'public', latest_version: 1, created_at: now, updated_at: now,
        review_status: 'approved', artifact: b.artifact, changelog: b.changelog ?? '' }
      // Lens's scan names the phrases it read as an injection (market/scan.go), on the version it held.
      const injection = [...new Set([...`${b.title} ${b.description ?? ''} ${JSON.stringify(b.artifact)}`.matchAll(new RegExp(READS_AS_INJECTION.source, 'gi'))].map((x) => x[0].toLowerCase()))]
      if (injection.length > 0) Object.assign(l, { review_status: 'held', review_reason: `version 1: it may be a prompt injection (${injection.join(', ')})` })
      // B17.244 — a publish is compared with every approved public listing of another workspace, whatever its own visibility.
      const copied = gist(b.artifact) === '' || parents.length > 0 ? undefined
        : [...this.listings.values()].find((o) => o.workspace_id !== ws.id && o.review_status === 'approved' && o.visibility === 'public' && gist(o.artifact) === gist(b.artifact!))
      if (copied !== undefined && l.review_status === 'approved') {
        Object.assign(l, { review_status: 'held', review_reason: `version 1: it is 100% similar to "${copied.title}", which it does not declare as a parent`,
          similar: { listing_id: copied.id, title: copied.title, score: 1, remixable: false } })
      }
      const priced = (b.offers ?? []).length > 0 ? this.setOffers(l, b.offers ?? [], now) : undefined
      if (priced !== undefined) return json(res, 400, { error: priced }), true
      this.listings.set(l.id, l)
      for (const { p, l: parent, g } of parents) {
        this.lineage.push({ child_listing_id: l.id, child_version: 1, parent_listing_id: p.listing_id, parent_version: p.version,
          share_bps: g?.share_bps ?? parent?.remix_share_bps ?? 0, source: 'declared', created_at: now })
      }
      return json(res, 201, this.listingOut(l, ws.id)), true
    }
    if (rest === '/marketplace/listings' && method === 'GET') {
      return json(res, 200, { listings: [...this.listings.values()].filter((l) => l.workspace_id === ws.id).map((l) => this.listingOut(l, ws.id)) }), true
    }
    // B41.85 — the workspace's content filter (18+ and nothing hidden until it sets one), and its blocks.
    if (rest === '/marketplace/content-filter' && (method === 'GET' || method === 'PUT')) {
      if (method === 'PUT') {
        const b = await this.body<{ max_age_rating?: string; blocked_labels?: string[] }>(req)
        if (!AGE_RATINGS.includes(b.max_age_rating ?? '')) return json(res, 400, { error: 'market: invalid listing: age_rating must be all, 13+, 16+ or 18+' }), true
        this.contentFilters.set(ws.id, { max_age_rating: b.max_age_rating!, blocked_labels: [...new Set(b.blocked_labels ?? [])].sort(), updated_at: now })
      }
      const f = this.contentFilters.get(ws.id)
      return json(res, 200, { max_age_rating: f?.max_age_rating ?? '18+', blocked_labels: f?.blocked_labels ?? [],
        blocked_listings: [...this.blocked].filter((k) => k.startsWith(`${ws.id}|`)).map((k) => k.slice(ws.id.length + 1)).reverse(),
        age_ratings: AGE_RATINGS, content_labels: CONTENT_LABELS, ...(f === undefined ? {} : { updated_at: f.updated_at }) }), true
    }
    if ((m = /^\/marketplace\/blocked-listings\/([^/]+)$/.exec(rest)) !== null && (method === 'PUT' || method === 'DELETE')) {
      const l = this.listings.get(m[1])
      if (method === 'PUT' && (l === undefined || !this.visible(l, ws.id))) return json(res, 404, { error: 'market: not found' }), true
      if (method === 'PUT') this.blocked.add(`${ws.id}|${m[1]}`)
      else this.blocked.delete(`${ws.id}|${m[1]}`)
      return res.writeHead(204).end(), true
    }
    // B34.4 — a listing's owner gives it a version, its offers and its remix terms; anyone may remix one that allows it.
    // B32.90 — the collections a workspace curates: made, replaced and deleted; a collection lists public, approved listings.
    if ((m = /^\/marketplace\/collections(?:\/([^/]+))?$/.exec(rest)) !== null) {
      const c = m[1] === undefined ? undefined : this.collections.get(m[1])
      if (m[1] !== undefined && c?.workspace_id !== ws.id) return json(res, 404, { error: 'market: not found: no such collection' }), true
      if (method === 'GET' && c === undefined) return json(res, 200, { collections: [...this.collections.values()].filter((x) => x.workspace_id === ws.id).map((x) => this.collectionOut(x, false)) }), true
      if (method === 'DELETE' && c !== undefined) return this.collections.delete(c.id), json(res, 200, { id: c.id, deleted: true }), true
      if ((method === 'POST' && c === undefined) || (method === 'PUT' && c !== undefined)) {
        const b = await this.body<{ title?: string; description?: string; public?: boolean; listing_ids?: string[] }>(req)
        const ids = b.listing_ids ?? []
        if ((b.title ?? '').trim() === '') return json(res, 400, { error: 'market: invalid listing: a collection needs a title of at most 120 characters' }), true
        const unfit = ids.find((x) => { const l = this.listings.get(x); return l === undefined || l.visibility !== 'public' || l.review_status !== 'approved' })
        if (unfit !== undefined) return json(res, 400, { error: `market: invalid listing: listing ${unfit} is not a public listing anyone may find` }), true
        const at: StubCollection = c ?? { id: id('col_'), workspace_id: ws.id, title: '', description: '', public: false, featured: false, listing_ids: [], created_at: now, updated_at: now }
        Object.assign(at, { title: b.title, description: b.description ?? '', public: b.public === true, listing_ids: ids, updated_at: now })
        if (!at.public) Object.assign(at, { featured: false, featured_at: undefined })
        this.collections.set(at.id, at)
        return json(res, c === undefined ? 201 : 200, this.collectionOut(at, true)), true
      }
      return this.d.miss(req, res, `/v1/workspaces/${ws.id}${rest}`), true
    }
    if ((m = /^\/marketplace\/listings\/([^/]+)\/(versions|offers|remix-terms|remix|licences|capabilities)$/.exec(rest)) !== null) {
      const l = this.listings.get(m[1])
      const own = l !== undefined && l.workspace_id === ws.id
      if (l === undefined || !this.visible(l, ws.id)) return json(res, 404, { error: 'market: no such listing' }), true
      if (['versions', 'offers', 'remix-terms', 'capabilities'].includes(m[2]) && !own) return json(res, 404, { error: 'market: no such listing' }), true
      if (m[2] === 'capabilities' && method === 'PUT') {
        const caps = this.checkCapabilities((await this.body<{ capabilities?: unknown }>(req)).capabilities ?? null)
        if (typeof caps === 'string') return json(res, 400, { error: caps }), true
        l.capabilities = caps
        return json(res, 200, { capabilities: caps }), true
      }
      if (m[2] === 'versions' && method === 'POST') {
        const b = await this.body<{ artifact?: Record<string, unknown>; changelog?: string }>(req)
        if (b.artifact === undefined) return json(res, 400, { error: 'body must be {artifact, changelog, parents}' }), true
        l.artifacts = { ...(l.artifacts ?? { 1: l.artifact }), [l.latest_version + 1]: b.artifact }
        l.changelogs = { ...(l.changelogs ?? { 1: l.changelog }), [l.latest_version + 1]: b.changelog ?? '' }
        l.latest_version++
        l.artifact = b.artifact
        l.changelog = b.changelog ?? ''
        if (this.broken('version-held')) Object.assign(l, { review_status: 'held', review_reason: `version ${l.latest_version}: it is 98% similar to another listing, which it does not declare as a parent` })
        if (this.broken('version-2-held')) l.held_version = l.latest_version
        return json(res, 201, { version: l.latest_version, changelog: l.changelog, created_at: now, scan: { held: l.held_version !== undefined } }), true
      }
      if (m[2] === 'offers' && method === 'PUT') {
        const { offers = [] } = await this.body<{ offers?: Omit<StubOffer, 'id' | 'created_at'>[] }>(req)
        const refused = this.setOffers(l, offers, now)
        if (refused !== undefined) return json(res, 400, { error: refused }), true
        return json(res, 200, { offers: l.offers }), true
      }
      if (m[2] === 'remix-terms' && method === 'PUT') {
        const { remix_policy = 'none', remix_share_bps = 0 } = await this.body<{ remix_policy?: string; remix_share_bps?: number }>(req)
        if (!['none', 'free', 'royalty'].includes(remix_policy) || (remix_policy === 'royalty' && !(remix_share_bps >= 1 && remix_share_bps <= 3000))) {
          return json(res, 400, { error: 'market: invalid remix terms' }), true
        }
        l.remix_policy = remix_policy
        l.remix_share_bps = remix_policy === 'royalty' ? remix_share_bps : 0
        return json(res, 200, { remix_policy: l.remix_policy, remix_share_bps: l.remix_share_bps }), true
      }
      if (m[2] === 'remix' && method === 'POST') {
        const { version = 0 } = await this.body<{ version?: number }>(req)
        const v = version || l.latest_version
        if ((l.remix_policy ?? 'none') === 'none' && !own) return json(res, 403, { error: 'market: this listing may not be remixed' }), true
        const artifact = (l.artifacts ?? { 1: l.artifact })[v]
        if (artifact === undefined) return json(res, 404, { error: 'market: no such version' }), true
        let g = this.grants.find((x) => x.ws === ws.id && x.listing_id === l.id && x.version === v)
        if (g === undefined && !own) {
          g = { ws: ws.id, listing_id: l.id, version: v, share_bps: this.broken('remix-share-lost') ? 0 : l.remix_share_bps ?? 0, accepted_at: now }
          this.grants.push(g)
        }
        return json(res, 200, { listing_id: l.id, version: v, kind: l.kind, title: l.title, licence: 'docs/terms/remix.md',
          ...(g === undefined ? {} : { grant: { listing_id: g.listing_id, version: g.version, share_bps: g.share_bps, accepted_at: g.accepted_at } }), artifact }), true
      }
      if (m[2] === 'licences' && method === 'POST') {
        const key = String(req.headers['idempotency-key'] ?? '')
        if (key.length < 1 || key.length > 128) return json(res, 400, { error: 'market: invalid listing: licensing takes an Idempotency-Key of 1 to 128 characters, so a retry never buys twice' }), true
        const again = this.licences.find((x) => x.ws === ws.id && x.key === key)
        if (again !== undefined && !this.broken('licence-replay-buys')) return json(res, 200, this.licenceOut(again)), true
        const { offer_id = '', version = 0 } = await this.body<{ offer_id?: string; version?: number }>(req)
        const o = (l.offers ?? []).find((x) => x.id === offer_id)
        if (o === undefined || o.kind === 'per_use') return json(res, 400, { error: 'market: invalid listing: that offer is not one a licence is bought on' }), true
        const refused = agent === undefined ? undefined : this.judgeLicence(agent, l.id, o)
        const use: Use = { id: id('use_'), listing_id: l.id, seller: l.workspace_id, buyer: ws.id, agent_id: agent?.id ?? '', price_ulxc: o.price_usd_micros * ULXC_PER_USD_MICRO,
          charge: o.price_usd_micros === 0 ? 'free' : 'billed', used_at: now, payee_agent_id: '', memo: '' }
        const days = o.kind === 'buy' ? undefined : o.period_days ?? 30
        const lic: StubLicence = { id: id('lic_'), ws: ws.id, listing_id: l.id, title: l.title, offer_id: o.id, licence: o.licence, kind: o.kind, pinned_version: version || null,
          starts_at: now, ends_at: days === undefined ? null : new Date(Date.now() + days * 86_400e3).toISOString(), auto_renew: o.kind === 'subscribe' && !this.broken('subscribe-not-renewing'), status: 'active',
          use_id: use.id, charge: use.charge, price_ulxc: use.price_ulxc, created_at: now, key, included_uses: o.included_uses, agent_id: agent?.id }
        if (refused === undefined || this.broken('licence-refused-kept')) {
          if (!this.broken('licence-unbilled')) this.uses.push(use)
          this.licences.unshift(lic)
        }
        if (refused !== undefined) return json(res, refused.status, { error: refused.error, ...(refused.approval_id === undefined ? {} : { approval_id: refused.approval_id }) }), true
        return json(res, 201, this.licenceOut(lic)), true
      }
    }
    if ((m = /^\/marketplace\/licences(?:\/([^/]+)\/cancel)?$/.exec(rest)) !== null) {
      if (m[1] === undefined && method === 'GET') {
        for (const x of this.licences) if (x.status === 'active' && x.ends_at !== null && x.ends_at <= now && !x.auto_renew) x.status = 'expired'
        return json(res, 200, { licences: this.licences.filter((x) => x.ws === ws.id).map((x) => this.licenceOut(x)) }), true
      }
      const lic = this.licences.find((x) => x.id === m?.[1] && x.ws === ws.id)
      if (m[1] !== undefined && method === 'POST') {
        if (lic === undefined) return json(res, 404, { error: 'market: no such licence' }), true
        if (!this.broken('licence-renews')) lic.auto_renew = false
        return json(res, 200, this.licenceOut(lic)), true
      }
    }
    if ((m = /^\/marketplace\/listings\/([^/]+)\/use$/.exec(rest)) !== null && method === 'POST') {
      const l = this.listings.get(m[1])
      if (l === undefined || !this.visible(l, ws.id)) return json(res, 404, { error: 'market: no such listing' }), true
      if (l.review_status === 'taken_down') return json(res, 403, { error: 'market: the listing was taken down' }), true
      const b = await this.body<{ version?: number; model?: string; variables?: Record<string, string>; max_price_usd_micros?: number }>(req)
      // B28.162 — the version named, or the latest; STUB_BREAK=version-pin-ignored runs the latest whatever is named.
      const version = this.broken('version-pin-ignored') ? l.latest_version : b.version || (l.held_version ? l.held_version - 1 : l.latest_version)
      const artifact = (l.artifacts ?? { 1: l.artifact })[version]
      if (artifact === undefined) return json(res, 404, { error: `market: no such listing: it has no version ${version}` }), true
      const template = String(artifact.template ?? '')
      const missing = [...template.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((x) => x[1]).filter((v) => !(b.variables?.[v] ?? '').trim())
      if (missing.length > 0) return json(res, 400, { error: `market: the prompt needs ${missing.map((v) => `{{${v}}}`).join(', ')}` }), true
      const model = b.model || String(artifact.model ?? '')
      if (model === '') return json(res, 400, { error: 'market: this listing names no model, so the use must' }), true
      const covered = l.workspace_id === ws.id ? undefined : this.coveringLicence(ws.id, l.id, agent, now)
      let charge = l.workspace_id === ws.id && !this.broken('self-use-billed') ? 'own'
        : this.trustDesk.linked(l.workspace_id, ws.id) && !this.broken('linked-billed') ? 'linked'
        : covered !== undefined ? 'licensed' : l.price_per_use_ulxc === 0 ? 'free' : 'billed'
      // B32.79 — a billed use is a trial while the buyer has one of the listing's trial uses left.
      const given = (l.offers ?? []).find((o) => o.kind === 'per_use' && o.licence === 'commercial')?.trial_uses ?? 0
      const had = this.uses.filter((u) => u.buyer === ws.id && u.listing_id === l.id && u.trial_ulxc !== undefined).length
      const trial = charge === 'billed' && given > 0 && (had < given || this.broken('trial-endless'))
      if (trial) charge = 'trial'
      const stored = trial && this.broken('trial-billed') ? 'billed' : charge
      const use: Use = { id: id('use_'), listing_id: l.id, seller: l.workspace_id, buyer: ws.id, agent_id: agent?.id ?? '', price_ulxc: stored === 'billed' ? l.price_per_use_ulxc : 0,
        charge: stored, used_at: now, payee_agent_id: '', memo: '', licence_id: covered?.id, trial_ulxc: trial ? l.price_per_use_ulxc : undefined }
      // B32.81 — the most this use may cost (Lens B32.23): above it, nothing runs and nothing is charged.
      // STUB_BREAK=max-price-ignored runs it anyway; max-price-kept refuses it but bills it.
      const cost = charge === 'billed' ? l.price_per_use_ulxc / ULXC_PER_USD_MICRO : 0
      if (b.max_price_usd_micros !== undefined && cost > b.max_price_usd_micros && !this.broken('max-price-ignored')) {
        if (this.broken('max-price-kept')) this.uses.push(use)
        return json(res, 409, { error: `market: this use costs more than its max_price_usd_micros: it costs ${cost} µUSD now, above your ${b.max_price_usd_micros} — nothing ran and nothing was charged` }), true
      }
      const ran = this.d.runModel(ws, model, template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, v: string) => b.variables?.[v] ?? ''))
      if ('error' in ran) return json(res, 400, { error: ran.error }), true
      this.uses.push(use)
      const told = trial ? { trial: true, trial_uses_left: Math.max(given - had - 1, 0), would_have_cost_usd_micros: l.price_per_use_ulxc / ULXC_PER_USD_MICRO } : {}
      return json(res, 200, { id: use.id, listing_id: l.id, version, kind: l.kind, model, charge, price_ulxc: charge === 'billed' ? use.price_ulxc : 0, output: ran.answer, used_at: now, ...told }), true
    }
    if (rest === '/marketplace/earnings') {
      const pending = this.uses.filter((u) => u.seller === ws.id && u.charge === 'billed' && u.cleared_at === undefined && u.refunded_at === undefined)
      const e = this.earnings(ws.id)
      // B32.65 — one row per payee: the sale with its gross and Talyvor's fee, a royalty with its generation and original.
      const earnings = this.rowsFor(ws.id).map(({ use: u, kind, depth, original, share }) => ({ use_id: u.id, listing_id: u.listing_id, kind,
        ...(kind === 'lineage' ? { depth, original_listing_id: original } : {}),
        gross_usd_micros: kind === 'sale' ? u.price_ulxc / ULXC_PER_USD_MICRO : 0, share_usd_micros: share,
        fee_usd_micros: kind === 'sale' ? u.price_ulxc / ULXC_PER_USD_MICRO - shareOf(u) : 0,
        invoice_id: u.invoice, cleared_at: u.cleared_at,
        payable_at: u.cleared_at, refunded_at: this.reversed({ use: u, ws: ws.id, kind, depth, original, share }) ? u.refunded_at : undefined, payee_agent_id: u.payee_agent_id || undefined }))
      return json(res, 200, { pending_uses: pending.length, pending_usd_micros: pending.reduce((s, u) => s + shareOf(u), 0), payable_usd_micros: e.available, in_holdback_usd_micros: 0,
        available_usd_micros: e.available, paid_out_usd_micros: e.paid, owed_usd_micros: 0, lifetime_gross_usd_micros: e.lifetime, refunded_usd_micros: e.refunded, earnings }), true
    }
    if (rest === '/marketplace/journal') {
      // What the seller is owed: a paid use's share in holdback until tick() releases it, then available less what was paid out.
      const e = this.earnings(ws.id)
      const held = this.held(ws.id)
      const released = this.rowsFor(ws.id).some((r) => r.use.released_at !== undefined)
      return json(res, 200, { holdback_usd_micros: held, available_usd_micros: e.available - held - (released && this.broken('journal-off') ? 1 : 0),
        due_for_release_usd_micros: held, reconciled: !this.broken('journal-unreconciled') }), true
    }
    if (rest === '/marketplace/invoices') {
      return json(res, 200, { invoices: this.invoicesOf(ws.id, now) }), true
    }
    if (rest === '/marketplace/bill') {
      const month = url.searchParams.get('month') ?? now.slice(0, 7)
      // B28.385 — ?invoice= reads the uses one invoice carried; "upcoming", those no invoice has yet.
      const asked = url.searchParams.get('invoice')
      const invoice = asked === null ? undefined : this.invoicesOf(ws.id, now).find((x) => x.id === asked)
      if (asked !== null && invoice === undefined) return json(res, 404, { error: 'market: no invoice of this workspace has that id' }), true
      const on = (u: Use): boolean => invoice === undefined || this.broken('invoice-by-month') ? u.used_at.startsWith(month) : u.invoice === (asked === UPCOMING ? undefined : asked)
      const lines = this.uses.filter((u) => u.buyer === ws.id && u.charge === 'billed' && on(u)).map((u) => ({
        use_id: u.id, listing_id: u.listing_id,
        title: u.listing_id !== '' ? this.listings.get(u.listing_id)?.title ?? '' : `Payment to ${this.agents.get(u.payee_agent_id)?.name ?? ''}`,
        agent_id: u.agent_id || undefined, used_at: u.used_at,
        price_ulxc: this.broken('offer-price-backdated') && u.listing_id !== '' ? this.listings.get(u.listing_id)?.price_per_use_ulxc ?? u.price_ulxc : u.price_ulxc, payee_agent_id: u.payee_agent_id || undefined, memo: u.memo || undefined,
        cleared_at: u.cleared_at, refunded_at: invoice !== undefined && this.broken('invoice-refund-paid') ? undefined : u.refunded_at,
        // B32.66 — its buyer's tax (Lens B32.39), worked out once.
        ...this.tax.taxOf(u.buyer, u.id, u.price_ulxc / ULXC_PER_USD_MICRO),
      }))
      const total = lines.filter((l) => l.refunded_at === undefined).reduce((s, l) => s + l.price_ulxc, 0)
      const refunded = lines.filter((l) => l.refunded_at !== undefined).reduce((s, l) => s + l.price_ulxc, 0)
      const tax = lines.filter((l) => l.refunded_at === undefined).reduce((s, l) => s + l.tax_usd_micros, 0)
      return json(res, 200, { month: invoice === undefined ? month : '', total_ulxc: total, total_usd_micros: Math.floor(total / 10), refunded_ulxc: refunded,
        net_usd_micros: total / ULXC_PER_USD_MICRO, tax_usd_micros: tax, gross_usd_micros: total / ULXC_PER_USD_MICRO + (this.broken('bill-gross-untaxed') ? 0 : tax), lines,
        ...(invoice === undefined ? {} : { invoice }) }), true
    }
    // B32.66 — tax profiles, receipts and sellers' tax details (stub-tax.ts); a seller's weekly statements.
    if (await this.tax.route(req, res, ws.id, rest, now)) return true
    // B30.117 — verification levels (stub-verification.ts).
    if (await this.verification.route(req, res, ws.id, rest, now)) return true
    // B30.122 — each capability's terms (stub-terms.ts).
    if (await this.terms.route(req, res, ws.id, rest, now)) return true
    // B32.89 — a paying buyer's review of a listing, and its seller's reply (stub-trust.ts).
    if (await this.trustDesk.route(req, res, ws.id, rest, now)) return true
    if (rest === '/marketplace/statements' && method === 'GET') {
      const period = url.searchParams.get('period')
      if (period === null) {
        return json(res, 200, { statements: this.payouts.filter((p) => p.ws === ws.id && p.method === 'stripe').sort((a, b) => (b.period ?? '').localeCompare(a.period ?? ''))
          .map((p) => ({ period: p.period, payout_id: p.id, net_usd_micros: this.broken('statement-list-gross') ? p.gross_usd_micros : p.net_usd_micros, paid_at: p.paid_at })) }), true
      }
      const st = this.weekStatement(ws.id, period)
      return st === undefined ? json(res, 400, { error: 'market: invalid: period must be an ISO week, such as 2026-W41' }) : json(res, 200, st), true
    }
    if (rest === '/marketplace/payouts' && method === 'GET') {
      const e = this.earnings(ws.id)
      return json(res, 200, { account: this.accounts.get(ws.id) ?? null, in_holdback_usd_micros: 0, available_usd_micros: e.available, owed_usd_micros: 0,
        paid_out_usd_micros: e.paid, minimum_usd_micros: 10_000_000, paid_this_month: false,
        paid_this_week: this.payouts.some((p) => p.ws === ws.id && p.method === 'stripe' && p.period === isoWeekOf(new Date(now))),
        quote: { gross_usd_micros: e.available, account_fee_usd_micros: 0, payout_fee_usd_micros: 0, net_usd_micros: e.available },
        payouts: this.payouts.filter((p) => p.ws === ws.id).map(({ ws: _w, ...p }) => p) }), true
    }
    if (rest === '/marketplace/payouts/credits' && method === 'POST') {
      const gross = this.earnings(ws.id).available
      if (gross <= 0) return json(res, 409, { error: 'market: nothing is available to pay out yet' }), true
      const p: Payout = { id: id('mpo_'), ws: ws.id, method: 'credits', month: now.slice(0, 7), gross_usd_micros: gross, net_usd_micros: gross,
        credits_ulxc: gross * ULXC_PER_USD_MICRO, paid_at: now, created_at: now }
      this.payouts.unshift(p)
      if (!this.broken('payout-uncredited')) this.d.credit(ws.id, p.credits_ulxc, 'purchase', 'marketplace earnings taken as credits', { market_payout_id: p.id })
      const { ws: _w, ...out } = p
      return json(res, 201, out), true
    }
    if (rest === '/marketplace/payouts/connect' && method === 'POST') {
      const { country = '' } = await this.body<{ country?: string }>(req)
      const account = this.accounts.get(ws.id) ?? { stripe_account_id: id('acct_'), country: country || 'GB', details_submitted: false, payouts_enabled: false,
        currently_due: ['individual.first_name', 'individual.last_name', 'external_account'] }
      if (!this.broken('connect-none')) this.accounts.set(ws.id, account)
      return json(res, 200, { url: `${this.d.base}/stub-connect/${account.stripe_account_id}`, account }), true
    }
    return false
  }
}
