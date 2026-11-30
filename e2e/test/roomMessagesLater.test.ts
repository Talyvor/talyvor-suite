import { describe, expect, it } from 'vitest'
import { MESSAGES_LATER, notMessagesLater, roomMessagesSwitch, toolSaysMessagesLater } from '../src/roomMessagesLater.ts'

// B17.606 — the one switch the room scenarios read from Lens's answer to their first post, and the 403 check.

const lens403 = JSON.stringify({ code: 'ROOM_MESSAGES_LATER', error: MESSAGES_LATER })

describe('Room messages off until encrypted groups (B17.606)', () => {
  it("reads 'off' from Lens's 403 ROOM_MESSAGES_LATER, or the app's relay of its words, and 'on' from any other answer", () => {
    expect(roomMessagesSwitch(403, lens403)).toBe('off')
    expect(roomMessagesSwitch(403, JSON.stringify({ error: MESSAGES_LATER }))).toBe('off')
    expect(roomMessagesSwitch(201, JSON.stringify({ id: 'msg_1' }))).toBe('on')
    expect(roomMessagesSwitch(403, JSON.stringify({ error: 'rooms: not allowed: join the room to post in it' }))).toBe('on')
    expect(roomMessagesSwitch(429, lens403)).toBe('on')
  })

  it("passes only Lens's exact code and words; through the app, its words without the code", () => {
    expect(notMessagesLater(403, lens403)).toBeUndefined()
    expect(notMessagesLater(403, JSON.stringify({ error: MESSAGES_LATER }), 'app')).toBeUndefined()
    expect(notMessagesLater(403, JSON.stringify({ error: MESSAGES_LATER }))).toMatch(/^answered 403 .*, not 403 \{"code":"ROOM_MESSAGES_LATER"/)
    expect(notMessagesLater(403, JSON.stringify({ code: 'ROOM_MESSAGES_LATER', error: 'Messages come later.' }))).toMatch(/not 403/)
    expect(notMessagesLater(200, lens403)).toMatch(/^answered 200/)
  })

  it("reads room_post's refusal over MCP by its words", () => {
    expect(toolSaysMessagesLater(true, `rooms: not allowed: ${MESSAGES_LATER}`)).toBe(true)
    expect(toolSaysMessagesLater(false, MESSAGES_LATER)).toBe(false)
    expect(toolSaysMessagesLater(true, 'rooms: not allowed: this agent is not in the room')).toBe(false)
  })
})
