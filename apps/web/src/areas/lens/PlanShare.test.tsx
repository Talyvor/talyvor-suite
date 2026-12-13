import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'
import { NEVER_LINE } from './PlanShare'
import { PAGE_LINE } from '../share/SharedPlan'
import type { Plan, PlanItem, PlanShare, ThreadItem } from './agentBankApi'

// B69.29 — share a plan (talyvor-chat CHAT-DESIGN.md section 10, screen 16): the sheet from the plan card, the link, and
// the page outside Talyvor. The page draws only what the owner chose, never a booking code, ticket, payment, traveller
// detail or any field Lens's read did not name, and it reads with no cookie. The fixtures are B69.27's thread.

const ID = 'agt_research'
const now = new Date()
const at = (h: number, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m).toISOString()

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
  currency_accounts: [{ id: 'macc_juno', agent_id: ID, currency: 'EUR', purpose: 'agent', status: 'open', name: 'EUR account', balance_minor: 60000 }],
}

const stay = (id: string, title: string, minor: number, state: PlanItem['state'], cancel: string | null): PlanItem => ({
  id,
  service: 'sandbox',
  ref: `test_${id}`,
  kind: 'stays',
  day: '2026-12-11',
  title,
  where: 'Le Marais, Paris',
  from: '2026-12-11T15:00:00Z',
  to: '2026-12-13T11:00:00Z',
  price: { amount_minor: minor, currency: 'EUR' },
  cancellable_until: cancel,
  holds_until: '2026-12-12T23:01:00Z',
  source: 'Harbour Stays',
  test: true,
  state,
  added_at: at(9, 10),
})
const CANAL = stay('it_canal', 'Hôtel du Canal', 24400, 'option', null)
const VERRE: PlanItem = { ...stay('it_verre', 'Maison Verre', 29800, 'chosen', new Date(2026, 11, 9, 18, 0).toISOString()), picture_url: 'https://pictures.example/verre.jpg' }
const NORD = stay('it_nord', 'Atelier Nord', 41000, 'option', new Date(2026, 11, 10, 18, 0).toISOString())
const FLIGHT: PlanItem = { ...stay('it_fly', 'London to Paris and back', 18640, 'chosen', null), kind: 'flights', source: 'Skyline Air', holds_until: '2026-12-12T10:01:00Z' }
const TABLE: PlanItem = { ...stay('it_table', 'Chez Lune', 0, 'option', null), kind: 'tables', day: '2026-12-12', price: null, source: 'Lune Tables' }

const PLAN: Plan = {
  id: 'pl_1',
  agent_id: ID,
  title: 'Paris for two',
  people: 2,
  status: 'draft',
  created_at: at(9, 5),
  updated_at: at(9, 30),
  days: ['2026-12-11', '2026-12-12'],
  items: [VERRE, CANAL, NORD, FLIGHT, TABLE],
  totals: [{ currency: 'EUR', total_minor: 48440, each_person_minor: 24220, items: 2 }],
}

const ITEMS: ThreadItem[] = [{ kind: 'plan', at: at(9, 5), about: 'pl_1', plan: PLAN }, { kind: 'option', at: at(9, 7), about: 'pl_1', option: { plan_id: 'pl_1', plan_title: 'Paris for two', item: VERRE } }]

const TOKEN = 'sharedplantokensharedplantoken00'
const SHARE: PlanShare = { id: 'ps_1', plan_id: 'pl_1', token: TOKEN, shows: { prices: true, who: false }, created_at: at(9, 40), updated_at: at(9, 40) }
let share: PlanShare | null = null

type Call = { method: string; url: string; body: unknown }
let calls: Call[] = []

async function open(more: Record<string, unknown> = {}, start: PlanShare | null = null) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  calls = []
  share = start
  populatedBff(
    (impl) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown, init?: RequestInit) => {
        calls.push({ method: init?.method ?? 'GET', url: String(input), body: init?.body })
        if (String(input) === '/api/plans/pl_1/shares') {
          if (init?.method === 'POST') {
            const shows = JSON.parse(init.body as string) as PlanShare['shows']
            share = { ...SHARE, shows }
            return Promise.resolve(new Response(JSON.stringify(share), { status: 201 }))
          }
          if (init?.method === 'DELETE') {
            share = null
            return Promise.resolve(new Response(null, { status: 204 }))
          }
          return Promise.resolve(new Response(JSON.stringify({ share }), { status: 200 }))
        }
        return impl(input)
      }) as never),
    {
      '/auth/me': { mode: 'oidc', authenticated: true, user: { sub: 'user-owner', email: 'o@example.com' } },
      [`/api/agents/${ID}/summary`]: SUMMARY,
      [`/api/agents/${ID}/thread`]: { agent_id: ID, items: ITEMS, read_at: null },
      [`/api/agents/${ID}/read`]: { agent_id: ID, read_at: now.toISOString() },
      '/api/plans': { plans: [PLAN] },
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

/** The page outside Talyvor at /plan/{token}, read with nothing but the token; `read` is Lens's answer as the app server
 *  passes it, or a status. */
async function visit(read: unknown) {
  calls = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url: String(input), body: init?.credentials })
    if (String(input) === `/api/public/plans/${TOKEN}`)
      return Promise.resolve(typeof read === 'number' ? new Response('{"error":"plan not found"}', { status: read }) : new Response(JSON.stringify(read), { status: 200 }))
    return Promise.resolve(new Response('null', { status: 404 }))
  }) as never)
  window.history.pushState({}, '', `/plan/${TOKEN}`)
  render(<App />)
  await waitFor(() => expect(screen.queryByText('Reading the plan…')).toBeNull())
}

// Lens's public read with Prices and Who is going on, and beside it every kind of field the page must never draw, as a
// read that went wrong would carry them.
const PUBLIC = {
  title: 'Paris for two',
  days: ['2026-12-11', '2026-12-12'],
  items: [
    { day: '2026-12-11', kind: 'flights', title: 'London to Paris, 07:40', chosen: true, price: { amount_minor: 18640, currency: 'EUR' }, booking_code: 'BOOK-7F2Q', ref: 'SKY-REF-1' },
    { day: '2026-12-11', kind: 'stays', title: 'Maison Verre, 2 nights', chosen: true, price: { amount_minor: 29800, currency: 'EUR' }, ticket: 'TKT-0001' },
    { day: '2026-12-12', kind: 'tables', title: 'Table at Chez Lune, 13:00', chosen: true },
    { day: '2026-12-12', kind: 'stays', title: 'Atelier Nord', chosen: false, price: { amount_minor: 41000, currency: 'EUR' } },
  ],
  totals: [{ currency: 'EUR', total_minor: 48440, each_person_minor: 24220 }],
  shared_by: 'Maya',
  shared_at: at(9, 40),
  updated_at: at(9, 40),
  payment: { id: 'pay_123', amount_minor: 48440 },
  traveller: 'Passport on file, ends 42',
  workspace_id: 'ws_secret',
  hidden_note: 'HIDDEN-FIELD',
}
const NEVER = ['BOOK-7F2Q', 'SKY-REF-1', 'TKT-0001', 'pay_123', 'Passport', 'ends 42', 'ws_secret', 'HIDDEN-FIELD', 'Atelier Nord']
const withoutPrices = { ...PUBLIC, items: PUBLIC.items.map(({ price: _price, ...it }) => it), totals: undefined }
const withoutWho = { ...PUBLIC, shared_by: undefined }

const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})


describe('"Share this plan" (B69.29)', () => {
  it('opens from the plan card with the preview, In Talyvor off until people and groups, and the lines word for word', async () => {
    const thread = await open()
    fireEvent.click(within(within(thread).getByTestId('plan-card')).getByRole('button', { name: 'Share this plan' }))
    const sheet = await screen.findByTestId('plan-share-sheet')
    expect(within(sheet).getByTestId('plan-share-preview').textContent).toContain('Paris for two')
    expect(within(sheet).getByTestId('plan-share-preview').textContent).toContain('2 items')
    const inTalyvor = within(sheet).getByTestId('plan-share-in-talyvor')
    expect(within(inTalyvor).getByText('Not yet')).toBeTruthy()
    expect(within(inTalyvor).queryByRole('button')).toBeNull()
    expect(within(sheet).getByText('Copies the link')).toBeTruthy()
    expect((within(sheet).getByTestId('plan-share-see') as HTMLButtonElement).disabled).toBe(true)
    expect(within(sheet).getByRole('switch', { name: 'Prices' }).getAttribute('aria-checked')).toBe('true')
    expect(within(sheet).getByRole('switch', { name: 'Who is going' }).getAttribute('aria-checked')).toBe('false')
    expect(within(sheet).queryByRole('switch', { name: 'The link is on' })).toBeNull()
    expect(within(sheet).getByTestId('plan-share-never').textContent).toBe(NEVER_LINE)
    expect(NEVER_LINE).toBe('Never on the page: booking codes, tickets, payments and traveller details.')
    expect(calls.filter((c) => c.method !== 'GET' && c.url === '/api/plans/pl_1/shares')).toEqual([])
  })

  it('switches the link on with what the page shows, copies it, changes it on the same link, and switches it off', async () => {
    const write = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    const thread = await open()
    fireEvent.click(within(within(thread).getByTestId('plan-card')).getByRole('button', { name: 'Share this plan' }))
    const sheet = await screen.findByTestId('plan-share-sheet')
    fireEvent.click(within(sheet).getByRole('switch', { name: 'Who is going' }))
    expect(sent('POST', '/api/plans/pl_1/shares')).toHaveLength(0) // before the link, a switch is the sheet's own
    fireEvent.click(within(sheet).getByTestId('plan-share-link'))
    await waitFor(() => expect(write).toHaveBeenCalledWith(`${window.location.origin}/plan/${TOKEN}`))
    expect(sent('POST', '/api/plans/pl_1/shares').map((c) => JSON.parse(c.body as string))).toEqual([{ prices: true, who: true }])
    expect(await screen.findByText('The link is copied')).toBeTruthy()
    expect(await within(sheet).findByRole('switch', { name: 'The link is on' })).toBeTruthy()
    expect((within(sheet).getByTestId('plan-share-see') as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(within(sheet).getByRole('switch', { name: 'Prices' }))
    await waitFor(() => expect(sent('POST', '/api/plans/pl_1/shares')).toHaveLength(2))
    expect(JSON.parse(sent('POST', '/api/plans/pl_1/shares')[1].body as string)).toEqual({ prices: false, who: true })

    fireEvent.click(await within(sheet).findByRole('switch', { name: 'The link is on' }))
    await waitFor(() => expect(sent('DELETE', '/api/plans/pl_1/shares')).toHaveLength(1))
    expect(await screen.findByText('The link is off. The page is gone')).toBeTruthy()
    await waitFor(() => expect(within(sheet).queryByRole('switch', { name: 'The link is on' })).toBeNull())
  })

  it('"See the page" shows the page as a person outside Talyvor opens it, read with no cookie', async () => {
    const thread = await open({ [`/api/public/plans/${TOKEN}`]: withoutWho }, SHARE)
    fireEvent.click(within(within(thread).getByTestId('plan-card')).getByRole('button', { name: 'Share this plan' }))
    const see = (await screen.findByTestId('plan-share-see')) as HTMLButtonElement
    await waitFor(() => expect(see.disabled).toBe(false))
    fireEvent.click(see)
    const preview = await screen.findByTestId('public-plan-preview')
    expect(await within(preview).findByText('A plan shared with you')).toBeTruthy()
    expect(within(preview).getByTestId('public-plan-address').getAttribute('href')).toBe(`${window.location.origin}/plan/${TOKEN}`)
    expect(screen.getByText('The page outside Talyvor')).toBeTruthy()
  })
})

describe('the page outside Talyvor (B69.29)', () => {
  it('with Prices and Who is going on: the owner, the days and items, each price and the totals, and nothing hidden', async () => {
    await visit(PUBLIC)
    const page = screen.getByTestId('public-plan')
    expect(within(page).getByTestId('public-plan-from').textContent).toBe('Maya shared a plan with you')
    expect(within(page).getAllByTestId('public-plan-item').map((i) => i.textContent)).toEqual([
      'London to Paris, 07:40€186.40',
      'Maison Verre, 2 nights€298.00',
      'Table at Chez Lune, 13:00Pay there',
    ])
    expect(within(page).getByTestId('public-plan-totals').textContent).toBe('Total, taxes and fees in€484.40Each person€242.20')
    expect(within(page).getByRole('link', { name: 'Join in Talyvor' })).toBeTruthy()
    expect(within(page).getByTestId('public-plan-line').textContent).toBe(PAGE_LINE)
    for (const never of NEVER) expect(document.body.textContent).not.toContain(never)
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex')
    // Read with the token alone: no cookie sent, and the page reads nothing signed in.
    expect(calls.filter((c) => c.url === `/api/public/plans/${TOKEN}`).map((c) => c.body)).toEqual(['omit'])
    expect(calls.map((c) => c.url).filter((u) => u.startsWith('/auth') || u.startsWith('/api/agents') || u.startsWith('/api/plans'))).toEqual([])
  })

  it('with Prices off: no price, no total and no "Pay there"', async () => {
    await visit(withoutPrices)
    const page = screen.getByTestId('public-plan')
    expect(within(page).queryAllByTestId('public-plan-price')).toEqual([])
    expect(within(page).queryByTestId('public-plan-totals')).toBeNull()
    expect(page.textContent).not.toMatch(/€|Pay there|Total|Each person/)
    for (const never of NEVER) expect(document.body.textContent).not.toContain(never)
  })

  it('with Who is going off: no name, only "A plan shared with you"', async () => {
    await visit(withoutWho)
    expect(screen.getByTestId('public-plan-from').textContent).toBe('A plan shared with you')
    expect(document.body.textContent).not.toContain('Maya')
    for (const never of NEVER) expect(document.body.textContent).not.toContain(never)
  })

  it('a link switched off shows nothing of the plan', async () => {
    await visit(404)
    expect(screen.getByTestId('public-plan-gone').textContent).toContain('This link is off')
    expect(screen.queryByTestId('public-plan')).toBeNull()
    expect(document.body.textContent).not.toContain('Paris')
  })
})

describe('in Pocket (B57.260)', () => {
  it('the sheet\'s preview carries the plan\'s picture, sent no referrer, and its dates as the reference writes them', async () => {
    const thread = await open()
    fireEvent.click(within(within(thread).getByTestId('plan-card')).getByRole('button', { name: 'Share this plan' }))
    const preview = within(await screen.findByTestId('plan-share-sheet')).getByTestId('plan-share-preview')
    const picture = preview.querySelector('img')
    expect(picture?.getAttribute('src')).toBe('https://pictures.example/verre.jpg')
    expect(picture?.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(within(preview).getByTestId('plan-share-preview-line').textContent).toBe('Fri 11 to Sat 12 December · 2 items')
  })

  it('the page outside Talyvor writes its days as the reference does, one month named once', async () => {
    await visit(PUBLIC)
    expect(screen.getByTestId('public-plan-when').textContent).toBe('Fri 11 to Sat 12 December')
  })
})
