// B68.54 — Talyvor Chat Phase 4 (B68.48 to B68.50): calls, three scenarios, each once a run on testers of their own.
//
// The testers are in an encrypted chat as person-chat makes it (chatPhase2.ts: headless devices from the phone's own
// native/mls) and call each other through Lens's call routes, as the phone does (talyvor-mobile src/chat-calls.ts).
//
// call-token: a member device that starts a call, and the other that joins it, each get a LiveKit token for the same
//   one room, naming that device, good to join for 60 seconds, with audio, video and data and nothing else (no
//   recording, no admin, no room list, no making rooms); the media server takes it. A third tester's device, not in
//   the chat, can neither start a call in it nor join this one (403, no token). Past its 60 seconds and LiveKit's own
//   minute of leeway the media server refuses the token.
// call-encrypted: both members derive the call's key with the chat's MLS exporter ("talyvor call", the call id, 32
//   bytes), as the phone does (B68.50): the same key on both. Each joins with it as LiveKit's shared end-to-end key and
//   they exchange a data message both ways. A third participant in the same room, with a token the server SDK signed
//   and no key, reads neither. No body to or from Lens holds the key.
// call-missed: a call no one answers rings out after 60 seconds: Lens's record for each member says it ended
//   unanswered, holds only its id, start, end and whether it was answered, and joining it is 410.
//
// Calls stay off until the media server is on (B68.48): while Lens says "Calls aren't on yet.", all three SKIP, and
// none of them ever passes then. Nothing here asks a model or moves money.

import { randomBytes } from 'node:crypto'
import { fail } from './bank.ts'
import { b64, type ChatDeps, play, runDeps, type Tester, testers, type Traffic, twoInAChat, u32, utf8, Wrong } from './chatPhase2.ts'
import type { SyntheticUser } from './lens.ts'
import { type CallMedia, type CallRoom, claimsOf, liveKitMedia } from './livekit.ts'
import { Op } from './mlsHeadless.ts'
import { CannotTest, type Scenario, type ScenarioCtx, type Verdict } from './scenarios.ts'

const ITEMS = ['B68.48', 'B68.49', 'B68.50', 'B68.54'] as const
/** Lens's calls.JoinWindow: a token's time to join, and how long a call rings. */
const JOIN_WINDOW_S = 60
/** How long LiveKit still takes a token after its exp (go-jose's default leeway, measured on v1.13.11). */
const LIVEKIT_LEEWAY_S = 60
/** talyvor-mobile src/call-keys.ts. */
const CALL_KEY_LABEL = 'talyvor call'
const CALL_KEY_BYTES = 32
/** What a call record may hold (Lens economy.ChatCall): nothing about who called whom. */
const RECORD_FIELDS = ['call_id', 'started_at', 'ended_at', 'answered']
/** What a call token may grant, and what it must never. */
const MUST_GRANT = ['roomJoin', 'canPublish', 'canSubscribe', 'canPublishData']
const NEVER_GRANT = ['roomCreate', 'roomList', 'roomRecord', 'roomAdmin', 'ingressAdmin', 'hidden', 'recorder']

export interface CallDeps extends ChatDeps {
  /** The run's own signed-in user, who asks Lens whether calls are on before any tester is made. */
  runUser: SyntheticUser
  media: CallMedia
}

function callDeps(ctx: ScenarioCtx): CallDeps {
  return { ...runDeps(ctx), runUser: ctx.app.user, media: liveKitMedia() }
}

interface Started { call: { call_id: string }; url: string; token: string; expires_at: string }
interface CallRecord { call_id: string; started_at: string; ended_at: string | null; answered: boolean }

/** Where a call joins; SKIPs while Lens says calls are off. */
async function callsOn(d: CallDeps, t: Traffic): Promise<string> {
  const r = await t.ask<{ on?: boolean; url?: string; message?: string }>(d.runUser, 'GET', '/v1/chat/calls')
  if (r.status !== 200 || r.value === undefined) throw new Wrong(`whether calls are on: Lens answered ${r.status} ${r.text.slice(0, 200)}`)
  if (!r.value.on) throw new CannotTest(`calls are off on this Lens: "${r.value.message ?? ''}"`)
  if (!r.value.url) throw new Wrong('calls are on, so Lens must say where a call joins; it gave no url')
  return r.value.url
}

const start = (x: Tester, group: Uint8Array) =>
  x.must<Started>('POST', '/v1/chat/calls', { device_id: x.deviceID, group_id: b64(group) }, [201], `${x.name} starts a call`)
const join = (x: Tester, id: string) =>
  x.must<Started>('POST', `/v1/chat/calls/${id}/join`, { device_id: x.deviceID }, [200], `${x.name} joins the call`)
const end = (x: Tester, id: string) => x.ask('POST', `/v1/chat/calls/${id}/end`, { device_id: x.deviceID })

/** What is wrong with `token` as `x`'s token for one room, or ''. */
function wrongToken(token: string, x: Tester, now: number): string {
  const c = claimsOf(token)
  const v = c.video ?? {}
  const sources = Array.isArray(v.canPublishSources) ? (v.canPublishSources as unknown[]) : []
  if (c.sub !== x.deviceID) return `it names ${c.sub ? 'another identity' : 'no one'}, not ${x.name}'s device`
  if (typeof v.room !== 'string' || v.room === '') return 'it names no room'
  const missing = MUST_GRANT.filter((g) => v[g] !== true)
  if (missing.length) return `it does not grant ${missing.join(', ')}`
  const extra = NEVER_GRANT.filter((g) => v[g] === true)
  if (extra.length) return `it grants ${extra.join(', ')}`
  if (sources.some((s) => s !== 'camera' && s !== 'microphone')) return `it may publish ${sources.join(', ')}, more than the camera and microphone`
  if (!c.exp || !c.nbf || c.exp - c.nbf > JOIN_WINDOW_S || c.exp > now / 1000 + JOIN_WINDOW_S + 5) return `it is good for ${c.exp && c.nbf ? c.exp - c.nbf : '?'} seconds, not at most ${JOIN_WINDOW_S}`
  return ''
}

/** Waits up to `ms` for `ok`, looking every half second. */
async function until(media: CallMedia, ms: number, ok: () => boolean): Promise<boolean> {
  for (let left = ms; left > 0 && !ok(); left -= 500) await media.wait(500)
  return ok()
}

export async function callTokenRun(ctx: ScenarioCtx, deps?: CallDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, t) => {
    await d.media.check(false)
    const url = await callsOn(d, t)
    const { a, b, group } = await twoInAChat(d, t)
    const [c] = await testers(d, t, 1, 2)
    try {
      await c.turnOnChats(d.device)
      const started = await start(a, group)
      const id = started.call?.call_id
      if (!id || !started.token) return fail(`a member's call must come with its id and a token; Lens answered ${JSON.stringify(Object.keys(started))}`)
      const joined = await join(b, id)
      const wrongA = wrongToken(started.token, a, Date.now())
      if (wrongA) return fail(`${a.name}'s call token: ${wrongA}`)
      const wrongB = wrongToken(joined.token, b, Date.now())
      if (wrongB) return fail(`${b.name}'s call token: ${wrongB}`)
      if (claimsOf(started.token).video?.room !== claimsOf(joined.token).video?.room) return fail(`${a.name} and ${b.name} must be given the same call's one room; their tokens name two`)

      const outsider = await c.ask<{ token?: string }>('POST', '/v1/chat/calls', { device_id: c.deviceID, group_id: b64(group) })
      const intruder = await c.ask<{ token?: string }>('POST', `/v1/chat/calls/${id}/join`, { device_id: c.deviceID })
      if (outsider.status !== 403 || intruder.status !== 403 || outsider.value?.token || intruder.value?.token) {
        return fail(`${c.name}'s device is not in the chat, so starting a call in it and joining this one must each be 403 with no token; Lens answered ${outsider.status} and ${intruder.status}`)
      }

      const fresh = await d.media.validate(url, started.token)
      if (fresh !== 200) return fail(`the media server must take a member's fresh token from Lens; /rtc/validate answered ${fresh}`)
      const exp = claimsOf(started.token).exp ?? 0
      await d.media.wait(Math.max(0, (exp + LIVEKIT_LEEWAY_S + 5) * 1000 - Date.now()))
      const stale = await d.media.validate(url, started.token)
      if (stale !== 401) return fail(`a call token must stop working: ${JOIN_WINDOW_S} seconds and LiveKit's minute of leeway past its start, /rtc/validate still answered ${stale}`)
      await end(a, id)
      return { pass: true, detail: `${a.name} and ${b.name} each got a ${JOIN_WINDOW_S}-second token for one room granting audio, video and data only; ${c.name}, outside the chat, got 403 twice; the media server took the token, then refused it once it expired` }
    } finally {
      a.close()
      b.close()
      c.close()
    }
  }, callDeps)
}

/** The call's key on `x`'s device: the chat's MLS exporter, as the phone derives it. */
async function callKey(x: Tester, group: Uint8Array, id: string): Promise<Uint8Array> {
  const [key] = await x.device().call(Op.exportSecret, [group, utf8(CALL_KEY_LABEL), utf8(id), u32(CALL_KEY_BYTES)])
  return key
}

export async function callEncryptedRun(ctx: ScenarioCtx, deps?: CallDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, t) => {
    await d.media.check(true)
    const url = await callsOn(d, t)
    const { a, b, group } = await twoInAChat(d, t)
    const rooms: CallRoom[] = []
    let id = ''
    try {
      const started = await start(a, group)
      id = started.call?.call_id ?? ''
      const joined = await join(b, id)
      const keyA = await callKey(a, group, id)
      const keyB = await callKey(b, group, id)
      if (keyA.length !== CALL_KEY_BYTES || !Buffer.from(keyA).equals(keyB)) return fail(`both members must derive the same ${CALL_KEY_BYTES}-byte call key from the chat's MLS exporter; they derived ${keyA.length} and ${keyB.length} bytes, ${Buffer.from(keyA).equals(keyB) ? 'the same' : 'different'}`)
      const room = String(claimsOf(started.token).video?.room ?? '')
      const outsiderID = `nightly-no-key-${randomBytes(4).toString('hex')}`
      const outsiderToken = await d.media.outsiderToken(room, outsiderID)

      const inA = await d.media.join(url, started.token, a.deviceID, keyA)
      rooms.push(inA)
      const inB = await d.media.join(url, joined.token, b.deviceID, keyB)
      rooms.push(inB)
      const outsider = await d.media.join(url, outsiderToken, outsiderID)
      rooms.push(outsider)
      const all = [a.deviceID, b.deviceID]
      if (!(await until(d.media, 15_000, () => all.every((x) => outsider.others().includes(x))))) {
        return fail(`${a.name}, ${b.name} and the participant without the key must be in the call's one room; the one without the key sees ${outsider.others().length} others`)
      }

      const words = `Nightly call words ${randomBytes(8).toString('hex')}`
      const back = `Nightly call answer ${randomBytes(8).toString('hex')}`
      const holds = (r: CallRoom, s: string) => r.received().some((m) => Buffer.from(m.bytes).includes(Buffer.from(s)))
      await inA.send(utf8(words))
      if (!(await until(d.media, 15_000, () => holds(inB, words)))) return fail(`${b.name} must read ${a.name}'s data message in the call with the chat's key; it read ${inB.received().length} messages, none of them it`)
      await inB.send(utf8(back))
      if (!(await until(d.media, 15_000, () => holds(inA, back)))) return fail(`${a.name} must read ${b.name}'s answer in the call with the chat's key`)
      await d.media.wait(3_000)
      if (holds(outsider, words) || holds(outsider, back)) return fail('a participant in the room with a token but without the chat\'s key must read nothing; it read the call\'s words')

      const leaked = t.leaked({ "the call's key": keyA })
      if (leaked.length > 0) return fail(`the call's key must never go to Lens; ${leaked.join(', ')} went to or came from Lens`)
      return { pass: true, detail: `${a.name} and ${b.name} derived the same ${CALL_KEY_BYTES}-byte key from the chat's MLS exporter, joined with it and read each other's data message; a third participant with a token and no key read ${outsider.received().length} messages, none of them the call's words; Lens never saw the key` }
    } finally {
      for (const r of rooms) await r.close().catch(() => undefined)
      await d.media.done().catch(() => undefined)
      if (id) await end(a, id).catch(() => undefined)
      a.close()
      b.close()
    }
  }, callDeps)
}

export async function callMissedRun(ctx: ScenarioCtx, deps?: CallDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, t) => {
    await callsOn(d, t)
    const { a, b, group } = await twoInAChat(d, t)
    try {
      const started = await start(a, group)
      const id = started.call?.call_id ?? ''
      await d.media.wait((JOIN_WINDOW_S + 5) * 1000)
      for (const x of [a, b]) {
        const list = await x.must<{ calls: CallRecord[] | null }>('GET', `/v1/chat/groups/${b64(group)}/calls?device_id=${encodeURIComponent(x.deviceID)}`, undefined, [200], `${x.name} reads the chat's calls`)
        const rec = (list.calls ?? []).find((y) => y.call_id === id)
        if (!rec) return fail(`${x.name}'s chat must keep a record of the call no one answered; Lens listed ${(list.calls ?? []).length} calls, not it`)
        if (rec.answered || !rec.ended_at) return fail(`a call no one answered for ${JOIN_WINDOW_S} seconds is missed: ended and unanswered; ${x.name}'s record says answered ${rec.answered}, ended ${rec.ended_at ? 'yes' : 'no'}`)
        const extra = Object.keys(rec).filter((k) => !RECORD_FIELDS.includes(k))
        if (extra.length) return fail(`a call record holds only ${RECORD_FIELDS.join(', ')}; ${x.name}'s also holds ${extra.join(', ')}`)
      }
      const late = await b.ask('POST', `/v1/chat/calls/${id}/join`, { device_id: b.deviceID })
      if (late.status !== 410) return fail(`a call that rang out can't be joined: Lens must answer 410; it answered ${late.status}`)
      return { pass: true, detail: `${a.name}'s call rang out unanswered after ${JOIN_WINDOW_S} seconds: both members' records say ended and unanswered with nothing more, and ${b.name} joining it late got 410` }
    } finally {
      a.close()
      b.close()
    }
  }, callDeps)
}

const scenario = (id: string, title: string, run: (ctx: ScenarioCtx) => Promise<Verdict>): Scenario => ({
  id, owner: 'talyvor-lens', items: ITEMS, feature: 'Talyvor Chat', title, run,
})

export const callToken = (): Scenario => scenario('call-token',
  'a chat member gets a 60-second call token with audio, video and data only, a non-member is refused, and the token expires', (ctx) => callTokenRun(ctx))
export const callEncrypted = (): Scenario => scenario('call-encrypted',
  "two members join a call with the key from the chat's MLS exporter and exchange a data message; a third with a token but no key reads nothing", (ctx) => callEncryptedRun(ctx))
export const callMissed = (): Scenario => scenario('call-missed', 'a call no one answers leaves a missed record, and can no longer be joined', (ctx) => callMissedRun(ctx))
