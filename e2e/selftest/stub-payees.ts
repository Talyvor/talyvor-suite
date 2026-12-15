// B30.126 SELF-TEST — the stand-in Lens's saved outside payees (Lens B30.16), as outside-payees reads and writes them:
// POST and GET /v1/money/payees, POST …/{id}/challenge and …/{id}/confirm. The Test partner answers by the name
// (TESTNOMATCH no match, TESTCLOSE a close match whose holder is the name without the word), TESTSANCTION is refused 403
// and not saved, and a close or no match is confirmed only by an assertion from one of the workspace's passkeys, signed
// over the payee's challenge (checked here as Lens's passkey.VerifyAssertion does).
// B30.109 — and the compliance desk the same scenario's money reaches: POST and GET /v1/money/accounts (Lens B30.13; a live
// account is refused naming currency_accounts' class RED), POST and GET /v1/money/payments (Lens B30.17; a payee held for
// review is refused on its case, live money is refused for want of any), and the compliance cases screening opens (Lens B30.6):
// a TESTSANCTION name is refused naming a blocked case, a TESTPENDING name is saved held on its own. Its defects:
//   payee-confirm-unsigned — a payee is confirmed with no assertion
//   compliance-live-paid   — a live payment on an uncleared capability is paid, and the account's live balance moves
// B30.130 — and an agent's account under the company's (Lens B30.13), its details and payment reference (GET
// /v1/money/accounts/{id}/details, Lens B30.14), the invoices it issues (POST and GET /v1/money/invoices, Lens B30.20), the pay
// page anyone with the link reads (GET /v1/pay/{token}) and another agent paying it from its account in the currency (POST
// /v1/pay/{token}/agent), which moves test money from the payer's account into the issuer's. Its defect:
//   invoice-paid-unmoved   — an agent holding what is due pays, and the invoice is marked paid but no account moves
// B56.28 — and Talyvor's fee for accepting it (Lens B56.21): the agent's payment charges the issuer's account
// merchant_a2a_fee_bps of it once, as an acceptance_fee posting and as the payment's fee_minor; a retry answers the payment
// made and moves nothing again; GET /v1/money/accounts/{id}/statement reads the account's postings. Its defects:
//   acceptance-fee-uncharged — a Lens without B56.21: no fee is charged and the payment carries no fee_minor
// B30.133 — and money in through the money layer sandbox's webhook (POST /v1/money/webhooks/sandbox, Lens B46.3 and B30.15),
// signed in Talyvor-Sandbox-Signature with STUB_MONEY_WEBHOOK_SECRET: to the company account at the partner it names
// (partner_account_ref), into the agent account under it whose payment reference the payer quoted. 401 unsigned, 409 an id
// already taken, 422 no account at that ref. Its defect:
//   payment-in-unrouted    — the quoted payment reference is ignored and the money lands in the company's account
//   acceptance-fee-twice     — a retry pays nothing again but charges the fee again
// B30.134 — and the payer's rules (Lens B30.131): an agent's invoice payment is judged as a payment out (judgeAgentPayment), and
// one its rules refuse answers 403 naming the rule, moving nothing. Its defects:
//   invoice-rules-ignored  — the payer's rules are not asked: an invoice over its monthly limit is paid
//   invoice-refused-moved  — the refused payment still takes what is due from the payer's account
// B30.97 adds the pay page's card (POST /v1/pay/{token}/card: a checkout URL, served here as /stub-invoice-checkout/{token} with
// Stripe's field ids; the 4242 card posts what is due into the issuer's account and sends the browser back to the pay link with
// ?paid=card), and POST /v1/money/invoices/{id}/send and …/void. Its defect:
//   invoice-card-unposted  — a card payment marks the invoice paid and credits the issuer's account nothing
// B41.1 — and the bills inbox (POST and GET /v1/money/bills, Lens B41.101): a PDF's text lines read for the supplier (its first
// line), invoice number, amount due, due date and bank details, matched to a saved payee by its account number, else by its
// name (bank_details_differ when the invoice prints other details), or marked new_payee; the same document, or the same
// supplier's same invoice number, is one bill. Its defects:
//   bill-duplicated        — the same invoice uploaded again is stored as a second bill
// B30.119 — and transaction monitoring (Lens B30.7) on each payment out it completes: the third payment of whole hundreds out of
// a workspace within an hour opens its open monitoring case, or extends it, with a round_amounts alert naming the payments
// (GET /v1/admin/compliance/alerts). It never moves money. Its defects:
//   monitoring-unwatched   — no payment is judged: round amounts open no case
//   monitoring-hit-moves   — a hit takes the payment's amount from the account again
//   bill-details-unflagged — B40.22: an invoice printing other bank details than its supplier's saved payee reads matched
// B30.128 — and an outside business's pulls on its mandate's key (Lens B30.19, B30.129): each within both maxima moves the
// agent's account into the mandate's hold and pays it out to the saved payee; over one is 403, revoked 409. Its defect:
//   mandate-month-ignored  — the monthly maximum is not asked: a pull over it is posted
// B17.559 — and an agent's own key asking for a mandate (Lens B55.24): requested, pulling nothing until the owner approves it,
// and then the Talyvor company it names pulls on its own key, the agent's account into the company's. Its defect:
//   mandate-ask-active     — the agent's ask is active at once, with no owner's approval
// B30.96 — and the Pay screen's other desks: a payment names the account it pays from (account_id); mandates (POST and GET
// /v1/money/mandates, POST …/{id}/revoke, Lens B30.19: an outside business's grant answers its pull_key once); and bulk
// payouts (POST /v1/money/payouts as text/csv or JSON rows, GET …, GET …/{id}, POST …/{id}/approve, Lens B30.21): every row
// validated on upload — the payee saved and confirmed, the amount positive in a money currency, the company's account in
// the currency holding enough after the valid rows before it — and paid, once, on one approval.
// B46.12 — and the Test partner's refusal: a payment whose minor units end in 13 is refused and lists failed, its hold back in
// the account (Lens's payment_out_failed). Its defect:
//   refused-payment-held   — the refused payment's money stays out of the account
// B46.20 — and an agent's single-use cards (POST and GET /v1/money/cards, GET …/{id}, POST …/{id}/approve, Lens B46.10): a batch of
// up to ten, one per merchant, each capped, waits for the owner's one approval, which holds the caps' total out of the agent's
// account once (card_hold) and issues every card, active for 24 hours. Approved again it is answered as it stands. Its defect:
//   card-hold-twice        — approving an issued batch again holds its total again
// B17.508 — and each card pays once (Lens B28.323): the issuer's second charge on a used card is declined. Its defect:
//   card-pays-twice        — a used card's second charge is approved and writes a second card_charge
//   card-life-25h          — B17.512: the cards are issued closing in 25 hours, not 24
// B28.48 — and a charge in a merchant category the card's agent's rules block, or outside the ones they allow, is declined and
// moves nothing (Lens B61.43). Its defect:
//   merchant-category-ignored — a charge in a blocked category is approved and writes a card_charge
// B17.510 — and a card payment disputed (Lens B28.333, B59.24): POST /v1/money/card-disputes {payment_id, reason} keeps the
// payment's one dispute, with the issuer; POST …/{id}/sandbox-outcome {won} decides it, a won one crediting the card's agent
// account the payment once (card_dispute_won), the same outcome again moving nothing; GET …/card-disputes lists them. Its defects:
//   dispute-won-uncredited — a won dispute credits nothing back
//   dispute-won-twice      — the same won outcome again credits the payment again
// B17.506 — and each card money entry is a line on the agent account's statement, as Lens posts it: the approval's card_hold of
// the caps' total, a charge's card_charge of the cap it leaves unspent and a won dispute's card_dispute_won of the payment, the
// charge and the dispute named by the issuer's payment id (partner_ref), which the app disputes a statement line by (B28.60).
// B17.512 — the card desk keeps its own clock, STUB_CLOCK_AHEAD_MS ahead of the runner's (Lens's database clock is not the
// testers' Mac's), and says it in each card answer's Date header, as Lens's server does.

// B41.11 — and a new payee's cooling-off (Lens B41.111): a payee reads cooling_off_until 24 hours after it is saved, and until
// then a payment of more than 1,000 to it is refused 409; POST …/{id}/called/challenge and …/{id}/called end it, only on an
// assertion by one of the workspace's passkeys over that challenge. Its defect:
//   cooling-off-skipped    — a payment of more than 1,000 to a payee saved moments ago is paid
// B41.12 — and a change of a payee's bank details (Lens B41.112): POST …/{id}/details/challenge issues a challenge for exactly
// the new details and …/{id}/details changes them only on an assertion by one of the workspace's passkeys over it; the payee
// then reads held_until 24 hours on and a notice, and until then every payment to it is refused 409. Its defect:
//   details-hold-skipped   — a payment to a payee whose bank details changed moments ago is paid
// B54.35 — and a person's payment is signed (Lens B54.33): once the workspace has a passkey, the owner's POST /v1/money/payments
// pays only with an assertion by one of them over POST /v1/money/payments/challenge's challenge for exactly that payment;
// unsigned or signed for another it is refused 403 and nothing moves. Its defect:
//   payment-unsigned-paid  — the owner's payment with no signature is paid in a workspace with a passkey
//   payment-account-unmoved — B57.87: a payment is listed and the account it was paid from holds what it held
// B28.62 — and budgets with their limit-approach alerts (Lens B53.4, B28.335): PUT and GET /v1/money/budgets, spent from the
// payments out of the month (or the week from Monday, UTC) in the budget's currency and wallet; GET /v1/money/budgets/alerts
// raises each 50, 80 and 100% reached, once a period, and lists them newest first. Its defect:
//   limit-alert-twice      — an alert already raised in its period is raised again on every read
// B28.66 — and where alerts go (Lens B28.338): POST, GET and DELETE /v1/money/alerts/channels keep push, webhook (https; its
// whsec_ secret answered once) and slack channels and refuse email; GET /v1/money/alerts/deliveries queues one delivery per
// channel for each limit alert raised since the channel was added, and lists them newest first. The stub sends nothing, so
// every delivery reads queued. Its defect:
//   alert-delivery-once    — an alert is queued for the first channel only
// B17.515 — and a low-balance alert on an agent's balance (Lens B28.334, B28.61): PUT, GET and DELETE /v1/money/low-balance keep
// an owner's threshold for an agent's balance in a currency, read with what the agent's open accounts in it hold now; GET
// /v1/money/low-balance/alerts checks first and raises one alert for each UTC hour an agent is found below, however often it
// is read, newest first. Its defects:
//   low-balance-unwatched  — nothing is checked: a balance below its threshold raises no alert
//   low-balance-every-read — an agent already alerted this hour is alerted again on every read
// B41.39 — and a budget by category: PUT /v1/money/spending/merchants puts a merchant (here a payee's name) in a category, and a
// budget with a category spends only its category's payments; a payment with no correction is uncategorised. Its defect:
//   budget-category-ignored — a budget with a category spends every payment in its currency
// B53.14 — and a week of card spending with the Coach (Lens B53.3–B53.6, B53.18): POST /v1/synthetic/workspaces/{ws}/money/cards/{id}/charge
// charges a card at a merchant as the issuer does, with that merchant's MCC and country, approved only at the card's merchant, up to
// its cap and once, the rest of the cap back in the agent's account; GET /v1/money/spending lists it in the MCC's category and a
// budget spends it; GET /v1/money/spending/unusual finds a new merchant, a new country and a duplicate (same merchant and amount
// within 10 minutes); GET /v1/money/coach words each finding, each budget at 50% or more and the week, by template; POST
// /v1/money/coach/ask answers a loan, product or gambling question with the free-help pointers only. Its defect:
//   coach-validator-bypassed — the Coach's duplicate sentence says a figure that is not its fact's, and stands as the model's
// B53.8 — and payments out on those reads: GET /v1/money/spending lists them beside the card charges, each in its corrected category
// (else transfers, as Lens reads a payment to a payee), with each wallet's totals by category. Its defect:
//   spending-correction-ignored — a merchant's correction moves its budget but never the payment's category on /v1/money/spending
// B53.16 — and the month plan (Lens B53.15): PUT /v1/money/plan/income sets the payday; GET /v1/money/plan runs from today (UTC) to
// the day before it, with money now (the open accounts' test money), the bills due before then, the budgets left, the last seven
// days' pace and safe to spend per day, and Lens's uncovered and pace-short findings with the Coach's sentence; GET /v1/money/notices
// lists each finding once as a "plan" notice, as Lens's minute sweep raises it, and PUT /v1/money/notices/settings keeps the settings.
// Its defect:
//   plan-pace-ignored — the plan reads the money now against the payments due but never the pace, so a spree raises no finding
// B48.27 — and screening and the Travel Rule on an agent's USDC payments to addresses (Lens B48.7, with B48.31's test contract): a
// payee saved at an address (network base) reads check address and is confirmed with a passkey; test money goes into an agent's
// wallet; the agent's own key pays from its wallet in USDC (POST /v1/money/payments); the address the Test screening provider flags
// is refused 403, the one its Travel Rule provider names carries travel_rule sent, and more than 1,000 USDC in all to any other
// address answers 409 until POST …/{id}/address-proof carries the address's personal_sign of Lens's proof message. Each payment
// holds its amount on the wallet's ledger (payment_out_hold), read on GET /v1/workspaces/{ws}/agents/{id}/wallet/activity. Its defects:
//   address-unscreened     — a payment to the flagged address is paid
//   self-hosted-unproved   — more than 1,000 USDC to a self-hosted address is paid without the owner's proof
// B61.67 — and the owner moving money between the company's account and an agent's (POST /v1/money/accounts/{id}/funding,
// Lens B61.66), which is how instant-transfer-send funds its sender.
// B30.127 — and an agent's payment out from its own account (account_id) judged by its rules at its LXC value (judgeAgentPayment,
// stub-bank.ts): above its approval amount it files an approval and is refused 403 until the owner approves it, then the same
// request pays. The Test partner returns a payment whose minor units end in 14: completed when made, it reads returned, its money
// back in the account, once read again (GET /v1/money/payments/{id}). Its defect:
//   payment-above-moved    — a payment refused for its approval takes its amount from the account anyway
// B30.135 — and an international payment (Lens B30.22): POST /v1/money/payments/quote prices paying a payee whose account is in
// another currency (an IBAN's is EUR) — the Test partner's cost, Talyvor's fee for the sending currency (INTL_FEE_MINOR), the
// total that leaves the account, the rate and what arrives — and POST /v1/money/payments pays it only with its quote_id (400
// without one; 409 for a quote of another payment), the total leaving the account. Its defect:
//   intl-fee-off-ledger    — the payment takes only its amount from the account, not the partner's cost and the fee
// B30.148 — and a completed payment's entry (Lens B30.147): the payment carries its entry_id, and GET /v1/money/payments/{id}/entry
// reads every posting with its account's purpose — the hold out, the partner in, Talyvor's fee to revenue and, for an international
// one, what arrives through the route's conversion and payments accounts in the payee's currency — and the sums per currency; 409
// while the payment is not posted. Its defect:
//   intl-fee-unposted      — the entry takes the amount and the partner's cost out of the hold but leaves the fee there, nothing to revenue
// B30.138 — and agents' monthly allowances (Lens B30.27): PUT /v1/money/allowances sets one per agent and currency, GET lists them
// (?agent_id=), GET …/{id}/runs reads each month's run and DELETE …/{id} stops it. tickAllowances, from the Bank's tick as Lens's
// minute tick runs them, pays each due on its day once a month: with sweep_back, what the agent's account holds goes back to the
// company's first (allowance_sweep), then the company's account pays the agent's the amount (allowance). Its defects:
//   allowance-twice        — a month that already ran is paid again when the allowance is stopped and set again
//   allowance-unfunded     — the agent's account is paid the allowance and the company's is never debited
// B30.137 — and credits bought from the company's account in a currency (Lens B30.25): POST /v1/money/credits {amount_minor,
// currency, funding, idempotency_key} takes the amount from the company's open account in the currency as one credit_purchase
// line and credits the workspace at list ($0.10 a credit, pounds and euros at the stub's rate for dollars) on one purchase row
// naming the entry (creditLXC, stub-bank.ts); the same key answers the purchase made and moves nothing again; more than the
// account holds is refused 409 and moves nothing. Its defects:
//   credits-undebited      — the credits are bought and the company's account is never debited
//   credits-replay-twice   — the same key answers the purchase made, and buys the credits and takes the money again

import type { IncomingMessage, ServerResponse } from 'node:http'
import { createHash, createHmac, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } from 'node:crypto'
import { FLAGGED_ADDRESS, VASP_ADDRESS, proofMessage, signerOf } from '../src/screeningTravelRule.ts'

interface Payee { id: string; workspace_id: string; name: string; country: string; check: string; suggested_name?: string; checked_by: string
  needs_confirmation: boolean; confirmed_by?: string; created_at: string; cooling_off_until?: string; [k: string]: unknown }
interface Assertion { credential_id?: string; client_data_json?: string; authenticator_data?: string; signature?: string }
/** A compliance case as Lens's operator reads it (screening.Case). */
interface Case { id: string; workspace_id: string; kind: string; subject_kind: string; subject_id: string; name: string; outcome: string; status: string
  matches: unknown[]; provider: string; capability: string; opened_at: string }
/** B30.119 — an alert transaction monitoring raised (monitoring.Alert). */
interface MonitoringAlert { id: string; case_id: string; workspace_id: string; rule: string; entry_id: string; currency: string; funding: string
  summary: string; entries: string[]; raised_by: string; raised_at: string }
/** B30.138 — an agent's monthly allowance (economy.MoneyAllowance) and one month of it (economy.MoneyAllowanceRun). */
interface StubAllowanceRun { allowance_id: string; period: string; swept_minor: number; funded_minor: number; sweep_entry_id?: string; fund_entry_id?: string
  status: 'funded' | 'refused'; detail?: string; created_at: string }
interface StubAllowance { id: string; workspace_id: string; agent_id: string; currency: string; amount_minor: number; day_of_month: number; sweep_back: boolean
  funding: string; next_run_at: string; stopped_at?: string; created_at: string }
/** B30.138 — the first midnight UTC on `day` of the month that is not before today (Lens's nextAllowanceDay). */
const nextAllowanceDay = (now: number, day: number): Date => {
  const n = new Date(now)
  const t = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), day))
  if (n.getUTCDate() > day) t.setUTCMonth(t.getUTCMonth() + 1)
  return t
}
/** B30.138 — the same moment a calendar month on (an allowance's day is never past the 28th). */
const monthOn = (d: Date): Date => {
  const n = new Date(d)
  n.setUTCMonth(n.getUTCMonth() + 1)
  return n
}
/** A currency account (economy.CurrencyAccount). */
interface Account { id: string; workspace_id: string; agent_id?: string; parent_account_id?: string; currency: string; purpose: string; status: string
  name: string; balance_minor: number; test_minor: number; live_minor: number; created_at: string; partner_account_ref?: string }
/** One line of an invoice and its VAT (economy.InvoiceLine). */
interface Line { description: string; quantity: number; unit_amount_minor: number; vat_rate_bps: number; net_minor: number; vat_minor: number }
/** An invoice as its issuer reads it (economy.Invoice). */
interface StubInvoice { id: string; workspace_id: string; agent_id: string; account_id: string; issuer: string; number: string; reference: string; pay_token: string
  pay_url: string; currency: string; customer_name: string; customer_email?: string; lines: Line[]; subtotal_minor: number; vat_minor: number; total_minor: number
  paid_minor: number; due_minor: number; due_date: string; remind_days_before: number; status: string; sent_at?: string; paid_at?: string; created_at: string
  payments: { entry_id: string; method: string; amount_minor: number; fee_minor?: number; paid_at: string }[] }
/** A mandate (economy.Mandate). */
interface StubMandate { id: string; workspace_id: string; agent_id: string; account_id: string; currency: string; payee_workspace_id?: string; payee_business_id?: string
  payee_name: string; payee_id?: string; hold_account_id?: string; max_per_pull_minor: number; max_per_month_minor: number; pulled_this_month_minor: number
  expires_at: string; status: string; revoked_at?: string; created_at: string }
/** One row of a payout batch and the batch (economy.PayoutRow, economy.PayoutBatch). */
interface StubRow { line: number; payee_id: string; payee_name?: string; amount_minor: number; fee_minor: number; currency: string; reference: string; status: string
  payment_id?: string; detail?: string }
interface StubBatch { id: string; workspace_id: string; funding: string; idempotency_key: string; status: string; rows: StubRow[]; rows_total: number; rows_valid: number
  rows_invalid: number; totals_minor: Record<string, number>; fees_minor: Record<string, number>; approved_by?: string; approved_at?: string; created_at: string; updated_at: string }
/** A payment out (economy.OutsidePayment). */
interface Payment { id: string; workspace_id: string; account_id: string; payee_id: string; payee_name: string; amount_minor: number; currency: string
  funding: string; reference: string; idempotency_key: string; status: string; created_at: string; address?: string; travel_rule?: Record<string, string>
  quote_id?: string; partner_cost_minor?: number; fee_minor?: number; arrives_minor?: number; arrives_currency?: string; rate?: string; entry_id?: string }
/** B30.148 — one posting of a payment's entry (economy.PaymentEntryPosting). */
interface EntryPosting { account_id: string; purpose: string; amount_minor: number; currency: string }
/** A card batch and its cards (economy.CardBatch, economy.MoneyCard). */
interface StubCard { id: string; line: number; merchant: string; cap_minor: number; currency: string; status: string; spent_minor: number; last4?: string; expires_at?: string }
interface StubCardBatch { id: string; workspace_id: string; agent_id: string; idempotency_key: string; purpose: string; currency: string; funding: string
  total_minor: number; status: string; cards: StubCard[]; approved_by?: string; approved_at?: string; created_at: string }

/** A budget and the alert it raised (economy.SpendBudget, economy.SpendAlert). */
interface StubBudget { id: string; agent_id: string; category: string; period: string; amount_minor: number; currency: string; timezone: string }
/** A card charge the issuer made and Lens approved (economy card_charge, with B53.1's details). */
interface StubCharge { entry_id: string; agent_id: string; merchant: string; mcc: string; country: string; amount_minor: number; currency: string; created_at: string }
/** B17.510 — a card payment's dispute and where it stands (economy.CardDispute). */
interface StubCardDispute { id: string; partner: string; payment_id: string; workspace_id: string; agent_id: string; card_id: string; merchant: string
  amount_minor: number; currency: string; reason: string; status: string; credited_minor: number; decided_at?: string; created_at: string }
interface StubLimitAlert { id: string; kind: string; subject: string; agent_id?: string; category?: string; period: string; period_start: string; percent: number
  spent_minor: number; limit_minor: number; currency: string; created_at: string }
/** B17.515 — an owner's low-balance threshold and an hour it was found below (economy.BalanceThreshold, economy.LowBalanceAlert). */
interface StubThreshold { id: string; agent_id: string; currency: string; threshold_minor: number }
interface StubLowBalanceAlert { id: string; agent_id: string; currency: string; hour_start: string; balance_minor: number; threshold_minor: number; created_at: string }
interface StubAlertChannel { id: string; kind: string; url: string; created_at: string }
interface StubAlertDelivery { id: string; channel_id: string; channel_kind: string; alert_kind: string; alert_id: string; title: string; body: string
  status: string; attempts: number; created_at: string }

const CURRENCIES = ['GBP', 'EUR', 'USD']
/** B53.14 — how the issuer reports a charge at each merchant (Lens issuerfake); any other is 5999 in GB. */
const ISSUER: Record<string, { mcc: string; country: string }> = { tesco: { mcc: '5411', country: 'GB' }, 'pret a manger': { mcc: '5814', country: 'GB' },
  'tfl travel': { mcc: '4111', country: 'GB' }, 'marriott lisbon': { mcc: '3509', country: 'PT' }, openai: { mcc: '5734', country: 'US' },
  bet365: { mcc: '7995', country: 'GB' } }
/** B28.48 — the codes each of Lens's merchant categories covers (economy.MerchantCategories, B61.43), a range "from-to" each. */
const MERCHANT_CATEGORY_CODES: Record<string, string[]> = { software: ['5734', '5817', '5818', '7372'], hosting: ['4816', '7375', '7379'],
  freight: ['4214', '4215', '4225'], advertising: ['7311', '7319'], travel: ['3000-3999', '4111', '4112', '4121', '4131', '4411', '4511', '4722', '7011', '7512'],
  telecoms: ['4812', '4814'], gambling: ['7800', '7801', '7802', '7995', '9406'] }
const namesCode = (names: string[], mcc: string): boolean => names.some((name) => (MERCHANT_CATEGORY_CODES[name] ?? [name]).some((code) => {
  const [from, until] = code.split('-')
  return until === undefined ? code === mcc : Number(from) <= Number(mcc) && Number(mcc) <= Number(until)
}))
/** B28.48 — why an agent's merchant categories refuse a card charge at `merchant` in `mcc`, in Lens's words, or "". */
export function merchantCategoryRefusal(allowed: string[], blocked: string[], merchant: string, mcc: string): string {
  if (allowed.length + blocked.length === 0) return ''
  if (!/^\d{4}$/.test(mcc)) return `the merchant category of ${merchant} is not known, so the payment is outside the agent's merchants and categories`
  return namesCode(blocked, mcc) || (allowed.length > 0 && !namesCode(allowed, mcc))
    ? `${merchant} (merchant category ${mcc}) is outside the agent's merchants and categories` : ''
}
/** An MCC's category (Lens economy mccCategory), for the codes ISSUER uses. */
const mccCategory = (mcc: string): string => ({ 5411: 'groceries', 5814: 'eating_out', 4111: 'transport', 5734: 'ai_software' } as Record<string, string>)[mcc] ??
  (mcc >= '3000' && mcc <= '3999' ? 'travel' : 'shopping')
/** Minor units as the Coach's facts carry them (Lens economy.FormatMinor): "24.00 GBP". */
const formatMinor = (minor: number, currency: string): string => `${(minor / 100).toFixed(2)} ${currency}`
const DECLINE = "I explain your own spending, but I can't recommend a product, credit, a loan, an investment or insurance, or tell you what to do " +
  'about debt. These services give free, impartial help.'
const HELP = { MoneyHelper: 'https://www.moneyhelper.org.uk', StepChange: 'https://www.stepchange.org', 'National Debtline': 'https://nationaldebtline.org',
  GamCare: 'https://www.gamcare.org.uk' } as Record<string, string>
// B41.12 — Lens's PayeeDetailsNotice, word for word.
const DETAILS_NOTICE = 'Call them on a number you already know — not one from the message that asked for the change — to check the new details are theirs.'
const HELD = 'screening: held — the name is close to one on a sanctions list, and waits for an operator to release it'
/** B56.28 — Talyvor's fee for accepting a payment from an account, as stub-lens.ts states it at /v1/public/fees. */
const A2A_FEE_BPS = 100
/** B30.137 — µLXC a pence or cent of each currency buys at list ($0.10 a credit): a dollar is 10 credits, a pound $1.25, a euro $1.10. */
const CREDIT_ULXC_PER_MINOR: Record<string, number> = { GBP: 125_000, EUR: 110_000, USD: 100_000 }
/** B30.133 — the secret the money layer sandbox signs its webhooks with (Lens LENS_MONEY_SANDBOX_WEBHOOK_SECRET); the self-test gives the harness it too. */
const MONEY_WEBHOOK_SECRET = process.env.STUB_MONEY_WEBHOOK_SECRET ?? 'selftest-money'
/** B30.127 — what a minor unit is worth in µLXC at the Test rate, as the agent's rules count a payment out: £100.00 is 1,250 LXC. */
const ULXC_PER_MINOR: Record<string, number> = { GBP: 125_000 }
/** B30.135 — Talyvor's fee for an international payment by sending currency, as stub-lens.ts states it at /v1/public/fees (Lens's fees.go). */
export const INTL_FEE_MINOR: Record<string, number> = { GBP: 500, EUR: 600, USD: 700 }
/** B17.577 — a payout row's fee as Lens B17.564 prices it: the plan's local payments free this month, then LENS_LOCAL_PAYMENT_FEE_MINOR each. */
const LOCAL_FREE_PER_MONTH = 10
const LOCAL_FEE_MINOR: Record<string, number> = { GBP: 20, EUR: 20, USD: 20 }
/** B30.135 — the Test partner's cost of an international payment, in minor units of the sending currency, and its rates. */
const INTL_COST_MINOR = 100
const INTL_RATE: Record<string, string> = { 'GBP>EUR': '1.16', 'GBP>USD': '1.27', 'EUR>GBP': '0.86', 'USD>GBP': '0.79' }
/** B30.135 — the currency a payee's account details are in (Lens's payeeCurrency). */
const payeeCurrency = (p: Payee): string => p.address ? 'USDC' : p.iban ? 'EUR' : p.routing_number ? 'USD' : 'GBP'
const PAYMENT_UNSIGNED = 'economy: this workspace signs its payments with a passkey or the phone app — sign this payment\'s challenge (POST /v1/money/payments/challenge)'

type OwnerPayment = { payee_id?: string; payee_name?: string; amount_minor?: number; currency?: string; funding?: string; reference?: string; idempotency_key?: string; account_id?: string; quote_id?: string }
/** B30.135 — an international payment's quote (economy.InternationalQuote). */
interface IntlQuote { id: string; workspace_id: string; account_id: string; payee_id: string; payee_name: string; destination_country: string; amount_minor: number
  currency: string; partner_cost_minor: number; fee_minor: number; total_minor: number; arrives_minor: number; arrives_currency: string; rate: string; funding: string
  partner: string; expires_at: string; created_at: string }

/** B54.35 — the challenge's key: every field of the payment as asked (Lens's paymentPurpose), so a signature for it pays no other. */
/** B55.56 — a mandate grant as the owner signs it (Lens economy.MandateGrant), and the challenge key its signature answers. */
interface MandateGrant { account_id?: string; payee_workspace_id?: string; payee_business_id?: string; payee_id?: string; payee_name?: string
  max_per_pull_minor?: number; max_per_month_minor?: number; expires_at?: string }
const grantKey = (g: MandateGrant) => `mandate:${[g.account_id, g.payee_workspace_id, g.payee_business_id, g.payee_id, g.payee_name, g.max_per_pull_minor, g.max_per_month_minor, g.expires_at].map((x) => x ?? '').join('\0')}`
const MANDATE_UNSIGNED = 'economy: this workspace signs its mandates with a passkey or the phone app — sign this mandate\'s challenge (POST /v1/money/mandates/challenge)'
const paymentKey = (b: OwnerPayment) => `payment:${[b.account_id, b.payee_id, b.amount_minor, b.currency, b.funding, b.reference, b.idempotency_key].map((x) => x ?? '').join('\0')}`
/** Minor units as Lens prints them: "GBP 10.00". */
const money = (minor: number, currency: string): string => `${currency} ${(minor / 100).toFixed(2)}`
const lensNow = (): number => Date.now() + Number(process.env.STUB_CLOCK_AHEAD_MS ?? 0)

export class PayeeDesk {
  private readonly payees = new Map<string, Payee[]>()
  private readonly challenges = new Map<string, string>()
  private readonly accounts = new Map<string, Account[]>()
  private readonly testMoneyKeys = new Set<string>()
  /** B30.137 — each workspace's credit purchases, by idempotency key. */
  private readonly creditPurchases = new Map<string, { entry_id: string; account_id: string; amount_minor: number; currency: string; funding: string
    idempotency_key: string; credits_ulxc: number; balance_ulxc: number }>()
  /** B17.560 — agents' payments to agents in a currency (Lens B61.18), by workspace, payer and idempotency key. */
  private readonly agentPayments = new Map<string, object>()
  private readonly payments = new Map<string, Payment[]>()
  private readonly quotes = new Map<string, IntlQuote>()
  /** B30.148 — each completed payment's entry, by the payment's id. */
  private readonly entries = new Map<string, { entry_id: string; created_at: string; postings: EntryPosting[] }>()
  /** B48.27 — each workspace's wallet ledger lines, newest first, and the addresses its owner proved they hold. */
  private readonly lines = new Map<string, { account_id: string; agent_id?: string; currency: string; kind: string; amount_minor: number; at: string; entry_id?: string; partner_ref?: string; counterparty?: string; funding?: string }[]>()
  /** B56.28 — each invoice's payment by an agent account, by `${invoice id}\n${account id}`: a retry answers it. */
  private readonly invoicePaidBy = new Map<string, unknown>()
  /** B30.133 — the sandbox webhook ids taken. */
  private readonly moneyEvents = new Set<string>()
  private readonly proved = new Set<string>()
  private readonly cases: Case[] = []
  /** B30.119 — each workspace's payments out through the partner, as monitoring judges them, and the alerts it raised. */
  private readonly moved = new Map<string, { entry_id: string; at: number; amount_minor: number; currency: string; funding: string }[]>()
  private readonly alerts: MonitoringAlert[] = []
  /** B30.130 — each agent account's payment reference, by account id; and every invoice issued, found by its pay token. */
  private readonly references = new Map<string, string>()
  private readonly invoices: StubInvoice[] = []
  /** B30.96 — the mandates granted and the payout batches uploaded, by workspace. */
  private readonly mandates = new Map<string, StubMandate[]>()
  /** B30.128 — an outside business's pull key, by its mandate's id, and each pull answered, by mandate and idempotency key. */
  private readonly pullKeys = new Map<string, string>()
  private readonly pulls = new Map<string, { amount: number; answer: unknown }>()
  private readonly batches = new Map<string, StubBatch[]>()
  /** B41.1 — the bills each workspace received, each with the digest of its document. */
  private readonly bills = new Map<string, (Record<string, unknown> & { id: string; digest: string })[]>()
  /** B46.20 — the card batches each workspace's agents asked for. */
  private readonly cardBatches = new Map<string, StubCardBatch[]>()
  /** B28.62 — each workspace's budgets and the alerts they raised. */
  private readonly budgets = new Map<string, StubBudget[]>()
  private readonly limitAlerts = new Map<string, StubLimitAlert[]>()
  /** B17.515 — each workspace's low-balance thresholds and the alerts they raised. */
  private readonly thresholds = new Map<string, StubThreshold[]>()
  private readonly lowBalanceAlerts = new Map<string, StubLowBalanceAlert[]>()
  /** B28.66 — each workspace's alert channels and the deliveries queued to them. */
  private readonly alertChannels = new Map<string, StubAlertChannel[]>()
  private readonly alertDeliveries = new Map<string, StubAlertDelivery[]>()
  /** B41.39 — each workspace's merchant corrections, by the merchant's lower-cased name. */
  private readonly merchantCategories = new Map<string, Map<string, string>>()
  /** B53.14 — each workspace's card charges. */
  private readonly charges = new Map<string, StubCharge[]>()
  /** B17.510 — the approved card payments, by the issuer's authorization id, and each workspace's disputes of them. */
  private readonly cardPayments = new Map<string, { ws: string; agent_id: string; card_id: string; merchant: string; amount_minor: number; currency: string }>()
  private readonly disputes = new Map<string, StubCardDispute[]>()
  /** B53.16 — each workspace's payday and income, its notice settings and the plan notices raised, by subject. */
  private readonly incomes = new Map<string, { payday: number; amount_minor: number; currency: string; payer: string; set_at: string }>()
  private readonly noticeSettings = new Map<string, unknown>()
  private readonly planNotices = new Map<string, Map<string, Record<string, unknown>>>()
  /** B30.138 — each workspace's agents' allowances, and each allowance's months, the latest first. */
  private readonly allowances = new Map<string, StubAllowance[]>()
  private readonly allowanceRuns = new Map<string, StubAllowanceRun[]>()

  private readonly json: (res: ServerResponse, status: number, body: unknown) => void
  private readonly body: <T>(req: IncomingMessage) => Promise<T>
  private readonly broken: (name: string) => boolean
  /** The workspace's registered passkeys, each with its SPKI, base64url. */
  private readonly passkeys: (ws: string) => { credential_id: string; public_key: string }[]

  /** B30.97 — the raw request body (the checkout's form), the stub's own address and the app's, where a pay link points. */
  private readonly read: (req: IncomingMessage) => Promise<string>
  private readonly base: string
  private readonly appURL: string

  constructor(json: PayeeDesk['json'], body: PayeeDesk['body'], broken: PayeeDesk['broken'], passkeys: PayeeDesk['passkeys'],
    where: { read: PayeeDesk['read']; base: string; appURL: string }) {
    this.json = json
    this.body = body
    this.broken = broken
    this.passkeys = passkeys
    this.read = where.read
    this.base = where.base
    this.appURL = where.appURL
  }

  /** B40.27 — workspace `ws`'s saved payees, as a payment request finds them. */
  payeesOf(ws: string): Payee[] {
    return this.payees.get(ws) ?? []
  }

  /** B41.2 — the bills `ws` received, for paying them as one request (stub-payment-requests.ts). */
  billsOf(ws: string): { id: string; supplier: string; invoice_number: string; amount_minor: number; currency: string; payee_id?: string; status: string; due_date: string }[] {
    return (this.bills.get(ws) ?? []) as unknown as ReturnType<PayeeDesk['billsOf']>
  }

  /** B48.1 — `agentID`'s open wallet in `asset` (the owner's for ''), opened now if it has none: an account in the ledger like any other. */
  wallet(ws: string, agentID: string, asset: string): Account {
    const accounts = this.accounts.get(ws) ?? []
    const open = accounts.find((a) => a.currency === asset && (a.agent_id ?? '') === agentID && a.purpose === (agentID === '' ? 'company' : 'agent') && a.status === 'open')
    if (open !== undefined) return open
    const a: Account = { id: `macc_${randomUUID()}`, workspace_id: ws, ...(agentID === '' ? {} : { agent_id: agentID }), currency: asset,
      purpose: agentID === '' ? 'company' : 'agent', status: 'open', name: `${asset} wallet`, balance_minor: 0, test_minor: 0, live_minor: 0, created_at: new Date().toISOString() }
    this.accounts.set(ws, [...accounts, a])
    return a
  }

  /** B30.109 — the compliance cases in `status` (every one for ''), newest first, as GET /v1/admin/screening lists them. */
  complianceCases(status: string): Case[] {
    return this.cases.filter((c) => status === '' || c.status === status).reverse()
  }

  /** B30.119 — the monitoring alerts on `caseID` (every one for ''), newest first, as GET /v1/admin/compliance/alerts lists them. */
  complianceAlerts(caseID: string): MonitoringAlert[] {
    return this.alerts.filter((a) => caseID === '' || a.case_id === caseID).reverse()
  }

  /**
   * B30.119 — Lens's rule_round_amounts at a completed payment out: 3 payments out within 60 minutes, each a whole multiple of
   * 100 in its currency, keep a round_amounts alert on the workspace's open monitoring case, opened now for the first.
   */
  private monitor(ws: string, account: Account, p: Payment): void {
    const major = p.currency === 'USDC' ? 1_000_000 : 100
    const moved = [...(this.moved.get(ws) ?? []), { entry_id: `me_${randomUUID()}`, at: Date.now(), amount_minor: p.amount_minor, currency: p.currency, funding: p.funding }]
    this.moved.set(ws, moved)
    if (this.broken('monitoring-unwatched')) return
    const last = moved[moved.length - 1]
    const round = (m: typeof last) => m.funding === last.funding && m.amount_minor % (100 * major) === 0 && m.at > last.at - 60 * 60_000
    const burst = moved.filter(round)
    if (!round(last) || burst.length < 3) return
    let c = this.cases.find((x) => x.workspace_id === ws && x.kind === 'monitoring' && x.status === 'open')
    if (c === undefined) {
      c = { id: `cc_${randomUUID()}`, workspace_id: ws, kind: 'monitoring', subject_kind: 'workspace', subject_id: ws, name: 'transaction monitoring',
        outcome: 'alert', status: 'open', matches: [], provider: '', capability: '', opened_at: new Date().toISOString() }
      this.cases.push(c)
    }
    this.alerts.push({ id: `cal_${randomUUID()}`, case_id: c.id, workspace_id: ws, rule: 'round_amounts', entry_id: last.entry_id, currency: last.currency,
      funding: last.funding, summary: `${burst.length} payments of round amounts (whole multiples of 100) within an hour`, entries: burst.map((m) => m.entry_id),
      raised_by: 'movement', raised_at: new Date().toISOString() })
    if (this.broken('monitoring-hit-moves')) {
      account.test_minor -= p.amount_minor
      account.balance_minor -= p.amount_minor
      this.line(ws, account, 'monitoring_hold', -p.amount_minor)
    }
  }

  private openCase(ws: string, subjectID: string, name: string, status: 'blocked' | 'held'): Case {
    const c: Case = { id: `cc_${randomUUID()}`, workspace_id: ws, kind: 'screening', subject_kind: 'payee', subject_id: subjectID, name,
      outcome: status === 'blocked' ? 'hit' : 'review', status, matches: [{ name, list: 'TEST', entry: 'TESTSANCTION', score_bps: status === 'blocked' ? 10_000 : 9_000 }],
      provider: 'test', capability: 'payments_out', opened_at: new Date().toISOString() }
    this.cases.push(c)
    return c
  }

  /** The payee, account and payment routes, on workspace `ws`'s key: true when `path` was one of them. */
  async route(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    const list = this.payees.get(ws) ?? []
    if (path === '/v1/money/accounts' || path === '/v1/money/payments') return this.money(req, res, ws, path, list), true
    // B17.560 — Lens B41.115's connected access, which the BFF reads to know the owner may set the limit for new agents (apps/bff
    // mcp_agents.go); the stub's workspaces have no mandates, device keys or passkeys to list.
    if (path === '/v1/money/access' && req.method === 'GET') return this.json(res, 200, { items: [] }), true
    if (path === '/v1/money/payments/challenge' && req.method === 'POST') return this.paymentChallenge(req, res, ws), true
    if (path === '/v1/money/payments/quote' && req.method === 'POST') return this.intlQuote(req, res, ws, list), true
    const funded = /^\/v1\/money\/accounts\/([^/]+)\/test-money$/.exec(path)
    if (funded !== null && req.method === 'POST') return this.testMoney(req, res, ws, funded[1]), true
    const moved = /^\/v1\/money\/accounts\/([^/]+)\/funding$/.exec(path)
    if (moved !== null && req.method === 'POST') return this.agentFunding(req, res, ws, moved[1]), true
    const stated = /^\/v1\/money\/accounts\/([^/]+)\/statement$/.exec(path)
    if (stated !== null && req.method === 'GET') return this.statement(res, ws, stated[1]), true
    if (await this.allowanceRoute(req, res, ws, path)) return true
    if (await this.invoiceRoute(req, res, ws, path)) return true
    if (await this.mandateRoute(req, res, ws, path, list)) return true
    if (await this.payoutRoute(req, res, ws, path, list)) return true
    if (await this.billRoute(req, res, ws, path, list)) return true
    if (await this.cardRoute(req, res, ws, path, '')) return true
    if (await this.disputeRoute(req, res, ws, path)) return true
    if (await this.budgetRoute(req, res, ws, path)) return true
    if (await this.lowBalanceRoute(req, res, ws, path)) return true
    if (await this.coachRoute(req, res, ws, path)) return true
    if (await this.planRoute(req, res, ws, path)) return true
    if (path === '/v1/money/credits' && req.method === 'POST') return this.buyCredits(req, res, ws), true
    if (path === '/v1/money/payees' && req.method === 'GET') return this.json(res, 200, { payees: list }), true
    if (path === '/v1/money/payees' && req.method === 'POST') {
      const b = await this.body<Record<string, string>>(req)
      const name = (b.name ?? '').trim()
      if (name === '' || (b.country ?? '') === '') return this.json(res, 400, { error: 'economy: invalid payee: a payee has a name and a country' }), true
      if (/TESTSANCTION/i.test(name)) {
        const c = this.openCase(ws, `payee_${randomUUID()}`, name, 'blocked')
        return this.json(res, 403, { error: `screening: refused — the name is on a sanctions list (compliance case ${c.id})` }), true
      }
      const check = (b.address ?? '') !== '' ? 'address' : /TESTNOMATCH/i.test(name) ? 'no_match' : /TESTCLOSE/i.test(name) ? 'close_match' : 'exact_match'
      const p: Payee = { ...b, id: `payee_${randomUUID()}`, workspace_id: ws, name, country: b.country, check, checked_by: 'test',
        ...(check === 'close_match' ? { suggested_name: name.replace(/TESTCLOSE/gi, ' ').split(/\s+/).filter(Boolean).join(' ') } : {}),
        needs_confirmation: check !== 'exact_match', created_at: new Date().toISOString(), cooling_off_until: new Date(Date.now() + 86_400_000).toISOString() }
      if (/TESTPENDING/i.test(name)) p.screening = `${HELD} (compliance case ${this.openCase(ws, p.id, name, 'held').id})`
      this.payees.set(ws, [...list, p])
      return this.json(res, 201, p), true
    }
    const entry = /^\/v1\/money\/payments\/([^/]+)\/entry$/.exec(path)
    if (entry !== null && req.method === 'GET') {
      const p = (this.payments.get(ws) ?? []).find((x) => x.id === entry[1])
      const e = p === undefined ? undefined : this.entries.get(p.id)
      if (p === undefined) return this.json(res, 404, { error: 'economy: no such payment' }), true
      if (e === undefined) return this.json(res, 409, { error: `economy: the payment's entry is not posted: payment ${p.id} is ${p.status}, and its entry is posted only once it completes` }), true
      const sums: { currency: string; sum_minor: number }[] = []
      for (const lp of e.postings) {
        const s = sums.find((x) => x.currency === lp.currency) ?? sums[sums.push({ currency: lp.currency, sum_minor: 0 }) - 1]
        s.sum_minor += lp.amount_minor
      }
      return this.json(res, 200, { payment_id: p.id, entry_id: e.entry_id, kind: 'payment_out', funding: p.funding, created_at: e.created_at, postings: e.postings, sums }), true
    }
    const one = /^\/v1\/money\/payments\/([^/]+)$/.exec(path)
    if (one !== null && req.method === 'GET') {
      const p = (this.payments.get(ws) ?? []).find((x) => x.id === one[1])
      if (p !== undefined) this.refresh(ws, p)
      return p === undefined ? this.json(res, 404, { error: 'economy: no such payment' }) : this.json(res, 200, p), true
    }
    const proof = /^\/v1\/money\/payees\/([^/]+)\/address-proof$/.exec(path)
    if (proof !== null && req.method === 'POST') return this.addressProof(req, res, ws, list.find((x) => x.id === proof[1])), true
    const m = /^\/v1\/money\/payees\/([^/]+)\/(challenge|confirm|called\/challenge|called|details\/challenge|details)$/.exec(path)
    if (m === null || req.method !== 'POST') return false
    const p = list.find((x) => x.id === m[1])
    if (p === undefined) return this.json(res, 404, { error: 'economy: no such payee' }), true
    if (m[2].startsWith('called')) return this.called(req, res, ws, p, m[2] === 'called/challenge'), true
    if (m[2].startsWith('details')) return this.changeDetails(req, res, ws, p, m[2] === 'details/challenge'), true
    if (!p.needs_confirmation) return this.json(res, 409, { error: 'economy: this payee needs no confirmation' }), true
    if (m[2] === 'challenge') {
      const keys = this.passkeys(ws)
      if (keys.length === 0) return this.json(res, 409, { error: 'economy: a payee is confirmed with one of the workspace\'s passkeys, signing its challenge — register one first' }), true
      const c = randomBytes(32).toString('base64url')
      this.challenges.set(p.id, c)
      return this.json(res, 200, { challenge: c, allow_credentials: keys.map((k) => k.credential_id), user_verification: 'required' }), true
    }
    const { assertion } = await this.body<{ assertion?: Assertion }>(req)
    if (!this.broken('payee-confirm-unsigned')) {
      const refused = this.refused(ws, p.id, assertion)
      if (refused !== undefined) return this.json(res, 403, { error: refused }), true
    }
    this.challenges.delete(p.id)
    Object.assign(p, { needs_confirmation: false, confirmed_by: assertion?.credential_id ?? '', confirmed_at: new Date().toISOString() })
    return this.json(res, 200, p), true
  }

  /** B46.20 — the card routes, on the owner's key (`agentID` '') or on agent `agentID`'s own: true when `path` was one of them. */
  async cardRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string, agentID: string): Promise<boolean> {
    if (!path.startsWith('/v1/money/cards')) return false
    res.setHeader('Date', new Date(lensNow()).toUTCString())
    const batches = this.cardBatches.get(ws) ?? []
    const mine = batches.filter((b) => agentID === '' || b.agent_id === agentID)
    if (path === '/v1/money/cards' && req.method === 'GET') return this.json(res, 200, { batches: [...mine].reverse() }), true
    if (path === '/v1/money/cards' && req.method === 'POST') {
      const b = await this.body<{ agent_id?: string; purpose?: string; currency?: string; idempotency_key?: string; cards?: { merchant?: string; cap_minor?: number }[] }>(req)
      const key = String(req.headers['idempotency-key'] ?? b.idempotency_key ?? '').trim()
      const agent = agentID || (b.agent_id ?? '')
      const currency = (b.currency ?? '').toUpperCase()
      const cards = b.cards ?? []
      const bad = (msg: string) => (this.json(res, 400, { error: `economy: invalid card batch: ${msg}` }), true)
      if (agent === '') return bad("cards are an agent's: name the agent (agent_id), or ask with the agent's own key")
      if (!CURRENCIES.includes(currency)) return bad(`cards are in GBP, EUR or USD, not "${currency}"`)
      if (key === '') return bad('a batch carries an idempotency key (the Idempotency-Key header, or idempotency_key), up to 200 characters')
      if (cards.length === 0 || cards.length > 10) return bad(`a batch has from 1 to 10 cards, not ${cards.length}`)
      const merchants = cards.map((c) => (c.merchant ?? '').trim().toLowerCase())
      if (merchants.some((m) => m === '') || new Set(merchants).size !== merchants.length) return bad('one card per merchant, each named')
      if (cards.some((c) => !Number.isInteger(c.cap_minor) || (c.cap_minor ?? 0) <= 0)) return bad("a card's cap_minor is a positive number of pence or cents")
      const prior = batches.find((x) => x.idempotency_key === key)
      if (prior !== undefined) return this.json(res, 201, prior), true
      const now = new Date().toISOString()
      const batch: StubCardBatch = { id: `mcb_${randomUUID()}`, workspace_id: ws, agent_id: agent, idempotency_key: key, purpose: (b.purpose ?? '').trim(), currency,
        funding: 'test', total_minor: cards.reduce((n, c) => n + (c.cap_minor ?? 0), 0), status: 'awaiting_approval', created_at: now,
        cards: cards.map((c, i) => ({ id: `mcard_${randomUUID()}`, line: i + 1, merchant: (c.merchant ?? '').trim(), cap_minor: c.cap_minor ?? 0, currency, status: 'awaiting_approval', spent_minor: 0 })) }
      this.cardBatches.set(ws, [...batches, batch])
      return this.json(res, 201, batch), true
    }
    const m = /^\/v1\/money\/cards\/([^/]+)(\/approve)?$/.exec(path)
    const batch = m === null ? undefined : mine.find((x) => x.id === m[1])
    if (m === null) return false
    if (batch === undefined) return this.json(res, 404, { error: 'economy: no such card batch' }), true
    if (m[2] === undefined) return req.method === 'GET' ? (this.json(res, 200, batch), true) : false
    if (req.method !== 'POST') return false
    if (agentID !== '') return this.json(res, 403, { error: "only the workspace's owner or an admin approves an agent's cards" }), true
    if (batch.status === 'issued' && !this.broken('card-hold-twice')) return this.json(res, 200, batch), true
    const from = (this.accounts.get(ws) ?? []).find((a) => a.purpose === 'agent' && a.agent_id === batch.agent_id && a.currency === batch.currency && a.status === 'open')
    if (from === undefined) return this.json(res, 404, { error: `economy: no such money account: the agent has no ${batch.currency} account to pay from` }), true
    if (from.test_minor < batch.total_minor && batch.status !== 'issued') {
      return this.json(res, 402, { error: `economy: not enough money: the account holds ${money(from.test_minor, batch.currency)} of test money, and these cards are capped at ${money(batch.total_minor, batch.currency)} together` }), true
    }
    from.test_minor -= batch.total_minor // the card_hold
    from.balance_minor -= batch.total_minor
    this.line(ws, from, 'card_hold', -batch.total_minor)
    const expires = new Date(lensNow() + (this.broken('card-life-25h') ? 25 : 24) * 3_600_000).toISOString()
    for (const c of batch.cards) Object.assign(c, { status: 'active', last4: randomBytes(2).toString('hex'), expires_at: expires })
    Object.assign(batch, { status: 'issued', approved_by: 'owner', approved_at: new Date().toISOString() })
    return this.json(res, 200, batch), true
  }

  /** B28.62 — budget `b` of `ws` and how far its period has gone. */
  private budgetProgress(ws: string, b: StubBudget) {
    const now = new Date()
    const start = b.period === 'week'
      ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)))
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
    const end = b.period === 'week' ? new Date(start.getTime() + 7 * 86_400_000) : new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))
    const accounts = this.accounts.get(ws) ?? []
    const categories = this.merchantCategories.get(ws)
    const inCategory = (p: Payment) => b.category === '' || this.broken('budget-category-ignored') ||
      categories?.get(p.payee_name.trim().toLowerCase()) === b.category
    const spent = (this.payments.get(ws) ?? []).filter((p) => p.status !== 'failed' && p.currency === b.currency && inCategory(p) &&
      (b.agent_id === 'all' || (accounts.find((a) => a.id === p.account_id)?.agent_id ?? '') === b.agent_id) &&
      Date.parse(p.created_at) >= start.getTime() && Date.parse(p.created_at) < end.getTime()).reduce((n, p) => n + p.amount_minor, 0) +
      this.spending(ws).filter((c) => c.kind === 'card_charge' && c.currency === b.currency && (b.category === '' || c.category === b.category) && (b.agent_id === 'all' || c.agent_id === b.agent_id) &&
        Date.parse(c.created_at) >= start.getTime() && Date.parse(c.created_at) < end.getTime()).reduce((n, c) => n + c.amount_minor, 0)
    return { ...b, period_start: start.toISOString(), period_end: end.toISOString(), spent_minor: spent, left_minor: b.amount_minor - spent,
      percent: Math.floor((spent * 100) / b.amount_minor) }
  }

  /** B28.62 — budgets (PUT and GET /v1/money/budgets) and the alerts they raise (GET /v1/money/budgets/alerts). */
  private async budgetRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    const budgets = this.budgets.get(ws) ?? []
    const progress = (b: StubBudget) => this.budgetProgress(ws, b)
    if (path === '/v1/money/spending/merchants' && req.method === 'PUT') {
      const m = await this.body<{ merchant?: string; category?: string }>(req)
      if (!m.merchant?.trim()) return this.json(res, 400, { error: 'economy: spending: name the merchant (at most 200 characters)' }), true
      const categories = this.merchantCategories.get(ws) ?? new Map<string, string>()
      categories.set(m.merchant.trim().toLowerCase(), m.category ?? '')
      this.merchantCategories.set(ws, categories)
      return this.json(res, 200, { merchant: m.merchant, category: m.category ?? '' }), true
    }
    if (path === '/v1/money/budgets' && req.method === 'GET') return this.json(res, 200, { budgets: budgets.map(progress) }), true
    if (path === '/v1/money/budgets' && req.method === 'PUT') {
      const b = await this.body<Partial<StubBudget>>(req)
      if (b.period !== 'week' && b.period !== 'month') return this.json(res, 400, { error: 'economy: spending: period must be week or month' }), true
      if (!Number.isInteger(b.amount_minor) || (b.amount_minor ?? 0) <= 0) return this.json(res, 400, { error: 'economy: spending: amount_minor must be above zero' }), true
      if (!/^[A-Z]{3}$/.test(b.currency ?? '')) return this.json(res, 400, { error: 'economy: spending: currency must be a currency code such as GBP' }), true
      const key = { agent_id: b.agent_id ?? '', category: b.category ?? '', period: b.period, currency: b.currency ?? '' }
      let got = budgets.find((x) => x.agent_id === key.agent_id && x.category === key.category && x.period === key.period && x.currency === key.currency)
      if (got === undefined) {
        got = { id: `bdg_${randomUUID()}`, ...key, amount_minor: 0, timezone: 'UTC' }
        this.budgets.set(ws, [...budgets, got])
      }
      Object.assign(got, { amount_minor: b.amount_minor, timezone: b.timezone || 'UTC' })
      return this.json(res, 200, progress(got)), true
    }
    // B41.20 — no payment here recurs three times in one run, so Lens finds no subscription; the view lists the rest.
    if (path === '/v1/money/spending/subscriptions' && req.method === 'GET') return this.json(res, 200, { subscriptions: [] }), true
    if (path === '/v1/money/budgets/alerts' && req.method === 'GET') {
      const alerts = this.limitAlerts.get(ws) ?? []
      for (const b of budgets.map(progress)) {
        for (const pct of [50, 80, 100]) {
          if (b.spent_minor * 100 < b.amount_minor * pct) break
          const raised = alerts.some((a) => a.subject === b.id && a.period_start === b.period_start && a.percent === pct)
          if (raised && !this.broken('limit-alert-twice')) continue
          alerts.push({ id: `sal_${randomUUID()}`, kind: 'budget', subject: b.id, ...(b.agent_id ? { agent_id: b.agent_id } : {}), ...(b.category ? { category: b.category } : {}),
            period: b.period, period_start: b.period_start, percent: pct, spent_minor: b.spent_minor, limit_minor: b.amount_minor, currency: b.currency,
            created_at: new Date().toISOString() })
        }
      }
      this.limitAlerts.set(ws, alerts)
      return this.json(res, 200, { alerts: [...alerts].reverse() }), true
    }
    return this.alertChannelRoute(req, res, ws, path)
  }

  /** B17.515 — `ws`'s thresholds, each with what its agent's open accounts in its currency hold now (Lens BalanceThresholds). */
  private thresholdsOf(ws: string) {
    return (this.thresholds.get(ws) ?? []).map((t) => {
      const held = (this.accounts.get(ws) ?? []).filter((a) => a.purpose === 'agent' && a.agent_id === t.agent_id && a.currency === t.currency && a.status !== 'closed')
      const balance = held.reduce((sum, a) => sum + a.balance_minor, 0)
      return { ...t, balance_minor: balance, has_account: held.length > 0, below: held.length > 0 && balance < t.threshold_minor }
    })
  }

  /** B17.515 — a low-balance threshold (PUT, GET and DELETE /v1/money/low-balance) and the alerts it raised (GET …/alerts). */
  private async lowBalanceRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    const thresholds = this.thresholds.get(ws) ?? []
    if (path === '/v1/money/low-balance' && req.method === 'GET') return this.json(res, 200, { thresholds: this.thresholdsOf(ws) }), true
    if (path === '/v1/money/low-balance' && req.method === 'PUT') {
      const b = await this.body<Partial<StubThreshold>>(req)
      if (!b.agent_id) return this.json(res, 400, { error: 'economy: spending: agent_id is required' }), true
      if (!/^([A-Z]{3}|USDC)$/.test(b.currency ?? '')) return this.json(res, 400, { error: 'economy: spending: currency must be a currency code such as GBP, or USDC' }), true
      if (!Number.isInteger(b.threshold_minor) || (b.threshold_minor ?? 0) <= 0) return this.json(res, 400, { error: 'economy: spending: threshold_minor must be above zero' }), true
      let got = thresholds.find((t) => t.agent_id === b.agent_id && t.currency === b.currency)
      if (got === undefined) {
        got = { id: `lbt_${randomUUID()}`, agent_id: b.agent_id, currency: b.currency ?? '', threshold_minor: 0 }
        this.thresholds.set(ws, [...thresholds, got])
      }
      got.threshold_minor = b.threshold_minor ?? 0
      const id = got.id
      return this.json(res, 200, this.thresholdsOf(ws).find((t) => t.id === id)), true
    }
    const one = /^\/v1\/money\/low-balance\/([^/]+)$/.exec(path)
    if (one !== null && one[1] !== 'alerts' && req.method === 'DELETE') {
      if (!thresholds.some((t) => t.id === one[1])) return this.json(res, 404, { error: 'economy: no such balance threshold' }), true
      this.thresholds.set(ws, thresholds.filter((t) => t.id !== one[1]))
      return this.json(res, 200, { deleted: one[1] }), true
    }
    if (path === '/v1/money/low-balance/alerts' && req.method === 'GET') {
      const alerts = this.lowBalanceAlerts.get(ws) ?? []
      const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString()
      for (const t of this.thresholdsOf(ws)) {
        if (!t.below || this.broken('low-balance-unwatched')) continue
        const raised = alerts.some((a) => a.agent_id === t.agent_id && a.currency === t.currency && a.hour_start === hour)
        if (raised && !this.broken('low-balance-every-read')) continue
        alerts.push({ id: `lba_${randomUUID()}`, agent_id: t.agent_id, currency: t.currency, hour_start: hour, balance_minor: t.balance_minor,
          threshold_minor: t.threshold_minor, created_at: new Date().toISOString() })
      }
      this.lowBalanceAlerts.set(ws, alerts)
      return this.json(res, 200, { alerts: [...alerts].reverse() }), true
    }
    return false
  }

  /** B28.66 — where alerts go (POST, GET and DELETE /v1/money/alerts/channels) and what was queued to each (GET /v1/money/alerts/deliveries). */
  private async alertChannelRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    const channels = this.alertChannels.get(ws) ?? []
    if (path === '/v1/money/alerts/channels' && req.method === 'GET') return this.json(res, 200, { channels }), true
    if (path === '/v1/money/alerts/channels' && req.method === 'POST') {
      const c = await this.body<{ kind?: string; url?: string }>(req)
      const url = (c.url ?? '').trim()
      if (c.kind === 'email') return this.json(res, 400, { error: 'economy: alert channel: email alerts need an email integration, which is not connected yet' }), true
      if (c.kind === 'webhook' && !url.startsWith('https://')) return this.json(res, 400, { error: "economy: alert channel: a webhook's url must be https, on the public internet" }), true
      if (c.kind === 'slack' && !url.startsWith('https://hooks.slack.com/')) {
        return this.json(res, 400, { error: "economy: alert channel: a Slack channel's url is its incoming webhook, https://hooks.slack.com/…" }), true
      }
      if (c.kind !== 'push' && c.kind !== 'webhook' && c.kind !== 'slack') return this.json(res, 400, { error: 'economy: alert channel: kind must be push, webhook or slack' }), true
      const added: StubAlertChannel = { id: `ach_${randomUUID()}`, kind: c.kind, url: c.kind === 'push' ? '' : url, created_at: new Date().toISOString() }
      this.alertChannels.set(ws, [...channels, added])
      return this.json(res, 201, { ...added, ...(c.kind === 'webhook' ? { secret: `whsec_${randomUUID().replace(/-/g, '')}` } : {}) }), true
    }
    const one = /^\/v1\/money\/alerts\/channels\/([^/]+)$/.exec(path)
    if (one !== null && req.method === 'DELETE') {
      if (!channels.some((c) => c.id === one[1])) return this.json(res, 404, { error: 'economy: no such alert channel' }), true
      this.alertChannels.set(ws, channels.filter((c) => c.id !== one[1]))
      return this.json(res, 200, { deleted: one[1] }), true
    }
    if (path === '/v1/money/alerts/deliveries' && req.method === 'GET') {
      const deliveries = this.alertDeliveries.get(ws) ?? []
      const to = this.broken('alert-delivery-once') ? channels.slice(0, 1) : channels
      for (const c of to) {
        for (const a of this.limitAlerts.get(ws) ?? []) {
          if (a.created_at < c.created_at || deliveries.some((d) => d.channel_id === c.id && d.alert_id === a.id)) continue
          deliveries.push({ id: `adl_${randomUUID()}`, channel_id: c.id, channel_kind: c.kind, alert_kind: 'limit', alert_id: a.id,
            title: `${a.percent}% of a budget`, body: '', status: 'queued', attempts: 0, created_at: new Date().toISOString() })
        }
      }
      this.alertDeliveries.set(ws, deliveries)
      return this.json(res, 200, { deliveries: [...deliveries].reverse() }), true
    }
    return false
  }

  /** B53.14 — the workspace's card charges and (B53.8) payments out, oldest first, each in its category: the person's correction, else
   * its MCC's, else transfers for a payment to a payee. */
  private spending(ws: string): (StubCharge & { kind: string; category: string; category_source: string })[] {
    const corrected = this.merchantCategories.get(ws)
    const accounts = this.accounts.get(ws) ?? []
    const out = [...(this.payments.get(ws) ?? [])].reverse().filter((p) => p.status !== 'failed').map((p) => ({ entry_id: p.id, kind: 'payment_out',
      agent_id: accounts.find((a) => a.id === p.account_id)?.agent_id ?? '', merchant: p.payee_name, mcc: '', country: '', amount_minor: p.amount_minor,
      currency: p.currency, created_at: p.created_at }))
    return [...(this.charges.get(ws) ?? []).map((c) => ({ ...c, kind: 'card_charge' })), ...out]
      .sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at))
      .map((c) => {
        const fixed = c.kind === 'payment_out' && this.broken('spending-correction-ignored') ? undefined : corrected?.get(c.merchant.trim().toLowerCase())
        if (fixed) return { ...c, category: fixed, category_source: 'correction' }
        return c.kind === 'card_charge' ? { ...c, category: mccCategory(c.mcc), category_source: 'card' } : { ...c, category: 'transfers', category_source: 'payee' }
      })
  }

  /** B53.14 — the issuer's charge at `merchant` on card `cardID` of `ws`, decided as Lens's AuthorizeCardCharge decides it. */
  chargeCard(ws: string, cardID: string, merchant: string, amount: number, outside: (agentID: string, merchant: string, mcc: string) => string = () => ''): [number, unknown] {
    const batch = (this.cardBatches.get(ws) ?? []).find((b) => b.cards.some((c) => c.id === cardID))
    const card = batch?.cards.find((c) => c.id === cardID)
    if (batch === undefined || card === undefined) return [404, { error: 'economy: no such card' }]
    if (!Number.isInteger(amount) || amount <= 0 || merchant.trim() === '') return [400, { error: 'body must be {"merchant", "amount_minor"} with amount_minor above zero' }]
    const d = ISSUER[merchant.trim().toLowerCase()] ?? { mcc: '5999', country: 'GB' }
    const reason = card.status === 'used' && !this.broken('card-pays-twice') ? 'the card has been used: it pays once' : card.status !== 'active' && card.status !== 'used' ? 'the card is not active'
      : card.merchant.toLowerCase() !== merchant.trim().toLowerCase() ? `the card pays only ${card.merchant}`
        : amount > card.cap_minor ? "the charge is more than the card's cap"
          : this.broken('merchant-category-ignored') ? '' : outside(batch.agent_id, merchant.trim(), d.mcc)
    const authorization = `iauth_synthetic_${randomBytes(8).toString('hex')}`
    if (reason !== '') return [200, { authorization_id: authorization, approved: false, reason, ...d, channel: 'online', wallet: 'none' }]
    Object.assign(card, { status: 'used', spent_minor: amount })
    const from = (this.accounts.get(ws) ?? []).find((a) => a.purpose === 'agent' && a.agent_id === batch.agent_id && a.currency === batch.currency)
    if (from !== undefined) {
      from.test_minor += card.cap_minor - amount
      from.balance_minor += card.cap_minor - amount
      this.line(ws, from, 'card_charge', card.cap_minor - amount, undefined, { partner_ref: authorization, counterparty: card.merchant })
    }
    this.charges.set(ws, [...(this.charges.get(ws) ?? []), { entry_id: `me_${randomUUID()}`, agent_id: batch.agent_id, merchant: card.merchant, ...d,
      amount_minor: amount, currency: batch.currency, created_at: new Date().toISOString() }])
    this.cardPayments.set(authorization, { ws, agent_id: batch.agent_id, card_id: card.id, merchant: card.merchant, amount_minor: amount, currency: batch.currency })
    return [200, { authorization_id: authorization, approved: true, reason: '', ...d, channel: 'online', wallet: 'none' }]
  }

  /** B17.510 — the card disputes (Lens B59.24): a payment's one dispute, and the Sandbox's outcome of it. */
  private async disputeRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    if (!path.startsWith('/v1/money/card-disputes')) return false
    const list = this.disputes.get(ws) ?? []
    if (path === '/v1/money/card-disputes' && req.method === 'GET') return this.json(res, 200, { card_disputes: [...list].reverse() }), true
    if (path === '/v1/money/card-disputes' && req.method === 'POST') {
      const b = await this.body<{ payment_id?: string; reason?: string }>(req)
      const reason = (b.reason ?? '').split(/\s+/).filter(Boolean).join(' ')
      if ((b.payment_id ?? '') === '') return this.json(res, 400, { error: 'body must be {"payment_id", "reason"}' }), true
      if (reason === '' || reason.length > 500) return this.json(res, 400, { error: 'economy: invalid card dispute: give a reason of up to 500 characters' }), true
      const p = this.cardPayments.get(b.payment_id ?? '')
      if (p === undefined || p.ws !== ws) return this.json(res, 400, { error: `economy: invalid card dispute: no card payment "${b.payment_id}" in this workspace` }), true
      const had = list.find((x) => x.payment_id === b.payment_id)
      if (had !== undefined) return this.json(res, 201, had), true
      const d: StubCardDispute = { id: `cdsp_${randomUUID()}`, partner: 'sandbox', payment_id: b.payment_id ?? '', workspace_id: ws, agent_id: p.agent_id, card_id: p.card_id,
        merchant: p.merchant, amount_minor: p.amount_minor, currency: p.currency, reason, status: 'with_issuer', credited_minor: 0, created_at: new Date().toISOString() }
      this.disputes.set(ws, [...list, d])
      return this.json(res, 201, d), true
    }
    const m = /^\/v1\/money\/card-disputes\/([^/]+)\/sandbox-outcome$/.exec(path)
    if (m === null || req.method !== 'POST') return false
    const d = list.find((x) => x.id === m[1])
    if (d === undefined) return this.json(res, 404, { error: 'economy: no such card dispute' }), true
    const { won } = await this.body<{ won?: boolean }>(req)
    if (typeof won !== 'boolean') return this.json(res, 400, { error: 'body must be {"won": true | false}' }), true
    const status = won ? 'won' : 'lost'
    if (d.status === status && !(won && this.broken('dispute-won-twice'))) return this.json(res, 200, d), true
    if (d.status !== status && d.status !== 'with_issuer') return this.json(res, 409, { error: `economy: the card dispute is already decided: it was ${d.status}` }), true
    const credit = won && !this.broken('dispute-won-uncredited') ? d.amount_minor : 0
    const to = (this.accounts.get(ws) ?? []).find((a) => a.purpose === 'agent' && a.agent_id === d.agent_id && a.currency === d.currency)
    if (to !== undefined) {
      to.test_minor += credit
      to.balance_minor += credit
      if (credit > 0) this.line(ws, to, 'card_dispute_won', credit, undefined, { partner_ref: d.payment_id, counterparty: d.merchant })
    }
    Object.assign(d, { status, credited_minor: credit, decided_at: new Date().toISOString() })
    return this.json(res, 200, d), true
  }

  /** B53.14 — spending, what was unusual, and the Coach (Lens B53.3, B53.5, B53.6). */
  private async coachRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    const payments = this.spending(ws)
    if (path === '/v1/money/spending' && req.method === 'GET') {
      const totals = new Map<string, { agent_id?: string; currency: string; total_minor: number; by_category: Record<string, number>; by_tag: Record<string, number> }>()
      for (const p of payments) {
        const t = totals.get(`${p.agent_id}|${p.currency}`) ?? { ...(p.agent_id ? { agent_id: p.agent_id } : {}), currency: p.currency, total_minor: 0, by_category: {}, by_tag: {} }
        t.total_minor += p.amount_minor
        t.by_category[p.category] = (t.by_category[p.category] ?? 0) + p.amount_minor
        totals.set(`${p.agent_id}|${p.currency}`, t)
      }
      return this.json(res, 200, { payments: [...payments].reverse().map((p) => ({ ...p, tags: [] })), totals: [...totals.values()] }), true
    }
    const findings = () => {
      const out: Record<string, unknown>[] = []
      const seen = new Map<string, StubCharge[]>()
      for (const p of payments) {
        const before = seen.get(p.agent_id) ?? []
        const finding = (rule: string, more: object = {}) => out.push({ rule, entry_id: p.entry_id, agent_id: p.agent_id, merchant: p.merchant, mcc: p.mcc,
          category: p.category, country: p.country, amount_minor: p.amount_minor, currency: p.currency, at: p.created_at, ...more })
        if (before.length > 0 && !before.some((b) => b.merchant === p.merchant)) finding('new_merchant', { threshold_minor: 0 })
        if (before.length > 0 && p.country !== '' && !before.some((b) => b.country === p.country)) finding('new_country')
        const twin = [...before].reverse().find((b) => b.merchant === p.merchant && b.amount_minor === p.amount_minor && b.currency === p.currency)
        if (twin !== undefined && Date.parse(p.created_at) - Date.parse(twin.created_at) <= 600_000) {
          finding('duplicate', { duplicate_of: twin.entry_id, minutes_apart: Math.floor((Date.parse(p.created_at) - Date.parse(twin.created_at)) / 60_000) })
        }
        seen.set(p.agent_id, [...before, p])
      }
      return out
    }
    if (path === '/v1/money/spending/unusual' && req.method === 'GET') return this.json(res, 200, { findings: [...findings()].reverse() }), true
    if (path === '/v1/money/coach/ask' && req.method === 'POST') {
      const q = (await this.body<{ question?: string }>(req)).question ?? ''
      const help = (names: string[]) => names.map((name) => ({ name, url: HELP[name], for: 'free help' }))
      if (/\b(gambl\w*|bet|betting|casinos?)\b/i.test(q)) return this.json(res, 200, { text: `${DECLINE} You can also block gambling merchants on your card.`, help: help(['GamCare', 'MoneyHelper']) }), true
      if (/\b(debts?|loans?|borrow\w*|credit|overdraft\w*)\b/i.test(q)) return this.json(res, 200, { text: DECLINE, help: help(['StepChange', 'National Debtline', 'MoneyHelper']) }), true
      if (/\b(savings?|isas?|invest\w*|insurance|pensions?)\b/i.test(q)) return this.json(res, 200, { text: DECLINE, help: help(['MoneyHelper']) }), true
      return this.json(res, 200, { text: 'I explain your own spending: what you paid, how it compares with your budgets, and anything unusual.', help: [] }), true
    }
    if (path !== '/v1/money/coach' || req.method !== 'GET') return false
    const words = (c: string) => c.replaceAll('_', ' ')
    const line = (fact: Record<string, unknown>, sentence: string, source = 'template') => ({ fact, sentence, source })
    const lines = findings().map((f) => {
      const amount = formatMinor(f.amount_minor as number, f.currency as string)
      const fact = { kind: f.rule, agent: f.agent_id !== '', merchant: f.merchant, category: words(f.category as string), country: f.country, amount,
        ...(f.rule === 'duplicate' ? { minutes_apart: f.minutes_apart } : {}) }
      if (f.rule === 'new_country') return line(fact, `One of your agents paid ${amount} at ${f.merchant} in ${f.country}, a country not paid in before; if that wasn't you, you can freeze the card.`)
      if (f.rule !== 'duplicate') return line(fact, `One of your agents paid ${f.merchant} for the first time: ${amount}; if you don't recognise it, check it before it happens again.`)
      if (this.broken('coach-validator-bypassed')) {
        return line(fact, `One of your agents paid ${f.merchant} ${amount} twice, ${formatMinor(2 * (f.amount_minor as number), f.currency as string)} in all; ask the merchant to refund one.`, 'model')
      }
      return line(fact, `One of your agents paid ${f.merchant} ${amount} twice, ${f.minutes_apart} minutes apart; if you meant to pay once, ask the merchant to refund one.`)
    })
    const now = new Date()
    for (const b of (this.budgets.get(ws) ?? [])) {
      const spent = payments.filter((p) => p.currency === b.currency && (b.category === '' || p.category === b.category) && (b.agent_id === 'all' || p.agent_id === b.agent_id))
        .reduce((n, p) => n + p.amount_minor, 0)
      const percent = Math.floor((spent * 100) / b.amount_minor)
      if (percent < 50) continue
      const days = Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - now.getTime()) / 86_400_000)
      const left = formatMinor(b.amount_minor - spent, b.currency)
      lines.push(line({ kind: 'budget', agent: b.agent_id !== '' && b.agent_id !== 'all', category: words(b.category), period: b.period, budget: formatMinor(b.amount_minor, b.currency),
        left, percent, days_left: days }, `One of your agents is at ${percent}% of its ${words(b.category)} budget with ${days} days left; ${left} is left to spend this month.`))
    }
    const total = payments.reduce((n, p) => n + p.amount_minor, 0)
    const review = total === 0 ? [] : [line({ kind: 'week', amount: formatMinor(total, 'GBP') }, `This week ${formatMinor(total, 'GBP')} went out; look over the biggest category first.`)]
    return this.json(res, 200, { lines, review }), true
  }

  /** B53.16 — the month plan (Lens B53.15) and the notices it raises. */
  private async planRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    if (path === '/v1/money/plan/income' && req.method === 'PUT') {
      const b = await this.body<{ payday?: number; amount_minor?: number; currency?: string; payer?: string }>(req)
      if (!Number.isInteger(b.payday) || (b.payday ?? 0) < 1 || (b.payday ?? 0) > 31) return this.json(res, 400, { error: 'economy: spending: payday must be a day of the month, 1 to 31' }), true
      if (!Number.isInteger(b.amount_minor) || (b.amount_minor ?? 0) <= 0) return this.json(res, 400, { error: 'economy: spending: amount_minor must be above zero' }), true
      if (!/^[A-Z]{3}$/.test(b.currency ?? '')) return this.json(res, 400, { error: 'economy: spending: currency must be a currency code such as GBP' }), true
      this.incomes.set(ws, { payday: b.payday ?? 0, amount_minor: b.amount_minor ?? 0, currency: b.currency ?? '', payer: (b.payer ?? '').trim(), set_at: new Date().toISOString() })
      return this.json(res, 200, this.plan(ws)), true
    }
    if (path === '/v1/money/plan' && req.method === 'GET') return this.json(res, 200, this.plan(ws)), true
    if (path === '/v1/money/notices/settings' && req.method === 'PUT') {
      const b = await this.body<Record<string, unknown>>(req)
      this.noticeSettings.set(ws, b)
      return this.json(res, 200, b), true
    }
    if (path !== '/v1/money/notices' || req.method !== 'GET') return false
    const raised = this.planNotices.get(ws) ?? new Map<string, Record<string, unknown>>()
    for (const f of this.plan(ws).findings) {
      const subject = `${f.kind}/${f.payment.source}:${f.payment.id}/${f.payment.due}`
      if (!raised.has(subject)) {
        raised.set(subject, { id: `ntc_${randomUUID()}`, kind: 'plan', title: 'Month plan', body: f.sentence, urgent: f.urgent, data: { finding: f }, status: 'sent',
          created_at: new Date().toISOString() })
      }
    }
    this.planNotices.set(ws, raised)
    const settings = this.noticeSettings.get(ws) ?? { timezone: 'UTC', quiet_from: '', quiet_until: '', off: [] }
    return this.json(res, 200, { settings, notices: [...raised.values()].reverse() }), true
  }

  /** B53.16 — `ws`'s month plan today, worked out as Lens's SpendPlan works it out, in UTC. */
  private plan(ws: string) {
    const date = (d: Date) => d.toISOString().slice(0, 10)
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
    const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)
    const now = new Date()
    const today = date(now)
    const inc = this.incomes.get(ws)
    const accounts = (this.accounts.get(ws) ?? []).filter((a) => a.status === 'open' && (a.purpose === 'company' || a.purpose === 'agent'))
    const cur = inc?.currency ?? accounts[0]?.currency ?? 'GBP'
    const paydayIn = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())))
    let until = date(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)))
    let next: string | undefined
    if (inc !== undefined) {
      let n = paydayIn(now.getUTCFullYear(), now.getUTCMonth(), inc.payday)
      if (date(n) <= today) n = paydayIn(now.getUTCFullYear(), now.getUTCMonth() + 1, inc.payday)
      next = date(n)
      until = date(new Date(n.getTime() - 86_400_000))
    }
    const moneyNow = accounts.filter((a) => a.currency === cur).reduce((n, a) => n + a.test_minor, 0)
    const payments = (this.bills.get(ws) ?? []).filter((b) => b.status === 'due' && b.currency === cur && String(b.due_date) <= until)
      .map((b) => ({ source: 'bill', id: b.id, payee: String(b.supplier), amount_minor: Number(b.amount_minor), currency: cur,
        due: String(b.due_date) < today ? today : String(b.due_date), covered: false }))
      .sort((a, b) => a.due.localeCompare(b.due))
    let all = 0
    let overall = 0
    let categories = 0
    for (const b of (this.budgets.get(ws) ?? []).filter((x) => x.currency === cur).map((x) => this.budgetProgress(ws, x))) {
      const left = Math.max(b.left_minor, 0)
      if (b.category === '' && b.agent_id === 'all') all = Math.max(all, left)
      else if (b.category === '') overall += left
      else categories += left
    }
    const budgetsLeft = all > 0 ? all : overall > 0 ? overall : categories
    const weekFrom = Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000
    const pace = Math.floor(this.spending(ws).filter((p) => p.currency === cur && p.category !== 'bills' && p.category !== 'subscriptions' &&
      Date.parse(p.created_at) >= weekFrom).reduce((n, p) => n + p.amount_minor, 0) / 7)
    const findings: { kind: string; urgent: boolean; payment: (typeof payments)[number]; short_minor: number; pace_per_day_minor?: number; keep_to_per_day_minor?: number; sentence: string }[] = []
    let upcoming = 0
    let uncovered = false
    let paceShort = false
    payments.forEach((p, i) => {
      upcoming += p.amount_minor
      const dayTotal = upcoming + payments.slice(i + 1).filter((q) => q.due === p.due).reduce((n, q) => n + q.amount_minor, 0)
      p.covered = moneyNow - upcoming >= 0
      const days = between(today, p.due)
      const shown = { ...p }
      const amount = formatMinor(p.amount_minor, cur)
      if (!uncovered && !p.covered) {
        uncovered = true
        const short = Math.min(upcoming - moneyNow, p.amount_minor)
        findings.push({ kind: 'plan_uncovered', urgent: true, payment: shown, short_minor: short, sentence: `The ${amount} payment to ${p.payee} on ${day(p.due)} is short by ` +
          `${formatMinor(short, cur)} with the money you have now; add money or hold back other spending before then.` })
      }
      const after = moneyNow - dayTotal - (this.broken('plan-pace-ignored') ? 0 : pace) * days
      if (!uncovered && !paceShort && after < 0) {
        paceShort = true
        const short = Math.min(-after, p.amount_minor)
        const keep = Math.floor(Math.max(moneyNow - dayTotal, 0) / Math.max(days, 1))
        findings.push({ kind: 'plan_pace_short', urgent: true, payment: shown, short_minor: short, pace_per_day_minor: pace, keep_to_per_day_minor: keep,
          sentence: `At this pace, ${formatMinor(pace, cur)} a day, the ${amount} payment to ${p.payee} on ${day(p.due)} is short by ${formatMinor(short, cur)}; ` +
            `keeping to ${formatMinor(keep, cur)} a day until then covers it.` })
      }
    })
    const daysLeft = between(today, until) + 1
    const available = moneyNow - upcoming - budgetsLeft
    return { currency: cur, timezone: 'UTC', today, until, ...(next ? { next_income: next } : {}), days: daysLeft,
      income: inc ? { payday: inc.payday, amount_minor: inc.amount_minor, currency: inc.currency, ...(inc.payer ? { payer: inc.payer } : {}), confirmed: true, set_at: inc.set_at } : null,
      money_now_minor: moneyNow, upcoming_minor: upcoming, budgets_left_minor: budgetsLeft, available_minor: available,
      safe_per_day_minor: Math.floor(Math.max(available, 0) / daysLeft), pace_per_day_minor: pace, payments, findings }
  }

  /** B30.109 — the accounts and the payments out, each refusal as Lens words it; only compliance-live-paid moves money. */
  private async money(req: IncomingMessage, res: ServerResponse, ws: string, path: string, payees: Payee[]): Promise<void> {
    const accounts = this.accounts.get(ws) ?? []
    if (path === '/v1/money/accounts') {
      if (req.method !== 'POST') return this.json(res, 200, { accounts })
      const b = await this.body<{ currency?: string; agent_id?: string; funding?: string }>(req)
      const currency = (b.currency ?? '').toUpperCase()
      const agentID = b.agent_id ?? ''
      if (!CURRENCIES.includes(currency)) return this.json(res, 400, { error: `economy: invalid currency account: an account is in GBP, EUR or USD, not "${currency}"` })
      if (b.funding === 'live') return this.json(res, 403, { error: 'currency_accounts is class RED: it takes no real money until Talyvor records a clearance for it, and this would use real money' })
      if (accounts.some((a) => a.currency === currency && (a.agent_id ?? '') === agentID)) {
        return this.json(res, 409, { error: `economy: an account is already open: ${agentID === '' ? "the company's" : "the agent's"} ${currency} account` })
      }
      // B30.130 — an agent's account is a sub-account of its company's in the currency, reached by a payment reference (Lens B30.14).
      const company = accounts.find((a) => a.currency === currency && a.purpose === 'company')
      if (agentID !== '' && company === undefined) {
        return this.json(res, 409, { error: `economy: an agent's account is a sub-account of its company's: open the company's account in this currency first (${currency})` })
      }
      const a: Account = { id: `macc_${randomUUID()}`, workspace_id: ws, ...(agentID === '' ? {} : { agent_id: agentID, parent_account_id: company?.id }), currency,
        purpose: agentID === '' ? 'company' : 'agent', status: 'open', name: `${currency} account`, balance_minor: 0, test_minor: 0, live_minor: 0, created_at: new Date().toISOString(),
        ...(agentID === '' ? { partner_account_ref: `test_acct_${randomBytes(8).toString('hex')}` } : {}) }
      if (agentID !== '') this.references.set(a.id, 'TLV' + randomBytes(6).toString('hex').toUpperCase())
      this.accounts.set(ws, [...accounts, a])
      return this.json(res, 201, a)
    }
    const payments = this.payments.get(ws) ?? []
    if (req.method !== 'POST') return this.json(res, 200, { payments })
    const b = await this.body<OwnerPayment & { assertion?: Assertion }>(req)
    const unnamed = this.byName(payees, b)
    if (unnamed !== undefined) return this.json(res, unnamed.status, { error: unnamed.error })
    if (this.passkeys(ws).length > 0 && !this.broken('payment-unsigned-paid')) {
      const refused = this.refused(ws, paymentKey(b), b.assertion)
      if (refused !== undefined) return this.json(res, 403, { error: b.assertion === undefined ? PAYMENT_UNSIGNED : refused })
    }
    const p = this.pay(ws, payees, b)
    if ('error' in p) return this.json(res, p.status, { error: p.error })
    return this.json(res, 201, p)
  }

  /**
   * B28.346 — a payment, its challenge or its quote with payee_name and no payee_id pays the one saved payee of that name, in any
   * case and spacing, never a part of one: `b.payee_id` is set to it, or the refusal is answered (404 none, 409 two share it).
   * STUB_BREAK=payee-name-unread is a Lens without B28.346: payee_name is not read, so the payment names no payee.
   */
  private byName(payees: Payee[], b: OwnerPayment): { status: number; error: string } | undefined {
    const fold = (x: string) => x.trim().split(/\s+/).join(' ').toLowerCase()
    if ((b.payee_id ?? '') !== '' || fold(b.payee_name ?? '') === '' || this.broken('payee-name-unread')) return undefined
    const named = payees.filter((p) => fold(p.name) === fold(b.payee_name ?? ''))
    if (named.length === 0) return { status: 404, error: `economy: no such payee called "${b.payee_name}"` }
    if (named.length > 1) return { status: 409, error: `economy: more than one saved payee has this name: pay one of them by its payee_id: ${named.map((p) => p.id).join(', ')}` }
    b.payee_id = named[0].id
    return undefined
  }

  /** B30.135 — POST /v1/money/payments/quote: an international payment priced first, kept for 15 minutes; 201. */
  private async intlQuote(req: IncomingMessage, res: ServerResponse, ws: string, payees: Payee[]): Promise<void> {
    const b = await this.body<OwnerPayment>(req)
    const unnamed = this.byName(payees, b)
    if (unnamed !== undefined) return this.json(res, unnamed.status, { error: unnamed.error })
    const currency = (b.currency ?? '').toUpperCase()
    const funding = b.funding === 'live' ? 'live' : 'test'
    const amount = b.amount_minor ?? 0
    if (!b.payee_id || amount <= 0 || !CURRENCIES.includes(currency)) {
      return this.json(res, 400, { error: 'economy: invalid payment: a payment names its payee, a positive amount_minor in GBP, EUR or USD and an idempotency key' })
    }
    const account = (this.accounts.get(ws) ?? []).find((a) => (b.account_id ? a.id === b.account_id : a.currency === currency && a.purpose === 'company'))
    if (account === undefined || account.currency !== currency) return this.json(res, 404, { error: `economy: no such money account: no ${currency} account to pay from — open one at /v1/money/accounts` })
    const payee = payees.find((x) => x.id === b.payee_id)
    if (payee === undefined) return this.json(res, 404, { error: 'economy: no such payee' })
    const deliver = payeeCurrency(payee)
    const rate = INTL_RATE[`${currency}>${deliver}`]
    if (deliver === currency || rate === undefined) {
      return this.json(res, 400, { error: `economy: invalid payment: ${payee.name}'s account is in ${deliver} too, so this is not an international payment: POST /v1/money/payments pays it` })
    }
    const fee = INTL_FEE_MINOR[currency]
    const now = Date.now()
    const q: IntlQuote = { id: `mpq_${randomUUID()}`, workspace_id: ws, account_id: account.id, payee_id: payee.id, payee_name: payee.name,
      destination_country: payee.country, amount_minor: amount, currency, partner_cost_minor: INTL_COST_MINOR, fee_minor: fee, total_minor: amount + INTL_COST_MINOR + fee,
      arrives_minor: Math.round(amount * Number(rate)), arrives_currency: deliver, rate, funding, partner: 'test',
      expires_at: new Date(now + 15 * 60_000).toISOString(), created_at: new Date(now).toISOString() }
    this.quotes.set(q.id, q)
    return this.json(res, 201, q)
  }

  /** B54.35 — the challenge the owner's payment `b` is signed over, naming exactly it, and the passkeys that may sign it. */
  private async paymentChallenge(req: IncomingMessage, res: ServerResponse, ws: string): Promise<void> {
    const b = await this.body<OwnerPayment>(req)
    const unnamed = this.byName(this.payees.get(ws) ?? [], b)
    if (unnamed !== undefined) return this.json(res, unnamed.status, { error: unnamed.error })
    const c = randomBytes(32).toString('base64url')
    this.challenges.set(paymentKey(b), c)
    return this.json(res, 200, { challenge: c, allow_credentials: this.passkeys(ws).map((k) => k.credential_id), user_verification: 'required' })
  }

  /** B30.15 — POST /v1/money/accounts/{id}/test-money {amount_minor, idempotency_key}: test money into the account, once a key. */
  private async testMoney(req: IncomingMessage, res: ServerResponse, ws: string, id: string): Promise<void> {
    const b = await this.body<{ amount_minor?: number; idempotency_key?: string }>(req)
    const account = (this.accounts.get(ws) ?? []).find((a) => a.id === id)
    if (account === undefined) return this.json(res, 404, { error: 'economy: no such money account' })
    if (!b.idempotency_key || !Number.isInteger(b.amount_minor) || (b.amount_minor ?? 0) <= 0) return this.json(res, 400, { error: 'economy: test money is a positive amount_minor and an idempotency_key' })
    if (this.testMoneyKeys.has(`${ws}\n${b.idempotency_key}`)) return this.json(res, 200, account)
    this.testMoneyKeys.add(`${ws}\n${b.idempotency_key}`)
    account.test_minor += b.amount_minor ?? 0
    account.balance_minor += b.amount_minor ?? 0
    this.line(ws, account, 'payment_in', b.amount_minor ?? 0)
    return this.json(res, 201, account)
  }

  /** B30.137 — `ulxc` credited to workspace `ws` as one purchase row tagged with `metadata`: its credit balance after it. */
  creditLXC: (ws: string, ulxc: number, metadata: Record<string, unknown>) => number = () => 0

  /**
   * B30.137 — Lens B30.25: POST /v1/money/credits {amount_minor, currency, funding, idempotency_key}: the company's open account in
   * the currency buys credits at list, once a key; more than it holds is refused 409 and moves nothing.
   */
  private async buyCredits(req: IncomingMessage, res: ServerResponse, ws: string): Promise<void> {
    const b = await this.body<{ amount_minor?: number; currency?: string; funding?: string; idempotency_key?: string }>(req)
    const currency = (b.currency ?? '').trim().toUpperCase()
    const amount = b.amount_minor ?? 0
    const funding = b.funding || 'test'
    const key = String(req.headers['idempotency-key'] ?? '') || (b.idempotency_key ?? '')
    if (!CURRENCIES.includes(currency)) return this.json(res, 400, { error: `economy: invalid credit purchase: credits are bought from an account in GBP, EUR or USD, not "${currency}"` })
    if (!Number.isInteger(amount) || amount <= 0) return this.json(res, 400, { error: 'economy: invalid credit purchase: amount_minor is a positive number of pence or cents' })
    if (key.trim() === '') return this.json(res, 400, { error: 'economy: invalid credit purchase: a purchase needs an idempotency_key' })
    if (funding !== 'test') return this.json(res, 403, { error: 'economy: Accounts in pounds, euros, dollars and USDC is not cleared for live money' })
    const made = this.creditPurchases.get(`${ws}\n${key}`)
    if (made !== undefined && (made.amount_minor !== amount || made.currency !== currency)) {
      return this.json(res, 409, { error: 'economy: this idempotency key was used for a different purchase' })
    }
    const account = (this.accounts.get(ws) ?? []).find((a) => a.purpose === 'company' && a.currency === currency && a.status === 'open')
    if (made !== undefined && account !== undefined && this.broken('credits-replay-twice')) {
      account.test_minor -= amount
      account.balance_minor -= amount
      this.line(ws, account, 'credit_purchase', -amount, made.entry_id)
      made.balance_ulxc = this.creditLXC(ws, made.credits_ulxc, { funding, money_entry_id: made.entry_id, amount_minor: amount, currency })
    }
    if (made !== undefined) return this.json(res, 201, made)
    if (account === undefined) return this.json(res, 404, { error: `economy: no such money account: the company has no open ${currency} account` })
    if (account.test_minor < amount) {
      return this.json(res, 409, { error: `economy: the account holds ${money(account.test_minor, currency)} of test money, and these credits cost ${money(amount, currency)}` })
    }
    const entry = `me_${randomUUID()}`
    if (!this.broken('credits-undebited')) {
      account.test_minor -= amount
      account.balance_minor -= amount
      this.line(ws, account, 'credit_purchase', -amount, entry)
    }
    const credits = amount * CREDIT_ULXC_PER_MINOR[currency]
    const balance = this.creditLXC(ws, credits, { funding, money_entry_id: entry, amount_minor: amount, currency })
    const out = { entry_id: entry, account_id: account.id, amount_minor: amount, currency, funding, idempotency_key: key, credits_ulxc: credits, balance_ulxc: balance }
    this.creditPurchases.set(`${ws}\n${key}`, out)
    return this.json(res, 201, out)
  }

  /** B61.67 — `ws`'s open accounts, the company's and its agents', as Instant transfer sends from and to them (stub-launch.ts). */
  accountsOf(ws: string): Account[] {
    return this.accounts.get(ws) ?? []
  }

  /**
   * B61.67 — Lens B61.66: POST /v1/money/accounts/{id}/funding {direction, amount_minor, idempotency_key}: the owner moves test
   * money now between the company's account and agent account `id` in its currency, once a key; more than the side it leaves
   * holds is refused 409 and moves nothing.
   */
  private async agentFunding(req: IncomingMessage, res: ServerResponse, ws: string, id: string): Promise<void> {
    const b = await this.body<{ direction?: string; amount_minor?: number; idempotency_key?: string }>(req)
    const accounts = this.accounts.get(ws) ?? []
    const agent = accounts.find((a) => a.id === id && a.purpose === 'agent')
    const company = accounts.find((a) => a.purpose === 'company' && a.currency === agent?.currency)
    if (agent === undefined || company === undefined) return this.json(res, 404, { error: 'economy: no such money account' })
    const amount = b.amount_minor ?? 0
    if ((b.direction !== 'to_agent' && b.direction !== 'to_company') || !Number.isInteger(amount) || amount <= 0 || !b.idempotency_key) {
      return this.json(res, 400, { error: 'economy: invalid agent funding: direction is to_agent or to_company, with a positive amount_minor and an idempotency_key' })
    }
    const [from, to] = b.direction === 'to_agent' ? [company, agent] : [agent, company]
    const out = () => ({ direction: b.direction, currency: agent.currency, amount_minor: amount, company_account_id: company.id, agent_account_id: agent.id,
      agent_id: agent.agent_id, company_balance_minor: company.test_minor, agent_balance_minor: agent.test_minor })
    if (this.testMoneyKeys.has(`${ws}\nfunding\n${b.idempotency_key}`)) return this.json(res, 201, out())
    if (from.test_minor < amount) return this.json(res, 409, { error: `economy: not enough to move: the account holds ${from.test_minor} of test money` })
    this.testMoneyKeys.add(`${ws}\nfunding\n${b.idempotency_key}`)
    for (const [a, by] of [[from, -amount], [to, amount]] as const) {
      a.test_minor += by
      a.balance_minor += by
      this.line(ws, a, b.direction === 'to_agent' ? 'agent_funding' : 'agent_funding_back', by)
    }
    return this.json(res, 201, out())
  }

  /** B17.592 — Lens B28.311's end-date sweep: each of the agent's currency accounts back to the company's in its currency, one agent_funding_back each. */
  sweepAgentAccounts(ws: string, agentID: string): void {
    const accounts = this.accounts.get(ws) ?? []
    for (const agent of accounts.filter((a) => a.purpose === 'agent' && a.agent_id === agentID && a.test_minor > 0)) {
      const company = accounts.find((a) => a.purpose === 'company' && a.currency === agent.currency)
      if (company === undefined) continue
      const amount = agent.test_minor
      for (const [a, by] of [[agent, -amount], [company, amount]] as const) {
        a.test_minor += by
        a.balance_minor += by
        this.line(ws, a, 'agent_funding_back', by)
      }
    }
  }

  /**
   * B17.595 — Lens B28.345's CreateSandboxAgent, for agent `agentID` the desk's caller just made: the company's and the agent's
   * accounts in `currency` (opened when there are none), `amount` of test money in from the Test partner to the company's, then
   * on to the agent's, so only the agent's test balance ends up changed. STUB_BREAK=sandbox-live is a Lens that moves it as live
   * money instead. The agent's account, as it is after.
   */
  sandboxMoney(ws: string, agentID: string, currency: string, amount: number): Account {
    const open = (agent: string): Account => {
      const accounts = this.accounts.get(ws) ?? []
      const had = accounts.find((a) => a.currency === currency && (agent === '' ? a.purpose === 'company' : a.agent_id === agent))
      if (had !== undefined) return had
      const company = accounts.find((a) => a.currency === currency && a.purpose === 'company')
      const a: Account = { id: `macc_${randomUUID()}`, workspace_id: ws, ...(agent === '' ? {} : { agent_id: agent, parent_account_id: company?.id }), currency,
        purpose: agent === '' ? 'company' : 'agent', status: 'open', name: `${currency} account`, balance_minor: 0, test_minor: 0, live_minor: 0, created_at: new Date().toISOString() }
      this.accounts.set(ws, [...accounts, a])
      return a
    }
    const company = open('')
    const agent = open(agentID)
    const funding = this.broken('sandbox-live') ? 'live' : 'test'
    const [paidIn, moved] = [`me_${randomUUID()}`, `me_${randomUUID()}`]
    for (const [a, by, kind, entry] of [[company, amount, 'payment_in', paidIn], [company, -amount, 'agent_funding', moved], [agent, amount, 'agent_funding', moved]] as const) {
      if (funding === 'live') a.live_minor += by
      else a.test_minor += by
      a.balance_minor += by
      this.line(ws, a, kind, by, entry, { funding })
    }
    return agent
  }

  /** B30.138 — the allowance routes (Lens B30.27's money_allowances_handler.go), on the owner's key: true when `path` was one of them. */
  private async allowanceRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    const list = this.allowances.get(ws) ?? []
    if (path === '/v1/money/allowances' && req.method === 'GET') {
      const agent = new URL(req.url ?? '/', 'http://stub').searchParams.get('agent_id') ?? ''
      return this.json(res, 200, { allowances: list.filter((a) => agent === '' || a.agent_id === agent) }), true
    }
    if (path === '/v1/money/allowances' && req.method === 'PUT') {
      const b = await this.body<Partial<StubAllowance>>(req)
      const currency = (b.currency ?? '').trim().toUpperCase()
      const funding = b.funding || 'test'
      const amount = b.amount_minor ?? 0
      const day = b.day_of_month ?? 0
      if (!['GBP', 'EUR', 'USD'].includes(currency)) return this.json(res, 400, { error: `economy: invalid allowance: an allowance is in GBP, EUR or USD, not "${currency}"` }), true
      if (!Number.isInteger(amount) || amount <= 0) return this.json(res, 400, { error: 'economy: invalid allowance: the amount must be above zero' }), true
      if (!Number.isInteger(day) || day < 1 || day > 28) return this.json(res, 400, { error: `economy: invalid allowance: the day of the month is 1 to 28, not ${day}` }), true
      if (funding !== 'test') return this.json(res, 403, { error: 'economy: Accounts in pounds, euros, dollars and USDC is not cleared for live money' }), true
      const accounts = this.accounts.get(ws) ?? []
      const open = (purpose: string) => accounts.some((a) => a.currency === currency && a.purpose === purpose && a.status === 'open' && (purpose === 'company' || a.agent_id === b.agent_id))
      if (!open('company') || !open('agent')) return this.json(res, 409, { error: `economy: no such money account: open the company's and the agent's ${currency} accounts first` }), true
      const next = nextAllowanceDay(lensNow(), day).toISOString()
      let a = list.find((x) => x.agent_id === b.agent_id && x.currency === currency)
      if (a === undefined) {
        a = { id: `mal_${randomUUID()}`, workspace_id: ws, agent_id: b.agent_id ?? '', currency, amount_minor: amount, day_of_month: day, sweep_back: b.sweep_back === true,
          funding, next_run_at: next, created_at: new Date().toISOString() }
        this.allowances.set(ws, [...list, a])
      } else {
        if (a.day_of_month !== day || a.stopped_at !== undefined) a.next_run_at = next
        Object.assign(a, { amount_minor: amount, day_of_month: day, sweep_back: b.sweep_back === true, funding })
        delete a.stopped_at
      }
      return this.json(res, 200, a), true
    }
    const m = /^\/v1\/money\/allowances\/([^/]+)(\/runs)?$/.exec(path)
    if (m === null) return false
    const a = list.find((x) => x.id === m[1])
    if (m[2] === '/runs' && req.method === 'GET') {
      return a === undefined ? this.json(res, 404, { error: 'economy: no such allowance' }) : this.json(res, 200, { runs: this.allowanceRuns.get(a.id) ?? [] }), true
    }
    if (m[2] !== undefined || req.method !== 'DELETE') return false
    if (a === undefined) return this.json(res, 404, { error: 'economy: no such allowance' }), true
    a.stopped_at ??= new Date().toISOString()
    return res.writeHead(204).end(), true
  }

  /**
   * B30.138 — Lens's RunMoneyAllowances at `now`: each allowance due runs its latest month due once (a month that has a run is not run
   * again), sweeping back what the agent's account holds when sweep_back is on, then paying the agent's account the amount from the
   * company's, or refusing the month when the company's holds less; either way it next runs a month on.
   */
  tickAllowances(now = lensNow()): void {
    for (const [ws, list] of this.allowances) {
      for (const a of list) {
        if (a.stopped_at !== undefined || Date.parse(a.next_run_at) > now) continue
        let due = new Date(a.next_run_at)
        while (monthOn(due).getTime() <= now) due = monthOn(due)
        const period = due.toISOString().slice(0, 7)
        const runs = this.allowanceRuns.get(a.id) ?? []
        if (!runs.some((r) => r.period === period) || this.broken('allowance-twice')) this.allowanceRuns.set(a.id, [this.payAllowance(ws, a, period), ...runs])
        a.next_run_at = monthOn(due).toISOString()
      }
    }
  }

  /** B30.138 — one month of allowance `a` (Lens's payMoneyAllowance): the sweep back, then the allowance paid in, each an entry on both accounts. */
  private payAllowance(ws: string, a: StubAllowance, period: string): StubAllowanceRun {
    const run: StubAllowanceRun = { allowance_id: a.id, period, swept_minor: 0, funded_minor: 0, status: 'refused', created_at: new Date().toISOString() }
    const accounts = this.accounts.get(ws) ?? []
    const company = accounts.find((x) => x.currency === a.currency && x.purpose === 'company' && x.status === 'open')
    const agent = accounts.find((x) => x.currency === a.currency && x.purpose === 'agent' && x.agent_id === a.agent_id && x.status === 'open')
    if (company === undefined || agent === undefined) return { ...run, detail: `the company's or the agent's ${a.currency} account is not open` }
    const move = (from: Account | undefined, to: Account, amount: number, kind: string): string => {
      const entry = `me_${randomUUID()}`
      for (const [x, by] of [[from, -amount], [to, amount]] as const) {
        if (x === undefined) continue
        x.test_minor += by
        x.balance_minor += by
        this.line(ws, x, kind, by, entry)
      }
      return entry
    }
    if (a.sweep_back && agent.test_minor > 0) {
      run.swept_minor = agent.test_minor
      run.sweep_entry_id = move(agent, company, agent.test_minor, 'allowance_sweep')
    }
    if (company.test_minor < a.amount_minor) {
      return { ...run, detail: `the company's ${a.currency} account holds ${money(company.test_minor, a.currency)}, less than the allowance of ${money(a.amount_minor, a.currency)}` }
    }
    run.fund_entry_id = move(this.broken('allowance-unfunded') ? undefined : company, agent, a.amount_minor, 'allowance')
    return { ...run, status: 'funded', funded_minor: a.amount_minor }
  }

  /** B17.615 — whether workspace `ws` accepted `capability`'s terms (stub-terms.ts), as Lens's terms gate asks. */
  termsAccepted: (ws: string, capability: string) => boolean = () => true

  /** B56.28 — each posting as a statement line, for an account statement kept elsewhere (stub-launch.ts). */
  onLine: (accountID: string, l: { entry_id: string; line: number; at: string; kind: string; amount_minor: number; funding: string; state: string; partner_ref?: string; counterparty?: string }) => void = () => {}

  /** B48.27 — a line on `account`'s wallet ledger, as Lens's wallet activity reads its postings. */
  /** B30.139 — the agent's open account in `currency`, which its card may draw on (Lens B30.30). */
  agentAccount(ws: string, agentID: string, currency: string): Account | undefined {
    return (this.accounts.get(ws) ?? []).find((x) => x.purpose === 'agent' && x.agent_id === agentID && x.currency === currency.toUpperCase() && x.status === 'open')
  }

  /** B17.560 — the payment agent `agentID` made under idempotency key `key` (Lens B61.18), if it made one. */
  agentPaymentUnder(ws: string, agentID: string, key: string): object | undefined {
    return key === '' ? undefined : this.agentPayments.get(`${ws}\n${agentID}\n${key}`)
  }

  /**
   * B17.560 — Lens B61.18's PayAgentMoney once the rules allowed it: one agent_payment money entry from agent `fromAgent`'s open
   * account in `currency`, −amount, into agent `toAgent`'s, +amount, a line on each statement. A payee with no account in the
   * currency is refused 409, as is more than the payer's account holds.
   */
  agentPayment(ws: string, fromAgent: string, toWs: string, toAgent: string, amount: number, currency: string, memo: string, key: string): [number, object] {
    const from = this.agentAccount(ws, fromAgent, currency)
    const to = this.agentAccount(toWs, toAgent, currency)
    if (from === undefined) return [404, { error: 'economy: no such money account' }]
    if (to === undefined) return [409, { error: 'economy: the agent paid has no account in this currency' }]
    if (from.test_minor < amount) return [409, { error: `economy: the agent's account holds ${money(from.test_minor, currency)}` }]
    const entry = `me_${randomUUID()}`
    for (const [account, by, at] of [[from, -amount, ws], [to, amount, toWs]] as const) {
      account.test_minor += by
      account.balance_minor += by
      this.line(at, account, 'agent_payment', by, entry)
    }
    const out = { id: entry, workspace_id: ws, from_agent_id: fromAgent, from_account_id: from.id, to_workspace_id: toWs, to_agent_id: toAgent,
      to_account_id: to.id, amount_minor: amount, currency, funding: 'test', memo, idempotency_key: key, created_at: new Date().toISOString() }
    if (key !== '') this.agentPayments.set(`${ws}\n${fromAgent}\n${key}`, out)
    return [200, out]
  }

  /** B30.139 — `amount` onto agent account `account` as a card's money entry of `kind` (card_hold, card_charge), its line on the statement. */
  cardPosting(ws: string, account: Account, kind: string, amount: number): void {
    account.test_minor += amount
    account.balance_minor += amount
    this.line(ws, account, kind, amount, `me_${randomUUID()}`)
  }

  private line(ws: string, account: Account, kind: string, amount: number, entryID?: string, ref: { partner_ref?: string; counterparty?: string; funding?: string } = {}): void {
    const at = new Date().toISOString()
    this.lines.set(ws, [{ account_id: account.id, ...(account.agent_id === undefined ? {} : { agent_id: account.agent_id }), currency: account.currency, kind,
      amount_minor: amount, at, ...(entryID === undefined ? {} : { entry_id: entryID }), ...ref }, ...(this.lines.get(ws) ?? [])])
    this.onLine(account.id, { entry_id: entryID ?? `me_${randomUUID()}`, line: 1, at, kind, amount_minor: amount, funding: 'test', state: 'completed', ...ref })
  }

  /** B56.28 — account `id`'s postings as statement lines, oldest first, test money unless a line says live (B17.595). */
  statementLines(ws: string, id: string): { entry_id: string; line: number; at: string; kind: string; amount_minor: number; funding: string; state: string; partner_ref?: string; counterparty?: string }[] {
    return (this.lines.get(ws) ?? []).filter((l) => l.account_id === id).reverse()
      .map((l, i) => ({ entry_id: l.entry_id ?? `me_line_${i}`, line: 1, at: l.at, kind: l.kind, amount_minor: l.amount_minor, funding: l.funding ?? 'test', state: 'completed',
        ...(l.partner_ref === undefined ? {} : { partner_ref: l.partner_ref }), ...(l.counterparty === undefined ? {} : { counterparty: l.counterparty }) }))
  }

  /** B56.28 — GET /v1/money/accounts/{id}/statement: `id`'s postings (statementLines). */
  private statement(res: ServerResponse, ws: string, id: string): void {
    const account = (this.accounts.get(ws) ?? []).find((a) => a.id === id)
    if (account === undefined) return this.json(res, 404, { error: 'economy: no such money account' })
    return this.json(res, 200, { workspace_id: ws, account_id: id, currency: account.currency, lines: this.statementLines(ws, id) })
  }

  /** B48.27 — GET …/agents/{id}/wallet/activity: `agentID`'s wallet lines, newest first. */
  walletActivity(ws: string, agentID: string): { lines: unknown[] } {
    return { lines: (this.lines.get(ws) ?? []).filter((l) => l.agent_id === agentID) }
  }

  /** B48.27 — POST /v1/money/payees/{id}/address-proof {signature}: the owner proves, once, that they hold the payee address's key. */
  private async addressProof(req: IncomingMessage, res: ServerResponse, ws: string, payee: Payee | undefined): Promise<void> {
    if (payee === undefined) return this.json(res, 404, { error: 'economy: no such payee' })
    const address = typeof payee.address === 'string' ? payee.address.toLowerCase() : ''
    if (address === '') return this.json(res, 400, { error: `economy: invalid payee: ${payee.name} is paid at a bank, not at an address` })
    const { signature } = await this.body<{ signature?: string }>(req)
    const msg = proofMessage(ws, address)
    if (signerOf(msg, signature ?? '') !== address) return this.json(res, 403, { error: `economy: the signature is not the payee's address signing its proof message: sign "${msg}"` })
    this.proved.add(`${ws}\n${address}`)
    return this.json(res, 200, { proved: true })
  }

  /** B30.127 — an agent's payment out judged by its rules at `valueULXC` (stub-bank.ts): a refusal, or undefined to pay it. */
  judgeAgentPayment: (ws: string, agentID: string, valueULXC: number, fingerprint: string, memo: string, payee?: { id: string; name: string }) =>
    { status: number; error: string } | undefined = () => undefined

  /**
   * B48.27 — POST /v1/money/payments on agent `agentID`'s own key: paid from its wallet in the currency. B30.127: or from its own
   * account `account_id`; a GBP payment judged first by its rules, as Lens's PayOutside judges it.
   */
  async agentPay(req: IncomingMessage, res: ServerResponse, ws: string, agentID: string): Promise<void> {
    const b = await this.body<{ payee_id?: string; amount_minor?: number; currency?: string; reference?: string; idempotency_key?: string; account_id?: string }>(req)
    const key = String(req.headers['idempotency-key'] ?? b.idempotency_key ?? '')
    const currency = (b.currency ?? '').toUpperCase()
    const own = (this.accounts.get(ws) ?? []).find((a) => a.id === b.account_id && a.agent_id === agentID)
    if (b.account_id && own === undefined) return this.json(res, 404, { error: 'economy: no such money account' })
    const account = own ?? this.wallet(ws, agentID, currency)
    const amount = b.amount_minor ?? 0
    const perMinor = ULXC_PER_MINOR[currency]
    if (perMinor !== undefined && amount > 0 && !(this.payments.get(ws) ?? []).some((p) => p.idempotency_key === key)) {
      const fingerprint = ['payment_out', agentID, account.id, b.payee_id ?? '', amount, currency, 'test', b.reference ?? ''].join('\0')
      const payee = (this.payees.get(ws) ?? []).find((x) => x.id === b.payee_id)
      const refused = this.judgeAgentPayment(ws, agentID, amount * perMinor, fingerprint, `${money(amount, currency)} to ${payee?.name ?? 'a payee'} (test money) — ${b.reference ?? ''}`,
        payee === undefined ? undefined : { id: payee.id, name: payee.name })
      if (refused !== undefined) {
        if (this.broken('payment-above-moved') && /approv/.test(refused.error)) {
          account.test_minor -= amount
          account.balance_minor -= amount
          this.line(ws, account, 'payment_out_hold', -amount)
        }
        return this.json(res, refused.status, { error: refused.error })
      }
    }
    const p = this.pay(ws, this.payees.get(ws) ?? [], { ...b, idempotency_key: key, account_id: account.id })
    return 'error' in p ? this.json(res, p.status, { error: p.error }) : this.json(res, 201, p)
  }

  /**
   * B30.132 — one tick of a standing order (Lens B30.18): a payment out from agent `agentID`'s own account in the currency, judged
   * by its rules as agentPay judges one, under the tick's key, so a tick run twice pays once. STUB_BREAK=standing-order-unrecorded
   * takes the amount from the account and makes no payment, answering a payment id nothing has.
   */
  standingOrderTick(ws: string, agentID: string, b: { payee_id: string; amount_minor: number; currency: string; reference: string; idempotency_key: string }): Payment | { status: number; error: string } {
    const account = (this.accounts.get(ws) ?? []).find((a) => a.agent_id === agentID && a.currency === b.currency)
    if (account === undefined) return { status: 404, error: `economy: no such money account: no ${b.currency} account to pay from` }
    const again = (this.payments.get(ws) ?? []).find((p) => p.idempotency_key === b.idempotency_key)
    if (again !== undefined) return again
    const perMinor = ULXC_PER_MINOR[b.currency]
    if (perMinor !== undefined) {
      const fingerprint = ['payment_out', agentID, account.id, b.payee_id, b.amount_minor, b.currency, 'test', b.reference].join('\0')
      const payee = (this.payees.get(ws) ?? []).find((x) => x.id === b.payee_id)
      const refused = this.judgeAgentPayment(ws, agentID, b.amount_minor * perMinor, fingerprint, `${money(b.amount_minor, b.currency)} to ${payee?.name ?? 'a payee'} (test money) — ${b.reference}`)
      if (refused !== undefined) return refused
    }
    if (this.broken('standing-order-unrecorded')) {
      account.test_minor -= b.amount_minor
      account.balance_minor -= b.amount_minor
      this.line(ws, account, 'payment_out_hold', -b.amount_minor)
      return { id: `mpay_${randomUUID()}`, workspace_id: ws, account_id: account.id, payee_id: b.payee_id, payee_name: '', amount_minor: b.amount_minor, currency: b.currency,
        funding: 'test', reference: b.reference, idempotency_key: b.idempotency_key, status: 'completed', created_at: new Date().toISOString() }
    }
    return this.pay(ws, this.payees.get(ws) ?? [], { ...b, account_id: account.id })
  }

  /** B30.127 — payment `p` as the Test partner has it now: a completed one whose minor units end in 14 came back, its money in the account again. */
  /**
   * B30.148 — `p`'s entry as Lens's movements post it: the `debit` out of the hold and the amount and the partner's cost to the
   * partner, the fee to revenue, and an international payment's arrival in its currency in from the conversion account and out
   * through the payments account.
   */
  private post(p: Payment, debit: number, quote: IntlQuote | undefined): void {
    const fee = quote?.fee_minor ?? 0
    const toPartner = p.amount_minor + (quote?.partner_cost_minor ?? 0)
    const unposted = this.broken('intl-fee-unposted') ? fee : 0
    const at = (purpose: string, currency: string, route = '') => `ma_${purpose}_${route}${currency.toLowerCase()}_${p.workspace_id}`
    const postings: EntryPosting[] = [{ account_id: at('hold', p.currency), purpose: 'hold', amount_minor: -(debit - unposted), currency: p.currency },
      { account_id: at('partner', p.currency), purpose: 'partner', amount_minor: toPartner, currency: p.currency }]
    if (fee - unposted > 0) postings.push({ account_id: at('revenue', p.currency), purpose: 'revenue', amount_minor: fee - unposted, currency: p.currency })
    if (quote !== undefined) {
      postings.push({ account_id: at('partner', quote.arrives_currency, 'conversion_'), purpose: 'partner', amount_minor: -quote.arrives_minor, currency: quote.arrives_currency },
        { account_id: at('partner', quote.arrives_currency, 'payments_'), purpose: 'partner', amount_minor: quote.arrives_minor, currency: quote.arrives_currency })
    }
    p.entry_id = `me_${randomUUID()}`
    this.entries.set(p.id, { entry_id: p.entry_id, created_at: p.created_at, postings })
  }

  private refresh(ws: string, p: Payment): void {
    if (p.status !== 'completed' || p.amount_minor % 100 !== 14) return
    const account = (this.accounts.get(ws) ?? []).find((a) => a.id === p.account_id)
    p.status = 'returned'
    if (account === undefined) return
    account[p.funding === 'live' ? 'live_minor' : 'test_minor'] += p.amount_minor
    account.balance_minor += p.amount_minor
    this.line(ws, account, 'payment_out_returned', p.amount_minor)
  }

  /** B40.29 — one payment out of an approved request's item, from `agentID`'s account in its currency (the company's for ''). */
  payItem(ws: string, agentID: string, b: { payee_id: string; amount_minor: number; currency: string; reference: string; idempotency_key: string }): Payment | { status: number; error: string } {
    const account = (this.accounts.get(ws) ?? []).find((a) => a.currency === b.currency && (a.agent_id ?? '') === agentID)
    return this.pay(ws, this.payees.get(ws) ?? [], { ...b, account_id: account?.id ?? 'none' })
  }

  /** B30.17 — one payment out, as a payment or (B30.96) a payout row makes it: each refusal as Lens words it; only compliance-live-paid moves live money. */
  private pay(ws: string, payees: Payee[], b: OwnerPayment, localFee = 0): Payment | { status: number; error: string } {
    const accounts = this.accounts.get(ws) ?? []
    const payments = this.payments.get(ws) ?? []
    const currency = (b.currency ?? '').toUpperCase()
    const funding = b.funding === 'live' ? 'live' : 'test'
    const amount = b.amount_minor ?? 0
    if (!b.payee_id || !b.idempotency_key || amount <= 0 || ![...CURRENCIES, 'USDC'].includes(currency)) {
      return { status: 400, error: 'economy: invalid payment: a payment names its payee, a positive amount_minor in GBP, EUR or USD and an idempotency key' }
    }
    const again = payments.find((p) => p.idempotency_key === b.idempotency_key)
    if (again !== undefined) return again
    // B30.96 — account_id names the account; else the company's in the currency (Lens's payingAccount).
    const account = accounts.find((a) => (b.account_id ? a.id === b.account_id : a.currency === currency && a.purpose === 'company'))
    if (account === undefined || account.currency !== currency) return { status: 404, error: `economy: no such money account: no ${currency} account to pay from — open one at /v1/money/accounts` }
    const payee = payees.find((x) => x.id === b.payee_id)
    if (payee === undefined) return { status: 404, error: 'economy: no such payee' }
    const address = typeof payee.address === 'string' ? payee.address.toLowerCase() : ''
    if ((currency === 'USDC') !== (address !== '')) return { status: 400, error: 'economy: invalid payment: USDC is paid to an address, and an address only in USDC' }
    if (payee.needs_confirmation) return { status: 409, error: `economy: the payee is not confirmed: ${payee.name}'s name was a ${payee.check.replace('_', ' ')} — confirm it with a passkey first` }
    const held = this.cases.find((c) => c.subject_id === payee.id && c.status === 'held')
    if (held !== undefined) return { status: 403, error: `${HELD} (compliance case ${held.id})` }
    const cooling = payee.cooling_off_until !== undefined && Date.parse(payee.cooling_off_until) > Date.now()
    if (cooling && amount > 100_000 && !this.broken('cooling-off-skipped')) {
      return { status: 409, error: `economy: a payment of more than 1,000 to a payee saved less than 24 hours ago waits until ${payee.cooling_off_until}, ` +
        `or until the owner confirms with a passkey that they called ${payee.name} on a number they already had` }
    }
    if (typeof payee.held_until === 'string' && Date.parse(payee.held_until) > Date.now() && !this.broken('details-hold-skipped')) {
      return { status: 409, error: `economy: this payee's bank details changed less than 24 hours ago, so payments to it are held until ${payee.held_until}. ${DETAILS_NOTICE}` }
    }
    let travelRule: Record<string, string> | undefined
    if (address !== '') {
      if (address === FLAGGED_ADDRESS && !this.broken('address-unscreened')) return { status: 403, error: `screening: refused — ${address} is flagged: mixer` }
      const paid = payments.filter((x) => x.address === address && x.status !== 'failed').reduce((n, x) => n + x.amount_minor, 0)
      if (address === VASP_ADDRESS) travelRule = { status: 'sent', vasp: 'Test Exchange', provider_ref: `trt_${randomUUID()}` }
      else if (paid + amount > 1_000_000000 && !this.proved.has(`${ws}\n${address}`) && !this.broken('self-hosted-unproved')) {
        const msg = proofMessage(ws, address)
        return { status: 409, error: `economy: more than 1,000 USDC in all to a self-hosted address waits until the owner proves, once, that they hold its key: ` +
          `sign "${msg}" with ${address}'s key (personal_sign) and POST the signature to /v1/money/payees/${payee.id}/address-proof` }
      } else travelRule = { status: 'self_hosted' }
    }
    // B30.135 — a payee whose account is in another currency is paid only at a quote of exactly this payment, its total leaving the account.
    let quote: IntlQuote | undefined
    if (address === '' && payeeCurrency(payee) !== currency) {
      if (!b.quote_id) {
        return { status: 400, error: `economy: invalid payment: ${payee.name}'s account is in ${payeeCurrency(payee)}: an international payment is made at a quote. ` +
          'POST /v1/money/payments/quote first, then pay with its quote_id' }
      }
      quote = this.quotes.get(b.quote_id)
      if (quote === undefined || quote.workspace_id !== ws) return { status: 409, error: 'economy: no such quote, or it has expired or is for another payment' }
      if (quote.account_id !== account.id || quote.payee_id !== payee.id || quote.amount_minor !== amount || quote.currency !== currency || quote.funding !== funding) {
        return { status: 409, error: `economy: no such quote, or it has expired or is for another payment: quote ${quote.id} priced ${money(quote.amount_minor, quote.currency)} to ${quote.payee_name} from ${quote.account_id}` }
      }
      if (Date.parse(quote.expires_at) <= Date.now()) return { status: 409, error: `economy: no such quote, or it has expired or is for another payment: quote ${quote.id} expired at ${quote.expires_at}. Ask for a new one` }
    }
    const debit = quote === undefined || this.broken('intl-fee-off-ledger') ? amount + localFee : quote.total_minor
    const holds = funding === 'live' ? account.live_minor : account.test_minor
    if (holds < debit && !(funding === 'live' && this.broken('compliance-live-paid'))) {
      return { status: 409, error: `economy: insufficient funds: the account holds ${money(holds, currency)} of ${funding} money, and this payment is ${money(debit, currency)}` }
    }
    const refused = amount % 100 === 13
    // B57.87 — STUB_BREAK=payment-account-unmoved lists the payment and takes nothing from the account.
    if ((!refused || this.broken('refused-payment-held')) && !this.broken('payment-account-unmoved')) {
      account[funding === 'live' ? 'live_minor' : 'test_minor'] -= debit
      account.balance_minor -= debit
      this.line(ws, account, 'payment_out_hold', -debit)
    }
    const p: Payment = { id: `mpay_${randomUUID()}`, workspace_id: ws, account_id: account.id, payee_id: payee.id, payee_name: payee.name, amount_minor: amount, currency,
      funding, reference: b.reference ?? '', idempotency_key: b.idempotency_key, status: refused ? 'failed' : 'completed', created_at: new Date().toISOString(),
      ...(address === '' ? {} : { address, travel_rule: travelRule }),
      ...(localFee > 0 ? { fee_minor: localFee } : {}),
      ...(quote === undefined ? {} : { quote_id: quote.id, partner_cost_minor: quote.partner_cost_minor, fee_minor: quote.fee_minor, arrives_minor: quote.arrives_minor,
        arrives_currency: quote.arrives_currency, rate: quote.rate }) }
    if (p.status === 'completed' && address === '') this.post(p, debit, quote)
    this.payments.set(ws, [p, ...payments])
    if (p.status === 'completed' && address === '' && !this.broken('payment-account-unmoved')) this.monitor(ws, account, p)
    return p
  }

  /**
   * B30.96 — mandates on an agent's account (Lens B30.19): granted, listed, revoked. Pulls are not served here. B55.56: the
   * owner's grant comes as {grant, assertion} (or the grant alone) and, once the workspace has a passkey, is made only with
   * an assertion over POST /v1/money/mandates/challenge's challenge for exactly that grant; a requested mandate is approved
   * the same way, over its own challenge, or declined. B17.559: an agent's own key (`asker`) only asks, for its own account:
   * the mandate is requested and pulls nothing until the owner approves it. A Talyvor company pulls on its own key.
   */
  private async mandateRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string, payees: Payee[], asker = ''): Promise<boolean> {
    if (asker === '' && await this.companyPull(req, res, ws, path)) return true
    const list = this.mandates.get(ws) ?? []
    if (path === '/v1/money/mandates' && req.method === 'GET') {
      const status = new URL(req.url ?? '/', 'http://stub').searchParams.get('status') ?? ''
      return this.json(res, 200, { granted: list.filter((m) => status === '' || m.status === status).map(({ workspace_id: _w, ...m }) => ({ workspace_id: ws, ...m })), received: [] }), true
    }
    const signed = (key: string, a: Assertion | undefined) => this.passkeys(ws).length === 0 ? undefined : a === undefined ? MANDATE_UNSIGNED : this.refused(ws, key, a)
    if (path === '/v1/money/mandates/challenge' && req.method === 'POST') {
      const b = await this.body<{ grant?: MandateGrant; mandate_id?: string }>(req)
      const c = randomBytes(32).toString('base64url')
      this.challenges.set(b.mandate_id ? `mandate-approve:${b.mandate_id}` : grantKey(b.grant ?? {}), c)
      return this.json(res, 200, { challenge: c, allow_credentials: this.passkeys(ws).map((k) => k.credential_id), user_verification: 'required' }), true
    }
    const decide = /^\/v1\/money\/mandates\/([^/]+)\/(approve|decline)$/.exec(path)
    if (decide !== null && req.method === 'POST') {
      const m = list.find((x) => x.id === decide[1])
      if (m === undefined) return this.json(res, 404, { error: 'economy: no such mandate' }), true
      if (m.status !== 'requested') return this.json(res, 409, { error: `economy: the mandate is ${m.status}, not requested` }), true
      if (decide[2] === 'approve') {
        const refused = signed(`mandate-approve:${m.id}`, (await this.body<{ assertion?: Assertion }>(req)).assertion)
        if (refused !== undefined) return this.json(res, 403, { error: refused }), true
      }
      m.status = decide[2] === 'approve' ? 'active' : 'declined'
      return this.json(res, 200, m), true
    }
    if (path === '/v1/money/mandates' && req.method === 'POST') {
      const raw = await this.body<MandateGrant & { grant?: MandateGrant; assertion?: Assertion }>(req)
      const g = raw.grant ?? raw
      const refused = asker === '' ? signed(grantKey(g), raw.assertion) : undefined
      if (refused !== undefined) return this.json(res, 403, { error: refused }), true
      const bad = (msg: string) => this.json(res, 400, { error: `economy: invalid mandate: ${msg}` })
      const company = (g.payee_workspace_id ?? '').trim()
      const business = (g.payee_business_id ?? '').trim()
      if ((company === '') === (business === '')) return bad('name the payee: a Talyvor company by payee_workspace_id, or an outside business by payee_business_id'), true
      if (business !== '' && (g.payee_id ?? '') === '') return bad("an outside business's pulls are paid out to a saved payee: give payee_id"), true
      if (company === ws) return bad('an agent cannot grant its own company a mandate'), true
      const account = (this.accounts.get(ws) ?? []).find((a) => a.id === g.account_id && a.purpose === 'agent' && (asker === '' || a.agent_id === asker))
      if (account === undefined) return this.json(res, 404, { error: "economy: no such money account: a mandate is on an agent's account" }), true
      const pull = g.max_per_pull_minor ?? 0
      const month = g.max_per_month_minor ?? 0
      if (pull <= 0 || month <= 0 || month < pull) return bad('the maximum per pull and per month are positive, and the month is at least the pull'), true
      if (Number.isNaN(Date.parse(g.expires_at ?? '')) || Date.parse(g.expires_at ?? '') <= Date.now()) return bad('expires_at is a time still to come, RFC 3339'), true
      const payee = business === '' ? undefined : payees.find((p) => p.id === g.payee_id)
      if (business !== '' && payee === undefined) return this.json(res, 404, { error: 'economy: no such payee' }), true
      const m: StubMandate = { id: `mdt_${randomUUID()}`, workspace_id: ws, agent_id: account.agent_id ?? '', account_id: account.id, currency: account.currency,
        ...(company === '' ? { payee_business_id: business, payee_id: g.payee_id } : { payee_workspace_id: company }),
        ...(company === '' ? { hold_account_id: `macc_hold_${randomUUID()}` } : {}),
        // An agent's ask is named by its payee's own name, never the agent's words (Lens B50.42); the stub's company is named by its
        // id, as the stub's GET /v1/workspaces/{id}/name answers. STUB_BREAK=mandate-ask-payee-words keeps the agent's words.
        payee_name: (asker === '' || this.broken('mandate-ask-payee-words') ? (g.payee_name ?? '').trim() : '') || payee?.name || company, max_per_pull_minor: pull, max_per_month_minor: month, pulled_this_month_minor: 0,
        // STUB_BREAK=mandate-ask-active — an agent's ask is made active at once, with no owner's approval.
        expires_at: new Date(g.expires_at ?? '').toISOString(), status: asker === '' || this.broken('mandate-ask-active') ? 'active' : 'requested', created_at: new Date().toISOString() }
      this.mandates.set(ws, [m, ...list])
      if (business === '') return this.json(res, 201, m), true
      const key = `tlvm_${randomBytes(16).toString('hex')}`
      this.pullKeys.set(m.id, key)
      return this.json(res, 201, { ...m, pull_key: key }), true
    }
    const revoke = /^\/v1\/money\/mandates\/([^/]+)\/revoke$/.exec(path)
    if (revoke === null || req.method !== 'POST') return false
    const m = list.find((x) => x.id === revoke[1])
    if (m === undefined) return this.json(res, 404, { error: 'economy: no such mandate' }), true
    if (m.status !== 'active') return this.json(res, 409, { error: 'economy: the mandate is revoked' }), true
    Object.assign(m, { status: 'revoked', revoked_at: new Date().toISOString(), revoked_by: 'owner' })
    return this.json(res, 200, m), true
  }

  /** B41.1 — the bills inbox (Lens B41.101): an invoice read into one bill, matched to a saved payee or marked new_payee. */
  private async billRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string, payees: Payee[]): Promise<boolean> {
    const list = this.bills.get(ws) ?? []
    const shown = ({ digest: _, ...b }: (typeof list)[number]) => b
    if (path === '/v1/money/bills' && req.method === 'GET') return this.json(res, 200, { bills: list.map(shown) }), true
    if (path !== '/v1/money/bills' || req.method !== 'POST') return false
    // A photo arrives as its transcription, text/plain (Lens B41.101), its first line the supplier's.
    const text = (req.headers['content-type'] ?? '').startsWith('text/plain')
    if (!text && !(req.headers['content-type'] ?? '').startsWith('application/pdf')) return this.json(res, 415, { error: 'the stub reads PDF invoices and photo transcriptions only' }), true
    const doc = await this.read(req)
    const digest = createHash('sha256').update(doc).digest('hex')
    const lines = text ? doc.split(/\r?\n/) : [...doc.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, '$1'))
    const after = (label: RegExp) => lines.map((l) => label.exec(l)?.[1]?.trim()).find((v) => v !== undefined) ?? ''
    const supplier = (lines[0] ?? '').replace(/^From:\s*/i, '')
    const number = after(/^Invoice number:\s*(\S+)$/i).toUpperCase() // as Lens's money_bills.go reads it
    const had = list.find((b) => b.digest === digest || (number !== '' && b.invoice_number === number && String(b.supplier).toLowerCase() === supplier.toLowerCase()))
    if (had !== undefined && !this.broken('bill-duplicated')) return this.json(res, 200, shown(had)), true
    const amount = /^(GBP|EUR|USD) ([\d,]+)\.(\d{2})$/.exec(after(/^Total due:\s*(.+)$/i))
    const account = after(/^Account number:\s*(\d+)$/i)
    const byDetails = payees.find((p) => account !== '' && p.account_number === account)
    const payee = byDetails ?? payees.find((p) => supplier !== '' && p.name.toLowerCase() === supplier.toLowerCase())
    const match = payee === undefined ? 'new_payee' : byDetails !== undefined || account === '' || this.broken('bill-details-unflagged') ? 'matched' : 'bank_details_differ'
    const b = { id: `bill_${randomUUID()}`, workspace_id: ws, source: new URL(req.url ?? '/', 'http://stub').searchParams.get('source') || 'upload', supplier,
      invoice_number: number, amount_minor: amount ? Number(amount[2].replace(/,/g, '')) * 100 + Number(amount[3]) : 0, currency: amount?.[1] ?? '',
      due_date: after(/^Due date:\s*(\d{4}-\d{2}-\d{2})$/i), sort_code: after(/^Sort code:\s*([\d-]+)$/i).replace(/-/g, ''), account_number: account,
      ...(payee ? { payee_id: payee.id } : {}), payee_match: match, status: 'due', missing: [], created_at: new Date().toISOString(), digest }
    this.bills.set(ws, [...list, b])
    return this.json(res, 201, shown(b)), true
  }

  /** B30.96 — bulk payouts (Lens B30.21): a CSV or JSON rows validated row by row on upload, paid once on one approval. */
  private async payoutRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string, payees: Payee[]): Promise<boolean> {
    const list = this.batches.get(ws) ?? []
    const shown = (b: StubBatch, rows: boolean) => ({ ...b, rows: rows ? b.rows : undefined })
    if (path === '/v1/money/payouts' && req.method === 'GET') return this.json(res, 200, { payouts: list.map((b) => shown(b, false)) }), true
    if (path === '/v1/money/payouts' && req.method === 'POST') {
      let rows: StubRow[]
      let key = req.headers['idempotency-key']?.toString() ?? ''
      if ((req.headers['content-type'] ?? '').startsWith('text/csv')) {
        const lines = (await this.read(req)).split(/\r?\n/).filter((l) => l.trim() !== '')
        const head = (lines[0] ?? '').split(',').map((h) => h.trim().toLowerCase())
        const col = (name: string) => head.indexOf(name)
        if (lines.length < 2) return this.json(res, 400, { error: 'the CSV has a header row — payee_id,amount,currency,reference — and then a row per payment' }), true
        for (const want of ['payee_id', 'amount', 'currency']) {
          if (col(want) < 0 && !(want === 'payee_id' && col('payee') >= 0)) return this.json(res, 400, { error: `the CSV's header names payee_id, amount, currency and reference; "${want}" is missing` }), true
        }
        rows = lines.slice(1).map((l, i) => {
          const f = l.split(',').map((x) => x.trim())
          const at = (name: string) => (col(name) >= 0 ? (f[col(name)] ?? '') : '')
          const amount = at('amount')
          const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount)
          return { line: i + 2, payee_id: at('payee_id') || at('payee'), amount_minor: m === null ? 0 : Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')), fee_minor: 0,
            currency: at('currency').toUpperCase(), reference: at('reference'), status: 'valid',
            ...(m === null ? { detail: `amount "${amount}" is not a positive decimal amount with up to 2 decimal places, such as 12.34` } : {}) }
        })
      } else {
        const b = await this.body<{ rows?: Partial<StubRow>[]; idempotency_key?: string }>(req)
        key = key || (b.idempotency_key ?? '')
        rows = (b.rows ?? []).map((r, i) => ({ line: i + 1, payee_id: r.payee_id ?? '', amount_minor: r.amount_minor ?? 0, fee_minor: 0, currency: (r.currency ?? '').toUpperCase(), reference: r.reference ?? '', status: 'valid' }))
      }
      if (key === '') return this.json(res, 400, { error: 'economy: invalid payout batch: a batch has an idempotency key' }), true
      const again = list.find((b) => b.idempotency_key === key)
      if (again !== undefined) return this.json(res, 201, shown(again, true)), true
      if (rows.length === 0 || rows.length > 1000) return this.json(res, 400, { error: 'economy: invalid payout batch: 1 to 1,000 rows' }), true
      const accounts = this.accounts.get(ws) ?? []
      const held: Record<string, number> = {}
      const totals: Record<string, number> = {}
      const fees: Record<string, number> = {}
      // B17.577 — each valid row priced as its payment out will be, after the local payments already made this month.
      const month = new Date().toISOString().slice(0, 7)
      let used = (this.payments.get(ws) ?? []).filter((p) => p.quote_id === undefined && p.address === undefined && p.status !== 'failed' && p.created_at.startsWith(month)).length
      for (const r of rows) {
        const fee = used < LOCAL_FREE_PER_MONTH ? 0 : (LOCAL_FEE_MINOR[r.currency] ?? 0)
        const payee = payees.find((p) => p.id === r.payee_id)
        const account = accounts.find((a) => a.currency === r.currency && a.purpose === 'company' && a.status === 'open')
        held[r.currency] ??= account?.test_minor ?? 0
        if (r.detail !== undefined) r.status = 'invalid'
        else if (payee === undefined) Object.assign(r, { status: 'invalid', detail: 'no such payee' })
        else if (payee.needs_confirmation) Object.assign(r, { status: 'invalid', detail: `the payee is not confirmed: ${payee.name}'s name was a ${payee.check.replace('_', ' ')}` })
        else if (r.amount_minor <= 0 || !CURRENCIES.includes(r.currency)) Object.assign(r, { status: 'invalid', detail: 'a positive amount in GBP, EUR or USD' })
        else if (account === undefined) Object.assign(r, { status: 'invalid', detail: `no ${r.currency} account to pay from — open one at /v1/money/accounts` })
        else if (held[r.currency] < r.amount_minor + fee) {
          Object.assign(r, { status: 'invalid', detail: `the account holds ${money(held[r.currency], r.currency)} of test money after the rows before this one, and this row is ` +
            `${money(r.amount_minor + fee, r.currency)} with its fee` })
        } else {
          r.payee_name = payee.name
          r.fee_minor = fee
          used++
          held[r.currency] -= r.amount_minor + fee
          totals[r.currency] = (totals[r.currency] ?? 0) + r.amount_minor
          fees[r.currency] = (fees[r.currency] ?? 0) + fee
        }
      }
      const now = new Date().toISOString()
      const valid = rows.filter((r) => r.status === 'valid').length
      // B17.577 — STUB_BREAK=payout-fees-unstated is a Lens without B17.564: the batch states no fees, and its rows are still charged them.
      const b: StubBatch = { id: `mpob_${randomUUID()}`, workspace_id: ws, funding: 'test', idempotency_key: key, status: 'awaiting_approval', rows, rows_total: rows.length,
        rows_valid: valid, rows_invalid: rows.length - valid, totals_minor: totals, fees_minor: fees, created_at: now, updated_at: now }
      if (this.broken('payout-fees-unstated')) delete (b as Partial<StubBatch>).fees_minor
      this.batches.set(ws, [b, ...list])
      // B30.136 — STUB_BREAK=payout-upload-moved takes the valid rows' total off the account at upload, before any approval.
      if (this.broken('payout-upload-moved')) {
        for (const [c, t] of Object.entries(totals)) {
          const a = accounts.find((x) => x.currency === c && x.purpose === 'company' && x.status === 'open')
          if (a === undefined) continue
          a.test_minor -= t
          a.balance_minor -= t
          this.line(ws, a, 'payment_out_hold', -t)
        }
      }
      return this.json(res, 201, shown(b, true)), true
    }
    const one = /^\/v1\/money\/payouts\/([^/]+)(\/approve)?$/.exec(path)
    if (one === null) return false
    const b = list.find((x) => x.id === one[1])
    if (b === undefined) return this.json(res, 404, { error: 'economy: no such payout batch' }), true
    if (one[2] === undefined) return req.method === 'GET' ? (this.json(res, 200, shown(b, true)), true) : false
    if (req.method !== 'POST') return false
    // B30.136 — STUB_BREAK=payout-approved-twice pays a batch already approved again, each row under a key of its own.
    const twice = b.status !== 'awaiting_approval' && this.broken('payout-approved-twice')
    if (b.status === 'awaiting_approval' || twice) {
      const now = new Date().toISOString()
      for (const r of b.rows) {
        if (r.status === 'invalid' || r.status === 'failed') continue
        const p = this.pay(ws, payees, { payee_id: r.payee_id, amount_minor: r.amount_minor, currency: r.currency, reference: r.reference,
          idempotency_key: `payout:${b.id}:${r.line}${twice ? `:${randomUUID()}` : ''}` }, r.fee_minor)
        if ('error' in p) Object.assign(r, { status: 'failed', detail: p.error })
        else Object.assign(r, { status: p.status, payment_id: p.id })
      }
      Object.assign(b, { status: 'approved', approved_by: 'owner', approved_at: now, updated_at: now })
    }
    return this.json(res, 200, shown(b, true)), true
  }

  /** Why `a` does not confirm payee `id`: undefined when it is a passkey's signature over the payee's challenge. */
  /** B41.11 — the owner's passkey says they called payee `p` on a number they already had: its cooling-off ends. */
  private async called(req: IncomingMessage, res: ServerResponse, ws: string, p: Payee, challenge: boolean): Promise<void> {
    const key = `called:${p.id}`
    if (challenge) {
      const keys = this.passkeys(ws)
      if (keys.length === 0) return this.json(res, 409, { error: 'economy: a payee is confirmed with one of the workspace\'s passkeys, signing its challenge — register one first' })
      const c = randomBytes(32).toString('base64url')
      this.challenges.set(key, c)
      return this.json(res, 200, { challenge: c, allow_credentials: keys.map((k) => k.credential_id), user_verification: 'required' })
    }
    const { assertion } = await this.body<{ assertion?: Assertion }>(req)
    const refused = this.refused(ws, key, assertion)
    if (refused !== undefined) return this.json(res, 403, { error: refused })
    this.challenges.delete(key)
    delete p.cooling_off_until
    Object.assign(p, { called_at: new Date().toISOString(), called_by: assertion?.credential_id ?? '' })
    return this.json(res, 200, p)
  }

  /** B41.12 — payee `p`'s bank details changed to the body's, signed over a challenge for exactly those: every payment held 24 hours. */
  private async changeDetails(req: IncomingMessage, res: ServerResponse, ws: string, p: Payee, challenge: boolean): Promise<void> {
    const b = await this.body<Record<string, unknown>>(req)
    const fields = ['sort_code', 'account_number', 'iban', 'bic', 'routing_number', 'network', 'address'] as const
    const next: Record<string, string> = { country: typeof b.country === 'string' && b.country !== '' ? b.country : p.country }
    for (const f of fields) next[f] = typeof b[f] === 'string' ? b[f] : ''
    const account = (x: Record<string, unknown>) => ['country', ...fields].map((f) => String(x[f] ?? '')).join('|')
    if (next.iban === '' && next.account_number === '' && next.address === '') return this.json(res, 400, { error: 'economy: invalid payee: a payee has one set of account details' })
    if (account(next) === account(p)) return this.json(res, 400, { error: 'economy: invalid payee: these are the payee\'s details already' })
    const key = `details:${p.id}:${account(next)}`
    if (challenge) {
      const keys = this.passkeys(ws)
      if (keys.length === 0) return this.json(res, 409, { error: 'economy: a payee is confirmed with one of the workspace\'s passkeys, signing its challenge — register one first' })
      const c = randomBytes(32).toString('base64url')
      this.challenges.set(key, c)
      return this.json(res, 200, { challenge: c, allow_credentials: keys.map((k) => k.credential_id), user_verification: 'required', notice: DETAILS_NOTICE })
    }
    const refused = this.refused(ws, key, b.assertion as Assertion | undefined)
    if (refused !== undefined) return this.json(res, 403, { error: refused })
    this.challenges.delete(key)
    const now = Date.now()
    Object.assign(p, next, { check: 'exact_match', checked_by: 'test', checked_at: new Date(now).toISOString(), needs_confirmation: false,
      details_changed_at: new Date(now).toISOString(), held_until: new Date(now + 86_400_000).toISOString(), notice: DETAILS_NOTICE })
    return this.json(res, 200, p)
  }

  private refused(ws: string, id: string, a: Assertion | undefined): string | undefined {
    if (a === undefined) return 'economy: a payee is confirmed with one of the workspace\'s passkeys, signing its challenge — register one first'
    const spki = this.passkeys(ws).find((k) => k.credential_id === a.credential_id)?.public_key
    if (!spki) return 'passkey: the passkey ceremony is not valid: not one of the workspace\'s passkeys'
    const cdj = Buffer.from(a.client_data_json ?? '', 'base64url')
    const ad = Buffer.from(a.authenticator_data ?? '', 'base64url')
    let cd: { type?: string; challenge?: string } = {}
    try { cd = JSON.parse(cdj.toString()) } catch { /* refused below */ }
    if (cd.type !== 'webauthn.get' || cd.challenge === undefined || cd.challenge !== this.challenges.get(id)) return 'passkey: the passkey ceremony is not valid: the assertion answers another challenge'
    if (ad.length < 37 || (ad[32] & 0x05) !== 0x05) return 'passkey: the passkey ceremony is not valid: the user was not verified'
    const key = createPublicKey({ key: Buffer.from(spki, 'base64url'), format: 'der', type: 'spki' })
    const signed = Buffer.concat([ad, createHash('sha256').update(cdj).digest()])
    if (!verify('sha256', signed, key, Buffer.from(a.signature ?? '', 'base64url'))) return 'passkey: the passkey ceremony is not valid: the signature does not verify'
    return undefined
  }
  /** B30.14 — what a payer pays into `a`: the Test partner's details reach no bank, so none (B49.1), and an agent account's payment reference. */
  private details(_ws: string, a: Account): { payment_reference?: string } & Record<string, unknown> {
    return { account_id: a.id, currency: a.currency, ...(a.purpose === 'agent' ? { payment_reference: this.references.get(a.id) } : {}), mode: 'TEST' }
  }

  /** An invoice as Lens answers it: payments only once there are any (omitempty). */
  private invoice(i: StubInvoice): object {
    return { ...i, payments: i.payments.length === 0 ? undefined : i.payments }
  }

  /** B30.130 — an account's details, the invoices and an agent's payment of one, on workspace `ws`'s key: true when `path` was one of them. */
  private async invoiceRoute(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    const accounts = this.accounts.get(ws) ?? []
    const details = /^\/v1\/money\/accounts\/([^/]+)\/details$/.exec(path)
    if (details !== null && req.method === 'GET') {
      const a = accounts.find((x) => x.id === details[1])
      if (a === undefined) return this.json(res, 404, { error: 'economy: no such money account' }), true
      return this.json(res, 200, this.details(ws, a)), true
    }
    if (path === '/v1/money/invoices' && req.method === 'GET') return this.json(res, 200, { invoices: this.invoices.filter((i) => i.workspace_id === ws).map((i) => this.invoice(i)) }), true
    if (path === '/v1/money/invoices' && req.method === 'POST') {
      const b = await this.body<{ account_id?: string; customer_name?: string; customer_email?: string; lines?: Partial<Line>[]; due_date?: string; send?: boolean }>(req)
      const lines: Line[] = (b.lines ?? []).map((l) => {
        const net = (l.quantity ?? 0) * (l.unit_amount_minor ?? 0)
        return { description: l.description ?? '', quantity: l.quantity ?? 0, unit_amount_minor: l.unit_amount_minor ?? 0, vat_rate_bps: l.vat_rate_bps ?? 0, net_minor: net,
          vat_minor: Math.floor((net * (l.vat_rate_bps ?? 0) + 5000) / 10000) }
      })
      if ((b.customer_name ?? '') === '' || lines.length === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(b.due_date ?? '') || lines.some((l) => l.quantity <= 0 || l.unit_amount_minor <= 0)) {
        return this.json(res, 400, { error: 'economy: invalid invoice: a customer, 1 to 100 lines above zero and a due date, YYYY-MM-DD' }), true
      }
      const account = accounts.find((a) => a.id === b.account_id && a.purpose === 'agent')
      if (account === undefined) return this.json(res, 404, { error: `economy: no such money account: no agent account ${b.account_id ?? ''} to be paid into` }), true
      const subtotal = lines.reduce((n, l) => n + l.net_minor, 0)
      const vat = lines.reduce((n, l) => n + l.vat_minor, 0)
      const now = new Date().toISOString()
      const token = randomBytes(24).toString('hex')
      const inv: StubInvoice = { id: `inv_${randomUUID()}`, workspace_id: ws, agent_id: account.agent_id ?? '', account_id: account.id, issuer: `${ws} Ltd`,
        number: `INV-${String(this.invoices.filter((i) => i.workspace_id === ws).length + 1).padStart(6, '0')}`, reference: randomBytes(6).toString('hex'),
        pay_token: token, pay_url: `${this.appURL}/pay/${token}`, currency: account.currency, customer_name: b.customer_name ?? '', customer_email: b.customer_email, lines,
        subtotal_minor: subtotal, vat_minor: vat, total_minor: subtotal + vat, paid_minor: 0, due_minor: subtotal + vat, due_date: b.due_date ?? '', remind_days_before: 0,
        status: b.send ? 'sent' : 'draft', ...(b.send ? { sent_at: now } : {}), created_at: now, payments: [] }
      this.invoices.push(inv)
      return this.json(res, 201, this.invoice(inv)), true
    }
    // B30.97 — a draft is sent (its pay link opens); a draft or sent one is voided.
    const move = /^\/v1\/money\/invoices\/([^/]+)\/(send|void)$/.exec(path)
    if (move !== null && req.method === 'POST') {
      const inv = this.invoices.find((i) => i.id === move[1] && i.workspace_id === ws)
      if (inv === undefined) return this.json(res, 404, { error: 'economy: no such invoice' }), true
      const now = new Date().toISOString()
      if (move[2] === 'send' && inv.status !== 'draft') return this.json(res, 409, { error: `economy: the invoice's state does not allow this: it is ${inv.status}` }), true
      if (move[2] === 'void' && (inv.status === 'paid' || inv.status === 'void')) return this.json(res, 409, { error: `economy: the invoice's state does not allow this: it is ${inv.status}` }), true
      Object.assign(inv, move[2] === 'send' ? { status: 'sent', sent_at: now } : { status: 'void', voided_at: now })
      return this.json(res, 200, this.invoice(inv)), true
    }
    const pay = /^\/v1\/pay\/([^/]+)\/agent$/.exec(path)
    if (pay === null || req.method !== 'POST') return false
    const inv = this.invoices.find((i) => i.pay_token === pay[1] && i.status !== 'draft')
    if (inv === undefined) return this.json(res, 404, { error: 'economy: no such invoice' }), true
    const { agent_id: agentID = '' } = await this.body<{ agent_id?: string }>(req)
    if (agentID === '') return this.json(res, 400, { error: 'agent_id names the agent that pays' }), true
    const from = accounts.find((a) => a.purpose === 'agent' && a.agent_id === agentID && a.currency === inv.currency && a.status === 'open')
    if (from === undefined) return this.json(res, 404, { error: `economy: no such money account: the agent has no open ${inv.currency} account to pay from` }), true
    const to = [...this.accounts.values()].flat().find((a) => a.id === inv.account_id)
    const chargeFee = (amount: number): number => {
      const fee = Math.min(Math.floor((amount * A2A_FEE_BPS + 5000) / 10_000), amount)
      if (to !== undefined && fee > 0) {
        to.test_minor -= fee
        to.balance_minor -= fee
        this.line(inv.workspace_id, to, 'acceptance_fee', -fee, `me_${randomUUID()}`)
      }
      return fee
    }
    const madeKey = `${inv.id}\n${from.id}`
    const made = this.invoicePaidBy.get(madeKey)
    if (made !== undefined) {
      // STUB_BREAK=acceptance-fee-twice — the retry moves no money again, but charges the fee again.
      if (this.broken('acceptance-fee-twice')) chargeFee(inv.total_minor)
      return this.json(res, 200, { invoice: this.invoice(inv), entry: made }), true
    }
    if (inv.status === 'paid' || inv.status === 'void') return this.json(res, 409, { error: `economy: the invoice's state does not allow this: it is ${inv.status}` }), true
    const now = new Date().toISOString()
    const entry = { id: `me_${randomUUID()}`, workspace_id: ws, kind: 'invoice_payment', funding: 'test', amount_minor: inv.due_minor, currency: inv.currency, created_at: now }
    let fee: number | undefined
    if (from.test_minor < inv.due_minor) {
      return this.json(res, 409, { error: `economy: the account does not hold enough to pay this invoice: it holds ${money(from.test_minor, inv.currency)} of test money, ` +
        `and ${money(inv.due_minor, inv.currency)} is due` }), true
    }
    // B30.134 — the payer's rules judge it as a payment out (Lens B30.131), at what it is worth in LXC; refused, nothing moves.
    const perMinor = ULXC_PER_MINOR[inv.currency]
    if (perMinor !== undefined && !this.broken('invoice-rules-ignored')) {
      const fingerprint = ['invoice_agent', inv.id, from.id, inv.due_minor, inv.currency, 'test'].join('\0')
      const refused = this.judgeAgentPayment(ws, agentID, inv.due_minor * perMinor, fingerprint, `${money(inv.due_minor, inv.currency)} for invoice ${inv.number} (test money)`)
      if (refused !== undefined) {
        // STUB_BREAK=invoice-refused-moved — the refused payment still takes what is due from the payer's account.
        if (this.broken('invoice-refused-moved')) {
          from.test_minor -= inv.due_minor
          from.balance_minor -= inv.due_minor
          this.line(ws, from, 'invoice_payment', -inv.due_minor, entry.id)
        }
        return this.json(res, refused.status, { error: refused.error }), true
      }
    }
    // B17.615 — Lens posts the issuer's acceptance_fee under merchant_acceptance (B56.21): until the issuer's workspace
    // accepted its terms, the payment is refused 403 and nothing moves.
    if (!this.termsAccepted(inv.workspace_id, 'merchant_acceptance')) {
      return this.json(res, 403, { error: 'Accepting payments from agents as a business needs its terms accepted before it is used: this workspace has not accepted version 1 of them. Read them and accept them, then try again' }), true
    }
    // STUB_BREAK=invoice-paid-unmoved — the payer holds what is due, and the invoice is marked paid, but no account moves.
    if (!this.broken('invoice-paid-unmoved')) {
      from.test_minor -= inv.due_minor
      from.balance_minor -= inv.due_minor
      this.line(ws, from, 'invoice_payment', -inv.due_minor, entry.id)
      if (to !== undefined) {
        to.test_minor += inv.due_minor
        to.balance_minor += inv.due_minor
        this.line(inv.workspace_id, to, 'invoice_payment', inv.due_minor, entry.id)
      }
      // STUB_BREAK=acceptance-fee-uncharged — a Lens without B56.21 charges no fee and its payments carry no fee_minor.
      if (!this.broken('acceptance-fee-uncharged')) fee = chargeFee(inv.due_minor)
    }
    inv.payments.push({ entry_id: entry.id, method: 'agent', amount_minor: inv.due_minor, ...(fee === undefined ? {} : { fee_minor: fee }), paid_at: now })
    this.invoicePaidBy.set(madeKey, entry)
    Object.assign(inv, { paid_minor: inv.total_minor, due_minor: 0, status: 'paid', paid_at: now })
    return this.json(res, 200, { invoice: this.invoice(inv), entry }), true
  }

  /** B17.559 — POST /v1/money/mandates on an agent's own key: the agent asks for a mandate on its own account. */
  async agentMandate(req: IncomingMessage, res: ServerResponse, ws: string, agentID: string, path: string): Promise<boolean> {
    if (path !== '/v1/money/mandates' || req.method !== 'POST') return false
    return this.mandateRoute(req, res, ws, path, this.payees.get(ws) ?? [], agentID)
  }

  /**
   * B17.559 — POST /v1/money/mandates/{id}/pull by the Talyvor company the mandate names, on its own key (Lens PullMandate):
   * one entry, the agent's account to the company's account in its currency. Requested, declined or revoked it is 409, over
   * either maximum 403, each moving nothing; a retry under the same key answers the same pull.
   */
  private async companyPull(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    const pulled = /^\/v1\/money\/mandates\/([^/]+)\/pull$/.exec(path)
    if (pulled === null || req.method !== 'POST') return false
    const m = [...this.mandates.values()].flat().find((x) => x.id === pulled[1] && x.payee_workspace_id === ws)
    if (m === undefined) return this.json(res, 404, { error: 'economy: no such mandate' }), true
    const b = await this.body<{ amount_minor?: number; idempotency_key?: string; memo?: string }>(req)
    const amount = b.amount_minor ?? 0
    if (!Number.isInteger(amount) || amount <= 0) return this.json(res, 400, { error: `economy: invalid mandate: a pull takes some money, not ${amount}` }), true
    if (!b.idempotency_key) return this.json(res, 400, { error: 'economy: invalid mandate: a pull needs an idempotency key of up to 200 characters' }), true
    const seen = this.pulls.get(`${m.id}\n${b.idempotency_key}`)
    if (seen !== undefined) return this.json(res, seen.amount === amount ? 201 : 409, seen.amount === amount ? seen.answer : { error: 'economy: idempotency key reused with a different request' }), true
    if (m.status === 'requested') return this.json(res, 409, { error: 'economy: the owner has not approved this mandate yet, so it pulls nothing' }), true
    if (m.status !== 'active') return this.json(res, 409, { error: `economy: the mandate was ${m.status}` }), true
    if (Date.parse(m.expires_at) <= Date.now()) return this.json(res, 409, { error: 'economy: the mandate has expired' }), true
    if (amount > m.max_per_pull_minor || m.pulled_this_month_minor + amount > m.max_per_month_minor) {
      return this.json(res, 403, { error: `economy: the pull is over the mandate's limit: ${amount} ${m.currency}` }), true
    }
    const from = (this.accounts.get(m.workspace_id) ?? []).find((a) => a.id === m.account_id)
    const to = (this.accounts.get(ws) ?? []).find((a) => a.currency === m.currency && a.purpose === 'company' && a.status === 'open')
    if (from === undefined) return this.json(res, 404, { error: 'economy: no such money account' }), true
    if (to === undefined) return this.json(res, 409, { error: `economy: the payee has no open company account in the mandate's currency (${m.currency})` }), true
    if (from.test_minor < amount) return this.json(res, 409, { error: `economy: the account does not hold enough to pay this pull: it holds ${from.test_minor} test ${m.currency}` }), true
    const entry = { id: `me_${randomUUID()}`, workspace_id: m.workspace_id, capability: 'currency_accounts', kind: 'mandate_pull', idempotency_key: `mandate_pull:${m.id}:${b.idempotency_key}`,
      funding: 'test', memo: (b.memo ?? '').trim() || `Pulled by ${m.payee_name} under mandate ${m.id}`, created_at: new Date().toISOString(),
      postings: [{ account_id: from.id, amount_minor: -amount, currency: m.currency, funding: 'test' }, { account_id: to.id, amount_minor: amount, currency: m.currency, funding: 'test' }] }
    from.test_minor -= amount
    from.balance_minor -= amount
    to.test_minor += amount
    to.balance_minor += amount
    this.line(m.workspace_id, from, 'mandate_pull', -amount, entry.id)
    this.line(ws, to, 'mandate_pull', amount, entry.id)
    m.pulled_this_month_minor += amount
    const answer = { mandate_id: m.id, amount_minor: amount, currency: m.currency, pulled_this_month_minor: m.pulled_this_month_minor, entry }
    this.pulls.set(`${m.id}\n${b.idempotency_key}`, { amount, answer })
    return this.json(res, 201, answer), true
  }

  /**
   * B30.128 — POST /v1/money/mandates/{id}/pull {amount_minor, idempotency_key, funding, memo} by an outside business, on the
   * X-Talyvor-Mandate-Key its grant answered (Lens B30.19): one entry, the agent's account to the mandate's hold account, then
   * paid out of the hold to the business's saved payee (B30.129) — completed, or failed back to the agent's account when the
   * minor units end in 13. Over either maximum it is 403 naming it, revoked or short 409, not this key's 404, each moving
   * nothing; a retry under the same key answers the same pull. A company's pull, on its own key, is not served here.
   */
  async mandatePull(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    const pulled = /^\/v1\/money\/mandates\/([^/]+)\/pull$/.exec(path)
    const key = req.headers['x-talyvor-mandate-key']
    if (pulled === null || req.method !== 'POST' || typeof key !== 'string' || key === '') return false
    const m = [...this.mandates.values()].flat().find((x) => x.id === pulled[1])
    if (m === undefined || this.pullKeys.get(m.id) !== key) return this.json(res, 404, { error: 'economy: no such mandate' }), true
    const b = await this.body<{ amount_minor?: number; idempotency_key?: string; memo?: string }>(req)
    const amount = b.amount_minor ?? 0
    if (!Number.isInteger(amount) || amount <= 0) return this.json(res, 400, { error: `economy: invalid mandate: a pull takes some money, not ${amount}` }), true
    if (!b.idempotency_key) return this.json(res, 400, { error: 'economy: invalid mandate: a pull needs an idempotency key of up to 200 characters' }), true
    const seen = this.pulls.get(`${m.id}\n${b.idempotency_key}`)
    if (seen !== undefined) {
      if (seen.amount !== amount) return this.json(res, 409, { error: 'economy: idempotency key reused with a different request' }), true
      return this.json(res, 201, seen.answer), true
    }
    if (m.status === 'revoked') return this.json(res, 409, { error: 'economy: the mandate was revoked' }), true
    if (Date.parse(m.expires_at) <= Date.now()) return this.json(res, 409, { error: 'economy: the mandate has expired' }), true
    if (amount > m.max_per_pull_minor) {
      return this.json(res, 403, { error: `economy: the pull is over the mandate's limit: ${amount} is over the maximum per pull of ${m.max_per_pull_minor} ${m.currency}` }), true
    }
    // STUB_BREAK=mandate-month-ignored — the monthly maximum is not asked, so a pull over it is posted.
    if (m.pulled_this_month_minor + amount > m.max_per_month_minor && !this.broken('mandate-month-ignored')) {
      return this.json(res, 403, { error: `economy: the pull is over the mandate's limit: ${amount} more would take this month's pulls to ` +
        `${m.pulled_this_month_minor + amount}, over the maximum per month of ${m.max_per_month_minor} ${m.currency}` }), true
    }
    const from = (this.accounts.get(m.workspace_id) ?? []).find((a) => a.id === m.account_id)
    if (from === undefined) return this.json(res, 404, { error: 'economy: no such money account' }), true
    if (from.test_minor < amount) return this.json(res, 409, { error: `economy: the account does not hold enough to pay this pull: it holds ${from.test_minor} test ${m.currency}` }), true
    const entry = { id: `me_${randomUUID()}`, workspace_id: m.workspace_id, capability: 'payments_out', kind: 'mandate_pull', idempotency_key: `mandate_pull:${m.id}:${b.idempotency_key}`,
      funding: 'test', memo: (b.memo ?? '').trim() || `Pulled by ${m.payee_name} under mandate ${m.id}`, created_at: new Date().toISOString(),
      postings: [{ account_id: from.id, amount_minor: -amount, currency: m.currency, funding: 'test' }, { account_id: m.hold_account_id ?? '', amount_minor: amount, currency: m.currency, funding: 'test' }] }
    from.test_minor -= amount
    from.balance_minor -= amount
    this.line(m.workspace_id, from, 'mandate_pull', -amount, entry.id)
    m.pulled_this_month_minor += amount
    // The Test partner pays it out of the hold to the saved payee, or refuses one ending in 13 and it comes back.
    const failed = amount % 100 === 13
    if (failed) {
      from.test_minor += amount
      from.balance_minor += amount
      this.line(m.workspace_id, from, 'payment_out_failed', amount)
    }
    const payment = { id: `mpo_${randomUUID()}`, account_id: m.hold_account_id, payee_id: m.payee_id, amount_minor: amount, currency: m.currency,
      reference: (b.memo ?? '').trim() || m.id, status: failed ? 'failed' : 'completed', ...(failed ? {} : { partner_ref: `test_${randomBytes(6).toString('hex')}` }) }
    const answer = { mandate_id: m.id, amount_minor: amount, currency: m.currency, pulled_this_month_minor: m.pulled_this_month_minor, entry, payment }
    this.pulls.set(`${m.id}\n${b.idempotency_key}`, { amount, answer })
    return this.json(res, 201, answer), true
  }

  /** B30.133 — POST /v1/money/webhooks/sandbox: a payment in the money layer's sandbox signed, with no credential (Lens money.ServeWebhook). */
  async moneyWebhook(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (path !== '/v1/money/webhooks/sandbox' || req.method !== 'POST') return false
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const body = Buffer.concat(chunks).toString('utf8')
    const parts = Object.fromEntries(String(req.headers['talyvor-sandbox-signature'] ?? '').split(',').map((x) => x.trim().split('=', 2)))
    const want = createHmac('sha256', MONEY_WEBHOOK_SECRET).update(`${parts.t ?? ''}.${body}`).digest()
    const got = Buffer.from(String(parts.v1 ?? ''), 'hex')
    if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300 || got.length !== want.length || !timingSafeEqual(got, want)) {
      return res.writeHead(401).end('signature does not verify'), true
    }
    const e = JSON.parse(body) as { id?: string; to?: string; amount?: { amount_minor?: number; asset?: string }; partner_ref?: string; payer?: string; reference?: string }
    const amount = e.amount?.amount_minor ?? 0
    if (!e.id || !e.partner_ref || !e.to || !Number.isInteger(amount) || amount <= 0 || !e.amount?.asset) return res.writeHead(400).end('the notification is incomplete'), true
    if (this.moneyEvents.has(e.id)) return res.writeHead(409).end('this notification was already taken'), true
    const company = [...this.accounts.values()].flat().find((a) => a.purpose === 'company' && a.partner_account_ref === e.to && a.currency === e.amount?.asset)
    if (company === undefined) return res.writeHead(422).end('not posted'), true
    const quoted = /TLV[0-9A-F]{12}/.exec((e.reference ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''))?.[0]
    const agent = quoted === undefined ? undefined
      : (this.accounts.get(company.workspace_id) ?? []).find((a) => a.parent_account_id === company.id && this.references.get(a.id) === quoted)
    // STUB_BREAK=payment-in-unrouted — the payment reference the payer quoted is ignored: the money lands in the company's account.
    const to = agent !== undefined && !this.broken('payment-in-unrouted') ? agent : company
    this.moneyEvents.add(e.id)
    to.test_minor += amount
    to.balance_minor += amount
    this.line(company.workspace_id, to, 'payment_in', amount)
    return res.writeHead(200).end(), true
  }

  /** B30.20 — the pay page behind an invoice's link, read with no credential: the invoice without the issuer's ids, how to pay it.
   *  B30.97 — its card button (a checkout URL) and the stub's own checkout page, which pays what is due with the 4242 card. */
  async payPage(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    const m = /^\/v1\/pay\/([^/]+)$/.exec(path)
    if (m !== null && req.method === 'GET') {
      const inv = this.invoices.find((i) => i.pay_token === m[1] && i.status !== 'draft')
      if (inv === undefined) return this.json(res, 404, { error: 'economy: no such invoice' }), true
      const { workspace_id: _w, agent_id: _a, account_id: _c, pay_token: _t, payments: _p, ...shown } = inv
      const payable = inv.status === 'sent' || inv.status === 'overdue'
      // The Test partner's details reach no bank, so the page offers no transfer (Lens B49.1).
      return this.json(res, 200, { card: payable, invoice: shown }), true
    }
    const card = /^\/v1\/pay\/([^/]+)\/card$/.exec(path)
    if (card !== null && req.method === 'POST') {
      const inv = this.invoices.find((i) => i.pay_token === card[1] && i.status !== 'draft')
      if (inv === undefined) return this.json(res, 404, { error: 'economy: no such invoice' }), true
      if ((inv.status !== 'sent' && inv.status !== 'overdue') || inv.due_minor <= 0) return this.json(res, 409, { error: `the invoice is ${inv.status}: nothing is due on it` }), true
      return this.json(res, 201, { url: `${this.base}/stub-invoice-checkout/${inv.pay_token}` }), true
    }
    const checkout = /^\/stub-invoice-checkout\/([^/]+)$/.exec(path)
    if (checkout === null) return false
    const inv = this.invoices.find((i) => i.pay_token === checkout[1])
    if (inv === undefined) return this.json(res, 404, { error: 'no such checkout' }), true
    if (req.method !== 'POST') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><html><head><title>Stub checkout</title></head><body><form method="post">
<h1>Pay invoice ${inv.number}</h1>
<label>Email <input id="email" name="email"></label>
<label>Card number <input id="cardNumber" name="card"></label>
<label>Expiry <input id="cardExpiry" name="expiry"></label>
<label>CVC <input id="cardCvc" name="cvc"></label>
<label>Name on card <input id="billingName" name="name"></label>
<button type="submit" data-testid="hosted-payment-submit-button">Pay</button>
</form></body></html>`)
      return true
    }
    const form = new URLSearchParams(await this.read(req))
    if ((form.get('card') ?? '').replace(/\s/g, '') !== '4242424242424242') {
      res.writeHead(402, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end('<!doctype html><p>Your card was declined.</p>')
      return true
    }
    if (inv.status === 'sent' || inv.status === 'overdue') {
      const now = new Date().toISOString()
      const to = (this.accounts.get(inv.workspace_id) ?? []).find((a) => a.id === inv.account_id)
      // STUB_BREAK=invoice-card-unposted — the invoice reads paid and the issuer's account is credited nothing.
      if (to !== undefined && !this.broken('invoice-card-unposted')) {
        to.test_minor += inv.due_minor
        to.balance_minor += inv.due_minor
      }
      inv.payments.push({ entry_id: `me_${randomUUID()}`, method: 'card', amount_minor: inv.due_minor, paid_at: now })
      Object.assign(inv, { paid_minor: inv.total_minor, due_minor: 0, status: 'paid', paid_at: now })
    }
    res.writeHead(303, { Location: `${inv.pay_url}?paid=card` })
    res.end()
    return true
  }
}
