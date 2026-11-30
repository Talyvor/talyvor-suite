import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterAll, describe, expect, it } from 'vitest'
import { LensClient } from '../src/lens.ts'
import { personalDefaults } from '../src/personalDefaults.ts'
import type { ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B45.44 — personal-defaults against the stub Lens, on a person's Solo workspace: it passes on a Lens that sends a new payee's
// first payment to approval, holds a payment in the payee's cooling-off and refuses an agent's payment above its limit per
// payment, and FAILs on one that pays in the cooling-off (cooling-off-skipped) or ignores the agent's limit (agent-limit).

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
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'personal-defaults', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  stubs.push(stub)
  await new Promise<void>((resolve, reject) => {
    stub.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'personal-defaults')
  const [user] = await lens.createUsers(1, 'personal_solo')
  return personalDefaults().run({ app: { user }, env: { lens }, evidence: [] } as unknown as ScenarioCtx)
}

describe('personal-defaults (B45.44)', () => {
  it.concurrent("passes on a Personal account whose new payee goes to approval, whose cooling-off holds and whose agent's cap refuses", async () => {
    const v = await onStub('')
    expect(v.detail).toMatch(/^on a Personal account \(personal_solo\): £20\.00 Chat prepared for .* waited for approval flagged first_payment and nothing moved; £2,000\.00 to it in its 24-hour cooling-off was refused 409 and nothing moved; .* paid it £20\.00 and its £100\.00 above 1,000 LXC a payment was refused 403, its account £280\.00$/)
    expect(v.pass).toBe(true)
  })

  it.concurrent('FAILs when a payment in the cooling-off is paid', async () => {
    const v = await onStub('cooling-off-skipped')
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/^£2,000\.00 to a payee saved moments ago must be refused 409 for its cooling-off; Lens answered 201/)
  })

  it.concurrent("FAILs when an agent's payment above its limit per payment is paid", async () => {
    const v = await onStub('agent-limit')
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/, above its limit of 1,000 LXC a payment, must be refused naming that limit; Lens answered 201/)
  })
}, 60_000)
