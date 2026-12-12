import { describe, expect, it } from 'vitest'
import { chatTourFaults } from '../src/scenarios.ts'

describe("chat-tour reads /marketing's chat tour (B70.2)", () => {
  it('passes the tour index.html draws, beside the picture at 1440 and one step under five numbers at 390', () => {
    expect(chatTourFaults({ width: 1440, first: 0, alone: 1, held: 1, pressed: 2, numbers: 0, steps: 5 })).toEqual([])
    expect(chatTourFaults({ width: 390, first: 0, alone: 1, held: 1, pressed: 2, numbers: 5, steps: 1 })).toEqual([])
  })

  it('names a tour that stands still, moves under the pointer, ignores the picture, or keeps the wide layout on a phone', () => {
    expect(chatTourFaults({ width: 390, first: 0, alone: 0, held: 1, pressed: 1, numbers: 0, steps: 5 })).toEqual([
      '390px: after 6 s on screen it shows step 1, not step 2',
      '390px: it moved on with the pointer on it (step 1 to 2)',
      '390px: a press on the picture opened step 2, not step 3',
      '390px: 0 number buttons show, not 5',
      '390px: 5 steps show, not 1',
    ])
  })
})
