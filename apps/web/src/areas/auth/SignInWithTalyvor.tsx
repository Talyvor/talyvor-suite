import { useEffect, useState } from 'react'
import { Logo, cn } from '@talyvor/ui'
import { Card, PageBackground, personalHues, pocketFocusRing } from '@talyvor/ui/pocket'

import { useDocumentTitle } from '../../documentTitle'
import { CompanyLine } from '../../components/CompanyLine'
import { QrCode } from '../lens/AgentMoneyWallet'

// B68.89 — Sign in with Talyvor: the page a site sends the browser to (Lens B68.58's /signin/authorize), OUTSIDE the
// AuthGate (App.tsx): whoever opens it may have no Talyvor session in this browser. Lens puts the sign-in's request id
// and its wait token only in the address's fragment, which a browser never sends to a server; this page reads them
// from there alone and never puts either in an address it asks for. It draws the request id as the code the phone
// scans (talyvor-sign-in-v1:<request id>, read by the phone's screen 9, B68.59), and asks the app server every
// 2 seconds, both values in the body, whether the person said yes or no: then it goes back to the site, and only then.
// Words as the web's "Open on another computer" (PeopleChats.tsx) where the item gives none.

export const SIGN_IN_PAGE_PATH = '/sign-in-with-talyvor'

/** The text the phone reads from the code: the request id only, never the wait token. */
export const signInCodeText = (requestID: string) => `talyvor-sign-in-v1:${requestID}`

/** How often the page asks whether the person answered. */
export const WAIT_EVERY_MS = 2000

export const EXPIRED = 'This sign-in has expired. Go back to the site and start again.'

/** The request id and the wait token, from the fragment and nowhere else; null when either is missing. */
export function readSignInFragment(hash: string): { request: string; wait: string } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const request = params.get('request') ?? ''
  const wait = params.get('wait') ?? ''
  return request && wait ? { request, wait } : null
}

export type SignInWait =
  | { status: 'waiting' }
  | { status: 'approved' | 'refused'; redirect_to: string }
  | { status: 'expired' | 'done' }
  | { status: 'unanswered' }

/** POST /api/public/signin/wait: Lens's answer, the sign-in gone for its 404 and 410, unanswered for anything else. */
export async function waitSignIn(request: string, wait: string, signal?: AbortSignal): Promise<SignInWait> {
  let res: Response
  try {
    res = await fetch('/api/public/signin/wait', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      // As the site's visitor asks it: no cookie, whoever is signed in to Talyvor in this browser.
      credentials: 'omit',
      body: JSON.stringify({ request_id: request, wait }),
      signal,
    })
  } catch {
    return { status: 'unanswered' }
  }
  if (res.status === 404 || res.status === 410) return { status: 'expired' }
  if (!res.ok) return { status: 'unanswered' }
  const body = (await res.json().catch(() => null)) as { status?: unknown; redirect_to?: unknown } | null
  switch (body?.status) {
    case 'waiting':
      return { status: 'waiting' }
    case 'expired':
    case 'done':
      return { status: body.status }
    case 'approved':
    case 'refused':
      return typeof body.redirect_to === 'string' ? { status: body.status, redirect_to: body.redirect_to } : { status: 'unanswered' }
    default:
      return { status: 'unanswered' }
  }
}

/** Only an http or https address is followed: Lens builds it from an address the site registered. */
function followable(to: string): boolean {
  try {
    const u = new URL(to)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

const STEPS = ['Open Talyvor on your phone', 'Press Scan on the chat list', 'Point it at this code and say yes']

const backToTheSite = (to: string) => window.location.assign(to)

/** The page at /sign-in-with-talyvor. `go` sends the browser back to the site (a test watches it). */
export function SignInWithTalyvor({ go = backToTheSite }: { go?: (to: string) => void }) {
  useDocumentTitle('Sign in with Talyvor')
  const [asked] = useState(() => readSignInFragment(window.location.hash))
  const [state, setState] = useState<'waiting' | 'going' | 'expired'>(asked ? 'waiting' : 'expired')

  useEffect(() => {
    // Never indexed: the app server's robots.txt says so too.
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])

  useEffect(() => {
    if (!asked) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const done = new AbortController()
    done.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    const ask = async () => {
      const st = await waitSignIn(asked.request, asked.wait, done.signal)
      if (done.signal.aborted) return
      if (st.status === 'approved' || st.status === 'refused') {
        if (followable(st.redirect_to)) {
          setState('going')
          go(st.redirect_to)
          return
        }
        setState('expired')
        return
      }
      if (st.status === 'expired' || st.status === 'done') {
        setState('expired')
        return
      }
      timer = setTimeout(() => void ask(), WAIT_EVERY_MS)
    }
    void ask()
    return () => done.abort()
  }, [asked, go])

  return (
    <div data-design="pocket" className="relative flex min-h-screen flex-col bg-page text-ink">
      <PageBackground hues={personalHues} />
      <main className="relative mx-auto grid w-full max-w-110 flex-1 content-start gap-5 px-gutter pb-16 pt-6">
        <header className="flex items-center">
          <a href="/marketing" aria-label="Talyvor website" className={cn('rounded-control', pocketFocusRing)}>
            <Logo width={128} />
          </a>
        </header>
        <section data-testid="sign-in-with-talyvor" className="grid content-start justify-items-center gap-4">
          <h1 className="font-display text-title text-ink">Sign in with Talyvor</h1>
          {state === 'expired' || !asked ? (
            <Card tone="white" className="grid w-full justify-items-center gap-2 p-5 text-center" role="alert">
              <p className="text-reading text-ink">{EXPIRED}</p>
            </Card>
          ) : (
            <>
              <Card tone="white" className="grid justify-items-center gap-3 p-5">
                <p className="text-reading font-semibold text-ink">Scan with Talyvor on your phone</p>
                <QrCode text={signInCodeText(asked.request)} label="The code your phone scans to sign in" />
              </Card>
              <ol className="grid w-full gap-2">
                {STEPS.map((step, i) => (
                  <li key={step} className="flex items-center gap-3 text-reading text-ink">
                    <span className="grid size-7 shrink-0 place-items-center rounded-pill bg-cloud-2 font-figure text-caption font-semibold">{i + 1}</span>
                    {step}
                  </li>
                ))}
              </ol>
              <p className="text-center text-body text-ink-2" role="status">
                {state === 'going' ? 'Going back to the site…' : 'Waiting for your phone…'}
              </p>
            </>
          )}
        </section>
        <CompanyLine onBackground className="mt-6" />
      </main>
    </div>
  )
}
