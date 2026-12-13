import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'
import { afterDecision, answered, currencySign, dayPill, firstLine } from './AgentThread'
import { b64u } from './passkeys'

// B68.9 — a chat with an agent on the web (talyvor-chat CHAT-DESIGN.md section 3, screen 2): the first line always
// first, the thread in Lens's order with its day pills, owner and agent bubbles, money only ever as solid cards (a
// receipt, a decision, and a request waiting as its request card, B68.10), the read marker posted on opening, the composer posting to /messages and showing the reply when it lands, and "[Name]'s money" opening
// today's sheets and pages.

const ID = 'agt_research'
const now = new Date()
const today = (h: number, m: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m).toISOString()
const earlier = (h: number, m: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3, h, m).toISOString()
// B68.79 — a waiting request ends two hours after the test's now, never at a fixed hour: at today(23, 0) it had already
// ended from 09:00 to 10:00 UTC (vitest runs at UTC+14), and the card said Expired.
const ends = new Date(now.getTime() + 2 * 3_600_000)
const endsLine = `Expires ${ends.getDate() === now.getDate() ? 'today' : 'tomorrow'} at ${ends.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`

const SUMMARY = {
  as_of: today(9, 0),
  agent: { id: ID, name: 'Juno', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: earlier(9, 0), description: 'Your Travel agent', fiat_currency: 'EUR' },
  made_at: earlier(9, 0),
  owner_user_id: 'user-owner',
  safe_to_spend: [],
  month: { start: earlier(0, 0), end: today(23, 0), spent_ulxc: 0, forecast_ulxc: 0, runs_out_at: null, runs_out_on: null, monthly_limit_ulxc: 0 },
  approvals: [],
  statement: [],
  statement_time_zone: 'Europe/London',
  rules: null,
  card: { status: 'none', last_declined: null },
  currency_accounts: [{ id: 'macc_juno', agent_id: ID, currency: 'EUR', purpose: 'agent', status: 'open', name: 'EUR account', balance_minor: 60000 }],
}

const msg = (id: string, author: 'owner' | 'agent', body: string, at: string) => ({ kind: 'message', at, message: { id, author, author_id: author === 'owner' ? 'user-owner' : ID, body, created_at: at } })
const lisbon = { kind: 'company', id: 'payee_ls', name: 'Lisbon Stay' }

const ITEMS = [
  msg('1', 'owner', 'Find me a direct flight to Lisbon, 14 to 17 November. Under €200.', earlier(13, 58)),
  msg('2', 'agent', 'Found one with Skyline Air. €186.40 is inside my rules, so it is booked.', earlier(14, 5)),
  {
    kind: 'receipt',
    at: earlier(14, 5),
    receipt: { id: 'prf_1', amount: { minor: 18640, currency: 'EUR' }, payee: { kind: 'merchant', id: '', name: 'Skyline Air' }, rail: 'card', approved: false },
  },
  msg('3', 'agent', 'Lisbon Stay in Alfama, 3 nights, is €412.00. That is above my €250.00 limit, so it needs your yes.', today(9, 17)),
  {
    kind: 'request',
    at: today(9, 17),
    request: { approval_id: 'apr_wait', amount: { minor: 41200, currency: 'EUR' }, payee: lisbon, rule: 'approval_above', asks_above: null, left_this_month_after: null, expires_at: ends.toISOString() },
  },
  {
    kind: 'decision',
    at: today(9, 20),
    request: {
      approval_id: 'apr_done', amount: { minor: 9000, currency: 'EUR' }, payee: lisbon, rule: 'approval_above', asks_above: null, left_this_month_after: null, expires_at: null,
      outcome: 'approved', decided_at: today(9, 41), by: { kind: 'owner', user_id: 'user-owner' },
    },
  },
  {
    kind: 'receipt',
    at: today(9, 42),
    receipt: { id: 'prf_2', amount: { minor: 9000, currency: 'EUR' }, payee: lisbon, rail: 'account', approved: true, approval_id: 'apr_done', by: { kind: 'owner', user_id: 'user-owner' } },
  },
]

let calls: [string, string, string | undefined][] = []
let overrides: Record<string, unknown> = {}

async function open(items: unknown[] = ITEMS, more: Record<string, unknown> = {}) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  calls = []
  overrides = {
    '/auth/me': { mode: 'oidc', authenticated: true, user: { sub: 'user-owner', email: 'o@example.com' } },
    [`/api/agents/${ID}/summary`]: SUMMARY,
    [`/api/agents/${ID}/thread`]: { agent_id: ID, items, read_at: null },
    [`/api/agents/${ID}/read`]: { agent_id: ID, read_at: now.toISOString() },
    [`/api/agents/${ID}/pause`]: { paused: true },
    ...more,
  }
  populatedBff(
    (impl) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown, init?: RequestInit) => {
        calls.push([init?.method ?? 'GET', String(input), typeof init?.body === 'string' ? init.body : undefined])
        return impl(input)
      }) as never),
    overrides,
  )
  window.history.pushState({}, '', `/chats?chat=${ID}`)
  render(<App />)
  const thread = await screen.findByTestId('thread')
  await screen.findByTestId('thread-header')
  await settleQueries(queryClient, waitFor)
  return thread
}

/** The thread's pieces in the order drawn, by kind. */
const order = (thread: HTMLElement) =>
  [...thread.children].map((el) => el.getAttribute('data-testid')).filter((t): t is string => !!t && t.startsWith('thread-'))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe('a chat with an agent (B68.9)', () => {
  it('draws the first line first, then the thread in Lens’s order with a pill for each day', async () => {
    const thread = await open()
    expect(order(thread)).toEqual([
      'thread-first-line',
      'thread-day',
      'thread-bubble-row',
      'thread-bubble-row',
      'thread-receipt',
      'thread-day',
      'thread-bubble-row',
      'thread-request',
      'thread-decision',
      'thread-receipt',
    ])
    expect(screen.getByTestId('thread-first-line').textContent).toBe(firstLine('Juno'))
    expect(screen.getAllByTestId('thread-day').map((d) => d.textContent)).toEqual([dayPill(earlier(13, 58)), 'Today'])
    expect(screen.getAllByTestId('thread-bubble').map((b) => b.getAttribute('data-author'))).toEqual(['owner', 'agent', 'agent'])
  })

  it('keeps the first line first even in an empty thread', async () => {
    const thread = await open([])
    expect(order(thread)).toEqual(['thread-first-line'])
  })

  it('never draws money as a bubble: receipts, decisions and requests are solid cards from Lens’s records', async () => {
    await open()
    for (const b of screen.getAllByTestId('thread-bubble')) expect(b.querySelector('[data-solid]')).toBeNull()
    const solid = document.querySelectorAll('[data-testid="thread"] [data-solid="true"]')
    expect([...solid].map((el) => el.getAttribute('data-testid'))).toEqual(['thread-receipt', 'thread-request', 'thread-decision', 'thread-receipt'])
    for (const el of solid) expect(el.closest('[data-testid="thread-bubble"]')).toBeNull()
    const [inside, approved] = screen.getAllByTestId('thread-receipt')
    expect(inside.textContent).toContain('€186.40')
    expect(inside.textContent).toContain('Inside Juno’s rules')
    expect(approved.textContent).toContain('Approved by you')
    expect(screen.getByTestId('thread-decision').textContent).toContain('Approved by you')
  })

  it('opens the payment from a receipt', async () => {
    await open()
    const [inside, approved] = screen.getAllByTestId('thread-receipt-open')
    expect(inside.getAttribute('href')).toBe(`/agents/${ID}`)
    expect(approved.getAttribute('href')).toBe(`/chats?chat=${ID}&approval=apr_done`)
  })

  it('names the agent with its label, job and balance in the header', async () => {
    await open()
    const header = screen.getByTestId('thread-header')
    expect(within(header).getByTestId('chat-label').textContent).toBe('AI agent')
    expect(within(header).getByTestId('thread-agent').getAttribute('href')).toBe(`/chats/agent/${ID}`)
    await waitFor(() => expect(within(header).getByTestId('thread-agent-line').textContent).toBe('Your Travel agent · €600.00'))
  })

  it('marks the chat read when it opens', async () => {
    await open()
    await waitFor(() => expect(calls.some(([m, u]) => m === 'POST' && u === `/api/agents/${ID}/read`)).toBe(true))
  })

  it('posts a message and shows the agent’s reply when it lands', async () => {
    await open()
    overrides[`/api/agents/${ID}/messages`] = { id: '9', author: 'owner', author_id: 'user-owner', body: 'Book the cheaper one', created_at: today(10, 0) }
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Juno' }), { target: { value: 'Book the cheaper one' } })
    // The reply turn has written its answer by the time the thread is read again.
    overrides[`/api/agents/${ID}/thread`] = {
      agent_id: ID,
      items: [...ITEMS, msg('9', 'owner', 'Book the cheaper one', today(10, 0)), msg('10', 'agent', 'Done, the cheaper one is held.', today(10, 0))],
      read_at: null,
    }
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.getAllByTestId('thread-bubble').at(-1)?.textContent).toContain('Done, the cheaper one is held.'))
    const sent = calls.filter(([m, u]) => m === 'POST' && u === `/api/agents/${ID}/messages`)
    expect(sent.map(([, , body]) => body)).toEqual([JSON.stringify({ body: 'Book the cheaper one' })])
    expect((screen.getByRole('textbox', { name: 'Message Juno' }) as HTMLInputElement).value).toBe('')
  })

  it('opens “Juno’s money”, whose entries open today’s sheets and pages', async () => {
    await open()
    const button = screen.getByTestId('thread-money')
    expect(button.textContent).toBe('€')
    fireEvent.click(button)
    let sheet = await screen.findByRole('dialog', { name: 'Juno’s money' })
    expect(within(sheet).getByRole('link', { name: /^Change a limit/ }).getAttribute('href')).toBe(`/agents/${ID}/rules`)
    fireEvent.click(within(sheet).getByRole('button', { name: /^Add money/ }))
    expect(await screen.findByRole('dialog', { name: 'Add money to Juno' })).toBeTruthy()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add money to Juno' })).toBeNull())
    fireEvent.click(button)
    sheet = await screen.findByRole('dialog', { name: 'Juno’s money' })
    fireEvent.click(within(sheet).getByRole('button', { name: /^Take back/ }))
    expect(await screen.findByRole('dialog', { name: 'Take back from Juno' })).toBeTruthy()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Take back from Juno' })).toBeNull())
    fireEvent.click(button)
    sheet = await screen.findByRole('dialog', { name: 'Juno’s money' })
    fireEvent.click(within(sheet).getByRole('button', { name: /^Pause Juno/ }))
    await waitFor(() => expect(calls.some(([m, u]) => m === 'POST' && u === `/api/agents/${ID}/pause`)).toBe(true))
  })
})

describe('the thread’s small parts (B68.9)', () => {
  it('says a currency by its sign, and the code where it has none', () => {
    expect(currencySign('EUR')).toBe('€')
    expect(currencySign('GBP')).toBe('£')
    expect(currencySign('USDC')).toBe('USDC')
  })

  it('is answered once an agent message follows the owner’s, or Lens stopped the turn', () => {
    const items = [msg('1', 'owner', 'hi', today(9, 0))] as Parameters<typeof answered>[0]
    expect(answered(items, '1')).toBe(false)
    expect(answered([...items, msg('2', 'agent', 'hello', today(9, 1))] as typeof items, '1')).toBe(true)
    expect(answered([{ ...items[0], message: { ...items[0].message!, stopped: 'Juno’s limit stopped this reply.' } }], '1')).toBe(true)
  })
})

// B68.10 — the request card in the thread (CHAT-DESIGN.md section 3, "A request" and "A decision"): Approve and Decline
// make the approval sheet's own call, signed with the passkey exactly as the sheet signs it; a press sends once; a
// request past its end says it expired, with no buttons; once decided it is drawn as its decision card. The authenticator
// is stubbed (jsdom has none), as in ApprovalSheet.test.tsx.
describe('the request card (B68.10)', () => {
  const bytes = (t: string) => new TextEncoder().encode(t)
  const WAIT = ITEMS[4] as { request: Record<string, unknown> }
  const withRequest = (over: Record<string, unknown>) => ITEMS.map((it) => (it === WAIT ? { ...WAIT, request: { ...WAIT.request, ...over } } : it))
  const PENDING = {
    id: 'apr_wait', agent_id: ID, amount_ulxc: 0, model: '', status: 'pending', created_at: today(9, 17), expires_at: ends.toISOString(),
    payee: lisbon, paid_from: { kind: 'account', account_id: 'macc_juno', name: 'Juno’s euro account', currency: 'EUR', amount_minor: 41200, balance_minor: 60000 },
  }
  /** A workspace whose passkey signs: the challenge names the approval, and the stubbed authenticator signs over it. */
  const SIGNED = {
    '/api/agents/passkeys': { passkeys: [{ credential_id: b64u(bytes('cred1')), name: 'This Mac', created_at: '2026-11-01T09:00:00Z' }] },
    '/api/agents/approvals/apr_wait/challenge': { challenge: b64u(bytes('challenge-apr_wait')), allow_credentials: [b64u(bytes('cred1'))] },
    '/api/agents/approvals': { approvals: [PENDING] },
    '/api/agents/approvals/apr_wait/approve': { ...PENDING, status: 'approved' },
    '/api/agents/approvals/apr_wait/deny': { ...PENDING, status: 'denied' },
  }
  const UNSIGNED = { '/api/agents/approvals/apr_wait/approve': { ...PENDING, status: 'approved' }, '/api/agents/approvals/apr_wait/deny': { ...PENDING, status: 'denied' } }
  function authenticator() {
    const get = vi.fn(async (opts: CredentialRequestOptions) => {
      const c = new TextDecoder().decode(opts.publicKey!.challenge as Uint8Array)
      return {
        rawId: bytes('cred1').buffer,
        response: { clientDataJSON: bytes(`cd-${c}`).buffer, authenticatorData: bytes('authdata').buffer, signature: bytes(`sig-over-${c}`).buffer },
      }
    })
    Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
    return get
  }
  const posted = (path: string) => calls.filter(([m, u]) => m === 'POST' && u === path).map(([, , body]) => body)

  it('draws the request in Talyvor’s words, with the passkey’s line', async () => {
    await open(withRequest({ asks_above: { minor: 25000, currency: 'EUR' }, left_this_month_after: { minor: 20160, currency: 'EUR' } }), SIGNED)
    const card = screen.getByTestId('thread-request')
    await waitFor(() => expect(card.textContent).toContain('Your passkey confirms it. This approves this payment only.'))
    expect(card.textContent).toContain('Needs your yes')
    expect(card.textContent).toContain(endsLine)
    expect(card.textContent).toContain('Juno wants to pay')
    expect(card.textContent).toContain('€412.00')
    expect(card.textContent).toContain('to Lisbon Stay')
    expect(card.textContent).toContain('Why it’s askingAbove its €250.00 limit')
    expect(card.textContent).toContain('Left this month after€201.60')
    expect(within(card).getAllByRole('button').map((b) => b.textContent)).toEqual(['Decline', 'Approve'])
  })

  it('approves with the same signed body as today’s approval sheet', async () => {
    authenticator()
    await open(ITEMS, SIGNED)
    const card = screen.getByTestId('thread-request')
    await waitFor(() => expect(within(card).getByRole('button', { name: 'Approve' })).toBeEnabled())
    fireEvent.click(within(card).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(posted('/api/agents/approvals/apr_wait/approve')).toHaveLength(1))
    const fromCard = posted('/api/agents/approvals/apr_wait/approve')[0]
    expect(JSON.parse(fromCard!)).toEqual({
      assertion: { credential_id: b64u(bytes('cred1')), client_data_json: b64u(bytes('cd-challenge-apr_wait')), authenticator_data: b64u(bytes('authdata')), signature: b64u(bytes('sig-over-challenge-apr_wait')) },
    })
    expect(posted('/api/agents/approvals/apr_wait/challenge')).toHaveLength(1)

    // Today's sheet, on the same approval, sends exactly that.
    cleanup()
    queryClient.clear()
    vi.restoreAllMocks()
    authenticator()
    await open(ITEMS, SIGNED)
    window.history.pushState({}, '', `/chats?chat=${ID}&approval=apr_wait`)
    fireEvent(window, new PopStateEvent('popstate'))
    const sheet = await screen.findByRole('dialog', { name: /wants to pay/ })
    const approve = within(sheet).getByRole('button', { name: 'Approve with your passkey' })
    await waitFor(() => expect(approve).toBeEnabled())
    fireEvent.click(approve)
    await waitFor(() => expect(posted('/api/agents/approvals/apr_wait/approve')).toHaveLength(1))
    expect(posted('/api/agents/approvals/apr_wait/approve')[0]).toBe(fromCard)
  })

  it('declines with no signature in a workspace with no key, and asks no challenge', async () => {
    const get = authenticator()
    await open(ITEMS, UNSIGNED)
    const card = screen.getByTestId('thread-request')
    await waitFor(() => expect(within(card).getByRole('button', { name: 'Decline' })).toBeEnabled())
    expect(card.textContent).toContain('This approves this payment only.')
    expect(card.textContent).not.toContain('passkey')
    fireEvent.click(within(card).getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(posted('/api/agents/approvals/apr_wait/deny')).toHaveLength(1))
    expect(JSON.parse(posted('/api/agents/approvals/apr_wait/deny')[0]!)).toEqual({})
    expect(posted('/api/agents/approvals/apr_wait/challenge')).toHaveLength(0)
    expect(get).not.toHaveBeenCalled()
  })

  it('sends once on a double press', async () => {
    await open(ITEMS, UNSIGNED)
    const approve = within(screen.getByTestId('thread-request')).getByRole('button', { name: 'Approve' })
    await waitFor(() => expect(approve).toBeEnabled())
    fireEvent.click(approve)
    fireEvent.click(approve)
    await waitFor(() => expect(posted('/api/agents/approvals/apr_wait/approve')).toHaveLength(1))
    await settleQueries(queryClient, waitFor)
    expect(posted('/api/agents/approvals/apr_wait/approve')).toHaveLength(1)
  })

  it('says a request past its end expired, with no buttons', async () => {
    await open(withRequest({ expires_at: earlier(9, 0) }), UNSIGNED)
    const card = screen.getByTestId('thread-request')
    expect(card.textContent).toContain('Expired')
    expect(card.textContent).not.toContain('Needs your yes')
    expect(within(card).queryAllByRole('button')).toHaveLength(0)
  })

  it('turns into the decision card, and the agent’s answer and the receipt land in the thread', async () => {
    await open(ITEMS, UNSIGNED)
    const approve = within(screen.getByTestId('thread-request')).getByRole('button', { name: 'Approve' })
    await waitFor(() => expect(approve).toBeEnabled())
    const decided = {
      kind: 'decision', at: today(9, 17),
      request: { ...WAIT.request, outcome: 'approved', decided_at: today(9, 41), by: { kind: 'owner', user_id: 'user-owner' } },
    }
    overrides[`/api/agents/${ID}/thread`] = {
      agent_id: ID,
      items: [
        ...ITEMS.map((it) => (it === WAIT ? decided : it)),
        msg('11', 'agent', 'Thank you. Lisbon Stay is paid, 3 nights from the 14th.', today(9, 41)),
      ],
      read_at: null,
    }
    const chatsBefore = calls.filter(([m, u]) => m === 'GET' && u === '/api/chats').length
    fireEvent.click(approve)
    await waitFor(() => expect(screen.queryByTestId('thread-request')).toBeNull())
    expect(screen.getAllByTestId('thread-decision')[0].textContent).toContain('Approved by you')
    expect(screen.getAllByTestId('thread-bubble').at(-1)?.textContent).toContain('Lisbon Stay is paid')
    // The count on Chats follows.
    await waitFor(() => expect(calls.filter(([m, u]) => m === 'GET' && u === '/api/chats').length).toBeGreaterThan(chatsBefore))
  })

  it('is settled once the decision has the agent’s words or a receipt after it', () => {
    const d = { kind: 'decision', at: today(9, 41), request: { approval_id: 'apr_wait' } } as unknown as Parameters<typeof afterDecision>[0][number]
    expect(afterDecision([d], 'apr_wait')).toBe(false)
    expect(afterDecision([d, msg('1', 'agent', 'ok', today(9, 42))] as never, 'apr_wait')).toBe(true)
    expect(afterDecision([msg('1', 'agent', 'ok', today(9, 42))] as never, 'apr_wait')).toBe(false)
  })
})
