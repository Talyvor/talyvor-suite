// B68.36 — Talyvor Chat Phase 2 (B68.21 to B68.35), three scenarios, each once a run on testers of their own it makes.
//
// The testers chat as the phone does, with a headless encrypted-chat device built from the phone's own native/mls
// (mlsHeadless.ts): each registers its device with Lens (B68.21) approved by the workspace's passkey, opens the
// device's session, gives Lens its key packages, and every message goes through Lens's delivery service (B68.22) as an
// MLS message the device encrypted, in the phone's envelope (talyvor-mobile src/person-chat.ts).
//
// person-chat: two testers take handles, one finds the other by handle and asks, the other accepts (B68.23); one
//   starts the chat, the other joins it from its Welcome, they write both ways, and one sends a photo sealed under its
//   own key through the media store (B68.24) that the other opens byte for byte. Every body either side sent Lens or
//   Lens answered holds neither the words nor the photo: Lens keeps ciphertext only.
// person-send: in that chat, one pays the other with today's pay-a-person, signed with the passkey and named by the
//   chat contact's id (B61.32, B68.78), and tells the chat only the payment's money entry (B68.31). The other's device
//   opens the message, and the card each side draws comes from Lens's record: the entry's one person_payment line on
//   each one's own statement, −1.50 and +1.50 GBP, and the two accounts holding what those lines say.
// invite-link: a tester's link (B68.35) shows their name signed out, makes a second tester their contact once, and is
//   then gone: a third tester and the second again get 410, and the link no longer opens signed out.
//
// Nothing here asks a model; the money is £5.00 of Sandbox money and £1.50 paid between two testers.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { fail } from './bank.ts'
import type { SyntheticUser } from './lens.ts'
import type { Plan } from './pricing.ts'
import { headlessDevice, Op, type Mls } from './mlsHeadless.ts'
import { softPasskey } from './payees.ts'
import type { Scenario, ScenarioCtx, Verdict } from './scenarios.ts'

const ITEMS = ['B68.21', 'B68.22', 'B68.23', 'B68.24', 'B68.31', 'B68.35', 'B68.36'] as const
/** RFC 9420 suite 1, native/mls's only one. */
const CIPHERSUITE = 1
const FUND_MINOR = 500
const PAY_MINOR = 150
export const DEVICE_TOKEN = 'Chat-Device-Token'

/** What the scenarios say to Lens: JSON, and bytes for the media store. A tester with token '' is signed out. */
export interface ChatWire {
  json(user: SyntheticUser, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<{ status: number; text: string }>
  bytes(user: SyntheticUser, method: string, path: string, body: Uint8Array | undefined, headers: Record<string, string>): Promise<{ status: number; bytes: Uint8Array }>
}

/** Where the testers, their devices and Lens come from: the run's in the nightly, a fake one in the tests. */
export interface ChatDeps {
  wire: ChatWire
  /**
   * B68.47 — on `plan` when one is named: a group's pot is a private Room, which Studio does not allow. B68.81 — each
   * a person too when `person` is set, so pay-a-person finds them by their chat id.
   */
  users(count: number, plan?: Plan, person?: boolean): Promise<SyntheticUser[]>
  device(): Promise<Mls>
}

export function runDeps(ctx: ScenarioCtx): ChatDeps {
  const lens = ctx.env.lens
  return {
    wire: {
      json: (u, method, path, body, headers) => lens.as(u.token, method, path.replace('{ws}', u.workspaceID), body, headers),
      bytes: (u, method, path, body, headers) => lens.asBytes(u.token, method, path, body, headers),
    },
    users: (n, plan, person) => lens.createUsers(n, plan, { person }),
    device: () => headlessDevice(),
  }
}

/** A step that did not go as it must: the scenario's FAIL, in words. */
export class Wrong extends Error {}

export const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url')
export const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'))
export const utf8 = (s: string) => new Uint8Array(Buffer.from(s, 'utf8'))
export const u32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])
const day = (t: number) => new Date(t).toISOString().slice(0, 10)

/** What the evidence may show of a call: never a session or media token, a link's token, a recovery code, a signature or an address. */
export function redact(text: string): string {
  return text
    .replace(/"(token|link|recovery_code|signature|challenge|key|where)"\s*:\s*"(?:[^"\\]|\\.)*("|$)/g, '"$1":"…"')
    .replace(/(invites\/)[A-Za-z0-9_-]{16,}/g, '$1…')
}

/**
 * Every body sent to Lens and answered by it, kept for the ciphertext check: a secret is found in one as it is, or
 * inside any base64url or hex string in it, decoded.
 */
export class Traffic {
  readonly bodies: Buffer[] = []
  private readonly ctx: ScenarioCtx
  private readonly wire: ChatWire
  constructor(ctx: ScenarioCtx, wire: ChatWire) {
    this.ctx = ctx
    this.wire = wire
  }

  async ask<T>(who: Tester | SyntheticUser, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<{ status: number; value: T | undefined; text: string }> {
    const user = who instanceof Tester ? who.user : who
    if (body !== undefined) this.bodies.push(Buffer.from(JSON.stringify(body)))
    const r = await this.wire.json(user, method, path, body, headers)
    this.bodies.push(Buffer.from(r.text))
    this.ctx.evidence.push({ note: redact(`${method} ${path.split('?')[0]}`), answer: `${r.status} ${redact(r.text).slice(0, 300)}` })
    let value: T | undefined
    try {
      value = JSON.parse(r.text) as T
    } catch {
      value = undefined
    }
    return { status: r.status, value, text: r.text }
  }

  async bytes(who: Tester, method: string, path: string, body: Uint8Array | undefined, headers: Record<string, string>) {
    if (body !== undefined) this.bodies.push(Buffer.from(body))
    const r = await this.wire.bytes(who.user, method, path, body, headers)
    this.bodies.push(Buffer.from(r.bytes))
    this.ctx.evidence.push({ note: `${method} ${path.split('?')[0]}`, answer: `${r.status}, ${r.bytes.length} bytes` })
    return r
  }

  /** The secrets some body holds, named. */
  leaked(secrets: Record<string, Uint8Array>): string[] {
    const found = new Set<string>()
    for (const body of this.bodies) {
      const decoded = [body, ...[...body.toString('latin1').matchAll(/[A-Za-z0-9_-]{16,}/g)].flatMap(([s]) =>
        [Buffer.from(s, 'base64url'), ...(/^(?:[0-9a-f]{2})+$/i.test(s) ? [Buffer.from(s, 'hex')] : [])])]
      for (const [name, secret] of Object.entries(secrets)) if (decoded.some((d) => d.includes(Buffer.from(secret)))) found.add(name)
    }
    return [...found]
  }
}

/** One tester as Talyvor Chat knows them, and their one headless device once it is on. */
export class Tester {
  id = ''
  deviceID = ''
  identity: Uint8Array = new Uint8Array()
  /** The device's session token (B50.73), sent with every call that names the device. */
  token = ''
  private mls: Mls | undefined
  private passkey: ReturnType<typeof softPasskey> | undefined
  readonly user: SyntheticUser
  readonly handle: string
  readonly name: string
  private readonly t: Traffic
  constructor(user: SyntheticUser, handle: string, name: string, t: Traffic) {
    this.user = user
    this.handle = handle
    this.name = name
    this.t = t
  }

  ask<T>(method: string, path: string, body?: unknown) {
    return this.t.ask<T>(this, method, path, body, this.token ? { [DEVICE_TOKEN]: this.token } : {})
  }

  async must<T>(method: string, path: string, body: unknown, ok: number[], what: string): Promise<T> {
    const r = await this.ask<T>(method, path, body)
    if (!ok.includes(r.status) || r.value === undefined) throw new Wrong(`${what}: Lens answered ${r.status} ${redact(r.text).slice(0, 300)}`)
    return r.value
  }

  device(): Mls {
    if (!this.mls) throw new Wrong(`${this.name} has no chat device`)
    return this.mls
  }

  /** Adds a software passkey to the tester's workspace: a person's first chat device and a payment are signed with it. */
  async addPasskey() {
    const reg = await this.must<{ challenge: string; rp_id: string }>('POST', '/v1/workspaces/{ws}/agents/passkeys/challenge', {}, [200, 201], `${this.name} asks to add a passkey`)
    this.passkey = softPasskey(reg.rp_id)
    await this.must('POST', '/v1/workspaces/{ws}/agents/passkeys', this.passkey.register(reg.challenge, 'Nightly software passkey'), [201], `${this.name} adds a passkey`)
  }

  signPasskey(challenge: string) {
    if (!this.passkey) throw new Wrong(`${this.name} has no passkey`)
    return this.passkey.assert(challenge)
  }

  /** Registers a headless device approved with the workspace's passkey, opens its session and gives Lens key packages. */
  async turnOnChats(newDevice: () => Promise<Mls>) {
    // The passkey comes first: a person's first device is approved by one of the workspace's keys.
    await this.addPasskey()
    const mls = await newDevice()
    await mls.call(Op.create, [randomBytes(16)])
    const [, signatureKey, credential] = await mls.call(Op.who, [])
    const c = await this.must<{ challenge: string; first: boolean }>('POST', '/v1/chat/devices/challenge', { signature_key: b64(signatureKey) }, [200], `${this.name}'s device asks to be added`)
    if (!c.first) throw new Wrong(`${this.name} is new, so this device must be their first; Lens says it is not`)
    const added = await this.must<{ device: { id: string } }>('POST', '/v1/chat/devices', {
      name: 'Nightly headless device', ciphersuite: CIPHERSUITE, signature_key: b64(signatureKey), credential: b64(credential),
      challenge: c.challenge, assertion: this.signPasskey(c.challenge),
    }, [201], `${this.name} adds the device with the passkey`)
    await this.useDevice(mls, added.device.id)
  }

  /** B68.64 — `mls` is this tester's device, which Lens already lists as `deviceID`: opens its session and gives Lens key packages. */
  async useDevice(mls: Mls, deviceID: string) {
    this.mls = mls
    this.deviceID = deviceID
    this.identity = (await mls.call(Op.who, []))[0]
    const sc = await this.must<{ challenge: string }>('POST', `/v1/chat/devices/${this.deviceID}/session/challenge`, {}, [200, 201], `${this.name}'s device asks to open a session`)
    const [signature] = await mls.call(Op.signSession, [utf8(sc.challenge), utf8(this.deviceID)])
    const s = await this.must<{ token: string }>('POST', `/v1/chat/devices/${this.deviceID}/session`, { challenge: sc.challenge, signature: b64(signature) }, [200, 201], `${this.name}'s device opens its session`)
    this.token = s.token
    const packages = [...(await mls.call(Op.keyPackages, [u32(5)])), ...(await mls.call(Op.lastResortKeyPackage, []))]
    await this.must('POST', `/v1/chat/devices/${this.deviceID}/key-packages`, { key_packages: packages.map(b64) }, [200, 201], `${this.name}'s device gives Lens its key packages`)
  }

  /** Encrypts the phone's envelope for `said` on this device and gives Lens the ciphertext. Answers its seq. */
  async say(group: Uint8Array, said: Record<string, unknown>, media?: string[]): Promise<number> {
    const [message] = await this.device().call(Op.encrypt, [group, utf8(JSON.stringify({ v: 1, at: new Date().toISOString(), ...said }))])
    const r = await this.must<{ seq: number }>('POST', `/v1/chat/groups/${b64(group)}/messages`,
      { device_id: this.deviceID, message: b64(message), ...(media ? { media } : {}) }, [201], `${this.name} sends a message`)
    return r.seq
  }

  /** The chat's messages this device can open, as their senders' identities and envelopes. */
  async read(group: Uint8Array): Promise<{ sender: string; said: Record<string, unknown> }[]> {
    const page = await this.must<{ messages: { seq: number; message: string }[] | null }>('GET',
      `/v1/chat/groups/${b64(group)}/messages?device_id=${encodeURIComponent(this.deviceID)}&after=0&limit=100`, undefined, [200], `${this.name} reads the chat`)
    const out: { sender: string; said: Record<string, unknown> }[] = []
    for (const m of page.messages ?? []) {
      // The Commit that added this device is from before it joined, and its own messages are its own: neither opens.
      const got = await this.device().call(Op.receive, [unb64(m.message)]).catch(() => null)
      if (!got || Buffer.from(got[0]).toString() !== 'application') continue
      try {
        out.push({ sender: b64(got[1]), said: JSON.parse(Buffer.from(got[2]).toString('utf8')) as Record<string, unknown> })
      } catch {
        out.push({ sender: b64(got[1]), said: { t: 'unknown' } })
      }
    }
    return out
  }

  close() {
    this.mls?.close()
  }
}

/** New testers, each with a handle and a name of its own, lettered from `from`. Names are plain and made up, never a real person's. */
export async function testers(deps: ChatDeps, t: Traffic, count: number, from = 0, plan?: Plan, person?: boolean): Promise<Tester[]> {
  const users = await deps.users(count, plan, person)
  const out: Tester[] = []
  for (const [i, u] of users.entries()) {
    const label = 'ABC'[from + i]
    const tester = new Tester(u, `nt${randomBytes(5).toString('hex')}${label.toLowerCase()}`, `Nightly Chat Tester ${label}`, t)
    const me = await tester.must<{ id: string; handle: string }>('PUT', '/v1/chat/me', { handle: tester.handle, name: tester.name }, [200], `${tester.name} takes a handle`)
    if (me.handle !== tester.handle) throw new Wrong(`${tester.name} took @${tester.handle}; Lens keeps @${me.handle}`)
    tester.id = me.id
    out.push(tester)
  }
  return out
}

export async function contactsOf(x: Tester): Promise<string[]> {
  const c = await x.must<{ contacts: { id: string }[] | null }>('GET', '/v1/chat/contacts', undefined, [200], `${x.name} reads their contacts`)
  return (c.contacts ?? []).map((p) => p.id)
}

/**
 * Two testers who found each other by handle and are each other's contacts, in a chat `a` started and `b` joined;
 * people pay-a-person can find (B68.81) when `person` is set.
 */
export async function twoInAChat(deps: ChatDeps, t: Traffic, person = false): Promise<{ a: Tester; b: Tester; group: Uint8Array }> {
  const [a, b] = await testers(deps, t, 2, 0, undefined, person)
  const found = await a.must<{ people: { id: string; name: string }[] | null }>('POST', '/v1/chat/people/find', { handle: b.handle }, [200], `${a.name} looks for @${b.handle}`)
  const them = found.people?.[0]
  if (them?.id !== b.id || them.name !== b.name) throw new Wrong(`finding @${b.handle} must answer ${b.name} (${b.id}); Lens answered ${JSON.stringify(found.people)}`)
  await a.must('POST', '/v1/chat/contacts', { person: b.id }, [200, 201], `${a.name} asks ${b.name}`)
  await b.must('POST', `/v1/chat/contacts/${a.id}/accept`, {}, [200, 201], `${b.name} accepts`)
  if (!(await contactsOf(a)).includes(b.id) || !(await contactsOf(b)).includes(a.id)) throw new Wrong(`after ${b.name} accepted, each must be the other's contact`)

  await a.turnOnChats(deps.device)
  await b.turnOnChats(deps.device)
  const claimed = await a.must<{ devices: { device_id: string; credential: string; signature_key: string; key_package?: string }[] | null }>('POST',
    `/v1/chat/people/${b.id}/key-packages/claim`, {}, [200], `${a.name} claims ${b.name}'s key packages`)
  const packages: Uint8Array[] = []
  for (const d of claimed.devices ?? []) {
    if (!d.key_package) continue
    await a.device().call(Op.trust, [unb64(d.credential), unb64(d.signature_key)])
    packages.push(unb64(d.key_package))
  }
  if (packages.length !== 1) throw new Wrong(`${b.name} has one device, so the claim must hand out one key package; it handed out ${packages.length}`)
  const [group] = await a.device().call(Op.createGroup, [])
  await a.must('POST', '/v1/chat/groups', { device_id: a.deviceID, group_id: b64(group) }, [200, 201], `${a.name} starts the chat`)
  const [commit, welcome] = await a.device().call(Op.addMembers, [group, ...packages])
  await a.must('POST', `/v1/chat/groups/${b64(group)}/messages`, { device_id: a.deviceID, message: b64(commit), welcome: b64(welcome) }, [201], `${a.name} adds ${b.name}'s device`)
  await a.device().call(Op.mergePendingCommit, [group])

  const theirs = await b.must<{ devices: { credential: string; signature_key: string }[] | null }>('GET', `/v1/chat/people/${a.id}/devices`, undefined, [200], `${b.name} reads ${a.name}'s devices`)
  for (const d of theirs.devices ?? []) await b.device().call(Op.trust, [unb64(d.credential), unb64(d.signature_key)])
  const w = await b.must<{ welcomes: { welcome: string }[] | null }>('GET', `/v1/chat/devices/${b.deviceID}/welcomes?after=0`, undefined, [200], `${b.name}'s device reads its invitations`)
  let joined: Uint8Array | undefined
  for (const x of w.welcomes ?? []) joined ??= (await b.device().call(Op.join, [unb64(x.welcome)]).catch(() => null))?.[0]
  if (!joined || b64(joined) !== b64(group)) throw new Wrong(`${b.name}'s device must join ${a.name}'s chat from the Welcome Lens kept for it; it joined ${joined ? 'another' : 'none'}`)
  return { a, b, group }
}

/** Seals bytes as the phone does (sealMedia): AES-256-GCM under a fresh key, the nonce, ciphertext and tag together. */
function seal(bytes: Uint8Array): { sealed: Uint8Array; key: string } {
  const key = randomBytes(32)
  const nonce = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, nonce)
  const body = Buffer.concat([c.update(bytes), c.final()])
  return { sealed: Buffer.concat([nonce, body, c.getAuthTag()]), key: key.toString('base64url') }
}

function open(sealed: Uint8Array, key: string): Uint8Array | null {
  try {
    const s = Buffer.from(sealed)
    const d = createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), s.subarray(0, 12), { authTagLength: 16 })
    d.setAuthTag(s.subarray(s.length - 16))
    return Buffer.concat([d.update(s.subarray(12, s.length - 16)), d.final()])
  } catch {
    return null
  }
}

/** A small PNG's signature and header, and random bytes no one else has. */
const photo = () => Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), randomBytes(1024)])

export async function play<D extends ChatDeps>(ctx: ScenarioCtx, deps: D | undefined, go: (d: D, t: Traffic) => Promise<Verdict>, fromRun: (ctx: ScenarioCtx) => D = runDeps as (ctx: ScenarioCtx) => D): Promise<Verdict> {
  const d = deps ?? fromRun(ctx)
  const t = new Traffic(ctx, d.wire)
  try {
    return await go(d, t)
  } catch (err) {
    if (err instanceof Wrong) return fail(err.message)
    throw err
  }
}

export async function personChatRun(ctx: ScenarioCtx, deps?: ChatDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, t) => {
    const { a, b, group } = await twoInAChat(d, t)
    try {
      const hello = `Nightly hello ${randomBytes(8).toString('hex')}`
      const back = `Nightly answer ${randomBytes(8).toString('hex')}`
      await a.say(group, { t: 'text', words: hello })
      const atB = await b.read(group)
      if (!atB.some((m) => m.said.t === 'text' && m.said.words === hello && m.sender === b64(a.identity))) {
        return fail(`${b.name}'s device must open ${a.name}'s words from Lens; it opened ${JSON.stringify(atB.map((m) => m.said))}`)
      }
      await b.say(group, { t: 'text', words: back })
      if (!(await a.read(group)).some((m) => m.said.t === 'text' && m.said.words === back)) return fail(`${a.name}'s device must open ${b.name}'s answer from Lens`)

      const bytes = photo()
      const { sealed, key } = seal(bytes)
      const up = await t.bytes(a, 'POST', `/v1/chat/media?device_id=${encodeURIComponent(a.deviceID)}`, sealed,
        { 'Content-Type': 'application/octet-stream', Accept: 'application/json', [DEVICE_TOKEN]: a.token })
      const stored = JSON.parse(Buffer.from(up.bytes).toString() || '{}') as { id?: string; token?: string }
      if (up.status !== 201 || !stored.id || !stored.token) return fail(`the media store must take the sealed photo with 201 {id, token}; it answered ${up.status}`)
      await a.say(group, { t: 'photo', media: { id: stored.id, token: stored.token, key, bytes: bytes.length }, width: 1, height: 1 }, [stored.id])
      const sent = (await b.read(group)).find((m) => m.said.t === 'photo')
      const media = sent?.said.media as { id: string; token: string; key: string } | undefined
      if (!media) return fail(`${b.name}'s device must open the photo's message`)
      const got = await t.bytes(b, 'GET', `/v1/chat/media/${media.id}?device_id=${encodeURIComponent(b.deviceID)}`, undefined,
        { Accept: 'application/octet-stream', 'Chat-Media-Token': media.token, [DEVICE_TOKEN]: b.token })
      const opened = got.status === 200 ? open(got.bytes, media.key) : null
      if (!opened || !Buffer.from(opened).equals(bytes)) return fail(`${b.name} must open the photo byte for byte with the key from the message; the media store answered ${got.status} and it ${opened ? 'opened other bytes' : 'did not open'}`)

      const leaked = t.leaked({ [`${a.name}'s words`]: utf8(hello), [`${b.name}'s words`]: utf8(back), 'the photo': bytes.subarray(16, 80), "the photo's key": Buffer.from(key, 'base64url') })
      if (leaked.length > 0) return fail(`Lens must hold ciphertext only; ${leaked.join(', ')} went to or came from Lens readable`)
      return { pass: true, detail: `@${a.handle} found @${b.handle}, they became contacts, wrote both ways and sent a ${bytes.length}-byte photo through ${t.bodies.length} bodies, none holding the words, the photo or its key` }
    } finally {
      a.close()
      b.close()
    }
  })
}

export interface Line { entry_id: string; kind: string; amount_minor: number; balance_after_minor: number }

export async function gbpAccount(x: Tester, fund: number): Promise<string> {
  const terms = await x.must<{ terms: { capability: string; version: number; accepted?: unknown }[] | null }>('GET', '/v1/workspaces/{ws}/terms', undefined, [200], `${x.name} reads the terms`)
  for (const term of (terms.terms ?? []).filter((y) => ['currency_accounts', 'payments_in', 'payments_out'].includes(y.capability) && y.accepted == null)) {
    await x.must('POST', `/v1/workspaces/{ws}/terms/${term.capability}/accept`, { version: term.version }, [200, 201], `${x.name} accepts ${term.capability}'s terms`)
  }
  const acct = await x.must<{ id: string }>('POST', '/v1/money/accounts', { currency: 'GBP' }, [201], `${x.name} opens a GBP account`)
  if (fund > 0) await x.must('POST', `/v1/money/accounts/${acct.id}/test-money`, { amount_minor: fund, idempotency_key: `e2e-${randomBytes(8).toString('hex')}` }, [201], `£${fund / 100} into ${x.name}'s account`)
  return acct.id
}

export async function statement(x: Tester, account: string): Promise<{ lines: Line[]; holds: number | undefined }> {
  const now = Date.now()
  const st = await x.must<{ lines: Line[] | null }>('GET', `/v1/money/accounts/${account}/statement?from=${day(now - 86_400_000)}&to=${day(now + 86_400_000)}`, undefined, [200], `${x.name}'s statement`)
  const listed = await x.must<{ accounts: { id: string; balance_minor: number }[] | null }>('GET', '/v1/money/accounts', undefined, [200], `${x.name}'s accounts`)
  return { lines: st.lines ?? [], holds: (listed.accounts ?? []).find((y) => y.id === account)?.balance_minor }
}

export async function personSendRun(ctx: ScenarioCtx, deps?: ChatDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, t) => {
    const { a, b, group } = await twoInAChat(d, t, true)
    try {
      const from = await gbpAccount(a, FUND_MINOR)
      const into = await gbpAccount(b, 0)
      const payment = { to: b.id, amount_minor: PAY_MINOR, currency: 'GBP', account_id: from, note: 'Nightly chat payment', idempotency_key: `e2e-${randomBytes(8).toString('hex')}` }
      const ch = await a.must<{ challenge: string }>('POST', '/v1/money/people/pay/challenge', payment, [200, 201], `${a.name} asks to pay ${b.name}`)
      const paid = await a.must<{ id: string }>('POST', '/v1/money/people/pay', { ...payment, assertion: a.signPasskey(ch.challenge) }, [200, 201], `${a.name} pays ${b.name} £1.50, signed`)
      await a.say(group, { t: 'paid', entry: paid.id })

      const told = (await b.read(group)).find((m) => m.said.t === 'paid')
      if (told?.said.entry !== paid.id || told.sender !== b64(a.identity)) return fail(`${b.name}'s device must open ${a.name}'s message naming the payment ${paid.id}; it opened ${JSON.stringify(told?.said)}`)
      const card = (x: { lines: Line[] }) => x.lines.filter((l) => l.entry_id === paid.id && l.kind === 'person_payment')
      const sender = await statement(a, from)
      const payee = await statement(b, into)
      const out = card(sender)
      const inn = card(payee)
      if (out.length !== 1 || out[0].amount_minor !== -PAY_MINOR) return fail(`${a.name}'s card is drawn from one person_payment line of −150 for ${paid.id}; their statement holds ${JSON.stringify(out)}`)
      if (inn.length !== 1 || inn[0].amount_minor !== PAY_MINOR) return fail(`${b.name}'s card is drawn from one person_payment line of +150 for ${paid.id}; their statement holds ${JSON.stringify(inn)}`)
      if (sender.holds !== FUND_MINOR - PAY_MINOR || payee.holds !== PAY_MINOR || out[0].balance_after_minor !== sender.holds || inn[0].balance_after_minor !== payee.holds) {
        return fail(`after £1.50 paid, ${a.name}'s account must hold 350 and ${b.name}'s 150, as their lines say; they hold ${sender.holds} and ${payee.holds}, the lines ${out[0].balance_after_minor} and ${inn[0].balance_after_minor}`)
      }
      return { pass: true, detail: `${a.name} paid ${b.name} £1.50 by their chat id, signed; the chat carried entry ${paid.id}, and each side's card is its one person_payment line: −150 (holding 350) and +150 (holding 150)` }
    } finally {
      a.close()
      b.close()
    }
  })
}

export async function inviteLinkRun(ctx: ScenarioCtx, deps?: ChatDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, t) => {
    const [a, b, c] = await testers(d, t, 3)
    const made = await a.must<{ link: string }>('POST', '/v1/chat/invites', {}, [200, 201], `${a.name} makes an invite link`)
    const token = made.link?.split('/').pop() ?? ''
    if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return fail(`an invite link ends in its 32-character token; Lens made one ending in ${token.length} characters`)
    const signedOut = { ...a.user, token: '' }
    const before = await t.ask<{ name: string }>(signedOut, 'GET', `/v1/public/chat-invites/${token}`)
    if (before.status !== 200 || before.value?.name !== a.name) return fail(`the link must open signed out with ${a.name}'s name; it answered ${before.status} ${redact(before.text).slice(0, 200)}`)
    const used = await b.must<{ person: { id: string } }>('POST', `/v1/chat/invites/${token}/use`, {}, [200, 201], `${b.name} uses the link`)
    if (used.person?.id !== a.id) return fail(`using the link must make ${b.name} ${a.name}'s contact; it answered ${redact(JSON.stringify(used))}`)
    if (!(await contactsOf(a)).includes(b.id) || !(await contactsOf(b)).includes(a.id)) return fail(`after ${b.name} used the link, each must be the other's contact`)
    const again = await b.ask('POST', `/v1/chat/invites/${token}/use`, {})
    const other = await c.ask('POST', `/v1/chat/invites/${token}/use`, {})
    const after = await t.ask(signedOut, 'GET', `/v1/public/chat-invites/${token}`)
    if (again.status !== 410 || other.status !== 410 || after.status !== 410) {
      return fail(`a link joins once: ${b.name} again, ${c.name}, and opening it signed out must each be 410; they answered ${again.status}, ${other.status} and ${after.status}`)
    }
    if ((await contactsOf(c)).includes(a.id)) return fail(`${c.name} must not become ${a.name}'s contact through a used link`)
    return { pass: true, detail: `${a.name}'s link showed their name signed out, made ${b.name} their contact once, then was 410 for ${b.name} again, ${c.name} and signed out` }
  })
}

const scenario = (id: string, title: string, run: (ctx: ScenarioCtx) => Promise<Verdict>): Scenario => ({
  id, owner: 'talyvor-lens', items: ITEMS, feature: 'Talyvor Chat', title, run,
})

export const personChat = (): Scenario => scenario('person-chat',
  'two testers find each other by handle, chat both ways and send a photo through the delivery service; Lens holds ciphertext only', (ctx) => personChatRun(ctx))
export const personSend = (): Scenario => scenario('person-send',
  "one tester pays the other in their chat with today's pay-a-person; both cards are Lens's person_payment lines", (ctx) => personSendRun(ctx))
export const inviteLink = (): Scenario => scenario('invite-link', 'an invite link makes its user a contact once, then is gone for everyone', (ctx) => inviteLinkRun(ctx))
