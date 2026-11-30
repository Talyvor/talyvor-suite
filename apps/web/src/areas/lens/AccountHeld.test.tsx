import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'

// B30.150 — while Lens holds the account for review (B30.149), every page says one calm sentence and the money actions
// are greyed out with it as their reason. Reading still works, an account that is not held is unchanged, and nothing on
// the page names sanctions, a list or a match.

const SENTENCE = 'We’re checking a few details on your account. We’ll be in touch.'
const HELD = { account_type: 'business', money_kind: 'hybrid', under_review: true, notice: SENTENCE }
const NOT_HELD = { account_type: 'business', money_kind: 'hybrid' }

async function at(address: string, account: object) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  populatedBff((impl) => vi.spyOn(globalThis, 'fetch').mockImplementation(impl as never), { '/api/workspace/account': account })
  window.history.pushState({}, '', address)
  render(<App />)
  await screen.findByRole('navigation', { name: /sections/i })
  await settleQueries(queryClient, waitFor)
  return document.querySelector('main') as HTMLElement
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe('an account held for review', () => {
  it('Home: the sentence on the page, and Pay and Add money greyed out with it as their reason', async () => {
    const main = await at('/money', HELD)
    expect(screen.getByTestId('account-held').textContent).toBe(SENTENCE)
    for (const name of ['Pay', 'Add money']) {
      expect(within(main).queryByRole('link', { name })).toBeNull()
      const button = within(main).getByRole('button', { name })
      expect(button).toBeDisabled()
      expect(button).toHaveAccessibleDescription(SENTENCE)
    }
    // Reading still works: the balances are on the page.
    await waitFor(() => expect(within(main).getByTestId('home-total').textContent).toMatch(/\d/))
    expect(document.body.textContent).not.toMatch(/sanction/i)
  })

  it('Pay: Send is greyed out with the sentence', async () => {
    const main = await at('/money/pay', HELD)
    const send = within(main).getByRole('button', { name: /^Send/ })
    expect(send).toBeDisabled()
    expect(send).toHaveAccessibleDescription(SENTENCE)
    expect(document.body.textContent).not.toMatch(/sanction/i)
  })

  it('Wallets: a link asking for Add money opens nothing, and the actions are greyed out', async () => {
    const main = await at('/money/wallets?do=top-up', HELD)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(main).getByRole('button', { name: 'Add money' })).toBeDisabled()
    expect(within(main).queryByTestId('wallets-actions')).toBeNull()
  })
})

// B57.250 — drawn in Pocket: the notice in the frame the reference draws Every agent is paused in (pocket.css .killbar:
// 14px above and below, 18px before, 16px after, the page's 18px under it) in the calm colours of its notes (.note2),
// and the reason under Home's greyed actions starting where the actions start.
describe('an account held for review, drawn in Pocket', () => {
  it('the notice sits in the paused notice’s frame, in calm colours', async () => {
    await at('/money', HELD)
    const notice = screen.getByTestId('account-held')
    for (const frame of ['mb-4.5', 'rounded-inset', 'py-3.5', 'pl-4.5', 'pr-4', 'bg-cloud-2']) expect(notice).toHaveClass(frame)
    expect(notice.className).not.toMatch(/danger|tangerine/)
    expect(notice.querySelector('svg')).toHaveClass('text-ink-2')
  })

  it('Home: the reason under the greyed actions starts where they start', async () => {
    const main = await at('/money', HELD)
    const reason = within(main).getAllByText(SENTENCE).find((p) => p.closest('[data-testid="account-held"]') === null)!
    const block = reason.parentElement!
    expect(block).toHaveClass('justify-items-start')
    expect(block.className).not.toMatch(/justify-items-end/)
  })
})

describe('an account that is not held', () => {
  it('Home is unchanged: no sentence, and Pay and Add money are links', async () => {
    const main = await at('/money', NOT_HELD)
    expect(screen.queryByTestId('account-held')).toBeNull()
    expect(within(main).getByRole('link', { name: 'Pay' })).toHaveAttribute('href', '/money/pay')
    expect(within(main).getByRole('link', { name: 'Add money' })).toBeInTheDocument()
    expect(document.body.textContent).not.toContain(SENTENCE)
  })
})
