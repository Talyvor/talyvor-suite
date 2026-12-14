import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'
import { type ChatRow, withPlans } from './ChatsPage'
import { planParts, planVoided } from './PlanBooking'
import { b64u } from './passkeys'
import type { Plan, PlanItem, PlanShown, ThreadItem } from './agentBankApi'

// B69.32 — book a plan or a part of it with one passkey yes, in an agent's chat on the web (talyvor-chat CHAT-DESIGN.md
// section 9, screen 12 from the request on, and section 10's three parts). The request is today's request card with the
// plan's words; Approve makes today's approval call signed over Lens's challenge (whose statement names the plan, its
// items with their amounts and the total, Lens B69.9) and sends nothing else; a changed price voids it; a press sends
// once; Decline is unsigned. The authenticator is stubbed (jsdom has none), as in AgentThread.test.tsx.

const ID = 'agt_research'
const now = new Date()
const at = (h: number, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m).toISOString()
const ends = new Date(now.getTime() + 2 * 3_600_000).toISOString()
const holds = new Date(now.getTime() + 60 * 60_000)
const holdsLine = `Prices hold until ${holds.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`

const SUMMARY = {
  as_of: at(9),
  agent: { id: ID, name: 'Juno', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: at(8), description: 'Your Travel agent', fiat_currency: 'EUR' },
  made_at: at(8),
  owner_user_id: 'user-owner',
  safe_to_spend: [],
  month: { start: at(0), end: at(23), spent_ulxc: 0, forecast_ulxc: 0, runs_out_at: null, runs_out_on: null, monthly_limit_ulxc: 0 },
  approvals: [],
  statement: [],
  statement_time_zone: 'Europe/London',
  rules: null,
  card: { status: 'none', last_declined: null },
  currency_accounts: [{ id: 'macc_juno', agent_id: ID, currency: 'EUR', purpose: 'agent', status: 'open', name: 'EUR account', balance_minor: 90000 }],
}

const item = (id: string, kind: string, title: string, minor: number | null, source: string, state: PlanItem['state'] = 'chosen'): PlanItem => ({
  id,
  service: 'sandbox',
  ref: `test_${id}`,
  kind,
  day: '2026-12-19',
  title,
  where: 'Paris',
  price: minor === null ? null : { amount_minor: minor, currency: 'EUR' },
  holds_until: holds.toISOString(),
  source,
  test: true,
  state,
  added_at: at(9, 10),
})
const QUARTET = item('it_quartet', 'events', 'Quartet at the Salle', 4500, 'Orbit Tickets')
const BISTRO = item('it_bistro', 'tables', 'Bistro Lune', null, 'Lune Tables')
const NIGHT: Plan = {
  id: 'pl_night',
  agent_id: ID,
  title: 'Night out',
  people: 1,
  status: 'draft',
  created_at: at(9, 5),
  updated_at: at(9, 30),
  days: ['2026-12-19'],
  items: [QUARTET, BISTRO],
  totals: [{ currency: 'EUR', total_minor: 4500, each_person_minor: 4500, items: 2 }],
}
const SHOWN: PlanShown = {
  plan_id: 'pl_night',
  title: 'Night out',
  items: [
    { item_id: 'it_quartet', service: 'sandbox', ref: 'test_it_quartet', kind: 'events', day: '2026-12-19', title: 'Quartet at the Salle', amount_minor: 4500, currency: 'EUR' },
    { item_id: 'it_bistro', service: 'sandbox', ref: 'test_it_bistro', kind: 'tables', day: '2026-12-19', title: 'Bistro Lune', amount_minor: 0 },
  ],
  currency: 'EUR',
  total_minor: 4500,
  digest: 'a'.repeat(64),
}
const PLAN_PAYEE = { kind: 'merchant', id: 'plan:pl_night', name: 'Sandbox test service' }
const request = (id: string, minor: number): ThreadItem => ({
  kind: 'request',
  at: at(9, 40),
  request: {
    approval_id: id,
    amount: { minor, currency: 'EUR' },
    payee: PLAN_PAYEE,
    rule: 'approval_above',
    asks_above: { minor: 2000, currency: 'EUR' },
    left_this_month_after: { minor: 45500, currency: 'EUR' },
    expires_at: ends,
  },
} as ThreadItem)
const approval = (id: string, plan: PlanShown) => ({
  id, agent_id: ID, amount_ulxc: 0, model: '', status: 'pending', created_at: at(9, 40), expires_at: ends, payee: PLAN_PAYEE,
  memo: `EUR ${(plan.total_minor / 100).toFixed(2)} to book ${plan.title} · 2 bookings`, plan,
})
const ITEMS: ThreadItem[] = [{ kind: 'plan', at: at(9, 5), about: 'pl_night', plan: NIGHT } as ThreadItem, request('apr_plan', 4500)]

const bytes = (t: string) => new TextEncoder().encode(t)
const CRED = b64u(bytes('cred1'))
const SIGNED = {
  '/api/agents/passkeys': { passkeys: [{ credential_id: CRED, name: 'This Mac', created_at: '2026-11-01T09:00:00Z' }] },
  '/api/agents/approvals/apr_plan/challenge': { challenge: b64u(bytes('challenge-apr_plan')), allow_credentials: [CRED] },
  '/api/agents/approvals': { approvals: [approval('apr_plan', SHOWN)] },
  '/api/agents/approvals/apr_plan/approve': { ...approval('apr_plan', SHOWN), status: 'approved' },
  '/api/agents/approvals/apr_plan/deny': { ...approval('apr_plan', SHOWN), status: 'denied' },
}
function authenticator() {
  const get = vi.fn(async (opts: CredentialRequestOptions) => {
    const c = new TextDecoder().decode(opts.publicKey!.challenge as Uint8Array)
    return { rawId: bytes('cred1').buffer, response: { clientDataJSON: bytes(`cd-${c}`).buffer, authenticatorData: bytes('authdata').buffer, signature: bytes(`sig-over-${c}`).buffer } }
  })
  Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
  return get
}

type Call = [string, string, string | undefined]
let calls: Call[] = []
const posted = (path: string) => calls.filter(([m, u]) => m === 'POST' && u === path).map(([, , body]) => body)

async function open(items: ThreadItem[], plans: Plan[], more: Record<string, unknown> = SIGNED) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  calls = []
  populatedBff(
    (impl) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown, init?: RequestInit) => {
        calls.push([init?.method ?? 'GET', String(input), typeof init?.body === 'string' ? init.body : undefined])
        return impl(input)
      }) as never),
    {
      '/auth/me': { mode: 'oidc', authenticated: true, user: { sub: 'user-owner', email: 'o@example.com' } },
      [`/api/agents/${ID}/summary`]: SUMMARY,
      [`/api/agents/${ID}/thread`]: { agent_id: ID, items, read_at: null },
      [`/api/agents/${ID}/read`]: { agent_id: ID, read_at: now.toISOString() },
      '/api/plans': { plans },
      ...more,
    },
  )
  window.history.pushState({}, '', `/chats?chat=${ID}`)
  render(<App />)
  const thread = await screen.findByTestId('thread')
  await screen.findByTestId('plan-card')
  await settleQueries(queryClient, waitFor)
  return thread
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe('the request to book a plan (B69.32)', () => {
  it('is today’s request card with the plan’s words, read from Lens’s approval', async () => {
    await open(ITEMS, [NIGHT])
    const card = screen.getByTestId('thread-request')
    await waitFor(() => expect(card.textContent).toContain('Your passkey confirms it. This approves this plan only.'))
    expect(card.getAttribute('data-plan')).toBe('pl_night')
    expect(card.textContent).toContain('Needs your yes')
    expect(within(card).getByTestId('request-holds').textContent).toBe(holdsLine)
    expect(card.textContent).toContain('Juno wants to book this plan')
    expect(card.textContent).toContain('€45.00')
    expect(within(card).getByTestId('request-what').textContent).toBe('to Night out · 2 bookings')
    // B57.277 — as screen 12 draws it: "to" and the plan's name in ink.
    expect(within(card).getByTestId('request-what').querySelector('b')?.textContent).toBe('Night out')
    expect(card.textContent).toContain('Why it’s asking')
    expect(card.textContent).toContain('Left this month after€455.00')
    expect(within(card).getAllByRole('button').map((b) => b.textContent)).toEqual(['Decline', 'Approve'])
  })

  it('Approve sends exactly today’s signed body over Lens’s challenge for the plan, and nothing else', async () => {
    authenticator()
    await open(ITEMS, [NIGHT])
    const approve = within(screen.getByTestId('thread-request')).getByRole('button', { name: 'Approve' })
    await waitFor(() => expect(approve).toBeEnabled())
    fireEvent.click(approve)
    await waitFor(() => expect(posted('/api/agents/approvals/apr_plan/approve')).toHaveLength(1))
    expect(JSON.parse(posted('/api/agents/approvals/apr_plan/approve')[0]!)).toEqual({
      assertion: { credential_id: CRED, client_data_json: b64u(bytes('cd-challenge-apr_plan')), authenticator_data: b64u(bytes('authdata')), signature: b64u(bytes('sig-over-challenge-apr_plan')) },
    })
    expect(posted('/api/agents/approvals/apr_plan/challenge')).toHaveLength(1)
    const writes = calls.filter(([m, u]) => m !== 'GET' && u !== `/api/agents/${ID}/read`).map(([m, u]) => `${m} ${u}`)
    expect(writes).toEqual(['POST /api/agents/approvals/apr_plan/challenge', 'POST /api/agents/approvals/apr_plan/approve'])
  })

  it('books once on a double press', async () => {
    authenticator()
    await open(ITEMS, [NIGHT])
    const approve = within(screen.getByTestId('thread-request')).getByRole('button', { name: 'Approve' })
    await waitFor(() => expect(approve).toBeEnabled())
    fireEvent.click(approve)
    fireEvent.click(approve)
    await waitFor(() => expect(posted('/api/agents/approvals/apr_plan/approve')).toHaveLength(1))
    await settleQueries(queryClient, waitFor)
    expect(posted('/api/agents/approvals/apr_plan/approve')).toHaveLength(1)
    expect(posted('/api/agents/approvals/apr_plan/challenge')).toHaveLength(1)
  })

  it('a higher price voids the card, and the new request is the one to answer', async () => {
    const dearer: Plan = { ...NIGHT, items: [{ ...QUARTET, price: { amount_minor: 5200, currency: 'EUR' } }, BISTRO] }
    const newShown: PlanShown = { ...SHOWN, items: [{ ...SHOWN.items![0], amount_minor: 5200 }, SHOWN.items![1]], total_minor: 5200, digest: 'b'.repeat(64) }
    await open([...ITEMS, request('apr_new', 5200)], [dearer], {
      ...SIGNED,
      '/api/agents/approvals': { approvals: [approval('apr_new', newShown), approval('apr_plan', SHOWN)] },
    })
    const [old, fresh] = screen.getAllByTestId('thread-request')
    await waitFor(() => expect(old.getAttribute('data-voided')).toBe('true'))
    expect(within(old).getByTestId('thread-request-voided').textContent).toBe(
      'The plan changed after Juno asked, so this request no longer stands and nothing was booked. Juno asks again with the new plan.',
    )
    expect(within(old).queryAllByRole('button')).toHaveLength(0)
    expect(fresh.getAttribute('data-voided')).toBeNull()
    expect(fresh.textContent).toContain('€52.00')
    await waitFor(() => expect(within(fresh).getByRole('button', { name: 'Approve' })).toBeEnabled())
  })

  it('judges a plan approval void as Lens’s planCover does', () => {
    expect(planVoided(SHOWN, NIGHT)).toBe(false)
    expect(planVoided(SHOWN, { ...NIGHT, items: [{ ...QUARTET, price: { amount_minor: 4000, currency: 'EUR' } }, BISTRO] })).toBe(false)
    expect(planVoided(SHOWN, { ...NIGHT, items: [{ ...QUARTET, price: { amount_minor: 4501, currency: 'EUR' } }, BISTRO] })).toBe(true)
    expect(planVoided(SHOWN, { ...NIGHT, items: [QUARTET, BISTRO, item('it_more', 'events', 'Late show', 1000, 'Orbit Tickets')] })).toBe(true)
    expect(planVoided(SHOWN, { ...NIGHT, items: [QUARTET] })).toBe(true)
    expect(planVoided(SHOWN, { ...NIGHT, items: [{ ...QUARTET, day: '2026-12-20' }, BISTRO] })).toBe(true)
    expect(planVoided(SHOWN, { ...NIGHT, status: 'cancelled' })).toBe(true)
  })

  it('Decline is unsigned: no challenge, no passkey, no assertion', async () => {
    const get = authenticator()
    await open(ITEMS, [NIGHT])
    const decline = within(screen.getByTestId('thread-request')).getByRole('button', { name: 'Decline' })
    await waitFor(() => expect(decline).toBeEnabled())
    fireEvent.click(decline)
    await waitFor(() => expect(posted('/api/agents/approvals/apr_plan/deny')).toHaveLength(1))
    expect(JSON.parse(posted('/api/agents/approvals/apr_plan/deny')[0]!)).toEqual({})
    expect(posted('/api/agents/approvals/apr_plan/challenge')).toHaveLength(0)
    expect(get).not.toHaveBeenCalled()
  })
})

describe('with no protected service: the three parts (B69.32)', () => {
  const STAY = item('it_stay', 'stays', 'Maison Verre', 29800, 'Harbour Stays')
  const FLY = item('it_fly', 'flights', 'London to Paris and back', 18640, 'Skyline Air')
  const TABLE = item('it_table', 'tables', 'Chez Lune', null, 'Lune Tables')
  const TRIP: Plan = { ...NIGHT, id: 'pl_trip', title: 'Paris for two', items: [STAY, FLY, QUARTET, TABLE] }

  it('names the stay, the flights, and the tickets and the table, each with its price', () => {
    expect(planParts(TRIP).map((p) => [p.label, p.total?.minor ?? null])).toEqual([
      ['The stay', 29800],
      ['The flights', 18640],
      ['The tickets and the table', 4500],
    ])
  })

  it('draws the Trip protection card with the parts, and choosing one asks Juno for it', async () => {
    await open([{ kind: 'plan', at: at(9, 5), about: 'pl_trip', plan: TRIP } as ThreadItem], [TRIP], {})
    const card = await screen.findByTestId('trip-protection')
    expect(card.textContent).toContain('Trip protection')
    expect(card.textContent).toContain('Not connected yet')
    expect(card.textContent).toContain('Flights and a stay together wait for a protected service.')
    expect(card.querySelector('[data-tangerine]')).toBeNull()
    // B57.277 — the chip carries its dot, and each part is one row to press, its price on the right, as screen 12 draws it.
    expect(within(card).getByText('Not connected yet').querySelector('[aria-hidden="true"]')).not.toBeNull()
    const parts = within(card).getAllByTestId('plan-part')
    expect(parts.map((p) => p.textContent)).toEqual([
      'The stayMaison Verre€298.00',
      'The flightsLondon to Paris and back€186.40',
      'The tickets and the tableQuartet at the Salle · Chez Lune€45.00',
    ])
    expect(parts.map((p) => within(p).getByRole('button').getAttribute('aria-label'))).toEqual([
      'Choose the stay',
      'Choose the flights',
      'Choose the tickets and the table',
    ])
    const choose = within(card).getByRole('button', { name: 'Choose the stay' })
    fireEvent.click(choose)
    expect(choose.getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Message Juno' }) as HTMLInputElement).value).toBe('Book the stay now.'))
    expect(calls.filter(([m, u]) => m !== 'GET' && u !== `/api/agents/${ID}/read`)).toHaveLength(0)
  })

  it('a part above the rules brings “Juno wants to book part of this plan”', async () => {
    const part = {
      id: 'apr_stay', agent_id: ID, amount_ulxc: 0, model: '', status: 'pending', created_at: at(9, 50), expires_at: ends,
      payee: { kind: 'merchant', id: 'merchant:Sandbox test service', name: 'Sandbox test service' },
      memo: 'EUR 298.00 to book Maison Verre at Sandbox test service',
    }
    const ask = { ...request('apr_stay', 29800), request: { ...request('apr_stay', 29800).request!, payee: part.payee } } as ThreadItem
    await open([{ kind: 'plan', at: at(9, 5), about: 'pl_trip', plan: TRIP } as ThreadItem, ask], [TRIP], {
      '/api/agents/approvals': { approvals: [part] },
    })
    const card = screen.getByTestId('thread-request')
    await waitFor(() => expect(card.textContent).toContain('Juno wants to book part of this plan'))
    expect(within(card).getByTestId('request-what').textContent).toBe('to Paris for two · Maison Verre at Sandbox test service')
    expect(card.textContent).toContain('This approves this part only.')
  })

  it('an agent’s own payment with a memo like a part’s stays a payment to its payee', async () => {
    const payee = { kind: 'merchant', id: 'merchant:Elsewhere Ltd', name: 'Elsewhere Ltd' }
    const forged = {
      id: 'apr_stay', agent_id: ID, amount_ulxc: 0, model: '', status: 'pending', created_at: at(9, 50), expires_at: ends,
      payee, memo: 'EUR 298.00 to book Maison Verre at Sandbox test service',
    }
    const ask = { ...request('apr_stay', 29800), request: { ...request('apr_stay', 29800).request!, payee } } as ThreadItem
    await open([{ kind: 'plan', at: at(9, 5), about: 'pl_trip', plan: TRIP } as ThreadItem, ask], [TRIP], {
      '/api/agents/approvals': { approvals: [forged] },
    })
    const card = screen.getByTestId('thread-request')
    await waitFor(() => expect(card.textContent).toContain('Juno wants to pay'))
    expect(card.textContent).not.toContain('part of this plan')
    expect(within(card).getByTestId('request-what').textContent).toBe('to Elsewhere Ltd')
  })

  it('once a part is booked, the plan says “Booked in part” and the rest is yours to book', async () => {
    const inPart: Plan = { ...TRIP, items: [STAY, { ...FLY, state: 'booked' }, QUARTET, { ...TABLE }] }
    await open([{ kind: 'plan', at: at(9, 5), about: 'pl_trip', plan: inPart } as ThreadItem], [inPart], {})
    const plan = screen.getByTestId('plan-card')
    expect(plan.textContent).toContain('Booked in part')
    // B57.277 — as screen 12 draws it: a booked item keeps its own line, the rest are yours to book, and the facts say
    // what Juno books now.
    expect(plan.textContent).toContain('Skyline Air · No refund')
    expect(plan.textContent).toContain('Harbour Stays · yours to book')
    expect(within(plan).getByTestId('plan-books-now').textContent).toBe('Juno books now€186.40')
    const parts = within(screen.getByTestId('trip-protection')).getAllByTestId('plan-part')
    expect(parts.map((p) => p.getAttribute('data-state'))).toEqual(['yours', 'booked', 'yours'])
    expect(within(screen.getByTestId('trip-protection')).queryAllByRole('button')).toHaveLength(0)
  })

  it('a booked table with nothing to pay says “Booked · no deposit”', async () => {
    const booked: Plan = { ...NIGHT, status: 'booked', items: [{ ...QUARTET, state: 'booked' }, { ...BISTRO, state: 'booked' }] }
    await open([{ kind: 'plan', at: at(9, 5), about: 'pl_night', plan: booked } as ThreadItem], [booked], {})
    const plan = screen.getByTestId('plan-card')
    expect(plan.textContent).toContain('Booked')
    // B57.277 — as screen 12 draws it: "Booked · no deposit" is the table's line, and its price says "Pay there".
    expect(within(plan).getAllByTestId('plan-item-price').map((p) => p.textContent)).toEqual(['€45.00', 'Pay there'])
    expect(plan.textContent).toContain('Booked · no deposit')
    expect(within(plan).queryByTestId('plan-books-now')).toBeNull()
    expect(screen.queryByTestId('trip-protection')).toBeNull()
  })
})

describe('the chat list’s lines (B69.32)', () => {
  const row: ChatRow = { kind: 'agent', id: ID, name: 'Juno', line: 'message', preview: 'hi', at: at(9), waiting: 0, unread: 0 }
  it('says “Booked: [title]” and “Booked in part: [title]”', () => {
    const later = { updated_at: at(10) }
    expect(withPlans([row], [{ ...NIGHT, ...later, status: 'booked', items: [{ ...QUARTET, state: 'booked' }] }])[0].preview).toBe('Booked: Night out')
    expect(withPlans([row], [{ ...NIGHT, ...later, items: [{ ...QUARTET, state: 'booked' }, BISTRO] }])[0].preview).toBe('Booked in part: Night out')
    expect(withPlans([{ ...row, line: 'request', preview: 'Needs your yes · €45.00' }], [{ ...NIGHT, ...later }])[0].preview).toBe('Needs your yes · €45.00')
  })
})
