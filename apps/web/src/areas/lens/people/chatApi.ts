import { ApiError } from '../../../lib/api'
import type { ChatDeviceSession } from './deviceSession'

// chatApi.ts — B68.56: what this browser's chat device says to Lens, through the BFF (apps/bff/chat_devices.go, the
// people and media routes of B68.75, and B68.55's pairing). Only public keys, key packages, MLS ciphertext and sealed
// media travel: the device's private keys never do. Bodies are never logged. A call naming this browser's device goes
// through its ChatDeviceSession (B50.75), which sends the device's session token Lens asks for since B50.73.

export class ChatApiError extends ApiError {
  constructor(
    status: number,
    path: string,
    readonly sentence: string,
  ) {
    super(status, path)
  }
}

async function call<T>(method: string, path: string, body?: unknown, device?: ChatDeviceSession): Promise<T> {
  const res = await (device ? device.fetch.bind(device) : fetch)(path, {
    method,
    headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) {
    let sentence = ''
    try {
      const said = (await res.json()) as { error?: unknown }
      if (typeof said.error === 'string') sentence = said.error
    } catch {
      // a body that is not JSON carries no sentence
    }
    throw new ChatApiError(res.status, path, sentence)
  }
  return (await res.json()) as T
}

async function bytes(device: ChatDeviceSession, method: string, path: string, body: Uint8Array | undefined, headers: Record<string, string>): Promise<Response> {
  const res = await device.fetch(path, { method, headers, body: body as Uint8Array<ArrayBuffer> | undefined })
  if (!res.ok) throw new ChatApiError(res.status, path, '')
  return res
}

const e = encodeURIComponent

export type ChatDevice = {
  id: string
  name: string
  kind: 'app' | 'web'
  signature_key: string
  credential: string
  added_at?: string
  revoked_at?: string | null
  key_packages_held: number
  has_last_resort: boolean
}
export type ChatPeerDevice = { device_id: string; ciphersuite: number; signature_key: string; credential: string; key_package?: string }
export type ChatPeople = { user_id: string; version: number; devices: ChatPeerDevice[] }
export type ChatPerson = { id: string; name: string; handle: string; identity_checked: boolean }
export type ChatContacts = { contacts: ChatPerson[] | null; asked_me: ChatPerson[] | null; asked: ChatPerson[] | null; blocked: ChatPerson[] | null }
export type ChatGroupMessage = { seq: number; epoch: number; kind: string; message: string; sent_at: string }
/** B68.57 — a call in one of the person's chats (Lens B68.49): its id, when it started and ended, whether anyone
 * answered. Lens keeps nothing more: not who called, not the chat's name. */
export type ChatCall = { call_id: string; started_at: string; ended_at: string | null; answered: boolean }
/** B68.57 — a call joined: the media server and this device's token for the call's one room, good for 60 seconds. */
export type ChatCallJoin = { call: ChatCall; url: string; token: string; expires_at: string }
/** B68.103 — who may ask an agent in a group (Lens B68.102): no one but its owner until an admin approves it. */
export type ChatWhoMayAsk = 'pending' | 'everyone' | 'owner'
export type ChatGroupAgent = { id: string; name: string; label: string; owner: string | null; owner_name: string; who_may_ask?: ChatWhoMayAsk }
/** One of a group's people, or its agent with its owner (Lens B68.37 and B68.39). */
export type ChatGroupPerson = { person: string | null; name?: string; handle?: string; agent?: ChatGroupAgent; role: 'admin' | 'member'; you?: boolean; since: string }
export type ChatGroup = { epoch: number; name: string | null; picture: string | null; people: ChatGroupPerson[] }
export type ChatWebPairing = { pairing_id: string; signature_key: string; device: string; where: string; asked_at: string; expires_at: string; status: 'waiting' | 'linked' | 'expired'; device_id?: string }

export const chatApi = {
  me: () => call<ChatPerson>('GET', '/api/chat/me'),
  contacts: () => call<ChatContacts>('GET', '/api/chat/contacts'),
  devices: async () => (await call<{ version: number; devices: ChatDevice[] | null }>('GET', '/api/chat/devices')).devices ?? [],
  revokeDevice: (id: string) => call<{ version: number }>('POST', `/api/chat/devices/${e(id)}/revoke`, {}),
  uploadKeyPackages: (id: string, keyPackages: string[]) => call<{ held: number }>('POST', `/api/chat/devices/${e(id)}/key-packages`, { key_packages: keyPackages }),
  peopleDevices: (person: string) => call<ChatPeople>('GET', `/api/chat/people/${e(person)}/devices`),
  claimKeyPackages: (person: string) => call<ChatPeople>('POST', `/api/chat/people/${e(person)}/key-packages/claim`, {}),
  createGroup: (device: ChatDeviceSession, group: string) => call<{ epoch: number }>('POST', '/api/chat/groups', { device_id: device.deviceId, group_id: group }, device),
  post: (device: ChatDeviceSession, group: string, message: string, welcome?: string, media?: string[]) =>
    call<{ seq: number; epoch: number }>(
      'POST',
      `/api/chat/groups/${e(group)}/messages`,
      {
        device_id: device.deviceId,
        message,
        ...(welcome ? { welcome } : {}),
        ...(media?.length ? { media } : {}),
      },
      device,
    ),
  messages: (device: ChatDeviceSession, group: string, after: number) =>
    call<{ epoch: number; messages: ChatGroupMessage[] | null; more: boolean }>(
      'GET',
      `/api/chat/groups/${e(group)}/messages?device_id=${e(device.deviceId)}&after=${after}`,
      undefined,
      device,
    ),
  welcomes: async (device: ChatDeviceSession, after: number) =>
    (await call<{ welcomes: { id: number; welcome: string; sent_at: string }[] | null }>('GET', `/api/chat/devices/${e(device.deviceId)}/welcomes?after=${after}`, undefined, device))
      .welcomes ?? [],
  // B68.57 — calls (the BFF's B68.82 routes): with calls off, Lens's 503 "Calls aren't on yet." comes through as it is.
  callsOn: () => call<{ on: boolean; url?: string; message?: string }>('GET', '/api/chat/calls'),
  startCall: (device: ChatDeviceSession, group: string) => call<ChatCallJoin>('POST', '/api/chat/calls', { device_id: device.deviceId, group_id: group }, device),
  joinCall: (device: ChatDeviceSession, callId: string) => call<ChatCallJoin>('POST', `/api/chat/calls/${e(callId)}/join`, { device_id: device.deviceId }, device),
  endCall: (device: ChatDeviceSession, callId: string) => call<ChatCall>('POST', `/api/chat/calls/${e(callId)}/end`, { device_id: device.deviceId }, device),
  groupCalls: async (device: ChatDeviceSession, group: string) =>
    (await call<{ calls: ChatCall[] | null }>('GET', `/api/chat/groups/${e(group)}/calls?device_id=${e(device.deviceId)}`, undefined, device)).calls ?? [],
  // B68.103 — a group's people with their roles, and an admin's choice of who may ask one of its agents.
  group: (device: ChatDeviceSession, group: string) => call<ChatGroup>('GET', `/api/chat/groups/${e(group)}?device_id=${e(device.deviceId)}`, undefined, device),
  setWhoMayAsk: (device: ChatDeviceSession, group: string, agent: string, whoMayAsk: ChatWhoMayAsk) =>
    call<{ agent_id: string; who_may_ask: ChatWhoMayAsk }>('PUT', `/api/chat/groups/${e(group)}/agents/${e(agent)}`, { device_id: device.deviceId, who_may_ask: whoMayAsk }, device),
  pair: (signatureKey: string, credential: string, ciphersuite: number) =>
    call<ChatWebPairing>('POST', '/api/chat/web-pairings', { ciphersuite, signature_key: signatureKey, credential }),
  pairing: (id: string) => call<ChatWebPairing>('GET', `/api/chat/web-pairings/${e(id)}`),
  uploadMedia: async (device: ChatDeviceSession, sealed: Uint8Array) =>
    (await (await bytes(device, 'POST', `/api/chat/media?device_id=${e(device.deviceId)}`, sealed, { Accept: 'application/json', 'Content-Type': 'application/octet-stream' })).json()) as {
      id: string
      token: string
      bytes: number
    },
  media: async (device: ChatDeviceSession, id: string, token: string) =>
    new Uint8Array(await (await bytes(device, 'GET', `/api/chat/media/${e(id)}?device_id=${e(device.deviceId)}`, undefined, { Accept: 'application/octet-stream', 'Chat-Media-Token': token })).arrayBuffer()),
}
