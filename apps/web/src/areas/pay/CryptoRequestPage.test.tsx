import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'

// B48.26 — a request to be paid, signed out at /request/{id}: what is left to pay, on which network, to which address,
// and the QR code of Lens's EIP-681 URI; a paid one says so and draws no code to pay it again.

const ID = 'cpr_0b6f2a8e-1c3d-4e5f-8a9b-0c1d2e3f4a5b'
const PAY_TO = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'

function mockBff(over: object = {}) {
  const reads: string[] = []
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    const json = (v: unknown, code = 200) => new Response(JSON.stringify(v), { status: code, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'oidc', authenticated: false, user: null })
    if (url === `/api/public/crypto-requests/${ID}`) {
      reads.push(url)
      return json({
        id: ID, token: 'USDC', network: 'base', chain_id: 8453, asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', pay_to: PAY_TO, amount_minor: 40_000_000,
        memo: 'May report', expires_at: '2026-12-31T09:00:00Z', status: 'partial', received_minor: 15_000_000, remaining_minor: 25_000_000, overpaid_minor: 0,
        late_minor: 0, created_at: '2026-12-01T09:00:00Z', link: `https://app.talyvor.com/request/${ID}`,
        uri: `ethereum:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913@8453/transfer?address=${PAY_TO}&uint256=25000000`, ...over,
      })
    }
    return json({ error: 'sign in' }, 401)
  })
  return reads
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
})

describe('the request-to-be-paid page', () => {
  it('shows what is left, the network, the address and the QR code, signed out', async () => {
    const reads = mockBff()
    window.history.pushState({}, '', `/request/${ID}`)
    render(<App />)
    expect((await screen.findByTestId('request-headline')).textContent).toMatch(/^Pay.*25\.00/)
    // B57.292 — as s-pay-invoice draws it: what it is for, where it stands and the amount asked, then how far it is paid;
    // how to pay it in a card of its own.
    const card = within(screen.getByTestId('request-page'))
    expect(card.getByText('May report')).toBeInTheDocument()
    expect(card.getByTestId('request-status').textContent).toBe('Part paid')
    expect(card.getByTestId('request-asked').textContent).toMatch(/40\.00/)
    expect(card.getByTestId('request-left').textContent).toMatch(/25\.00/)
    expect(card.getByText('Base')).toBeInTheDocument()
    const pay = within(screen.getByTestId('request-pay'))
    expect(pay.getByRole('heading', { name: 'Pay to' })).toBeInTheDocument()
    expect(pay.getByTestId('request-pay-to').textContent).toBe(PAY_TO)
    expect(pay.getByRole('button', { name: 'Copy the address' })).toBeInTheDocument()
    expect(pay.getByRole('img', { name: 'QR code to pay May report' })).toBeInTheDocument()
    expect(reads).toEqual([`/api/public/crypto-requests/${ID}`])
  })

  it('says a paid request is paid and draws no code to pay it again', async () => {
    mockBff({ status: 'paid', received_minor: 40_000_000, remaining_minor: 0 })
    window.history.pushState({}, '', `/request/${ID}`)
    render(<App />)
    expect((await screen.findByTestId('request-headline')).textContent).toBe('Paid, thank you')
    expect(screen.getByTestId('request-status').textContent).toBe('Paid')
    expect(screen.queryByTestId('request-pay')).toBeNull()
    expect(screen.queryByRole('img', { name: /^QR code to pay/ })).toBeNull()
  })

  it('says an expired request has expired, and when, and draws no code to pay it', async () => {
    mockBff({ status: 'expired', received_minor: 0, remaining_minor: 40_000_000 })
    window.history.pushState({}, '', `/request/${ID}`)
    render(<App />)
    expect((await screen.findByTestId('request-headline')).textContent).toBe('This request has expired')
    const card = within(screen.getByTestId('request-page'))
    expect(card.getByTestId('request-status').textContent).toBe('Expired')
    expect(card.getByText(/^Expired/, { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByTestId('request-pay')).toBeNull()
  })
})
