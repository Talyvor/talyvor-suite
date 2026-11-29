import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { cn, inlineLink } from '@talyvor/ui'
import { Icon, type IconName, RoomBadge, Row, pocketFocusRing } from '@talyvor/ui/pocket'
import { neededLevel, rank, useVerification } from './IdentityChecks'
import {
  type MoneyKind,
  type WorkspaceAccount,
  type WorkspaceTerms,
  ACCOUNT_KEY,
  AgentBankError,
  TERMS_KEY,
  agentBankApi,
  readWorkspaceAccount,
} from './agentBankApi'

// MoneySteps.tsx — B61.138: before any money form, every step still missing, together, each with its link. Lens's own
// readiness: the identity check (an account moves no money until it reaches the level its type needs, Lens B61.52) and
// the terms of each capability the panel's money uses (Lens B30.9). A read that fails or is still in flight names no
// step, so the form is never blocked on a guess; Lens still refuses, and a refusal names its step the same way.

/** The money panels, by what their money uses. */
export type MoneyPanel = 'add' | 'withdraw' | 'pay' | 'open' | 'agent'

export interface MoneyStep {
  key: string
  /** The step, as its link reads. */
  text: string
  to: string
}

/** The capabilities whose terms a panel's money is asked for: the account it moves (its currency's, or every kind the
 *  account holds), and for money leaving Talyvor the payments out. */
export function capabilitiesFor(panel: MoneyPanel, kind: MoneyKind, currency?: string): string[] {
  const held = currency
    ? [currency === 'USDC' ? 'stablecoins' : 'currency_accounts']
    : kind === 'fiat'
      ? ['currency_accounts']
      : kind === 'stablecoin'
        ? ['stablecoins']
        : ['currency_accounts', 'stablecoins']
  return panel === 'withdraw' || panel === 'pay' ? [...held, 'payments_out'] : held
}

/** A capability's name as the account reads it: no USDC on a Fiat only account, no pounds on a Stablecoin one. */
export function termsName(name: string, kind: MoneyKind | undefined): string {
  if (kind === 'fiat') return name.replace(/, ([^,]+) and USDC\b/, ' and $1').replace(/ and USDC\b/, '')
  if (kind === 'stablecoin') return name.replace('pounds, euros, dollars and USDC', 'USDC')
  return name
}

export const termsStep = (t: Pick<WorkspaceTerms, 'capability' | 'name'>, kind: MoneyKind | undefined): MoneyStep => ({
  key: `terms-${t.capability}`,
  text: `Accept the terms for ${termsName(t.name, kind)}`,
  to: `/settings/terms?capability=${encodeURIComponent(t.capability)}`,
})

const identityStep = (account: WorkspaceAccount | null): MoneyStep => ({
  key: 'identity',
  text: account?.account_type === 'business' ? 'Confirm who you are and your company' : 'Confirm who you are',
  to: '/signup/confirm',
})

function useReadiness() {
  // The account as the screen around the panel reads it, never asked again on mount: a failed read asked again here
  // would put that screen back to Reading… and take the panel away with it, over and over.
  const read = useQuery({ queryKey: ACCOUNT_KEY, queryFn: readWorkspaceAccount, staleTime: 60_000, retry: false, retryOnMount: false })
  const account = read.data ?? null
  const verification = useVerification()
  const terms = useQuery({ queryKey: TERMS_KEY, queryFn: agentBankApi.terms, retry: false })
  return { account, verification, terms: terms.data?.terms ?? [] }
}

/** Every step still missing before this panel's money can move, in the order they are done, and whether any is. */
export function useMoneySteps(panel: MoneyPanel, currency?: string): { steps: MoneyStep[]; missing: boolean } {
  const { account, verification, terms } = useReadiness()
  if (!account) return { steps: [], missing: false }
  const steps: MoneyStep[] = []
  const level = verification.isSuccess ? rank(verification.data.level) : -1
  if (verification.isSuccess && level < neededLevel(account.account_type)) steps.push(identityStep(account))
  const asked = capabilitiesFor(panel, account.money_kind, currency)
  for (const t of terms) if (asked.includes(t.capability) && !t.accepted) steps.push(termsStep(t, account.money_kind))
  return { steps, missing: steps.length > 0 }
}

/** The reason a panel's Continue is off while a step is missing. */
export const STEPS_FIRST = 'Finish the steps above first.'

/** A step's icon: the person for the identity check, the document for a capability's terms. */
const stepIcon = (s: MoneyStep): IconName => (s.key === 'identity' ? 'user' : 'doc')

/** The steps, each its own link, in place of the form. B57.233 — in Pocket: each step is one of pocket.css's .li rows,
 *  the whole row its link, the step's icon on its tile, a chevron at the end and a hairline between them. */
export function MoneySteps({ steps }: { steps: MoneyStep[] }) {
  return (
    <div className="grid gap-1.5" data-testid="money-steps">
      <p className="text-reading font-semibold text-ink">Before you can move money</p>
      <ul className="divide-y divide-line">
        {steps.map((s) => (
          <li key={s.key} data-testid={`money-step-${s.key}`}>
            <Link to={s.to} className={cn('block rounded-control', pocketFocusRing)}>
              <Row
                className="border-t-0"
                leading={<RoomBadge icon={<Icon name={stepIcon(s)} />} />}
                title={s.text}
                action={<Icon name="chev" size={16} className="text-ink-3" />}
              />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The step a refusal names: Lens's identity sentence, or a capability's terms by its name; null for any other. */
export function refusalStep(err: unknown, terms: readonly WorkspaceTerms[], account: WorkspaceAccount | null): MoneyStep | null {
  if (!(err instanceof AgentBankError) || err.status >= 500) return null
  const sentence = err.sentence.replace(/^economy: (spending: )?/, '')
  if (/^confirm who you are to move money/i.test(sentence)) return identityStep(account)
  const named = /^(.+?) needs its terms accepted/.exec(sentence)?.[1]
  if (!named) return null
  const t = terms.find((x) => x.name === named)
  return t
    ? termsStep(t, account?.money_kind)
    : { key: 'terms', text: `Accept the terms for ${termsName(named, account?.money_kind)}`, to: '/settings/terms' }
}

/** A refusal's words: the step it names with its link, then "then try again"; otherwise the panel's own words. */
export function RefusalWords({ error, fallback }: { error: unknown; fallback: React.ReactNode }) {
  const { account, terms } = useReadiness()
  const step = refusalStep(error, terms, account)
  if (!step) return <>{fallback}</>
  return (
    <span data-testid="refusal-step">
      <Link className={cn(inlineLink, 'font-semibold')} to={step.to}>
        {step.text}
      </Link>
      , then try again.
    </span>
  )
}
