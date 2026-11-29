import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { areaSource } from '../../lib/workspaceAreas'
import { physicalCardSource } from './PhysicalCard'
import { bodyFor, populatedBff, settleQueries } from '../../populatedBff'

// B60.6 — Spending, the Talyvor Card, Statements and Overview ask only for routes that exist and are not held. Seen
// 15 Nov: each asked a route that answered 404 on every visit (physical cards while Lens's switch is off, the old
// gateway's model catalog, Track's and Docs' lists) though nothing of it showed.

function open(path: string, areas: string[]) {
  // The app as deployed: no card issuer serves physical cards yet (test-setup.ts serves them for every other test).
  physicalCardSource.served = false
  areaSource.read = () => Promise.resolve(areas)
  areaSource.initial = areas
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const { asked } = populatedBff((impl) => vi.spyOn(globalThis, 'fetch').mockImplementation(impl))
  window.history.pushState({}, '', path)
  render(<App />)
  return asked
}

const reads = (asked: string[], path: string) => asked.filter((u) => u.split('?')[0] === path || u.startsWith(`${path}/`))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
})

describe('no calls to held or missing routes (B60.6)', () => {
  it('Spending does not ask for physical cards while no issuer serves them', async () => {
    const asked = open('/money/spending', [])
    await screen.findByText('Spent this month')
    await settleQueries(queryClient, waitFor)
    expect(reads(asked, '/api/money/physical-cards')).toEqual([])
    expect(screen.queryByRole('link', { name: 'Your Talyvor Card' })).toBeNull()
  })

  it('/money/card goes to Spending without asking for physical cards', async () => {
    const asked = open('/money/card', [])
    await waitFor(() => expect(window.location.pathname).toBe('/money/spending'))
    await settleQueries(queryClient, waitFor)
    expect(reads(asked, '/api/money/physical-cards')).toEqual([])
  })

  it('Statements does not ask for the old gateway’s model catalog', async () => {
    const asked = open('/statements', [])
    await screen.findByTestId('account-statement-doc')
    await settleQueries(queryClient, waitFor)
    expect(reads(asked, '/api/models')).toEqual([])
  })

  it('Overview does not probe Track or Docs while the workspace has neither', async () => {
    const asked = open('/overview', ['gateway'])
    await screen.findByText('Products')
    await settleQueries(queryClient, waitFor)
    expect(reads(asked, '/api/track/workspaces')).toEqual([])
    expect(reads(asked, '/api/docs/spaces')).toEqual([])
    expect(screen.queryByText('Issues & workflows')).toBeNull()
    expect(screen.queryByText('Team wiki')).toBeNull()
  })
})

// B61.149 — the BFF's hidden-area gate (apps/bff/areas.go, areaRoutes and agentAreaRoutes): with the area off, each
// of these answers 404 "no such endpoint".
const GATED = [
  /^\/api\/(marketplace|chat|docs|track|scan|routing)\//,
  /^\/api\/(rooms|room-invites|documents|distill|models|wallets\/loans)([/-]|$)/,
  /^\/api\/features\/(stored-answers|tare|cost-optimize-routing|distill-poolable|guardrails)([/-]|$)/,
  /^\/api\/agents\/([^/]+\/)?(loans|scan-watches|prompt-schedules)(\/|$)/,
]

/** A new account as the BFF answers it: no area switched on, and no agent with a card. Returns what answered 404. */
function newAccount(path: string) {
  areaSource.read = () => Promise.resolve([])
  areaSource.initial = []
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const missing: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const route = url.split('?')[0]
    const none = (status: number, body: unknown) => {
      if (status === 404) missing.push(url)
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    }
    if (GATED.some((g) => g.test(route))) return none(404, { error: 'no such endpoint' })
    if (/^\/api\/agents\/[^/]+\/card$/.test(route)) {
      const asked = new Headers(init?.headers).get('X-Talyvor-No-Card') === 'empty'
      return asked ? none(200, { card: null, authorizations: [] }) : none(404, { error: 'economy: this agent has no card' })
    }
    const body = bodyFor(url)
    return body === undefined ? none(404, null) : none(200, body)
  })
  window.history.pushState({}, '', path)
  render(<App />)
  return missing
}

describe('a new account asks for nothing that is not there (B61.149)', () => {
  it('Home makes no request answered 404', async () => {
    const missing = newAccount('/')
    await screen.findByRole('navigation', { name: /sections/i })
    await settleQueries(queryClient, waitFor)
    expect(missing).toEqual([])
  })

  it('an agent’s page makes no request answered 404, and shows no prompt schedules without Chat', async () => {
    const missing = newAccount('/agents/agt_research')
    await screen.findByTestId('agent-page-statement')
    await settleQueries(queryClient, waitFor)
    expect(missing).toEqual([])
    expect(screen.queryByText('Prompt schedules')).toBeNull()
  })
})
