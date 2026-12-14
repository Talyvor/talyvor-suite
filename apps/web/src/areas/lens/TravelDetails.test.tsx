import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'
import { calendarFile, onlyYouLine } from './TravelDetails'
import type { Plan, PlanBooking, PlanItem, ThreadItem, Traveller } from './agentBankApi'

// B69.33 — screens 18 and 20 on the web (talyvor-chat CHAT-DESIGN.md section 10). A booked plan's tickets and booking
// codes open from its card, the next on top; traveller details sit in Settings with every detail "On file". No
// traveller field and no ticket or booking code reaches a log, the URL, browser storage, a cookie or any request but
// the one to Lens's locked store; a role Lens refuses gets nothing.

const ID = 'agt_research'
const now = new Date()
const at = (h: number, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m).toISOString()
const inDays = (d: number, h: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + d, h, 0)).toISOString()
const dayOf = (iso: string) => iso.slice(0, 10)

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

const item = (id: string, kind: string, title: string, from: string, to: string | null, minor: number): PlanItem => ({
  id,
  service: 'sandbox',
  ref: `test_${id}`,
  kind,
  day: dayOf(from),
  title,
  where: 'Paris',
  from,
  to,
  price: { amount_minor: minor, currency: 'EUR' },
  cancellable_until: null,
  holds_until: null,
  source: 'Harbour Trips',
  test: true,
  state: 'booked',
  added_at: at(9, 10),
})
const FLIGHT = item('it_fly', 'flights', 'London to Paris', inDays(3, 7), inDays(3, 9), 18640)
const STAY = item('it_stay', 'stays', 'Maison Verre, 2 nights', inDays(3, 15), inDays(5, 11), 29800)
const SHOW = item('it_show', 'events', 'Nova Quartet', inDays(4, 20), null, 8400)

const PLAN: Plan = {
  id: 'pl_1',
  agent_id: ID,
  title: 'Paris for two',
  people: 2,
  status: 'booked',
  created_at: at(9, 5),
  updated_at: at(9, 30),
  days: [dayOf(FLIGHT.from ?? ''), dayOf(SHOW.from ?? '')],
  items: [FLIGHT, STAY, SHOW],
  totals: [{ currency: 'EUR', total_minor: 56840, each_person_minor: 28420, items: 3 }],
}
const ITEMS: ThreadItem[] = [{ kind: 'plan', at: at(9, 5), about: 'pl_1', plan: PLAN }]

// The secrets: booking codes, and every traveller field the owner types.
const CODE_FLY = 'HT-4K7Q2'
const CODE_SHOW = 'OT-88213'
const booking = (id: string, it: PlanItem, code: string, service: string, holders: string[]): PlanBooking => ({
  id,
  item_id: it.id,
  service: 'sandbox',
  service_name: service,
  kind: it.kind,
  title: it.title,
  price: it.price,
  booking_code: code,
  tickets: holders.map((h, i) => ({ id: `${id}_t${i}`, holder: h, file_name: `ticket-${i + 1}.pdf`, content_type: 'application/pdf', size: 1200, created_at: at(9, 40) })),
  test: true,
  booked_at: at(9, 40),
})
const BOOKINGS: PlanBooking[] = [
  booking('bk_show', SHOW, CODE_SHOW, 'Orbit Tickets', ['Maya', 'Dana']),
  booking('bk_fly', FLIGHT, CODE_FLY, 'Harbour Trips', ['Maya', 'Dana']),
  booking('bk_stay', STAY, CODE_FLY, 'Harbour Trips', []),
]

const TRAVELLERS: Traveller[] = [
  { id: 'tr_maya', first_name: 'Maya', passport: 'Passport on file, ends 42', fields: { name: 'On file', passport_number: 'On file', passport_expiry: 'On file', date_of_birth: 'On file', nationality: 'On file' }, created_at: at(8) },
  { id: 'tr_dana', first_name: 'Dana', passport: 'Passport on file, ends 07', fields: { name: 'On file', passport_number: 'On file', passport_expiry: 'On file' }, created_at: at(8) },
]
const SENDS = { sends: [{ traveller_id: 'tr_maya', traveller: 'Maya', service_id: 'sandbox', service: 'Harbour Trips', plan_id: 'pl_1', plan: 'Paris for two', sent_at: at(9, 41) }] }

const SHOWN = { given_names: 'Maya', surname: 'Lindqvist', date_of_birth: '1990-05-14', nationality: 'SWE', passport_number: 'X7731042', passport_expiry: '2031-08-31' }
const SIGNED = { rawId: new Uint8Array([1]).buffer, response: { clientDataJSON: new Uint8Array([2]).buffer, authenticatorData: new Uint8Array([3]).buffer, signature: new Uint8Array([4]).buffer } }

function passkeySigns(get = vi.fn().mockResolvedValue(SIGNED)) {
  Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
  return get
}

const showAnswers = (status: { challenge?: number; show?: number } = {}) => (url: string) => {
  if (url === '/api/travellers/tr_maya/show/challenge')
    return status.challenge
      ? new Response(JSON.stringify({ error: status.challenge === 409 ? "add a passkey, or turn on Face ID on the phone, to see a traveller's details" : "only the workspace's owner, signed in, keeps its travellers" }), { status: status.challenge })
      : new Response(JSON.stringify({ challenge: 'Y2gtbWF5YQ', allow_credentials: ['Y3JlZDE'], user_verification: 'required' }))
  if (url === '/api/travellers/tr_maya/show') return new Response(JSON.stringify({ traveller_id: 'tr_maya', details: SHOWN }), { status: status.show ?? 200 })
  return undefined
}

async function openMaya(answer: (url: string) => Response | undefined) {
  await boot('/settings/travellers', {}, false, answer)
  const page = await screen.findByTestId('travellers')
  await within(page).findAllByTestId('traveller-row')
  fireEvent.click(within(page).getByRole('button', { name: 'Maya' }))
  return screen.findByTestId('traveller-sheet')
}

const TYPED = { given: 'Noor', surname: 'Haddad', born: '1991-03-02', nationality: 'JOR', passport: 'K9183746', expiry: '2032-08-30' }

type Call = { method: string; url: string; body: string }
let calls: Call[] = []
let logs: unknown[][] = []

function watchLogs() {
  logs = []
  for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, k).mockImplementation((...a: unknown[]) => {
      logs.push(a)
    })
}

/** Every place a secret must never reach: a log, the URL, browser storage, a cookie, a request other than `allowed`. */
function expectNowhere(secrets: string[], allowed: (c: Call) => boolean) {
  const places = {
    log: logs.map((a) => a.map(String).join(' ')).join('\n'),
    url: window.location.href + ' ' + window.history.state,
    localStorage: JSON.stringify({ ...window.localStorage }),
    sessionStorage: JSON.stringify({ ...window.sessionStorage }),
    cookie: document.cookie,
    requests: calls.filter((c) => !allowed(c)).map((c) => `${c.method} ${c.url} ${c.body}`).join('\n'),
  }
  for (const s of secrets)
    for (const [where, text] of Object.entries(places)) expect(text.includes(s), `${s} reached ${where}`).toBe(false)
}

async function boot(path: string, more: Record<string, unknown> = {}, refuse = false, answer?: (url: string) => Response | undefined) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  calls = []
  populatedBff(
    (impl) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown, init?: RequestInit) => {
        const url = String(input)
        calls.push({ method: init?.method ?? 'GET', url, body: String(init?.body ?? '') })
        const answered = answer?.(url)
        if (answered) return Promise.resolve(answered)
        if (refuse && (url === '/api/travellers' || url === '/api/traveller-sends'))
          return Promise.resolve(new Response('{"error":"only the workspace\'s owner, signed in, keeps its travellers"}', { status: 403 }))
        if (url === '/api/travellers' && init?.method === 'POST')
          return Promise.resolve(new Response(JSON.stringify({ id: 'tr_noor', first_name: 'Noor', passport: 'Passport on file, ends 46', fields: { name: 'On file' }, created_at: at(10) }), { status: 201 }))
        return impl(input)
      }) as never),
    {
      '/auth/me': { mode: 'oidc', authenticated: true, user: { sub: 'user-owner', email: 'o@example.com' } },
      [`/api/agents/${ID}/summary`]: SUMMARY,
      [`/api/agents/${ID}/thread`]: { agent_id: ID, items: ITEMS, read_at: null },
      [`/api/agents/${ID}/read`]: { agent_id: ID, read_at: now.toISOString() },
      '/api/plans': { plans: [PLAN] },
      '/api/plans/pl_1/bookings': { bookings: BOOKINGS },
      '/api/travellers': { travellers: TRAVELLERS },
      '/api/traveller-sends': SENDS,
      ...more,
    },
  )
  window.history.pushState({}, '', path)
  render(<App />)
}

afterEach(() => {
  cleanup()
  queryClient.clear()
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.restoreAllMocks()
})

describe('B69.33 tickets and booking codes (screen 18)', () => {
  it('opens from a booked plan with the next ticket on top, the rest by day and the codes, which go nowhere else', async () => {
    watchLogs()
    await boot(`/chats?chat=${ID}`)
    const card = await screen.findByTestId('plan-card')
    const row = within(card).getByTestId('plan-tickets')
    expect(row.textContent).toContain('Tickets and booking codes')
    expect(row.textContent).toContain('3 items · kept in this plan')
    fireEvent.click(within(row).getByRole('button', { name: 'Tickets and booking codes' }))

    const panel = await screen.findByTestId('tickets-panel')
    const next = await within(panel).findByTestId('ticket-next')
    expect(next.textContent).toContain('London to Paris')
    expect(next.textContent).toContain('Maya and Dana')
    expect(next.textContent).toContain(`Booking ${CODE_FLY}`)
    expect(within(next).getByRole('button', { name: 'Add to calendar' })).toBeTruthy()
    expect(within(panel).queryByText(/Wallet|On your phone/)).toBeNull()
    expect(within(panel).getAllByTestId('tickets-day')).toHaveLength(2)
    const codes = within(panel).getByTestId('booking-codes')
    expect(codes.textContent).toContain(CODE_SHOW)
    expect(within(panel).getByText(onlyYouLine('Juno'))).toBeTruthy()
    const files = within(next).getAllByTestId('ticket-file')
    expect(files.map((a) => a.getAttribute('href'))).toEqual(['/api/plans/pl_1/bookings/bk_fly/tickets/bk_fly_t0', '/api/plans/pl_1/bookings/bk_fly/tickets/bk_fly_t1'])

    await settleQueries(queryClient, waitFor)
    expectNowhere([CODE_FLY, CODE_SHOW], () => false)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByTestId('tickets-panel')).toBeNull())
  })

  it('makes the calendar file in the browser with names, times and places, never a code', () => {
    const ics = calendarFile(PLAN)
    expect(ics).toContain('SUMMARY:London to Paris')
    expect(ics).toContain('SUMMARY:Nova Quartet')
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3)
    expect(ics).not.toContain(CODE_FLY)
  })
})

describe('B69.33 traveller details (screen 20)', () => {
  it('lists the travellers masked, with every detail "On file", what the agent sees and who received them', async () => {
    await boot('/settings/travellers', { '/api/agents': { workspace_balance_ulxc: 0, allocated_ulxc: 0, unallocated_ulxc: 0, spent_ulxc: 0, agents: [{ id: ID, name: 'Juno', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: at(8) }] } })
    const page = await screen.findByTestId('travellers')
    expect(page.textContent).toContain('Kept locked in Talyvor.')
    await within(page).findAllByTestId('traveller-row')
    expect(page.textContent).toContain('Passport on file, ends 42')
    expect(page.textContent).toContain('Passport on file, ends 07')
    await within(page).findByText('What Juno sees')
    expect(page.textContent).toContain('“On file”, and a first name')
    expect(page.textContent).toContain('Passport numbers, dates of birth, nationality')
    const sends = await within(page).findByText(/Maya · for Paris for two/)
    expect(sends.textContent).toContain('Maya · for Paris for two')

    fireEvent.click(within(page).getByRole('button', { name: 'Maya' }))
    const sheet = await screen.findByTestId('traveller-sheet')
    const values = [...sheet.querySelectorAll('dd')].map((d) => d.textContent)
    expect(values).toEqual(['On file', 'On file, ends 42', 'On file', 'On file', 'On file'])
  })

  it('draws screen 20 in Pocket: the locked line on the panel, a face from each name, the agent\'s line with its label', async () => {
    await boot('/settings/travellers', { '/api/agents': { workspace_balance_ulxc: 0, allocated_ulxc: 0, unallocated_ulxc: 0, spent_ulxc: 0, agents: [{ id: ID, name: 'Juno', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: at(8) }] } })
    const page = await screen.findByTestId('travellers')
    expect(within(page).getByTestId('travellers-locked').closest('.pk-card')).toBeNull()
    await within(page).findByText('Harbour Trips')
    expect(within(page).getAllByTestId('initials').map((f) => f.textContent)).toEqual(['M', 'D', 'HT'])
    const line = await within(page).findByTestId('agent-sees-line')
    expect(within(line).getByText('AI agent')).toBeTruthy()
    expect(line.textContent).toContain('Juno')
  })

  it('sends typed details only to Lens\'s locked store: never a log, the URL, storage, a cookie or another request', async () => {
    watchLogs()
    await boot('/settings/travellers')
    const page = await screen.findByTestId('travellers')
    fireEvent.click(within(page).getByRole('button', { name: 'Add a traveller' }))
    const form = await screen.findByTestId('add-traveller')
    const typeIn = (label: string, v: string) => fireEvent.change(within(form).getByLabelText(label), { target: { value: v } })
    typeIn('Given names', TYPED.given)
    typeIn('Surname', TYPED.surname)
    typeIn('Date of birth', TYPED.born)
    typeIn('Nationality', TYPED.nationality)
    typeIn('Passport number', TYPED.passport)
    typeIn('Valid to', TYPED.expiry)
    for (const input of form.querySelectorAll('input')) expect(input.getAttribute('autocomplete')).toBe('off')
    expect(form.getAttribute('autocomplete')).toBe('off')
    fireEvent.click(within(form).getByRole('button', { name: 'Keep it locked' }))

    await waitFor(() => expect(screen.queryByTestId('add-traveller')).toBeNull())
    const sent = calls.filter((c) => c.method === 'POST' && c.url === '/api/travellers')
    expect(sent).toHaveLength(1)
    expect(JSON.parse(sent[0].body)).toEqual({ given_names: 'Noor', surname: 'Haddad', date_of_birth: '1991-03-02', nationality: 'JOR', passport_number: 'K9183746', passport_expiry: '2032-08-30' })
    await settleQueries(queryClient, waitFor)
    expectNowhere([TYPED.surname, TYPED.born, TYPED.passport, TYPED.expiry, 'JOR'], (c) => c === sent[0])
  })

  it('gives a role Lens refuses nothing: no row in Settings, and no traveller on the page', async () => {
    await boot('/settings', {}, true)
    await screen.findByText('Who can read what')
    await settleQueries(queryClient, waitFor)
    expect(screen.queryByTestId('travellers-settings')).toBeNull()
    cleanup()
    queryClient.clear()
    await boot('/settings/travellers', {}, true)
    await screen.findByTestId('travellers-not-yours')
    expect(screen.queryByTestId('traveller-row')).toBeNull()
    expect(screen.queryByText(/Passport on file/)).toBeNull()
  })

  it('shows Traveller details in Settings for the owner', async () => {
    await boot('/settings')
    const row = await screen.findByTestId('travellers-settings')
    expect(row.textContent).toContain('Passports, kept locked · 2 travellers')
  })
})

describe('B69.50 a traveller\'s details with the passkey, and Hide', () => {
  it('signs exactly the challenge Lens named for that traveller, shows the details, and Hide takes them off the page', async () => {
    watchLogs()
    const get = passkeySigns()
    const sheet = await openMaya(showAnswers())
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show with your passkey' }))
    const shown = await within(sheet).findByTestId('traveller-shown')
    expect([...shown.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['Maya Lindqvist', 'X7731042', '2031-08-31', '1990-05-14', 'SWE'])

    const signed = get.mock.calls[0][0].publicKey
    expect([...new Uint8Array(signed.challenge)]).toEqual([...new TextEncoder().encode('ch-maya')])
    expect(signed.allowCredentials.map((c: { id: Uint8Array }) => [...c.id])).toEqual([[...new TextEncoder().encode('cred1')]])
    const posts = calls.filter((c) => c.method === 'POST' && c.url.includes('tr_maya/show'))
    expect(posts.map((c) => c.url)).toEqual(['/api/travellers/tr_maya/show/challenge', '/api/travellers/tr_maya/show'])
    expect(JSON.parse(posts[1].body)).toEqual({ assertion: { credential_id: 'AQ', client_data_json: 'Ag', authenticator_data: 'Aw', signature: 'BA' } })

    fireEvent.click(within(shown).getByRole('button', { name: 'Hide' }))
    expect(within(sheet).queryByTestId('traveller-shown')).toBeNull()
    expect(document.body.textContent).not.toContain('X7731042')
    expect([...sheet.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['On file', 'On file, ends 42', 'On file', 'On file', 'On file'])
    await settleQueries(queryClient, waitFor)
    expectNowhere(['Lindqvist', 'X7731042', '1990-05-14', '2031-08-31', 'SWE'], () => true)
    expect(JSON.stringify(queryClient.getQueryCache().getAll().map((q) => q.state.data))).not.toContain('X7731042')
    expect(JSON.stringify(queryClient.getMutationCache().getAll().map((m) => m.state.data))).not.toContain('X7731042')
  })

  it('takes the details off the page when the sheet closes, and opens again "On file"', async () => {
    passkeySigns()
    const sheet = await openMaya(showAnswers())
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show with your passkey' }))
    await within(sheet).findByTestId('traveller-shown')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByTestId('traveller-sheet')).toBeNull())
    expect(document.body.textContent).not.toContain('X7731042')
    fireEvent.click(within(await screen.findByTestId('travellers')).getByRole('button', { name: 'Maya' }))
    const again = await screen.findByTestId('traveller-sheet')
    expect(within(again).queryByTestId('traveller-shown')).toBeNull()
    expect(again.textContent).not.toContain('X7731042')
  })

  it('with no key, says to add a passkey and links to add one; nothing is signed', async () => {
    const get = passkeySigns()
    const sheet = await openMaya(showAnswers({ challenge: 409 }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show with your passkey' }))
    const noKey = await within(sheet).findByTestId('traveller-show-no-key')
    expect(noKey.textContent).toContain("Add a passkey to see a traveller's details")
    expect(within(noKey).getByRole('link').getAttribute('href')).toBe('/settings/devices')
    expect(get).not.toHaveBeenCalled()
  })

  it('gives a role Lens refuses its refusal as text, and no details', async () => {
    passkeySigns()
    const sheet = await openMaya(showAnswers({ challenge: 403 }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show with your passkey' }))
    expect((await within(sheet).findByRole('alert')).textContent).toBe("Only the workspace's owner, signed in, keeps its travellers.")
    expect(within(sheet).queryByTestId('traveller-shown')).toBeNull()
  })
})
