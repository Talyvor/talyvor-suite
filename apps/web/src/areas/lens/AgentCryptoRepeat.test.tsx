import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { queryClient } from '../../App'
import { PayCryptoSeveral, RepeatCryptoPayment } from './AgentCryptoRepeat'
import { AwaitingCryptoSend } from './AgentCryptoSend'
import type { Agent, CryptoSend } from './agentBankApi'
import { AppMoney } from './money'

// B48.57 — on an agent's crypto wallet (Lens B48.13): "Repeat this payment" signs a standing order of USDC to an
// address, every hour, day, week or month from a first day until an end; "Pay several" quotes every line, signs them
// all with one passkey under one key, and shows each line's result, a bad line failing alone; and a tick outside the
// agent's spend permission waits on Approvals saying why.

const AGENT = { id: 'agt_research', name: 'Researcher', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-11-01T09:00:00Z' } as unknown as Agent
const A1 = '0x1111111111111111111111111111111111111111'
const A2 = '0x2222222222222222222222222222222222222222'
const ASSERTION = { rawId: new Uint8Array([1]).buffer, response: { clientDataJSON: new Uint8Array([2]).buffer, authenticatorData: new Uint8Array([3]).buffer, signature: new Uint8Array([4]).buffer } }
const SIGNED = { credential_id: 'AQ', client_data_json: 'Ag', authenticator_data: 'Aw', signature: 'BA' }

const quote = (to: string, amount: number) => ({
  network: 'base',
  token: 'USDC',
  token_address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  amount_minor: amount,
  to,
  to_kind: 'address',
  new_address: false,
  max_fee_wei: '42000000000000',
  fee_paid_by: 'workspace_gas_budget',
  arrival_seconds: 12,
})

const cryptoSend = (over: Partial<CryptoSend>): CryptoSend =>
  ({ ...quote(A1, 1_000_000), id: 'cs_1', agent_id: AGENT.id, direction: 'out', status: 'landed', requested_by: 'user:u1', created_at: '2026-12-15T09:00:00Z', updated_at: '2026-12-15T09:00:00Z', ...over }) as CryptoSend

interface Call {
  method: string
  url: string
  key: string | null
  body: unknown
}

function fakeBff(answer: (c: Call) => Response | undefined) {
  const calls: Call[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    const c = { method: init?.method ?? 'GET', url, key: headers.get('Idempotency-Key'), body: init?.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(c)
    const r = answer(c)
    if (r) return r
    // A workspace with a passkey: every challenge names it, so the owner's passkey signs.
    if (url === '/api/agents/passkeys') return Response.json({ passkeys: [{ id: 'pk_1', credential_id: 'AQ', created_at: '2026-11-01T09:00:00Z' }] })
    if (url === '/api/money/devices') return Response.json({ devices: [] })
    if (url === '/api/agents/schedules') return Response.json({ schedules: [] })
    return new Response('null', { status: 404 })
  })
  return calls
}

function mount(ui: React.ReactNode) {
  queryClient.clear()
  Object.defineProperty(navigator, 'credentials', { value: { get: vi.fn(async () => ASSERTION), create: vi.fn() }, configurable: true })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AppMoney>
          <div data-design="pocket">{ui}</div>
        </AppMoney>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.restoreAllMocks()
})

describe('Repeat this payment (B48.57)', () => {
  it('signs a standing order of USDC to the address, every week from the first day until the end', async () => {
    const calls = fakeBff((c) => {
      if (c.url === `/api/agents/${AGENT.id}/schedule-challenge`) return Response.json({ challenge: 'Y2g', allow_credentials: ['AQ'] })
      if (c.url === `/api/agents/${AGENT.id}/schedules`)
        return Response.json({ id: 'sch_1', from_agent_id: AGENT.id, to_agent_id: '', to_crypto: 'northwind.eth', crypto_address: A1, network: 'base', amount_ulxc: 0, amount_minor: 2_500_000, every: 'week', next_run_at: '2026-12-22T09:00:00Z', end_at: '2027-03-01T09:00:00Z', active: true, created_at: '2026-12-15T09:00:00Z' })
    })
    mount(<RepeatCryptoPayment agent={AGENT} />)
    fireEvent.change(screen.getByLabelText('Wallet address, name.eth or saved name'), { target: { value: 'northwind.eth' } })
    fireEvent.change(screen.getByLabelText('Amount in USDC'), { target: { value: '2.5' } })
    fireEvent.change(screen.getByLabelText('Every'), { target: { value: 'week' } })
    fireEvent.change(screen.getByLabelText('First day'), { target: { value: '2026-12-22' } })
    fireEvent.change(screen.getByLabelText('End (optional)'), { target: { value: '2027-03-01' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Repeat this payment' }))

    expect(await screen.findByTestId('crypto-repeat-made')).toHaveTextContent('2.50 USDC to northwind.eth every week, first on')
    const body = {
      to_agent_id: '',
      to_listing_id: '',
      to_crypto: 'northwind.eth',
      network: 'base',
      amount_ulxc: 0,
      amount_minor: 2_500_000,
      memo: '',
      every: 'week',
      first_run_at: '2026-12-22T09:00:00Z',
      end_at: '2027-03-01T09:00:00Z',
    }
    expect(calls.find((c) => c.url.endsWith('/schedule-challenge'))?.body).toEqual(body)
    expect(calls.find((c) => c.url === `/api/agents/${AGENT.id}/schedules`)?.body).toEqual({ ...body, assertion: SIGNED })
  })
})

describe('Pay several (B48.57)', () => {
  it('quotes every line, pays them all under one key and one passkey, and shows each line’s result', async () => {
    let attempts = 0
    const calls = fakeBff((c) => {
      if (c.url === `/api/agents/${AGENT.id}/crypto-batches/challenge`)
        return Response.json({
          challenge: 'Y2g',
          allow_credentials: ['AQ'],
          lines: [
            { line: 0, to: A1, amount_minor: 1_000_000, status: 'quoted', quote: quote(A1, 1_000_000) },
            { line: 1, to: 'nobody.eth', amount_minor: 2_000_000, status: 'failed', reason: 'nobody.eth names no address' },
            { line: 2, to: A2, amount_minor: 3_000_000, status: 'quoted', quote: { ...quote(A2, 3_000_000), new_address: true } },
          ],
        })
      if (c.url === `/api/agents/${AGENT.id}/crypto-batches`) {
        attempts += 1
        if (attempts === 1) return Response.json({ error: 'Lens could not answer just now' }, { status: 502 })
        return Response.json({
          id: 'cb_1',
          agent_id: AGENT.id,
          network: 'base',
          requested_by: 'user:u1',
          created_at: '2026-12-15T09:00:00Z',
          lines: [
            { line: 0, to: A1, amount_minor: 1_000_000, status: 'landed', send: cryptoSend({ tx_hash: '0xabc', explorer_url: 'https://basescan.org/tx/0xabc' }) },
            { line: 1, to: 'nobody.eth', amount_minor: 2_000_000, status: 'failed', reason: 'nobody.eth names no address' },
            { line: 2, to: A2, amount_minor: 3_000_000, status: 'awaiting_owner', send: cryptoSend({ id: 'cs_2', to: A2, amount_minor: 3_000_000, status: 'awaiting_owner' }) },
          ],
        })
      }
    })
    mount(<PayCryptoSeveral agent={AGENT} />)
    fireEvent.change(screen.getByLabelText('Paste lines: one address and amount a line'), { target: { value: `${A1}, 1\nnobody.eth 2` } })
    fireEvent.click(screen.getByRole('button', { name: 'Add these lines' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add a line' }))
    fireEvent.change(screen.getByLabelText('Line 3 address'), { target: { value: A2 } })
    fireEvent.change(screen.getByLabelText('Line 3 amount in USDC'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))

    const quotes = await screen.findByTestId('crypto-batch-quotes')
    expect(within(quotes).getAllByTestId('crypto-batch-line')).toHaveLength(3)
    expect(quotes.textContent).toContain('nobody.eth names no address')
    expect(quotes.textContent).toContain('A new address')
    expect(screen.getByTestId('crypto-batch-total')).toHaveTextContent('4.00 USDC')

    fireEvent.click(screen.getByRole('button', { name: 'Pay 2 lines' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('There was no answer. Press Pay again: each line is paid once, however many times you press.')
    fireEvent.click(screen.getByRole('button', { name: 'Pay 2 lines' }))
    const result = await screen.findByTestId('crypto-batch-result')
    const lines = within(result).getAllByTestId('crypto-batch-line')
    expect(lines[0]).toHaveTextContent('Arrived')
    expect(within(lines[0]).getByRole('link', { name: 'See it on the explorer' })).toHaveAttribute('href', 'https://basescan.org/tx/0xabc')
    expect(lines[1]).toHaveTextContent('Failed')
    expect(lines[1]).toHaveTextContent('nobody.eth names no address')
    expect(lines[2]).toHaveTextContent('Waiting for you')

    const challenge = calls.find((c) => c.url.endsWith('/crypto-batches/challenge'))
    const body = {
      network: 'base',
      token: 'USDC',
      lines: [
        { to: A1, amount_minor: 1_000_000 },
        { to: 'nobody.eth', amount_minor: 2_000_000 },
        { to: A2, amount_minor: 3_000_000 },
      ],
    }
    expect(challenge?.body).toEqual(body)
    const pays = calls.filter((c) => c.url === `/api/agents/${AGENT.id}/crypto-batches`)
    expect(pays).toHaveLength(2)
    expect(challenge?.key).toBeTruthy()
    expect(pays.map((p) => p.key)).toEqual([challenge?.key, challenge?.key])
    expect(pays[1].body).toEqual({ ...body, assertion: SIGNED })
  })
})

describe('a repeat payment’s tick outside the spend permission, on Approvals (B48.57)', () => {
  it('says it waits because it is outside the permission, and offers Approve and Decline', async () => {
    fakeBff(() => undefined)
    const s = cryptoSend({ id: 'cs_9', status: 'awaiting_owner', schedule_id: 'sch_1', outside_permission: true, reason: "outside the agent's spend permission: it would pass this week's 100.00 USDC" })
    mount(<AwaitingCryptoSend agent={AGENT} s={s} />)
    const row = document.querySelector('[data-crypto-send="cs_9"]') as HTMLElement
    expect(row).toHaveTextContent('Researcher’s repeat payment waits for you')
    expect(row).toHaveTextContent("Outside the agent's spend permission: it would pass this week's 100.00 USDC")
    fireEvent.click(within(row).getByRole('button', { name: 'Review' }))
    expect(within(row).getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Decline' })).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'Send a test amount first' })).toBeNull()
  })
})
