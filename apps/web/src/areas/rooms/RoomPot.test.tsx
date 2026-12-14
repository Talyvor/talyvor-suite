import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'

// B68.45 — a group's pot on its Room's page (Lens B68.41, CHAT-DESIGN.md screen 6, web): the amount in the header, the
// pot under it with its goal bar and the split agreed up front, and "The pot" with who added what, never anyone's
// balance. A member adds with the passkey exactly as a payment to a person is signed; only the owner returns the pot.

const ASSERTION_FIELDS = ['credential_id', 'client_data_json', 'authenticator_data', 'signature']
// What a payment to a person sends (PayPerson.tsx, Lens B61.32), less its "to": Lens names the pot's owner.
const PAY_A_PERSON_FIELDS = ['account_id', 'amount_minor', 'currency', 'idempotency_key', 'note']
// The member's own euro account: a balance the pot never shows.
const OWN_BALANCE = '9,876.54'

let posts: { path: string; body: Record<string, unknown>; key: string }[]
let owner: boolean

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
const text = (el: Element | null) => (el?.textContent ?? '').replace(/[  ]/g, ' ')

const member = (ws: string, role: string) => ({ workspace_id: ws, workspace_name: ws, role, may_spend: false, terms_version: 1, terms_current: true, joined_at: '' })
const share = (payer: string, mine: boolean, minor: number) => ({
  kind: 'add', payer, mine, amount_minor: minor, currency: 'EUR', funding: 'test', entry_id: `e_${payer}`, created_at: '2026-12-13T20:50:00Z',
})

beforeEach(() => {
  posts = []
  owner = false
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input).split('?')[0]
    const method = init?.method ?? 'GET'
    const body = method === 'POST' && init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    const key = new Headers(init?.headers).get('Idempotency-Key') ?? ''
    if (method === 'POST') posts.push({ path, body, key })
    if (path === '/auth/me') return json({ mode: 'oidc', authenticated: true, workspace_id: 'ws_me', user: { sub: 'usr_me', email: 'me@example.com' } })
    if (path === '/api/workspace/account') return json({ account_type: 'personal', money_kind: 'fiat' })
    if (path === '/api/rooms/room_1') {
      const me = member('ws_me', owner ? 'owner' : 'member')
      return json({
        id: 'room_1', owner_workspace_id: owner ? 'ws_me' : 'ws_dana', title: 'Lisbon trip', topic: '', description: '', visibility: 'private', status: 'open',
        terms_version: 1, member_count: 3, created_at: '2026-12-01T09:00:00Z', last_activity_at: '2026-12-13T21:04:00Z',
        terms: { version: 1, split_rule: 'equal', remix_share_bps: 0, default_price_usd_micros: 0, spend_policy: 'owner_only', created_at: '' },
        members: [me, member(owner ? 'ws_dana' : 'ws_owner', owner ? 'member' : 'owner')], agents: null, me,
      })
    }
    if (path === '/api/rooms/room_1/pot') {
      return json({
        pot: { room_id: 'room_1', currency: 'EUR', goal_minor: 150_000, split: 'equal', split_line: 'Equal shares', owner, created_at: '2026-12-01T09:00:00Z' },
        held: { test_minor: 124_000, live_minor: 0 },
        shares: [share('Dana R.', false, 40_000), share('Luca M.', !owner, 84_000)],
        ...(owner ? { remainder: { test_minor: 0, live_minor: 0 } } : {}),
      })
    }
    if (path === '/api/money/accounts') {
      return json({ accounts: [{ id: 'macc_eur', agent_id: '', currency: 'EUR', purpose: 'company', status: 'open', name: 'EUR account', balance_minor: 987_654, test_minor: 987_654, live_minor: 0 }] })
    }
    if (path === '/api/agents/passkeys') return json({ passkeys: [{ id: 'Y3JlZDE', credential_id: 'Y3JlZDE', created_at: '2026-11-01T09:00:00Z' }] })
    if (path === '/api/money/devices') return json({ devices: [] })
    if (path === '/api/rooms/room_1/pot/add/challenge') return json({ challenge: 'Y2g0', allow_credentials: ['Y3JlZDE'], user_verification: 'required' })
    if (path === '/api/rooms/room_1/pot/add') {
      return json({ payment: { id: 'me_1', to_shown_name: 'Dana R.', from_account_id: body.account_id, amount_minor: body.amount_minor, currency: 'EUR', funding: 'test' }, split_line: 'Equal shares' }, 201)
    }
    if (path === '/api/rooms/room_1/pot/return') {
      return json({ returned: [{ ...share('Dana R.', false, 40_000), kind: 'return' }, { ...share('Luca M.', false, 84_000), kind: 'return' }], remainder: { test_minor: 0, live_minor: 0 } })
    }
    return json({ error: 'not here' }, 404)
  })
})

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'credentials')
  window.history.pushState({}, '', '/')
})

async function openRoom() {
  window.history.pushState({}, '', '/rooms/room_1')
  render(<App />)
  return screen.findByTestId('room-pot')
}

describe('B68.45 — the pot on a Room’s page', () => {
  it('shows what the pot holds, its goal and split, and who added what — never anyone’s balance', async () => {
    const pot = await openRoom()
    expect(text(pot)).toContain('€1,240.00')
    expect(text(pot)).toContain('Equal shares')
    expect(within(pot).getByRole('img', { name: '€1,240.00 of the €1,500.00 goal' })).toBeTruthy()
    expect(text(await screen.findByTestId('room-pot-header'))).toBe('pot €1,240.00')
    fireEvent.click(within(pot).getByRole('button', { name: 'The pot' }))
    const panel = await screen.findByRole('dialog')
    const shares = within(panel).getByTestId('room-pot-shares')
    expect(within(shares).getAllByRole('listitem').map(text)).toEqual(['Dana R. added €400.00', 'You added €840.00'])
    await waitFor(() => expect(document.body.textContent).toContain('Add to the pot'))
    expect(text(document.body)).not.toContain(OWN_BALANCE)
  })

  it('adds with the passkey, signing exactly what a payment to a person signs', async () => {
    const get = vi.fn(async () => ({
      id: 'cred1',
      rawId: new Uint8Array([1]).buffer,
      response: { clientDataJSON: new Uint8Array([2]).buffer, authenticatorData: new Uint8Array([3]).buffer, signature: new Uint8Array([4]).buffer },
    }))
    Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
    const pot = await openRoom()
    fireEvent.click(within(pot).getByRole('button', { name: 'Add' }))
    const sheet = await screen.findByRole('dialog')
    expect(text(sheet)).toContain('From your Euro balance.')
    expect(text(sheet)).not.toContain(OWN_BALANCE)
    fireEvent.click(within(sheet).getByRole('radio', { name: '€100.00' }))
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Add €100.00 with your passkey' }))
    expect(text(await within(sheet).findByTestId('room-pot-added'))).toBe('€100.00 added to the pot.')
    expect(get).toHaveBeenCalledTimes(1)
    const [challenge, add] = posts.filter((p) => p.path.startsWith('/api/rooms/room_1/pot/add'))
    expect(challenge.path).toBe('/api/rooms/room_1/pot/add/challenge')
    expect(add.path).toBe('/api/rooms/room_1/pot/add')
    expect(Object.keys(challenge.body).sort()).toEqual(PAY_A_PERSON_FIELDS)
    expect(challenge.body).toMatchObject({ amount_minor: 10_000, currency: 'EUR', account_id: 'macc_eur', note: '' })
    const { assertion, ...signed } = add.body
    expect(signed).toEqual(challenge.body)
    expect(Object.keys(assertion as object).sort()).toEqual([...ASSERTION_FIELDS].sort())
  })

  it('B57.278 — draws the pot in Pocket: Add with its plus, the panel’s choices and shares as rows, the three amounts as one choice', async () => {
    const pot = await openRoom()
    expect(within(pot).getByRole('button', { name: 'Add' }).querySelector('svg')).not.toBeNull()
    fireEvent.click(within(pot).getByRole('button', { name: 'The pot' }))
    const panel = await screen.findByRole('dialog')
    const choices = await within(panel).findByTestId('room-pot-choices')
    expect(within(choices).getByRole('button', { name: 'Add to the pot' })).toBeTruthy()
    expect(text(choices)).toContain('From your Euro balance')
    const amounts = [...within(panel).getByTestId('room-pot-shares').querySelectorAll('li > span:last-child')].map(text)
    expect(amounts).toEqual(['€400.00', '€840.00'])
    fireEvent.click(within(choices).getByRole('button', { name: 'Add to the pot' }))
    const sheet = await screen.findByRole('dialog', { name: 'Add to the pot' })
    const picks = within(sheet).getByRole('radiogroup')
    expect(within(picks).getAllByRole('radio').map(text)).toEqual(['€50.00', '€100.00', '€200.00'])
    expect(within(picks).getByRole('radio', { name: '€100.00' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(picks).getByRole('radio', { name: '€200.00' }))
    expect(within(picks).getByRole('radio', { name: '€200.00' }).getAttribute('aria-checked')).toBe('true')
    expect(await within(sheet).findByRole('button', { name: 'Add €200.00 with your passkey' })).toBeTruthy()
  })

  it('offers Return only to the pot’s owner, once under its key', async () => {
    let pot = await openRoom()
    fireEvent.click(within(pot).getByRole('button', { name: 'The pot' }))
    expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: /^Return the pot/ })).toBeNull()
    cleanup()
    queryClient.clear()

    owner = true
    pot = await openRoom()
    expect(within(pot).queryByRole('button', { name: 'Add' })).toBeNull()
    fireEvent.click(within(pot).getByRole('button', { name: 'The pot' }))
    const panel = await screen.findByRole('dialog')
    expect(within(panel).queryByRole('button', { name: /^Add to the pot/ })).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: /^Return the pot/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Return €1,240.00' }))
    const back = await screen.findByTestId('room-pot-returned')
    expect(within(back).getAllByRole('listitem').map(text)).toEqual(['Dana R. got back €400.00', 'Luca M. got back €840.00'])
    const returns = posts.filter((p) => p.path === '/api/rooms/room_1/pot/return')
    expect(returns).toHaveLength(1)
    expect(returns[0].key).not.toBe('')
  })
})
