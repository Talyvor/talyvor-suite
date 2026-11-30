import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { STATEMENT_OPEN_KEY } from './Chat'

// B45.1 — a first visit keeps the statement closed; this file reads what is behind it.
beforeEach(() => window.localStorage.setItem(STATEMENT_OPEN_KEY, '1'))

// B28.87 — fund, withdraw, pause and pause-all from Chat, each asked once more before anything is sent. The BFF is
// mocked at the wire: nothing is posted until the question is answered Yes. That the next agent call is refused after
// Pause all is proven against Lens by the e2e scenario chat-wallet-buttons.

const M = 1_000_000

function mockBff(devices: unknown[] = [], paused = false) {
  const state = { balance: 5 * M, free: 92 * M, paused, allPaused: paused }
  const posts: Array<{ path: string; body: unknown; key: string | null }> = []
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (url === '/api/agents/passkeys') return json({ passkeys: [] })
    // B61.14 — the amounts the panel says back read in dollars alone, at Lens's peg: $0.10 a LXC.
    if (url === '/api/lxc/topup-options') return json({ usd_per_lxc: 0.1, allowed_usd_cents: [1000], billing_enabled: true })
    if (url === '/api/money/devices') return json({ devices }) // B55.2: none by default, so the web decides
    if (url === '/api/models') return json([{ id: 'claude-opus-5', provider: 'anthropic', display_name: 'Claude Opus 5', input_per_1m: 5, output_per_1m: 25, tier: 'frontier' }])
    if (url === '/api/ai/providers') return json({ unconfigured: [] })
    if (url === '/api/agents/approvals') return json({ approvals: [] })
    if (url === '/api/agents/agt_1/statement') return json({ lines: [] })
    if (init?.method === 'POST') {
      const body = init.body ? JSON.parse(String(init.body)) : undefined
      posts.push({ path: url, body, key: new Headers(init.headers).get('Idempotency-Key') })
      const amount = (body as { amount_ulxc?: number } | undefined)?.amount_ulxc ?? 0
      if (url === '/api/agents/agt_1/fund') return (state.balance += amount), (state.free -= amount), json({ balance_ulxc: state.balance })
      if (url === '/api/agents/agt_1/withdraw') return (state.balance -= amount), (state.free += amount), json({ balance_ulxc: state.balance })
      if (url === '/api/agents/agt_1/pause') return (state.paused = true), json({ paused: true })
      if (url === '/api/agents/agt_1/resume') return (state.paused = false), json({ paused: false })
      if (url === '/api/agents/pause-all') return (state.allPaused = true), json({ all_paused: true })
      if (url === '/api/agents/resume-all') return (state.allPaused = false), json({ all_paused: false })
    }
    if (url === '/api/agents') {
      return json({
        workspace_balance_ulxc: 100 * M,
        allocated_ulxc: state.balance,
        unallocated_ulxc: state.free,
        spent_ulxc: 0,
        agents: [{ id: 'agt_1', name: 'Researcher', balance_ulxc: state.balance, spent_ulxc: 0, keys: [], created_at: '2026-10-06T04:00:00Z', ...(state.paused ? { paused_at: '2026-10-06T05:00:00Z', paused_reason: 'paused from Chat' } : {}) }],
        ...(state.allPaused ? { all_paused_at: '2026-10-06T05:00:00Z', all_paused_reason: 'paused from Chat' } : {}),
      })
    }
    return new Response('null', { status: 404 })
  })
  return { state, posts }
}

async function openPanel() {
  window.history.pushState({}, '', '/chat')
  render(<App />)
  return within(await screen.findByTestId('chat-wallet-buttons'))
}

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.restoreAllMocks()
  window.localStorage.clear()
  window.history.pushState({}, '', '/money')
})

describe('The wallet buttons beside Chat (B28.87)', () => {
  it('funds and withdraws only once the question is answered Yes, under one Idempotency-Key each', async () => {
    const bff = mockBff()
    const panel = await openPanel()

    fireEvent.change(panel.getByLabelText('Amount in LXC for Researcher'), { target: { value: '2.5' } })
    fireEvent.click(panel.getByRole('button', { name: 'Fund' }))
    await waitFor(() => expect(panel.getByRole('group', { name: 'Confirm' })).toHaveTextContent('Move $0.25 from the workspace into Researcher’s wallet?'))
    fireEvent.click(panel.getByRole('button', { name: 'Cancel' }))
    expect(panel.queryByRole('group', { name: 'Confirm' })).toBeNull()
    expect(bff.posts).toEqual([])

    fireEvent.click(panel.getByRole('button', { name: 'Fund' }))
    fireEvent.click(panel.getByRole('button', { name: 'Yes, fund' }))
    expect(await panel.findByRole('status')).toHaveTextContent('Researcher now holds $0.75.')

    fireEvent.change(panel.getByLabelText('Amount in LXC for Researcher'), { target: { value: '1' } })
    fireEvent.click(panel.getByRole('button', { name: 'Withdraw' }))
    expect(panel.getByRole('group', { name: 'Confirm' })).toHaveTextContent('Take $0.10 out of Researcher’s wallet, back to the workspace?')
    fireEvent.click(panel.getByRole('button', { name: 'Yes, withdraw' }))
    await waitFor(() => expect(panel.getByRole('status')).toHaveTextContent('Researcher now holds $0.65.'))

    expect(bff.posts.map((p) => [p.path, p.body])).toEqual([
      ['/api/agents/agt_1/fund', { amount_ulxc: 2_500_000 }],
      ['/api/agents/agt_1/withdraw', { amount_ulxc: 1_000_000 }],
    ])
    expect(bff.posts[0].key).toBeTruthy()
    expect(bff.posts[1].key).toBeTruthy()
    expect(bff.posts[0].key).not.toBe(bff.posts[1].key)
  })

  it('pauses the agent and then every agent only once each is answered Yes, and says so', async () => {
    const bff = mockBff()
    const panel = await openPanel()

    fireEvent.click(panel.getByRole('button', { name: 'Pause Researcher' }))
    expect(panel.getByRole('group', { name: 'Confirm' })).toHaveTextContent('Pause Researcher? Lens refuses its next request or payment until you resume it.')
    expect(bff.posts).toEqual([])
    fireEvent.click(panel.getByRole('button', { name: 'Yes, pause Researcher' }))
    expect(await panel.findByTestId('chat-agent-paused')).toHaveTextContent('Researcher is paused: paused from Chat.')
    expect(panel.getByRole('button', { name: 'Resume Researcher' })).toBeInTheDocument()

    fireEvent.click(panel.getByRole('button', { name: 'Pause all' }))
    expect(panel.getByRole('group', { name: 'Confirm' })).toHaveTextContent('Pause every agent?')
    expect(bff.posts).toHaveLength(1)
    fireEvent.click(panel.getByRole('button', { name: 'Yes, pause all' }))
    expect(await panel.findByTestId('chat-all-paused')).toHaveTextContent('Every agent is paused: paused from Chat.')
    expect(panel.getByRole('button', { name: 'Start all again' })).toBeInTheDocument()

    expect(bff.posts.map((p) => [p.path, p.body])).toEqual([
      ['/api/agents/agt_1/pause', { reason: 'paused from Chat' }],
      ['/api/agents/pause-all', { reason: 'paused from Chat' }],
    ])
  })

  // B55.2 — with only the phone's key Lens refuses an unsigned resume, so Chat offers none and says where to do it.
  it('with only the phone’s key, offers no Resume or Start all again, sends nothing, and says to do it on the phone', async () => {
    const bff = mockBff([{ id: 'dk_1', platform: 'ios', name: 'Work iPhone' }], true)
    const panel = await openPanel()
    expect(await panel.findByText('Resume Researcher on your phone with Face ID.')).toBeInTheDocument()
    expect(panel.getByText('Start your agents again on your phone with Face ID.')).toBeInTheDocument()
    expect(panel.queryByRole('button', { name: /^Resume|Start all again/ })).toBeNull()
    expect(bff.posts).toEqual([])
  })
})
