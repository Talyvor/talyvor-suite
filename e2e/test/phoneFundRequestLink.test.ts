import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { OpenLink } from '../src/fundRequestLink.ts'
import { LensClient, type SyntheticUser } from '../src/lens.ts'
import { NO_SHEET, phoneFundRequestLink } from '../src/phoneFundRequestLink.ts'
import type { Evidence, ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.602 — phone-fund-request-link against the stub Lens (selftest/stub-bank.ts), which funds the agent once when a person
// approves a fund request, as Lens B28.73 does: it passes there, FAILs on a Lens whose approval funds nothing
// (STUB_BREAK=fund-request-unfunded), and FAILs when the phone draws no sheet at the link, the feature taken away. The sheet here is
// the Lens route the phone's BFF relays it to; the nightly presses the phone.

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

/** The phone's sheet, as the Lens routes its BFF relays it to: who asked in the sheet's words, and the press. */
function onLens(lens: LensClient, user: SyntheticUser): OpenLink {
  return async (_ctx, link, agentName, press) => {
    const id = new URL(link, 'http://phone').searchParams.get('fund_request') ?? ''
    const base = `/v1/workspaces/${user.workspaceID}/agents/fund-requests/${id}`
    const r = JSON.parse((await lens.as(user.token, 'GET', base)).text) as { status: string; requested_by: string }
    const keyID = r.requested_by.split(':key:')[1] ?? ''
    const keys = JSON.parse((await lens.as(user.token, 'GET', `/v1/workspaces/${user.workspaceID}/api-keys`)).text) as { id: string; name: string }[]
    const asked = `Asked by Your key “${keys.find((k) => k.id === keyID)?.name ?? ''}”`
    const text = `Add money to ${agentName} ${asked} ${r.status === 'approved' ? 'Approved by you. It was added.' : r.status === 'declined' ? 'Declined by you. Nothing moved.' : 'Approve with Face ID Decline'}`
    if (press === undefined) return { text }
    const got = await lens.as(user.token, 'POST', `${base}/${press === 'Approve' ? 'approve' : 'decline'}`, {})
    return { text, status: got.status, body: got.text }
  }
}

async function runOnStub(broken: string, phone: 'drawn' | 'none' = 'drawn'): Promise<{ verdict: Verdict; evidence: Evidence[] }> {
  const port = await freePort()
  stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'phone-fund-request', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((resolve, reject) => {
    stub?.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub?.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'phone-fund-request')
  const [user] = await lens.createUsers(1)
  const evidence: Evidence[] = []
  const open: OpenLink = phone === 'drawn' ? onLens(lens, user) : async () => ({ text: NO_SHEET })
  const ctx = { env: { lens }, app: { user }, evidence } as unknown as ScenarioCtx
  return { verdict: await phoneFundRequestLink(open).run(ctx), evidence }
}

describe('phone-fund-request-link (B17.602)', () => {
  it('names B28.475 in its items', () => {
    expect(phoneFundRequestLink().items).toContain('B28.475')
    expect(phoneFundRequestLink().id).toBe('phone-fund-request-link')
  })

  it('passes on a Lens that funds the agent once when the owner approves from the link, and nothing on a decline', async () => {
    const { verdict } = await runOnStub('')
    expect(verdict).toMatchObject({ pass: true })
    expect(verdict.detail).toMatch(/Approve put one fund line of 100000 µLXC .* under e2e-fund-request-.*Decline on the second left it declined/)
  })

  it('FAILs when approving funds nothing', async () => {
    const { verdict } = await runOnStub('fund-request-unfunded')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/^approved from its link, request 1 must fund .* once: .*its statement holds \[\]/)
  })

  it('FAILs when the phone draws no sheet at the link', async () => {
    const { verdict } = await runOnStub('', 'none')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toContain(NO_SHEET)
  })
}, 60_000)
