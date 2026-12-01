// B25.5 — two scenarios that take their list from the coverage map's inventory rather than from a
// hand list, so a screen or a Lens read added tomorrow is tested tomorrow:
//
//   every-screen  every screen a customer can open, opened as a person does: the console's own heading
//                 names it (a page in the right panel, its panel; a public page shows a heading), nothing
//                 says "Nothing at this address", and while it loads the browser sees no page error and the
//                 BFF answers no 5xx. A screen of an area the workspace does not have goes Home (B59.2): to /, which
//                 since B68.7 opens Chats.
//   lens-reads    every read of the Lens API a customer's key can make (GET, no parameter but the
//                 workspace) answers within 15 s and never with a server error.
//
// Neither spends: no screen is submitted, and a read costs nothing.

import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright'
import { type Entry, Matcher, cannotTest } from './coverage.ts'
import type { Scenario, ScenarioCtx } from './scenarios.ts'

const HEADING_TIMEOUT_MS = 20_000
const SETTLE_TIMEOUT_MS = 5_000
const READ_TIMEOUT_MS = 15_000

/** Where a screen with a parameter is opened from: the nearest screen above it (/track for /track/issues/:id). */
function parentOf(screen: Entry, screens: readonly Entry[]): Entry | undefined {
  return screens
    .filter((s) => s.path !== '/' && screen.path.startsWith(`${s.path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0]
}

/**
 * B17.491 — a screen behind a switch that is off, and where the app sends a person instead, by design. /money/card goes
 * to Spending until a live card issuer serves the card (PhysicalCard.tsx, B60.6), and physical-card checks that Spending
 * shows no link to it. Once the switch is on, the screen names itself and is checked like any other.
 */
export const SWITCHED_OFF: Readonly<Record<string, { to: string; heading: string; why: string }>> = {
  '/money/card': { to: '/money/spending', heading: 'Spending', why: 'the physical card is switched off until a live card issuer serves it (B60.6)' },
}

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../..')

/** B68.7 — where / (Home, until then) lands: Chats, at /chats, under its heading. */
export const FIRST_SCREEN = { path: '/chats', heading: 'Chats' } as const

/** B17.529 — the web app's AREA_PATHS (apps/web/src/lib/workspaceAreas.tsx): each address and the area it belongs to. */
export function areaPathsFrom(src: string): { path: string; area: string }[] {
  return [...src.matchAll(/\{\s*path:\s*'([^']+)',\s*area:\s*'([^']+)'\s*\}/g)].map((m) => ({ path: m[1], area: m[2] }))
}

/** The area a screen's address belongs to, as the web app's areaOfPath finds it; undefined for a launch screen. */
export function areaOf(path: string, areaPaths: readonly { path: string; area: string }[]): string | undefined {
  const at = path.replace(/\/\*$/, '')
  return areaPaths.find((e) => at === e.path || at.startsWith(`${e.path}/`))?.area
}

/**
 * B17.529 — whether a screen's area is off for this workspace: then its address goes to Home by design (B59.2) — to /,
 * which opens Chats since B68.7 (FIRST_SCREEN). Read
 * once a run from the BFF, as the console reads it; undefined while it is not known, so nothing is excused.
 */
interface OffArea {
  paths: readonly { path: string; area: string }[]
  /** The screen's area when this workspace does not have it. */
  off: (screen: Entry) => Promise<string | undefined>
}

/**
 * Opens `path` and reads what a person would: the heading, the catch-all's sentence, page errors and
 * the BFF's 5xx while it loads. The problems found, how long it took to settle, and where a switched-off screen went.
 */
async function visit(ctx: ScenarioCtx, page: Page, origin: string, path: string, screen: Entry, offArea: OffArea): Promise<{ problems: string[]; ms: number; off?: string }> {
  const errors: string[] = []
  const failed: string[] = []
  const onError = (e: Error) => errors.push(e.message.slice(0, 160))
  const onResponse = (r: { status(): number; url(): string; request(): { method(): string } }) => {
    const url = new URL(r.url())
    if (r.status() >= 500 && url.origin === origin) failed.push(`${r.request().method()} ${url.pathname} answered ${r.status()}`)
  }
  page.on('pageerror', onError)
  page.on('response', onResponse)
  const t0 = Date.now()
  const problems: string[] = []
  let off: string | undefined
  try {
    await page.goto(origin + path)
    // A console screen's heading is its title; a public page names itself in its own heading. B17.529 — a page that
    // opens in the right panel (B61.121) is named by the panel, over the page behind it, which keeps its own heading.
    const h1 = (name: string) => page.getByRole('heading', { level: 1, name, exact: true })
    const named = screen.panel === undefined ? h1(screen.feature) : h1(screen.feature).or(page.getByRole('dialog', { name: screen.feature, exact: true }))
    const switched = SWITCHED_OFF[screen.path]
    // The heading a screen may show instead: where its switch sends a person, or the first screen (Chats, B68.7) for an
    // area that may be off.
    const instead = switched?.heading ?? (areaOf(screen.path, offArea.paths) === undefined ? undefined : FIRST_SCREEN.heading)
    const heading = screen.public === true
      ? page.getByRole('heading').first()
      : instead === undefined ? named.first() : named.or(h1(instead)).first()
    let shown = await heading.waitFor({ state: 'visible', timeout: HEADING_TIMEOUT_MS }).then(() => true, () => false)
    await page.waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined)
    if (shown && instead !== undefined && (await named.count()) === 0) {
      // The other heading showed: right only on the screen the switch sends a person to, or the first screen when the
      // area is off.
      const at = new URL(page.url()).pathname
      const area = switched === undefined && at === FIRST_SCREEN.path ? await offArea.off(screen) : undefined
      if (switched !== undefined && at === switched.to) off = `switched off, so it lands on ${switched.to} — ${switched.why}`
      else if (area !== undefined) off = `its area, ${area}, is off for this workspace, so it lands on ${FIRST_SCREEN.heading} (B59.2, B68.7)`
      else shown = false
    }
    if (!shown) {
      const said = (await page.getByRole('heading', { level: 1 }).first().innerText({ timeout: 1_000 }).catch(() => '')).trim()
      const panel = screen.panel === undefined ? '' : (await page.locator('[data-page-panel] h2').first().innerText({ timeout: 1_000 }).catch(() => '')).trim()
      const says = [said !== '' ? `it says "${said}"` : '', panel !== '' ? `its panel "${panel}"` : ''].filter((x) => x !== '').join(', ')
      problems.push(screen.public === true ? 'no heading' : `no heading "${screen.feature}"${says !== '' ? ` (${says})` : ''}`)
    }
    if ((await page.getByText('Nothing at this address').count()) > 0) problems.push('it says "Nothing at this address"')
  } catch (e) {
    problems.push(`did not open: ${(e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 160)}`)
  } finally {
    page.off('pageerror', onError)
    page.off('response', onResponse)
  }
  const ms = Date.now() - t0
  ctx.app.screenTimed(path, problems.length === 0 ? 200 : 0, ms)
  return { problems: [...problems, ...errors.map((m) => `page error: ${m}`), ...failed], ms, off }
}

export function everyScreen(): Scenario {
  return {
    id: 'every-screen',
    owner: 'talyvor-suite',
    title: 'every screen a customer can open shows its name, with no page error and no 5xx while it loads',
    run: async (ctx) => {
      const screens = ctx.env.inventory.screens
      const origin = new URL(ctx.app.page.url()).origin
      const page = await ctx.app.context.newPage()
      const areaPaths = areaPathsFrom(await readFile(join(REPO, 'apps/web/src/lib/workspaceAreas.tsx'), 'utf8').catch(() => ''))
      let on: Promise<string[] | undefined> | undefined
      const offArea: OffArea = {
        paths: areaPaths,
        off: async (s) => {
          const area = areaOf(s.path, areaPaths)
          if (area === undefined) return undefined
          // GET /api/workspace/areas, as the console reads it (B59.38): the areas this workspace has.
          on ??= page.request
            .get(`${origin}/api/workspace/areas`)
            .then(async (r) => (r.ok() ? ((await r.json()) as { areas?: string[] }).areas : undefined))
            .catch(() => undefined)
          const areas = await on
          return areas !== undefined && !areas.includes(area) ? area : undefined
        },
      }
      const opened = new Map<string, string>() // a screen's pattern → the address it was opened at
      const wrong: string[] = []
      const where: string[] = []
      let count = 0
      let offCount = 0
      try {
        for (const s of screens) {
          const why = cannotTest(s)
          if (why !== undefined) {
            ctx.evidence.push({ note: `${s.path}: not opened — ${why}` })
            continue
          }
          let path = s.path
          if (s.path.includes(':')) {
            // Opened the way a person reaches it: from the list above it, by its first link.
            const parent = parentOf(s, screens)
            const from = parent === undefined ? undefined : parent.path.includes(':') ? opened.get(parent.path) : parent.path
            if (from === undefined) {
              ctx.evidence.push({ note: `${s.path}: not opened — nothing above it was opened` })
              continue
            }
            await page.goto(origin + from)
            await page.waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined)
            const match = new Matcher([s], false)
            const hrefs = await page.locator('a[href]').evaluateAll((as) => as.map((a) => new URL((a as HTMLAnchorElement).href).pathname))
            const link = hrefs.find((h) => match.match('GET', h) !== undefined)
            if (link === undefined) {
              ctx.evidence.push({ note: `${s.path}: not opened — ${from} has no link to one yet (a new workspace has none)` })
              continue
            }
            path = link
          }
          const { problems, ms, off } = await visit(ctx, page, origin, path, s, offArea)
          count++
          if (off !== undefined && problems.length === 0) offCount++
          opened.set(s.path, path)
          ctx.evidence.push({ note: off !== undefined && problems.length === 0
            ? `${path} (${s.feature}): ${off}`
            : `${path} (${s.feature}) — ${(ms / 1000).toFixed(1)} s${problems.length > 0 ? `: ${problems.join('; ')}` : ''}` })
          if (problems.length > 0) {
            wrong.push(`${path}: ${problems.join('; ')}`)
            where.push(path)
          }
        }
      } finally {
        await page.close()
      }
      return wrong.length === 0
        ? { pass: true, detail: `${count} screens opened: each named itself${offCount > 0 ? ` or, switched off or in an area this workspace does not have, landed where it should (${offCount})` : ''}, with no page error and no 5xx` }
        : { pass: false, detail: `${wrong.length} of ${count} screens wrong — ${wrong.join(' | ')}`, where }
    },
  }
}

/** B29.2, B58.16, B17.475 — the dark planes, as the browser paints them: the canvas is Pocket's page #0F1013
 *  (packages/ui/src/theme.css), the logo kit's dark page.
 *  B17.567 — since B61.125 (Pocket Live, 26 Nov pass, DESIGN.md section 6.0, which wins over the rest of section 6) the
 *  sidebar beside the page is glass: the page colour at 30% over a 26 px blur, with a hairline of ink #F2F3F5 at 9% on
 *  its right edge. The browser writes a colour-mixed plane as color(srgb …), so each plane is read as its four numbers. */
export const DARK_PLANES = {
  canvas: { rgba: [15, 16, 19, 1], says: 'rgb(15, 16, 19)' },
  sidebar: { rgba: [15, 16, 19, 0.3], says: 'the page #0F1013 at 30%' },
  hairline: { rgba: [242, 243, 245, 0.09], says: 'ink #F2F3F5 at 9%' },
} as const
export const SIDEBAR_BLUR = 'blur(26px)'

/** rgb(…), rgba(…) or color(srgb …) as 0–255 channels and an alpha; null for anything else. */
export function readColour(css: string): [number, number, number, number] | null {
  const srgb = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/.exec(css)
  if (srgb !== null) return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255, srgb[4] === undefined ? 1 : Number(srgb[4])]
  const rgb = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(css)
  if (rgb !== null) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])]
  return null
}

function samePlane(css: string, want: readonly number[]): boolean {
  const got = readColour(css)
  return got !== null && got.every((v, i) => Math.abs(v - want[i]!) <= (i === 3 ? 0.01 : 1))
}

export function brandPlanes(): Scenario {
  return {
    id: 'brand-planes',
    owner: 'talyvor-suite',
    items: ['B29.2', 'B58.16', 'B17.475', 'B17.567'],
    title: 'in the dark theme the page canvas is Pocket’s page and the sidebar is its glass, set apart by its hairline',
    run: async (ctx) => {
      // B68.7 — the first screen is Chats, at its own address ('/' only redirects there).
      const page = await ctx.app.tab(FIRST_SCREEN.path)
      try {
        await page.locator('aside[aria-label="Primary"]').waitFor({ state: 'attached', timeout: HEADING_TIMEOUT_MS })
        // The theme a person picks is the attribute on <html>; setting it here leaves their stored choice alone.
        const seen = await page.evaluate(() => {
          document.documentElement.setAttribute('data-theme', 'dark')
          const aside = document.querySelector('aside[aria-label="Primary"]')
          const bg = (el: Element | null) => (el === null ? 'no element' : getComputedStyle(el).backgroundColor)
          return {
            canvas: bg(document.body),
            sidebar: bg(aside),
            hairline: aside === null || getComputedStyle(aside).borderRightWidth === '0px' ? 'no hairline' : getComputedStyle(aside).borderRightColor,
            blur: aside === null ? 'no element' : getComputedStyle(aside).backdropFilter,
          }
        })
        ctx.evidence.push({ note: `dark: canvas ${seen.canvas}, sidebar ${seen.sidebar} over ${seen.blur}, its hairline ${seen.hairline}` })
        const wrong = (Object.keys(DARK_PLANES) as (keyof typeof DARK_PLANES)[])
          .filter((k) => !samePlane(seen[k], DARK_PLANES[k].rgba))
          .map((k) => `the ${k} is ${seen[k]}, not ${DARK_PLANES[k].says}`)
        if (!seen.blur.includes(SIDEBAR_BLUR)) wrong.push(`the sidebar's glass is ${seen.blur}, not over a ${SIDEBAR_BLUR}`)
        return wrong.length === 0
          ? { pass: true, detail: `dark canvas ${seen.canvas} and the sidebar's glass ${seen.sidebar} over ${seen.blur} with its hairline ${seen.hairline}, as Pocket Live draws them` }
          : { pass: false, detail: wrong.join('; '), where: [FIRST_SCREEN.path] }
      } finally {
        await page.close()
      }
    },
  }
}

/**
 * B57.8 — Pocket's shell, as the browser paints it in the dark theme: every row in the sidebar carries its 20px line
 * icon, the selected row (Home, on /) sits on the cloud in ink, as Pocket's own colours read on the page, and the top
 * bar holds the search that opens ⌘K, Pause every agent and the avatar to Settings, with no page title or Sign out.
 * B17.520 — the cloud is the row's own, or (B61.74) the sliding marker's while it sits under the row. B17.568 — the
 * cloud and the ink are read in the sidebar, where the row sits, so on the glass they are the glass's.
 * B68.7 — the rail of four: each entry's icon is 22px over its word, the selected entry on /chats is Chats (its count of
 * what waits is not part of its name), and the top bar has lost the avatar: Settings is the rail's own entry.
 */
export const RAIL_ICON_PX = 22

/** B68.7 — an entry's words without the count of what waits drawn at its top ("Chats2 waiting" is Chats). */
export const entryName = (text: string): string => text.replace(/\s*\d+ waiting$/, '').trim()

export function appShell(): Scenario {
  return {
    id: 'app-shell',
    owner: 'talyvor-suite',
    items: ['B29.7', 'B57.8'],
    title: 'every rail entry carries its icon, the selected entry is ink on the cloud, and the top bar is search and Pause every agent, with no avatar',
    run: async (ctx) => {
      // B68.7 — the first screen is Chats, at its own address ('/' only redirects there).
      const page = await ctx.app.tab(FIRST_SCREEN.path)
      try {
        const nav = page.getByRole('navigation', { name: 'Sections' })
        await nav.locator('a[aria-current="page"]').waitFor({ timeout: HEADING_TIMEOUT_MS })
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
        await page.waitForTimeout(400)
        const seen = await page.evaluate((iconPx) => {
          const nav = document.querySelector('nav[aria-label="Sections"]')!
          // The logo is named, not a row; Privacy and Terms are the two policy links at the foot, with no icon.
          const rows = Array.from(nav.querySelectorAll('a[href]:not([aria-label])')).filter((a) => !['/privacy', '/terms'].includes(a.getAttribute('href') ?? ''))
          const bare = rows
            .filter((a) => {
              const svg = a.querySelector('svg[data-icon]')
              return svg === null || svg.getBoundingClientRect().width !== iconPx
            })
            .map((a) => (a.textContent ?? '').trim())
          const active = nav.querySelector('a[aria-current="page"]')
          // B17.520 — since B61.74 the cloud is the sidebar's one marker, sliding under the selected row, and the row
          // itself is transparent: the marker is read where it sits, and only counts while it covers that row.
          const mark = nav.querySelector('[data-nav-marker]')
          const marker = (() => {
            if (mark === null || active === null) return null
            const m = mark.getBoundingClientRect()
            const r = active.getBoundingClientRect()
            const style = getComputedStyle(mark)
            return { bg: style.backgroundColor, opacity: style.opacity, under: Math.abs(m.top - r.top) <= 1 && Math.abs(m.height - r.height) <= 1 }
          })()
          // Pocket's own colours, as the page resolves them, so the row is held to the tokens rather than to numbers here.
          // B17.568 — read where the row sits: on the Shell's glass (B61.125) the cloud is the page colour at 68%, so a
          // probe on <body>, outside the glass, read the solid cloud the sidebar no longer draws.
          const probe = document.createElement('span')
          const host = mark?.parentElement ?? nav
          host.append(probe)
          probe.style.color = 'var(--cloud)'
          const cloud = getComputedStyle(probe).color
          probe.style.color = 'var(--ink)'
          const ink = getComputedStyle(probe).color
          probe.remove()
          const bar = document.querySelector('header')
          const named = (sel: string) => Array.from(bar?.querySelectorAll(sel) ?? []).map((el) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim())
          return {
            rows: rows.length,
            bare,
            active: active ? (active.textContent ?? '').trim() : null,
            activeBg: active ? getComputedStyle(active).backgroundColor : 'none',
            activeInk: active ? getComputedStyle(active).color : 'none',
            marker,
            cloud,
            ink,
            buttons: named('button'),
            links: named('a[href]'),
            title: bar?.querySelector('h1')?.textContent ?? null,
          }
        }, RAIL_ICON_PX)
        seen.active = seen.active === null ? null : entryName(seen.active)
        ctx.evidence.push({
          note: `${seen.rows} sidebar rows, ${seen.bare.length} without an icon; selected "${seen.active}" ${seen.activeInk} on ${seen.activeBg === 'rgba(0, 0, 0, 0)' && seen.marker?.under ? `its marker ${seen.marker.bg}` : seen.activeBg}; top bar: ${[...seen.buttons, ...seen.links].join(' · ')}`,
        })
        const wrong: string[] = []
        if (seen.rows === 0) wrong.push('the sidebar has no rows')
        if (seen.bare.length > 0) wrong.push(`no ${RAIL_ICON_PX}px icon on ${seen.bare.join(', ')}`)
        if (seen.active !== FIRST_SCREEN.heading) wrong.push(`on ${FIRST_SCREEN.path} the selected row is ${seen.active ?? 'nothing'}, not ${FIRST_SCREEN.heading}`)
        const m = seen.marker
        const onMarker = m !== null && m.under && m.opacity === '1' && m.bg === seen.cloud
        if (seen.activeBg !== seen.cloud && !onMarker) {
          const under = m === null ? '' : `, its marker ${m.bg} at opacity ${m.opacity}${m.under ? '' : ' and not under it'}`
          wrong.push(`the selected row is on ${seen.activeBg}${under}, not the cloud ${seen.cloud}`)
        }
        if (seen.activeInk !== seen.ink) wrong.push(`the selected row is ${seen.activeInk}, not the ink ${seen.ink}`)
        if (!seen.buttons.some((b) => b.startsWith('Search agents, payees, bills'))) wrong.push('the top bar has no search')
        if (!seen.buttons.includes('Pause every agent') && !seen.buttons.includes('Start every agent again')) wrong.push('the top bar has no Pause every agent')
        // B68.7 — the avatar left the top bar: Settings is the rail's own entry.
        if (seen.links.includes('Settings and sign out')) wrong.push('the top bar still carries the avatar to Settings')
        if (seen.buttons.includes('Sign out')) wrong.push('Sign out is still in the top bar')
        if (seen.title !== null) wrong.push(`the top bar still carries the title "${seen.title}"`)
        return wrong.length === 0
          ? { pass: true, detail: `all ${seen.rows} rail entries carry a ${RAIL_ICON_PX}px icon; ${FIRST_SCREEN.heading} is ink on the cloud; the top bar is search and Pause every agent, with no avatar` }
          : { pass: false, detail: wrong.join('; '), where: [FIRST_SCREEN.path] }
      } finally {
        await page.close()
      }
    },
  }
}

/**
 * B68.7 — Home is Money now, unchanged, at /money, with a Latest card whose See all opens Activity (which left the
 * sidebar). Agents' See all still links /agents, which lands on the agents list: Chats with its Agents filter.
 *
 * B29.8 — each link Home offers opens its own screen. B57.18: Home is the launch pack's W2 — the greeting, then the total
 * with Add money and Pay, the agents with See all and the plan, and the cards — so the links clicked are those; the products
 * are in the sidebar. B61.80: Add money (was Top up) opens Wallets at its sheet. Each is clicked from a freshly opened Home, as a person does, and must land on its route with the
 * console's own heading naming the page there — not the catch-all's "Not found".
 */
export const HOME_CARDS: readonly { title: string; path: string; heading: string; href?: string; search?: string }[] = [
  { title: 'Add money', path: '/money/wallets', heading: 'Wallets', href: '/money/wallets?do=top-up' },
  { title: 'Pay', path: '/money/pay', heading: 'Pay' },
  // B68.7 — /agents lands on Chats with its Agents filter.
  { title: 'See all', path: '/chats', search: '?filter=agents', heading: 'Chats', href: '/agents' },
  // B17.492 — the Cards card's See all opens the Cards tab, as design/pocket-live draws it.
  { title: 'See all', path: '/cards', heading: 'Cards' },
  // B68.7 — Latest's See all opens Activity, which left the sidebar for Money.
  { title: 'See all', path: '/activity', heading: 'Activity' },
]

/** B68.7 — Home's content is Money's, at /money. */
export const HOME_PATH = '/money'

export function homeCards(): Scenario {
  return {
    id: 'home-cards',
    owner: 'talyvor-suite',
    title: 'Money (Home until B68.7) greets the person and each of its links opens its own screen',
    run: async (ctx) => {
      const wrong: string[] = []
      const landed: string[] = []
      for (const card of HOME_CARDS) {
        const page = await ctx.app.tab(HOME_PATH)
        try {
          await page.getByRole('heading', { level: 2, name: /^Good (morning|afternoon|evening)/ }).waitFor({ timeout: HEADING_TIMEOUT_MS })
          const link = page.locator(`main a[href="${card.href ?? card.path}"]`).filter({ hasText: card.title })
          // B17.476 — the greeting is drawn at once; the total, the agents and the cards (and their links) only once
          // the agents and the account are read. Counting the link straight after the greeting found none of them.
          await link.first().waitFor({ timeout: HEADING_TIMEOUT_MS }).catch(() => undefined)
          if ((await link.count()) < 1) {
            wrong.push(`Money has no "${card.title}" link to ${card.href ?? card.path}`)
            continue
          }
          await link.first().click()
          const want = card.path + (card.search ?? '')
          const reached = (u: URL) => u.pathname === card.path && (card.search === undefined || u.search === card.search)
          await page.waitForURL(reached, { timeout: HEADING_TIMEOUT_MS }).catch(() => undefined)
          const url = new URL(page.url())
          const at = card.search === undefined ? url.pathname : url.pathname + url.search
          if (!reached(url)) {
            wrong.push(`the ${card.title} card opened ${at}, not ${want}`)
            continue
          }
          const title = page.locator('main h1')
          await title.filter({ hasText: card.heading }).waitFor({ timeout: HEADING_TIMEOUT_MS }).catch(() => undefined)
          const said = ((await title.textContent()) ?? '').trim()
          if (said !== card.heading) wrong.push(`the ${card.title} card opened ${at}, titled "${said}", not "${card.heading}"`)
          else landed.push(`${card.title} → ${at}`)
        } finally {
          await page.close()
        }
      }
      ctx.evidence.push({ note: `Home's cards: ${landed.join(', ') || 'none landed'}` })
      return wrong.length === 0
        ? { pass: true, detail: `all ${HOME_CARDS.length} Home links open their screen: ${landed.join(', ')}` }
        : { pass: false, detail: wrong.join('; '), where: [HOME_PATH] }
    },
  }
}

/**
 * B29.9 — the wallet screens in the brand, as the browser paints them in the dark theme: each screen's one
 * filled action, its cards on Pocket's planes, every amount on the figure face with tabular figures, and each
 * waiting approval drawn with its Review. Runs after wallet-home, whose agent is funded and waiting; when the
 * user's spend cap skipped wallet-home, Lens has nothing pending (B17.141).
 *
 * B17.379 — the colours and the figure face are read from the page's own tokens, as chat-brand reads them: Pocket
 * (B57.2) fills the action in --accent, not the 4 Oct board's teal, and sets figures in its UI face, not IBM Plex Mono.
 *
 * B17.477 — held to the approved design (design/pocket-live, Nick, 15 Nov), as pocketRules.ts holds the unit tests:
 * - Agents' one filled action is New agent (w-agents); Fund left the list for the agent's page as Add money.
 * - The tab that is on in a tab row is ink by design (`.seg button.on`): a state, not an action, so it is not counted.
 * - A card is Pocket's: cloud on the page, or the page with its shadow (`.card`, `.card.white`); the old raised plane
 *   is the page itself now. Pocket's empty card (`rounded-card-tight`) is a card.
 * - Amounts are Pocket's <Money> in the person's currency, never LXC, so every [data-money] is read.
 * - Approvals' Review is secondary (w-approvals) and a waiting request has no Waiting pill: it carries its Review.
 * - Royalties, the Ledger and Spend and routing are LXC's and the old gateway's (B61.17, B61.3): a workspace without
 *   the gateway area is sent Home from them, so they are not wallet screens at launch.
 *
 * B17.610 — Chats is drawn by the approved chat design (design/talyvor-chat CHAT-DESIGN.md section 2, Nick, 30 Nov):
 * its list carries New (an ink button) and Pay (44 round, ink) in the money strip, so a screen's filled actions are a
 * list, in the page's order. An action with no words, such as Pay's round button, is named by its aria-label.
 */
export const WALLET_SCREENS: readonly { path: string; title: string; filled: readonly string[]; approvals: boolean }[] = [
  // B68.7 — the agents list is Chats with its Agents filter (/agents only redirects there). B68.8 — on the left the
  // chat list's New and Pay; on the right, until a chat is pressed, the agents list with its New agent.
  { path: '/chats?filter=agents', title: 'Chats', filled: ['New', 'Pay', 'New agent'], approvals: false },
  // B68.7 — Approvals is Chats: what waits (Approvals filled nothing), then the agents list, whose New agent is filled;
  // every waiting request still carries its Review.
  { path: '/chats', title: 'Chats', filled: ['New', 'Pay', 'New agent'], approvals: true },
  // B57.24 — Statements' two downloads are Pocket's secondary buttons, as w-stmt-research draws them: nothing is filled.
  { path: '/statements', title: 'Statements', filled: [], approvals: false },
]

export function walletBrand(): Scenario {
  return {
    id: 'wallet-brand',
    owner: 'talyvor-suite',
    title: 'the wallet screens carry one filled action each, Pocket cards, figure-face amounts and a Review on each waiting approval',
    run: async (ctx) => {
      const wrong: string[] = []
      const seenAll: string[] = []
      const pending = (await ctx.env.lens.agentApprovals(ctx.app.user)).filter((x) => x.status === 'pending').length
      for (const screen of WALLET_SCREENS) {
        const page = await ctx.app.tab(screen.path)
        try {
          await page.locator('main h1').filter({ hasText: screen.title }).waitFor({ timeout: HEADING_TIMEOUT_MS })
          await page.waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined)
          // B17.237 — the heading is the shell's; a screen's cards come with its first read, which can outlast the settle.
          await page.locator('main .rounded-card, main .rounded-card-tight').first().waitFor({ timeout: HEADING_TIMEOUT_MS }).catch(() => undefined)
          // B17.298 — and a card can come before the read: Approvals' Face ID card is drawn while its list still says "Reading…".
          await page
            .waitForFunction(() => !Array.from(document.querySelectorAll('main p')).some((p) => (p.textContent ?? '').trim() === 'Reading…'), undefined, { timeout: HEADING_TIMEOUT_MS })
            .catch(() => undefined)
          // The theme first, then a pause: a Button's colour eases over 200ms, and read mid-ease it is neither theme's accent.
          await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
          await page.waitForTimeout(400)
          // B17.379 — and under ten browsers at once 400ms can end mid-ease, so it waits for every colour transition to land.
          await page
            .waitForFunction(() => document.getAnimations().every((a) => !(a instanceof CSSTransition) || a.playState !== 'running'), undefined, { timeout: SETTLE_TIMEOUT_MS })
            .catch(() => undefined)
          // B68.7 — the address with its query: Chats with the Agents filter is not Chats.
          const at = ((u) => u.pathname + u.search)(new URL(page.url()))
          const seen = await page.evaluate(() => {
            const main = document.querySelector('main')
            if (!main) return null
            // The tokens as this theme computes them, and the figure face as a font-figure span computes it.
            const probe = document.createElement('span')
            probe.className = 'font-figure'
            main.appendChild(probe)
            probe.style.backgroundColor = 'var(--accent)'
            const filled = getComputedStyle(probe).backgroundColor
            probe.style.backgroundColor = 'var(--cloud)'
            const cloud = getComputedStyle(probe).backgroundColor
            probe.style.backgroundColor = 'var(--page)'
            const plane = getComputedStyle(probe).backgroundColor
            const figure = getComputedStyle(probe).fontFamily
            probe.remove()
            const actions = Array.from(main.querySelectorAll('button, a'))
              .filter((b) => b.getAttribute('role') !== 'tab')
              .filter((b) => getComputedStyle(b).backgroundColor === filled)
              .map((b) => (b.textContent ?? '').trim() || (b.getAttribute('aria-label') ?? ''))
            const offPlane = Array.from(main.querySelectorAll('.rounded-card, .rounded-card-tight'))
              .map((c) => getComputedStyle(c))
              .filter((st) => !(st.backgroundColor === cloud || (st.backgroundColor === plane && st.boxShadow !== 'none')))
              .map((st) => `${st.backgroundColor}${st.boxShadow === 'none' ? ' with no shadow' : ''}`)
            const cards = main.querySelectorAll('.rounded-card, .rounded-card-tight').length
            const money = Array.from(main.querySelectorAll('[data-money]'))
            const notFigure = money
              .filter((m) => {
                const st = getComputedStyle(m)
                return st.fontFamily !== figure || !st.fontFeatureSettings.includes('tnum')
              })
              .map((m) => `"${(m.textContent ?? '').trim()}" in ${getComputedStyle(m).fontFamily} ${getComputedStyle(m).fontFeatureSettings}`)
            const waiting = Array.from(main.querySelectorAll('[data-approval]'))
            const reviewed = waiting.filter((row) => Array.from(row.querySelectorAll('a')).some((a) => (a.textContent ?? '').trim() === 'Review')).length
            const unread = Array.from(main.querySelectorAll('p'))
              .map((p) => (p.textContent ?? '').trim())
              .find((t) => /^Reading…$|could not be read|can’t be read/.test(t))
            return { actions, cards, offPlane, amounts: money.length, notFigure, waiting: waiting.length, reviewed, unread }
          })
          if (seen === null) {
            wrong.push(`${screen.path} has no main`)
            continue
          }
          if (at !== screen.path) {
            wrong.push(`${screen.path} opened ${at}`)
            continue
          }
          seenAll.push(`${screen.path}: filled [${seen.actions.join(', ')}], ${seen.cards} cards, ${seen.amounts} amounts, ${seen.reviewed}/${seen.waiting} waiting with Review`)
          if (seen.actions.join('\n') !== screen.filled.join('\n'))
            wrong.push(`${screen.path} fills [${seen.actions.join(', ')}] in the accent; want ${screen.filled.length ? `[${screen.filled.join(', ')}]` : 'nothing'}`)
          if (seen.cards === 0) wrong.push(`${screen.path} shows no card${seen.unread ? ` ("${seen.unread}")` : ''}`)
          else if (seen.unread === 'Reading…') wrong.push(`${screen.path} still says "Reading…" after ${HEADING_TIMEOUT_MS / 1000}s`)
          if (seen.offPlane.length > 0) wrong.push(`${screen.path}: ${seen.offPlane.length} card(s) neither cloud nor the page with its shadow: ${seen.offPlane.join(', ')}`)
          if (seen.notFigure.length > 0) wrong.push(`${screen.path}: amounts off the figure face: ${seen.notFigure.slice(0, 3).join('; ')}`)
          if (screen.approvals) {
            if (seen.reviewed !== seen.waiting) wrong.push(`${screen.path}: ${seen.waiting - seen.reviewed} waiting request(s) without a Review`)
            if (pending > 0 && seen.waiting === 0) wrong.push(`Lens has ${pending} approval(s) pending; ${screen.path} shows none waiting`)
          }
        } finally {
          await page.close()
        }
      }
      ctx.evidence.push({ note: seenAll.join(' | ') })
      return wrong.length === 0
        ? { pass: true, detail: `all ${WALLET_SCREENS.length} wallet screens in the brand: ${seenAll.join(' | ')}` }
        : { pass: false, detail: wrong.join('; '), where: WALLET_SCREENS.map((w) => w.path) }
    },
  }
}

/**
 * B29.10 — Chat in the brand, as the browser paints it in the dark theme: the composer on the raised plane
 * edged in line-strong with the teal Send, the model picker in spaced caps of IBM Plex Mono in the label
 * colour, the newest reply in Space Grotesk 15/24 with its numbers and price line in IBM Plex Mono, and the
 * wallet lines under a spend answer on the raised card. Opens the newest conversation in a tab of its own,
 * asking one question first if there is none, and photographs it at 1440 and 390.
 */
export const CHAT_VIEWPORTS = [[1440, 900], [390, 844]] as const

export function chatBrand(): Scenario {
  return {
    id: 'chat-brand',
    owner: 'talyvor-suite',
    title: 'Chat in the brand: the composer on raised with the teal Send, the picker in eyebrow caps, replies at 15/24 with mono figures',
    run: async (ctx) => {
      if ((await ctx.app.page.locator('[data-testid="turn-assistant"]').count()) === 0) {
        const t = await ctx.app.ask('What is 12 + 30? Reply with the number only.')
        if (t.error !== undefined) return { pass: false, detail: `no reply to read: the question was refused: ${t.error}`, where: ['/chat'] }
      }
      const { dir, link } = ctx.env.shots
      await mkdir(dir, { recursive: true })
      const page = await ctx.app.tab('/chat')
      const wrong: string[] = []
      try {
        await page.locator('[data-testid="turn-reply"]').last().waitFor({ timeout: HEADING_TIMEOUT_MS })
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
        await page.waitForTimeout(400)
        for (const [width, height] of CHAT_VIEWPORTS) {
          await page.setViewportSize({ width, height })
          await page.waitForTimeout(200)
          const seen = await page.evaluate(() => {
            // The token as this theme computes it, so a value is compared in the browser's own spelling.
            const token = (prop: 'backgroundColor' | 'borderTopColor' | 'color', v: string) => {
              const probe = document.createElement('div')
              probe.style.setProperty(prop === 'borderTopColor' ? 'border-top-color' : prop === 'color' ? 'color' : 'background-color', `var(${v})`)
              document.body.appendChild(probe)
              const got = getComputedStyle(probe)[prop]
              probe.remove()
              return got
            }
            const want = { raised: token('backgroundColor', '--raised'), strong: token('borderTopColor', '--rule-strong'), teal: token('backgroundColor', '--accent'), label: token('color', '--label') }
            const form = document.getElementById('chat-message')?.closest('form')
            if (!form) return null
            const f = getComputedStyle(form)
            const send = form.querySelector('button[type="submit"]')
            const picker = form.querySelector('button[aria-haspopup="listbox"]')
            const p = picker ? getComputedStyle(picker) : null
            const replies = document.querySelectorAll('[data-testid="turn-reply"]')
            const reply = replies[replies.length - 1]
            const r = reply ? getComputedStyle(reply) : null
            const turn = reply?.closest('[data-testid="turn-assistant"]')
            const figures = reply ? Array.from(reply.querySelectorAll('span.font-figure')).map((s) => getComputedStyle(s).fontFamily) : []
            // A number standing on its own, in prose rather than code, that is not on the figure face.
            const bare: string[] = []
            if (reply) {
              const walker = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT)
              for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                if (n.parentElement?.closest('code, pre, .font-figure')) continue
                const m = /(?<![\p{L}\p{N}_])[$£€]?\p{N}(?:[\p{N},.]*\p{N})?%?(?![\p{L}\p{N}_])/u.exec(n.textContent ?? '')
                if (m) bare.push(m[0])
              }
            }
            const cost = turn?.querySelector('[data-testid="turn-cost"]')
            const lines = turn?.querySelector('[data-testid="turn-statement-lines"]')
            return {
              want,
              composer: { bg: f.backgroundColor, border: f.borderTopColor },
              send: send ? getComputedStyle(send).backgroundColor : null,
              picker: p ? { transform: p.textTransform, family: p.fontFamily, color: p.color } : null,
              reply: r ? { size: r.fontSize, leading: r.lineHeight, family: r.fontFamily } : null,
              figures,
              bare,
              cost: cost ? getComputedStyle(cost).fontFamily : null,
              lines: lines?.parentElement ? getComputedStyle(lines.parentElement).backgroundColor : null,
              scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            }
          })
          const file = `chat-${width}-dark.jpg`
          await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 80 })
          if (seen === null) {
            wrong.push(`${width}: /chat has no composer`)
            continue
          }
          const at = `${width}`
          if (seen.composer.bg !== seen.want.raised) wrong.push(`${at}: the composer is on ${seen.composer.bg}, not raised ${seen.want.raised}`)
          if (seen.composer.border !== seen.want.strong) wrong.push(`${at}: the composer is edged ${seen.composer.border}, not line-strong ${seen.want.strong}`)
          if (seen.send !== seen.want.teal) wrong.push(`${at}: Send is ${seen.send ?? 'missing'}, not teal ${seen.want.teal}`)
          if (seen.picker === null) wrong.push(`${at}: no model picker in the composer`)
          else if (seen.picker.transform !== 'uppercase' || !seen.picker.family.includes('IBM Plex Mono') || seen.picker.color !== seen.want.label)
            wrong.push(`${at}: the model picker is ${seen.picker.transform} ${seen.picker.family} in ${seen.picker.color}, not eyebrow caps of IBM Plex Mono in ${seen.want.label}`)
          if (seen.reply === null) wrong.push(`${at}: no reply on screen`)
          else {
            if (seen.reply.size !== '15px' || seen.reply.leading !== '24px' || !seen.reply.family.includes('Space Grotesk'))
              wrong.push(`${at}: the reply is ${seen.reply.size}/${seen.reply.leading} ${seen.reply.family}, not Space Grotesk 15/24`)
            if (seen.bare.length > 0) wrong.push(`${at}: number(s) in the reply off the figure face: ${seen.bare.slice(0, 3).join(', ')}`)
          }
          const offFace = seen.figures.filter((fam) => !fam.includes('IBM Plex Mono'))
          if (offFace.length > 0) wrong.push(`${at}: ${offFace.length} number(s) in the reply not in IBM Plex Mono: ${offFace[0]}`)
          if (seen.cost !== null && !seen.cost.includes('IBM Plex Mono')) wrong.push(`${at}: the price line is in ${seen.cost}`)
          if (seen.lines !== null && seen.lines !== seen.want.raised) wrong.push(`${at}: the wallet lines' card is on ${seen.lines}, not raised`)
          if (seen.scroll > 0) wrong.push(`${at}: /chat scrolls ${seen.scroll}px sideways`)
          ctx.evidence.push({
            note: `/chat ${width}×${height} dark: composer ${seen.composer.bg} edged ${seen.composer.border}, Send ${seen.send}, picker ${seen.picker?.transform ?? '—'} ${seen.picker?.color ?? ''}, ` +
              `reply ${seen.reply?.size ?? '—'}/${seen.reply?.leading ?? '—'}, ${seen.figures.length} figure(s) in mono, wallet lines ${seen.lines ?? 'none under this reply'}`,
            shot: `${link}/${file}`,
          })
        }
      } finally {
        await page.close()
      }
      return wrong.length === 0
        ? { pass: true, detail: 'Chat in the brand at 1440 and 390: composer on raised in line-strong, teal Send, eyebrow picker, replies at 15/24 with mono figures' }
        : { pass: false, detail: wrong.join('; '), where: ['/chat'] }
    },
  }
}

/**
 * B28.267 — /chat/help in full at 1440 and 390: every section, in the order apps/web's ChatHelp.tsx (and its
 * test) lists them, the last one ending on its last sentence, and the top bar showing the whole title "How to use
 * Talyvor Chat" (at 390 it was "H…"), with nothing scrolling sideways. Photographed at both widths.
 * B17.166: a section added to the page goes here too, and a new last section moves CHAT_HELP_LAST_SENTENCE.
 */
export const CHAT_HELP_SECTIONS = [
  'Asking', 'Launching an agent', 'Setting a rule', 'Handing an agent a task', 'Scheduling a prompt', 'Freezing an agent’s card',
  'Downloading a statement', 'Models', 'Attaching documents', 'Searching the web', 'Running code', 'Track and Docs in Chat',
  'Connectors', 'The canvas', 'What an answer costs', 'What each question sends', 'Where conversations are kept',
  'Sharing a chat', 'Exporting and importing chats',
] as const
export const CHAT_HELP_LAST_SENTENCE = 'a conversation already in the list is replaced only by a copy changed after it.'

export function chatHelpInFull(): Scenario {
  return {
    id: 'chat-help-in-full',
    owner: 'talyvor-suite',
    items: ['B28.267'],
    title: '/chat/help shows every section, its last sentence, and its whole title, at 1440 and 390',
    run: async (ctx) => {
      const { dir, link } = ctx.env.shots
      await mkdir(dir, { recursive: true })
      const page = await ctx.app.tab('/chat/help')
      const wrong: string[] = []
      try {
        await page.getByRole('heading', { name: CHAT_HELP_SECTIONS[CHAT_HELP_SECTIONS.length - 1] }).waitFor({ timeout: HEADING_TIMEOUT_MS })
        for (const [width, height] of CHAT_VIEWPORTS) {
          await page.setViewportSize({ width, height })
          await page.waitForTimeout(200)
          const seen = await page.evaluate(() => {
            const title = document.querySelector('main h1')
            const sections = Array.from(document.querySelectorAll('main section'))
            const last = sections[sections.length - 1]?.textContent?.trim() ?? ''
            return {
              title: title?.textContent ?? null,
              titleCut: title !== null && title.scrollWidth > title.clientWidth,
              headings: sections.map((s) => s.querySelector('h2')?.textContent ?? ''),
              lastEnds: last.replace(/\s+/g, ' ').slice(-120),
              scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            }
          })
          const file = `chat-help-${width}.jpg`
          await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 80, fullPage: true })
          const at = `${width}`
          if (seen.title !== 'How to use Chat') wrong.push(`${at}: the top bar says ${JSON.stringify(seen.title)}`)
          if (seen.titleCut) wrong.push(`${at}: the title "How to use Chat" is cut off`)
          const missing = CHAT_HELP_SECTIONS.filter((h) => !seen.headings.includes(h))
          if (missing.length > 0) wrong.push(`${at}: missing section(s): ${missing.join(', ')}`)
          if (!seen.lastEnds.endsWith(CHAT_HELP_LAST_SENTENCE)) wrong.push(`${at}: the last section ends "…${seen.lastEnds.slice(-40)}"`)
          if (seen.scroll > 0) wrong.push(`${at}: /chat/help scrolls ${seen.scroll}px sideways`)
          ctx.evidence.push({ note: `/chat/help ${width}×${height}: ${seen.headings.length} sections, title ${seen.titleCut ? 'cut' : 'whole'}`, shot: `${link}/${file}` })
        }
      } finally {
        await page.close()
      }
      return wrong.length === 0
        ? { pass: true, detail: `/chat/help in full at 1440 and 390: ${CHAT_HELP_SECTIONS.length} sections, the last sentence, and the whole title` }
        : { pass: false, detail: wrong.join('; '), where: ['/chat/help'] }
    },
  }
}

/**
 * B29.11 — the marketplace in the brand, as the browser paints it in the dark theme at 1440 and 390: every
 * listing a card on the raised plane with its kind's icon, its seller and its price in IBM Plex Mono with
 * tabular figures, and no teal fill on the catalog; the publish form on raised, a kind picked by its icon,
 * the preview card and Publish its one teal action; a seller's earnings as tiles of IBM Plex Mono figures.
 * Runs after marketplace-sale, whose listing is in the catalog. Each view is photographed into the report.
 */
export const MARKET_VIEWS = [
  { path: '/marketplace', name: 'catalog', ready: '[data-testid="listing-card"]', teal: null },
  { path: '/marketplace/publish', name: 'publish', ready: '[data-testid="listing-preview"]', teal: 'Publish' },
  // A seller with no Stripe account yet has Connect with Stripe as the screen's one teal action, and one who
  // has published nothing has no listing card here.
  { path: '/marketplace/selling', name: 'selling', ready: '[data-testid="market-earnings"]', teal: 'Connect with Stripe' },
] as const

export function marketBrand(): Scenario {
  return {
    id: 'market-brand',
    owner: 'talyvor-suite',
    title: 'the marketplace in the brand: raised listing cards with a kind icon, the seller and a mono price; publish and earnings in the same style',
    run: async (ctx) => {
      const { dir, link } = ctx.env.shots
      await mkdir(dir, { recursive: true })
      const wrong: string[] = []
      for (const view of MARKET_VIEWS) {
        const page = await ctx.app.tab(view.path)
        try {
          await page.locator(view.ready).first().waitFor({ timeout: HEADING_TIMEOUT_MS })
          await page.waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined)
          // The theme first, then a pause: a Button's colour eases over 200ms, and read mid-ease it is neither theme's teal.
          await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
          await page.waitForTimeout(400)
          for (const [width, height] of CHAT_VIEWPORTS) {
            await page.setViewportSize({ width, height })
            await page.waitForTimeout(200)
            const seen = await page.evaluate(() => {
              const token = (v: string) => {
                const probe = document.createElement('div')
                probe.style.setProperty('background-color', `var(${v})`)
                document.body.appendChild(probe)
                const got = getComputedStyle(probe).backgroundColor
                probe.remove()
                return got
              }
              const want = { raised: token('--raised'), teal: token('--accent') }
              const main = document.querySelector('main')
              if (!main) return null
              const mono = (el: Element | null) => {
                if (!el) return false
                const st = getComputedStyle(el)
                return st.fontFamily.includes('IBM Plex Mono') && st.fontFeatureSettings.includes('tnum')
              }
              const cards = Array.from(main.querySelectorAll('[data-testid="listing-card"], [data-testid="listing-preview"]')).map((c) => ({
                bg: getComputedStyle(c).backgroundColor,
                icon: c.querySelector('svg[data-icon]')?.getAttribute('data-icon') ?? null,
                seller: (c.querySelector('[data-testid="listing-price"]')?.parentElement?.previousElementSibling?.textContent ?? '').replace(/^Seller/i, '').trim(),
                price: (c.querySelector('[data-testid="listing-price"]')?.textContent ?? '').trim(),
                priceMono: mono(c.querySelector('[data-testid="listing-price"]')),
              }))
              const teal = Array.from(main.querySelectorAll('button, a'))
                .filter((b) => getComputedStyle(b).backgroundColor === want.teal)
                .map((b) => (b.textContent ?? '').trim())
              const form = main.querySelector('form')?.closest('.rounded-card')
              const kinds = Array.from(main.querySelectorAll('[role="group"] button')).filter((b) => b.querySelector('svg[data-icon]')).length
              const earnings = main.querySelector('[data-testid="market-earnings"]')
              const figures = earnings ? Array.from(earnings.querySelectorAll('.text-title')).map((f) => ({ text: (f.textContent ?? '').trim(), mono: mono(f.querySelector('.font-figure') ?? f) })) : []
              return {
                want,
                cards,
                teal,
                form: form ? getComputedStyle(form).backgroundColor : null,
                kinds,
                earnings: earnings?.closest('.rounded-card') ? getComputedStyle(earnings.closest('.rounded-card') as Element).backgroundColor : null,
                figures,
                scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              }
            })
            const file = `market-${view.name}-${width}-dark.jpg`
            await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 80 })
            const at = `${view.path} at ${width}`
            if (seen === null) {
              wrong.push(`${at} has no main`)
              continue
            }
            if (seen.cards.length === 0 && view.name !== 'selling') wrong.push(`${at} shows no listing card`)
            for (const c of seen.cards) {
              if (c.bg !== seen.want.raised) wrong.push(`${at}: a listing card is on ${c.bg}, not raised ${seen.want.raised}`)
              if (c.icon === null) wrong.push(`${at}: a listing card has no kind icon`)
              if (c.seller === '') wrong.push(`${at}: a listing card names no seller`)
              if (!c.priceMono) wrong.push(`${at}: the price "${c.price}" is not IBM Plex Mono with tabular figures`)
            }
            const one = view.teal === null ? seen.teal.length === 0
              : view.name === 'selling' ? seen.teal.every((t) => t === view.teal) && seen.teal.length <= 1
                : seen.teal.length === 1 && seen.teal[0] === view.teal
            if (!one) wrong.push(`${at} fills [${seen.teal.join(', ')}] teal; want ${view.teal ?? 'nothing'}`)
            if (view.name === 'publish') {
              if (seen.form !== seen.want.raised) wrong.push(`${at}: the publish form is on ${seen.form ?? 'no card'}, not raised`)
              if (seen.kinds !== 5) wrong.push(`${at}: ${seen.kinds} kind(s) carry an icon, not all five`)
            }
            if (view.name === 'selling') {
              if (seen.earnings !== seen.want.raised) wrong.push(`${at}: the earnings card is on ${seen.earnings ?? 'nothing'}, not raised`)
              if (seen.figures.length !== 5) wrong.push(`${at}: ${seen.figures.length} earnings figure(s), not five`)
              const off = seen.figures.filter((f) => !f.mono)
              if (off.length > 0) wrong.push(`${at}: earnings off IBM Plex Mono: ${off.map((f) => f.text).join(', ')}`)
            }
            if (seen.scroll > 0) wrong.push(`${at} scrolls ${seen.scroll}px sideways`)
            ctx.evidence.push({
              note: `${view.path} ${width}×${height} dark: ${seen.cards.length} card(s) [${seen.cards.slice(0, 3).map((c) => `${c.icon} by ${c.seller} at ${c.price}`).join('; ')}], teal [${seen.teal.join(', ')}]` +
                (view.name === 'selling' ? `, earnings ${seen.figures.map((f) => f.text).join(' / ')}` : ''),
              shot: `${link}/${file}`,
            })
          }
        } finally {
          await page.close()
        }
      }
      return wrong.length === 0
        ? { pass: true, detail: 'the marketplace in the brand at 1440 and 390: raised listing cards with kind icon, seller and mono price; publish on raised with Publish the one teal action; earnings as mono tiles' }
        : { pass: false, detail: wrong.join('; '), where: MARKET_VIEWS.map((v) => v.path) }
    },
  }
}

/**
 * B29.12 — the remaining signed-in screens in the brand, as the browser paints them in the dark theme at 1440
 * and 390: Features, Track, Docs, Developers, Billing and Settings each carry an eyebrow, put every card on the
 * raised plane (a grid of tiles carries it on each tile), fill at most one action teal, and scroll nothing
 * sideways. Operator is behind the operator boundary, which a synthetic user never passes. Each screen is
 * photographed into the report.
 */
export const BRAND_SCREENS = [
  { path: '/features', title: 'Gateway features' },
  { path: '/track', title: 'Track' },
  { path: '/track/board', title: 'Track' },
  { path: '/track/cycles', title: 'Track' },
  { path: '/track/projects', title: 'Track' },
  { path: '/docs', title: 'Docs' },
  { path: '/setup', title: 'Connect an agent' },
  { path: '/keys', title: 'API keys' },
  { path: '/billing', title: 'Billing' },
  { path: '/plans', title: 'Plans' },
  { path: '/overview', title: 'Overview' },
  { path: '/settings', title: 'Settings' },
  { path: '/members', title: 'Members' },
] as const

export function screensBrand(): Scenario {
  return {
    id: 'screens-brand',
    owner: 'talyvor-suite',
    title: 'Features, Track, Docs, Developers, Billing and Settings in the brand: eyebrows, raised cards, one teal action',
    run: async (ctx) => {
      const { dir, link } = ctx.env.shots
      await mkdir(dir, { recursive: true })
      const wrong: string[] = []
      for (const screen of BRAND_SCREENS) {
        const page = await ctx.app.tab(screen.path)
        try {
          await page.locator('main h1').filter({ hasText: screen.title }).waitFor({ timeout: HEADING_TIMEOUT_MS })
          await page.waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined)
          // B17.237 — the heading is the shell's; a screen's cards come with its first read, which can outlast the settle.
          await page.locator('main .rounded-card').first().waitFor({ timeout: HEADING_TIMEOUT_MS }).catch(() => undefined)
          // The theme first, then a pause: a Button's colour eases over 200ms, and read mid-ease it is neither theme's teal.
          await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
          await page.waitForTimeout(400)
          for (const [width, height] of CHAT_VIEWPORTS) {
            await page.setViewportSize({ width, height })
            await page.waitForTimeout(200)
            const seen = await page.evaluate(() => {
              const token = (v: string) => {
                const probe = document.createElement('div')
                probe.style.setProperty('background-color', `var(${v})`)
                document.body.appendChild(probe)
                const got = getComputedStyle(probe).backgroundColor
                probe.remove()
                return got
              }
              const want = { raised: token('--raised'), teal: token('--accent') }
              const main = document.querySelector('main')
              if (!main) return null
              // A switch that is on is a state on the accent, not an action.
              const teal = Array.from(main.querySelectorAll('button:not([role="switch"]), a'))
                .filter((b) => getComputedStyle(b).backgroundColor === want.teal)
                .map((b) => (b.textContent ?? '').trim())
              // A grid of tiles is one card whose hairlines are its gaps: the tiles carry the plane.
              const cards = Array.from(main.querySelectorAll('.rounded-card'))
                .flatMap((c) => (c.classList.contains('bg-rule') ? Array.from(c.children) : [c]))
                .map((c) => ({ bg: getComputedStyle(c).backgroundColor, text: (c.textContent ?? '').trim().slice(0, 40) }))
              return {
                want,
                teal,
                cards,
                eyebrows: main.querySelectorAll('[data-testid="region-label"]').length,
                scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              }
            })
            const file = `screen-${screen.path.slice(1).replace(/\//g, '-')}-${width}-dark.jpg`
            await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 80, fullPage: true })
            const at = `${screen.path} at ${width}`
            if (seen === null) {
              wrong.push(`${at} has no main`)
              continue
            }
            if (seen.teal.length > 1) wrong.push(`${at} fills ${seen.teal.length} actions teal: ${seen.teal.join(', ')}`)
            const flat = seen.cards.filter((c) => c.bg !== seen.want.raised)
            if (flat.length > 0) wrong.push(`${at}: ${flat.length} card(s) not on raised ${seen.want.raised}: ${flat.map((c) => `"${c.text}" on ${c.bg}`).join('; ')}`)
            if (seen.eyebrows === 0) wrong.push(`${at} has no eyebrow`)
            if (seen.scroll > 0) wrong.push(`${at} scrolls ${seen.scroll}px sideways`)
            ctx.evidence.push({
              note: `${screen.path} ${width}×${height} dark: ${seen.eyebrows} eyebrow(s), ${seen.cards.length} card(s), teal [${seen.teal.join(', ')}]`,
              shot: `${link}/${file}`,
            })
          }
        } finally {
          await page.close()
        }
      }
      return wrong.length === 0
        ? { pass: true, detail: `all ${BRAND_SCREENS.length} screens in the brand at 1440 and 390: eyebrows, raised cards, at most one teal action, nothing sideways` }
        : { pass: false, detail: wrong.join('; '), where: BRAND_SCREENS.map((s) => s.path) }
    },
  }
}

/** The Lens reads a customer's own key can make: GET, and no parameter but its workspace. */
export function customerReads(lens: readonly Entry[]): Entry[] {
  return lens.filter((e) => e.method === 'GET' && cannotTest(e) === undefined &&
    !/^\/v1\/synthetic\/|\/sse$|\*/.test(e.path) &&
    (e.path.match(/\{[^}]*\}/g) ?? []).every((p) => p === '{wsID}'))
}

export function lensReads(): Scenario {
  return {
    id: 'lens-reads',
    owner: 'talyvor-lens',
    title: 'every Lens read a customer\'s key can make answers within 15 s, never with a server error',
    feature: 'Lens API',
    run: async (ctx) => {
      const user = ctx.app.user
      const reads = customerReads(ctx.env.inventory.lens)
      // Nothing to read is no verdict: an ERROR, never a PASS that checked nothing.
      if (reads.length === 0) throw new Error(`no Lens routes to read: ${ctx.env.inventory.lensMissing ?? 'the inventory lists none'}`)
      const by = { ok: 0, refused: 0, absent: 0, other: 0 }
      const broken: string[] = []
      for (const r of reads) {
        const path = r.path.replace('{wsID}', encodeURIComponent(user.workspaceID))
        const a = await ctx.env.lens.read(user, path, READ_TIMEOUT_MS)
        if (a.status === 0) broken.push(`${r.path} did not answer within ${READ_TIMEOUT_MS / 1000} s`)
        else if (a.status >= 500) broken.push(`${r.path} answered ${a.status}: ${a.body.replace(/\s+/g, ' ').slice(0, 120)}`)
        else if (a.status < 300) by.ok++
        else if (a.status === 401 || a.status === 403) by.refused++
        else if (a.status === 404) by.absent++
        else by.other++
        ctx.evidence.push({ note: `GET ${r.path} → ${a.status === 0 ? 'no answer' : a.status} in ${a.ms} ms` })
      }
      const tally = `${reads.length} reads: ${by.ok} answered, ${by.refused} refused this key, ${by.absent} not served here (404), ${by.other} other 4xx`
      return broken.length === 0
        ? { pass: true, detail: `${tally}; none with a server error` }
        : { pass: false, detail: `${tally}; ${broken.length} broken — ${broken.join(' | ')}` }
    },
  }
}
