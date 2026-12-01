import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'
import { answered, currencySign, dayPill, firstLine } from './AgentThread'

// B68.9 — a chat with an agent on the web (talyvor-chat CHAT-DESIGN.md section 3, screen 2): the first line always
// first, the thread in Lens's order with its day pills, owner and agent bubbles, money only ever as solid cards (a
// receipt, a decision, and a request waiting as one row opening today's approval sheet), the read marker posted on
// opening, the composer posting to /messages and showing the reply when it lands, and "[Name]'s money" opening
// today's sheets and pages.

const ID = 'agt_research'
const now = new Date()
const today = (h: number, m: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m).toISOString()
const earlier = (h: number, m: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3, h, m).toISOString()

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
    request: { approval_id: 'apr_wait', amount: { minor: 41200, currency: 'EUR' }, payee: lisbon, rule: 'approval_above', asks_above: null, left_this_month_after: null, expires_at: today(23, 0) },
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

async function open(items: unknown[] = ITEMS) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  calls = []
  overrides = {
    '/auth/me': { mode: 'oidc', authenticated: true, user: { sub: 'user-owner', email: 'o@example.com' } },
    [`/api/agents/${ID}/summary`]: SUMMARY,
    [`/api/agents/${ID}/thread`]: { agent_id: ID, items, read_at: null },
    [`/api/agents/${ID}/read`]: { agent_id: ID, read_at: now.toISOString() },
    [`/api/agents/${ID}/pause`]: { paused: true },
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
      'thread-waiting',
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
    expect([...solid].map((el) => el.getAttribute('data-testid'))).toEqual(['thread-receipt', 'thread-waiting', 'thread-decision', 'thread-receipt'])
    for (const el of solid) expect(el.closest('[data-testid="thread-bubble"]')).toBeNull()
    const [inside, approved] = screen.getAllByTestId('thread-receipt')
    expect(inside.textContent).toContain('€186.40')
    expect(inside.textContent).toContain('Inside Juno’s rules')
    expect(approved.textContent).toContain('Approved by you')
    expect(screen.getByTestId('thread-decision').textContent).toContain('Approved by you')
  })

  it('opens today’s approval sheet from a request waiting, and the payment from a receipt', async () => {
    await open()
    const waiting = screen.getByTestId('thread-waiting')
    expect(waiting.textContent).toContain('Needs your yes')
    expect(waiting.getAttribute('href')).toBe(`/chats?chat=${ID}&approval=apr_wait`)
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
