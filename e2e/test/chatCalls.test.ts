import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { type CallDeps, callEncryptedRun, callMissedRun, callTokenRun } from '../src/chatCalls.ts'
import { type CallMedia, type CallRoom, claimsOf } from '../src/livekit.ts'
import { CannotTest, type Evidence, type ScenarioCtx } from '../src/scenarios.ts'
import { fakeLens } from './fakeChat.ts'

// B68.54 — the three call scenarios against Lens's call routes and a LiveKit media server kept in memory, on top of
// chatPhase2's in-memory chat: each passes when tokens are for one room, 60 seconds, audio, video and data only, the media
// server encrypts with the members' shared key and a call no one answers is missed; each FAILs on the defect planted in
// it, and all three SKIP while calls are off.

type Defect = '' | 'off' | 'outsider-token' | 'records' | 'long-token' | 'never-expires' | 'no-e2ee' | 'answered' | 'record-caller'

const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`

/** Lens's call routes over the in-memory chat, and a media server, sharing one clock that `wait` moves. */
function fakeCalls(defect: Defect): CallDeps {
  const chat = fakeLens('')
  const members = new Map<string, Set<string>>()
  let claimed: string[] = []
  const calls = new Map<string, { group: string; started: number; answered: boolean; ended?: number }>()
  let clock = Date.now()
  let n = 0

  const token = (id: string, device: string) => {
    const nbf = Math.floor(clock / 1000)
    return jwt({ sub: device, iss: 'APIfake', nbf, exp: nbf + (defect === 'long-token' ? 3600 : 60), video: {
      room: `room_${id}`, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true,
      canPublishSources: ['camera', 'microphone'], roomRecord: defect === 'records', roomAdmin: false,
    } })
  }
  const answer = (id: string, device: string, status: number) => [status, { call: { call_id: id }, url: 'wss://calls.test', token: token(id, device), expires_at: '' }] as const
  const ended = (c: { started: number; answered: boolean; ended?: number }) =>
    c.ended ?? (!c.answered && clock - c.started > 60_000 ? c.started + 60_000 : undefined)

  const calling = (method: string, path: string, body: { device_id?: string; group_id?: string }, query: string): readonly [number, unknown] | undefined => {
    let x: RegExpMatchArray | null
    if (method === 'GET' && path === '/v1/chat/calls') return [200, defect === 'off' ? { on: false, message: "Calls aren't on yet." } : { on: true, url: 'wss://calls.test' }]
    if (method === 'POST' && path === '/v1/chat/calls') {
      if (!members.get(body.group_id!)?.has(body.device_id!) && defect !== 'outsider-token') return [403, { error: 'not a member' }]
      const id = `ccall_${++n}`
      calls.set(id, { group: body.group_id!, started: clock, answered: false })
      return answer(id, body.device_id!, 201)
    }
    if ((x = path.match(/^\/v1\/chat\/calls\/(.+)\/(join|end)$/))) {
      const c = calls.get(x[1])!
      if (!members.get(c.group)?.has(body.device_id!) && defect !== 'outsider-token') return [403, { error: 'not a member' }]
      if (x[2] === 'end') return (c.ended ??= clock), [200, { call_id: x[1] }]
      if (ended(c) !== undefined) return [410, { error: 'this call has ended' }]
      c.answered = true
      return answer(x[1], body.device_id!, 200)
    }
    if (method === 'GET' && (x = path.match(/^\/v1\/chat\/groups\/(.+)\/calls$/))) {
      const device = new URLSearchParams(query).get('device_id') ?? ''
      return [200, { calls: [...calls].filter(([, c]) => c.group === x![1]).map(([id, c]) => ({
        call_id: id, started_at: new Date(c.started).toISOString(), ended_at: ended(c) ? new Date(ended(c)!).toISOString() : null,
        answered: c.answered || defect === 'answered', ...(defect === 'record-caller' ? { caller: device } : {}),
      })) }]
    }
    return undefined
  }

  const rooms = new Map<string, { identity: string; key?: Uint8Array; got: { from: string; bytes: Uint8Array }[] }[]>()
  const seal = (key: Uint8Array, b: Uint8Array) => {
    const iv = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', key, iv)
    return Buffer.concat([iv, c.update(b), c.final(), c.getAuthTag()])
  }
  const open = (key: Uint8Array, s: Buffer) => {
    try {
      const d = createDecipheriv('aes-256-gcm', key, s.subarray(0, 12))
      d.setAuthTag(s.subarray(s.length - 16))
      return Buffer.concat([d.update(s.subarray(12, s.length - 16)), d.final()])
    } catch {
      return null
    }
  }
  const media: CallMedia = {
    check: async () => undefined,
    join: async (_url, tok, identity, key): Promise<CallRoom> => {
      const room = String(claimsOf(tok).video?.room)
      const here = rooms.get(room) ?? []
      rooms.set(room, here)
      const me = { identity, key, got: [] as { from: string; bytes: Uint8Array }[] }
      here.push(me)
      return {
        send: async (bytes) => {
          // A LiveKit data packet with end-to-end encryption on is sealed under the sender's key; a receiver opens it with its own or reads nothing.
          const wire = me.key && defect !== 'no-e2ee' ? seal(me.key, bytes) : Buffer.from(bytes)
          for (const p of here.filter((q) => q !== me)) {
            const plain = me.key && defect !== 'no-e2ee' ? (p.key ? open(p.key, wire) : null) : wire
            if (plain) p.got.push({ from: identity, bytes: new Uint8Array(plain) })
          }
        },
        received: () => me.got,
        others: () => here.filter((q) => q !== me).map((q) => q.identity),
        close: async () => void here.splice(here.indexOf(me), 1),
      }
    },
    validate: async (_url, tok) => (defect === 'never-expires' || (claimsOf(tok).exp ?? 0) + 60 >= clock / 1000 ? 200 : 401),
    outsiderToken: async (room, identity) => jwt({ sub: identity, video: { room, roomJoin: true } }),
    wait: async (ms) => void (clock += ms),
    done: async () => undefined,
  }

  return {
    ...chat,
    runUser: { index: 0, workspaceID: 'run', token: 'tok-run', expiresAt: '' },
    media,
    wire: {
      ...chat.wire,
      json: async (u, method, path, body, headers) => {
        const [bare, query = ''] = path.split('?')
        const b = (body ?? {}) as { device_id?: string; group_id?: string; welcome?: string }
        const mine = calling(method, bare, b, query)
        if (mine) return { status: mine[0], text: JSON.stringify(mine[1]) }
        const r = await chat.wire.json(u, method, path, body, headers)
        // Lens's chat_group_members, as the chat routes make it: the starter, then each device a Welcome went to.
        if (method === 'POST' && bare === '/v1/chat/groups') members.set(b.group_id!, new Set([b.device_id!]))
        if (bare.endsWith('/key-packages/claim')) claimed = (JSON.parse(r.text).devices ?? []).map((d: { device_id: string }) => d.device_id)
        const g = bare.match(/^\/v1\/chat\/groups\/(.+)\/messages$/)
        if (method === 'POST' && g && b.welcome) for (const d of claimed) members.get(g[1])?.add(d)
        return r
      },
    },
  }
}

const ctx = () => ({ evidence: [] as Evidence[] }) as unknown as ScenarioCtx

describe('B68.54 Talyvor Chat calls scenarios', () => {
  it('call-token passes when each member gets a 60-second token for one room, an outsider none, and it expires', async () => {
    const v = await callTokenRun(ctx(), fakeCalls(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['outsider-token', /403/],
    ['records', /grants roomRecord/],
    ['long-token', /3600 seconds/],
    ['never-expires', /stop working/],
  ] as const)('call-token FAILs on %s', async (defect, why) => {
    const v = await callTokenRun(ctx(), fakeCalls(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })

  it('call-encrypted passes when the members read each other with the exporter key, and FAILs when a keyless participant reads them', async () => {
    const ok = await callEncryptedRun(ctx(), fakeCalls(''))
    expect(ok, ok.detail).toMatchObject({ pass: true })
    const v = await callEncryptedRun(ctx(), fakeCalls('no-e2ee'))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/without the chat's key must read nothing/)
  })

  it.each([
    ['', /rang out unanswered/],
    ['answered', /answered true/],
    ['record-caller', /also holds caller/],
  ] as const)('call-missed on %s', async (defect, why) => {
    const v = await callMissedRun(ctx(), fakeCalls(defect))
    expect(v.pass).toBe(defect === '')
    expect(v.detail).toMatch(why)
  })

  it.each([callTokenRun, callEncryptedRun, callMissedRun])('SKIPs while calls are off (%#)', async (run) => {
    await expect(run(ctx(), fakeCalls('off'))).rejects.toBeInstanceOf(CannotTest)
  })
})
