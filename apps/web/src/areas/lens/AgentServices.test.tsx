import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'
import { serviceChip, serviceHue, widens } from './AgentServices'
import type { AgentService, ServiceProvider, ThreadItem } from './agentBankApi'
import { b64u } from './passkeys'

// B69.28 — connect a service and "Its services" on the agent card, on the web (talyvor-chat CHAT-DESIGN.md section 10,
// screen 14; Lens B69.1). The card in the chat is drawn from Lens's list and the connection as it is now; the sheet
// signs anything wider than what the agent holds with the passkey over Lens's challenge for exactly that grant, and
// sends nothing unsigned while the workspace holds a key; a narrower limit and Disconnect send at once. The
// authenticator is stubbed (jsdom has none), as in AgentThread.test.tsx.

const ID = 'agt_research'
const now = new Date()
const at = (h: number, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m).toISOString()

const SUMMARY = {
  as_of: at(9),
  agent: { id: ID, name: 'Juno', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: at(8), description: 'Travel', fiat_currency: 'EUR', owner_user_id: 'user-owner' },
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

const provider = (id: string, name: string, kind: string, status: string, over: Partial<ServiceProvider> = {}): ServiceProvider => ({
  id,
  name,
  kind,
  door: 'talyvor',
  abilities: ['search', 'book', 'change', 'cancel'],
  mode: 'test',
  status,
  tell_me_when: false,
  ...over,
})
const TRAM = provider('tram', 'Tramline Rail', 'other', 'live')
const SANDBOX = provider('sandbox', 'Sandbox test service', 'other', 'live')
const LUNE = provider('lune', 'Lune Tables', 'tables', 'live', { door: 'own_account' })
const DUFFEL = provider('duffel', 'Duffel', 'flights', 'not_yet', { mode: 'live' })
const held = (p: ServiceProvider, abilities: string[], limit: number): AgentService => ({ service: p, abilities, limit_minor: limit, currency: 'EUR', connected_at: at(9, 44) })
const SANDBOX_ON = held(SANDBOX, ['search'], 30000)
const LUNE_ON = held(LUNE, ['search', 'book'], 10000)

const suggestion = (connection: AgentService | null): ThreadItem => ({
  kind: 'service',
  at: at(9, 43),
  service: { id: '7', service: TRAM, connection, created_at: at(9, 43) },
})

const bytes = (t: string) => new TextEncoder().encode(t)
const CRED = b64u(bytes('cred1'))
const SIGNED = { '/api/agents/passkeys': { passkeys: [{ credential_id: CRED, name: 'This Mac', created_at: '2026-11-01T09:00:00Z' }] } }
const PHONE_ONLY = { '/api/money/devices': { devices: [{ id: 'dev_1', name: 'iPhone', created_at: '2026-11-01T09:00:00Z' }] } }

type Call = { method: string; url: string; body: string | undefined }
let calls: Call[] = []
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url)
const challengeOf = (body: string) => `challenge-${body}`

function authenticator(cancel = false) {
  const get = vi.fn(async (opts: CredentialRequestOptions) => {
    if (cancel) throw new DOMException('The person cancelled', 'NotAllowedError')
    const c = new TextDecoder().decode(opts.publicKey!.challenge as Uint8Array)
    return { rawId: bytes('cred1').buffer, response: { clientDataJSON: bytes(`cd-${c}`).buffer, authenticatorData: bytes('authdata').buffer, signature: bytes(`sig-over-${c}`).buffer } }
  })
  Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
  return get
}

/** Lens as B69.1 answers: a challenge names the grant it was asked for; a PUT and a DELETE answer what Lens keeps. */
function install(items: ThreadItem[], mine: AgentService[], extra: Record<string, unknown>) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  calls = []
  populatedBff(
    (impl) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        const url = String(input)
        const body = typeof init?.body === 'string' ? init.body : undefined
        calls.push({ method, url, body })
        const challenged = mine.concat(held(TRAM, [], 0)).find((c) => url === `/api/agents/${ID}/services/${c.service.id}/challenge`)
        if (method === 'POST' && challenged) {
          const g = JSON.parse(body!) as { limit_minor: number; abilities: string[] }
          const cur = mine.find((c) => c === challenged)
          const wider = !cur || g.limit_minor > cur.limit_minor || g.abilities.some((k) => !cur.abilities.includes(k))
          return Promise.resolve(Response.json({ widens: wider, challenge: b64u(bytes(challengeOf(body!))), allow_credentials: [CRED] }))
        }
        if (method === 'PUT') return Promise.resolve(Response.json({ ...held(TRAM, ['search'], 30000) }))
        if (method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }))
        if (method === 'POST' && url === '/api/services/duffel/tell-me-when') return Promise.resolve(Response.json({ ...DUFFEL, tell_me_when: true }))
        return impl(input)
      }) as never),
    {
      '/auth/me': { mode: 'oidc', authenticated: true, user: { sub: 'user-owner', email: 'o@example.com' } },
      [`/api/agents/${ID}/summary`]: SUMMARY,
      [`/api/agents/${ID}/thread`]: { agent_id: ID, items, read_at: null },
      [`/api/agents/${ID}/read`]: { agent_id: ID, read_at: now.toISOString() },
      '/api/services': { services: [LUNE, SANDBOX, TRAM, DUFFEL] },
      [`/api/agents/${ID}/services`]: { agent_id: ID, services: mine },
      ...extra,
    },
  )
}

async function openThread(items: ThreadItem[], extra: Record<string, unknown> = SIGNED, mine: AgentService[] = []) {
  install(items, mine, extra)
  window.history.pushState({}, '', `/chats?chat=${ID}`)
  render(<App />)
  const thread = await screen.findByTestId('thread')
  await settleQueries(queryClient, waitFor)
  return thread
}

async function openCard(mine: AgentService[] = [SANDBOX_ON, LUNE_ON], extra: Record<string, unknown> = SIGNED) {
  await openThread([], extra, mine)
  fireEvent.click(within(screen.getByTestId('thread-header')).getByTestId('thread-agent'))
  const card = await screen.findByTestId('agent-card-screen')
  await within(card).findByTestId('acard-services')
  await settleQueries(queryClient, waitFor)
  return card
}

const rowOf = (card: HTMLElement, id: string) => card.querySelector<HTMLElement>(`[data-testid="svc-row"][data-service="${id}"]`)!
const press = (card: HTMLElement, id: string) => fireEvent.click(within(rowOf(card, id)).getByRole('button'))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe('a service to connect in the chat (B69.28)', () => {
  it('is a solid card from Lens’s list with "See what it asks", and once connected a centred line', async () => {
    await openThread([suggestion(null)])
    const card = screen.getByTestId('thread-service')
    expect(card.dataset.solid).toBe('true')
    expect(card.textContent).toContain('Service')
    expect(card.textContent).toContain('Not connected')
    expect(card.textContent).toContain('Tramline Rail')
    expect(within(card).getByRole('button').textContent).toBe('See what it asks')

    cleanup()
    queryClient.clear()
    vi.restoreAllMocks()
    await openThread([suggestion(held(TRAM, ['search'], 30000))])
    expect(screen.queryByTestId('thread-service')).toBeNull()
    expect(screen.getByTestId('thread-service-connected').textContent).toBe('You connected Tramline Rail · Search only · 09:44')
  })

  it('opens the connect sheet with what it asks, word for word', async () => {
    await openThread([suggestion(null)])
    fireEvent.click(screen.getByTestId('thread-service-open'))
    const sheet = await screen.findByTestId('svc-connect')
    expect(screen.getByRole('dialog', { name: 'Connect Tramline Rail?' })).toBeTruthy()
    expect(within(sheet).getByText('Juno can')).toBeTruthy()
    // Search is always on; Book is a switch since Lens gives it (B69.6, B69.32), off until the owner turns it on.
    expect(within(sheet).getByTestId('svc-abilities').textContent).toBe('SearchFind places, times and pricesAlwaysBookInside the limit below, or after your yes')
    expect(within(sheet).getAllByRole('switch').map((s) => [s.getAttribute('aria-label'), s.getAttribute('aria-checked')])).toEqual([['Book', 'false']])
    expect(within(within(sheet).getByTestId('svc-limit')).getAllByRole('radio').map((r) => r.textContent)).toEqual(['€100.00', '€300.00', '€600.00'])
    expect(within(sheet).getByRole('radio', { name: '€300.00' }).getAttribute('aria-checked')).toBe('true')
    expect(within(sheet).getByText('Tramline Rail gets')).toBeTruthy()
    expect(within(sheet).getByText('Your name and traveller details')).toBeTruthy()
    expect(within(sheet).getByText('Only when Juno books, sent straight from Talyvor')).toBeTruthy()
    expect(within(sheet).getByText('Tramline Rail never gets')).toBeTruthy()
    expect(within(sheet).getByText('Your balance, your other agents or your Face ID')).toBeTruthy()
    await waitFor(() => expect(within(sheet).getByTestId('svc-connect-yes').textContent).toBe('Connect with your passkey'))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(screen.queryByTestId('svc-connect')).toBeNull())
    expect(calls.filter((c) => c.method !== 'GET' && c.url !== `/api/agents/${ID}/read`)).toHaveLength(0)
  })

  it('connects signed over Lens’s challenge for exactly that grant, and a double press sends once', async () => {
    const get = authenticator()
    await openThread([suggestion(null)])
    fireEvent.click(screen.getByTestId('thread-service-open'))
    const sheet = await screen.findByTestId('svc-connect')
    fireEvent.click(within(sheet).getByRole('radio', { name: '€600.00' }))
    const yes = within(sheet).getByTestId('svc-connect-yes')
    await waitFor(() => expect(yes).toBeEnabled())
    fireEvent.click(yes)
    fireEvent.click(yes)
    await waitFor(() => expect(sent('PUT', `/api/agents/${ID}/services/tram/connection`)).toHaveLength(1))
    const grant = '{"abilities":["search"],"limit_minor":60000,"currency":"EUR"}'
    expect(sent('POST', `/api/agents/${ID}/services/tram/challenge`).map((c) => c.body)).toEqual([grant])
    expect(get).toHaveBeenCalledTimes(1)
    const c = challengeOf(grant)
    expect(JSON.parse(sent('PUT', `/api/agents/${ID}/services/tram/connection`)[0].body!)).toEqual({
      abilities: ['search'],
      limit_minor: 60000,
      currency: 'EUR',
      assertion: { credential_id: CRED, client_data_json: b64u(bytes(`cd-${c}`)), authenticator_data: b64u(bytes('authdata')), signature: b64u(bytes(`sig-over-${c}`)) },
    })
    await waitFor(() => expect(screen.queryByTestId('svc-connect')).toBeNull())
  })

  it('sends nothing when the passkey is cancelled: a widening is never sent unsigned', async () => {
    authenticator(true)
    await openThread([suggestion(null)])
    fireEvent.click(screen.getByTestId('thread-service-open'))
    const sheet = await screen.findByTestId('svc-connect')
    const yes = within(sheet).getByTestId('svc-connect-yes')
    await waitFor(() => expect(yes).toBeEnabled())
    fireEvent.click(yes)
    await waitFor(() => expect(within(sheet).getByRole('alert').textContent).toBe('Cancelled. Nothing changed.'))
    expect(sent('POST', `/api/agents/${ID}/services/tram/challenge`)).toHaveLength(1)
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0)
  })

  it('with only the phone’s key, offers no connect here and says where to sign', async () => {
    await openThread([suggestion(null)], PHONE_ONLY)
    fireEvent.click(screen.getByTestId('thread-service-open'))
    const sheet = await screen.findByTestId('svc-connect')
    await waitFor(() => expect(within(sheet).getByTestId('on-the-phone').textContent).toContain('Connect this with a passkey on this browser.'))
    expect(within(sheet).queryByTestId('svc-connect-yes')).toBeNull()
    expect(calls.filter((c) => c.method !== 'GET' && c.url !== `/api/agents/${ID}/read`)).toHaveLength(0)
  })
})

describe('"Its services" on the agent card (B69.28)', () => {
  it('comes before "What it can and can’t do", a row per service with its chip', async () => {
    const card = await openCard()
    const heads = [...card.querySelectorAll('h3')].map((h) => h.textContent)
    expect(heads.indexOf('Its services')).toBe(heads.indexOf('What it can and can’t do') - 1)
    expect(rowOf(card, 'lune').textContent).toBe('LTLune TablesRestaurant tables · Your own account thereSearch and book')
    expect(rowOf(card, 'sandbox').textContent).toBe('STSandbox test serviceThrough TalyvorSearch only')
    expect(rowOf(card, 'tram').textContent).toBe('TRTramline RailThrough TalyvorConnect')
    expect(rowOf(card, 'duffel').textContent).toBe('DDuffelFlights · Through TalyvorNot yet')
    expect(card.textContent).toContain('Juno can use a service only where it says so here. One tap disconnects.')
    expect(within(rowOf(card, 'tram')).getByRole('button', { name: 'Tramline Rail' })).toBeTruthy()
  })

  it('names each chip from Lens’s list and the connection, and judges a widening as Lens does', () => {
    expect(serviceChip(LUNE, LUNE_ON)).toBe('Search and book')
    expect(serviceChip(SANDBOX, SANDBOX_ON)).toBe('Search only')
    expect(serviceChip(TRAM, null)).toBe('Connect')
    expect(serviceChip(DUFFEL, null)).toBe('Not yet')
    expect(widens(null, { abilities: ['search'], limit_minor: 1, currency: 'EUR' })).toBe(true)
    expect(widens(SANDBOX_ON, { abilities: ['search'], limit_minor: 60000, currency: 'EUR' })).toBe(true)
    expect(widens(SANDBOX_ON, { abilities: ['search', 'book'], limit_minor: 30000, currency: 'EUR' })).toBe(true)
    expect(widens(SANDBOX_ON, { abilities: ['search'], limit_minor: 30000, currency: 'GBP' })).toBe(true)
    expect(widens(SANDBOX_ON, { abilities: ['search'], limit_minor: 10000, currency: 'EUR' })).toBe(false)
  })

  it('a "Connect" row opens the connect sheet', async () => {
    const card = await openCard()
    press(card, 'tram')
    expect(await screen.findByTestId('svc-connect')).toBeTruthy()
  })

  it('a lower limit applies at once, unsigned, with no challenge', async () => {
    const get = authenticator()
    const card = await openCard()
    press(card, 'sandbox')
    const sheet = await screen.findByTestId('svc-manage')
    expect(sheet.textContent).toContain('More for Juno needs your passkey. Less takes effect at once.')
    const lower = within(sheet).getByRole('radio', { name: '€100.00' })
    await waitFor(() => expect(lower).toBeEnabled())
    fireEvent.click(lower)
    await waitFor(() => expect(sent('PUT', `/api/agents/${ID}/services/sandbox/connection`)).toHaveLength(1))
    expect(JSON.parse(sent('PUT', `/api/agents/${ID}/services/sandbox/connection`)[0].body!)).toEqual({ abilities: ['search'], limit_minor: 10000, currency: 'EUR' })
    expect(sent('POST', `/api/agents/${ID}/services/sandbox/challenge`)).toHaveLength(0)
    expect(get).not.toHaveBeenCalled()
  })

  it('a higher limit is signed', async () => {
    const get = authenticator()
    const card = await openCard()
    press(card, 'sandbox')
    const sheet = await screen.findByTestId('svc-manage')
    const higher = within(sheet).getByRole('radio', { name: '€600.00' })
    await waitFor(() => expect(higher).toBeEnabled())
    fireEvent.click(higher)
    await waitFor(() => expect(sent('PUT', `/api/agents/${ID}/services/sandbox/connection`)).toHaveLength(1))
    expect(get).toHaveBeenCalledTimes(1)
    expect(JSON.parse(sent('PUT', `/api/agents/${ID}/services/sandbox/connection`)[0].body!).assertion.credential_id).toBe(CRED)
  })

  // B69.32 — the Book switch joins the sheet: on is more for the agent, so signed over Lens's challenge for exactly that
  // grant; off is less, so it applies at once, unsigned.
  it('turning Book on is signed for exactly that grant', async () => {
    const get = authenticator()
    const card = await openCard()
    press(card, 'sandbox')
    const sheet = await screen.findByTestId('svc-manage')
    const book = within(sheet).getByRole('switch', { name: 'Book' })
    await waitFor(() => expect(book).toBeEnabled())
    fireEvent.click(book)
    await waitFor(() => expect(sent('PUT', `/api/agents/${ID}/services/sandbox/connection`)).toHaveLength(1))
    expect(JSON.parse(sent('POST', `/api/agents/${ID}/services/sandbox/challenge`)[0].body!)).toEqual({ abilities: ['search', 'book'], limit_minor: 30000, currency: 'EUR' })
    const body = JSON.parse(sent('PUT', `/api/agents/${ID}/services/sandbox/connection`)[0].body!)
    expect({ ...body, assertion: body.assertion.credential_id }).toEqual({ abilities: ['search', 'book'], limit_minor: 30000, currency: 'EUR', assertion: CRED })
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('turning Book off applies at once, unsigned, with no challenge', async () => {
    const get = authenticator()
    const card = await openCard()
    press(card, 'lune')
    const sheet = await screen.findByTestId('svc-manage')
    const book = within(sheet).getByRole('switch', { name: 'Book' })
    await waitFor(() => expect(book).toBeEnabled())
    expect(book.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(book)
    await waitFor(() => expect(sent('PUT', `/api/agents/${ID}/services/lune/connection`)).toHaveLength(1))
    expect(JSON.parse(sent('PUT', `/api/agents/${ID}/services/lune/connection`)[0].body!)).toEqual({ abilities: ['search'], limit_minor: 10000, currency: 'EUR' })
    expect(sent('POST', `/api/agents/${ID}/services/lune/challenge`)).toHaveLength(0)
    expect(get).not.toHaveBeenCalled()
  })

  it('Disconnect sends at once, unsigned, once', async () => {
    const get = authenticator()
    const card = await openCard()
    press(card, 'sandbox')
    const sheet = await screen.findByTestId('svc-manage')
    fireEvent.click(within(sheet).getByTestId('svc-disconnect'))
    fireEvent.click(within(sheet).getByTestId('svc-disconnect'))
    await waitFor(() => expect(sent('DELETE', `/api/agents/${ID}/services/sandbox/connection`)).toHaveLength(1))
    expect(sent('DELETE', `/api/agents/${ID}/services/sandbox/connection`)[0].body).toBe('{}')
    expect(calls.filter((c) => c.url.endsWith('/challenge'))).toHaveLength(0)
    expect(get).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByTestId('svc-manage')).toBeNull())
  })

  it('"Not yet" says why, and "Tell me when" keeps the ask', async () => {
    const card = await openCard()
    press(card, 'duffel')
    const sheet = await screen.findByTestId('svc-soon')
    expect(sheet.textContent).toContain('Duffel has no door for agents yet. Talyvor only uses a service’s official door, so Juno can’t search or book there.')
    fireEvent.click(within(sheet).getByTestId('svc-tell'))
    await waitFor(() => expect(within(sheet).getByTestId('svc-tell').textContent).toBe('We tell you when it opens'))
    expect(sent('POST', '/api/services/duffel/tell-me-when')).toHaveLength(1)
  })
})

// B57.257 — screen 14 in Pocket (CHAT-DESIGN.md section 10; the design's chat4.css .svct, .chip.ink, .seg.lim): each
// service's tile takes a colour of its own (grey while it has no door), the rows are Pocket's rows with the chip in ink
// only for "Search and book", the limit is one segmented track, and the card and the line carry the link.
describe('screen 14 in Pocket (B57.257)', () => {
  const tileOf = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-testid="svc-tile"]')!

  it('gives each service its own colour, grey while it has no door, on rows split by hairlines', async () => {
    const card = await openCard()
    for (const id of ['lune', 'sandbox', 'tram']) expect(tileOf(rowOf(card, id)).style.getPropertyValue('--sv')).toBe(`var(--agent-${serviceHue(id)})`)
    expect(tileOf(rowOf(card, 'duffel')).style.getPropertyValue('--sv')).toBe('var(--ink-3)')
    expect(rowOf(card, 'sandbox').querySelector('.border-line')).toBeTruthy()
    const chip = (id: string) => within(rowOf(card, id)).getByTestId('svc-chip')
    expect(chip('lune').className).toContain('bg-primary')
    for (const id of ['sandbox', 'tram', 'duffel']) expect(chip(id).className).toContain('text-ink-2')
  })

  it('draws "The most for one booking" as one track with the chosen amount in ink', async () => {
    await openThread([suggestion(null)])
    fireEvent.click(screen.getByTestId('thread-service-open'))
    const track = within(await screen.findByTestId('svc-connect')).getByTestId('svc-limit')
    expect(track.dataset.track).toBe('')
    expect(within(track).getByRole('radio', { name: '€300.00' }).className).toContain('bg-primary')
    expect(within(track).getByRole('radio', { name: '€100.00' }).className).not.toContain('bg-cloud')
  })

  it('marks the card in the chat and the line after connecting with the link', async () => {
    await openThread([suggestion(null)])
    expect(screen.getByTestId('thread-service').querySelector('[data-icon="link"]')).toBeTruthy()
    expect(tileOf(screen.getByTestId('thread-service')).style.getPropertyValue('--sv')).toBe(`var(--agent-${serviceHue('tram')})`)
    cleanup()
    queryClient.clear()
    vi.restoreAllMocks()
    await openThread([suggestion(held(TRAM, ['search'], 30000))])
    expect(screen.getByTestId('thread-service-connected').querySelector('[data-icon="link"]')).toBeTruthy()
  })
})
