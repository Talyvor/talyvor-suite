// B45.44 — the waitlist's referral link (B45.21, Lens B45.35), once a run. A stranger (a browser with no session) joins the waitlist
// the way its form does, posting to the BFF's /api/waitlist from the page, and is answered their own code: the form shows it as the
// link /marketing?ref=<code>. A friend, in a browser of their own, opens that link and joins from it, the form sending the page's
// ?ref=. Read back from Lens on the operator read key — never judged by a status code — the referrer's row carries the code they
// were answered and counts exactly one referral; the friend's row is one row, counts none, and has a code of its own; and neither
// code holds any part of its address. Both addresses are on the testers' domain, which the operator's CSV leaves out. The form is
// posted to, not typed into: B64.1's talyvor.com has no waitlist on /marketing, and /signup shows it only while sign-up is closed.
// Two joins only: the BFF takes five an hour from one address and waitlist-join uses three of them.

import { fail } from './bank.ts'
import { RUN_SALT } from './oracles.ts'
import { CannotTest, type Scenario, type Verdict } from './scenarios.ts'
import { TESTERS_DOMAIN } from './waitlist.ts'

/** A waitlist row as Lens's GET /v1/admin/waitlist answers it. */
export interface Row { email: string; ref_code?: string; referrals?: number }

/** One join as the BFF answered it. */
export interface Joined { status: number; ref_code?: string }

/** The two joins, the link the referrer's code makes, and Lens's rows for the two addresses. */
export interface Seen {
  referrer: string
  friend: string
  joins: [Joined, Joined]
  link: string
  rows: Row[]
}

export function referralVerdict(seen: Seen): Verdict {
  const wrong: string[] = []
  const [mine, theirs] = seen.joins
  for (const [who, j] of [['the referrer', mine], ['the friend', theirs]] as const) {
    if (j.status !== 200 || !j.ref_code) wrong.push(`${who}'s join answered ${j.status} with ${j.ref_code ? `code ${j.ref_code}` : 'no code'}, not 200 with a code of their own`)
  }
  const r = seen.rows.filter((x) => x.email === seen.referrer)
  const f = seen.rows.filter((x) => x.email === seen.friend)
  if (r.length !== 1) wrong.push(`Lens holds ${r.length} rows for the referrer, not 1`)
  if (f.length !== 1) wrong.push(`Lens holds ${f.length} rows for the friend, not 1`)
  const [ref, fr] = [r[0], f[0]]
  if (ref !== undefined && mine.ref_code && ref.ref_code !== mine.ref_code) wrong.push(`the referrer's code in Lens is "${ref.ref_code ?? ''}", and their link carries "${mine.ref_code}"`)
  if (ref !== undefined && ref.referrals !== 1) wrong.push(`the friend who joined through the link counts ${ref.referrals ?? 'no'} referrals for the referrer, not 1`)
  if (fr !== undefined && fr.referrals !== 0) wrong.push(`the friend counts ${fr.referrals ?? 'no'} referrals of their own, not 0`)
  if (ref !== undefined && fr !== undefined && (!fr.ref_code || fr.ref_code === ref.ref_code)) wrong.push(`the friend's code "${fr.ref_code ?? ''}" must be their own, not empty or the referrer's`)
  for (const row of [ref, fr]) {
    if (row === undefined || !row.ref_code) continue
    const parts = row.email.split('@')[0].toLowerCase().split(/[^a-z0-9]+/).filter((p) => p.length >= 5)
    const leaked = parts.find((p) => row.ref_code?.includes(p))
    if (leaked !== undefined) wrong.push(`the code "${row.ref_code}" holds "${leaked}" from its address`)
  }
  if (wrong.length > 0) return fail(wrong.join('; '))
  return { pass: true, detail: `the referrer joined and was answered the link ${seen.link}; the friend joined from it; Lens holds one row for each, ` +
    `the referrer's code is the link's and counts 1 referral, the friend's is their own and counts 0, and neither holds its address` }
}

export function waitlistReferral(): Scenario {
  return {
    id: 'waitlist-referral',
    owner: 'talyvor-suite',
    items: ['B45.44', 'B45.22', 'B45.21'],
    feature: 'Marketing',
    title: "the waitlist's referral link: a stranger who joins is answered their own link, and a friend who joins from it counts once " +
      'for them in Lens, with a code of their own that holds nothing of either address',
    run: async (ctx) => {
      const { lens, operatorReadKey } = ctx.env
      if (operatorReadKey === '') throw new CannotTest('the rows are read on LENS_OPERATOR_READ_KEY, which this run was not given')
      const browser = ctx.app.page.context().browser()
      if (browser === null) return fail('the run’s browser is gone')
      const at = Date.now().toString(36)
      const referrer = `referrer-${RUN_SALT}-${at}${TESTERS_DOMAIN}`
      const friend = `friend-${RUN_SALT}-${at}${TESTERS_DOMAIN}`
      const appURL = new URL(ctx.app.page.url()).origin
      /** A stranger opens `url` and joins as `email`, sending what the waitlist form sends from that page. */
      const join = async (url: string, email: string): Promise<Joined> => {
        const stranger = await browser.newContext()
        try {
          const page = await stranger.newPage()
          await page.goto(url)
          const got = await page.evaluate(async (email) => {
            const q = new URLSearchParams(window.location.search)
            const r = await fetch('/api/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ email, website: '', page: window.location.pathname, utm_source: q.get('utm_source') ?? '', utm_medium: '', utm_campaign: '', ref: q.get('ref') ?? '' }) })
            return { status: r.status, text: await r.text() }
          }, email)
          ctx.evidence.push({ note: `a stranger opens ${url} and joins as ${email}`, answer: `${got.status} ${got.text.slice(0, 200)}` })
          let code: string | undefined
          try { code = (JSON.parse(got.text) as { ref_code?: string }).ref_code } catch { /* the answer is in the evidence */ }
          return { status: got.status, ref_code: code }
        } finally {
          await stranger.close().catch(() => undefined)
        }
      }
      const mine = await join(`${appURL}/marketing?utm_source=e2e`, referrer)
      // The link the form shows the referrer (components/Waitlist.tsx).
      const link = `${appURL}/marketing?ref=${mine.ref_code ?? ''}`
      if (!mine.ref_code) return referralVerdict({ referrer, friend, joins: [mine, { status: 0 }], link, rows: [] })
      const theirs = await join(link, friend)
      const read = await lens.as(operatorReadKey, 'GET', '/v1/admin/waitlist')
      if (read.status !== 200) return fail(`GET /v1/admin/waitlist on the operator read key answered ${read.status} ${read.text.slice(0, 200)}`)
      const rows = (JSON.parse(read.text) as { signups: Row[] }).signups.filter((r) => r.email === referrer || r.email === friend)
      ctx.evidence.push({ note: 'Lens’s waitlist rows for the two addresses', answer: JSON.stringify(rows.map((r) => ({ email: r.email, ref_code: r.ref_code, referrals: r.referrals }))) })
      return referralVerdict({ referrer, friend, joins: [mine, theirs], link, rows })
    },
  }
}
