import { useEffect } from 'react'
import { create } from 'zustand'

/**
 * B61.158 — Settings › Look and sound › Calm, off by default and kept per browser. While it is on, or while the computer
 * asks for reduced motion whatever the switch says, the page is calm: <html data-calm> is set, and theme.css stops the
 * moving background (the five washes and the sheen), the light that follows the pointer on a card and the sidebar
 * marker's spring; pocket/motion.ts's reducedMotion() answers true, so the streams stand still and nothing is played.
 */
const STORAGE_KEY = 'talyvor-calm'
const REDUCE = '(prefers-reduced-motion: reduce)'

function storage(): Storage | undefined {
  return (globalThis as { localStorage?: Storage }).localStorage
}

/** Off by default: only a stored "on" turns it on. */
function initialOn(): boolean {
  try {
    return storage()?.getItem(STORAGE_KEY) === 'on'
  } catch {
    return false
  }
}

interface CalmState {
  /** Settings › Look and sound › Calm. */
  on: boolean
  setOn: (on: boolean) => void
}

export const useCalm = create<CalmState>((set) => ({
  on: initialOn(),
  setOn: (on) => {
    try {
      if (on) storage()?.setItem(STORAGE_KEY, 'on')
      else storage()?.removeItem(STORAGE_KEY)
    } catch {
      // Refused: the choice holds for this visit, and the next load starts from the default.
    }
    set({ on })
  },
}))

/** The computer's own setting; false where the browser has nothing to say. */
export function computerAsksLessMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(REDUCE).matches
}

/** True while the page is calm: the switch is on, or the computer asks for reduced motion. */
export function isCalm(): boolean {
  return useCalm.getState().on || computerAsksLessMotion()
}

function mark(): void {
  if (typeof document === 'undefined') return
  if (isCalm()) document.documentElement.setAttribute('data-calm', '')
  else document.documentElement.removeAttribute('data-calm')
}

/** Keeps <html data-calm> to isCalm(), on the switch's change and the computer's. Mounted once, at the app's root. */
export function useCalmMark(): void {
  useEffect(() => {
    mark()
    const off = useCalm.subscribe(mark)
    const media = typeof window.matchMedia === 'function' ? window.matchMedia(REDUCE) : null
    media?.addEventListener?.('change', mark)
    return () => {
      off()
      media?.removeEventListener?.('change', mark)
      document.documentElement.removeAttribute('data-calm')
    }
  }, [])
}
