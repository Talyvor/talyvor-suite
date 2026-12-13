import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCalm } from '@talyvor/ui'
import { CONTACT_EMAIL, Landing } from './Landing'
import { COMPANY_CONTACT, COMPANY_LINE } from '../../company'

// Area-owned test. Kept from the scaffold contract: the landing renders with NO providers — no auth gate, no query
// client, no router — because it is a public page. B64.1: the page was version 4 (design/website-2026-11-17-v4,
// Nick approved 17 Nov 2026). B70.1: it is version 5 (design/website-2026-12-11-v5, Nick approved 12 Dec 2026), so
// what is pinned here is that page's words and the rules its FOR-V7.md section 4 keeps on.

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** What a visitor reads: the page without its <style>. */
function pageText(container: HTMLElement): string {
  const page = container.cloneNode(true) as HTMLElement
  page.querySelectorAll('style').forEach((s) => s.remove())
  return page.textContent ?? ''
}

describe('Landing', () => {
  it('renders standalone — no router, no providers — under version 5’s one headline', () => {
    const { container } = render(<Landing />)
    const h1 = screen.getAllByRole('heading', { level: 1 })
    expect(h1).toHaveLength(1)
    expect(h1[0]).toHaveTextContent('Chats. Money. AI agents. One app.')
    expect(pageText(container)).not.toMatch(/Your AI agent wants your card/)
  })

  it('draws index.html section by section, each under its own heading', () => {
    render(<Landing />)
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Your agents live in your chats.',
      'Stop lending your agent your card.',
      'Agent money shouldn’t need a manual.',
      'One minute. The whole app.',
      'Press it. You’ll get it in ten seconds.',
      'Ask for a weekend. Get a plan.',
      'Your shopping agent. Your company’s agent army.',
      'Claude does the legwork. You keep the final say.',
      'Your chats are yours. Money is never hidden.',
      'They built it for engineers. We built it for you.',
      'Start free. Seriously.',
      'Built. Running. Moving fast.',
      'Your move.',
    ])
    const ids = [...document.querySelectorAll('main section[id]')].map((el) => el.id)
    expect(ids).toEqual(['top', 'chat', 'simple', 'how', 'try', 'services', 'everyone', 'privacy', 'pricing'])
  })

  it('says no LXC, never that Talyvor is or is not a bank, and none of the words FOR-V7.md keeps off the page', () => {
    const { container } = render(<Landing />)
    const text = pageText(container)
    expect(text).not.toMatch(/LXC/)
    expect(text).not.toMatch(/not a bank/i)
    expect(text).not.toMatch(/\bbank\b|licensed partners|coming soon|ChatGPT|super app/i)
  })

  it('says two taps pause every agent, never one tap (Nick, 12 Dec 2026)', () => {
    const { container } = render(<Landing />)
    const page = container.cloneNode(true) as HTMLElement
    page.querySelectorAll('style').forEach((s) => s.remove())
    expect(page.innerHTML).not.toMatch(/one tap/i)
    expect(pageText(container)).toMatch(/Two taps pause every agent/)
    expect(pageText(container).match(/Two taps to stop/g)).toHaveLength(2)
  })

  it('sends every Open your account and Open an account to /signup', () => {
    render(<Landing />)
    const ctas = screen.getAllByRole('link', { name: /open (your|an) account/i })
    expect(ctas).toHaveLength(4)
    for (const a of ctas) expect(a).toHaveAttribute('href', '/signup')
  })

  it('keeps the Sandbox label in the demo and the "Where we are" block, and says real money is next, not live', () => {
    const { container } = render(<Landing />)
    expect(within(container.querySelector<HTMLElement>('#try')!).getAllByText('Sandbox')).toHaveLength(2)
    expect(screen.getByText('Sandbox today')).toBeInTheDocument()
    expect(within(container.querySelector<HTMLElement>('.where')!).getByText('Building')).toBeInTheDocument()
    expect(screen.getByText('It switches on with our launch partner, and early users go first.')).toBeInTheDocument()
  })

  // B17.498 — the site-truth scenario reads every public page's banner and contentinfo for the site's one header and
  // footer (B51.1): these are the addresses it looks for.
  it('carries the site’s one header and one footer', () => {
    render(<Landing />)
    const hrefs = (el: HTMLElement) => within(el).getAllByRole('link').map((a) => a.getAttribute('href'))
    const header = hrefs(screen.getByRole('banner'))
    for (const h of ['/marketing', '/pricing', '/your-money', '/documentation', '/']) expect(header).toContain(h)
    const footer = hrefs(screen.getByRole('contentinfo'))
    for (const h of ['/pricing', '/your-money', '/documentation', '/privacy', '/terms', `mailto:${COMPANY_CONTACT}`]) expect(footer).toContain(h)
  })

  it('offers the company address and line, the policies, and the AI Agents Directory badge as they give it', () => {
    render(<Landing />)
    expect(CONTACT_EMAIL).toBe(COMPANY_CONTACT)
    expect(screen.getByText(CONTACT_EMAIL, { selector: 'p' })).toBeInTheDocument()
    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getByText(COMPANY_LINE)).toBeInTheDocument()
    expect(within(footer).getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy')
    expect(within(footer).getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms')
    const badge = within(footer).getByRole('link', { name: 'Talyvor - Featured on AI Agents Directory' })
    expect(badge).toHaveAttribute('href', 'https://aiagentsdirectory.com/agent/talyvor')
    expect(badge).toHaveAttribute('target', '_blank')
    expect(badge).toHaveAttribute('rel', 'noopener')
    expect(badge).toHaveAttribute('title', 'Discover Talyvor on AI Agents Directory')
  })

  it('carries the AI Agents Directory snippet in the bytes their crawler reads, before any script runs', () => {
    // B64.6: the listing goes live when their crawler finds the snippet on talyvor.com, and a crawler reads
    // index.html and never runs the bundle, so the footer above is invisible to it.
    const doc = new DOMParser().parseFromString(readFileSync(resolve(__dirname, '../../../index.html'), 'utf8'), 'text/html')
    const noscript = doc.body.querySelector('noscript')
    expect(noscript, 'index.html has no <noscript> in its body').not.toBeNull()
    // A parser with scripting off reads <noscript> as markup; one with scripting on, as text. Accept either.
    const a = (noscript!.querySelector('a') ??
      new DOMParser().parseFromString(noscript!.textContent ?? '', 'text/html').querySelector('a'))!
    expect(a.getAttribute('href')).toBe('https://aiagentsdirectory.com/agent/talyvor')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener')
    expect(a.getAttribute('title')).toBe('Discover Talyvor on AI Agents Directory')
    const img = a.querySelector('img')!
    expect(img.getAttribute('src')).toBe('https://aiagentsdirectory.com/featured-badge.svg?v=2024')
    expect(img.getAttribute('alt')).toBe('Talyvor - Featured on AI Agents Directory')
    expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual(['200', '50'])
  })

  // B64.11 — the header's logo is 150 px (128 and 120 on small screens) and the footer's 120 px, all under 240, so they
  // are the kit's small-logo PNGs on the night ground, the 240 px file at 1x and the 480 px file at 2x, never the SVG.
  it('shows the kit’s small-logo PNGs in the header and footer, 1x and 2x, never under 120 px', () => {
    const { container } = render(<Landing />)
    for (const img of [container.querySelector('.nav .logo img')!, container.querySelector('footer img')!]) {
      expect(img.getAttribute('src')).toBe('/brand/logo/talyvor-logo-small-on-dark-240.png')
      expect(img.getAttribute('srcset')).toBe('/brand/logo/talyvor-logo-small-on-dark-240.png 1x, /brand/logo/talyvor-logo-small-on-dark-480.png 2x')
      expect(img.getAttribute('alt')).toBe('Talyvor')
    }
    expect([...container.querySelectorAll('img')].filter((i) => /logo.*\.svg/.test(i.getAttribute('src') ?? ''))).toEqual([])
    const site = readFileSync(resolve(__dirname, './site.css'), 'utf8')
    const widths = [...site.matchAll(/\.tv4 (?:\.nav \.logo|footer) img \{[^}]*width: (\d+)px/g)].map((m) => Number(m[1]))
    expect(widths).toEqual([150, 128, 120, 120])
  })

  it('serves every film, poster and picture it names from the app’s own /site', () => {
    const { container } = render(<Landing />)
    const urls = [...container.querySelectorAll('video, img')].flatMap((el) =>
      ['src', 'poster', 'data-src', 'data-small'].map((a) => el.getAttribute(a)).filter((v): v is string => !!v),
    )
    expect(urls.length).toBeGreaterThanOrEqual(13)
    // B64.11: the logo is the app's own small-logo PNG from /brand/logo.
    const missing = urls.filter((u) => !/^\/(site|brand\/logo)\//.test(u) || !existsSync(resolve(__dirname, '../../../public', u.slice(1))))
    expect(missing).toEqual([])
  })

  // B64.5: index.html in the design folder loads both faces from Google Fonts; the page sets them from the app's own
  // files instead. What /marketing can request is index.html, the CSS main.tsx and the page pull in (site.css is read
  // from disk: its ?raw import arrives empty under vitest), and every address the rendered page names.
  it('sets its words in the app’s own Figtree and Bricolage Grotesque, and asks Google Fonts for nothing', () => {
    const { container } = render(<Landing />)
    const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8')
    const theme = read('../../../../../packages/ui/src/theme.css')
    const site = read('./site.css')
    const requested = [
      read('../../../index.html'),
      theme,
      read('../../styles.css'),
      site,
      ...[...container.querySelectorAll('*')].flatMap((el) =>
        ['src', 'href', 'poster', 'srcset', 'data-src', 'data-small', 'style'].map((a) => el.getAttribute(a) ?? ''),
      ),
    ]
    expect(requested.filter((r) => /fonts\.(googleapis|gstatic)\.com/.test(r))).toEqual([])

    expect(site).toMatch(/--display: "Bricolage Grotesque", "Figtree",/)
    expect(site).toMatch(/--ui: "Figtree",/)
    for (const face of ['Bricolage Grotesque', 'Figtree']) {
      const files = [...theme.matchAll(/@font-face \{[^}]*font-family: '([^']+)'[^}]*url\('\.\/([^']+)'\)/g)]
        .filter((m) => m[1] === face)
        .map((m) => m[2])
      expect(files.length, face).toBeGreaterThan(0)
      expect(files.filter((f) => !existsSync(resolve(__dirname, '../../../../../packages/ui/src', f))), face).toEqual([])
    }
  })

  // B64.4 — the BFF caches /site for a year, so a file there is never changed under its name: its name carries the
  // first eight hex of its own sha256, and a new cut of a film is a new name. index.html preloads the hero's poster.
  it('names every file in /site by its own content, and preloads the poster the hero draws', () => {
    const dir = resolve(__dirname, '../../../public/site')
    const wrong = readdirSync(dir).filter((f) => {
      const m = /^[a-z0-9-]+\.([0-9a-f]{8})\.[a-z0-9]+$/.exec(f)
      return !m || createHash('sha256').update(readFileSync(resolve(dir, f))).digest('hex').slice(0, 8) !== m[1]
    })
    expect(wrong).toEqual([])
    const { container } = render(<Landing />)
    // B70.8: every film, poster and picture the page names is one of those files, on this origin, by its hashed name.
    // The one exception is the header and footer logo, the app's own small-logo PNG (B64.11).
    const media = [...container.querySelectorAll('video, img')]
      .flatMap((el) => ['src', 'poster', 'data-src', 'data-small'].map((a) => el.getAttribute(a)))
      .filter((u): u is string => !!u && !u.startsWith('/brand/logo/'))
    expect(media.length).toBeGreaterThanOrEqual(19)
    expect(media.filter((u) => !/^\/site\/[a-z0-9-]+\.[0-9a-f]{8}\.[a-z0-9]+$/.test(u) || !existsSync(resolve(dir, u.slice(6))))).toEqual([])
    expect(readdirSync(dir).filter((f) => f.startsWith('approve-loop'))).toEqual([])
    const poster = container.querySelector('.hero video.film')!.getAttribute('poster')!
    expect(readFileSync(resolve(__dirname, '../../../index.html'), 'utf8')).toContain(`l.href = '${poster}'`)
  })

  // B70.10 — the how-to film, the chat loop and the chats picture were shot again on 13 Dec (FOR-V7 v5 section 0b
  // item 1): each file the page names is, byte for byte, the design folder's (its sha256 as measured there).
  it('uses the 13 Dec cuts of the how-to film, the chat loop and the chats picture', () => {
    const { container } = render(<Landing />)
    const named = new Set(
      [...container.querySelectorAll('video, img')].flatMap((el) =>
        ['src', 'poster', 'data-src'].map((a) => el.getAttribute(a)?.replace(/^\/site\//, '')),
      ),
    )
    const design: Record<string, string> = {
      'how-it-works.mp4': '0aefa5dbba15f13ebe3cc1344aac2dea0fcc2f15d1125c0f2ab6dfae45f085cf',
      'how-it-works-poster.jpg': '660c2984d995e962fc51c1495030e95ca248ec7ad2a5b36512310b48c8ac746b',
      'chat-loop.mp4': '48d6503d271a59dc01bec2d40b0fb111c22497ef60d14ec857447d3cc6788fbe',
      'chat-loop-poster.jpg': '8ef45fc031830a1b53a5627642a61e03ac6a6a79b8d83cee39b5aa73b73ebe54',
      'chats.webp': '70a57ee7cc465287bc0934ce27e73f5839e18f1610e238b7b4ff5c355acb29db',
    }
    for (const [file, sum] of Object.entries(design)) {
      const name = file.replace(/\.(\w+)$/, `.${sum.slice(0, 8)}.$1`)
      expect(named.has(name), name).toBe(true)
      const bytes = readFileSync(resolve(__dirname, '../../../public/site', name))
      expect(createHash('sha256').update(bytes).digest('hex'), name).toBe(sum)
    }
  })
})

// B64.4 — each loop is fetched whole and plays from a blob, so it never stalls mid-film: hero, phone, robot, one at a
// time, the 720 cut below 768 px. A fetch that fails falls back to the file's own URL.
describe('the loops', () => {
  const loops = (c: HTMLElement) => [...c.querySelectorAll<HTMLVideoElement>('video[data-loop]')]
  const withBlobs = () => {
    let n = 0
    Object.assign(URL, { createObjectURL: vi.fn(() => `blob:loop-${++n}`), revokeObjectURL: vi.fn() })
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    delete (URL as { createObjectURL?: unknown }).createObjectURL
    delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL
  })

  it('fetches each in full, in page order, one at a time, and plays it from a blob (720 on a phone)', async () => {
    const fetched: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (u: string) => (u.startsWith('/site/') && fetched.push(u), new Response('film'))))
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q }))
    withBlobs()
    const { container } = render(<Landing />)
    const [hero, phone, robot] = loops(container)
    await vi.waitFor(() => expect(hero.getAttribute('src')).toBe('blob:loop-1'))
    expect(fetched).toEqual([hero.dataset.small])
    act(() => void hero.dispatchEvent(new Event('canplaythrough')))
    await vi.waitFor(() => expect(phone.getAttribute('src')).toBe('blob:loop-2'))
    expect(fetched).toEqual([hero.dataset.small, phone.dataset.src])
    act(() => void phone.dispatchEvent(new Event('canplaythrough')))
    await vi.waitFor(() => expect(robot.getAttribute('src')).toBe('blob:loop-3'))
    expect(fetched).toEqual([hero.dataset.small, phone.dataset.src, robot.dataset.small])
    expect(hero.dataset.small).toMatch(/-720\.[0-9a-f]{8}\.mp4$/)
  })

  it('falls back to the file URL when the fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })))
    withBlobs()
    const { container } = render(<Landing />)
    const [hero] = loops(container)
    await vi.waitFor(() => expect(hero.getAttribute('src')).toBe(hero.dataset.src))
    expect(hero.dataset.src).toMatch(/-1080\.[0-9a-f]{8}\.mp4$/)
  })

  // B70.8 — the three loops are version 5's: hero-loop, chat-loop in its one size, give-it-loop, in page order. Each plays
  // only once it is loaded, only on screen, and never in a background tab.
  const playback = () => {
    const playing = new Set<HTMLMediaElement>()
    vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      playing.add(this)
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      playing.delete(this)
    })
    return playing
  }

  it('are hero-loop, chat-loop in one size and give-it-loop, in page order', () => {
    const { container } = render(<Landing />)
    expect(loops(container).map((v) => [v.dataset.src, v.dataset.small])).toEqual([
      ['/site/hero-loop-1080.17564a42.mp4', '/site/hero-loop-720.be13b400.mp4'],
      ['/site/chat-loop.48d6503d.mp4', undefined],
      ['/site/give-it-loop-1080.ae1d7901.mp4', '/site/give-it-loop-720.0f1cf383.mp4'],
    ])
  })

  it('play only while on screen, once loaded in full', async () => {
    const observers: Array<{ cb: IntersectionObserverCallback; els: Element[] }> = []
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        els: Element[] = []
        constructor(cb: IntersectionObserverCallback) {
          observers.push({ cb, els: this.els })
        }
        observe(el: Element) {
          this.els.push(el)
        }
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return []
        }
      },
    )
    vi.stubGlobal('fetch', vi.fn(async () => new Response('film')))
    withBlobs()
    const playing = playback()
    const { container } = render(<Landing />)
    const all = loops(container)
    const seen = (v: HTMLVideoElement, on: boolean) => {
      for (const o of observers)
        if (o.els.includes(v)) act(() => o.cb([{ target: v, isIntersecting: on } as unknown as IntersectionObserverEntry], {} as IntersectionObserver))
    }
    const [hero, phone, robot] = all
    seen(hero, true)
    seen(phone, true)
    seen(robot, false)
    await vi.waitFor(() => expect(all.every((v) => v.dataset.ready)).toBe(true))
    expect(all.map((v) => playing.has(v))).toEqual([true, true, false])
    seen(hero, false)
    seen(phone, false)
    seen(robot, true)
    expect(all.map((v) => playing.has(v))).toEqual([false, false, true])
  })

  it('stop in a background tab and play again when the tab comes back', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('film')))
    withBlobs()
    const playing = playback()
    let hidden = false
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    try {
      const { container } = render(<Landing />)
      const all = loops(container)
      await vi.waitFor(() => expect(all.filter((v) => playing.has(v))).toHaveLength(3))
      hidden = true
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      expect(all.filter((v) => playing.has(v))).toEqual([])
      hidden = false
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      expect(all.filter((v) => playing.has(v))).toHaveLength(3)
    } finally {
      delete (document as { hidden?: boolean }).hidden
    }
  })
})

describe('The chat tour', () => {
  // B70.2: jsdom has no IntersectionObserver, so the tour is put on screen by hand, and the clock is a fake one that
  // drives requestAnimationFrame and performance.now() together. B70.11: what is watched is the phone picture.
  let seen: (on: boolean) => void = () => {}
  let observers: Array<{ cb: IntersectionObserverCallback; els: Element[]; opts?: IntersectionObserverInit }> = []
  function onScreen() {
    observers = []
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        els: Element[] = []
        constructor(cb: IntersectionObserverCallback, opts?: IntersectionObserverInit) {
          observers.push({ cb, els: this.els, opts })
        }
        observe(el: Element) {
          this.els.push(el)
        }
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return []
        }
      },
    )
    seen = (on) => {
      const dev = document.querySelector('#tourdev')!
      for (const o of observers)
        if (o.els.includes(dev)) act(() => o.cb([{ target: dev, isIntersecting: on } as unknown as IntersectionObserverEntry], {} as IntersectionObserver))
    }
  }
  const clock = () => vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'] })
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
  const shown = () => [...document.querySelectorAll('#tourdev img')].findIndex((i) => i.classList.contains('on'))
  afterEach(() => {
    vi.unstubAllGlobals()
    useCalm.setState({ on: false })
  })

  it('moves on every 5.2 s while it is on screen, and not while it is off it', () => {
    onScreen()
    clock()
    render(<Landing />)
    wait(6000)
    expect(shown()).toBe(0)
    seen(true)
    wait(5000)
    expect(shown()).toBe(0)
    wait(300)
    expect(shown()).toBe(1)
    expect(document.querySelectorAll('#tour li.on')).toHaveLength(1)
    expect(document.querySelectorAll('#tour li')[1]).toHaveClass('on')
    wait(5200 * 4)
    expect(shown()).toBe(0)
    seen(false)
    wait(11000)
    expect(shown()).toBe(0)
  })

  it('watches the phone picture, and moves whenever a fifth of it is on screen (B70.11)', () => {
    onScreen()
    render(<Landing />)
    const dev = document.querySelector('#tourdev')!
    const mine = observers.filter((o) => o.els.includes(dev))
    expect(mine).toHaveLength(1)
    expect(mine[0]!.opts?.threshold).toBe(0.2)
  })

  // B70.11 replaces B70.2's "stops while a pointer is on it and while the keyboard is in it": Nick scrolled down to the
  // tour, the pointer came to rest on the phone, and it froze. It never stops for a pointer or for focus now.
  it('keeps moving with a pointer resting on the phone picture and with the keyboard in it (B70.11)', () => {
    onScreen()
    clock()
    render(<Landing />)
    seen(true)
    const dev = document.querySelector('#tourdev')!
    fireEvent.pointerOver(dev)
    fireEvent.pointerEnter(dev)
    fireEvent.pointerEnter(document.querySelector('#chat .grid')!)
    fireEvent.pointerMove(dev)
    wait(5300)
    expect(shown()).toBe(1)
    act(() => (document.querySelector<HTMLButtonElement>('#tour li button')!).focus())
    wait(5200)
    expect(shown()).toBe(2)
  })

  it('carries on from the step you press: after step 4 it reaches step 5 (B70.11)', () => {
    onScreen()
    clock()
    render(<Landing />)
    seen(true)
    const step4 = screen.getByRole('button', { name: 'Step 4' })
    fireEvent.pointerEnter(step4)
    fireEvent.click(step4)
    expect(shown()).toBe(3)
    wait(5300)
    expect(shown()).toBe(4)
  })

  it('stands still in a background tab, and goes on when the tab is back', () => {
    onScreen()
    clock()
    let hidden = false
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    try {
      render(<Landing />)
      seen(true)
      hidden = true
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      wait(16000)
      expect(shown()).toBe(0)
      hidden = false
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      wait(5300)
      expect(shown()).toBe(1)
    } finally {
      delete (document as { hidden?: boolean }).hidden
    }
  })

  it('opens the step you press, by its title or its number', () => {
    const { container } = render(<Landing />)
    const tour = container.querySelector<HTMLElement>('#chat')!
    expect(shown()).toBe(0)
    fireEvent.click(within(tour).getByRole('button', { name: /Pay people where you talk/ }))
    expect(shown()).toBe(2)
    expect(within(tour).getByRole('button', { name: 'Step 3' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(tour).getByRole('button', { name: 'Step 5' }))
    expect(shown()).toBe(4)
    expect(within(tour).getByRole('button', { name: /Calls too/ })).toHaveAttribute('aria-pressed', 'true')
    expect(tour.querySelectorAll('li.on')).toHaveLength(1)
  })

  it('moves on when the picture is pressed, from the last step back to the first', () => {
    const { container } = render(<Landing />)
    const tour = container.querySelector<HTMLElement>('#chat')!
    fireEvent.click(tour.querySelector('#tourdev')!)
    expect(shown()).toBe(1)
    fireEvent.click(within(tour).getByRole('button', { name: 'Step 5' }))
    fireEvent.click(tour.querySelector('#tourdev')!)
    expect(shown()).toBe(0)
    expect(within(tour).getByRole('button', { name: 'Step 1' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('at 900 px and below puts five numbers above the picture and shows only the open step under it', () => {
    render(<Landing />)
    const stage = document.querySelector('#chat .stagewrap')!
    expect([...stage.children].map((c) => c.id)).toEqual(['tourtabs', 'tourdev'])
    expect([...stage.querySelectorAll('#tourtabs button')].map((b) => b.textContent)).toEqual(['1', '2', '3', '4', '5'])
    const css = readFileSync(resolve(__dirname, 'site.css'), 'utf8')
    expect(css).toMatch(/\.tv4 \.one \.tabs \{ display: none; \}/)
    const narrow = css.slice(css.indexOf('@media (max-width: 900px) {', css.indexOf('.tv4 .one .tabs { display: none; }')))
    const block = narrow.slice(0, narrow.indexOf('\n}\n'))
    expect(block).toMatch(/\.tv4 \.one \.grid \{ grid-template-columns: minmax\(0, 1fr\); \}/)
    expect(block).toMatch(/\.tv4 \.one \.tabs \{ display: flex;/)
    expect(block).toMatch(/\.tv4 \.one li:not\(\.on\) \{ display: none; \}/)
  })

  it('loads the first picture at once and the others lazily, each at once when its step opens', () => {
    const { container } = render(<Landing />)
    const imgs = [...container.querySelectorAll('#tourdev img')]
    expect(imgs.map((i) => i.getAttribute('loading'))).toEqual([null, 'lazy', 'lazy', 'lazy', 'lazy'])
    fireEvent.click(within(container.querySelector<HTMLElement>('#chat')!).getByRole('button', { name: 'Step 4' }))
    expect(imgs.map((i) => i.getAttribute('loading'))).toEqual([null, 'lazy', 'lazy', null, 'lazy'])
  })

  it('never moves by itself when the computer asks for reduced motion, and a press still picks a step', () => {
    onScreen()
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} }))
    clock()
    render(<Landing />)
    seen(true)
    wait(16000)
    expect(shown()).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Step 2' }))
    wait(16000)
    expect(shown()).toBe(1)
  })

  it('never moves by itself while Settings\u2019 Calm is on (B61.158)', () => {
    onScreen()
    useCalm.setState({ on: true })
    clock()
    render(<Landing />)
    seen(true)
    wait(16000)
    expect(shown()).toBe(0)
  })
})

describe('The how-to film (B70.4)', () => {
  // index.html's "how-to video with synced steps": a press on a step seeks the film to that step's data-t and plays it.
  // Before the film has its metadata it cannot seek, so the press loads it and seeks once the metadata is in.
  const film = () => document.querySelector<HTMLVideoElement>('#howvid')!
  const steps = () => [...document.querySelectorAll<HTMLLIElement>('#steps li')]
  function watchPlays() {
    const plays: number[] = []
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      if (this.id === 'howvid') plays.push(this.currentTime)
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    return plays
  }

  it('plays version 5’s film, and each of its five steps seeks to its time and plays', () => {
    vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(1)
    const plays = watchPlays()
    render(<Landing />)
    expect(film().getAttribute('src')).toMatch(/^\/site\/how-it-works\.[0-9a-f]{8}\.mp4$/)
    expect(steps().map((li) => li.dataset.t)).toEqual(['0', '12.7', '26', '38', '45.6'])
    // Last to first, so every press moves the film.
    for (const li of steps().reverse()) {
      fireEvent.click(within(li).getByRole('button'))
      expect(film().currentTime).toBe(Number(li.dataset.t))
    }
    expect(plays).toEqual([45.6, 38, 26, 12.7, 0])
  })

  it('loads a film that has no metadata yet, then seeks to the pressed step and plays', () => {
    let ready = 0
    vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockImplementation(() => ready)
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    const plays = watchPlays()
    render(<Landing />)
    fireEvent.click(within(steps()[3]).getByRole('button'))
    expect(load).toHaveBeenCalled()
    expect(film().preload).toBe('auto')
    expect(plays).toEqual([])
    ready = 1
    fireEvent(film(), new Event('loadedmetadata'))
    expect(plays).toEqual([38])
  })
})

describe('The two status labels (B70.3)', () => {
  it('puts Sandbox and Building exactly where index.html does, each in its own look', () => {
    const { container } = render(<Landing />)
    const labels = [...container.querySelectorAll<HTMLElement>('.st, .sandbox')].map((el) => {
      const by = el.parentElement!
      const where = by.querySelector('b')?.textContent ?? by.textContent!.replace(el.textContent!, '').trim()
      return [el.closest('section')!.id, where, el.textContent, el.className]
    })
    expect(labels).toEqual([
      ['chat', 'Chats are home.', 'Sandbox', 'st sb'],
      ['chat', 'It asks. You say yes.', 'Sandbox', 'st sb'],
      ['chat', 'Pay people where you talk.', 'Building', 'st bd'],
      ['chat', 'Groups with a pot.', 'Building', 'st bd'],
      ['chat', 'Calls too.', 'Building', 'st bd'],
      ['try', 'Penny’s rules', 'Sandbox', 'sandbox'],
      ['try', 'Penny', 'Sandbox', 'sandbox'],
      ['services', 'Services and Plans', 'Building', 'st bd'],
      ['privacy', 'Talyvor can’t read', 'Building', 'st bd'],
      ['privacy', 'Talyvor can read', 'Sandbox', 'st sb'],
    ])
    const css = readFileSync(resolve(__dirname, 'site.css'), 'utf8')
    expect(css).toMatch(/\.tv4 \.st\.sb \{[^}]*border: 1\.5px dashed currentColor;/)
    expect(css).toMatch(/\.tv4 \.st\.bd \{[^}]*background: rgba\(255, 255, 255, \.08\);[^}]*box-shadow: inset 0 0 0 1px/)
    expect(css).toMatch(/\.tv4 \.st\.bd::before \{[^}]*border-radius: 50%;[^}]*box-shadow: inset 0 0 0 2px currentColor;/)
  })

  it('explains them in the line right under the tour', () => {
    const { container } = render(<Landing />)
    const note = container.querySelector('#tour')!.nextElementSibling
    expect(note).toHaveTextContent(/^Sandbox means you can try it now\. Building means we’re making it now\.$/)
  })
})

describe('Who can read what (B70.7)', () => {
  it('draws index.html’s two lists, each under its own heading and label', () => {
    render(<Landing />)
    const section = document.getElementById('privacy')!
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent(/^Your chats are yours\. Money is never hidden\.$/)
    expect(section.querySelector('.lede')).toHaveTextContent(
      /^Every agent carries an AI agent label that nobody can turn off, and its chat tells you who reads it before you type a word\.$/,
    )
    const cols = [...section.querySelectorAll('.cols > .col')].map((col) => [
      col.querySelector('h3')!.textContent,
      [...col.querySelectorAll('li')].map((li) => [li.querySelector('b')!.textContent, li.querySelector('span')!.textContent]),
    ])
    expect(cols).toEqual([
      [
        'Talyvor can’t read Building',
        [
          ['A chat between people', 'Only you and the people in it.'],
          ['A voice or video call', 'Only you and the people on it.'],
          ['Photos, files and voice notes', 'Only you and who you send them to.'],
        ],
      ],
      [
        'Talyvor can read Sandbox',
        [
          ['A chat with an agent in it', 'The people in it, Talyvor’s agent service, and the company that runs the agent’s AI.'],
          ['A payment', 'You, who you pay, and Talyvor.'],
          ['A report you send', 'Only the messages you choose to send.'],
        ],
      ],
    ])
  })

  it('sets them in two columns, one under the other at 760 px and below', () => {
    const css = readFileSync(resolve(__dirname, 'site.css'), 'utf8')
    expect(css).toMatch(/\.tv4 \.priv \.cols \{ display: grid; grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);/)
    const narrow = css.slice(css.indexOf('@media (max-width: 760px) {', css.indexOf('.tv4 .priv .cols {')))
    expect(narrow.slice(0, narrow.indexOf('\n}\n'))).toMatch(/\.tv4 \.priv \.cols \{ grid-template-columns: minmax\(0, 1fr\); \}/)
  })
})

describe('Try Penny, in a chat', () => {
  const thread = (c: HTMLElement) => c.querySelector<HTMLElement>('#thr')!
  it('pays inside the rules with a receipt, asks in the chat above the line, and Face ID turns the card into your answer', () => {
    vi.useFakeTimers()
    const { container } = render(<Landing />)
    const tryIt = container.querySelector<HTMLElement>('#try')!
    const bill = (name: RegExp) => {
      fireEvent.click(within(tryIt).getByRole('button', { name }))
      act(() => void vi.runAllTimers())
    }
    bill(/Acme Hosting/)
    expect(within(thread(tryIt)).getByText('$34.00 to Acme Hosting is inside your rules, so it’s paid.')).toBeInTheDocument()
    expect(within(thread(tryIt)).getByText('Inside Penny’s rules')).toBeInTheDocument()
    expect(within(tryIt).getByText('Paid on its own')).toBeInTheDocument()

    bill(/Northwind Data/)
    expect(within(thread(tryIt)).getByText('Needs your yes')).toBeInTheDocument()
    expect(within(thread(tryIt)).getByText('Above your $50 line')).toBeInTheDocument()
    fireEvent.click(within(thread(tryIt)).getByRole('button', { name: 'Approve' }))
    expect(tryIt.querySelector('#fid')).toHaveClass('on')
    act(() => void vi.runAllTimers())
    expect(tryIt.querySelector('#fid')).not.toHaveClass('on')
    expect(within(thread(tryIt)).getByText('Approved by you', { selector: '.lab span' })).toBeInTheDocument()
    expect(within(thread(tryIt)).getByText('Thank you. Northwind Data is paid.')).toBeInTheDocument()
    expect(within(tryIt).getByText('You approved')).toBeInTheDocument()
    expect(within(tryIt).getByText('$186.00')).toBeInTheDocument()

    bill(/Brightline Leads/)
    expect(within(thread(tryIt)).getByText('Above your $50 line. Over the $300 daily limit. A payee you haven’t chosen')).toBeInTheDocument()
    fireEvent.click(within(thread(tryIt)).getByRole('button', { name: 'Decline' }))
    act(() => void vi.runAllTimers())
    expect(within(thread(tryIt)).getByText('Declined by you')).toBeInTheDocument()
    expect(within(tryIt).getByText('You declined')).toBeInTheDocument()
    expect(within(thread(tryIt)).queryByText('Needs your yes')).toBeNull()
  })

  it('pauses every bill, resumes with Face ID, and Start over clears the chat and the statement', () => {
    vi.useFakeTimers()
    const { container } = render(<Landing />)
    const tryIt = container.querySelector<HTMLElement>('#try')!
    fireEvent.click(within(tryIt).getByRole('button', { name: 'Pause every agent' }))
    expect(tryIt).toHaveClass('paused')
    fireEvent.click(within(tryIt).getByRole('button', { name: /Acme Hosting/ }))
    act(() => void vi.runAllTimers())
    expect(within(tryIt).getByText('Stopped, Penny is paused')).toBeInTheDocument()
    fireEvent.click(within(tryIt).getByRole('button', { name: 'Resume every agent' }))
    act(() => void vi.runAllTimers())
    expect(tryIt).not.toHaveClass('paused')
    expect(within(tryIt).getByText('Resumed with Face ID')).toBeInTheDocument()
    fireEvent.click(within(tryIt).getByRole('button', { name: 'Start over' }))
    expect(thread(tryIt).children).toHaveLength(1)
    expect(within(tryIt).getByText('Nothing yet. Send Penny a bill.')).toBeInTheDocument()
  })
})

describe('Smooth, and kept that way (B64.7)', () => {
  it('keeps the chat to its last 16 pieces, scrolling inside itself, and never takes the page’s scroll', () => {
    vi.useFakeTimers()
    const { container } = render(<Landing />)
    const html = document.documentElement
    expect(html.style.overflowX).toBe('clip')
    const tryIt = container.querySelector<HTMLElement>('#try')!
    for (let i = 0; i < 12; i++) {
      fireEvent.click(within(tryIt).getByRole('button', { name: /Acme Hosting/ }))
      act(() => void vi.runAllTimers())
    }
    expect(container.querySelector('#thr')!.children).toHaveLength(16)
    expect(html.style.overflowY).toBe('')
    expect(html.style.overflowX).toBe('clip')
  })

  it('stops every film the moment reduced motion is switched on, back on its first frame, and runs the loops again when it is off', async () => {
    let reduce = false
    const listeners = new Set<() => void>()
    vi.stubGlobal('matchMedia', (q: string) => ({
      get matches() {
        return q.includes('reduced-motion') ? reduce : false
      },
      media: q,
      addEventListener: (_: string, f: () => void) => q.includes('reduced-motion') && listeners.add(f),
      removeEventListener: (_: string, f: () => void) => listeners.delete(f),
    }))
    const playing = new Set<HTMLMediaElement>()
    vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      playing.add(this)
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      playing.delete(this)
    })
    const { container } = render(<Landing />)
    const loops = [...container.querySelectorAll('video[data-loop]')]
    expect(loops).toHaveLength(3)
    await act(async () => {})
    expect(loops.filter((v) => playing.has(v as HTMLMediaElement))).toHaveLength(3)

    const how = container.querySelector<HTMLVideoElement>('#howvid')!
    playing.add(how)
    loops.forEach((v) => ((v as HTMLMediaElement).currentTime = 2))
    reduce = true
    act(() => listeners.forEach((f) => f()))
    expect(playing.size).toBe(0)
    expect(loops.map((v) => (v as HTMLMediaElement).currentTime)).toEqual([0, 0, 0])

    reduce = false
    act(() => listeners.forEach((f) => f()))
    expect(loops.filter((v) => playing.has(v as HTMLMediaElement))).toHaveLength(3)
    vi.unstubAllGlobals()
  })
})

describe('Pricing on the page', () => {
  // B64.3: the plans are Lens's two ladders, read through GET /api/pricing as /pricing reads them, so the two pages
  // cannot drift. Every figure here differs from Nick's 15 Nov plans: only a page that follows the plan table prints them.
  const ladders = {
    currencies: ['GBP', 'EUR', 'USD'],
    stablecoin_priced_in: 'USD',
    personal: [
      { id: 'personal_solo', name: 'Solo', price_minor: { GBP: 0, EUR: 0, USD: 0 }, agents: 4, people: 1 },
      { id: 'personal_crew', name: 'Crew', price_minor: { GBP: 412, EUR: 433, USD: 455 }, agents: 11, people: 1 },
      { id: 'personal_fleet', name: 'Fleet', price_minor: { GBP: 812, EUR: 913, USD: 1014 }, agents: 27, people: 1 },
    ],
    business: [
      { id: 'business_studio', name: 'Studio', price_minor: { GBP: 1100, EUR: 1150, USD: 1200 }, agents: 4, people: 2 },
      { id: 'business_company', name: 'Company', price_minor: { GBP: 3600, EUR: 3600, USD: 3600 }, agents: 26, people: 6 },
      { id: 'business_group', name: 'Group', price_minor: { GBP: 12600, EUR: 12700, USD: 12800 }, agents: -1, people: 24 },
      { id: 'business_custom', name: 'Custom', price_minor: null, by_contract: true, agents: -1, people: -1 },
    ],
  }
  function serve(labels?: Record<string, string>) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) !== '/api/pricing') return new Response('null', { status: 404 })
      return new Response(JSON.stringify({ min_usd_cents: 0, max_usd_cents: 0, preset_usd_cents: [], ladders, labels }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
  }
  const cards = (container: HTMLElement) =>
    [...container.querySelectorAll('#plans .pc')].map((c) => [...c.childNodes].map((n) => n.textContent).join(' | '))

  it('draws the plan table it is served, in three currencies with dollars first', async () => {
    serve()
    const { container } = render(<Landing />)
    await waitFor(() => expect(container.querySelectorAll('#plans .pc')).toHaveLength(3))
    const currency = within(screen.getByRole('group', { name: 'Currency' })).getAllByRole('button')
    expect(currency.map((b) => b.textContent)).toEqual(['$', '£', '€'])
    expect(currency[0]).toHaveAttribute('aria-pressed', 'true')
    expect(cards(container)).toEqual([
      'Solo | Free | 4 agentsYour own accountA card for every agent',
      'Crew | $4.55 a month | 11 agentsEverything in Solo',
      'Fleet | $10.14 a month | 27 agentsEverything in Crew',
    ])
    fireEvent.click(screen.getByRole('button', { name: '£' }))
    expect(cards(container)[2]).toBe('Fleet | £8.12 a month | 27 agentsEverything in Crew')
    fireEvent.click(screen.getByRole('button', { name: '€' }))
    expect(cards(container)[1]).toBe('Crew | €4.33 a month | 11 agentsEverything in Solo')
    fireEvent.click(screen.getByRole('button', { name: 'For companies' }))
    expect(cards(container)).toEqual([
      'Studio | €11.50 a month | 4 agents2 peopleA statement for every agent',
      'Company | €36 a month | 26 agents6 peopleEverything in Studio',
      'Group | €127 a month | Unlimited agents24 peopleEverything in Company',
      `Custom | Let’s talk | Built with youBy contract${CONTACT_EMAIL}`,
    ])
  })

  it('says every plan costs nothing only while spending on Talyvor is Sandbox', async () => {
    const line = 'While you’re in Sandbox, every plan costs nothing.'
    serve({ spend_on_talyvor: 'sandbox' })
    const sandbox = render(<Landing />)
    await waitFor(() => expect(sandbox.container.querySelectorAll('#plans .pc')).toHaveLength(3))
    expect(sandbox.container.querySelector('.price .lede')).toHaveTextContent(
      `Three plans for people, three for companies, and one we build with you. ${line}`,
    )
    cleanup()
    vi.restoreAllMocks()
    serve({ spend_on_talyvor: 'live' })
    const live = render(<Landing />)
    await waitFor(() => expect(live.container.querySelectorAll('#plans .pc')).toHaveLength(3))
    expect(live.container.querySelector('.price .lede')).toHaveTextContent(
      /^Three plans for people, three for companies, and one we build with you\.$/,
    )
  })

  it('labels the plans Live or Sandbox as Lens labels spending on Talyvor, and not at all while it serves no label', async () => {
    serve({ spend_on_talyvor: 'sandbox' })
    const sandbox = render(<Landing />)
    await waitFor(() => expect(sandbox.container.querySelector('#pricing [data-status-label]')).not.toBeNull())
    const chip = sandbox.container.querySelector('#pricing [data-status-label]')!
    expect(chip).toHaveAttribute('data-status-label', 'sandbox')
    expect(chip).toHaveAttribute('data-status-key', 'spend_on_talyvor')
    expect(chip).toHaveTextContent('Sandbox')
    cleanup()
    vi.restoreAllMocks()
    serve()
    const none = render(<Landing />)
    await waitFor(() => expect(none.container.querySelectorAll('#plans .pc')).toHaveLength(3))
    expect(none.container.querySelector('[data-status-label]')).toBeNull()
  })

  it('types no price into the page source', () => {
    const source = readFileSync(resolve(__dirname, 'Landing.tsx'), 'utf8')
    expect(source).not.toMatch(/\b(3|7|8|9)\.99\b/)
    expect(source).not.toMatch(/\b(usd|gbp|eur)\s*:\s*\d/)
  })
})

describe('Orange boxes', () => {
  // B64.9: the box's own line-height pushes its line down, so the g, y, p and comma above never dip under it.
  // scripts/pillcheck.mjs measures that at 14 widths on the built page; this keeps the rule it measured.
  it('keeps line-height 1.4 on .pill', () => {
    const css = readFileSync(resolve(__dirname, 'site.css'), 'utf8')
    expect(css).toMatch(/\.tv4 \.pill \{[^}]*line-height: 1\.4;/)
  })
})

describe('The logo', () => {
  // B17.497 — the brand-visual scenario counts a logo only as svg[data-brand] or img[data-brand="logo"] drawing a
  // logo file; the nav and the footer draw the kit's small logo (B64.11), so both carry the attribute.
  it('marks the nav and footer logo as the brand logo, a file that is served', () => {
    const { container } = render(<Landing />)
    const logos = Array.from(container.querySelectorAll<HTMLImageElement>('img[data-brand="logo"]'))
    expect(logos.map((i) => i.closest('header, footer')?.tagName)).toEqual(['HEADER', 'FOOTER'])
    for (const img of logos) {
      const path = new URL(img.src, 'https://talyvor.com').pathname
      expect(path).toMatch(/^\/brand\/logo\/talyvor-logo-small-on-dark-240\.png$/)
      expect(existsSync(resolve(__dirname, '../../../public', path.slice(1)))).toBe(true)
    }
  })
})
