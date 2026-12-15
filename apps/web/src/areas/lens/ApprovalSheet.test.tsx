import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { pressEverything } from '../../test/pressEverything'
import { b64u } from './passkeys'
import { listenForSounds } from '../../soundsAsked'

// B57.15 — the approval sheet, over the page you are on: ?approval=<id> on any page and /approvals#approval-<id> open
// it. It says what pays (Lens B57.11's paid_from), why it asks, the budget left after and when it expires, and each
// decision is signed with the passkey over that approval's challenge. The authenticator is stubbed (jsdom has none).

const M = 1_000_000
const bytes = (s: string) => new TextEncoder().encode(s)

/** Tomorrow at 09:17 on this machine's clock, as Lens's expires_at. */
function tomorrowAt917(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(9, 17, 0, 0)
  return d.toISOString()
}

type Approval = Record<string, unknown> & { id: string; status: string }

function acme(over: Partial<Approval> = {}): Approval {
  return {
    id: 'apr_A', agent_id: 'agt_1', amount_ulxc: 3_400 * M, model: '', status: 'pending', created_at: '2026-11-13T09:17:00Z',
    expires_at: tomorrowAt917(), payee: { kind: 'company', id: 'ws_acme', name: 'Acme Hosting' }, memo: 'October hosting invoice',
    paid_from: { kind: 'account', account_id: 'acc_1', name: 'Research’s US dollar account', currency: 'USD', amount_minor: 34_000, balance_minor: 40_000 },
    asks_above_ulxc: 2_500 * M, budget_left_after_ulxc: 4_200 * M,
    ...over,
  }
}

function mockBff({
  approvals = [acme()],
  phoneOnly = false,
  paused = false,
  proofs = {},
  given = [],
}: { approvals?: Approval[]; phoneOnly?: boolean; paused?: boolean; proofs?: Record<string, unknown>; given?: Array<Record<string, unknown>> } = {}) {
  const decisions: Array<{ id: string; decision: string; body: Record<string, unknown> }> = []
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (url === '/api/lxc/topup-options') return json({ usd_per_lxc: 0.1, allowed_usd_cents: [] })
    if (url === '/api/money/devices')
      return json({ devices: phoneOnly ? [{ id: 'dev_1', name: 'iPhone', created_at: '2026-11-01T09:00:00Z' }] : [] })
    if (url === '/api/agents/passkeys')
      return json({ passkeys: phoneOnly ? [] : [{ credential_id: b64u(bytes('cred1')), name: 'This Mac', created_at: '2026-11-01T09:00:00Z' }] })
    if (url === '/api/agents' && method === 'GET')
      return json({
        workspace_balance_ulxc: 10_000 * M, allocated_ulxc: 4_000 * M, unallocated_ulxc: 6_000 * M, spent_ulxc: 0,
        agents: [
          { id: 'agt_1', name: 'Research', balance_ulxc: 4_000 * M, spent_ulxc: 0, keys: [], created_at: '2026-10-01T09:00:00Z', owner_user_id: 'ws_1', ...(paused ? { paused_at: '2026-11-13T08:00:00Z' } : {}) },
          { id: 'agt_2', name: 'Sales', balance_ulxc: 1_000 * M, spent_ulxc: 0, keys: [], created_at: '2026-10-01T09:00:00Z', owner_user_id: 'ws_1' },
        ],
      })
    if (url === '/api/agents/approvals') return json({ approvals })
    // B52.42 — the assistants connected, by the OAuth client Lens names on an approval filed through one.
    if (url === '/api/connect/assistants')
      return json({ assistants: [{ id: 'g-1', name: 'Claude', client_id: 'c-claude', scopes: ['payments:send'], connected_at: '2026-11-01T09:00:00Z', last_used_at: '2026-11-13T09:00:00Z', calls: [] }] })
    // B28.42 — the roles the owner gave, which name a member who decided by their role.
    if (url === '/api/workspace/roles') return json({ items: given })
    if (url === '/api/money/payment-requests?status=pending_approval') return json({ requests: [] })
    const challenge = /^\/api\/agents\/approvals\/([^/]+)\/challenge$/.exec(url)
    if (challenge) return json({ challenge: b64u(bytes(`challenge-${challenge[1]}`)), allow_credentials: [b64u(bytes('cred1'))] })
    const decision = /^\/api\/agents\/approvals\/([^/]+)\/(approve|deny)$/.exec(url)
    if (decision) {
      decisions.push({ id: decision[1], decision: decision[2], body })
      const a = approvals.find((x) => x.id === decision[1])!
      // B28.40 — over the second-approver line (Lens B28.315): the first approval leaves it waiting, and the same person again is refused.
      if (decision[2] === 'approve' && a.over_second_approver_line) {
        if (a.waiting_for_second_approver) return json({ error: 'economy: approved by you; waiting for a second approver', code: 'same_approver' }, 409)
        a.waiting_for_second_approver = true
        return json(a)
      }
      a.status = decision[2] === 'approve' ? 'approved' : 'denied'
      return json(a)
    }
    if (/^\/api\/agents\/agt_\d\/rules$/.test(url)) return json({ max_per_request_ulxc: 0, daily_limit_ulxc: 0, monthly_limit_ulxc: 20_000 * M, approval_above_ulxc: 2_500 * M })
    if (/statement/.test(url)) return json({ lines: [] })
    const proof = /^\/api\/payment-proofs\/([^/]+)$/.exec(url)
    if (proof && proofs[proof[1]]) return json(proofs[proof[1]])
    return new Response('null', { status: 404 })
  })
  const get = vi.fn(async (opts: CredentialRequestOptions) => {
    const c = new TextDecoder().decode(opts.publicKey!.challenge as Uint8Array)
    return {
      rawId: bytes('cred1').buffer,
      response: { clientDataJSON: bytes(`cd-${c}`).buffer, authenticatorData: bytes('authdata').buffer, signature: bytes(`sig-over-${c}`).buffer },
    }
  })
  Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
  return { decisions, get }
}

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/money')
})

async function openSheet(path: string) {
  window.history.pushState({}, '', path)
  render(<App />)
  return screen.findByRole('dialog', { name: /wants to (pay|use)/ })
}

describe('the approval sheet', () => {
  it('B52.42: names the connected assistant a payment was asked through, on Approvals and in the sheet', async () => {
    mockBff({ approvals: [acme({ connect_client_id: 'c-claude' }), acme({ id: 'apr_B', connect_client_id: 'c-gone', memo: 'Pays a request' })] })
    window.history.pushState({}, '', '/approvals')
    render(<App />)
    const row = (await screen.findByText(/October hosting invoice/)).closest<HTMLElement>('[data-approval]')!
    await waitFor(() => expect(row).toHaveTextContent('asked through Claude'))
    // An assistant no longer connected is still said to be one.
    expect(document.querySelector('[data-approval="apr_B"]')).toHaveTextContent('asked through a connected assistant')

    fireEvent.click(within(row).getByRole('link', { name: 'Review' }))
    const sheet = await screen.findByRole('dialog', { name: /wants to pay/ })
    expect(within(sheet).getByText('Asked through')).toBeInTheDocument()
    expect(within(sheet).getByTestId('approval-sheet-assistant')).toHaveTextContent('Claude')
  })

  it('opens over Home from ?approval=<id> with every fact, and approves signed with the passkey', async () => {
    const { decisions, get } = mockBff()
    const sheet = await openSheet('/money?approval=apr_A')
    // Home is still the page under it, and its waiting row opens this same sheet over it.
    expect(within(await screen.findByTestId('home-approvals')).getByRole('link', { name: /Research/ })).toHaveAttribute('href', '/money?approval=apr_A')
    expect(sheet).toHaveTextContent('Research wants to pay')
    expect(sheet).toHaveTextContent('October hosting invoice')
    expect(sheet).toHaveTextContent('to Acme Hosting')
    const facts = sheet.querySelector('dl')!
    expect(facts).toHaveTextContent('Why it’s askingIt asks you above $250.00')
    expect(facts).toHaveTextContent('Paid fromResearch’s US dollar account (holds $400.00)')
    expect(await within(sheet).findByTestId('approval-budget-left')).toHaveTextContent(/^\$420\.00 of \$2,000\.00$/)
    expect(facts).toHaveTextContent('ExpiresTomorrow at 09:17')
    expect(sheet).not.toHaveTextContent(/LXC/)
    expect(sheet).toHaveTextContent('This approves this payment only. Approving or declining asks for your passkey.')
    expect(within(sheet).getByRole('link', { name: 'Open Research' })).toHaveAttribute('href', '/agents/agt_1')

    const sounds = listenForSounds()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Approve with your passkey' }))
    expect(await screen.findByText('Approved: Acme Hosting, $340.00')).toBeInTheDocument()
    // B61.128 — the passkey's yes, then approved, once Lens has answered.
    expect(sounds()).toEqual(['tick', 'approved'])
    expect(screen.getByText('It goes through the next time Research sends it, once, within 24 hours.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(window.location.search).toBe('')
    expect(get).toHaveBeenCalledTimes(1)
    expect(decisions).toEqual([
      { id: 'apr_A', decision: 'approve', body: { assertion: expect.objectContaining({ signature: b64u(bytes('sig-over-challenge-apr_A')) }) } },
    ])
  })

  it.each([
    ['a listing’s use on the monthly bill', { payee: { kind: 'listing', id: 'lst_1', name: 'Lead finder' }, memo: 'One use of Lead finder (version 3)', paid_from: { kind: 'marketplace_bill', account_id: 'ws_1', name: 'Your monthly marketplace bill', currency: 'USD', amount_minor: 34_000, balance_minor: null } }, 'Research wants to use', 'Paid fromYour monthly marketplace bill'],
    ['the agent’s card', { paid_from: { kind: 'card', account_id: 'crd_1', name: 'Research’s card', currency: 'USD', amount_minor: 34_000, balance_minor: null } }, 'Research wants to pay', 'Paid fromResearch’s card'],
  ])('says what pays: %s', async (_, over, title, paid) => {
    mockBff({ approvals: [acme(over as Partial<Approval>)] })
    const sheet = await openSheet('/money?approval=apr_A')
    expect(sheet).toHaveTextContent(title)
    expect(sheet.querySelector('dl')).toHaveTextContent(paid)
  })

  it('names no “Paid from” for a request the agent’s LXC pays: the LXC balance is not drawn (B61.14)', async () => {
    mockBff({ approvals: [acme({ paid_from: { kind: 'lxc', account_id: 'agt_1', name: 'Research’s LXC balance', currency: 'LXC', amount_minor: 3_400 * M, balance_minor: 4_000 * M } })] })
    const sheet = await openSheet('/money?approval=apr_A')
    expect(sheet).toHaveTextContent('Research wants to pay')
    const facts = sheet.querySelector('dl')!
    expect(facts).toHaveTextContent('Why it’s askingIt asks you above $250.00')
    expect(facts).not.toHaveTextContent('Paid from')
    expect(sheet).not.toHaveTextContent(/LXC/)
  })

  it('declines with a reason, signed, from its reason form', async () => {
    const { decisions } = mockBff()
    const sheet = await openSheet('/agents/agt_1?approval=apr_A')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Decline' }))
    const form = await screen.findByRole('dialog', { name: 'Decline Research’s payment?' })
    expect(form).toHaveTextContent('$340.00 to Acme Hosting. The same request is then refused without asking you for 24 hours.')
    fireEvent.change(within(form).getByLabelText('Why (optional, the agent sees it)'), { target: { value: 'not this month' } })
    const sounds = listenForSounds()
    fireEvent.click(within(form).getByRole('button', { name: 'Decline' }))
    expect(await screen.findByText('Declined. Research’s payment is refused')).toBeInTheDocument()
    expect(sounds()).toEqual(['tick', 'declined'])
    expect(screen.getByText('And the same request is refused without asking you for 24 hours.')).toBeInTheDocument()
    expect(decisions).toEqual([
      { id: 'apr_A', decision: 'deny', body: { assertion: expect.objectContaining({ signature: b64u(bytes('sig-over-challenge-apr_A')) }), reason: 'not this month' } },
    ])
  })

  it('over a Business’s second approver line, says why it asks and that the first approval waits for a second approver', async () => {
    const { decisions } = mockBff({ approvals: [acme({ over_second_approver_line: true })] })
    const sheet = await openSheet('/money?approval=apr_A')
    expect(sheet.querySelector('dl')).toHaveTextContent('Why it’s askingOver the second approver line')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Approve with your passkey' }))
    expect(await screen.findByText('Approved by you. Waiting for a second approver.')).toBeInTheDocument()
    expect(screen.getByText('Nothing is paid until a second person approves it.')).toBeInTheDocument()
    expect(screen.queryByText(/^Approved: /)).toBeNull()
    expect(decisions.map((d) => d.decision)).toEqual(['approve'])
  })

  it('says a payment started in the agent’s quiet hours asks for that, and names no approval amount (B41.9)', async () => {
    mockBff({ approvals: [acme({ in_quiet_hours: true, rule: 'quiet_hours', asks_above_ulxc: null })] })
    const sheet = await openSheet('/money?approval=apr_A')
    expect(sheet.querySelector('dl')).toHaveTextContent('Why it’s askingStarted in its quiet hours')
    expect(sheet.querySelector('dl')).not.toHaveTextContent('It asks you above')
  })

  it('says a payment held for its payee’s country or currency asks for that, and names no approval amount (B41.10)', async () => {
    mockBff({ approvals: [acme({ payee_country_asked: true, rule: 'payee_country', asks_above_ulxc: null })] })
    const sheet = await openSheet('/money?approval=apr_A')
    expect(sheet.querySelector('dl')).toHaveTextContent('Why it’s askingIts payee’s country')
    expect(sheet.querySelector('dl')).not.toHaveTextContent('It asks you above')
  })

  it('refuses the same person’s second approval over the line in words', async () => {
    mockBff({ approvals: [acme({ over_second_approver_line: true, waiting_for_second_approver: true })] })
    const sheet = await openSheet('/money?approval=apr_A')
    expect(within(sheet).getByTestId('approval-sheet-second')).toHaveTextContent('Approved once. Waiting for a second approver.')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Approve with your passkey' }))
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Approved by you. Waiting for a second approver.')
  })

  it('says a paused agent’s approval waits until it runs again', async () => {
    mockBff({ paused: true })
    const sheet = await openSheet('/money?approval=apr_A')
    expect(await within(sheet).findByText('Research is paused: nothing goes through until it runs again. An approval lasts 24 hours.')).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Approve with your passkey' }))
    expect(await screen.findByText('Research is paused: it goes through once Research runs again and sends it, within 24 hours.')).toBeInTheDocument()
  })

  it('says an expired request and one already decided in words, with nothing to approve', async () => {
    mockBff({ approvals: [acme({ status: 'expired' }), acme({ id: 'apr_B', status: 'denied' })] })
    let sheet = await openSheet('/money?approval=apr_A')
    expect(sheet).toHaveTextContent('This request expired. If Research asks again, it waits for you again.')
    expect(within(sheet).queryByRole('button', { name: /Approve|Decline/ })).toBeNull()
    cleanup()
    sheet = await openSheet('/?approval=apr_B')
    expect(sheet).toHaveTextContent('Already decided: declined.')
    expect(within(sheet).queryByRole('button', { name: /Approve|Decline/ })).toBeNull()
  })

  // B28.39 — an approval the agent has not used yet ends 24 hours from the tap (Lens B50.18, proven over these routes by
  // B28.314): the sheet and the Decided row say until when, and once Lens reads it expired, that nothing was paid.
  it('says until when an unused approval lasts, and that one past its end expired unused with nothing paid', async () => {
    mockBff({
      approvals: [
        acme({ status: 'approved', decided_at: '2026-11-13T09:20:00Z' }),
        acme({ id: 'apr_B', status: 'expired', decided_at: '2026-11-13T09:20:00Z', expires_at: '2026-11-14T09:20:00Z' }),
      ],
    })
    let sheet = await openSheet('/chats?approval=apr_A')
    expect(within(sheet).getByTestId('approval-sheet-ends')).toHaveTextContent(
      /^Not used yet: it goes through the next time Research sends it, once, until tomorrow at 09:17\. After that it expires and Research asks you again\.$/,
    )
    const rows = await screen.findByTestId('approvals-decided')
    const unused = rows.querySelector<HTMLElement>('[data-decided="apr_A"]')!
    expect(within(unused).getByTestId('decided-ends')).toHaveTextContent(/^Not used yet: it expires tomorrow at 09:17$/)
    const lapsed = rows.querySelector<HTMLElement>('[data-decided="apr_B"]')!
    expect(lapsed).toHaveTextContent('Approved, but not used within 24 hours')
    expect(within(lapsed).getByText('Expired')).toBeInTheDocument()
    expect(within(lapsed).queryByTestId('decided-ends')).toBeNull()
    cleanup()
    sheet = await openSheet('/chats?approval=apr_B')
    expect(within(sheet).getByTestId('approval-sheet-state')).toHaveTextContent(
      /^This approval expired: Research did not use it within 24 hours, so nothing was paid\. If Research asks again, it waits for you again\.$/,
    )
    expect(within(sheet).queryByTestId('approval-sheet-ends')).toBeNull()
  })

  // B57.239 — in Pocket, the unused approval's end is the sheet's line under its facts, with its tick, as w-home+sheet-A
  // draws "You approved this payment"; a lapsed one's end is a fact that says it expired, not when it expires.
  it('draws an unused approval’s end as the sheet’s line under its facts, and a lapsed one’s as Expired', async () => {
    mockBff({
      approvals: [
        acme({ status: 'approved', decided_at: '2026-11-13T09:20:00Z' }),
        acme({ id: 'apr_B', status: 'expired', decided_at: '2026-11-13T09:20:00Z', expires_at: '2026-11-14T09:20:00Z' }),
      ],
    })
    let sheet = await openSheet('/chats?approval=apr_A')
    const ends = within(sheet).getByTestId('approval-sheet-ends')
    expect(ends.parentElement?.querySelector('svg')).not.toBeNull()
    expect(ends.compareDocumentPosition(within(sheet).getByTestId('approval-sheet-state')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(sheet).getByText('Expires').nextElementSibling).toHaveTextContent('Tomorrow at 09:17')
    cleanup()
    sheet = await openSheet('/chats?approval=apr_B')
    expect(within(sheet).queryByText('Expires')).toBeNull()
    expect(within(sheet).getByText('Expired').nextElementSibling).toHaveTextContent('14 Nov at')
  })

  // B28.42 — who approved or declined, and an optional note for the record (Lens B28.317's decided_by and decision_note).
  it('sends a note for the record with the approval, and a decided one names who decided it and shows the note', async () => {
    const { decisions } = mockBff()
    let sheet = await openSheet('/chats?approval=apr_A')
    fireEvent.change(within(sheet).getByLabelText('Note for the record (optional, the agent does not see it)'), { target: { value: '  agreed on the call ' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Approve with your passkey' }))
    await waitFor(() => expect(decisions).toHaveLength(1))
    expect(decisions[0]).toEqual({ id: 'apr_A', decision: 'approve', body: { assertion: expect.anything(), note: 'agreed on the call' } })
    cleanup()
    queryClient.clear()
    vi.restoreAllMocks()

    mockBff({
      approvals: [
        acme({ status: 'approved', decided_at: '2026-11-13T09:20:00Z', decided_by: 'jwt:user:ws_1', decision_note: 'agreed on the call' }),
        acme({ id: 'apr_B', status: 'denied', decided_at: '2026-11-13T09:21:00Z', decided_by: 'jwt:user:pada:role:approver', decision_note: 'over budget for Q4' }),
        acme({ id: 'apr_C', status: 'denied', decided_at: '2026-11-13T09:22:00Z', decided_by: 'jwt:user:pbob:role:admin' }),
      ],
      given: [{ email: 'ada@northwind.example', role: 'approver', signed_in: true, granted_at: '2026-11-01T09:00:00Z', user_id: 'pada' }],
    })
    sheet = await openSheet('/chats?approval=apr_B')
    expect(await within(sheet).findByTestId('approval-sheet-record')).toHaveTextContent(/^Declined by ada@northwind\.example\.Note: “over budget for Q4”$/)
    const rows = await screen.findByTestId('approvals-decided')
    const mine = rows.querySelector<HTMLElement>('[data-decided="apr_A"]')!
    expect(mine).toHaveTextContent(' by you')
    expect(within(mine).getByTestId('decision-note')).toHaveTextContent(/^Note: “agreed on the call”$/)
    expect(rows.querySelector('[data-decided="apr_B"]')).toHaveTextContent(' by ada@northwind.example')
    const unnamed = rows.querySelector<HTMLElement>('[data-decided="apr_C"]')!
    expect(unnamed).toHaveTextContent(' by an Admin')
    expect(within(unnamed).queryByTestId('decision-note')).toBeNull()
  })

  it('sends nothing from a workspace whose only key is the phone’s', async () => {
    const { decisions } = mockBff({ phoneOnly: true })
    const sheet = await openSheet('/money?approval=apr_A')
    expect(await within(sheet).findByText('Approve this on your phone: it is waiting in Talyvor there.')).toBeInTheDocument()
    expect(within(sheet).getByRole('link', { name: 'Add this browser' })).toHaveAttribute('href', '/settings/devices')
    expect(within(sheet).queryByRole('button', { name: /Approve|Decline/ })).toBeNull()
    expect(decisions).toEqual([])
  })

  it('opens from /approvals#approval-<id>, the address a notification opens, and the x closes it', async () => {
    mockBff()
    const sheet = await openSheet('/approvals#approval-apr_A')
    expect(sheet).toHaveTextContent('Research wants to pay')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(window.location.pathname).toBe('/chats')
    expect(window.location.hash).toBe('')
  })

  // B62.10 — Lens B62.9 keeps a payment an approval approved that was stopped, and says which field differed first.
  it.each(['payee', 'amount', 'currency', 'agent'])('says in one sentence why a payment it approved was stopped: the %s', async (changed) => {
    const sentence = `Stopped: the ${changed} changed after you approved.`
    mockBff({ approvals: [acme({ status: 'approved', decided_at: '2026-11-13T09:20:00Z', stopped: { changed, at: '2026-11-13T09:30:00Z' } })] })
    const sheet = await openSheet('/chats?approval=apr_A')
    expect(within(sheet).getByTestId('approval-stopped')).toHaveTextContent(new RegExp(`^${sentence}$`))
    expect(within(await screen.findByTestId('approvals-decided')).getByTestId('decided-stopped')).toHaveTextContent(new RegExp(`^${sentence}$`))
  })

  it('says nothing was stopped for an approval Lens kept no stop for', async () => {
    mockBff({ approvals: [acme({ status: 'approved', decided_at: '2026-11-13T09:20:00Z', stopped: null })] })
    const sheet = await openSheet('/chats?approval=apr_A')
    expect(sheet).toHaveTextContent('Already decided: approved.')
    expect(within(sheet).queryByTestId('approval-stopped')).toBeNull()
    expect(within(await screen.findByTestId('approvals-decided')).queryByTestId('decided-stopped')).toBeNull()
  })

  it('opens a used approval’s proof from its Decided row, read by the approval’s id', async () => {
    const ACME = { kind: 'company', id: 'ws_acme', name: 'Acme Hosting' }
    mockBff({
      approvals: [acme({ status: 'used', decided_at: '2026-11-13T09:20:00Z', task: 'Pay October’s hosting' })],
      proofs: {
        apr_A: {
          id: 'pp_A', approval_id: 'apr_A', rule: 'approval_above', rules_version: 4, key_kind: 'passkey', key_id: b64u(bytes('cred1')),
          signed_at: '2026-11-13T09:20:00Z', created_at: '2026-11-13T09:25:00Z', verified: true,
          shown: { agent_id: 'agt_1', agent_name: 'Research', payee: ACME, amount_minor: 34_000, currency: 'USD' },
          sent: { agent_id: 'agt_1', payee: ACME, amount_minor: 34_000, currency: 'USD', rail: 'account', reference: 'ref_A' },
        },
      },
    })
    window.history.pushState({}, '', '/approvals')
    render(<App />)
    const row = (await screen.findByTestId('approvals-decided')).querySelector('[data-decided="apr_A"]') as HTMLElement
    fireEvent.click(within(row).getByRole('link', { name: 'Proof' }))
    const sheet = await screen.findByRole('dialog', { name: /wants to pay/ })
    const proof = await within(sheet).findByTestId('payment-proof')
    expect(proof).toHaveTextContent('You approved$340.00 to Acme Hosting')
    expect(proof).toHaveTextContent('What was sent$340.00 to Acme Hosting')
    await waitFor(() => expect(proof).toHaveTextContent('Signed withPasskey on This Mac'))
    expect(proof).toHaveTextContent('The signature checks out')
    expect(within(proof).getByRole('button', { name: 'Copy the proof' })).toBeEnabled()
    expect(sheet).toHaveTextContent('Already decided: approved and used.')
  })

  it('pressEverything finds no dead control with the sheet open over Approvals', async () => {
    const report = await pressEverything('/chats?approval=apr_1')
    expect(report.pressed).toBeGreaterThan(0)
    expect(report.dead).toEqual([])
  }, 300_000)
})
