// B17.606 — Room messages are off in Lens until encrypted groups (Lens B68.12, LENS_ROOM_MESSAGES, off by default): a
// post, edit or delete answers 403 {"code":"ROOM_MESSAGES_LATER","error":"Messages in Rooms come with encrypted groups."},
// a read is an empty page, the event stream carries no message, room_post over MCP is isError with those words and
// room_messages an empty page. Room tasks, the wallet, runs, prizes and invites are unchanged.
//
// The one switch: each scenario that posts a room message reads Lens's answer to its first post. 'off' takes the 403
// path (the code and the words exactly, every read empty); 'on' takes today's message checks unchanged, so Phase 3
// (B68.40) turns them back on by turning Lens's switch on, with nothing to change here.

import type { LensClient, SyntheticUser } from './lens.ts'

export const MESSAGES_LATER_CODE = 'ROOM_MESSAGES_LATER'
export const MESSAGES_LATER = 'Messages in Rooms come with encrypted groups.'

export type RoomMessagesSwitch = 'on' | 'off'

function parsed(text: string): { code?: unknown; error?: unknown } {
  try {
    const v = JSON.parse(text) as unknown
    return typeof v === 'object' && v !== null ? v : {}
  } catch {
    return {}
  }
}

/**
 * 'off' when `status` and `text` are a 403 that says Room messages wait for encrypted groups — Lens's code, or the app's
 * relay of its words — and 'on' for any other answer, which the scenario's own message checks then judge.
 */
export function roomMessagesSwitch(status: number, text: string): RoomMessagesSwitch {
  if (status !== 403) return 'on'
  const b = parsed(text)
  return b.code === MESSAGES_LATER_CODE || b.error === MESSAGES_LATER ? 'off' : 'on'
}

/**
 * Why an answer is not exactly Lens's 403 ROOM_MESSAGES_LATER, or undefined when it is. `via: 'app'` is the app's
 * /api/rooms relay, which passes on Lens's words as {"error"} and not its code.
 */
export function notMessagesLater(status: number, text: string, via: 'lens' | 'app' = 'lens'): string | undefined {
  const b = parsed(text)
  const want = via === 'lens' ? `403 {"code":"${MESSAGES_LATER_CODE}","error":"${MESSAGES_LATER}"}` : `403 {"error":"${MESSAGES_LATER}"}`
  if (status !== 403 || b.error !== MESSAGES_LATER || (via === 'lens' && b.code !== MESSAGES_LATER_CODE)) return `answered ${status} ${text.slice(0, 300)}, not ${want}`
  return undefined
}

/** Whether an MCP tool's refusal is Lens's room_post while Room messages are off: isError carrying the words. */
export function toolSaysMessagesLater(refused: boolean, text: string): boolean {
  return refused && text.includes(MESSAGES_LATER)
}

/**
 * Lens's answer to `who` posting `body` in room `roomID`, and the switch it shows. For a scenario whose first room post
 * is not otherwise one of its checks: on, the message is an ordinary text message the scenario's other reads filter out.
 */
export async function probeRoomMessages(lens: LensClient, who: SyntheticUser, roomID: string, body: string): Promise<{ switch: RoomMessagesSwitch; status: number; text: string }> {
  const r = await lens.as(who.token, 'POST', `/v1/rooms/${encodeURIComponent(roomID)}/messages`, { body })
  return { switch: roomMessagesSwitch(r.status, r.text), status: r.status, text: r.text.slice(0, 400) }
}
