import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { listenForSounds } from '../../soundsAsked'

// B61.84 — Add money and Take back on an agent's page (Pocket Live's fund and take panels): the owner gives the agent money
// from the company's account in its account's currency, or takes it back, now (BFF B61.84, Lens B61.66). The dialog names
// the company's account and what it holds, has one review line, sends one move under one key, and the snack says what
// moved while both balances are read again. Lens's refusal is its own sentence; a currency the agent has no account in
// is said, with the currencies it has.

const M = 1_000_000
const RESEARCH = { id: 'agt_1', name: 'Research', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-09-14T09:00:00Z', owner_user_id: 'usr_nick' }
const acct = (id: string, currency: string, purpose: 'company' | 'agent', minor: number, agent_id = '') => ({
  id, agent_id, currency, purpose, status: 'open', name: `${currency} account`, balance_minor: minor, test_minor: minor, live_minor: 0,
})

let company: number
let agent: number
let refusal: { status: number; error: string } | null
let posts: { path: string; body: Record<string, unknown>; key: string | null }[]
let reads: Record<string, number>
let accountType: string
let accounts: ReturnType<typeof acct>[] | null

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
const text = (el: Element | null) => (el?.textContent ?? '').replace(/ /g, ' ')

beforeEach(() => {
  company = 10_000
  agent = 0
  refusal = null
  posts = []
  reads = {}
  accountType = 'business'
  accounts = null
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input).split('?')[0]
    const method = init?.method ?? 'GET'
    if (method === 'GET') reads[path] = (reads[path] ?? 0) + 1
    if (method === 'POST') posts.push({ path, body: JSON.parse(String(init?.body)), key: new Headers(init?.headers).get('Idempotency-Key') })
    if (path === '/auth/me') return json({ mode: 'oidc', authenticated: true, user: { sub: 'usr_nick', email: 'nick@example.com' } })
    if (path === '/api/workspace/account') return json({ account_type: accountType, money_kind: 'fiat' })
    if (path === '/api/agents') return json({ workspace_balance_ulxc: 0, allocated_ulxc: 0, unallocated_ulxc: 0, spent_ulxc: 0, agents: [RESEARCH] })
    if (path === '/api/agents/agt_1/summary')
      return json({
        as_of: '2026-11-16T09:30:00Z', agent: RESEARCH, made_at: '2026-09-14T09:00:00Z', owner_user_id: 'usr_nick', safe_to_spend: [],
        month: { start: '2026-11-01T00:00:00Z', end: '2026-12-01T00:00:00Z', spent_ulxc: 0, forecast_ulxc: 0, runs_out_at: null, runs_out_on: null, monthly_limit_ulxc: 20 * M },
        approvals: [], statement: [], statement_time_zone: 'UTC', rules: { version: 1, saved_at: '2026-11-01T09:00:00Z' }, card: { status: 'none' },
        currency_accounts: [acct('macc_research', 'USD', 'agent', agent, 'agt_1')],
      })
    if (path === '/api/wallets/capabilities')
      return json({ capabilities: [{ capability: 'currency_accounts', name: 'Currency accounts', class: 'GREEN', real_money: false, label: 'sandbox' }] })
    if (path === '/api/money/accounts' && method === 'POST' && accounts) {
      accounts = [...accounts, acct('macc_own_eur', 'EUR', 'company', 0)]
      return json(accounts[accounts.length - 1], 201)
    }
    if (path === '/api/money/accounts')
      return json({ accounts: accounts ?? [acct('macc_usd', 'USD', 'company', company), acct('macc_eur', 'EUR', 'company', 5_000), acct('macc_research', 'USD', 'agent', agent, 'agt_1')] })
    if (path === '/api/money/accounts/macc_research/funding') {
      if (refusal) return json({ error: refusal.error }, refusal.status)
      const body = JSON.parse(String(init?.body)) as { direction: string; amount_minor: number }
      const sign = body.direction === 'to_agent' ? 1 : -1
      company -= sign * body.amount_minor
      agent += sign * body.amount_minor
      return json({ direction: body.direction, currency: 'USD', amount_minor: body.amount_minor, company_account_id: 'macc_usd', agent_account_id: 'macc_research',
        agent_id: 'agt_1', company_balance_minor: company, agent_balance_minor: agent }, 201)
    }
    return json({ error: 'not here' }, 404)
  })
})

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/money')
})

async function openAgentPage() {
  window.history.pushState({}, '', '/agents/agt_1')
  render(<App />)
  return screen.findByTestId('agent-page-balance')
}

describe('Add money and Take back on an agent’s page (B61.84)', () => {
  it('adds $10.00 from the company account once under one key, says so, and reads both balances again', async () => {
    const page = await openAgentPage()
    fireEvent.click(within(page).getByRole('button', { name: 'Add money to Research' }))
    const dialog = await screen.findByRole('dialog', { name: /^Add money to Research/ })
    await waitFor(() => expect(text(within(dialog).getByTestId('agent-funding-line'))).toBe('From the company account. It holds $100.00.'))
    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '10' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    expect(text(within(dialog).getByTestId('agent-funding-review'))).toBe('$10.00From the company account to Research’s US dollar account, now.')
    const accountsRead = reads['/api/money/accounts']
    const summaryRead = reads['/api/agents/agt_1/summary']
    const sounds = listenForSounds()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move $10.00' }))
    await waitFor(() => expect(text(document.body)).toContain('$10.00 moved to Research'))
    expect(sounds()).toEqual(['moved'])
    expect(posts).toHaveLength(1)
    expect(posts[0].path).toBe('/api/money/accounts/macc_research/funding')
    expect(posts[0].body).toEqual({ direction: 'to_agent', amount_minor: 1000 })
    expect(posts[0].key).toMatch(/.{8,}/)
    await waitFor(() => expect(reads['/api/money/accounts']).toBeGreaterThan(accountsRead))
    await waitFor(() => expect(reads['/api/agents/agt_1/summary']).toBeGreaterThan(summaryRead))
    await waitFor(() => expect(text(screen.getByTestId('agent-page-account-USD'))).toContain('$10.00'))
  })

  it('shows Lens’s refusal in its own words and moves nothing', async () => {
    refusal = { status: 403, error: 'only the workspace’s owner or an admin may move money between the company and an agent' }
    const page = await openAgentPage()
    fireEvent.click(within(page).getByRole('button', { name: 'Take back from Research' }))
    const dialog = await screen.findByRole('dialog', { name: /^Take back from Research/ })
    await waitFor(() => expect(text(within(dialog).getByTestId('agent-funding-line'))).toBe('Into the company account. Research holds $0.00.'))
    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '4' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    const sounds = listenForSounds()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take back $4.00' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Only the workspace’s owner or an admin may move money between the company and an agent.')
    expect(sounds()).toEqual(['refused'])
    expect(posts.map((p) => p.body)).toEqual([{ direction: 'to_company', amount_minor: 400 }])
    expect(company).toBe(10_000)
  })

  it('is drawn as the fund panel: Sandbox beside the heading, 50, 100 and 200 with 100 chosen, and a pick is what moves (B57.179)', async () => {
    const page = await openAgentPage()
    expect(within(page).getByTestId('agent-funding-agt_1').className).toContain('grid-cols-2')
    fireEvent.click(within(page).getByRole('button', { name: 'Add money to Research' }))
    const dialog = await screen.findByRole('dialog', { name: /^Add money to Research/ })
    expect(await within(dialog).findByText('Sandbox')).toBeTruthy()
    const presets = await within(dialog).findByRole('radiogroup', { name: 'Amount to move' })
    expect(within(presets).getAllByRole('radio').map((r) => [text(r), r.getAttribute('aria-checked')])).toEqual([
      ['$50.00', 'false'],
      ['$100.00', 'true'],
      ['$200.00', 'false'],
    ])
    fireEvent.click(within(presets).getByRole('radio', { name: '$50.00' }))
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('50')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move $50.00' }))
    await waitFor(() => expect(text(document.body)).toContain('$50.00 moved to Research'))
    expect(posts.map((p) => p.body)).toEqual([{ direction: 'to_agent', amount_minor: 5000 }])
  })

  it('says when the agent has no account in the currency chosen, and offers the ones it has', async () => {
    const page = await openAgentPage()
    fireEvent.click(within(page).getByRole('button', { name: 'Add money to Research' }))
    const dialog = await screen.findByRole('dialog', { name: /^Add money to Research/ })
    fireEvent.change(await within(dialog).findByLabelText('Currency'), { target: { value: 'EUR' } })
    expect(text(within(dialog).getByTestId('agent-funding-other-currencies'))).toContain('Research has no Euro account. It has:')
    expect(within(dialog).getByRole('button', { name: 'Continue' })).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'US dollar account' }))
    expect(within(dialog).queryByTestId('agent-funding-other-currencies')).toBeNull()
    expect(within(dialog).getByLabelText('Currency')).toHaveValue('USD')
  })
})

// B61.139 — with an amount typed and no account of the owner's own in the currency, Continue gives that reason, not
// "Add an amount first.", in the account's words: "You have no Euro account yet." for a person, the company's for a business.
describe('the reason Continue is off (B61.139)', () => {
  for (const [type, line] of [['personal', 'You have no Euro account yet.'], ['business', 'The company has no Euro account yet.']] as const)
    it(`a ${type} account with no Euro account of its own, 10 typed, says "${line}"`, async () => {
      accountType = type
      accounts = [acct('macc_research', 'EUR', 'agent', 0, 'agt_1')]
      const page = await openAgentPage()
      fireEvent.click(within(page).getByRole('button', { name: 'Add money to Research' }))
      const dialog = await screen.findByRole('dialog', { name: /^Add money to Research/ })
      await waitFor(() => expect(text(within(dialog).getByTestId('agent-funding-no-company-account'))).toBe(line))
      fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '10' } })
      const go = within(dialog).getByRole('button', { name: 'Continue' })
      expect(go).toBeDisabled()
      expect(go).toHaveAccessibleDescription(line)
    })

  it('opens the owner’s own Euro account in the panel, in one step, and then the amount is what is left', async () => {
    accountType = 'personal'
    accounts = [acct('macc_research', 'EUR', 'agent', 0, 'agt_1')]
    const page = await openAgentPage()
    fireEvent.click(within(page).getByRole('button', { name: 'Add money to Research' }))
    const dialog = await screen.findByRole('dialog', { name: /^Add money to Research/ })
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Open your Euro account' }))
    await waitFor(() => expect(text(within(dialog).getByTestId('agent-funding-line'))).toBe('From your account. It holds €0.00.'))
    expect(posts).toEqual([{ path: '/api/money/accounts', body: { currency: 'EUR', agent_id: '' }, key: null }])
    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '' } })
    expect(within(dialog).getByRole('button', { name: 'Continue' })).toHaveAccessibleDescription('Add an amount first.')
  })

  // B57.234 — in Pocket: the step is one of Pocket's list rows, as the money steps are, under the line that says why:
  // the whole row is its button, the account's tile and a chevron at the end.
  it('the step to open the owner’s own account is a Pocket row: the whole row the button, with its tile and a chevron', async () => {
    accountType = 'business'
    accounts = [acct('macc_research', 'EUR', 'agent', 0, 'agt_1')]
    const page = await openAgentPage()
    fireEvent.click(within(page).getByRole('button', { name: 'Take back from Research' }))
    const dialog = await screen.findByRole('dialog', { name: /^Take back from Research/ })
    const step = await within(dialog).findByTestId('agent-funding-open-own')
    const row = within(step).getByRole('button', { name: 'Open the company’s Euro account' })
    expect(row.querySelector('[data-icon="plus"]')).not.toBeNull()
    expect(row.querySelector('[data-icon="chev"]')).not.toBeNull()
    expect(within(step).getByText('The company has no Euro account yet.')).toBeInTheDocument()
  })
})

// B61.129 — Add money to an agent is a small job: the move is sent on the press, and once Lens has answered the button
// turns green and draws a tick, then the panel closes.
describe('the tick follows Lens’s answer (B61.129)', () => {
  it('sends the move on the press, ticks after the answer, then closes the panel', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }))
    const fetched = globalThis.fetch as unknown as { getMockImplementation: () => typeof fetch }
    const lens = fetched.getMockImplementation()
    let answer!: () => void
    const held = new Promise<void>((r) => (answer = r))
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith('/funding')) {
        const reply = lens(input, init)
        await held
        return reply
      }
      return lens(input, init)
    })
    try {
      const page = await openAgentPage()
      fireEvent.click(within(page).getByRole('button', { name: 'Add money to Research' }))
      const dialog = await screen.findByRole('dialog', { name: /^Add money to Research/ })
      fireEvent.change(await within(dialog).findByLabelText('Amount'), { target: { value: '10' } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move $10.00' }))
      // The move is out on the press, while nothing has ticked.
      await waitFor(() => expect(posts.map((p) => p.path)).toEqual(['/api/money/accounts/macc_research/funding']))
      expect(dialog.querySelector('[data-done-tick]')).toBeNull()
      answer()
      await waitFor(() => expect(dialog.querySelector('[data-done-tick]')).not.toBeNull())
      expect(screen.getByRole('dialog', { name: /^Add money to Research/ })).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Add money to Research/ })).toBeNull())
      expect(posts).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
