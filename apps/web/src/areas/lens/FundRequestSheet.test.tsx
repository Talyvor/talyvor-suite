import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FundRequestSheetHost } from './FundRequestSheet'
import { AppMoney } from './money'
import { b64u } from './passkeys'

// B28.471 — https://app.talyvor.com/agents/<agent id>?fund_request=<id>, the approval link the owner's SDK and the
// owner_fund_agent tool answer (Lens B28.73), opens over the agent's page the request read by its id: the amount, the
// agent and who asked. Approve posts to …/approve once (Lens funds the agent: one posting, its ref the request's key);
// Decline posts to …/decline and never to approve. A decided request says how it was decided. The BFF is mocked at the
// wire with what those routes answer.
// B28.478 — once the workspace holds a key, Lens approves only with an assertion over the request's challenge (Lens
// B50.67) and answers 403 without one, as the mocked Lens here does. The authenticator is stubbed (jsdom has none).

const M = 1_000_000
const request = (over: object = {}) => ({
  id: 'afr_1', agent_id: 'agt_1', amount_ulxc: 5_000 * M, idempotency_key: 'sdk-fund-7f3a', status: 'pending',
  requested_by: 'workspace_key:key:key_sdk', created_at: '2026-11-28T09:17:00Z',
  approval_url: 'https://app.talyvor.com/agents/agt_1?fund_request=afr_1', balance_ulxc: null, ...over,
})

function Where() {
  return <span data-testid="where">{useLocation().search}</span>
}

const bytes = (s: string) => new TextEncoder().encode(s)

/** Which keys the workspace holds: none, a passkey this browser signs with, or only the phone's key. */
type Keys = 'none' | 'passkey' | 'phone'

function open(asked: Record<string, unknown> | null, holds = 10_000 * M, keys: Keys = 'none', cancel = false) {
  const calls: { method: string; url: string; body?: string }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = init?.body == null ? undefined : String(init.body)
    calls.push({ method, url, body })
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
    if (url === '/api/agents/passkeys') return json({ passkeys: keys === 'passkey' ? [{ credential_id: b64u(bytes('cred1')), name: 'This Mac', created_at: '2026-11-01T09:00:00Z' }] : [] })
    if (url === '/api/money/devices') return json({ devices: keys === 'phone' ? [{ id: 'dev_1', name: 'iPhone', created_at: '2026-11-01T09:00:00Z' }] : [] })
    if (url === '/api/fund-requests/afr_1/challenge' && method === 'POST')
      return json({ challenge: b64u(bytes('challenge-afr_1')), allow_credentials: keys === 'passkey' ? [b64u(bytes('cred1'))] : [], user_verification: 'required', fund_request: asked })
    if (url === '/api/fund-requests/afr_1/approve' && method === 'POST' && keys !== 'none' && !(body && JSON.parse(body).assertion))
      return json({ error: 'economy: this workspace approves with its passkey or the phone’s key' }, 403)
    if (url === '/api/fund-requests/afr_1/approve' && method === 'POST')
      return json({ ...asked, status: 'approved', decided_by: 'jwt:user:user-owner', decided_at: '2026-11-28T09:20:00Z', balance_ulxc: 5_000 * M })
    if (url === '/api/fund-requests/afr_1/decline' && method === 'POST')
      return json({ ...asked, status: 'declined', decided_by: 'jwt:user:user-owner', decided_at: '2026-11-28T09:20:00Z' })
    return json({ error: 'not here' }, 404)
  })
  const get = vi.fn(async (opts: CredentialRequestOptions) => {
    if (cancel) throw new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError')
    const c = new TextDecoder().decode(opts.publicKey!.challenge as Uint8Array)
    return {
      rawId: bytes('cred1').buffer,
      response: { clientDataJSON: bytes(`cd-${c}`).buffer, authenticatorData: bytes('authdata').buffer, signature: bytes(`sig-over-${c}`).buffer },
    }
  })
  Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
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
    expect(posts(calls)).toEqual(['/api/fund-requests/afr_1/challenge', '/api/fund-requests/afr_1/approve'])
    // A workspace with no key approves with no assertion, as before (the BFF sends Lens no body).
    expect(JSON.parse(calls.find((c) => c.url === '/api/fund-requests/afr_1/approve')!.body!)).toEqual({})
  })

  it('in a workspace with a passkey, Approve signs the request’s challenge and sends only the assertion', async () => {
    const calls = open(request(), 10_000 * M, 'passkey')
    await screen.findByRole('dialog', { name: 'Add money to Research' })
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(''))
    expect(posts(calls)).toEqual(['/api/fund-requests/afr_1/challenge', '/api/fund-requests/afr_1/approve'])
    const sent = JSON.parse(calls.find((c) => c.url === '/api/fund-requests/afr_1/approve')!.body!)
    expect(sent).toEqual({
      assertion: { credential_id: b64u(bytes('cred1')), client_data_json: b64u(bytes('cd-challenge-afr_1')), authenticator_data: b64u(bytes('authdata')), signature: b64u(bytes('sig-over-challenge-afr_1')) },
    })
  })

  it('a cancelled passkey approves nothing and leaves the request waiting, in one sentence', async () => {
    const calls = open(request(), 10_000 * M, 'passkey', true)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Cancelled. Nothing moved.')
    expect(posts(calls)).toEqual(['/api/fund-requests/afr_1/challenge'])
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy()
  })

  it('when only the phone holds a key, the sheet says to approve on the phone and offers no Approve', async () => {
    const calls = open(request(), 10_000 * M, 'phone')
    expect((await screen.findByTestId('on-the-phone')).textContent).toContain('Approve this on your phone: it is waiting in Talyvor there.')
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(''))
    expect(posts(calls)).toEqual(['/api/fund-requests/afr_1/decline'])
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
