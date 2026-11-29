import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CurrencyAccount } from './agentBankApi'
import { TaskBudgetCard } from './TaskBudgetCard'
import { AppMoney } from './money'

// B28.34 — an agent's task budget on its page: the owner names the task, an amount and when it ends, which reaches Lens
// B28.310's POST /v1/money/task-budgets as {agent_id, task, currency, amount_minor, expires_at, idempotency_key}; the card
// reads it back until that time, ends it early, and then says what was spent and what went back to the company.

const GBP: CurrencyAccount = { id: 'acc_gbp', agent_id: 'agt_1', currency: 'GBP', purpose: 'agent', status: 'open', name: 'Pound account', balance_minor: 750, test_minor: 750, live_minor: 0 }
const USDC: CurrencyAccount = { ...GBP, id: 'acc_usdc', currency: 'USDC', name: 'USDC account' }

function mockBff(start: Record<string, unknown>[] = []) {
  let budgets = start
  const sent: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (method !== 'GET') sent.push(`${method} ${url} ${String(init?.body ?? '')}`.trim())
    if (url === '/api/money/task-budgets' && method === 'POST') {
      const b = JSON.parse(String(init?.body)) as Record<string, unknown>
      const tb = { id: 'mtb_1', ...b, funding: 'test', status: 'active', spent_minor: 0, returned_minor: 0, created_at: '2026-11-28T10:00:00Z' }
      budgets = [tb]
      return json(tb)
    }
    if (url === '/api/money/task-budgets/mtb_1/end' && method === 'POST') {
      budgets = budgets.map((b) => ({ ...b, status: 'returned', spent_minor: 500, returned_minor: 1500, ended_at: '2026-11-28T11:00:00Z' }))
      return json(budgets[0])
    }
    if (url === '/api/money/task-budgets?agent_id=agt_1') return json({ task_budgets: budgets })
    return new Response('null', { status: 404 })
  })
  return { sent }
}

function renderCard(accounts: CurrencyAccount[] = [GBP]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <AppMoney>
        <section data-design="pocket">
          <TaskBudgetCard agent={{ id: 'agt_1', name: 'Research' }} accounts={accounts} />
        </section>
      </AppMoney>
    </QueryClientProvider>,
  )
}

const text = (el: Element) => (el.textContent ?? '').replace(/ /g, ' ')

async function giveTwentyToBookTheVenue() {
  const form = await screen.findByTestId('task-budget-form')
  fireEvent.change(within(form).getByLabelText('Task'), { target: { value: 'Book the venue' } })
  fireEvent.change(within(form).getByLabelText('Task budget amount, GBP'), { target: { value: '20' } })
  fireEvent.change(within(form).getByLabelText('Task budget ends'), { target: { value: '2099-12-01T18:00' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Give budget' }))
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('task budgets on an agent’s page (B28.34)', () => {
  it('gives a budget for a task until a time, and reads it back', async () => {
    const { sent } = mockBff()
    renderCard()
    await giveTwentyToBookTheVenue()

    await waitFor(() => expect(text(screen.getByTestId('task-budget-mtb_1'))).toContain('Book the venue'))
    expect(text(screen.getByTestId('task-budget-mtb_1'))).toContain('£20.00 until 1 December 2099 at 18:00')
    expect(sent).toHaveLength(1)
    // The end is the owner's local time (the tests run at UTC+14), sent to Lens as an instant.
    const body = JSON.parse(sent[0].slice('POST /api/money/task-budgets '.length)) as Record<string, unknown>
    expect(Object.keys(body)).toEqual(['agent_id', 'task', 'currency', 'amount_minor', 'expires_at', 'idempotency_key'])
    expect(body).toMatchObject({ agent_id: 'agt_1', task: 'Book the venue', currency: 'GBP', amount_minor: 2000, expires_at: '2099-12-01T04:00:00.000Z' })
    expect(String(body.idempotency_key)).not.toBe('')
  })

  it('ends a budget early, then says what was spent and what went back', async () => {
    const { sent } = mockBff()
    renderCard()
    await giveTwentyToBookTheVenue()
    fireEvent.click(await screen.findByRole('button', { name: 'End the budget for Book the venue' }))

    await waitFor(() => expect(text(screen.getByTestId('task-budget-mtb_1'))).toContain('£5.00 spent, £15.00 back to the company'))
    expect(sent[1]).toBe('POST /api/money/task-budgets/mtb_1/end {}')
    expect(screen.queryByRole('button', { name: 'End the budget for Book the venue' })).toBeNull()
  })

  it('will not give a budget that ends in the past', async () => {
    const { sent } = mockBff()
    renderCard()
    const form = await screen.findByTestId('task-budget-form')
    fireEvent.change(within(form).getByLabelText('Task'), { target: { value: 'Book the venue' } })
    fireEvent.change(within(form).getByLabelText('Task budget amount, GBP'), { target: { value: '20' } })
    fireEvent.change(within(form).getByLabelText('Task budget ends'), { target: { value: '2020-01-01T09:00' } })
    expect((within(form).getByRole('button', { name: 'Give budget' }) as HTMLButtonElement).disabled).toBe(true)
    expect(sent).toEqual([])
  })

  it('is drawn in Pocket like the Monthly allowance card: the form under its eyebrow, From beside Amount, and a refused return a danger chip in words', async () => {
    mockBff([{ id: 'mtb_9', agent_id: 'agt_1', task: 'Book the venue', currency: 'GBP', amount_minor: 2000, funding: 'test', expires_at: '2026-11-28T12:00:00Z', status: 'refused', detail: 'the agent account is closed', spent_minor: 0, returned_minor: 0, created_at: '2026-11-28T10:00:00Z' }])
    renderCard()
    const form = await screen.findByTestId('task-budget-form')
    expect(within(form).getByText('Give a task budget').className).toContain('uppercase')
    const pair = within(form).getByLabelText('Task budget account').closest('[class~="sm:grid-cols-2"]')
    expect(pair).not.toBeNull()
    expect(within(pair as HTMLElement).getByLabelText('Task budget amount, GBP')).toBeTruthy()

    const row = await screen.findByTestId('task-budget-mtb_9')
    expect(within(row).getByText('Not sent back yet').className).toContain('text-danger')
    expect(text(row)).toContain('the agent account is closed')
    expect(within(row).getByRole('button', { name: 'End the budget for Book the venue' })).toBeTruthy()
  })

  it('offers no task budget on a USDC account, which Lens does not pay', async () => {
    mockBff()
    renderCard([USDC])
    expect(await screen.findByText('Research has no pound, euro or dollar account yet, so there is nowhere to pay a task budget.')).toBeTruthy()
  })
})
