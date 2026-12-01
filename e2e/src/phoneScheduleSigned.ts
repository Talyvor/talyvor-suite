// B17.614 — the phone signs creating, loosening and resuming a schedule (talyvor-mobile B28.481, the phone side of Lens B28.477),
// once a run, on a workspace of its own, in the phone app's web export (phoneJourneys.ts openPhone, E2E_MOBILE_SRC). On Lens's API
// the owner opens two agents, funds the payer 0.5 LXC and asks it nothing up to 1,000 LXC. On the phone, Approvals' Turn on makes
// this phone's key the workspace's. On the payer's Scheduled payments (/schedules/<payer>): Set up a scheduled payment, a weekly
// 0.1 LXC payment to the payee, goes signed by the phone's key; Lens makes it, due now, and its minute tick pays it once: the
// payee's account holds one line of 0.1 LXC. Pause goes unsigned and Lens holds it paused. Edit, raised to 0.2 LXC, Save with Face
// ID goes signed and Lens holds 0.2 LXC; Resume with Face ID goes signed and Lens holds it running. Neither moves money: the payee's
// account still holds the one 0.1 LXC line. Then it is stopped. Without B28.481 the phone sends the create unsigned and Lens refuses
// it 403 (B28.477), so nothing is scheduled and the scenario FAILs. Where Lens refuses the phone's test key (production) it SKIPs,
// as the phone journeys do; a run without the phone is a SKIP.

import { fail } from './bank.ts'
import type { Answered } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { openPhone, type Phone, type Sent as PhoneSent, sentWords, TEST_KEY_REFUSED, turnOnPhoneKey } from './phoneJourneys.ts'
import { said } from './routes.ts'
import { CannotTest, type Scenario, type ScenarioCtx } from './scenarios.ts'
import type { Sent } from './scheduleSignedWeb.ts'

const FUND_ULXC = 500_000
const FIRST_ULXC = 100_000
const RAISED_ULXC = 200_000
const APPROVAL_ABOVE_ULXC = 1_000_000_000
const TIMEOUT_MS = 30_000
const lxc = (u: number): string => `${u / 1_000_000} LXC`

interface Schedule { id: string; amount_ulxc: number; memo?: string; every: string; active: boolean; paused?: boolean }

/** The payer's Scheduled payments on the phone, the phone's key turned on first. */
export interface PhoneScheduleScreen {
  /** Approvals' Turn on: this phone's key, or why Lens refused it. */
  turnOn: () => Promise<{ device?: string; refused?: string }>
  /** Set up a scheduled payment: `payee` paid `dollars` every week with `memo`; the create's answer and the µLXC it asked for. */
  create: (payee: string, dollars: string, memo: string) => Promise<Sent & { id?: string; amount_ulxc?: number }>
  pause: (memo: string, sid: string) => Promise<Sent>
  /** Edit with the amount raised to `dollars`, Save. */
  raise: (memo: string, sid: string, dollars: string) => Promise<Sent & { amount_ulxc?: number }>
  resume: (memo: string, sid: string) => Promise<Sent>
  close: () => Promise<void>
}

export type OpenSchedules = (ctx: ScenarioCtx, payer: { id: string; name: string }) => Promise<PhoneScheduleScreen>

/** The first request after the phone's first `from` that is a POST to `path`, once the BFF has answered it. */
async function sentAfter(phone: Phone, from: number, path: string): Promise<PhoneSent | undefined> {
  const until = Date.now() + TIMEOUT_MS
  while (Date.now() < until) {
    const s = phone.sent.slice(from).find((x) => x.method === 'POST' && x.path === path)
    if (s !== undefined) return s
    await phone.page.waitForTimeout(250)
  }
  return undefined
}

/** The phone app, opened and signed in to the scenario's workspace, on the payer's Scheduled payments. */
export const onPhone: OpenSchedules = async (ctx, payer) => {
  const phone = await openPhone(ctx)
  const { page } = phone
  const list = page.getByTestId('agent-schedules')
  const atList = async () => {
    await phone.open(`/schedules/${payer.id}`)
    // The development export's own warning toast (#error-overlay) sits over the sheet's bottom button; a phone never draws it.
    await page.addStyleTag({ content: '#error-overlay { display: none !important; }' })
    await list.waitFor({ timeout: TIMEOUT_MS })
  }
  /** The schedule's sheet, opened from its row, found by its memo. */
  const sheetOf = async (memo: string) => {
    await atList()
    await list.getByRole('button').filter({ hasText: memo }).first().click()
    return page.getByTestId('schedule-sheet')
  }
  /** Presses `press` and reads the phone's POST to `path`: its answer, and whether it carried an assertion. */
  const pressed = async (path: string, press: () => Promise<void>): Promise<Sent & { body: Record<string, unknown>; json?: Schedule }> => {
    const from = phone.sent.length
    await press()
    const s = await sentAfter(phone, from, path)
    if (s === undefined) return { status: 0, text: `the phone sent no POST ${path}; it sent ${sentWords(phone.sent.slice(from))}`, signed: false, body: {} }
    let body: Record<string, unknown> = {}
    try {
      body = JSON.parse(s.body) as Record<string, unknown>
    } catch { /* no body: unsigned */ }
    let json: Schedule | undefined
    try {
      json = JSON.parse(s.answer) as Schedule
    } catch { /* refused in words */ }
    return { status: s.status, text: s.answer, signed: body.assertion !== undefined, body, json }
  }
  // Signed buttons read "… with Face ID" (a fingerprint in the web export); unsigned, the bare word, so a phone that no longer
  // signs is still pressed and Lens's answer read.
  const signedOrNot = (word: string) => new RegExp(`^${word}( with (Face ID|your fingerprint))?$`)
  return {
    turnOn: () => turnOnPhoneKey(phone),
    create: async (payee, dollars, memo) => {
      await atList()
      await page.getByRole('button', { name: 'Set up a scheduled payment', exact: true }).click()
      const sheet = page.getByTestId('schedule-new')
      await sheet.getByRole('radiogroup', { name: `Who ${payer.name} pays on a schedule` }).getByRole('radio', { name: payee, exact: true }).click()
      await sheet.getByLabel(`Scheduled amount in dollars for ${payer.name}`, { exact: true }).fill(dollars)
      await sheet.getByLabel(`Memo for ${payer.name}’s scheduled payment`, { exact: true }).fill(memo)
      const got = await pressed(`/api/agents/${payer.id}/schedules`, () => sheet.getByRole('button', { name: signedOrNot('Schedule') }).click())
      return { status: got.status, text: got.text, signed: got.signed, id: got.json?.id, amount_ulxc: got.body.amount_ulxc as number | undefined }
    },
    pause: async (memo, sid) => {
      const sheet = await sheetOf(memo)
      const got = await pressed(`/api/agents/schedules/${sid}/pause`, () => sheet.getByRole('button', { name: 'Pause', exact: true }).click())
      return { status: got.status, text: got.text, signed: got.signed }
    },
    raise: async (memo, sid, dollars) => {
      const sheet = await sheetOf(memo)
      await sheet.getByRole('button', { name: 'Edit', exact: true }).click()
      const form = page.getByTestId(`schedule-edit-${sid}`)
      await form.getByLabel('Amount in dollars', { exact: true }).fill(dollars)
      const got = await pressed(`/api/agents/schedules/${sid}/edit`, () => form.getByRole('button', { name: signedOrNot('Save') }).click())
      return { status: got.status, text: got.text, signed: got.signed, amount_ulxc: got.body.amount_ulxc as number | undefined }
    },
    resume: async (memo, sid) => {
      // The sheet offers Resume once the list has read the pause back.
      const sheet = await sheetOf(memo)
      const got = await pressed(`/api/agents/schedules/${sid}/resume`, () => sheet.getByRole('button', { name: signedOrNot('Resume') }).click())
      return { status: got.status, text: got.text, signed: got.signed }
    },
    close: () => phone.close(),
  }
}

/** `waitMs` is how long the scenario waits for Lens's minute tick to pay the schedule's first tick, due when it is made; `open`
 *  stands in for the phone (the unit test's Lens). */
export function phoneScheduleSigned(
  { waitMs = 150_000, pollMs = 5_000 }: { waitMs?: number; pollMs?: number } = {},
  open: OpenSchedules = onPhone,
): Scenario {
  return {
    id: 'phone-schedule-signed',
    // The phone journeys' owner (phoneJourneys.ts): the run has no talyvor-mobile owner.
    owner: 'talyvor-suite',
    own: true,
    agents: 2,
    feature: 'Agent Wallets',
    items: ['B28.481', 'B17.614'],
    title: "with the phone's key turned on, the phone sends a schedule's create, a raise of its amount and its resume signed by its key and " +
      'Lens applies each; the pause goes unsigned; the schedule pays the payee 0.1 LXC once on the ledger, and the raise and resume move nothing',
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const call = async <T>(method: string, path: string, body: object | undefined, note: string): Promise<Answered<T>> => {
        const got = await lens.act<T>(user, method, path, body)
        ctx.evidence.push({ note, answer: said(got) })
        return got
      }

      // 1. Two agents, the payer funded and asked nothing up to 1,000 LXC, before any key: then a rules change is not signed.
      const payer = await lens.createAgent(user, `Phone signed schedule payer ${RUN_SALT}`)
      const payee = await lens.createAgent(user, `Phone signed schedule payee ${RUN_SALT}`)
      const book = await lens.agentBook(user)
      if (book.unallocated_ulxc < FUND_ULXC) throw new CannotTest(`the workspace has ${book.unallocated_ulxc} µLXC free, under the ${FUND_ULXC} µLXC its payer is funded`)
      await lens.fundAgent(user, payer.id, FUND_ULXC)
      const rules = await call('PUT', `/v1/workspaces/{ws}/agents/${payer.id}/rules`, { ...await lens.agentRules(user, payer.id), max_per_request_ulxc: 0,
        hourly_limit_ulxc: 0, daily_limit_ulxc: 0, weekly_limit_ulxc: 0, monthly_limit_ulxc: 0, approval_above_ulxc: APPROVAL_ABOVE_ULXC },
      `${payer.name} asks the owner above 1,000 LXC, with no other limit`)
      if (rules.status !== 200) return fail(`setting ${payer.name}'s rules answered ${said(rules)}`)

      // Dollars as the phone takes them, at Lens's peg: every place kept, so they read back as exactly these µLXC.
      const peg = await lens.usdPerLXC()
      const dollars = (u: number) => String(Number(((u / 1_000_000) * peg).toFixed(8)))
      const memo = `Phone signed schedule ${RUN_SALT}`
      const held = async (sid: string, note: string): Promise<Schedule | undefined> => {
        const sc = (await lens.schedules(user) as unknown as Schedule[]).find((s) => s.id === sid)
        ctx.evidence.push({ note: `Lens's schedule ${note}`, answer: JSON.stringify(sc ?? null) })
        return sc
      }
      /** What the payee's account was paid, oldest first: it is paid by nothing but this schedule. */
      const paid = async (note: string): Promise<number[]> => {
        const lines = (await lens.agentLines(user, payee.id)).filter((l) => l.amount_ulxc > 0)
        ctx.evidence.push({ note: `${payee.name}'s account ${note}`, answer: JSON.stringify(lines).slice(0, 400) })
        return lines.map((l) => l.amount_ulxc).reverse()
      }

      const screen = await open(ctx, payer)
      let sid = ''
      try {
        // 2. The phone's key: from here on, Lens takes a schedule's create, raise and resume only signed (B28.477).
        const key = await screen.turnOn()
        ctx.evidence.push({ note: "Approvals' Turn on, on the phone", answer: key.device ?? key.refused ?? '' })
        if (key.device === undefined) {
          const refused = key.refused ?? ''
          if (TEST_KEY_REFUSED.test(refused)) {
            throw new CannotTest(`SKIPPED: the phone's schedule, as Lens refuses the phone's test key (${refused.slice(0, 160)}) — it needs LENS_DEVICE_TEST_ATTESTATION=true in lens.env`)
          }
          return fail(`turning on this phone's key failed: ${refused}`)
        }

        // 3. Set up a scheduled payment: sent signed, and Lens makes it; its first tick, due now, pays the payee once.
        const made = await screen.create(payee.name, dollars(FIRST_ULXC), memo)
        ctx.evidence.push({ note: `Set up a scheduled payment, ${dollars(FIRST_ULXC)} dollars every week to ${payee.name}`, answer: JSON.stringify(made).slice(0, 600) })
        if (made.status !== 201 || made.id === undefined) {
          return fail(`with the phone's key on, Schedule must be sent signed and made (201); the phone sent it ${made.signed ? 'signed' : 'unsigned'} and was answered ` +
            `${made.status} ${made.text.slice(0, 300)}`)
        }
        sid = made.id
        if (!made.signed) return fail(`Schedule was made without an assertion: Lens must refuse that once the workspace has a key (B28.477); it answered ${made.status}`)
        if (made.amount_ulxc !== FIRST_ULXC) return fail(`${dollars(FIRST_ULXC)} dollars at $${peg} an LXC must be ${FIRST_ULXC} µLXC; the phone asked for ${made.amount_ulxc}`)
        const end = Date.now() + waitMs
        let once = await paid('after the schedule’s first tick')
        while (once.length === 0 && Date.now() < end) {
          await new Promise((r) => setTimeout(r, pollMs))
          once = await paid('after the schedule’s first tick')
        }
        if (once.length !== 1 || once[0] !== FIRST_ULXC) return fail(`the signed schedule's first tick must pay ${payee.name} ${lxc(FIRST_ULXC)} once; its account was paid [${once.join(', ')}] µLXC`)

        // 4. Pause goes unsigned and applies.
        const paused = await screen.pause(memo, sid)
        ctx.evidence.push({ note: 'Pause', answer: JSON.stringify(paused).slice(0, 400) })
        if (paused.status !== 200 || paused.signed) return fail(`Pause stays unsigned and must be answered 200; the phone sent it ${paused.signed ? 'signed' : 'unsigned'} and was answered ${paused.status} ${paused.text.slice(0, 300)}`)
        if ((await held(sid, 'after Pause'))?.paused !== true) return fail('after Pause Lens must hold the schedule paused')

        // 5. A raise lets it pay more: sent signed, and Lens holds the raised amount.
        const raised = await screen.raise(memo, sid, dollars(RAISED_ULXC))
        ctx.evidence.push({ note: `Edit, raised to ${dollars(RAISED_ULXC)} dollars, Save`, answer: JSON.stringify(raised).slice(0, 600) })
        if (raised.status !== 200 || !raised.signed) {
          return fail(`a raise to ${lxc(RAISED_ULXC)} must be sent signed and saved (200); the phone sent it ${raised.signed ? 'signed' : 'unsigned'} and was answered ${raised.status} ${raised.text.slice(0, 300)}`)
        }
        const after = await held(sid, 'after the raise')
        if (after?.amount_ulxc !== RAISED_ULXC) return fail(`after the signed raise Lens must hold ${RAISED_ULXC} µLXC; it lists ${JSON.stringify(after ?? null)}`)

        // 6. Resume: sent signed, and Lens holds it running again.
        const resumed = await screen.resume(memo, sid)
        ctx.evidence.push({ note: 'Resume', answer: JSON.stringify(resumed).slice(0, 400) })
        if (resumed.status !== 200 || !resumed.signed) {
          return fail(`Resume must be sent signed and applied (200); the phone sent it ${resumed.signed ? 'signed' : 'unsigned'} and was answered ${resumed.status} ${resumed.text.slice(0, 300)}`)
        }
        const running = await held(sid, 'after Resume')
        if (running?.paused === true || running?.active !== true) return fail(`after the signed Resume Lens must hold the schedule running; it lists ${JSON.stringify(running ?? null)}`)

        // 7. The raise and the resume moved nothing: its next tick is a week away.
        const still = await paid('after the raise and the resume')
        if (still.length !== 1 || still[0] !== FIRST_ULXC) return fail(`the raise and the resume must move nothing; ${payee.name}'s account was paid [${still.join(', ')}] µLXC`)
        return {
          pass: true,
          detail: `with the phone's key on, Schedule was sent signed and made, and paid ${payee.name} ${lxc(FIRST_ULXC)} once; Pause went unsigned; ` +
            `the raise to ${lxc(RAISED_ULXC)} and Resume were sent signed and applied, moving nothing: ${payee.name}'s account holds [${still.join(', ')}] µLXC`,
        }
      } finally {
        await screen.close()
        if (sid !== '') await lens.stopSchedule(user, sid)
      }
    },
  }
}
