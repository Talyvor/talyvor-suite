import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from './App'
import { populatedBff, settleQueries } from './populatedBff'

// B68.7 — Talyvor Chat Phase 1 (talyvor-chat CHAT-DESIGN.md 1): four entries in place of seven, Chats first. The first
// screen after the passcode is Chats, Home is Money as it was, and every address the old sidebar had still lands: /agents
// opens Chats with the Agents filter, /approvals opens Chats, /pay opens Pay with a way back, and Activity opens from
// Money's Latest. The top bar keeps search, Sandbox and Pause every agent, with no avatar and no Help button.

async function at(address: string) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  populatedBff((impl) => vi.spyOn(globalThis, 'fetch').mockImplementation(impl as never))
  window.history.pushState({}, '', address)
  render(<App />)
  const nav = await screen.findByRole('navigation', { name: 'Sections' })
  await settleQueries(queryClient, waitFor)
  return { nav, main: screen.getByRole('main') }
}

const h1 = () => screen.getByRole('heading', { level: 1 }).textContent

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe('the rail of four (B68.7)', () => {
  it('is Chats, Money, Cards and Settings, each a link, with the requests waiting counted on Chats', async () => {
    const { nav } = await at('/chats')
    const entries = within(nav)
      .getAllByRole('link')
      .filter((a) => a.querySelector('svg') && !['/privacy', '/terms'].includes(a.getAttribute('href') ?? ''))
      .filter((a) => a.getAttribute('aria-label') === null)
    expect(entries.map((a) => [a.querySelector('.truncate')?.textContent, a.getAttribute('href')])).toEqual([
      ['Chats', '/chats'],
      ['Money', '/money'],
      ['Cards', '/cards'],
      ['Settings', '/settings'],
    ])
    expect(within(nav).getByRole('link', { name: /^Chats \d+ waiting$/ }).getAttribute('aria-current')).toBe('page')
    expect(within(nav).getByRole('link', { name: 'Talyvor, Chats' }).getAttribute('href')).toBe('/chats')
  })

  it('the top bar keeps search and Pause every agent, and has no avatar and no Help button', async () => {
    await at('/money')
    const bar = screen.getByRole('banner')
    expect(within(bar).getByRole('button', { name: /^Search/ })).toBeTruthy()
    expect(within(bar).getByRole('button', { name: /Pause every agent/ })).toBeTruthy()
    expect(within(bar).queryByRole('link', { name: 'Settings and sign out' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Help' })).toBeNull()
  })

  it('/ opens Chats, the first screen after the passcode', async () => {
    await at('/')
    await waitFor(() => expect(window.location.pathname).toBe('/chats'))
    expect(h1()).toBe('Chats')
    expect(document.title).toBe('Chats | Talyvor')
  })

  it('/approvals opens Chats, with what waits for your yes first', async () => {
    const { main } = await at('/approvals')
    await waitFor(() => expect(window.location.pathname).toBe('/chats'))
    expect(h1()).toBe('Chats')
    expect(within(main).getByRole('group', { name: 'Waiting for you' })).toBeTruthy()
  })

  it('/approvals#approval-<id>, the address a notification opens, opens that request over Chats', async () => {
    await at('/approvals#approval-apr_1')
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe('/chats?approval=apr_1'))
    expect(await screen.findByRole('dialog', { name: /wants to (pay|use)/ })).toBeTruthy()
  })

  it('/agents opens Chats with the Agents filter: the agents alone', async () => {
    const { main } = await at('/agents')
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe('/chats?filter=agents'))
    expect(h1()).toBe('Chats')
    expect(within(main).getByTestId('agents-totals')).toBeTruthy()
    expect(within(main).queryByRole('group', { name: 'Waiting for you' })).toBeNull()
  })

  it('/pay opens Pay, with a Back to Money', async () => {
    const { main } = await at('/pay')
    await waitFor(() => expect(window.location.pathname).toBe('/money/pay'))
    expect(h1()).toBe('Pay')
    fireEvent.click(screen.getByTestId('back-to-money'))
    await waitFor(() => expect(window.location.pathname).toBe('/money'))
    expect(main).toBeTruthy()
  })

  it('Money is Home as it was, and its Latest’s See all opens Activity', async () => {
    const { nav, main } = await at('/money')
    expect(h1()).toBe('Money')
    expect(within(nav).getByRole('link', { name: 'Money' }).getAttribute('aria-current')).toBe('page')
    expect(within(main).getByTestId('home-status')).toBeTruthy()
    fireEvent.click(within(within(main).getByTestId('money-latest')).getByRole('link', { name: 'See all' }))
    await waitFor(() => expect(window.location.pathname).toBe('/activity'))
    expect(within(nav).getByRole('link', { name: 'Money' }).getAttribute('aria-current')).toBe('page')
  })

  it('the account’s round picture opens Your accounts over the page', async () => {
    const { nav } = await at('/money')
    fireEvent.click(await within(nav).findByRole('link', { name: /^Switch account\. / }))
    expect(await screen.findByRole('dialog', { name: 'Your accounts' })).toBeTruthy()
  })

  it('B61.159’s line is gone from Money and from the agents', async () => {
    await at('/money')
    expect(screen.queryByText(/Your agents work from the AI assistant you already use/)).toBeNull()
    cleanup()
    queryClient.clear()
    await at('/chats?filter=agents')
    expect(screen.queryByText(/Your agents work from the AI assistant you already use/)).toBeNull()
  })
})
