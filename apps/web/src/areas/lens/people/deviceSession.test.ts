import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ChatDeviceSession } from './deviceSession'

// B50.75 — Lens B50.73 refuses a call naming a chat device without that device's session token. The fake Lens below
// opens a session only for a real Ed25519 signature over "talyvor-chat-device-session-v1:" + challenge + ":" + id by the
// device's key, and answers a device call 403 with Lens's own sentence unless it carries a live token.

const UNPROVEN = { error: "economy: this device's session is missing or has ended: open one with the device's key (POST /v1/chat/devices/{id}/session) and send its token in Chat-Device-Token" }

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function fromBase64url(s: string) {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}

async function deviceKeys() {
  const keys = (await webcrypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify'])) as webcrypto.CryptoKeyPair
  const sign = async (challenge: string, id: string) =>
    new Uint8Array(await webcrypto.subtle.sign('Ed25519', keys.privateKey, new TextEncoder().encode(`talyvor-chat-device-session-v1:${challenge}:${id}`)))
  return { keys, sign }
}

function fakeLens(publicKey: webcrypto.CryptoKey, now: () => number) {
  const live = new Set<string>()
  const calls: { path: string; token: string | null }[] = []
  let opened = 0
  let challenges = 0
  const fetch = vi.fn(async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (path === '/api/chat/devices/dev_web/session/challenge') return json(200, { challenge: `ch_${++challenges}` })
    if (path === '/api/chat/devices/dev_web/session') {
      const { challenge, signature } = JSON.parse(init.body as string) as { challenge: string; signature: string }
      const message = new TextEncoder().encode(`talyvor-chat-device-session-v1:${challenge}:dev_web`)
      if (challenge !== `ch_${challenges}` || !(await webcrypto.subtle.verify('Ed25519', publicKey, fromBase64url(signature), message))) {
        return json(403, { error: 'passkey: the signature is not this device\'s over this challenge' })
      }
      const token = `cdst_${++opened}`
      live.add(token)
      return json(201, { token, expires_at: new Date(now() + 15 * 60_000).toISOString() })
    }
    calls.push({ path, token: headers.get('Chat-Device-Token') })
    return live.has(headers.get('Chat-Device-Token') ?? '') ? json(200, { ok: true }) : json(403, UNPROVEN)
  })
  return { fetch, live, calls, opened: () => opened }
}

describe('a chat device session (B50.75)', () => {
  let clock = Date.parse('2026-12-13T08:00:00Z')
  const now = () => clock
  beforeEach(() => {
    clock = Date.parse('2026-12-13T08:00:00Z')
  })
  afterEach(() => vi.unstubAllGlobals())

  it('signs Lens’s challenge with the device’s key and sends the token on every device call, renewing it before it ends', async () => {
    const { keys, sign } = await deviceKeys()
    const lens = fakeLens(keys.publicKey, now)
    vi.stubGlobal('fetch', lens.fetch)
    const session = new ChatDeviceSession('dev_web', sign, now)

    const [a, b] = await Promise.all([
      session.fetch('/api/chat/devices/dev_web/welcomes?after=0'),
      session.fetch('/api/chat/groups/Z3I/messages?device_id=dev_web&after=0'),
    ])
    expect([a.status, b.status]).toEqual([200, 200])
    expect(lens.calls.map((c) => c.token)).toEqual(['cdst_1', 'cdst_1'])
    expect(lens.opened()).toBe(1)

    clock += 14.5 * 60_000 // within the last minute of the 15
    await session.fetch('/api/chat/devices/dev_web/welcomes?after=0')
    expect(lens.calls.at(-1)?.token).toBe('cdst_2')
  })

  it('opens a new session when Lens answers 403 naming the device’s session, and sends the call once more, only once', async () => {
    const { keys, sign } = await deviceKeys()
    const lens = fakeLens(keys.publicKey, now)
    vi.stubGlobal('fetch', lens.fetch)
    const session = new ChatDeviceSession('dev_web', sign, now)

    await session.fetch('/api/chat/devices/dev_web/welcomes?after=0')
    lens.live.clear() // Lens ended it (the device was signed out elsewhere, or Lens restarted its sessions)
    const res = await session.fetch('/api/chat/groups/Z3I/messages', { method: 'POST', body: '{"device_id":"dev_web","message":"bQ"}' })
    expect(res.status).toBe(200)
    expect(lens.calls.slice(-2).map((c) => c.token)).toEqual(['cdst_1', 'cdst_2'])

    lens.fetch.mockImplementation(async (path: string) =>
      path.endsWith('/session/challenge') ? json(200, { challenge: 'x' }) : path.endsWith('/session') ? json(201, { token: 'cdst_dead', expires_at: new Date(clock + 900_000).toISOString() }) : json(403, UNPROVEN),
    )
    const before = lens.fetch.mock.calls.length
    expect((await session.fetch('/api/chat/devices/dev_web/welcomes?after=0')).status).toBe(403)
    expect(lens.fetch.mock.calls.slice(before).map(([p]) => p)).toEqual([
      '/api/chat/devices/dev_web/welcomes?after=0',
      '/api/chat/devices/dev_web/session/challenge',
      '/api/chat/devices/dev_web/session',
      '/api/chat/devices/dev_web/welcomes?after=0',
    ])
  })
})
