// B17.600 — approve a fund request from its link (B28.471, on Lens B28.73), once a run, on a workspace of its own. The owner makes
// an agent and a key of their own, as their SDK holds one. On that key the SDK asks twice to fund the agent 0.1 LXC, each under its
// own Idempotency-Key: Lens answers each pending with its approval link, /agents/<agent>?fund_request=<request>, and nothing is on
// the agent's statement. The key approving its own request is refused 403. The owner opens the first link in the app: the sheet
// "Add money to <agent>" says it was asked by their key, and Approve funds the agent once — exactly one fund line of 0.1 LXC on its
// statement, its ref the request's key; opened again, the link says it was approved. The owner opens the second link and presses
// Decline: the request reads back declined and the statement still holds that one line. The phone's side is B17.602.

import { randomBytes } from 'node:crypto'
import { ACTION_TIMEOUT_MS, fail } from './bank.ts'
import type { AgentLine } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { CannotTest, type Scenario, type ScenarioCtx } from './scenarios.ts'

/** What the SDK asks for, each time, in µLXC. */
const ASK_ULXC = 100_000

/** Lens economy.AgentFundRequest (B28.73), as much of it as is judged. */
export interface FundRequest {
  id: string
  agent_id: string
  amount_ulxc: number
  idempotency_key: string
  status: string
  requested_by: string
  approval_url: string
}

/** What the sheet showed, and Lens's answer to the press (none when nothing was pressed). */
export interface SheetSeen { text: string; status?: number; body?: string }

/** Opens `link` (a path on the app) as the owner, reads its sheet and presses `press` on it, when one is given. */
export type OpenLink = (ctx: ScenarioCtx, link: string, agentName: string, press?: 'Approve' | 'Decline') => Promise<SheetSeen>

/** On the agent's page in a tab of the owner's own: the fund request's sheet, pressed as asked, and the BFF's answer. */
async function onScreen(ctx: ScenarioCtx, link: string, agentName: string, press?: 'Approve' | 'Decline'): Promise<SheetSeen> {
  const page = await ctx.app.tab(link)
  try {
    const sheet = page.getByRole('dialog', { name: `Add money to ${agentName}` })
    await sheet.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS })
    // Who asked is named once the workspace's keys are read; a sheet that never names it is judged on what it says.
    await sheet.getByText(/Your key “|Approved by|Declined by/).first().waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS }).catch(() => undefined)
    const text = (await sheet.innerText()).replace(/\s+/g, ' ').trim()
    if (press === undefined) return { text }
    const decision = press === 'Approve' ? 'approve' : 'decline'
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(`/${decision}`) && new URL(r.url()).pathname.startsWith('/api/fund-requests/'),
        { timeout: ACTION_TIMEOUT_MS }),
      sheet.getByRole('button', { name: press, exact: true }).click({ timeout: ACTION_TIMEOUT_MS }),
    ])
    return { text, status: res.status(), body: (await res.text().catch(() => '')).slice(0, 300) }
  } finally {
    await page.close()
  }
}

export function fundRequestLink(open: OpenLink = onScreen): Scenario {
  return {
    id: 'fund-request-link',
    owner: 'talyvor-suite',
    own: true,
    agents: 1,
    feature: 'Agent Wallets',
    items: ['B28.471', 'B28.73', 'B17.600'],
    title: "the owner's SDK asks on its key to fund an agent and gets an approval link, nothing moved and the key refused when it approves; " +
      "the owner opens the link in the app and presses Approve, and the agent's statement holds one fund line under the request's key; " +
      'a second request declined from its link moves nothing',
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const ws = user.workspaceID

      // 1. An agent, and a key of the owner's own, as their SDK holds one.
      const agent = await lens.createAgent(user, `Fund asker ${RUN_SALT}`)
      const book = await lens.agentBook(user)
      if (book.unallocated_ulxc < ASK_ULXC) throw new CannotTest(`the workspace has ${book.unallocated_ulxc} µLXC free, under the ${ASK_ULXC} µLXC its agent is asked for`)
      const keyName = `Owner SDK ${RUN_SALT}`
      const minted = await lens.act<{ key: string; id: string }>(user, 'POST', '/v1/workspaces/{ws}/api-keys', { name: keyName, scopes: ['admin'] })
      ctx.evidence.push({ note: `the owner makes the key "${keyName}"`, answer: `${minted.status} ${minted.ok ? minted.value.id : minted.error}` })
      if (!minted.ok) return fail(`the owner making a key for their SDK answered ${minted.status} ${minted.error}`)
      const sdk = minted.value.key

      // 2. On that key, two requests to fund the agent, each under its own key: each pending with its link, nothing moved.
      const ask = async (n: number): Promise<FundRequest | string> => {
        const idem = `e2e-fund-request-${randomBytes(8).toString('hex')}`
        const got = await lens.as(sdk, 'POST', `/v1/workspaces/${ws}/agents/${agent.id}/fund-requests`, { amount_ulxc: ASK_ULXC }, { 'Idempotency-Key': idem })
        ctx.evidence.push({ note: `the SDK asks, on its key, to fund ${agent.name} ${ASK_ULXC} µLXC (request ${n})`, answer: `${got.status} ${got.text.slice(0, 400)}` })
        if (got.status !== 201) return `the SDK's request ${n} to fund ${agent.name} must answer 201; Lens answered ${got.status} ${got.text.slice(0, 200)}`
        const r = JSON.parse(got.text) as FundRequest
        const link = new URL(r.approval_url)
        if (r.status !== 'pending' || r.amount_ulxc !== ASK_ULXC || r.agent_id !== agent.id || r.idempotency_key !== idem ||
          link.pathname !== `/agents/${agent.id}` || link.searchParams.get('fund_request') !== r.id) {
          return `the SDK's request ${n} must be pending for ${ASK_ULXC} µLXC to ${agent.id} under its key, linked at /agents/${agent.id}?fund_request=${r.id}; ` +
            `Lens answered ${r.status} for ${r.amount_ulxc} µLXC to ${r.agent_id} under ${r.idempotency_key}, linked at ${r.approval_url}`
        }
        return r
      }
      const first = await ask(1)
      if (typeof first === 'string') return fail(first)
      const second = await ask(2)
      if (typeof second === 'string') return fail(second)
      const funds = async (when: string): Promise<AgentLine[]> => {
        const lines = (await lens.agentLines(user, agent.id)).filter((l) => l.kind === 'fund')
        ctx.evidence.push({ note: `${agent.name}'s fund lines ${when}`, answer: JSON.stringify(lines).slice(0, 400) })
        return lines
      }
      const shown = (lines: AgentLine[]) => `[${lines.map((l) => `fund ${l.amount_ulxc} ref ${l.ref ?? '(none)'}`).join(', ')}]`
      const asked = await funds('once asked')
      if (asked.length > 0) return fail(`asking is not funding: ${agent.name}'s statement must hold no fund line until a person approves; it holds ${shown(asked)}`)

      // 3. The key that asked cannot also approve.
      const byKey = await lens.as(sdk, 'POST', `/v1/workspaces/${ws}/agents/fund-requests/${first.id}/approve`, {})
      ctx.evidence.push({ note: `the SDK's key approves request 1 itself`, answer: `${byKey.status} ${byKey.text.slice(0, 300)}` })
      const afterKey = await funds('after the key tried to approve')
      if (byKey.status !== 403 || afterKey.length > 0) {
        return fail(`a key approving a fund request must be refused 403 with nothing funded; Lens answered ${byKey.status} ${byKey.text.slice(0, 200)} and ${agent.name}'s statement holds ${shown(afterKey)}`)
      }

      // 4. The owner opens the first link and presses Approve: one fund line, its ref the request's key.
      const path = (r: FundRequest) => { const u = new URL(r.approval_url); return `${u.pathname}${u.search}` }
      const approved = await open(ctx, path(first), agent.name, 'Approve')
      ctx.evidence.push({ note: `the owner opens ${path(first)} and presses Approve`, answer: `${approved.status} ${approved.body ?? ''} — the sheet read "${approved.text.slice(0, 300)}"` })
      if (!approved.text.includes(`Your key “${keyName}”`)) return fail(`the sheet at ${path(first)} must say it was asked by your key “${keyName}”; it read "${approved.text.slice(0, 300)}"`)
      if (approved.status !== 200) return fail(`Approve on the sheet at ${path(first)} must answer 200; the BFF answered ${approved.status} ${approved.body ?? ''}`)
      const once = await funds('after Approve')
      if (once.length !== 1 || once[0].amount_ulxc !== ASK_ULXC || once[0].ref !== first.idempotency_key) {
        return fail(`approved from its link, request 1 must fund ${agent.name} once: one fund line of ${ASK_ULXC} µLXC whose ref is ${first.idempotency_key}; its statement holds ${shown(once)}`)
      }
      const reopened = await open(ctx, path(first), agent.name)
      ctx.evidence.push({ note: `the owner opens ${path(first)} again`, answer: reopened.text.slice(0, 300) })
      if (!reopened.text.includes('Approved by') || reopened.text.includes('Decline')) {
        return fail(`opened again once approved, the link must say how it was decided ("Approved by …") with nothing to press; it read "${reopened.text.slice(0, 300)}"`)
      }

      // 5. The owner opens the second link and presses Decline: nothing moves.
      const declined = await open(ctx, path(second), agent.name, 'Decline')
      ctx.evidence.push({ note: `the owner opens ${path(second)} and presses Decline`, answer: `${declined.status} ${declined.body ?? ''}` })
      if (declined.status !== 200) return fail(`Decline on the sheet at ${path(second)} must answer 200; the BFF answered ${declined.status} ${declined.body ?? ''}`)
      const read = await lens.act<FundRequest>(user, 'GET', `/v1/workspaces/{ws}/agents/fund-requests/${second.id}`)
      ctx.evidence.push({ note: 'request 2 read back', answer: read.ok ? JSON.stringify(read.value).slice(0, 300) : `${read.status} ${read.error}` })
      const after = await funds('after Decline')
      if (!read.ok || read.value.status !== 'declined' || after.length !== 1) {
        return fail(`declined from its link, request 2 must read back declined with nothing funded; it reads ${read.ok ? read.value.status : `${read.status} ${read.error}`} ` +
          `and ${agent.name}'s statement holds ${shown(after)}`)
      }

      return {
        pass: true,
        detail: `the SDK's key asked twice to fund ${agent.name} ${ASK_ULXC} µLXC and got two links with nothing funded, and approving on the key was refused 403; ` +
          `from the first link the sheet named your key “${keyName}” and Approve put one fund line of ${ASK_ULXC} µLXC on ${agent.name}'s statement under ${first.idempotency_key}, ` +
          `the link then saying it was approved; Decline on the second left it declined with that one line`,
      }
    },
  }
}
