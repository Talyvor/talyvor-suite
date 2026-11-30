// B29.21 — the brand as the browser paints it, every night. /marketing, /pricing and /signin as a
// signed-out stranger sees them, and / signed in, each at 1440×900 and 390×844 in the dark theme and
// the light one: sixteen views, each photographed into the day's report. A view fails on sideways
// scroll, no drawn SVG logo on screen, the old CSS tile, any computed colour #f0a030 (the retired
// amber), or a font stack that names Inter. B29.15: a light view also fails on a canvas other than
// the page colour, or on bright Teal #3AD6C0 as text, a fill or a border outside the logo and the photographs
// (the light accent is the deep teal #0F7A6C). B17.388: the page colour is Pocket's `page`, #FFFFFF (B57.2,
// the launch pack's DESIGN.md §3), not brand-v4's #F4F7FB, which the app stopped painting with B57.2.

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Page } from 'playwright'
import { CannotTest, type Scenario } from './scenarios.ts'
import { DocsPage } from './screens.ts'

const VIEWPORTS = [[1440, 900], [390, 844]] as const
const THEMES = ['dark', 'light'] as const
const PUBLIC = ['/marketing', '/pricing', '/signin'] as const
const HEADING_TIMEOUT_MS = 20_000
const SETTLE_TIMEOUT_MS = 10_000
/** B29.29 — A4 at 96 dpi: the paper a person prints the ROI report on. */
const PAPER = [794, 1123] as const
/** Mid grey (L* 50) as relative luminance: a canvas darker than this is a dark one. */
const DARK = 0.18

/** What one view looked like, as the browser computed it. */
export interface Look {
  /** The page's scroll width and the viewport's: wider than the viewport scrolls sideways. */
  scroll: number
  client: number
  /** Each drawn SVG logo on screen: an inline mark or wordmark, or a logo file (LOGO_FILE) that loaded. */
  logos: string[]
  /** Each element still drawing the old CSS tile: a non-SVG element posing as the Talyvor image. */
  tiles: string[]
  /** How many elements compute a colour #f0a030, and the first few of them. */
  amberCount: number
  amber: string[]
  /** Each distinct font stack that names Inter, with the first element set in it. */
  inter: string[]
  /** The body's computed background: the page canvas. */
  canvas: string
  /** How many elements outside the logo and a dark-scoped photograph paint bright Teal, and the first few. */
  brightCount: number
  bright: string[]
}

/** A logo file: one ending .svg, or the kit's small-logo PNG, which B64.11 shows wherever the logo is under 240 px
 *  (Safari draws the SVG's glow soft there). B17.497: talyvor.com's header and footer and the app header draw it. */
export const LOGO_FILE = /\.svg$|^\/brand\/logo\/talyvor-logo-small-on-(light|dark)-(240|480)\.png$/

/** B17.401 — one logo the brand-logo scenario saw: its file, whether it loaded, and the plane behind it. */
export interface ShownLogo {
  src: string
  loaded: boolean
  plane: 'dark' | 'light'
}

/** B17.528 — the screens brand-logo reads, and whether as this user or as a stranger. Signed in, /signin sends you on to
 *  the first screen once /auth/me answers (B64.12), so a signed-in read could land between the two and find no logo.
 *  B68.7 — the first screen is Chats, at /chats ('/' only redirects there). */
export const LOGO_SCREENS: { path: string; signedIn: boolean }[] = [
  { path: '/chats', signedIn: true },
  ...['/signin', '/marketing', '/pricing', '/documentation'].map((path) => ({ path, signedIn: false })),
]

/** A file of the chosen kit, and the version it is: its .svg drawings and B64.11's small-logo PNGs. */
const KIT_LOGO = /^\/brand\/logo\/talyvor-[a-z-]+-on-(dark|light)(?:-(?:240|480))?\.(?:svg|png)$/

/** The brand-logo oracle: each logo is a kit file in the version for the plane it sits on, and it loaded. The plane,
 *  not the theme: talyvor.com's v4 header is #0F1013 in both themes, so its on-dark logo is right there in each. */
export function logoFaults(path: string, theme: 'dark' | 'light', shown: ShownLogo[], old: string[] = []): string[] {
  const faults: string[] = []
  if (shown.length === 0) faults.push(`${path} ${theme} shows no logo`)
  for (const l of shown) {
    if (KIT_LOGO.exec(l.src)?.[1] !== l.plane) faults.push(`${path} ${theme} shows ${l.src} on a ${l.plane} plane`)
    if (!l.loaded) faults.push(`${path} ${theme} ${l.src} did not load`)
  }
  if (old.length > 0) faults.push(`${path} still asks for ${old.join(', ')}`)
  return faults
}

/** B29.15, B17.388 — the light canvas, as the browser computes Pocket's `page` #FFFFFF. */
const LIGHT_CANVAS = 'rgb(255, 255, 255)'

/** The oracle: what is wrong with a view, in words; nothing when it is the brand. A light view is also
 *  held to the light canvas and to no bright Teal outside the logo. */
export function brandFaults(l: Look, theme?: 'dark' | 'light'): string[] {
  const faults: string[] = []
  if (l.scroll > l.client) faults.push(`scrolls sideways (${l.scroll} > ${l.client})`)
  if (l.logos.length === 0) faults.push('no drawn SVG logo on screen')
  if (l.tiles.length > 0) faults.push(`the old CSS tile (${l.tiles.join(', ')})`)
  if (l.amberCount > 0) faults.push(`#f0a030 on ${l.amberCount} element(s): ${l.amber.join(', ')}`)
  if (l.inter.length > 0) faults.push(`a font stack with Inter: ${l.inter.join(' | ')}`)
  if (theme === 'light' && l.canvas !== LIGHT_CANVAS) faults.push(`a light canvas other than #FFFFFF (${l.canvas})`)
  if (theme === 'light' && l.brightCount > 0) faults.push(`bright Teal #3AD6C0 in the light theme on ${l.brightCount} element(s): ${l.bright.join(', ')}`)
  return faults
}

/** Reads a view in the page. Self-contained: Playwright sends it to the browser as source, so LOGO_FILE comes as its source. */
function lookInPage(logoFile: string): Look {
  const AMBER = /rgba?\(240, 160, 48[,)]/
  const TEAL = /rgba?\(58, 214, 192[,)]/
  const TEAL_PROPS = ['color', 'background-color', 'border-top-color', 'border-bottom-color']
  const PROPS = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'outline-color', 'text-decoration-color', 'fill', 'stroke', 'background-image', 'box-shadow']
  const name = (el: Element): string => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : []
    return el.tagName.toLowerCase() + (el.id !== '' ? `#${el.id}` : '') + cls.map((c) => `.${c}`).join('')
  }
  const onScreen = (el: Element): boolean => {
    const r = el.getBoundingClientRect()
    return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' &&
      r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth
  }
  const isInter = (stack: string): boolean =>
    stack.split(',').some((f) => /^inter($|[\s-]|var|variable|display)/i.test(f.trim().replace(/^["']|["']$/g, '')))

  let amberCount = 0
  const amber: string[] = []
  let brightCount = 0
  const bright: string[] = []
  const stacks = new Set<string>()
  const inter: string[] = []
  for (const el of Array.from(document.querySelectorAll('*'))) {
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo)
      if (pseudo !== null && (cs.content === 'none' || cs.content === 'normal')) continue
      const hit = PROPS.find((p) => AMBER.test(cs.getPropertyValue(p)))
      if (hit !== undefined) {
        amberCount++
        if (amber.length < 5) amber.push(`${name(el)}${pseudo ?? ''} ${hit}`)
      }
      // The logo is drawn in SVG and the photographs sit in a dark-scoped figure: bright Teal belongs there only.
      const teal = TEAL_PROPS.find((p) => TEAL.test(cs.getPropertyValue(p)))
      if (teal !== undefined && el.closest('svg, [data-theme="dark"]') === null) {
        brightCount++
        if (bright.length < 5) bright.push(`${name(el)}${pseudo ?? ''} ${teal}`)
      }
      if (!stacks.has(cs.fontFamily)) {
        stacks.add(cs.fontFamily)
        if (isInter(cs.fontFamily)) inter.push(`${cs.fontFamily} (${name(el)}${pseudo ?? ''})`)
      }
    }
  }
  const drawn = Array.from(document.querySelectorAll('svg[data-brand="mark"], svg[data-brand="wordmark"]'))
    .filter(onScreen).map((s) => `svg ${s.getAttribute('data-brand')}`)
  const files = Array.from(document.querySelectorAll<HTMLImageElement>('img[data-brand="logo"]'))
    .filter((i) => onScreen(i) && i.naturalWidth > 0 && new RegExp(logoFile).test(new URL(i.currentSrc || i.src).pathname))
    .map((i) => new URL(i.currentSrc || i.src).pathname)
  return {
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
    logos: [...drawn, ...files],
    tiles: Array.from(document.querySelectorAll('[role="img"][aria-label="Talyvor"]:not(svg)')).map(name),
    amberCount,
    amber,
    inter,
    canvas: getComputedStyle(document.body).backgroundColor,
    brightCount,
    bright,
  }
}

/** Opens `path` in `page` as a person does, waits for it to settle, and reads it. */
async function view(page: Page, url: string, theme: 'dark' | 'light'): Promise<{ look: Look; note: string }> {
  await page.goto(url)
  await page.getByRole('heading').first().waitFor({ state: 'visible', timeout: HEADING_TIMEOUT_MS }).catch(() => undefined)
  await page.waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined)
  // A theme the person stored wins over the one the browser prefers; the view is of the theme asked for.
  const stored = await page.evaluate((t) => {
    const was = document.documentElement.dataset.theme ?? ''
    if (was !== t) document.documentElement.dataset.theme = t
    return was
  }, theme)
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(Array.from(document.images).filter((i) => !i.complete && i.loading !== 'lazy')
      .map((i) => new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }) })))
  })
  return { look: await page.evaluate(lookInPage, LOGO_FILE.source), note: stored !== theme ? ` (the page opened ${stored || 'unthemed'}; set to ${theme})` : '' }
}

export function brandVisual(): Scenario {
  return {
    id: 'brand-visual',
    owner: 'talyvor-suite',
    title: 'the public pages and Chats (the first screen), at 1440 and 390 in both themes: photographed, no sideways scroll, the SVG logo, no CSS tile, no #f0a030, no Inter',
    run: async (ctx) => {
      const browser = ctx.app.context.browser()
      if (browser === null) throw new CannotTest('no browser to open a signed-out context in')
      const origin = new URL(ctx.app.page.url()).origin
      const { dir, link } = ctx.env.shots
      await mkdir(dir, { recursive: true })
      const wrong: string[] = []
      const where = new Set<string>()
      for (const theme of THEMES) {
        // Signed out, a new browser that prefers this theme: what a stranger sees. Signed in, this user's own tab.
        const stranger = await browser.newContext({ colorScheme: theme })
        try {
          // B68.7 — the signed-in first screen is Chats, at its own address ('/' only redirects there).
          for (const path of [...PUBLIC, '/chats']) {
            const page = await (path === '/chats' ? ctx.app.context : stranger).newPage()
            try {
              await page.emulateMedia({ colorScheme: theme })
              for (const [width, height] of VIEWPORTS) {
                await page.setViewportSize({ width, height })
                const seen = await view(page, origin + path, theme)
                let { look, note } = seen
                const file = `${path.slice(1)}-${width}-${theme}.jpg`
                // The first screen, as a person sees it at this size; the checks above read the whole page.
                await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 80 })
                // B34.1 — on a phone the app's top bar carries the page's title, and the logo is in the sidebar behind
                // Menu (B29.7): there it is read, with Menu open.
                const menu = page.getByRole('button', { name: 'Menu', exact: true })
                if (path === '/chats' && look.logos.length === 0 && await menu.isVisible()) {
                  await menu.click()
                  await page.getByRole('complementary', { name: 'Primary' }).waitFor({ state: 'visible', timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined)
                  look = { ...look, logos: (await page.evaluate(lookInPage, LOGO_FILE.source)).logos.map((l) => `${l} under Menu`) }
                  note += ' (the logo read with Menu open)'
                  await page.keyboard.press('Escape')
                }
                const faults = brandFaults(look, theme)
                ctx.evidence.push({
                  note: `${path} ${width}×${height} ${theme}${note}: ${faults.length === 0 ? 'the brand' : faults.join('; ')} — ` +
                    `logo ${look.logos.join(', ') || 'none'}; scroll ${look.scroll}/${look.client}`,
                  shot: `${link}/${file}`,
                })
                if (faults.length > 0) {
                  wrong.push(`${path} ${width} ${theme}: ${faults.join('; ')}`)
                  where.add(path)
                }
              }
            } finally {
              await page.close()
            }
          }
        } finally {
          await stranger.close()
        }
      }
      return wrong.length === 0
        ? { pass: true, detail: '16 views photographed: no sideways scroll, a drawn SVG logo on screen, no CSS tile, no #f0a030 and no Inter in any; every light view on #FFFFFF with no bright Teal outside the logo' }
        : { pass: false, detail: wrong.join(' | '), where: [...where] }
    },
  }
}

/** B29.13 — what a reading page shows around its text, as the browser computed it. */
export interface ReadingLook {
  /** The kit's logo on screen in the page's site header. */
  headerLogo: boolean
  /** The spaced-caps label right before the h1, if any. */
  eyebrow: string
  /** A 32×2 filled rule after the h1, in the same block. */
  rule: boolean
  /** Median characters on a full line of the page's prose; 0 when no paragraph runs past one line. */
  measure: number
  /** The site footer carries the logo and the company line. */
  footer: boolean
}

/** The oracle: what is off-brand about a reading page, in words. `wide` is a desktop view, where the
 *  prose must run near 65 characters a line; on a phone the column is the screen. */
export function readingFaults(l: ReadingLook, wide: boolean): string[] {
  const faults: string[] = []
  if (!l.headerLogo) faults.push('no drawn logo in the header')
  if (l.eyebrow === '') faults.push('no eyebrow over the title')
  if (!l.rule) faults.push('no teal rule under the title')
  if (wide && l.measure > 0 && (l.measure < 55 || l.measure > 75)) faults.push(`lines of ${l.measure} characters, not near 65`)
  if (!l.footer) faults.push('no footer with the logo and the company line')
  return faults
}

/** Reads a reading page in the browser. Self-contained: Playwright sends it to the browser as source. */
function readingInPage(companyLine: string): ReadingLook {
  const onScreen = (el: Element): boolean => {
    const r = el.getBoundingClientRect()
    return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && r.width > 0 && r.height > 0
  }
  const site = (tag: string): Element | undefined => Array.from(document.querySelectorAll(tag)).find((el) => el.closest('main') === null)
  const header = site('header')
  // B57.59: the kit's logo, one of its two drawings on screen for the page's theme.
  const headerLogo = header !== undefined && Array.from(header.querySelectorAll('[data-brand="lockup"] img')).some(onScreen)

  const h1 = document.querySelector('main h1')
  const block = h1?.parentElement
  let eyebrow = ''
  let rule = false
  if (h1 && block) {
    for (const el of Array.from(block.querySelectorAll('*'))) {
      const cs = getComputedStyle(el)
      const before = (el.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      if (before && cs.textTransform === 'uppercase' && parseFloat(cs.letterSpacing) > 1 && (el.textContent ?? '').trim() !== '') {
        eyebrow = (el.textContent ?? '').trim()
      }
      const r = el.getBoundingClientRect()
      if (!before && el !== h1 && Math.round(r.width) === 32 && Math.round(r.height) === 2 && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') rule = true
    }
  }

  // Characters on each full line (every line of a paragraph but its last), read off the layout. Prose
  // only: a block with a block inside it (a board's issue card, a list of paragraphs) is not a paragraph.
  const full: number[] = []
  for (const p of Array.from(document.querySelectorAll('main p, main li'))) {
    if (!onScreen(p) || Array.from(p.querySelectorAll('*')).some((c) => !getComputedStyle(c).display.startsWith('inline'))) continue
    const lines = new Map<number, number>()
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode() as Text | null; n !== null; n = walker.nextNode() as Text | null) {
      for (let i = 0; i < n.data.length; i++) {
        const range = document.createRange()
        range.setStart(n, i)
        range.setEnd(n, i + 1)
        const box = range.getClientRects()[0]
        if (box === undefined) continue
        const top = Math.round(box.top / 4)
        lines.set(top, (lines.get(top) ?? 0) + 1)
      }
    }
    const counts = [...lines.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])
    full.push(...counts.slice(0, -1))
  }
  full.sort((a, b) => a - b)

  const footer = site('footer')
  return {
    headerLogo,
    eyebrow,
    rule,
    measure: full.length === 0 ? 0 : full[Math.floor(full.length / 2)],
    footer: footer !== undefined && footer.querySelector('[data-brand="lockup"] img') !== null &&
      (footer as HTMLElement).innerText.includes(companyLine),
  }
}

/**
 * B29.13 — /documentation, /privacy, /terms and a board this user publishes, opened by a stranger at
 * 1440×900 and 390×844 in the dark theme and the light one, each photographed into the day's report. A
 * view fails on what brand-visual fails on, and on no logo in the header, no eyebrow over the title, no
 * teal rule under it, prose lines far from 65 characters on a desktop, or no footer with the mark and
 * the company line. The board link is turned off again afterwards.
 */
export function readingPages(): Scenario {
  return {
    id: 'reading-pages',
    owner: 'talyvor-suite',
    title: 'Documentation, Privacy, Terms and a published board, at 1440 and 390 in both themes: photographed, the logo header, an eyebrow, the teal rule, lines near 65 characters and the footer',
    run: async (ctx) => {
      const browser = ctx.app.context.browser()
      if (browser === null) throw new CannotTest('no browser to open a signed-out context in')
      const owner = ctx.app.page
      const origin = new URL(owner.url()).origin
      const link = await owner.evaluate(async () => {
        const res = await fetch('/api/track/boards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: '{}',
        })
        if (!res.ok) return `publishing a board answered ${res.status}`
        const b = (await res.json()) as { id: string; token: string }
        return { id: b.id, token: b.token }
      })
      if (typeof link === 'string') return { pass: false, detail: link, where: ['/board'] }
      const pages = ['/documentation', '/privacy', '/terms', `/board/${link.token}`]
      const { dir, link: shots } = ctx.env.shots
      await mkdir(dir, { recursive: true })
      const wrong: string[] = []
      const where = new Set<string>()
      try {
        for (const theme of THEMES) {
          const stranger = await browser.newContext({ colorScheme: theme })
          try {
            const page = await stranger.newPage()
            await page.emulateMedia({ colorScheme: theme })
            for (const path of pages) {
              const name = path.startsWith('/board/') ? 'board' : path.slice(1)
              for (const [width, height] of VIEWPORTS) {
                await page.setViewportSize({ width, height })
                const { look, note } = await view(page, origin + path, theme)
                const reading = await page.evaluate(readingInPage, COMPANY_LINE)
                const file = `reading-${name}-${width}-${theme}.jpg`
                await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 80 })
                const faults = [...brandFaults(look), ...readingFaults(reading, width >= 840)]
                ctx.evidence.push({
                  note: `/${name} ${width}×${height} ${theme}${note}: ${faults.length === 0 ? 'the brand' : faults.join('; ')} — ` +
                    `eyebrow ${reading.eyebrow || 'none'}; ${reading.measure} characters a line`,
                  shot: `${shots}/${file}`,
                })
                if (faults.length > 0) {
                  wrong.push(`/${name} ${width} ${theme}: ${faults.join('; ')}`)
                  where.add(`/${name}`)
                }
              }
            }
          } finally {
            await stranger.close()
          }
        }
      } finally {
        await owner.evaluate(async (id) => {
          await fetch(`/api/track/boards/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Accept: 'application/json' } })
        }, link.id)
      }
      return wrong.length === 0
        ? { pass: true, detail: '16 views photographed: the logo header, an eyebrow, the teal rule, lines near 65 characters and the footer in each' }
        : { pass: false, detail: wrong.join(' | '), where: [...where] }
    },
  }
}

/** B29.28 — the oracle for a Docs page: what is off-brand about it, in words; nothing when it is the brand. */
// B32.2 — the company line on every page of the website, and who runs Talyvor at the top of the legal
// pages. Typed here, not imported from the app: the oracle is the register's words, not the code's.
// The contact is hello@talyvor.com since B44.4 (#764).
export const COMPANY_LINE = 'TALYVOR LTD · Registered in England and Wales · Company number 17299143 · ' +
  'Registered office: 71-75 Shelton Street, Covent Garden, London, United Kingdom, WC2H 9JQ'
const OPENINGS: Record<string, string> = {
  '/terms': 'These terms are between you and TALYVOR LTD, a company registered in England and Wales (number 17299143) ' +
    'whose registered office is 71-75 Shelton Street, Covent Garden, London, United Kingdom, WC2H 9JQ. Contact: hello@talyvor.com.',
  '/privacy': 'TALYVOR LTD (company number 17299143, registered office 71-75 Shelton Street, Covent Garden, London, United Kingdom, ' +
    'WC2H 9JQ) runs Talyvor and decides how the personal data this notice describes is used. Contact: hello@talyvor.com.',
}
const COMPANY_PAGES = ['/marketing', '/pricing', '/documentation', '/terms', '/privacy', '/signin', '/signup', '/settings'] as const

/** The oracle: what a page leaves out of who runs Talyvor, given its text and its first paragraph. */
export function companyFaults(path: string, text: string, opening: string): string[] {
  const faults: string[] = []
  if (!text.includes(COMPANY_LINE)) faults.push('no company line')
  const want = OPENINGS[path]
  if (want !== undefined && opening.replace(/\s+/g, ' ').trim() !== want) faults.push(`opens with "${opening.slice(0, 60)}", not who runs Talyvor`)
  return faults
}

export function companyLine(): Scenario {
  return {
    id: 'company-line',
    owner: 'talyvor-suite',
    title: 'the public pages, sign-in, sign-up and Settings name the company, its number and its registered office; Terms and Privacy open with who runs Talyvor',
    run: async (ctx) => {
      const browser = ctx.app.context.browser()
      if (browser === null) throw new CannotTest('no browser to open a signed-out context in')
      const origin = new URL(ctx.app.page.url()).origin
      const stranger = await browser.newContext()
      const wrong: string[] = []
      try {
        for (const path of COMPANY_PAGES) {
          // Settings is this user's own; every other page is what a stranger sees.
          const page = await (path === '/settings' ? ctx.app.context : stranger).newPage()
          try {
            await page.goto(origin + path)
            await page.getByText(COMPANY_LINE).first().waitFor({ timeout: HEADING_TIMEOUT_MS }).catch(() => undefined)
            const text = await page.evaluate(() => document.body.innerText)
            const opening = await page.evaluate(() => document.querySelector('main header + p')?.textContent ?? '')
            const faults = companyFaults(path, text, opening)
            ctx.evidence.push({ note: `${path}: ${faults.length === 0 ? 'names the company' : faults.join('; ')}` })
            if (faults.length > 0) wrong.push(`${path}: ${faults.join('; ')}`)
          } finally {
            await page.close()
          }
        }
      } finally {
        await stranger.close()
      }
      return wrong.length === 0
        ? { pass: true, detail: `${COMPANY_PAGES.length} pages name the company; Terms and Privacy open with who runs Talyvor` }
        : { pass: false, detail: wrong.join(' | '), where: wrong.map((w) => w.split(':')[0]) }
    },
  }
}

export function docsBrandFaults(l: Look, sidebar: string[]): string[] {
  const faults: string[] = []
  if (sidebar.length === 0) faults.push('no logo in the sidebar')
  if (l.amberCount > 0) faults.push(`#f0a030 on ${l.amberCount} element(s): ${l.amber.join(', ')}`)
  if (l.inter.length > 0) faults.push(`a font stack with Inter: ${l.inter.join(' | ')}`)
  return faults
}

/** B29.31 — the oracle for a Docs page's HTML export, opened on its own: it has no sidebar, so the colour and the
 *  type, and that the file is the page (its title as the heading) rather than whatever else downloaded. */
export function exportBrandFaults(l: Look, title: string, html: string): string[] {
  const faults: string[] = []
  if (!html.includes(`<h1>${title}</h1>`)) faults.push(`not the page: no heading "${title}"`)
  if (l.amberCount > 0) faults.push(`#f0a030 on ${l.amberCount} element(s): ${l.amber.join(', ')}`)
  if (l.inter.length > 0) faults.push(`a font stack with Inter: ${l.inter.join(' | ')}`)
  return faults
}

/** Each logo in the sidebar on screen: a drawn mark or wordmark, or a logo image that loaded. Self-contained. */
function sidebarLogosInPage(): string[] {
  const onScreen = (el: Element): boolean => {
    const r = el.getBoundingClientRect()
    return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' &&
      r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth
  }
  const found: string[] = []
  for (const side of Array.from(document.querySelectorAll('aside'))) {
    for (const s of Array.from(side.querySelectorAll('svg[data-brand="mark"], svg[data-brand="wordmark"]'))) {
      if (onScreen(s)) found.push(`svg ${s.getAttribute('data-brand')}`)
    }
    for (const i of Array.from(side.querySelectorAll<HTMLImageElement>('img'))) {
      const path = new URL(i.currentSrc || i.src, location.href).pathname
      if ((i.dataset.brand === 'logo' || /logo/i.test(path)) && i.naturalWidth > 0 && onScreen(i)) found.push(path)
    }
  }
  return found
}

/**
 * B29.28 — the Docs app in the brand: a page this user writes in Docs, at 1440×900 and 390×844 in the dark
 * theme and the light one, each photographed into the day's report. Where the sidebar is a drawer (390), the
 * Menu opens it and the open drawer is photographed too. A view fails on no logo in the sidebar, any computed
 * colour #f0a030, or a font stack that names Inter. B29.31: then the page goes out through Export as HTML, and
 * the file is opened as a person opens a download, at the same sizes in both themes (it follows the browser's):
 * photographed beside the page's views, and failed on #f0a030 or Inter.
 */
export function brandDocs(): Scenario {
  return {
    id: 'brand-docs',
    owner: 'talyvor-docs',
    title: 'a Docs page and its HTML export, at 1440 and 390 in both themes: photographed, the logo in the sidebar, no #f0a030, no Inter',
    run: async (ctx) => {
      const stamp = Date.now().toString(36)
      const title = `Brand check ${stamp}`
      const doc = await DocsPage.write(ctx.app, title, title,
        'The nightly brand check reads this page at 1440 and 390, in the dark theme and the light one.')
      const page = doc.page
      const url = page.url()
      const { dir, link } = ctx.env.shots
      await mkdir(dir, { recursive: true })
      const wrong: string[] = []
      try {
        for (const theme of THEMES) {
          await page.emulateMedia({ colorScheme: theme })
          for (const [width, height] of VIEWPORTS) {
            await page.setViewportSize({ width, height })
            const { look, note } = await view(page, url, theme)
            const file = `docs-page-${width}-${theme}.jpg`
            await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 80 })
            const shots = [file]
            let sidebar = await page.evaluate(sidebarLogosInPage)
            const menu = page.getByRole('button', { name: 'Menu', exact: true })
            if (sidebar.length === 0 && await menu.isVisible()) {
              await menu.click()
              await page.locator('aside').first().waitFor({ state: 'visible', timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined)
              sidebar = await page.evaluate(sidebarLogosInPage)
              const open = `docs-page-${width}-${theme}-menu.jpg`
              await page.screenshot({ path: join(dir, open), type: 'jpeg', quality: 80 })
              shots.push(open)
              await page.keyboard.press('Escape')
            }
            const faults = docsBrandFaults(look, sidebar)
            for (const [n, f] of shots.entries()) {
              ctx.evidence.push({
                note: `Docs page ${width}×${height} ${theme}${n > 0 ? ', Menu open' : ''}${note}: ` +
                  `${faults.length === 0 ? 'the brand' : faults.join('; ')} — sidebar logo ${sidebar.join(', ') || 'none'}`,
                shot: `${link}/${f}`,
              })
            }
            if (faults.length > 0) wrong.push(`Docs page ${width} ${theme}: ${faults.join('; ')}`)
          }
        }
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.goto(url)
        const exported = await doc.exportHTML().catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))))
        if (exported instanceof Error) {
          wrong.push(`Docs HTML export: Export as HTML saved no file (${exported.message.split('\n')[0]})`)
        } else {
          const saved = join(dir, 'docs-export.html')
          await writeFile(saved, exported.text)
          const out = await page.context().newPage()
          try {
            for (const theme of THEMES) {
              await out.emulateMedia({ colorScheme: theme })
              for (const [width, height] of VIEWPORTS) {
                await out.setViewportSize({ width, height })
                await out.goto(pathToFileURL(saved).href)
                await out.evaluate(async () => { await document.fonts.ready })
                const look = await out.evaluate(lookInPage, LOGO_FILE.source)
                const file = `docs-export-${width}-${theme}.jpg`
                await out.screenshot({ path: join(dir, file), type: 'jpeg', quality: 80 })
                const faults = exportBrandFaults(look, title, exported.text)
                ctx.evidence.push({
                  note: `Docs HTML export ${exported.name} ${width}×${height} ${theme}: ${faults.length === 0 ? 'the brand' : faults.join('; ')}`,
                  shot: `${link}/${file}`,
                })
                if (faults.length > 0) wrong.push(`Docs HTML export ${width} ${theme}: ${faults.join('; ')}`)
              }
            }
          } finally {
            await out.close()
          }
        }
      } finally {
        await page.close()
      }
      return wrong.length === 0
        ? { pass: true, detail: 'a Docs page and its HTML export at 1440 and 390 in both themes, photographed: a logo in the sidebar, no #f0a030 and no Inter in any' }
        : { pass: false, detail: wrong.join(' | '), where: ['/docs'] }
    },
  }
}

/** B29.29 — what one view of the ROI report looked like, as the browser computed it. */
export interface ReportLook {
  scroll: number
  client: number
  /** Each inline mark (class tv-mark) on screen, by the variant whose drawn SVG shows. */
  marks: string[]
  /** How many elements compute a retired colour, #1a1a2e or #f0a030, and the first few of them. */
  retiredCount: number
  retired: string[]
  /** Each distinct font stack that names Inter, with the first element set in it. */
  inter: string[]
  /** The canvas: the body's computed background, or the root's when the body's is transparent. */
  canvas: string
}

/** The relative luminance of a computed rgb() or rgba() colour, 0 (black) to 1 (white); undefined for none or a transparent one. */
export function luminance(css: string): number | undefined {
  const m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(css.trim())
  if (m === null || m[4] === '0') return undefined
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => {
    const c = Number(v) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * B29.29 — the oracle for the ROI report: what is off-brand about one view, in words; nothing when it is the
 * brand. `paper` is the view under print media; `elsewhere` the requests it made to a host other than Lens's.
 */
export function roiBrandFaults(l: ReportLook, paper: boolean, elsewhere: string[]): string[] {
  const faults: string[] = []
  if (l.scroll > l.client) faults.push(`scrolls sideways (${l.scroll} > ${l.client})`)
  if (l.marks.length === 0) faults.push('no inline mark (tv-mark) on screen')
  if (l.retiredCount > 0) faults.push(`#1a1a2e or #f0a030 on ${l.retiredCount} element(s): ${l.retired.join(', ')}`)
  if (l.inter.length > 0) faults.push(`a font stack with Inter: ${l.inter.join(' | ')}`)
  if (paper && (luminance(l.canvas) ?? 1) < DARK) faults.push(`a dark canvas on paper (${l.canvas})`)
  if (elsewhere.length > 0) {
    faults.push(`${elsewhere.length} request(s) to another host: ${elsewhere.slice(0, 3).join(', ')}`)
  }
  return faults
}

/** Reads a view of the ROI report in the page. Self-contained: Playwright sends it to the browser as source. */
function reportLookInPage(): ReportLook {
  const RETIRED: Array<[RegExp, string]> = [[/rgba?\(26, 26, 46[,)]/, '#1a1a2e'], [/rgba?\(240, 160, 48[,)]/, '#f0a030']]
  const PROPS = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'outline-color', 'text-decoration-color', 'fill', 'stroke', 'background-image', 'box-shadow']
  const name = (el: Element): string => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : []
    return el.tagName.toLowerCase() + (el.id !== '' ? `#${el.id}` : '') + cls.map((c) => `.${c}`).join('')
  }
  const onScreen = (el: Element): boolean => {
    const r = el.getBoundingClientRect()
    return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' &&
      r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth
  }
  const isInter = (stack: string): boolean =>
    stack.split(',').some((f) => /^inter($|[\s-]|var|variable|display)/i.test(f.trim().replace(/^["']|["']$/g, '')))

  let retiredCount = 0
  const retired: string[] = []
  const stacks = new Set<string>()
  const inter: string[] = []
  for (const el of Array.from(document.querySelectorAll('*'))) {
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo)
      if (pseudo !== null && (cs.content === 'none' || cs.content === 'normal')) continue
      for (const p of PROPS) {
        const hit = RETIRED.find(([re]) => re.test(cs.getPropertyValue(p)))
        if (hit === undefined) continue
        retiredCount++
        if (retired.length < 5) retired.push(`${name(el)}${pseudo ?? ''} ${p} ${hit[1]}`)
        break
      }
      if (!stacks.has(cs.fontFamily)) {
        stacks.add(cs.fontFamily)
        if (isInter(cs.fontFamily)) inter.push(`${cs.fontFamily} (${name(el)}${pseudo ?? ''})`)
      }
    }
  }
  const marks = Array.from(document.querySelectorAll('.tv-mark')).filter(onScreen)
    .flatMap((m) => Array.from(m.querySelectorAll('svg')).filter(onScreen).map((s) => s.parentElement === m ? 'tv-mark' : `tv-mark ${name(s.parentElement as Element)}`))
  const transparent = (c: string): boolean => c === 'transparent' || /^rgba\(.*,\s*0\)$/.test(c)
  const canvas = [document.body, document.documentElement].map((el) => getComputedStyle(el).backgroundColor).find((c) => !transparent(c)) ?? 'transparent'
  return {
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
    marks,
    retiredCount,
    retired,
    inter,
    canvas,
  }
}

/**
 * B29.29 — Lens's executive ROI report in the brand: the HTML Lens renders for this user's workspace, opened at
 * 1440×900 and 390×844 in the dark theme and the light one, and once as it prints (A4 wide, for a person who
 * prefers dark), each photographed into the day's report. A view fails on sideways scroll, no inline mark, any
 * computed colour #1a1a2e (the report's old navy) or #f0a030, a font stack that names Inter, a request to a host
 * other than Lens's, or — on paper — a dark canvas.
 */
export function brandROI(): Scenario {
  return {
    id: 'brand-roi',
    owner: 'talyvor-lens',
    title: 'the ROI report, at 1440 and 390 in both themes and on paper: photographed, the inline mark, no #1a1a2e or #f0a030, no Inter, nothing from another host, light on paper',
    run: async (ctx) => {
      const browser = ctx.app.context.browser()
      if (browser === null) throw new CannotTest('no browser to open the ROI report in')
      const user = ctx.app.user
      const report = await ctx.env.lens.roiReportHTML(user)
      if (!report.ok) return { pass: false, detail: `Lens answered the ROI report ${report.status}: ${report.error}` }
      const url = `${ctx.env.lens.baseURL}/v1/workspaces/${user.workspaceID}/roi/report?format=html`
      const lens = new URL(url).host
      const { dir, link } = ctx.env.shots
      await mkdir(dir, { recursive: true })
      const views = [
        ...THEMES.flatMap((theme) => VIEWPORTS.map(([width, height]) => ({ theme, width, height, paper: false }))),
        { theme: 'dark' as const, width: PAPER[0], height: PAPER[1], paper: true },
      ]
      // A browser does not send the user's token, so the page is Lens's own answer, served at Lens's own address.
      const context = await browser.newContext()
      const wrong: string[] = []
      try {
        const page = await context.newPage()
        const elsewhere: string[] = []
        page.on('request', (r) => {
          const u = new URL(r.url())
          if (/^(https?|wss?):$/.test(u.protocol) && u.host !== lens) elsewhere.push(r.url())
        })
        await page.route((u) => u.href === url, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: report.value }))
        for (const v of views) {
          await page.emulateMedia({ media: v.paper ? 'print' : 'screen', colorScheme: v.theme })
          await page.setViewportSize({ width: v.width, height: v.height })
          const asked = elsewhere.length
          await page.goto(url)
          await page.waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined)
          await page.evaluate(async () => { await document.fonts.ready })
          const look = await page.evaluate(reportLookInPage)
          const file = v.paper ? 'roi-report-print.jpg' : `roi-report-${v.width}-${v.theme}.jpg`
          // On paper, the whole report as it prints; on screen, the first screen as a person sees it at this size.
          await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 80, fullPage: v.paper })
          const faults = roiBrandFaults(look, v.paper, elsewhere.slice(asked))
          const label = v.paper ? `ROI report on paper (print, ${v.width} wide, preferring dark)` : `ROI report ${v.width}×${v.height} ${v.theme}`
          ctx.evidence.push({
            note: `${label}: ${faults.length === 0 ? 'the brand' : faults.join('; ')} — ` +
              `mark ${look.marks.join(', ') || 'none'}; canvas ${look.canvas}; scroll ${look.scroll}/${look.client}`,
            shot: `${link}/${file}`,
          })
          if (faults.length > 0) wrong.push(`${label}: ${faults.join('; ')}`)
        }
      } finally {
        await context.close()
      }
      return wrong.length === 0
        ? { pass: true, detail: 'the ROI report at 1440 and 390 in both themes and on paper, photographed: the inline mark, no sideways scroll, no #1a1a2e or #f0a030, no Inter, nothing from another host, and a light canvas on paper' }
        : { pass: false, detail: wrong.join(' | ') }
    },
  }
}

/** B36.1 — how far apart two pixels may be, per channel, and still read as one surface. */
const HERO_EDGE_TOLERANCE = 8

/** B36.1 — one edge of the hero photograph as pixels: per sample, the largest per-channel gap between
 *  the pixel and what it should melt into (the page background, or the pixel across the photo's edge). */
export interface HeroEdge {
  /** Which edge, at which size and theme, in words. */
  edge: string
  gaps: number[]
}

/** The oracle: each edge where the photograph still meets the page in a line a person can see. */
export function heroFadeFaults(edges: HeroEdge[]): string[] {
  return edges.flatMap((e) => {
    if (e.gaps.length === 0) return [`${e.edge}: nothing sampled`]
    return Math.max(...e.gaps) > HERO_EDGE_TOLERANCE ? [`${e.edge}: a hard edge (${e.gaps.join(' ')} apart, over ${HERO_EDGE_TOLERANCE})`] : []
  })
}

/** Reads the RGB of each point of a PNG screenshot, decoded by the browser in a blank page. */
async function pixelsAt(scratch: Page, png: Buffer, points: [number, number][]): Promise<number[][]> {
  return scratch.evaluate(async ({ b64, points }) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const g = canvas.getContext('2d')!
    g.drawImage(img, 0, 0)
    return points.map(([x, y]) => Array.from(g.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)))
  }, { b64: png.toString('base64'), points })
}

const gap = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)))

/** B36.1 — the hero photograph fades into the page: no line where it meets the text half or the page
 *  below it. Signed out on /marketing in both themes. At 1440×900, at ten heights the pixel 2px inside
 *  the photo's left edge is the page background, and the pixels 4px either side of that edge match;
 *  at ten points across, the pixel 3px above the hero's bottom is the page background. At 390×844 the
 *  photo's top and bottom rows are the page background. Each within 8 per channel. */
export function heroFade(): Scenario {
  return {
    id: 'hero-fade',
    owner: 'talyvor-suite',
    title: '/marketing: the hero photograph fades into the page on its left and bottom edges at 1440, and top and bottom at 390, in both themes',
    run: async (ctx) => {
      const browser = ctx.app.context.browser()
      if (browser === null) throw new CannotTest('no browser to open a signed-out context in')
      const origin = new URL(ctx.app.page.url()).origin
      const { dir, link } = ctx.env.shots
      await mkdir(dir, { recursive: true })
      const edges: HeroEdge[] = []
      for (const theme of THEMES) {
        const stranger = await browser.newContext({ colorScheme: theme, deviceScaleFactor: 1 })
        try {
          const page = await stranger.newPage()
          const scratch = await stranger.newPage()
          for (const [width, height] of VIEWPORTS) {
            await page.setViewportSize({ width, height })
            await view(page, `${origin}/marketing`, theme)
            const geo = await page.evaluate(async () => {
              const img = document.querySelector<HTMLImageElement>('figure.tal-hero-photo img')!
              await img.decode().catch(() => undefined)
              const abs = (r: DOMRect) => ({ top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, right: r.right })
              const section = document.querySelector('figure.tal-hero-photo')!.closest('section')!
              // The page background: the first ancestor of the hero that paints one.
              let bg = 'rgb(0, 0, 0)'
              for (let el: Element | null = section; el !== null; el = el.parentElement) {
                const c = getComputedStyle(el).backgroundColor
                if (c !== 'transparent' && !/,\s*0\)$/.test(c)) { bg = c; break }
              }
              return { s: abs(section.getBoundingClientRect()), f: abs(img.closest('figure')!.getBoundingClientRect()), bg: bg.match(/\d+/g)!.slice(0, 3).map(Number) }
            })
            const png = await page.screenshot({ fullPage: true, animations: 'disabled' })
            const file = `hero-fade-${width}-${theme}.jpg`
            await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 80 })
            const { s, f, bg } = geo
            const across = Array.from({ length: 10 }, (_, k) => f.left + (f.right - f.left) * ((k + 0.5) / 10))
            const at = `${width} ${theme}`
            if (width === 1440) {
              const ys = Array.from({ length: 10 }, (_, k) => s.top + (s.bottom - s.top) * (0.1 + (0.8 * k) / 9))
              const px = await pixelsAt(scratch, png, [
                ...ys.flatMap((y): [number, number][] => [[f.left + 2, y], [f.left - 4, y], [f.left + 4, y]]),
                ...across.map((x): [number, number] => [x, s.bottom - 3]),
              ])
              edges.push(
                { edge: `${at} left edge against the page`, gaps: ys.map((_, k) => gap(px[k * 3]!, bg)) },
                { edge: `${at} across the left edge`, gaps: ys.map((_, k) => gap(px[k * 3 + 1]!, px[k * 3 + 2]!)) },
                { edge: `${at} bottom against the page`, gaps: across.map((_, k) => gap(px[30 + k]!, bg)) },
              )
            } else {
              const px = await pixelsAt(scratch, png, across.flatMap((x): [number, number][] => [[x, Math.ceil(f.top)], [x, Math.floor(f.bottom) - 1]]))
              edges.push(
                { edge: `${at} top row against the page`, gaps: across.map((_, k) => gap(px[k * 2]!, bg)) },
                { edge: `${at} bottom row against the page`, gaps: across.map((_, k) => gap(px[k * 2 + 1]!, bg)) },
              )
            }
            const mine = edges.filter((e) => e.edge.startsWith(at))
            ctx.evidence.push({ note: `/marketing ${width}×${height} ${theme}: page rgb(${bg.join(', ')}); ${mine.map((e) => `${e.edge.slice(at.length + 1)} ${e.gaps.join(' ')}`).join('; ')}`, shot: `${link}/${file}` })
          }
          await scratch.close()
          await page.close()
        } finally {
          await stranger.close()
        }
      }
      const faults = heroFadeFaults(edges)
      return faults.length === 0
        ? { pass: true, detail: `the hero photograph fades into the page at 1440 and 390 in both themes: every sampled edge pixel within ${HERO_EDGE_TOLERANCE} of the page` }
        : { pass: false, detail: `/marketing: ${faults.join('; ')}`, where: ['/marketing'] }
    },
  }
}
