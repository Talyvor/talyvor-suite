import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterAll, describe, expect, it } from 'vitest'
import { softDevice } from '../src/deviceKeyApproval.ts'
import { LensClient, type SyntheticUser } from '../src/lens.ts'
import { type PhoneScheduleScreen, phoneScheduleSigned } from '../src/phoneScheduleSigned.ts'
import type { Sent } from '../src/scheduleSignedWeb.ts'
import type { ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B17.614 — phone-schedule-signed against the stub Lens (selftest/stub-bank.ts), which, once the workspace holds a phone's key,
// refuses a schedule's create, a raise and a resume unless each is signed over its own challenge, as Lens B28.477 does. The phone is
// played on the Lens routes its BFF relays each press to: Turn on registers its key, and with B28.481 the create, the raise and the
// resume carry the key's assertion over their challenge, and the scenario passes; without it (the feature taken away) the phone
// sends the create unsigned, Lens refuses it 403, and the scenario FAILs. The nightly presses the phone.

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

/** Scheduled payments as the phone sends each press: signed by its key with B28.481, unsigned without it. */
function onLens(lens: LensClient, user: SyntheticUser, payer: string, withB28481: boolean): PhoneScheduleScreen {
  const key = softDevice()
  let device = ''
  const send = async (path: string, body: object | undefined, sign: boolean, method = 'POST'): Promise<Sent & { json?: { id?: string } }> => {
    const signed = withB28481 && sign
    let sent = body
    if (signed) {
      const c = await lens.act<{ challenge: string }>(user, 'POST', `${path}/challenge`, body ?? {})
      if (!c.ok) return { status: c.status, text: c.error, signed: false }
      sent = { ...body, assertion: key.assert(device, c.value.challenge) }
    }
    const got = await lens.act<{ id?: string }>(user, method, path, sent)
    return { status: got.status, text: got.ok ? JSON.stringify(got.value) : got.error, signed, json: got.ok ? got.value : undefined }
  }
  const micros = (dollars: string) => Math.round((Number(dollars) * 1_000_000) / PEG)
  return {
    turnOn: async () => {
      const c = await lens.act<{ challenge: string }>(user, 'POST', '/v1/money/devices/challenge', {})
      if (!c.ok) return { refused: c.error }
      const dev = await lens.act<{ id: string }>(user, 'POST', '/v1/money/devices', key.register(c.value.challenge, 'Test phone'))
      if (!dev.ok) return { refused: `${dev.status} ${dev.error}` }
      device = dev.value.id
      return { device }
    },
    create: async (payee, dollars, memo) => {
      const agents = await lens.act<{ agents?: { id: string; name: string }[] }>(user, 'GET', '/v1/workspaces/{ws}/agents', undefined)
      const to = (agents.ok ? agents.value.agents ?? [] : []).find((a) => a.name === payee)?.id ?? ''
      const body = { to_agent_id: to, amount_ulxc: micros(dollars), memo, every: 'week' }
      const got = await send(`/v1/workspaces/{ws}/agents/${payer}/schedules`, body, true)
      return { status: got.status, text: got.text, signed: got.signed, id: got.json?.id, amount_ulxc: body.amount_ulxc }
    },
    pause: (_memo, sid) => send(`/v1/workspaces/{ws}/agents/schedules/${sid}/pause`, undefined, false),
    raise: async (_memo, sid, dollars) => {
      const body = { amount_ulxc: micros(dollars), every: 'week' }
      return { ...(await send(`/v1/workspaces/{ws}/agents/schedules/${sid}`, body, true, 'PATCH')), amount_ulxc: body.amount_ulxc }
    },
    resume: (_memo, sid) => send(`/v1/workspaces/{ws}/agents/schedules/${sid}/resume`, undefined, true),
    close: async () => undefined,
  }
}

async function onStub(withB28481: boolean): Promise<Verdict> {
  const port = await freePort()
  const stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'phone-schedule-signed' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  stubs.push(stub)
  await new Promise<void>((resolve, reject) => {
    stub.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'phone-schedule-signed')
  const [user] = await lens.createUsers(1)
  return phoneScheduleSigned({ waitMs: 10_000, pollMs: 500 }, async (_ctx, payer) => onLens(lens, user, payer.id, withB28481))
    .run({ app: { user }, env: { lens }, evidence: [] } as unknown as ScenarioCtx)
}

describe('phone-schedule-signed (B17.614)', () => {
  it('names B28.481 in its items', () => {
    expect(phoneScheduleSigned().items).toContain('B28.481')
    expect(phoneScheduleSigned().id).toBe('phone-schedule-signed')
  })

  it.concurrent('passes when the phone signs the create, the raise and the resume, and the first tick pays once', async () => {
    const v = await onStub(true)
    expect(v.detail).toMatch(/^with the phone's key on, Schedule was sent signed and made, .* account holds \[100000\] µLXC$/)
    expect(v.pass).toBe(true)
  })

  it.concurrent('FAILs when the phone sends the create unsigned, as before B28.481', async () => {
    const v = await onStub(false)
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/^with the phone's key on, Schedule must be sent signed and made \(201\); the phone sent it unsigned and was answered 403/)
  })
}, 60_000)
