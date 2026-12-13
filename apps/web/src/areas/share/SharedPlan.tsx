import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { Logo, cn } from '@talyvor/ui'
import { Button, Card, Icon, Money, PageBackground, personalHues, pocketFocusRing } from '@talyvor/ui/pocket'

import { useDocumentTitle } from '../../documentTitle'
import { ApiError } from '../../lib/api'
import { CompanyLine } from '../../components/CompanyLine'
import { StatusLabel } from '../../labels/StatusLabel'
import { usePricing } from '../marketing/pricingApi'
import { KIND_ICON } from '../lens/ThreadServices'

// B69.29 — the page outside Talyvor (talyvor-chat CHAT-DESIGN.md section 10, screen 16, `pubpage`): a plan its owner
// shared as a link, opened by anyone holding it, signed out. OUTSIDE the AuthGate (App.tsx), as a shared chat is. It
// draws Lens's public read (B69.4) and nothing else: the title, the days and the chosen items, prices and totals only
// when the owner left Prices on, and the owner's name only with Who is going on. Booking codes, tickets, payments and
// traveller details are never in that read, and the app server passes on only the fields below (apps/bff
// plan_shares.go). No cookie is sent with the read, no tracking, and the page asks not to be indexed.
//
// B57.260 — drawn as the reference draws `pubpage` (shots/talyvor-chat-web-screen-16-*.png): the days on a white card,
// each item's kind as a bare icon, and the dates with one month named once ("Fri 11 to Sun 13 December").

/** GET /api/public/plans/{token}: what the owner chose the page shows.
 *  UPSTREAM-ONLY PublicPlanView: none */
export interface PublicPlanView {
  title: string
  days: string[] | null
  items: { day?: string; kind: string; title: string; picture_url?: string; chosen: boolean; price?: { amount_minor: number; currency: string } }[] | null
  totals?: { currency: string; total_minor: number; each_person_minor: number }[] | null
  shared_by?: string
  shared_at: string
  updated_at: string
}

/** The line at the foot of the page (CHAT-DESIGN.md section 10, word for word from the reference). */
export const PAGE_LINE =
  'This page shows what the plan’s owner chose. Booking codes, tickets and payments are never on it. The owner can switch this link off.'

/** The address a plan's link opens. */
export const planLink = (token: string) => `${window.location.origin}/plan/${token}`

async function readPlan(token: string): Promise<PublicPlanView> {
  const path = `/api/public/plans/${encodeURIComponent(token)}`
  // As a person outside Talyvor reads it: no cookie, even when the owner previews it signed in.
  const res = await fetch(path, { headers: { Accept: 'application/json' }, credentials: 'omit' })
  if (!res.ok) throw new ApiError(res.status, path)
  return (await res.json()) as PublicPlanView
}

export const publicPlanKey = (token: string) => ['public-plan', token] as const

const noon = (day: string) => new Date(`${day}T12:00:00`)
const dayMonth = (day: string) => noon(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' })
const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

/** "Fri 11 to Sun 13 December" in one month, "Mon 30 November to Wed 2 December" across two, or the one day. */
export function planDates(days: string[]): string {
  if (!days.length) return ''
  const first = days[0]
  const last = days[days.length - 1]
  if (days.length === 1 || first === last) return dayMonth(first)
  const sameMonth = first.slice(0, 7) === last.slice(0, 7)
  const start = sameMonth ? noon(first).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }) : dayMonth(first)
  return `${start} to ${dayMonth(last)}`
}

/** The Sandbox label, from Lens's labels for every money capability; nothing until Lens answers. */
function SandboxLabel() {
  const pricing = usePricing()
  const labels = pricing.status === 'ok' ? pricing.pricing.labels : undefined
  const keys = Object.keys(labels ?? {})
  return keys.length > 0 ? <StatusLabel capability={keys} labels={labels} /> : null
}

/** The page's own content, read from the link's token: drawn on the page, and in the owner's "See the page" panel. */
export function PublicPlanBody({ token }: { token: string }) {
  const plan = useQuery({ queryKey: publicPlanKey(token), queryFn: () => readPlan(token), retry: false })

  if (plan.isLoading) return <p className="text-body text-ink-2">Reading the plan…</p>
  if (plan.isError || !plan.data) {
    const gone = plan.error instanceof ApiError && plan.error.status === 404
    return (
      <div className="grid gap-2" data-testid="public-plan-gone">
        <h1 className="font-display text-pocket-dialog font-bold text-ink">{gone ? 'This link is off' : 'The plan couldn’t be read'}</h1>
        <p className="text-body text-ink-2">{gone ? 'Ask whoever shared it for a new one.' : 'Talyvor didn’t answer just now. Try again in a moment.'}</p>
      </div>
    )
  }

  const p = plan.data
  const chosen = (p.items ?? []).filter((i) => i.chosen)
  const prices = (p.totals ?? []).length > 0 || chosen.some((i) => i.price)
  const picture = chosen.find((i) => i.picture_url)?.picture_url
  const byDay = new Map<string, typeof chosen>()
  for (const it of chosen) byDay.set(it.day ?? '', [...(byDay.get(it.day ?? '') ?? []), it])
  const days = [...byDay.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
  return (
    <div className="grid gap-4" data-testid="public-plan">
      <p className="text-reading text-ink-2" data-testid="public-plan-from">
        {p.shared_by ? `${p.shared_by} shared a plan with you` : 'A plan shared with you'}
      </p>
      {picture ? <img src={picture} alt="" referrerPolicy="no-referrer" className="h-56 w-full rounded-solid object-cover" /> : null}
      <div className="grid gap-0.5">
        <h1 className="font-display text-pocket-question font-bold leading-tight text-ink">{p.title}</h1>
        {planDates(p.days ?? []) ? (
          <p className="text-reading text-ink-2" data-testid="public-plan-when">
            {planDates(p.days ?? [])}
          </p>
        ) : null}
      </div>
      {chosen.length ? (
        <Card tone="white" tight className="grid gap-1" data-testid="public-plan-days">
          {days.map((day) => (
            <div key={day || 'any'} className="grid gap-0.5">
              {day ? <span className="pt-2 text-pocket-eyebrow uppercase text-ink-3">{dayLabel(day)}</span> : null}
              {(byDay.get(day) ?? []).map((it, i) => (
                // The index is part of the identity: the public read carries no item ids.
                <div key={`${it.title}-${i}`} className="flex min-h-12 items-center gap-3" data-testid="public-plan-item">
                  <span className="grid w-6 shrink-0 place-items-center text-ink">
                    <Icon name={KIND_ICON[it.kind] ?? 'doc'} size={18} />
                  </span>
                  <span className="min-w-0 flex-1 text-reading font-semibold text-ink">{it.title}</span>
                  {prices ? (
                    <span className="shrink-0 font-figure text-reading font-semibold text-ink" data-testid="public-plan-price">
                      {it.price ? <Money minor={it.price.amount_minor} currency={it.price.currency} /> : 'Pay there'}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ))}
        </Card>
      ) : (
        <p className="text-body text-ink-2">Nothing is in the plan yet.</p>
      )}
      {(p.totals ?? []).length ? (
        <dl className="grid gap-1.5 rounded-inset bg-cloud px-3.5 py-2.5 text-body" data-testid="public-plan-totals">
          {(p.totals ?? []).map((t) => (
            <div key={t.currency} className="grid gap-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-2">Total, taxes and fees in</dt>
                <dd className="font-figure font-semibold text-ink">
                  <Money minor={t.total_minor} currency={t.currency} />
                </dd>
              </div>
              {t.each_person_minor !== t.total_minor ? (
                <div className="flex justify-between gap-3 border-t border-line pt-1.5">
                  <dt className="text-ink-2">Each person</dt>
                  <dd className="font-figure text-ink">
                    <Money minor={t.each_person_minor} currency={t.currency} />
                  </dd>
                </div>
              ) : null}
            </div>
          ))}
        </dl>
      ) : null}
      <Button asChild>
        <a href="/signup">Join in Talyvor</a>
      </Button>
      <p className="text-body text-ink-2" data-testid="public-plan-line">
        {PAGE_LINE}
      </p>
    </div>
  )
}

/** The page at /plan/{token}. */
export function SharedPlan() {
  useDocumentTitle('A plan shared with you')
  const { token = '' } = useParams()
  useEffect(() => {
    // Never indexed: the app server says so in a header too.
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])
  return (
    <div className="relative flex min-h-screen flex-col bg-page text-ink">
      <PageBackground hues={personalHues} />
      <main className="relative mx-auto grid w-full max-w-xl flex-1 content-start gap-5 px-gutter pb-16 pt-6">
        <header className="flex items-center justify-between gap-4">
          <a href="/marketing" aria-label="Talyvor website" className={cn('rounded-control', pocketFocusRing)}>
            <Logo width={128} />
          </a>
          <SandboxLabel />
        </header>
        <PublicPlanBody token={token} />
        <CompanyLine onBackground className="mt-6" />
      </main>
    </div>
  )
}

/** "See the page" (the owner's panel): the address pill over the page as a person outside Talyvor opens it. */
export function PublicPlanPreview({ token, onBack }: { token: string; onBack: () => void }) {
  const link = planLink(token)
  const shown = `${window.location.host}/plan/${token.slice(0, 4)}…${token.slice(-2)}`
  return (
    <div className="grid gap-4" data-testid="public-plan-preview">
      <div className="overflow-hidden rounded-solid shadow-pocket">
        <div className="flex justify-center bg-cloud-2 px-3 py-2">
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className={cn('inline-flex h-8 items-center gap-1.5 rounded-pill bg-page px-3.5 text-caption text-ink-2', pocketFocusRing)}
            data-testid="public-plan-address"
          >
            <Icon name="lock" size={13} />
            {shown}
          </a>
        </div>
        <div className="grid gap-4 bg-page p-4">
          <div className="flex items-center justify-between gap-4">
            <Logo width={120} />
            <SandboxLabel />
          </div>
          <PublicPlanBody token={token} />
        </div>
      </div>
      <Button variant="secondary" onClick={onBack}>
        Back
      </Button>
    </div>
  )
}
