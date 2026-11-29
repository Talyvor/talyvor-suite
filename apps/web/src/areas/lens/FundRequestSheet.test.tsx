import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FundRequestSheetHost } from './FundRequestSheet'
import { AppMoney } from './money'

// B28.471 — https://app.talyvor.com/agents/<agent id>?fund_request=<id>, the approval link the owner's SDK and the
// owner_fund_agent tool answer (Lens B28.73), opens over the agent's page the request read by its id: the amount, the
// agent and who asked. Approve posts to …/approve once (Lens funds the agent: one posting, its ref the request's key);
// Decline posts to …/decline and never to approve. A decided request says how it was decided. The BFF is mocked at the
// wire with what those routes answer.

const M = 1_000_000
const request = (over: object = {}) => ({
  id: 'afr_1', agent_id: 'agt_1', amount_ulxc: 5_000 * M, idempotency_key: 'sdk-fund-7f3a', status: 'pending',
  requested_by: 'workspace_key:key:key_sdk', created_at: '2026-11-28T09:17:00Z',
  approval_url: 'https://app.talyvor.com/agents/agt_1?fund_request=afr_1', balance_ulxc: null, ...over,
})

function Where() {
  return <span data-testid="where">{useLocation().search}</span>
}

function open(asked: Record<string, unknown> | null, holds = 10_000 * M) {
  const calls: { method: string; url: string }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ method, url })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'oidc', authenticated: true, user: { sub: 'user-owner', email: 'o@example.com' } })
    if (url === '/api/lxc/topup-options') return json({ allowed_usd_cents: [1000], billing_enabled: true, usd_per_lxc: 0.1 })
    if (url === '/api/keys') return json([{ id: 'key_sdk', workspace_id: 'ws_1', key_prefix: 'tlv_', name: 'Owner SDK', scopes: ['admin'], created_at: '2026-11-01T09:00:00Z' }])
    if (url === '/api/agents')
      return json({
        workspace_balance_ulxc: holds, allocated_ulxc: 0, unallocated_ulxc: holds, spent_ulxc: 0,
        agents: [{ id: 'agt_1', name: 'Research', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-10-01T09:00:00Z', owner_user_id: 'ws_1' }],
      })
    if (url === '/api/fund-requests/afr_1' && method === 'GET') return asked ? json(asked) : json({ error: 'economy: no such fund request' }, 404)
    if (url === '/api/fund-requests/afr_1/approve' && method === 'POST')
      return json({ ...asked, status: 'approved', decided_by: 'jwt:user:user-owner', decided_at: '2026-11-28T09:20:00Z', balance_ulxc: 5_000 * M })
    if (url === '/api/fund-requests/afr_1/decline' && method === 'POST')
      return json({ ...asked, status: 'declined', decided_by: 'jwt:user:user-owner', decided_at: '2026-11-28T09:20:00Z' })
    return json({ error: 'not here' }, 404)
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AppMoney>
        <MemoryRouter initialEntries={['/agents/agt_1?fund_request=afr_1']}>
          <div data-design="pocket">
            <Routes>
              <Route path="/agents/:id" element={<><FundRequestSheetHost /><Where /></>} />
            </Routes>
          </div>
        </MemoryRouter>
      </AppMoney>
    </QueryClientProvider>,
  )
  return calls
}

const posts = (calls: ReturnType<typeof open>) => calls.filter((c) => c.method === 'POST').map((c) => c.url)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('a fund request opened from its approval link', () => {
  it('shows the amount, the agent and who asked, and Approve, pressed twice, approves it once', async () => {
    const calls = open(request())
    const sheet = await screen.findByRole('dialog', { name: 'Add money to Research' })
    await waitFor(() => expect(sheet.textContent).toContain('$500.00'))
    await waitFor(() => expect(screen.getByText('Asked by').nextSibling?.textContent).toBe('Your key “Owner SDK”'))
    const approve = screen.getByRole('button', { name: 'Approve' })
    fireEvent.click(approve)
    fireEvent.click(approve)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(''))
    expect(posts(calls)).toEqual(['/api/fund-requests/afr_1/approve'])
  })

  // B57.232 — in Pocket, as the reference's fund sheet: the account it comes from and what that holds, and in words when
  // the request is for more than is there.
  it('names the account it comes from and what it holds', async () => {
    open(request())
    await waitFor(() => expect(screen.getByTestId('fund-request-from').textContent).toBe('From your company’s account. It holds $1,000.00.'))
    expect(screen.queryByTestId('fund-request-short')).toBeNull()
  })

  it('a request for more than the account holds says so before Approve is pressed', async () => {
    open(request(), 200 * M)
    await waitFor(() => expect(screen.getByTestId('fund-request-from').textContent).toBe('From your company’s account. It holds $20.00.'))
    expect(screen.getByTestId('fund-request-short').textContent).toBe('That is more than it holds, so approving it would be refused. Add money to the account first.')
  })

  it('Decline declines it and never approves', async () => {
    const calls = open(request())
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(''))
    expect(posts(calls)).toEqual(['/api/fund-requests/afr_1/decline'])
  })

  it('a decided request says how it was decided and offers no Approve', async () => {
    const calls = open(request({ status: 'approved', decided_by: 'jwt:user:user-owner', decided_at: '2026-11-28T09:20:00Z', balance_ulxc: 5_000 * M }))
    await waitFor(() => expect(screen.getByTestId('fund-request-state').textContent).toMatch(/^Approved by you on 28 Nov at \d\d:\d\d\. It was added to Research\.$/))
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
    expect(posts(calls)).toEqual([])
  })

  it('a request this workspace does not have says so', async () => {
    open(null)
    expect(await screen.findByText('This workspace has no request to add money at this address.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  })
})
