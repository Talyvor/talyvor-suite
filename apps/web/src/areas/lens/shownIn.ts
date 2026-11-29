import { useQuery } from '@tanstack/react-query'
import { accountCurrency } from './Budgets'
import { MONEY_ACCOUNTS_KEY } from './Invoices'
import { agentBankApi } from './agentBankApi'
import { type Fiat, FX_KEY, fetchFX, minorIn, rateIn, useFiatChoice } from './money'

// shownIn.ts — B61.145: the one currency Home and Spending add their figures up in. The owner's "Show amounts in"
// (Settings) when they chose one, else the account's own currency (Budgets' accountCurrency), so a Euro account reads
// in euros and never in dollars by default. Another currency is converted at the ECB's rates (the BFF's /api/fx); a rate
// that cannot be read leaves each figure in its own currency, never a guess.

/** "in euros": the currency a converted figure is in, as Settings names it. */
export const SHOWN_WORD: Record<Fiat, string> = { USD: 'US dollars', GBP: 'pounds', EUR: 'euros' }

export interface ShownIn {
  fiat: Fiat
  /** Whether the owner chose `fiat` or an account holds it; until then nothing is converted. */
  known: boolean
  /** An amount as minor units of `fiat`, or null when the rate it needs is not read. */
  minor: (minor: number, currency: string) => number | null
  /** The figure to draw: in `fiat` when it converts, else in its own currency. */
  figure: (minor: number, currency: string) => { minor: number; currency: string }
  reading: boolean
}

/** `currencies`: those the screen holds amounts in, so the day's rates are read only when one is not `fiat`. */
export function useShownIn(currencies: readonly string[]): ShownIn {
  const choice = useFiatChoice()
  const accounts = useQuery({ queryKey: MONEY_ACCOUNTS_KEY, queryFn: agentBankApi.moneyAccounts, enabled: choice === null })
  const held = (accounts.data?.accounts ?? []).filter((a) => a.status !== 'closed')
  const fiat = choice ?? (accountCurrency(held) as Fiat)
  // Before the owner chooses and while no account names its currency, nothing is converted: each figure keeps its own.
  const known = choice !== null || held.some((a) => a.currency === fiat)
  const needsRates = known && currencies.some((c) => rateIn(c, fiat, undefined) === null)
  const fx = useQuery({ queryKey: FX_KEY, queryFn: fetchFX, retry: false, staleTime: 60 * 60_000, enabled: needsRates })
  const minor = (m: number, c: string) => (known || rateIn(c, fiat, undefined) === 1 ? minorIn(m, c, fiat, fx.data) : null)
  return {
    fiat,
    known,
    minor,
    figure: (m, c) => {
      const v = minor(m, c)
      return v === null ? { minor: m, currency: c } : { minor: v, currency: fiat }
    },
    reading: (choice === null && accounts.isPending) || (needsRates && fx.isPending),
  }
}

/** Each currency's amount added up in the shown currency: one entry, or the same map when a rate is not read. */
export function inOne(cur: Map<string, number>, shown: ShownIn): Map<string, number> {
  let total = 0
  for (const [c, m] of cur) {
    const v = shown.minor(m, c)
    if (v === null) return cur
    total += v
  }
  return new Map([[shown.fiat, total]])
}

/** Whether any of these amounts was converted to reach the shown currency, and so is labelled. */
export const converted = (currencies: Iterable<string>, shown: ShownIn) => [...currencies].some((c) => rateIn(c, shown.fiat, undefined) !== 1)
