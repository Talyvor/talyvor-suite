import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { agentSummaryOf } from '../../test/agentSummary'
import { b64u } from './passkeys'

// B19.21 — scheduled payments and automatic top-ups on the Agent Bank, walked the way the DONE line
// reads: schedule a weekly payment from one agent to another, see its runs, and stop it (B61.14: the top-up is no
// longer drawn). The mock BFF keeps schedules the way Lens B19.8 does: a new schedule is active, its runs are Lens's
// record of each tick, stopping it makes it inactive, and an agent with no top-up is 404.
// B28.480 — once the workspace holds a key, Lens creates a schedule, applies an edit that lets it pay more and resumes
// one only with an assertion over the challenge for that same body (Lens B28.477), and answers 403 without one, as the
// mocked Lens here does. The authenticator is stubbed (jsdom has none).

const bytes = (s: string) => new TextEncoder().encode(s)

/** Which keys the workspace holds: none, a passkey this browser signs with, or only the phone's key. */
type Keys = 'none' | 'passkey' | 'phone'

function mockBff(initial: Array<Record<string, unknown>> = [], keys: Keys = 'none') {
  const sent: Array<{ method: string; url: string; body: unknown }> = []
  const schedules: Array<Record<string, unknown>> = [...initial]
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : null
    if (method !== 'GET') sent.push({ method, url, body })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (url === '/api/lxc/topup-options') return json({ allowed_usd_cents: [1000], billing_enabled: true, usd_per_lxc: 0.1 })
    if (url === '/api/agents')
      return json({
        workspace_balance_ulxc: 20_000_000, allocated_ulxc: 0, unallocated_ulxc: 20_000_000, spent_ulxc: 0,
        agents: [
          { id: 'agt_1', name: 'Researcher', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-09-28T09:00:00Z' },
          { id: 'agt_2', name: 'Writer', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-09-28T09:00:00Z' },
        ],
      })
    // B61.143 — the agent's page reads its summary; its schedules are opened from its Settings row, as before.
    if (url === '/api/agents/agt_1/summary')
      return json(agentSummaryOf({ id: 'agt_1', name: 'Researcher', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-09-28T09:00:00Z' }))
    if (url === '/api/agents/schedules') return json({ schedules })
    const challenge = /^\/api\/agents\/(?:agt_1\/schedule|schedules\/sch_1\/(?:edit|resume))-challenge$/.exec(url)
    if (challenge) return json({ challenge: b64u(bytes(`ch:${url}:${JSON.stringify(body)}`)), allow_credentials: keys === 'passkey' ? [b64u(bytes('cred1'))] : [], user_verification: 'required' })
    const loosens = url === '/api/agents/schedules/sch_1/edit' ? (body?.amount_ulxc ?? 0) > Number(schedules[0].amount_ulxc) : /\/(agt_1\/schedules|resume)$/.test(url)
    if (method === 'POST' && keys !== 'none' && loosens && !body?.assertion)
      return json({ error: 'creating a scheduled payment, letting one pay more or resuming one is signed with your passkey or your phone: sign this change’s challenge' }, 403)
    if (url === '/api/agents/agt_1/schedules') {
      const sc = { id: 'sch_1', from_agent_id: 'agt_1', ...body, next_run_at: '2026-10-05T09:00:00Z', active: true, created_at: '2026-09-28T09:00:00Z' }
      schedules.push(sc)
      return json(sc, 201)
    }
    if (url === '/api/agents/schedules/sch_1/runs')
      return json({ schedule_id: 'sch_1', runs: [{ tick_at: '2026-09-28T09:00:00Z', outcome: 'paid', entry_id: 'e1', created_at: '2026-09-28T09:00:01Z' }] })
    if (url === '/api/agents/schedules/sch_1/stop') { schedules[0].active = false; return json({ schedule_id: 'sch_1', active: false }) }
    // B28.77 — Lens B28.347: an edit keeps what it is not sent; pause and resume flip paused.
    if (url === '/api/agents/schedules/sch_1/edit') { Object.assign(schedules[0], body); return json(schedules[0]) }
    if (url === '/api/agents/schedules/sch_1/pause') { schedules[0].paused = true; return json(schedules[0]) }
    if (url === '/api/agents/schedules/sch_1/resume') { schedules[0].paused = false; return json(schedules[0]) }
    if (url === '/api/agents/agt_1/topup') return json({ error: 'the agent has no automatic top-up' }, 404)
    if (url === '/api/agents/forecast') return json({ at: '', month_start: '', month_end: '', spent_ulxc: 0, forecast_ulxc: 0, agents: [] })
    if (url === '/api/agents/alerts') return json({ alerts: [], rule: 'the rule' })
    if (url === '/api/agents/approvals') return json({ approvals: [] })
    if (url === '/api/agents/passkeys') return json({ passkeys: keys === 'passkey' ? [{ credential_id: b64u(bytes('cred1')), name: 'This Mac', created_at: '2026-11-01T09:00:00Z' }] : [] })
    if (url === '/api/money/devices') return json({ devices: keys === 'phone' ? [{ id: 'dev_1', name: 'iPhone', created_at: '2026-11-01T09:00:00Z' }] : [] })
    if (url === '/api/agents/agt_1/statement') return json({ agent_id: 'agt_1', lines: [] })
    if (url === '/api/marketplace/listings') return json({ listings: [] })
    if (url === '/api/agents/agt_1/rules')
      return json({ max_per_request_ulxc: 0, daily_limit_ulxc: 0, monthly_limit_ulxc: 0, approval_above_ulxc: 0, allowed_models: [], allowed_providers: [], allowed_listings: [], active_from: '', active_until: '', timezone: 'UTC', pause_on_unusual_spend: false })
    return new Response('null', { status: 404 })
  })
  const get = vi.fn(async (opts: CredentialRequestOptions) => {
    const c = new TextDecoder().decode(opts.publicKey!.challenge as Uint8Array)
    return {
      rawId: bytes('cred1').buffer,
      response: { clientDataJSON: bytes(`cd-${c}`).buffer, authenticatorData: bytes('authdata').buffer, signature: bytes(`sig-over-${c}`).buffer },
    }
  })
  Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
  return sent
}

/** The assertion the stubbed passkey makes over the challenge the mocked Lens issued for url and body. */
const signedOver = (url: string, body: unknown) => {
  const c = `ch:${url}:${JSON.stringify(body)}`
  return { credential_id: b64u(bytes('cred1')), client_data_json: b64u(bytes(`cd-${c}`)), authenticator_data: b64u(bytes('authdata')), signature: b64u(bytes(`sig-over-${c}`)) }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
})

describe('scheduled payments and automatic top-ups on the Agent Bank', () => {
  // B61.14 — an automatic top-up moves LXC, which is parked: the agent's Settings no longer draw it.
  it('schedules a weekly payment, edits, pauses and resumes it, shows its runs and stops it; there is no automatic top-up to set', async () => {
    const sent = mockBff()
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)

    // B57.22 — each is a row of the agent's Settings, opened over its page.
    fireEvent.click(within(await screen.findByTestId('agent-setting-Scheduled payments')).getByRole('button'))
    expect(await screen.findByText('Researcher pays nothing on a schedule.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Who Researcher pays on a schedule'), { target: { value: 'agent:agt_2' } })
    fireEvent.change(screen.getByLabelText('Scheduled amount in dollars for Researcher'), { target: { value: '0.1' } })
    fireEvent.change(screen.getByLabelText('Memo for Researcher’s scheduled payment'), { target: { value: 'drafts' } })
    fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    const row = await screen.findByText(/Pays Writer/)
    expect(row.textContent).toBe('Pays Writer $0.10 every week') // 1 LXC at $0.10, in dollars alone (B61.14)

    // B28.77 — edited in place: another amount, how often and memo; then paused, then resumed.
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const form = await screen.findByTestId('schedule-edit-sch_1')
    expect((within(form).getByLabelText('Amount in dollars') as HTMLInputElement).value).toBe('0.1')
    fireEvent.change(within(form).getByLabelText('Amount in dollars'), { target: { value: '0.25' } })
    fireEvent.change(within(form).getByLabelText('How often'), { target: { value: 'month' } })
    fireEvent.change(within(form).getByLabelText('Memo'), { target: { value: 'edits' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByText(/Pays Writer/).textContent).toBe('Pays Writer $0.25 every month'))
    expect(screen.queryByTestId('schedule-edit-sch_1')).toBeNull()
    const scheduled = screen.getByTestId('schedule-sch_1')
    fireEvent.click(within(scheduled).getByRole('button', { name: 'Pause' }))
    expect(await screen.findByText(/Paused: nothing is paid until you resume it/)).toBeTruthy()
    fireEvent.click(await within(scheduled).findByRole('button', { name: 'Resume' }))
    expect(await within(scheduled).findByRole('button', { name: 'Pause' })).toBeTruthy()
    expect(screen.queryByText(/Paused: nothing is paid/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Runs' }))
    expect(await screen.findByText('Paid')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(await screen.findByText('Researcher pays nothing on a schedule.')).toBeTruthy()
    expect(screen.queryByTestId('agent-setting-Automatic top-up')).toBeNull()
    expect(screen.queryByTestId('agent-topup')).toBeNull()

    // B28.480 — creating, a bigger amount and resuming each ask for their challenge first; with no key none is signed.
    const created = { to_agent_id: 'agt_2', to_listing_id: '', amount_ulxc: 1_000_000, memo: 'drafts', every: 'week' }
    const edited = { to_agent_id: 'agt_2', amount_ulxc: 2_500_000, every: 'month', memo: 'edits' }
    expect(sent).toEqual([
      { method: 'POST', url: '/api/agents/agt_1/schedule-challenge', body: created },
      { method: 'POST', url: '/api/agents/agt_1/schedules', body: created },
      { method: 'POST', url: '/api/agents/schedules/sch_1/edit-challenge', body: edited },
      { method: 'POST', url: '/api/agents/schedules/sch_1/edit', body: edited },
      { method: 'POST', url: '/api/agents/schedules/sch_1/pause', body: {} },
      { method: 'POST', url: '/api/agents/schedules/sch_1/resume-challenge', body: {} },
      { method: 'POST', url: '/api/agents/schedules/sch_1/resume', body: {} },
      { method: 'POST', url: '/api/agents/schedules/sch_1/stop', body: {} },
    ])
  })

  // B28.479 — Lens B28.347 refuses an edit of amount 0 (unlike create, it is not read as the listing's price now), so
  // the form never sends one: Save waits while the field is empty, and an edit of only the memo sends the amount it had.
  it('keeps Save waiting while a listing schedule’s amount is empty, and an edit of only the memo sends the amount it had', async () => {
    const sent = mockBff([
      { id: 'sch_1', from_agent_id: 'agt_1', to_agent_id: '', to_listing_id: 'lst_1', amount_ulxc: 3_000_000, memo: 'reviews', every: 'week', next_run_at: '2026-10-05T09:00:00Z', active: true, created_at: '2026-09-28T09:00:00Z' },
    ])
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)
    fireEvent.click(within(await screen.findByTestId('agent-setting-Scheduled payments')).getByRole('button'))

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    let form = await screen.findByTestId('schedule-edit-sch_1')
    const amount = within(form).getByLabelText('Amount in dollars') as HTMLInputElement
    expect(amount.value).toBe('0.3')
    fireEvent.change(amount, { target: { value: '' } })
    const save = within(form).getByRole('button', { name: 'Save' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    expect(within(form).getByText('Type the most a use may cost')).toBeTruthy()
    fireEvent.submit(form)
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    form = await screen.findByTestId('schedule-edit-sch_1')
    fireEvent.change(within(form).getByLabelText('Memo'), { target: { value: 'weekly reviews' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByTestId('schedule-edit-sch_1')).toBeNull())

    expect(sent).toEqual([
      { method: 'POST', url: '/api/agents/schedules/sch_1/edit', body: { amount_ulxc: 3_000_000, every: 'week', memo: 'weekly reviews' } },
    ])
  })
  // B28.480 — Lens B28.477 refuses each of these unsigned once the workspace holds a key (the mocked Lens answers 403).
  it('with a passkey, creating a schedule, an edit that pays more and resuming one each go through signed over their own challenge', async () => {
    const sent = mockBff([], 'passkey')
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)
    fireEvent.click(within(await screen.findByTestId('agent-setting-Scheduled payments')).getByRole('button'))
    await screen.findByText('Researcher pays nothing on a schedule.')
    fireEvent.change(screen.getByLabelText('Who Researcher pays on a schedule'), { target: { value: 'agent:agt_2' } })
    fireEvent.change(screen.getByLabelText('Scheduled amount in dollars for Researcher'), { target: { value: '0.1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    await screen.findByText(/Pays Writer/)

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const form = await screen.findByTestId('schedule-edit-sch_1')
    fireEvent.change(within(form).getByLabelText('Amount in dollars'), { target: { value: '0.25' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByText(/Pays Writer/).textContent).toBe('Pays Writer $0.25 every week'))

    const scheduled = screen.getByTestId('schedule-sch_1')
    fireEvent.click(within(scheduled).getByRole('button', { name: 'Pause' }))
    fireEvent.click(await within(scheduled).findByRole('button', { name: 'Resume' }))
    expect(await within(scheduled).findByRole('button', { name: 'Pause' })).toBeTruthy()

    const created = { to_agent_id: 'agt_2', to_listing_id: '', amount_ulxc: 1_000_000, memo: '', every: 'week' }
    const edited = { to_agent_id: 'agt_2', amount_ulxc: 2_500_000, every: 'week', memo: '' }
    expect(sent).toEqual([
      { method: 'POST', url: '/api/agents/agt_1/schedule-challenge', body: created },
      { method: 'POST', url: '/api/agents/agt_1/schedules', body: { ...created, assertion: signedOver('/api/agents/agt_1/schedule-challenge', created) } },
      { method: 'POST', url: '/api/agents/schedules/sch_1/edit-challenge', body: edited },
      { method: 'POST', url: '/api/agents/schedules/sch_1/edit', body: { ...edited, assertion: signedOver('/api/agents/schedules/sch_1/edit-challenge', edited) } },
      { method: 'POST', url: '/api/agents/schedules/sch_1/pause', body: {} },
      { method: 'POST', url: '/api/agents/schedules/sch_1/resume-challenge', body: {} },
      { method: 'POST', url: '/api/agents/schedules/sch_1/resume', body: { assertion: signedOver('/api/agents/schedules/sch_1/resume-challenge', {}) } },
    ])
  })

  it('with a passkey, an edit that pays less is saved at once, unsigned', async () => {
    const sent = mockBff([{ id: 'sch_1', from_agent_id: 'agt_1', to_agent_id: 'agt_2', to_listing_id: '', amount_ulxc: 2_500_000, memo: '', every: 'week', next_run_at: '2026-10-05T09:00:00Z', active: true, created_at: '2026-09-28T09:00:00Z' }], 'passkey')
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)
    fireEvent.click(within(await screen.findByTestId('agent-setting-Scheduled payments')).getByRole('button'))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const form = await screen.findByTestId('schedule-edit-sch_1')
    fireEvent.change(within(form).getByLabelText('Amount in dollars'), { target: { value: '0.1' } })
    fireEvent.change(within(form).getByLabelText('How often'), { target: { value: 'month' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByTestId('schedule-edit-sch_1')).toBeNull())
    expect(sent).toEqual([{ method: 'POST', url: '/api/agents/schedules/sch_1/edit', body: { to_agent_id: 'agt_2', amount_ulxc: 1_000_000, every: 'month', memo: '' } }])
  })

  it('when only the phone holds a key, scheduling and resuming say where to sign and send nothing', async () => {
    const sent = mockBff([{ id: 'sch_1', from_agent_id: 'agt_1', to_agent_id: 'agt_2', to_listing_id: '', amount_ulxc: 1_000_000, memo: '', every: 'week', next_run_at: '2026-10-05T09:00:00Z', active: true, paused: true, created_at: '2026-09-28T09:00:00Z' }], 'phone')
    window.history.pushState({}, '', '/agents/agt_1')
    render(<App />)
    fireEvent.click(within(await screen.findByTestId('agent-setting-Scheduled payments')).getByRole('button'))
    const said = await screen.findAllByTestId('on-the-phone')
    expect(said.map((p) => p.textContent)).toEqual([
      'Resume this schedule with a passkey on this browser: add this browser first.Add this browser',
      'Set up this scheduled payment with a passkey on this browser: add this browser first.Add this browser',
    ])
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Schedule' })).toBeNull()
    expect(sent).toEqual([])
  })
})
