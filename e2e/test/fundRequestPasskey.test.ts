import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { type ApproveSigned, fundRequestPasskey } from '../src/fundRequestPasskey.ts'
import { LensClient, type SyntheticUser } from '../src/lens.ts'
import { softPasskey } from '../src/payees.ts'
import { step } from '../src/pocketProblems/press.ts'
import type { Evidence, ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.604 — fund-request-passkey against the stub Lens (selftest/stub-bank.ts), which, once the workspace holds a passkey, refuses a
// fund request's unsigned approval and lists the passkey on its challenge, as Lens B50.67 does: it passes there, and FAILs on a Lens
// that approves it unsigned (STUB_BREAK=fund-request-unsigned), the feature taken away. The sheet here signs as the web app's
// approveFundRequestSigned does, with a software passkey; the nightly presses Approve on the app's sheet with the browser's.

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

/** The sheet, as the Lens routes the BFF relays it to: a passkey registered, then Approve signed over a fresh challenge when it lists one. */
function withPasskey(lens: LensClient, user: SyntheticUser): ApproveSigned {
  return async (ctx, link, agentName, unsigned) => {
    const reg = await step<{ challenge: string; rp_id: string }>(ctx, 'POST', '/v1/workspaces/{ws}/agents/passkeys/challenge', {}, 'the owner asks to register a passkey')
    if (!reg.ok) return `the passkey registration challenge was refused: ${reg.error}`
    const key = softPasskey(reg.value.rp_id)
    const registered = await step(ctx, 'POST', '/v1/workspaces/{ws}/agents/passkeys', key.register(reg.value.challenge, 'Nightly software passkey'), 'the owner registers a passkey')
    if (registered.status !== 201) return `registering a passkey answered ${registered.status}`
    const refused = await unsigned()
    if (refused !== undefined) return refused
    const id = new URL(link, 'http://app').searchParams.get('fund_request') ?? ''
    const base = `/v1/workspaces/${user.workspaceID}/agents/fund-requests/${id}`
    const r = JSON.parse((await lens.as(user.token, 'GET', base)).text) as { requested_by: string }
    const keys = JSON.parse((await lens.as(user.token, 'GET', `/v1/workspaces/${user.workspaceID}/api-keys`)).text) as { id: string; name: string }[]
    const text = `Add money to ${agentName} Asked by Your key “${keys.find((k) => k.id === r.requested_by.split(':key:')[1])?.name ?? ''}” Approve Decline`
    const ch = JSON.parse((await lens.as(user.token, 'POST', `${base}/challenge`)).text) as { challenge: string; allow_credentials: string[] | null }
    const sent = JSON.stringify((ch.allow_credentials ?? []).length > 0 ? { assertion: key.assert(ch.challenge) } : {})
    const got = await lens.as(user.token, 'POST', `${base}/approve`, JSON.parse(sent))
    return { text, sent, status: got.status, body: got.text }
  }
}

async function runAgainstStub(broken: string): Promise<{ verdict: Verdict; evidence: Evidence[] }> {
  const port = await freePort()
  stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'fund-passkey-key', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((resolve, reject) => {
    stub?.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub?.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'fund-passkey-key')
  const [user] = await lens.createUsers(1)
  const evidence: Evidence[] = []
  const ctx = { env: { lens }, app: { user }, evidence } as unknown as ScenarioCtx
  return { verdict: await fundRequestPasskey(withPasskey(lens, user)).run(ctx), evidence }
}

describe('fund-request-passkey (B17.604)', () => {
  it('passes on a Lens that refuses the unsigned approval and funds the agent once when Approve is signed with the passkey', async () => {
    const { verdict } = await runAgainstStub('')
    expect(verdict).toMatchObject({ pass: true })
    expect(verdict.detail).toMatch(/unsigned approval was refused 403 with nothing funded; .*Approve sent exactly \{assertion\} .* one fund line of 100000 µLXC under e2e-fund-request-/)
  })

  it('FAILs when Lens approves a keyed workspace\'s fund request unsigned', async () => {
    const { verdict } = await runAgainstStub('fund-request-unsigned')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/^with a passkey on, an unsigned approval of a fund request must be refused 403; Lens answered 200/)
  })
}, 60_000)
