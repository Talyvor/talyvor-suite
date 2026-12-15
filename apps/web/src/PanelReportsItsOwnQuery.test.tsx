import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from './App'

// PanelReportsItsOwnQuery.test.tsx — A PANEL MUST REPORT THE STATE OF THE QUERY IT IS GUARDING.
//
// ── WHAT THIS CATCHES THAT SessionExpired.test.tsx CANNOT ────────────────────
//
// SessionExpired.test.tsx holds the "one dead session is one message" property, and it is a
// good guard. But its fixture — `mockAllApi(status)` — answers EVERY /api/* with the SAME
// status. Under a uniform fixture every panel's error object is interchangeable, so a panel
// that renders a DIFFERENT query's error produces byte-identical output to one that renders
// its own. The property that file exists to protect is therefore structurally invisible to it,
// not by an oversight in its assertions but by the shape of its input.
//
// Measured, on the tree before this file existed. Real <App />, real shipped queryClient, the
// mint ledger and the LXC ledger refused independently:
//
//     mint ledger / LXC ledger      /spend said                    / (Overview) said
//     ────────────────────────────  ─────────────────────────────  ─────────────────────────────
//     401 / 200                     "Couldn’t load the ledger."    "Unavailable."
//     500 / 401                     "Unavailable."                 "Couldn’t load the mint ledger."
//     401 / 401  (the shipped       "Unavailable."                 "Unavailable."
//                 fixture's shape)
//
// The third row is why nothing was red. The first two are the defect, in both directions:
// Spend.tsx guarded on `ledger.isError` and passed `lxc.error`, so it reported a query it was
// not rendering. Overview.tsx:327 is the SAME seam written correctly (`ledger.isError` →
// `ledger.error`), two files away, for the same request — which is what makes the middle
// column a positive control rather than an opinion.
//
// Both directions are harmful and neither is cosmetic:
//   · 401 on the ledger, LXC fine  → the bar says "your session has expired" and the panel
//     underneath adds a second, different diagnosis. That eighth voice is the entire reason
//     components/SessionExpiredBar.tsx exists.
//   · 500 on the ledger, LXC 401   → a genuine fault is laundered into the neutral
//     "Unavailable." placeholder, under a bar telling the reader to sign in again. Signing in
//     again does not fix a 500, and the fault has been made invisible.
//
// ── IT IS THE ORDINARY NAVIGATION, NOT A CONTRIVED ONE ───────────────────────
//
// Measured: clicking "Spend" from Overview issues exactly two requests —
// /api/usage?days=7 and /api/tokens/history — and does NOT re-request /api/lxc/history,
// because `["lxc-history",200,0]` is the SAME key on both screens and staleTime is 15s while
// Spend's mint-ledger key `["spend-ledger"]` is its own and always misses. So on that click the
// LXC query is a fresh cache hit with error === null at exactly the moment the mint ledger
// asks the network. "One query failing while its neighbour holds good data" is the default
// state of that navigation, not an edge case.
//
// ── THE PROPERTY, STATED SO A UNIFORM FIXTURE CANNOT SATISFY IT ──────────────
//
// A: refuse EXACTLY ONE route with 401 and answer every other route 200. The bar must appear
//    and NO panel anywhere may say "Couldn’t load"/"Couldn’t check". With one 401 in flight
//    there is no genuine fault to report, so any such sentence is a panel describing a request
//    that is not its own (or its own successful one).
// B: the inverse, scoped to one card, because a "somewhere on the page" assertion cannot tell
//    which panel spoke. A genuine fault must survive a 401 standing next to it.
//
// The baseline case is the must-stay-green companion: under an all-200 fixture every address
// must render with no failure wording at all. Without it, a fixture that stopped reaching the
// app would make A pass by rendering nothing.

const AUTHENTICATED = {
  mode: 'oidc',
  authenticated: true,
  user: { sub: 'sub-1', email: 'tester@example.com' },
  workspace_id: 'uabcdefghijklmnopqrstuvwxy',
  cache_poolable: false,
  needs_pooling_choice: false,
  signup_open: true,
}

/**
 * Every route this app asks for, answered with a body its screen can render. A panel guarded
 * `q.isError || !q.data` renders its failure branch on a 200 it cannot read, so an incomplete
 * body here would red case A for a reason that has nothing to do with the property. The
 * baseline case is what proves this map is complete.
 */
function bodyFor(url: string): unknown {
  if (url.includes('/api/tokens/history'))
    return [{ id: 'l1', workspace_id: 'w', amount_ulens: 420, balance_after_ulens: 420, type: 'pattern_mine', description: 'mine', created_at: '2026-07-21T10:00:00Z', metadata: { model_used: 'claude-haiku-4-5' } }]
  if (url.includes('/api/lxc/history'))
    return [{ id: 'x1', workspace_id: 'w', amount_ulxc: -640000, balance_after_ulxc: 49360000, type: 'spend', description: 'settle', metadata: { served_model: 'claude-haiku-4-5' }, created_at: '2026-07-21T10:00:05Z' }]
  if (url.includes('/api/spend/month')) return { current_month_usd: 4.31 }
  if (url.includes('/api/savings/month'))
    return { month_start: '2026-07-01T00:00:00Z', saved_usd: 1.25, list_usd: 3.5, charged_usd: 2.25, requests: 4, unmeasured_requests: 0 }
  // The by-feature aggregate. A LIST, and it carries the untagged bucket on purpose: the
  // must-stay-green baseline below would not notice a card that quietly dropped the row
  // that is usually the biggest one.
  if (url.includes('/api/spend/by-feature'))
    return [
      { feature: '', cost_usd: 4.2, requests: 900, input_tokens: 12000, output_tokens: 900 },
      { feature: 'docs-ai-summarize', cost_usd: 0.0031, requests: 2, input_tokens: 900, output_tokens: 40 },
    ]
  if (url.includes('/api/usage'))
    return { period_days: 7, models: [], cache: { total_requests: 8, cache_hits: 2, misses: 6, hit_rate: 0.25, by_source: {} } }
  if (url.includes('/api/lxc/balance')) return { balance_ulxc: 49360000, held_ulxc: 0 }
  if (url.includes('/api/tokens/balance')) return { balance_ulens: 1000 }
  if (url.includes('/api/bonds')) return { enabled: false }
  if (url.includes('/api/billing/allowance')) return { capability: 'subscriptions', enabled: false }
  if (url.includes('/api/lxc/topup-options')) return { allowed_usd_cents: [1000, 2500], billing_enabled: true }
  if (url.includes('/api/pricing')) return { card_payments: 'live' }
  if (url.includes('/api/context')) return { workspace_id: 'uabcdefghijklmnopqrstuvwxy', lens_base_url: 'http://lens:8080', lens_public_base_url: 'https://lens.example' }
  if (url.includes('/api/distill')) return { distill_policy: 'disabled', converted: 0, vision_ocr: 0, days: 30 }
  // The LIST routes. ⚠ AN OBJECT HERE IS NOT A HARMLESS STAND-IN: the first draft answered
  // `{}` for every unlisted route, and /track's screens — which map over what they are given —
  // never reached a settled state at all under a refusal, so three sweep cases timed out
  // against a screen that was still churning. The baseline case did not catch it, because an
  // unreadable body happens to render calmly here. A fixture's completeness is part of the
  // measurement, not part of the scaffolding.
  // B28.6 — the wallet home's reads (Lens economy.AgentBook, AgentRules, AgentApproval, SpendForecast).
  // The more specific paths first: `includes` would answer /api/agents/forecast with the book.
  if (url.includes('/api/agents/forecast'))
    return { at: '2026-10-04T00:00:00Z', month_start: '2026-10-01T00:00:00Z', month_end: '2026-11-01T00:00:00Z', spent_ulxc: 0, forecast_ulxc: 0, agents: [] }
  if (url.includes('/api/agents/approvals')) return { approvals: [] }
  if (url.includes('/api/money/payment-requests')) return { requests: [] }
  if (url.includes('/api/people/finding')) return { name: '', email: '', phone: '+447700900456', by_name: false, by_phone: false, by_email: false } // B61.93
  if (url.includes('/api/money/mandates')) return { granted: [], received: [] } // B55.40: the badge counts an agent's mandate request
  if (url === '/api/agents/agt_1/crypto-sends') return { sends: [] } // B57.202: and an agent's send to a new address
  if (url.includes('/api/agents/briefing')) return { items: [], spent_yesterday: [], quiet: true, line: 'A quiet day: nothing was spent yesterday, and nothing is waiting for you.' }
  // B57.18 — Home's balances, the Researcher's wallet and the plan.
  if (url.includes('/api/money/accounts')) return { accounts: [] }
  if (url === '/api/agents/agt_1/wallets') return { agent_id: 'agt_1', wallet_kind: 'crypto', wallets: [{ account_id: 'macc_1', agent_id: 'agt_1', asset: 'USDC', partner: 'sandbox', balance_minor: 0, receive: { asset: 'USDC' }, mode: 'TEST' }] } // B48.18
  if (url.includes('/api/agents/agt_1/wallet')) return { account_id: 'macc_1', agent_id: 'agt_1', asset: 'USDC', partner: 'sandbox', balance_minor: 0, receive: { asset: 'USDC' }, mode: 'TEST' }
  if (url.includes('/api/plan')) return { plan: 'free', agents: 3, agents_used: 1, seats: 1 }
  // B68.7 — Chats: Approvals' limit alerts, where alerts go and what was sent, the passkeys and phone keys that decide,
  // and the agent card's card (none, as the BFF answers it, B61.149). Before `/api/agents` below answers the card with the book.
  // B68.8 — the chat list (Lens B68.5's ChatList), and the money strip's total, which reads each agent's wallet as Money does.
  if (url === '/api/chats') return { chats: [{ kind: 'agent', id: 'agt_1', name: 'Researcher', state: 'active', line: 'new', preview: 'Ready. Add money to start', at: '2026-10-04T09:00:00Z', waiting: 0, unread: 0 }, { kind: 'help', id: 'help', name: 'Talyvor Help', line: 'help', preview: 'Ask how anything in Talyvor works', at: null, waiting: 0, unread: 0 }] }
  if (url.includes('/api/money/budgets/alerts')) return { alerts: [] }
  if (url.includes('/api/money/alerts/channels')) return { channels: [] }
  if (url.includes('/api/money/alerts/deliveries')) return { deliveries: [] }
  if (url.includes('/api/money/devices')) return { devices: [] }
  if (url.includes('/api/agents/passkeys')) return { passkeys: [] }
  if (url === '/api/agents/agt_1/card') return { card: null }
  if (url.includes('/api/agents/agt_1/rules'))
    return { max_per_request_ulxc: 0, daily_limit_ulxc: 0, monthly_limit_ulxc: 0, approval_above_ulxc: 0, allowed_models: null, allowed_providers: null, active_from: '', active_until: '', timezone: '' }
  if (url.includes('/api/agents'))
    return {
      workspace_balance_ulxc: 0, allocated_ulxc: 0, unallocated_ulxc: 0, spent_ulxc: 0,
      agents: [{ id: 'agt_1', name: 'Researcher', balance_ulxc: 0, spent_ulxc: 0, keys: [], created_at: '2026-10-01T00:00:00Z' }],
    }
  if (url.includes('/api/keys')) return []
  if (url.includes('/api/members')) return []
  if (url.includes('/api/track/workspaces')) return []
  if (url.includes('/api/track/issues')) return []
  if (url.includes('/api/docs/spaces')) return []
  if (url.includes('/api/docs/membership')) return { member: true }
  if (url.includes('/api/docs/pins')) return []
  if (url.includes('/api/workspace/name')) return { id: 'ws_1', name: 'Acme' }
  return {}
}

const requested: string[] = []

/**
 * `refusals` is a list of [route fragment, status]. Everything else answers 200. The point of
 * this mock, and its whole difference from mockAllApi, is that it can refuse ONE route.
 */
function mockBff(refusals: Array<[string, number]> = []) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    const json = (v: unknown, status = 200) =>
      new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json(AUTHENTICATED)
    requested.push(url)
    for (const [fragment, status] of refusals) {
      if (url.includes(fragment)) return json({ error: 'refused' }, status)
    }
    return json(bodyFor(url))
  })
}

/**
 * THE PINNED TABLE. Derived by measurement (one all-200 render per address, recording every
 * /api/ path requested), then written down here so the sweep's scope is reviewable and so a
 * screen that GAINS or LOSES a query cannot quietly change what is covered — a runtime-derived
 * set alone would silently shrink to nothing if the fixture stopped reaching the app.
 *
 * ⚠ THE MIXING DEFECT NEEDS TWO CONCURRENT QUERIES, so only the six addresses with more than
 * one route below can host it: /money (B68.7: was /), /chats, /overview, /billing, /setup, /spend and /track. The single-route
 * addresses are swept anyway — the property is general, and their cost is one render each.
 */
const ADDRESS_ROUTES: Record<string, string[]> = {
  // B68.7 — Chats is the first screen now: what waits for your yes (Approvals' screen, its alerts, passkeys and devices)
  // over the agents and each one's card. `/` only sends a person on to it.
  '/chats': ['/api/accounts', '/api/agents', '/api/agents/agt_1/card', '/api/agents/agt_1/crypto-sends', '/api/agents/agt_1/rules', '/api/agents/agt_1/wallet', '/api/agents/approvals', '/api/agents/forecast', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/agents/passkeys', '/api/chats', '/api/lxc/topup-options', '/api/money/accounts', '/api/money/alerts/channels', '/api/money/alerts/deliveries', '/api/money/budgets/alerts', '/api/money/devices', '/api/money/mandates', '/api/money/payment-requests', '/api/plan', '/api/plans', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
  // B28.6 — `/` is the wallet home; Overview moved to /overview with the same reads. B28.22 — and the LXC peg, for dollars.
  // B68.7 — the wallet home is Money, one address over, with the same reads.
  '/money': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/agt_1/rules', '/api/agents/agt_1/wallet', '/api/agents/approvals', '/api/agents/briefing', '/api/agents/forecast', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/lxc/topup-options', '/api/money/accounts', '/api/money/mandates', '/api/money/payment-requests', '/api/plan', '/api/verification', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
  '/overview': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/approvals', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/bonds', '/api/docs/spaces', '/api/lxc/balance', '/api/lxc/history', '/api/money/mandates', '/api/money/payment-requests', '/api/spend/month', '/api/tokens/balance', '/api/tokens/history', '/api/track/workspaces', '/api/usage', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
  '/ledger': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/approvals', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/lxc/history', '/api/money/mandates', '/api/money/payment-requests', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
  // B61.59 — Settings, Plan reads the plan and the ladders, and no longer the top-up, the balance or the allowance.
  // B61.145 — /billing and /settings read the accounts: the plan's price and "Show amounts in" default to the account's own currency.
  '/billing': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/approvals', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/money/accounts', '/api/money/mandates', '/api/money/payment-requests', '/api/plan', '/api/pricing', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
  '/keys': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/approvals', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/connect/assistants', '/api/keys', '/api/money/access', '/api/money/assistant-limits', '/api/money/mandates', '/api/money/payment-requests', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
  '/setup': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/approvals', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/context', '/api/keys', '/api/money/mandates', '/api/money/payment-requests', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
  '/spend': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/approvals', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/lxc/history', '/api/money/mandates', '/api/money/payment-requests', '/api/savings/month', '/api/spend/by-feature', '/api/spend/month', '/api/tokens/history', '/api/usage', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
  '/members': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/approvals', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/members', '/api/money/mandates', '/api/money/payment-requests', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/member-invites', '/api/workspace/members', '/api/workspace/name'],
  // B57.42 — Settings' cards read the plan and the members; Shared answers its counts; Documents you attach left for /features.
  // B57.171 — Settings' Plan row says what the page holds, so /settings no longer reads the plan itself.
  // B57.196 — Privacy moved to /settings/profile, so /settings no longer reads /api/people/finding.
  '/settings': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/approvals', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/approval-chat', '/api/connect/assistants', '/api/features/stored-answers', '/api/members', '/api/money/accounts', '/api/money/mandates', '/api/money/payment-requests', '/api/provider-keys', '/api/travellers', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
  // B8.1 made every gated address ask for /api/docs/spaces, for the sidebar's list of spaces. B10.6
  // replaced that list with the pages this browser pinned or opened, which needs no read — so only
  // Overview (its product status) and /docs itself still ask for it. B18.27 moved the pins to Docs,
  // so every address asks for /api/docs/pins again — one read, for the sidebar. B27.15 asks Docs
  // whether the person is a member first (/api/docs/membership), and reads pins only if so.
  // B4.2 added /api/track/projects — the issue list's Project filter.
  '/track': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/approvals', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/members', '/api/money/mandates', '/api/money/payment-requests', '/api/track/issues', '/api/track/projects', '/api/track/workspaces', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
  '/docs': ['/api/accounts', '/api/agents', '/api/agents/agt_1/crypto-sends', '/api/agents/approvals', '/api/agents/keys/recover', '/api/agents/limit-requests', '/api/docs/membership', '/api/docs/pins', '/api/docs/spaces', '/api/money/mandates', '/api/money/payment-requests', '/api/wallets/capabilities', '/api/workspace/account', '/api/workspace/name'],
}

const FAILURE_WORDING = /Couldn[’']t (load|check)/i

/** B51.3 — public reads, answered to someone not signed in: no credential to refuse, so case A has no 401 to sweep. */
const PUBLIC_ROUTES = new Set(['/api/pricing'])

/*
 * ⚠ THE EXEMPTION THAT USED TO LIVE HERE IS CLOSED. /settings was the one gated address that
 * raised no bar on a 401, because areas/lens/Documents.tsx#readDistill threw a bare
 * `new Error(String(res.status))` instead of the shared ApiError, and all three session
 * mechanisms key on that type. It is exempt from nothing now, and the cases in
 * "the read that no session mechanism could see" below are what keep it that way.
 */

function at(path: string) {
  window.history.pushState({}, '', path)
  return render(<App />)
}

function pageText(): string {
  return (document.body.textContent ?? '').replace(/\s+/g, ' ')
}

/**
 * Settled = the gate has let the app through, every request it is going to make has been made,
 * and nothing still says "Loading…".
 *
 * ⚠ THE FIRST DRAFT OF THIS HELPER WAS THE FILE'S OWN BIGGEST HOLE. It waited only for the
 * absence of "Loading…", which is TRUE AT t=0 — AuthGate has not resolved /auth/me yet, so the
 * body is a single empty <div> with no loading text in it. Every case "settled" instantly
 * against an empty page: the route table derived [] and matched nothing, and the two scoped
 * cases could not find a card because none had rendered. An assertion over a page that never
 * rendered is not a weak assertion, it is no assertion.
 *
 * So this waits for evidence the app is actually running (a request went out) and then for the
 * request stream to go quiet, not merely for one render to look calm.
 */
async function settled() {
  await waitFor(() => expect(requested.length).toBeGreaterThan(0), { timeout: 5000 })
  let previous = -1
  await waitFor(
    () => {
      const stable = requested.length === previous
      previous = requested.length
      expect(stable && !/Loading…|Checking…/.test(pageText())).toBe(true)
    },
    { timeout: 5000, interval: 60 },
  )
}

beforeEach(() => {
  queryClient.clear()
  requested.length = 0
  window.history.pushState({}, '', '/money')
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/money')
})

// ─── the floor: the table is the product's, and it is not empty ─────────────

describe('the swept set', () => {
  it('covers every gated address, and no address contributes nothing', () => {
    const addresses = Object.keys(ADDRESS_ROUTES)
    // 11 → 12 at B68.7: Chats, the first screen, beside Money (the old `/`).
    expect(addresses).toHaveLength(12)
    for (const [addr, routes] of Object.entries(ADDRESS_ROUTES)) {
      expect(routes.length, `${addr} contributes no route, so it is swept by nothing`).toBeGreaterThan(0)
    }
    // The number the sweep below actually runs. Pinned so that a table someone trims — or a
    // fixture that stops reaching the app — shows up as a smaller sweep rather than as a
    // quieter one.
    // 36 → 28 at B10.6: the eight sidebar reads of /api/docs/spaces are gone (see the table).
    // 28 → 38 at B18.27: the sidebar's pinned pages are read from Docs on every address.
    // 38 → 48 at B27.15: the sidebar asks Docs whether the person is a member first, on every address; 48 → 49 at B27.27 (/settings reads the provider keys); 49 → 50 at B27.32 (/spend reads the measured saving).
    // 50 → 56 at B28.6: the wallet home at `/` (its book, an agent's rules, approvals, forecast, and the sidebar's two).
    // 56 → 66 at B28.7: the sidebar's Approvals badge reads the approvals on every address (`/` already did). 67 at B28.22: `/` reads the peg.
    // 67 → 78 at B46.16: the sidebar reads the workspace's name on every address. 79 at B51.3: /billing reads whether a card can be charged. 80 at B45.11: `/` reads safe to spend. 81 at B41.6: `/` reads the morning briefing. 83 at B41.15: /keys reads the connected assistants and what else may act for it.
    // 83 → 85 at B55.2: `/` reads the passkeys and the phone keys, to know whether this browser can resume an agent.
    // 85 → 96 at B55.10: the sidebar's Approvals badge counts the prepared payments too, on every address.
    // 96 → 107 at B56.11: the sidebar reads the capabilities' labels on every address, for its Sandbox chip.
    // 107 → 97 at B57.8: the top bar reads the agents' book on every address, for Pause every agent and the kill banner;
    // the sidebar no longer lists Docs pages, so only /docs, which lists them now, asks Docs for the membership and the pins.
    const pairs = Object.values(ADDRESS_ROUTES).reduce((n, r) => n + r.length, 0)
    // 97 → 108 at B59.10: the sidebar reads the account's type and kind on every address, for its chip.
    // 108 → 119 at B55.54: the shell reads whether a key recovery waits, on every address, to show it on every page.
    // 119 → 120 at B57.16: `/` reads each agent's card, for the agent card's Card frozen chip.
    // 120 → 122 at B57.42: /settings reads the plan, the members and the stored-answer counts, and no longer /api/distill.
    // 122 → 133 at B55.40: and an agent's mandate requests, which its Approvals badge counts, on every address.
    // 133 → 132 at B57.18: `/` drops the cards, passkeys, safe to spend and devices reads, and reads the balances, each
    // agent's wallet and the plan.
    // 132 → 133 at B61.20: `/` reads the verification record, for the one sentence while the identity check is unfinished.
    // 133 → 131 at B61.59: /billing is Settings, Plan, reading the plan instead of the top-up, the balance and the
    // allowance; /settings' Plan row reads the plan's name instead of the subscription.
    // 131 → 130 at B57.171: /settings' Plan row is Pocket Live's line, and the plan's name is on Settings, Plan.
    // 130 → 131 at B61.93: /settings' Privacy reads how the person is found.
    // 133 → 144 at B57.202: and each agent's sends to a new address, which its Approvals badge counts, on every address.
    // 144 → 143 at B57.196: Privacy moved to /settings/profile, so /settings no longer reads how the person is found.
    // 143 → 145 at B61.145: /billing and /settings read the accounts, for the account's own currency.
    // 145 → 156 at B61.151: the shell reads the person's accounts on every address, so the tile names the one in use.
    // 156 → 167 at B28.44: the sidebar's Approvals badge counts the agents' limit requests too, on each of the 11 addresses.
    // 167 → 189 at B68.7: `/` is Money with the same 19 reads, and Chats is swept with its own 22.
    // 189 → 191 at B68.8: Chats reads its list, and its money strip each agent's wallet, as Money's total does. 191 → 192 at B69.27: Chats reads every agent's plans for "Plan ready". 192 → 194 at B68.66: /settings reads its other chats' webhook and the connected assistants. 194 → 195 at B69.33: /settings reads the travellers, for the Traveller details row. 195 → 196 at B41.14: /keys reads the limits per assistant.
    expect(pairs).toBe(196) // 131 → 133 at B52.36: /members reads its invite links and who joined by one.
  })

  for (const [addr, routes] of Object.entries(ADDRESS_ROUTES)) {
    it(`${addr} still asks for exactly the routes this file sweeps`, async () => {
      mockBff()
      at(addr)
      await settled()
      const actual = [...new Set(requested.filter((u) => u.startsWith('/api/')).map((u) => u.split('?')[0]))].sort()
      expect(actual).toEqual(routes)
    })
  }
})

// ─── the must-stay-green baseline ───────────────────────────────────────────

describe('with every request answered, no address reports a failure', () => {
  for (const addr of Object.keys(ADDRESS_ROUTES)) {
    it(`${addr} renders clean`, async () => {
      mockBff()
      at(addr)
      await settled()
      expect(pageText()).not.toMatch(FAILURE_WORDING)
      expect(document.querySelector('[role="alert"]')).toBeNull()
    })
  }
})

// ─── A. one 401 in flight is one message, and nothing else ──────────────────

describe('a single refused credential is never reported as a genuine fault', () => {
  for (const [addr, routes] of Object.entries(ADDRESS_ROUTES)) {
    for (const route of routes.filter((r) => !PUBLIC_ROUTES.has(r))) {
      it(`${addr} with only ${route} refused 401`, async () => {
        mockBff([[route, 401]])
        at(addr)
        await settled()
        // The bar is the one voice that may speak. If it is absent the case proved nothing —
        // the 401 never reached a panel — so this assertion is what stops a silent pass.
        await waitFor(() => expect(document.querySelector('[role="alert"]')).not.toBeNull(), { timeout: 5000 })
        const text = pageText()
        const spoke = text.match(/Couldn[’']t (load|check)[^.]*\.?/gi) ?? []
        expect(
          spoke,
          `${addr}: only ${route} was refused, and with a 401. Any panel saying "Couldn’t load" here is reporting a request that is not the one it is guarding.`,
        ).toEqual([])
      })
    }
  }
})

// ─── B. the inverse: a genuine fault must survive a 401 beside it ───────────
//
// Scoped to ONE card, because "the page says Couldn’t load somewhere" cannot tell which panel
// said it — a sibling's wording would answer for the one under test.

function cardNamed(name: RegExp): string {
  const heading = screen.getByRole('heading', { name })
  const card = heading.closest('div.rounded-card')
  expect(card, `no card found around the heading ${name}`).not.toBeNull()
  return (card?.textContent ?? '').replace(/\s+/g, ' ')
}

describe('a 500 next to a 401 is still a 500', () => {
  it('/spend: the mint-ledger card reports its OWN 500, not the LXC ledger’s 401', async () => {
    mockBff([
      ['/api/tokens/history', 500],
      ['/api/lxc/history', 401],
    ])
    at('/spend')
    await settled()
    const card = cardNamed(/Earned by model/i)
    expect(card, 'the mint ledger returned 500; "Unavailable." is the expired-credential placeholder and hides it').not.toMatch(/Unavailable\./)
    expect(card).toMatch(FAILURE_WORDING)
  })

  it('/overview (Overview) does this correctly — the control that says the product already knows the answer', async () => {
    mockBff([
      ['/api/tokens/history', 500],
      ['/api/lxc/history', 401],
    ])
    at('/overview')
    await settled()
    // Overview.tsx:327 — `ledger.isError ? <Failed what="the mint ledger" error={ledger.error} />`.
    // Same seam, same request, written the right way round. MUST STAY GREEN.
    expect(pageText()).toMatch(/Couldn[’']t load the mint ledger/i)
  })
})

// ─── the read that no session mechanism could see ───────────────────────────
//
// B57.42 — Documents you attach moved from /settings to /features, so these run there. Its read is
// areas/lens/Documents.tsx#readDistill. It threw
// `new Error(String(res.status))` while every other hand-rolled read in this app raises the
// shared ApiError on purpose and says so in a comment (track/data.ts, docs/api.ts, keysApi,
// topupApi, IssueList, DocsUpstreamCard, Sharing, Overview's probe). ALL THREE session
// mechanisms key on that type, so one untyped throw turned all three off at once:
//
//   1. isSessionExpired() → false, so no bar. Measured: `role="alert"` absent at /settings
//      under a 401 while every other gated address raised it.
//   2. App.tsx's `retry` — "a 401 is a verdict, not a flake" — does not apply, so the refusal
//      was RETRIED. Measured: /api/distill requested TWICE.
//   3. QueryCache.onError never invalidates ['auth-me'], so the gate is not re-probed.
//
// ⚠ AND THE SCREEN THEN GAVE ADVICE THAT WAS FALSE IN EXACTLY THAT STATE — "The buttons below
// still work" — which is the failure components/SessionExpiredBar.tsx was built to remove,
// arriving from the one direction that file could not reach: a panel that never learned the
// session was the problem.
//
// The type is the fix; the wording follows from it, because with the bar now showing, the old
// sentence would be a second voice under it. Both halves of this file are that one change.

/** Refuse by fragment AND method, so the read and the write can be refused independently. */
function mockDistill(readStatus: number | null, writeStatus: number | null) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const json = (v: unknown, status = 200) =>
      new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json(AUTHENTICATED)
    requested.push(`${method} ${url}`)
    if (url.includes('/api/distill')) {
      const refused = method === 'GET' ? readStatus : writeStatus
      if (refused !== null) return json({ error: 'refused' }, refused)
      return json({ distill_policy: 'always', converted: 0, vision_ocr: 0, days: 30 })
    }
    // B57.42 — /features reads its switches until Lens names the guardrails; answered at once, so the page settles.
    if (url === '/api/features') return json({ distill_policy: 'always', cache_poolable: true, guardrails: { injection: true, pii: true } })
    return json(bodyFor(url))
  })
}

const DISTILL_ADVICE = /buttons below still work/i
const RETRY_ADVICE = /You can try again/i

describe('the document-setting read is a first-class citizen of the session machinery', () => {
  it('a 401 is a verdict, not a flake — /api/distill is asked ONCE', async () => {
    mockDistill(401, null)
    at('/features')
    await waitFor(() => expect(document.querySelector('[role="alert"]')).not.toBeNull(), { timeout: 5000 })
    await settled()
    const reads = requested.filter((r) => r.startsWith('GET /api/distill'))
    // The client's retry rule is `failureCount < 1 && !(error instanceof ApiError && status === 401)`.
    // An untyped throw slips past the second half and the refusal is retried — the same refusal,
    // to the same dead credential, for the same answer.
    expect(reads, 'a refused credential was asked twice').toHaveLength(1)
  })

  it('the setting does not add a second diagnosis under the bar', async () => {
    mockDistill(401, null)
    at('/features')
    await waitFor(() => expect(document.querySelector('[role="alert"]')).not.toBeNull(), { timeout: 5000 })
    await settled()
    expect(pageText(), 'the bar has already said what happened; "the buttons still work" is both a second voice and false').not.toMatch(DISTILL_ADVICE)
  })

  it('but a GENUINE fault keeps the sentence AND its advice — must stay green', async () => {
    // THE CONTROL THAT STOPS THIS BECOMING "call every failure a session problem". On a 500 the
    // buttons really do still work and re-reading really is what happens, so the sentence is
    // correct and must not be traded away for a vaguer one.
    mockDistill(500, null)
    at('/features')
    await settled()
    await waitFor(() => expect(pageText()).toMatch(DISTILL_ADVICE), { timeout: 5000 })
    expect(document.querySelector('[role="alert"]'), 'a 500 is not a session problem').toBeNull()
  })

  it('the WRITE half too: a refused save does not tell you to try again', async () => {
    // Four lines from the read, the same shape. "You can try again" is the write half's version
    // of "the buttons below still work": true of a blip, false of a dead credential, and a third
    // voice under a bar that has already given the remedy.
    mockDistill(null, 401)
    at('/features')
    await settled()
    fireEvent.click(await screen.findByRole('button', { name: /Do not convert my documents/i }))
    await waitFor(() => expect(pageText()).toMatch(/did not save/i), { timeout: 5000 })
    expect(pageText()).not.toMatch(RETRY_ADVICE)
  })

  it('and a genuine save failure DOES — must stay green', async () => {
    mockDistill(null, 500)
    at('/features')
    await settled()
    fireEvent.click(await screen.findByRole('button', { name: /Do not convert my documents/i }))
    await waitFor(() => expect(pageText()).toMatch(/did not save/i), { timeout: 5000 })
    expect(pageText()).toMatch(RETRY_ADVICE)
  })
})
