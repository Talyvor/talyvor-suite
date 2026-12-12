import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDocumentTitle } from '../../documentTitle'
import { useSignupProbe } from '../../lib/signupOpen'
import { COMPANY_CONTACT, COMPANY_LINE } from '../../company'
import SITE_CSS from './site.css?raw'
import { formatMinor, usePricing, type LadderPlan } from './pricingApi'
import { isCalm, smallLogoSrc } from '@talyvor/ui'
import { StatusLabel } from '../../labels/StatusLabel'

// The marketing landing (/marketing, OUTSIDE the AuthGate — see App.tsx). talyvor.com redirects here. It must render
// with no session, no router context, and no providers: Landing.test.tsx renders <Landing /> bare, so nothing here may
// touch react-router or react-query. Every internal destination is a plain anchor for that reason.
//
// ── B64.1: VERSION 4 (Nick approved 17 Nov 2026) ─────────────────────────────────────────────────
//
// The page is design/website-2026-11-17-v4/index.html, section by section: its words exactly, its stylesheet
// (site.css, scoped under .tv4) and its media, served from the app at /site/. Its script is ported to React
// state, with the differences the site's rules make: every "Open your account" goes to /signup on this origin (B64.2),
// the company line is company.ts's (B32), the footer links Privacy and Terms, and "Early access is open" shows only
// while the sign-up gate says so. B64.4: each loop is fetched whole and plays from a blob (useLoops), and every file
// in /site is named by its own content so the BFF caches it a year.
//
// ── B70.1: VERSION 5 (Nick approved 12 Dec 2026) ─────────────────────────────────────────────────
//
// design/website-2026-12-11-v5/index.html on top of version 4, in the order of its FOR-V7.md section 1: chats, money and
// AI agents in one app, the chat tour (#chat), Penny in a chat, Services and Plans (#services) and who can read what
// (#privacy), with its new films and nine app screens in /site. Its script for the tour and for Penny is ported as it
// is; B70.2 to B70.9 make each part exact.
//
// Rules that stay on (FOR-V7.md section 3): the Sandbox label in the demo and "Where we are" stay, no line says real
// money is live, and the page never says LXC or that Talyvor is not a bank (Landing.test.tsx).

// ── THE CONTACT ADDRESS ──────────────────────────────────────────────────────────────────────────
//
// ⚠ IT IS A BUILD-TIME VARIABLE. Vite inlines import.meta.env when the bundle is compiled, so
// setting VITE_CONTACT_EMAIL on the running container does nothing at all — the value has to be
// present in the environment of the `pnpm build` that produces the assets. See deploy/README.
export const CONTACT_EMAIL: string = import.meta.env.VITE_CONTACT_EMAIL || COMPANY_CONTACT

/** The teal rule: 32×2 accent, once per section, under its headline. Still drawn by the public board and share pages. */
export function TealRule({ className = '' }: { className?: string }) {
  return <span className={`block h-0.5 w-8 bg-accent ${className}`} aria-hidden="true" />
}

/** Where the page's media is served from (apps/web/public/site, copied from the design's media/). Each name carries the
 *  first 8 hex of the file's sha256 (B64.4, Landing.test.tsx), so the BFF caches it a year: a new cut is a new name. */
const MEDIA = '/site'
const SIGNUP = '/signup'

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

const ArrowIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
)
const PlayIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5.5v13l11-6.5z" />
  </svg>
)

// ── The loops ────────────────────────────────────────────────────────────────────────────────────

/** Each film starts on its own first frame (the poster), loads one at a time in page order, and runs only while on
 *  screen and in a visible tab (B70.8: hero-loop, chat-loop in its one size, give-it-loop). Reduced motion keeps the posters, and switched on mid-visit stops every film.
 *  B64.4: a film is fetched in full and plays from a blob, so it never stalls mid-loop; a failed fetch, or a blob the
 *  browser will not play, falls back to its file URL. */
function useLoops(root: React.RefObject<HTMLDivElement>) {
  useEffect(() => {
    const el = root.current
    if (!el) return
    const motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : undefined
    let REDUCE = !!motion?.matches
    const loops = [...el.querySelectorAll<HTMLVideoElement>('video[data-loop]')]
    const seen = new Map<HTMLVideoElement, boolean>()
    const small =
      (typeof matchMedia === 'function' && !matchMedia('(min-width: 768px)').matches) ||
      !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    let stopped = false
    const blobs: string[] = []
    const run = (v: HTMLVideoElement, on: boolean | undefined) => {
      if (on && v.dataset.ready && !REDUCE && !document.hidden) v.play()?.catch(() => {})
      else v.pause()
    }
    const load = async (v: HTMLVideoElement) => {
      const url = (small && v.dataset.small) || v.dataset.src || ''
      v.addEventListener(
        'error',
        () => {
          if (v.src.startsWith('blob:')) v.src = url
        },
        { once: true },
      )
      let src = url
      try {
        const r = await fetch(url)
        if (r.ok) {
          src = URL.createObjectURL(await r.blob())
          blobs.push(src)
        }
      } catch {
        src = url // the file URL plays it, streamed
      }
      if (stopped) return
      v.src = src
      await new Promise<void>((res) => {
        if (v.readyState >= 3) return res()
        v.addEventListener('canplaythrough', () => res(), { once: true })
        setTimeout(res, 8000)
      })
      if (stopped) return
      v.dataset.ready = '1'
      run(v, seen.get(v))
    }
    let observer: IntersectionObserver | undefined
    const onVisibility = () => loops.forEach((v) => run(v, seen.get(v)))
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(
        (es) =>
          es.forEach((e) => {
            const v = e.target as HTMLVideoElement
            seen.set(v, e.isIntersecting)
            run(v, e.isIntersecting)
          }),
        { rootMargin: '120px 0px' },
      )
      loops.forEach((v) => observer?.observe(v))
    } else loops.forEach((v) => seen.set(v, true))
    // B70.8: a background tab stops every loop, with or without an IntersectionObserver.
    document.addEventListener('visibilitychange', onVisibility)
    let loading = false
    const loadAll = () => {
      if (loading || REDUCE) return
      loading = true
      void (async () => {
        for (const v of loops) {
          if (stopped) return
          if (!v.dataset.ready) await load(v)
        }
      })()
    }
    // Each poster is its loop's first frame, so a loop put back to 0 shows its poster.
    const onMotion = () => {
      REDUCE = !!motion?.matches
      if (!REDUCE) {
        loops.forEach((v) => run(v, seen.get(v)))
        return loadAll()
      }
      el.querySelectorAll('video').forEach((v) => v.pause())
      loops.forEach((v) => (v.currentTime = 0))
    }
    motion?.addEventListener?.('change', onMotion)
    loadAll()
    return () => {
      stopped = true
      observer?.disconnect()
      motion?.removeEventListener?.('change', onMotion)
      document.removeEventListener('visibilitychange', onVisibility)
      loops.forEach((v) => v.pause())
      blobs.forEach((b) => URL.revokeObjectURL(b))
    }
  }, [root])
}

// ── Nav and hero ─────────────────────────────────────────────────────────────────────────────────

function Nav() {
  return (
    // B17.498 — the page's header is the site's one header (B51.1): home, Pricing, Your money, Documentation and the
    // app, beside index.html's in-page links. It is the page's one <header>, so it is the banner the site-truth scenario reads.
    <header className="nav">
      <div className="wrap">
        <a className="logo" href="/marketing" aria-label="Talyvor home">
          <img {...smallLogoSrc('dark')} alt="Talyvor" width={240} height={76} data-brand="logo" />
        </a>
        <nav className="links" aria-label="Main">
          <a href="#chat">Chat</a>
          <a href="#how">How it works</a>
          <a href="#try">Try it</a>
          <a href="#services">Plans</a>
          <a href="/pricing">Pricing</a>
          <a href="/your-money">Your money</a>
          <a href="/documentation">Documentation</a>
          <a href="/">Open the app</a>
        </nav>
        <a className="btn hot" href={SIGNUP}>
          Open an account
        </a>
      </div>
    </header>
  )
}

function Hero({ onWatch }: { onWatch: () => void }) {
  // The chip is a claim about access, so it is the server's: shown only while sign-up is open, never on a guess.
  const { signup } = useSignupProbe()
  return (
    <section className="hero" id="top">
      <div className="wrap grid">
        <div>
          {signup === 'open' ? (
            <span className="chip live">
              <i className="dot" />
              Early access is open
            </span>
          ) : null}
          <h1>
            <span className="ln">Chats. Money.</span> <span className="ln">AI agents.</span> <span className="l2">One app.</span>
          </h1>
          <p className="sub">
            Talyvor is where you, your people and your AI agents talk and pay. <b>Every agent gets its own account and card.</b>{' '}
            It pays inside your rules and asks you in the chat before anything else.
          </p>
          <div className="ctas">
            <a className="btn hot" href={SIGNUP}>
              Open your account
              <ArrowIcon />
            </a>
            <a className="btn ghost" href="#how" onClick={onWatch}>
              <PlayIcon />
              Watch the one-minute how-to
            </a>
          </div>
          <div className="meta">
            <span>Free for people</span>
            <span>Personal or business</span>
            <span>Inside Claude</span>
          </div>
        </div>
        <video
          className="film"
          data-loop
          data-src={`${MEDIA}/hero-loop-1080.17564a42.mp4`}
          data-small={`${MEDIA}/hero-loop-720.be13b400.mp4`}
          poster={`${MEDIA}/hero-loop-poster.cf75267b.jpg`}
          muted
          loop
          playsInline
          preload="auto"
          aria-hidden="true"
        />
        <div className="phonewrap">
          <div className="phone">
            <video
              data-loop
              data-src={`${MEDIA}/chat-loop.8a86fe00.mp4`}
              poster={`${MEDIA}/chat-loop-poster.99de6e5e.jpg`}
              muted
              loop
              playsInline
              preload="auto"
              aria-label="The Talyvor app on a phone. The chat list, then an agent asks to pay in its chat and the owner approves with Face ID."
            />
          </div>
          <div className="toast t1">
            <span className="ic" style={{ background: 'var(--mint)' }}>
              P
            </span>
            <span>
              Penny paid $34.00<small>Inside your rules</small>
            </span>
          </div>
          <div className="toast t2">
            <span className="ic" style={{ background: 'var(--tang)' }}>
              J
            </span>
            <span>
              Juno asks for €412<small>Waiting for your yes</small>
            </span>
          </div>
          <div className="toast t3">
            <span className="ic" style={{ background: 'var(--lemon)' }}>
              II
            </span>
            <span>
              Juno paused<small>From its chat</small>
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}

const MARQUEE = ['Agents in your chats', 'A card for every agent', 'No borrowing your card', 'One look to approve', 'Two taps to stop', 'For people and businesses', 'Inside Claude']

function Marquee() {
  return (
    <div className="mq-wrap" aria-hidden="true">
      <div className="marquee">
        <div className="track">
          {[...MARQUEE, ...MARQUEE].map((m, i) => (
            <span key={i}>{m}</span>
          ))}
        </div>
      </div>
    </div>
  )
}

// ── The two status labels ────────────────────────────────────────────────────────────────────────

// B70.3: the page's two labels, as index.html draws them. Sandbox (a dashed outline) means you can try it now; Building
// (a soft fill with a ring) means we're making it now, as the line under the chat tour says. A label changes only when
// Nick says the feature moved.
type Stage = 'Sandbox' | 'Building'

function Status({ is }: { is: Stage }) {
  return <span className={is === 'Sandbox' ? 'st sb' : 'st bd'}>{is}</span>
}

// ── The chat tour ────────────────────────────────────────────────────────────────────────────────

// B70.1: index.html's chat tour, five real screens one at a time. It moves on every 5.2 s while it is on screen, holds
// while a pointer or the keyboard is on it, and a press on a step, a number or the picture picks one. Reduced motion
// never moves it by itself. Pictures after the first load lazily, and each is asked for at once when its step opens.
// B70.2: reduced motion is the page's calm (B61.158): Settings' Calm switch as well as the computer's own setting. At
// 900 px and below (site.css) the five numbers sit above the picture and only the open step shows under it.
const TOUR_MS = 5200
const TOUR: Array<{ src: string; alt: string; title: string; label: Stage; body: string }> = [
  { src: 'chats.124e3d89.webp', alt: 'The Talyvor chat list. Two agents wait for a yes, with people and a group below them.', title: 'Chats are home.', label: 'Sandbox', body: 'One list, and what needs your yes sits on top. Your agents are there today. People and groups are joining them.' },
  { src: 'agent-asks.a9099fec.webp', alt: 'A chat with Juno, a travel agent. A card asks to pay 412 euros, with Decline and Approve.', title: 'It asks. You say yes.', label: 'Sandbox', body: 'Inside its rules an agent pays on its own and leaves a receipt. Outside them, a card lands in the chat and waits for Face ID.' },
  { src: 'pay-a-person.1550273e.webp', alt: 'A chat with Dana. A card shows 120 dollars sent for half of dinner.', title: 'Pay people where you talk.', label: 'Building', body: 'Send, request or split from the money button. The payment sits in the chat as a card.' },
  { src: 'group-pot.e3d3fe03.webp', alt: 'A group chat called Lisbon trip, with a shared pot of 1,240 euros and an agent in the group.', title: 'Groups with a pot.', label: 'Building', body: 'People and agents in one group, with shared money and the split agreed up front.' },
  { src: 'call.cd7e9ef4.webp', alt: 'A video call with Dana, marked end-to-end encrypted.', title: 'Calls too.', label: 'Building', body: 'Voice and video with the people in your chats, end-to-end encrypted.' },
]

function ChatTour() {
  const [on, setOn] = useState(0)
  const grid = useRef<HTMLDivElement>(null)
  const bars = useRef<Array<HTMLElement | null>>([])
  const opened = useRef(new Set([0]))
  const pick = useRef<(i: number) => void>(() => {})
  useEffect(() => {
    const el = grid.current
    if (!el) return
    let i = 0, t0 = 0, seen = false, hold = false, raf = 0
    const show = (k: number) => {
      i = k
      t0 = performance.now()
      opened.current.add(k)
      bars.current.forEach((b, n) => {
        if (b) b.style.width = n < k ? '100%' : '0%'
      })
      setOn(k)
    }
    const tick = (now: number) => {
      raf = 0
      if (!seen || hold || document.hidden || isCalm()) return
      const k = Math.min(1, (now - t0) / TOUR_MS)
      const bar = bars.current[i]
      if (bar) bar.style.width = k * 100 + '%'
      if (k >= 1) show((i + 1) % TOUR.length)
      raf = requestAnimationFrame(tick)
    }
    const run = () => {
      if (raf || !seen || hold || isCalm() || document.hidden) return
      t0 = performance.now() - ((parseFloat(bars.current[i]?.style.width ?? '') || 0) / 100) * TOUR_MS
      raf = requestAnimationFrame(tick)
    }
    pick.current = (k) => {
      show(k)
      run()
    }
    const holdOn = () => {
      hold = true
    }
    const holdOff = () => {
      hold = false
      run()
    }
    el.addEventListener('pointerenter', holdOn)
    el.addEventListener('focusin', holdOn)
    el.addEventListener('pointerleave', holdOff)
    el.addEventListener('focusout', holdOff)
    let io: IntersectionObserver | undefined
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(
        (es) =>
          es.forEach((e) => {
            seen = e.isIntersecting
            run()
          }),
        { threshold: 0.35 },
      )
      io.observe(el)
    }
    document.addEventListener('visibilitychange', run)
    return () => {
      cancelAnimationFrame(raf)
      io?.disconnect()
      document.removeEventListener('visibilitychange', run)
      el.removeEventListener('pointerenter', holdOn)
      el.removeEventListener('focusin', holdOn)
      el.removeEventListener('pointerleave', holdOff)
      el.removeEventListener('focusout', holdOff)
    }
  }, [])
  return (
    <section className="band one" id="chat" aria-labelledby="o-h">
      <div className="wrap">
        <p className="eyebrow">One app</p>
        <h2 className="h2" id="o-h">
          Your agents live in <span className="pill">your chats.</span>
        </h2>
        <p className="lede">
          Open Talyvor and you land on your chats. Agents sit there like any contact, each with its own account and card.
          When one needs your yes, it asks right in its chat.
        </p>
        <div className="grid" ref={grid}>
          <div className="stagewrap">
            <div className="tabs" id="tourtabs" role="group" aria-label="Pick a step">
              {TOUR.map((s, k) => (
                <button key={s.src} type="button" aria-label={`Step ${k + 1}`} aria-pressed={k === on} onClick={() => pick.current(k)}>
                  {k + 1}
                </button>
              ))}
            </div>
            {/* index.html: a press on the picture moves on. The steps and the numbers are its keyboard way in. */}
            <div className="device" id="tourdev" onClick={() => pick.current((on + 1) % TOUR.length)}>
              {TOUR.map((s, k) => (
                <img
                  key={s.src}
                  className={k === on ? 'on' : undefined}
                  src={`${MEDIA}/${s.src}`}
                  width={660}
                  height={1384}
                  alt={s.alt}
                  loading={opened.current.has(k) ? undefined : 'lazy'}
                  decoding="async"
                />
              ))}
            </div>
          </div>
          <div>
            <ol id="tour">
              {TOUR.map((s, k) => (
                <li key={s.src} className={k === on ? 'on' : undefined}>
                  <button type="button" aria-pressed={k === on} onClick={() => pick.current(k)}>
                    <span className="n">{k + 1}</span>
                    <span>
                      <span className="tt">
                        <b>{s.title}</b>
                        <Status is={s.label} />
                      </span>
                      <p>{s.body}</p>
                    </span>
                    <span className="bar">
                      <i
                        ref={(b) => {
                          bars.current[k] = b
                        }}
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <p className="note">Sandbox means you can try it now. Building means we’re making it now.</p>
          </div>
        </div>
      </div>
    </section>
  )
}

function Idea() {
  return (
    <section className="cine" aria-labelledby="g-h">
      <video
        data-loop
        data-src={`${MEDIA}/give-it-loop-1080.ae1d7901.mp4`}
        data-small={`${MEDIA}/give-it-loop-720.0f1cf383.mp4`}
        poster={`${MEDIA}/give-it-loop-poster.64b81cdb.jpg`}
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
      />
      <div className="wrap">
        <p className="eyebrow">The idea</p>
        <h2 className="h2" id="g-h">
          Stop lending your agent <span className="pill">your card.</span>
        </h2>
        <p className="lede">It gets its own account and its own card. Your rules sit on top, and anything outside them waits for your yes.</p>
      </div>
    </section>
  )
}

// ── The jargon wall ──────────────────────────────────────────────────────────────────────────────

const JARGON = ['x402', 'KYA', 'MPP', 'JWT scopes', 'smart accounts', 'account abstraction', 'webhooks', 'API keys', 'mandates', 'OAuth', 'on-chain settlement', 'gas fees',
  'custody model', 'npm install', 'PCI scope', 'network tokens', 'idempotency keys', 'session keys', 'paymaster', 'rate limits', 'signed intents', 'ERC-4337', 'KYB flows',
  'callback URLs', 'spend policies JSON', 'MCP server config', 'merchant category codes', 'sandbox keys', 'retry logic', 'HMAC signatures', 'SDK v3 migration', 'chain IDs']

/** The words are laid out by measuring each one, so the cloud is drawn straight into the DOM (it is aria-hidden). */
function scatter(stage: HTMLDivElement, cloud: HTMLDivElement, center: HTMLDivElement) {
  cloud.innerHTML = ''
  const W = stage.clientWidth, H = stage.clientHeight, sr = stage.getBoundingClientRect(), cr = center.getBoundingClientRect()
  const ex = { l: cr.left - sr.left - 24, r: cr.right - sr.left + 24, t: cr.top - sr.top - 22, b: cr.bottom - sr.top + 22 }
  const cols = W < 520 ? 2 : W < 860 ? 4 : 6, rows = Math.max(5, Math.round(H / 54))
  const cells: Array<[number, number]> = []
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = ((c + 0.5) / cols) * W, y = ((r + 0.5) / rows) * H
      if (!(x > ex.l && x < ex.r && y > ex.t && y < ex.b)) cells.push([x, y])
    }
  cells.slice(0, JARGON.length).forEach(([x, y], i) => {
    const el = document.createElement('span')
    el.className = 'word' + (i % 7 === 0 ? ' big' : '')
    el.textContent = JARGON[i]
    el.style.transform = `translate(-50%,-50%) rotate(${((i * 13) % 13) - 6}deg)`
    cloud.appendChild(el)
    const w = el.offsetWidth, jx = (((i * 37) % 11) - 5) * 3, jy = (((i * 53) % 9) - 4) * 2
    let cx = Math.min(W - w / 2 - 10, Math.max(w / 2 + 10, x + jx))
    if (cx + w / 2 > ex.l && cx - w / 2 < ex.r && y + 16 > ex.t && y - 16 < ex.b)
      cx = x < (ex.l + ex.r) / 2 ? Math.max(w / 2 + 10, ex.l - w / 2) : Math.min(W - w / 2 - 10, ex.r + w / 2)
    el.style.left = cx + 'px'
    el.style.top = y + jy + 'px'
  })
}

function Jargon() {
  const [done, setDone] = useState(false)
  const stage = useRef<HTMLDivElement>(null), cloud = useRef<HTMLDivElement>(null), center = useRef<HTMLDivElement>(null)
  const draw = useCallback(() => {
    if (stage.current && cloud.current && center.current) scatter(stage.current, cloud.current, center.current)
  }, [])
  useLayoutEffect(() => {
    if (done) return
    draw()
    let t: ReturnType<typeof setTimeout> | undefined
    const onResize = () => {
      clearTimeout(t)
      t = setTimeout(draw, 200)
    }
    addEventListener('resize', onResize)
    return () => {
      clearTimeout(t)
      removeEventListener('resize', onResize)
    }
  }, [done, draw])
  useEffect(() => {
    if (!done && cloud.current) cloud.current.querySelectorAll<HTMLElement>('.word').forEach((w) => w.classList.remove('gone'))
  }, [done])
  const timer = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => () => clearTimeout(timer.current), [])
  const simplify = () => {
    cloud.current?.querySelectorAll<HTMLElement>('.word').forEach((el, i) => {
      const a = (i / JARGON.length) * Math.PI * 2, d = 900 + (i % 5) * 120
      el.style.transform = `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) rotate(${(i % 2 ? 1 : -1) * 160}deg)`
      el.classList.add('gone')
    })
    timer.current = setTimeout(() => setDone(true), reduceMotion() ? 0 : 520)
  }
  return (
    <section className={`band jargon${done ? ' done' : ''}`} id="simple" aria-labelledby="j-h">
      <div className="wrap">
        <p className="eyebrow">Everyone else</p>
        <h2 className="h2" id="j-h">
          Agent money shouldn’t need a <span className="pill">manual.</span>
        </h2>
        <p className="lede">
          This market is brand new. Most people have never handed an AI agent money, and the first thing they meet is a
          wall of jargon. So they close the tab. We think you should be paying with your agent in minutes, with nothing to
          learn first.
        </p>
        <div className="stage" id="stage" ref={stage}>
          <div className="cloud" id="cloud" aria-hidden="true" ref={cloud} />
          <div className="center" ref={center}>
            <p className="q">This is what they hand you.</p>
            <button className="btn hot" id="simplify" type="button" onClick={simplify}>
              Make it simple
            </button>
          </div>
          <div className="simple" aria-live="polite">
            <div className="steps3">
              <div className="s3">
                <span className="n">1</span>
                <b>Sign up.</b>
                <p>Your phone number, a code and a passcode.</p>
              </div>
              <div className="s3">
                <span className="n">2</span>
                <b>Open an account.</b>
                <p>Personal or business. Fiat, crypto or both.</p>
              </div>
              <div className="s3">
                <span className="n">3</span>
                <b>Give your agent a card.</b>
                <p>Name it, set its limits. It gets to work.</p>
              </div>
            </div>
            <div className="after">
              <p className="big">That’s the whole manual.</p>
              <button className="again" id="again" type="button" onClick={() => setDone(false)}>
                Show me their version again
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

// ── The one-minute how-to ────────────────────────────────────────────────────────────────────────

const STEPS: Array<{ t: number; title: string; body: string }> = [
  { t: 0, title: 'Sign up with your phone.', body: 'Number, the code we text you, a passcode.' },
  { t: 12.5, title: 'Open your account.', body: 'Personal or business. Fiat, crypto or both. Turn on Face ID.' },
  { t: 25.8, title: 'Give your agent a card.', body: 'Pick a helper, name it, set what it can spend. It joins your chats.' },
  { t: 37.9, title: 'Say yes in the chat.', body: 'It asks before anything outside the rules. One look approves it.' },
  { t: 45.7, title: 'Stay in charge.', body: 'Pause an agent from its chat. It pays nothing until you resume it.' },
]

function HowTo({ playRef }: { playRef: React.MutableRefObject<(t: number | null) => void> }) {
  const vid = useRef<HTMLVideoElement>(null), film = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState({ t: 0, d: 53 })
  const playFrom = useCallback((t: number | null) => {
    const v = vid.current
    if (!v) return
    const go = () => {
      try {
        if (t != null) v.currentTime = t
      } catch {
        /* not seekable yet */
      }
      v.play()?.catch(() => {})
    }
    if (v.readyState >= 1) go()
    else {
      v.preload = 'auto'
      v.addEventListener('loadedmetadata', go, { once: true })
      v.load()
    }
  }, [])
  playRef.current = playFrom
  useEffect(() => {
    const el = film.current, v = vid.current
    if (!el || !v || typeof IntersectionObserver !== 'function') return
    let once = false
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (e.isIntersecting && !once && !reduceMotion()) {
            once = true
            playFrom(null)
          } else if (!e.isIntersecting && !v.paused) v.pause()
        }),
      { threshold: 0.55 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [playFrom])
  return (
    <section className="band how" id="how" aria-labelledby="h-h">
      <div className="wrap">
        <p className="eyebrow">How it works</p>
        <h2 className="h2" id="h-h">
          One minute. <span className="pill">The whole app.</span>
        </h2>
        <p className="lede">
          The Talyvor phone app, start to finish. Sign up, open an account, give an agent its own card, say yes in the chat
          and pause it. Press a step to jump to it.
        </p>
        <div className="grid">
          <div className={`film${playing ? ' playing' : ''}`} id="film" ref={film}>
            <video
              id="howvid"
              ref={vid}
              src={`${MEDIA}/how-it-works.581ff004.mp4`}
              poster={`${MEDIA}/how-it-works-poster.767052f2.jpg`}
              muted
              playsInline
              preload="metadata"
              aria-label="One-minute walkthrough of the Talyvor phone app"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onClick={(e) => (e.currentTarget.paused ? e.currentTarget.play()?.catch(() => {}) : e.currentTarget.pause())}
              onTimeUpdate={(e) => setTime({ t: e.currentTarget.currentTime, d: e.currentTarget.duration || 53 })}
            />
            <button className="play" id="playbtn" type="button" aria-label="Play the how-to video" onClick={() => playFrom(null)}>
              <span>
                <PlayIcon />
              </span>
            </button>
          </div>
          <div>
            <ol id="steps">
              {STEPS.map((s, i) => {
                const a = s.t, b = i + 1 < STEPS.length ? STEPS[i + 1].t : time.d
                const on = time.t >= a && time.t < b
                const width = on ? Math.min(100, ((time.t - a) / (b - a)) * 100) : time.t >= b ? 100 : 0
                return (
                  <li key={s.t} data-t={s.t} className={on ? 'on' : undefined}>
                    <button type="button" onClick={() => playFrom(s.t)}>
                      <span className="n">{i + 1}</span>
                      <span>
                        <b>{s.title}</b>
                        <p>{s.body}</p>
                      </span>
                      <span className="bar">
                        <i style={{ width: `${width}%` }} />
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
            <p className="note">Everything here runs in Sandbox, so you can try it all before any real money moves.</p>
          </div>
        </div>
      </div>
    </section>
  )
}

// ── Try Penny, in a chat ─────────────────────────────────────────────────────────────────────────

// B70.1: index.html's "try Penny, in a chat". What she says is a glass bubble, what carries money is a solid card, and the
// only tangerine is the request card's "Needs your yes". Approve and Resume run Face ID over the chat. The chat keeps its
// last 16 pieces and scrolls inside itself.

// Built, not written: deadClasses.test.ts reads a quoted "0 0 64 64" as a list of classes.
const FACE_ID_BOX = [0, 0, 64, 64].join(' ')
const fmt = (n: number) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const START = 400
const HELLO = 'Hi, I’m Penny. Send me a bill and I’ll pay it inside your rules. Anything outside them, I ask you here first.'
const THREAD_MAX = 16

const FaceIdMark = () => (
  <svg viewBox={FACE_ID_BOX} aria-hidden="true">
    <path d="M8 20V12a4 4 0 0 1 4-4h8M44 8h8a4 4 0 0 1 4 4v8M56 44v8a4 4 0 0 1-4 4h-8M20 56h-8a4 4 0 0 1-4-4v-8" />
    <path d="M24 26v4M40 26v4M32 26v10h-3M25 44c4 3 10 3 14 0" />
  </svg>
)

type Line = { id: number; name: string; amt: string; st: string; cls: string }
type Card = { label: string; tag: string; cls: string; amt: string; name: string; foot?: string }
type Piece = { id: number } & (
  | { kind: 'say'; who: 'ai' | 'me' | 'sys'; text: string }
  | ({ kind: 'card' } & Card)
  | { kind: 'ask'; name: string; a: number; why: string[] }
)
type NewPiece = Piece extends infer P ? (P extends Piece ? Omit<P, 'id'> : never) : never

const REQUESTS = [
  { p: 'Acme Hosting', a: 34, k: 'known', ic: 'AH', note: 'A payee you chose' },
  { p: 'Northwind Data', a: 180, k: 'known', ic: 'ND', note: 'Invoice 1042' },
  { p: 'Brightline Leads', a: 95, k: 'new', ic: 'BL', note: 'New payee' },
] as const

function TCard({ c }: { c: Card }) {
  return (
    <div className="tcard">
      <div className="in">
        <div className="lab">
          <span>{c.label}</span>
          <span className={`tag ${c.cls}`}>{c.tag}</span>
        </div>
        <div className="amt">{c.amt}</div>
        <div className="to">
          to <b>{c.name}</b>
        </div>
        {c.foot ? <div className="foot">{c.foot}</div> : null}
      </div>
    </div>
  )
}

function Penny() {
  const [ask, setAsk] = useState(50)
  const [day, setDay] = useState(300)
  const [payees, setPayees] = useState(true)
  const [nights, setNights] = useState(false)
  const [paused, setPausedView] = useState(false)
  const [shown, setShown] = useState(START)
  // None until the first payment, and again after Start over, as index.html's statement does.
  const [lines, setLines] = useState<Line[] | null>(null)
  const [thread, setThread] = useState<Piece[]>([{ id: 0, kind: 'say', who: 'ai', text: HELLO }])
  const [fid, setFid] = useState<{ word: string; ok: boolean } | null>(null)
  // What the timers read when they land: the money, the pause, a Face ID in progress, and the rules as they are now.
  const S = useRef({ bal: START, spent: 0, paused: false, busy: false })
  const rules = useRef({ ask, day, payees, nights })
  rules.current = { ask, day, payees, nights }
  const thr = useRef<HTMLDivElement>(null)
  const nextId = useRef(1), shownRef = useRef(START), frame = useRef(0), timers = useRef<Array<ReturnType<typeof setTimeout>>>([])

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      timers.current.forEach(clearTimeout)
    },
    [],
  )
  // The chat scrolls inside itself, never the page.
  useEffect(() => {
    const el = thr.current
    el?.scrollTo?.({ top: el.scrollHeight, behavior: reduceMotion() ? 'auto' : 'smooth' })
  }, [thread])

  const later = (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, reduceMotion() ? 0 : ms))
  }
  const roll = (to: number) => {
    const from = shownRef.current, t0 = performance.now(), dur = reduceMotion() ? 1 : 700
    shownRef.current = to
    cancelAnimationFrame(frame.current)
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3)
      setShown(from + (to - from) * e)
      if (k < 1) frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }
  const put = (p: NewPiece) => {
    const id = nextId.current++
    setThread((t) => [...t, { ...p, id } as Piece].slice(-THREAD_MAX))
  }
  const say = (text: string) => put({ kind: 'say', who: 'ai', text })
  const me = (text: string) => put({ kind: 'say', who: 'me', text })
  const sys = (text: string) => put({ kind: 'say', who: 'sys', text })
  const card = (label: string, tag: string, cls: string, amt: string, name: string, foot?: string) =>
    put({ kind: 'card', label, tag, cls, amt, name, foot })
  const line = (name: string, amt: string, st: string, cls: string) =>
    setLines((ls) => [{ id: nextId.current++, name, amt, st, cls }, ...(ls ?? [])].slice(0, 6))
  const pay = (name: string, a: number, how: 'own' | 'you') => {
    S.current.bal -= a
    S.current.spent += a
    roll(S.current.bal)
    line(name, '−' + fmt(a), how === 'own' ? 'Paid on its own' : 'You approved', how === 'own' ? 'st-ok' : 'st-you')
  }
  const faceid = (word: string, done: () => void) => {
    if (S.current.busy) return
    S.current.busy = true
    setFid({ word, ok: false })
    later(() => {
      setFid({ word: 'Done', ok: true })
      later(() => {
        setFid(null)
        S.current.busy = false
        done()
      }, 480)
    }, 850)
  }
  /** The request card turns into what you decided, where it sat. Gone from the last 16, it stays gone. */
  const settle = (id: number, label: string, tag: string, cls: string) =>
    setThread((t) => t.map((p) => (p.id === id && p.kind === 'ask' ? { id, kind: 'card', label, tag, cls, amt: fmt(p.a), name: p.name } : p)))
  const decline = (id: number, name: string, a: number) => {
    if (S.current.busy) return
    settle(id, 'Declined by you', 'Declined', 'st-no')
    line(name, fmt(a), 'You declined', 'st-no')
    later(() => say('Understood. I won’t pay ' + name + '.'), 380)
  }
  const approve = (id: number, name: string, a: number) => {
    if (S.current.busy) return
    if (S.current.paused) return sys('Penny is paused. Resume her first.')
    if (a > S.current.bal) return sys('Penny holds ' + fmt(S.current.bal) + '. That isn’t enough for this one.')
    faceid('Approving', () => {
      settle(id, 'Approved by you', 'Approved', 'st-ok')
      pay(name, a, 'you')
      later(() => {
        say('Thank you. ' + name + ' is paid.')
        card('Receipt', 'Paid', 'st-ok', fmt(a), name, 'Approved by you')
      }, 380)
    })
  }
  const bill = (name: string, a: number, isNew: boolean) => {
    const s = S.current, r = rules.current
    if (s.paused) {
      sys('Penny is paused. She pays nothing until you resume her.')
      return line(name, fmt(a), 'Stopped, Penny is paused', 'st-no')
    }
    if (a > s.bal) {
      say('I hold ' + fmt(s.bal) + '. That isn’t enough for ' + name + '.')
      return line(name, fmt(a), 'Not enough in Penny’s account', 'st-no')
    }
    const why: string[] = []
    if (a > r.ask) why.push(`Above your ${'$' + r.ask} line`)
    if (s.spent + a > r.day) why.push(`Over the ${'$' + r.day} daily limit`)
    if (isNew && r.payees) why.push('A payee you haven’t chosen')
    if (r.nights) why.push('Nights off is on')
    if (!why.length) {
      pay(name, a, 'own')
      say(fmt(a) + ' to ' + name + ' is inside your rules, so it’s paid.')
      return card('Receipt', 'Paid', 'st-ok', fmt(a), name, 'Inside Penny’s rules')
    }
    say(name + ' is ' + fmt(a) + '. That’s outside your rules, so it needs your yes.')
    put({ kind: 'ask', name, a, why })
  }
  const send = (name: string, a: number, isNew: boolean) => {
    me('Pay ' + name + ' ' + fmt(a))
    later(() => bill(name, a, isNew), 520)
  }
  const setPaused = (on: boolean) => {
    S.current.paused = on
    setPausedView(on)
  }
  const panic = () => {
    if (S.current.busy) return
    if (!S.current.paused) {
      setPaused(true)
      sys('Every agent is paused. Nothing gets paid.')
      return line('Every agent', '', 'You paused every agent', 'st-no')
    }
    faceid('Resuming', () => {
      setPaused(false)
      sys('Every agent is running again.')
      line('Every agent', '', 'Resumed with Face ID', 'st-ok')
    })
  }
  const reset = () => {
    if (S.current.busy) return
    S.current.bal = START
    S.current.spent = 0
    roll(START)
    setPaused(false)
    setThread([{ id: nextId.current++, kind: 'say', who: 'ai', text: HELLO }])
    setLines(null)
  }

  return (
    <section className={`band try${paused ? ' paused' : ''}`} id="try" aria-labelledby="t-h">
      <div className="wrap">
        <p className="eyebrow">Try it</p>
        <h2 className="h2" id="t-h">
          Press it. You’ll get it in <span className="pill">ten seconds.</span>
        </h2>
        <p className="lede">
          Meet Penny, a bookkeeping agent. Move her rules, send her a bill, then hit the big button. She answers in the
          chat, the way the app does.
        </p>
        <div className="board">
          <div className="panel">
            <h3>
              Penny’s rules <span className="sandbox">Sandbox</span>
            </h3>
            <div className="rule">
              <label htmlFor="ask">
                Ask me above <output id="askv">${ask}</output>
              </label>
              <input id="ask" type="range" min={0} max={250} step={10} value={ask} onChange={(e) => setAsk(+e.target.value)} />
            </div>
            <div className="rule">
              <label htmlFor="day">
                Daily limit <output id="dayv">${day}</output>
              </label>
              <input id="day" type="range" min={50} max={1000} step={50} value={day} onChange={(e) => setDay(+e.target.value)} />
            </div>
            <button className="tog" id="payees" type="button" role="switch" aria-checked={payees} onClick={() => setPayees((v) => !v)}>
              <span>Only pay payees I chose</span>
              <span className="sw" aria-hidden="true" />
            </button>
            <button className="tog" id="hours" type="button" role="switch" aria-checked={nights} onClick={() => setNights((v) => !v)}>
              <span>Nights off, 8pm to 8am</span>
              <span className="sw" aria-hidden="true" />
            </button>
            <div className="card" aria-label="Penny’s virtual card">
              <span className="nm">Penny</span>
              <span className="row">
                <span>Virtual card</span>
                <span>•• 2048</span>
              </span>
              <span className="ice">Frozen</span>
            </div>
          </div>
          <div className="panel chatp">
            <div className="ch-head">
              <span className="av" style={{ background: 'var(--mint)' }}>
                P
              </span>
              <span className="who">
                <b>Penny</b>
                <span className="ailab">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="5" y="9" width="14" height="10" rx="3" />
                    <path d="M12 9V5M9 14h.01M15 14h.01" />
                  </svg>
                  AI agent
                </span>
                <small>
                  <span id="pstate">{paused ? 'Paused' : 'Bookkeeping'}</span> · <span id="bal">{fmt(shown)}</span>
                </small>
              </span>
              <span className="sandbox">Sandbox</span>
            </div>
            <div className="thr" id="thr" role="log" aria-live="polite" aria-label="Chat with Penny" tabIndex={0} ref={thr}>
              {thread.map((p) =>
                p.kind === 'say' ? (
                  <p key={p.id} className={p.who === 'sys' ? 'sys' : `bub ${p.who}`}>
                    {p.text}
                  </p>
                ) : p.kind === 'card' ? (
                  <TCard key={p.id} c={p} />
                ) : (
                  <div key={p.id} className="tcard">
                    <div className="yes">
                      <i />
                      <span>Needs your yes</span>
                    </div>
                    <div className="in">
                      <div className="t">Penny wants to pay</div>
                      <div className="amt">{fmt(p.a)}</div>
                      <div className="to">
                        to <b>{p.name}</b>
                      </div>
                      <div className="why">
                        <span>Why it’s asking</span>
                        <span>{p.why.join('. ')}</span>
                      </div>
                      <div className="btns">
                        <button className="no" type="button" onClick={() => decline(p.id, p.name, p.a)}>
                          Decline
                        </button>
                        <button className="go" type="button" onClick={() => approve(p.id, p.name, p.a)}>
                          <FaceIdMark />
                          Approve
                        </button>
                      </div>
                    </div>
                  </div>
                ),
              )}
            </div>
            <div className="bills" id="reqs">
              <p>Send Penny a bill</p>
              {REQUESTS.map((r) => (
                <button key={r.p} type="button" data-p={r.p} data-a={r.a} data-k={r.k} onClick={() => send(r.p, r.a, r.k === 'new')}>
                  <span className="ic">{r.ic}</span>
                  <span>
                    <b>{r.p}</b>
                    <small>{r.note}</small>
                  </span>
                  <span className="amt">{fmt(r.a)}</span>
                </button>
              ))}
            </div>
            <div className={`fid${fid ? ' on' : ''}${fid?.ok ? ' ok' : ''}`} id="fid" aria-live="assertive">
              <div className="tile">
                <FaceIdMark />
                <span id="fidt">{fid?.word ?? 'Face ID'}</span>
              </div>
            </div>
          </div>
          <div className="panel p3">
            <button className="panic" id="panic" type="button" onClick={panic}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="5" width="4" height="14" rx="1.5" />
                <rect x="14" y="5" width="4" height="14" rx="1.5" />
              </svg>
              <span id="panict">{paused ? 'Resume every agent' : 'Pause every agent'}</span>
            </button>
            <h3>
              Statement{' '}
              <button className="reset" id="reset" type="button" onClick={reset}>
                Start over
              </button>
            </h3>
            <div className="stmt" id="stmt" aria-live="polite">
              {lines === null ? (
                <div className="empty">Nothing yet. Send Penny a bill.</div>
              ) : (
                lines.map((l) => (
                  <div key={l.id} className="line">
                    <span>
                      <b>{l.name}</b>
                      <small className={l.cls}>{l.st}</small>
                    </span>
                    <span className="amt">{l.amt}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

// ── Services and Plans ───────────────────────────────────────────────────────────────────────────

const PLAN_SHOTS: Array<{ src: string; alt: string; title: string; body: string }> = [
  { src: 'plan.07636dda.webp', alt: 'A plan for Paris for two in a chat with Juno. One total of 568 euros 40, with Decline and Approve.', title: 'One plan, one total.', body: 'Your agent books all of it or none of it.' },
  { src: 'group-plan.dce9b6d3.webp', alt: 'A group chat called Paris weekend. Six people have paid their share into the plan’s pot and the owner is asked to approve.', title: 'Plan it as a group.', body: 'Everyone pays their share into the plan’s pot. Nothing is booked until the pot is full and the owner says yes.' },
  { src: 'tickets.ce5abf2b.webp', alt: 'The Tickets screen. A boarding pass with a code, then the stay, the concert and the table by day.', title: 'Tickets in one place.', body: 'Flights, stays, seats and tables, kept on your phone.' },
  { src: 'price-drop.f0ad1892.webp', alt: 'Juno tells the owner the price of the stay dropped and asks to rebook it and save 24 euros.', title: 'It keeps watching.', body: 'If the price drops, your agent shows what you’d save and waits for your yes to rebook.' },
]

function Services() {
  return (
    <section className="band plans" id="services" aria-labelledby="pl-h">
      <div className="wrap">
        <p className="eyebrow">
          Services and Plans <Status is="Building" />
        </p>
        <h2 className="h2" id="pl-h">
          Ask for a weekend. Get <span className="pill">a plan.</span>
        </h2>
        <p className="lede">
          Connect the services you already use to your agent. It finds the stay, the flights and the table, then puts one
          plan in the chat with one total. You say yes once and the tickets land in Talyvor.
        </p>
        <div className="scroller" tabIndex={0} role="group" aria-label="Four screens from Services and Plans">
          <div className="rail">
            {PLAN_SHOTS.map((f) => (
              <figure key={f.src}>
                <div className="device">
                  <img src={`${MEDIA}/${f.src}`} width={660} height={1384} alt={f.alt} loading="lazy" decoding="async" />
                </div>
                <figcaption>
                  <b>{f.title}</b>
                  <p>{f.body}</p>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
        <p className="note">Passport and card details never pass through the chat. Your agent only sees that they’re on file.</p>
      </div>
    </section>
  )
}

// ── Sliding switches (For everyone, Pricing) ─────────────────────────────────────────────────────

/** The orange indicator under the pressed button: placed after layout, again on resize and once the fonts are in. */
function useIndicator(group: React.RefObject<HTMLDivElement>, key: string) {
  const [style, setStyle] = useState<React.CSSProperties>({})
  useLayoutEffect(() => {
    const place = () => {
      const on = group.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
      if (on) setStyle({ width: on.offsetWidth + 'px', transform: `translateX(${on.offsetLeft - 6}px)` })
    }
    place()
    addEventListener('resize', place)
    void document.fonts?.ready.then(place)
    return () => removeEventListener('resize', place)
  }, [group, key])
  return style
}

type Agent = [name: string, job: string, limit: string, pct: number, colour: string]
const WHO: Record<'p' | 'b', { h: string; t: string; a: Agent[] }> = {
  p: {
    h: 'Agents that work for you.',
    t: 'Your shopping agent, your travel agent, your research agent. Each gets its own account and card, sits in your chats, and spends only inside the rules you set.',
    a: [['Juno', 'Travel', '€186 of €800 this month', 23, 'var(--sky)'], ['Scout', 'Research', '$214 of $1,000 this month', 21, 'var(--cobalt)'], ['Remy', 'Shopping', '$62 of $300 this month', 21, 'var(--orchid)'], ['Nova', 'Subscriptions', '$38 of $120 this month', 32, 'var(--rose)']],
  },
  b: {
    h: 'Agents that work for your company.',
    t: 'Sales, ads, bookkeeping, support. One account per agent, one statement per agent, one chat to approve in. Your team sees exactly who spent what.',
    a: [['Sunny', 'Sales', '$1,240 of $5,000 this month', 25, 'var(--lemon)'], ['Pixel', 'Ads', '£86 of £400 this month', 22, 'var(--lime)'], ['Penny', 'Bookkeeping', '$2,980 of $6,000 this month', 50, 'var(--mint)'], ['Max', 'Support', '$410 of $1,500 this month', 27, 'var(--tang)']],
  },
}

function Everyone() {
  const [k, setK] = useState<'p' | 'b'>('p')
  const group = useRef<HTMLDivElement>(null)
  const ind = useIndicator(group, k)
  const w = WHO[k]
  return (
    <section className="band who" id="everyone" aria-labelledby="w-h">
      <div className="wrap">
        <p className="eyebrow">For everyone</p>
        <h2 className="h2" id="w-h">
          Your shopping agent. Your company’s <span className="pill">agent army.</span>
        </h2>
        <div className="switch" role="group" aria-label="Account type" ref={group}>
          <span className="ind" id="wind" style={ind} />
          <button type="button" aria-pressed={k === 'p'} data-w="p" onClick={() => setK('p')}>
            Personal
          </button>
          <button type="button" aria-pressed={k === 'b'} data-w="b" onClick={() => setK('b')}>
            Business
          </button>
        </div>
        <div className="pane" id="wpane" key={k}>
          <div>
            <h3>{w.h}</h3>
            <p>{w.t}</p>
            <div className="kinds">
              <span className="chip">Fiat only</span>
              <span className="chip">Stablecoin and crypto only</span>
              <span className="chip">Hybrid, both side by side</span>
            </div>
          </div>
          <div className="agents">
            {w.a.map(([n, j, lim, pct, col]) => (
              <div key={n} className="ag">
                <div className="top">
                  <span className="av" style={{ background: col }}>
                    {n[0]}
                  </span>
                  <span>
                    <b>{n}</b>
                    <small>{j} · Running</small>
                  </span>
                </div>
                <div className="meter">
                  <i style={{ width: `${pct}%`, background: col }} />
                </div>
                <div className="lim">{lim}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function InsideClaude() {
  return (
    <section className="band cl" aria-labelledby="c-h">
      <div className="wrap grid">
        <div>
          <p className="eyebrow">Inside Claude</p>
          <h2 className="h2" id="c-h">
            Claude does the legwork. <span className="pill">You keep the final say.</span>
          </h2>
          <p className="lede">
            Add Talyvor to Claude through our connector and ask in plain words. Claude can show your agents and budgets and
            prepare a payment. It pays at once only what you’ve already signed for. Everything else waits for your passkey.
          </p>
        </div>
        <div className="chat" aria-label="Example conversation">
          <p className="b me">Pay Northwind Data $180 for invoice 1042</p>
          <p className="b ai">I’ve prepared it. It’s waiting in Talyvor for your approval.</p>
          <div className="wait">
            <small>Waiting for you</small>
            <span style={{ fontWeight: 700 }}>Northwind Data</span>
            <span className="m">$180.00</span>
            <span className="go">Approve with your passkey</span>
          </div>
        </div>
      </div>
    </section>
  )
}

// ── Who can read what ────────────────────────────────────────────────────────────────────────────

const READS: Array<{ h: string; label: Stage; rows: Array<[string, string]> }> = [
  {
    h: 'Talyvor can’t read',
    label: 'Building',
    rows: [
      ['A chat between people', 'Only you and the people in it.'],
      ['A voice or video call', 'Only you and the people on it.'],
      ['Photos, files and voice notes', 'Only you and who you send them to.'],
    ],
  },
  {
    h: 'Talyvor can read',
    label: 'Sandbox',
    rows: [
      ['A chat with an agent in it', 'The people in it, Talyvor’s agent service, and the company that runs the agent’s AI.'],
      ['A payment', 'You, who you pay, and Talyvor.'],
      ['A report you send', 'Only the messages you choose to send.'],
    ],
  },
]

function Privacy() {
  return (
    <section className="band priv" id="privacy" aria-labelledby="pr-h">
      <div className="wrap">
        <p className="eyebrow">Who can read what</p>
        <h2 className="h2" id="pr-h">
          Your chats are yours. <span className="pill">Money is never hidden.</span>
        </h2>
        <p className="lede">
          Every agent carries an AI agent label that nobody can turn off, and its chat tells you who reads it before you
          type a word.
        </p>
        <div className="cols">
          {READS.map((c) => (
            <div key={c.h} className="col">
              <h3>
                {c.h} <Status is={c.label} />
              </h3>
              <ul>
                {c.rows.map(([b, who]) => (
                  <li key={b}>
                    <b>{b}</b>
                    <span>{who}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

const VS: Array<[string, string, string]> = [
  ['Who it’s for', 'Developers', 'Anyone with a phone'],
  ['Getting started', 'Read the docs, install an SDK, wire up keys', 'Sign up with your phone number'],
  ['Talking to your agent', 'A dashboard and a log file', 'A chat, like any contact'],
  ['Giving an agent money', 'Integrate wallets through an API', 'Tap New agent'],
  ['A big payment', 'Build approvals into your own app', 'Face ID, right in the chat'],
  ['Something goes wrong', 'Revoke keys one by one', 'Two taps pause every agent'],
  ['Who spent what', 'Dig through logs', 'A statement for every agent'],
]

function TheUsualWay() {
  return (
    <section className="band vs" aria-labelledby="v-h">
      <div className="wrap">
        <p className="eyebrow">Us against the usual way</p>
        <h2 className="h2" id="v-h">
          They built it for engineers. <span className="pill">We built it for you.</span>
        </h2>
        <div className="table" role="table" aria-label="The usual way compared with Talyvor">
          <div className="tr" role="row">
            <div role="columnheader" />
            <div role="columnheader">The usual way</div>
            <div role="columnheader">Talyvor</div>
          </div>
          {VS.map(([h, usual, us]) => (
            <div key={h} className="tr" role="row">
              <div role="rowheader">{h}</div>
              <div role="cell">{usual}</div>
              <div role="cell">{us}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

// ── Pricing ──────────────────────────────────────────────────────────────────────────────────────

// B64.3 — the plans are Lens's two ladders, read from GET /api/pricing exactly as /pricing reads them (pricingApi.ts),
// so the two pages cannot drift: every price, agent and people count, and the currencies, are the plan table's. Only
// the words are here.

/** The words index.html gives each plan under its counts. "Everything in" names the plan below it on the ladder. */
const PLAN_LINES: Record<string, string[]> = {
  personal_solo: ['Your own account', 'A card for every agent'],
  business_studio: ['A statement for every agent'],
}
/** Dollars first, as index.html draws the switch, then pounds and euros, then any other currency Lens prices in. */
const CURRENCY_FIRST = ['USD', 'GBP', 'EUR']
const PLAN_SANDBOX = 'spend_on_talyvor'

const people = (n: number) => (n < 0 ? 'Unlimited people' : `${n} ${n === 1 ? 'person' : 'people'}`)
const agents = (n: number) => (n < 0 ? 'Unlimited agents' : `${n} agents`)

function currencySymbol(c: string): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: c }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? c
}

function planLines(plan: LadderPlan, below: LadderPlan | undefined, business: boolean): string[] {
  if (plan.by_contract) return ['Built with you', 'By contract', CONTACT_EMAIL]
  return [
    agents(plan.agents),
    ...(business ? [people(plan.people)] : []),
    ...(below ? [`Everything in ${below.name}`] : (PLAN_LINES[plan.id] ?? [])),
  ]
}

function PriceText({ plan, c }: { plan: LadderPlan; c: string }) {
  const minor = plan.price_minor?.[c]
  if (plan.by_contract || typeof minor !== 'number') return <>Let’s talk</>
  if (minor === 0) return <>Free</>
  return (
    <>
      {formatMinor(minor, c)}
      <span> a month</span>
    </>
  )
}

function PricingBand() {
  const [k, setK] = useState<'people' | 'companies'>('people')
  const state = usePricing()
  const pricing = state.status === 'ok' ? state.pricing : undefined
  const ladders = pricing?.ladders
  const currencies = [...(ladders?.currencies ?? [])].sort(
    (a, b) => ((CURRENCY_FIRST.indexOf(a) + 1 || 99) - (CURRENCY_FIRST.indexOf(b) + 1 || 99)) || a.localeCompare(b),
  )
  const [chosen, setC] = useState<string>()
  const c = chosen && currencies.includes(chosen) ? chosen : currencies[0]
  const ladder = ladders?.[k === 'people' ? 'personal' : 'business'] ?? []
  const group = useRef<HTMLDivElement>(null)
  const ind = useIndicator(group, k)
  return (
    <section className="band price" id="pricing" aria-labelledby="p-h">
      <div className="wrap">
        <p className="eyebrow">
          Pricing <StatusLabel capability={PLAN_SANDBOX} labels={pricing?.labels} />
        </p>
        <h2 className="h2" id="p-h">
          Start free. <span className="pill">Seriously.</span>
        </h2>
        <p className="lede">
          Three plans for people, three for companies, and one we build with you.
          {pricing?.labels?.[PLAN_SANDBOX] === 'sandbox' ? ' While you’re in Sandbox, every plan costs nothing.' : null}
        </p>
        <div className="pbar">
          <div className="switch" role="group" aria-label="Plans for" ref={group}>
            <span className="ind" style={ind} />
            <button type="button" aria-pressed={k === 'people'} data-k="people" onClick={() => setK('people')}>
              For people
            </button>
            <button type="button" aria-pressed={k === 'companies'} data-k="companies" onClick={() => setK('companies')}>
              For companies
            </button>
          </div>
          <div className="cur" role="group" aria-label="Currency">
            {currencies.map((cur) => (
              <button key={cur} type="button" aria-pressed={c === cur} data-c={cur.toLowerCase()} onClick={() => setC(cur)}>
                {currencySymbol(cur)}
              </button>
            ))}
          </div>
        </div>
        {state.status === 'failed' || (pricing && !ladders) ? (
          <p className="note">The plans could not be read from this deployment just now, so no plan is printed here.</p>
        ) : null}
        <div className="cards" id="plans" key={`${k}-${c}`}>
          {c
            ? ladder.map((plan, i) => (
                <div key={plan.id} className={i === 0 ? 'pc hot' : 'pc'} data-plan={plan.name}>
                  <small>{plan.name}</small>
                  <span className="p">
                    <PriceText plan={plan} c={c} />
                  </span>
                  <ul>
                    {planLines(plan, plan.by_contract ? undefined : ladder[i - 1], k === 'companies').map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              ))
            : null}
        </div>
      </div>
    </section>
  )
}

function WhereWeAre() {
  return (
    <section className="band where" aria-labelledby="wh-h">
      <div className="wrap">
        <p className="eyebrow">Where we are</p>
        <h2 className="h2" id="wh-h">
          Built. Running. <span className="pill">Moving fast.</span>
        </h2>
        <div className="facts">
          <div className="f">
            <b>Built</b>
            <p>The phone app, the web app and the Claude connector. Accounts, cards, rules, approvals, statements and chats with your agents.</p>
          </div>
          <div className="f">
            <b>Sandbox today</b>
            <p>Try all of that now, before any real money moves.</p>
          </div>
          <div className="f">
            <b>Building</b>
            <p>Chats and payments between people, group pots, calls, and agents that book trips and tables.</p>
          </div>
          <div className="f">
            <b>Real money next</b>
            <p>It switches on with our launch partner, and early users go first.</p>
          </div>
        </div>
      </div>
    </section>
  )
}

function YourMove() {
  return (
    <section className="band final" aria-labelledby="f-h">
      <div className="wrap">
        <h2 className="huge" id="f-h">
          Your <span>move.</span>
        </h2>
        <p>Sign up, open an account, give your agent a card and say hello. We’re onboarding our first design partners now.</p>
        <div className="ctas">
          <a className="btn hot" href={SIGNUP}>
            Open your account
          </a>
          <a className="btn ghost" href="#try">
            Try Penny again
          </a>
        </div>
        <p className="mail">{CONTACT_EMAIL}</p>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer>
      <div className="wrap">
        <img {...smallLogoSrc('dark')} alt="Talyvor" width={240} height={76} data-brand="logo" />
        <nav aria-label="Footer">
          <a href="#chat">Chat</a>
          <a href="#how">How it works</a>
          <a href="#try">Try it</a>
          <a href="#services">Plans</a>
          <a href="/pricing">Pricing</a>
          <a href="/your-money">Your money</a>
          <a href="/documentation">Documentation</a>
          <a href={SIGNUP}>Open an account</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href={`mailto:${COMPANY_CONTACT}`}>{COMPANY_CONTACT}</a>
        </nav>
        <span data-company-line>{COMPANY_LINE}</span>
        <a href="https://aiagentsdirectory.com/agent/talyvor" target="_blank" rel="noopener" title="Discover Talyvor on AI Agents Directory">
          <img src={`${MEDIA}/aad-badge.d703eba9.svg`} alt="Talyvor - Featured on AI Agents Directory" width="200" height="50" style={{ width: 160, height: 'auto' }} />
        </a>
      </div>
    </footer>
  )
}

export function Landing() {
  // THE FRONT DOOR TAKES THE BRAND LINE — `null`, not a page name (documentTitle.test.tsx).
  useDocumentTitle(null)
  const root = useRef<HTMLDivElement>(null)
  useLoops(root)
  // index.html's html rules: smooth in-page scrolling and no sideways scroll, for as long as the page is up.
  useEffect(() => {
    const html = document.documentElement
    const before = { sb: html.style.scrollBehavior, ox: html.style.overflowX }
    html.style.scrollBehavior = 'smooth'
    html.style.overflowX = 'clip'
    return () => {
      html.style.scrollBehavior = before.sb
      html.style.overflowX = before.ox
    }
  }, [])
  const play = useRef<(t: number | null) => void>(() => {})
  const timer = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <div ref={root} className="tv4" data-site="v5">
      <style>{SITE_CSS}</style>
      <Nav />
      <main>
        <Hero
          onWatch={() => {
            timer.current = setTimeout(() => play.current(0), 500)
          }}
        />
        <Marquee />
        <ChatTour />
        <Idea />
        <Jargon />
        <HowTo playRef={play} />
        <Penny />
        <Services />
        <Everyone />
        <InsideClaude />
        <Privacy />
        <TheUsualWay />
        <PricingBand />
        <WhereWeAre />
        <YourMove />
      </main>
      <Footer />
    </div>
  )
}
