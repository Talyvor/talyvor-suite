import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { type EndDateScreen, agentEndDate } from '../src/agentEndDate.ts'
import { LensClient, type SyntheticUser } from '../src/lens.ts'
import type { ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.592 — agent-end-date against the stub Lens (selftest/stub-bank.ts), which ends an agent at its end date as Lens B28.311
// does: it passes there, and FAILs on a Lens that keeps the date and never ends the agent (STUB_BREAK=end-date-ignored). The End
// date row is the Lens route the BFF relays its Save to, a date 1.5 s ahead, and what the row says is read from Lens's book; the
// self-test presses the agent's page.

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

function onLens(lens: LensClient, user: SyntheticUser, agentID: string): EndDateScreen {
  return {
    set: async (agent) => {
      const endsAt = new Date(Date.now() + 1500).toISOString()
      const r = await lens.as(user.token, 'PATCH', `/v1/workspaces/${user.workspaceID}/agents/${agent.id}`, { ends_at: endsAt })
      return { status: r.status, text: r.text, endsAt }
    },
    row: async () => {
      const a = (await lens.agentBook(user)).agents.find((x) => x.id === agentID)
      return a?.ended_at ? 'End date Ended' : a?.ends_at ? 'End date Ends' : 'End date none'
    },
    close: async () => undefined,
  }
}

async function runAgainstStub(broken: string): Promise<Verdict> {
  const port = await freePort()
  stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'end-date-key', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((resolve, reject) => {
    stub?.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub?.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'end-date-key')
  const [user] = await lens.createUsers(1)
  const ctx = { env: { lens }, app: { user }, evidence: [] } as unknown as ScenarioCtx
  return agentEndDate(async (_, agentID) => onLens(lens, user, agentID), 3_000, 200).run(ctx)
}

describe('agent-end-date (B17.592)', () => {
  it('passes on a Lens that ends the agent at its date: one withdraw, its USD account back once, its next payment refused', async () => {
    const verdict = await runAgainstStub('')
    expect(verdict.detail).toMatch(/at it Lens ended it: paused, one withdraw of -300000 µLXC leaving 0, one agent_funding_back of \$10\.00 on each USD statement .* its next payment refused 403 with nothing posted/)
    expect(verdict.pass).toBe(true)
  })

  it('FAILs when Lens keeps the date and never ends the agent', async () => {
    const verdict = await runAgainstStub('end-date-ignored')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/^Ending agent .*'s end date .* passed \d+ s ago and Lens has not ended it: ended_at none, not paused, holding 300000 µLXC$/)
  })

  it("names B28.311, Lens's side of B28.35, so the B28 report counts it as tested", () => {
    expect(agentEndDate().items).toContain('B28.311')
  })
}, 60_000)
