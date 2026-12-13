import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deriveKeys, type KeyProviderOptions, RoomEvent } from 'livekit-client'

import { currentCall } from './calls'
import type { ChatDeviceSession } from './deviceSession'
import { ChatCallKeyProvider, ENCRYPTED_WITHIN_MS, notEncryptedText, placeCall } from './webCall'

// B68.57 — a call in the browser starts only once LiveKit reports it encrypted with the chat's key, and that key reaches
// LiveKit's worker exactly as the phone's reaches LiveKit's native frame cryptor, so a browser and a phone hear each other.

type Handler = (...args: unknown[]) => void

const rooms: FakeRoom[] = []
class FakeRoom {
  handlers = new Map<string, Set<Handler>>()
  isE2EEEnabled = false
  remoteParticipants = new Map()
  published: string[] = []
  localParticipant = {
    setMicrophoneEnabled: vi.fn(async (on: boolean) => void this.published.push(`microphone ${on ? 'on' : 'off'}`)),
    setCameraEnabled: vi.fn(async (on: boolean) => void this.published.push(`camera ${on ? 'on' : 'off'}`)),
    getTrackPublication: () => undefined,
  }
  setE2EEEnabled = vi.fn(async () => undefined)
  connect = vi.fn(async () => undefined)
  disconnect = vi.fn(async () => undefined)
  startAudio = vi.fn(async () => undefined)
  constructor(readonly options: { encryption: { keyProvider: ChatCallKeyProvider } }) {
    rooms.push(this)
  }
  on(event: string, f: Handler) {
    this.handlers.set(event, (this.handlers.get(event) ?? new Set()).add(f))
    return this
  }
  off(event: string, f: Handler) {
    this.handlers.get(event)?.delete(f)
    return this
  }
  emit(event: string, ...args: unknown[]) {
    for (const f of this.handlers.get(event) ?? []) f(...args)
  }
  /** LiveKit reports this browser's end-to-end encryption active. */
  encrypt() {
    this.isE2EEEnabled = true
    this.emit(RoomEvent.ParticipantEncryptionStatusChanged, true, this.localParticipant)
  }
}

// LiveKit's Room as the call drives it, made when the call makes one (a plain function, so `new` can call it).
vi.mock('livekit-client', async (actual) => ({
  ...(await actual<typeof import('livekit-client')>()),
  Room: function Room(o: FakeRoom['options']) {
    return new FakeRoom(o)
  },
}))

const key = Uint8Array.from({ length: 32 }, (_, i) => i * 7 + 1)
let asked: string[]

function fakeBff() {
  asked = []
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input)
    asked.push(`${init?.method ?? 'GET'} ${path}`)
    const call = { call_id: 'call_1', started_at: new Date().toISOString(), ended_at: null, answered: false }
    const body = path === '/api/chat/calls' ? { call, url: 'wss://calls.talyvor.com', token: 'lk_token', expires_at: '' } : { ...call, ended_at: new Date().toISOString() }
    return new Response(JSON.stringify(body), { status: path === '/api/chat/calls' ? 201 : 200, headers: { 'Content-Type': 'application/json' } })
  })
}

const device = { deviceId: 'dev_web', fetch: (path: string, init?: RequestInit) => fetch(path, init) } as unknown as ChatDeviceSession
const deps = { device: async () => device, keys: { epoch: async () => 1, key: async () => key } }
const worker = () => ({}) as Worker
const settle = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  rooms.length = 0
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('fetch', fakeBff())
})

afterEach(async () => {
  await currentCall()?.end()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('the call starts only once LiveKit reports it encrypted with the chat’s key; never reported, it ends unstarted', async () => {
  const call = placeCall('cp_dana', 'g_dana', 'voice', deps, worker)
  await vi.waitFor(() => expect(rooms[0]?.connect).toHaveBeenCalledWith('wss://calls.talyvor.com', 'lk_token'))
  const room = rooms[0]
  expect(asked).toContain('POST /api/chat/calls')
  expect(room.setE2EEEnabled).toHaveBeenCalledWith(true)
  // Connected, not yet encrypted: no chip, and nothing has left this browser.
  await settle()
  expect(call.view.encrypted).toBe(false)
  expect(room.published).toEqual([])

  room.encrypt()
  await vi.waitFor(() => expect(call.view.encrypted).toBe(true))
  await vi.waitFor(() => expect(room.published).toEqual(['microphone on']))
  await call.end()
  expect(room.disconnect).toHaveBeenCalled()
  expect(asked).toContain('POST /api/chat/calls/call_1/end')

  // A second call whose encryption LiveKit never reports: nothing is published and it ends at Lens, unstarted.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const never = placeCall('cp_dana', 'g_dana', 'video', deps, worker)
  await vi.waitFor(() => expect(rooms[1]?.connect).toHaveBeenCalled())
  await vi.advanceTimersByTimeAsync(ENCRYPTED_WITHIN_MS)
  await vi.waitFor(() => expect(never.view.ended).toBe(true))
  expect(never.view).toMatchObject({ encrypted: false, error: notEncryptedText })
  expect(rooms[1].published).toEqual([])
  expect(asked.filter((a) => a === 'POST /api/chat/calls/call_1/end')).toHaveLength(2)
})

it('the call’s key reaches LiveKit as the phone’s does: the frame key is PBKDF2 over the chat’s 32 bytes, as LiveKit’s native SDK derives it', async () => {
  placeCall('cp_dana', 'g_dana', 'voice', deps, worker)
  await vi.waitFor(() => expect(rooms[0]).toBeDefined())
  const [given] = rooms[0].options.encryption.keyProvider.getKeys()
  expect(given.key.algorithm.name).toBe('PBKDF2')
  expect(given.keyIndex).toBe(0)

  // What LiveKit's worker derives from what the browser gave it.
  const options = { sharedKey: true, ratchetSalt: 'LKFrameEncryptionKey', ratchetWindowSize: 0, failureTolerance: -1, keyringSize: 16, keySize: 128 } as KeyProviderOptions
  const { encryptionKey } = await deriveKeys(given.key, options)
  // What the phone's native frame cryptor derives from the same 32 bytes (webrtc-sdk's DeriveKeys: PBKDF2, SHA-256,
  // 100,000 rounds, LiveKit's salt, 128 bits): the default the phone's RNKeyProvider leaves in place.
  const material = await webcrypto.subtle.importKey('raw', key, 'PBKDF2', false, ['deriveBits'])
  const bits = await webcrypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode('LKFrameEncryptionKey'), iterations: 100_000, hash: 'SHA-256' }, material, 128)
  const phones = await webcrypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt'])

  const iv = new Uint8Array(12)
  const frame = new TextEncoder().encode('one frame of a call')
  const fromBrowser = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, encryptionKey, frame))
  const fromPhone = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, phones, frame))
  expect(fromBrowser).toEqual(fromPhone)
})
