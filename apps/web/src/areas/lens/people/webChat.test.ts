import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { webcrypto } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { loadMlsFrom, Mls, Op } from './mls'
import { eraseVault, vaultKey } from './keyVault'
import { b64, callKey, chatEpoch, checkLink, isLinked, keysFingerprint, myCode, openPersonChat, send, startLink, syncChats, unb64 } from './webChat'

// B68.56 — this browser as a linked chat device, end to end against a Lens that stores and forwards what it is given
// (the delivery service's shape, B68.21 and B68.22): the phone links it, it chats with a person whose phone runs the same
// crate, its keys never travel or reach a log, and once removed it reads nothing new.

const wasm = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'mls', 'talyvor_mls_web_bg.wasm'))
const utf8 = (s: string) => new TextEncoder().encode(s)
const text = (b: Uint8Array) => new TextDecoder().decode(b)
const u32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])

type Device = { id: string; user: string; kind: 'app' | 'web'; signature_key: string; credential: string; revoked_at: string | null; packages: string[] }

/** Lens's 403 for a device call without that device's live session (economy.ErrChatDeviceUnproven, B50.73). */
const UNPROVEN = { error: "economy: this device's session is missing or has ended: open one with the device's key (POST /v1/chat/devices/{id}/session) and send its token in Chat-Device-Token" }

/** A Lens holding public keys and ciphertext, answering the BFF paths the browser calls. Like Lens since B50.73, a call
 *  naming a device needs that device's session, opened only by a real Ed25519 signature by the device's own key. */
function fakeLens() {
  const devices: Device[] = []
  const groups = new Map<string, { seq: number; message: string; sent_at: string }[]>()
  const welcomes: { id: number; device: string; welcome: string; sent_at: string }[] = []
  const pairings = new Map<string, { signature_key: string; credential: string; device_id?: string }>()
  const seen: { method: string; url: string; body: string; token: string | null }[] = []
  const challenges = new Map<string, string>()
  const sessions = new Map<string, string>()
  const opened: string[] = []
  const refused: string[] = []
  const at = () => new Date().toISOString()
  const peer = (d: Device, claim: boolean) => ({ device_id: d.id, ciphersuite: 1, signature_key: d.signature_key, credential: d.credential, ...(claim ? { key_package: d.packages.shift() } : {}) })
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

  async function answer(method: string, url: URL, body: string, token: string | null): Promise<Response> {
    const p = url.pathname
    const b = body ? (JSON.parse(body) as Record<string, unknown>) : {}
    let m: RegExpMatchArray | null
    if ((m = p.match(/^\/api\/chat\/devices\/([^/]+)\/session\/challenge$/))) {
      const challenge = `ch_${challenges.size + 1}`
      challenges.set(challenge, m[1])
      return json({ challenge, expires_at: at() }, 201)
    }
    if ((m = p.match(/^\/api\/chat\/devices\/([^/]+)\/session$/))) {
      const id = m[1]
      const challenge = b.challenge as string
      const device = devices.find((d) => d.id === id && !d.revoked_at)
      if (!device || challenges.get(challenge) !== id) return json({ error: 'no such challenge' }, 403)
      challenges.delete(challenge)
      const key = await webcrypto.subtle.importKey('raw', unb64(device.signature_key), 'Ed25519', false, ['verify'])
      if (!(await webcrypto.subtle.verify('Ed25519', key, unb64(b.signature as string), utf8(`talyvor-chat-device-session-v1:${challenge}:${id}`))))
        return json({ error: 'not signed by that device' }, 403)
      const t = `cdt_${opened.push(id)}`
      sessions.set(t, id)
      return json({ token: t, expires_at: new Date(Date.now() + 15 * 60_000).toISOString() }, 201)
    }
    // The device a call names, as Lens reads it from the path, the query or the body.
    const named = p.match(/^\/api\/chat\/devices\/([^/]+)\/welcomes$/)?.[1] ?? url.searchParams.get('device_id') ?? (p.startsWith('/api/chat/groups') ? (b.device_id as string) : null)
    if (named && sessions.get(token ?? '') !== named) {
      refused.push(`${method} ${p}`)
      return json(UNPROVEN, 403)
    }
    if (p === '/api/chat/me') return json({ id: 'cp_me', name: 'Maya Lind', handle: 'maya', identity_checked: true })
    if (p === '/api/chat/devices' && method === 'GET')
      return json({ version: 1, devices: devices.filter((d) => d.user === 'cp_me').map((d) => ({ ...d, key_packages_held: d.packages.length, has_last_resort: d.packages.length > 0 })) })
    if ((m = p.match(/^\/api\/chat\/devices\/([^/]+)\/key-packages$/))) {
      devices.find((d) => d.id === m![1])!.packages.push(...(b.key_packages as string[]))
      return json({ held: 1 })
    }
    if ((m = p.match(/^\/api\/chat\/people\/([^/]+)\/(devices|key-packages\/claim)$/)))
      return json({ user_id: m[1], version: 1, devices: devices.filter((d) => d.user === m![1] && !d.revoked_at).map((d) => peer(d, m![2] !== 'devices')) })
    if (p === '/api/chat/groups') {
      groups.set(b.group_id as string, [])
      return json({ epoch: 0 }, 201)
    }
    if ((m = p.match(/^\/api\/chat\/groups\/([^/]+)\/messages$/))) {
      const g = groups.get(decodeURIComponent(m[1]))!
      if (method === 'POST') {
        const sender = devices.find((d) => d.id === b.device_id)
        if (!sender || sender.revoked_at) return json({ error: 'not a live device' }, 404)
        g.push({ seq: g.length + 1, message: b.message as string, sent_at: at() })
        if (typeof b.welcome === 'string') for (const d of devices) if (d.id !== sender.id) welcomes.push({ id: welcomes.length + 1, device: d.id, welcome: b.welcome, sent_at: at() })
        return json({ seq: g.length, epoch: 1 }, 201)
      }
      const after = Number(url.searchParams.get('after'))
      return json({ epoch: 1, messages: g.filter((x) => x.seq > after).map((x) => ({ ...x, epoch: 1, kind: 'application' })), more: false })
    }
    if ((m = p.match(/^\/api\/chat\/devices\/([^/]+)\/welcomes$/))) {
      const after = Number(url.searchParams.get('after'))
      return json({ welcomes: welcomes.filter((w) => w.device === m![1] && w.id > after) })
    }
    if (p === '/api/chat/web-pairings') {
      const id = `wp_${pairings.size + 1}`
      pairings.set(id, { signature_key: b.signature_key as string, credential: b.credential as string })
      return json({ pairing_id: id, signature_key: b.signature_key, device: 'Mac, Safari', where: '', asked_at: at(), expires_at: at(), status: 'waiting' }, 201)
    }
    if ((m = p.match(/^\/api\/chat\/web-pairings\/([^/]+)$/))) {
      const pr = pairings.get(m[1])!
      return json({ pairing_id: m[1], signature_key: pr.signature_key, status: pr.device_id ? 'linked' : 'waiting', ...(pr.device_id ? { device_id: pr.device_id } : {}) })
    }
    return json({ error: `no route ${method} ${p}` }, 404)
  }

  return {
    devices,
    seen,
    fetch: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'https://app.talyvor.test')
      const body = typeof init?.body === 'string' ? init.body : ''
      const token = new Headers(init?.headers).get('Chat-Device-Token')
      seen.push({ method: init?.method ?? 'GET', url: url.toString(), body, token })
      return answer(init?.method ?? 'GET', url, body, token)
    }),
    opened,
    refused,
    /** Every session Lens holds ends, as at the end of its 15 minutes. */
    endSessions: () => sessions.clear(),
    /** A phone's message (with its Welcome) delivered as Lens delivers it; the phone opens its own session. */
    deliver(device: string, group: string, message: string, welcome?: string) {
      const g = groups.get(group)!
      g.push({ seq: g.length + 1, message, sent_at: at() })
      if (welcome) for (const d of devices) if (d.id !== device) welcomes.push({ id: welcomes.length + 1, device: d.id, welcome, sent_at: at() })
    },
    /** The phone approving the scanned pairing: Lens adds the browser as one of the person's devices. */
    approve(pairing: string) {
      const pr = pairings.get(pairing)!
      pr.device_id = 'dev_web'
      devices.push({ id: 'dev_web', user: 'cp_me', kind: 'web', signature_key: pr.signature_key, credential: pr.credential, revoked_at: null, packages: [] })
    },
    groups,
    welcomesFor: (device: string) => welcomes.filter((w) => w.device === device),
  }
}

/** A phone running the same crate, talking to Lens directly. */
function phone(lens: ReturnType<typeof fakeLens>, id: string, user: string) {
  const mls = new Mls()
  mls.call(Op.create, [webcrypto.getRandomValues(new Uint8Array(16))])
  const [identity, key, credential] = mls.call(Op.who)
  lens.devices.push({ id, user, kind: 'app', signature_key: b64(key), credential: b64(credential), revoked_at: null, packages: mls.call(Op.keyPackages, [u32(3)]).map(b64) })
  return {
    mls,
    identity,
    trust: (d: { credential: string; signature_key: string }) => mls.call(Op.trust, [unb64(d.credential), unb64(d.signature_key)]),
    join: () => lens.welcomesFor(id).map((w) => b64(mls.call(Op.join, [unb64(w.welcome)])[0])),
    read: (group: string) => (lens.groups.get(group) ?? []).flatMap((m) => {
      try {
        const out = mls.call(Op.receive, [unb64(m.message)])
        return text(out[0]) === 'application' ? [JSON.parse(text(out[2])) as { t: string; words?: string }] : []
      } catch {
        return []
      }
    }),
    say: (group: string, words: string) => {
      const [m] = mls.call(Op.encrypt, [unb64(group), utf8(JSON.stringify({ v: 1, at: new Date().toISOString(), t: 'text', words }))])
      const g = lens.groups.get(group)!
      g.push({ seq: g.length + 1, message: b64(m), sent_at: new Date().toISOString() })
    },
  }
}

const dana = { id: 'cp_dana', name: 'Dana Reyes', handle: 'dana', identity_checked: true }

let lens: ReturnType<typeof fakeLens>
let logged: unknown[][]

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto)
  loadMlsFrom(wasm)
})

beforeEach(async () => {
  await eraseVault()
  lens = fakeLens()
  vi.stubGlobal('fetch', lens.fetch)
  logged = []
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args))
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function linkThisBrowser() {
  const pairing = await startLink()
  expect(await checkLink(pairing.pairing_id)).toBe('waiting')
  lens.approve(pairing.pairing_id)
  expect(await checkLink(pairing.pairing_id)).toBe('linked')
  return pairing
}

describe('this browser as a linked chat device', () => {
  it('B68.63: makes the person’s code as the phone does, signed by this browser’s key so the phone’s check passes', async () => {
    const mine = phone(lens, 'dev_phone', 'cp_me')
    await linkThisBrowser()
    const { me, text: code } = await myCode()
    expect(me.handle).toBe('maya')
    const [prefix, handle, fingerprint, signature, ...rest] = code.split(':')
    expect([prefix, handle, rest]).toEqual(['talyvor-chat-code-v1', 'maya', []])
    // The phone's scanner: the fingerprint of the keys Lens lists for the person, then a signature by one of them.
    expect(fingerprint).toBe(await keysFingerprint(lens.devices.filter((d) => d.user === 'cp_me').map((d) => d.signature_key)))
    const web = lens.devices.find((d) => d.id === 'dev_web')!
    const verify = (key: string, h: string) => mine.mls.call(Op.verifyCode, [unb64(key), utf8(h), unb64(fingerprint), unb64(signature)])[0][0]
    expect(verify(web.signature_key, 'maya')).toBe(1)
    expect(verify(web.signature_key, 'dana')).toBe(0)
  })

  it('chats with a person whose phone runs the same crate: each reads what the other wrote', async () => {
    const theirs = phone(lens, 'dev_dana', 'cp_dana')
    await linkThisBrowser()
    expect(await isLinked()).toBe(true)
    expect(lens.devices.find((d) => d.id === 'dev_web')!.packages.length).toBeGreaterThan(0)
    // Dana's phone trusts my devices as Lens lists them, as the phone does.
    for (const d of lens.devices.filter((d) => d.user === 'cp_me')) theirs.trust(d)

    const opened = await openPersonChat(dana.id, [dana])
    expect(opened.kind).toBe('person')
    await send(opened.group, { t: 'text', words: 'Dinner came to $240.00' })
    expect(theirs.join()).toEqual([opened.group])
    expect(theirs.read(opened.group)).toEqual([expect.objectContaining({ t: 'text', words: 'Dinner came to $240.00' })])

    theirs.say(opened.group, 'Sending my half now')
    const [chat] = await syncChats([dana])
    expect(chat.lines.map((l) => [l.from, l.who, l.said])).toEqual([
      ['me', undefined, { t: 'text', words: 'Dinner came to $240.00' }],
      ['them', 'cp_dana', { t: 'text', words: 'Sending my half now' }],
    ])
    expect(chat.unread).toBe(1)
  })

  it('never sends its private keys or its state to Lens, never logs, and keeps them sealed under a key it cannot export', async () => {
    phone(lens, 'dev_dana', 'cp_dana')
    await linkThisBrowser()
    const opened = await openPersonChat(dana.id, [dana])
    await send(opened.group, { t: 'text', words: 'the words' })

    // The state holds the device's private keys: read it as the vault keeps it and look for it, and its sealed form, in
    // every request.
    const raw = await new Promise<{ iv: Uint8Array; data: ArrayBuffer }>((resolve) => {
      const req = indexedDB.open('talyvor-chat', 1)
      req.onsuccess = () => {
        const get = req.result.transaction('vault').objectStore('vault').get('state')
        get.onsuccess = () => {
          resolve(get.result as { iv: Uint8Array; data: ArrayBuffer })
          req.result.close()
        }
      }
    })
    const key = await vaultKey()
    expect(key.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow()
    const state = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.iv as Uint8Array<ArrayBuffer>, additionalData: utf8('talyvor-chat-vault-v1:state') }, key, raw.data))
    const sealed = new Uint8Array(raw.data)
    expect(text(sealed)).not.toContain(text(state.slice(0, 64)))

    const everything = lens.seen.map((s) => s.url + s.body).join('\n')
    // Any 32 bytes of the state that are not public (the signature key and credential Lens holds) never travel.
    const publicParts = lens.devices.filter((d) => d.id === 'dev_web').flatMap((d) => [unb64(d.signature_key), unb64(d.credential)])
    const isPublic = (w: Uint8Array) => publicParts.some((p) => b64(p).includes(b64(w)))
    for (let i = 0; i + 32 <= state.length; i += 16) {
      const window = state.slice(i, i + 32)
      if (!isPublic(window)) expect(everything).not.toContain(b64(window))
    }
    expect(everything).not.toContain(b64(sealed.slice(0, 32)))
    expect(everything).not.toContain('the words')
    expect(logged).toEqual([])
  })

  it('joins a group another person’s phone made, and names each line by who wrote it', async () => {
    const theirs = phone(lens, 'dev_dana', 'cp_dana')
    const lucas = phone(lens, 'dev_luca', 'cp_luca')
    const luca = { id: 'cp_luca', name: 'Luca Moretti', handle: 'luca', identity_checked: true }
    await linkThisBrowser()
    // Luca's phone makes a group of Dana's phone and this browser, as Lens lists their devices.
    for (const d of lens.devices) lucas.trust(d)
    for (const d of lens.devices) theirs.trust(d)
    const [g] = lucas.mls.call(Op.createGroup)
    const group = b64(g)
    lens.groups.set(group, [])
    const packages = ['dev_dana', 'dev_web'].map((id) => unb64(lens.devices.find((d) => d.id === id)!.packages.shift()!))
    const [commit, welcome] = lucas.mls.call(Op.addMembers, [g, ...packages])
    lucas.mls.call(Op.mergePendingCommit, [g])
    lens.deliver('dev_luca', group, b64(commit), b64(welcome))
    theirs.join()
    lucas.say(group, 'Found a flat in Alfama')

    const chats = await syncChats([dana, luca])
    const trip = chats.find((c) => c.group === group)!
    expect(trip.kind).toBe('group')
    expect(trip.people.sort()).toEqual(['cp_dana', 'cp_luca'])
    expect(trip.lines.map((l) => [l.from, l.who, l.said])).toEqual([['them', 'cp_luca', { t: 'text', words: 'Found a flat in Alfama' }]])
    await send(group, { t: 'text', words: 'Book it' })
    expect(theirs.read(group).map((m) => m.words)).toEqual(['Found a flat in Alfama', 'Book it'])
  })

  it('sends its device session on every call naming it, opened with its own key, and opens a new one once when Lens ends it', async () => {
    // A person no earlier test met: this module reads a person's devices at most once a minute.
    const noor = { id: 'cp_noor', name: 'Noor Haddad', handle: 'noor', identity_checked: true }
    const theirs = phone(lens, 'dev_noor', 'cp_noor')
    await linkThisBrowser()
    for (const d of lens.devices.filter((d) => d.user === 'cp_me')) theirs.trust(d)
    const opened = await openPersonChat(noor.id, [noor])
    await send(opened.group, { t: 'text', words: 'Dinner came to $240.00' })
    expect(lens.refused).toEqual([])
    expect(lens.opened).toEqual(['dev_web'])
    const deviceCalls = lens.seen.filter((s) => /device_id|\/welcomes|\/api\/chat\/groups/.test(s.url + s.body))
    expect(deviceCalls.length).toBeGreaterThan(0)
    expect(deviceCalls.every((s) => s.token === 'cdt_1')).toBe(true)

    // Lens ends the session: the next call is refused once, a new session opens, and the call goes through.
    lens.endSessions()
    theirs.join()
    theirs.say(opened.group, 'Sending my half now')
    const [chat] = await syncChats([noor])
    expect(lens.refused).toHaveLength(1)
    expect(lens.opened).toEqual(['dev_web', 'dev_web'])
    expect(chat.lines.map((l) => l.said)).toContainEqual({ t: 'text', words: 'Sending my half now' })
  })

  it('once the phone removes it, it reads nothing new and forgets its keys', async () => {
    const theirs = phone(lens, 'dev_dana', 'cp_dana')
    await linkThisBrowser()
    for (const d of lens.devices.filter((d) => d.user === 'cp_me')) theirs.trust(d)
    const opened = await openPersonChat(dana.id, [dana])
    theirs.join()

    // The phone removes this browser: a Commit taking it out of the chat, then Lens revokes it.
    const web = lens.devices.find((d) => d.id === 'dev_web')!
    const webIdentity = theirs.trust(web)[0]
    const [removal] = theirs.mls.call(Op.removeMembers, [unb64(opened.group), webIdentity])
    theirs.mls.call(Op.mergePendingCommit, [unb64(opened.group)])
    const g = lens.groups.get(opened.group)!
    g.push({ seq: g.length + 1, message: b64(removal), sent_at: new Date().toISOString() })
    theirs.say(opened.group, 'after the browser left')

    const [chat] = await syncChats([dana])
    expect(chat.left).toBe(true)
    expect(chat.lines.some((l) => l.said.t === 'text' && l.said.words === 'after the browser left')).toBe(false)

    web.revoked_at = new Date().toISOString()
    expect(await isLinked()).toBe(false)
    await expect(syncChats([dana])).rejects.toThrow('not linked')
  })

  // B68.57 — a call's key in this browser is the phone's for the same call (talyvor-mobile src/call-keys.ts, B68.50: the
  // exporter under "talyvor call", the call id, 32 bytes); a device outside the chat derives none, and it never travels.
  it('derives the same call key as the phone for the same call, another for another call, and none outside the chat', async () => {
    const theirs = phone(lens, 'dev_dana', 'cp_dana')
    await linkThisBrowser()
    for (const d of lens.devices.filter((d) => d.user === 'cp_me')) theirs.trust(d)
    const opened = await openPersonChat(dana.id, [dana])
    expect(theirs.join()).toEqual([opened.group])

    const phoneKey = theirs.mls.call(Op.exportSecret, [unb64(opened.group), utf8('talyvor call'), utf8('call_1'), u32(32)])[0]
    const key = await callKey(opened.group, 'call_1')
    expect(key).toHaveLength(32)
    expect(b64(key)).toBe(b64(phoneKey))
    expect(b64(await callKey(opened.group, 'call_2'))).not.toBe(b64(phoneKey))
    expect(await chatEpoch(opened.group)).toBe(1)

    // A phone that isn't in the chat can't derive it.
    const outsider = phone(lens, 'dev_luca', 'cp_luca')
    expect(() => outsider.mls.call(Op.exportSecret, [unb64(opened.group), utf8('talyvor call'), utf8('call_1'), u32(32)])).toThrow()
    // The key reaches no request and no log.
    expect(lens.seen.some((r) => r.body.includes(b64(key)) || r.url.includes(b64(key)))).toBe(false)
    expect(JSON.stringify(logged)).not.toContain(b64(key))
  })
})
