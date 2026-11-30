import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { LAPSED, NOT_USED_YET, approvalExpiry } from '../src/approvalExpiry.ts'
import { LensClient, type SyntheticUser } from '../src/lens.ts'
import type { Evidence, ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.593 — approval-expiry against the stub Lens (selftest/stub-bank.ts), whose approved approval lasts 24 hours from the tap and,
// brought to its end, holds the retry for a fresh one, as Lens B50.18 does: it passes there, FAILs on a Lens whose approval never
// ends (STUB_BREAK=approval-never-expires), and SKIPs on a Lens without the synthetic end (talyvor-lens B62.13). Approvals' Decided
// row is read here from Lens's list as the web app draws it (WalletScreens.tsx); the self-test reads the screen.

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

/** The Decided row as the web app draws it from Lens's approvals list, its time in UTC. */
function fromList(lens: LensClient, user: SyntheticUser) {
  return async (_ctx: ScenarioCtx, id: string, iso: string) => {
    const at = iso.slice(11, 16)
    const a = (await lens.agentApprovals(user)).find((x) => x.id === id)
    const text = a === undefined ? '' : a.status === 'expired' ? LAPSED : a.status === 'approved' && a.expires_at ? `Approved · ${NOT_USED_YET} today at ${a.expires_at.slice(11, 16)}` : 'Approved'
    return { text, at }
  }
}

async function runAgainstStub(broken: string, expire = true): Promise<{ verdict: Verdict; evidence: Evidence[] }> {
  const port = await freePort()
  stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'expiry-key', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((resolve, reject) => {
    stub?.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub?.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'expiry-key')
  if (!expire) lens.expireApproval = async () => ({ ok: false, status: 404, error: 'not found' })
  const [user] = await lens.createUsers(1)
  const evidence: Evidence[] = []
  const ctx = { env: { lens }, app: { user }, evidence } as unknown as ScenarioCtx
  return { verdict: await approvalExpiry(fromList(lens, user)).run(ctx), evidence }
}

describe('approval-expiry (B17.593)', () => {
  it('passes on a Lens whose unused approval expires and holds the retry with nothing posted', async () => {
    const { verdict } = await runAgainstStub('')
    expect(verdict).toMatchObject({ pass: true })
    expect(verdict.detail).toMatch(/lasting 24 hours from the tap .*the retry was held for a fresh approval apr_\S+ with nothing posted on either agent's account, apr_\S+ reads back expired/)
  })

  it('FAILs when the approval never ends', async () => {
    const { verdict } = await runAgainstStub('approval-never-expires')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/must be held for a fresh approval because the approval expired, with nothing posted; Lens answered 200 paid .*, and posted pay -100000/)
  })

  it('SKIPs on a Lens that cannot bring an approval to its end', async () => {
    await expect(runAgainstStub('', false)).rejects.toThrow(/talyvor-lens B62\.13/)
  })

  it("names B28.314, Lens's side of B28.39, so the B28 report counts it as tested", () => {
    expect(approvalExpiry().items).toContain('B28.314')
  })
}, 60_000)
