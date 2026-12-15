import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AssistantLimits } from './AssistantLimits'
import { DESIGN_ATTR } from '../../pocketPending'
import { AppMoney } from './money'

// B41.14 — the Keys page lists each assistant by name with its daily limit and what it prepared today, and Set limit
// saves a cap through PUT /api/money/assistant-limits as that assistant's client, in minor units.

function mockLimits(putStatus = 200) {
  let limits: object[] = []
  const put = vi.fn()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (String(input) !== '/api/money/assistant-limits') return new Response('null', { status: 404 })
    if ((init?.method ?? 'GET') === 'PUT') {
      const body = JSON.parse(String(init?.body)) as { client: string; currency: string; per_day_minor: number }
      put(body)
      if (putStatus !== 200) return new Response(JSON.stringify({ error: 'only the workspace’s owner or an admin' }), { status: putStatus })
      limits = [{ ...body, name: 'Claude', prepared_today_minor: 0 }]
    }
    return new Response(
      JSON.stringify({
        clients: [
          { client: 'chat', name: 'Talyvor Chat' },
          { client: 'mcp:tlv_oc_claude', name: 'Claude' },
        ],
        limits,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  })
  return put
}

function renderLimits() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AppMoney>
        <div {...{ [DESIGN_ATTR]: 'pocket' }}>
          <AssistantLimits />
        </div>
      </AppMoney>
    </QueryClientProvider>,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('Limits per assistant', () => {
  it('caps Claude at £200 a day and shows it on Claude’s row only', async () => {
    const put = mockLimits()
    renderLimits()
    fireEvent.click(await screen.findByRole('button', { name: 'Set limit for Claude' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Most it may prepare in a day'), { target: { value: '200' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save limit' }))
    await waitFor(() => expect(put).toHaveBeenCalledWith({ client: 'mcp:tlv_oc_claude', currency: 'GBP', per_day_minor: 20000 }))
    await waitFor(() => expect(document.body.textContent).toContain('£200.00 a day · £0.00 prepared today'))
    expect(screen.getAllByText('No limit')).toHaveLength(1)
    expect(screen.queryByText(/tlv_oc_claude/)).toBeNull()
  })

  it('says who may set a limit when Lens refuses', async () => {
    mockLimits(403)
    renderLimits()
    fireEvent.click(await screen.findByRole('button', { name: 'Set limit for Talyvor Chat' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Most it may prepare in a day'), { target: { value: '50' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save limit' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Only the workspace’s owner or an admin sets these limits.')
  })
})
