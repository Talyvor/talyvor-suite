import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { pressEverything } from '../../test/pressEverything'

// B57.23 — an agent's rules on their own page, /agents/:id/rules. Every row and every More rules field saves into the
// rules body Lens takes today (PUT /api/agents/{id}/rules); Always allow is a field there now; a save that changes
// nothing sends nothing and says so. B61.14 — every amount is typed in money, and the model, provider and
// requests-a-minute rules are not drawn: a save sends back what Lens holds for them. B61.87 — the limits are typed in the
// rules' currency and saved in its minor units ($25 is 2,500 cents); payee amounts stay in dollars at Lens's peg ($0.10
// a LXC here, so $40 is 400,000,000 µLXC).

const M = 1_000_000

const RULES = {
  max_per_request_ulxc: 0, hourly_limit_ulxc: 0, daily_limit_ulxc: 0, weekly_limit_ulxc: 0, monthly_limit_ulxc: 0, approval_above_ulxc: 0,
  requests_per_minute: 0, model_daily_limits_ulxc: {}, allowed_models: [], allowed_providers: [], allowed_listings: [], allowed_payees: [],
  blocked_payees: [], payee_daily_limits_ulxc: {}, payee_monthly_limits_ulxc: {}, payee_allowances: {}, active_from: '', active_until: '',
  timezone: 'UTC', pause_on_unusual_spend: false,
}

function mockBff(held: Record<string, unknown> = {}) {
  const sent: Array<{ method: string; url: string; body?: unknown }> = []
  const agents = [
    { id: 'agt_1', name: 'Research', balance_ulxc: 10 * M, spent_ulxc: 0, keys: [], created_at: '2026-08-01T09:00:00Z', owner_user_id: 'ws_1' },
    { id: 'agt_2', name: 'Sales', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-08-01T09:00:00Z', owner_user_id: 'ws_1' },
  ]
  let rules: Record<string, unknown> = { ...RULES, ...held }
  const versions = [{ version: 1, rules, changed_by: 'jwt:user:ws_1', change: 'set', created_at: '2026-09-14T09:00:00Z' }]
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    if (method !== 'GET') sent.push({ method, url, body })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (url === '/api/lxc/topup-options') return json({ allowed_usd_cents: [1000], billing_enabled: true, usd_per_lxc: 0.1 })
    if (url === '/api/agents') return json({ workspace_balance_ulxc: 20 * M, allocated_ulxc: 10 * M, unallocated_ulxc: 10 * M, spent_ulxc: 0, agents })
    if (url === '/api/models')
      return json([
        { id: 'claude-sonnet-5', provider: 'anthropic', display_name: 'Claude Sonnet 5', input_per_1m: 3, output_per_1m: 15 },
        { id: 'claude-haiku-4-5', provider: 'anthropic', display_name: 'Claude Haiku 4.5', input_per_1m: 1, output_per_1m: 5 },
      ])
    if (url === '/api/money/payees') return json({ payees: [{ id: 'pye_acme', name: 'Acme Hosting', country: 'GB', check: 'exact_match', checked_by: 'x', checked_at: '2026-10-01T00:00:00Z' }] })
    if (url === '/api/agents/passkeys') return json({ passkeys: [] })
    if (url === '/api/money/devices') return json({ devices: [] })
    if (url === '/api/agents/agt_1/rules/history') return json({ versions })
    if (url === '/api/agents/agt_1/rules-challenge') return json({ looser: false, changes: [], allow_credentials: [] })
    if (url === '/api/agents/agt_1/rules' && method === 'PUT') {
      rules = { ...rules, ...(body as object) }
      versions.unshift({ version: versions.length + 1, rules, changed_by: 'jwt:user:ws_1', change: 'set', created_at: '2026-10-20T09:00:00Z' })
      return json(rules)
    }
    if (url === '/api/agents/agt_1/rules') return json(rules)
    return new Response('null', { status: 404 })
  })
  return sent
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  window.history.pushState({}, '', '/money')
})

const field = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const turnOn = (rule: string) => fireEvent.click(screen.getByRole('switch', { name: rule }))
const more = (rule: string) => fireEvent.click(within(screen.getByTestId('more-rules')).getByRole('link', { name: new RegExp(`^${rule}`) }))

describe('an agent’s rules page', () => {
  it('saves every rule it draws into the rules body Lens takes, Always allow among them', async () => {
    const sent = mockBff()
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)

    expect(await screen.findByRole('heading', { level: 1, name: 'Research’s rules' })).toBeInTheDocument()
    expect(screen.getByText('Turn on the rules you want. Every change is kept in the history.')).toBeInTheDocument()
    // B61.14 — the parked gateway's rules are not drawn, as rows or under More rules.
    for (const rule of ['Only these models', 'At most requests a minute']) expect(screen.queryByRole('switch', { name: rule })).not.toBeInTheDocument()
    for (const rule of [/^Only these providers/, /^At most a day on one model/])
      expect(within(screen.getByTestId('more-rules')).queryByRole('link', { name: rule })).not.toBeInTheDocument()
    for (const [rule, value] of [['Asks you above', '25'], ['At most on one request', '100'], ['At most a day', '50'], ['At most a month', '200']]) {
      turnOn(rule)
      field(`${rule} for Research, in dollars`, value)
    }
    turnOn('Only at certain hours')
    field('Research works from', '08:00')
    field('Research works until', '20:00')
    turnOn('Only these payees')
    field('Add to payees Research may pay', 'agt_2')
    field('A payee’s id to add to payees Research may pay', 'mrc_compute')
    fireEvent.click(within(screen.getByRole('group', { name: 'Payees Research may pay' })).getByRole('button', { name: 'Add' }))
    turnOn('Always allow a payee')
    field('A payee Research always may pay', 'pye_acme')
    fireEvent.click(within(screen.getByRole('switch', { name: 'Always allow a payee' }).parentElement!).getByRole('button', { name: 'Add' }))
    field('Always allow Acme Hosting from Research, in dollars a month', '40')
    turnOn('Pauses if its spending looks unusual')
    more('At most an hour')
    field('At most an hour for Research, in dollars', '5')
    more('At most a week')
    field('At most a week for Research, in dollars', '150')
    more('Never these payees')
    field('A payee’s id to add to payees Research may never pay', 'mrc_casino')
    fireEvent.click(within(screen.getByRole('group', { name: 'Payees Research may never pay' })).getByRole('button', { name: 'Add' }))
    more('At most a day to one payee')
    field('Add to a day to one payee from Research', 'agt_2')
    field('A day to one payee from Research: Sales, in dollars', '0.5')
    more('At most a month to one payee')
    field('Add to a month to one payee from Research', 'agt_2')
    field('A month to one payee from Research: Sales, in dollars', '6')
    more('Time zone')
    field('Time zone for Research', 'Europe/London')
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))

    await waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true))
    expect(sent.find((s) => s.method === 'PUT')).toEqual({
      method: 'PUT',
      url: '/api/agents/agt_1/rules',
      body: {
        // B61.87 — the limits in the rules' currency (dollars, as Lens names none here), in cents, and no µLXC limit.
        currency: 'USD', max_per_payment_minor: 10000, hourly_limit_minor: 500, daily_limit_minor: 5000, weekly_limit_minor: 15000,
        monthly_limit_minor: 20000, approval_above_minor: 2500, requests_per_minute: 0, model_daily_limits_ulxc: {},
        allowed_models: [], allowed_providers: [], allowed_listings: [], allowed_payees: ['agt_2', 'mrc_compute'],
        blocked_payees: ['mrc_casino'], payee_daily_limits_ulxc: { agt_2: 5 * M }, payee_monthly_limits_ulxc: { agt_2: 60 * M },
        active_from: '08:00', active_until: '20:00', timezone: 'Europe/London', pause_on_unusual_spend: true,
        payee_allowances: { pye_acme: { amount_ulxc: 400 * M, per: 'month' } },
      },
    })
    // The save asked Lens first what it does; it tightens, so it was saved at once, and the page goes back to the agent.
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual(['POST /api/agents/agt_1/rules-challenge', 'PUT /api/agents/agt_1/rules'])
    await waitFor(() => expect(window.location.pathname).toBe('/agents/agt_1'))
    // B61.82 — the address moves before React Router's move lands: the confirmation is asked for once the rules page is
    // gone from the screen, and it is still there a moment later.
    await waitFor(() => expect(screen.queryByTestId('rules-page')).toBeNull())
    await new Promise((r) => setTimeout(r, 50))
    expect(await screen.findByRole('status')).toHaveTextContent('Research’s rules are saved as version 2')
  })

  // B41.9 — quiet hours (Lens B41.109): every payment the agent starts in them waits for approval. Set, they are saved as
  // quiet_from and quiet_until; turned off, as "" and ""; a save that leaves them as they were does not name them.
  it('saves quiet hours, clears them when turned off, and leaves them out of a save that does not change them', async () => {
    const sent = mockBff()
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)

    await screen.findByRole('switch', { name: 'Quiet hours' })
    turnOn('Quiet hours')
    field('Research’s quiet hours from', '22:00')
    field('Research’s quiet hours until', '07:00')
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))
    await waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true))
    expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ quiet_from: '22:00', quiet_until: '07:00' })
    cleanup()
    queryClient.clear()

    const held = mockBff({ quiet_from: '22:00', quiet_until: '07:00' })
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)
    expect(await screen.findByLabelText('Research’s quiet hours from')).toHaveValue('22:00')
    expect(screen.getByRole('switch', { name: 'Quiet hours' })).toBeChecked()
    turnOn('At most a day')
    field('At most a day for Research, in dollars', '5')
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))
    await waitFor(() => expect(held.some((s) => s.method === 'PUT')).toBe(true))
    expect(held.find((s) => s.method === 'PUT')?.body).not.toHaveProperty('quiet_from')
    cleanup()
    queryClient.clear()

    const off = mockBff({ quiet_from: '22:00', quiet_until: '07:00' })
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)
    await screen.findByRole('switch', { name: 'Quiet hours' })
    turnOn('Quiet hours')
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))
    await waitFor(() => expect(off.some((s) => s.method === 'PUT')).toBe(true))
    expect(off.find((s) => s.method === 'PUT')?.body).toMatchObject({ quiet_from: '', quiet_until: '' })
  })

  // B57.246 — once on, the row says what its rules do, as the merchants row says its categories.
  it('says what its country and currency rules do on their row', async () => {
    mockBff({ payee_countries: { '*': 'ask', GB: 'allow' }, payee_currencies: {} })
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)
    await screen.findByLabelText('Payees in any other country, for Research')
    expect(screen.getByText('Allows payees in United Kingdom. Asks you about payees in any other country')).toBeInTheDocument()
    expect(screen.queryByText('Block, or ask you about, payees by their country or the currency they’re paid in')).toBeNull()
  })

  // B41.10 — country and currency rules (Lens B41.110): payees outside GB and the EU asked about are saved as
  // payee_countries {GB: allow, EU: allow, *: ask}; turned off, as {} and {}; a save that leaves them alone names neither.
  it('saves country and currency rules, clears them when turned off, and leaves them out of a save that does not change them', async () => {
    const sent = mockBff()
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)

    await screen.findByRole('switch', { name: 'Countries and currencies' })
    turnOn('Countries and currencies')
    const add = (place: string) => field('Add a country or currency for Research', place)
    add('country:GB')
    add('country:EU')
    add('country:*')
    add('currency:USD')
    field('Payees in United Kingdom, for Research', 'allow')
    field('Payees in the EU, for Research', 'allow')
    expect(screen.getByLabelText('Payees in any other country, for Research')).toHaveValue('ask')
    field('Payees paid in dollars, for Research', 'block')
    fireEvent.click(screen.getByRole('button', { name: 'Stop the rule for payees paid in dollars' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))
    await waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true))
    const saved = sent.find((s) => s.method === 'PUT')?.body as Record<string, unknown>
    expect(saved.payee_countries).toEqual({ GB: 'allow', EU: 'allow', '*': 'ask' })
    expect(saved.payee_currencies).toEqual({})
    cleanup()
    queryClient.clear()

    const held = mockBff({ payee_countries: { GB: 'allow', EU: 'allow', '*': 'ask' }, payee_currencies: {} })
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)
    expect(await screen.findByLabelText('Payees in any other country, for Research')).toHaveValue('ask')
    expect(screen.getByRole('switch', { name: 'Countries and currencies' })).toBeChecked()
    turnOn('At most a day')
    field('At most a day for Research, in dollars', '5')
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))
    await waitFor(() => expect(held.some((s) => s.method === 'PUT')).toBe(true))
    expect(held.find((s) => s.method === 'PUT')?.body).not.toHaveProperty('payee_countries')
    cleanup()
    queryClient.clear()

    const off = mockBff({ payee_countries: { '*': 'ask' }, payee_currencies: { USD: 'block' } })
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)
    await screen.findByRole('switch', { name: 'Countries and currencies' })
    turnOn('Countries and currencies')
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))
    await waitFor(() => expect(off.some((s) => s.method === 'PUT')).toBe(true))
    const cleared = off.find((s) => s.method === 'PUT')?.body as Record<string, unknown>
    expect(cleared.payee_countries).toEqual({})
    expect(cleared.payee_currencies).toEqual({})
  })

  it('says Nothing changed and sends nothing when no rule changed, and a rule turned off is saved as none', async () => {
    const sent = mockBff()
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Save rules' }))
    expect((await screen.findByRole('status')).textContent).toBe('Nothing changed. Research’s rules are as they were, so no new version was kept.')
    // Turned on and off again with a value typed: still nothing to save.
    turnOn('At most a day')
    field('At most a day for Research, in dollars', '0.5')
    turnOn('At most a day')
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))
    expect((await screen.findByRole('status')).textContent).toContain('Nothing changed.')
    expect(sent).toEqual([])
  })

  it('sends back unchanged the model, provider and requests-a-minute rules Lens holds, which it does not draw (B61.14)', async () => {
    const held = { requests_per_minute: 30, model_daily_limits_ulxc: { 'claude-sonnet-5': 20 * M }, allowed_models: ['claude-haiku-4-5'], allowed_providers: ['anthropic'] }
    const sent = mockBff(held)
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)

    expect(await screen.findByRole('heading', { level: 1, name: 'Research’s rules' })).toBeInTheDocument()
    turnOn('At most a day')
    field('At most a day for Research, in dollars', '4.5')
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))
    await waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true))
    // B61.87 — $4.50 is 450 cents, and no µLXC limit is sent. Always allow did not change, so it is not sent (toEqual reads
    // undefined as absent).
    const noULXC = { max_per_request_ulxc: undefined, hourly_limit_ulxc: undefined, daily_limit_ulxc: undefined, weekly_limit_ulxc: undefined, monthly_limit_ulxc: undefined, approval_above_ulxc: undefined }
    const inCents = { currency: 'USD', max_per_payment_minor: 0, hourly_limit_minor: 0, daily_limit_minor: 450, weekly_limit_minor: 0, monthly_limit_minor: 0, approval_above_minor: 0 }
    expect(sent.find((s) => s.method === 'PUT')?.body).toEqual({ ...RULES, ...held, ...noULXC, ...inCents, payee_allowances: undefined })
  })

  // B61.64 — Merchants and categories (Lens B61.43): a row with its choices, saved as allowed_merchant_categories, whose
  // summary names the chosen categories in words.
  it('saves an agent with only Software, and its Rules page reads Merchants and categories · Software after a reload', async () => {
    const sent = mockBff({ allowed_merchant_categories: [], blocked_merchant_categories: [] })
    window.history.pushState({}, '', '/agents/agt_1/rules')
    const { unmount } = render(<App />)

    expect(await screen.findByRole('heading', { level: 1, name: 'Research’s rules' })).toBeInTheDocument()
    const row = () => screen.getByRole('switch', { name: 'Merchants and categories' }).parentElement!
    expect(row()).toHaveTextContent('Merchants and categoriesAny merchant')
    turnOn('Merchants and categories')
    // B57.198 — Pocket's ticked choices (pocket.css .pick): each category is a checkbox a screen reader hears ticked.
    const software = within(screen.getByRole('group', { name: 'Merchants and categories Research may pay in' })).getByRole('checkbox', { name: 'Software' })
    expect(software).not.toBeChecked()
    fireEvent.click(software)
    expect(software).toBeChecked()
    expect(row()).toHaveTextContent('Merchants and categoriesSoftware')
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))
    await waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true))
    expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ allowed_merchant_categories: ['software'], blocked_merchant_categories: [] })
    await waitFor(() => expect(window.location.pathname).toBe('/agents/agt_1'))

    unmount()
    queryClient.clear()
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Research’s rules' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Merchants and categories' })).toBeChecked()
    expect(row()).toHaveTextContent('Merchants and categoriesSoftware')
  })

  it('has no control that does nothing', { timeout: 120_000 }, async () => {
    const report = await pressEverything('/agents/agt_research/rules')
    expect(report.dead).toEqual([])
    expect(report.pressed).toBeGreaterThan(20)
  })
})
