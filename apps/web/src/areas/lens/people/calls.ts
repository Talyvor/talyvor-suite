// calls.ts — B68.57: what the Chats page knows of a call in this tab without loading LiveKit (webCall.ts, loaded only
// once a call is): what the call pane draws, its words, which call rings here, and the call that is on.

import type { VideoTrack } from 'livekit-client'

export type CallKind = 'voice' | 'video'

/** What the call pane draws. */
export type CallView = {
  /** LiveKit reports this browser's end-to-end encryption active with the chat's key: the chip shows, media flows. */
  encrypted: boolean
  /** when the other person joined; null while it rings */
  since: number | null
  ended: boolean
  /** why it ended, when not by a press of End or the other person leaving */
  error: string
  muted: boolean
  /** the sound plays on a speaker other than the computer's default */
  speaker: boolean
  /** there is more than one speaker to play the call on */
  speakers: boolean
  camera: boolean
  /** there is more than one camera to flip to */
  cameras: boolean
  theirs: VideoTrack | null
  mine: VideoTrack | null
}

/** A call in this tab, as the pane drives it (webCall.ts ChatCallSession). */
export type CallSession = {
  readonly person: string
  readonly group: string
  readonly kind: CallKind
  readonly view: CallView
  readonly call: string | null
  watch(f: (v: CallView) => void): () => void
  mute(): Promise<void>
  speaker(): Promise<void>
  camera(): Promise<void>
  flip(): Promise<void>
  end(error?: string): Promise<void>
}

/** The calls this tab placed: never rung here. */
export const placedHere = new Set<string>()

let current: CallSession | null = null
const listeners = new Set<() => void>()
export function setCurrentCall(s: CallSession | null) {
  current = s
  for (const f of listeners) f()
}

/** The call in this tab now, if one is on. */
export const currentCall = () => current

/** Runs f each time a call opens or closes in this tab. */
export function onCurrentCall(f: () => void): () => void {
  listeners.add(f)
  return () => void listeners.delete(f)
}

/** How long a call rings before Lens ends it as missed (Lens's join window, calls.JoinWindow). */
export const RING_MS = 45_000

/** The call ringing in a chat, from Lens's record of its last calls: not ended, not answered, started under RING_MS ago,
 * and not placed from this tab. Lens's record doesn't say who called, so a call placed from the person's own phone rings
 * here too, and the pane names only the chat. */
export function ringingCall(calls: readonly { call_id: string; started_at: string; ended_at: string | null; answered: boolean }[], now: number) {
  return calls.find((c) => !c.ended_at && !c.answered && !placedHere.has(c.call_id) && current?.call !== c.call_id && now - Date.parse(c.started_at) < RING_MS) ?? null
}

/** "Voice call · 00:42": the kind, and how long since the other person joined, or "Ringing" before they do. */
export function callStatus(kind: CallKind, since: number | null, now: number): string {
  const words = kind === 'video' ? 'Video call' : 'Voice call'
  if (since == null) return `${words} · Ringing`
  const s = Math.max(0, Math.floor((now - since) / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${words} · ${h ? `${h}:${mm}` : mm}:${ss}`
}
