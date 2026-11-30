// B28.48 — merchant category controls on a card (Lens B28.322, B61.43, B53.2), on Lens's API, once a run, on a workspace of its own. The
// owner gives an agent's GBP account £100.00 from the company's and asks for two of its single-use cards, one at Tesco and one at
// bet365, each up to £20.00; one approval holds their £40.00 once. Then the owner blocks gambling in the agent's rules (PUT …/rules
// {blocked_merchant_categories: ["gambling"]}), and the rules read it back. The issuer charges the bet365 card £15.00, as the issuer
// makes it, under merchant category 7995: declined, outside the agent's merchants and categories, and it writes zero postings — no
// card_charge on the agent's statement, the account unmoved. The issuer charges the Tesco card £15.00 (5411, groceries): approved,
// one card_charge giving back the £5.00 it did not spend — so the block is the category's, not every charge's.

import { randomBytes } from 'node:crypto'
import { fail } from './bank.ts'
import type { Answered } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { said } from './routes.ts'
import { CannotTest, type Scenario } from './scenarios.ts'

const CAPABILITIES = ['currency_accounts', 'payments_in', 'payments_out', 'agent_card']
const FUND_MINOR = 10_000
const CAP_MINOR = 2_000
const SPEND_MINOR = 1_500
const SHOP = 'Tesco'
const BETTING = 'bet365'

interface Account { id: string; test_minor: number }
interface Statement { lines: { kind: string; amount_minor: number }[] | null }
interface Batch { id: string; status: string; cards: { id: string; merchant: string; status: string }[] | null }
interface Rules { allowed_merchant_categories?: string[] | null; blocked_merchant_categories?: string[] | null }

export function cardMerchantCategories(): Scenario {
  return {
    id: 'card-merchant-categories',
    owner: 'talyvor-lens',
    own: true,
    agents: 1,
    feature: 'Agent Wallets',
    items: ['B28.48', 'B28.322', 'B61.43'],
    title: "a card blocked from gambling: once the agent's rules block it, a charge at bet365 (7995) is declined and writes zero " +
      'postings, the account unmoved; a charge at Tesco on its other card is approved, one card_charge',
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const key = () => `e2e-${randomBytes(8).toString('hex')}`
      const call = async <T>(method: string, path: string, body: unknown, note: string): Promise<Answered<T>> => {
        const got = await lens.act<T>(user, method, path, body)
        ctx.evidence.push({ note, answer: said(got) })
        return got
      }
      try {
        // 1. The agent's GBP account holding £100.00, given from the company's.
        const terms = await call<{ terms: { capability: string; version: number; accepted?: unknown }[] | null }>('GET', '/v1/workspaces/{ws}/terms', undefined, 'the owner reads the terms')
        if (!terms.ok) return fail(`reading the workspace's terms answered ${said(terms)}`)
        for (const t of (terms.value.terms ?? []).filter((x) => CAPABILITIES.includes(x.capability) && x.accepted == null)) {
          const ok = await call('POST', `/v1/workspaces/{ws}/terms/${t.capability}/accept`, { version: t.version }, `the owner accepts ${t.capability}'s terms`)
          if (ok.status !== 201) return fail(`accepting ${t.capability}'s terms answered ${said(ok)}`)
        }
        const company = await call<Account>('POST', '/v1/money/accounts', { currency: 'GBP' }, "the company's GBP account")
        if (company.status !== 201 || !company.ok) return fail(`opening the company's GBP account must answer 201; Lens answered ${said(company)}`)
        const topped = await call('POST', `/v1/money/accounts/${company.value.id}/test-money`, { amount_minor: FUND_MINOR, idempotency_key: key() }, "£100.00 into the company's account")
        if (topped.status !== 201) return fail(`£100.00 into the company's account answered ${said(topped)}`)
        const agent = await lens.createAgent(user, `Shopper ${RUN_SALT}`)
        const opened = await call<Account>('POST', '/v1/money/accounts', { currency: 'GBP', agent_id: agent.id }, `${agent.name}'s GBP account`)
        if (opened.status !== 201 || !opened.ok) return fail(`opening ${agent.name}'s GBP account must answer 201; Lens answered ${said(opened)}`)
        const acct = opened.value.id
        const given = await call('POST', `/v1/money/accounts/${acct}/funding`, { direction: 'to_agent', amount_minor: FUND_MINOR, idempotency_key: key() }, `${agent.name}'s account is given £100.00`)
        if (given.status !== 201) return fail(`giving ${agent.name}'s account £100.00 answered ${said(given)}`)

        /** The agent's account as the ledger holds it: its balance, and its card_charge postings. */
        const ledger = async (when: string): Promise<{ balance: number; charges: number[] }> => {
          const list = await call<{ accounts: Account[] | null }>('GET', '/v1/money/accounts', undefined, `the accounts ${when}`)
          const st = await call<Statement>('GET', `/v1/money/accounts/${acct}/statement`, undefined, `${agent.name}'s statement ${when}`)
          if (!list.ok || !st.ok) throw new Error(`${agent.name}'s account ${when} answered ${said(list.ok ? st : list)}`)
          return { balance: (list.value.accounts ?? []).find((a) => a.id === acct)?.test_minor ?? Number.NaN,
            charges: (st.value.lines ?? []).filter((l) => l.kind === 'card_charge').map((l) => l.amount_minor) }
        }

        // 2. Two cards, one approval: £40.00 held once.
        const asked = await call<Batch>('POST', '/v1/money/cards', { agent_id: agent.id, purpose: `Shopping ${RUN_SALT}`, currency: 'GBP',
          cards: [{ merchant: SHOP, cap_minor: CAP_MINOR }, { merchant: BETTING, cap_minor: CAP_MINOR }], idempotency_key: key() }, `the owner asks for a ${SHOP} card and a ${BETTING} card`)
        if (asked.status !== 201 || !asked.ok) return fail(`asking for two cards must answer 201; Lens answered ${said(asked)}`)
        const approved = await call<Batch>('POST', `/v1/money/cards/${asked.value.id}/approve`, {}, 'the owner approves both cards once')
        if (approved.status !== 200 || !approved.ok || approved.value.status !== 'issued') return fail(`approving the cards must answer 200 issued; Lens answered ${said(approved)}`)
        const cardAt = (merchant: string) => (approved.value.cards ?? []).find((c) => c.merchant === merchant)
        const shop = cardAt(SHOP)
        const betting = cardAt(BETTING)
        if (shop === undefined || betting === undefined) return fail(`the batch must hold a ${SHOP} card and a ${BETTING} card; Lens answered ${said(approved)}`)
        const held = await ledger('after the approval')
        if (held.balance !== FUND_MINOR - 2 * CAP_MINOR) return fail(`one card_hold of ${2 * CAP_MINOR} minor must leave ${agent.name}'s account at ${FUND_MINOR - 2 * CAP_MINOR}; it holds ${held.balance}`)

        // 3. Gambling blocked in the agent's rules, and read back.
        const blocked = await call<Rules>('PUT', `/v1/workspaces/{ws}/agents/${agent.id}/rules`, { blocked_merchant_categories: ['gambling'] }, `the owner blocks gambling for ${agent.name}`)
        if (!blocked.ok) return fail(`blocking gambling in ${agent.name}'s rules was refused: ${said(blocked)}`)
        const rules = await call<Rules>('GET', `/v1/workspaces/{ws}/agents/${agent.id}/rules`, undefined, `${agent.name}'s rules`)
        if (!rules.ok || !(rules.value.blocked_merchant_categories ?? []).includes('gambling')) return fail(`${agent.name}'s rules must read gambling blocked; Lens answered ${said(rules)}`)

        // 4. A charge at bet365 (7995): declined, zero postings.
        const charge = async (cardID: string, merchant: string) => {
          const got = await lens.chargeTestCard(user, cardID, { merchant, amount_minor: SPEND_MINOR })
          ctx.evidence.push({ note: `the issuer charges £15.00 at ${merchant}`, answer: said(got) })
          if (got.status === 404 && /not found|no route/i.test(got.ok ? '' : got.error)) {
            throw new CannotTest('Lens has no synthetic charge on a money card yet (POST /v1/synthetic/workspaces/{ws}/money/cards/{id}/charge, B53.18)')
          }
          return got
        }
        const bet = await charge(betting.id, BETTING)
        if (!bet.ok || bet.value.approved || !/merchants and categories/.test(bet.value.reason)) {
          return fail(`a charge at ${BETTING} on a card whose agent's rules block gambling must be declined, outside its merchants and categories; Lens answered ${said(bet)}`)
        }
        const after = await ledger(`after the ${BETTING} charge`)
        const wrong: string[] = []
        if (after.charges.length !== 0) wrong.push(`a declined charge in a blocked category must write zero postings; ${agent.name}'s statement lists card_charge ${JSON.stringify(after.charges)}`)
        if (after.balance !== held.balance) wrong.push(`a declined charge in a blocked category must move nothing: ${agent.name}'s account went from ${held.balance} to ${after.balance} minor`)
        if (wrong.length > 0) return fail(wrong.join('; '))

        // 5. A charge at Tesco (5411) on its other card: approved, one card_charge.
        const groceries = await charge(shop.id, SHOP)
        if (!groceries.ok || !groceries.value.approved) return fail(`a charge at ${SHOP} must be approved while only gambling is blocked; Lens answered ${said(groceries)}`)
        const end = await ledger(`after the ${SHOP} charge`)
        if (end.charges.length !== 1 || end.charges[0] !== CAP_MINOR - SPEND_MINOR) {
          return fail(`the ${SHOP} charge must write one card_charge of the ${CAP_MINOR - SPEND_MINOR} minor it left unspent; ${agent.name}'s statement lists ${JSON.stringify(end.charges)}`)
        }
        if (end.balance !== after.balance + CAP_MINOR - SPEND_MINOR) return fail(`the ${SHOP} charge must give back ${CAP_MINOR - SPEND_MINOR} minor: ${agent.name}'s account went from ${after.balance} to ${end.balance}`)
        return {
          pass: true,
          detail: `${agent.name}'s ${BETTING} card was declined once gambling was blocked ("${bet.value.reason}"), zero postings, the account at ${after.balance} minor; ` +
            `its ${SHOP} card paid, one card_charge of ${end.charges[0]}, the account ${after.balance} → ${end.balance}`,
        }
      } catch (e) {
        if (e instanceof CannotTest) throw e
        return fail((e as Error).message)
      }
    },
  }
}
