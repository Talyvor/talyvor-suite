// B17.595 — Sandbox agent (B28.75, on Lens B28.345), once a run, on a workspace of its own. On /agents the owner presses
// Sandbox agent, picks GBP, types 25.00 and presses Make sandbox agent: the BFF's answer is 201 with an agent marked sandbox and
// its GBP account holding £25.00 of test money and nothing live. On the ledger the agent's statement has exactly one
// agent_funding of +2500, test; the company's GBP statement gained exactly a payment_in of +2500 and an agent_funding of −2500,
// both test. Every account's live money is what it was, the company's test money too, and the workspace's credits are
// unchanged. Lens's agents list marks it sandbox, and its card on /agents wears the Sandbox label. A Lens that puts live money
// in, or makes an agent nobody can tell from a real one, FAILs.

import { ACTION_TIMEOUT_MS, fail } from './bank.ts'
import { type Scenario, type ScenarioCtx } from './scenarios.ts'
import { call, said } from './settings.ts'

const CURRENCY = 'GBP'
const AMOUNT_MINOR = 2500
/** internal/economy/sandbox_agents.go SandboxAgentName. */
export const SANDBOX_AGENT_NAME = 'Sandbox agent'

interface Account { id: string; currency: string; purpose: string; agent_id?: string; test_minor: number; live_minor: number }
interface Line { entry_id: string; kind: string; amount_minor: number; funding: string }
interface Made { agent?: { id?: string; name?: string; sandbox?: boolean }; account?: Account }

/** Make sandbox agent as the owner presses it, for `amount` typed in pounds ("25.00"): the BFF's answer. */
export type Make = (ctx: ScenarioCtx, currency: string, amount: string) => Promise<{ status: number; text: string }>
/** Whether agent `id`'s card on /agents wears the Sandbox label. */
export type Labelled = (ctx: ScenarioCtx, id: string) => Promise<boolean>

const pounds = (minor: number) => `£${(minor / 100).toFixed(2)}`

/** On /agents in a tab of the owner's own: Sandbox agent, the currency and the amount, then Make sandbox agent. */
async function onScreen(ctx: ScenarioCtx, currency: string, amount: string): Promise<{ status: number; text: string }> {
  // B68.7 — the agents list is Chats with its Agents filter (/agents only redirects there).
  const page = await ctx.app.tab('/chats?filter=agents')
  try {
    await page.getByRole('button', { name: 'Sandbox agent', exact: true }).click({ timeout: ACTION_TIMEOUT_MS })
    const dialog = page.getByRole('dialog', { name: 'Sandbox agent' })
    await dialog.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS })
    await dialog.getByLabel('Currency', { exact: true }).selectOption(currency)
    await dialog.getByLabel('Amount', { exact: true }).fill(amount)
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/money/sandbox-agent', { timeout: ACTION_TIMEOUT_MS }),
      dialog.getByRole('button', { name: 'Make sandbox agent', exact: true }).click({ timeout: ACTION_TIMEOUT_MS }),
    ])
    return { status: res.status(), text: await res.text().catch(() => '') }
  } finally {
    await page.close()
  }
}

/** On /agents in a tab of the owner's own: the Sandbox label in the top row of agent `id`'s card (AgentCard.tsx). */
async function cardLabelled(ctx: ScenarioCtx, id: string): Promise<boolean> {
  // B68.7 — the agents list is Chats with its Agents filter (/agents only redirects there).
  const page = await ctx.app.tab('/chats?filter=agents')
  try {
    const label = page.locator(`[data-testid="agent-card-top-${id}"] [data-status-label="sandbox"]`)
    return await label.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS }).then(() => true, () => false)
  } finally {
    await page.close()
  }
}

export function sandboxAgent(make: Make = onScreen, labelled: Labelled = cardLabelled): Scenario {
  return {
    id: 'sandbox-agent',
    owner: 'talyvor-suite',
    own: true,
    agents: 1,
    feature: 'Agent wallets',
    items: ['B28.75'],
    title: 'on /agents the owner makes a sandbox agent holding £25.00: every posting it made is test money, no live balance and no credits move, ' +
      'and its card wears the Sandbox label',
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const accounts = async (when: string) => {
        const r = await call<{ accounts: Account[] | null }>(ctx, 'GET', '/v1/money/accounts')
        ctx.evidence.push({ note: `the accounts ${when}`, answer: said(r) })
        if (r.status !== 200) throw new Error(`reading the accounts ${when} answered ${said(r)}`)
        return r.value?.accounts ?? []
      }
      const statement = async (id: string, whose: string) => {
        const r = await call<{ lines: Line[] | null }>(ctx, 'GET', `/v1/money/accounts/${id}/statement`)
        ctx.evidence.push({ note: `${whose} statement`, answer: said(r) })
        if (r.status !== 200) throw new Error(`${whose} statement answered ${said(r)}`)
        return r.value?.lines ?? []
      }
      const line = (l: Line) => `${l.kind} ${l.amount_minor} ${l.funding}`
      const companyOf = (list: Account[]) => list.find((a) => a.purpose === 'company' && a.currency === CURRENCY)

      // 1. Before: every account's live money, the company's GBP test money and its lines, and the workspace's credits.
      const before = await accounts('before the sandbox agent')
      const companyBefore = companyOf(before)
      const companyLinesBefore = companyBefore === undefined ? [] : await statement(companyBefore.id, `the company's ${CURRENCY}`)
      const creditsBefore = (await lens.agentBook(user)).workspace_balance_ulxc

      // 2. On /agents: Sandbox agent, GBP, 25.00, Make sandbox agent.
      const got = await make(ctx, CURRENCY, (AMOUNT_MINOR / 100).toFixed(2))
      ctx.evidence.push({ note: `on /agents the owner makes a sandbox agent holding ${pounds(AMOUNT_MINOR)}`, answer: `${got.status} ${got.text.slice(0, 400)}` })
      if (got.status !== 201) return fail(`Make sandbox agent with ${pounds(AMOUNT_MINOR)} must answer 201; the BFF answered ${got.status} ${got.text.slice(0, 200)}`)
      let made: Made = {}
      try {
        made = JSON.parse(got.text) as Made
      } catch {
        return fail(`Make sandbox agent answered 201 with no JSON: ${got.text.slice(0, 200)}`)
      }
      const agentID = made.agent?.id ?? ''
      if (agentID === '' || made.agent?.sandbox !== true) {
        return fail(`a sandbox agent must come back marked sandbox (Lens B28.345); it came back ${JSON.stringify(made.agent ?? null).slice(0, 200)}`)
      }

      // 3. The ledger: the agent's account holds only test money, put there by one test agent_funding.
      const after = await accounts('after the sandbox agent')
      const own = after.find((a) => a.agent_id === agentID && a.currency === CURRENCY)
      if (own === undefined) return fail(`the sandbox agent ${agentID} must have a ${CURRENCY} account; the accounts are ${after.map((a) => `${a.purpose} ${a.currency}`).join(', ')}`)
      if (own.test_minor !== AMOUNT_MINOR || own.live_minor !== 0) {
        return fail(`the sandbox agent's ${CURRENCY} account must hold ${AMOUNT_MINOR} of test money and nothing live; it holds test ${own.test_minor}, live ${own.live_minor}`)
      }
      const agentLines = (await statement(own.id, "the sandbox agent's")).map(line)
      if (agentLines.join(', ') !== `agent_funding ${AMOUNT_MINOR} test`) {
        return fail(`the sandbox agent's statement must hold exactly [agent_funding ${AMOUNT_MINOR} test]; it holds [${agentLines.join(', ')}]`)
      }
      const companyAfter = companyOf(after)
      if (companyAfter === undefined) return fail(`the company must have a ${CURRENCY} account the test money came through; it has none`)
      const companyNew = (await statement(companyAfter.id, `the company's ${CURRENCY}`)).filter((l) => !companyLinesBefore.some((o) => o.entry_id === l.entry_id && o.kind === l.kind)).map(line).sort()
      const want = [`agent_funding ${-AMOUNT_MINOR} test`, `payment_in ${AMOUNT_MINOR} test`]
      if (companyNew.join(', ') !== want.join(', ')) {
        return fail(`the company's ${CURRENCY} statement must have gained exactly [${want.join(', ')}]; it gained [${companyNew.join(', ')}]`)
      }

      // 4. Nothing real moved: every account's live money as it was, the company's test money as it was, the credits unchanged.
      const moved: string[] = []
      for (const a of after) {
        const was = before.find((b) => b.id === a.id)
        if (a.live_minor !== (was?.live_minor ?? 0)) moved.push(`${a.purpose} ${a.currency} live ${was?.live_minor ?? 0} → ${a.live_minor}`)
      }
      if (companyAfter.test_minor !== (companyBefore?.test_minor ?? 0)) moved.push(`company ${CURRENCY} test ${companyBefore?.test_minor ?? 0} → ${companyAfter.test_minor}`)
      const creditsAfter = (await lens.agentBook(user)).workspace_balance_ulxc
      if (creditsAfter !== creditsBefore) moved.push(`the workspace's credits ${creditsBefore} → ${creditsAfter} µLXC`)
      if (moved.length > 0) return fail(`a sandbox agent moves only test money into its own account; it moved ${moved.join('; ')}`)

      // 5. Lens's agents list marks it sandbox, and its card on /agents wears the Sandbox label.
      const listed = (await lens.agentBook(user)).agents.find((a) => a.id === agentID) as { name?: string; sandbox?: boolean } | undefined
      ctx.evidence.push({ note: "the sandbox agent in Lens's agents list", answer: JSON.stringify(listed ?? null).slice(0, 300) })
      if (listed?.sandbox !== true) return fail(`Lens's agents list must mark ${agentID} sandbox; it lists it ${JSON.stringify(listed ?? null).slice(0, 200)}`)
      const shown = await labelled(ctx, agentID)
      ctx.evidence.push({ note: `the card of ${agentID} on /agents`, answer: shown ? 'wears the Sandbox label' : 'no Sandbox label' })
      if (!shown) return fail(`the sandbox agent's card on /agents must wear the Sandbox label; it does not`)

      return {
        pass: true,
        detail: `${listed.name ?? SANDBOX_AGENT_NAME} made from /agents holds ${pounds(AMOUNT_MINOR)} of test money and nothing live: its statement [${agentLines.join(', ')}], ` +
          `the company's gained [${companyNew.join(', ')}]; no live balance, test balance of the company or credits moved, and its card wears the Sandbox label`,
      }
    },
  }
}
