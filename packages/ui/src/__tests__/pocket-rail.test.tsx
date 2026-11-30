import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Icon, Shell, pocketFocusRing } from '../pocket'

afterEach(cleanup)

// B68.7 — Talyvor Chat Phase 1 (talyvor-chat CHAT-DESIGN.md 1): the 232 sidebar becomes the rail of four, 84 wide, its
// entries centred; and Money's wallet is drawn as the design draws it.
describe('the Shell’s rail (B68.7)', () => {
  const shell = (rail: boolean) => (
    <div data-design="pocket">
      <Shell rail={rail} sidebar={<a href="/chats" className={pocketFocusRing}>Chats</a>} bar={<span>Bar</span>}>
        <p>Page</p>
      </Shell>
    </div>
  )

  it('is 84 wide with its entries centred, where the sidebar was 232', () => {
    const { container, rerender } = render(shell(true))
    const aside = container.querySelector('aside')!
    expect(aside).toHaveClass('w-21')
    expect(aside).not.toHaveClass('w-58')
    expect(aside.firstElementChild).toHaveClass('items-center')
    rerender(shell(false))
    expect(container.querySelector('aside')).toHaveClass('w-58')
  })

  it('draws the wallet icon', () => {
    const { container } = render(<Icon name="wallet" />)
    expect(container.querySelectorAll('svg path, svg rect')).toHaveLength(3)
  })
})
