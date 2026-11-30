import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { type Labelled, type Make, sandboxAgent } from '../src/sandboxAgent.ts'
import { LensClient, type SyntheticUser } from '../src/lens.ts'
import type { Evidence, ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.595 — sandbox-agent against the stub Lens (selftest/stub-bank.ts and stub-payees.ts), which makes a sandbox agent as Lens
// B28.345 does: an agent marked sandbox, its test money in from the Test partner through the company's account. It passes there,
// FAILs on a Lens that moves live money (STUB_BREAK=sandbox-live) and on one that does not mark the agent
// (STUB_BREAK=sandbox-unmarked). Make sandbox agent is the Lens route the BFF relays it to here, and the card's label is read from
// Lens's agents list as AgentCard.tsx draws it; the self-test presses /agents and reads the card.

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
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'sandbox-key', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((resolve, reject) => {
    stub?.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub?.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'sandbox-key')
  const [user] = await lens.createUsers(1)
  const evidence: Evidence[] = []
  const ctx = { env: { lens }, app: { user }, evidence } as unknown as ScenarioCtx
  const make: Make = async (_ctx, currency, amount) => {
    const r = await lens.as(user.token, 'POST', '/v1/money/sandbox-agent', { currency, amount_minor: Math.round(Number(amount) * 100), idempotency_key: 'sandbox-test' })
    return { status: r.status, text: r.text }
  }
  const labelled = (u: SyntheticUser): Labelled => async (_ctx, id) => (await lens.agentBook(u)).agents.some((a) => a.id === id && (a as { sandbox?: boolean }).sandbox === true)
  return { verdict: await sandboxAgent(make, labelled(user)).run(ctx), evidence }
}

describe('sandbox-agent (B17.595)', () => {
  it('passes on a Lens that makes a sandbox agent with test money only, and marks it', async () => {
    const { verdict } = await runAgainstStub('')
    expect(verdict).toMatchObject({ pass: true })
    expect(verdict.detail).toMatch(/^Sandbox agent made from \/agents holds £25\.00 of test money and nothing live: its statement \[agent_funding 2500 test\], the company's gained \[agent_funding -2500 test, payment_in 2500 test\]/)
  })

  it('FAILs when Lens moves live money', async () => {
    const { verdict } = await runAgainstStub('sandbox-live')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/^the sandbox agent's GBP account must hold 2500 of test money and nothing live; it holds test 0, live 2500/)
  })

  it('FAILs when Lens does not mark the agent sandbox', async () => {
    const { verdict } = await runAgainstStub('sandbox-unmarked')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/^a sandbox agent must come back marked sandbox \(Lens B28\.345\)/)
  })
}, 60_000)
