import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'
import { pressAll } from '../../test/pressEverything'
import { AgentSettings } from './AgentSettings'
import type { Agent } from './agentBankApi'
import { AppMoney } from './money'
import { SnackHost } from '@talyvor/ui/pocket'

// B57.22 — an agent's Settings, as Pocket's w-agent-research draws it: one row for each thing its owner can set or
// do, in the reference's order, each opening its form; Name and look and Archive open over the page. B61.14 — Automatic
// top-up and Pay another agent move LXC, which is parked, so they are not drawn.

const RESEARCH: Agent = { id: 'agt_research', name: 'Research', balance_ulxc: 16_500_000_000, spent_ulxc: 0, keys: ['key_1'], created_at: '2026-09-14T09:00:00Z', owner_user_id: 'usr_nick', verified: false, colour: 'cobalt', face: 'circle' }

const form = (name: string) => <p>{name} form</p>

function mount(agent: Agent = RESEARCH) {
  render(
    <QueryClientProvider client={queryClient}>
      <AppMoney>
        <BrowserRouter>
          <Routes>
            <Route
              path="/agents/:id"
              element={
                <AgentSettings
                  agent={agent}
                  onArchived={() => {}}
                  forms={{ keyForm: form('Key'), card: form('Card'), boost: form('Boost'), schedules: form('Schedules'), credential: form('Credential') }}
                />
              }
            />
            <Route path="*" element={<p>Elsewhere</p>} />
          </Routes>
        </BrowserRouter>
      </AppMoney>
      <SnackHost view="agent" />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  window.history.pushState({}, '', '/')
})

describe('an agent’s Settings (B57.22)', () => {
  it('draws a row for each thing the agent had, in the reference’s order, with what each says now', async () => {
    populatedBff((impl) => vi.spyOn(globalThis, 'fetch').mockImplementation(impl))
    window.history.pushState({}, '', '/agents/agt_research')
    mount()
    await settleQueries(queryClient, waitFor)
    const section = screen.getByTestId('agent-settings')
    const titles = Array.from(section.querySelectorAll('[data-testid^="agent-setting-"]')).map((r) => r.getAttribute('data-testid')?.replace('agent-setting-', ''))
    expect(titles).toEqual([
      'Name, description, colour and face',
      'Its key',
      'Its card',
      'Limit boost',
      'Scheduled payments',
      'Prompt schedules',
      'Unusual spend',
      'Its credential',
      'Ownership',
      'End date',
      'Archive',
    ])
    expect(within(section).getByTestId('agent-setting-Name, description, colour and face')).toHaveTextContent('Research: cobalt, a circle face')
    expect(within(section).getByTestId('agent-setting-Ownership')).toHaveTextContent('Its owner is not verified yet: paying by card verifies the company')
    expect(section).not.toHaveTextContent(/LXC|top-up|Pay another agent/i)
    expect(within(section).getByTestId('agent-setting-Unusual spend').getAttribute('href')).toBe('/agents/agt_research/rules')
  })

  // B57.167 — the seven forms that opened under the section now open over the page, as the rest do, in Pocket's dialog.
  it('opens each of its forms over the page, in a dialog named by its row', async () => {
    populatedBff((impl) => vi.spyOn(globalThis, 'fetch').mockImplementation(impl))
    window.history.pushState({}, '', '/agents/agt_research')
    mount()
    await settleQueries(queryClient, waitFor)
    for (const [row, form] of [
      ['Its key', 'Key'],
      ['Its card', 'Card'],
      ['Limit boost', 'Boost'],
      ['Scheduled payments', 'Schedules'],
      ['Its credential', 'Credential'],
    ]) {
      fireEvent.click(within(screen.getByTestId(`agent-setting-${row}`)).getByRole('button'))
      const dialog = await screen.findByRole('dialog', { name: row })
      expect(within(dialog).getByText(`${form} form`)).toBeTruthy()
      expect(dialog.closest('[data-design="pocket"]')).not.toBeNull()
      expect(within(screen.getByTestId('agent-settings')).queryByText(`${form} form`)).toBeNull()
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
  })

  it('every control in it does something', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { asked } = populatedBff((impl) => vi.spyOn(globalThis, 'fetch').mockImplementation(impl))
    const report = await pressAll(
      async () => {
        queryClient.clear()
        window.history.pushState({}, '', '/agents/agt_research')
        mount()
        await settleQueries(queryClient, waitFor)
      },
      () => asked.length,
    )
    expect(report.pressed).toBe(10) // every row but Ownership, which says and does not open
    expect(report.dead).toEqual([])
  }, 300_000)
})

// B28.35 — an agent's end date (Lens B28.311): a first or earlier date applies at once; a later one, or none, is signed
// with the passkey over the challenge naming exactly that date; an ended agent says what it could not move back.
describe('an agent’s end date (B28.35)', () => {
  const bytes = (s: string) => new TextEncoder().encode(s)
  function lens(overrides: Record<string, unknown> = {}) {
    const sent: { method: string; url: string; body: unknown }[] = []
    const { asked } = populatedBff((impl) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (url === '/api/agents/agt_research' || url === '/api/agents/agt_research/end-date-challenge') {
          const body = init?.body ? JSON.parse(String(init.body)) : undefined
          sent.push({ method, url, body })
          if (url.endsWith('challenge')) return new Response(JSON.stringify({ challenge: 'Y2hhbGxlbmdl', allow_credentials: ['Y3JlZDE'] }), { status: 200 })
          return new Response(JSON.stringify({ ...RESEARCH, ends_at: body.ends_at }), { status: 200 })
        }
        return impl(input)
      }),
      overrides,
    )
    return { sent, asked }
  }
  const get = vi.fn(async () => ({
    rawId: bytes('cred1').buffer,
    response: { clientDataJSON: bytes('{}').buffer, authenticatorData: bytes('ad').buffer, signature: bytes('sig').buffer },
  }))

  async function openEndDate(agent: Agent) {
    window.history.pushState({}, '', '/agents/agt_research')
    mount(agent)
    await settleQueries(queryClient, waitFor)
    fireEvent.click(within(screen.getByTestId('agent-setting-End date')).getByRole('button'))
    return screen.findByRole('dialog', { name: `${agent.name}’s end date` })
  }

  it('gives an agent with none its first end date at once, with no passkey', async () => {
    const { sent } = lens()
    Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
    const dialog = await openEndDate(RESEARCH)
    expect(screen.getByTestId('agent-setting-End date')).toHaveTextContent('Research has no end date')
    const next = new Date(Date.now() + 3 * 86_400_000)
    next.setSeconds(0, 0)
    const p = (n: number) => String(n).padStart(2, '0')
    const local = `${next.getFullYear()}-${p(next.getMonth() + 1)}-${p(next.getDate())}T${p(next.getHours())}:${p(next.getMinutes())}`
    fireEvent.change(within(dialog).getByLabelText('Ends'), { target: { value: local } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({ method: 'PATCH', url: '/api/agents/agt_research', body: { ends_at: next.toISOString() } })
    expect(get).not.toHaveBeenCalled()
  })

  it('signs a later end date, and none, over the challenge naming exactly that date', async () => {
    const { sent } = lens()
    get.mockClear()
    Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
    const ends = '2026-12-01T09:00:00.000Z'
    const dialog = await openEndDate({ ...RESEARCH, ends_at: ends })
    expect(screen.getByTestId('agent-setting-End date')).toHaveTextContent(/Ends 1 Dec 2026.*then Research is paused and what it holds goes back to the workspace/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'No end date' }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[0]).toEqual({ method: 'POST', url: '/api/agents/agt_research/end-date-challenge', body: { ends_at: null } })
    expect(get).toHaveBeenCalledTimes(1)
    expect(sent[1].method).toBe('PATCH')
    expect(sent[1].body).toMatchObject({ ends_at: null, assertion: { credential_id: 'Y3JlZDE', signature: 'c2ln' } })
  })

  it('an ended agent says when it ended and lists what it could not move back', async () => {
    lens()
    const ended: Agent = {
      ...RESEARCH,
      ends_at: '2026-11-20T09:00:00Z',
      ended_at: '2026-11-20T09:00:30Z',
      end_left: [
        { what: 'account', account_id: 'acc_gbp', currency: 'gbp', funding: 'test', amount_minor: 1250, why: 'there is no company account in pounds to go back to' },
        { what: 'crypto_wallet', network: 'base', why: 'only your passkey moves it' },
      ],
    }
    const dialog = await openEndDate(ended)
    expect(screen.getByTestId('agent-setting-End date')).toHaveTextContent(/Ended 20 Nov 2026.*Research is paused and what it held went back to the workspace\. 2 left for you to move/)
    // B57.238 — each is one of Pocket's rows: what it is, and under it why it stayed.
    const rows = within(within(dialog).getByTestId('agent-end-left')).getAllByRole('listitem')
    expect(rows.map((r) => Array.from(r.querySelectorAll('span.block')).map((x) => x.textContent))).toEqual([
      ['£12.50 in its GBP account', 'there is no company account in pounds to go back to'],
      ['Its crypto wallet on base', 'only your passkey moves it'],
    ])
  })

  // B57.238 — as the resume confirmation says it: a later date's button names the passkey, an earlier one's does not,
  // and once saved a snack says what was saved.
  it('names the passkey on a later date’s Save, and says the date once it is saved', async () => {
    const { sent } = lens({ '/api/agents/passkeys': { passkeys: [{ credential_id: 'Y3JlZDE', name: 'This Mac', created_at: '2026-10-01T09:00:00Z' }] } })
    get.mockClear()
    Object.defineProperty(navigator, 'credentials', { value: { get, create: vi.fn() }, configurable: true })
    const ends = new Date(Date.now() + 3 * 86_400_000)
    ends.setSeconds(0, 0)
    const dialog = await openEndDate({ ...RESEARCH, ends_at: ends.toISOString() })
    const p = (n: number) => String(n).padStart(2, '0')
    const local = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
    fireEvent.change(within(dialog).getByLabelText('Ends'), { target: { value: local(new Date(ends.getTime() - 86_400_000)) } })
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled()
    const later = new Date(ends.getTime() + 86_400_000)
    fireEvent.change(within(dialog).getByLabelText('Ends'), { target: { value: local(later) } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save with your passkey' }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(get).toHaveBeenCalledTimes(1)
    expect(sent[1].body).toMatchObject({ ends_at: later.toISOString(), assertion: { credential_id: 'Y3JlZDE' } })
    expect(await screen.findByText(new RegExp(`^Research ends ${later.getDate()} `))).toBeInTheDocument()
    expect(screen.getByText('Then it is paused and what it holds goes back to the workspace.')).toBeInTheDocument()
  })
})
