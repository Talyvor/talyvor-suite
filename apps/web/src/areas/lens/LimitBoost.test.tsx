import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { agentSummaryOf } from '../../test/agentSummary'

// B28.32 — a limit boost on Agent Wallets. The mock BFF keeps boosts the way Lens B28.308 does: one per limit, raised
// from the rules' value until a time, listed while in force and ended early by a DELETE on that limit.
// B55.14 — a boost always loosens the rules (Lens B55.13): once the workspace has a passkey it is signed over its
// challenge, and Lens refuses it unsigned, as here.

function mockBff(passkey = false, held: Record<string, unknown> = {}) {
  const sent: Array<{ method: string; url: string; body?: unknown }> = []
  const agents = [
    { id: 'agt_1', name: 'Researcher', balance_ulxc: 10_000_000, spent_ulxc: 0, keys: [], created_at: '2026-08-01T09:00:00Z', owner_user_id: 'ws_1', verified: true },
  ]
  const rules = { max_per_request_ulxc: 0, daily_limit_ulxc: 10_000_000, monthly_limit_ulxc: 0, approval_above_ulxc: 0, allowed_models: [], allowed_providers: [], active_from: '', active_until: '', timezone: 'UTC', pause_on_unusual_spend: false, ...held }
  let boosts: Array<Record<string, unknown>> = []
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    if (method !== 'GET') sent.push({ method, url, body })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    // B61.143 — the agent's page reads its summary; the boost is opened from its Settings row, as before.
    if (url === '/api/agents/agt_1/summary') return json(agentSummaryOf(agents[0]))
    if (url === '/api/agents') return json({ workspace_balance_ulxc: 20_000_000, allocated_ulxc: 10_000_000, unallocated_ulxc: 10_000_000, spent_ulxc: 0, agents })
    if (url === '/api/agents/agt_1/rules-challenge') {
      return json({ looser: true, changes: ['Daily limit: was 10 LXC, now 50 LXC until 2030-01-01T18:00:00Z'], challenge: 'Y2gx', allow_credentials: passkey ? ['Y3JlZDE'] : [] })
    }
    if (url === '/api/agents/agt_1/rules/boosts' && method === 'POST') {
      if (passkey && (body as { assertion?: unknown }).assertion === undefined) {
        return json({ error: "loosening an agent's rules is signed with your passkey or your phone: sign this change's challenge" }, 403)
      }
      const { rule, value, until } = body as { rule: string; value: number; until: string }
      const b = { rule, raised_from: 10_000_000, value, until, created_by: 'jwt:user:ws_1', created_at: '2026-10-06T09:00:00Z' }
      boosts = [b]
      return json(b, 201)
    }
    if (url === '/api/agents/agt_1/rules/boosts') return json({ boosts })
    if (url === '/api/agents/agt_1/rules/boosts/daily_limit_ulxc' && method === 'DELETE') {
      boosts = []
      return new Response(null, { status: 204 })
    }
    if (url === '/api/agents/agt_1/rules/history') return json({ versions: [] })
    if (url === '/api/agents/agt_1/rules') return json(rules)
    if (url === '/api/agents/agt_1/statement') return json({ agent_id: 'agt_1', lines: [] })
    if (url === '/api/agents/schedules') return json({ schedules: [] })
    if (url === '/api/agents/agt_1/topup') return json({ error: 'the agent has no automatic top-up' }, 404)
    if (url === '/api/agents/forecast') return json({ at: '', month_start: '', month_end: '', spent_ulxc: 0, forecast_ulxc: 0, agents: [] })
    if (url === '/api/agents/alerts') return json({ alerts: [], rule: 'the rule' })
    if (url === '/api/agents/approvals') return json({ approvals: [] })
    if (url === '/api/agents/passkeys') return json({ passkeys: passkey ? [{ credential_id: 'Y3JlZDE', name: 'iPhone', created_at: '2026-10-06T04:00:00Z' }] : [] })
    if (url === '/api/money/devices') return json({ devices: [] })
    if (url === '/api/marketplace/listings') return json({ listings: [] })
    if (url === '/api/lxc/topup-options') return json({ allowed_usd_cents: [1000], billing_enabled: true, usd_per_lxc: 0.1 })
    return new Response('null', { status: 404 })
  })
  return sent
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
})

describe('a limit boost', () => {
  it('raises a limit until a time, shows what it reverts to, and can be ended early', async () => {
    const sent = mockBff()
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)

    fireEvent.click(within(await screen.findByTestId('agent-setting-Limit boost')).getByRole('button')) // B57.22: a row of its Settings
    const limit = (await screen.findByLabelText('Limit to raise for Researcher')) as HTMLSelectElement
    expect(limit.value).toBe('daily_limit_ulxc')
    // B61.14 — typed in dollars at the peg: $5 is 50 LXC.
    fireEvent.change(screen.getByLabelText('Raise Researcher’s limit to'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Raise Researcher’s limit until'), { target: { value: '2030-01-01T18:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Raise until then' }))

    const row = await screen.findByTestId('boost-daily_limit_ulxc')
    // B61.14 — the figures in dollars alone, at the fixture's peg of $0.10 a LXC: 50 LXC is $5.00, 10 LXC is $1.00.
    expect(row.textContent).toMatch(/^Daily limit raised to \$5\.00 until .+, then \$1\.00 again by itself\.In force/)
    expect((await screen.findByRole('status')).textContent).toMatch(/^Researcher’s daily limit is \$5\.00 until .+, then \$1\.00 again by itself\.$/)

    fireEvent.click(screen.getByRole('button', { name: 'End the boost on Researcher’s daily limit now' }))
    await waitFor(() => expect(screen.queryByTestId('boost-daily_limit_ulxc')).toBeNull())

    const boost = { rule: 'daily_limit_ulxc', value: 50_000_000, until: new Date('2030-01-01T18:00').toISOString() }
    expect(sent).toEqual([
      { method: 'POST', url: '/api/agents/agt_1/rules-challenge', body: { boost } },
      { method: 'POST', url: '/api/agents/agt_1/rules/boosts', body: boost },
      { method: 'DELETE', url: '/api/agents/agt_1/rules/boosts/daily_limit_ulxc', body: {} },
    ])
  })

  it('says what a raise loosens and raises only with the passkey, over the challenge for exactly that boost', async () => {
    const sent = mockBff(true)
    const ASSERTION = { rawId: new Uint8Array([1]).buffer, response: { clientDataJSON: new Uint8Array([2]).buffer, authenticatorData: new Uint8Array([3]).buffer, signature: new Uint8Array([4]).buffer } }
    const get = vi.fn().mockResolvedValue(ASSERTION)
    Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)

    fireEvent.click(within(await screen.findByTestId('agent-setting-Limit boost')).getByRole('button'))
    fireEvent.change(await screen.findByLabelText('Raise Researcher’s limit to'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Raise Researcher’s limit until'), { target: { value: '2030-01-01T18:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Raise until then' }))
    const card = await screen.findByTestId('rules-loosen')
    expect(card.textContent).toBe('This loosens Researcher’s rules:Daily limit: was $1.00, now $5.00 until 2030-01-01T18:00:00ZIt needs your passkey. Tightening is saved at once.')
    expect(get).not.toHaveBeenCalled()
    expect(sent.some((s) => s.url === '/api/agents/agt_1/rules/boosts')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Raise with your passkey' }))
    await screen.findByTestId('boost-daily_limit_ulxc')
    expect(get).toHaveBeenCalledTimes(1)
    const boost = { rule: 'daily_limit_ulxc', value: 50_000_000, until: new Date('2030-01-01T18:00').toISOString() }
    expect(sent).toEqual([
      { method: 'POST', url: '/api/agents/agt_1/rules-challenge', body: { boost } },
      { method: 'POST', url: '/api/agents/agt_1/rules-challenge', body: { boost } },
      { method: 'POST', url: '/api/agents/agt_1/rules/boosts', body: { ...boost, assertion: { credential_id: 'AQ', client_data_json: 'Ag', authenticator_data: 'Aw', signature: 'BA' } } },
    ])
  })

  // B61.14 — requests a minute is the parked gateway's: a rule Lens holds for it is not offered for a boost.
  it('does not offer requests a minute for a boost, even when the rules hold one', async () => {
    mockBff(false, { requests_per_minute: 60 })
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)

    fireEvent.click(within(await screen.findByTestId('agent-setting-Limit boost')).getByRole('button'))
    const limit = (await screen.findByLabelText('Limit to raise for Researcher')) as HTMLSelectElement
    const offered = Array.from(limit.options).map((o) => o.value)
    expect(offered).toContain('daily_limit_ulxc')
    expect(offered).not.toContain('requests_per_minute')
  })
})
