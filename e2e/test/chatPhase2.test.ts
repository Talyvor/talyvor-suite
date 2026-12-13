import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { type ChatDeps, inviteLinkRun, personChatRun, personSendRun } from '../src/chatPhase2.ts'
import type { SyntheticUser } from '../src/lens.ts'
import { Op, type Mls } from '../src/mlsHeadless.ts'
import type { Evidence, ScenarioCtx } from '../src/scenarios.ts'

// B68.36 — the three Phase 2 scenarios against a Lens kept in memory and devices that stand in for native/mls: each
// passes on a Lens that keeps ciphertext, delivers, posts the payment on both sides and lets a link join once, and
// FAILs on the defect planted in it.

type Defect = '' | 'plaintext' | 'message-lost' | 'photo-altered' | 'pay-unposted' | 'invite-twice'

const B = (s: string | Uint8Array | number[]) => Buffer.from(s as Uint8Array)
const xor = (b: Uint8Array) => B(b).map((x) => x ^ 0x5a)

/** A device as native/mls answers through ffi.rs: its ciphertext holds the sender and the words scrambled. */
function fakeDevice(defect: Defect): Mls {
  let me = B('')
  return {
    close: () => undefined,
    call: async (op, args) => {
      const a = args.map(B)
      switch (op) {
        case Op.create: me = a[0]; return []
        case Op.who: return [me, B(`k${me.toString('hex')}`), B(`c${me.toString('hex')}`)]
        case Op.keyPackages: return Array.from({ length: a[0].readUInt32BE(0) }, () => B(`kp:${me.toString('hex')}`))
        case Op.lastResortKeyPackage: return [B(`kp:${me.toString('hex')}`)]
        case Op.trust: return [Buffer.from(a[0].subarray(1).toString(), 'hex')]
        case Op.createGroup: return [randomBytes(16)]
        case Op.addMembers: return [B(`commit:${a[0].toString('hex')}`), B(`welcome:${a[0].toString('hex')}`)]
        case Op.mergePendingCommit: return [B([0, 0, 0, 0, 0, 0, 0, 1])]
        case Op.join: return [Buffer.from(a[0].toString().slice('welcome:'.length), 'hex')]
        case Op.encrypt: return [Buffer.concat([B('ct'), B([me.length]), me, defect === 'plaintext' ? a[1] : xor(a[1])])]
        case Op.receive: {
          if (a[0].subarray(0, 2).toString() !== 'ct') throw new Error('not for this epoch')
          const sender = a[0].subarray(3, 3 + a[0][2])
          if (sender.equals(me)) return [B('own')]
          return [B('application'), sender, defect === 'plaintext' ? a[0].subarray(3 + a[0][2]) : xor(a[0].subarray(3 + a[0][2]))]
        }
        case Op.signSession: return [randomBytes(64)]
        default: throw new Error(`op ${op}`)
      }
    },
  }
}

/** The fields of the scenarios' JSON bodies this Lens reads. */
interface Body {
  handle: string; name: string; person: string; signature_key: string; credential: string; key_packages: string[]
  group_id: string; message: string; welcome?: string; amount_minor: number; account_id: string; to: string
}

/** Lens's chat, money and invite routes, in memory, as the scenarios call them. */
function fakeLens(defect: Defect): ChatDeps {
  let n = 0
  const people = new Map<string, { id: string; handle: string; name: string; contacts: Set<string>; asked: Set<string> }>()
  const devices = new Map<string, { id: string; ws: string; key: string; cred: string; packages: string[]; welcomes: string[] }>()
  const groups = new Map<string, { message: string; kind: string }[]>()
  const media = new Map<string, Buffer>()
  const accounts = new Map<string, { ws: string; holds: number; lines: { entry_id: string; kind: string; amount_minor: number; balance_after_minor: number }[] }>()
  const invites = new Map<string, { from: string; used: boolean }>()
  let claimed: string[] = []
  const byID = (id: string) => [...people.values()].find((p) => p.id === id)
  const post = (account: string, entry: string, kind: string, amount: number) => {
    const a = accounts.get(account)!
    a.holds += amount
    a.lines.push({ entry_id: entry, kind, amount_minor: amount, balance_after_minor: a.holds })
  }

  const route = (ws: string, method: string, path: string, body: Body): [number, unknown] => {
    const me = people.get(ws)
    const m = (re: RegExp) => path.match(re)
    let x: RegExpMatchArray | null
    if (method === 'GET' && (x = m(/^\/v1\/public\/chat-invites\/(.+)$/))) {
      const inv = invites.get(x[1])
      return inv && !inv.used ? [200, { name: people.get(inv.from)!.name }] : [410, { error: 'gone' }]
    }
    if (!me && path !== '/v1/chat/me') return [403, { error: 'no' }]
    if (method === 'PUT' && path === '/v1/chat/me') {
      people.set(ws, { id: `cp_${ws}`, handle: body.handle, name: body.name, contacts: new Set(), asked: new Set() })
      return [200, { id: `cp_${ws}`, handle: body.handle, name: body.name }]
    }
    if (path === '/v1/workspaces/{ws}/agents/passkeys/challenge') return [200, { challenge: 'pk', rp_id: 'app.test' }]
    if (path === '/v1/workspaces/{ws}/agents/passkeys') return [201, {}]
    if (path === '/v1/chat/people/find') {
      const p = [...people.values()].find((q) => q.handle === body.handle)
      return p ? [200, { people: [{ id: p.id, name: p.name, handle: p.handle }] }] : [404, { error: 'nobody' }]
    }
    if (method === 'POST' && path === '/v1/chat/contacts') return byID(body.person)!.asked.add(me!.id), [201, { status: 'asked' }]
    if ((x = m(/^\/v1\/chat\/contacts\/(.+)\/accept$/))) {
      if (!me!.asked.has(x[1])) return [404, {}]
      me!.contacts.add(x[1])
      byID(x[1])!.contacts.add(me!.id)
      return [200, {}]
    }
    if (method === 'GET' && path === '/v1/chat/contacts') return [200, { contacts: [...me!.contacts].map((id) => ({ id })) }]
    if (path === '/v1/chat/devices/challenge') return [200, { challenge: 'dc', first: ![...devices.values()].some((d) => d.ws === ws) }]
    if (method === 'POST' && path === '/v1/chat/devices') {
      const id = `cd_${++n}`
      devices.set(id, { id, ws, key: body.signature_key, cred: body.credential, packages: [], welcomes: [] })
      return [201, { device: { id }, version: 1 }]
    }
    if (m(/^\/v1\/chat\/devices\/.+\/session\/challenge$/)) return [200, { challenge: 'sc' }]
    if (m(/^\/v1\/chat\/devices\/.+\/session$/)) return [201, { token: 'device-token' }]
    if ((x = m(/^\/v1\/chat\/devices\/(.+)\/key-packages$/))) return devices.get(x[1])!.packages.push(...body.key_packages), [201, { held: 6 }]
    if ((x = m(/^\/v1\/chat\/devices\/(.+)\/welcomes$/))) return [200, { welcomes: devices.get(x[1])!.welcomes.map((w, i) => ({ id: i + 1, welcome: w })) }]
    const theirs = (id: string) => [...devices.values()].filter((d) => `cp_${d.ws}` === id)
    if ((x = m(/^\/v1\/chat\/people\/(.+)\/key-packages\/claim$/))) {
      claimed = theirs(x[1]).map((d) => d.id)
      return [200, { devices: theirs(x[1]).map((d) => ({ device_id: d.id, credential: d.cred, signature_key: d.key, key_package: d.packages.shift() })) }]
    }
    if ((x = m(/^\/v1\/chat\/people\/(.+)\/devices$/))) return [200, { devices: theirs(x[1]).map((d) => ({ device_id: d.id, credential: d.cred, signature_key: d.key })) }]
    if (method === 'POST' && path === '/v1/chat/groups') return groups.set(body.group_id, []), [201, { epoch: 0 }]
    if ((x = m(/^\/v1\/chat\/groups\/(.+)\/messages$/))) {
      const g = groups.get(x[1])!
      if (method === 'GET') return [200, { messages: g.map((y, i) => ({ seq: i + 1, message: y.message })), more: false }]
      const kind = body.welcome ? 'handshake' : 'application'
      if (body.welcome) for (const id of claimed) devices.get(id)!.welcomes.push(body.welcome)
      if (!(defect === 'message-lost' && kind === 'application')) g.push({ message: body.message, kind })
      return [201, { seq: g.length, epoch: 1 }]
    }
    if (method === 'GET' && path === '/v1/workspaces/{ws}/terms') return [200, { terms: [] }]
    if (method === 'POST' && path === '/v1/money/accounts') {
      const id = `acct_${++n}`
      accounts.set(id, { ws, holds: 0, lines: [] })
      return [201, { id }]
    }
    if (method === 'GET' && path === '/v1/money/accounts') return [200, { accounts: [...accounts].filter(([, a]) => a.ws === ws).map(([id, a]) => ({ id, balance_minor: a.holds })) }]
    if ((x = m(/^\/v1\/money\/accounts\/(.+)\/test-money$/))) return post(x[1], `me_${++n}`, 'test_money', body.amount_minor), [201, {}]
    if ((x = m(/^\/v1\/money\/accounts\/(.+)\/statement$/))) return [200, { lines: accounts.get(x[1])!.lines }]
    if (path === '/v1/money/people/pay/challenge') return [200, { challenge: 'pay' }]
    if (path === '/v1/money/people/pay') {
      const entry = `me_${++n}`
      post(body.account_id, entry, 'person_payment', -body.amount_minor)
      const into = [...accounts].find(([, a]) => `cp_${a.ws}` === body.to)![0]
      if (defect !== 'pay-unposted') post(into, entry, 'person_payment', body.amount_minor)
      return [201, { id: entry }]
    }
    if (method === 'POST' && path === '/v1/chat/invites') {
      const token = randomBytes(24).toString('base64url')
      invites.set(token, { from: ws, used: false })
      return [201, { id: 'ci_1', link: `https://app.talyvor.com/invite/${token}` }]
    }
    if ((x = m(/^\/v1\/chat\/invites\/(.+)\/use$/))) {
      const inv = invites.get(x[1])
      if (!inv || (inv.used && defect !== 'invite-twice')) return [410, { error: 'economy: this link was used or has expired' }]
      inv.used = true
      const from = people.get(inv.from)!
      from.contacts.add(me!.id)
      me!.contacts.add(from.id)
      return [200, { person: { id: from.id, name: from.name } }]
    }
    return [404, { error: `no route ${method} ${path}` }]
  }

  let users = 0
  return {
    users: async (count) => Array.from({ length: count }, (): SyntheticUser => {
      const ws = `ws${++users}`
      return { index: users, workspaceID: ws, token: `tok-${ws}`, expiresAt: '' }
    }),
    device: async () => fakeDevice(defect),
    wire: {
      json: async (u, method, path, body) => {
        const [status, value] = route(u.token === '' ? '' : u.workspaceID, method, path.split('?')[0], (body ?? {}) as Body)
        return { status, text: JSON.stringify(value) }
      },
      bytes: async (_u, method, path, body) => {
        if (method === 'POST') {
          const id = `cm_${++n}`
          media.set(id, B(body!))
          return { status: 201, bytes: new Uint8Array(B(JSON.stringify({ id, token: `mt_${id}`, bytes: body!.length }))) }
        }
        const got = B(media.get(path.split('?')[0].split('/').pop()!)!)
        if (defect === 'photo-altered') got[got.length - 1] ^= 1
        return { status: 200, bytes: new Uint8Array(got) }
      },
    },
  }
}

const ctx = () => ({ evidence: [] as Evidence[] }) as unknown as ScenarioCtx

describe('B68.36 Talyvor Chat Phase 2 scenarios', () => {
  it('person-chat passes when Lens delivers ciphertext and the photo opens', async () => {
    const v = await personChatRun(ctx(), fakeLens(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['plaintext', /ciphertext only/],
    ['message-lost', /must open/],
    ['photo-altered', /byte for byte/],
  ] as const)('person-chat FAILs on %s', async (defect, why) => {
    const v = await personChatRun(ctx(), fakeLens(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })

  it('person-send passes when the payment is one line on each side, and FAILs when the payee has none', async () => {
    const ok = await personSendRun(ctx(), fakeLens(''))
    expect(ok, ok.detail).toMatchObject({ pass: true })
    const v = await personSendRun(ctx(), fakeLens('pay-unposted'))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/\+150/)
  })

  it('invite-link passes when a link joins once, and FAILs when it joins twice', async () => {
    const ok = await inviteLinkRun(ctx(), fakeLens(''))
    expect(ok, ok.detail).toMatchObject({ pass: true })
    const v = await inviteLinkRun(ctx(), fakeLens('invite-twice'))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/joins once/)
  })
})
