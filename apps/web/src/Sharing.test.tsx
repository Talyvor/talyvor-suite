import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import postcss from 'postcss'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCalm } from '@talyvor/ui'

import { App, queryClient } from './App'
import { FIAT_KEY } from './areas/lens/money'

// Sharing.test.tsx — the consent surface.
//
// TWO THINGS ARE PINNED, and the first is why this file exists.
//
//  1. THE PROMISE IS BACKED. The signup screen tells people they can change this later in
//     Settings. The first draft said that while no settings route existed — a stale claim in a
//     brand-new file, about consent. So the route is asserted here: if /settings stops resolving
//     to the sharing control, this fails, and the sentence cannot quietly become false again.
//  2. THE SCREEN SHOWS WHAT IS STORED. The BFF returns the consent Lens RECORDED, and the screen
//     must render that rather than an optimistic echo of a click. A screen that shows the choice
//     you made rather than the one that took effect is the failure this whole path avoids.
//
// It also checks the copy states BOTH sides. Pre-declining means sharing only ever fires for
// people who actively opt in, so a screen that lists only the risk would quietly end the earning
// half of the product — and a screen that lists only the benefit would be selling. Both must be
// present, which is a property worth a test even though it is words.

function mockBff(
  cachePoolable: boolean,
  needsChoice = false,
  writes: unknown[] = [],
  email = 'alice@example.com',
  account?: { account_type: 'personal' | 'business'; money_kind: 'fiat' | 'stablecoin' | 'hybrid' },
  urls: string[] = [],
) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    urls.push(url)
    if (url === '/api/workspace/account' && account) {
      return new Response(JSON.stringify(account), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    // B61.148 — Track's roster answers 503 where the workspace has none, as it did for a new Personal account.
    if (url === '/api/members' && account?.account_type === 'personal') {
      return new Response(JSON.stringify({ error: 'track_unavailable' }), { status: 503, headers: { 'Content-Type': 'application/json' } })
    }
    if (url === '/auth/me') {
      return new Response(
        JSON.stringify({
          mode: 'oidc',
          authenticated: true,
          user: { sub: 'sub-alice', email },
          workspace_id: 'uabcdefghijklmnopqrstuvwxy',
          cache_poolable: cachePoolable,
          needs_pooling_choice: needsChoice,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === '/api/agents') {
      // A workspace this login just created: no agents, so Home opens its onboarding.
      return new Response(
        JSON.stringify({ workspace_balance_ulxc: 0, allocated_ulxc: 0, unallocated_ulxc: 0, spent_ulxc: 0, agents: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    // B57.42 — who is signed in, and as what, for Settings' first line.
    if (url === '/api/members') {
      return new Response(JSON.stringify([{ id: 'm1', name: 'Alice', email: 'alice@example.com', role: 'owner', avatar_url: '' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === '/api/workspace/name') {
      return new Response(JSON.stringify({ id: 'uabcdefghijklmnopqrstuvwxy', name: 'Alice’s team' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    // B61.146 — a person who signed in by phone: no email, no Talyvor name yet, only the number.
    if (url === '/api/people/finding') {
      return new Response(
        JSON.stringify({ name: '', email: '', phone: '+447700900123', by_name: false, by_phone: false, by_email: false }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === '/api/pooling' && init?.method === 'POST') {
      writes.push(JSON.parse(String(init.body)))
      return new Response(JSON.stringify({ cache_poolable: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
}

describe('sharing consent', () => {
  beforeEach(() => {
    // Each case seeds a different /auth/me answer; a cached probe from the previous one would
    // silently be the thing asserted against.
    queryClient.clear()
    window.history.pushState({}, '', '/money')
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('/settings resolves to the sharing switch, so the signup promise is not stale', async () => {
    mockBff(true)
    window.history.pushState({}, '', '/settings')
    render(<App />)
    const sw = await screen.findByRole('switch', { name: 'Share my answers' })
    expect(screen.getByRole('heading', { name: 'Shared answers' })).toBeInTheDocument()
    // Both sides of the trade, in one line: the saving and the royalty, and that the answer leaves for another company.
    const card = screen.getByTestId('settings-sharing')
    expect(card).toHaveTextContent(/served to another company/)
    expect(card).toHaveTextContent(/repeated questions cost less/)
    expect(card).toHaveTextContent(/never shared/)
    expect(sw).toBeInTheDocument()
  })

  it('renders the RECORDED state, not a pressed one', async () => {
    const writes: unknown[] = []
    // Lens recorded "off", and keeps saying so whatever is pressed: the switch follows Lens, not the press.
    mockBff(false, false, writes)
    window.history.pushState({}, '', '/settings')
    render(<App />)
    const sw = await screen.findByRole('switch', { name: 'Share my answers' })
    await waitFor(() => expect(sw).not.toBeDisabled())
    expect(sw).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(sw)
    await waitFor(() => expect(writes).toEqual([{ cache_poolable: true }]))
    await waitFor(() => expect(sw).not.toBeDisabled())
    expect(sw).toHaveAttribute('aria-checked', 'false')
  })

  // B57.42 — one page that links every setting.
  it('links every settings page, and Documents you attach is not among them', async () => {
    mockBff(true)
    window.history.pushState({}, '', '/settings')
    render(<App />)
    const pages = await screen.findByRole('navigation', { name: 'Settings pages' })
    const hrefs = Array.from(pages.querySelectorAll('a')).map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual([
      '/settings/profile',
      '/settings/devices',
      '/settings/security',
      '/settings/connect',
      '/members',
      '/billing',
      '/settings/team',
      '/settings/verification',
      '/settings/payout-details',
      '/settings/terms',
      '/settings/wallet-webhooks',
      '/settings/webhooks',
      '/settings/email-branding',
      '/settings/help',
      '/settings/data',
      '/settings/close',
    ])
    expect(await screen.findByText('Signed in as Alice, the owner of Alice’s team.')).toBeInTheDocument()
    expect(within(pages).getByRole('link', { name: /^Members/ })).toHaveTextContent('1 person')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(screen.queryByText('Documents you attach')).not.toBeInTheDocument()
  })

  // B68.33 — Talyvor Chat's card in Settings opens screen 11 in a panel over Settings.
  it('Who can read what opens from Settings in a panel, with what Talyvor can and can’t read', async () => {
    mockBff(true)
    window.history.pushState({}, '', '/settings')
    render(<App />)
    const card = await screen.findByRole('navigation', { name: 'Chats' })
    fireEvent.click(within(card).getByRole('link', { name: /^Who can read what/ }))
    const panel = await screen.findByRole('dialog', { name: 'Who can read what' })
    expect(window.location.pathname).toBe('/settings/privacy')
    expect(within(panel).getByText('Talyvor can’t read your chats with people.')).toBeInTheDocument()
    const cant = within(panel).getByRole('heading', { name: 'Talyvor can’t read' }).closest('section')!
    expect(cant).toHaveTextContent('A chat between people')
    expect(cant).toHaveTextContent('Your backup')
    const can = within(panel).getByRole('heading', { name: 'Talyvor can read' }).closest('section')!
    expect(can).toHaveTextContent('A chat with an agent in it')
    expect(can).not.toHaveTextContent('A chat between people')
    expect(within(panel).getByText(/^Juno is an AI agent\. Talyvor’s agent service/)).toBeInTheDocument()
    // The page behind is still Settings.
    expect(screen.getByRole('navigation', { name: 'Settings pages' })).toBeInTheDocument()
  })

  // B61.146 — walk-through D: Settings read "Signed in as ." for a person with no email.
  it('a person with only a phone number is signed in as that number, never as nothing', async () => {
    mockBff(true, false, [], '')
    window.history.pushState({}, '', '/settings')
    render(<App />)
    expect(await screen.findByText('Signed in as +447700900123.')).toBeInTheDocument()
    expect(screen.queryByText('Signed in as .')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  // B61.148 — walk-through E: Settings, Team and roles and Capability terms asked Track for a Personal account's
  // members and got 503. A Personal account has no team (B59.10), so none of the three asks.
  it.each(['/settings', '/settings/team', '/settings/terms'])('a Personal account never asks for members on %s', async (path) => {
    const urls: string[] = []
    mockBff(true, false, [], 'alice@example.com', { account_type: 'personal', money_kind: 'fiat' }, urls)
    window.history.pushState({}, '', path)
    render(<App />)
    expect(await screen.findByText('Signed in as alice@example.com.')).toBeInTheDocument()
    await waitFor(() => expect(urls).toContain('/api/workspace/account'))
    expect(urls).not.toContain('/api/members')
  })

  // B57.228 — as Pocket Live's w-settings draws it: a row among the settings saying what is chosen, which opens its sheet.
  it('Look and sound: a settings row that opens its sheet: Follow my computer, Light or Dark', async () => {
    mockBff(true)
    window.history.pushState({}, '', '/settings')
    render(<App />)
    const pages = await screen.findByRole('navigation', { name: 'Settings pages' })
    const row = within(pages).getByRole('button', { name: 'Look and sound' })
    expect(row).toHaveAccessibleDescription('Follows your computer, sounds off')
    expect(screen.queryByRole('button', { name: /Switch to (dark|light) theme/ })).not.toBeInTheDocument()
    fireEvent.click(row)
    const sheet = screen.getByRole('dialog', { name: 'Look and sound' })
    const look = within(sheet).getByRole('radiogroup', { name: 'Look' })
    expect(within(look).getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(['Follow my computer', 'Light', 'Dark'])
    expect(within(look).getByRole('radio', { name: 'Follow my computer' })).toHaveAccessibleDescription('Light by day, dark by night')
    expect(within(look).getByRole('radio', { name: 'Follow my computer' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(within(look).getByRole('radio', { name: 'Dark' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(window.localStorage.getItem('talyvor-theme')).toBe('dark')
    expect(within(look).getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true')
    expect(row).toHaveAccessibleDescription('Dark, sounds off')
    // Follow my computer keeps no choice, so every load asks the device.
    fireEvent.click(within(look).getByRole('radio', { name: 'Follow my computer' }))
    expect(window.localStorage.getItem('talyvor-theme')).toBeNull()
    expect(within(look).getByRole('radio', { name: 'Follow my computer' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(within(look).getByRole('radio', { name: 'Light' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })

  it('Look and sound: Sounds is off by default, kept when switched on, plays moneyin once then, and kept when switched off', async () => {
    mockBff(true)
    window.history.pushState({}, '', '/settings')
    render(<App />)
    const row = await screen.findByRole('button', { name: 'Look and sound' })
    expect(row).toHaveAccessibleDescription(/, sounds off$/)
    fireEvent.click(row)
    const sheet = screen.getByRole('dialog', { name: 'Look and sound' })
    expect(sheet).toHaveTextContent('SoundsSoft sounds when money moves')
    const sounds = within(sheet).getByRole('switch', { name: 'Sounds' })
    expect(sounds).toHaveAttribute('aria-checked', 'false')
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play')
    fireEvent.click(sounds)
    expect(sounds).toHaveAttribute('aria-checked', 'true')
    expect(window.localStorage.getItem('talyvor-sounds')).toBe('on')
    expect(row).toHaveAccessibleDescription(/, sounds on$/)
    expect(play.mock.contexts.map((el) => new URL((el as HTMLAudioElement).src).pathname)).toEqual(['/sounds/moneyin.wav'])
    play.mockRestore()
    fireEvent.click(sounds)
    expect(sounds).toHaveAttribute('aria-checked', 'false')
    expect(window.localStorage.getItem('talyvor-sounds')).toBe('off')
  })

  it('Show amounts in: pounds or euros beside LXC, dollars by default', async () => {
    mockBff(true)
    window.history.pushState({}, '', '/settings')
    render(<App />)
    const show = await screen.findByRole('tablist', { name: 'Show amounts in' })
    expect(within(show).getByRole('tab', { name: 'US dollars' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(within(show).getByRole('tab', { name: 'Pounds' }))
    expect(window.localStorage.getItem(FIAT_KEY)).toBe('GBP')
    expect(within(show).getByRole('tab', { name: 'Pounds' })).toHaveAttribute('aria-selected', 'true')
    window.localStorage.removeItem(FIAT_KEY)
  })

  // B28.8 — the full-screen disclosure is gone. A new workspace opens the app, and sharing is one line
  // on Home's onboarding: the box is what Lens recorded, and one click changes it.
  it('a new workspace is never blocked: the app renders, with sharing one line to untick', async () => {
    const writes: unknown[] = []
    mockBff(true, true, writes)
    render(<App />)
    // B68.7 — the login that created the workspace is sent to `/`, the first screen, which is Chats; Home's onboarding,
    // with its sharing line, is Money, the rail's next entry.
    const nav = await screen.findByRole('navigation', { name: /sections/i })
    await waitFor(() => expect(window.location.pathname).toBe('/chats'))
    fireEvent.click(within(nav).getByRole('link', { name: 'Money' }))
    const box = await screen.findByRole('checkbox', { name: /Share answers with other companies/i })
    expect(window.location.pathname).toBe('/money')
    expect(screen.queryByText(/Share your answers, and earn from them/i)).not.toBeInTheDocument()
    expect(box).toBeChecked()
    expect(box.closest('label')).toHaveTextContent(/On now; untick to stop/)

    fireEvent.click(box)
    await waitFor(() => expect(writes).toEqual([{ cache_poolable: false }]))
  })
})

// ── B61.158 — calm: Settings' Calm switch, and the computer's reduced motion followed whatever the switch says ─────────
//
// The page as Andrei measured it on Home: six never-ending animations (the five washes and the sheen), a light that
// follows the pointer on a card, and the sidebar marker's spring when an entry is pressed. Read here off the shipped
// theme.css against the real page: which of its rules, outside any media query, match the element as it is now. With
// reduced motion asked for, the media-query rules also apply; this asks of the attribute that holds for either.

const themeCss = readFileSync(resolve(import.meta.dirname, '../../../packages/ui/src/theme.css'), 'utf8')

/** Whether a top-level rule of theme.css matching `el` (or its ::before / ::after) declares `prop` as `ok` says. */
function declares(el: Element, pseudo: '' | '::before' | '::after', prop: string, ok: (value: string, important: boolean) => boolean) {
  let found = false
  postcss.parse(themeCss).walkDecls(prop, (d) => {
    const rule = d.parent as postcss.Rule | undefined
    if (rule?.type !== 'rule' || rule.parent?.type !== 'root' || !ok(d.value.trim(), Boolean(d.important))) return
    for (const sel of rule.selectors) {
      if (pseudo ? !sel.endsWith(pseudo) : sel.includes('::')) continue
      if (el.matches(pseudo ? sel.slice(0, -pseudo.length) : sel)) found = true
    }
  })
  return found
}

const stopsAnimation = (v: string, important: boolean) => v === 'none' && important
const runsForever = (v: string) => /\binfinite\b/.test(v)

/** The six animations, the aura and the marker as the page draws them now. */
function motionNow() {
  const washes = [...document.querySelectorAll('.pk-bg-tint i')]
  const sheen = document.querySelector('.pk-bg-satin')
  const card = document.querySelector('.pk-card')
  const marker = document.querySelector('[data-nav-marker]')
  expect(washes).toHaveLength(5)
  expect(sheen && card && marker, 'the page draws no sheen, card or sidebar marker to look at').toBeTruthy()
  const six = [...washes.map((w) => [w, ''] as const), [sheen!, '::before'] as const]
  return {
    running: six.filter(([el, pseudo]) => declares(el, pseudo, 'animation', runsForever) && !declares(el, pseudo, 'animation', stopsAnimation)).length,
    aura: !declares(card!, '::after', 'display', (v) => v === 'none'),
    bounce: !declares(marker!, '', 'transition', stopsAnimation),
  }
}

describe('B61.158 — Calm, and the computer asking for reduced motion', () => {
  beforeEach(() => {
    queryClient.clear()
    window.localStorage.removeItem('talyvor-calm')
    useCalm.setState({ on: false })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.localStorage.removeItem('talyvor-calm')
    useCalm.setState({ on: false })
  })

  it('with neither, the page moves as today: six animations, the aura and the bounce', async () => {
    mockBff(true)
    window.history.pushState({}, '', '/settings')
    render(<App />)
    await screen.findByRole('button', { name: 'Look and sound' })
    expect(document.documentElement).not.toHaveAttribute('data-calm')
    expect(motionNow()).toEqual({ running: 6, aura: true, bounce: true })
  })

  it('with reduced motion asked for, none of the six runs, no aura is drawn and the sidebar does not bounce', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: /prefers-reduced-motion:\s*reduce/.test(query),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }))
    mockBff(true)
    window.history.pushState({}, '', '/settings')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Look and sound' }))
    // Whatever the switch says: it is still off.
    const sheet = screen.getByRole('dialog', { name: 'Look and sound' })
    expect(within(sheet).getByRole('switch', { name: 'Calm' })).toHaveAttribute('aria-checked', 'false')
    expect(sheet).toHaveTextContent('CalmYour computer asks for less motion, so nothing moves')
    expect(document.documentElement).toHaveAttribute('data-calm')
    expect(motionNow()).toEqual({ running: 0, aura: false, bounce: false })
  })

  it('Calm is off by default; on, none of the six runs, no aura and no bounce; kept per browser; off, as today', async () => {
    mockBff(true)
    window.history.pushState({}, '', '/settings')
    render(<App />)
    const row = await screen.findByRole('button', { name: 'Look and sound' })
    fireEvent.click(row)
    const sheet = screen.getByRole('dialog', { name: 'Look and sound' })
    expect(sheet).toHaveTextContent('CalmThe background stays still')
    const calm = within(sheet).getByRole('switch', { name: 'Calm' })
    expect(calm).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(calm)
    expect(calm).toHaveAttribute('aria-checked', 'true')
    expect(window.localStorage.getItem('talyvor-calm')).toBe('on')
    expect(row).toHaveAccessibleDescription(/, sounds (on|off), calm$/)
    expect(document.documentElement).toHaveAttribute('data-calm')
    expect(motionNow()).toEqual({ running: 0, aura: false, bounce: false })
    fireEvent.click(calm)
    expect(window.localStorage.getItem('talyvor-calm')).toBeNull()
    expect(document.documentElement).not.toHaveAttribute('data-calm')
    expect(motionNow()).toEqual({ running: 6, aura: true, bounce: true })
  })
})
