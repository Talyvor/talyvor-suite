import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Card, CardHeader, MuNumeral } from '@talyvor/ui'

import { App, CONSOLE_ROUTES, queryClient } from './App'
import { populatedBff, settleQueries } from './populatedBff'

/**
 * EVERY SECTION TITLE BEHIND THE GATE WAS A `<div>`, ON PAGES WITH UP TO NINE OF THEM.
 *
 * `a19c18f` (#126) measured that the signed-in console rendered ZERO heading elements and fixed
 * it by promoting the page name to `<h1>`. It stopped there. MEASURED IN REAL CHROME on the
 * built artifact at `397b11d`, one level down, across the ten top-level gated addresses:
 *
 *     address     heading elements     cards on the page
 *     /                   1                   6
 *     /setup              1                   9
 *     /spend              1                   3
 *     /settings           1                   2
 *     /ledger /billing /keys /members /track /docs   1 each, 1 card each
 *
 * Forty elements carry `text-head` — the token whose own definition in preset.ts reads "a card
 * header and the shell title bar". Ten are the page `<h1>`, ten are the sidebar wordmark, and
 * the remaining TWENTY are card headers. Not one of them was a heading element. So on /setup, a
 * screen-reader user pressing H got "Setup" and then nothing, on a page with nine titled
 * sections; the headings rotor listed one entry for the whole screen.
 *
 * ⚠ THE PRODUCT HAD ALREADY DECIDED THE ANSWER, ON THE PAGES A STRANGER SEES. `legalParts.tsx`
 * writes its section titles `<h2 className="text-head text-ink">`, which is why the same census
 * reads `1>2>2>2>2>2>2>2` on /privacy and `1>2>2>…` on /terms while every screen behind the gate
 * reads `1`. The rule is this product's own; it had been applied to the two legal documents and
 * to nothing else.
 *
 * ⚠ ONE SEAM, THIRTY-NINE CALL SITES. Every card header in the console goes through
 * `CardHeader` in packages/ui — Card.tsx emitted one `<div className="text-head text-ink">` and
 * that div is on 39 call sites across Lens, Track and Docs. The fix is the element, not the
 * classes: preflight sets `h1,…,h6{font-size:inherit;font-weight:inherit}` and `…{margin:0}`,
 * which is exactly why #126's promotion was byte-identical, and it is why this one is too.
 *
 * ⚠ `text-head` IS NOT THE RULE, AND THE LAST TWO CASES REFUSE THE OBVIOUS OVER-CORRECTION.
 * Two other things wear that token and neither is a section title: the sidebar wordmark
 * ("Talyvor", a brand mark that names the product, not a region) and `MuNumeral`'s whole-number
 * span (a FIGURE — a heading element around a balance would put "2,350" in the rotor). A sweep
 * written as "everything carrying text-head is a heading" would pass this file's other cases and
 * be wrong; it is asserted from the other side instead.
 *
 * ⚠⚠ AND THAT REFUSAL TOOK TWO DRAFTS, BOTH CAUGHT BY CONTROLS RATHER THAN BY READING.
 * The first was `querySelectorAll('span.text-head')` asserting each was a SPAN — constant-true,
 * because the moment one BECAME a heading it left the selector and the loop ran over what was
 * left. The second was a heading COUNT at `/`, which is not dodgeable — and still scored 0 red,
 * because this file's BFF fake 404s the balance reads, so no `MuNumeral` renders at ANY address
 * here. An address-shaped assertion cannot see a component the fixture never mounts. The figure
 * is rendered directly for that reason, and the count is over the render.
 *
 * ⚠ NOT CLAIMED, AND NOT MEASURED: whether a card header should ever be an `h3`. On
 * `/track/issues/<id>` the outline now reads h1 → h2 → h2 → h2 → h2 — the issue title and then
 * its three cards, which are sections OF that issue and would be h3 in an outline that named
 * the relationship. No level is SKIPPED, which is the defect ConsoleDeepHeading.test.tsx exists
 * to catch and still catches; the cards simply sit beside the title rather than under it.
 * Giving `CardHeader` a level is an API decision across 39 call sites and is not made here.
 */

/** Address (what a person types) from a route path (what `<Route path>` takes). */
const addressOf = (routePath: string) => routePath.replace(/\/\*$/, '')

/**
 * ⚠ THIS USED TO 404 EVERYTHING, AND THE CENSUS BELOW WAS THEREFORE A CENSUS OF EMPTY SCREENS.
 * W1.1.17b: `/docs`'s row read 0 because AskAI and SearchDocs are gated on the spaces read
 * SUCCEEDING, so it had ALWAYS measured the off state of that address and structurally could not
 * see two of its three cards. It now uses the shared populated fixture, and
 * populatedBffCoverage.test.tsx is what stops that fixture rotting back into a floor.
 */
function mockBff() {
  populatedBff((impl) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(impl as never)
  })
}

async function at(address: string) {
  window.history.pushState({}, '', address)
  render(<App />)
  await screen.findByRole('navigation', { name: /sections/i })
  // ⚠ AND THEN WAIT FOR THE SCREEN. The line above waits for the SIDEBAR, which is shell and
  // renders immediately — every per-address sweep in this repo stopped there, so every one of them
  // has been counting each screen's LOADING state. Populating the fixture without this changes
  // nothing: measured, it moved exactly one row.
  await settleQueries(queryClient, waitFor)
}

/**
 * The card headers ON the page, located STRUCTURALLY rather than by tag — the whole point is
 * that the tag is what is under test, so a selector naming it would answer its own question.
 * `CardHeader` renders one bordered row (`border-b border-rule px-gutter py-2.5`) whose single
 * child carries `text-head text-ink`; that child is the title element.
 */
function cardHeaderTitles(root: ParentNode): Element[] {
  return Array.from(root.querySelectorAll('div.border-b.border-rule > .text-head'))
}

/**
 * THE CENSUS, PER ADDRESS — the record of the margin above the floor below, and the thing four
 * screen-rebuild items are told to reason from.
 *
 * It is a CONSTANT that a test compares to a measurement, not a sentence in a comment, because
 * the comment that used to hold this number said "20 card headers" and was wrong the day it was
 * written: the same instrument, run at `b17a6ac` (the commit that wrote it), reads 24. It then
 * drifted a second time — `1b58635` (#251, W1.7) added `FeatureSpendCard`, giving /spend a fourth
 * header — and nothing said so, because nothing could.
 *
 * ⚠ A ROW CHANGING IS NOT A DEFECT. A screen rebuild that adds or removes a card is expected to
 * update its row; the failing test prints the whole measured table to paste. What is a defect is
 * the number being wrong while every reader believes it. And the red arrives in the FIRST such
 * merge's own CI rather than in main after the second, which is the failure W0.3 named.
 */
const CARD_HEADER_CENSUS: Readonly<Record<string, number>> = {
  // B28.6 — `/` is the wallet home; B45.11: waiting for you, your agents, budgets, forecast. Overview's six moved to /overview.
  // B57.16: "Your agents" is a heading over Pocket's agent cards, no longer a card header.
  // B57.18: Home is drawn in Pocket (launch pack W2): its cards are titled by headings, none is a card header.
  // B68.7 — Home is Money, one address over; `/` sends a person on to Chats and is measured where it lands, as /pay,
  // /approvals and /agents are.
  '/money': 0,
  '/': 0,
  // B68.7 — Chats: what waits for your yes (Approvals' screen) and the agents, both Pocket, no card header.
  '/chats': 0,
  '/chats/agent/:id': 0, // B68.11: the agent card, in the right panel over Chats
  // B28.7 — Approvals (waiting, decided). B57.24: Statements opens on an agent's statement, a Pocket document whose
  // name is its own heading, so it has no card header.
  // B57.43: 1 → 0, the Face ID and notifications card moved to Approvals and devices. B68.7 — it opens Chats.
  '/approvals': 0,
  '/pay': 0, // B68.7 — opens Pay under Money, drawn in Pocket
  '/statements': 0,
  '/overview': 6,
  '/ledger': 1,
  // ⚠ 0 IS STRUCTURAL HERE, NOT THE 404-FIXTURE FLOOR W1.1.17b WARNS ABOUT. /chat renders no
  // Card at all — it is built from Region, and its two regions carry their own headings. A
  // reader comparing this row with /docs's 0 should know they mean different things.
  '/chat': 0,
  // B10.3 — the how-to page is prose sections under <h3>s, no cards.
  '/chat/help': 0,
  // B28.369 — three answer columns built from sections under <h2>s, no cards.
  '/chat/compare': 0,
  // B28.115 — one form in a bordered box, no Card.
  '/chat/instructions': 0,
  // B28.370 — the prompt cards are list items in a bordered box, no Card.
  '/chat/prompts': 0,
  '/chat/scheduled': 0,
  // B28.371 — memory: a bordered box and a list, no Card on the page (the card in Chat is Chat's).
  '/chat/memory': 0,
  // B28.380 — uploaded files: a bordered list, no Card.
  '/chat/files': 0,
  '/chat/connectors': 0,
  // B32.53 — the rooms directory: rooms are list cards under Region headings, no Card.
  '/rooms': 0,
  // ⚠ 0 IS STRUCTURAL, THE SAME WAY /chat's IS — NOT W1.1.17b's fixture floor. Royalties is
  // built from Region and renders no Card at all; its regions carry their own headings. B28.10
  // moved it under Statements; /earnings redirects to the same screen.
  '/statements/royalties': 0,
  // B61.59 — Settings, Plan is Pocket's: its cards carry their own headings, no CardHeader.
  '/billing': 0,
  '/plans': 0,
  // 0 → 1 at W1.1.17b: the return screen draws a card, and the old census was reading its
  // pre-query state. 1 → 0 at B28.270: opened bare, with no session_id, no checkout is returning,
  // and the page says there is no payment to confirm — it draws no card.
  '/billing/success': 0,
  '/billing/cancel': 0,
  '/keys': 0,
  // B19.4 — Waiting for a person, Agents, and the open agent's Money, Rules, Pay, Key and Statement.
  // B57.16 — an agent's page is today's agent view with that agent open; B57.23 gave its rules their own page.
  // 38 → 28 at B57.21: the agent's ten money cards are panels of its Money card, in Pocket; 38 → 23 on its page, which
  // also draws the workspace's Requests, Credit line, Loans, Escrow and Cash-outs as its own panels.
  // B57.43: one fewer, the Face ID and notifications card moved to Approvals and devices.
  // B57.22 — eight more (name and description, pay, schedules, top-up, key, credential, limit boost, archive) open from its Settings rows.
  '/agents/:id': 0, // 14 → 12 at B57.23: Would it pass? and the rules history moved to the agent's rules page; 12 → 11 at B57.111: its spend by day, model and destination is a Pocket card with its own heading; 11 → 10 at B61.14: the old view's Money card (its LXC and Move LXC) is not drawn; 10 → 8 at B61.55: nor its Statement for every agent and its credit Statement; 8 → 1 at B61.143: of the old view under the page only its Approvals region is drawn; 1 → 0 at B61.153: nor that, whose controls are Approvals' now
  '/agents/:id/rules': 0, // B57.23 drew it in Pocket; 0 → 8 at B61.121: it opens in the right panel over the agent's page, which has 8; 8 → 1 at B61.143, with the page; 1 → 0 at B61.153, with the page
  '/agents': 0, // B57.19 drew /agents in Pocket: its cards are AgentCards, so today's card headers are on /agents/:id alone. B68.7 — it opens Chats with the Agents filter
  // B20.3 — the catalog's Listings card. 1 → 0 at B29.11: the listings are cards of their own, a list
  // named Listings in the Browse region, and no card header.
  '/marketplace': 0,
  // 5 → 8 at W1.1.17b. THREE OF SETUP'S CARDS ARE GATED ON DATA and the census had never seen
  // them: it awaited the sidebar and counted, so every screen was measured mid-load.
  '/setup': 0,
  // 4, not 3: `1b58635` (#251) added `FeatureSpendCard` — "Spend by feature". The card arrived as
  // a NEW FILE that Spend.tsx renders, so `grep -c '<CardHeader' Spend.tsx` reads 2 before and
  // after and would have argued the opposite.
  '/spend': 5,
  // 1 → 0 at B57.44: drawn in Pocket, a white card of members with no header.
  '/members': 0,
  '/join': 0, // B52.36: drawn in Pocket
  '/operator': 0,
  '/operator/tax': 0,
  '/operator/compliance': 0,
  // 6 → 0 at B57.42: drawn in Pocket, whose cards head themselves with an h2 or h3.
  '/settings': 0,
  '/settings/devices': 0, // B57.43: drawn in Pocket
  '/settings/security': 0, // B61.106: drawn in Pocket
  '/settings/profile': 0, // B57.196: drawn in Pocket
  '/settings/privacy': 0, // B68.33: drawn in Pocket
  '/settings/my-code': 0, // B68.63: drawn in Pocket
  '/settings/another-computer': 0, // B68.63: drawn in Pocket
  '/settings/sites': 0, // B68.89: drawn in Pocket
  '/settings/travellers': 0, // B69.33: drawn in Pocket
  '/settings/verification': 0, // B57.42: drawn in Pocket
  '/settings/payout-details': 0,
  '/settings/terms': 0, // B57.42: drawn in Pocket
  '/settings/webhooks': 0,
  '/settings/wallet-webhooks': 0,
  '/settings/email-branding': 0,
  '/settings/connect': 0, // B57.45: drawn in Pocket
  '/settings/company': 0, // B59.31: Pocket's own section title, no CardHeader
  '/settings/team': 0, // B28.70: Pocket's own section titles, no CardHeader
  '/cards': 0, // B59.45: Pocket's own eyebrows, no CardHeader
  '/settings/help': 0, // B59.28: Pocket's own section titles, no CardHeader
  '/settings/close': 0,
  '/settings/data': 0,
  '/money/invoices': 0, // B57.33: Pocket's Issued and Accounts, no CardHeader
  // B30.96 — payees, send, payments out, standing orders, mandates and bulk payouts.
  '/money/spending': 0, // B57.89: drawn in Pocket, whose cards head themselves with an h2 or h3
  '/money/card': 0, // B57.97: drawn in Pocket, whose cards head themselves with an h3
  '/scan/reports': 1, // B52.28: the library's one card, under the populated fixture's one report
  '/scan/reports/:id': 1, // B52.28: the report's card (the box is a header-less card)
  '/scan/agents': 1, // B52.28: the populated fixture's one Scan agent
  '/scan/track-record': 1, // B52.28: the Reports card
  '/money/budgets': 0, // B57.89: drawn in Pocket
  '/money/subscriptions': 0, // B57.89: drawn in Pocket
  '/money/wallets': 0, // B59.53: Wallets is drawn in Pocket
  '/money/pay': 0, // B57.32: all of Pay is drawn in Pocket, its standing orders, mandates, bulk payouts and bills each on its own page
  '/money/pay/standing-orders': 0,
  '/money/pay/mandates': 0,
  '/money/pay/bulk-payouts': 0,
  '/money/pay/instant-transfer': 0,
  '/money/pay/instant-transfer/:id': 0,
  '/activity': 0,
  '/activity/:account/:entry': 0,
  '/money/pay/bills': 0,
  // B57.27 — the prepared request is drawn in Pocket, whose card has no header.
  '/approve/:id': 0,
  // B57.98 — the plan is drawn in Pocket, whose cards have no header.
  '/money/plans/:id': 0,
  '/features': 1, // B57.42: "Documents you attach", moved here from Settings beside Document conversion
  '/features/try/tare': 0,
  '/features/try/conversion': 0,
  '/track': 2,
  // ⚠ 0 → 2 AT W1.1.17b, AND THIS ROW IS WHY THAT ITEM EXISTS. It read 0 because AskAI and
  // SearchDocs are gated on the spaces read SUCCEEDING (`q.isSuccess`), and this file's fixture
  // 404'd everything — so the row had ALWAYS measured the off state of the address and
  // structurally could not see two of its three cards.
  //
  // ⚠ THE ITEM'S DIAGNOSIS WAS RIGHT AND INCOMPLETE, MEASURED WHILE FIXING IT: populating the
  // fixture alone left this row at 0. The sweep also awaited only the SIDEBAR before counting, so
  // it was reading the LOADING state as well. Both had to go for the row to mean anything.
  '/docs': 2,
}

beforeEach(mockBff)
afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
  document.body.replaceChildren()
  // ⚠ THE SHARED CACHE, WHICH THIS FILE DID NOT CLEAR. App.tsx exports ONE queryClient, so without
  // this the second address in the loop is served the FIRST one's data. It did not matter while
  // every response was an identical 404; with the populated fixture it decides the census.
  queryClient.clear()
})

describe('a card header is a section title, so it is a heading element', () => {
  it('CardHeader emits a heading, not a div', () => {
    render(
      <Card>
        <CardHeader>Recent activity</CardHeader>
      </Card>,
    )
    const title = screen.getByText('Recent activity')
    expect(
      title.tagName,
      'CardHeader is the ONE seam every section title behind the gate goes through. As a `div` ' +
        'it is an anonymous box to assistive technology: /setup renders nine of them and the ' +
        'headings rotor listed one entry for the page.',
    ).toBe('H2')
    // The element moved, the type did not: `.text-head` supplies the size either way, and
    // preflight neutralises a heading's own font-size, weight and margin.
    expect(title.className).toContain('text-head')
    expect(title.className).toContain('text-ink')
  })

  it('h2 is the right LEVEL — it sits under the page name the shell already writes', async () => {
    // B57.55 — /setup, which this case was first written against, is drawn in Pocket now; /overview has the most.
    await at('/overview')
    const h1s = document.querySelectorAll('h1')
    expect(h1s.length, 'the shell writes exactly one h1 per address (#126, #127)').toBe(1)
    const titles = cardHeaderTitles(document.body)
    expect(titles.length, '/overview renders six cards; a sweep that found none would be vacuous').toBeGreaterThan(4)
    for (const t of titles) {
      expect(
        t.tagName,
        `"${t.textContent?.trim()}" on /overview is a section title under "${h1s[0].textContent?.trim()}" ` +
          'and must be a heading one level down — not two (a skipped level is its own defect) and ' +
          'not none',
      ).toBe('H2')
    }
  })

  it.each(CONSOLE_ROUTES.map((r) => addressOf(r.path)))(
    '%s renders every card header it has as a heading',
    async (address) => {
      await at(address)
      const titles = cardHeaderTitles(document.body)
      for (const t of titles) {
        expect(t.tagName, `"${t.textContent?.trim()}" at ${address} is a card header rendered as <${t.tagName.toLowerCase()}>`).toBe('H2')
      }
      // Recorded per address so the sweep cannot go quietly vacuous everywhere at once; the
      // floor across the whole set is the next case.
      expect(Number.isInteger(titles.length)).toBe(true)
    },
  )

  it('the census is the number, not a remembered one — per address, and complete', async () => {
    const measured: Record<string, number> = {}
    for (const route of CONSOLE_ROUTES) {
      const address = addressOf(route.path)
      await at(address)
      measured[address] = cardHeaderTitles(document.body).length
      cleanup()
      document.body.replaceChildren()
    }
    const table = (t: Record<string, number>) =>
      Object.entries(t)
        .map(([a, n]) => `      ['${a}', ${n}],`)
        .join('\n')

    // Every address must have a row and every row an address: a route added without a census row
    // is the case where a number "still reads right" because it silently stopped covering a page.
    const routes = CONSOLE_ROUTES.map((r) => addressOf(r.path)).sort()
    const declared = Object.keys(CARD_HEADER_CENSUS).sort()
    expect(
      declared,
      'CARD_HEADER_CENSUS and CONSOLE_ROUTES describe different address sets. Paste the measured ' +
        `census:\n${table(measured)}`,
    ).toEqual(routes)

    for (const address of routes) {
      expect(
        measured[address],
        `${address} renders ${measured[address]} card headers; CARD_HEADER_CENSUS says ` +
          `${CARD_HEADER_CENSUS[address]}. One of the two is stale — re-derive, do not guess. ` +
          `Measured census:\n${table(measured)}`,
      ).toBe(CARD_HEADER_CENSUS[address])
    }
    // Slow by nature: it renders every gated address in turn, so it grows with the console.
  }, 15_000)

  it('the sweep actually reaches card headers — a floor over the whole gated set', async () => {
    // The floor is the SECOND instrument, and deliberately independent of the census above: it
    // survives a census row being wrong, and it is what catches a selector that stopped matching
    // — the failure mode a per-address assertion cannot see, because it makes every case pass by
    // finding nothing. The margin above it is CARD_HEADER_CENSUS's total, which is checked rather
    // than remembered; the number that used to live in this comment said 20 and was never true.
    let found = 0
    for (const route of CONSOLE_ROUTES) {
      await at(addressOf(route.path))
      found += cardHeaderTitles(document.body).length
      cleanup()
      document.body.replaceChildren()
    }
    expect(
      found,
      'the card-header selector matched (almost) nothing across every gated address — the sweep ' +
        'above is passing because it has no subject, not because the product is right',
    ).toBeGreaterThan(15)
    // Slow by nature: it renders every gated address in turn, so it grows with the console.
  }, 15_000)

  it('nothing ELSE on the page became a heading — the over-correction this file refuses', async () => {
    // The over-correction: `text-head` is a SIZE, a heading is a STRUCTURE, and two other things
    // wear that token — the sidebar wordmark and MuNumeral's whole-number span.
    //
    // ⚠ THIS IS A COUNT, AND THE FIRST DRAFT WAS A TAG FILTER THAT COULD NOT FAIL. It read
    // `querySelectorAll('span.text-head')` and asserted each was a SPAN — so the moment one
    // BECAME a heading it left the selector, the loop ran over what was left, and the case
    // passed. Control C3 (scripts/w11-card-heading-controls.py) turned MuNumeral's figure into
    // an `<h2>` and scored 0 red. A selector that filters on the property under test answers its
    // own question; the total is the thing that cannot be dodged.
    await at('/overview')
    const titles = cardHeaderTitles(document.body)
    expect(titles.length, '/overview renders six cards; a count against zero would prove nothing').toBeGreaterThan(4)
    const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'))
    // ⚠ W1.1.1 PUT A SECOND KIND OF HEADING ON THIS ADDRESS, and it is NAMED here rather than
    // absorbed into a looser count. Overview now opens with its own heading at the page scale —
    // `text-page`, the console's one display step (W1.1.0; it was `text-title`) — because the
    // screen had no heading of its own at
    // all: the sticky banner said "Overview" and six anonymous panels followed it. That heading is
    // a section title (it names the region the screen opens with), so it belongs in the rotor; a
    // balance, a wordmark or a badge still does not, which is what the total below refuses.
    const pageScale = headings.filter((h) => h.className.includes('text-page'))
    expect(
      pageScale.map((h) => h.tagName),
      'the screen opens with exactly ONE page-scale heading and it is an h2 — two would be a ' +
        'second claim about what the page is, and an h1 would be a second page name',
    ).toEqual(['H2'])
    expect(
      headings.map((h) => `${h.tagName}:${h.textContent?.trim().slice(0, 24)}`),
      'the console shell writes exactly one h1, the screen writes one page-scale heading and every ' +
        'card header is an h2, so the page holds exactly that many headings. A different number ' +
        'means something that is not a section title has entered the headings rotor — a balance, ' +
        'a wordmark, a badge.',
    ).toHaveLength(1 + pageScale.length + titles.length)
    // B57.6: the wordmark is the kit's logo now, its files as <img>, not a `text-head` div — so it is found
    // by what it is, and the heading it must not be is any ancestor, not only its own tag.
    // B68.7: the rail draws the kit's small symbol (LogoSymbol, data-brand="symbol") in place of the logo.
    const wordmark = document.querySelector('nav [data-brand="symbol"]')
    expect(wordmark, 'the sidebar wordmark is gone — this case no longer measures anything').toBeTruthy()
    expect(
      wordmark!.closest('h1,h2,h3,h4,h5,h6')?.tagName ?? 'none',
      'the wordmark names the PRODUCT, not a region of this page. As a heading it would appear in ' +
        'the rotor on every screen, above the page name, as a section nobody can navigate to.',
    ).not.toMatch(/^H[1-6]$/)
  })

  it('a money FIGURE wearing the head step is not a heading either', () => {
    // ⚠ MEASURED SEPARATELY BECAUSE THE ADDRESS SWEEP CANNOT REACH IT. The console's balances
    // come from the BFF, and this file's fake answers /auth/me and 404s everything else — so no
    // `MuNumeral` renders at any address here, and control C3 (turn its whole-number span into
    // an `<h2>`) scored ZERO red against the count above. That is a fact about the fixture, not
    // about the product: the component is rendered directly instead, and the assertion is a
    // COUNT over the render rather than a filter on its tag.
    render(<MuNumeral micros={2_350_340_567} unit="lxc" />)
    const headings = document.querySelectorAll('h1,h2,h3,h4,h5,h6')
    expect(
      Array.from(headings).map((h) => h.textContent?.trim()),
      'a balance is a FIGURE, not a section title. As a heading it enters the rotor — a reader ' +
        'moving by heading would land on "2,350" as if it named a region of the page.',
    ).toEqual([])
  })
})
