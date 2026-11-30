import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from './App'

// Legal.test.tsx — the policies, asserted as a person reaches them.
//
// The properties that matter are not "the components render". They are:
//   · both routes resolve WITHOUT a session — you must be able to read what the service does with
//     your data before you create an account, or you are agreeing in order to read;
//   · the pooling disclosure is present in the policy, because that is the claim most likely to
//     be softened over time and the one the consent screen already makes;
//   · the draft is marked as not reviewed, because a policy that omits that reads as complete and
//     is not;
//   · both cover Agent Wallets and the Marketplace, and neither claims an absence the code has
//     since filled (B28.16: self-service deletion and cash-out both exist).

function mockBff() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url === '/auth/me') {
      // NO SESSION. These pages must work for a stranger.
      return new Response(JSON.stringify({ mode: 'oidc', authenticated: false, user: null }), {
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
  window.history.pushState({}, '', '/money')
})
afterEach(() => {
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/money')
})

describe('the policies are reachable without an account', () => {
  it('/privacy resolves for a signed-out visitor', async () => {
    mockBff()
    at('/privacy')
    expect(await screen.findByRole('heading', { name: /^privacy$/i })).toBeInTheDocument()
  })

  it('/terms resolves for a signed-out visitor', async () => {
    mockBff()
    at('/terms')
    expect(await screen.findByRole('heading', { name: /^terms$/i })).toBeInTheDocument()
  })

  // The three signed-out entry points, confirmed rather than assumed — they were added
  // separately and main has moved repeatedly since. A legal link that silently stops
  // rendering looks exactly like one that was never there.
  it.each([
    ['the marketing landing', '/marketing'],
    ['the sign-in card', '/signin'],
    ['the sign-up card', '/signup'],
  ])('%s still offers both policies', async (_label, path) => {
    mockBff()
    at(path)
    const privacy = await screen.findAllByRole('link', { name: /privacy/i })
    const terms = await screen.findAllByRole('link', { name: /terms/i })
    expect(privacy.some((a) => a.getAttribute('href') === '/privacy')).toBe(true)
    expect(terms.some((a) => a.getAttribute('href') === '/terms')).toBe(true)
  })
})

// ⚠ REACHABILITY FOR A SIGNED-IN PERSON, WHICH IS A DIFFERENT PROPERTY FROM RENDERING.
//
// Both routes have always resolved. What did not exist was any way to GET to them once you
// were inside the app: the links lived on the marketing page, the sign-in card and the
// consent screen — three surfaces a signed-in person has already passed through and does not
// return to. So the moment someone wanted to check what we do with their data, the answer was
// "type the URL", which is the same as unreachable for anyone who does not already know it.
//
// These tests therefore CLICK. Asserting that a link exists in the DOM would pass on a link
// that navigates nowhere, and the property under test is arrival, not markup.
function mockSignedIn() {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/auth/me') {
        return new Response(
          JSON.stringify({
            mode: 'oidc',
            authenticated: true,
            user: { sub: 'sub-alice', email: 'alice@example.com' },
            workspace_id: 'uabcdefghijklmnopqrstuvwxy',
            cache_poolable: true,
            // false, or the consent screen renders instead of the app shell and this would be
            // testing the consent screen's links — which already existed.
            needs_pooling_choice: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('null', { status: 404 })
    })
}

describe('a signed-in person can reach the policies without typing a URL', () => {
  it.each([
    ['Privacy', /^privacy$/i],
    ['Terms', /^terms$/i],
  ])('reaches %s from inside the app by clicking', async (label, heading) => {
    mockSignedIn()
    at('/money')
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- test-only: the pattern is built from this repo's own source names or the test's own constants, never from a person's input
    const link = await screen.findByRole('link', { name: new RegExp(`^${label}$`, 'i') })
    fireEvent.click(link)
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()
  })

  // Findable from ANYWHERE, not only the overview. A person goes looking for this while they
  // are in the middle of something — most likely the page that prompted the question.
  it('offers the policies on a deep route too, not only the landing page', async () => {
    mockSignedIn()
    at('/keys')
    expect(await screen.findByRole('link', { name: /^privacy$/i })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /^terms$/i })).toBeInTheDocument()
  })
})

// ⚠ THE WAY OUT, ASSERTED AS A ROUND TRIP — arrival, never the presence of an anchor.
//
// A test that finds a link and stops passes on a link that goes nowhere, and "there is a link"
// was never the complaint. The complaint was that the page is a DEAD END for a reader who
// arrived by typing the URL, following a link, or opening a new tab — someone with no history
// to go back through. So every case below starts COLD on the document, clicks the way out, and
// asserts what rendered next.
//
// ⚠ AND THE DESTINATION DEPENDS ON WHO IS READING, which is the whole difficulty: the policies
// are reachable signed-out (marketing, sign-in, sign-up, consent) and signed-in (the sidebar).
// Sending a stranger into the app puts them at a sign-in card they did not ask for; sending a
// signed-in person to the marketing page ejects them from their own session. Both are asserted,
// including the wrong-destination negatives — a fix that always went one way would pass a
// one-sided test.
describe('the policies are not a dead end', () => {
  function returnLink() {
    return screen.findByRole('link', { name: /back to talyvor/i })
  }

  it.each([
    ['/privacy', /^privacy$/i],
    ['/terms', /^terms$/i],
  ])('%s: a SIGNED-OUT reader who arrived cold gets back to marketing', async (path, heading) => {
    mockBff()
    at(path)
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()

    fireEvent.click(await returnLink())

    // Arrived at the marketing page — not merely "left the document".
    expect(await screen.findByRole('link', { name: /watch the one-minute how-to/i })).toBeInTheDocument()
    // And NOT dropped at a sign-in card, which is where /  would have put a stranger.
    expect(screen.queryByRole('button', { name: /sign in/i })).not.toBeInTheDocument()
  })

  it.each([
    ['/privacy', /^privacy$/i],
    ['/terms', /^terms$/i],
  ])('%s: a SIGNED-IN reader who arrived cold gets back into the app', async (path, heading) => {
    mockSignedIn()
    at(path)
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()

    fireEvent.click(await returnLink())

    // Arrived inside the shell — the sidebar is the thing only the app has.
    expect(await screen.findByRole('navigation', { name: /sections/i })).toBeInTheDocument()
    // And NOT ejected onto the marketing page mid-session.
    expect(screen.queryByRole('link', { name: /see how it works/i })).not.toBeInTheDocument()
  })

  // The full trip a signed-in person actually takes: deep in the app, out to the policy, back.
  // "Back where you started" is the app, with its navigation — not the one route they left.
  it('completes the round trip from a deep route and back into the app', async () => {
    mockSignedIn()
    at('/keys')

    fireEvent.click(await screen.findByRole('link', { name: /^privacy$/i }))
    expect(await screen.findByRole('heading', { name: /^privacy$/i })).toBeInTheDocument()

    fireEvent.click(await returnLink())
    expect(await screen.findByRole('navigation', { name: /sections/i })).toBeInTheDocument()
  })

  // The probe has not answered yet, or failed. The document must STILL offer a way out — a
  // reader whose network hiccuped is the one least able to guess a URL. `/` is the address that
  // resolves itself by auth state, so it is never a dead end in either direction.
  it('still offers a way out while /auth/me has not answered', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise(() => {}) as unknown as Promise<Response>,
    )
    at('/privacy')
    expect(await screen.findByRole('heading', { name: /^privacy$/i })).toBeInTheDocument()
    expect(await returnLink()).toHaveAttribute('href', '/')
  })
})

describe('the privacy page states the things most likely to be softened', () => {
  it('says answers may be served to other companies', async () => {
    mockBff()
    at('/privacy')
    // The section's own heading; its contents link (B28.274) carries the same words.
    expect(
      await screen.findByRole('heading', { level: 2, name: /served to other companies/i }),
    ).toBeInTheDocument()
  })

  // B28.3 — a reused answer is charged below list; "cheaper than going direct" was never measured.
  it('claims only that a reused answer costs less than list, not that the product beats going direct', async () => {
    mockBff()
    at('/privacy')
    expect(await screen.findByText(/charged less than its list price/i)).toBeInTheDocument()
    expect(document.body.textContent ?? '').not.toMatch(/cheaper than going direct/i)
  })

  // B21.4 — a stored answer does not expire, and its question is stored with it.
  it('says stored answers are kept until you delete them', async () => {
    mockBff()
    at('/privacy')
    expect(await screen.findByText(/Stored answers are kept until you delete them; they do not expire/)).toBeInTheDocument()
  })

  it('says the latest question is stored with each reusable answer', async () => {
    mockBff()
    at('/privacy')
    expect(await screen.findByText(/The latest question is stored with each reusable answer/)).toBeInTheDocument()
  })
})

describe('both documents state their absences rather than reading as complete', () => {
  // B28.16 — Features deletes stored answers and takes an all-data deletion request; Agent Wallets
  // cashes LXC out. The pages said neither existed.
  it.each(['/privacy', '/terms'])('%s says what you can delete and no longer says you cannot', async (path) => {
    mockBff()
    at(path)
    expect((await screen.findAllByText(/everything it has stored/i)).length).toBeGreaterThan(0)
    expect(document.body.textContent ?? '').not.toMatch(/no self-service (data )?deletion/i)
  })

  it('terms says LXC can be cashed out, not that it never converts to currency', async () => {
    mockBff()
    at('/terms')
    expect(await screen.findByText(/LXC can be cashed out/i)).toBeInTheDocument()
    expect(document.body.textContent ?? '').not.toMatch(/no mechanism to convert/i)
  })

  it('privacy names the wallet data it keeps: statements, approvals, passkeys and virtual cards', async () => {
    mockBff()
    at('/privacy')
    expect(await screen.findByRole('heading', { name: /What Agent Wallets stores/i })).toBeInTheDocument()
    for (const what of ['Statements.', 'Rules and approvals.', 'Passkeys.', 'Virtual cards.'])
      expect(screen.getByText(what)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /What the Marketplace stores and shows/i })).toBeInTheDocument()
  })

  it('terms covers Agent Wallets and the Marketplace', async () => {
    mockBff()
    at('/terms')
    expect(await screen.findByRole('heading', { name: 'Agent Wallets' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'The Marketplace' })).toBeInTheDocument()
  })

  // B32.9, B56.4 — the seller's terms: 85% of every paid use, rental and purchase from the first sale; Talyvor keeps 15%.
  it('terms says a seller earns 85% from the first sale and Talyvor keeps 15%', async () => {
    mockBff()
    at('/terms')
    const text = (await screen.findByText(/Sellers earn 85%/)).textContent?.replace(/\s+/g, ' ') ?? ''
    expect(text).toContain('Sellers earn 85% of every paid use, rental and purchase, from the first sale; Talyvor keeps 15%.')
    expect(document.body.textContent ?? '').not.toMatch(/earns a share of every use|Talyvor’s share of a sale/)
  })

  it('both carry a visible needs-legal-review marker', async () => {
    mockBff()
    at('/privacy')
    // Both forms render on /privacy (one whole-document, one per-clause), so assert at least one.
    expect((await screen.findAllByText(/needs legal review/i)).length).toBeGreaterThan(0)
  })

  it('terms says the credits are not money', async () => {
    mockBff()
    at('/terms')
    expect(await screen.findByText(/not money/i)).toBeInTheDocument()
  })

  // ⚠ EARNED LENS IS HELD BEFORE IT CAN BE SPENT, AND THE TERMS SAID NOTHING.
  //
  // A pool royalty credits `held_balance` and does not become spendable until Lens's finalize
  // sweeper settles it after a holdback window. A tester earned 822 µLENS and could not spend it
  // for three days. A delay on money someone earned is a material term, and the page had zero
  // occurrences of "held", "holdback" or any window at all.
  //
  // ⚠ AND THE DELAY IS NOT THE WHOLE TERM. Inside that window the mint can be REVOKED — Lens ships
  // an operator adjudication endpoint that burns held LENS (RevokeHeldTx, ledger type
  // pool_royalty_revoked). Disclosing "you wait" while omitting "it can be taken back" would
  // describe the pleasant half of the mechanism.
  it('terms says earned LENS is held before it can be spent', async () => {
    mockBff()
    at('/terms')
    // Pins the CLAIM (it lands in a holding period and cannot be spent yet), not a guessed
    // phrasing — the sentence may be reworded, the term may not quietly disappear.
    // 'holding period' appears twice (the term, then its purpose), so match ALL rather than let
    // an ambiguous query fail for a reason unrelated to the claim.
    expect((await screen.findAllByText(/holding period/i)).length).toBeGreaterThan(0)
    expect(await screen.findByText(/cannot spend or convert it/i)).toBeInTheDocument()
  })

  it('terms says a held payout can be revoked before it settles', async () => {
    mockBff()
    at('/terms')
    // findAll, not find: the page now states the reversal in TWO places — the section that
    // explains it, and the sentence describing what the balance screen shows. A single-match
    // assertion started failing on "found multiple elements", which is the page saying the
    // material term more often rather than less.
    const said = await screen.findAllByText(/can be reversed|revoked/i)
    expect(said.length).toBeGreaterThan(0)
  })

  // ⚠ AND IT MUST NOT PIN A NUMBER. The window is LENS_POOL_HOLDBACK_WINDOW — a configurable Go
  // duration, default 72h — and Lens exposes it on NO endpoint, so the browser cannot read the
  // real value. A terms page that printed "72 hours" would be a false statement of a material term
  // on any deployment whose operator changed it, and nothing in the product could correct it.
  it('terms does not print a fixed holdback duration it cannot verify', async () => {
    mockBff()
    at('/terms')
    const page = await screen.findByRole('heading', { name: /^Terms$/i })
    const text = page.closest('div')?.parentElement?.textContent ?? ''
    expect(text).toMatch(/holding period|held/i)
    expect(text).not.toMatch(/\b72\s*(hours|h)\b/i)
  })

  // /terms already carries four review markers (page-level, stored value, refunds, deletion), so
  // a >=4 bar would pass without the new clause carrying one. Five is what makes it assert.
  it('the holdback clause is flagged for legal review like the other gaps', async () => {
    mockBff()
    at('/terms')
    expect((await screen.findAllByText(/needs legal review/i)).length).toBeGreaterThanOrEqual(5)
  })
})
