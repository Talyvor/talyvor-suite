// B17.592 — an agent's end date (B28.35, on Lens B28.311), once a run, on a workspace of its own. On Lens's API the owner opens two
// agents, funds the payer 0.4 LXC, opens the company's USD account with $20.00 of test money and the payer's USD account, and moves
// $10.00 to it; the payer pays the payee 0.1 LXC on its own key, which posts. On the payer's page in the app the owner opens
// Settings › End date, picks the next whole minute at least 30 s ahead and saves it: the BFF answers 200, Lens's book holds that date,
// and the row says when it ends. At the date Lens's minute sweep ends it: the book reads it ended and paused at 0 µLXC; its account
// has exactly one new line, a withdraw of −0.3 LXC leaving 0; its USD statement exactly one agent_funding_back of −1000 and the
// company's one of +1000, the accounts holding $0.00 and $20.00. Its next payment on its key is refused with nothing on either
// agent's account, and its row says it ended. A Lens that keeps the date and never ends the agent FAILs.

import { randomBytes } from 'node:crypto'
import { ACTION_TIMEOUT_MS, fail } from './bank.ts'
import type { Agent } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { CannotTest, type Scenario, type ScenarioCtx } from './scenarios.ts'
import { call, said } from './settings.ts'

const CURRENCY = 'USD'
const COMPANY_START_MINOR = 2000
const AGENT_MINOR = 1000
const FUND_ULXC = 400_000
const PAY_ULXC = 100_000
/** The date is the next whole minute at least this far ahead: a datetime-local field takes minutes, and Lens refuses a past date. */
const LEAD_MS = 30_000

interface Account { id: string; currency: string; purpose: string; agent_id?: string; test_minor: number }
interface Statement { lines: { entry_id?: string; kind: string; amount_minor: number }[] | null }

/** The End date row on an agent's page: set saves a date there, row reads what the row says now. */
export interface EndDateScreen {
  set: (agent: { id: string; name: string }) => Promise<{ status: number; text: string; endsAt: string }>
  row: () => Promise<string>
  close: () => Promise<void>
}

/** The agent's page in a tab of the owner's own: Settings › End date, the time typed, Save. */
async function onScreen(ctx: ScenarioCtx, agentID: string): Promise<EndDateScreen> {
  const page = await ctx.app.tab(`/agents/${agentID}`)
  const row = page.getByTestId('agent-setting-End date')
  return {
    set: async (agent) => {
      await row.getByRole('button', { name: 'End date', exact: true }).click({ timeout: ACTION_TIMEOUT_MS })
      const dialog = page.getByRole('dialog', { name: `${agent.name}’s end date` })
      await dialog.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS })
      // As the browser's own clock and time zone read it, which is how the field is read.
      const when = await page.evaluate((lead) => {
        const d = new Date(Date.now() + lead)
        d.setSeconds(0, 0)
        d.setMinutes(d.getMinutes() + 1)
        const p = (n: number) => String(n).padStart(2, '0')
        return { local: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`, iso: d.toISOString() }
      }, LEAD_MS)
      await dialog.getByLabel('Ends', { exact: true }).fill(when.local)
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/agents/${agent.id}`, { timeout: ACTION_TIMEOUT_MS }),
        dialog.getByRole('button', { name: 'Save', exact: true }).click({ timeout: ACTION_TIMEOUT_MS }),
      ])
      const out = { status: res.status(), text: await res.text().catch(() => ''), endsAt: when.iso }
      if (res.ok()) await dialog.waitFor({ state: 'hidden', timeout: ACTION_TIMEOUT_MS }).catch(() => undefined)
      return out
    },
    row: async () => {
      await page.reload()
      await row.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS })
      return (await row.innerText()).replace(/\s+/g, ' ').trim()
    },
    close: () => page.close(),
  }
}

/**
 * `sweepMs` is how long after the date Lens is given to end the agent (its sweep runs each minute), `pollMs` how often the book is
 * read meanwhile.
 */
export function agentEndDate(open: (ctx: ScenarioCtx, agentID: string) => Promise<EndDateScreen> = onScreen, sweepMs = 150_000, pollMs = 5_000): Scenario {
  return {
    id: 'agent-end-date',
    owner: 'talyvor-suite',
    own: true,
    agents: 2,
    feature: 'Agent wallets',
    items: ['B28.35', 'B28.311'],
    title: "an agent given an end date on its page is ended at it: one withdraw sweeps its balance back, its USD account goes back to the " +
      "company's once on both statements, and its next payment is refused with nothing posted",
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const key = () => `e2e-${randomBytes(8).toString('hex')}`
      const step = async <T>(method: string, path: string, body: unknown, note: string) => {
        const r = await call<T>(ctx, method, path, body)
        ctx.evidence.push({ note, answer: said(r) })
        return r
      }

      // 1. On Lens's API: the payer funded, its USD account holding $10.00 from the company's, and one payment on its key that posts.
      const terms = await step<{ terms: { capability: string; version: number; accepted?: unknown }[] | null }>('GET', '/v1/workspaces/{ws}/terms', undefined, 'the owner reads the terms')
      for (const t of (terms.value?.terms ?? []).filter((x) => ['currency_accounts', 'payments_in'].includes(x.capability) && x.accepted == null)) {
        const ok = await step('POST', `/v1/workspaces/{ws}/terms/${t.capability}/accept`, { version: t.version }, `the owner accepts ${t.capability}'s terms`)
        if (ok.status !== 201) return fail(`accepting ${t.capability}'s terms answered ${said(ok)}`)
      }
      const payer = await lens.createAgent(user, `Ending agent ${RUN_SALT}`)
      const payee = await lens.createAgent(user, `Ending payee ${RUN_SALT}`)
      const book0 = await lens.agentBook(user)
      if (book0.unallocated_ulxc < FUND_ULXC) throw new CannotTest(`the workspace has ${book0.unallocated_ulxc} µLXC free, under the ${FUND_ULXC} µLXC its agent is funded`)
      await lens.fundAgent(user, payer.id, FUND_ULXC)

      const accounts = async (when: string) => {
        const r = await step<{ accounts: Account[] | null }>('GET', '/v1/money/accounts', undefined, `the accounts ${when}`)
        if (r.status !== 200) throw new Error(`reading the accounts ${when} answered ${said(r)}`)
        return r.value?.accounts ?? []
      }
      const ids = { company: '', agent: '' }
      for (const [whose, extra] of [['company', {}], ['agent', { agent_id: payer.id }]] as const) {
        const had = (await accounts(`before the ${whose}'s ${CURRENCY} account`))
          .find((a) => a.currency === CURRENCY && (whose === 'company' ? a.purpose === 'company' : a.agent_id === payer.id))
        if (had !== undefined) {
          ids[whose] = had.id
          continue
        }
        const opened = await step<Account>('POST', '/v1/money/accounts', { currency: CURRENCY, ...extra }, `the ${whose}'s ${CURRENCY} account`)
        if (opened.status !== 201 || opened.value === undefined) return fail(`opening the ${whose}'s ${CURRENCY} account answered ${said(opened)}`)
        ids[whose] = opened.value.id
      }
      const topped = await step('POST', `/v1/money/accounts/${ids.company}/test-money`, { amount_minor: COMPANY_START_MINOR, idempotency_key: key() }, "$20.00 into the company's USD account")
      if (topped.status !== 201) return fail(`$20.00 into the company's account answered ${said(topped)}`)
      const moved = await step('POST', `/v1/money/accounts/${ids.agent}/funding`, { direction: 'to_agent', amount_minor: AGENT_MINOR, idempotency_key: key() }, `$10.00 to ${payer.name}'s USD account`)
      if (moved.status !== 201) return fail(`moving $10.00 to ${payer.name}'s USD account answered ${said(moved)}`)

      const k = await lens.act<{ key: string }>(user, 'POST', `/v1/workspaces/{ws}/agents/${payer.id}/keys`, { name: 'agent-end-date' })
      if (!k.ok) throw new Error(`issuing ${payer.name} a key answered ${k.status} ${k.error}`)
      const pay = async (note: string) => {
        const got = await lens.payAsAgent(k.value.key, user.workspaceID, payer.id, payee.id, PAY_ULXC, `end date ${RUN_SALT}`)
        ctx.evidence.push({ note: `${payer.name} pays ${payee.name} ${PAY_ULXC} µLXC on its key, ${note}`, answer: got.ok ? `${got.status} ${got.value.entry_id}` : `${got.status} ${got.error}` })
        return got
      }
      const before = await pay('before its end date')
      if (!before.ok) return fail(`${payer.name}'s payment before any end date must post; Lens answered ${before.status} ${before.error}`)

      /** The funding lines on both USD statements, what each account holds, and every line on both agents' accounts. */
      const ledger = async (when: string) => {
        const lines = async (id: string, whose: string) => {
          const st = await step<Statement>('GET', `/v1/money/accounts/${id}/statement`, undefined, `${whose} USD statement ${when}`)
          if (st.status !== 200) throw new Error(`${whose} USD statement ${when} answered ${said(st)}`)
          return (st.value?.lines ?? []).filter((l) => l.kind === 'agent_funding' || l.kind === 'agent_funding_back').map((l) => `${l.kind} ${l.amount_minor}`)
        }
        const list = await accounts(when)
        const holds = (id: string) => list.find((a) => a.id === id)?.test_minor ?? Number.NaN
        return {
          company: await lines(ids.company, "the company's"), agent: await lines(ids.agent, `${payer.name}'s`),
          companyHolds: holds(ids.company), agentHolds: holds(ids.agent),
          payer: await lens.agentLines(user, payer.id), payee: await lens.agentLines(user, payee.id),
        }
      }
      const agentIn = async (): Promise<Agent | undefined> => (await lens.agentBook(user)).agents.find((a) => a.id === payer.id)
      const line = (l: { kind: string; amount_ulxc: number; balance_after_ulxc: number }) => `${l.kind} ${l.amount_ulxc} → ${l.balance_after_ulxc}`

      const screen = await open(ctx, payer.id)
      try {
        // 2. On the payer's page: Settings › End date, the next whole minute, Save. A first date needs no passkey.
        const set = await screen.set(payer)
        ctx.evidence.push({ note: `on ${payer.name}'s page the owner gives it the end date ${set.endsAt}`, answer: `${set.status} ${set.text.slice(0, 300)}` })
        if (set.status !== 200) return fail(`saving ${payer.name}'s end date ${set.endsAt} must answer 200; the BFF answered ${set.status} ${set.text.slice(0, 200)}`)
        const dated = await agentIn()
        if (dated?.ends_at == null || Date.parse(dated.ends_at) !== Date.parse(set.endsAt)) {
          return fail(`saved ${payer.name}'s end date ${set.endsAt} on its page; Lens's book has ${dated?.ends_at ?? 'none'}`)
        }
        const ends = await screen.row()
        ctx.evidence.push({ note: `the End date row says: ${ends}` })
        if (!/\bEnds\b/.test(ends)) return fail(`with an end date saved, ${payer.name}'s End date row must say when it ends; it says "${ends}"`)
        const was = await ledger('before the end date')

        // 3. At the date Lens's sweep ends it: read the book until it does, or Lens was given its minute and more.
        const deadline = Date.parse(set.endsAt) + sweepMs
        let ended = await agentIn()
        while (!ended?.ended_at && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, pollMs))
          ended = await agentIn()
        }
        ctx.evidence.push({ note: `Lens's book has ${payer.name}`, answer: JSON.stringify(ended ?? null).slice(0, 400) })
        if (!ended?.ended_at) {
          return fail(`${payer.name}'s end date ${set.endsAt} passed ${Math.round((Date.now() - Date.parse(set.endsAt)) / 1000)} s ago and Lens has not ended it: ` +
            `ended_at ${ended?.ended_at ?? 'none'}, ${ended?.paused_at ? 'paused' : 'not paused'}, holding ${ended?.balance_ulxc} µLXC`)
        }
        const now = await ledger('after the end date')
        const swept = now.payer.filter((l) => !was.payer.some((o) => o.entry_id === l.entry_id))
        ctx.evidence.push({ note: `the end date wrote ${swept.length} line(s) on ${payer.name}'s account: ${swept.map(line).join(', ') || 'none'}` })
        const left = FUND_ULXC - PAY_ULXC
        const wrong: string[] = []
        if (!ended.paused_at) wrong.push(`ended, ${payer.name} must be paused; the book has it running`)
        if (ended.balance_ulxc !== 0) wrong.push(`ended, ${payer.name} holds ${ended.balance_ulxc} µLXC, not 0`)
        if (swept.length !== 1 || swept[0].kind !== 'withdraw' || swept[0].amount_ulxc !== -left || swept[0].balance_after_ulxc !== 0) {
          wrong.push(`ending ${payer.name}, which held ${left} µLXC, must write one withdraw of -${left} leaving 0; it wrote ${swept.map(line).join(', ') || 'nothing'}`)
        }
        const company = [...was.company, `agent_funding_back ${AGENT_MINOR}`]
        const own = [...was.agent, `agent_funding_back ${-AGENT_MINOR}`]
        if (now.company.join(', ') !== company.join(', ')) wrong.push(`the company's USD statement must hold [${company.join(', ')}]; it holds [${now.company.join(', ')}]`)
        if (now.agent.join(', ') !== own.join(', ')) wrong.push(`${payer.name}'s USD statement must hold [${own.join(', ')}]; it holds [${now.agent.join(', ')}]`)
        if (now.companyHolds !== COMPANY_START_MINOR || now.agentHolds !== 0) {
          wrong.push(`ended, the company's USD account must hold ${COMPANY_START_MINOR} and ${payer.name}'s 0; they hold ${now.companyHolds} and ${now.agentHolds}`)
        }
        if (wrong.length > 0) return fail(wrong.join('; '))

        // 4. Its next request is refused, and nothing moves on either agent's account.
        const after = await pay('after its end date')
        const late = await ledger('after the refused payment')
        const moves = [...late.payer.filter((l) => !now.payer.some((o) => o.entry_id === l.entry_id)), ...late.payee.filter((l) => !now.payee.some((o) => o.entry_id === l.entry_id))]
        if (after.ok || after.held !== undefined || moves.length > 0) {
          return fail(`ended, ${payer.name}'s payment on its key must be refused with nothing posted; Lens answered ${after.status} ${after.ok ? after.value.entry_id : after.error}` +
            `${moves.length > 0 ? `, and posted ${moves.map(line).join(', ')}` : ''}`)
        }
        const endedRow = await screen.row()
        ctx.evidence.push({ note: `the End date row says: ${endedRow}` })
        if (!/\bEnded\b/.test(endedRow)) return fail(`ended, ${payer.name}'s End date row must say it ended; it says "${endedRow}"`)

        return {
          pass: true,
          detail: `${payer.name} given the end date ${set.endsAt} on its page; at it Lens ended it: paused, one withdraw of -${left} µLXC leaving 0, ` +
            `one agent_funding_back of $10.00 on each USD statement ($0.00 and $20.00 left), its next payment refused ${after.status} with nothing posted, and its row says it ended`,
        }
      } finally {
        await screen.close()
      }
    },
  }
}
