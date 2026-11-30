// payeePlaces.ts — B41.10: the country and currency rules an agent's rules name (Lens B41.110), as "country:GB" or
// "currency:USD" with what each does to a payment to a payee it names. B57.246: the Rules page's row and the agent page's
// rules card say them in the same words.

import { COUNTRIES } from '../auth/signupWords'
import { CURRENCY_WORDS } from './rulesCurrency'

/** What a country or currency rule does with a payment to a payee it names. */
export type PlaceAction = 'allow' | 'ask' | 'block'
export const PLACE_ACTIONS: [PlaceAction, string][] = [
  ['allow', 'Allow'],
  ['ask', 'Ask you'],
  ['block', 'Block'],
]
/** Each country and currency a rule may name, "country:GB" or "currency:USD", with its words after "Payees …". */
export const PLACES: [string, string][] = [
  ['country:*', 'in any other country'],
  ['country:EU', 'in the EU'],
  ...COUNTRIES.map(([code, name]) => [`country:${code}`, `in ${name}`] as [string, string]),
  ...['GBP', 'EUR', 'USD', 'USDC'].map((c) => [`currency:${c}`, `paid in ${CURRENCY_WORDS[c]}`] as [string, string]),
  ['currency:*', 'paid in any other currency'],
]
/** "in United Kingdom" for "country:GB"; a code Lens holds that the list does not name reads as itself. */
export const placeWords = (place: string) =>
  PLACES.find(([p]) => p === place)?.[1] ?? (place.startsWith('currency:') ? `paid in ${place.slice(9)}` : `in ${place.slice(8)}`)
/** "United Kingdom", "The EU" or "Paid in dollars": a rule's line, short enough for the phone. */
export const placeName = (place: string) => {
  const w = placeWords(place).replace(/^in /, '')
  return w.charAt(0).toUpperCase() + w.slice(1)
}

/** Named countries first, then the EU, then any other country; then the currencies, then any other currency. */
const ORDER = [...PLACES.slice(2, -5).map(([p]) => p), 'country:EU', 'country:*', ...PLACES.slice(-5).map(([p]) => p)]
const rank = (place: string) => {
  const i = ORDER.indexOf(place)
  return i >= 0 ? i : ORDER.indexOf(place.startsWith('currency:') ? 'currency:*' : 'country:EU') - 0.5
}
const andList = (words: string[]) => (words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`)
const SAYS: [PlaceAction, string][] = [
  ['allow', 'Allows payees'],
  ['ask', 'Asks you about payees'],
  ['block', 'Blocks payees'],
]

/**
 * B57.246 — the rules in words, as the rules card says a rule: "Allows payees in United Kingdom and in the EU. Asks you
 * about payees in any other country. Blocks payees paid in dollars"; "" for none.
 */
export function placesText(countries: Record<string, string> | undefined, currencies: Record<string, string> | undefined): string {
  const rules = [
    ...Object.entries(countries ?? {}).map(([k, a]) => [`country:${k}`, a] as const),
    ...Object.entries(currencies ?? {}).map(([k, a]) => [`currency:${k}`, a] as const),
  ].sort(([a], [b]) => rank(a) - rank(b))
  return SAYS.map(([action, says]) => {
    const places = rules.filter(([, a]) => a === action).map(([p]) => placeWords(p))
    return places.length > 0 ? `${says} ${andList(places)}` : ''
  })
    .filter(Boolean)
    .join('. ')
}
