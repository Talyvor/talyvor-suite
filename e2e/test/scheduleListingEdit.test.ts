import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterAll, describe, expect, it } from 'vitest'
import { LensClient, type SyntheticUser } from '../src/lens.ts'
import { EMPTY_REASON, type ListingScheduleScreen, scheduleListingEdit } from '../src/scheduleListingEdit.ts'
import type { ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.612 — schedule-listing-edit against the stub Lens (selftest/stub-bank.ts), which stores a listing schedule made with amount 0
// at the listing's price and refuses an edit to 0, as Lens does. The screen is played on Lens's API as the edit form sends it: with
// B28.479, a cleared amount keeps Save disabled with its reason and sends nothing, and the scenario passes; without it (the feature
// taken away), Save sends amount_ulxc 0, Lens refuses it, and the scenario FAILs.

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })
}

const stubs: ChildProcess[] = []
afterAll(() => {
  for (const s of stubs) s.kill()
})

/** The edit form as it sends its edit: the amount it opened with (or 0 when cleared without B28.479), how often, the memo. */
function onLens(lens: LensClient, user: SyntheticUser, withB28479: boolean): ListingScheduleScreen {
  const schedule = async (sid: string) => ((await lens.schedules(user)) as unknown as { id: string; amount_ulxc: number; every: string; memo: string }[]).find((s) => s.id === sid)
  const edit = async (sid: string, body: object) => {
    const got = await lens.act(user, 'PATCH', `/v1/workspaces/{ws}/agents/schedules/${sid}`, body)
    return { status: got.status, text: got.ok ? JSON.stringify(got.value) : got.error }
  }
  return {
    cleared: async (sid) => {
      const sc = await schedule(sid)
      if (withB28479) return { disabled: true, says: `Amount in dollars How often every week Memo ${sc?.memo} Cancel Save ${EMPTY_REASON}` }
      return { disabled: false, says: `Amount in dollars How often every week Memo ${sc?.memo} Cancel Save`, sent: await edit(sid, { amount_ulxc: 0, every: sc?.every, memo: sc?.memo }) }
    },
    memo: async (sid, memo) => {
      const sc = await schedule(sid)
      return { amount: String((sc?.amount_ulxc ?? 0) / 1e7), ...(await edit(sid, { amount_ulxc: sc?.amount_ulxc, every: sc?.every, memo })) }
    },
    close: async () => undefined,
  }
}

async function onStub(withB28479: boolean): Promise<Verdict> {
  const port = await freePort()
  const stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'schedule-listing-edit' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  stubs.push(stub)
  await new Promise<void>((resolve, reject) => {
    stub.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'schedule-listing-edit')
  const [user] = await lens.createUsers(1)
  return scheduleListingEdit(async () => onLens(lens, user, withB28479)).run({ app: { user }, env: { lens }, evidence: [] } as unknown as ScenarioCtx)
}

describe('schedule-listing-edit (B17.612)', () => {
  it.concurrent('passes when a cleared amount keeps Save disabled and an edit of only the memo keeps the price', async () => {
    const v = await onStub(true)
    expect(v.detail).toMatch(/^cleared, Save stayed disabled saying "Type the most a use may cost" and Lens kept 10000000 µLXC; .* nothing was paid$/)
    expect(v.pass).toBe(true)
  })

  it.concurrent('FAILs when the cleared amount is sent as 0, as before B28.479', async () => {
    const v = await onStub(false)
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/^with a listing schedule's amount cleared, Save must stay disabled saying "Type the most a use may cost"; it was enabled, and pressed it was answered 400/)
  })
}, 60_000)
