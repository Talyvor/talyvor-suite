import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'

// B59.10 — each type and each kind shows only what it has (SPEC 3.3 and 3.4). For each of the six combinations Home,
// Pay, Cards, Settings and Wallets render off the populated fixture, with Lens's account answering the combination,
// and nothing the combination hides is in the page: hidden means not rendered, never greyed out.

const TYPES = ['business', 'personal'] as const
const KINDS = ['fiat', 'stablecoin', 'hybrid'] as const
const CHIP = { business: 'Business', personal: 'Personal', fiat: 'Fiat', stablecoin: 'Stablecoin', hybrid: 'Hybrid' }
const KIND_LABEL = { fiat: 'Fiat only', stablecoin: 'Stablecoin and crypto only', hybrid: 'Hybrid' }
const TIERS = { business: ['Team', 'Business', 'Enterprise'], personal: ['Daily', 'Premium', 'Platinum'] }

// The Researcher's wallet as a partner that gives both an address and an IBAN would serve it, so the kind alone
// decides which of the two is drawn.
const WALLET = {
  account_id: 'macc_research',
  agent_id: 'agt_research',
  asset: 'USDC',
  partner: 'sandbox',
  balance_minor: 2_500_000,
  receive: { asset: 'USDC', network: 'base', address: '0x00000000000000000000000000000000000000a1', holder: 'Researcher', iban: 'GB33BUKB20201555555555' },
  mode: 'LIVE',
}

async function at(address: string, account: { account_type: string; money_kind: string }) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  populatedBff((impl) => vi.spyOn(globalThis, 'fetch').mockImplementation(impl as never), {
    '/api/workspace/account': account,
    '/api/agents/agt_research/wallet': WALLET,
    '/api/agents/agt_research/wallets': { agent_id: 'agt_research', wallet_kind: 'crypto', wallets: [WALLET] }, // B48.18
  })
  window.history.pushState({}, '', address)
  render(<App />)
  const nav = await screen.findByRole('navigation', { name: /sections/i })
  await settleQueries(queryClient, waitFor)
  return { nav, main: document.querySelector('main') as HTMLElement }
}

afterEach(() => {
  // Unmounted first: the wallet's panel (B57.21) is a portal, which React must take out of the body itself.
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  cleanup()
  document.body.replaceChildren()
})

describe.each(TYPES.flatMap((t) => KINDS.map((k) => [t, k] as const)))('a %s account with %s money', (type, kind) => {
  const account = { account_type: type, money_kind: kind }
  const business = type === 'business'

  it('Home: the chip, and the agents in its words', async () => {
    const { nav, main } = await at('/money', account)
    expect(within(nav).getByTestId('sidebar-account-chip').textContent).toBe(`${CHIP[type]} · ${CHIP[kind]}`)
    expect(within(main).queryByText('Your team’s agents') !== null).toBe(business)
    expect(within(main).queryByText('Your agents') !== null).toBe(!business)
  })

  it('Pay: bank transfers only where the kind has them, payout batches and company words only for a Business', async () => {
    const { main } = await at('/money/pay', account)
    const text = main.textContent ?? ''
    expect(within(main).queryByRole('heading', { name: 'People and companies you pay' }) !== null).toBe(kind !== 'stablecoin')
    expect(within(main).queryByRole('button', { name: 'Add a payee' }) !== null).toBe(kind !== 'stablecoin') // B57.31: Add a payee is a dialog
    expect(within(main).queryByTestId('pay-on-chain') !== null).toBe(kind === 'stablecoin')
    // B57.32 — bulk payouts are a page under Pay, offered by Also on Pay only to a Business.
    expect(within(main).queryByRole('link', { name: /^Bulk payouts/ }) !== null).toBe(business && kind !== 'stablecoin')
    if (!business) expect(text).not.toMatch(/company’s|The company/)
  })

  it('Pay › Bulk payouts: the upload only for a Business that has bank transfers', async () => {
    const { main } = await at('/money/pay/bulk-payouts', account)
    expect(within(main).queryByRole('heading', { name: 'Pay many at once from a file' }) !== null).toBe(business && kind !== 'stablecoin')
    expect(within(main).queryByLabelText('Payouts CSV') !== null).toBe(business && kind !== 'stablecoin')
    expect(within(main).queryByTestId('pay-on-chain') !== null).toBe(kind === 'stablecoin')
  })

  // B59.19 — Instant transfer is Hybrid's alone: no Home action, no row on Pay, its page sends any other kind back to
  // Pay, and an agent's rules have no "Can use Instant transfer" switch.
  it('Instant transfer: an entry only for Hybrid', { timeout: 20_000 }, async () => {
    const hybrid = kind === 'hybrid'
    let { main } = await at('/money', account)
    expect(within(main).queryByRole('link', { name: 'Instant transfer' }) !== null).toBe(hybrid)
    cleanup()
    document.body.replaceChildren()
    ;({ main } = await at('/money/pay', account))
    expect(within(main).queryByRole('link', { name: /^Instant transfer/ }) !== null).toBe(hybrid)
    cleanup()
    document.body.replaceChildren()
    ;({ main } = await at('/money/pay/instant-transfer', account))
    expect(within(main).queryByTestId('instant-transfer-form') !== null).toBe(hybrid)
    cleanup()
    document.body.replaceChildren()
    ;({ main } = await at('/agents/agt_research/rules', account))
    // B61.121 — an agent's rules open in the right panel over its page.
    const panel = await screen.findByRole('dialog', { name: 'Rules' })
    await within(panel).findByRole('switch', { name: 'Pauses if its spending looks unusual' })
    expect(within(panel).queryByRole('switch', { name: 'Can use Instant transfer' }) !== null).toBe(hybrid)
  })

  it('Cards: no owner card tier of the other type', async () => {
    const { main } = await at('/money/card', account)
    const other = TIERS[business ? 'personal' : 'business']
    for (const tier of other) expect(within(main).queryByText(new RegExp(`\\b${tier}\\b`))).toBeNull()
  })

  it('Settings: the kind and the type, and the team and Members only for a Business', async () => {
    // B57.8 — Members left the sidebar: Settings links it.
    const { main } = await at('/settings', account)
    const pages = within(main).getByRole('navigation', { name: 'Settings pages' })
    expect(within(pages).queryByRole('link', { name: /^Members/ }) !== null).toBe(business)
    expect(within(main).getByTestId('settings-money-kind').textContent).toContain(KIND_LABEL[kind])
    expect(within(main).getByTestId('settings-account-type').textContent).toContain(CHIP[type])
    expect(within(main).queryByTestId('settings-team') !== null).toBe(business)
  })

  it('Wallets: the address only for on-chain money, the IBAN and Send only for bank money', async () => {
    const { main } = await at('/agents/agt_research', account)
    // B57.21 — the wallet is a panel of the agent's Money card.
    fireEvent.click(await within(main).findByTestId('money-row-wallet'))
    const panel = await screen.findByRole('dialog')
    await within(panel).findByTestId('agent-money-wallet')
    // A partner gives one of the two, the address first; a Hybrid account draws the address.
    expect(within(panel).queryByTestId('wallet-address') !== null).toBe(kind !== 'fiat')
    expect(within(panel).queryByTestId('wallet-iban') !== null).toBe(kind === 'fiat')
    expect(within(panel).queryByRole('region', { name: 'Send money' }) !== null).toBe(kind !== 'stablecoin')
  })
})
