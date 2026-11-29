import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WalletsScreen } from './Wallets'
import { AppMoney } from './money'

// B61.138 — before any money form, every missing step at once, each with its link; a refusal that still comes back
// names its step with a link; the words follow the account (no "workspace" on a personal account, no USDC on Fiat only).
// That the terms link opens that capability's terms is in CapabilityTerms.test.tsx.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const CURRENCY_TERMS = { capability: 'currency_accounts', name: 'Accounts in pounds, euros, dollars and USDC', class: 'RED', version: 2, published_at: '2026-10-01T09:00:00Z' }
const ACCEPTED = { capability: 'currency_accounts', version: 2, person: 'maya@example.com', accepted_at: '2026-11-01T09:00:00Z' }
const EUR = { id: 'macc_eur', agent_id: '', currency: 'EUR', purpose: 'company', status: 'open', name: 'EUR account', balance_minor: 0, test_minor: 0, live_minor: 0 }

let level: string
let accepted: boolean
let topUp: Response

beforeEach(() => {
  level = 'L1'
  accepted = false
  topUp = json({ id: 'ent_1' }, 201)
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = String(input).split('?')[0]
    if (path === '/api/workspace/account') return json({ account_type: 'personal', money_kind: 'fiat' })
    if (path === '/api/verification') return json({ level, meaning: '', live_level: 'L0', live_meaning: '', checks: [] })
    if (path === '/api/terms') return json({ terms: [accepted ? { ...CURRENCY_TERMS, accepted: ACCEPTED } : CURRENCY_TERMS] })
    if (path === '/api/agents') return json({ workspace_balance_ulxc: 0, allocated_ulxc: 0, unallocated_ulxc: 0, spent_ulxc: 0, agents: [] })
    if (path === '/api/money/accounts') return json({ accounts: [EUR] })
    if (path === '/api/money/accounts/macc_eur/top-up') return topUp
    return json({ error: 'not here' }, 404)
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function show(at: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>
        <AppMoney>
          <Routes>
            <Route path="/money/wallets" element={<WalletsScreen />} />
          </Routes>
        </AppMoney>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Money steps — before the form', () => {
  it('a personal Fiat account with neither identity nor terms sees both steps, with links, when Add money opens', async () => {
    show('/money/wallets?do=top-up')
    const steps = await screen.findByTestId('money-steps')
    const identity = within(steps).getByRole('link', { name: 'Confirm who you are' })
    expect(identity.getAttribute('href')).toBe('/signup/confirm')
    const terms = within(steps).getByRole('link', { name: 'Accept the terms for Accounts in pounds, euros and dollars' })
    expect(terms.getAttribute('href')).toBe('/settings/terms?capability=currency_accounts')
    expect(steps.textContent).not.toMatch(/workspace|USDC/)
    // Nothing to type until the steps are done.
    expect(screen.queryByLabelText('Amount')).toBeNull()
  })

  // B57.233 — in Pocket: each step is one of Pocket's list rows, the whole row its link, with its icon and a chevron.
  it('each step is a Pocket row: the whole row is the link, with the step\'s icon and a chevron', async () => {
    show('/money/wallets?do=top-up')
    const steps = await screen.findByTestId('money-steps')
    const identity = within(steps).getByRole('link', { name: 'Confirm who you are' })
    expect(identity.querySelector('[data-icon="user"]')).not.toBeNull()
    expect(identity.querySelector('[data-icon="chev"]')).not.toBeNull()
    const terms = within(steps).getByRole('link', { name: 'Accept the terms for Accounts in pounds, euros and dollars' })
    expect(terms.querySelector('[data-icon="doc"]')).not.toBeNull()
    expect(terms.querySelector('[data-icon="chev"]')).not.toBeNull()
    expect(within(steps).getAllByRole('listitem')).toHaveLength(2)
  })

  it('a ready account sees the form and no steps', async () => {
    level = 'L2'
    accepted = true
    show('/money/wallets?do=top-up')
    await screen.findByLabelText('Amount')
    expect(screen.queryByTestId('money-steps')).toBeNull()
  })

  it('a refusal that still comes back names its step with a link', async () => {
    level = 'L2'
    accepted = true
    topUp = json(
      {
        error:
          'Accounts in pounds, euros, dollars and USDC needs its terms accepted before it is used: this workspace has not accepted version 3 of them. Read them and accept them, then try again',
      },
      403,
    )
    show('/money/wallets?do=top-up')
    fireEvent.change(await screen.findByLabelText('Amount'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Add money' }))
    const said = await screen.findByTestId('refusal-step')
    expect(within(said).getByRole('link', { name: 'Accept the terms for Accounts in pounds, euros and dollars' }).getAttribute('href')).toBe(
      '/settings/terms?capability=currency_accounts',
    )
    expect(said.textContent).not.toMatch(/workspace|USDC/)
  })
})
