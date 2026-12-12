import { describe, expect, it } from 'vitest'
import { servicesPlansFaults } from '../src/scenarios.ts'

describe("services-plans reads /marketing's Services and Plans (B70.6)", () => {
  it('passes four columns at 1440, two at 800 and one snapping row at 375, with the page still', () => {
    expect(servicesPlansFaults({ width: 1440, inRow: 4, scrolls: false, snaps: false, pageSideways: false })).toEqual([])
    expect(servicesPlansFaults({ width: 800, inRow: 2, scrolls: false, snaps: false, pageSideways: false })).toEqual([])
    expect(servicesPlansFaults({ width: 375, inRow: 4, scrolls: true, snaps: true, pageSideways: false })).toEqual([])
  })

  it('names the wrong column count, a row that does not scroll or snap, and a page that scrolls sideways', () => {
    expect(servicesPlansFaults({ width: 800, inRow: 4, scrolls: true, snaps: false, pageSideways: false })).toEqual([
      '800px: 4 pictures side by side, not 2',
      '800px: the pictures scroll sideways instead of sitting in columns',
    ])
    expect(servicesPlansFaults({ width: 375, inRow: 2, scrolls: false, snaps: false, pageSideways: true })).toEqual([
      '375px: 2 pictures side by side, not 4',
      '375px: the row does not scroll inside itself',
      '375px: the row does not snap to a picture',
      '375px: the page scrolls sideways',
    ])
  })
})
