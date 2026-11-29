import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { LensClient } from '../src/lens.ts'
import { type ApproveLimit, limitRequest } from '../src/limitRequest.ts'
import { softPasskey } from '../src/payees.ts'
import { step } from '../src/pocketProblems/press.ts'
import type { Evidence, ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B28.44 — limit-request against the stub Lens (selftest/stub-bank.ts), which files an agent's agent_request_limit pending and
// raises its daily limit only once the owner approved it, signed, as Lens B28.319 does: it passes there, and FAILs on a Lens that
// raises the limit as soon as the agent asks (STUB_BREAK=limit-request-applied). The owner's approval is made here with a
// software passkey as the web app's Approve sends it (LimitRequests.tsx); the nightly presses Approve on Approvals.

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

/** The owner registers a software passkey, Lens refuses the unsigned approval, and the approval goes up signed over its challenge. */
const withPasskey: ApproveLimit = async (ctx, agentID, id, _asker, unsigned) => {
  const reg = await step<{ challenge: string; rp_id: string }>(ctx, 'POST', '/v1/workspaces/{ws}/agents/passkeys/challenge', {}, 'the owner asks to register a passkey')
  if (!reg.ok) return `the passkey registration challenge was refused: ${reg.error}`
  const key = softPasskey(reg.value.rp_id)
  const registered = await step(ctx, 'POST', '/v1/workspaces/{ws}/agents/passkeys', key.register(reg.value.challenge, 'Nightly software passkey'), 'the owner registers a passkey')
  if (registered.status !== 201) return `registering a passkey answered ${registered.status}`
  const refused = await unsigned()
  if (refused !== undefined) return refused
  const base = `/v1/workspaces/{ws}/agents/${agentID}/rules/proposals/${id}`
  const ch = await step<{ challenge: string }>(ctx, 'POST', `${base}/challenge`, {}, "the request's challenge")
  if (!ch.ok) return `the request's challenge was refused: ${ch.error}`
  const ok = await step(ctx, 'POST', `${base}/approve`, { assertion: key.assert(ch.value.challenge) }, 'the owner approves, signed')
  return ok.ok ? undefined : `the signed approval answered ${ok.status}`
}

async function runAgainstStub(broken: string): Promise<{ verdict: Verdict; evidence: Evidence[] }> {
  const port = await freePort()
  stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'limit-key', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((resolve, reject) => {
    stub?.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub?.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'limit-key')
  const [user] = await lens.createUsers(1)
  const evidence: Evidence[] = []
  const ctx = { env: { lens }, app: { user }, evidence } as unknown as ScenarioCtx
  return { verdict: await limitRequest(withPasskey).run(ctx), evidence }
}

describe('limit-request (B28.44)', () => {
  it('passes on a Lens that files the request pending and raises the daily limit only once the owner approved it, signed', async () => {
    const { verdict } = await runAgainstStub('')
    expect(verdict).toMatchObject({ pass: true })
    expect(verdict.detail).toMatch(/approved signed, the daily limit reads 500 → 2000 and the monthly stays 10000$/)
  })

  it('FAILs when asking raises the daily limit at once', async () => {
    const { verdict } = await runAgainstStub('limit-request-applied')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/^asking must change nothing: the daily limit reads 2000, not 500/)
  })
}, 60_000)
