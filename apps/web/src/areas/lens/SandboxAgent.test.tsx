import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'

// B28.75 — Sandbox agent on /agents: the currency and the amount, one click, and Lens (B28.345, through the BFF) makes an
// agent marked sandbox holding that much Sandbox money; the page opens on it, and its card wears the Sandbox label. Lens
// proves the ledger side (every posting test, the live balance unchanged); the screen sends exactly what it needs.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function mockBff() {
  const posts: Array<{ path: string; body: unknown; key: string | null }> = []
  let made = false
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input)
    if (init?.method === 'POST') posts.push({ path, body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') })
    if (path === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (path === '/api/workspace/account') return json({ account_type: 'business', money_kind: 'hybrid' })
    const live = { id: 'agt_1', name: 'Researcher', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-11-28T09:00:00Z' }
    const sandbox = { id: 'agt_sbx', name: 'Sandbox agent', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-11-29T09:00:00Z', sandbox: true }
    if (path === '/api/agents')
      return json({ workspace_balance_ulxc: 0, allocated_ulxc: 0, unallocated_ulxc: 0, spent_ulxc: 0, agents: made ? [live, sandbox] : [live] })
    if (path === '/api/money/sandbox-agent') {
      made = true
      return json({ agent: sandbox, account: { id: 'macc_sbx', agent_id: 'agt_sbx', currency: 'EUR', purpose: 'agent', status: 'open', name: 'Sandbox agent', balance_minor: 2500 } }, 201)
    }
    if (path === '/api/agents/approvals') return json({ approvals: [] })
    return new Response('null', { status: 404 })
  })
  return posts
}

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/money')
})

describe('B28.75 — Sandbox agent', () => {
  it('B57.242 — is drawn in Pocket: an icon on its button, the currency as a row of tabs, the lead in the dialog’s own type', async () => {
    mockBff()
    window.history.pushState({}, '', '/agents')
    render(<App />)
    const button = await screen.findByRole('button', { name: 'Sandbox agent' })
    expect(button.querySelector('svg')).not.toBeNull()
    fireEvent.click(button)
    const dialog = await screen.findByTestId('sandbox-agent')
    const currencies = within(dialog).getByRole('tablist', { name: 'Currency' })
    expect(within(currencies).getAllByRole('tab').map((t) => t.textContent)).toEqual(['GBP', 'EUR', 'USD'])
    expect(within(currencies).getByRole('tab', { name: 'GBP' }).getAttribute('aria-selected')).toBe('true')
    expect(within(dialog).queryByRole('combobox')).toBeNull()
    expect(within(dialog).getByText(/^An agent of your own, marked Sandbox\./).className).not.toMatch(/text-body/)
    // Until an amount is typed, Make sandbox agent says why it waits.
    expect(screen.getByTestId('sandbox-agent-make')).toHaveAccessibleDescription('Type an amount first')
  })

  it('makes an agent holding the typed amount of Sandbox money in the chosen currency, once under one key, and opens it', async () => {
    const posts = mockBff()
    window.history.pushState({}, '', '/agents')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sandbox agent' }))
    const dialog = await screen.findByTestId('sandbox-agent')
    fireEvent.click(within(within(dialog).getByRole('tablist', { name: 'Currency' })).getByRole('tab', { name: 'EUR' }))
    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '25' } })
    fireEvent.click(screen.getByTestId('sandbox-agent-make'))
    await waitFor(() => expect(window.location.pathname).toBe('/agents/agt_sbx'))
    const sent = posts.filter((p) => p.path === '/api/money/sandbox-agent')
    expect(sent).toHaveLength(1)
    expect(sent[0].body).toEqual({ currency: 'EUR', amount_minor: 2500 })
    expect(sent[0].key).toBeTruthy()
  })

  it('marks a sandbox agent’s card Sandbox, and no other card', async () => {
    mockBff()
    window.history.pushState({}, '', '/agents')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sandbox agent' }))
    fireEvent.change(within(await screen.findByTestId('sandbox-agent')).getByLabelText('Amount'), { target: { value: '10' } })
    fireEvent.click(screen.getByTestId('sandbox-agent-make'))
    await waitFor(() => expect(window.location.pathname).toBe('/agents/agt_sbx'))
    window.history.pushState({}, '', '/agents')
    window.dispatchEvent(new PopStateEvent('popstate'))
    const card = await screen.findByTestId('agent-card-agt_sbx')
    // B57.242 — in the card's top row, beside its face and switch, as Pocket's card tile draws Sandbox.
    expect(within(card).getByTestId('agent-card-top-agt_sbx').querySelector('[data-status-label="sandbox"]')).not.toBeNull()
    expect((await screen.findByTestId('agent-card-agt_1')).querySelector('[data-status-label]')).toBeNull()
  })
})
