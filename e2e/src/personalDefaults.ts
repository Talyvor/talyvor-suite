// B45.44 — a Personal account's safer defaults, on Lens's API, once a run, on a person's workspace of its own (Solo). Lens must
// hold the workspace as a Personal account first. The person opens a GBP account, puts £3,000.00 of test money in it and saves a
// payee, who reads cooling off for 24 hours. A new payee goes to approval: £20.00 to it prepared by Chat waits for the person,
// flagged as the first payment to that payee, and nothing moves. The cooling-off holds: £2,000.00 from the person's account is
// refused 409 naming the 24 hours, and nothing moves. A payment above the cap is refused: an agent given £300.00 with a limit of
// 1,000 LXC a payment pays the payee £20.00 once, and its £100.00 is refused naming the limit, its account at £280.00. Judged on
// the accounts' balances and the payments listed to the payee after every step, never on a status code alone.

import { randomBytes } from 'node:crypto'
import { fail } from './bank.ts'
import { RUN_SALT } from './oracles.ts'
import type { Scenario } from './scenarios.ts'
import { call, said } from './settings.ts'

const PLAN = 'personal_solo'
const FUND_MINOR = 300_000
const AGENT_MINOR = 30_000
const ASK_MINOR = 2_000
const COOLING_MINOR = 200_000
const INSIDE_MINOR = 2_000
const ABOVE_MINOR = 10_000
/** The agent's limit per payment: 1,000 LXC, above £20.00 and below £100.00 (as payments-out measures its approval amount). */
const CAP_ULXC = 1_000_000_000
const DAY_MS = 86_400_000
const gbp = (minor: number): string => `£${(minor / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`

interface Payee { id: string; name: string; created_at: string; cooling_off_until?: string; needs_confirmation?: boolean }
interface Account { id: string; test_minor: number }
interface Payment { id: string; payee_id: string; account_id: string; amount_minor: number; status: string }
interface Item { decision: string; reason: string; flags?: { code: string; detail: string }[] | null }
interface Request { id: string; status: string; items: Item[] | null }

export function personalDefaults(): Scenario {
  return {
    id: 'personal-defaults',
    owner: 'talyvor-lens',
    own: true,
    plan: PLAN,
    agents: 1,
    feature: 'Agent Wallets',
    items: ['B45.44', 'B45.22', 'B41.111', 'B41.103', 'B30.127'],
    title: "a Personal account's defaults: £20.00 Chat prepares for a new payee waits for the person's approval, £2,000.00 to it in its " +
      "24-hour cooling-off is refused, and an agent's £100.00 above its limit per payment is refused, nothing moving for any of them",
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const step = async <T>(method: string, path: string, body: unknown, note: string) => {
        const r = await call<T>(ctx, method, path, body)
        ctx.evidence.push({ note, answer: said(r) })
        return r
      }
      const key = () => `e2e-${randomBytes(8).toString('hex')}`

      const on = await lens.workspacePlan(user)
      ctx.evidence.push({ note: `Lens holds the account to ${on.plan} as a ${on.account_type ?? '(no type)'} account` })
      if (on.account_type !== 'personal') return fail(`the run's person must be a Personal account; Lens holds it to ${on.plan} as a ${on.account_type ?? '(no type)'} account`)

      // The person's GBP account with £3,000.00 in it, and a payee saved now.
      const terms = await step<{ terms: { capability: string; version: number; accepted?: unknown }[] | null }>('GET', '/v1/workspaces/{ws}/terms', undefined, 'the person reads the terms')
      for (const t of (terms.value?.terms ?? []).filter((x) => ['currency_accounts', 'payments_in', 'payments_out'].includes(x.capability) && x.accepted == null)) {
        const ok = await step('POST', `/v1/workspaces/{ws}/terms/${t.capability}/accept`, { version: t.version }, `the person accepts ${t.capability}'s terms`)
        if (ok.status !== 201) return fail(`accepting ${t.capability}'s terms answered ${said(ok)}`)
      }
      const opened = await step<Account>('POST', '/v1/money/accounts', { currency: 'GBP' }, "the person's GBP account")
      if (opened.status !== 201 || opened.value === undefined) return fail(`opening the person's GBP account answered ${said(opened)}`)
      const own = opened.value.id
      const funded = await step('POST', `/v1/money/accounts/${own}/test-money`, { amount_minor: FUND_MINOR, idempotency_key: key() }, `${gbp(FUND_MINOR)} of test money in it`)
      if (funded.status !== 201) return fail(`putting ${gbp(FUND_MINOR)} of test money in the person's GBP account answered ${said(funded)}`)
      const name = `Nightly Personal Joinery ${RUN_SALT}`
      const saved = await step<Payee>('POST', '/v1/money/payees', { name, country: 'GB', sort_code: '040004', account_number: '31415926' }, `the payee ${name}, saved now`)
      if (saved.status !== 201 || saved.value === undefined) return fail(`saving ${name} answered ${said(saved)}`)
      const payee = saved.value
      if (payee.needs_confirmation) return fail(`a payee whose name matches its account must not wait for confirmation; Lens saved ${saved.text.slice(0, 200)}`)
      const cools = Date.parse(payee.cooling_off_until ?? '') - Date.parse(payee.created_at)
      if (Math.abs(cools - DAY_MS) > 60_000) return fail(`${name}, saved now, must cool off for 24 hours from when it was saved; Lens answered cooling_off_until ${payee.cooling_off_until ?? 'absent'}`)

      const ledger = async (note: string) => {
        const a = await step<{ accounts: Account[] | null }>('GET', '/v1/money/accounts', undefined, `the accounts ${note}`)
        const p = await step<{ payments: Payment[] | null }>('GET', '/v1/money/payments', undefined, `the payments ${note}`)
        const holds = (id: string) => (a.value?.accounts ?? []).find((x) => x.id === id)?.test_minor
        return { holds, paid: (p.value?.payments ?? []).filter((x) => x.payee_id === payee.id) }
      }
      const unmoved = async (after: string): Promise<string | undefined> => {
        const l = await ledger(after)
        if (l.holds(own) !== FUND_MINOR || l.paid.length > 0) {
          return `${after} the person's account holds ${l.holds(own)} minor and ${l.paid.length} payments to ${name} are listed, not ${FUND_MINOR} and none`
        }
        return undefined
      }

      // A new payee goes to approval: Chat prepares £20.00 to it, and it waits for the person, flagged the first payment.
      const asked = await lens.as(user.token, 'POST', '/v1/money/payment-requests', { client: 'chat', items: [{ payee_id: payee.id, currency: 'GBP', amount_minor: ASK_MINOR,
        reference: `Personal ${RUN_SALT}` }] }, { 'Idempotency-Key': key() })
      ctx.evidence.push({ note: `Chat prepares ${gbp(ASK_MINOR)} to ${name}, a new payee`, answer: `${asked.status} ${asked.text.slice(0, 400)}` })
      let request: Request | undefined
      try { request = JSON.parse(asked.text) as Request } catch { /* the answer is in the evidence */ }
      const item = request?.items?.[0]
      if (asked.status !== 201 || request?.status !== 'pending_approval' || item?.decision !== 'needs_approval' || !(item.flags ?? []).some((f) => f.code === 'first_payment')) {
        return fail(`${gbp(ASK_MINOR)} Chat prepares for a new payee must wait for the person's approval, flagged first_payment; Lens answered ${asked.status} ` +
          `${request?.status ?? ''} ${JSON.stringify(item ?? asked.text.slice(0, 200))}`)
      }
      const afterAsk = await unmoved('after the request')
      if (afterAsk !== undefined) return fail(afterAsk)

      // The cooling-off holds: £2,000.00 to the payee saved moments ago is refused, and nothing moves.
      const early = await step('POST', '/v1/money/payments', { account_id: own, payee_id: payee.id, amount_minor: COOLING_MINOR, currency: 'GBP',
        reference: `Cooling ${RUN_SALT}`, idempotency_key: key() }, `${gbp(COOLING_MINOR)} to ${name}, saved moments ago`)
      if (early.status !== 409 || !/24 hours/.test(early.error)) return fail(`${gbp(COOLING_MINOR)} to a payee saved moments ago must be refused 409 for its cooling-off; Lens answered ${said(early)}`)
      const afterCooling = await unmoved('after the refused payment')
      if (afterCooling !== undefined) return fail(afterCooling)

      // A payment above the cap is refused: an agent with £300.00 and a limit of 1,000 LXC a payment pays £20.00, not £100.00.
      const agent = await lens.createAgent(user, `Personal ${RUN_SALT}`)
      const wallet = await step<Account>('POST', '/v1/money/accounts', { currency: 'GBP', agent_id: agent.id }, `${agent.name}'s GBP account`)
      if (wallet.status !== 201 || wallet.value === undefined) return fail(`opening ${agent.name}'s GBP account answered ${said(wallet)}`)
      const from = wallet.value.id
      const given = await step('POST', `/v1/money/accounts/${from}/funding`, { direction: 'to_agent', amount_minor: AGENT_MINOR, idempotency_key: key() },
        `the person gives ${agent.name} ${gbp(AGENT_MINOR)}`)
      if (given.status !== 201) return fail(`giving ${agent.name} ${gbp(AGENT_MINOR)} answered ${said(given)}`)
      const rules = await step('PUT', `/v1/workspaces/{ws}/agents/${agent.id}/rules`, { ...await lens.agentRules(user, agent.id), max_per_request_ulxc: CAP_ULXC,
        hourly_limit_ulxc: 0, daily_limit_ulxc: 0, weekly_limit_ulxc: 0, monthly_limit_ulxc: 0, approval_above_ulxc: 0 }, `${agent.name} may pay up to 1,000 LXC a payment`)
      if (rules.status !== 200) return fail(`setting ${agent.name}'s limit per payment answered ${said(rules)}`)
      const issued = await step<{ key: string }>('POST', `/v1/workspaces/{ws}/agents/${agent.id}/keys`, { name: 'personal-defaults' }, `${agent.name}'s own key`)
      if (issued.status >= 300 || issued.value?.key === undefined) return fail(`issuing ${agent.name} a key answered ${said(issued)}`)
      const agentKey = issued.value.key
      const pay = async (minor: number, note: string) => {
        const r = await lens.as(agentKey, 'POST', '/v1/money/payments', { account_id: from, payee_id: payee.id, amount_minor: minor, currency: 'GBP',
          reference: `Agent ${RUN_SALT}`, idempotency_key: key() })
        ctx.evidence.push({ note, answer: `${r.status} ${r.text.slice(0, 300)}` })
        return r
      }
      const inside = await pay(INSIDE_MINOR, `${agent.name} pays ${name} ${gbp(INSIDE_MINOR)}, inside its limit`)
      if (inside.status !== 201) return fail(`${agent.name}'s ${gbp(INSIDE_MINOR)}, inside its limit per payment, answered ${inside.status} ${inside.text.slice(0, 200)}`)
      const above = await pay(ABOVE_MINOR, `${agent.name} pays ${name} ${gbp(ABOVE_MINOR)}, above its limit`)
      if (above.status < 400 || above.status >= 500 || !/limit per/.test(above.text)) {
        return fail(`${agent.name}'s ${gbp(ABOVE_MINOR)}, above its limit of 1,000 LXC a payment, must be refused naming that limit; Lens answered ${above.status} ${above.text.slice(0, 200)}`)
      }
      const end = await ledger('after the agent paid')
      const fromAgent = end.paid.filter((p) => p.account_id === from)
      if (end.holds(from) !== AGENT_MINOR - INSIDE_MINOR || fromAgent.length !== 1 || fromAgent[0].amount_minor !== INSIDE_MINOR) {
        return fail(`after ${gbp(INSIDE_MINOR)} paid and ${gbp(ABOVE_MINOR)} refused, ${agent.name}'s account holds ${end.holds(from)} minor and its payments to ${name} are ` +
          `${JSON.stringify(fromAgent.map((p) => [p.amount_minor, p.status]))}, not ${AGENT_MINOR - INSIDE_MINOR} and one of ${INSIDE_MINOR}`)
      }
      return {
        pass: true,
        detail: `on a Personal account (${on.plan}): ${gbp(ASK_MINOR)} Chat prepared for ${name}, a new payee, waited for approval flagged first_payment and nothing moved; ` +
          `${gbp(COOLING_MINOR)} to it in its 24-hour cooling-off was refused 409 and nothing moved; ${agent.name} paid it ${gbp(INSIDE_MINOR)} and its ` +
          `${gbp(ABOVE_MINOR)} above 1,000 LXC a payment was refused ${above.status}, its account ${gbp(AGENT_MINOR - INSIDE_MINOR)}`,
      }
    },
  }
}
