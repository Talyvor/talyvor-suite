import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { BY_YOU, decisionRecord, noteLine } from '../src/decisionRecord.ts'
import { LensClient, type SyntheticUser } from '../src/lens.ts'
import type { Evidence, ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.594 — approval-decision-record against the stub Lens (selftest/stub-bank.ts), which keeps who decided an approval and the
// note sent with it and leaves both out of what an agent's own key reads, as Lens B28.317 does: it passes there, FAILs on a Lens
// that keeps no record (STUB_BREAK=decision-unrecorded) and on one that tells the agent (STUB_BREAK=decision-note-to-agent). The
// sheet's decision is sent here on Lens's API as the BFF forwards it, and the Decided row is read from Lens's list as the web app
// draws it (WalletScreens.tsx, decisionRecord.tsx); the self-test presses the sheet and reads the screen.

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
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'record-key', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((resolve, reject) => {
    stub?.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub?.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'record-key')
  const [user] = await lens.createUsers(1)
  const evidence: Evidence[] = []
  const ctx = { env: { lens }, app: { user }, evidence } as unknown as ScenarioCtx
  const decide = async (_ctx: ScenarioCtx, id: string, decision: 'approve' | 'deny', note: string) => {
    const r = await lens.act(user, 'POST', `/v1/workspaces/{ws}/agents/approvals/${id}/${decision}`, { note })
    return r.ok ? '' : `${r.status} ${r.error}`
  }
  const row = (u: SyntheticUser) => async (_ctx: ScenarioCtx, id: string) => {
    const a = (await lens.agentApprovals(u)).find((x) => x.id === id)
    if (a === undefined) return ''
    const by = /^jwt:user:[^:]+$/.test(a.decided_by ?? '') ? ` ${BY_YOU}` : ''
    return `${a.status === 'denied' ? 'Declined' : 'Approved'}${by}${a.decision_note ? ` ${noteLine(a.decision_note)}` : ''}`
  }
  return { verdict: await decisionRecord(decide, row(user)).run(ctx), evidence }
}

describe('approval-decision-record (B17.594)', () => {
  it('passes on a Lens that keeps who decided and the note, and keeps both from the agent', async () => {
    const { verdict } = await runAgainstStub('')
    expect(verdict).toMatchObject({ pass: true })
    expect(verdict.detail).toMatch(/each read back by Lens as decided by the owner with its note; the approved retry paid 100000 µLXC once \(pay -100000 .* reads neither record/)
  })

  it('FAILs when Lens keeps no record of the decision', async () => {
    const { verdict } = await runAgainstStub('decision-unrecorded')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/must read back approved, decided_by the owner .*; Lens's list shows it approved, decided by no one, with no note/)
  })

  it("FAILs when the agent's own key reads the record", async () => {
    const { verdict } = await runAgainstStub('decision-note-to-agent')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/an agent's own key must read the approvals list without who decided or the note .* decided by jwt:user:\S+ with "Approved for the April run/)
  })

  it("names B28.317, Lens's side of B28.42, so the B28 report counts it as tested", () => {
    expect(decisionRecord().items).toContain('B28.317')
  })
}, 60_000)
