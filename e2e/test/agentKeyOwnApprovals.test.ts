import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { agentKeyOwnApprovals } from '../src/agentKeyOwnApprovals.ts'
import { LensClient } from '../src/lens.ts'
import type { Evidence, ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.603 — agent-key-own-approvals against the stub Lens (selftest/stub-bank.ts), whose agent keys read only their own agent's
// approvals as Lens B28.476 answers them: it passes there, and FAILs on a Lens whose agent key reads every approval in its
// workspace (STUB_BREAK=agent-key-all-approvals), the feature taken away.

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })
}

let stub: ChildProcess | undefined
afterEach(() => {
  stub?.kill()
  stub = undefined
})

async function runAgainstStub(broken: string): Promise<{ verdict: Verdict; evidence: Evidence[] }> {
  const port = await freePort()
  stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'own-approvals-key', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((resolve, reject) => {
    stub?.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub?.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'own-approvals-key')
  const [user] = await lens.createUsers(1)
  const evidence: Evidence[] = []
  const ctx = { env: { lens }, app: { user }, evidence } as unknown as ScenarioCtx
  return { verdict: await agentKeyOwnApprovals().run(ctx), evidence }
}

describe('agent-key-own-approvals (B17.603)', () => {
  it("passes on a Lens whose agent key reads only its own agent's approvals", async () => {
    const { verdict } = await runAgainstStub('')
    expect(verdict).toMatchObject({ pass: true })
    expect(verdict.detail).toMatch(/each agent's key lists and reads only its own .* retry paid 100000 µLXC once \(pay -100000/)
  })

  it("FAILs when an agent's key reads every approval in its workspace", async () => {
    const { verdict } = await runAgainstStub('agent-key-all-approvals')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/own key must list its own approval \S+ and never .*'s \S+ \(Lens B28\.476\); it lists/)
  })

  it('names B28.476 so the B28 report counts it as tested', () => {
    expect(agentKeyOwnApprovals().items).toContain('B28.476')
  })
})
