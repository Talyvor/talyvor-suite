// B17.611 — loosening a scheduled payment is signed, as a rules raise is (Lens B28.477), on Lens's API, once a run, on a workspace
// of its own. The owner opens two agents, funds the payer 0.5 LXC and asks it nothing up to 1,000 LXC, then registers the phone's
// key (a software P-256 key as platform "test", as device-key-approval does). From then on: a weekly 0.1 LXC schedule from the
// payer to the payee, first due an hour ago, is refused 403 unsigned and refused 403 signed over another amount, with no schedule
// made; signed over its own challenge it is made, and Lens's minute tick pays it once: the payee's account holds one line of
// 0.1 LXC. Paused at once, unsigned; raised to 0.2 LXC unsigned it is refused 403 and still reads 0.1; raised to 0.2 LXC and
// brought to its next tick in a minute and a half, signed, it applies. Resumed unsigned it is refused 403 and stays paused;
// signed it resumes, and its tick pays 0.2 LXC once: the payee's account holds exactly 0.1 and 0.2 LXC. Then it is stopped.
// A Lens without LENS_DEVICE_TEST_ATTESTATION=true (production) refuses the "test" platform: a SKIP, never a pass.

import { softDevice } from './deviceKeyApproval.ts'
import { fail } from './bank.ts'
import type { Answered } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { said } from './routes.ts'
import { CannotTest, type Scenario } from './scenarios.ts'

const FUND_ULXC = 500_000
const FIRST_ULXC = 100_000
const RAISED_ULXC = 200_000
const APPROVAL_ABOVE_ULXC = 1_000_000_000
const lxc = (u: number): string => `${u / 1_000_000} LXC`

interface Schedule { id: string; amount_ulxc: number; memo?: string; next_run_at: string; active: boolean; paused?: boolean }
interface Challenge { challenge: string }

/** `waitMs` is how long the scenario waits for Lens's minute tick to pay a due tick; `leadMs` how far ahead the signed edit puts
 *  the next tick, long enough for the resume to land before it. */
export function scheduleSigned({ waitMs = 150_000, pollMs = 5_000, leadMs = 90_000 }: { waitMs?: number; pollMs?: number; leadMs?: number } = {}): Scenario {
  return {
    id: 'schedule-signed',
    owner: 'talyvor-lens',
    own: true,
    agents: 2,
    feature: 'Agent Wallets',
    items: ['B28.477', 'B17.611'],
    title: "with the phone's key on, a schedule's create, a raise of its amount and its resume are each refused 403 unsigned and change nothing; " +
      'signed over their own challenge they apply, and its ticks pay the payee 0.1 LXC and then 0.2 LXC once each on the ledger; pausing stays unsigned',
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const call = async <T>(method: string, path: string, body: object | undefined, note: string): Promise<Answered<T>> => {
        const got = await lens.act<T>(user, method, path, body)
        ctx.evidence.push({ note, answer: said(got) })
        return got
      }

      // 1. Two agents, the payer funded and asked nothing up to 1,000 LXC, before any key: then a rules change is not signed.
      const payer = await lens.createAgent(user, `Signed schedule payer ${RUN_SALT}`)
      const payee = await lens.createAgent(user, `Signed schedule payee ${RUN_SALT}`)
      const book = await lens.agentBook(user)
      if (book.unallocated_ulxc < FUND_ULXC) throw new CannotTest(`the workspace has ${book.unallocated_ulxc} µLXC free, under the ${FUND_ULXC} µLXC its payer is funded`)
      await lens.fundAgent(user, payer.id, FUND_ULXC)
      const rules = await call('PUT', `/v1/workspaces/{ws}/agents/${payer.id}/rules`, { ...await lens.agentRules(user, payer.id), max_per_request_ulxc: 0,
        hourly_limit_ulxc: 0, daily_limit_ulxc: 0, weekly_limit_ulxc: 0, monthly_limit_ulxc: 0, approval_above_ulxc: APPROVAL_ABOVE_ULXC },
      `${payer.name} asks the owner above 1,000 LXC, with no other limit`)
      if (rules.status !== 200) return fail(`setting ${payer.name}'s rules answered ${said(rules)}`)

      // 2. The phone's key: from here on, loosening a schedule is signed.
      const reg = await call<Challenge>('POST', '/v1/money/devices/challenge', {}, 'the owner asks to register a device key')
      if (!reg.ok) return fail(`the device registration challenge was refused: ${said(reg)}`)
      const phone = softDevice()
      const dev = await call<{ id: string; platform: string }>('POST', '/v1/money/devices', phone.register(reg.value.challenge, 'Nightly phone'), 'the owner registers a P-256 device key as platform "test"')
      if (dev.status === 400 && !dev.ok && dev.error.includes('test device keys are not accepted')) {
        throw new CannotTest(`Lens refuses the "test" device platform: ${dev.error} — it needs LENS_DEVICE_TEST_ATTESTATION=true in lens.env`)
      }
      if (dev.status !== 201 || !dev.ok) return fail(`registering a test device key must answer 201; Lens answered ${said(dev)}`)
      /** `method` on `path` with `set` and an assertion by the phone's key over `path`/challenge's challenge for `over`. */
      const signed = async (method: string, path: string, over: object, set: object, note: string): Promise<Answered<Schedule>> => {
        const c = await call<Challenge>('POST', `${path}/challenge`, over, `the owner asks for the challenge of ${note}`)
        if (!c.ok) throw new Error(`the challenge of ${note} was refused: ${said(c)}`)
        return call<Schedule>(method, path, { ...set, assertion: phone.assert(dev.value.id, c.value.challenge) }, note)
      }

      const memo = `Signed schedule ${RUN_SALT}`
      const listed = async (): Promise<Schedule | undefined> => (await lens.schedules(user) as Schedule[]).find((s) => s.memo === memo && s.active)
      /** What the payee's account was paid, oldest first: it is paid by nothing but this schedule. */
      const paid = async (note: string): Promise<number[]> => {
        const lines = (await lens.agentLines(user, payee.id)).filter((l) => l.amount_ulxc > 0)
        ctx.evidence.push({ note: `${payee.name}'s account ${note}`, answer: JSON.stringify(lines).slice(0, 400) })
        return lines.map((l) => l.amount_ulxc).reverse()
      }
      const until = async (want: number[], note: string): Promise<number[]> => {
        const end = Date.now() + waitMs
        let got = await paid(note)
        while (got.length < want.length && Date.now() < end) {
          await new Promise((r) => setTimeout(r, pollMs))
          got = await paid(note)
        }
        return got
      }
      const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i])

      let sid = ''
      try {
        // 3. Creating the schedule: unsigned, and signed over another amount, are refused and make nothing; signed, it is made.
        const first = new Date(Date.now() - 3_600_000)
        first.setUTCSeconds(0, 0)
        const make = { to_agent_id: payee.id, amount_ulxc: FIRST_ULXC, memo, every: 'week', first_run_at: first.toISOString() }
        const create = `/v1/workspaces/{ws}/agents/${payer.id}/schedules`
        const bare = await call<Schedule>('POST', create, make, `a weekly ${lxc(FIRST_ULXC)} schedule to ${payee.name}, unsigned`)
        if (bare.status !== 403) return fail(`with the phone's key on, creating a schedule unsigned must be refused 403; Lens answered ${said(bare)}`)
        const other = await call<Challenge>('POST', `${create}/challenge`, { ...make, amount_ulxc: RAISED_ULXC }, `the challenge of a ${lxc(RAISED_ULXC)} schedule`)
        if (!other.ok) return fail(`the challenge of creating a schedule was refused: ${said(other)}`)
        const wrong = await call<Schedule>('POST', create, { ...make, assertion: phone.assert(dev.value.id, other.value.challenge) },
          `a ${lxc(FIRST_ULXC)} schedule, signed over the ${lxc(RAISED_ULXC)} one's challenge`)
        if (wrong.status !== 403) return fail(`creating a ${lxc(FIRST_ULXC)} schedule signed over a ${lxc(RAISED_ULXC)} one's challenge must be refused 403; Lens answered ${said(wrong)}`)
        const none = await listed()
        if (none !== undefined) return fail(`the two refused creates made a schedule: ${JSON.stringify(none)}`)
        const made = await signed('POST', create, make, make, `a weekly ${lxc(FIRST_ULXC)} schedule to ${payee.name}, signed`)
        if (made.status !== 201 || !made.ok) return fail(`creating a schedule signed over its own challenge must answer 201; Lens answered ${said(made)}`)
        sid = made.value.id
        const once = await until([FIRST_ULXC], `after the schedule's first due tick`)
        if (!same(once, [FIRST_ULXC])) return fail(`the signed schedule's due tick must pay ${payee.name} ${lxc(FIRST_ULXC)} once; its account was paid [${once.join(', ')}] µLXC`)

        // 4. Paused at once; a raise is refused unsigned and changes nothing, and applies signed.
        const at = `/v1/workspaces/{ws}/agents/schedules/${sid}`
        const paused = await call<Schedule>('POST', `${at}/pause`, {}, 'the owner pauses the schedule, unsigned')
        if (paused.status !== 200) return fail(`pausing a schedule stays unsigned and must answer 200; Lens answered ${said(paused)}`)
        const raise = { amount_ulxc: RAISED_ULXC }
        const bareRaise = await call<Schedule>('PATCH', at, raise, `the schedule raised to ${lxc(RAISED_ULXC)}, unsigned`)
        if (bareRaise.status !== 403) return fail(`with the phone's key on, raising a schedule's amount unsigned must be refused 403; Lens answered ${said(bareRaise)}`)
        const kept = await listed()
        if (kept?.amount_ulxc !== FIRST_ULXC) return fail(`after the refused raise the schedule must still pay ${FIRST_ULXC} µLXC; Lens lists ${JSON.stringify(kept)}`)
        const edit = { amount_ulxc: RAISED_ULXC, next_run_at: new Date(Date.now() + leadMs).toISOString() }
        const raised = await signed('PATCH', at, edit, edit, `the schedule raised to ${lxc(RAISED_ULXC)} and next due ${edit.next_run_at}, signed`)
        if (raised.status !== 200 || !raised.ok || raised.value.amount_ulxc !== RAISED_ULXC) return fail(`a signed raise to ${RAISED_ULXC} µLXC must apply; Lens answered ${said(raised)}`)

        // 5. Resuming is refused unsigned and stays paused; signed, it resumes and its tick pays the raised amount once.
        const bareResume = await call<Schedule>('POST', `${at}/resume`, {}, 'the owner resumes the schedule, unsigned')
        if (bareResume.status !== 403) return fail(`with the phone's key on, resuming a paused schedule unsigned must be refused 403; Lens answered ${said(bareResume)}`)
        const still = await listed()
        if (still?.paused !== true) return fail(`after the refused resume the schedule must still be paused; Lens lists ${JSON.stringify(still)}`)
        const resumed = await signed('POST', `${at}/resume`, {}, {}, 'the owner resumes the schedule, signed')
        if (resumed.status !== 200 || !resumed.ok) return fail(`resuming a schedule signed over its own challenge must answer 200; Lens answered ${said(resumed)}`)
        if (Date.now() > Date.parse(edit.next_run_at)) throw new CannotTest(`the resume landed after the tick it was brought to, ${edit.next_run_at}: the run was too slow to judge that tick`)
        const both = await until([FIRST_ULXC, RAISED_ULXC], `after the resumed schedule's tick due ${edit.next_run_at}`)
        if (!same(both, [FIRST_ULXC, RAISED_ULXC])) {
          return fail(`resumed signed, the schedule's tick due ${edit.next_run_at} must pay ${payee.name} ${lxc(RAISED_ULXC)} once; its account was paid [${both.join(', ')}] µLXC in all`)
        }
        return {
          pass: true,
          detail: `with the phone's key on, a weekly ${lxc(FIRST_ULXC)} schedule was refused 403 unsigned and signed over another amount, with none made; signed it was made and ` +
            `paid ${payee.name} ${lxc(FIRST_ULXC)} once; paused unsigned, its raise to ${lxc(RAISED_ULXC)} was refused 403 unsigned and applied signed; its resume was refused 403 ` +
            `unsigned and stayed paused, and signed it resumed and paid ${lxc(RAISED_ULXC)} once: ${payee.name}'s account holds [${both.join(', ')}] µLXC`,
        }
      } catch (e) {
        if (e instanceof CannotTest) throw e
        return fail((e as Error).message)
      } finally {
        if (sid !== '') await lens.stopSchedule(user, sid)
      }
    },
  }
}
