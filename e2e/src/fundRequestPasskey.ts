// B17.604 — a fund request approved from its link with the passkey (B28.478, on Lens B50.67), once a run, on a workspace of its own.
// The owner's SDK asks on its key to fund an agent 0.1 LXC and gets the link. The owner opens it in the app and turns on approving
// with Face ID on Approvals and devices. With a passkey on, Lens refuses the owner's unsigned approval 403 and nothing is funded. Then
// Approve on the sheet reads a fresh challenge, the passkey signs it, and the app sends exactly {assertion}: the agent's statement holds
// one fund line of 0.1 LXC whose ref is the request's key. B17.600 plays the same link in a workspace with no key.

import { randomBytes } from 'node:crypto'
import { ACTION_TIMEOUT_MS, fail } from './bank.ts'
import type { FundRequest } from './fundRequestLink.ts'
import type { AgentLine } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { turnOnPasskey } from './pocketProblems/press.ts'
import { CannotTest, type Scenario, type ScenarioCtx } from './scenarios.ts'

/** What the SDK asks for, in µLXC. */
const ASK_ULXC = 100_000

/** What the sheet showed, the body Approve sent and the BFF's answer. */
export interface SignedSeen { text: string; sent: string; status: number; body: string }

/**
 * Opens `link` as the owner, turns on a passkey, lets `unsigned` check Lens refuses an unsigned approval, and presses Approve on the
 * sheet: what was seen and sent, or a reason when any of it does not hold.
 */
export type ApproveSigned = (ctx: ScenarioCtx, link: string, agentName: string, unsigned: () => Promise<string | undefined>) => Promise<SignedSeen | string>

/** ApproveSigned in the web app, with the browser's virtual passkey: the sheet over the agent's page. */
export const onSheet: ApproveSigned = async (ctx, link, agentName, unsigned) => {
  const page = await ctx.app.tab(link)
  try {
    const made = await turnOnPasskey(ctx, page)
    if (made !== undefined) return made
    const refused = await unsigned()
    if (refused !== undefined) return refused
    const sheet = page.getByRole('dialog', { name: `Add money to ${agentName}` })
    await sheet.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS })
    await sheet.getByText(/Your key “/).first().waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS }).catch(() => undefined)
    const text = (await sheet.innerText()).replace(/\s+/g, ' ').trim()
    const approve = sheet.getByRole('button', { name: 'Approve', exact: true })
    if (!(await approve.isVisible().catch(() => false))) return `with this browser's passkey on, the sheet at ${link} offers no Approve; it reads "${text.slice(0, 300)}"`
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.startsWith('/api/fund-requests/') && new URL(r.url()).pathname.endsWith('/approve'),
        { timeout: 30_000 }),
      approve.click({ timeout: ACTION_TIMEOUT_MS }),
    ])
    return { text, sent: res.request().postData() ?? '', status: res.status(), body: (await res.text().catch(() => '')).slice(0, 300) }
  } finally {
    await page.close()
  }
}

export function fundRequestPasskey(approve: ApproveSigned = onSheet): Scenario {
  return {
    id: 'fund-request-passkey',
    owner: 'talyvor-suite',
    own: true,
    agents: 1,
    feature: 'Agent Wallets',
    items: ['B28.478', 'B50.67', 'B17.604'],
    title: "the owner's SDK asks on its key to fund an agent; with a passkey on, Lens refuses the owner's unsigned approval and nothing moves, " +
      "and Approve on the link's sheet goes up signed with the passkey: the agent's statement holds one fund line under the request's key",
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const ws = user.workspaceID

      // 1. An agent, a key of the owner's own as their SDK holds one, and on it a request to fund the agent: pending, with its link.
      const agent = await lens.createAgent(user, `Signed fund asker ${RUN_SALT}`)
      const book = await lens.agentBook(user)
      if (book.unallocated_ulxc < ASK_ULXC) throw new CannotTest(`the workspace has ${book.unallocated_ulxc} µLXC free, under the ${ASK_ULXC} µLXC its agent is asked for`)
      const keyName = `Owner SDK ${RUN_SALT}`
      const minted = await lens.act<{ key: string; id: string }>(user, 'POST', '/v1/workspaces/{ws}/api-keys', { name: keyName, scopes: ['admin'] })
      ctx.evidence.push({ note: `the owner makes the key "${keyName}"`, answer: `${minted.status} ${minted.ok ? minted.value.id : minted.error}` })
      if (!minted.ok) return fail(`the owner making a key for their SDK answered ${minted.status} ${minted.error}`)
      const idem = `e2e-fund-request-${randomBytes(8).toString('hex')}`
      const got = await lens.as(minted.value.key, 'POST', `/v1/workspaces/${ws}/agents/${agent.id}/fund-requests`, { amount_ulxc: ASK_ULXC }, { 'Idempotency-Key': idem })
      ctx.evidence.push({ note: `the SDK asks, on its key, to fund ${agent.name} ${ASK_ULXC} µLXC`, answer: `${got.status} ${got.text.slice(0, 400)}` })
      if (got.status !== 201) return fail(`the SDK's request to fund ${agent.name} must answer 201; Lens answered ${got.status} ${got.text.slice(0, 200)}`)
      const r = JSON.parse(got.text) as FundRequest
      if (r.status !== 'pending' || r.idempotency_key !== idem) return fail(`the SDK's request must be pending under its key ${idem}; Lens answered ${r.status} under ${r.idempotency_key}`)
      const url = new URL(r.approval_url)
      const link = `${url.pathname}${url.search}`

      const funds = async (when: string): Promise<AgentLine[]> => {
        const lines = (await lens.agentLines(user, agent.id)).filter((l) => l.kind === 'fund')
        ctx.evidence.push({ note: `${agent.name}'s fund lines ${when}`, answer: JSON.stringify(lines).slice(0, 400) })
        return lines
      }
      const shown = (lines: AgentLine[]) => `[${lines.map((l) => `fund ${l.amount_ulxc} ref ${l.ref ?? '(none)'}`).join(', ')}]`

      // 2. With a passkey on, the owner's unsigned approval is refused and funds nothing.
      const unsigned = async (): Promise<string | undefined> => {
        const a = await lens.act(user, 'POST', `/v1/workspaces/{ws}/agents/fund-requests/${r.id}/approve`, {})
        ctx.evidence.push({ note: 'with a passkey on, the owner approves on Lens, unsigned', answer: `${a.status} ${a.ok ? '' : a.error}` })
        const after = await funds('after the unsigned approval')
        if (a.status !== 403) return `with a passkey on, an unsigned approval of a fund request must be refused 403; Lens answered ${a.status} ${a.ok ? '' : a.error}`
        return after.length === 0 ? undefined : `the refused approval funded ${agent.name}: its statement holds ${shown(after)}`
      }

      // 3. Approve on the link's sheet goes up signed, and funds the agent once.
      const seen = await approve(ctx, link, agent.name, unsigned)
      if (typeof seen === 'string') return fail(seen)
      ctx.evidence.push({ note: `the owner opens ${link} and presses Approve`, answer: `sent ${seen.sent.slice(0, 200)} — ${seen.status} ${seen.body} — the sheet read "${seen.text.slice(0, 300)}"` })
      if (!seen.text.includes(`Your key “${keyName}”`)) return fail(`the sheet at ${link} must say it was asked by your key “${keyName}”; it read "${seen.text.slice(0, 300)}"`)
      let sent: Record<string, unknown> = {}
      try { sent = JSON.parse(seen.sent || '{}') as Record<string, unknown> } catch { /* sent stays empty, and that is the failure below */ }
      const fields = Object.keys(sent)
      if (fields.length !== 1 || fields[0] !== 'assertion' || typeof sent.assertion !== 'object' || sent.assertion === null) {
        return fail(`with a passkey on, Approve on the sheet must send exactly {assertion}, signed with the passkey; it sent ${seen.sent === '' ? 'no body' : seen.sent.slice(0, 200)}`)
      }
      if (seen.status !== 200) return fail(`Approve on the sheet at ${link}, signed, must answer 200; the BFF answered ${seen.status} ${seen.body}`)
      const once = await funds('after Approve, signed')
      if (once.length !== 1 || once[0].amount_ulxc !== ASK_ULXC || once[0].ref !== idem) {
        return fail(`approved signed from its link, the request must fund ${agent.name} once: one fund line of ${ASK_ULXC} µLXC whose ref is ${idem}; its statement holds ${shown(once)}`)
      }

      return {
        pass: true,
        detail: `the SDK's key asked to fund ${agent.name} ${ASK_ULXC} µLXC; with a passkey on, the owner's unsigned approval was refused 403 with nothing funded; ` +
          `from the link the sheet named your key “${keyName}”, Approve sent exactly {assertion} signed with the passkey, and ${agent.name}'s statement holds one fund line of ${ASK_ULXC} µLXC under ${idem}`,
      }
    },
  }
}
