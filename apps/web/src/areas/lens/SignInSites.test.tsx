import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SignInSitesScreen, TEST_ONLY } from './SignInSites'

// B68.89 — Settings › Sign in with Talyvor, driven at the wire against a BFF that keeps what it is told (Lens B68.58):
// the form registers a test site and lists it, says test addresses only while real sites are off, and removes it.

afterEach(() => vi.restoreAllMocks())

function mockBFF() {
  let sites: Array<Record<string, unknown>> = []
  const writes: Array<{ url: string; method: string; body: unknown }> = []
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    if (method !== 'GET') writes.push({ url, method, body })
    if (url === '/api/signin-sites' && method === 'GET') return json({ sites, real_sites: false })
    if (url === '/api/signin-sites' && method === 'POST') {
      const { name, logo_url, redirect_uris } = body as { name: string; logo_url: string; redirect_uris: string[] }
      if (redirect_uris.some((u) => !new URL(u).hostname.endsWith('.test'))) {
        return json({ error: 'economy: Sign in with Talyvor works only for test sites for now' }, 403)
      }
      sites = [{ client_id: 'sis_1', name, logo_url, redirect_uris, test: true, created_at: '2026-12-14T08:00:00Z' }]
      return json(sites[0], 201)
    }
    if (url === '/api/signin-sites/sis_1' && method === 'DELETE') {
      sites = []
      return new Response(null, { status: 204 })
    }
    return json({ error: 'not found' }, 404)
  })
  return writes
}

describe('Sign in with Talyvor sites in Settings', () => {
  it('registers a test site, lists it and removes it', async () => {
    const writes = mockBFF()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SignInSitesScreen />
      </QueryClientProvider>,
    )
    await screen.findByText(/No sites yet/)
    expect(screen.getByTestId('signin-sites-test-only')).toHaveTextContent(TEST_ONLY)

    fireEvent.change(screen.getByRole('textbox', { name: 'Site name' }), { target: { value: 'Shop' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Logo address' }), { target: { value: 'https://shop.test/logo.png' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Addresses to return to' }), { target: { value: 'https://real.com/cb' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add site' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign in with Talyvor works only for test sites for now.')

    fireEvent.change(screen.getByRole('textbox', { name: 'Addresses to return to' }), { target: { value: 'https://shop.test/cb https://shop.test/cb2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add site' }))
    const row = await screen.findByTestId('signin-site')
    expect(within(row).getByText('Shop')).toBeInTheDocument()
    expect(within(row).getByText('sis_1')).toBeInTheDocument()
    expect(within(row).getByText('https://shop.test/cb2')).toBeInTheDocument()
    expect(within(row).getByText('Test')).toBeInTheDocument()
    expect(writes[1]).toEqual({
      url: '/api/signin-sites',
      method: 'POST',
      body: { name: 'Shop', logo_url: 'https://shop.test/logo.png', redirect_uris: ['https://shop.test/cb', 'https://shop.test/cb2'] },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Remove Shop' }))
    await screen.findByText(/No sites yet/)
    expect(writes.map((w) => `${w.method} ${w.url}`)).toEqual(['POST /api/signin-sites', 'POST /api/signin-sites', 'DELETE /api/signin-sites/sis_1'])
  })
})
