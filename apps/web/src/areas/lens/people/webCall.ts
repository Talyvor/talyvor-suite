import { BaseKeyProvider, type Participant, Room, RoomEvent, Track, type RemoteTrack, type VideoTrack } from 'livekit-client'

import { CallKeys, type CallKeySource } from './callKeys'
import { type CallKind, type CallView, currentCall, placedHere, setCurrentCall } from './calls'
import { ChatApiError, chatApi, type ChatCallJoin } from './chatApi'
import type { ChatDeviceSession } from './deviceSession'
import { callDevice, callKey, chatEpoch } from './webChat'

// webCall.ts — B68.57: a call in a person's chat in the browser (CHAT-DESIGN.md section 8, screen 8), as the phone has
// it (talyvor-mobile src/call.ts, B68.52): voice or video on LiveKit (Lens B68.48 and B68.49, through the BFF's B68.82
// routes), encrypted with the chat's MLS keys (callKeys.ts). The call starts only once LiveKit reports this browser's
// end-to-end encryption active with that key: until then nothing is published, and if it never comes the call ends at
// Lens and doesn't start. Four controls: Mute, Speaker or Flip, Video or Camera, End. A closed tab can't ring: the web
// rings only while Talyvor is open in a tab (calls.ts ringingCall), and the phone rings as before. Loaded only once a
// call is, so LiveKit is never in the page before.

/**
 * The call's one shared key, given to LiveKit's E2EE worker as the phone gives it to LiveKit's native frame cryptor.
 * The phone's RNKeyProvider hands the 32 bytes to the native SDK, which derives each frame key with PBKDF2 (SHA-256,
 * 100,000 rounds, LiveKit's salt) over those bytes. LiveKit's own ExternalE2EEKeyProvider would take raw bytes through
 * HKDF instead, and a browser on it could never hear a phone, so the bytes are imported here as PBKDF2 material and
 * the worker derives the very key the phone does. No ratchet: the key is the chat's, and only a new epoch changes it.
 */
export class ChatCallKeyProvider extends BaseKeyProvider {
  constructor() {
    super({ sharedKey: true, ratchetWindowSize: 0, failureTolerance: -1 })
  }

  async setSharedKey(key: Uint8Array, keyIndex = 0): Promise<void> {
    const material = await crypto.subtle.importKey('raw', key as Uint8Array<ArrayBuffer>, 'PBKDF2', false, ['deriveBits', 'deriveKey'])
    this.onSetEncryptionKey(material, undefined, keyIndex)
  }
}

/** How long LiveKit has to report the call's encryption active before the call ends without starting. */
export const ENCRYPTED_WITHIN_MS = 10_000

export const notEncryptedText = 'This call can’t be encrypted in this browser, so it didn’t start.'
const notStartedText = 'The call didn’t start. Check your connection and try again.'
const leftText = 'This browser left the chat, so the call ended.'

const fresh = (kind: CallKind): CallView => ({
  encrypted: false,
  since: null,
  ended: false,
  error: '',
  muted: false,
  speaker: false,
  speakers: false,
  camera: kind === 'video',
  cameras: false,
  theirs: null,
  mine: null,
})

/** What a call needs from this browser's chat device; the tests stand in for it. */
export type CallDeps = { device: () => Promise<ChatDeviceSession | null>; keys: CallKeySource }

const browserDeps: CallDeps = { device: callDevice, keys: { epoch: chatEpoch, key: callKey } }

/** LiveKit's E2EE worker, from the app's own files. */
const e2eeWorker = () => new Worker(new URL('livekit-client/e2ee-worker', import.meta.url), { type: 'module' })

/** One call in this browser, from Lens's answer to its end. */
export class ChatCallSession {
  view: CallView
  call: string | null = null
  private room: Room | null = null
  private keys: CallKeys | null = null
  /** Aborted at End: the wait for LiveKit's report of the call's encryption stops with it. */
  private readonly over = new AbortController()
  private readonly sounds = new Map<string, HTMLMediaElement[]>()
  private readonly seen = new Set<(v: CallView) => void>()

  constructor(
    readonly person: string,
    readonly group: string,
    readonly kind: CallKind,
    private readonly deps: CallDeps = browserDeps,
    private readonly worker: () => Worker = e2eeWorker,
  ) {
    this.view = fresh(kind)
  }

  /** Runs f with the call as it is now and on each change. */
  watch(f: (v: CallView) => void): () => void {
    this.seen.add(f)
    f(this.view)
    return () => void this.seen.delete(f)
  }

  private set(change: Partial<CallView>) {
    this.view = { ...this.view, ...change }
    for (const f of this.seen) f(this.view)
  }

  /** Calls the person in their chat from this browser: Lens rings their phones, and this browser joins the call's room. */
  async place(): Promise<void> {
    try {
      const device = await this.deps.device()
      if (!device) throw new Error('Open your chat with them in this browser first.')
      const join = await chatApi.startCall(device, this.group)
      placedHere.add(join.call.call_id)
      await this.enter(join)
    } catch (err) {
      await this.end(whyNot(err))
    }
  }

  /** Answers a call ringing in this tab: Lens marks it answered and gives this browser its token. */
  async answer(callId: string): Promise<void> {
    this.call = callId
    try {
      const device = await this.deps.device()
      if (!device) throw new Error(notStartedText)
      await this.enter(await chatApi.joinCall(device, callId))
    } catch (err) {
      await this.end(whyNot(err))
    }
  }

  private async enter(join: ChatCallJoin) {
    this.call = join.call.call_id
    // Ended while Lens answered: the call ends there too.
    if (this.view.ended) return this.hangUp()
    // The call's key is the chat's: a browser that can't derive it never joins the room.
    const provider = new ChatCallKeyProvider()
    const keys = new CallKeys(this.group, this.call, provider, this.deps.keys, () => void this.end(leftText))
    try {
      await keys.start()
    } catch {
      throw new Error(notEncryptedText)
    }
    if (this.view.ended) return keys.stop()
    this.keys = keys
    const room = new Room({ encryption: { keyProvider: provider, worker: this.worker() }, adaptiveStream: true, dynacast: true })
    this.room = room
    const refresh = () => this.refresh()
    room
      .on(RoomEvent.ParticipantConnected, refresh)
      .on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Audio) this.play(track)
        refresh()
      })
      .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        this.silence(track)
        refresh()
      })
      .on(RoomEvent.TrackMuted, refresh)
      .on(RoomEvent.TrackUnmuted, refresh)
      .on(RoomEvent.LocalTrackPublished, refresh)
      .on(RoomEvent.LocalTrackUnpublished, refresh)
      .on(RoomEvent.ParticipantDisconnected, () => {
        // A call between two people is over once the other one leaves.
        if (this.view.since != null && room.remoteParticipants.size === 0) void this.end()
        else refresh()
      })
      .on(RoomEvent.Disconnected, () => void this.end())
      .on(RoomEvent.EncryptionError, (_err: Error, who?: Participant) => {
        if (!who || who === room.localParticipant) void this.end(notEncryptedText)
      })
    await room.setE2EEEnabled(true)
    await room.connect(join.url, join.token)
    if (!(await encrypted(room, ENCRYPTED_WITHIN_MS, this.over.signal))) throw new Error(notEncryptedText)
    if (this.view.ended) return
    // Only now, encrypted with the chat's key, does anything leave this browser.
    this.set({ encrypted: true })
    await room.localParticipant.setMicrophoneEnabled(true)
    if (this.view.camera) await room.localParticipant.setCameraEnabled(true)
    await room.startAudio().catch(() => undefined)
    const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? []
    this.set({ speakers: devices.filter((d) => d.kind === 'audiooutput').length > 1, cameras: devices.filter((d) => d.kind === 'videoinput').length > 1 })
    this.refresh()
  }

  /** Their sound, played in this page while the call lasts. */
  private play(track: RemoteTrack) {
    const el = track.attach()
    el.hidden = true
    document.body.appendChild(el)
    this.sounds.set(track.sid ?? '', [...(this.sounds.get(track.sid ?? '') ?? []), el])
  }

  private silence(track: RemoteTrack) {
    for (const el of track.detach()) el.remove()
    this.sounds.delete(track.sid ?? '')
  }

  private refresh() {
    const room = this.room
    if (!room || this.view.ended) return
    const them = [...room.remoteParticipants.values()][0]
    const theirs = them?.getTrackPublication(Track.Source.Camera)
    const mine = room.localParticipant.getTrackPublication(Track.Source.Camera)
    this.set({
      since: this.view.since ?? (them ? Date.now() : null),
      theirs: theirs?.isSubscribed && !theirs.isMuted ? ((theirs.videoTrack as VideoTrack | undefined) ?? null) : null,
      mine: mine && !mine.isMuted ? ((mine.videoTrack as VideoTrack | undefined) ?? null) : null,
    })
  }

  /** Mute: the microphone off, or on again. */
  async mute() {
    const room = this.live()
    if (!room) return
    const muted = !this.view.muted
    await room.localParticipant.setMicrophoneEnabled(!muted)
    this.set({ muted })
  }

  /** Speaker: the call on this computer's next speaker, back round to its default one. */
  async speaker() {
    const room = this.live()
    if (!room) return
    const next = await nextDevice(room, 'audiooutput')
    if (!next) return
    await room.switchActiveDevice('audiooutput', next)
    this.set({ speaker: next !== 'default' })
  }

  /** Video on a voice call, Camera on a video call: this browser's camera on, or off. */
  async camera() {
    const room = this.live()
    if (!room) return
    const camera = !this.view.camera
    await room.localParticipant.setCameraEnabled(camera)
    this.set({ camera })
    this.refresh()
  }

  /** Flip: this computer's next camera. */
  async flip() {
    const room = this.live()
    if (!room || !this.view.camera) return
    const next = await nextDevice(room, 'videoinput')
    if (next) await room.switchActiveDevice('videoinput', next)
    this.refresh()
  }

  private live(): Room | null {
    return this.view.encrypted && !this.view.ended ? this.room : null
  }

  /** End: leaves the call's room, forgets its key and ends the call at Lens. A call that Lens hasn't answered yet is
   * ended there once it does. */
  async end(error = '') {
    if (this.view.ended) return
    this.set({ ended: true, error, encrypted: false, theirs: null, mine: null })
    this.over.abort()
    const room = this.room
    this.room = null
    for (const els of this.sounds.values()) for (const el of els) el.remove()
    this.sounds.clear()
    await room?.disconnect().catch(() => undefined)
    this.keys?.stop()
    this.keys = null
    // Ended for a reason: the pane keeps it until Back.
    if (currentCall() === this && !error) setCurrentCall(null)
    await this.hangUp()
  }

  /** Ends the call at Lens. */
  private async hangUp() {
    const call = this.call
    if (!call) return
    const device = await this.deps.device().catch(() => null)
    if (device) await chatApi.endCall(device, call).catch(() => undefined)
  }
}

/** The device after the one in use, of a kind this computer has more than one of. */
async function nextDevice(room: Room, kind: 'audiooutput' | 'videoinput'): Promise<string | null> {
  const all = ((await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? []).filter((d) => d.kind === kind).map((d) => d.deviceId)
  if (all.length < 2) return null
  const at = all.indexOf(room.getActiveDevice(kind) ?? 'default')
  return all[(at + 1) % all.length]
}

/** Why a call didn't start, in one sentence: Lens's (with calls off, "Calls aren't on yet."), or this browser's. */
function whyNot(err: unknown): string {
  if (err instanceof ChatApiError) return err.status === 503 && err.sentence ? err.sentence : err.status === 410 ? 'This call has ended.' : notStartedText
  return err instanceof Error && err.message ? err.message : notStartedText
}

/** Resolves true once LiveKit reports this browser's end-to-end encryption active, false after ms without it or once
 * the call ends. */
function encrypted(room: Room, ms: number, over: AbortSignal): Promise<boolean> {
  if (room.isE2EEEnabled) return Promise.resolve(true)
  if (over.aborted) return Promise.resolve(false)
  return new Promise((done) => {
    const finish = (enabled: boolean) => {
      clearTimeout(timer)
      room.off(RoomEvent.ParticipantEncryptionStatusChanged, on)
      done(enabled)
    }
    const on = (enabled: boolean, who?: Participant) => {
      if (who === room.localParticipant) finish(enabled)
    }
    const timer = setTimeout(() => finish(false), ms)
    room.on(RoomEvent.ParticipantEncryptionStatusChanged, on)
    over.addEventListener('abort', () => { clearTimeout(timer); finish(false) }, { once: true })
  })
}

/** Opens a call: a call already on is ended first, as one tab takes one call. */
function open(session: ChatCallSession) {
  void currentCall()?.end()
  setCurrentCall(session)
  return session
}

/** Calls the person in their chat group from this browser. */
export function placeCall(person: string, group: string, kind: CallKind, deps?: CallDeps, worker?: () => Worker): ChatCallSession {
  const s = open(new ChatCallSession(person, group, kind, deps, worker))
  void s.place()
  return s
}

/** Answers the call callId ringing in the person's chat in this tab. It opens as a voice call. */
export function answerCall(person: string, group: string, callId: string, deps?: CallDeps, worker?: () => Worker): ChatCallSession {
  const s = open(new ChatCallSession(person, group, 'voice', deps, worker))
  void s.answer(callId)
  return s
}

