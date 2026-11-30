import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterAll, describe, expect, it } from 'vitest'
import { creditsFromAccount } from '../src/creditsFromAccount.ts'
import { LensClient } from '../src/lens.ts'
import type { ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B30.137 — credits-from-account against the stub Lens (selftest/stub-payees.ts), whose credit purchases take the money from the
// company's account and credit the workspace once a key: it passes as it stands, and FAILs when a purchase credits without
// debiting the account, or a replay under the same key buys twice.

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

async function onStub(broken: string): Promise<Verdict> {
  const port = await freePort()
  const stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'credits-from-account', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  stubs.push(stub)
  await new Promise<void>((resolve, reject) => {
    stub.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'credits-from-account')
  const [user] = await lens.createUsers(1)
  return creditsFromAccount().run({ app: { user }, env: { lens }, evidence: [] } as unknown as ScenarioCtx)
}

describe('credits-from-account (B30.137)', () => {
  it.concurrent("passes when the credits bought leave the company's account once and land on one purchase row", async () => {
    const v = await onStub('')
    expect(v.detail).toBe("from the company's GBP account: £50.00 bought 625000000 µLXC on one purchase row naming its entry, the account and its " +
      'statement £50.00 less; the same key again moved nothing; £40.00 from £30.00 was refused 409 with nothing moved')
    expect(v.pass).toBe(true)
  })

  it.concurrent("FAILs when a purchase credits the workspace without debiting the company's account", async () => {
    const v = await onStub('credits-undebited')
    expect(v.pass).toBe(false)
    expect(v.detail).toBe('£50.00 of credits must leave the account: £80.00 → £80.00')
  })

  it.concurrent('FAILs when the same key buys the credits twice', async () => {
    const v = await onStub('credits-replay-twice')
    expect(v.pass).toBe(false)
    expect(v.detail).toBe('the same purchase again under the same key moved the account: £30.00 → −£20.00')
  })
}, 60_000)
