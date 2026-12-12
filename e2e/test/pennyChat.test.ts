import { describe, expect, it } from 'vitest'
import { pennyChatFaults } from '../src/scenarios.ts'

describe("penny-chat reads /marketing's Penny (B70.5)", () => {
  const good = { width: 1440, pageBefore: 4210, pageAfter: 4210, pageWheeled: 4210, pieces: 16, scrolled: true, lastInside: true, faceId: true, balance: '$186.00' }

  it('passes a chat that scrolls inside itself with the page still, and approves with Face ID', () => {
    expect(pennyChatFaults(good)).toEqual([])
    expect(pennyChatFaults({ ...good, width: 390, pageBefore: 6120, pageAfter: 6120, pageWheeled: 6120 })).toEqual([])
  })

  it('names a page that scrolls with the chat, a chat that grows or stands still, and an approval without Face ID', () => {
    expect(pennyChatFaults({ ...good, width: 390, pageAfter: 4600, pageWheeled: 3900, pieces: 24, scrolled: false, lastInside: false, faceId: false, balance: '$366.00' })).toEqual([
      '390px: the page scrolled from 4210 to 4600 while the chat did',
      '390px: a wheel over the chat scrolled the page to 3900',
      '390px: the chat holds 24 pieces, not its last 16',
      '390px: the chat did not scroll inside itself',
      '390px: the newest piece is not in view at the bottom of the chat',
      '390px: Approve showed no Face ID over the chat',
      '390px: the balance reads $366.00 after $34 paid and $180 approved, not $186.00',
    ])
  })
})
