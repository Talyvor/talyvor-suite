import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'

// B30.116 — the DONE line: on the Verification screen an owner reaches L1 then L2 on the Test provider, and each
// capability says what it needs. B61.20 — drawn with sign-up's step 4, in words: no level codes, no provider names, the
// reference behind "Reference for support" (B60.5). The mock BFF answers the way Lens B30.4 does: each check
// needs the level below it (409 with Lens's sentence otherwise), and a Test provider's pass leaves the live level at L0.

const MEANINGS = ['signed in', 'email and phone confirmed', 'identity checked', 'company checked']

/** `start` is the record's checks before the page opens, newest first (B65.2). `business` makes the account a Business
 *  whose company details answer only once `business` resolves (B17.501). B61.140: `answers` are other reads by their
 *  address (the terms list answers none left to accept unless it is given). */
function mockBff(start: Array<Record<string, unknown>> = [], business?: Promise<void>, answers: Record<string, unknown> = {}) {
  const sent: Array<{ url: string; body: unknown }> = []
  const checks: Array<Record<string, unknown>> = [...start]
  const reached = () => checks.filter((c) => c.status === 'completed').length
  const record = () => ({
    workspace_id: 'ws_1',
    level: `L${reached()}`,
    meaning: MEANINGS[reached()],
    live_level: 'L0',
    live_meaning: MEANINGS[0],
    checks: checks.length === 0 ? null : [...checks],
  })
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (url === '/api/workspace/account') return json({ account_type: business ? 'business' : 'personal', money_kind: 'hybrid' })
    if (url === '/api/workspace/business' && business) {
      await business
      return json({ company_name: '', registration_number: '', country: '', people: [] })
    }
    if (url === '/api/verification') return json(record())
    if (url in answers) return json(answers[url])
    if (url === '/api/terms') return json({ terms: [] })
    const m = /^\/api\/verification\/(contact|identity|company)$/.exec(url)
    if (m && method === 'POST') {
      const body = JSON.parse(String(init?.body))
      sent.push({ url, body })
      const level = ['contact', 'identity', 'company'].indexOf(m[1]) + 1
      if (reached() < level - 1) {
        return json({ error: `economy: verification levels are reached in order: the ${MEANINGS[level]} check (L${level}) needs L${level - 1} — ${MEANINGS[level - 1]} — first; this workspace is at L${checks.length}` }, 409)
      }
      const check = { level: `L${level}`, subject: ['contact', 'person', 'company'][level - 1], method: 'test', test: true, status: 'completed', evidence_ref: `test_kyc_${level}`, detail: 'Persona: approved', started_at: '2026-10-08T09:00:00Z', checked_at: '2026-10-08T09:00:00Z' }
      checks.unshift(check)
      return json({ check, verification: record() }, 201)
    }
    if (url === '/api/wallets/capabilities')
      return json({
        capabilities: [
          { capability: 'spend_on_talyvor', name: 'Spending on Talyvor', class: 'GREEN', real_money: true, level_needed: 'L0' },
          { capability: 'payments_out', name: 'Paying people and companies outside Talyvor', class: 'RED', real_money: false, level_needed: 'L2' },
          { capability: 'b2b_credit', name: 'Credit lines and loans to companies', class: 'AMBER', real_money: false, level_needed: 'L3' },
        ],
      })
    return json({ error: 'not found' }, 404)
  })
  return sent
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
})

describe('the Verification screen', () => {
  it('takes a Personal owner through email and phone, then who they are, in words, with each capability’s need', async () => {
    const sent = mockBff()
    window.history.pushState({}, '', '/settings/verification')
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Confirm who you are' })).toBeTruthy()
    expect(within(await screen.findByTestId('identity-contact')).getByText('Not checked yet')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/test money/i)
    expect(document.querySelector('input[type="file"]')).toBeNull()

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '+44 7700 900123' } })
    fireEvent.change(screen.getByLabelText('Legal name'), { target: { value: 'Ada Owner' } })
    fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: '1990-04-01' } })
    fireEvent.change(screen.getByLabelText('Address line 1'), { target: { value: '1 High Street' } })
    fireEvent.change(screen.getByLabelText('Town or city'), { target: { value: 'London' } })
    fireEvent.change(screen.getByLabelText('Postcode'), { target: { value: 'N1 9GU' } })
    fireEvent.change(screen.getByLabelText('Country you live in'), { target: { value: 'GB' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm who I am' }))

    expect(await screen.findByText('You’re confirmed. Your account is open.')).toBeTruthy()
    const rows = await screen.findAllByTestId('verification-check')
    expect(rows.map((r) => r.firstElementChild?.textContent)).toEqual(['Who you arePassed in Sandbox', 'Email and phonePassed in Sandbox'])
    // the reference is there for support, folded away; no provider or state name reaches the page
    expect(within(rows[0]).getByText('Reference for support').closest('details')?.textContent).toContain('test_kyc_2')
    const shown = Array.from(document.querySelectorAll('main *'))
      .filter((n) => !n.closest('details'))
      .map((n) => (n.childElementCount === 0 ? n.textContent : ''))
      .join(' ')
    expect(shown).not.toMatch(/test_kyc_|Persona:|\bL[0-3]\b/)

    expect(screen.getByTestId('capability-level-payments_out').textContent).toBe('Paying people and companies outside Talyvor')
    expect(within(screen.getByTestId('verification-needs-L2')).getByText('Identity checked')).toBeTruthy()
    expect(within(screen.getByTestId('verification-needs-L2')).getByText('Reached in Sandbox')).toBeTruthy()
    expect(within(screen.getByTestId('verification-needs-L3')).getByText('Not reached yet')).toBeTruthy()

    expect(sent).toEqual([
      { url: '/api/verification/contact', body: { email: 'owner@example.com', phone: '+447700900123' } },
      {
        url: '/api/verification/identity',
        body: {
          name: 'Ada Owner',
          country: 'GB',
          date_of_birth: '1990-04-01',
          address: { lines: ['1 High Street'], town: 'London', postcode: 'N1 9GU', country: 'GB' },
        },
      },
    ])
  })

  // B17.501 — the nightly found "Confirm who I am" on a Business's screen with no company form: the company details are
  // read after the account, and answered later than the checks on a real network. The button waits for them.
  it('shows a Business owner "Confirm who I am" only with the Company details form beside it', async () => {
    let answer = () => {}
    mockBff([], new Promise<void>((resolve) => (answer = resolve)))
    window.history.pushState({}, '', '/settings/verification')
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Confirm who you are' })).toBeTruthy()
    await screen.findByText('Reading…', { exact: false })
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('button', { name: 'Confirm who I am' })).toBeNull()

    answer()
    const confirm = await screen.findByRole('button', { name: 'Confirm who I am' })
    expect(confirm).toBeTruthy()
    expect(screen.getByRole('form', { name: 'Company details' })).toBeTruthy()
  })

  // B57.173 — drawn as Pocket's w-verification lays it out: one line under the title, and every check on the record
  // in the column beside the form, under the checks.
  it('says its one line under the title and lists every check on the record beside the form', async () => {
    mockBff()
    window.history.pushState({}, '', '/settings/verification')
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Confirm who you are' })).toBeTruthy()
    expect(await screen.findByTestId('identity-contact')).toBeTruthy()
    // B61.121 — Verification opens in the right panel over Settings.
    const ledes = Array.from(document.querySelectorAll('[role="dialog"] p')).filter((p) => /It takes a minute|never a copy of a document/.test(p.textContent ?? ''))
    expect(ledes.map((p) => p.textContent)).toEqual([
      'Talyvor checks who you are before your account can move money. It takes a minute. Talyvor keeps what each check found, who checked it and when, never a copy of a document.',
    ])

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '+447700900123' } })
    fireEvent.change(screen.getByLabelText('Legal name'), { target: { value: 'Ada Owner' } })
    fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: '1990-04-01' } })
    fireEvent.change(screen.getByLabelText('Address line 1'), { target: { value: '1 High Street' } })
    fireEvent.change(screen.getByLabelText('Town or city'), { target: { value: 'London' } })
    fireEvent.change(screen.getByLabelText('Postcode'), { target: { value: 'N1 9GU' } })
    fireEvent.change(screen.getByLabelText('Country you live in'), { target: { value: 'GB' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm who I am' }))
    await screen.findAllByTestId('verification-check')

    const column = screen.getByTestId('identity-aside')
    expect(within(column).getByRole('heading', { name: 'The checks' })).toBeTruthy()
    expect(within(column).getByText('Every check on your record')).toBeTruthy()
    expect(within(column).getAllByTestId('verification-check')).toHaveLength(2)
  })

  it('a person check waiting for the identity partner opens its page from Verify your ID, with nothing to upload here (B65.2)', async () => {
    const link = 'https://inquiry.withpersona.com/verify?code=one-time&redirect-uri=https%3A%2F%2Fapp.talyvor.com%2Fsettings%2Fverification'
    mockBff([
      { level: 'L2', subject: 'person', method: 'persona', test: true, status: 'pending', evidence_ref: 'inq_1', detail: 'Your ID check is waiting for you. Open the link to finish it.', link, started_at: '2026-11-18T09:01:00Z', checked_at: '2026-11-18T09:01:00Z' },
      { level: 'L1', subject: 'contact', method: 'test', test: true, status: 'completed', evidence_ref: 'test_kyc_1', started_at: '2026-11-18T09:00:00Z', checked_at: '2026-11-18T09:00:00Z' },
    ])
    window.history.pushState({}, '', '/settings/verification')
    render(<App />)
    const step = await screen.findByRole('region', { name: 'Your ID document' })
    expect(await within(step).findByRole('link', { name: 'Verify your ID' })).toHaveAttribute('href', link)
    expect(within(screen.getByTestId('identity-person')).getByText('Not checked yet')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Confirm who I am' })).toBeNull()
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect(document.body.textContent).not.toContain('Persona:')
  })

  // B61.140 — the walk-through saw Verification say "Waiting for the checker" and "Not checked yet" for one check, and
  // "Your account is open" while terms still kept money from moving, and "Email and phone" passed with no email.
  describe('one status for the identity check (B61.140)', () => {
    const contact = { level: 'L1', subject: 'contact', method: 'test', test: true, status: 'completed', evidence_ref: 'test_kyc_1', started_at: '2026-11-18T09:00:00Z', checked_at: '2026-11-18T09:00:00Z' }
    const person = { level: 'L2', subject: 'person', method: 'test', test: true, status: 'completed', evidence_ref: 'test_kyc_2', verified_name: 'Ada Owner', started_at: '2026-11-18T09:01:00Z', checked_at: '2026-11-18T09:01:00Z' }
    const finding = (email: string) => ({ name: '', email, phone: '+447700900123', by_name: false, by_phone: false, by_email: false })

    it('says a check waiting for the person the same way on Home and in every place on Verification', async () => {
      const link = 'https://inquiry.withpersona.com/verify?code=one-time'
      mockBff([{ ...person, status: 'pending', evidence_ref: 'inq_1', verified_name: undefined, link }, contact])
      window.history.pushState({}, '', '/money')
      render(<App />)
      const gate = await screen.findByTestId('identity-gate')
      expect(within(gate).getByText('Not checked yet')).toBeTruthy()
      cleanup()

      window.history.pushState({}, '', '/settings/verification')
      render(<App />)
      expect(within(await screen.findByTestId('identity-person')).getByText('Not checked yet')).toBeTruthy()
      const rows = await screen.findAllByTestId('verification-check')
      expect(within(rows[0]).getByText('Not checked yet')).toBeTruthy()
      expect(screen.queryByText('Waiting for the checker')).toBeNull()
    })

    it('after the check passes with terms still to accept, lists them with their links and never says the account is open', async () => {
      const terms = { terms: [{ capability: 'currency_accounts', name: 'Accounts in pounds, euros, dollars and USDC', class: 'AMBER', version: 1, published_at: '2026-10-01T00:00:00Z' }] }
      mockBff([person, contact], undefined, { '/api/terms': terms })
      window.history.pushState({}, '', '/settings/verification')
      render(<App />)
      expect(await screen.findByText('You’re confirmed.')).toBeTruthy()
      expect(screen.queryByText(/Your account is open/)).toBeNull()
      const step = await screen.findByRole('link', { name: 'Accept the terms for Accounts in pounds, euros, dollars and USDC' })
      expect(step).toHaveAttribute('href', '/settings/terms?capability=currency_accounts')
      cleanup()

      window.history.pushState({}, '', '/money')
      render(<App />)
      const gate = await screen.findByTestId('identity-gate')
      expect(within(gate).getByRole('link', { name: 'Accept the terms for Accounts in pounds, euros, dollars and USDC' })).toBeTruthy()
    })

    it('after the check passes with no email on the record, the email line says so', async () => {
      mockBff([person, contact], undefined, { '/api/people/finding': finding('') })
      window.history.pushState({}, '', '/settings/verification')
      render(<App />)
      expect(await screen.findByText('You’re confirmed. Your account is open.')).toBeTruthy()
      const row = await screen.findByTestId('identity-email')
      expect(within(row).getByText('No email yet')).toBeTruthy()
      expect(within(screen.getByTestId('identity-contact')).getByText('Phone number')).toBeTruthy()
      expect(screen.queryByText('Email and phone')).toBeNull()
    })
  })
})
