import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../App'
import { agentSummaryOf } from '../test/agentSummary'

// B57.124 — editing an agent shows the helper it wears and keeps its colour unless the owner picks another.
// B61.143 — the old agent view's create form is no longer drawn under an agent's page; New agent on /agents is its own.

const M = 1_000_000

function mockBff(existing?: { name: string; colour: string }) {
  const agents: Array<Record<string, unknown>> = []
  const sent: Array<{ method: string; url: string; body: Record<string, unknown> }> = []
  if (existing) agents.push({ id: 'agt_1', ...existing, balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-11-01T09:00:00Z' })
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (url === '/api/agents' && method === 'GET')
      return json({ workspace_balance_ulxc: 100 * M, allocated_ulxc: 0, unallocated_ulxc: 100 * M, spent_ulxc: 0, agents })
    if (url === '/api/agents/agt_1' && method === 'PATCH') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      sent.push({ method, url, body })
      Object.assign(agents[0], body)
      return json(agents[0])
    }
    if (url === '/api/agents/agt_1/summary') return json(agentSummaryOf(agents[0]))
    if (url === '/api/agents/approvals') return json({ approvals: [] })
    return new Response('null', { status: 404 })
  })
  return { sent }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  window.history.pushState({}, '', '/money')
})

describe('the helper picker', () => {
  // B57.22 — editing is the Settings row's name and look: the seven colours and four faces, each sent only once picked.
  it('editing an agent shows its colour and face and keeps them unless the owner picks another; the page’s face follows', async () => {
    const { sent } = mockBff({ name: 'Ledger', colour: 'mint' })
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)

    fireEvent.click(within(await screen.findByTestId('agent-setting-Name, description, colour and face')).getByRole('button'))
    let look = await screen.findByRole('dialog', { name: 'Ledger’s name and look' })
    expect(within(look).getByRole('radio', { name: 'mint' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.change(within(look).getByLabelText('Name'), { target: { value: 'Books' } })
    fireEvent.click(within(look).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body).toEqual({ name: 'Books', description: '' })

    fireEvent.click(within(await screen.findByTestId('agent-setting-Name, description, colour and face')).getByRole('button'))
    look = await screen.findByRole('dialog', { name: 'Books’s name and look' })
    fireEvent.click(within(look).getByRole('radio', { name: 'rose' }))
    fireEvent.click(within(look).getByRole('radio', { name: 'A flower face' }))
    fireEvent.click(within(look).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1]).toEqual({ method: 'PATCH', url: '/api/agents/agt_1', body: { name: 'Books', description: '', colour: 'rose', face: 'flower' } })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.getAllByRole('img', { name: 'Books agent' })[0]).toHaveAttribute('data-face', 'rose flower happy'))
    expect(screen.getByTestId('agent-setting-Name, description, colour and face')).toHaveTextContent('Books: rose, a flower face')
  })

  // B61.102 — the name-and-look dialog offers the gallery's 27 pictures: one of the twenty is sent as its picture, and
  // an agent that wears one reads it back as the picture picked.
  it('editing an agent offers its 27 pictures, sends the chef as its picture and reads it back as picked', async () => {
    const { sent } = mockBff({ name: 'Ledger', colour: 'mint' })
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)

    fireEvent.click(within(await screen.findByTestId('agent-setting-Name, description, colour and face')).getByRole('button'))
    let look = await screen.findByRole('dialog', { name: 'Ledger’s name and look' })
    let pictures = within(within(look).getByRole('radiogroup', { name: 'Picture' })).getAllByRole('radio')
    expect(pictures).toHaveLength(27)
    expect(pictures.find((p) => p.getAttribute('aria-checked') === 'true')?.querySelector('[data-picture]')).toHaveAttribute('data-picture', 'mint')
    for (const p of pictures) expect(p.textContent).toBe('')
    fireEvent.click(pictures.find((p) => p.querySelector('[data-picture="chef"]'))!)
    expect(within(look).getByRole('radio', { name: 'lemon' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(within(look).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({ method: 'PATCH', url: '/api/agents/agt_1', body: { name: 'Ledger', description: '', picture: 'chef' } })

    // Lens answers the agent in the chef's colour, wearing the chef.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(within(await screen.findByTestId('agent-setting-Name, description, colour and face')).getByRole('button'))
    look = await screen.findByRole('dialog', { name: 'Ledger’s name and look' })
    pictures = within(within(look).getByRole('radiogroup', { name: 'Picture' })).getAllByRole('radio')
    expect(pictures.find((p) => p.getAttribute('aria-checked') === 'true')?.querySelector('[data-picture]')).toHaveAttribute('data-picture', 'chef')
  })
})
