import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'
import { type ChatRow, withPlans } from './ChatsPage'
import { STRIP_LINE, addFirstLine, addLastLine, cheapestFirst, stripRows, withoutMetadata } from './ThreadServices'
import type { Plan, PlanItem, ThreadItem } from './agentBankApi'

// B69.27 — Services and Plans, stage 1, in an agent's chat on the web (talyvor-chat CHAT-DESIGN.md sections 9 and 10,
// screens 12 and 15): the + and its sheet, option cards in a strip, the plan card, an option in full, two side by side,
// and the chat list's "Plan ready" line. Every price is Lens's, drawn on a solid card, never a bubble.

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
const VERRE = stay('it_verre', 'Maison Verre', 29800, 'chosen', new Date(2026, 11, 9, 18, 0).toISOString())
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

const option = (it: PlanItem, m: number): ThreadItem => ({ kind: 'option', at: at(9, m), about: 'pl_1', option: { plan_id: 'pl_1', plan_title: 'Paris for two', item: it } })
const ITEMS: ThreadItem[] = [
  {
    kind: 'message',
    at: at(9, 1),
    message: {
      id: 'm1',
      author: 'owner',
      author_id: 'user-owner',
      body: 'Paris for two, this weekend.',
      created_at: at(9, 1),
      attachments: [{ id: 'att_1', kind: 'photo', type: 'image/jpeg', bytes: 2048 }],
    },
  },
  { kind: 'plan', at: at(9, 5), about: 'pl_1', plan: PLAN },
  option(NORD, 6),
  option(VERRE, 7),
  option(CANAL, 8),
  option(FLIGHT, 9),
  { kind: 'message', at: at(9, 12), message: { id: 'm2', author: 'agent', author_id: ID, body: 'Three stays near the concert. Maison Verre is in the plan.', created_at: at(9, 12) } },
]

type Call = { method: string; url: string; body: unknown }
let calls: Call[] = []

async function open(more: Record<string, unknown> = {}) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  calls = []
  populatedBff(
    (impl) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown, init?: RequestInit) => {
        calls.push({ method: init?.method ?? 'GET', url: String(input), body: init?.body })
        if (init?.method === 'POST' && String(input) === `/api/agents/${ID}/attachments`)
          return Promise.resolve(new Response(JSON.stringify({ id: 'att_new', kind: 'photo', type: 'image/jpeg', bytes: 10 }), { status: 201 }))
        if (init?.method === 'POST' && String(input) === `/api/agents/${ID}/messages`)
          return Promise.resolve(new Response(JSON.stringify({ id: 'm9', author: 'owner', author_id: 'user-owner', body: '', created_at: at(10) }), { status: 201 }))
        return impl(input)
      }) as never),
    {
      '/auth/me': { mode: 'oidc', authenticated: true, user: { sub: 'user-owner', email: 'o@example.com' } },
      [`/api/agents/${ID}/summary`]: SUMMARY,
      [`/api/agents/${ID}/thread`]: { agent_id: ID, items: ITEMS, read_at: null },
      [`/api/agents/${ID}/read`]: { agent_id: ID, read_at: now.toISOString() },
      '/api/plans': { plans: [PLAN] },
      '/api/plans/pl_1/items/it_canal': PLAN,
      '/api/plans/pl_1/items/it_verre': PLAN,
      '/api/plans/pl_1/compare?a=it_verre&b=it_canal': { plan_id: 'pl_1', a: VERRE, b: CANAL, cheaper: 'b', difference_minor: 5400 },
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

const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe('the + and "Add to this chat" (B69.27)', () => {
  it('opens from the + in the message box with its first line and its locked last line, word for word', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Add to this chat' }))
    const sheet = await screen.findByTestId('add-sheet')
    expect(within(sheet).getByTestId('add-first-line').textContent).toBe('Juno’s service and the company that runs its AI see what you add here.')
    expect(within(sheet).getByTestId('add-last-line').textContent).toBe(
      'Never add a passport or a card here. Traveller details have their own locked place, and Juno only sees “on file”.',
    )
    expect(addFirstLine('Juno')).toBe(within(sheet).getByTestId('add-first-line').textContent)
    expect(addLastLine('Juno')).toBe(within(sheet).getByTestId('add-last-line').textContent)
    for (const row of ['A photo or a screenshot', 'A file', 'A link']) expect(within(sheet).getByText(row)).toBeTruthy()
  })

  it('sends a photo without its EXIF and GPS, then the message names it, and a link goes as a link', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Add to this chat' }))
    const exif = [0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00] // APP1 "Exif"
    const photo = new File([new Uint8Array([0xff, 0xd8, ...exif, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9])], 'beach.jpg', { type: 'image/jpeg' })
    fireEvent.change(screen.getByTestId('add-photo'), { target: { files: [photo] } })
    await waitFor(() => expect(sent('POST', `/api/agents/${ID}/attachments`)).toHaveLength(1))
    const up = await new Promise<Uint8Array>((ok) => {
      const r = new FileReader()
      r.onload = () => ok(new Uint8Array(r.result as ArrayBuffer))
      r.readAsArrayBuffer(sent('POST', `/api/agents/${ID}/attachments`)[0].body as Blob)
    })
    expect([...up]).toEqual([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9])
    expect(await screen.findByText('beach.jpg')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Add to this chat' }))
    fireEvent.click(await screen.findByText('A link'))
    fireEvent.change(screen.getByLabelText('The link'), { target: { value: 'https://example.com/concert' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent('POST', `/api/agents/${ID}/messages`)).toHaveLength(1))
    expect(JSON.parse(sent('POST', `/api/agents/${ID}/messages`)[0].body as string)).toEqual({ body: '', attachments: ['att_new'], links: ['https://example.com/concert'] })
  })

  it('draws a sent photo on top of its bubble, read through the app server', async () => {
    const thread = await open()
    const img = within(thread).getByTestId('bubble-photo') as HTMLImageElement
    expect(img.getAttribute('src')).toBe(`/api/agents/${ID}/attachments/att_1/file`)
  })

  it('takes out EXIF, GPS and text from a JPEG or a PNG and keeps the picture', () => {
    const png = (type: string, data: number[]) => [0, 0, 0, data.length, ...[...type].map((c) => c.charCodeAt(0)), ...data, 1, 2, 3, 4]
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    const kept = [...sig, ...png('IHDR', [9, 9]), ...png('IDAT', [7, 7, 7]), ...png('IEND', [])]
    const withTags = [...sig, ...png('IHDR', [9, 9]), ...png('eXIf', [1, 1]), ...png('tEXt', [2]), ...png('IDAT', [7, 7, 7]), ...png('IEND', [])]
    expect([...withoutMetadata(new Uint8Array(withTags))]).toEqual(kept)
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46])
    expect(withoutMetadata(pdf)).toBe(pdf)
  })
})

describe('option cards and the plan card (B69.27)', () => {
  it('draws the options as solid cards, at most three to a strip, cheapest first, with the line under', async () => {
    const thread = await open()
    const strips = within(thread).getAllByTestId('option-strip')
    expect(strips).toHaveLength(2)
    const titles = within(strips[0])
      .getAllByTestId('option-card')
      .map((c) => within(c).getByTestId('option-title').textContent)
    expect(titles).toEqual(['Hôtel du Canal', 'Maison Verre', 'Atelier Nord'])
    expect(within(strips[0]).getByText(STRIP_LINE)).toBeTruthy()
    for (const card of within(thread).getAllByTestId('option-card')) {
      expect(card.getAttribute('data-solid')).toBe('true')
      expect(card.closest('[data-testid="thread-bubble"]')).toBeNull()
    }
    const canal = within(strips[0]).getAllByTestId('option-card')[0]
    expect(within(canal).getByTestId('option-price').textContent).toBe('€244.00')
    expect(within(canal).getByText('2 nights, taxes and fees in')).toBeTruthy()
    expect(within(canal).getByTestId('option-cancel').textContent).toBe('No refund')
    expect(within(canal).getByTestId('option-source').textContent).toBe('Harbour Stays')
  })

  it('rings the chosen one "In the plan"; Choose on another puts it in and takes the other out', async () => {
    const thread = await open()
    const [canal, verre] = within(within(thread).getAllByTestId('option-strip')[0]).getAllByTestId('option-card')
    expect(verre.getAttribute('data-chosen')).toBe('true')
    expect(within(verre).getByTestId('in-the-plan').textContent).toBe('In the plan')
    fireEvent.click(within(canal).getByRole('button', { name: 'Choose' }))
    await waitFor(() => expect(sent('PATCH', '/api/plans/pl_1/items/it_verre')).toHaveLength(1))
    expect(sent('PATCH', '/api/plans/pl_1/items/it_canal').map((c) => JSON.parse(c.body as string))).toEqual([{ state: 'chosen' }])
    expect(sent('PATCH', '/api/plans/pl_1/items/it_verre').map((c) => JSON.parse(c.body as string))).toEqual([{ state: 'option' }])
  })

  it('draws the plan card from Lens: the days, what is chosen, the total, each person and how long the prices hold', async () => {
    const thread = await open()
    const card = within(thread).getByTestId('plan-card')
    expect(card.getAttribute('data-solid')).toBe('true')
    expect(within(card).getByText('Plan')).toBeTruthy()
    expect(within(card).getByText('Not booked yet')).toBeTruthy()
    expect(within(card).getByText('Paris for two')).toBeTruthy()
    expect(within(card).getByText('11 Dec to 12 Dec · 2 people')).toBeTruthy()
    expect(within(card).getAllByTestId('plan-item-title').map((b) => b.textContent)).toEqual(['Maison Verre', 'London to Paris and back'])
    expect(within(card).getByText('Total, taxes and fees in')).toBeTruthy()
    expect(within(card).getByTestId('plan-total').textContent).toBe('€484.40')
    expect(within(card).getByTestId('plan-each').textContent).toBe('€242.20')
    expect(within(card).getByTestId('plan-holds').textContent).toMatch(/^These prices hold until \d\d:\d\d\.$/)
    // No traveller details are kept yet (Lens B69.7), so the card never claims any.
    expect(card.textContent).not.toMatch(/Traveller details|On file/)
    // Tangerine is only for a yes.
    expect(card.querySelector('[class*="bg-tangerine"], [class*="text-tangerine"]')).toBeNull()
  })
})

describe('an option in full and two side by side (B69.27)', () => {
  it('opens an option in full from its card, with what you pay, the terms and whose they are', async () => {
    const thread = await open()
    fireEvent.click(within(thread).getByRole('button', { name: 'Maison Verre, in full' }))
    const full = await screen.findByTestId('option-full')
    expect(within(full).getAllByText('€298.00').length).toBeGreaterThan(0)
    expect(within(full).getByText('What you pay')).toBeTruthy()
    expect(within(full).getByText('The terms')).toBeTruthy()
    expect(within(full).getByText(/^Free until 9 Dec/)).toBeTruthy()
    expect(within(full).getByTestId('option-theirs').textContent).toBe('From Harbour Stays · Prices and terms are theirs. Talyvor adds nothing to the price')
    expect(within(full).getByTestId('in-the-plan')).toBeTruthy()
    for (const b of ['Compare', 'Cheaper', 'Better rated']) expect(within(full).getByRole('button', { name: b })).toBeTruthy()
  })

  it('Shortlist marks it, and Ask Juno for puts the words in the message box', async () => {
    const thread = await open()
    fireEvent.click(within(thread).getByRole('button', { name: 'Hôtel du Canal, in full' }))
    fireEvent.click(within(await screen.findByTestId('option-full')).getByRole('button', { name: 'Shortlist' }))
    await waitFor(() => expect(sent('PATCH', '/api/plans/pl_1/items/it_canal')).toHaveLength(1))
    expect(JSON.parse(sent('PATCH', '/api/plans/pl_1/items/it_canal')[0].body as string)).toEqual({ state: 'shortlisted' })
    fireEvent.click(within(screen.getByTestId('option-full')).getByRole('button', { name: 'Cheaper' }))
    await waitFor(() => expect((screen.getByLabelText('Message Juno') as HTMLInputElement).value).toBe('Find me something cheaper than Hôtel du Canal.'))
  })

  it('compares two side by side with a tick on the better value, the one in the plan ringed', async () => {
    const thread = await open()
    fireEvent.click(within(thread).getByRole('button', { name: 'Maison Verre, in full' }))
    fireEvent.click(within(await screen.findByTestId('option-full')).getByRole('button', { name: 'Compare' }))
    const cmp = await screen.findByTestId('compare')
    await waitFor(() => expect(within(cmp).getAllByTestId('compare-card')).toHaveLength(2))
    const [a, b] = within(cmp).getAllByTestId('compare-card')
    expect(a.getAttribute('data-chosen')).toBe('true')
    expect(b.getAttribute('data-chosen')).toBeNull()
    const [total, cancelling] = within(cmp).getAllByTestId('compare-fact')
    expect(total.querySelector('[data-better]')?.textContent).toBe('€244.00')
    expect(cancelling.querySelector('[data-better]')?.textContent).toBe('Free until 9 Dec')
    fireEvent.click(within(b).getByRole('button', { name: 'Choose' }))
    await waitFor(() => expect(sent('PATCH', '/api/plans/pl_1/items/it_verre')).toHaveLength(1))
    expect(JSON.parse(sent('PATCH', '/api/plans/pl_1/items/it_canal')[0].body as string)).toEqual({ state: 'chosen' })
  })
})

describe('the chat list line (B69.27)', () => {
  const row = (line: string, at: string | null): ChatRow => ({ kind: 'agent', id: ID, name: 'Juno', line, preview: 'Lens’s words', at, waiting: line === 'request' ? 1 : 0, unread: 0 })

  it('says "Plan ready: [title]" for an agent whose newest news is a plan, and never over a yes', () => {
    expect(withPlans([row('message', at(9, 0))], [PLAN])[0]).toMatchObject({ line: 'plan', preview: 'Plan ready: Paris for two' })
    expect(withPlans([row('request', at(9, 0))], [PLAN])[0].preview).toBe('Lens’s words')
    expect(withPlans([row('message', at(11, 0))], [PLAN])[0].preview).toBe('Lens’s words')
    // B69.32: a booked plan says so.
    expect(withPlans([row('message', at(9, 0))], [{ ...PLAN, status: 'booked' }])[0].preview).toBe('Booked: Paris for two')
    expect(withPlans([row('message', at(9, 0))], [{ ...PLAN, items: [] }])[0].preview).toBe('Lens’s words')
  })

  it('shows it in the list on the web', async () => {
    await open({
      '/api/chats': { chats: [{ kind: 'agent', id: ID, name: 'Juno', state: 'active', line: 'message', preview: 'Lens’s words', at: at(9, 0), waiting: 0, unread: 0 }] },
    })
    const juno = within(screen.getByTestId('chats-list')).getByTestId('chat-row')
    expect(within(juno).getByTestId('chat-preview').textContent).toBe('Plan ready: Paris for two')
  })
})

describe('the strip and its order (B69.27)', () => {
  it('starts a new strip after three, or for another plan, and puts a "Pay there" last', () => {
    const rows = ITEMS.map((item, i) => ({ item, key: String(i) }))
    const out = stripRows(rows)
    expect(out.map((r) => ('strip' in r ? `strip:${r.strip.length}` : 'item' in r ? r.item.kind : 'day'))).toEqual(['message', 'plan', 'strip:3', 'strip:1', 'message'])
    const priced = { plan_id: 'pl_1', plan_title: 'Paris for two' }
    expect(cheapestFirst([{ ...priced, item: TABLE }, { ...priced, item: NORD }, { ...priced, item: CANAL }]).map((o) => o.item.id)).toEqual(['it_canal', 'it_nord', 'it_table'])
  })
})

describe('three questions in an agent’s chat (B69.45)', () => {
  const question = (id: string, label: string, answers: string[], chosen: number | null) => ({ id, label, answers, chosen })
  const asked = (chosen: (number | null)[]): ThreadItem => ({
    kind: 'questions',
    at: at(9, 3),
    questions: {
      id: 'aq_1',
      agent_id: ID,
      created_at: at(9, 3),
      questions: [
        question('q_dates', 'Dates', ['11 to 13 Dec', '12 to 14 Dec'], chosen[0]),
        question('q_who', 'Who', ['Two of us', 'Just me'], chosen[1]),
        question('q_budget', 'Budget', ['Up to €1,200', 'Up to €800', 'No limit'], chosen[2]),
      ],
    },
  })
  const withQuestions = (chosen: (number | null)[]) => ({
    [`/api/agents/${ID}/thread`]: { agent_id: ID, items: [ITEMS[0], asked(chosen), ...ITEMS.slice(1)], read_at: null },
  })
  const groups = (thread: HTMLElement) => within(within(thread).getByTestId('thread-questions')).getAllByRole('group')

  it('draws each unanswered question as its label and one pill per answer, each a tap', async () => {
    const thread = await open(withQuestions([null, null, null]))
    const [dates, who, budget] = groups(thread)
    expect(dates.getAttribute('aria-labelledby') && document.getElementById(dates.getAttribute('aria-labelledby')!)?.textContent).toBe('Dates')
    expect(within(dates).getAllByRole('button').map((b) => b.textContent)).toEqual(['11 to 13 Dec', '12 to 14 Dec'])
    expect(within(who).getAllByRole('button').map((b) => b.textContent)).toEqual(['Two of us', 'Just me'])
    expect(within(budget).getAllByRole('button').map((b) => b.textContent)).toEqual(['Up to €1,200', 'Up to €800', 'No limit'])
    expect(within(thread).queryAllByTestId('question-chosen')).toHaveLength(0)
  })

  it('keeps an answered question as a record: the chosen answer an ink pill with a tick, the others outlined, none a button', async () => {
    const thread = await open(withQuestions([0, 0, null]))
    const [dates, who, budget] = groups(thread)
    for (const [g, chosen, other] of [[dates, '11 to 13 Dec', '12 to 14 Dec'], [who, 'Two of us', 'Just me']] as const) {
      expect(g.getAttribute('data-answered')).toBe('true')
      expect(within(g).queryAllByRole('button')).toHaveLength(0)
      const pick = within(g).getByTestId('question-chosen')
      expect(pick.textContent).toBe(`${chosen} (your answer)`)
      expect(pick.className).toContain('bg-primary')
      expect(pick.querySelector('svg')).not.toBeNull()
      expect(within(g).getAllByTestId('question-not-chosen').map((p) => p.textContent)).toEqual([other])
      expect(within(g).getByTestId('question-not-chosen').className).toContain('border')
    }
    expect(within(budget).getAllByRole('button')).toHaveLength(3)
  })

  it('a tap sends that one answer through the app server, once, and the question becomes its record', async () => {
    const answeredDates = asked([1, null, null]).questions
    const thread = await open({
      ...withQuestions([null, null, null]),
      [`/api/agents/${ID}/questions/q_dates/answer`]: {
        questions: answeredDates,
        message: { id: 'm_ans', author: 'owner', author_id: 'user-owner', body: 'Dates: 12 to 14 Dec', created_at: at(9, 4) },
      },
    })
    const [dates] = groups(thread)
    fireEvent.click(within(dates).getByRole('button', { name: '12 to 14 Dec' }))
    await waitFor(() => expect(within(groups(thread)[0]).getByTestId('question-chosen').textContent).toBe('12 to 14 Dec (your answer)'))
    const posts = calls.filter((c) => c.method === 'POST' && c.url.endsWith('answer'))
    expect(posts.map((c) => [c.url, JSON.parse(c.body as string)])).toEqual([[`/api/agents/${ID}/questions/q_dates/answer`, { answer: 1 }]])
    expect(within(groups(thread)[0]).queryAllByRole('button')).toHaveLength(0)
    expect(within(groups(thread)[1]).getAllByRole('button')).toHaveLength(2)
  })
})
