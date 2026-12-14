import { CIPHERSUITE, loadMls, Mls, Op } from './mls'
import { eraseVault, keep, kept, seal, unseal } from './keyVault'
import { chatApi, type ChatPeople, type ChatPerson } from './chatApi'
import { ChatDeviceSession } from './deviceSession'
import { callKeyBytes, callKeyLabel, chatEpochMoved } from './callKeys'

// webChat.ts — B68.56: encrypted chats with people and groups in the browser, as the phone has them (talyvor-mobile
// src/chat-device.ts and src/person-chat.ts, B68.28 and B68.30), on the same crate built to WebAssembly (mls.ts). This
// browser is a linked device: the person's phone approves it (Lens B68.55), its keys stay sealed in this browser
// (keyVault.ts), and the phone can remove it at once. Every message is the phone's JSON envelope, encrypted by MLS here;
// a photo or file is sealed here with AES-256-GCM under a fresh key that travels only inside the encrypted message.
// History and what was read stay in this browser. Lens sees public keys and ciphertext only. Nothing here logs.

const DEVICE = 'device'
const STATE = 'state'
const HISTORY = 'history'
/** One-time key packages Lens is given at a time, and how few it may hold before this browser gives more. */
const KEY_PACKAGES = 20
const KEY_PACKAGES_LOW = 10
/** What the phone scans to link this browser (B68.55): the pairing and this browser's fresh signature key. */
export const LINK_CODE = 'talyvor-chat-link-v1:'
/** Lens's media store takes at most 100 MB (B68.24). */
export const MEDIA_MAX_BYTES = 100 << 20

export const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export function unb64(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}
const utf8 = (s: string) => new TextEncoder().encode(s)
const text = (b: Uint8Array) => new TextDecoder().decode(b)
const u32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])

/** Where a sealed photo or file is, and the key that opens it (the phone's Media). */
export type Media = { id: string; token: string; key: string; bytes: number }

/** What a line of a chat says, as the phone's envelope says it. `device` is this browser's own line, never sent. */
export type Said =
  | { t: 'text'; words: string }
  | { t: 'photo'; media: Media; width: number; height: number }
  | { t: 'voice'; media: Media; ms: number }
  | { t: 'file'; media: Media; name: string; type: string }
  | { t: 'device'; added: number }
  | { t: 'unknown' }

export type MediaSaid = Extract<Said, { media: Media }>

/** One line of a chat. `who` is the person (their cp_ id) a line of theirs came from. */
export type Line = { key: string; at: string; from: 'me' | 'them' | 'talyvor'; who?: string; said: Said }

type Chat = { after: number; lines: Line[]; read: number; members: string[]; left?: boolean }
type Store = { v: 1; welcomes: number; chats: Record<string, Chat>; people: Record<string, { group: string; devices: string[] }> }

/** A chat as the list and the thread show it. */
export type ChatView = {
  group: string
  kind: 'person' | 'group'
  /** For a person's chat, theirs; for a group, every person in it but me. */
  people: string[]
  lines: Line[]
  unread: number
  left: boolean
}

const notLinked = () => new Error('This browser is not linked to your chats yet.')

// One change at a time, across this browser's tabs too: each would otherwise move the same keys to different epochs.
let queue: Promise<unknown> = Promise.resolve()
function locked<T>(f: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (locks) return locks.request('talyvor-chat', f) as Promise<T>
  const next = queue.then(f, f)
  queue = next.catch(() => undefined)
  return next
}

async function loadStore(): Promise<Store> {
  const raw = await unseal(HISTORY)
  if (raw) {
    const s = JSON.parse(text(raw)) as Store
    if (s.v === 1) return s
  }
  return { v: 1, welcomes: 0, chats: {}, people: {} }
}

// B68.57 — the chats whose epoch a Commit read here moved, told to their calls once the new state is saved.
const moved = new Set<string>()

/** This browser's device, its keys opened from the vault for one change, and saved back sealed after it. */
async function withDevice<T>(f: (mls: Mls, id: string, store: Store) => Promise<T>): Promise<T> {
  const out = await locked(async () => {
    const id = await kept(DEVICE)
    const state = id ? await unseal(STATE) : null
    if (!id || !state) throw notLinked()
    await loadMls()
    const mls = new Mls()
    try {
      mls.call(Op.load, [state])
      const store = await loadStore()
      const out = await f(mls, id, store)
      await seal(STATE, mls.call(Op.save)[0])
      await seal(HISTORY, utf8(JSON.stringify(store)))
      return out
    } finally {
      mls.free()
    }
  })
  for (const group of moved) chatEpochMoved(group)
  moved.clear()
  return out
}

/** This browser's device, its keys opened from the vault to read, never changed or saved. */
function peekDevice<T>(f: (mls: Mls) => T): Promise<T> {
  return locked(async () => {
    const state = (await kept(DEVICE)) ? await unseal(STATE) : null
    if (!state) throw notLinked()
    await loadMls()
    const mls = new Mls()
    try {
      mls.call(Op.load, [state])
      return f(mls)
    } finally {
      mls.free()
    }
  })
}

/** B68.57 — the chat's epoch in this browser. */
export const chatEpoch = (group: string): Promise<number> =>
  peekDevice((mls) => Number(new DataView(mls.call(Op.epoch, [unb64(group)])[0].buffer).getBigUint64(0)))

/** B68.57 — the media key of the call callId in the chat group, at the chat's current epoch, exactly as the phone derives
 * it (talyvor-mobile src/call-keys.ts, B68.50): the chat's MLS exporter under "talyvor call", the call id as its context,
 * 32 bytes. Refused when this browser isn't in the chat. It goes to the call's key provider and nowhere else. */
export const callKey = (group: string, callId: string): Promise<Uint8Array> =>
  peekDevice((mls) => mls.call(Op.exportSecret, [unb64(group), utf8(callKeyLabel), utf8(callId), u32(callKeyBytes)])[0])

/** B68.57 — this browser's chat device and its session with Lens, for a call; null while it isn't linked. */
export async function callDevice(): Promise<ChatDeviceSession | null> {
  const id = await kept(DEVICE)
  return id ? deviceSession(id) : null
}

/** Signs Lens's session challenge with this browser's device key, in the WebAssembly: the key never leaves it. */
async function signSession(challenge: string, deviceId: string): Promise<Uint8Array> {
  const state = await unseal(STATE)
  if (!state) throw notLinked()
  await loadMls()
  const mls = new Mls()
  try {
    mls.call(Op.load, [state])
    return mls.call(Op.signSession, [utf8(challenge), utf8(deviceId)])[0]
  } finally {
    mls.free()
  }
}

// This browser's device session with Lens (B50.73): its token stays in this object, in memory only.
let session: ChatDeviceSession | null = null
function deviceSession(id: string): ChatDeviceSession {
  if (session?.deviceId !== id) session = new ChatDeviceSession(id, signSession)
  return session
}

/** Forgets this browser's device: its keys, its history and its session. */
async function forgetDevice() {
  session?.forget()
  session = null
  await eraseVault()
}

/** Gives Lens more one-time key packages when it holds few, and the last-resort one when it has none. */
async function keepKeyPackages(mls: Mls, id: string) {
  const mine = (await chatApi.devices()).find((d) => d.id === id)
  if (!mine) return
  const packages = mine.key_packages_held < KEY_PACKAGES_LOW ? mls.call(Op.keyPackages, [u32(KEY_PACKAGES - mine.key_packages_held)]) : []
  if (!mine.has_last_resort) packages.push(...mls.call(Op.lastResortKeyPackage))
  if (!packages.length) return
  // Their private halves are in the state: kept before Lens hands the public ones out.
  await seal(STATE, mls.call(Op.save)[0])
  await chatApi.uploadKeyPackages(id, packages.map(b64))
}

/** True while this browser is one of the person's live chat devices. A device the phone removed forgets its keys here. */
export async function isLinked(): Promise<boolean> {
  const id = await kept(DEVICE)
  if (!id) return false
  const mine = (await chatApi.devices()).find((d) => d.id === id)
  if (!mine || mine.revoked_at) {
    await locked(forgetDevice)
    return false
  }
  return true
}

/** B68.63 — what a person's code begins with (talyvor-mobile src/chat-code.ts, B68.32): the phone's scanner reads it. */
export const PERSON_CODE = 'talyvor-chat-code-v1:'

/** The fingerprint of a person's device keys as the phone takes it: SHA-256 over their Ed25519 keys, sorted, base64url. */
export async function keysFingerprint(signatureKeys: string[]): Promise<string> {
  const listed = ['talyvor-chat-keys-v1', ...[...signatureKeys].sort()].join('\n')
  return b64(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(listed))))
}

/** B68.63 — the person and the text of their code, as the phone's My code makes it, signed here by this browser's own
 * device key (one of the keys the code names, so the phone that scans it checks it the same way). */
export async function myCode(): Promise<{ me: ChatPerson; text: string }> {
  const me = await chatApi.me()
  const live = (await chatApi.devices()).filter((d) => !d.revoked_at).map((d) => d.signature_key)
  const fingerprint = await keysFingerprint(live)
  const signature = await peekDevice((mls) => mls.call(Op.signCode, [utf8(me.handle), unb64(fingerprint)])[0])
  return { me, text: `${PERSON_CODE}${me.handle}:${fingerprint}:${b64(signature)}` }
}

/** The text of the code the phone scans to link this browser. */
export const linkCodeText = (pairing: { pairing_id: string; signature_key: string }) =>
  LINK_CODE + b64(utf8(JSON.stringify({ p: pairing.pairing_id, k: pairing.signature_key })))

/** Makes this browser's keys (any older ones here are forgotten) and asks Lens for a pairing the phone approves. */
export function startLink() {
  return locked(async () => {
    await loadMls()
    const mls = new Mls()
    try {
      mls.call(Op.create, [crypto.getRandomValues(new Uint8Array(16))])
      const [, signatureKey, credential] = mls.call(Op.who)
      await forgetDevice()
      await seal(STATE, mls.call(Op.save)[0])
      return await chatApi.pair(b64(signatureKey), b64(credential), CIPHERSUITE)
    } finally {
      mls.free()
    }
  })
}

/** Where a pairing is. Once the phone linked it, this browser keeps its device id and gives Lens key packages. */
export async function checkLink(pairingId: string): Promise<'waiting' | 'linked' | 'expired'> {
  const p = await chatApi.pairing(pairingId)
  if (p.status !== 'linked' || !p.device_id) return p.status === 'linked' ? 'waiting' : p.status
  const deviceId = p.device_id
  await locked(async () => {
    const state = await unseal(STATE)
    if (!state) throw notLinked()
    await loadMls()
    const mls = new Mls()
    try {
      mls.call(Op.load, [state])
      const [, signatureKey] = mls.call(Op.who)
      // The device Lens linked must be these keys: a pairing that names another key links nothing here.
      const mine = (await chatApi.devices()).find((d) => d.id === deviceId && !d.revoked_at)
      if (!mine || mine.signature_key !== b64(signatureKey)) throw notLinked()
      await keep(DEVICE, deviceId)
      await keepKeyPackages(mls, deviceId)
    } finally {
      mls.free()
    }
  })
  return 'linked'
}

/** B68.63 — this browser's chat device id, or null while it isn't linked. */
export const thisDevice = async (): Promise<string | null> => (await kept(DEVICE)) ?? null

/** Removes this browser from the person's chats at once, and forgets its keys and history here. */
export async function unlink() {
  const id = await kept(DEVICE)
  if (id) await chatApi.revokeDevice(id)
  await locked(forgetDevice)
}

// Lens rate-limits reading the key directory, so a person's devices are read at most once a minute.
const directory = new Map<string, { at: number; people: Promise<ChatPeople> }>()
function devicesOf(person: string): Promise<ChatPeople> {
  const had = directory.get(person)
  if (had && Date.now() - had.at < 60_000) return had.people
  const people = chatApi.peopleDevices(person)
  directory.set(person, { at: Date.now(), people })
  people.catch(() => directory.delete(person))
  return people
}

/** Who each device in this browser's chats is: 'me', or the person (cp_ id) it belongs to. Each is trusted, so it may
 * be in a chat with this browser. A device that is neither is never trusted, and a chat holding one isn't joined. */
async function trustEveryone(mls: Mls, people: ChatPerson[]) {
  const whose = new Map<string, string>()
  const devices = new Map<string, string[]>()
  for (const d of await chatApi.devices()) {
    if (d.revoked_at) continue
    const [identity] = mls.call(Op.trust, [unb64(d.credential), unb64(d.signature_key)])
    whose.set(b64(identity), 'me')
  }
  for (const p of people) {
    const theirs = await devicesOf(p.id).catch(() => null)
    if (!theirs) continue
    devices.set(p.id, theirs.devices.map((d) => d.device_id))
    for (const d of theirs.devices) {
      try {
        const [identity] = mls.call(Op.trust, [unb64(d.credential), unb64(d.signature_key)])
        whose.set(b64(identity), p.id)
      } catch {
        // a directory entry claiming a device already known under another key is never trusted
      }
    }
  }
  return { whose, devices }
}

const ID = /^[A-Za-z0-9_.-]{1,128}$/
const KEY = /^[A-Za-z0-9_-]{43}$/
const num = (v: unknown, max: number) => (typeof v === 'number' && v >= 0 && v <= max ? v : 0)

function readMedia(o: unknown): Media | null {
  if (!o || typeof o !== 'object') return null
  const m = o as Record<string, unknown>
  if (typeof m.id !== 'string' || !ID.test(m.id) || typeof m.token !== 'string' || !ID.test(m.token)) return null
  if (typeof m.key !== 'string' || !KEY.test(m.key) || typeof m.bytes !== 'number' || !(m.bytes >= 0)) return null
  return { id: m.id, token: m.token, key: m.key, bytes: m.bytes }
}

/** An opened message's words as a line, read exactly as the phone reads them (person-chat.ts readSaid). */
export function readSaid(words: string): { said: Said; at: string | null } {
  let o: Record<string, unknown>
  try {
    o = JSON.parse(words) as Record<string, unknown>
  } catch {
    return { said: { t: 'text', words }, at: null }
  }
  if (!o || typeof o !== 'object' || o.v !== 1) return { said: { t: 'text', words }, at: null }
  const at = typeof o.at === 'string' && !Number.isNaN(Date.parse(o.at)) ? o.at : null
  const media = readMedia(o.media)
  if (o.t === 'text' && typeof o.words === 'string') return { said: { t: 'text', words: o.words.slice(0, 4000) }, at }
  if (o.t === 'photo' && media) return { said: { t: 'photo', media, width: num(o.width, 20000), height: num(o.height, 20000) }, at }
  if (o.t === 'voice' && media) return { said: { t: 'voice', media, ms: num(o.ms, 3_600_000) }, at }
  if (o.t === 'file' && media && typeof o.name === 'string' && typeof o.type === 'string')
    return { said: { t: 'file', media, name: o.name.slice(0, 200), type: o.type.slice(0, 100) }, at }
  return { said: { t: 'unknown' }, at }
}

/** A sender's time, never later than now. */
const when = (at: string | null) => (at && Date.parse(at) <= Date.now() + 60_000 ? at : new Date().toISOString())

/** Reads what is new in one chat. Lines from a device that is neither mine nor someone's I know are left out. */
async function readChat(mls: Mls, id: string, group: string, chat: Chat, whose: Map<string, string>) {
  for (let more = true; more && !chat.left; ) {
    const before = chat.after
    const page = await chatApi.messages(deviceSession(id), group, chat.after)
    for (const m of page.messages ?? []) {
      chat.after = m.seq
      let out: Uint8Array[]
      try {
        out = mls.call(Op.receive, [unb64(m.message)])
      } catch {
        continue // replayed, altered, or from outside the chat: refused and nothing changes
      }
      const kind = text(out[0])
      if (kind === 'application') {
        const who = whose.get(b64(out[1]))
        if (!who) continue
        const { said, at } = readSaid(text(out[2]))
        chat.lines.push({ key: `s${m.seq}`, at: when(at), from: who === 'me' ? 'me' : 'them', ...(who === 'me' ? {} : { who }), said })
      } else if (kind === 'commit') {
        moved.add(group)
        if (out[2][0] === 1) chat.left = true
        else chat.members = mls.call(Op.members, [unb64(group)]).map(b64)
      }
    }
    more = page.more && chat.after > before
  }
}

function view(group: string, chat: Chat, store: Store, whose: Map<string, string>): ChatView {
  const person = Object.keys(store.people).find((p) => store.people[p].group === group)
  const people = person ? [person] : [...new Set(chat.members.map((m) => whose.get(m)).filter((w): w is string => !!w && w !== 'me'))]
  const theirs = chat.lines.filter((l) => l.from === 'them').length
  return { group, kind: person ? 'person' : 'group', people, lines: chat.lines, unread: Math.max(0, theirs - chat.read), left: !!chat.left }
}

/** Joins the chats this browser was added to, finds which is with whom, and reads what is new in each. */
export function syncChats(people: ChatPerson[]): Promise<ChatView[]> {
  return withDevice(async (mls, id, store) => {
    let { whose } = await trustEveryone(mls, people)
    let fresh = false
    for (const w of await chatApi.welcomes(deviceSession(id), store.welcomes)) {
      store.welcomes = w.id
      // A refused Welcome can still have used up this browser's key package inside OpenMLS: the state goes back as it was.
      const before = mls.call(Op.save)[0]
      const join = () => {
        try {
          return mls.call(Op.join, [unb64(w.welcome)])[0]
        } catch {
          mls.call(Op.load, [before])
          return null
        }
      }
      let group = join()
      if (!group && !fresh) {
        // A device list read before someone added a phone: read them all again, once, before leaving it unread.
        directory.clear()
        ;({ whose } = await trustEveryone(mls, people))
        fresh = true
        group = join()
      }
      // An invitation holding a device this browser doesn't trust is left unread, as on the phone.
      if (!group) continue
      const g = b64(group)
      store.chats[g] ??= { after: 0, lines: [], read: 0, members: [] }
      store.chats[g].members = mls.call(Op.members, [group]).map(b64)
    }
    for (const p of people) if (!store.people[p.id]) claimTheirChat(store, p.id, whose)
    for (const [g, chat] of Object.entries(store.chats)) await readChat(mls, id, g, chat, whose)
    return Object.entries(store.chats).map(([g, chat]) => view(g, chat, store, whose))
  })
}

/** A chat is a person's only when they are in it and nobody else is: every member one of their devices or mine. */
function claimTheirChat(store: Store, person: string, whose: Map<string, string>) {
  const taken = new Set(Object.values(store.people).map((p) => p.group))
  const group = Object.keys(store.chats).find((g) => {
    const of = store.chats[g].members.map((m) => whose.get(m))
    return !taken.has(g) && !store.chats[g].left && of.includes(person) && of.every((w) => w === person || w === 'me')
  })
  if (group) store.people[person] = { group, devices: [] }
}

/** Commits an add with its Welcome; a Commit Lens refuses (another one won the epoch) changes nothing here. */
async function commitAdd(mls: Mls, id: string, group: string, packages: Uint8Array[]) {
  const [commit, welcome] = mls.call(Op.addMembers, [unb64(group), ...packages])
  try {
    await chatApi.post(deviceSession(id), group, b64(commit), welcome ? b64(welcome) : undefined)
  } catch (err) {
    mls.call(Op.discardPendingCommit, [unb64(group)])
    throw err
  }
  mls.call(Op.mergePendingCommit, [unb64(group)])
  moved.add(group)
}

/** Opens the chat with a person: the one they or my phone made when there is one, else a new one with their devices
 * and my other devices in it. Their devices that are new since this browser last looked are added, with one line. */
export function openPersonChat(person: string, people: ChatPerson[]): Promise<ChatView> {
  return withDevice(async (mls, id, store) => {
    const { whose, devices } = await trustEveryone(mls, people)
    const theirs = devices.get(person) ?? (await devicesOf(person)).devices.map((d) => d.device_id)
    if (!store.people[person]) claimTheirChat(store, person, whose)
    let known = store.people[person]
    if (!known) {
      const claimed = (await chatApi.claimKeyPackages(person)).devices.filter((d) => d.key_package)
      if (!claimed.length) throw new Error('They have no device to chat on yet.')
      for (const d of claimed) mls.call(Op.trust, [unb64(d.credential), unb64(d.signature_key)])
      // My phone is in it too, so the chat is on every device of mine.
      const me = await chatApi.me().catch(() => null)
      const mine = me ? (await chatApi.claimKeyPackages(me.id).catch(() => null))?.devices.filter((d) => d.device_id !== id && d.key_package) ?? [] : []
      for (const d of mine) mls.call(Op.trust, [unb64(d.credential), unb64(d.signature_key)])
      const [group] = mls.call(Op.createGroup)
      const g = b64(group)
      await chatApi.createGroup(deviceSession(id), g)
      await commitAdd(mls, id, g, [...claimed, ...mine].map((d) => unb64(d.key_package!)))
      store.chats[g] = { after: 0, lines: [], read: 0, members: mls.call(Op.members, [group]).map(b64) }
      known = store.people[person] = { group: g, devices: theirs }
    }
    const chat = store.chats[known.group]
    const fresh = theirs.filter((d) => !known.devices.includes(d))
    if (fresh.length && known.devices.length) {
      const packages = (await chatApi.claimKeyPackages(person)).devices.filter((d) => fresh.includes(d.device_id) && d.key_package)
      if (packages.length) {
        try {
          await commitAdd(mls, id, known.group, packages.map((d) => unb64(d.key_package!)))
          chat.lines.push({ key: `d${id}-${Date.now()}`, at: new Date().toISOString(), from: 'talyvor', said: { t: 'device', added: packages.length } })
          known.devices = theirs
        } catch {
          // the next look tries again
        }
      } else known.devices = theirs
    } else known.devices = theirs
    await readChat(mls, id, known.group, chat, whose)
    return view(known.group, chat, store, whose)
  })
}

/** Everything in the chat is read: what was read stays in this browser. */
export function markRead(group: string): Promise<void> {
  return withDevice(async (_mls, _id, store) => {
    const chat = store.chats[group]
    if (chat) chat.read = chat.lines.filter((l) => l.from === 'them').length
  })
}

/** Encrypts what is said here and gives Lens the ciphertext, naming the media it carries the key of. */
export function send(group: string, said: Exclude<Said, { t: 'device' | 'unknown' }>): Promise<Line> {
  return withDevice(async (mls, id, store) => {
    const chat = store.chats[group]
    if (!chat || chat.left) throw new Error('You are no longer in this chat.')
    const at = new Date().toISOString()
    const [message] = mls.call(Op.encrypt, [unb64(group), utf8(JSON.stringify({ v: 1, at, ...said }))])
    const { seq } = await chatApi.post(deviceSession(id), group, b64(message), undefined, 'media' in said ? [said.media.id] : undefined)
    const line: Line = { key: `s${seq}`, at, from: 'me', said }
    chat.lines.push(line)
    return line
  })
}

/** Seals bytes here with a fresh AES-256-GCM key: the nonce, then the ciphertext and its tag, as the phone seals. */
export async function sealMedia(bytes: Uint8Array): Promise<{ sealed: Uint8Array; key: string }> {
  const key = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt'])
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, bytes as Uint8Array<ArrayBuffer>))
  const sealed = new Uint8Array(12 + ct.length)
  sealed.set(iv)
  sealed.set(ct, 12)
  return { sealed, key: b64(key) }
}

/** Opens what sealMedia (or the phone) sealed. Bytes that were altered don't open. */
export async function openSealed(sealed: Uint8Array, key: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', unb64(key) as Uint8Array<ArrayBuffer>, 'AES-GCM', false, ['decrypt'])
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.slice(0, 12) }, k, sealed.slice(12)))
}

/** Sends a photo or a file: sealed here, its ciphertext to Lens's media store, its key inside the encrypted message. */
export async function sendFile(group: string, file: File): Promise<Line> {
  if (file.size > MEDIA_MAX_BYTES) throw new Error('That is over 100 MB, too big to send.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { sealed, key } = await sealMedia(bytes)
  const id = await kept(DEVICE)
  if (!id) throw notLinked()
  const up = await chatApi.uploadMedia(deviceSession(id), sealed)
  const media = { id: up.id, token: up.token, key, bytes: bytes.length }
  if (file.type.startsWith('image/')) {
    const size = await imageSize(file)
    return send(group, { t: 'photo', media, ...size })
  }
  return send(group, { t: 'file', media, name: file.name.slice(0, 200), type: (file.type || 'application/octet-stream').slice(0, 100) })
}

async function imageSize(file: File): Promise<{ width: number; height: number }> {
  try {
    const bitmap = await createImageBitmap(file)
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size
  } catch {
    return { width: 0, height: 0 }
  }
}

/** Fetches media a message named and opens it here. */
export async function openMedia(media: Media): Promise<Uint8Array> {
  const id = await kept(DEVICE)
  if (!id) throw notLinked()
  return openSealed(await chatApi.media(deviceSession(id), media.id, media.token), media.key)
}
