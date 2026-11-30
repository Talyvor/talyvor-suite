import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { agentSummaryOf } from '../../test/agentSummary'
import { FIAT_KEY } from './money'

// B28.22 — the DONE line: 12.5 LXC renders with its dollar value, and the model field is a picker, not
// a text box. Also: the same amount in pounds at the ECB's rate, and the saved rules as plain sentences.
// B61.14 — LXC is parked: 12.5 LXC renders as its dollar value alone, and the rules page types every amount in dollars
// at Lens's peg ($0.10 a LXC here, so $0.50 is 5 LXC). The model, provider and requests-a-minute rules are the parked
// gateway's: the rules page does not draw them, and a save sends back what Lens holds for them unchanged.
// B61.55 — nor does the agent's page state them, or draw the agent's credit balance: 12.5 LXC is its month on its card.
// B61.143 — that card is /agents' (the agent's page draws its own header), and the saved rules are stated on the agent's
// page's Rules card, which the rules panel closes back to.

const M = 1_000_000

function mockBff(held: Record<string, unknown> = {}) {
  const saved: Record<string, unknown>[] = []
  let rules: Record<string, unknown> = {
    max_per_request_ulxc: 0, daily_limit_ulxc: 20 * M, monthly_limit_ulxc: 0, approval_above_ulxc: 5 * M,
    allowed_models: null, allowed_providers: null, active_from: '', active_until: '', timezone: '', ...held,
  }
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    // B55.14: Lens judges a change to an agent's rules first; these do not loosen them.
    if (url.endsWith('/rules-challenge')) return json({ looser: false, changes: [], allow_credentials: [] })
    const agents = [
      { id: 'agt_1', name: 'Researcher', balance_ulxc: 12.5 * M, spent_ulxc: 0, keys: [], created_at: '2026-10-01T09:00:00Z' },
      { id: 'agt_2', name: 'Writer', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-10-01T09:05:00Z' },
    ]
    if (url === '/api/agents')
      return json({ workspace_balance_ulxc: 100 * M, allocated_ulxc: 12.5 * M, unallocated_ulxc: 87.5 * M, spent_ulxc: 0, agents })
    if (url === '/api/agents/agt_1/summary') return json(agentSummaryOf(agents[0]))
    if (url === '/api/lxc/topup-options') return json({ allowed_usd_cents: [1000], billing_enabled: true, usd_per_lxc: 0.1 })
    if (url === '/api/fx') return json({ rate_date: '2026-10-02', usd_per_eur: 1.1672, gbp_per_eur: 0.8354 })
    if (url === '/api/models')
      return json([
        { id: 'claude-haiku-4-5', provider: 'anthropic', display_name: 'Claude Haiku 4.5', input_per_1m: 1, output_per_1m: 5 },
        { id: 'gpt-4o', provider: 'openai', display_name: 'GPT-4o', input_per_1m: 2.5, output_per_1m: 10 },
      ])
    if (url === '/api/agents/agt_1/rules') {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        saved.push(body)
        // B61.143 — Lens answers the dollar limits it saved with their µLXC worth too ($0.01 is 0.1 LXC at the peg), and
        // the agent's page states them from those.
        const worth: Record<string, number> = {}
        for (const [minor, ulxc] of [['max_per_payment_minor', 'max_per_request_ulxc'], ['daily_limit_minor', 'daily_limit_ulxc'], ['monthly_limit_minor', 'monthly_limit_ulxc'], ['approval_above_minor', 'approval_above_ulxc']])
          if (typeof body[minor] === 'number') worth[ulxc] = (body[minor] as number) * 0.1 * M
        rules = { ...body, ...worth }
      }
      return json(rules)
    }
    if (url === '/api/agents/approvals') return json({ approvals: [] })
    if (url === '/api/agents/forecast')
      return json({
        at: '2026-10-02T12:00:00Z', month_start: '2026-10-01', month_end: '2026-10-31', spent_ulxc: 12.5 * M, forecast_ulxc: 0,
        agents: [{ agent_id: 'agt_1', name: 'Researcher', spent_ulxc: 12.5 * M, forecast_ulxc: 0 }],
      })
    return new Response('null', { status: 404 })
  })
  return { saved }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  window.localStorage.removeItem(FIAT_KEY)
  window.history.pushState({}, '', '/money')
})

const balanceRow = () => screen.getByTestId('agent-card-month-agt_1')

describe('amounts in your own currency and plain-English rules', () => {
  it('shows 12.5 LXC as its dollar value alone, and in pounds once pounds are chosen', async () => {
    mockBff()
    // B61.143 — the agent's card, with its month, is on the agents' list: B68.7, Chats with the Agents filter.
    window.history.pushState({}, '', '/chats?filter=agents')
    render(<App />)

    await waitFor(() => expect(balanceRow().textContent).toBe('$1.25'))
    expect(balanceRow().querySelector('[data-money]')?.className).toContain('font-figure')

    // B57.42 — Show amounts in moved to Settings: chosen there, followed here.
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }))
    fireEvent.click(within(await screen.findByRole('tablist', { name: 'Show amounts in' })).getByRole('tab', { name: 'Pounds' }))
    // B68.7 — back by the rail's Chats, which lists the agents under what waits.
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('link', { name: /^Chats/ }))
    // The agent's month on its card, in pounds.
    // 1.25 USD ÷ 1.1672 USD per EUR × 0.8354 GBP per EUR = £0.8947.
    await waitFor(() => expect(balanceRow().textContent).toBe('£0.89'))
    expect(window.localStorage.getItem(FIAT_KEY)).toBe('GBP')
  })

  // B57.23 — the rules are edited on their own page; B61.143: the agent's page's Rules card states them in dollars.
  it('states the rules as sentences in dollars, and picks the hours and the time zone instead of typing them', async () => {
    const { saved } = mockBff()
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)

    const before = await screen.findByTestId('agent-page-rules')
    await waitFor(() => expect(before.textContent).toContain('At most $2.00 a day'))
    expect(before.textContent).toContain('Asks you above $0.50')
    expect(before.textContent).not.toMatch(/model|provider/)

    await rulesPage()
    // Held in µLXC, typed in dollars: 20 LXC a day is $2, and above 5 LXC is $0.50.
    expect(screen.getByLabelText('At most a day for Researcher, in dollars')).toHaveValue('2')
    expect(screen.getByLabelText('Asks you above for Researcher, in dollars')).toHaveValue('0.5')
    expect((screen.getByLabelText('Researcher works from') as HTMLInputElement).type).toBe('time')
    more('Time zone')
    expect(screen.getByLabelText('Time zone for Researcher').tagName).toBe('SELECT')
    fireEvent.change(screen.getByLabelText('At most a day for Researcher, in dollars'), { target: { value: '$3.50' } })
    const words = await save(saved, 1)
    expect(saved[0]).toMatchObject({ currency: 'USD', daily_limit_minor: 350, approval_above_minor: 50 })
    await waitFor(() => expect(words.textContent).toContain('At most $3.50 a day'))
  })

  it('does not draw the parked gateway’s model, provider and requests-a-minute rules, and a save keeps them as Lens holds them', async () => {
    const held = {
      allowed_models: ['claude-haiku-4-5'],
      allowed_providers: ['anthropic'],
      model_daily_limits_ulxc: { 'gpt-4o': 0.5 * M, 'claude-haiku-4-5': 2 * M },
      requests_per_minute: 60,
    }
    const { saved } = mockBff(held)
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)

    await screen.findByLabelText('At most a day for Researcher, in dollars')
    expect(screen.queryByRole('switch', { name: 'Only these models' })).toBeNull()
    expect(screen.queryByRole('switch', { name: 'At most requests a minute' })).toBeNull()
    const moreRules = within(screen.getByTestId('more-rules'))
    expect(moreRules.getByRole('link', { name: /^Never these payees/ })).toBeTruthy()
    expect(moreRules.queryByRole('link', { name: /^Only these providers/ })).toBeNull()
    expect(moreRules.queryByRole('link', { name: /^At most a day on one model/ })).toBeNull()

    fireEvent.change(screen.getByLabelText('At most a day for Researcher, in dollars'), { target: { value: '1' } })
    const words = await save(saved, 1)
    expect(saved[0]).toMatchObject({ currency: 'USD', daily_limit_minor: 100, ...held })
    await waitFor(() => expect(words.textContent).toContain('At most $1.00 a day'))
    expect(words.textContent).not.toMatch(/model|provider|a minute/)
  })

  // B28.24 — the hourly and weekly caps are typed like the others, saved, and read back as one sentence.
  it('saves an hourly and a weekly cap and states them with the daily one', async () => {
    const { saved } = mockBff()
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)

    await screen.findByRole('heading', { level: 1, name: 'Researcher’s rules' })
    more('At most an hour')
    fireEvent.change(screen.getByLabelText('At most an hour for Researcher, in dollars'), { target: { value: '0.10' } })
    more('At most a week')
    fireEvent.change(screen.getByLabelText('At most a week for Researcher, in dollars'), { target: { value: '5' } })
    const words = await save(saved, 1)
    expect(saved[0]).toMatchObject({ currency: 'USD', hourly_limit_minor: 10, daily_limit_minor: 200, weekly_limit_minor: 500 })
    await waitFor(() => expect(words.textContent).toContain('At most $2.00 a day'))
    // B61.143 — the page's Rules card states the daily one; the rules page lists the hourly and weekly ones with theirs.
    await rulesPage()
    const set = within(screen.getByTestId('more-rules'))
    expect(set.getByRole('link', { name: /^At most an hour/ }).textContent).toContain('$0.10')
    expect(set.getByRole('link', { name: /^At most a week/ }).textContent).toContain('$5.00')
  })

  // B28.27 — the owner names who the agent may pay and who it may not: a payee is one or the other, saved
  // as Lens's two lists and stated.
  it('blocks one payee and allows another, saves both lists, and states them', async () => {
    const { saved } = mockBff()
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)

    await screen.findByRole('heading', { level: 1, name: 'Researcher’s rules' })
    more('Never these payees')
    fireEvent.change(screen.getByLabelText('Add to payees Researcher may never pay'), { target: { value: 'agt_2' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Only these payees' }))
    fireEvent.change(screen.getByLabelText('A payee’s id to add to payees Researcher may pay'), { target: { value: ' ws_acme ' } })
    fireEvent.click(within(screen.getByRole('group', { name: 'Payees Researcher may pay' })).getByRole('button', { name: 'Add' }))
    const words = await save(saved, 1)
    expect(saved[0]).toMatchObject({ allowed_payees: ['ws_acme'], blocked_payees: ['agt_2'] })
    await waitFor(() => expect(words.textContent).toContain('Never pays Writer'))
    expect(words.textContent).toContain('Pays only')

    // Allowing a blocked payee unblocks it: Lens refuses a payee on both lists.
    await rulesPage()
    fireEvent.change(screen.getByLabelText('Add to payees Researcher may pay'), { target: { value: 'agt_2' } })
    await save(saved, 2)
    expect(saved[1]).toMatchObject({ allowed_payees: ['ws_acme', 'agt_2'], blocked_payees: [] })
  })

  // B28.28 — the owner caps what the agent may pay one payee in a day: the workspace's own agent from the list, any
  // other payee by its id; saved as Lens's map in µLXC, a payee taken off left out, and stated.
  it('caps what the agent may pay one payee a day, saves the caps, and states them', async () => {
    const { saved } = mockBff()
    window.history.pushState({}, '', '/agents/agt_1/rules')
    render(<App />)

    await screen.findByRole('heading', { level: 1, name: 'Researcher’s rules' })
    more('At most a day to one payee')
    fireEvent.change(screen.getByLabelText('Add to a day to one payee from Researcher'), { target: { value: 'agt_2' } })
    fireEvent.change(screen.getByLabelText('A day to one payee from Researcher: Writer, in dollars'), { target: { value: '0.05' } })
    fireEvent.change(screen.getByLabelText('A payee’s id to add to a day to one payee from Researcher'), { target: { value: 'merchant_9' } })
    fireEvent.click(within(screen.getByRole('group', { name: 'A day to one payee from Researcher' })).getByRole('button', { name: 'Add' }))
    fireEvent.change(screen.getByLabelText('A day to one payee from Researcher: merchant_9, in dollars'), { target: { value: '0.2' } })
    const words = await save(saved, 1)
    expect(saved[0].payee_daily_limits_ulxc).toEqual({ agt_2: 0.5 * M, merchant_9: 2 * M })
    await waitFor(() => expect(words.textContent).toContain('At most $2.00 a day'))

    // B61.143 — the page's Rules card does not state a cap on one payee; the rules page reads both back.
    await rulesPage()
    more('At most a day to one payee')
    expect(screen.getByLabelText('A day to one payee from Researcher: Writer, in dollars')).toHaveValue('0.05')
    expect(screen.getByLabelText('A day to one payee from Researcher: merchant_9, in dollars')).toHaveValue('0.2')
    fireEvent.click(screen.getByRole('button', { name: 'Take Writer off' }))
    await save(saved, 2)
    expect(saved[1].payee_daily_limits_ulxc).toEqual({ merchant_9: 2 * M })
  })
})

/** B57.23 — from the agent's page to its rules page (B61.143: the page's Edit rules). */
async function rulesPage() {
  fireEvent.click(await screen.findByRole('link', { name: 'Edit rules' }))
  await screen.findByRole('heading', { level: 1, name: 'Researcher’s rules' })
}

const more = (rule: string) => fireEvent.click(within(screen.getByTestId('more-rules')).getByRole('link', { name: new RegExp(`^${rule}`) }))

/** Save rules, and the agent's page's Rules card, which states them once the page goes back to it (B61.143). */
async function save(saved: unknown[], n: number) {
  fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))
  await waitFor(() => expect(saved).toHaveLength(n))
  // B61.121 — the rules are a panel over the agent's page, which a save closes.
  await waitFor(() => expect(screen.queryByTestId('rules-page')).toBeNull())
  return screen.findByTestId('agent-page-rules')
}

// B35.6 — one failed read of Lens's peg no longer leaves every amount without its dollar figure.
describe('the dollar figure survives a failed read of the peg', () => {
  /**
   * The BFF of mockBff, but the first `failures` reads of the peg answer 502. No read answers before
   * `shown()`: the screen is up by then, so no part of it mounts later and reads the peg again — the
   * read after a failed one is the retry's.
   */
  function failPeg(failures: number) {
    mockBff()
    const bff = vi.mocked(globalThis.fetch).getMockImplementation()!
    let reads = 0
    let shown!: () => void
    const up = new Promise<void>((resolve) => (shown = resolve))
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (String(input) !== '/api/lxc/topup-options') return bff(input, init)
      const read = ++reads
      await up
      return read <= failures ? new Response('upstream unreachable', { status: 502 }) : bff(input, init)
    })
    return { reads: () => reads, shown }
  }

  it('shows an ellipsis while the peg is unread, never LXC, and the dollars when the second read answers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const peg = failPeg(1)
      // B61.143 — the agent's card, with its month, is on /agents.
      window.history.pushState({}, '', '/agents')
      render(<App />)

      await waitFor(() => expect(balanceRow().textContent).toBe('…'))
      peg.shown()
      await vi.advanceTimersByTimeAsync(2_000)
      await waitFor(() => expect(balanceRow().textContent).toBe('$1.25'))
      expect(peg.reads()).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows an ellipsis, never a guessed figure and never LXC, when every read of the peg fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const peg = failPeg(Infinity)
      // B61.143 — the agent's card, with its month, is on /agents.
      window.history.pushState({}, '', '/agents')
      render(<App />)

      await waitFor(() => expect(balanceRow().textContent).toBe('…'))
      peg.shown()
      await vi.advanceTimersByTimeAsync(30_000)
      await waitFor(() => expect(peg.reads()).toBe(4))
      expect(balanceRow().textContent).toBe('…')
    } finally {
      vi.useRealTimers()
    }
  })
})
