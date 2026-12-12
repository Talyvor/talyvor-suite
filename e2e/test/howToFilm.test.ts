import { describe, expect, it } from 'vitest'
import { howToFilmFaults } from '../src/scenarios.ts'

const TIMES = [0, 12.5, 25.8, 37.9, 45.7]

describe("how-to-film reads /marketing's how-to film (B70.4)", () => {
  it('passes a film that each step seeks to its time and plays, with a 206 for a Range request', () => {
    const steps = TIMES.map((want) => ({ want, t: want + 0.9, paused: false, on: true }))
    expect(howToFilmFaults({ width: 1440, steps, range: 206 })).toEqual([])
  })

  it('names a step that does not seek, a film that does not play, a step left closed, and an origin that ignores Range', () => {
    const steps = TIMES.map((want) => ({ want, t: want + 0.9, paused: false, on: true }))
    steps[2] = { want: 25.8, t: 0.9, paused: true, on: false }
    expect(howToFilmFaults({ width: 390, steps, range: 200 })).toEqual([
      '390px: step 3 left the film at 0.9 s, not 25.8 s',
      '390px: step 3 did not play the film',
      '390px: step 3 is not the open step after its press',
      '390px: a Range request for the film answered 200, not 206',
    ])
  })
})
