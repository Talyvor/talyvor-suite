import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { listenForSounds } from '../../soundsAsked'

// B59.45 — Cards on the web, as the phone's Cards tab (B59.34): every agent's card in its art, Frozen, the limits its
// purchases are judged by, Freeze card, its purchases, and its details hidden until the owner's passkey says it is them.

const CARD = { id: 'ic_1', agent_id: 'agt_1', last4: '4242', exp_month: 9, exp_year: 2029, currency: 'gbp', livemode: false, created_at: '2026-09-28T09:00:00Z' }

function mockBff({ passkeys = [] as string[], merchants = {} as { allowed_merchant_categories?: string[]; blocked_merchant_categories?: string[] } } = {}) {
  const sent: Array<{ method: string; url: string }> = []
  const researcher = { id: 'agt_1', name: 'Researcher', description: 'Research', colour: 'cobalt', balance_ulxc: 50_000_000, spent_ulxc: 0, keys: [], created_at: '2026-08-01T09:00:00Z', owner_user_id: 'ws_1', verified: true }
  const writer = { ...researcher, id: 'agt_2', name: 'Writer', description: 'Words', colour: 'violet' }
  let frozen = false
  // B28.47 — the card Lens holds for the agent now: replaced, it is the new one; cancelled, there is none.
  let held: typeof CARD | null = CARD
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (method !== 'GET') sent.push({ method, url })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (url === '/api/agents')
      return json({ workspace_balance_ulxc: 100_000_000, allocated_ulxc: 50_000_000, unallocated_ulxc: 50_000_000, spent_ulxc: 0, agents: [researcher, writer] })
    if (url === '/api/agents/agt_1/card/freeze' && method === 'POST') return (frozen = true), json({ ...CARD, frozen: true })
    if (url === '/api/agents/agt_1/card/unfreeze' && method === 'POST') return (frozen = false), json({ ...CARD, frozen: false })
    if (url === '/api/agents/agt_1/card/replace' && method === 'POST') return (held = { ...CARD, id: 'ic_2', last4: '5555' }), json(held, 201)
    if (url === '/api/agents/agt_1/card/cancel' && method === 'POST') {
      const gone = { ...held, cancelled_at: '2026-11-25T08:00:00Z' }
      held = null
      return json(gone)
    }
    if (url === '/api/agents/agt_1/card' && held === null) return json({ error: 'economy: this agent has no card' }, 404)
    if (url === '/api/agents/agt_1/card')
      return json({
        card: { ...held, frozen },
        authorizations: [
          {
            id: 'a',
            authorization_id: 'iauth_a',
            approved: true,
            reason: "within the agent's rules and balance",
            amount_minor: 100,
            currency: 'gbp',
            merchant_name: 'Compute shop',
            merchant_category: 'computer_software_stores',
            amount_ulxc: 13_971_751,
            created_at: '2026-09-28T10:00:00Z',
          },
        ],
      })
    if (url === '/api/agents/agt_2/card') return json({ error: 'economy: this agent has no card' }, 404)
    if (url === '/api/agents/agt_1/rules' || url === '/api/agents/agt_2/rules')
      return json({ max_per_request_ulxc: 20_000_000, daily_limit_ulxc: 0, monthly_limit_ulxc: 0, approval_above_ulxc: 0, allowed_models: [], allowed_providers: [], allowed_listings: [], active_from: '', active_until: '', timezone: 'UTC', pause_on_unusual_spend: false, ...merchants })
    if (url === '/api/agents/passkeys')
      return json({ passkeys: passkeys.map((id) => ({ credential_id: id, name: 'This device', created_at: '2026-10-01T09:00:00Z' })) })
    if (url === '/api/agents/approvals') return json({ approvals: [] })
    if (url === '/api/workspace/account') return json({ account_type: 'personal', money_kind: 'fiat' })
    return new Response('null', { status: 404 })
  })
  return sent
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  Reflect.deleteProperty(navigator, 'credentials')
  Reflect.deleteProperty(window, 'PublicKeyCredential')
})

describe('Cards on the web', () => {
  it("lists every agent's card in its art, with its limits and purchases, from the nav", async () => {
    mockBff()
    window.history.pushState({}, '', '/money')
    render(<App />)

    fireEvent.click(await screen.findByRole('link', { name: 'Cards' }))
    const researcher = await screen.findByTestId('card-agt_1')
    expect(within(researcher).getByRole('img', { name: "Researcher, Research's agent card" })).toBeTruthy()
    expect(await within(researcher).findByText(/Spends at most/)).toBeTruthy()
    expect(researcher.textContent).toContain('on one request.')
    expect(await within(researcher).findByText('Compute shop')).toBeTruthy()
    expect(within(researcher).getByText('Approved')).toBeTruthy()
    expect(within(researcher).getByRole('button', { name: 'Freeze card' })).toBeTruthy()
    // An agent with no card says so, and links to where one is issued.
    const writer = screen.getByTestId('card-agt_2')
    expect(await within(writer).findByText('No card for Writer yet.')).toBeTruthy()
  })

  // B61.144 — Home's cards and Cards list the same cards: the owner's own card first, in the tier art Home draws it in,
  // then each agent's.
  it("shows the owner's own card first, as Home draws it", async () => {
    mockBff()
    window.history.pushState({}, '', '/cards')
    render(<App />)

    const owner = await screen.findByTestId('owner-card-face')
    expect(within(owner).getByRole('img', { name: 'Owner card, Daily personal card' })).toBeTruthy()
    expect(owner.textContent).toContain('Your everyday account')
    expect(owner.compareDocumentPosition(await screen.findByTestId('card-agt_1')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // B57.155 — drawn as Pocket's card page (REFERENCE 4.1 w-card) and the agent page's rules card (w-agent-research): each
  // card headed by its agent, its sections under their own headings, the details on a row behind the lock, the limits as
  // the rules card's list.
  it("draws each agent's card in Pocket: its name over its sections, the details on a row, the limits as a list", async () => {
    mockBff()
    window.history.pushState({}, '', '/cards')
    render(<App />)

    const researcher = await screen.findByTestId('card-agt_1')
    expect(within(researcher).getByRole('heading', { level: 2, name: 'Researcher' })).toBeTruthy()
    for (const name of ['Card details', 'Limits', 'Purchases']) expect(await within(researcher).findByRole('heading', { level: 3, name })).toBeTruthy()
    const details = within(researcher).getByTestId('card-details-row')
    expect(within(details).getByText('Hidden until you check it is you with your passkey.')).toBeTruthy()
    expect(within(details).getByRole('button', { name: 'Show card details' })).toBeTruthy()
    const limits = await within(researcher).findByRole('list', { name: 'Limits' })
    expect(within(limits).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringMatching(/^Spends at most .+ on one request\.$/)])
  })

  // B28.48 — a card's merchant categories (Lens B61.43): its limits say which it pays in and never pays in, and link to the
  // agent's rules, where they change.
  it("names the merchant categories a card is blocked from, and links to where they change", async () => {
    mockBff({ merchants: { allowed_merchant_categories: ['hosting', 'software'], blocked_merchant_categories: ['gambling'] } })
    window.history.pushState({}, '', '/cards')
    render(<App />)

    const researcher = await screen.findByTestId('card-agt_1')
    const limits = await within(researcher).findByRole('list', { name: 'Limits' })
    expect(within(limits).getAllByRole('listitem').map((li) => li.textContent)).toContain('Merchants and categoriesSoftware, hosting. Never gambling')
    expect(within(researcher).getByRole('link', { name: 'Change merchants and categories' }).getAttribute('href')).toBe('/agents/agt_1/rules')
  })

  // B57.249 — in Pocket the line is drawn as the agent page's rules card draws a rule: its tick, the row's name in bold and
  // what it allows under it, and the link in the card's small link style.
  it("draws the merchant categories line as the rules card's rule, and its link as the rules card's links", async () => {
    mockBff({ merchants: { allowed_merchant_categories: ['hosting', 'software'], blocked_merchant_categories: ['gambling'] } })
    window.history.pushState({}, '', '/cards')
    render(<App />)

    const researcher = await screen.findByTestId('card-agt_1')
    const limits = await within(researcher).findByRole('list', { name: 'Limits' })
    const title = within(limits).getByText('Merchants and categories')
    expect(title.className).toContain('font-semibold')
    const line = within(limits).getByText('Software, hosting. Never gambling')
    expect(line.className).toContain('text-caption')
    expect(title.closest('li')).toBe(line.closest('li'))
    expect(within(researcher).getByRole('link', { name: 'Change merchants and categories' }).className).toContain('text-caption')
  })

  it('freezes a card, shows it Frozen, and unfreezes it', async () => {
    const sent = mockBff()
    window.history.pushState({}, '', '/cards')
    render(<App />)

    const researcher = await screen.findByTestId('card-agt_1')
    const sounds = listenForSounds()
    fireEvent.click(await within(researcher).findByRole('button', { name: 'Freeze card' }))
    expect(await within(researcher).findByText('Frozen. Every purchase on Researcher’s card is refused, and nothing leaves its wallet, until you unfreeze it.')).toBeTruthy()
    expect(within(researcher).getByText('Frozen')).toBeTruthy()
    fireEvent.click(await within(researcher).findByRole('button', { name: 'Unfreeze card' }))
    expect(await within(researcher).findByText('Unfrozen. Researcher’s card takes purchases again, each one judged by Researcher’s rules.')).toBeTruthy()
    // B61.128 — each sound once Lens has answered.
    expect(sounds()).toEqual(['freeze', 'unfreeze'])
    expect(sent).toEqual([
      { method: 'POST', url: '/api/agents/agt_1/card/freeze' },
      { method: 'POST', url: '/api/agents/agt_1/card/unfreeze' },
    ])
  })

  it('replaces a card for a new one, then cancels it for good, each asked once', async () => {
    const sent = mockBff()
    window.history.pushState({}, '', '/cards')
    render(<App />)

    const researcher = await screen.findByTestId('card-agt_1')
    fireEvent.click(await within(researcher).findByRole('button', { name: 'Replace card' }))
    const ask = await screen.findByRole('dialog', { name: 'Replace Researcher’s card?' })
    expect(ask.textContent).toContain('The card ending 4242 is cancelled at once')
    // Keep it sends nothing.
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep it' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(sent).toEqual([])

    fireEvent.click(within(researcher).getByRole('button', { name: 'Replace card' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace card' }))
    expect(await within(researcher).findByText('Replaced. Researcher’s new card ends 5555. Every purchase on the old one is refused, and nothing leaves its wallet.')).toBeTruthy()

    fireEvent.click(within(researcher).getByRole('button', { name: 'Cancel card' }))
    const cancel = await screen.findByRole('dialog', { name: 'Cancel Researcher’s card?' })
    expect(cancel.textContent).toContain('The card ending 5555 is cancelled for good')
    fireEvent.click(within(cancel).getByRole('button', { name: 'Cancel card' }))
    expect(await within(researcher).findByText('Cancelled. Every purchase on Researcher’s card is refused, and nothing leaves its wallet. Issue it a new card on Agents.')).toBeTruthy()
    expect(await within(researcher).findByText('No card for Researcher yet.')).toBeTruthy()
    expect(within(researcher).queryByRole('button', { name: 'Cancel card' })).toBeNull()
    expect(sent).toEqual([
      { method: 'POST', url: '/api/agents/agt_1/card/replace' },
      { method: 'POST', url: '/api/agents/agt_1/card/cancel' },
    ])
  })

  it("keeps the card's details hidden until the passkey says it is you", async () => {
    mockBff({ passkeys: ['AQID'] })
    const get = vi.fn(async () => ({ rawId: new Uint8Array([1, 2, 3]).buffer }))
    Object.defineProperty(navigator, 'credentials', { value: { get }, configurable: true })
    Object.defineProperty(window, 'PublicKeyCredential', { value: function PublicKeyCredential() {}, configurable: true })
    window.history.pushState({}, '', '/cards')
    render(<App />)

    const researcher = await screen.findByTestId('card-agt_1')
    expect(await within(researcher).findByText('Hidden until you check it is you with your passkey.')).toBeTruthy()
    expect(researcher.textContent).not.toContain('4242')
    fireEvent.click(within(researcher).getByRole('button', { name: 'Show card details' }))

    // B61.121 — they open in the right panel over Cards, and hiding them closes it.
    const panel = await screen.findByRole('dialog', { name: 'Card details' })
    const details = within(panel).getByTestId('card-details')
    expect(details.textContent).toContain('•••• 4242')
    expect(details.textContent).toContain('expires 09/29 · GBP')
    expect(get).toHaveBeenCalledTimes(1)
    const asked = (get.mock.calls[0] as unknown as [CredentialRequestOptions])[0].publicKey!
    expect(asked.userVerification).toBe('required')
    expect(asked.allowCredentials?.map((c) => Array.from(new Uint8Array(c.id as ArrayBuffer)))).toEqual([[1, 2, 3]])

    fireEvent.click(within(panel).getByRole('button', { name: 'Hide card details' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.body.textContent).not.toContain('4242')
    expect(within(researcher).getByTestId('card-details-row')).toBeTruthy()
  })

  it('shows no details without a passkey, and says where to add one', async () => {
    mockBff()
    window.history.pushState({}, '', '/cards')
    render(<App />)

    const researcher = await screen.findByTestId('card-agt_1')
    fireEvent.click(await within(researcher).findByRole('button', { name: 'Show card details' }))
    expect(await within(researcher).findByText(/Card details show after your passkey\./)).toBeTruthy()
    expect(within(researcher).queryByTestId('card-details')).toBeNull()
    expect(researcher.textContent).not.toContain('4242')
  })
})
