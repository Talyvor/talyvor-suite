import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { queryClient } from './App'

// FirstRunGaps.test.tsx — three gaps a trial user hits, pinned by what they SEE.
//
// Each is asserted through the rendered app at a URL, not against a component's props: the
// question in every case is "what does a person arriving here get", and a component test can
// pass while the route that reaches it does not exist.
//
//  1. THE MARKETING PAGE OFFERS A ROUTE IN. Its only action was a mailto:, which is the weakest
//     link on a page for a product with a working checkout.
//  2. A FIRST-TIME USER REACHES SETUP WITHOUT HAVING TO FIND IT. Setup existed as a page nobody
//     was routed to — the instructions for using the product, behind a nav item.
//  3. /specimen DOES NOT RESOLVE. The internal component gallery was unlinked but routable.

function mockBff(opts: { needsChoice?: boolean; signupOpen?: boolean; agents?: object[]; unnamed?: boolean } = {}) {
  // The choice is asked once: after the pooling write, /auth/me stops asking, as the BFF does.
  let chosen = false
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url === '/auth/me') {
      return new Response(
        JSON.stringify({
          mode: 'oidc',
          authenticated: true,
          user: { sub: 'sub-new', email: 'new@example.com' },
          workspace_id: 'uabcdefghijklmnopqrstuvwxy',
          cache_poolable: true,
          needs_pooling_choice: (opts.needsChoice ?? false) && !chosen,
          // Whether a stranger may sign up unattended. Omitted unless a case states it, so the
          // default path exercises the UNKNOWN branch — the one a stale BFF actually produces.
          ...(opts.signupOpen === undefined ? {} : { signup_open: opts.signupOpen }),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === '/api/pooling') {
      chosen = true
      // The decline write. Without this the choice fails, onDone never runs, and the redirect
      // under test never fires — the test would fail for a reason unrelated to routing.
      return new Response(JSON.stringify({ cache_poolable: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === '/api/agents') {
      // A workspace this login just created: nothing in it, no agents (Lens economy.AgentBook).
      return new Response(
        JSON.stringify({ workspace_balance_ulxc: 0, allocated_ulxc: 0, unallocated_ulxc: 0, spent_ulxc: 0, agents: opts.agents ?? [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === '/api/workspace/name') {
      // Lens names a workspace by its id until someone names it (B55.39); a case about a new workspace says so.
      return new Response(JSON.stringify({ id: 'uabcdefghijklmnopqrstuvwxy', name: opts.unnamed ? 'uabcdefghijklmnopqrstuvwxy' : 'New team' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response('null', { status: 404 })
  })
}

function at(path: string) {
  window.history.pushState({}, '', path)
  return render(<App />)
}

beforeEach(() => {
  queryClient.clear()
  sessionStorage.clear()
  window.history.pushState({}, '', '/money')
})
afterEach(() => {
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/money')
})

// ─── 1. the marketing page offers a route into the app ──────────────────────

describe('the marketing page offers a way in', () => {
  it('has a primary action that reaches the signup page, not only an email link', async () => {
    mockBff()
    at('/marketing')
    // B64.1: version 4's "Open your account" and "Open an account" are the way in, and every one goes to /signup: a stranger
    // is told what this is and what happens next BEFORE the door. A mailto: or an in-app path is not a way in for someone with no session.
    const ctas = await screen.findAllByRole('link', { name: /open (your|an) account/i })
    expect(ctas.length).toBeGreaterThanOrEqual(4)
    expect(new Set(ctas.map((a) => a.getAttribute('href')))).toEqual(new Set(['/signup']))
  })

  // THE PREMISE OF THIS TEST CHANGED, so the test changed with it rather than being deleted.
  //
  // It used to assert that NO self-serve promise ever appears, on the grounds that "the Google
  // app is in Testing mode, so a person not on the test-user list hits a wall at the IdP". That
  // was inferred from config and never checked. The wall is OURS: OIDC_ALLOWED_EMAILS. So the
  // guard worth keeping is not "never promise" — it is "the promise must track the gate",
  // asserted in BOTH directions. B64.1: version 4's promise is its "Early access is open" chip.
  it('promises self-serve signup only when the gate actually allows it', async () => {
    mockBff({ signupOpen: false })
    at('/marketing')
    await screen.findAllByRole('link', { name: /open your account/i })
    // The answer is read, then nothing is said: the open case below is this one's positive control.
    await waitFor(() => expect(vi.mocked(globalThis.fetch).mock.calls.some(([u]) => String(u) === '/auth/me')).toBe(true))
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(screen.queryByText(/early access is open/i)).toBeNull()
  })

  it('says a stranger can just start, once the gate is open', async () => {
    mockBff({ signupOpen: true })
    at('/marketing')
    await screen.findAllByRole('link', { name: /open your account/i })
    expect(await screen.findByText(/early access is open/i)).toBeInTheDocument()
  })

  it('claims NOTHING about access while the answer is unknown', async () => {
    // An older BFF, or one that could not be reached. Guessing "closed" turns away someone who
    // could have signed up; guessing "open" walks them into a refusal. Neither is printed.
    mockBff()
    at('/marketing')
    await screen.findAllByRole('link', { name: /open your account/i })
    expect(screen.queryByText(/early access is open/i)).toBeNull()
  })
})

// ─── 2. a first-time user reaches Setup ─────────────────────────────────────

describe('first run opens Chats, with Home’s onboarding on Money (B68.7)', () => {
  it('a new workspace lands on its first page, /welcome, with no consent page — and Chats is one link away', async () => {
    mockBff({ needsChoice: true, unnamed: true })
    at('/ledger')
    // B28.8 — nothing blocks: the login that created the workspace is routed once to Home, and B57.50 — while its name is
    // still its id, the shell sends it on to /welcome, which names it. AuthGate does not send it back.
    await waitFor(() => {
      expect(window.location.pathname).toBe('/welcome')
    })
    expect(await screen.findByTestId('welcome-name')).toBeInTheDocument()
    expect(screen.queryByText(/Share your answers, and earn from them/i)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to Chats' })).toHaveAttribute('href', '/chats')
    expect(window.location.pathname).toBe('/welcome')
  })

  // B68.7 — the login that created the workspace is sent to `/`, the first screen, which is Chats now; Home's onboarding
  // is on Money, the rail's next entry.
  it('a named workspace with no agents lands on Chats, Money is onboarding one link away — and so is Setup', async () => {
    mockBff({ needsChoice: true })
    at('/ledger')
    await waitFor(() => {
      expect(window.location.pathname).toBe('/chats')
    })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Chats')
    const nav = within(screen.getByRole('navigation', { name: /sections/i }))
    // B61.3: Setup is Settings' Developers row, and Settings is the sidebar's.
    expect(nav.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
    fireEvent.click(nav.getByRole('link', { name: 'Money' }))
    expect(await screen.findByTestId('home-onboarding')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/money')
  })

  it('B61.141 — once landed on Chats, a refresh or a typed address on the same sign-in stays on that screen', async () => {
    // The BFF keeps needs_pooling_choice true for the whole session that created the workspace, and every page load
    // mounts the gate afresh: it sent each one of them to Home.
    mockBff({ needsChoice: true })
    const first = at('/ledger')
    await waitFor(() => expect(window.location.pathname).toBe('/chats'))
    first.unmount()
    // B68.7 — /agents is no page of its own now (it opens Chats with the Agents filter), so a typed address is /cards.
    for (const path of ['/cards', '/statements', '/money/wallets']) {
      queryClient.clear()
      const load = at(path)
      await screen.findByRole('navigation', { name: /sections/i })
      await waitFor(() => expect(vi.mocked(globalThis.fetch).mock.calls.some(([u]) => String(u) === '/auth/me')).toBe(true))
      await act(() => new Promise((r) => setTimeout(r, 50)))
      expect(window.location.pathname).toBe(path)
      load.unmount()
    }
  })

  it('does NOT trap them there — the whole app is reachable from Setup', async () => {
    mockBff()
    at('/setup')
    // Setup renders inside the normal shell, so every nav destination is one click away. A
    // first-run step with no way past is worse than no step at all: this asserts the nav is
    // present, not merely that Setup rendered.
    //
    // ⚠ SCOPED TO THE NAV, and it is not decoration. Setup's prose carries its own
    // `<Link to="/ledger">ledger</Link>`, so once the sidebar rows became links too (they were
    // `<button>`s — ConsoleNavLinks.test.tsx) an unscoped `/^ledger$/i` matched both. The claim
    // here is about the NAVIGATION, so it is now asked of the navigation.
    const nav = within(await screen.findByRole('navigation', { name: /sections/i }))
    // B68.7 — the rail of four.
    expect(nav.getByRole('link', { name: /^chats/i })).toHaveAttribute('href', '/chats')
    expect(nav.getByRole('link', { name: /^money$/i })).toHaveAttribute('href', '/money')
    expect(nav.getByRole('link', { name: /^cards$/i })).toHaveAttribute('href', '/cards')
    // B61.3 — Developers is a row of Settings, and the Settings row is marked here.
    expect(nav.getByRole('link', { name: /^settings$/i })).toHaveAttribute('aria-current', 'page')
  })

  it('a new workspace that Lens gave "My first agent" is asked its name, and the sidebar never shows its id', async () => {
    // B55.39 — Lens makes the first agent at sign-up, so the book is not empty and the onboarding card never shows.
    // B57.50 — it is asked on /welcome first; Go to Chats, still unnamed, and Home asks again while the sidebar says "Your workspace".
    // B68.7 — Go to Chats opens Chats, the first screen; Home is Money, where the name is asked again.
    mockBff({ needsChoice: true, unnamed: true, agents: [{ id: 'agt_first', name: 'My first agent', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-11-06T09:00:00Z' }] })
    at('/money')
    await waitFor(() => expect(window.location.pathname).toBe('/welcome'))
    expect(await screen.findByTestId('welcome-name')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Go to Chats' }))
    expect(await screen.findByTestId('sidebar-workspace-name')).toHaveTextContent('Your workspace')
    await waitFor(() => expect(window.location.pathname).toBe('/chats'))
    expect(screen.queryByText('uabcdefghijklmnopqrstuvwxy')).not.toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('navigation', { name: /sections/i })).getByRole('link', { name: 'Money' }))
    expect(await screen.findByTestId('name-workspace')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/money')
    expect(screen.queryByText('uabcdefghijklmnopqrstuvwxy')).not.toBeInTheDocument()
  })

  it('a returning user is not sent to Setup again', async () => {
    mockBff({ needsChoice: false })
    at('/')
    // needs_pooling_choice is false on every login after the one that created the workspace,
    // so the redirect must not fire. Landing a returning user on Setup every time would be a
    // different kind of broken.
    // B68.7 — `/` is the first screen, Chats.
    await screen.findByRole('link', { name: /^money$/i })
    await waitFor(() => expect(window.location.pathname).toBe('/chats'))
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(window.location.pathname).toBe('/chats')
  })
})

// ─── 3. /specimen is gone ───────────────────────────────────────────────────

describe('the /specimen gallery is gone', () => {
  it('does not resolve at its old URL', async () => {
    mockBff()
    at('/specimen')
    // Same treatment as /admin: the catch-all answers honestly rather than rendering a blank
    // shell. A silent empty content area says nothing true about what happened.
    expect(await screen.findByText(/Nothing at this address/)).toBeInTheDocument()
  })

  it('is not in the nav', async () => {
    mockBff()
    at('/money')
    // ⚠ `link`, NOT `button`: sidebar destinations are `<a href>` now (ConsoleNavLinks.test.tsx).
    // As `button` the second line would be constant-true — no nav row carries that role any more,
    // so a /specimen row restored tomorrow would be a link and would slip past this.
    await screen.findByRole('link', { name: /^money$/i })
    expect(screen.queryByRole('link', { name: /^specimen$/i })).toBeNull()
  })
})
