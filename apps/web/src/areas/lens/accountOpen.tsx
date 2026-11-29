import { useQuery } from '@tanstack/react-query'
import { type ChipTone } from '@talyvor/ui/pocket'
import { neededLevel, rank, stateOf, useVerification } from './IdentityChecks'
import { type MoneyStep, capabilitiesFor, termsStep } from './MoneySteps'
import { type CheckReturn, TERMS_KEY, agentBankApi, useAccount } from './agentBankApi'

// accountOpen.tsx — B61.140: whether the account can move money, read once for Home and Settings, Verification. The
// identity check is said in the words of its next step (IdentityChecks' stateOf), so Home and Verification never say
// it two ways; once it passes, the terms the account's money needs (Lens B30.9) are the steps still left, each with its
// link, as the money panels list them (B61.138's MoneySteps). "Your account is open" is said only when Lens answered
// and nothing is left.

export interface AccountOpen {
  /** false until the account and its checks are read */
  known: boolean
  /** the identity check has reached the level the account's type needs */
  confirmed: boolean
  /** the next check's status, while it has not passed */
  identity: { text: string; tone: ChipTone } | null
  /** what is still left once the check passed */
  steps: MoneyStep[]
  /** nothing keeps money from moving */
  open: boolean
  /** the terms could not be read: no step is named on a guess, and the account is not said to be open */
  error: unknown
}

const UNKNOWN: AccountOpen = { known: false, confirmed: false, identity: null, steps: [], open: false, error: null }

export function useAccountOpen(returnTo?: CheckReturn): AccountOpen {
  const { account } = useAccount()
  const v = useVerification(returnTo)
  const level = v.isSuccess ? rank(v.data.level) : -1
  const confirmed = account !== null && level >= neededLevel(account.account_type)
  // the terms are asked only once the check passed: until then the check is the step
  const terms = useQuery({ queryKey: TERMS_KEY, queryFn: agentBankApi.terms, retry: false, enabled: confirmed })
  if (!account || !v.isSuccess || level < 0) return UNKNOWN
  if (!confirmed) return { ...UNKNOWN, known: true, identity: stateOf(v.data, level + 1) }
  if (terms.isError) return { ...UNKNOWN, known: true, confirmed, error: terms.error }
  // every money the account moves: what it holds, and paying out (the Pay panel's terms)
  const asked = capabilitiesFor('pay', account.money_kind)
  const steps = (terms.data?.terms ?? []).filter((t) => asked.includes(t.capability) && !t.accepted).map((t) => termsStep(t, account.money_kind))
  return { known: true, confirmed, identity: null, steps, open: terms.isSuccess && steps.length === 0, error: null }
}
