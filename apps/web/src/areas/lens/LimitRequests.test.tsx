import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'

// B28.44 — an agent asked through MCP for a higher daily limit (Lens B28.319). It waits on Approvals, counted by the
// sidebar's badge, and changes nothing until a person approves it, signed over its own challenge; Decline signs nothing.
// The BFF is stubbed and every call after the reads is counted.

const M = 1_000_000

const ASKED = {
  id: 'rprop_1', status: 'pending', agent_id: 'agt_1', filed_by: 'agent', daily_limit_minor: 2000, currency: 'USD',
  reason: 'A larger crawl today', created_at: '2026-11-29T02:00:00Z', changes: [], rules: {},
}
// A proposal the owner's assistant filed is not an agent's limit request.
const BY_ASSISTANT = { id: 'rprop_2', status: 'pending', agent_id: 'agt_1', filed_by: 'owner', created_at: '2026-11-29T01:00:00Z', changes: [], rules: {} }

function mockBff(passkeys: object[]) {
  let proposals: object[] = [ASKED, BY_ASSISTANT]
  const calls: Array<{ url: string; body: unknown }> = []
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (url === '/api/agents' && method === 'GET')
      return json({
        workspace_balance_ulxc: 100 * M, allocated_ulxc: 10 * M, unallocated_ulxc: 90 * M, spent_ulxc: 0,
        agents: [{ id: 'agt_1', name: 'Researcher', balance_ulxc: 10 * M, spent_ulxc: 0, keys: [], created_at: '2026-10-25T06:00:00Z' }],
      })
    if (url === '/api/agents/approvals') return json({ approvals: [] })
    if (url.startsWith('/api/money/payment-requests')) return json({ requests: [] })
    if (url === '/api/agents/passkeys') return json({ passkeys })
    if (url === '/api/money/devices') return json({ devices: [] })
    if (url === '/api/money/mandates?status=requested') return json({ granted: [], received: [] })
    if (url === '/api/agents/limit-requests') return json({ proposals })
    const action = /^\/api\/agents\/agt_1\/limit-requests\/rprop_1\/(challenge|approve|decline)$/.exec(url)
    if (action) {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      if (action[1] === 'challenge')
        return json({ looser: true, changes: ['Daily limit $5.00 → $20.00'], challenge: 'Y2gw', allow_credentials: passkeys.length ? ['Y3JlZDE'] : [] })
      proposals = proposals.filter((p) => (p as { id: string }).id !== 'rprop_1')
      return json(action[1] === 'approve' ? { currency: 'USD', daily_limit_minor: 2000 } : { id: 'rprop_1', status: 'declined' })
    }
    return new Response('null', { status: 404 })
  })
  return calls
}

const PASSKEY = { id: 'pk_1', credential_id: 'Y3JlZDE', name: 'This Mac', created_at: '2026-11-01T09:00:00Z' }

// B68.7 — what waits for your yes (Approvals' screen) leads Chats; /approvals opens it there.
async function openRequest() {
  window.history.pushState({}, '', '/chats')
  render(<App />)
  const row = (await screen.findByText(/asks for a daily limit of/)).closest<HTMLElement>('[data-limit-request="rprop_1"]')!
  return row
}

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/money')
})

describe('an agent’s request for a higher daily limit on Approvals (B28.44)', () => {
  it('lists it in words, counted by the badge; Review says what it changes and sends nothing; Approve is signed over its own challenge', async () => {
    const calls = mockBff([PASSKEY])
    const get = vi.fn().mockResolvedValue({ rawId: new Uint8Array([1]).buffer,
      response: { clientDataJSON: new Uint8Array([2]).buffer, authenticatorData: new Uint8Array([3]).buffer, signature: new Uint8Array([4]).buffer } })
    Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
    const row = await openRequest()
    expect(row.closest('[data-design]')).toHaveAttribute('data-design', 'pocket')
    expect(row.textContent).toContain('Researcher asks for a daily limit of $20.00')
    expect(row.textContent).toContain('“A larger crawl today” · asked')
    // The assistant's proposal is not listed as an agent's request, and the count is the agent's one.
    expect(document.querySelector('[data-limit-request="rprop_2"]')).toBeNull()
    expect(screen.getByTestId('approvals-waiting')).toHaveTextContent('1 waiting')
    // B68.7 — the rail's count of what waits is on Chats.
    expect(await screen.findByRole('link', { name: 'Chats 1 waiting' })).toBeInTheDocument()

    // B57.236 — Review opens Pocket's approval sheet (w-home+sheet-A): the agent's face, the limit it asks for at the
    // sheet's size, what approving changes in Lens's words, when it asked, and Approve signed with the passkey.
    fireEvent.click(within(row).getByRole('button', { name: 'Review' }))
    const sheet = await screen.findByRole('dialog', { name: 'Researcher asks for a daily limit' })
    expect(within(sheet).getByRole('img', { name: 'Researcher agent' })).toBeInTheDocument()
    expect(within(sheet).getByText('“A larger crawl today”')).toBeInTheDocument()
    expect(sheet.querySelector('[data-sheet]')?.textContent).toContain('$20.00')
    expect(await within(sheet).findByText('Daily limit $5.00 → $20.00')).toBeInTheDocument()
    expect(within(sheet).getByText('Asked')).toBeInTheDocument()
    expect(within(sheet).getByText(/This approves this daily limit only\. Approving asks for your passkey\./)).toBeInTheDocument()
    // Reviewing reads the challenge only: nothing is approved before the person presses Approve.
    expect(calls.map((c) => c.url)).toEqual(['/api/agents/agt_1/limit-requests/rprop_1/challenge'])
    expect(get).not.toHaveBeenCalled()

    fireEvent.click(await within(sheet).findByRole('button', { name: 'Approve with your passkey' }))
    expect(await screen.findByText('Approved. Researcher’s daily limit is now $20.00.')).toBeInTheDocument()
    expect(calls).toEqual([
      { url: '/api/agents/agt_1/limit-requests/rprop_1/challenge', body: {} },
      { url: '/api/agents/agt_1/limit-requests/rprop_1/challenge', body: {} },
      { url: '/api/agents/agt_1/limit-requests/rprop_1/approve', body: { assertion: { credential_id: 'AQ', client_data_json: 'Ag', authenticator_data: 'Aw', signature: 'BA' } } },
    ])
    expect(get).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(document.querySelector('[data-limit-request="rprop_1"]')).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Decline sends the decline, and nothing is signed', async () => {
    const calls = mockBff([PASSKEY])
    const get = vi.fn()
    Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
    const row = await openRequest()
    fireEvent.click(within(row).getByRole('button', { name: 'Review' }))
    const sheet = await screen.findByRole('dialog', { name: 'Researcher asks for a daily limit' })
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Decline' }))
    expect(await screen.findByText('Declined. Researcher’s daily limit stays as it was.')).toBeInTheDocument()
    expect(calls.filter((c) => !c.url.endsWith('/challenge'))).toEqual([{ url: '/api/agents/agt_1/limit-requests/rprop_1/decline', body: {} }])
    expect(get).not.toHaveBeenCalled()
  })
})
