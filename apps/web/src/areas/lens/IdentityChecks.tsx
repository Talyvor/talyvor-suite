import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { inlineLink } from '@talyvor/ui'
import { Button, Card, Chip, Field, Icon, Input, Select, type ChipTone } from '@talyvor/ui/pocket'
import { isSessionExpired } from '../../lib/productState'
import { useAuthMeReader } from '../../lib/authMe'
import { WorkspaceStatus } from '../../labels/workspace'
import { IDENTITY_ERRORS, IDENTITY_WORDS } from '../auth/signupWords'
import { countryRefusal, useServedCountries } from '../auth/servedCountries'
import { signupName } from '../auth/doorApi'
import { CompanyDetailsSection } from './CompanyDetails'
import { useAccountOpen } from './accountOpen'
import { MoneySteps } from './MoneySteps'
import { useFinding } from './FindMe'
import { type CompanyDetails, useCompanyDetails } from './companyDetailsApi'
import {
  type CheckReturn,
  type VerificationBody,
  type VerificationCheck,
  type WorkspaceVerification,
  AgentBankError,
  agentBankApi,
  useAccount,
} from './agentBankApi'

// IdentityChecks.tsx — B61.20: "Confirm who you are", the last step of sign-up (/signup/confirm) and the top of
// Settings, Verification. It runs Lens's checks in order (B30.4: email and phone, then the person, then for a Business
// its company, from the company details B59.31 saved) and shows each as it passes. No document is asked for: the
// document step is the place the identity partner's own screen will open, and in Sandbox it collects nothing.
//
// B61.46: the person gives their home address with the identity check (Lens B61.45 passes it to the provider and keeps
// none of it); its country is the one they live in.
//
// A Personal account is confirmed at L2, a Business at L3. Until then Home says so in one sentence (IdentityGate).
//
// B65.2 — when Lens answers the person check pending with a `link` (Persona's one-time page, Lens B30.112 and B65.1), the
// document step's button "Verify your ID" opens it in this tab; Persona's page takes the photo of the ID and the selfie,
// and sends the person back here. The step then reads the record until the check is decided: a pass on sign-up opens
// Home, a check that failed or expired offers Start again, which is the same check started anew. The link lives only
// in the record's read and on the button; Persona's own words and the query it sends back are never drawn.

export const VERIFICATION_KEY = ['verification']

export const LEVELS = ['L0', 'L1', 'L2', 'L3'] as const

/** 0 to 3 for "L0" to "L3"; -1 for anything else. */
export function rank(level: string | undefined): number {
  return LEVELS.indexOf(level as (typeof LEVELS)[number])
}

type Subject = 'contact' | 'person' | 'company'

const STEPS: readonly { subject: Subject; level: number; kind: VerificationBody['kind'] }[] = [
  { subject: 'contact', level: 1, kind: 'contact' },
  { subject: 'person', level: 2, kind: 'identity' },
  { subject: 'company', level: 3, kind: 'company' },
]

/** The level that confirms an account: a person's identity, and for a Business its company too. */
export const neededLevel = (type: 'personal' | 'business') => (type === 'business' ? 3 : 2)

/** Lens's own check of a phone number (economy.e164). */
const E164 = /^\+[1-9][0-9]{7,14}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** A check the provider has not decided yet, for the level after the one reached. B65.2: one waiting for the person at
 *  its link is not asked again on a timer: nothing changes until they come back, and each read makes a fresh link. */
const waitingOnNext = (v: WorkspaceVerification | undefined) =>
  (v?.checks ?? []).some((c) => c.status === 'pending' && !c.link && rank(c.level) === rank(v?.level) + 1)

const verificationKey = (returnTo?: CheckReturn) => (returnTo ? [...VERIFICATION_KEY, returnTo] : VERIFICATION_KEY)

/** Lens's record, asked again every 5 seconds while the next check waits on the provider; B65.2: its links send the
 *  person back to returnTo (Settings, Verification when none). */
export const useVerification = (returnTo?: CheckReturn) =>
  useQuery({
    queryKey: verificationKey(returnTo),
    queryFn: () => agentBankApi.verification(returnTo),
    refetchInterval: (q) => (waitingOnNext(q.state.data) ? 5000 : false),
  })

/** The newest check Lens has for a level. */
function latest(v: WorkspaceVerification | undefined, level: number): VerificationCheck | undefined {
  return (v?.checks ?? []).find((c) => rank(c.level) === level)
}

/** B61.140 — one check's status in words, and its chip's tone: the step's row, every check on the record and Home's
 *  sentence all say it with these words, so one check never reads two ways. */
export function checkStatus(c: VerificationCheck | undefined): { text: string; tone: ChipTone } {
  if (c?.status === 'completed') return c.test === false ? { text: IDENTITY_WORDS.passed, tone: 'good' } : { text: IDENTITY_WORDS.passedSandbox, tone: 'good' }
  // B65.2 — a check waiting for the person at the partner's page is not checked yet
  if (c?.status === 'pending' && c.link) return { text: IDENTITY_WORDS.notYet, tone: 'plain' }
  if (c?.status === 'pending') return { text: IDENTITY_WORDS.waiting, tone: 'wait' }
  if (c?.status === 'failed' || c?.status === 'returned') return { text: IDENTITY_WORDS.notPassed, tone: 'bad' }
  return { text: IDENTITY_WORDS.notYet, tone: 'plain' }
}

/** What a step's row says, in words, and its chip's tone. */
export function stateOf(v: WorkspaceVerification | undefined, level: number, running = false): { text: string; tone: ChipTone } {
  const c = latest(v, level)
  if (rank(v?.level) >= level) return c?.test === false ? { text: IDENTITY_WORDS.passed, tone: 'good' } : { text: IDENTITY_WORDS.passedSandbox, tone: 'good' }
  if (running) return { text: IDENTITY_WORDS.checking, tone: 'wait' }
  return checkStatus(c)
}

/** A check that did not pass, in words: what to fix. */
export function failedText(c: VerificationCheck): string {
  if (/expired/i.test(c.detail ?? '')) return IDENTITY_ERRORS.expired
  const subject = c.subject as Subject
  return IDENTITY_ERRORS.failed[subject] ?? IDENTITY_ERRORS.unknown
}

/** Lens's refusal of a check, in words. */
function refusedText(err: unknown, subject: Subject): string {
  if (isSessionExpired(err)) return 'Nothing changed. Sign in again.'
  const country = countryRefusal(err)
  if (country) return country
  if (err instanceof AgentBankError && err.status < 500) return IDENTITY_ERRORS.failed[subject]
  return IDENTITY_ERRORS.unknown
}

const tidy = (s: string) => s.trim().split(/\s+/).join(' ').toLowerCase()

/** Whether the saved company details can go to the company check: a director, and the person checked among them. */
function companyProblem(saved: CompanyDetails | null | undefined, person: string): string | null {
  if (!saved || !saved.company_name.trim() || !saved.people.some((p) => p.role === 'director' && p.name.trim())) return IDENTITY_ERRORS.companyFirst
  if (person && !saved.people.some((p) => tidy(p.name) === tidy(person))) return IDENTITY_ERRORS.named(person.trim())
  return null
}

interface Draft {
  email: string
  phone: string
  name: string
  dob: string
  line1: string
  line2: string
  town: string
  postcode: string
  country: string
}

type Errors = Partial<Record<keyof Draft, string>>

function missing(d: Draft, level: number): Errors {
  const out: Errors = {}
  if (level < 1 && !EMAIL.test(d.email.trim())) out.email = IDENTITY_ERRORS.email
  if (level < 1 && !E164.test(d.phone.replace(/\s/g, ''))) out.phone = IDENTITY_ERRORS.phone
  if (level < 2 && !d.name.trim()) out.name = IDENTITY_ERRORS.legalName
  if (level < 2 && !/^\d{4}-\d{2}-\d{2}$/.test(d.dob)) out.dob = IDENTITY_ERRORS.dateOfBirth
  if (level < 2 && !d.line1.trim()) out.line1 = IDENTITY_ERRORS.addressLine1
  if (level < 2 && !d.town.trim()) out.town = IDENTITY_ERRORS.town
  if (level < 2 && !d.postcode.trim()) out.postcode = IDENTITY_ERRORS.postcode
  if (level < 2 && !d.country) out.country = IDENTITY_ERRORS.country
  return out
}

function bodyFor(kind: VerificationBody['kind'], d: Draft, returnTo?: CheckReturn): VerificationBody {
  if (kind === 'contact') return { kind, email: d.email.trim(), phone: d.phone.replace(/\s/g, '') }
  if (kind === 'identity') {
    const lines = [d.line1, d.line2].map((l) => l.trim()).filter(Boolean)
    const address = { lines, town: d.town.trim(), postcode: d.postcode.trim(), country: d.country }
    return { kind, name: d.name.trim(), country: d.country, date_of_birth: d.dob, address, ...(returnTo ? { return_to: returnTo } : {}) }
  }
  // Lens fills an empty company check from the saved company details (talyvor-lens B59.30).
  return { kind, name: '', country: '', company_number: '', directors: [], people_with_significant_control: [] }
}

/** Red text always has an icon beside it; a field's error is said as it appears. */
function FieldError({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} role={id ? 'alert' : undefined} className="flex items-center gap-1.5 text-body text-danger">
      <Icon name="x" size={16} />
      {children}
    </p>
  )
}

/** B61.118 — the line under the way into the app while the next check waits on the provider or did not pass; null
 *  while nothing has been asked of the provider yet. */
function wayInLine(v: WorkspaceVerification): string | null {
  const c = latest(v, rank(v.level) + 1)
  if (c?.status === 'pending') return IDENTITY_WORDS.openWaiting
  if (c?.status === 'failed' || c?.status === 'returned') return IDENTITY_WORDS.openNotPassed
  return null
}

/** The checks for this account, the fields the next ones need, and the document step. `done` is drawn once they pass,
 *  and (B61.118) also while a check waits or after one did not pass, with a line that says so, so sign-up's last step
 *  always has a way into the app; `note` goes on the end of the line under the title, and `aside` under the checks,
 *  beside the form (B57.173). B65.2: `returnTo` names the page the identity partner sends the person back to, and
 *  `onPassed` runs once the checks pass after a check waited (back from the partner's page). */
export function IdentityChecks({
  done,
  note,
  aside,
  returnTo,
  onPassed,
}: {
  done?: React.ReactNode
  note?: string
  aside?: React.ReactNode
  returnTo?: CheckReturn
  onPassed?: () => void
}) {
  const qc = useQueryClient()
  const { account, shows } = useAccount()
  const type = account?.account_type ?? (shows ? 'business' : null)
  const me = useAuthMeReader()
  const [running, setRunning] = useState<Subject | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  // B61.110 — Lens's sentence for the country it refused, on the country field until another is picked.
  const [countrySaid, setCountrySaid] = useState<string | null>(null)
  const countries = useServedCountries()
  const [tried, setTried] = useState(false)
  // The email starts as the one signed in with, until the person types their own (null: not typed yet). B61.160: the
  // email and phone number Sign up proved, and the name given there, start their fields the same way.
  const [typedEmail, setTypedEmail] = useState<string | null>(null)
  const [typed, setTyped] = useState<Partial<Record<'phone' | 'name', string>>>({})
  const [draft, setDraft] = useState<Omit<Draft, 'email' | 'phone' | 'name'>>({ dob: '', line1: '', line2: '', town: '', postcode: '', country: '' })
  const finding = useFinding()
  const [givenName] = useState(signupName)
  const v = useVerification(returnTo)
  const open = useAccountOpen(returnTo)
  const noEmail = useNoEmail()
  const company = useCompanyDetails(type === 'business')
  // B65.2 — the partner sends the person back with its own query (the inquiry and its status): it is taken off the
  // address at once, and only says that a check waited.
  const location = useLocation()
  const navigate = useNavigate()
  const waited = useRef(new URLSearchParams(location.search).has('inquiry-id'))
  useEffect(() => {
    if (new URLSearchParams(location.search).has('inquiry-id')) navigate(location.pathname, { replace: true })
  }, [location.search, location.pathname, navigate])
  const passed = v.isSuccess && type !== null && rank(v.data.level) >= neededLevel(type)
  if (v.isSuccess && waitingOnNext(v.data)) waited.current = true
  useEffect(() => {
    if (passed && waited.current) onPassed?.()
  }, [passed, onPassed])
  if (v.isError) return <p className="text-body text-ink-2">Your checks could not be read just now.</p>
  // B17.501 — a Business's company details are read too, so "Confirm who I am" never shows before its company form.
  if (v.isPending || type === null || (type === 'business' && company.isPending)) return <p className="text-body text-ink-2">Reading…</p>

  const level = rank(v.data.level)
  const need = neededLevel(type)
  const steps = STEPS.filter((s) => s.level <= need)
  const d: Draft = {
    ...draft,
    email: typedEmail ?? (finding.data?.email || me.data?.user?.email || ''),
    phone: typed.phone ?? finding.data?.phone ?? '',
    name: typed.name ?? givenName,
  }
  const errors: Errors = { ...(tried ? missing(d, level) : {}), ...(countrySaid ? { country: countrySaid } : {}) }
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    if (k === 'country') setCountrySaid(null)
    if (k === 'email') setTypedEmail(e.target.value)
    else if (k === 'phone' || k === 'name') setTyped({ ...typed, [k]: e.target.value })
    else setDraft({ ...draft, [k]: e.target.value })
  }
  const wayIn = done && level < need && running === null ? wayInLine(v.data) : null
  // B65.2 — the next check, when it waits for the person at the partner's page, or did not pass and can be started again
  const next = latest(v.data, level + 1)
  if (next?.status === 'pending' && next.link) waited.current = true
  const partnerLink = next?.status === 'pending' ? next.link : undefined
  const again = next?.subject === 'person' && (next.status === 'failed' || next.status === 'returned')
  // B57.194 — why the check must start again is said on the step itself, until the person tries again
  const stepSaid = again && !tried ? failedText(next) : null
  const personName = level >= 2 ? latest(v.data, 2)?.verified_name ?? '' : d.name

  async function run() {
    setTried(true)
    setSaid(null)
    if (Object.keys(missing(d, level)).length > 0) return
    if (type === 'business') {
      const problem = companyProblem(company.data, personName)
      if (problem) return setSaid(problem)
    }
    for (const s of steps) {
      if (s.level <= level) continue
      setRunning(s.subject)
      try {
        const ans = await agentBankApi.verify(bodyFor(s.kind, d, returnTo))
        qc.setQueryData(verificationKey(returnTo), ans.verification)
        if (ans.check.status !== 'completed') {
          if (ans.check.status !== 'pending') setSaid(failedText(ans.check))
          break
        }
      } catch (err) {
        const country = s.subject === 'person' ? countryRefusal(err) : null
        if (country) setCountrySaid(country)
        else setSaid(refusedText(err, s.subject))
        break
      }
    }
    setRunning(null)
  }

  const field = (k: keyof Draft, label: string, input: React.ReactNode, hint?: string) => (
    <div className="grid content-start gap-1.5">
      <Field label={label}>{input}</Field>
      {hint && !errors[k] ? <p className="text-caption text-ink-3">{hint}</p> : null}
      {errors[k] ? <FieldError id={`identity-${k}-error`}>{errors[k]}</FieldError> : null}
    </div>
  )
  const invalid = (k: keyof Draft) => ({ 'aria-invalid': errors[k] ? true : undefined, 'aria-describedby': errors[k] ? `identity-${k}-error` : undefined })

  return (
    <div className="grid gap-5">
      <p className="max-w-2xl text-reading text-ink-2">{note ? `${IDENTITY_WORDS.intro[type]} ${note}` : IDENTITY_WORDS.intro[type]}</p>
      <div className="grid items-start gap-4 wide:grid-cols-12">
        <div data-testid="identity-aside" className="grid gap-4 wide:col-span-5 wide:col-start-8 wide:row-start-1">
        <section aria-labelledby="identity-checks">
          <Card tone="white">
            <h2 id="identity-checks" className="font-display text-reading font-bold text-ink">
              {IDENTITY_WORDS.checks}
            </h2>
            <ul className="mt-2">
              {steps.map((s) => {
                const st = stateOf(v.data, s.level, running === s.subject)
                // B61.140 — confirmed by phone with no email on the record: the row is the phone's, and the email says so
                const phoneOnly = s.subject === 'contact' && level >= 1 && noEmail
                return (
                  <li key={s.subject} data-testid={`identity-${s.subject}`} className="grid gap-2.5 border-t border-line py-2.5 first:border-t-0">
                    <span className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2 font-semibold text-ink">
                        {rank(v.data.level) >= s.level ? <Icon name="check" size={16} className="text-success" /> : null}
                        {phoneOnly ? IDENTITY_WORDS.phone : IDENTITY_WORDS[s.subject]}
                      </span>
                      <Chip tone={st.tone}>{st.text}</Chip>
                    </span>
                    {phoneOnly ? (
                      <span data-testid="identity-email" className="flex items-center justify-between gap-3">
                        <span className="font-semibold text-ink">{IDENTITY_WORDS.email}</span>
                        <Chip tone="plain">{IDENTITY_WORDS.noEmail}</Chip>
                      </span>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </Card>
        </section>
        {aside}
        </div>
        <div className="grid min-w-0 gap-4 wide:col-span-7 wide:col-start-1 wide:row-start-1">
          {level >= need ? (
            <div className="grid justify-items-start gap-3" role="status">
              <p className="flex items-center gap-2 text-reading font-semibold text-success">
                <Icon name="check" size={18} />
                {/* B61.140 — the account is open only once nothing else keeps its money from moving */}
                {open.open ? IDENTITY_WORDS.done : IDENTITY_WORDS.confirmed}
              </p>
              {open.steps.length > 0 ? <MoneySteps steps={open.steps} /> : null}
              {done}
            </div>
          ) : (
            <>
              {level < 2 && !partnerLink ? (
                <section aria-label={IDENTITY_WORDS.you}>
                  <Card tone="white" className="grid gap-4">
                    <h3 className="font-display text-reading font-bold text-ink">{IDENTITY_WORDS.you}</h3>
                    <div className="grid gap-4 wide:grid-cols-2">
                      {level < 1 ? (
                        <>
                          {field('email', IDENTITY_WORDS.email, <Input type="email" autoComplete="email" value={d.email} onChange={set('email')} {...invalid('email')} />)}
                          {field(
                            'phone',
                            IDENTITY_WORDS.phone,
                            <Input type="tel" autoComplete="tel" className="font-figure" value={d.phone} onChange={set('phone')} {...invalid('phone')} />,
                            IDENTITY_WORDS.phoneHint,
                          )}
                        </>
                      ) : null}
                      {field('name', IDENTITY_WORDS.legalName, <Input autoComplete="name" maxLength={200} value={d.name} onChange={set('name')} {...invalid('name')} />, IDENTITY_WORDS.legalNameHint)}
                      {field('dob', IDENTITY_WORDS.dateOfBirth, <Input type="date" autoComplete="bday" className="font-figure" value={d.dob} onChange={set('dob')} {...invalid('dob')} />)}
                      <h4 className="font-display text-body font-bold text-ink wide:col-span-2">{IDENTITY_WORDS.homeAddress}</h4>
                      {field('line1', IDENTITY_WORDS.addressLine1, <Input autoComplete="address-line1" maxLength={200} value={d.line1} onChange={set('line1')} {...invalid('line1')} />)}
                      {field('line2', IDENTITY_WORDS.addressLine2, <Input autoComplete="address-line2" maxLength={200} value={d.line2} onChange={set('line2')} />)}
                      {field('town', IDENTITY_WORDS.town, <Input autoComplete="address-level2" maxLength={100} value={d.town} onChange={set('town')} {...invalid('town')} />)}
                      {field('postcode', IDENTITY_WORDS.postcode, <Input autoComplete="postal-code" maxLength={20} className="font-figure" value={d.postcode} onChange={set('postcode')} {...invalid('postcode')} />)}
                      {field(
                        'country',
                        IDENTITY_WORDS.country,
                        <Select value={d.country} onChange={set('country')} {...invalid('country')}>
                          <option value="" hidden>
                            {IDENTITY_WORDS.country}
                          </option>
                          {countries.map(([code, name]) => (
                            <option key={code} value={code}>
                              {name}
                            </option>
                          ))}
                        </Select>,
                      )}
                    </div>
                  </Card>
                </section>
              ) : null}
              {/* B57.194 — the step sits in the form's column, in the form's place while it waits for the person */}
              <DocumentStep link={partnerLink} said={stepSaid} />
            </>
          )}
        </div>
      </div>
      {level < need ? (
        <>
          {/* the company form is as wide as the page, as in Settings: its people's rows need the room */}
          {type === 'business' ? <CompanyDetailsSection titled /> : null}
          {said ? (
            <div role="alert">
              <FieldError>{said}</FieldError>
            </div>
          ) : null}
          {partnerLink ? null : (
            <div className="grid wide:flex wide:justify-end">
              {/* B57.192 — once there is a way in, it is the page's one primary action and trying again steps back */}
              <Button variant={wayIn ? 'outline' : 'primary'} disabled={running !== null} onClick={() => void run()}>
                {running ? IDENTITY_WORDS.running : again ? IDENTITY_WORDS.again : IDENTITY_WORDS.run}
              </Button>
            </div>
          )}
          {wayIn ? (
            // B57.192 — drawn as Home's one sentence is (IdentityGate): a white card, the line, then the way on.
            <Card tone="white" data-testid="identity-way-in" role="status" className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-2xl text-reading text-ink">{wayIn}</p>
              {/* B57.194 — while Verify your ID waits, it is the page's one primary and the way in steps back */}
              <WayInStepsBack.Provider value={Boolean(partnerLink)}>{done}</WayInStepsBack.Provider>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

/** B57.194 — whether the way into the app steps back for the step's own button. */
const WayInStepsBack = createContext(false)

/** The way into the app at the end of sign-up's identity step: the page's one primary, unless Verify your ID waits. */
export function OpenTheApp() {
  const stepsBack = useContext(WayInStepsBack)
  return (
    <Button asChild variant={stepsBack ? 'outline' : 'primary'}>
      <a href="/">{IDENTITY_WORDS.open}</a>
    </Button>
  )
}

/** B65.2 — the identity partner's step: what it checks, our privacy notice, and once the check waits for the person,
 *  the one button that opens the partner's page in this tab. Nothing is collected on our pages. B57.194: a white Pocket
 *  card like the form's, and after a check that failed or expired, why it must start again. */
function DocumentStep({ link, said }: { link?: string; said: string | null }) {
  return (
    <Card tone="white" role="region" aria-labelledby="identity-document" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="identity-document" className="font-display text-reading font-bold text-ink">
          {IDENTITY_WORDS.documentTitle}
        </h3>
        <WorkspaceStatus />
      </div>
      <p className="text-body text-ink-2">
        {IDENTITY_WORDS.documentLine}{' '}
        <Link className={inlineLink} to="/privacy">
          {IDENTITY_WORDS.privacy}
        </Link>
      </p>
      {said ? (
        <div role="alert">
          <FieldError>{said}</FieldError>
        </div>
      ) : null}
      {link ? (
        <div className="grid wide:flex wide:justify-end">
          <Button asChild>
            <a href={link}>{IDENTITY_WORDS.verify}</a>
          </Button>
        </div>
      ) : null}
    </Card>
  )
}

/** B61.140 — Talyvor has no email for the person: Settings, Profile's record says so (false while it is read or
 *  cannot be). */
function useNoEmail(): boolean {
  const finding = useFinding()
  return finding.isSuccess && !finding.data.email
}

/** Home's one sentence while the account is not confirmed yet, with the next check's status in Verification's words
 *  and the way back to the step; B61.140: once it is, the steps still left before money can move. */
export function IdentityGate() {
  const open = useAccountOpen()
  if (!open.known || open.open || open.error) return null
  if (open.confirmed) {
    if (open.steps.length === 0) return null
    return (
      <Card tone="white" data-testid="identity-gate">
        <MoneySteps steps={open.steps} />
      </Card>
    )
  }
  return (
    <Card tone="white" data-testid="identity-gate" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-reading text-ink">{IDENTITY_WORDS.gate}</p>
      <span className="flex flex-wrap items-center gap-3">
        {open.identity ? <Chip tone={open.identity.tone}>{open.identity.text}</Chip> : null}
        <Button asChild size="sm">
          <Link to="/signup/confirm">{IDENTITY_WORDS.finish}</Link>
        </Button>
      </span>
    </Card>
  )
}
