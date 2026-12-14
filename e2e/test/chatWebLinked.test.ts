import { createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { ChatDeps } from '../src/chatPhase2.ts'
import { webLinkedRun } from '../src/chatPhase5.ts'
import { Op, type Mls } from '../src/mlsHeadless.ts'
import type { Evidence, ScenarioCtx } from '../src/scenarios.ts'
import { fakeLens as fakeChat } from './fakeChat.ts'

// B68.64 — web-linked against fakeChat.ts's Lens with B68.55's pairing and the revoke route on top, and devices whose chats
// keep who is in them at each epoch, so a device taken out opens nothing sent after. It passes there, and FAILs on each
// planted defect.

type Defect = '' | 'link-unsigned' | 'link-twice' | 'removed-still-reads'

const ctx = () => ({ evidence: [] as Evidence[] }) as unknown as ScenarioCtx
const B = (b: Uint8Array | string) => Buffer.from(b as Uint8Array)
const hex = (b: Uint8Array) => B(b).toString('hex')
const xor = (b: Uint8Array) => B(b).map((x) => x ^ 0x5a)
const linkMessage = (pairing: string, key: string) => B(`talyvor-chat-web-link-v1:${pairing}:${key}`)

/** Each chat's members at each epoch, shared by every device as the group's keys would be. */
type Chats = Map<string, Set<string>[]>

function fakeDevice(chats: Chats): Mls {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const key = Buffer.from((publicKey.export({ format: 'jwk' }) as { x: string }).x, 'base64url')
  let me = ''
  const pending = new Map<string, Set<string>>()
  const now = (g: string) => chats.get(g)!.at(-1)!
  return {
    close: () => undefined,
    call: async (op, args) => {
      const a = args.map(B)
      switch (op) {
        case Op.create: me = hex(a[0]); return []
        case Op.who: return [Buffer.from(me, 'hex'), key, B(`c${me}`)]
        case Op.keyPackages: return Array.from({ length: a[0].readUInt32BE(0) }, () => B(`kp:${me}`))
        case Op.lastResortKeyPackage: return [B(`kp:${me}`)]
        case Op.trust: return []
        case Op.signSession: return [randomBytes(64)]
        case Op.linkWeb: return [sign(null, linkMessage(a[0].toString(), a[1].toString('base64url')), privateKey)]
        case Op.createGroup: { const g = randomBytes(16); chats.set(hex(g), [new Set([me])]); return [g] }
        case Op.addMembers: pending.set(hex(a[0]), new Set([...now(hex(a[0])), ...a.slice(1).map((p) => p.toString().slice(3))])); return [B(`commit:${hex(a[0])}`), B(`welcome:${hex(a[0])}`)]
        case Op.removeMembers: pending.set(hex(a[0]), new Set([...now(hex(a[0]))].filter((m) => !a.slice(1).some((r) => hex(r) === m)))); return [B(`commit:${hex(a[0])}`)]
        case Op.mergePendingCommit: chats.get(hex(a[0]))!.push(pending.get(hex(a[0]))!); return [Buffer.from([0, 0, 0, 0, 0, 0, 0, chats.get(hex(a[0]))!.length - 1])]
        case Op.join: {
          const g = a[0].toString().slice('welcome:'.length)
          if (!now(g).has(me)) throw new Error('this Welcome is not for this device')
          return [Buffer.from(g, 'hex')]
        }
        case Op.encrypt: {
          const g = hex(a[0])
          if (!now(g).has(me)) throw new Error('not a member')
          return [B(JSON.stringify({ g, e: chats.get(g)!.length - 1, from: me, x: hex(xor(a[1])) }))]
        }
        case Op.receive: {
          if (a[0].toString().startsWith('commit:')) return [B('commit')]
          const m = JSON.parse(a[0].toString()) as { g: string; e: number; from: string; x: string }
          if (!chats.get(m.g)?.[m.e]?.has(me)) throw new Error('not for this epoch')
          if (m.from === me) return [B('own')]
          return [B('application'), Buffer.from(m.from, 'hex'), xor(Buffer.from(m.x, 'hex'))]
        }
      }
      throw new Error(`op ${op}`)
    },
  }
}

function fakeLens(defect: Defect): ChatDeps {
  const inner = fakeChat('')
  const chats: Chats = new Map()
  const pairings = new Map<string, { ws: string; key: string; credential: string; device?: string }>()
  const keys = new Map<string, string>()
  const revoked = new Set<string>()
  let n = 0
  return {
    ...inner,
    device: async () => fakeDevice(chats),
    wire: {
      ...inner.wire,
      json: async (u, method, path, body, headers) => {
        const b = (body ?? {}) as Record<string, string>
        const p = path.split('?')[0]
        const answer = (status: number, value: unknown) => ({ status, text: JSON.stringify(value) })
        let x: RegExpMatchArray | null
        if (method === 'POST' && p === '/v1/chat/web-pairings') {
          const id = `cwp_${++n}`
          pairings.set(id, { ws: u.workspaceID, key: b.signature_key, credential: b.credential })
          return answer(201, { pairing_id: id, signature_key: b.signature_key, status: 'waiting' })
        }
        if ((x = p.match(/^\/v1\/chat\/web-pairings\/([^/]+)(\/approve)?$/))) {
          const pr = pairings.get(x[1])
          if (!pr || pr.ws !== u.workspaceID) return answer(404, {})
          if (!x[2]) return answer(200, { pairing_id: x[1], signature_key: pr.key, status: pr.device ? 'linked' : 'waiting', device_id: pr.device })
          if (!b.device_id || (!b.signature && defect !== 'link-unsigned')) return answer(400, { error: 'body must be {"device_id", "signature"}' })
          if (pr.device && defect !== 'link-twice') return answer(410, { error: 'used' })
          const phone = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: keys.get(b.device_id) ?? '' }, format: 'jwk' })
          const signed = !!b.signature && verify(null, linkMessage(x[1], pr.key), phone, Buffer.from(b.signature ?? '', 'base64url'))
          if (!signed && defect !== 'link-unsigned') return answer(403, { error: 'not signed by one of your phones' })
          const r = await inner.wire.json(u, 'POST', '/v1/chat/devices', { signature_key: pr.key, credential: pr.credential })
          pr.device = (JSON.parse(r.text) as { device: { id: string } }).device.id
          return answer(201, { device: { id: pr.device, kind: 'web' }, version: 2 })
        }
        if ((x = p.match(/^\/v1\/chat\/devices\/([^/]+)\/revoke$/))) {
          revoked.add(x[1])
          return answer(200, { devices: [{ id: x[1], kind: 'web', revoked_at: new Date().toISOString() }] })
        }
        if (method === 'GET' && p.match(/^\/v1\/chat\/groups\/[^/]+\/messages$/) && revoked.has(new URLSearchParams(path.split('?')[1]).get('device_id') ?? '') && defect !== 'removed-still-reads') {
          return answer(403, { error: 'this device was removed' })
        }
        const r = await inner.wire.json(u, method, path, body, headers)
        if (method === 'POST' && p === '/v1/chat/devices') keys.set((JSON.parse(r.text) as { device: { id: string } }).device.id, b.signature_key)
        return r
      },
    },
  }
}

describe('B68.64 the web as a linked device', () => {
  it('web-linked passes on a Lens that links a computer once by the phone\'s signature and refuses it once removed', async () => {
    const v = await webLinkedRun(ctx(), fakeLens(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['link-unsigned', /must link nothing/],
    ['link-twice', /link the computer once/],
    ['removed-still-reads', /refuse a removed computer/],
  ] as const)('web-linked FAILs on %s', async (defect, why) => {
    const v = await webLinkedRun(ctx(), fakeLens(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })
})
