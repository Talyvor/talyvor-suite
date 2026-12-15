import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'

// B57.17 — /approvals in Pocket: what waits (agents' requests and prepared payments, counted as the badge counts them),
// the newest five decided with their date, how you approve, and each agent's rules. B41.33 — the inbox, on Approvals since
// B61.153: filters, several decided together, keyboard shortcuts and a swipe. The BFF is stubbed; each decision is the same POST
// the single Approve button sends, and is counted here.

const M = 1_000_000

// B55.10 — a payment an assistant (client mcp:) prepared, waiting for the person.
const PREPARED = {
  id: 'preq_1', status: 'pending_approval', summary: '1 payment', client: 'mcp:tlv_oc_claude', agent_id: '', totals: { GBP: 12000 }, created_at: '2026-10-25T06:06:00Z',
  items: [{ position: 1, payee_id: 'payee_1', payee_name: 'Acme Hosting', currency: 'GBP', amount_minor: 12000, reference: 'INV-7', decision: 'needs_approval', reason: 'above the £100.00 the mandate pays without asking' }],
}

// B55.40 — an agent's own key asked for a mandate: it waits for the owner and pulls nothing until approved.
const REQUESTED = {
  id: 'mdt_1', agent_id: 'agt_1', account_id: 'macc_agt', currency: 'GBP', payee_workspace_id: 'ws_a', payee_name: 'Acme Hosting', max_per_pull_minor: 500,
  max_per_month_minor: 2000, pulled_this_month_minor: 0, expires_at: '2027-11-10T23:59:59Z', status: 'requested', created_at: '2026-11-10T06:00:00Z',
}

function mockBff(
  decided: Array<Record<string, unknown> & { id: string; status: string }> = [],
  prepared: object[] = [],
  only?: number,
  mandates: object[] = [],
  decidedPrepared: object[] = [],
) {
  const approvals: Array<Record<string, unknown> & { id: string; status: string }> = [
    { id: 'apr_1', agent_id: 'agt_1', amount_ulxc: 3 * M, model: '', status: 'pending', created_at: '2026-10-25T06:01:00Z', payee: { kind: 'company', id: 'ws_a', name: 'Acme Hosting' } },
    { id: 'apr_2', agent_id: 'agt_1', amount_ulxc: 2 * M, model: 'gpt-5', status: 'pending', created_at: '2026-10-25T06:02:00Z' },
    { id: 'apr_3', agent_id: 'agt_2', amount_ulxc: 4 * M, model: '', status: 'pending', created_at: '2026-10-25T06:03:00Z', payee: { kind: 'company', id: 'ws_b', name: 'Bolt Cloud' } },
    { id: 'apr_4', agent_id: 'agt_2', amount_ulxc: 1 * M, model: '', status: 'pending', created_at: '2026-10-25T06:04:00Z', payee: { kind: 'company', id: 'ws_c', name: 'Copy Desk' } },
    { id: 'apr_5', agent_id: 'agt_2', amount_ulxc: 5 * M, model: 'claude', status: 'pending', created_at: '2026-10-25T06:05:00Z' },
    ...decided,
  ].slice(0, only)
  const decisions: Array<{ id: string; decision: string }> = []
  const bodies: Record<string, unknown>[] = []
  const challenges: string[] = []
  const mandateCalls: Array<{ url: string; body: unknown }> = []
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (url === '/api/agents' && method === 'GET')
      return json({
        workspace_balance_ulxc: 100 * M, allocated_ulxc: 20 * M, unallocated_ulxc: 80 * M, spent_ulxc: 0,
        agents: [
          { id: 'agt_1', name: 'Researcher', balance_ulxc: 10 * M, spent_ulxc: 0, keys: [], created_at: '2026-10-25T06:00:00Z' },
          { id: 'agt_2', name: 'Buyer', balance_ulxc: 10 * M, spent_ulxc: 0, keys: [], created_at: '2026-10-25T06:00:00Z' },
        ],
      })
    if (url === '/api/agents/approvals') return json({ approvals })
    if (url === '/api/money/payment-requests?status=pending_approval') return json({ requests: prepared })
    if (url === '/api/money/payment-requests?status=decided') return json({ requests: decidedPrepared })
    if (url === '/api/agents/passkeys') return json({ passkeys: [] })
    if (url === '/api/money/devices') return json({ devices: [] })
    if (url === '/api/money/mandates?status=requested') return json({ granted: mandates, received: [] })
    if (url === '/api/money/mandates/challenge') {
      mandateCalls.push({ url, body: JSON.parse(String(init?.body)) })
      return json({ challenge: 'Y2gw', allow_credentials: ['Y3JlZDE'], user_verification: 'required' })
    }
    const mandate = /^\/api\/money\/mandates\/([^/]+)\/(approve|decline)$/.exec(url)
    if (mandate) {
      mandateCalls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      mandates.splice(mandates.findIndex((m) => (m as { id: string }).id === mandate[1]), 1)
      return json({ ...REQUESTED, status: mandate[2] === 'approve' ? 'active' : 'declined' })
    }
    const challenge = /^\/api\/agents\/approvals\/([^/]+)\/challenge$/.exec(url)
    if (challenge) challenges.push(challenge[1])
    const decision = /^\/api\/agents\/approvals\/([^/]+)\/(approve|deny)$/.exec(url)
    if (decision) {
      decisions.push({ id: decision[1], decision: decision[2] })
      bodies.push(init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {})
      const a = approvals.find((x) => x.id === decision[1])!
      if (a.status !== 'pending') return json({ error: 'already decided' }, 409)
      a.status = decision[2] === 'approve' ? 'approved' : 'denied'
      return json(a)
    }
    return new Response('null', { status: 404 })
  })
  return { decisions, bodies, challenges, mandateCalls }
}

// B61.153 — the inbox's filters, several decided together and the swipe are on /approvals, as its keys are (B57.17).
const inbox = async () => {
  window.history.pushState({}, '', '/approvals')
  render(<App />)
  const list = within(await screen.findByRole('group', { name: 'Waiting for you' }))
  // The keys can still be reading when the list is in: nothing is offered to decide until both answer.
  await waitFor(() => ['agent-passkeys', 'money-devices'].forEach((k) => expect(queryClient.getQueryState([k])?.status).toMatch(/success|error/)))
  return list
}

// B55.2 — no passkey and these phone keys, answered over mockBff's stub (null: the read is refused); every POST from here is counted.
function onlyThePhoneKey(devices: object[] | null = [{ id: 'dk_1', platform: 'ios', name: 'Work iPhone' }]) {
  const inner = vi.mocked(fetch).getMockImplementation()!
  const posts: string[] = []
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input)
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/api/agents/passkeys') return json({ passkeys: [] })
    if (url === '/api/money/devices') return devices ? json({ devices }) : json({ error: "only the workspace's owner or an admin may register, list or revoke its device keys" }, 403)
    if ((init?.method ?? 'GET') !== 'GET') posts.push(url)
    return inner(input, init)
  })
  return posts
}

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/money')
})

describe('the approvals inbox on Approvals (B41.33, B61.153)', () => {
  it('narrows the waiting list by agent and by kind', async () => {
    mockBff()
    const list = await inbox()
    expect(await list.findAllByRole('checkbox')).toHaveLength(5)
    fireEvent.change(screen.getByLabelText('Show approvals for'), { target: { value: 'agt_2' } })
    expect(list.getAllByRole('checkbox')).toHaveLength(3)
    fireEvent.change(screen.getByLabelText('Show which kind'), { target: { value: 'payment' } })
    expect(list.getAllByRole('checkbox')).toHaveLength(2)
    expect(list.getByText(/Bolt Cloud/)).toBeInTheDocument()
    expect(list.queryByText(/Acme Hosting/)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Show approvals for'), { target: { value: 'agt_1' } })
    fireEvent.change(screen.getByLabelText('Show which kind'), { target: { value: 'model' } })
    expect(list.getAllByRole('checkbox')).toHaveLength(1)
    expect(screen.getByTestId('approvals-waiting')).toHaveTextContent('5 waiting')
  })

  it('approves five selected together, each decided exactly once and unsigned', async () => {
    const bff = mockBff()
    await inbox()
    fireEvent.click(await screen.findByLabelText('Select all 5'))
    fireEvent.click(screen.getByRole('button', { name: 'Approve 5' }))
    expect(await screen.findByText(/^Approved 5\./)).toBeInTheDocument()
    expect(bff.decisions.map((d) => d.id).sort()).toEqual(['apr_1', 'apr_2', 'apr_3', 'apr_4', 'apr_5'])
    expect(bff.decisions.every((d) => d.decision === 'approve')).toBe(true)
    expect(bff.challenges).toEqual([])
    await waitFor(() => expect(screen.getByText('Nothing is waiting. A request or payment appears here when it is above an agent’s approval amount, or when Chat or an assistant prepares a payment.')).toBeInTheDocument())
  })

  it('declines two ticked together, and only those two', async () => {
    const bff = mockBff()
    const list = await inbox()
    fireEvent.click(await list.findByLabelText('Select Researcher’s a request to gpt-5'))
    fireEvent.click(list.getByLabelText('Select Buyer’s a request to claude'))
    fireEvent.click(screen.getByRole('button', { name: 'Decline 2' }))
    expect(await screen.findByText(/^Declined 2\./)).toBeInTheDocument()
    expect(bff.decisions).toEqual([{ id: 'apr_2', decision: 'deny' }, { id: 'apr_5', decision: 'deny' }])
  })

  it('approves a request swiped right, and nothing on a short or leftward swipe', async () => {
    const bff = mockBff()
    const list = await inbox()
    const row = list.getByText(/Bolt Cloud/).closest<HTMLElement>('[data-approval]')!
    fireEvent.touchStart(row, { touches: [{ clientX: 100, clientY: 10 }] })
    fireEvent.touchEnd(row, { changedTouches: [{ clientX: 20, clientY: 10 }] })
    fireEvent.touchStart(row, { touches: [{ clientX: 100, clientY: 10 }] })
    fireEvent.touchEnd(row, { changedTouches: [{ clientX: 150, clientY: 10 }] })
    expect(bff.decisions).toEqual([])
    fireEvent.touchStart(row, { touches: [{ clientX: 20, clientY: 10 }] })
    fireEvent.touchMove(row, { touches: [{ clientX: 90, clientY: 12 }] })
    fireEvent.touchEnd(row, { changedTouches: [{ clientX: 140, clientY: 14 }] })
    await waitFor(() => expect(bff.decisions).toEqual([{ id: 'apr_3', decision: 'approve' }]))
    expect(bff.challenges).toEqual([])
  })

  // B57.237 — what a swipe does shows behind the row while it slides: Approve, with its tick once far enough to approve.
  it('shows Approve behind a row while it is swiped, ready once far enough, and nothing after', async () => {
    const bff = mockBff()
    const list = await inbox()
    const row = list.getByText(/Bolt Cloud/).closest<HTMLElement>('[data-approval]')!
    const behind = () => row.parentElement!.querySelector<HTMLElement>('[data-testid="swipe-approve"]')
    expect(behind()).toBeNull()
    fireEvent.touchStart(row, { touches: [{ clientX: 20, clientY: 10 }] })
    fireEvent.touchMove(row, { touches: [{ clientX: 60, clientY: 10 }] })
    expect(behind()).toHaveTextContent('Approve')
    expect(behind()).not.toHaveAttribute('data-ready')
    fireEvent.touchMove(row, { touches: [{ clientX: 140, clientY: 10 }] })
    expect(behind()).toHaveAttribute('data-ready')
    expect(behind()!.querySelector('svg')).not.toBeNull()
    fireEvent.touchEnd(row, { changedTouches: [{ clientX: 40, clientY: 10 }] })
    expect(behind()).toBeNull()
    expect(bff.decisions).toEqual([])
  })
})

describe('an agent’s mandate request waiting on Approvals (B55.40)', () => {
  it('lists it in words, and Review then Approve is signed over its own challenge', async () => {
    const bff = mockBff([], [], 0, [REQUESTED])
    const inner = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input) === '/api/agents/passkeys'
        ? new Response(JSON.stringify({ passkeys: [{ id: 'pk_1', credential_id: 'Y3JlZDE', name: 'This Mac', created_at: '2026-11-01T09:00:00Z' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
        : inner(input, init),
    )
    const get = vi.fn().mockResolvedValue({ rawId: new Uint8Array([1]).buffer,
      response: { clientDataJSON: new Uint8Array([2]).buffer, authenticatorData: new Uint8Array([3]).buffer, signature: new Uint8Array([4]).buffer } })
    Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
    window.history.pushState({}, '', '/approvals')
    render(<App />)
    // B57.17 — it waits with the rest under Waiting for you, in Pocket's row.
    const group = (await screen.findByText(/asks to let Acme Hosting/)).closest<HTMLElement>('[data-mandate="mdt_1"]')!
    expect(group.closest('[data-design]')).toHaveAttribute('data-design', 'pocket')
    const requests = within(group)
    expect(group.textContent).toContain('Researcher asks to let Acme Hosting pull up to £20.00 a month')
    // The payee's name is the agent's own words: the account the money goes to is shown as Lens holds it.
    expect(group.textContent).toContain('into Talyvor workspace ws_a')
    expect(await screen.findByRole('link', { name: 'Chats 1 waiting' })).toBeInTheDocument()
    fireEvent.click(requests.getByRole('button', { name: 'Review' }))
    fireEvent.click(await requests.findByRole('button', { name: 'Approve' }))
    await waitFor(() =>
      expect(bff.mandateCalls).toEqual([
        { url: '/api/money/mandates/challenge', body: { mandate_id: 'mdt_1' } },
        { url: '/api/money/mandates/mdt_1/approve', body: { assertion: { credential_id: 'AQ', client_data_json: 'Ag', authenticator_data: 'Aw', signature: 'BA' } } },
      ]),
    )
    expect(get).toHaveBeenCalledTimes(1)
    expect(bff.decisions).toEqual([])
  })

  it('Decline sends the decline, and nothing is signed', async () => {
    const bff = mockBff([], [], 0, [REQUESTED])
    const get = vi.fn()
    Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
    window.history.pushState({}, '', '/approvals')
    render(<App />)
    const requests = within((await screen.findByText(/asks to let Acme Hosting/)).closest<HTMLElement>('[data-mandate="mdt_1"]')!)
    fireEvent.click(requests.getByRole('button', { name: 'Review' }))
    fireEvent.click(await requests.findByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(bff.mandateCalls).toEqual([{ url: '/api/money/mandates/mdt_1/decline', body: {} }]))
    expect(get).not.toHaveBeenCalled()
  })
})

describe('the approvals inbox on Approvals when only the phone holds a key (B55.2)', () => {
  it('sends no decision, by tick, key or swipe, and offers no always allow', async () => {
    const bff = mockBff()
    const posts = onlyThePhoneKey()
    const list = await inbox()
    expect(list.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: /^(Approve|Decline) \d/ })).toBeNull()
    expect(list.queryByRole('button', { name: 'Approve and always allow this…' })).toBeNull()
    const row = document.querySelector<HTMLElement>('[data-approval="apr_1"]')!
    fireEvent.keyDown(row, { key: 'a' })
    fireEvent.touchStart(row, { touches: [{ clientX: 0, clientY: 0 }] })
    fireEvent.touchEnd(row, { changedTouches: [{ clientX: 200, clientY: 0 }] })
    expect(bff.decisions).toEqual([])
    expect(posts).toEqual([])
  })

  // B55.54: and with no key live there is no phone to approve on either.
  it('a revoked phone key still counts, as Lens counts it: nothing is sent', async () => {
    const bff = mockBff()
    const posts = onlyThePhoneKey([{ id: 'dk_1', platform: 'ios', name: 'Old iPhone', revoked_at: '2026-10-30T09:00:00Z' }])
    const list = await inbox()
    expect(list.queryByRole('checkbox')).toBeNull()
    const row = document.querySelector<HTMLElement>('[data-approval="apr_1"]')!
    fireEvent.touchStart(row, { touches: [{ clientX: 0, clientY: 0 }] })
    fireEvent.touchEnd(row, { changedTouches: [{ clientX: 200, clientY: 0 }] })
    expect(bff.decisions).toEqual([])
    expect(posts).toEqual([])
  })

  it('offers nothing to tick or swipe while the phone keys cannot be read', async () => {
    const bff = mockBff()
    const posts = onlyThePhoneKey(null)
    const list = await inbox()
    await waitFor(() => expect(queryClient.getQueryState(['money-devices'])?.status).toBe('error'))
    expect(list.queryByRole('checkbox')).toBeNull()
    expect(list.queryByRole('button', { name: 'Approve and always allow this…' })).toBeNull()
    const row = document.querySelector<HTMLElement>('[data-approval="apr_1"]')!
    fireEvent.touchStart(row, { touches: [{ clientX: 0, clientY: 0 }] })
    fireEvent.touchEnd(row, { changedTouches: [{ clientX: 200, clientY: 0 }] })
    expect(bff.decisions).toEqual([])
    expect(posts).toEqual([])
  })
})

const page = async () => {
  window.history.pushState({}, '', '/approvals')
  render(<App />)
  return within(await screen.findByRole('group', { name: 'Waiting for you' }))
}

/** Today at hh:mm on this device's clock, as an ISO time. */
const todayAt = (h: number, m: number) => {
  const d = new Date()
  d.setHours(h, m, 0, 0)
  return d.toISOString()
}

describe('Approvals in Pocket (B57.17)', () => {
  it('lists each agent’s request and each prepared payment, counted as the sidebar’s badge counts them', async () => {
    mockBff([], [PREPARED], 1)
    const waiting = await page()
    const row = document.querySelector<HTMLElement>('[data-approval="apr_1"]')!
    expect(row).toHaveTextContent('Researcher wants to pay Acme Hosting')
    expect(within(row).getByRole('link', { name: 'Researcher' })).toHaveAttribute('href', '/agents/agt_1')
    expect(within(row).getByRole('link', { name: 'Review' })).toHaveAttribute('href', '/chats?approval=apr_1')
    const prepared = document.querySelector<HTMLElement>('[data-prepared="preq_1"]')!
    expect(waiting.getByText('Your assistant prepared a payment to Acme Hosting')).toBeInTheDocument()
    expect(prepared).toHaveTextContent('INV-7 · from the company’s account · asked')
    expect(within(prepared).getByRole('link', { name: 'Review' })).toHaveAttribute('href', '/approve/preq_1')
    expect(screen.getByTestId('approvals-waiting')).toHaveTextContent('2 waiting')
    expect(await screen.findByRole('link', { name: 'Chats 2 waiting' })).toBeInTheDocument()
  })

  it('lists an agent’s send to a new address in Waiting for you, counted with the rest, and Review opens its answers (B57.202)', async () => {
    mockBff([], [], 1)
    const inner = vi.mocked(fetch).getMockImplementation()!
    const to = '0x1111111111111111111111111111111111111111'
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input) === '/api/agents/agt_1/crypto-sends'
        ? Response.json({
            sends: [{ id: 'cs_wait', agent_id: 'agt_1', direction: 'out', status: 'awaiting_owner', to, to_kind: 'address', network: 'base', token: 'USDC', amount_minor: 2_500_000, new_address: true, requested_by: 'key:k1', created_at: '2026-11-20T01:00:00Z', updated_at: '2026-11-20T01:00:00Z' }],
          })
        : String(input) === '/api/agents/agt_2/crypto-sends'
          ? Response.json({ sends: [] })
          : inner(input, init),
    )
    const waiting = await page()
    const row = await waiting.findByText('Researcher wants to send to a new address')
    const box = row.closest<HTMLElement>('[data-crypto-send="cs_wait"]')!
    expect(box).toHaveTextContent(`${to} on Base · asked`)
    expect(box).toHaveTextContent('2.50 USDC')
    await waitFor(() => expect(screen.getByTestId('approvals-waiting')).toHaveTextContent('2 waiting'))
    expect(await screen.findByRole('link', { name: 'Chats 2 waiting' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Sends to a new address')).toBeNull()
    expect(within(box).queryByRole('button', { name: 'Approve' })).toBeNull()
    fireEvent.click(within(box).getByRole('button', { name: 'Review' }))
    for (const name of ['Approve', 'Send a test amount first', 'Decline']) expect(within(box).getByRole('button', { name })).toBeInTheDocument()
  })

  it('names a listing it would use as a link, and where it is paid from and when it expires', async () => {
    mockBff([], [], 0)
    const inner = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input) === '/api/agents/approvals'
        ? new Response(
            JSON.stringify({
              approvals: [
                { id: 'apr_9', agent_id: 'agt_2', amount_ulxc: 9 * M, model: '', status: 'pending', created_at: todayAt(8, 41), expires_at: '2099-01-02T08:41:00Z',
                  memo: 'One use of Lead finder (version 3)', payee: { kind: 'listing', id: 'lst_1', name: 'Lead finder' },
                  paid_from: { kind: 'marketplace_bill', account_id: '', name: 'Your monthly marketplace bill', currency: 'USD', amount_minor: 900, balance_minor: null } },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        : inner(input, init),
    )
    await page()
    const row = document.querySelector<HTMLElement>('[data-approval="apr_9"]')!
    expect(row).toHaveTextContent('Buyer wants to use Lead finder')
    expect(within(row).getByRole('link', { name: 'Lead finder' })).toHaveAttribute('href', '/marketplace/listings/lst_1')
    expect(row).toHaveTextContent('One use of Lead finder (version 3) · on your monthly marketplace bill · expires 2 Jan at')
  })

  it('draws Expired and Closed, dates every decided row, names the agent that approved, and shows the newest five', async () => {
    mockBff(
      [
        { id: 'apr_6', agent_id: 'agt_1', amount_ulxc: M, model: 'gpt-5', status: 'expired', created_at: '2025-10-01T06:00:00Z', expires_at: '2025-10-02T06:00:00Z' },
        { id: 'apr_7', agent_id: 'agt_2', amount_ulxc: M, model: 'claude', status: 'withdrawn', created_at: '2025-10-03T06:02:00Z', decided_at: '2025-10-03T07:00:00Z' },
        { id: 'apr_8', agent_id: 'agt_1', amount_ulxc: M, model: '', status: 'denied', created_at: '2025-10-14T08:00:00Z', decided_at: '2025-10-14T09:12:00Z', memo: 'October hosting invoice', payee: { kind: 'company', id: 'ws_a', name: 'Acme Hosting' } },
        { id: 'apr_10', agent_id: 'agt_1', amount_ulxc: M, model: '', status: 'approved', created_at: todayAt(9, 0), decided_at: todayAt(9, 12), approved_by_agent_id: 'agt_2', payee: { kind: 'company', id: 'ws_d', name: 'Dock Labs' } },
        { id: 'apr_11', agent_id: 'agt_2', amount_ulxc: M, model: '', status: 'used', created_at: '2025-10-20T08:00:00Z', decided_at: '2025-10-20T08:30:00Z', payee: { kind: 'company', id: 'ws_b', name: 'Bolt Cloud' } },
        { id: 'apr_12', agent_id: 'agt_2', amount_ulxc: M, model: 'claude', status: 'expired', created_at: '2025-10-21T06:00:00Z', decided_at: '2025-10-21T07:00:00Z', expires_at: '2025-10-22T07:00:00Z' },
        { id: 'apr_13', agent_id: 'agt_2', amount_ulxc: M, model: 'claude', status: 'denied', created_at: '2025-09-01T06:00:00Z', decided_at: '2025-09-01T07:00:00Z' },
      ],
      [],
    )
    await page()
    const rows = Array.from(screen.getByTestId('approvals-decided').querySelectorAll<HTMLElement>('[data-decided]'))
    // Newest first, five of them: apr_13 (1 Sep) and apr_6 (2 Oct) are left out.
    expect(rows.map((r) => r.dataset.decided)).toEqual(['apr_10', 'apr_12', 'apr_11', 'apr_8', 'apr_7'])
    expect(rows[0]).toHaveTextContent('Researcher wants to pay Dock LabsA payment to a company · today at 09:12 by Buyer')
    expect(within(rows[0]).getByText('Approved')).toBeInTheDocument()
    expect(rows[1]).toHaveTextContent('Approved, but not used within 24 hours · 21 Oct')
    expect(within(rows[1]).getByText('Expired')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Approved and used')).toBeInTheDocument()
    expect(rows[3]).toHaveTextContent('October hosting invoice · 14 Oct')
    expect(rows[3]).not.toHaveTextContent('by ')
    expect(within(rows[3]).getByText('Declined')).toBeInTheDocument()
    expect(within(rows[4]).getByText('Closed')).toBeInTheDocument()
    expect(screen.getByText('The newest five. A request lasts 24 hours, and so does an approval its agent has not used yet.')).toBeInTheDocument()
  })

  // B57.162 — a prepared payment once decided (Lens B57.161) is listed with the agents' decided requests, newest five of both.
  it('lists decided prepared payments with the agents’ decided requests, newest five of both', async () => {
    const preparedDecided = (id: string, client: string, payee: string, status: string, decision: string, decidedAt: string, minor: number) => ({
      id, status, decision, summary: '1 payment', client, agent_id: '', totals: { USD: minor }, created_at: decidedAt, decided_at: decidedAt,
      items: [{ position: 1, payee_id: 'payee_1', payee_name: payee, currency: 'USD', amount_minor: minor, reference: 'INV-9', decision: 'needs_approval', reason: '' }],
    })
    mockBff(
      [
        { id: 'apr_7', agent_id: 'agt_2', amount_ulxc: M, model: 'claude', status: 'withdrawn', created_at: '2025-10-03T06:02:00Z', decided_at: '2025-10-03T07:00:00Z' },
        { id: 'apr_8', agent_id: 'agt_1', amount_ulxc: M, model: '', status: 'denied', created_at: '2025-10-14T08:00:00Z', decided_at: '2025-10-14T09:12:00Z', payee: { kind: 'company', id: 'ws_a', name: 'Acme Hosting' } },
        { id: 'apr_10', agent_id: 'agt_1', amount_ulxc: M, model: '', status: 'approved', created_at: todayAt(9, 0), decided_at: todayAt(9, 12), payee: { kind: 'company', id: 'ws_d', name: 'Dock Labs' } },
        { id: 'apr_13', agent_id: 'agt_2', amount_ulxc: M, model: 'claude', status: 'denied', created_at: '2025-09-01T06:00:00Z', decided_at: '2025-09-01T07:00:00Z' },
      ],
      [],
      undefined,
      [],
      [
        preparedDecided('preq_9', 'chat', 'Northwind Data', 'approved', 'Approved and paid', todayAt(10, 31), 18000),
        preparedDecided('preq_8', 'mcp:tlv_oc_claude', 'Acme Hosting', 'cancelled', 'Declined', '2025-10-15T09:00:00Z', 34000),
        preparedDecided('preq_7', 'chat', 'Bolt Cloud', 'expired', 'Expired', '2025-08-01T10:00:00Z', 1000),
      ],
    )
    await page()
    await waitFor(() => expect(screen.getByTestId('approvals-decided').querySelector('[data-decided="preq_9"]')).not.toBeNull())
    const rows = Array.from(screen.getByTestId('approvals-decided').querySelectorAll<HTMLElement>('[data-decided]'))
    // apr_13 (1 Sep) and preq_7 (1 Aug) are older than the newest five.
    expect(rows.map((r) => r.dataset.decided)).toEqual(['preq_9', 'apr_10', 'preq_8', 'apr_8', 'apr_7'])
    expect(rows[0]).toHaveTextContent('A payment to Northwind DataPrepared by Chat · today at 10:31')
    expect(rows[0]).toHaveTextContent('$180.00')
    expect(within(rows[0]).getByText('Approved and paid')).toBeInTheDocument()
    expect(rows[2]).toHaveTextContent('A payment to Acme HostingPrepared by Your assistant · 15 Oct')
    expect(within(rows[2]).getByText('Declined')).toBeInTheDocument()
  })

  it('a approves the focused request, d opens its sheet on Decline, and j moves between them', async () => {
    const bff = mockBff([], [], 2)
    await page()
    const [first, second] = Array.from(document.querySelectorAll<HTMLElement>('[data-approval]'))
    first.focus()
    fireEvent.keyDown(first, { key: 'j' })
    expect(document.activeElement).toBe(second)
    fireEvent.keyDown(second, { key: 'a' })
    await waitFor(() => expect(bff.decisions).toEqual([{ id: 'apr_2', decision: 'approve' }]))
    fireEvent.keyDown(document.querySelector<HTMLElement>('[data-approval="apr_1"]')!, { key: 'd' })
    expect(await screen.findByLabelText('Why (optional, the agent sees it)')).toBeInTheDocument()
    expect(window.location.search).toBe('?approval=apr_1&decline=1')
    expect(bff.decisions).toHaveLength(1)
  })

  it('sends nothing from the keys when only the phone holds a key', async () => {
    const bff = mockBff([], [], 1)
    const posts = onlyThePhoneKey()
    await page()
    await waitFor(() => expect(queryClient.getQueryState(['money-devices'])?.status).toBe('success'))
    const row = document.querySelector<HTMLElement>('[data-approval="apr_1"]')!
    fireEvent.keyDown(row, { key: 'a' })
    fireEvent.keyDown(row, { key: 'd' })
    expect(window.location.search).toBe('')
    expect(bff.decisions).toEqual([])
    expect(posts).toEqual([])
    // Lens refuses a passkey made here unsigned, and on Approvals the link would lead back to this page.
    expect(screen.queryByRole('button', { name: /Add this device|Approve with Face ID from now on/ })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Add this browser' })).toBeNull()
  })

  it('says how approving works, links each agent’s rules, and Approvals and devices', async () => {
    mockBff([], [], 0)
    window.history.pushState({}, '', '/approvals')
    render(<App />)
    expect(
      await screen.findByText('Nothing is waiting. A request or payment appears here when it is above an agent’s approval amount, or when Chat or an assistant prepares a payment.'),
    ).toBeInTheDocument()
    expect(screen.getByTestId('approvals-waiting')).toHaveTextContent('Nothing waiting')
    expect(screen.getByText(/decline it and the request is refused, and asking again the same way is refused for 24 hours\./)).toBeInTheDocument()
    const how = screen.getByLabelText('How you approve')
    expect(how).toHaveTextContent('On the webWith your passkey')
    expect(how).toHaveTextContent('If you declineThat request is refused, and asking again the same way is refused for 24 hours')
    expect(await screen.findByRole('link', { name: 'Researcher’s rules' })).toHaveAttribute('href', '/agents/agt_1/rules')
    expect(screen.getByRole('link', { name: 'Buyer’s rules' })).toHaveAttribute('href', '/agents/agt_2/rules')
    expect(screen.getByRole('link', { name: 'Approvals and devices' })).toHaveAttribute('href', '/settings/devices')
    expect(screen.getByRole('heading', { level: 1, name: 'Chats' }).closest('[data-design]')).toHaveAttribute('data-design', 'pocket')
    expect(document.body.textContent).not.toMatch(/Taly\b/)
  })
})

// B48.26 — another Talyvor agent asks Researcher to pay its request (Lens B48.10): the row and the sheet say who asks, how
// much in USDC and on which network, with the trust Talyvor has in the agent asking; never an amount in LXC.
describe('a request to be paid from another Talyvor agent', () => {
  it('shows "<agent> asks to be paid <amount> USDC on <network>" with its trust label, in the inbox and on the sheet', async () => {
    mockBff(
      [
        { id: 'apr_9', agent_id: 'agt_1', amount_ulxc: 0, model: '', status: 'pending', created_at: '2026-10-25T06:07:00Z', reason: 'Remy asks to be paid 12.5 USDC on base',
          memo: 'June report', payment_request_id: 'cpr_1', currency: 'USDC', amount_minor: 12_500_000, trust: 'Verified agent of Fixture Ltd' },
      ],
      [],
    )
    const list = await inbox()
    const row = within(list.getByTestId('approval-payment-request').closest('[data-approval]') as HTMLElement)
    // B57.292 — in Pocket: Lens's sentence with the amount as a figure and the network by name.
    expect(row.getByTestId('approval-payment-request').textContent).toMatch(/^Remy asks to be paid 12\.50\sUSDC on Base/)
    expect(row.getByTestId('approval-trust').textContent).toBe('Verified agent of Fixture Ltd')
    expect(row.getAllByText(/12\.50/)).toHaveLength(2)
    fireEvent.click(row.getByRole('link', { name: 'Review' }))
    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.getByText('Remy asks to be paid')).toBeInTheDocument()
    expect(sheet.getByTestId('approval-sheet-network').textContent).toBe('on Base')
    expect(sheet.getByTestId('approval-sheet-trust').textContent).toBe('Verified agent of Fixture Ltd')
  })
})
