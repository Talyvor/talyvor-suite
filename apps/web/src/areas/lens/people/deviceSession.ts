// deviceSession.ts — B50.75: this browser's chat device proves, on every call naming it, that it holds the device's key
// (Lens B50.73). It asks Lens for a challenge, signs "talyvor-chat-device-session-v1:" + challenge + ":" + device id
// with the device's MLS signature key (Ed25519), and gets a token valid 15 minutes, sent in Chat-Device-Token on every
// device call through the BFF (apps/bff/chat_devices.go). The token lives in this object only: never in storage, never
// in a log. A new one is opened a minute before it ends, or once when Lens answers 403 naming the device's session.

import { ApiError } from '../../../lib/api'

export const CHAT_DEVICE_TOKEN_HEADER = 'Chat-Device-Token'

/** What the device signs to open a session, Lens's economy.ChatDeviceSessionMessage. */
export function deviceSessionMessage(challenge: string, deviceId: string): Uint8Array {
  return new TextEncoder().encode(`talyvor-chat-device-session-v1:${challenge}:${deviceId}`)
}

/** Signs deviceSessionMessage(challenge, deviceId) with the device's own key; the key never leaves the signer. */
export type DeviceSigner = (challenge: string, deviceId: string) => Uint8Array | Promise<Uint8Array>

type Opened = { token: string; ends: number }

/** Opened sessions are renewed this long before Lens's expires_at, so a call never goes up on a token about to end. */
const RENEW_BEFORE_MS = 60_000

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Lens's 403 for a call without the device's live session (economy.ErrChatDeviceUnproven). */
async function namesTheSession(res: Response): Promise<boolean> {
  if (res.status !== 403) return false
  try {
    const said = (await res.clone().json()) as { error?: unknown }
    return typeof said.error === 'string' && said.error.includes("device's session")
  } catch {
    return false
  }
}

/** One chat device's session with Lens. */
export class ChatDeviceSession {
  private opened: Opened | null = null
  private opening: Promise<Opened> | null = null

  constructor(
    readonly deviceId: string,
    private readonly sign: DeviceSigner,
    private readonly now: () => number = Date.now,
  ) {}

  /** The device's live token, opening a session first when there is none or it ends within a minute. */
  async token(): Promise<string> {
    if (this.opened && this.opened.ends - RENEW_BEFORE_MS > this.now()) return this.opened.token
    this.opening ??= this.open().finally(() => {
      this.opening = null
    })
    return (await this.opening).token
  }

  /** fetch with the device's token; a 403 naming the device's session opens a new one and sends the call once more. */
  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await this.send(path, init)
    if (!(await namesTheSession(res))) return res
    this.opened = null
    return this.send(path, init)
  }

  /** Drops the token, as when the device is removed. */
  forget() {
    this.opened = null
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set(CHAT_DEVICE_TOKEN_HEADER, await this.token())
    return fetch(path, { ...init, headers })
  }

  private async open(): Promise<Opened> {
    const id = encodeURIComponent(this.deviceId)
    const askedPath = `/api/chat/devices/${id}/session/challenge`
    const asked = await fetch(askedPath, { method: 'POST', headers: { Accept: 'application/json' } })
    if (!asked.ok) throw new ApiError(asked.status, askedPath)
    const { challenge } = (await asked.json()) as { challenge: string }
    const signature = base64url(await this.sign(challenge, this.deviceId))
    const path = `/api/chat/devices/${id}/session`
    const res = await fetch(path, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ challenge, signature }),
    })
    if (!res.ok) throw new ApiError(res.status, path)
    const session = (await res.json()) as { token: string; expires_at: string }
    this.opened = { token: session.token, ends: Date.parse(session.expires_at) }
    return this.opened
  }
}
