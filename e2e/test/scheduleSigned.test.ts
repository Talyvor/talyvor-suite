import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterAll, describe, expect, it } from 'vitest'
import { LensClient } from '../src/lens.ts'
import { scheduleSigned } from '../src/scheduleSigned.ts'
import type { ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.611 — schedule-signed against the stub Lens (selftest/stub-bank.ts), which, once the workspace holds a phone key, refuses a
// schedule's create, a raise and a resume unless each is signed over its own challenge, as Lens B28.477 does: it passes there, and
// FAILs on a Lens that lets them through unsigned (STUB_BREAK=schedule-unsigned), the feature taken away.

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
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'schedule-signed', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  stubs.push(stub)
  await new Promise<void>((resolve, reject) => {
    stub.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'schedule-signed')
  const [user] = await lens.createUsers(1)
  return scheduleSigned({ waitMs: 10_000, pollMs: 500, leadMs: 4_000 }).run({ app: { user }, env: { lens }, evidence: [] } as unknown as ScenarioCtx)
}

describe('schedule-signed (B17.611)', () => {
  it.concurrent('passes when the create, the raise and the resume are refused unsigned and apply signed, each tick paid once', async () => {
    const v = await onStub('')
    expect(v.detail).toMatch(/refused 403 unsigned and signed over another amount, with none made; .* account holds \[100000, 200000\] µLXC$/)
    expect(v.pass).toBe(true)
  })

  it.concurrent('FAILs when Lens creates a keyed workspace\'s schedule unsigned', async () => {
    const v = await onStub('schedule-unsigned')
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/^with the phone's key on, creating a schedule unsigned must be refused 403; Lens answered 201/)
  })
}, 60_000)
