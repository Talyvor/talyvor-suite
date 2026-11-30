// B17.594 — every approval keeps who decided it and the note they wrote (B28.42, on Lens B28.317), once a run, on a workspace of
// its own. On Lens's API the owner opens two agents, funds the payer 0.4 LXC and sets its approval amount at 0.05 LXC. On its own
// key the payer pays the payee 0.1 LXC: held, naming the approval it filed. On that approval's sheet the owner writes a note for
// the record and approves it; Lens must read it back approved by the owner (decided_by "jwt:user:<id>") with that note, and the
// payer's retry is paid: one pay line of 0.1 LXC on its account and the same in on the payee's. A second 0.1 LXC is held, and the
// owner declines it from its sheet with another note: Lens reads it back declined by the owner with that note, and nothing moves.
// The payer's own key reads the approvals list with neither decided_by nor a note on either, and Approvals' Decided rows say
// "by you" and each note. A Lens or a screen that keeps no record FAILs.

import { ACTION_TIMEOUT_MS, fail } from './bank.ts'
import type { AgentApproval, AgentLine, Answered } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { CannotTest, type Scenario, type ScenarioCtx } from './scenarios.ts'

const FUND_ULXC = 400_000
const APPROVAL_ABOVE_ULXC = 50_000
const PAY_ULXC = 100_000
/** Lens's answer, in a line. */
const said = <T>(r: Answered<T>): string => `${r.status} ${r.ok ? JSON.stringify(r.value).slice(0, 300) : `"${r.error}"`}`
/** apps/web/src/areas/lens/ApprovalSheet.tsx, the note field on the sheet and on its Decline form (B28.42). */
export const NOTE_FIELD = 'Note for the record (optional, the agent does not see it)'
/** apps/web/src/areas/lens/decisionRecord.tsx: the owner deciding in their own account. */
export const BY_YOU = 'by you'
/** The same file's line for a note: Note: “<note>”. */
export const noteLine = (note: string) => `Note: “${note}”`
/** How Lens names the owner who decided (Lens B28.317, as its audit rows do); a member by role has ":role:<role>" after it. */
const OWNER = /^jwt:user:[^:]+$/

/** The owner approves or declines approval `id` with `note`: '' once it is decided, or what went wrong. */
export type Decide = (ctx: ScenarioCtx, id: string, decision: 'approve' | 'deny', note: string) => Promise<string>
/** The Decided row of approval `id` on Approvals: its text, '' when there is none. */
export type DecidedRow = (ctx: ScenarioCtx, id: string) => Promise<string>

/**
 * On approval `id`'s sheet over Approvals, in a tab of the owner's own: the note written, then Approve, or Decline and
 * Decline. B68.7 — over Chats now, at /chats?approval=<id> (/approvals only redirects there).
 */
async function onSheet(ctx: ScenarioCtx, id: string, decision: 'approve' | 'deny', note: string): Promise<string> {
  const page = await ctx.app.tab(`/chats?approval=${encodeURIComponent(id)}`)
  try {
    const sheet = page.getByRole('dialog', { name: /wants to pay/ })
    const approve = sheet.getByRole('button', { name: 'Approve', exact: true })
    await approve.waitFor({ timeout: ACTION_TIMEOUT_MS }).catch(() => undefined)
    if (!(await approve.isVisible().catch(() => false))) return `the sheet of ${id} shows no Approve; it reads "${(await sheet.innerText().catch(() => '')).slice(0, 200)}"`
    let form = sheet
    if (decision === 'deny') {
      await sheet.getByRole('button', { name: 'Decline', exact: true }).click()
      form = page.getByRole('dialog', { name: /^Decline / })
      await form.waitFor({ timeout: ACTION_TIMEOUT_MS }).catch(() => undefined)
    }
    const field = form.getByLabel(NOTE_FIELD)
    if (!(await field.isVisible().catch(() => false))) return `${decision === 'deny' ? 'the Decline form' : 'the sheet'} of ${id} has no "${NOTE_FIELD}" field`
    await field.fill(note)
    await form.getByRole('button', { name: decision === 'deny' ? 'Decline' : 'Approve', exact: true }).click()
    const done = page.getByRole('status').filter({ hasText: decision === 'deny' ? /^Declined/ : /^Approved/ })
    const ok = await done.waitFor({ timeout: ACTION_TIMEOUT_MS }).then(() => true, () => false)
    if (!ok) return `no ${decision === 'deny' ? 'Declined' : 'Approved'} was confirmed on the sheet of ${id}; the screen says: ${(await page.getByRole('alert').allInnerTexts()).join(' | ') || 'nothing'}`
    return ''
  } finally {
    await page.close()
  }
}

/**
 * On Approvals in a tab of the owner's own: the Decided row of the approval, once it is drawn. B68.7 — Approvals' list,
 * decided rows and all, is on Chats now (/approvals only redirects there).
 */
async function onScreen(ctx: ScenarioCtx, id: string): Promise<string> {
  const page = await ctx.app.tab('/chats')
  try {
    const row = page.locator(`[data-decided="${id}"]`)
    await row.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS }).catch(() => undefined)
    if ((await row.count()) === 0) return ''
    // The record line is drawn once the owner's roles are read (decisionRecord.tsx), a moment after the row.
    await row.getByText(BY_YOU).waitFor({ timeout: ACTION_TIMEOUT_MS }).catch(() => undefined)
    return (await row.innerText()).replace(/\s+/g, ' ').trim()
  } finally {
    await page.close()
  }
}

export function decisionRecord(decide: Decide = onSheet, decidedRow: DecidedRow = onScreen): Scenario {
  return {
    id: 'approval-decision-record',
    owner: 'talyvor-suite',
    own: true,
    agents: 2,
    feature: 'Agent Wallets',
    items: ['B28.42', 'B28.317'],
    title: "the owner approves one of an agent's payments and declines another from the approval sheet, each with a note: Lens keeps " +
      "who decided and the note, the approved one is paid once, the agent's key reads neither, and Approvals shows both",
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user

      // 1. Two agents, the payer funded 0.4 LXC, asking the owner above 0.05 LXC, and its own key.
      const payer = await lens.createAgent(user, `Recorded approvals ${RUN_SALT}`)
      const payee = await lens.createAgent(user, `Record payee ${RUN_SALT}`)
      const book = await lens.agentBook(user)
      if (book.unallocated_ulxc < FUND_ULXC) throw new CannotTest(`the workspace has ${book.unallocated_ulxc} µLXC free, under the ${FUND_ULXC} µLXC its agent is funded`)
      await lens.fundAgent(user, payer.id, FUND_ULXC)
      const rules = await lens.act(user, 'PUT', `/v1/workspaces/{ws}/agents/${payer.id}/rules`, { ...await lens.agentRules(user, payer.id), approval_above_ulxc: APPROVAL_ABOVE_ULXC })
      ctx.evidence.push({ note: `${payer.name} asks the owner above ${APPROVAL_ABOVE_ULXC} µLXC`, answer: said(rules) })
      if (!rules.ok) return fail(`setting ${payer.name}'s approval amount to ${APPROVAL_ABOVE_ULXC} µLXC answered ${said(rules)}`)
      const k = await lens.act<{ key: string }>(user, 'POST', `/v1/workspaces/{ws}/agents/${payer.id}/keys`, { name: 'approval-decision-record' })
      if (!k.ok) throw new Error(`issuing ${payer.name} a key answered ${k.status} ${k.error}`)
      const pay = async (memo: string, note: string) => {
        const got = await lens.payAsAgent(k.value.key, user.workspaceID, payer.id, payee.id, PAY_ULXC, memo)
        ctx.evidence.push({ note: `${payer.name} pays ${payee.name} ${PAY_ULXC} µLXC on its key, ${note}`, answer: got.ok ? `${got.status} ${got.value.entry_id}` : `${got.status} ${got.error}` })
        return got
      }
      /** Every line on both agents' accounts. */
      const ledger = async () => ({ payer: await lens.agentLines(user, payer.id), payee: await lens.agentLines(user, payee.id) })
      const line = (l: AgentLine) => `${l.kind} ${l.amount_ulxc} → ${l.balance_after_ulxc}`
      const added = (now: AgentLine[], was: AgentLine[]) => now.filter((l) => !was.some((o) => o.entry_id === l.entry_id))
      /** The owner's decision with `note`, then Lens's record of it: undefined when it names the owner and keeps the note. */
      const decideAndRead = async (id: string, decision: 'approve' | 'deny', note: string, status: AgentApproval['status']): Promise<string | undefined> => {
        const wrong = await decide(ctx, id, decision, note)
        ctx.evidence.push({ note: `the owner ${decision === 'deny' ? 'declines' : 'approves'} ${id} with the note "${note}"`, answer: wrong || 'done' })
        if (wrong !== '') return wrong
        const a = (await lens.agentApprovals(user)).find((x) => x.id === id)
        ctx.evidence.push({ note: `Lens's approvals list has ${id} once decided`, answer: JSON.stringify(a ?? null).slice(0, 400) })
        if (a?.status !== status || !OWNER.test(a.decided_by ?? '') || a.decision_note !== note) {
          return `${decision === 'deny' ? 'declined' : 'approved'} by the owner with a note, ${id} must read back ${status}, decided_by the owner (jwt:user:<id>) and decision_note "${note}" ` +
            `(Lens B28.317); Lens's list shows it ${a?.status ?? 'nowhere'}, decided by ${a?.decided_by || 'no one'}, with ${a?.decision_note ? `the note "${a.decision_note}"` : 'no note'}`
        }
        return undefined
      }

      // 2. 0.1 LXC, above the approval amount: held; approved on its sheet with a note, kept by Lens with who approved it.
      const approveNote = `Approved for the April run ${RUN_SALT}`
      const asked = await pay(`decision record ${RUN_SALT}`, 'above its approval amount')
      if (asked.ok || !asked.held) return fail(`${PAY_ULXC} µLXC above ${payer.name}'s approval amount must be held pending_approval naming an approval; Lens answered ${asked.status} ${asked.ok ? asked.value.entry_id : asked.error}`)
      const approvedID = asked.held
      const unapproved = await decideAndRead(approvedID, 'approve', approveNote, 'approved')
      if (unapproved !== undefined) return fail(unapproved)

      // 3. The retry is paid once: the ledger rows on both agents' accounts.
      const was = await ledger()
      const paid = await pay(`decision record ${RUN_SALT}`, 'once approved')
      const now = await ledger()
      const out = added(now.payer, was.payer)
      const into = added(now.payee, was.payee)
      if (!paid.ok || out.length !== 1 || out[0].amount_ulxc !== -PAY_ULXC || into.length !== 1 || into[0].amount_ulxc !== PAY_ULXC) {
        return fail(`approved, ${payer.name}'s retry must be paid once: ${-PAY_ULXC} µLXC on its account and ${PAY_ULXC} on ${payee.name}'s; Lens answered ` +
          `${paid.status} ${paid.ok ? paid.value.entry_id : paid.error.slice(0, 200)} and posted ${[...out, ...into].map(line).join(', ') || 'nothing'}`)
      }

      // 4. Another 0.1 LXC, held; declined on its sheet with a note, kept by Lens with who declined it, and nothing moves.
      const denyNote = `Not this supplier ${RUN_SALT}`
      const second = await pay(`decision record declined ${RUN_SALT}`, 'a second time')
      if (second.ok || !second.held || second.held === approvedID) return fail(`a second ${PAY_ULXC} µLXC from ${payer.name} must be held for an approval of its own; Lens answered ${second.status} ${second.ok ? second.value.entry_id : second.error}`)
      const deniedID = second.held
      const before = await ledger()
      const undenied = await decideAndRead(deniedID, 'deny', denyNote, 'denied')
      if (undenied !== undefined) return fail(undenied)
      const after = await ledger()
      const moved = [...added(after.payer, before.payer), ...added(after.payee, before.payee)]
      if (moved.length > 0) return fail(`declining ${deniedID} must move nothing; it posted ${moved.map(line).join(', ')}`)

      // 5. The payer's own key reads the approvals list with no record on either: the note is for people only.
      const asAgent = await lens.as(k.value.key, 'GET', `/v1/workspaces/${user.workspaceID}/agents/approvals`)
      ctx.evidence.push({ note: `${payer.name}'s own key reads the approvals list`, answer: `${asAgent.status} ${asAgent.text.slice(0, 400)}` })
      if (asAgent.status === 200) {
        const seen = ((JSON.parse(asAgent.text) as { approvals?: AgentApproval[] | null }).approvals ?? []).filter((a) => a.id === approvedID || a.id === deniedID)
        const told = seen.filter((a) => !!a.decided_by || !!a.decision_note)
        if (told.length > 0) {
          return fail(`an agent's own key must read the approvals list without who decided or the note (Lens B28.317); ${payer.name}'s key reads ` +
            told.map((a) => `${a.id} decided by ${a.decided_by || 'no one'} with ${a.decision_note ? `"${a.decision_note}"` : 'no note'}`).join(', '))
        }
      } else if (asAgent.status !== 401 && asAgent.status !== 403) {
        return fail(`${payer.name}'s own key reading the approvals list must answer 200 without the record, or refuse it; Lens answered ${asAgent.status} ${asAgent.text.slice(0, 200)}`)
      }

      // 6. Approvals' Decided rows say who decided each and the note kept with it.
      for (const [id, note] of [[approvedID, approveNote], [deniedID, denyNote]] as const) {
        const row = await decidedRow(ctx, id)
        ctx.evidence.push({ note: `the Decided row of ${id} on Approvals`, answer: row === '' ? '(no row)' : row.slice(0, 300) })
        if (!row.includes(BY_YOU) || !row.includes(noteLine(note))) {
          return fail(`decided by the owner with a note, the Decided row of ${id} on Approvals must say "${BY_YOU}" and ${noteLine(note)}; it reads "${row === '' ? '(no row)' : row.slice(0, 200)}"`)
        }
      }

      return {
        pass: true,
        detail: `${approvedID} approved and ${deniedID} declined from their sheets, each read back by Lens as decided by the owner with its note; the approved retry paid ` +
          `${PAY_ULXC} µLXC once (${line(out[0])} on ${payer.name}, ${line(into[0])} on ${payee.name}), the decline moved nothing, ${payer.name}'s key ` +
          `${asAgent.status === 200 ? 'reads neither record' : `is refused the list (${asAgent.status})`}, and Approvals says "${BY_YOU}" and each note`,
      }
    },
  }
}
