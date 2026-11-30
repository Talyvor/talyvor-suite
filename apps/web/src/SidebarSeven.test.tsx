import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from './App'
import { populatedBff, settleQueries } from './populatedBff'
import { areaSource } from './lib/workspaceAreas'

// B61.3 — the sidebar is the approved seven (launch-pack DESIGN.md W2), on either type of account, and every page that
// left it opens from where a person looks for it: Activity's tabs, Pay's Invoices tab on a Business, and Settings' Plan
// and (on a Business) Developers rows. Spend and routing and the Try pages are the old gateway's. B57.171 — the rows in
// Pocket Live's words: Activity's All first, Pay's every page the account has, Plan's line and Developer tools.
//
// B68.7 — the seven became the rail of four, Chats first (talyvor-chat CHAT-DESIGN.md 1): Agents and Approvals are in
// Chats, Pay and Activity open from Money. The file keeps its name; the list it pins is the four.

const FOUR = ['Chats', 'Money', 'Cards', 'Settings']

async function at(address: string, account_type: 'business' | 'personal') {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  populatedBff((impl) => vi.spyOn(globalThis, 'fetch').mockImplementation(impl as never), {
    '/api/workspace/account': { account_type, money_kind: 'hybrid' },
  })
  window.history.pushState({}, '', address)
  render(<App />)
  const nav = await screen.findByRole('navigation', { name: 'Sections' })
  await settleQueries(queryClient, waitFor)
  return { nav, main: document.querySelector('main') as HTMLElement }
}

const rows = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole('link')
    .filter((a) => a.getAttribute('aria-label') === null && !['/privacy', '/terms'].includes(a.getAttribute('href') ?? ''))
    .map((a) => (a.querySelector('.truncate')?.textContent ?? '').trim())

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe.each(['business', 'personal'] as const)('a %s account', (type) => {
  const business = type === 'business'

  it('the sidebar is exactly the four, in order', async () => {
    const { nav } = await at('/chats', type)
    expect(rows(nav)).toEqual(FOUR)
  })

  it('Activity opens Spending, Budgets, Subscriptions and Statements as its tabs, All first', async () => {
    const { main } = await at('/activity', type)
    const tabs = within(main).getByRole('tablist', { name: 'Activity' })
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['All', 'Spending', 'Budgets', 'Subscriptions', 'Statements'])
    for (const [tab, path] of [['Spending', '/money/spending'], ['Budgets', '/money/budgets'], ['Subscriptions', '/money/subscriptions'], ['Statements', '/statements'], ['All', '/activity']]) {
      fireEvent.click(within(screen.getByRole('tablist', { name: 'Activity' })).getByRole('tab', { name: tab }))
      await waitFor(() => expect(window.location.pathname).toBe(path))
      expect(within(screen.getByRole('tablist', { name: 'Activity' })).getByRole('tab', { name: tab }).getAttribute('aria-selected')).toBe('true')
    }
  })

  it('Pay’s tabs are every page the account has, Invoices and Payout batches only on a Business', async () => {
    const { main } = await at('/money/pay', type)
    const tabs = within(main).getByRole('tablist', { name: 'Pay' })
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(
      business
        ? ['One payment', 'Invoices', 'Instant transfer', 'Standing orders', 'Mandates', 'Payout batches']
        : ['One payment', 'Instant transfer', 'Standing orders', 'Mandates'],
    )
    const pages = [
      ...(business ? [['Invoices', '/money/invoices']] : []),
      ['Instant transfer', '/money/pay/instant-transfer'],
      ['Standing orders', '/money/pay/standing-orders'],
      ['Mandates', '/money/pay/mandates'],
      ...(business ? [['Payout batches', '/money/pay/bulk-payouts']] : []),
      ['One payment', '/money/pay'],
    ]
    for (const [tab, path] of pages) {
      fireEvent.click(within(screen.getByRole('tablist', { name: 'Pay' })).getByRole('tab', { name: tab }))
      await waitFor(() => expect(window.location.pathname).toBe(path))
      expect(within(screen.getByRole('tablist', { name: 'Pay' })).getByRole('tab', { name: tab }).getAttribute('aria-selected')).toBe('true')
    }
  })

  it('Settings has Plan, and Developer tools last only on a Business account', async () => {
    const { main } = await at('/settings', type)
    const pages = within(main).getByRole('navigation', { name: 'Settings pages' })
    expect(within(pages).getByRole('link', { name: /^Plan/ }).getAttribute('href')).toBe('/billing')
    expect(within(pages).getByRole('link', { name: /^Plan/ }).textContent).toBe('PlanWhat you have and what it costs')
    expect(within(pages).queryByRole('link', { name: /^Billing/ })).toBeNull()
    const links = within(pages).getAllByRole('link')
    const developers = within(pages).queryByRole('link', { name: /^Developer tools/ })
    expect(developers !== null).toBe(business)
    if (business) {
      expect(links[links.length - 1]).toBe(developers)
      expect(developers!.getAttribute('href')).toBe('/setup')
      expect(developers!.textContent).toBe('Developer toolsAPI keys, connect an agent')
    }
  })

  it('the command palette finds each moved page under its new place', async () => {
    await at('/chats', type)
    fireEvent.click(screen.getByRole('button', { name: 'Search agents, payees, bills… or type a command' }))
    const options = within(screen.getByRole('listbox', { name: 'Commands' }))
      .queryAllByRole('option')
      .map((o) => (o.textContent ?? '').trim())
    expect(options).toContain('Statements · in Activity')
    expect(options).toContain('Plan · in Settings')
    expect(options.includes('Invoices · in Pay')).toBe(business)
    expect(options.includes('API keys · in Settings')).toBe(business)
  })
})

describe('the old gateway (B61.3)', () => {
  // B68.7 — the first screen is Chats, so the area redirect's "/" ends there.
  it('Spend and routing and the Try pages open Chats, with nothing linking them', async () => {
    areaSource.read = () => Promise.resolve([])
    areaSource.initial = []
    for (const path of ['/spend', '/features/try/tare', '/features/try/conversion']) {
      const { nav } = await at(path, 'business')
      await waitFor(() => expect(window.location.pathname).toBe('/chats'))
      expect(within(nav).queryAllByRole('link').map((a) => a.getAttribute('href'))).not.toContain('/spend')
      cleanup()
      queryClient.clear()
      vi.restoreAllMocks()
    }
    const { main } = await at('/setup', 'business')
    expect(within(within(main).getByRole('tablist', { name: 'Developers' })).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Connect an agent', 'API keys'])
  })
})
