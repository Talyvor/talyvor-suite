// B17.612 — editing a schedule that pays a marketplace listing (B28.479), once a run, on a workspace of its own. A seller of the
// scenario's own publishes a listing at $1.00 a use; on Lens's API the owner makes an agent and schedules it to pay that listing
// every week, first in a week, with amount 0, which Lens stores as the listing's price. On the agent's page in the app the owner
// opens Scheduled payments, presses Edit on it and clears the amount: Save stays disabled saying "Type the most a use may cost",
// and Lens's schedule keeps its amount and memo. Opened again, the field holds its amount; the owner changes only the memo and
// saves: Lens holds the new memo at the amount it had. The agent's account holds no line, and the schedule is stopped.
// Without B28.479 the cleared field sends amount_ulxc 0, which Lens's edit refuses (unlike a create, it is not the price now).
// The marketplace is a hidden area (LAUNCH-PACK.md section 2): on a workspace without it there is no listing to pay, a SKIP.

import { randomUUID } from 'node:crypto'
import { ACTION_TIMEOUT_MS, fail } from './bank.ts'
import type { Answered, Listing, MarketOffer } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { said } from './routes.ts'
import { CannotTest, type Scenario, type ScenarioCtx } from './scenarios.ts'

const PRICE_USD_MICROS = 1_000_000
const ULXC_PER_USD_MICRO = 10
const WEEK_MS = 7 * 86_400_000
/** B28.479's words: the reason Save stays disabled while a listing schedule's amount is empty. */
export const EMPTY_REASON = 'Type the most a use may cost'

interface Schedule { id: string; to_listing_id?: string; amount_ulxc: number; memo?: string; every: string; active: boolean }

/** What the edit form did with its amount cleared: Save disabled or not, the form's words, and what a press of Save was answered. */
export interface Cleared { disabled: boolean; says: string; sent?: { status: number; text: string } }

/** The Scheduled payments dialog on an agent's page, in a tab of the owner's own. */
export interface ListingScheduleScreen {
  /** Edit on the schedule, its amount cleared; Save pressed only if it can be. */
  cleared: (sid: string) => Promise<Cleared>
  /** Edit opened afresh, only the memo changed, Save pressed: the amount field as it opened, and the edit's answer. */
  memo: (sid: string, memo: string) => Promise<{ amount: string; status: number; text: string }>
  close: () => Promise<void>
}

async function onScreen(ctx: ScenarioCtx, agentID: string): Promise<ListingScheduleScreen> {
  const page = await ctx.app.tab(`/agents/${agentID}`)
  const dialog = page.getByRole('dialog', { name: 'Scheduled payments' })
  const editForm = async (sid: string) => {
    if (!(await dialog.isVisible())) {
      await page.getByTestId('agent-setting-Scheduled payments').getByRole('button', { name: 'Scheduled payments', exact: true }).click({ timeout: ACTION_TIMEOUT_MS })
      await dialog.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS })
    }
    const form = dialog.getByTestId(`schedule-edit-${sid}`)
    if (await form.isVisible()) await form.getByRole('button', { name: 'Cancel', exact: true }).click({ timeout: ACTION_TIMEOUT_MS })
    await dialog.getByTestId(`schedule-${sid}`).getByRole('button', { name: 'Edit', exact: true }).click({ timeout: ACTION_TIMEOUT_MS })
    await form.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS })
    return form
  }
  const save = async (form: ReturnType<typeof dialog.getByTestId>, sid: string) => {
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/agents/schedules/${sid}/edit`, { timeout: ACTION_TIMEOUT_MS }),
      form.getByRole('button', { name: 'Save', exact: true }).click({ timeout: ACTION_TIMEOUT_MS }),
    ])
    return { status: res.status(), text: await res.text().catch(() => '') }
  }
  return {
    cleared: async (sid) => {
      const form = await editForm(sid)
      await form.getByLabel('Amount in dollars', { exact: true }).fill('')
      const button = form.getByRole('button', { name: 'Save', exact: true })
      const disabled = await button.isDisabled()
      const says = (await form.innerText()).replace(/\s+/g, ' ').trim()
      return disabled ? { disabled, says } : { disabled, says, sent: await save(form, sid) }
    },
    memo: async (sid, memo) => {
      const form = await editForm(sid)
      const amount = await form.getByLabel('Amount in dollars', { exact: true }).inputValue()
      await form.getByLabel('Memo', { exact: true }).fill(memo)
      return { amount, ...(await save(form, sid)) }
    },
    close: () => page.close(),
  }
}

export function scheduleListingEdit(open: (ctx: ScenarioCtx, agentID: string) => Promise<ListingScheduleScreen> = onScreen): Scenario {
  return {
    id: 'schedule-listing-edit',
    owner: 'talyvor-suite',
    own: true,
    agents: 1,
    feature: 'Agent wallets',
    items: ['B28.479', 'B17.612'],
    title: "editing a schedule that pays a listing: with the amount cleared Save stays disabled saying \"Type the most a use may cost\" and " +
      'Lens keeps it; an edit of only the memo sends the amount it had',
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const call = async <T>(who: typeof user, method: string, path: string, body: unknown, note: string): Promise<Answered<T>> => {
        const got = await lens.act<T>(who, method, path, body, method === 'POST' && path.endsWith('/licences') ? { 'Idempotency-Key': randomUUID() } : {})
        ctx.evidence.push({ note, answer: said(got) })
        return got
      }

      // 1. The marketplace only where the owner's workspace has it (Lens B59.1; a Lens with no areas route serves every area).
      const areas = await call<{ areas: string[] | null }>(user, 'GET', '/v1/workspaces/{ws}/areas', undefined, 'the areas the owner’s workspace has')
      if (areas.status !== 200 && areas.status !== 404) return fail(`reading the workspace's areas answered ${said(areas)}`)
      if (areas.ok && !(areas.value.areas ?? []).includes('marketplace')) throw new CannotTest('the marketplace is hidden on this workspace, so there is no listing a schedule can pay')

      // 2. A seller of the scenario's own publishes a listing at $1.00 a use.
      const [seller] = await lens.createUsers(1)
      const offers: MarketOffer[] = [{ kind: 'per_use', licence: 'commercial', price_usd_micros: PRICE_USD_MICROS }]
      const pub = await call<Listing>(seller, 'POST', '/v1/workspaces/{ws}/marketplace/listings', { kind: 'prompt', title: `Weekly digest ${RUN_SALT}`, description: '',
        visibility: 'public', artifact: { template: 'Digest {{topic}} for the week.', model: ctx.env.catalog?.[0]?.id ?? '' }, changelog: '', offers },
      'the seller publishes a listing at $1.00 a use')
      if (!pub.ok) return fail(`publishing the listing was refused: ${said(pub)}`)
      if (pub.value.review_status !== 'approved') {
        if (!lens.canModerate) throw new CannotTest(`the listing was ${pub.value.review_status}, and approving it needs a moderator key: LENS_MODERATOR_KEY`)
        const ok = await lens.moderate(pub.value.id, 'approve')
        if (!ok.ok) return fail(`approving the held listing ${pub.value.id}: ${said(ok)}`)
      }
      const price = PRICE_USD_MICROS * ULXC_PER_USD_MICRO

      // 3. The owner's agent pays it every week, first in a week, "at its price": amount 0, which Lens stores as the price now.
      const agent = await lens.createAgent(user, `Listing schedule ${RUN_SALT}`)
      const memo = `Digest ${RUN_SALT}`
      const made = await call<Schedule>(user, 'POST', `/v1/workspaces/{ws}/agents/${agent.id}/schedules`, { to_agent_id: '', to_listing_id: pub.value.id, to_payee_id: '',
        amount_ulxc: 0, memo, every: 'week', first_run_at: new Date(Date.now() + WEEK_MS).toISOString() }, `${agent.name} pays the listing at its price every week`)
      if (made.status !== 201 || !made.ok) return fail(`scheduling a payment to the listing answered ${said(made)}`)
      const sid = made.value.id
      const held = async (note: string): Promise<Schedule | undefined> => {
        const sc = (await lens.schedules(user) as Schedule[]).find((s) => s.id === sid)
        ctx.evidence.push({ note: `Lens's schedule ${note}`, answer: JSON.stringify(sc ?? null) })
        return sc
      }
      const first = await held('as made')
      if (first?.to_listing_id !== pub.value.id || first.amount_ulxc !== price || first.memo !== memo) {
        return fail(`a schedule to the listing with amount 0 must be stored at its price, ${price} µLXC, memo "${memo}"; Lens lists ${JSON.stringify(first ?? null)}`)
      }

      const screen = await open(ctx, agent.id)
      let opened = ''
      try {
        // 4. B28.479 — the amount cleared: Save waits, saying so, and nothing reaches Lens.
        const cleared = await screen.cleared(sid)
        ctx.evidence.push({ note: 'the edit form with its amount cleared', answer: JSON.stringify(cleared).slice(0, 600) })
        if (!cleared.disabled || !cleared.says.includes(EMPTY_REASON)) {
          return fail(`with a listing schedule's amount cleared, Save must stay disabled saying "${EMPTY_REASON}"; it was ${cleared.disabled ? 'disabled' : 'enabled'}` +
            `${cleared.sent ? `, and pressed it was answered ${cleared.sent.status} ${cleared.sent.text.slice(0, 200)}` : ''}; the form read "${cleared.says.slice(0, 300)}"`)
        }
        const after = await held('after the amount was cleared')
        if (after?.amount_ulxc !== price || after.memo !== memo) return fail(`clearing the amount must change nothing at Lens; it lists ${JSON.stringify(after ?? null)}`)

        // 5. Only the memo changed: the edit sends the amount it had.
        const newMemo = `Digest, Mondays ${RUN_SALT}`
        const edited = await screen.memo(sid, newMemo)
        ctx.evidence.push({ note: 'the edit form, only its memo changed, saved', answer: JSON.stringify(edited).slice(0, 600) })
        opened = edited.amount
        if (edited.status !== 200) return fail(`an edit of only the memo must be saved; it opened with the amount "${edited.amount}" and was answered ${edited.status} ${edited.text.slice(0, 300)}`)
        const kept = await held('after the memo was edited')
        if (kept?.amount_ulxc !== price || kept.memo !== newMemo || kept.every !== 'week') {
          return fail(`an edit of only the memo must keep ${price} µLXC every week with the memo "${newMemo}"; Lens lists ${JSON.stringify(kept ?? null)}`)
        }
      } finally {
        await screen.close()
      }

      // 6. Nothing was paid: the agent's account holds no line. Then the schedule is stopped.
      const lines = await lens.agentLines(user, agent.id)
      ctx.evidence.push({ note: `${agent.name}'s account`, answer: JSON.stringify(lines).slice(0, 400) })
      if (lines.length !== 0) return fail(`no tick was due, so ${agent.name}'s account must hold no line; it holds ${JSON.stringify(lines).slice(0, 300)}`)
      const stopped = await lens.stopSchedule(user, sid)
      if (!stopped.ok) return fail(`stopping the schedule answered ${said(stopped)}`)
      return { pass: true, detail: `cleared, Save stayed disabled saying "${EMPTY_REASON}" and Lens kept ${price} µLXC; an edit of only the memo opened at ` +
        `"${opened}" and kept ${price} µLXC every week with the new memo; nothing was paid` }
    },
  }
}
