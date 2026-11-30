import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Logo, cn, playSound } from '@talyvor/ui'
import { Button, Icon, Input, pocketFocusRing } from '@talyvor/ui/pocket'
import { StatusLabel } from '../../labels/StatusLabel'
import {
  DoorError,
  DOOR_FAILED,
  doorNav,
  holdPasscode,
  holdSignupName,
  makeSignInKey,
  passkeyHere,
  passkeySignIn,
  passkeysSupported,
  phoneFinish,
  phoneJoin,
  phoneSignIn,
  phoneStart,
  rememberPasskeyHere,
  rememberSignedInHere,
  signedInHere,
  signupEmailCheck,
  signupEmailCode,
  thisBrowserName,
  type SignedIn,
} from './doorApi'

// Door.tsx — B61.26: the web's one door (REFERENCE Pocket Live, the phone's `su` steps, one question per page).
//
//   1. "What’s your phone number?" with the country picker, one field, one button. Above it, "Sign in with a passkey",
//      offered first to anyone who has signed in on this browser before. It is the only way in: Google sign-in is gone
//      (B61.29).
//   2. The code: six boxes; a paste or the browser's fill from the text lands in all six; "Send again" after 30 seconds.
//      In Sandbox the code is on the screen, under the Sandbox label.
//   3. A known number: the passcode. A new number: choose a passcode, typed twice, then sign-up's steps (SignUp.tsx).
//   4. After a sign-in without a passkey: "Sign in faster next time" offers to make one here, and can be skipped.
//
// B57.184 — drawn as Pocket Live's `su0`, `su1`, `su2` and `lock`: Back and the Sandbox label across the top, the question
// in the display face at 30 with its lead close under it, the country picker as a globe and the calling code, the code's and
// the passcode's boxes centred, and the Sandbox code in a note.
//
// B61.160 — the first screen offers two choices, "Sign up" and "Log in" (Nick, 29 Nov). Log in is the phone number, the
// code and the passcode (or the passkey), as above. Sign up asks the person's real name and email first, then the phone
// number, its code and a passcode chosen twice, and then proves the email with a code mailed to it (in Sandbox, on the
// screen) before sign-up's steps, which start with the name.
//
// B57.252 — Sign up's steps drawn as Pocket's su steps and P1: the step bar under the top ("Step n of 6", a bar a step,
// tangerine once reached), and the other way in as the second choice under the main button, as P1's "Sign in instead":
// "Log in instead" on Sign up's first question, "Sign up instead" on Log in's phone number.
//
// There is no password anywhere: the passcode is six numeric digits, masked, and it is the only secret typed here.
// Every refusal is Lens's own sentence (relayed by the BFF), which says what to do next.

/** The country picker: each country sign-up offers, and its calling code. */
export const PHONE_COUNTRIES: readonly (readonly [string, string, string])[] = [
  ['GB', 'United Kingdom', '44'], ['US', 'United States', '1'], ['AU', 'Australia', '61'], ['AT', 'Austria', '43'],
  ['BE', 'Belgium', '32'], ['BR', 'Brazil', '55'], ['BG', 'Bulgaria', '359'], ['CA', 'Canada', '1'], ['HR', 'Croatia', '385'],
  ['CY', 'Cyprus', '357'], ['CZ', 'Czechia', '420'], ['DK', 'Denmark', '45'], ['EE', 'Estonia', '372'], ['FI', 'Finland', '358'],
  ['FR', 'France', '33'], ['DE', 'Germany', '49'], ['GR', 'Greece', '30'], ['HU', 'Hungary', '36'], ['IS', 'Iceland', '354'],
  ['IN', 'India', '91'], ['IE', 'Ireland', '353'], ['IL', 'Israel', '972'], ['IT', 'Italy', '39'], ['JP', 'Japan', '81'],
  ['LV', 'Latvia', '371'], ['LI', 'Liechtenstein', '423'], ['LT', 'Lithuania', '370'], ['LU', 'Luxembourg', '352'],
  ['MT', 'Malta', '356'], ['MX', 'Mexico', '52'], ['MD', 'Moldova', '373'], ['NL', 'Netherlands', '31'],
  ['NZ', 'New Zealand', '64'], ['NO', 'Norway', '47'], ['PL', 'Poland', '48'], ['PT', 'Portugal', '351'], ['RO', 'Romania', '40'],
  ['SG', 'Singapore', '65'], ['SK', 'Slovakia', '421'], ['SI', 'Slovenia', '386'], ['ZA', 'South Africa', '27'],
  ['ES', 'Spain', '34'], ['SE', 'Sweden', '46'], ['CH', 'Switzerland', '41'], ['AE', 'United Arab Emirates', '971'],
]

/** The door's words (Pocket Live's texts.json, the phone's su0 to su2 and lock; the rest are listed on the PR). */
export const DOOR_WORDS = {
  doorTitle: 'Welcome to Talyvor',
  doorLead: 'New here? Sign up. Have an account? Log in.',
  signUp: 'Sign up',
  logIn: 'Log in',
  nameTitle: 'What’s your name?',
  nameLead: 'Your full name, as it is on your ID.',
  nameLabel: 'Your full name',
  nameNeeded: 'Type your full name.',
  emailTitle: 'What’s your email?',
  emailLead: 'We email you a code to check it’s yours.',
  emailLabel: 'Your email',
  emailNeeded: 'Type your email address.',
  emailCodeTitle: 'Check your email',
  emailSentTo: (email: string) => `We sent a code to ${email}.`,
  sandboxEmailCode: (code: string) => `In Sandbox no email is sent. Your code is ${code.slice(0, 3)} ${code.slice(3)}.`,
  passkey: 'Sign in with a passkey',
  phoneTitle: 'What’s your phone number?',
  phoneLead: 'We text you a code to check it’s yours.',
  phoneLabel: 'Your phone number',
  phoneExample: '7700 900456',
  country: 'Country',
  phoneNeeded: 'Type your phone number.',
  codeTitle: 'Enter the code',
  sentTo: (shown: string) => `We sent it to ${shown}.`,
  sandboxCode: (code: string) => `In Sandbox no text is sent. Your code is ${code.slice(0, 3)} ${code.slice(3)}.`,
  sendAgain: 'Send again',
  sendAgainIn: (s: number) => `You can ask for a new code in ${s} seconds.`,
  sentAgain: 'A new code is on its way.',
  back: 'Back',
  passcodeTitle: 'Enter your passcode',
  chooseTitle: 'Choose a passcode',
  chooseLead: '6 digits. You type it each time you sign in to Talyvor.',
  againTitle: 'Type it again',
  againLead: 'The same 6 digits, to be sure.',
  different: 'Those two were not the same. Choose a passcode again.',
  fasterTitle: 'Sign in faster next time',
  fasterLead: 'Make a passkey on this browser. Next time Face ID, Touch ID or this device’s PIN signs you in, with no code.',
  makePasskey: 'Make a passkey',
  notNow: 'Not now',
  stepOf: (n: number, of: number) => `Step ${n} of ${of}`,
  logInInstead: 'Log in instead',
  signUpInstead: 'Sign up instead',
} as const

/** The digits a box can hold: everything else typed or pasted is dropped. */
export const digitsOf = (s: string) => s.replace(/\D/g, '')

/**
 * Six boxes for a code or the passcode. A paste, or the browser's fill from the text into the first box, lands in all
 * six; typing moves on a box, Backspace moves back. The passcode's boxes are masked. Six digits send at once.
 */
export function DigitBoxes({ label, masked = false, oneTimeCode = false, disabled = false, onDone, resetKey }: {
  label: string
  masked?: boolean
  oneTimeCode?: boolean
  disabled?: boolean
  onDone: (digits: string) => void
  /** A new value clears the boxes (after a refusal) and puts the cursor in the first. */
  resetKey?: unknown
}) {
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', ''])
  const boxes = useRef<Array<HTMLInputElement | null>>([])
  useEffect(() => {
    setDigits(['', '', '', '', '', ''])
    boxes.current[0]?.focus()
  }, [resetKey])
  const put = (from: number, typed: string) => {
    const got = digitsOf(typed)
    if (!got) return
    const next = [...digits]
    // More than one digit is a paste or the browser's fill: it starts at the first box when it is a whole code.
    const start = got.length >= 6 ? 0 : from
    for (let i = 0; i < got.length && start + i < 6; i++) next[start + i] = got[i]
    setDigits(next)
    const filled = next.findIndex((d) => d === '')
    boxes.current[filled === -1 ? 5 : filled]?.focus()
    if (filled === -1) onDone(next.join(''))
  }
  return (
    <div role="group" aria-label={label} className="grid w-full max-w-xs grid-cols-6 gap-2 justify-self-center">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            boxes.current[i] = el
          }}
          aria-label={`${label}, digit ${i + 1} of 6`}
          type={masked ? 'password' : 'text'}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={oneTimeCode && i === 0 ? 'one-time-code' : 'off'}
          maxLength={i === 0 && oneTimeCode ? 6 : 1}
          value={d}
          disabled={disabled}
          className={cn(
            'h-12 w-full min-w-0 rounded-control bg-page text-center font-figure text-title font-semibold text-ink shadow-edge',
            'transition-colors duration-200 hover:border-rule-strong disabled:cursor-not-allowed disabled:opacity-50',
            pocketFocusRing,
          )}
          onChange={(e) => {
            const v = e.target.value
            if (v === '') {
              const next = [...digits]
              next[i] = ''
              setDigits(next)
              return
            }
            put(i, v)
          }}
          onFocus={(e) => e.target.select()}
          onPaste={(e) => {
            e.preventDefault()
            put(i, e.clipboardData.getData('text'))
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !digits[i] && i > 0) {
              const next = [...digits]
              next[i - 1] = ''
              setDigits(next)
              boxes.current[i - 1]?.focus()
            }
          }}
        />
      ))}
    </div>
  )
}

/** A refusal, in Lens's words. */
export function Said({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="flex items-center gap-1.5 text-body text-danger">
      <Icon name="x" size={16} />
      {children}
    </p>
  )
}

/** Pocket Live's .q: the page's one question, in the display face at 30, with its lead line close under it. */
function Question({ title, lead }: { title: React.ReactNode; lead?: React.ReactNode }) {
  return (
    <div className="mt-2 grid gap-1">
      <h1 className="font-display text-pocket-question text-ink">{title}</h1>
      {lead ? <p className="text-reading text-ink-2">{lead}</p> : null}
    </div>
  )
}

/** Pocket Live's .note: a line on the cloud, with its icon. */
export function Note({ icon, children }: { icon: React.ComponentProps<typeof Icon>['name']; children: React.ReactNode }) {
  return (
    <p data-door-note className="flex w-full items-start gap-2.5 rounded-control bg-cloud px-3.5 py-3 text-body text-ink-2">
      <Icon name={icon} size={18} className="mt-px shrink-0" />
      <span>{children}</span>
    </p>
  )
}

/** The top of every step, as the phone's flow draws it: Back (from the second question on) and the logo on the left,
 *  the Sandbox label on the right once the door knows it is Sandbox. */
function DoorTop({ onBack, sandbox }: { onBack?: () => void; sandbox: boolean }) {
  return (
    <div data-testid="door-top" className="flex w-full items-center justify-between gap-3 justify-self-stretch">
      <div className="flex items-center gap-2">
        {onBack ? (
          <button
            type="button"
            aria-label={DOOR_WORDS.back}
            onClick={onBack}
            className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-pill bg-cloud text-ink transition-colors duration-200 hover:bg-cloud-2', pocketFocusRing)}
          >
            <Icon name="back" size={20} />
          </button>
        ) : null}
        <a href="/marketing" aria-label="Talyvor website" className={cn('rounded-control', pocketFocusRing)}>
          <Logo width={144} />
        </a>
      </div>
      {sandbox ? <StatusLabel legend="sandbox" /> : null}
    </div>
  )
}

/** The country picker's face, as Pocket Live draws it: a globe and the calling code, the browser's own list under it. */
export function CountryPicker({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const calling = (PHONE_COUNTRIES.find(([c]) => c === value) ?? PHONE_COUNTRIES[0])[2]
  return (
    <span
      className={cn(
        'relative flex h-11.5 w-24 shrink-0 items-center gap-2 rounded-control bg-page px-3.5 text-ink shadow-edge',
        'focus-within:outline focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-tangerine',
      )}
    >
      <span data-testid="door-country" className="flex items-center gap-2 font-figure text-reading font-semibold">
        <Icon name="globe" size={16} />
        {`+${calling}`}
      </span>
      <select
        aria-label={DOOR_WORDS.country}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
      >
        {PHONE_COUNTRIES.map(([code, name, calling]) => (
          <option key={code} value={code}>
            {`${name} +${calling}`}
          </option>
        ))}
      </select>
    </span>
  )
}

/** B57.252 — Sign up's steps at the door, in order; "Type it again" is the passcode's step still. */
const SIGNUP_DOOR_STEPS = ['name', 'email', 'phone', 'code', 'choose', 'emailCode'] as const

/** P1's step bar: a bar a step, tangerine once reached, then "Step n of 6". */
function DoorSteps({ at }: { at: number }) {
  const of = SIGNUP_DOOR_STEPS.length
  return (
    <p data-testid="door-steps" className="flex items-center gap-1.5 text-body font-semibold text-ink-2">
      {SIGNUP_DOOR_STEPS.map((s, i) => (
        <span key={s} aria-hidden="true" data-step-bar={i < at ? 'reached' : 'ahead'} className={cn('h-1.5 w-7 rounded-pill', i < at ? 'bg-tangerine' : 'bg-cloud-2')} />
      ))}
      <span className="ml-2.5">{DOOR_WORDS.stepOf(at, of)}</span>
    </p>
  )
}

/** P1's second choice under the main button: text, the other way in. */
function OtherWay({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('justify-self-center rounded-control px-3 py-2.5 text-reading font-semibold text-ink transition-colors duration-200 hover:text-ink-2', pocketFocusRing)}
    >
      {children}
    </button>
  )
}

const sentence = (err: unknown) => (err instanceof Error && err.message ? err.message : DOOR_FAILED)

type Step =
  | { at: 'door' }
  | { at: 'name' }
  | { at: 'email' }
  | { at: 'phone' }
  | { at: 'code'; phone: string; shown: string; sandboxCode?: string; sentAt: number }
  | { at: 'passcode'; check: string }
  | { at: 'choose'; check: string }
  | { at: 'again'; check: string; first: string }
  | { at: 'faster'; passcode: string }
  | { at: 'emailCode'; email: string; sandboxCode?: string; sentAt: number }

/** An address as far as the door can tell: something, an @, something with a dot. Lens and the BFF decide the rest. */
const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())

/** Seconds before "Send again" is offered. */
const SEND_AGAIN_AFTER = 30

export interface DoorProps {
  /** Where a sign-in lands: the page the person was trying to reach, or Home. */
  returnTo?: string
  /** What the door shows under its button, for a stranger (the access line on /signup). */
  foot?: React.ReactNode
  /** B61.160 — where the door opens: its two choices, or /signin's Log in (today's flow, with Back to the choices). */
  start?: 'door' | 'login'
}

/** The door, drawn in the auth card (Entry.tsx's EntryFrame, or AuthGate's card in place). */
export function Door({ returnTo, foot, start = 'door' }: DoorProps) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [step, setStep] = useState<Step>(start === 'login' ? { at: 'phone' } : { at: 'door' })
  /** B61.160 — which way the person took at the door; Sign up's name and email, and whether its session is open. */
  const [way, setWay] = useState<'signup' | 'login'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [joined, setJoined] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [tries, setTries] = useState(0)
  const [dial, setDial] = useState('GB')
  const [national, setNational] = useState('')
  const [canKey, setCanKey] = useState(false)
  /** Whether Lens said this door is Sandbox (the code's answer), so the label stays across the top from then on. */
  const [sandbox, setSandbox] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => setCanKey(passkeysSupported()), [])
  useEffect(() => {
    if (step.at !== 'code' && step.at !== 'emailCode') return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [step.at])

  const go = (next: Step) => {
    setSaid(null)
    setStep(next)
  }
  /** Runs one call to the door; a refusal is shown in Lens's words and, when the check has ended, starts again. */
  const run = async (call: () => Promise<void>) => {
    setBusy(true)
    setSaid(null)
    try {
      await call()
    } catch (err) {
      if (err instanceof DoorError && err.reason === 'ticket_ended') setStep({ at: 'phone' })
      setSaid(sentence(err))
      setTries((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }
  /** Signed in: the session is new, so nothing read before it is kept, and the person goes where they were going. An
   *  assistant's Connect page (/oauth/) is the BFF's, not the app's, so it is a page load. */
  const land = async (to: string) => {
    if (to.startsWith('/oauth/')) {
      doorNav.leave(to)
      return
    }
    navigate(to, { replace: true })
    await qc.resetQueries()
  }
  /** B61.160 — Sign up's email code, mailed (or in Sandbox shown here) once the sign-up session is open. A failure stays
   *  on the step, with Send again at once. */
  const sendEmailCode = (to: string) =>
    run(async () => {
      setStep({ at: 'emailCode', email: to.trim(), sentAt: 0 })
      const sent = await signupEmailCode(to)
      setSandbox((was) => was || sent.sandbox)
      setStep({ at: 'emailCode', email: sent.email, sandboxCode: sent.sandbox ? sent.sandbox_code : undefined, sentAt: Date.now() })
      setNow(Date.now())
    })
  const signedIn = async (got: SignedIn, passcode?: string) => {
    rememberSignedInHere()
    if (got.signup_unfinished) {
      holdPasscode(passcode)
      if (way === 'signup') {
        setJoined(true)
        await sendEmailCode(email)
        return
      }
      await land('/signup')
    } else if (passcode && canKey && !passkeyHere()) {
      go({ at: 'faster', passcode })
    } else {
      // B61.128 — section 15: the app opens after the passcode or the passkey.
      playSound('unlock')
      await land(returnTo ?? '/')
    }
  }

  const phone = `+${(PHONE_COUNTRIES.find(([c]) => c === dial) ?? PHONE_COUNTRIES[0])[2]}${digitsOf(national).replace(/^0+/, '')}`
  const shown = `+${(PHONE_COUNTRIES.find(([c]) => c === dial) ?? PHONE_COUNTRIES[0])[2]} ${national.trim().replace(/^0+/, '')}`
  const sendCode = () =>
    run(async () => {
      const started = await phoneStart(phone)
      setSandbox(started.sandbox === true)
      go({ at: 'code', phone, shown, sandboxCode: started.sandbox ? started.sandbox_code : undefined, sentAt: Date.now() })
      setNow(Date.now())
    })

  const finishWith = (check: string, passcode: string, join: boolean) =>
    run(async () => {
      await signedIn(await (join ? phoneJoin(check, passcode) : phoneSignIn(check, passcode)), passcode)
    })


  /** Where Sign up is in its steps, for the step bar; nothing on Log in, the door or "Sign in faster". */
  const signupAt = SIGNUP_DOOR_STEPS.indexOf((step.at === 'again' ? 'choose' : step.at) as (typeof SIGNUP_DOOR_STEPS)[number]) + 1
  const steps = way === 'signup' && signupAt > 0 ? <DoorSteps at={signupAt} /> : null

  if (step.at === 'door') {
    const keyFirst = canKey && signedInHere()
    return (
      <>
        <DoorTop sandbox={sandbox} />
        <Question title={DOOR_WORDS.doorTitle} lead={DOOR_WORDS.doorLead} />
        <div className="mt-2 grid w-full gap-3">
          <Button
            variant={keyFirst ? 'outline' : 'primary'}
            size="lg"
            className="w-full"
            onClick={() => {
              setWay('signup')
              go({ at: 'name' })
            }}
          >
            {DOOR_WORDS.signUp}
          </Button>
          <Button
            variant={keyFirst ? 'primary' : 'outline'}
            size="lg"
            className="w-full"
            onClick={() => {
              setWay('login')
              go({ at: 'phone' })
            }}
          >
            {DOOR_WORDS.logIn}
          </Button>
        </div>
        {foot}
      </>
    )
  }

  if (step.at === 'name' || step.at === 'email') {
    const asking = step.at === 'name'
    const value = asking ? name : email
    const ready = asking ? name.trim() !== '' : looksLikeEmail(email)
    return (
      <>
        <DoorTop sandbox={sandbox} onBack={() => go(asking ? { at: 'door' } : { at: 'name' })} />
        {steps}
        <form
          noValidate
          className="grid w-full gap-3.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (!ready) return
            if (asking) go({ at: 'email' })
            // Once the sign-up session is open, a changed email gets its code straight away.
            else if (joined) void sendEmailCode(email)
            else go({ at: 'phone' })
          }}
        >
          <Question title={asking ? DOOR_WORDS.nameTitle : DOOR_WORDS.emailTitle} lead={asking ? DOOR_WORDS.nameLead : DOOR_WORDS.emailLead} />
          <label htmlFor={`door-${step.at}`} className="sr-only">
            {asking ? DOOR_WORDS.nameLabel : DOOR_WORDS.emailLabel}
          </label>
          <Input
            key={step.at}
            id={`door-${step.at}`}
            type={asking ? 'text' : 'email'}
            inputMode={asking ? 'text' : 'email'}
            autoComplete={asking ? 'name' : 'email'}
            autoFocus
            value={value}
            maxLength={asking ? 200 : 254}
            onChange={(e) => (asking ? setName(e.target.value) : setEmail(e.target.value))}
          />
          {said ? <Said>{said}</Said> : null}
          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={busy}
            disabledReason={ready ? undefined : asking ? DOOR_WORDS.nameNeeded : DOOR_WORDS.emailNeeded}
          >
            {busy ? 'Sending…' : 'Continue'}
          </Button>
          {asking ? (
            <OtherWay
              onClick={() => {
                setWay('login')
                go({ at: 'phone' })
              }}
            >
              {DOOR_WORDS.logInInstead}
            </OtherWay>
          ) : null}
        </form>
      </>
    )
  }

  if (step.at === 'emailCode') {
    const wait = step.sentAt === 0 ? 0 : Math.max(0, SEND_AGAIN_AFTER - Math.floor((now - step.sentAt) / 1000))
    return (
      <>
        <DoorTop sandbox={sandbox} onBack={() => go({ at: 'email' })} />
        {steps}
        <Question title={DOOR_WORDS.emailCodeTitle} lead={DOOR_WORDS.emailSentTo(step.email)} />
        <DigitBoxes
          label="The email code"
          oneTimeCode
          disabled={busy}
          resetKey={tries}
          onDone={(code) =>
            run(async () => {
              await signupEmailCheck(step.email, code)
              holdSignupName(name.trim())
              await land('/signup')
            })
          }
        />
        {step.sandboxCode ? <Note icon="message">{DOOR_WORDS.sandboxEmailCode(step.sandboxCode)}</Note> : null}
        {said ? <Said>{said}</Said> : null}
        <div className="grid w-full justify-items-center">
          <Button
            variant="outline"
            disabled={busy}
            disabledReason={wait > 0 ? DOOR_WORDS.sendAgainIn(wait) : undefined}
            onClick={() => void sendEmailCode(step.email)}
          >
            {DOOR_WORDS.sendAgain}
          </Button>
        </div>
      </>
    )
  }

  if (step.at === 'code') {
    const wait = Math.max(0, SEND_AGAIN_AFTER - Math.floor((now - step.sentAt) / 1000))
    return (
      <>
        <DoorTop sandbox={sandbox} onBack={() => go({ at: 'phone' })} />
        {steps}
        <Question title={DOOR_WORDS.codeTitle} lead={DOOR_WORDS.sentTo(step.shown)} />
        <DigitBoxes
          label="The code"
          oneTimeCode
          disabled={busy}
          resetKey={tries}
          onDone={(code) =>
            run(async () => {
              const checked = await phoneFinish(step.phone, code)
              go(checked.has_person ? { at: 'passcode', check: checked.check } : { at: 'choose', check: checked.check })
            })
          }
        />
        {step.sandboxCode ? <Note icon="message">{DOOR_WORDS.sandboxCode(step.sandboxCode)}</Note> : null}
        {said ? <Said>{said}</Said> : null}
        <div className="grid w-full justify-items-center">
          <Button
            variant="outline"
            disabled={busy}
            disabledReason={wait > 0 ? DOOR_WORDS.sendAgainIn(wait) : undefined}
            onClick={() =>
              run(async () => {
                const started = await phoneStart(step.phone)
                setStep({ ...step, sandboxCode: started.sandbox ? started.sandbox_code : undefined, sentAt: Date.now() })
                setNow(Date.now())
                setSaid(null)
              })
            }
          >
            {DOOR_WORDS.sendAgain}
          </Button>
        </div>
      </>
    )
  }

  if (step.at === 'passcode' || step.at === 'choose' || step.at === 'again') {
    const words =
      step.at === 'passcode'
        ? { title: DOOR_WORDS.passcodeTitle, lead: null }
        : step.at === 'choose'
          ? { title: DOOR_WORDS.chooseTitle, lead: DOOR_WORDS.chooseLead }
          : { title: DOOR_WORDS.againTitle, lead: DOOR_WORDS.againLead }
    // Back from "Type it again" is the passcode chosen again; from the others it is the phone number, as a check is used once.
    const back = step.at === 'again' ? () => go({ at: 'choose', check: step.check }) : () => go({ at: 'phone' })
    return (
      <>
        <DoorTop sandbox={sandbox} onBack={back} />
        {steps}
        <Question title={words.title} lead={words.lead} />
        <DigitBoxes
          key={step.at}
          label="Passcode"
          masked
          disabled={busy}
          resetKey={tries}
          onDone={(digits) => {
            if (step.at === 'passcode') void finishWith(step.check, digits, false)
            else if (step.at === 'choose') go({ at: 'again', check: step.check, first: digits })
            else if (digits !== step.first) {
              setStep({ at: 'choose', check: step.check })
              setSaid(DOOR_WORDS.different)
            } else
              void run(async () => {
                try {
                  await signedIn(await phoneJoin(step.check, digits), digits)
                } catch (err) {
                  // A passcode Lens will not take is chosen again; anything else stays on this step.
                  if (err instanceof DoorError && err.reason === 'weak_passcode') setStep({ at: 'choose', check: step.check })
                  throw err
                }
              })
          }}
        />
        {said ? <Said>{said}</Said> : null}
      </>
    )
  }

  if (step.at === 'faster') {
    return (
      <>
        <DoorTop sandbox={sandbox} />
        <Question title={DOOR_WORDS.fasterTitle} lead={DOOR_WORDS.fasterLead} />
        {said ? <Said>{said}</Said> : null}
        <Button
          size="lg"
          className="w-full"
          icon={<Icon name="key" size={18} />}
          disabled={busy}
          onClick={() =>
            run(async () => {
              await makeSignInKey(thisBrowserName(), step.passcode)
              rememberPasskeyHere()
              await land(returnTo ?? '/')
            })
          }
        >
          {busy ? 'Saving…' : DOOR_WORDS.makePasskey}
        </Button>
        <Button variant="outline" size="lg" className="w-full" disabled={busy} onClick={() => void land(returnTo ?? '/')}>
          {DOOR_WORDS.notNow}
        </Button>
      </>
    )
  }

  // The phone number: one field and one button. The passkey is the main action once this browser has signed in. B61.160:
  // Back is the door, or on Sign up its email; Sign up offers no passkey sign-in, as it has none yet.
  const keyFirst = way === 'login' && canKey && signedInHere()
  return (
    <>
      <DoorTop sandbox={sandbox} onBack={() => go(way === 'signup' ? { at: 'email' } : { at: 'door' })} />
        {steps}
      {canKey && way === 'login' ? (
        <Button
          variant={keyFirst ? 'primary' : 'outline'}
          size="lg"
          className="mt-4 w-full"
          icon={<Icon name="key" size={18} />}
          disabled={busy}
          onClick={() =>
            run(async () => {
              const got = await passkeySignIn()
              rememberPasskeyHere()
              await signedIn(got)
            })
          }
        >
          {DOOR_WORDS.passkey}
        </Button>
      ) : null}
      <form
        noValidate
        className="grid w-full gap-3.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (digitsOf(national)) void sendCode()
        }}
      >
        <Question title={DOOR_WORDS.phoneTitle} lead={DOOR_WORDS.phoneLead} />
        <div className="grid gap-1.5">
          <label htmlFor="door-phone" className="sr-only">
            {DOOR_WORDS.phoneLabel}
          </label>
          <div className="flex gap-2">
            <CountryPicker value={dial} onChange={setDial} />
            <Input
              id="door-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              value={national}
              maxLength={20}
              placeholder={dial === 'GB' ? DOOR_WORDS.phoneExample : undefined}
              onChange={(e) => setNational(e.target.value)}
              className="flex-1"
            />
          </div>
        </div>
        {said ? <Said>{said}</Said> : null}
        <Button
          type="submit"
          variant={keyFirst ? 'outline' : 'primary'}
          size="lg"
          className="w-full"
          disabled={busy}
          disabledReason={digitsOf(national) ? undefined : DOOR_WORDS.phoneNeeded}
        >
          {busy ? 'Sending…' : 'Continue'}
        </Button>
        {way === 'login' ? (
          <OtherWay
            onClick={() => {
              setWay('signup')
              go({ at: 'name' })
            }}
          >
            {DOOR_WORDS.signUpInstead}
          </OtherWay>
        ) : null}
      </form>
      {foot}
    </>
  )
}
