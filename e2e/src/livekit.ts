// B68.54 — the nightly testers' side of a call: LiveKit's own Node client (@livekit/rtc-node) joins a call's room as a
// headless member, with the call's key as LiveKit's one shared end-to-end key exactly as the phone sets it
// (talyvor-mobile src/call-encryption.ts: a shared key, no ratchet), and LiveKit's server SDK signs a token for a third
// participant who holds no key. That signing needs the media server's API key and secret, which only the testers'
// machine holds (E2E_LIVEKIT_API_KEY, E2E_LIVEKIT_API_SECRET); nothing in the app or Lens uses this file.

import { CannotTest } from './scenarios.ts'

/** One participant in a call's room. */
export interface CallRoom {
  /** Sends bytes to the room on the reliable data channel, encrypted when this participant joined with a key. */
  send(bytes: Uint8Array): Promise<void>
  /** Every data message this participant could read, with who sent it. */
  received(): { from: string; bytes: Uint8Array }[]
  /** The other participants it sees in the room. */
  others(): string[]
  close(): Promise<void>
}

/** The media server as the testers reach it. */
export interface CallMedia {
  /** Throws CannotTest when this machine cannot join calls (no client), or, with `signer`, cannot sign a token. */
  check(signer: boolean): Promise<void>
  /** Joins the room `token` names at `url`; with `key`, end-to-end encrypted with it as the shared key. */
  join(url: string, token: string, identity: string, key?: Uint8Array): Promise<CallRoom>
  /** The status LiveKit's own token check (/rtc/validate) answers for `token`: 200 good, 401 refused. */
  validate(url: string, token: string): Promise<number>
  /** A token the server SDK signs for `identity` to join `room`, as anyone with the server's keys could. */
  outsiderToken(room: string, identity: string): Promise<string>
  wait(ms: number): Promise<void>
  /** Lets the run end: LiveKit's client holds the process open until it is disposed (measured). */
  done(): Promise<void>
}

/** A call token's claims, read without its key: LiveKit tokens are JWTs. */
export interface CallClaims {
  sub?: string
  iss?: string
  nbf?: number
  exp?: number
  video?: Record<string, unknown>
}

export function claimsOf(token: string): CallClaims {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as CallClaims
  } catch {
    return {}
  }
}

const httpOf = (url: string) => url.replace(/^ws(s?):\/\//, 'http$1://').replace(/\/+$/, '')

type RtcNode = typeof import('@livekit/rtc-node')

let rtc: Promise<RtcNode> | undefined
const loadRtc = () => {
  rtc ??= import('@livekit/rtc-node')
  rtc.catch(() => (rtc = undefined))
  return rtc
}

function signerKeys(): { key: string; secret: string } | undefined {
  const key = process.env.E2E_LIVEKIT_API_KEY ?? ''
  const secret = process.env.E2E_LIVEKIT_API_SECRET ?? ''
  return key && secret ? { key, secret } : undefined
}

export function liveKitMedia(): CallMedia {
  return {
    async check(signer) {
      try {
        await loadRtc()
      } catch (err) {
        throw new CannotTest(`no call client on this machine: @livekit/rtc-node did not load (${(err as Error).message.slice(0, 200)})`)
      }
      if (signer && !signerKeys()) {
        throw new CannotTest('no way to sign a token for a participant without the key: set E2E_LIVEKIT_API_KEY and E2E_LIVEKIT_API_SECRET (the Sandbox media server\'s) in e2e.env')
      }
    },
    async join(url, token, identity, key) {
      const { Room, RoomEvent } = await loadRtc()
      const room = new Room()
      const got: { from: string; bytes: Uint8Array }[] = []
      room.on(RoomEvent.DataReceived, (payload, who) => got.push({ from: who?.identity ?? '', bytes: new Uint8Array(payload) }))
      await room.connect(url, token, {
        autoSubscribe: true,
        dynacast: false,
        ...(key ? { encryption: { keyProviderOptions: { sharedKey: key, ratchetWindowSize: 0 } } } : {}),
      })
      return {
        send: (bytes) => room.localParticipant!.publishData(bytes, { reliable: true, topic: 'nightly' }),
        received: () => got,
        others: () => [...room.remoteParticipants.keys()].filter((id) => id !== identity),
        close: () => room.disconnect(),
      }
    },
    async validate(url, token) {
      const res = await fetch(`${httpOf(url)}/rtc/validate?access_token=${encodeURIComponent(token)}`)
      await res.arrayBuffer()
      return res.status
    },
    async outsiderToken(room, identity) {
      const keys = signerKeys()
      if (!keys) throw new CannotTest('E2E_LIVEKIT_API_KEY and E2E_LIVEKIT_API_SECRET are not set')
      const { AccessToken } = await import('livekit-server-sdk')
      const at = new AccessToken(keys.key, keys.secret, { identity, ttl: 60 })
      at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true })
      return at.toJwt()
    },
    wait: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    async done() {
      const loaded = rtc
      rtc = undefined
      if (loaded) await (await loaded).dispose()
    },
  }
}
