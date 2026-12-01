import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'

// B68.11 — the agent card on the web (talyvor-chat CHAT-DESIGN.md section 8, screen 3): the agent's name in its chat's
// header opens it in the right panel; its facts come from Lens's records (Built by and Runs on, which Lens doesn't hold,
// are left out), its four limits with Change for its owner, the three rules, its page, and today's pause call.

const ID = 'agt_research'
const now = new Date().toISOString()

const SUMMARY = {
  as_of: now,
  agent: { id: ID, name: 'Juno', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: now, description: 'Travel', fiat_currency: 'EUR', owner_user_id: 'user-owner' },
  made_at: now,
  owner_user_id: 'user-owner',
  safe_to_spend: [],
  month: { start: now, end: now, spent_ulxc: 0, forecast_ulxc: 0, runs_out_at: null, runs_out_on: null, monthly_limit_ulxc: 0 },
  approvals: [],
  statement: [],
  statement_time_zone: 'Europe/London',
  rules: { version: 1, saved_at: now },
  card: { status: 'active', currency: 'EUR', last4: '4242', last_declined: null },
  currency_accounts: [{ id: 'macc_juno', agent_id: ID, currency: 'EUR', purpose: 'agent', status: 'open', name: 'EUR account', balance_minor: 60000 }],
}

const RULES = {
  currency: 'EUR',
  max_per_payment_minor: 25000,
  daily_limit_minor: 40000,
  monthly_limit_minor: 0,
  approval_above_minor: 25000,
  max_per_request_ulxc: 0,
  daily_limit_ulxc: 0,
  monthly_limit_ulxc: 0,
  approval_above_ulxc: 0,
  allowed_models: null,
  allowed_providers: null,
  active_from: '',
  active_until: '',
  timezone: 'Europe/London',
}

const CHECKED = {
  level: 'L2',
  meaning: '',
  live_level: 'L2',
  live_meaning: '',
  checks: [{ level: 'L2', subject: 'person', method: 'test', test: true, status: 'completed', evidence_ref: 'ev_1', verified_name: 'Maya Lind', started_at: now, checked_at: now }],
}

let calls: [string, string][] = []

async function openCard(extra: Record<string, unknown> = {}) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  calls = []
  populatedBff(
    (impl) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown, init?: RequestInit) => {
        calls.push([init?.method ?? 'GET', String(input)])
        return impl(input)
      }) as never),
    {
      '/auth/me': { mode: 'oidc', authenticated: true, user: { sub: 'user-owner', email: 'o@example.com' } },
      [`/api/agents/${ID}/summary`]: SUMMARY,
      [`/api/agents/${ID}/thread`]: { agent_id: ID, items: [], read_at: null },
      [`/api/agents/${ID}/read`]: { agent_id: ID, read_at: now },
      [`/api/agents/${ID}/rules`]: RULES,
      [`/api/agents/${ID}/pause`]: { paused: true },
      '/api/verification': CHECKED,
      '/api/workspace/name': { id: 'ws_1', name: 'Lind Studio' },
      ...extra,
    },
  )
  window.history.pushState({}, '', `/chats?chat=${ID}`)
  render(<App />)
  const header = await screen.findByTestId('thread-header')
  await settleQueries(queryClient, waitFor)
  fireEvent.click(within(header).getByTestId('thread-agent'))
  const card = await screen.findByTestId('agent-card-screen')
  await settleQueries(queryClient, waitFor)
  return card
}

/** Each fact's label and value, as the card's lists show them. */
const factsOf = (card: HTMLElement) =>
  Object.fromEntries([...card.querySelectorAll('dl > div')].map((d) => [d.querySelector('dt')?.textContent ?? '', d.querySelector('dd')?.textContent ?? '']))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe('the agent card (B68.11)', () => {
  it('opens from the name in its chat’s header with its facts, limits and rules from Lens', async () => {
    const card = await openCard()
    expect(window.location.pathname).toBe(`/chats/agent/${ID}`)
    expect(within(card).getByTestId('acard-label').textContent).toBe('AI agent')
    expect(within(card).getByTestId('acard-state').textContent).toBe('Travel · Running')
    await waitFor(() => expect(within(card).getByTestId('acard-owner-checked')).toBeTruthy())
    expect(factsOf(card)).toEqual({
      Owner: 'Maya Lind (you)',
      'Its own account': '€600.00 · pays in euros',
      'Its own card': 'Virtual · active',
      'Per payment': '€250.00',
      'Per day': '€400.00',
      'Per month': 'No limit',
      'Asks its owner above': '€250.00',
    })
    expect(card.textContent).not.toContain('Built by')
    expect(card.textContent).not.toContain('Runs on')
    const rules = within(card).getByTestId('acard-rules').textContent
    expect(rules).toContain('Takes money instructions only from its owner')
    expect(rules).toContain('Sees only the chats it was added to')
    expect(rules).toContain('Can’t remove its label')
  })

  it('names an unchecked owner by the workspace, without the mark, and leaves out a card it doesn’t have', async () => {
    const card = await openCard({
      '/api/verification': { ...CHECKED, level: 'L1', checks: [] },
      [`/api/agents/${ID}/summary`]: { ...SUMMARY, card: { status: 'none', last_declined: null } },
    })
    await waitFor(() => expect(factsOf(card).Owner).toBe('Lind Studio (you)'))
    expect(within(card).queryByTestId('acard-owner-checked')).toBeNull()
    expect(factsOf(card)['Its own card']).toBeUndefined()
  })

  it('opens today’s rules page from Change and its page from Money, rules and payments', async () => {
    const card = await openCard()
    expect(within(card).getByTestId('acard-change').getAttribute('href')).toBe(`/agents/${ID}/rules`)
    expect(within(card).getByTestId('acard-page').getAttribute('href')).toBe(`/agents/${ID}`)
  })

  it('pauses it with today’s pause call, once', async () => {
    const card = await openCard()
    fireEvent.click(within(card).getByTestId('acard-pause'))
    await waitFor(() => expect(calls.filter(([m, u]) => m === 'POST' && u === `/api/agents/${ID}/pause`)).toHaveLength(1))
  })
})
