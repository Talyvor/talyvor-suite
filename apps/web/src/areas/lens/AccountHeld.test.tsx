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
    const main = await at('/', HELD)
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

describe('an account that is not held', () => {
  it('Home is unchanged: no sentence, and Pay and Add money are links', async () => {
    const main = await at('/', NOT_HELD)
    expect(screen.queryByTestId('account-held')).toBeNull()
    expect(within(main).getByRole('link', { name: 'Pay' })).toHaveAttribute('href', '/money/pay')
    expect(within(main).getByRole('link', { name: 'Add money' })).toBeInTheDocument()
    expect(document.body.textContent).not.toContain(SENTENCE)
  })
})
