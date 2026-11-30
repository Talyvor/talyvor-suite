import { useEffect, useId, useRef, useState } from 'react'
import { cn } from '../lib/cn'
import { pocketFocusRing } from './focus'
import { useFxPresses } from './fx'
import { play } from './motion'

export interface ShellProps {
  /** The sidebar: the logo, the workspace, the rows and the foot. */
  sidebar: React.ReactNode
  /** The top bar's content: search, the actions and the avatar. */
  bar: React.ReactNode
  children: React.ReactNode
  /** B47.2 — the sidebar is a drawer at every width, opened only by Menu (Chat takes the whole page). */
  drawer?: boolean
  /** B68.7 — the sidebar is the rail of four, 84 wide, in place of the 232 one (talyvor-chat CHAT-DESIGN.md 1). */
  rail?: boolean
  /** B61.70 — the page's background (PageBackground): its streams at the top of the content, running behind the top bar.
   *  B61.125 — its glass fills the whole window, behind the sidebar too, and is the only one drawn. */
  background?: React.ReactNode
  /** B61.74 — the address of the page drawn in the content: a new one fades up 12 px over 300 ms. */
  page?: string
  className?: string
}

/**
 * B61.70 — the page's scroll, read on scroll and never in a frame: past 4 px the top bar turns to glass, and over the first
 * 80 px the streams fade and lift (--bg-scroll, 0 to 1, on the content's column; theme.css .pk-bg-streams). B61.125 — the
 * glass behind them stays put.
 */
function usePageScroll(ref: React.RefObject<HTMLDivElement | null>): boolean {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY
      setScrolled(y > 4)
      ref.current?.style.setProperty('--bg-scroll', String(Math.min(1, Math.max(0, y / 80))))
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [ref])
  return scrolled
}

/**
 * B57.8 — Pocket's app frame (pocket.css .pk.app, .side, .top, .content): the 232px sidebar beside the main column (B61.125:
 * glass over the window's colour, raised over it; a solid panel while it is a drawer; theme.css .pk-glass), and the top bar over the content. Below 840px the sidebar is a drawer, opened by Menu in the top bar
 * and closed by Esc, the scrim or following one of its links. It is the same <aside> at every width, off-screen and
 * invisible (so nothing in it takes focus) until opened.
 */
export function Shell({ sidebar, bar, children, drawer = false, rail = false, background, page, className }: ShellProps) {
  const [open, setOpen] = useState(false)
  const columnRef = useRef<HTMLDivElement | null>(null)
  const scrolled = usePageScroll(columnRef)
  const asideId = useId()
  const asideRef = useRef<HTMLElement | null>(null)
  const menuRef = useRef<HTMLButtonElement | null>(null)
  const mainRef = useRef<HTMLElement | null>(null)
  const shownPage = useRef(page)
  // B61.129 — the ripple on a press, and the light and the tilt under the pointer on a card.
  useFxPresses()

  // B61.74 — Pocket Live's move 2 on the web: the page arriving fades up; the first one is simply there.
  useEffect(() => {
    if (shownPage.current === page) return
    shownPage.current = page
    play(mainRef.current, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'translateY(0)' }], 'page-in', 'out')
  }, [page])

  useEffect(() => {
    if (!open) return
    const menu = menuRef.current
    asideRef.current?.querySelector<HTMLElement>('a, button:not(:disabled)')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      menu?.focus()
    }
  }, [open])

  return (
    <div className={cn('pk-glass flex min-h-full flex-col', !drawer && 'wide:flex-row', className)}>
      {open ? (
        <button
          type="button"
          aria-label="Close navigation"
          tabIndex={-1}
          className={cn('fixed inset-0 z-20 bg-scrim', !drawer && 'wide:hidden')}
          onClick={() => setOpen(false)}
        />
      ) : null}
      <aside
        id={asideId}
        ref={asideRef}
        className={cn(
          'fixed inset-y-0 left-0 z-30 max-w-full shrink-0 border-r border-line bg-page',
          rail ? 'w-21' : 'w-58',
          !drawer && 'pk-side-glass wide:visible wide:relative wide:z-10',
          open ? 'visible' : 'invisible',
        )}
        aria-label="Primary"
        onClick={(e) => {
          if ((e.target as Element).closest('a')) setOpen(false)
        }}
      >
        <div className={cn('sticky top-0 flex max-h-screen min-h-screen flex-col overflow-y-auto', rail ? 'items-center px-2 pb-4 pt-3.5' : 'px-3.5 py-4.5')}>
          {sidebar}
        </div>
      </aside>
      <div ref={columnRef} className="relative flex min-w-0 flex-1 flex-col">
        {background}
        {/* B61.70 — no ground of its own over the background; glass once the page has scrolled (theme.css .pk-top-glass). */}
        <header
          className={cn(
            'sticky top-0 z-10 flex h-header items-center gap-3 border-b border-transparent px-4 wide:px-7',
            scrolled && 'pk-top-glass',
          )}
        >
          <button
            ref={menuRef}
            type="button"
            aria-expanded={open}
            aria-controls={asideId}
            className={cn(
              'grid h-9 w-9 shrink-0 place-items-center rounded-pill bg-cloud text-ink',
              !drawer && 'wide:hidden',
              pocketFocusRing,
            )}
            onClick={() => setOpen((o) => !o)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-none stroke-current" strokeWidth={1.9} strokeLinecap="round">
              <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />
            </svg>
            <span className="sr-only">Menu</span>
          </button>
          {bar}
        </header>
        <main ref={mainRef} className="relative flex-1 p-gutter">{children}</main>
      </div>
    </div>
  )
}
