import { fireEvent, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { expect, it, vi } from 'vitest'

import { Story } from '../../scripts/pocket/story/Specimens'
import { pressAll } from './pressEverything'

// B57.4 — pressEverything on the story page: every control Pocket's components draw does something, in both themes,
// and the disabled ones say why.
//
// B54.47 — in four parts, every fourth control each: each control is pressed on a fresh render of the whole page, so the
// one walk grew past vitest's 5 s on a loaded CI runner. The parts together press every control; the floor counts them.
const PARTS = 4
let pressed = 0
it.each([0, 1, 2, 3])('every control on the story page does something (part %i of 4)', async (part) => {
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
  const report = await pressAll(
    async () => {
      window.history.pushState({}, '', '/__pocket-story/')
      render(createElement(Story))
    },
    () => 0,
    (i) => i % PARTS === part,
  )
  expect(report.dead).toEqual([])
  pressed += report.pressed
})

it('the four parts pressed every kind of control on the story page', () => {
  // Two of each per theme at least: the buttons, the tabs, the switch, the links and the copy.
  expect(pressed).toBeGreaterThanOrEqual(26)
})

// B57.5 — and with each of the reference's dialogs open over it: its close x, cancel or decline, the act and the scrim.
it.each([
  ['Move LXC', ['Close', 'Cancel', 'Fund Research with $100.00']],
  ['Void', ['Close', 'Keep it', 'Void it']],
  ['Approving Acme Hosting', ['Close', 'Approve with your passkey', 'Decline']],
])('every control in the dialog %s opens does something', async (opener, inside) => {
  const report = await pressAll(
    async () => {
      window.history.pushState({}, '', '/__pocket-story/')
      render(createElement(Story))
      fireEvent.click(screen.getByRole('button', { name: opener }))
      for (const name of inside) expect(within(screen.getByRole('dialog')).getByRole('button', { name })).toBeInTheDocument()
    },
    () => 0,
  )
  expect(report.dead).toEqual([])
})
