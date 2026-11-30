import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'

// THE JOURNEY, not the links. Someone arrives from talyvor.com (which redirects here), reads the
// page, and has to be able to reach signup — and, before handing over an account, the policies.
//
// ⚠ ASSERTING ARRIVAL, NOT ANCHORS. A test that finds an <a href="/signup"> passes on a page whose
// signup route does not exist, or resolves to the SPA fallback, or renders an error. So each step
// reads the href off the RENDERED page and then drives the real router to it, asserting the
// destination's OWN content — the thing only that screen says.
//
// The page uses plain anchors on purpose (it renders with no router context; see Landing.tsx), so
// the navigation a browser performs is a full page load. Driving the router to the extracted href
// is the faithful test of that: it proves the address the page publishes resolves to a real screen.

function mockBff() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    const json = (b: unknown) =>
      new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } })
    // ⚠ `signup_open` RIDES ON /auth/me AND THERE IS NO /api/signup-open ROUTE. This fixture used
    // to carry an arm for one, returning {signup_open:true} — an arm nothing ever requested,
    // because lib/signupOpen.ts#useSignupProbe fetches /auth/me and nothing else. The arm being
    // dead was not the harm: the /auth/me answer beside it carried no signup_open at all, and
    // signupStateOf maps an absent field to `unknown`, so every test in this file drove the
    // journey through the UNKNOWN state while the fixture declared it OPEN. Measured — with
    // AccessLine's `open` branch replaced by `return null`, Entry.test.tsx went red and all four
    // tests here stayed green. fixtureRouteReality.test.ts is the census that now refuses a
    // fixture arm for a URL the BFF does not mount.
    if (url.startsWith('/auth/me'))
      return json({ mode: 'oidc', authenticated: false, user: null, signup_open: true })
    if (url.startsWith('/api/pricing'))
      return json({
        usd_per_lxc: 0.1,
        min_usd_cents: 1000,
        max_usd_cents: 1_000_000,
        preset_usd_cents: [1000],
        ladders: {
          currencies: ['USD'],
          stablecoin_priced_in: 'USD',
          personal: [{ id: 'personal_solo', name: 'Solo', price_minor: { USD: 0 }, agents: 3, people: 1 }],
          business: [{ id: 'business_studio', name: 'Studio', price_minor: { USD: 1000 }, agents: 3, people: 1 }],
        },
      })
    return new Response('null', { status: 404 })
  })
}

function at(path: string) {
  window.history.pushState({}, '', path)
  return render(<App />)
}

beforeEach(() => {
  queryClient.clear()
  window.history.pushState({}, '', '/')
})
afterEach(() => {
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/')
})

describe('a signed-out visitor arrives from talyvor.com and can act', () => {
  it('lands on the page and is told the product — its agent gets its own card — not a placeholder', async () => {
    mockBff()
    at('/marketing')
    // The claim the page exists to make (B64.1, version 4). If this heading goes, the page has lost its argument.
    expect(await screen.findByRole('heading', { level: 1, name: /your ai agent wants your card\. give it its own\./i })).toBeInTheDocument()
    // And the three steps it promises.
    expect(screen.getByText(/sign up, open an account, give your agent a card\. it pays inside your rules/i)).toBeInTheDocument()
  })

  it('reaches signup — the address it publishes resolves to the real signup screen', async () => {
    mockBff()
    const { unmount } = at('/marketing')
    const cta = (await screen.findAllByRole('link', { name: /open your account/i }))[0]
    const href = cta.getAttribute('href') ?? ''
    expect(href).toBe('/signup')
    unmount()

    mockBff()
    at(href)
    // ARRIVAL: content only the signup screen carries — B61.26, the door (B61.160: Sign up or Log in), with the access
    // line a stranger reads there.
    expect(await screen.findByRole('heading', { name: 'Welcome to Talyvor' })).toBeInTheDocument()
    expect(document.querySelector('[data-access-line]')).not.toBeNull()
  })

  it('reaches privacy before handing over an account', async () => {
    mockBff()
    const { unmount } = at('/marketing')
    const link = (await screen.findAllByRole('link', { name: /^privacy$/i }))[0]
    const href = link.getAttribute('href') ?? ''
    expect(href).toBe('/privacy')
    unmount()

    mockBff()
    at(href)
    expect((await screen.findAllByText(/needs legal review/i)).length).toBeGreaterThan(0)
  })

  it('reaches pricing — the nav names /pricing, and the plans are on the page too', async () => {
    mockBff()
    const { container } = at('/marketing')
    const link = (await screen.findAllByRole('link', { name: /^pricing$/i }))[0]
    // B17.498: the nav is the site's one header (B51.1), so its Pricing is /pricing, as on every public page.
    expect(link.getAttribute('href')).toBe('/pricing')
    // B64.1: version 4 still carries its plans on the page (B64.3 draws them from Lens's plan table).
    const section = container.querySelector('#pricing')
    expect(section).not.toBeNull()
    expect(section).toHaveTextContent('Start free. Seriously.')
    expect(section).toHaveTextContent('Solo')
  })

  it('reaches terms', async () => {
    mockBff()
    const { unmount } = at('/marketing')
    const link = (await screen.findAllByRole('link', { name: /^terms$/i }))[0]
    const href = link.getAttribute('href') ?? ''
    expect(href).toBe('/terms')
    unmount()

    mockBff()
    at(href)
    expect(await screen.findByText(/not money/i)).toBeInTheDocument()
  })
})
