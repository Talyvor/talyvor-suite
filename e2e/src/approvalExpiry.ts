// B17.593 — an approval the agent does not use expires (B28.39, on Lens B50.18 and B28.314), once a run, on a workspace of its own.
// On Lens's API the owner opens two agents, funds the payer 0.4 LXC and sets its approval amount at 0.05 LXC. On its own key the
// payer pays the payee 0.1 LXC: held, pending_approval, naming the approval it filed, which the owner approves. Lens answers it
// approved and lasting exactly 24 hours from the tap, and Approvals' Decided row says "Not used yet: it expires" at that time. The
// synthetic key brings its end to now, as 24 hours unused would (talyvor-lens B62.13), and the payer sends the same payment again:
// it must be held for a fresh approval because the approval expired, with not one line on either agent's account. The old
// approval reads back expired, approving it again is 404, and its Decided row says "Approved, but not used within 24 hours". A Lens
// whose approval never ends FAILs; a Lens without B62.13 is a SKIP, never a pass, since nothing else ends an approval inside a run.

import { ACTION_TIMEOUT_MS, fail } from './bank.ts'
import type { AgentApproval, AgentLine, Answered } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { CannotTest, type Scenario, type ScenarioCtx } from './scenarios.ts'

const FUND_ULXC = 400_000
const APPROVAL_ABOVE_ULXC = 50_000
const PAY_ULXC = 100_000
const DAY_MS = 24 * 3_600_000
/** Lens's answer, in a line. */
const said = <T>(r: Answered<T>): string => `${r.status} ${r.ok ? JSON.stringify(r.value).slice(0, 300) : `"${r.error}"`}`
/** apps/web/src/areas/lens/WalletScreens.tsx, the Decided row of an approved approval not used yet (B28.39). */
export const NOT_USED_YET = 'Not used yet: it expires'
/** The same row once it lapsed unused. */
export const LAPSED = 'Approved, but not used within 24 hours'

/** The Decided row of approval `id` on Approvals: its text ('' when there is none), and `iso` as the screen's clock writes it, HH:MM. */
export type DecidedRow = (ctx: ScenarioCtx, id: string, iso: string) => Promise<{ text: string; at: string }>

/**
 * On Approvals in a tab of the owner's own: the Decided row of the approval, once it is drawn. B68.7 — Approvals' list,
 * decided rows and all, is on Chats now (/approvals only redirects there).
 */
async function onScreen(ctx: ScenarioCtx, id: string, iso: string): Promise<{ text: string; at: string }> {
  const page = await ctx.app.tab('/chats')
  try {
    const row = page.locator(`[data-decided="${id}"]`)
    await row.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS }).catch(() => undefined)
    const at = await page.evaluate((x) => new Date(x).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }), iso)
    return { text: (await row.count()) === 0 ? '' : (await row.innerText()).replace(/\s+/g, ' ').trim(), at }
  } finally {
    await page.close()
  }
}

export function approvalExpiry(decidedRow: DecidedRow = onScreen): Scenario {
  return {
    id: 'approval-expiry',
    owner: 'talyvor-suite',
    own: true,
    agents: 2,
    feature: 'Agent Wallets',
    items: ['B28.39', 'B28.314'],
    title: "an agent's approved payment left unused past its 24 hours expires: Approvals says until when it lasts, and the retry after " +
      'that is held for a fresh approval with nothing on either agent\'s account',
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user

      // 1. Two agents, the payer funded 0.4 LXC, asking the owner above 0.05 LXC, and its own key.
      const payer = await lens.createAgent(user, `Expiring approval ${RUN_SALT}`)
      const payee = await lens.createAgent(user, `Expiry payee ${RUN_SALT}`)
      const book = await lens.agentBook(user)
      if (book.unallocated_ulxc < FUND_ULXC) throw new CannotTest(`the workspace has ${book.unallocated_ulxc} µLXC free, under the ${FUND_ULXC} µLXC its agent is funded`)
      await lens.fundAgent(user, payer.id, FUND_ULXC)
      const rules = await lens.act(user, 'PUT', `/v1/workspaces/{ws}/agents/${payer.id}/rules`, { ...await lens.agentRules(user, payer.id), approval_above_ulxc: APPROVAL_ABOVE_ULXC })
      ctx.evidence.push({ note: `${payer.name} asks the owner above ${APPROVAL_ABOVE_ULXC} µLXC`, answer: said(rules) })
      if (!rules.ok) return fail(`setting ${payer.name}'s approval amount to ${APPROVAL_ABOVE_ULXC} µLXC answered ${said(rules)}`)
      const k = await lens.act<{ key: string }>(user, 'POST', `/v1/workspaces/{ws}/agents/${payer.id}/keys`, { name: 'approval-expiry' })
      if (!k.ok) throw new Error(`issuing ${payer.name} a key answered ${k.status} ${k.error}`)
      const memo = `approval expiry ${RUN_SALT}`
      const pay = async (note: string) => {
        const got = await lens.payAsAgent(k.value.key, user.workspaceID, payer.id, payee.id, PAY_ULXC, memo)
        ctx.evidence.push({ note: `${payer.name} pays ${payee.name} ${PAY_ULXC} µLXC on its key, ${note}`, answer: got.ok ? `${got.status} ${got.value.entry_id}` : `${got.status} ${got.error}` })
        return got
      }
      const read = async (id: string, when: string): Promise<AgentApproval | undefined> => {
        const a = (await lens.agentApprovals(user)).find((x) => x.id === id)
        ctx.evidence.push({ note: `Lens's approvals list has ${id} ${when}`, answer: JSON.stringify(a ?? null).slice(0, 400) })
        return a
      }
      /** Every line on both agents' accounts. */
      const ledger = async () => ({ payer: await lens.agentLines(user, payer.id), payee: await lens.agentLines(user, payee.id) })
      const line = (l: AgentLine) => `${l.kind} ${l.amount_ulxc} → ${l.balance_after_ulxc}`
      const added = (now: AgentLine[], was: AgentLine[]) => now.filter((l) => !was.some((o) => o.entry_id === l.entry_id))

      // 2. 0.1 LXC, above the approval amount: held, naming the approval it filed, which the owner approves.
      const asked = await pay('above its approval amount')
      if (asked.ok || !asked.held) return fail(`${PAY_ULXC} µLXC above ${payer.name}'s approval amount must be held pending_approval naming an approval; Lens answered ${asked.status} ${asked.ok ? asked.value.entry_id : asked.error}`)
      const filed = asked.held
      const approved = await lens.act<AgentApproval>(user, 'POST', `/v1/workspaces/{ws}/agents/approvals/${filed}/approve`, {})
      ctx.evidence.push({ note: `the owner approves ${filed}`, answer: said(approved) })
      if (!approved.ok) return fail(`the owner's approval of ${filed} answered ${said(approved)}`)
      const { decided_at: decided, expires_at: ends } = approved.value
      if (approved.value.status !== 'approved' || !decided || !ends || Date.parse(ends) - Date.parse(decided) !== DAY_MS) {
        return fail(`approved, ${filed} must last exactly 24 hours from the tap (Lens B50.18); Lens answered it ${approved.value.status}, decided ${decided ?? 'never'}, expiring ${ends ?? 'never'}`)
      }
      const listed = await read(filed, 'once approved')
      if (listed?.status !== 'approved' || listed.expires_at === undefined || Date.parse(listed.expires_at) !== Date.parse(ends)) {
        return fail(`the approvals list must show ${filed} approved and expiring ${ends}; it shows ${listed?.status ?? 'nothing'} expiring ${listed?.expires_at ?? 'never'}`)
      }
      const unused = await decidedRow(ctx, filed, ends)
      ctx.evidence.push({ note: `the Decided row of ${filed} on Approvals, approved and not used`, answer: unused.text === '' ? '(no row)' : unused.text.slice(0, 300) })
      if (!unused.text.includes(NOT_USED_YET) || !unused.text.includes(unused.at)) {
        return fail(`approved and not used, the Decided row of ${filed} on Approvals must say "${NOT_USED_YET}" at ${unused.at}; it reads "${unused.text === '' ? '(no row)' : unused.text.slice(0, 200)}"`)
      }

      // 3. Its end brought to now, as 24 hours unused would; then the same payment again.
      const expired = await lens.expireApproval(user, filed)
      ctx.evidence.push({ note: `the approval ${filed} brought to its end with the synthetic key`, answer: `${expired.status} ${expired.ok ? JSON.stringify(expired.value) : expired.error}` })
      if (expired.status === 404 || expired.status === 405) {
        throw new CannotTest(`Lens has no way for the testers to bring an approval's 24 hours to their end (talyvor-lens B62.13, POST /v1/synthetic/workspaces/{ws}/agents/approvals/{id}/expire ` +
          `answered ${expired.status}); nothing else ends an approval inside a run`)
      }
      if (!expired.ok) return fail(`bringing the approved ${filed} to its end with the synthetic key must answer 200; Lens answered ${expired.status} "${expired.error}"`)
      const was = await ledger()
      const retried = await pay('after its approval expired')
      const now = await ledger()
      const moves = [...added(now.payer, was.payer), ...added(now.payee, was.payee)]
      if (retried.ok || !retried.held || retried.held === filed || !/expired/i.test(retried.error) || moves.length > 0) {
        return fail(`after ${filed} expired unused, ${payer.name}'s same payment must be held for a fresh approval because the approval expired, with nothing posted; Lens answered ` +
          `${retried.status} ${retried.ok ? `paid ${retried.value.entry_id}` : retried.error.slice(0, 200)}${moves.length > 0 ? `, and posted ${moves.map(line).join(', ')}` : ''}`)
      }

      // 4. The old approval reads back expired and cannot be approved again, and Approvals says it lapsed.
      const lapsed = await read(filed, 'after the retry')
      if (lapsed?.status !== 'expired') return fail(`left unused past its end, ${filed} must read back expired; the approvals list shows it ${lapsed?.status ?? 'nowhere'}`)
      const again = await lens.act(user, 'POST', `/v1/workspaces/{ws}/agents/approvals/${filed}/approve`, {})
      ctx.evidence.push({ note: `the owner approves the expired ${filed} again`, answer: said(again) })
      if (again.status !== 404) return fail(`approving the expired ${filed} again must answer 404; Lens answered ${said(again)}`)
      const row = await decidedRow(ctx, filed, ends)
      ctx.evidence.push({ note: `the Decided row of ${filed} on Approvals, expired`, answer: row.text === '' ? '(no row)' : row.text.slice(0, 300) })
      if (!row.text.includes(LAPSED) || row.text.includes(NOT_USED_YET)) {
        return fail(`expired unused, the Decided row of ${filed} on Approvals must say "${LAPSED}" and no longer "${NOT_USED_YET}"; it reads "${row.text === '' ? '(no row)' : row.text.slice(0, 200)}"`)
      }

      return {
        pass: true,
        detail: `${PAY_ULXC} µLXC from ${payer.name} approved and lasting 24 hours from the tap (to ${ends}), shown on Approvals as "${NOT_USED_YET}" at ${unused.at}; ` +
          `brought to its end unused, the retry was held for a fresh approval ${retried.held} with nothing posted on either agent's account, ${filed} reads back expired ` +
          `(approving it again 404), and Approvals says "${LAPSED}"`,
      }
    },
  }
}
