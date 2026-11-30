// B30.137 — credits bought from a currency account (Lens B30.25), on Lens's API, once a run, on a workspace of its own. The owner
// opens the company's GBP account and puts £80.00 of test money in it, then buys £50.00 of credits from it (POST /v1/money/credits):
// the account's balance and its statement are £50.00 less, one credit_purchase line of −£50.00, and the ledger takes one purchase
// row of exactly credits_ulxc naming the money entry, the credit balance up by exactly that. The same request under the same key
// answers the same entry and moves nothing more; £40.00 more than the £30.00 left is refused 409 and moves nothing.

import { randomBytes } from 'node:crypto'
import { fail } from './bank.ts'
import type { LedgerRow } from './lens.ts'
import type { Scenario } from './scenarios.ts'
import { call, said } from './settings.ts'

const FUND_MINOR = 8_000
const BOUGHT_MINOR = 5_000
const TOO_MUCH_MINOR = 4_000
const CAPABILITIES = ['currency_accounts', 'payments_in']
const gbp = (minor: number): string => `${minor < 0 ? '−' : ''}£${(Math.abs(minor) / 100).toFixed(2)}`

/** A purchase as Lens answers it (economy.CreditPurchase). */
interface Purchase { entry_id: string; account_id: string; amount_minor: number; currency: string; credits_ulxc: number; balance_ulxc: number }
interface Account { id: string; test_minor: number }
interface Statement { closing_minor?: number; lines: { kind?: string; amount_minor: number; entry_id?: string }[] | null }

export function creditsFromAccount(): Scenario {
  return {
    id: 'credits-from-account',
    owner: 'talyvor-lens',
    own: true,
    feature: 'Billing',
    items: ['B30.25', 'B30.137'],
    title: "credits bought from the company's GBP account: £50.00 of £80.00 leaves the account and its statement, and the credit balance " +
      'rises by exactly the credits on one purchase row; the same key again moves nothing more; £40.00 from the £30.00 left is refused 409 with nothing moved',
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const step = async <T>(method: string, path: string, body: unknown, note: string) => {
        const r = await call<T>(ctx, method, path, body)
        ctx.evidence.push({ note, answer: said(r) })
        return r
      }
      const key = () => `e2e-${randomBytes(8).toString('hex')}`

      // 1. The terms, and the company's GBP account with £80.00 of test money in it.
      const terms = await step<{ terms: { capability: string; version: number; accepted?: unknown }[] | null }>('GET', '/v1/workspaces/{ws}/terms', undefined, 'the owner reads the terms')
      for (const t of (terms.value?.terms ?? []).filter((x) => CAPABILITIES.includes(x.capability) && x.accepted == null)) {
        const ok = await step('POST', `/v1/workspaces/{ws}/terms/${t.capability}/accept`, { version: t.version }, `the owner accepts ${t.capability}'s terms`)
        if (ok.status !== 201) return fail(`accepting ${t.capability}'s terms answered ${said(ok)}`)
      }
      const opened = await step<{ id: string }>('POST', '/v1/money/accounts', { currency: 'GBP' }, "the company's GBP account")
      if (opened.status !== 201 || opened.value === undefined) return fail(`opening the company's GBP account on test money must answer 201; Lens answered ${said(opened)}`)
      const account = opened.value.id
      const topped = await step('POST', `/v1/money/accounts/${account}/test-money`, { amount_minor: FUND_MINOR, idempotency_key: key() },
        `${gbp(FUND_MINOR)} of test money comes into the company's GBP account`)
      if (topped.status !== 201) return fail(`${gbp(FUND_MINOR)} of test money into the company's GBP account answered ${said(topped)}`)

      const holds = async (note: string): Promise<number> => {
        const r = await step<{ accounts: Account[] | null }>('GET', '/v1/money/accounts', undefined, note)
        const a = (r.value?.accounts ?? []).find((x) => x.id === account)
        if (a === undefined) throw new Error(`the company's GBP account ${account} is not on the list: ${said(r)}`)
        return a.test_minor
      }
      /** The workspace's credits and its ledger's ids, as they stand. */
      const credits = async (note: string): Promise<{ balance: number; rows: LedgerRow[] }> => {
        const [balance, rows] = [await lens.lxcBalance(user), await lens.ledger(user)]
        ctx.evidence.push({ note: `${note}: ${balance} µLXC, ${rows.length} ledger rows` })
        return { balance, rows }
      }
      const buy = (minor: number, idempotency: string, note: string) =>
        step<Purchase>('POST', '/v1/money/credits', { amount_minor: minor, currency: 'GBP', funding: 'test', idempotency_key: idempotency }, note)

      try {
        const start = await holds("the company's account before any purchase")
        if (start !== FUND_MINOR) return fail(`given ${gbp(FUND_MINOR)} of test money, the company's GBP account holds ${gbp(start)}`)
        const before = await credits('the credits before any purchase')
        const seen = new Set(before.rows.map((r) => r.id))

        // 2. £50.00 of credits: the account is £50.00 less, and the ledger takes one purchase row of exactly what was bought.
        const buyKey = key()
        const bought = await buy(BOUGHT_MINOR, buyKey, `the owner buys ${gbp(BOUGHT_MINOR)} of credits from the company's GBP account`)
        if (bought.status !== 201 || bought.value === undefined) return fail(`${gbp(BOUGHT_MINOR)} of credits from an account holding ${gbp(FUND_MINOR)} must answer 201; Lens answered ${said(bought)}`)
        const p = bought.value
        if (p.account_id !== account || !(p.credits_ulxc > 0)) return fail(`the purchase must name the company's GBP account ${account} and buy some credits; Lens answered ${bought.text.slice(0, 300)}`)
        const afterBuy = await holds(`the company's account after ${gbp(BOUGHT_MINOR)} of credits`)
        if (afterBuy !== start - BOUGHT_MINOR) return fail(`${gbp(BOUGHT_MINOR)} of credits must leave the account: ${gbp(start)} → ${gbp(afterBuy)}`)
        const once = await credits(`the credits after ${gbp(BOUGHT_MINOR)}`)
        const fresh = once.rows.filter((r) => !seen.has(r.id))
        if (fresh.length !== 1 || fresh[0].type !== 'purchase' || fresh[0].amount_ulxc !== p.credits_ulxc || fresh[0].metadata?.money_entry_id !== p.entry_id) {
          return fail(`${gbp(BOUGHT_MINOR)} of credits must put one purchase row of ${p.credits_ulxc} µLXC naming entry ${p.entry_id} on the ledger; it took ` +
            JSON.stringify(fresh.map((r) => [r.type, r.amount_ulxc, r.metadata?.money_entry_id])))
        }
        if (once.balance - before.balance !== p.credits_ulxc) return fail(`the credit balance went from ${before.balance} to ${once.balance} µLXC, not up by the ${p.credits_ulxc} bought`)

        // 3. The same request under the same key: the same entry, and nothing more moves.
        const again = await buy(BOUGHT_MINOR, buyKey, `the owner asks again for ${gbp(BOUGHT_MINOR)} of credits, under the same key`)
        if (again.status >= 300 || again.value?.entry_id !== p.entry_id) return fail(`the same purchase under the same key must answer entry ${p.entry_id} again; Lens answered ${said(again)}`)
        const afterAgain = await holds("the company's account after the same purchase again")
        const twice = await credits('the credits after the same purchase again')
        if (afterAgain !== afterBuy) return fail(`the same purchase again under the same key moved the account: ${gbp(afterBuy)} → ${gbp(afterAgain)}`)
        if (twice.balance !== once.balance || twice.rows.length !== once.rows.length) {
          return fail(`the same purchase again under the same key bought credits again: ${once.balance} → ${twice.balance} µLXC, ${once.rows.length} → ${twice.rows.length} ledger rows`)
        }

        // 4. £40.00 from the £30.00 left: refused 409, and nothing moves.
        const refused = await buy(TOO_MUCH_MINOR, key(), `the owner tries ${gbp(TOO_MUCH_MINOR)} of credits from the ${gbp(afterAgain)} left`)
        const afterRefused = await holds(`the company's account after ${gbp(TOO_MUCH_MINOR)} was refused`)
        const last = await credits(`the credits after ${gbp(TOO_MUCH_MINOR)} was refused`)
        if (refused.status !== 409) return fail(`${gbp(TOO_MUCH_MINOR)} of credits from an account holding ${gbp(afterAgain)} must be refused 409; Lens answered ${said(refused)}`)
        if (afterRefused !== afterAgain || last.balance !== twice.balance || last.rows.length !== twice.rows.length) {
          return fail(`${gbp(TOO_MUCH_MINOR)} refused moved money: the account ${gbp(afterAgain)} → ${gbp(afterRefused)}, the credits ${twice.balance} → ${last.balance} µLXC`)
        }

        // 5. The statement: the £80.00 in and one −£50.00 for the credits, closing on £30.00.
        const end = FUND_MINOR - BOUGHT_MINOR
        const st = await step<Statement>('GET', `/v1/money/accounts/${account}/statement`, undefined, "the company's GBP account's statement")
        if (st.status !== 200 || st.value === undefined) return fail(`the company's GBP account's statement answered ${said(st)}`)
        const lines = st.value.lines ?? []
        const sum = lines.reduce((n, l) => n + l.amount_minor, 0)
        const spent = lines.filter((l) => l.amount_minor === -BOUGHT_MINOR && (l.kind === undefined || l.kind === 'credit_purchase'))
        if (sum !== end || (st.value.closing_minor !== undefined && st.value.closing_minor !== end) || spent.length !== 1 || lines.filter((l) => l.amount_minor < 0).length !== 1) {
          return fail(`the statement must hold one ${gbp(-BOUGHT_MINOR)} for the credits and close on ${gbp(end)}; its lines ` +
            `${JSON.stringify(lines.map((l) => [l.kind, l.amount_minor]))} sum to ${gbp(sum)}${st.value.closing_minor === undefined ? '' : `, closing ${gbp(st.value.closing_minor)}`}`)
        }
        return {
          pass: true,
          detail: `from the company's GBP account: ${gbp(BOUGHT_MINOR)} bought ${p.credits_ulxc} µLXC on one purchase row naming its entry, the account and its ` +
            `statement ${gbp(BOUGHT_MINOR)} less; the same key again moved nothing; ${gbp(TOO_MUCH_MINOR)} from ${gbp(end)} was refused 409 with nothing moved`,
        }
      } catch (e) {
        return fail((e as Error).message)
      }
    },
  }
}
