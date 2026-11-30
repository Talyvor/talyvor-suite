// B28.44 — an agent asks through MCP for a higher daily limit (Lens B28.319's agent_request_limit), once a run, on a workspace
// of its own. The owner holds the agent to $5.00 a day and $100.00 a month in dollars, and the agent's own key asks for $20.00
// a day with a reason: Lens files it pending and the rules still read $5.00. With a passkey on, the owner's unsigned approval
// is refused on Lens and the rules still read $5.00. The request waits on Approvals in words, and the owner's Review then
// Approve there goes up signed: the rules now read $20.00 a day and still $100.00 a month.

import { fail } from './bank.ts'
import { RUN_SALT } from './oracles.ts'
import { settled, step, turnOnPasskey } from './pocketProblems/press.ts'
import type { Scenario, ScenarioCtx } from './scenarios.ts'
import { said } from './routes.ts'

const DAILY_MINOR = 500
const ASKED_MINOR = 2_000
const MONTHLY_MINOR = 10_000

interface Rules { currency?: string; daily_limit_minor?: number; monthly_limit_minor?: number }
interface Filed { id?: string; status?: string; filed_by?: string }

/**
 * The owner turns on a passkey, `unsigned` then checks Lens refuses an unsigned approval, and the owner approves the request
 * signed with that passkey: a reason when any of it does not hold.
 */
export type ApproveLimit = (ctx: ScenarioCtx, agentID: string, id: string, asker: string, unsigned: () => Promise<string | undefined>) => Promise<string | undefined>

/** ApproveLimit on the web app's Approvals, with the browser's virtual passkey. */
export const onApprovals: ApproveLimit = async (ctx, _agentID, id, asker, unsigned) => {
  // B68.7 — what waits for a yes is on Chats now; /approvals only redirects there.
  const page = await ctx.app.tab('/chats')
  try {
    const made = await turnOnPasskey(ctx, page)
    if (made !== undefined) return made
    const refused = await unsigned()
    if (refused !== undefined) return refused
    const signed: boolean[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith(`/limit-requests/${id}/approve`)) signed.push((r.postData() ?? '').includes('"assertion"'))
    })
    await page.goto(new URL('/chats', page.url()).toString())
    await settled(page)
    const row = page.locator(`[data-limit-request="${id}"]`)
    const words = (await row.innerText().catch(() => '')).trim()
    ctx.evidence.push({ note: `the request on Approvals: ${words.slice(0, 300)}` })
    if (!words.includes(`${asker} asks for a daily limit of $20.00`)) {
      return `Approvals does not list the agent's limit request in words; its row reads "${words.slice(0, 200)}"`
    }
    await row.getByRole('button', { name: 'Review' }).click()
    // B57.236 — Review opens the request in Pocket's approval sheet, and Approve is there, signed with the passkey.
    const sheet = page.getByRole('dialog', { name: `${asker} asks for a daily limit` })
    const approve = sheet.getByRole('button', { name: 'Approve with your passkey' })
    await approve.waitFor({ timeout: 10_000 }).catch(() => undefined)
    if (!(await approve.isVisible().catch(() => false))) return `Review on Approvals shows no Approve for the limit request; its sheet reads "${(await sheet.innerText().catch(() => '')).slice(0, 200)}"`
    await approve.click()
    await page.getByText(/^Approved\. .* daily limit is now /).waitFor({ timeout: 30_000 }).catch(() => undefined)
    ctx.evidence.push({ note: `Approvals after Approve: ${(await page.locator('main').innerText().catch(() => '')).trim().slice(0, 300)}` })
    if (signed.at(-1) !== true) return `Approve on Approvals must go up signed with the passkey; it ${signed.length === 0 ? 'sent nothing' : 'went up unsigned'}`
    return undefined
  } finally {
    await page.close()
  }
}

export function limitRequest(approve: ApproveLimit = onApprovals): Scenario {
  return {
    id: 'limit-request',
    owner: 'talyvor-suite',
    own: true,
    items: ['B28.44', 'B28.319'],
    feature: 'Agent wallets',
    agents: 1,
    title: "an agent asks through MCP for a higher daily limit and its rules do not change; the owner approves it from Approvals, " +
      'signed with the passkey, and only then does its daily limit read $20.00',
    run: async (ctx) => {
      const { lens } = ctx.env
      const owner = ctx.app.user
      const agent = await lens.createAgent(owner, `Limit asker ${RUN_SALT}`)
      const rulesPath = `/v1/workspaces/{ws}/agents/${agent.id}/rules`
      const set = await step(ctx, 'PUT', rulesPath, { currency: 'USD', daily_limit_minor: DAILY_MINOR, monthly_limit_minor: MONTHLY_MINOR },
        `the owner holds ${agent.name} to $5.00 a day and $100.00 a month`)
      if (!set.ok) return fail(`setting ${agent.name}'s rules answered ${said(set)}`)
      const k = await step<{ key: string }>(ctx, 'POST', `/v1/workspaces/{ws}/agents/${agent.id}/keys`, { name: 'limit-request' }, `${agent.name} is issued its own key`)
      if (!k.ok) return fail(`issuing ${agent.name} a key answered ${said(k)}`)
      const daily = async (note: string) => {
        const r = await step<Rules>(ctx, 'GET', rulesPath, undefined, note)
        return r.ok ? r.value : undefined
      }

      // The agent's own key asks through MCP: Lens files it pending, and the rules do not change.
      const asked = await lens.as(k.value.key, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'agent_request_limit', arguments: { daily_limit_minor: ASKED_MINOR, reason: `A larger crawl tonight ${RUN_SALT}` } } })
      ctx.evidence.push({ note: `${agent.name}'s own key calls agent_request_limit for $20.00 a day`, answer: `${asked.status} ${asked.text.slice(0, 400)}` })
      let filed: Filed = {}
      try {
        const rpc = JSON.parse(asked.text) as { result?: { isError?: boolean; content?: { text?: string }[] } }
        if (rpc.result?.isError !== true) filed = JSON.parse(rpc.result?.content?.[0]?.text ?? '{}') as Filed
      } catch { /* filed stays empty, and that is the failure below */ }
      if (filed.status !== 'pending' || !filed.id || filed.filed_by !== 'agent') return fail(`the agent's request must be filed pending, by the agent; Lens answered ${asked.status} ${asked.text.slice(0, 300)}`)
      const before = await daily(`${agent.name}'s rules after it asked`)
      if (before?.daily_limit_minor !== DAILY_MINOR) return fail(`asking must change nothing: the daily limit reads ${before?.daily_limit_minor}, not ${DAILY_MINOR}`)

      const unsigned = async () => {
        const r = await step(ctx, 'POST', `/v1/workspaces/{ws}/agents/${agent.id}/rules/proposals/${filed.id}/approve`, {}, 'the owner approves on Lens, unsigned')
        const kept = await daily(`${agent.name}'s rules after the unsigned approval`)
        if (r.status !== 403) return `with a passkey, an unsigned approval must be refused 403; Lens answered ${said(r)}`
        return kept?.daily_limit_minor === DAILY_MINOR ? undefined : `the refused approval changed the daily limit to ${kept?.daily_limit_minor}`
      }
      const approved = await approve(ctx, agent.id, filed.id, agent.name, unsigned)
      if (approved !== undefined) return fail(approved)

      const after = await daily(`${agent.name}'s rules once the owner approved`)
      if (after?.daily_limit_minor !== ASKED_MINOR || after.monthly_limit_minor !== MONTHLY_MINOR) {
        return fail(`approved, the daily limit must read ${ASKED_MINOR} and the monthly ${MONTHLY_MINOR}; they read ${after?.daily_limit_minor} and ${after?.monthly_limit_minor}`)
      }
      return { pass: true, detail: `the agent's request was filed pending and the daily limit stayed ${DAILY_MINOR}; the unsigned approval was refused 403 and changed nothing; ` +
        `approved signed, the daily limit reads ${DAILY_MINOR} → ${ASKED_MINOR} and the monthly stays ${MONTHLY_MINOR}` }
    },
  }
}
