import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NEVER_GETS, OtherChatsCard } from './OtherChats'

// B68.66 — Settings' "Talyvor in other chats". Behind the BFF is one stateful fake of Lens's approval-chat store
// (B56.16, B68.65): one webhook per workspace, answered as kind and host. What is asserted is what that store ended up
// holding and what the card then draws from it.

const HOOK = 'https://discord.com/api/webhooks/1/secret-token-part'

function fakeLens({ on = true, claude = true } = {}) {
  const state = {
    hook: null as null | { kind: string; host: string; approvals: boolean; receipts: boolean; updated_at: string },
    sent: [] as unknown[],
    deletes: 0,
  }
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url === '/api/connect/assistants')
      return json({
        assistants: claude
          ? [{ id: 'g-1', name: 'Claude', scopes: ['wallets:read'], connected_at: '2026-12-01T09:00:00Z', last_used_at: '2026-12-02T09:00:00Z', calls: [] }]
          : [],
      })
    if (url === '/api/approval-chat' && method === 'GET')
      return json({ capability: 'approval_chat', enabled: true, data: { on, hook: state.hook } })
    if (url === '/api/approval-chat' && method === 'PUT') {
      const body = JSON.parse(String(init?.body))
      state.sent.push(body)
      state.hook = { kind: body.kind, host: new URL(body.url).host, approvals: body.approvals, receipts: body.receipts, updated_at: '2026-12-13T10:00:00Z' }
      return json(state.hook)
    }
    if (url === '/api/approval-chat' && method === 'DELETE') {
      state.deletes++
      state.hook = null
      return new Response(null, { status: 204 })
    }
    throw new Error(`unexpected ${method} ${url}`)
  })
  return state
}

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <div data-design="pocket">
          <OtherChatsCard />
        </div>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('B68.66 — Talyvor in other chats', () => {
  it('lists Claude through the connector, then Slack, Teams and Discord, each with what it gets and never gets', async () => {
    fakeLens({ claude: false })
    renderCard()
    await waitFor(() => expect(screen.getByTestId('other-chats-claude').textContent).toBe('Through our connector · Not connected'))
    expect(screen.getByRole('link', { name: 'How to connect' }).getAttribute('href')).toBe('/settings/connect')
    for (const [kind, name] of [
      ['slack', 'Slack'],
      ['teams', 'Teams'],
      ['discord', 'Discord'],
    ]) {
      const row = await screen.findByTestId(`other-chats-${kind}`)
      expect(within(row).getByText(name)).toBeTruthy()
      expect(within(row).getByText('Not connected · can get approvals, receipts or both')).toBeTruthy()
      expect(within(row).getByText(NEVER_GETS)).toBeTruthy()
    }
    expect(NEVER_GETS).toBe('Never gets a decision, a balance, an account number or a card.')
  })

  it('saves a webhook with what it gets through PUT /api/approval-chat, and removes it through DELETE', async () => {
    const lens = fakeLens()
    // Radix's switch measures itself; jsdom has no ResizeObserver.
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    renderCard()
    await waitFor(() => expect(screen.getByTestId('other-chats-claude').textContent).toBe('Through our connector'))
    const discord = await screen.findByTestId('other-chats-discord')
    fireEvent.click(within(discord).getByRole('button', { name: 'Connect Discord' }))
    fireEvent.change(within(discord).getByLabelText('Discord incoming webhook address'), { target: { value: HOOK } })
    fireEvent.click(within(discord).getByRole('switch', { name: 'Receipts' }))
    fireEvent.click(within(discord).getByRole('button', { name: 'Save webhook' }))

    await waitFor(() => expect(lens.hook?.kind).toBe('discord'))
    expect(lens.sent).toEqual([{ kind: 'discord', url: HOOK, approvals: true, receipts: true }])
    await waitFor(() => expect(within(screen.getByTestId('other-chats-discord')).getByText('discord.com · gets approvals and receipts')).toBeTruthy())
    expect(document.body.textContent).not.toContain(HOOK)

    fireEvent.click(within(screen.getByTestId('other-chats-discord')).getByRole('button', { name: 'Remove' }))
    fireEvent.click(within(screen.getByTestId('other-chats-discord')).getByRole('button', { name: 'Remove Discord webhook' }))
    await waitFor(() => expect(lens.hook).toBeNull())
    expect(lens.deletes).toBe(1)
    await waitFor(() =>
      expect(within(screen.getByTestId('other-chats-discord')).getByText('Not connected · can get approvals, receipts or both')).toBeTruthy(),
    )
  })

  it('shows the plan check as it is today: off the plan, no chat can be connected', async () => {
    fakeLens({ on: false })
    renderCard()
    expect((await screen.findByTestId('other-chats-plan')).textContent).toBe('Slack, Teams and Discord approvals aren’t part of your plan.')
    expect(screen.getByRole('link', { name: 'See plans' }).getAttribute('href')).toBe('/plans')
    expect(screen.queryByRole('button', { name: /^Connect / })).toBeNull()
  })

  it('draws each row as Connect your AI draws an assistant: its letter tile first, and a Connected chip once connected (B57.258)', async () => {
    const lens = fakeLens()
    lens.hook = { kind: 'slack', host: 'hooks.slack.com', approvals: true, receipts: false, updated_at: '2026-12-13T10:00:00Z' }
    renderCard()
    await waitFor(() => expect(screen.getByTestId('other-chats-claude').textContent).toBe('Through our connector'))
    const claude = screen.getByTestId('other-chats-claude-row')
    expect(claude.querySelector('[aria-hidden="true"]')?.textContent).toBe('C')
    expect(within(claude).getByText('Connected')).toBeTruthy()
    for (const [kind, letter] of [
      ['slack', 'S'],
      ['teams', 'T'],
      ['discord', 'D'],
    ]) {
      const row = await screen.findByTestId(`other-chats-${kind}`)
      expect(row.querySelector('[aria-hidden="true"]')?.textContent).toBe(letter)
    }
    const slack = screen.getByTestId('other-chats-slack')
    expect(within(slack).getByText('Connected')).toBeTruthy()
    expect(within(slack).getByText('hooks.slack.com · gets approvals')).toBeTruthy()
    expect(within(screen.getByTestId('other-chats-teams')).queryByText('Connected')).toBeNull()
  })
})
