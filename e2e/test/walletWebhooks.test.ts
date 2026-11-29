import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterAll, describe, expect, it } from 'vitest'
import { LensClient } from '../src/lens.ts'
import type { ScenarioCtx, Verdict } from '../src/scenarios.ts'
import { walletWebhookSigned } from '../src/walletWebhooks.ts'

// B17.588 — wallet-webhook-signed against the stub Lens (selftest/stub-wallet-webhooks.ts), its app calls relayed the way the
// BFF relays them (apps/bff agent_bank.go, money_webhooks.go): it passes when the send reaches the receiver once, signed, its
// amount and postings the two statement lines, and FAILs when the feature is taken away, unsigned, or the amount is not the
// posting's. Each waits for one of the stub's 2-second ticks.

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

/** The BFF's relays the scenario reaches: an agent made, funded and sending, and the five wallet webhook routes. */
function lensPath(ws: string, p: string): string {
  if (p.startsWith('/api/money/event-webhooks')) return p.replace('/api/money/', '/v1/money/')
  return p.replace(/^\/api\/agents/, `/v1/workspaces/${ws}/agents`)
}

async function onStub(broken: string): Promise<Verdict> {
  const port = await freePort()
  const stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'wallet-webhooks', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  stubs.push(stub)
  await new Promise<void>((resolve, reject) => {
    stub.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const base = `http://127.0.0.1:${port}`
  const lens = new LensClient(base, 'wallet-webhooks')
  const [user] = await lens.createUsers(1)
  const page = {
    evaluate: async (_fn: unknown, { m, p, b }: { m: string; p: string; b: unknown }) => {
      const res = await fetch(base + lensPath(user.workspaceID, p), {
        method: m, headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' }, body: b === null ? undefined : JSON.stringify(b),
      })
      return { status: res.status, text: await res.text() }
    },
  }
  return walletWebhookSigned(6, { deliveryMs: 10_000, quietMs: 3_000, pollMs: 500 }).run({ app: { user, page }, env: { lens, hookTunnel: 'none' }, evidence: [] } as unknown as ScenarioCtx)
}

describe('wallet-webhook-signed (B17.588)', () => {
  it.concurrent('passes when the send reaches the receiver once, signed, its amount and postings the two statement lines', async () => {
    const v = await onStub('')
    expect(v.detail).toMatch(/^one signed transfer\.created for 0\.25 LXC, its postings the two statement lines of entry ent_\S+, delivered in the app's event log$/)
    expect(v.pass).toBe(true)
  }, 60_000)

  it.concurrent('FAILs when no event is ever sent', async () => {
    const v = await onStub('wallet-webhook-unsent')
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/^the receiver got 0 transfer\.created POST\(s\) naming transfer xfr_\S+, not exactly one \(0 POST\(s\) in all\)$/)
  }, 60_000)

  it.concurrent('FAILs when the POST is not signed under the secret', async () => {
    const v = await onStub('wallet-webhook-unsigned')
    expect(v.pass).toBe(false)
    expect(v.detail).toBe('1 of 1 POST(s) carry a webhook-signature that does not verify under the secret Lens gave')
  }, 60_000)

  it.concurrent("FAILs when the event's amount is not the posting's", async () => {
    const v = await onStub('wallet-webhook-amount')
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/^the event moves 500000 LXC, not the transfer's 250000 µLXC$/)
  }, 60_000)

  it('names B28.344, so the B28 report counts it as tested', () => {
    expect(walletWebhookSigned(6).items).toContain('B28.344')
  })
})
