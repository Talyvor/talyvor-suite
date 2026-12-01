import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterAll, describe, expect, it } from 'vitest'
import { LensClient, type SyntheticUser } from '../src/lens.ts'
import type { softPasskey } from '../src/payees.ts'
import { type SignedScheduleScreen, scheduleSignedWeb, type Sent } from '../src/scheduleSignedWeb.ts'
import type { ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.613 — schedule-signed-web against the stub Lens (selftest/stub-bank.ts), which, once the workspace holds a passkey, refuses a
// schedule's create, a raise and a resume unless each is signed over its own challenge, as Lens B28.477 does. The screen is played
// on Lens's API as the web sends each press: with B28.480 the create, the raise and the resume carry the passkey's assertion over
// their challenge, and the scenario passes; without it (the feature taken away) the create goes unsigned, Lens refuses it 403, and
// the scenario FAILs.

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

const PEG = 0.1

/** Scheduled payments as the web sends each press: through the challenge and the passkey with B28.480, unsigned without it. */
function onLens(lens: LensClient, user: SyntheticUser, payer: string, passkey: ReturnType<typeof softPasskey>, withB28480: boolean): SignedScheduleScreen {
  const send = async (path: string, body: object | undefined, sign: boolean, method = 'POST'): Promise<Sent & { json?: { id?: string } }> => {
    const signed = withB28480 && sign
    let sent = body
    if (signed) {
      const c = await lens.act<{ challenge: string }>(user, 'POST', `${path}/challenge`, body ?? {})
      if (!c.ok) return { status: c.status, text: c.error, signed: false }
      sent = { ...body, assertion: passkey.assert(c.value.challenge) }
    }
    const got = await lens.act<{ id?: string }>(user, method, path, sent)
    return { status: got.status, text: got.ok ? JSON.stringify(got.value) : got.error, signed, json: got.ok ? got.value : undefined }
  }
  const micros = (dollars: string) => Math.round((Number(dollars) * 1_000_000) / PEG)
  return {
    create: async (payee, dollars, memo) => {
      const agents = await lens.act<{ agents?: { id: string; name: string }[] }>(user, 'GET', '/v1/workspaces/{ws}/agents', undefined)
      const to = (agents.ok ? agents.value.agents ?? [] : []).find((a) => a.name === payee)?.id ?? ''
      const body = { to_agent_id: to, to_listing_id: '', amount_ulxc: micros(dollars), memo, every: 'week' }
      const got = await send(`/v1/workspaces/{ws}/agents/${payer}/schedules`, body, true)
      return { status: got.status, text: got.text, signed: got.signed, id: got.json?.id, amount_ulxc: body.amount_ulxc }
    },
    pause: (sid) => send(`/v1/workspaces/{ws}/agents/schedules/${sid}/pause`, undefined, false),
    raise: async (sid, dollars) => {
      const body = { amount_ulxc: micros(dollars), every: 'week' }
      return { ...(await send(`/v1/workspaces/{ws}/agents/schedules/${sid}`, body, true, 'PATCH')), amount_ulxc: body.amount_ulxc }
    },
    resume: (sid) => send(`/v1/workspaces/{ws}/agents/schedules/${sid}/resume`, undefined, true),
    close: async () => undefined,
  }
}

async function onStub(withB28480: boolean): Promise<Verdict> {
  const port = await freePort()
  const stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'schedule-signed-web' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  stubs.push(stub)
  await new Promise<void>((resolve, reject) => {
    stub.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'schedule-signed-web')
  const [user] = await lens.createUsers(1)
  return scheduleSignedWeb({ waitMs: 10_000, pollMs: 500 }, async (_ctx, payer, passkey) => onLens(lens, user, payer.id, passkey, withB28480))
    .run({ app: { user }, env: { lens }, evidence: [] } as unknown as ScenarioCtx)
}

describe('schedule-signed-web (B17.613)', () => {
  it.concurrent('passes when the web signs the create, the raise and the resume, and the first tick pays once', async () => {
    const v = await onStub(true)
    expect(v.detail).toMatch(/^with the owner's passkey in the browser, Schedule was sent signed and made, .* account holds \[100000\] µLXC$/)
    expect(v.pass).toBe(true)
  })

  it.concurrent('FAILs when the web sends the create unsigned, as before B28.480', async () => {
    const v = await onStub(false)
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/^with the owner's passkey in the browser, Schedule must be sent signed and made \(201\); the app sent it unsigned and was answered 403/)
  })
}, 60_000)
