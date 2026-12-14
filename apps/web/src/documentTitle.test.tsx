import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App, CONSOLE_ROUTES, queryClient } from './App'
import { BRAND, HOME_TITLE, documentTitle } from './documentTitle'
import { tokens } from '@talyvor/ui'

/**
 * THE BROWSER TAB NAMED NO PAGE — ON EVERY ADDRESS THE SUITE HAS.
 *
 * ── WHAT WAS MEASURED, AT `d26f9ad`, WITH EVERY GATE GREEN ───────────────────────────
 *
 * A throwaway probe drove the real `<App />` to 23 addresses and recorded, for each, the string
 * the banner paints and the value of `document.title`. The banner was right 23 times out of 23.
 * `document.title` was written ZERO times out of 23 — the probe set a sentinel before every
 * navigation and read the same sentinel back after every one:
 *
 *   /              banner "Overview"          document.title UNWRITTEN
 *   /ledger        banner "Ledger"            document.title UNWRITTEN
 *   /billing…      banner "Billing"           document.title UNWRITTEN
 *   … 12 console pages, 2 deep splat addresses, 3 not-founds, 6 public pages, all UNWRITTEN.
 *
 * And on the SHIPPED artifact rather than in jsdom: `apps/web/dist/assets/index-*.js` contains
 * `document.title` 0 times, with `Talyvor` and `Not found` present in the same file as the
 * positive control that the grep read the bundle at all. So the only title this product has ever
 * had is the ONE STATIC STRING in `index.html`, `Talyvor Suite`, and a single-page app never
 * re-reads that. Every tab, every bookmark, every history entry, and every screen reader
 * announcing a route change gets the same five syllables for all 23 states.
 *
 * ⚠ THIS IS `ConsoleTitle.test.tsx`'s DEFECT ONE CONSUMER OUT. That file exists because two
 * tables of paths had to agree and nothing asked whether they did; its fix made the BANNER name
 * the page you are on, and its own prose says why that matters — "to a screen reader arriving at
 * the banner landmark, it IS the page". The document has the same job for the browser, and it
 * was never wired to the answer the product already computes. A curated instrument guards what
 * it lists: ConsoleTitle reads `getByRole('banner')` and nothing reads `document`.
 *
 * ── WHERE THE FORMAT COMES FROM, MEASURED RATHER THAN CHOSEN ─────────────────────────
 *
 * The item is "suite redesign to the WEBSITE language", so the shape is the website's, fetched
 * 2026-08-10 from the live marketing site:
 *
 *   https://talyvor.higgsfield.app/pricing      <title>Pricing | TALYVOR</title>
 *   https://talyvor.higgsfield.app/economy      <title>The economy | TALYVOR</title>
 *   https://talyvor.higgsfield.app/attribution  <title>Attribution | TALYVOR</title>
 *   https://talyvor.higgsfield.app/self-host    <title>Self-host | TALYVOR</title>
 *   https://talyvor.higgsfield.app/             <title>TALYVOR: the AI development suite …</title>
 *
 * `<page> | <brand>`, and the FRONT DOOR carries the brand alone. Both halves are copied here.
 * The brand string is not the site's `TALYVOR` but this app's own shipped `<title>` — asserted
 * against `index.html` below, so the cold-load default and this module cannot drift.
 *
 * ⚠ NO PAGE NAME IS INVENTED. Every name below is a string the product already paints:
 * the twelve console names come from `CONSOLE_ROUTES`, the same table the banner reads (so the
 * tab and the header cannot disagree — asserted, not assumed); `Not found` is `NOT_FOUND_TITLE`;
 * `Privacy` and `Terms` are those pages' own `<h1>`; `Sign in` and `Create a workspace` are the
 * labels the product writes on its own links to `/signin` and `/signup` (areas/auth/Entry.tsx);
 * `Share your answers, and earn from them` is the consent screen's own `CardHeader`. `/marketing/*` takes
 * the brand alone because it IS the front door, which is what the website does with its own.
 *
 * ⚠ AND THE SENTINEL IS LOAD-BEARING. `document.title` is one property of one jsdom document
 * that every test in this file shares, so a case that writes nothing passes on the PREVIOUS
 * case's title. Every case below overwrites it with a string no assertion accepts first.
 */

const SENTINEL = '<<< nothing wrote a title >>>'

function mockBff(me: Record<string, unknown>) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url === '/auth/me') {
      return new Response(JSON.stringify(me), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    // B53.12 — /money/card sends the person to Spending while Lens's physical-card switch is off (404), so its title is
    // read with the switch on, as ConsoleTitle.test.tsx reads it.
    if (url === '/api/money/physical-cards') return new Response(JSON.stringify({ cards: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    return new Response('null', { status: 404 })
  })
}

/** Loopback dev: the gate passes straight through, so the console pages actually render. */
const PASSES_THROUGH = { mode: 'disabled', authenticated: false, user: null }
const SIGNED_OUT = { mode: 'oidc', authenticated: false, user: null }
const NEEDS_POOLING = {
  mode: 'oidc',
  authenticated: true,
  user: { email: 'a@b.c' },
  needs_pooling_choice: true,
}

beforeEach(() => {
  document.title = SENTINEL
  // ⚠ LOAD-BEARING, AND IT CAUGHT ITSELF. `queryClient` is a module singleton with
  // `staleTime: 60_000` on `['auth-me']`, so without this the first mock in the file answers
  // every later case: the two gate cases below rendered the CONSOLE and titled "Ledger" and
  // "Overview". They failed only because they pin the exact string — a case asserting merely
  // "something was written" would have been green while exercising the wrong screen.
  queryClient.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/')
})

/** Render at an address and wait for the settled paint. Public routes have no nav landmark, so
 *  this waits on the body having content rather than on a console-only element. */
async function at(address: string) {
  window.history.pushState({}, '', address)
  render(<App />)
  await waitFor(() => expect(document.body.textContent ?? '').not.toBe(''))
}

const addressOf = (routePath: string) => routePath.replace(/\/\*$/, '')

/**
 * ⚠ WHAT IS DELIBERATELY *NOT* ASSERTED HERE, AND WHY. An earlier draft also checked that the
 * document title's page half EQUALS the string `getByRole('banner')` paints. It cannot fail:
 * `AppShell` computes `page` once and hands the same value to both, and any mutation that makes
 * the banner say something else is caught by `ConsoleTitle.test.tsx`, which pins the banner for
 * this exact address set. An invariant held twice cannot be breached by a control that only one
 * of the two guards can see, so the copy is gone rather than kept as decoration. The agreement
 * is STRUCTURAL — one expression, two consumers — and App.tsx says so at the call site.
 */

/** EVERY CONSOLE PAGE'S NAME, AS A LITERAL, keyed by the `<Route path>` string. Pinned rather
 *  than read from `CONSOLE_ROUTES`: driving the loop off the table is what audits a NEW page
 *  automatically, and it is also what would let a renamed page rename its own expectation. */
const PINNED_CONSOLE: Readonly<Record<string, string>> = {
  // B68.7 — the first screen is Chats, and `/` only sends a person on to it; the wallet home is Money, one address over.
  '/': 'Chats',
  '/chats': 'Chats',
  '/chats/agent/:id': 'Chats', // B68.11: the agent card, in the right panel over Chats
  '/money': 'Money',
  '/overview': 'Overview',
  '/ledger': 'Ledger',
  '/chat': 'Chat',
  '/chat/help': 'How to use Chat',
  // B28.369 — compare models side by side.
  '/chat/compare': 'Compare models',
  '/chat/instructions': 'Custom instructions',
  '/chat/prompts': 'Prompts',
  '/chat/scheduled': 'Scheduled prompts',
  '/chat/memory': 'Memory',
  '/chat/files': 'Files',
  '/chat/connectors': 'Connectors',
  '/rooms/*': 'Rooms',
  // B28.10 — Earnings became Royalties, under Statements; /earnings redirects to it.
  '/statements/royalties': 'Royalties',
  '/billing': 'Plan',
  '/plans': 'Plan',
  '/billing/success': 'Billing',
  '/billing/cancel': 'Billing',
  '/keys': 'API keys',
  // B68.7 — /agents opens Chats with the Agents filter; an agent's own page is still Agents.
  '/agents': 'Chats',
  '/agents/:id': 'Agents',
  '/agents/:id/rules': 'Agents',
  // B28.7 — the wallet's own destinations in the sidebar.
  // B68.7 — /approvals opens Chats, which leads with what waits for your yes; /pay opens Pay under Money.
  '/approvals': 'Chats',
  '/pay': 'Pay',
  '/statements': 'Statements',
  '/marketplace/*': 'Marketplace',
  '/setup': 'Connect an agent',
  '/spend': 'Spend and routing',
  '/members': 'Members',
  '/join': 'Join a workspace',
  '/operator': 'Operator',
  '/operator/tax': 'Tax',
  '/operator/compliance': 'Compliance',
  '/settings': 'Settings',
  '/settings/devices': 'Approvals and devices',
  '/settings/security': 'Security',
  '/settings/profile': 'Profile',
  '/settings/privacy': 'Who can read what',
  '/settings/my-code': 'My code',
  '/settings/another-computer': 'Open on another computer',
  '/settings/sites': 'Sign in with Talyvor',
  '/settings/travellers': 'Traveller details',
  '/settings/verification': 'Verification',
  '/settings/payout-details': 'Payout details',
  '/settings/terms': 'Capability terms',
  '/settings/webhooks': 'Webhooks',
  '/settings/wallet-webhooks': 'Wallet webhooks',
  '/settings/email-branding': 'Email branding',
  '/settings/connect': 'Connect your AI',
  '/settings/company': 'Company details',
  '/settings/team': 'Team and roles',
  '/cards': 'Cards',
  '/settings/help': 'Help and complaints',
  '/settings/close': 'Close this account',
  '/settings/data': 'Your data',
  '/money/invoices': 'Invoices',
  '/money/pay': 'Pay',
  '/money/wallets': 'Wallets',
  '/money/pay/standing-orders': 'Standing orders',
  '/money/pay/mandates': 'Mandates',
  '/money/pay/bulk-payouts': 'Bulk payouts',
  '/money/pay/instant-transfer': 'Instant transfer',
  '/money/pay/instant-transfer/:id': 'Instant transfer',
  '/activity': 'Activity',
  '/activity/:account/:entry': 'Activity',
  '/money/pay/bills': 'Bills you received',
  '/money/subscriptions': 'Subscriptions',
  '/money/budgets': 'Budgets',
  '/scan/reports': 'Scan reports',
  '/scan/reports/:id': 'Scan report',
  '/scan/agents': 'Scan agents',
  '/scan/track-record': 'Track record',
  '/money/spending': 'Spending',
  '/money/card': 'Talyvor Card',
  '/approve/:id': 'Approve payments',
  '/money/plans/:id': 'Sign recurring payments',
  '/features': 'Gateway features',
  '/features/try/tare': 'Try Tare',
  '/features/try/conversion': 'Try document conversion',
  '/track/*': 'Track',
  '/docs/*': 'Docs',
}

/** Addresses with no page — the exact set `ConsoleTitle.test.tsx` proved the banner names
 *  truthfully. The tab has to say the same thing. */
const NO_SUCH_PAGE = ['/admin', '/specimen', '/nonesuch', '/keys/extra', '/billingx', '/docs-old']

/** sha256 of public/og-card.jpg, the Talyvor card B64.8 cut for a shared link. */
const OG_CARD_SHA256 = '07bdb615b9c8ac118d4cd8217c98f399a344f21ecc5d66dc3b2f0095e3dc7363'

/** Public addresses and the WHOLE title each must carry. `/marketing` is the front door. */
const PINNED_PUBLIC: ReadonlyArray<readonly [string, string]> = [
  ['/marketing', 'Talyvor'],
  ['/marketing/pricing', 'Talyvor'],
  ['/privacy', 'Privacy | Talyvor'],
  ['/terms', 'Terms | Talyvor'],
  ['/signup', 'Create a workspace | Talyvor'],
  ['/signin', 'Sign in | Talyvor'],
]

describe('the format, and the brand it ends in', () => {
  it('is "<page> | Talyvor", and the front door is the brand alone (B64.8)', () => {
    // Hardcoded on both sides. A guard that builds its expectation from the constant it is
    // checking passes for every value of that constant.
    expect(documentTitle('Ledger')).toBe('Ledger | Talyvor')
    expect(documentTitle(null)).toBe('Talyvor')
    expect(BRAND).toBe('Talyvor')
  })

  it('is the same brand the cold load already ships, read from index.html', () => {
    // The SPA writes this property; the first paint of a full page load gets the file. If these
    // two ever disagree, a hard refresh renames the product for one frame.
    const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8')
    const m = /<title>([^<]*)<\/title>/.exec(html)
    expect(m, 'index.html has no <title> to compare against').not.toBeNull()
    expect(m?.[1]).toBe(HOME_TITLE)
  })

  it('ships website version 5\'s description, the brand title and the same share image (B28.1, B64.8, B70.9)', () => {
    // A crawler and a link unfurler read index.html's bytes and never run the script, so these
    // tags are the whole of what a search result or a shared link shows.
    const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8')
    const tag = (attr: 'name' | 'property', key: string) =>
      // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- test-only: the pattern is built from this repo's own source names or the test's own constants, never from a person's input
      new RegExp(`<meta\\s+${attr}="${key}"\\s+content="([^"]*)"`).exec(html)?.[1]
    // B70.9: the meta description of design/website-2026-12-11-v5/index.html, word for word. Its
    // title ("Talyvor Website 5") names Nick's review page only; talyvor.com stays "Talyvor".
    const description =
      'Chats, money and AI agents in one app. Give your AI agent its own account and card. It pays inside your rules and asks you in the chat before anything else.'
    const image = 'https://app.talyvor.com/og-card.jpg'
    expect(/<title>([^<]*)<\/title>/.exec(html)?.[1]).toBe('Talyvor')
    expect(tag('name', 'description')).toBe(description)
    expect(tag('property', 'og:title')).toBe('Talyvor')
    expect(tag('property', 'og:description')).toBe(description)
    expect(tag('property', 'og:image')).toBe(image)
    expect(tag('property', 'og:image:type')).toBe('image/jpeg')
    expect(tag('property', 'og:image:width')).toBe('1200')
    expect(tag('property', 'og:image:height')).toBe('630')
    expect(tag('name', 'twitter:card')).toBe('summary_large_image')
    expect(tag('name', 'twitter:title')).toBe('Talyvor')
    expect(tag('name', 'twitter:description')).toBe(description)
    expect(tag('name', 'twitter:image')).toBe(image)
    // The image the tags name is in the build (public/ is copied to the root as it is), and it is
    // the 1200 by 630 JPEG the tags promise: the size is read from its start-of-frame marker.
    const jpg = readFileSync(resolve(__dirname, '../public/og-card.jpg'))
    expect([...jpg.subarray(0, 2)]).toEqual([0xff, 0xd8])
    let at = 2
    let size: number[] = []
    while (at < jpg.length && size.length === 0) {
      const marker = jpg[at + 1]
      if (marker >= 0xc0 && marker <= 0xc2) size = [jpg.readUInt16BE(at + 7), jpg.readUInt16BE(at + 5)]
      at += 2 + jpg.readUInt16BE(at + 2)
    }
    expect(size).toEqual([1200, 630])
    // B70.9: the share image stays the Talyvor card B64.8 shipped, byte for byte.
    expect(createHash('sha256').update(jpg).digest('hex')).toBe(OG_CARD_SHA256)
  })

  it('ships the brand icons the tab, the Home Screen and an install name (B29.1)', () => {
    const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8')
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- test-only: the pattern is built from this repo's own source names or the test's own constants, never from a person's input
    const link = (rel: string, href: string) => new RegExp(`<link rel="${rel}" href="${href}"`).test(html)
    expect(link('icon', '/favicon.ico')).toBe(true)
    expect(link('icon', '/favicon.svg')).toBe(true)
    expect(link('apple-touch-icon', '/apple-touch-icon.png')).toBe(true)
    expect(html).toContain(`<meta name="theme-color" content="${tokens.dark.canvas}"`)
    expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: light)" content="${tokens.light.canvas}"`)

    const pub = (name: string) => readFileSync(resolve(__dirname, '../public', name))
    // An .ico starts 00 00 01 00; served as anything else, the tab shows a blank page icon.
    expect([...pub('favicon.ico').subarray(0, 4)]).toEqual([0, 0, 1, 0])
    expect(pub('favicon.svg').toString('utf8')).toContain('<svg')
    const side = (name: string) => [pub(name).readUInt32BE(16), pub(name).readUInt32BE(20)]
    expect(side('apple-touch-icon.png')).toEqual([180, 180])

    const manifest = JSON.parse(pub('manifest.webmanifest').toString('utf8'))
    expect(manifest.name).toBe('Talyvor')
    // B57.59: the kit's colours for an installed app.
    expect(manifest.background_color).toBe('#111216')
    expect(manifest.theme_color).toBe('#111216')
    expect(manifest.icons).toEqual([
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ])
    // Each icon the manifest names is in the build, at the size it claims.
    for (const icon of manifest.icons as { src: string; sizes: string }[]) {
      const n = Number(icon.sizes.split('x')[0])
      expect(side(icon.src.slice(1)), icon.src).toEqual([n, n])
    }
  })

  it('ships the logo kit’s icons and share image, byte for byte (B57.59)', () => {
    // The kit is ~/talyvor-queue/design/logo/talyvor-logo/png; these are its files' SHA-256s.
    const kit: Record<string, string> = {
      'favicon.ico': '77c402810384ddcca272f53952eb981862b2cf172516b2c0f7cca8f71ee43716',
      'favicon.svg': 'bbf01081a00680d9fb57b6f7493f0149f5790b8f072db90d8a14ad9d7a015cc5',
      'apple-touch-icon.png': '8cee7a052aed4213505e4ae9c27c7d9f1c199a41eb4489ba9d09c541a96ee349',
      'icon-192.png': '16ff82ff519b67223c00f44777c8e1ee6328ac303d880155a378091206b7726d',
      'icon-512.png': '33a4271eaaa09e5e45808bc84aa28ea19c27784b4ad91ae4770e9533b92f2a36',
      'icon-maskable-512.png': '9f71d049ea20787f7f6cbadc74d2835c5bf2ee240a8d9e962f503aa01cc40637',
      'og-image.png': 'ef798c828a44b8bebbb13edafb6f33f2be5984533b97a52e4d8aa4e26f09b5dd', // B57.79: the dark share image
    }
    for (const [name, sha] of Object.entries(kit)) {
      const bytes = readFileSync(resolve(__dirname, '../public', name))
      expect(createHash('sha256').update(bytes).digest('hex'), name).toBe(sha)
    }
  })
})

describe('every console address names itself to the browser', () => {
  beforeEach(() => mockBff(PASSES_THROUGH))

  it('the pinned names and CONSOLE_ROUTES agree, in both directions', () => {
    expect(Object.fromEntries(CONSOLE_ROUTES.map((r) => [r.path, r.title]))).toEqual(PINNED_CONSOLE)
  })

  it('no loop below can pass by having nothing to drive', () => {
    expect(CONSOLE_ROUTES.length).toBeGreaterThanOrEqual(12)
    expect(NO_SUCH_PAGE.length).toBeGreaterThanOrEqual(6)
    expect(PINNED_PUBLIC.length).toBeGreaterThanOrEqual(6)
  })

  it.each(CONSOLE_ROUTES.map((r) => [addressOf(r.path), r.title] as const))(
    '%s is titled "%s | Talyvor"',
    async (address, name) => {
      await at(address)
      await waitFor(() => expect(document.title).not.toBe(SENTINEL))
      expect(document.title).toBe(`${name} | ${BRAND}`)
    },
  )

  it.each([
    ['/track/issues/ISSUE-1', 'Track'],
    ['/docs/spaces/sp_1', 'Docs'],
  ])('%s keeps its area name in the tab', async (address, name) => {
    await at(address)
    await waitFor(() => expect(document.title).not.toBe(SENTINEL))
    expect(document.title).toBe(`${name} | ${BRAND}`)
  })

  it.each(NO_SUCH_PAGE)('%s is titled as no page, not as a page', async (address) => {
    await at(address)
    await waitFor(() => expect(document.title).not.toBe(SENTINEL))
    // Prove the address really has no page first, or the title assertion is checking a route
    // that quietly started existing.
    expect(document.body.textContent ?? '').toContain('pick a section from the sidebar')
    expect(document.title).toBe(`Not found | ${BRAND}`)
  })

  it('follows an in-app navigation, which is the only kind this app has', async () => {
    // A single-page app never re-reads <title>. A title set once at mount is a title that is
    // correct for exactly one route and wrong for every route the user walks to afterwards.
    // B68.7 — `/` opens Chats; Money is the rail's next entry (Activity opens from it now).
    await at('/')
    await waitFor(() => expect(document.title).toBe(`Chats | ${BRAND}`))
    fireEvent.click(screen.getByRole('link', { name: 'Money' }))
    await waitFor(() => expect(document.title).toBe(`Money | ${BRAND}`))
  })
})

describe('a screen you are gated out of does not take the name of the page behind it', () => {
  it('the sign-in card is titled Sign in, not the page that was asked for', async () => {
    // This is the defect ConsoleTitle.test.tsx fixed for the banner, arriving through the gate:
    // naming a page the reader is not on, and the name is the only one on the screen.
    mockBff(SIGNED_OUT)
    await at('/ledger')
    await waitFor(() => expect(document.title).not.toBe(SENTINEL))
    expect(document.title).toBe(`Sign in | ${BRAND}`)
    expect(document.title).not.toContain('Ledger')
  })

  /**
   * ⚠ THESE TWO ALSO PIN THE UPDATE, WHICH THE CONTROL RUN IS WHAT REVEALED. `authenticated`
   * starts false and becomes true when the probe answers, so this screen's name is not known at
   * mount — C3 (the effect's dependency list emptied, i.e. "set the title once") reds these two
   * as well as the navigation case, which it was not predicted to. A title written only at mount
   * is wrong for every state a surface reaches afterwards, not only for the next route.
   */
  it.each(['/signup', '/signin'])(
    '%s with a session goes straight to Chats, titled Chats (B64.12: no "You’re signed in" page between; B68.7: Chats is the first screen)',
    async (address) => {
      mockBff({ mode: 'oidc', authenticated: true, user: { email: 'a@b.c' } })
      await at(address)
      await waitFor(() => expect(document.title).toBe(`Chats | ${BRAND}`))
      expect(window.location.pathname).toBe('/chats')
    },
  )

  it('a new workspace opens Chats, titled Chats — no consent screen stands in front of it (B28.8, B68.7)', async () => {
    mockBff(NEEDS_POOLING)
    await at('/')
    await waitFor(() => expect(document.title).not.toBe(SENTINEL))
    expect(document.title).toBe(`Chats | ${BRAND}`)
    await waitFor(() => expect(window.location.pathname).toBe('/chats'))
  })
})

describe('every public address names itself to the browser', () => {
  beforeEach(() => mockBff(PASSES_THROUGH))

  it.each(PINNED_PUBLIC)('%s is titled "%s"', async (address, title) => {
    await at(address)
    await waitFor(() => expect(document.title).not.toBe(SENTINEL))
    expect(document.title).toBe(title)
  })
})
