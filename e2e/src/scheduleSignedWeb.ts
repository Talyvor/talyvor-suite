// B17.613 — the web signs creating, loosening and resuming a schedule (B28.480, the app side of Lens B28.477), once a run, on a
// workspace of its own. On Lens's API the owner opens two agents, funds the payer 0.5 LXC and asks it nothing up to 1,000 LXC, then
// registers a passkey, which the browser's virtual authenticator holds as the owner's own. On the payer's page in the app, Scheduled
// payments: Schedule sets up a weekly 0.1 LXC payment to the payee, sent with the passkey's assertion; Lens makes it, due now, and its
// minute tick pays it once: the payee's account holds one line of 0.1 LXC. Pause is sent unsigned and Lens holds it paused. Edit,
// raised to 0.2 LXC, is sent signed and Lens holds 0.2 LXC; Resume is sent signed and Lens holds it running. Neither moves money:
// the payee's account still holds the one 0.1 LXC line. Then it is stopped. Without B28.480 the web sends the create unsigned and
// Lens refuses it 403 (B28.477), so nothing is scheduled and the scenario FAILs.

import { ACTION_TIMEOUT_MS, fail } from './bank.ts'
import type { Answered } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { softPasskey } from './payees.ts'
import { said } from './routes.ts'
import { CannotTest, type Scenario, type ScenarioCtx } from './scenarios.ts'

const FUND_ULXC = 500_000
const FIRST_ULXC = 100_000
const RAISED_ULXC = 200_000
const APPROVAL_ABOVE_ULXC = 1_000_000_000
const lxc = (u: number): string => `${u / 1_000_000} LXC`

interface Schedule { id: string; amount_ulxc: number; memo?: string; every: string; active: boolean; paused?: boolean }
type Passkey = ReturnType<typeof softPasskey>

/** What the app sent for one press and what it was answered: `signed` when the request carried an assertion. */
export interface Sent { status: number; text: string; signed: boolean }

/** The Scheduled payments dialog on the payer's page, in a tab whose browser holds the owner's passkey. */
export interface SignedScheduleScreen {
  /** Schedule: `payee` paid `dollars` every week with `memo`; the create's answer and the µLXC it asked for. */
  create: (payee: string, dollars: string, memo: string) => Promise<Sent & { id?: string; amount_ulxc?: number }>
  pause: (sid: string) => Promise<Sent>
  /** Edit with the amount raised to `dollars`, Save. */
  raise: (sid: string, dollars: string) => Promise<Sent & { amount_ulxc?: number }>
  resume: (sid: string) => Promise<Sent>
  close: () => Promise<void>
}

async function onScreen(ctx: ScenarioCtx, payer: { id: string; name: string }, passkey: Passkey): Promise<SignedScheduleScreen> {
  const page = await ctx.app.tab(`/agents/${payer.id}`)
  // The owner's passkey, in this browser: the app signs with it through navigator.credentials, as a person's Face ID would.
  const cdp = await ctx.app.context.newCDPSession(page)
  await cdp.send('WebAuthn.enable', { enableUI: false })
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  })
  await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: { credentialId: Buffer.from(passkey.credentialID, 'base64url').toString('base64'),
    isResidentCredential: false, rpId: new URL(page.url()).hostname, privateKey: passkey.pkcs8, signCount: 1_000 } })
  const dialog = page.getByRole('dialog', { name: 'Scheduled payments' })
  const opened = async () => {
    if (await dialog.isVisible()) return
    await page.getByTestId('agent-setting-Scheduled payments').getByRole('button', { name: 'Scheduled payments', exact: true }).click({ timeout: ACTION_TIMEOUT_MS })
    await dialog.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS })
  }
  /** Presses `press` and reads the app's POST to `path`: its answer, and whether it carried an assertion. */
  const pressed = async (path: string, press: () => Promise<void>): Promise<Sent & { body: Record<string, unknown>; json?: Schedule }> => {
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === path, { timeout: ACTION_TIMEOUT_MS }),
      press(),
    ])
    let body: Record<string, unknown> = {}
    try {
      body = (res.request().postDataJSON() ?? {}) as Record<string, unknown>
    } catch { /* no body: unsigned */ }
    const text = await res.text().catch(() => '')
    let json: Schedule | undefined
    try {
      json = JSON.parse(text) as Schedule
    } catch { /* refused in words */ }
    return { status: res.status(), text, signed: body.assertion !== undefined, body, json }
  }
  const row = (sid: string) => dialog.getByTestId(`schedule-${sid}`)
  return {
    create: async (payee, dollars, memo) => {
      await opened()
      await dialog.getByLabel(`Who ${payer.name} pays on a schedule`, { exact: true }).selectOption({ label: payee }, { timeout: ACTION_TIMEOUT_MS })
      await dialog.getByLabel(`Scheduled amount in dollars for ${payer.name}`, { exact: true }).fill(dollars)
      await dialog.getByLabel(`Memo for ${payer.name}’s scheduled payment`, { exact: true }).fill(memo)
      const got = await pressed(`/api/agents/${payer.id}/schedules`, () => dialog.getByRole('button', { name: 'Schedule', exact: true }).click({ timeout: ACTION_TIMEOUT_MS }))
      return { status: got.status, text: got.text, signed: got.signed, id: got.json?.id, amount_ulxc: got.body.amount_ulxc as number | undefined }
    },
    pause: async (sid) => {
      await opened()
      const got = await pressed(`/api/agents/schedules/${sid}/pause`, () => row(sid).getByRole('button', { name: 'Pause', exact: true }).click({ timeout: ACTION_TIMEOUT_MS }))
      return { status: got.status, text: got.text, signed: got.signed }
    },
    raise: async (sid, dollars) => {
      await opened()
      await row(sid).getByRole('button', { name: 'Edit', exact: true }).click({ timeout: ACTION_TIMEOUT_MS })
      const form = dialog.getByTestId(`schedule-edit-${sid}`)
      await form.getByLabel('Amount in dollars', { exact: true }).fill(dollars)
      const got = await pressed(`/api/agents/schedules/${sid}/edit`, () => form.getByRole('button', { name: 'Save', exact: true }).click({ timeout: ACTION_TIMEOUT_MS }))
      return { status: got.status, text: got.text, signed: got.signed, amount_ulxc: got.body.amount_ulxc as number | undefined }
    },
    resume: async (sid) => {
      await opened()
      // The row reads Paused once the app has read the pause back; Resume is its button then.
      const button = row(sid).getByRole('button', { name: 'Resume', exact: true })
      await button.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS })
      const got = await pressed(`/api/agents/schedules/${sid}/resume`, () => button.click({ timeout: ACTION_TIMEOUT_MS }))
      return { status: got.status, text: got.text, signed: got.signed }
    },
    close: () => page.close(),
  }
}

/** `waitMs` is how long the scenario waits for Lens's minute tick to pay the schedule's first tick, due when it is made. */
export function scheduleSignedWeb(
  { waitMs = 150_000, pollMs = 5_000 }: { waitMs?: number; pollMs?: number } = {},
  open: (ctx: ScenarioCtx, payer: { id: string; name: string }, passkey: Passkey) => Promise<SignedScheduleScreen> = onScreen,
): Scenario {
  return {
    id: 'schedule-signed-web',
    owner: 'talyvor-suite',
    own: true,
    agents: 2,
    feature: 'Agent Wallets',
    items: ['B28.480', 'B17.613'],
    title: "with the owner's passkey in the browser, Scheduled payments sends a schedule's create, a raise of its amount and its resume signed and " +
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
      const payer = await lens.createAgent(user, `Web signed schedule payer ${RUN_SALT}`)
      const payee = await lens.createAgent(user, `Web signed schedule payee ${RUN_SALT}`)
      const book = await lens.agentBook(user)
      if (book.unallocated_ulxc < FUND_ULXC) throw new CannotTest(`the workspace has ${book.unallocated_ulxc} µLXC free, under the ${FUND_ULXC} µLXC its payer is funded`)
      await lens.fundAgent(user, payer.id, FUND_ULXC)
      const rules = await call('PUT', `/v1/workspaces/{ws}/agents/${payer.id}/rules`, { ...await lens.agentRules(user, payer.id), max_per_request_ulxc: 0,
        hourly_limit_ulxc: 0, daily_limit_ulxc: 0, weekly_limit_ulxc: 0, monthly_limit_ulxc: 0, approval_above_ulxc: APPROVAL_ABOVE_ULXC },
      `${payer.name} asks the owner above 1,000 LXC, with no other limit`)
      if (rules.status !== 200) return fail(`setting ${payer.name}'s rules answered ${said(rules)}`)

      // 2. The owner's passkey: from here on, Lens takes a schedule's create, raise and resume only signed (B28.477).
      const reg = await call<{ challenge: string; rp_id: string }>('POST', '/v1/workspaces/{ws}/agents/passkeys/challenge', {}, 'the owner asks to register a passkey')
      if (!reg.ok) return fail(`the passkey registration challenge was refused: ${said(reg)}`)
      const passkey = softPasskey(reg.value.rp_id)
      const registered = await call('POST', '/v1/workspaces/{ws}/agents/passkeys', passkey.register(reg.value.challenge, 'Nightly browser passkey'), 'the owner registers a passkey')
      if (registered.status !== 201) return fail(`registering a passkey must answer 201; Lens answered ${said(registered)}`)

      // Dollars as the form takes them, at Lens's peg: every place kept, so they read back as exactly these µLXC.
      const peg = await lens.usdPerLXC()
      const dollars = (u: number) => String(Number(((u / 1_000_000) * peg).toFixed(8)))
      const memo = `Web signed schedule ${RUN_SALT}`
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

      const screen = await open(ctx, payer, passkey)
      let sid = ''
      try {
        // 3. Schedule: sent signed, and Lens makes it; its first tick, due now, pays the payee once.
        const made = await screen.create(payee.name, dollars(FIRST_ULXC), memo)
        ctx.evidence.push({ note: `Schedule, ${dollars(FIRST_ULXC)} dollars every week to ${payee.name}`, answer: JSON.stringify(made).slice(0, 600) })
        if (made.status !== 201 || made.id === undefined) {
          return fail(`with the owner's passkey in the browser, Schedule must be sent signed and made (201); the app sent it ${made.signed ? 'signed' : 'unsigned'} and was answered ` +
            `${made.status} ${made.text.slice(0, 300)}`)
        }
        sid = made.id
        if (!made.signed) return fail(`Schedule was made without an assertion: Lens must refuse that once the workspace has a passkey (B28.477); it answered ${made.status}`)
        if (made.amount_ulxc !== FIRST_ULXC) return fail(`${dollars(FIRST_ULXC)} dollars at $${peg} an LXC must be ${FIRST_ULXC} µLXC; the app asked for ${made.amount_ulxc}`)
        const end = Date.now() + waitMs
        let once = await paid('after the schedule’s first tick')
        while (once.length === 0 && Date.now() < end) {
          await new Promise((r) => setTimeout(r, pollMs))
          once = await paid('after the schedule’s first tick')
        }
        if (once.length !== 1 || once[0] !== FIRST_ULXC) return fail(`the signed schedule's first tick must pay ${payee.name} ${lxc(FIRST_ULXC)} once; its account was paid [${once.join(', ')}] µLXC`)

        // 4. Pause goes unsigned and applies.
        const paused = await screen.pause(sid)
        ctx.evidence.push({ note: 'Pause', answer: JSON.stringify(paused).slice(0, 400) })
        if (paused.status !== 200 || paused.signed) return fail(`Pause stays unsigned and must be answered 200; the app sent it ${paused.signed ? 'signed' : 'unsigned'} and was answered ${paused.status} ${paused.text.slice(0, 300)}`)
        if ((await held(sid, 'after Pause'))?.paused !== true) return fail('after Pause Lens must hold the schedule paused')

        // 5. A raise lets it pay more: sent signed, and Lens holds the raised amount.
        const raised = await screen.raise(sid, dollars(RAISED_ULXC))
        ctx.evidence.push({ note: `Edit, raised to ${dollars(RAISED_ULXC)} dollars, Save`, answer: JSON.stringify(raised).slice(0, 600) })
        if (raised.status !== 200 || !raised.signed) {
          return fail(`a raise to ${lxc(RAISED_ULXC)} must be sent signed and saved (200); the app sent it ${raised.signed ? 'signed' : 'unsigned'} and was answered ${raised.status} ${raised.text.slice(0, 300)}`)
        }
        const after = await held(sid, 'after the raise')
        if (after?.amount_ulxc !== RAISED_ULXC) return fail(`after the signed raise Lens must hold ${RAISED_ULXC} µLXC; it lists ${JSON.stringify(after ?? null)}`)

        // 6. Resume: sent signed, and Lens holds it running again.
        const resumed = await screen.resume(sid)
        ctx.evidence.push({ note: 'Resume', answer: JSON.stringify(resumed).slice(0, 400) })
        if (resumed.status !== 200 || !resumed.signed) {
          return fail(`Resume must be sent signed and applied (200); the app sent it ${resumed.signed ? 'signed' : 'unsigned'} and was answered ${resumed.status} ${resumed.text.slice(0, 300)}`)
        }
        const running = await held(sid, 'after Resume')
        if (running?.paused === true || running?.active !== true) return fail(`after the signed Resume Lens must hold the schedule running; it lists ${JSON.stringify(running ?? null)}`)

        // 7. The raise and the resume moved nothing: its next tick is a week away.
        const still = await paid('after the raise and the resume')
        if (still.length !== 1 || still[0] !== FIRST_ULXC) return fail(`the raise and the resume must move nothing; ${payee.name}'s account was paid [${still.join(', ')}] µLXC`)
        return {
          pass: true,
          detail: `with the owner's passkey in the browser, Schedule was sent signed and made, and paid ${payee.name} ${lxc(FIRST_ULXC)} once; Pause went unsigned; ` +
            `the raise to ${lxc(RAISED_ULXC)} and Resume were sent signed and applied, moving nothing: ${payee.name}'s account holds [${still.join(', ')}] µLXC`,
        }
      } finally {
        await screen.close()
        if (sid !== '') await lens.stopSchedule(user, sid)
      }
    },
  }
}
