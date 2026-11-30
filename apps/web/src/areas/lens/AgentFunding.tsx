import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cn, inlineLink, playSound } from '@talyvor/ui'
import { Button, Dialog, Field, Icon, Input, Money, RoomBadge, Row, Select, pocketFocusRing, showSnack, moneyMoved, useDoneTick } from '@talyvor/ui/pocket'
import { WorkspaceLabel } from '../../labels/workspace'
import { CURRENCY_ACCOUNT } from '../../labels/capabilities'
import { BOOK_KEY } from './AgentBank'
import { MONEY_ACCOUNTS_KEY } from './Invoices'
import { readFailure } from './WalletMoney'
import { MoneySteps, RefusalWords, STEPS_FIRST, useMoneySteps } from './MoneySteps'
import { useHeldNotice } from './accountHeld'
import { type CurrencyAccount, agentBankApi, newMoveKey, refusalText, useAccount } from './agentBankApi'

// AgentFunding.tsx — B61.84: Add money and Take back, as Pocket Live's fund and take panels draw them. The owner or an
// admin gives an agent money from the company's account in the agent's account's currency, or takes it back, now
// (BFF B61.84, Lens B61.66). The amount is typed in the account's currency; the dialog names the company's account it
// comes from or goes to and what that holds; one review line; one move under one key, so a second press moves nothing
// twice; then the snack says what moved and both balances are read again. Lens decides who may and how much: every
// refusal is its own sentence. Where the agent has no account in the currency chosen, the dialog says so and offers
// the currencies it has.
// B57.179 — drawn as Pocket Live's fund and take panels: the Sandbox label beside the heading, the line, the three amounts
// the reference offers (50, 100 and 200 in the account's currency, 100 to begin with) over the typed amount, and on
// Wallets the two buttons side by side under each agent's row. The review step stays, as Wallets' Add money has it.
// B61.139 — Continue off says why: the steps, then a missing account (the agent's, or the owner's own: "You have no Euro
// account yet."), and only then the amount. The owner's own account in that currency opens here, in one step.
// B57.234 — that step drawn in Pocket: under the line, one of Pocket's list rows, as the money steps before it are.

export type FundingDirection = 'to_agent' | 'to_company'

/** An account's currency in words, as the agent's page names it: "US dollar account". */
const ACCOUNT_WORDS: Record<string, string> = { USD: 'US dollar account', GBP: 'Pound account', EUR: 'Euro account', USDC: 'USDC account' }
const accountWords = (currency: string) => ACCOUNT_WORDS[currency] ?? `${currency} account`

/** The reference's three amounts, in major units of the account's currency. */
export const PRESETS = [50, 100, 200] as const
const majorMinor = (major: number, currency: string) => major * 10 ** (currency === 'USDC' ? 6 : 2)

/** "12.50" → 1250, or for USDC (six places) 12500000; null when it is not a positive amount. */
export function typedMinor(text: string, currency: string): number | null {
  const places = currency === 'USDC' ? 6 : 2
  const m = new RegExp(`^\\s*(\\d+)(?:\\.(\\d{1,${places}}))?\\s*$`).exec(text)
  if (m === null) return null
  const minor = Number(m[1]) * 10 ** places + Number((m[2] ?? '').padEnd(places, '0'))
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null
}

/** Add money and Take back, side by side, each opening its dialog; currency picks the account it opens on. */
export function AgentFundingButtons({ agent, currency, className }: { agent: { id: string; name: string }; currency?: string; className?: string }) {
  const [direction, setDirection] = useState<FundingDirection | null>(null)
  return (
    <>
      <span className={cn('grid grid-cols-2 gap-2', className)} data-testid={`agent-funding-${agent.id}${currency ? `-${currency}` : ''}`}>
        <Button type="button" variant="secondary" className="w-full px-3" icon={<Icon name="plus" size={18} />} aria-label={`Add money to ${agent.name}`} onClick={() => setDirection('to_agent')}>
          Add money
        </Button>
        <Button
          type="button"
          variant="secondary"
          className="w-full px-3"
          icon={<Icon name="arrow" size={18} className="rotate-90" />}
          aria-label={`Take back from ${agent.name}`}
          onClick={() => setDirection('to_company')}
        >
          Take back
        </Button>
      </span>
      {direction ? <AgentFundingDialog agent={agent} direction={direction} currency={currency} onClose={() => setDirection(null)} /> : null}
    </>
  )
}

/** The dialog itself, open while it is drawn. */
export function AgentFundingDialog({
  agent,
  direction,
  currency: asked,
  onClose,
}: {
  agent: { id: string; name: string }
  direction: FundingDirection
  currency?: string
  onClose: () => void
}) {
  const held = useHeldNotice()
  const qc = useQueryClient()
  const { shows } = useAccount()
  const read = useQuery({ queryKey: MONEY_ACCOUNTS_KEY, queryFn: agentBankApi.moneyAccounts })
  const open = (read.data?.accounts ?? []).filter((a) => a.status === 'open')
  const company = open.filter((a) => a.purpose === 'company')
  const its = open.filter((a) => a.purpose === 'agent' && a.agent_id === agent.id)
  const currencies = [...new Set([...its, ...company].map((a) => a.currency))]
  const [chosen, setChosen] = useState(asked ?? '')
  const currency = chosen || its[0]?.currency || currencies[0] || ''
  const agentAccount = its.find((a) => a.currency === currency)
  const companyAccount = company.find((a) => a.currency === currency)
  const [amount, setAmount] = useState(String(PRESETS[1]))
  const [confirming, setConfirming] = useState(false)
  const [key, setKey] = useState(newMoveKey)
  const minor = currency ? typedMinor(amount, currency) : null
  const toAgent = direction === 'to_agent'
  // The reference's words: "the company account" for a business, "your account" for a person's own.
  const personal = shows?.owner === 'Your account'
  const ours = personal ? 'your account' : 'the company account'
  const title = toAgent ? `Add money to ${agent.name}` : `Take back from ${agent.name}`
  // B61.129 — a small job: once Lens has answered, the button ticks, then the panel closes.
  const tick = useDoneTick()
  const move = useMutation({
    mutationFn: () => agentBankApi.agentFunding(agentAccount?.id ?? '', direction, minor ?? 0, key),
    onSuccess: (f) => {
      playSound('moved')
      moneyMoved('inside')
      void qc.invalidateQueries({ queryKey: MONEY_ACCOUNTS_KEY })
      void qc.invalidateQueries({ queryKey: BOOK_KEY })
      setKey(newMoveKey())
      const moved = <Money minor={f.amount_minor} currency={f.currency} />
      showSnack({ title: toAgent ? <>{moved} moved to {agent.name}</> : <>{moved} back from {agent.name}</> })
      tick.finish(onClose)
    },
    onError: () => playSound('refused'),
  })
  const { steps, missing } = useMoneySteps('agent', currency || undefined)
  const ready = !missing && agentAccount !== undefined && companyAccount !== undefined && minor !== null
  const kind = accountWords(currency)
  const why = missing
    ? STEPS_FIRST
    : agentAccount === undefined
      ? `${agent.name} has no ${kind}.`
      : companyAccount === undefined
        ? noOwnAccount(personal, kind)
        : minor === null
          ? 'Add an amount first.'
          : undefined
  return (
    <Dialog
      position="panel"
      open
      onClose={onClose}
      title={
        <span className="flex flex-wrap items-center justify-between gap-2">
          {title}
          <WorkspaceLabel capability={CURRENCY_ACCOUNT} />
        </span>
      }
      actions={
        confirming && ready ? (
          <>
            <Button type="button" variant="secondary" disabled={move.isPending} onClick={() => setConfirming(false)}>
              Back
            </Button>
            <Button type="button" disabled={move.isPending} done={tick.done} onClick={() => move.mutate()}>
              {move.isPending ? (
                'Moving…'
              ) : (
                <>
                  {toAgent ? 'Move' : 'Take back'} <Money minor={minor} currency={currency} />
                </>
              )}
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" disabled={!ready} disabledReason={held ?? why} onClick={() => setConfirming(true)}>
              Continue
            </Button>
          </>
        )
      }
    >
      {missing ? (
        <MoneySteps steps={steps} />
      ) : read.isError ? (
        <p className="text-body text-ink-2">{readFailure(read.error, 'Your accounts')}</p>
      ) : read.isPending ? (
        <p className="text-body text-ink-3">Reading…</p>
      ) : its.length === 0 ? (
        <p className="text-body text-ink-2" data-testid="agent-funding-no-account">
          {agent.name} has no account yet. Open one on{' '}
          <Link className={`text-ink ${inlineLink}`} to="/money/invoices">
            Invoices
          </Link>{' '}
          first.
        </p>
      ) : confirming && ready ? (
        <div className="grid gap-3" data-testid="agent-funding-review">
          <p className="font-display text-title font-bold text-ink">
            <Money minor={minor} currency={currency} />
          </p>
          <p className="text-body text-ink-2">
            {toAgent
              ? `From ${ours} to ${agent.name}’s ${accountWords(currency)}, now.`
              : `From ${agent.name}’s ${accountWords(currency)} back to ${ours}, now.`}
          </p>
          {move.isError ? <Refused error={move.error} /> : null}
        </div>
      ) : (
        <div className="grid gap-3">
          {companyAccount === undefined && agentAccount !== undefined ? (
            <OpenOwn personal={personal} currency={currency} />
          ) : (
            <Line toAgent={toAgent} personal={personal} ours={ours} name={agent.name} agentAccount={agentAccount} companyAccount={companyAccount} currency={currency} />
          )}
          {agentAccount === undefined ? (
            <div className="grid gap-2" data-testid="agent-funding-other-currencies">
              <p className="text-body text-ink-2">
                {agent.name} has no {accountWords(currency).replace(/ account$/, '')} account. It has:
              </p>
              <span className="flex flex-wrap gap-2">
                {its.map((a) => (
                  <Button key={a.id} type="button" size="sm" variant="secondary" onClick={() => setChosen(a.currency)}>
                    {accountWords(a.currency)}
                  </Button>
                ))}
              </span>
            </div>
          ) : null}
          {currency ? <Presets currency={currency} minor={minor} onPick={(major) => setAmount(String(major))} /> : null}
          <div className={cn('grid gap-3', currencies.length > 1 && 'wide:grid-cols-2')}>
            {currencies.length > 1 ? (
              <Field label="Currency">
                <Select aria-label="Currency" value={currency} onChange={(e) => setChosen(e.target.value)}>
                  {currencies.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field label="Amount">
              <Input aria-label="Amount" inputMode="decimal" unit={currency} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
          </div>
        </div>
      )}
    </Dialog>
  )
}

/** "From the company account. It holds $90.00." or "Into the company account. Remy holds $10.00." */
/** "You have no Euro account yet." for a person; "The company has no Euro account yet." for a business. */
const noOwnAccount = (personal: boolean, kind: string) => `${personal ? 'You have' : 'The company has'} no ${kind} yet.`

/** B61.139 — the owner's own account in the panel's currency, opened here in one step; then the amount. B57.234 — in
 *  Pocket: the line that says why, then the step as one of pocket.css's .li rows, as the money steps draw theirs: the
 *  whole row its button, the account's tile, a chevron at the end. */
function OpenOwn({ personal, currency }: { personal: boolean; currency: string }) {
  const qc = useQueryClient()
  const opening = useMutation({
    mutationFn: () => agentBankApi.openMoneyAccount(currency, ''),
    onSuccess: () => qc.invalidateQueries({ queryKey: MONEY_ACCOUNTS_KEY }),
    onError: () => playSound('refused'),
  })
  const kind = accountWords(currency)
  return (
    <div className="grid gap-1.5" data-testid="agent-funding-open-own">
      <p className="text-body text-ink-2" data-testid="agent-funding-no-company-account">
        {noOwnAccount(personal, kind)}
      </p>
      <button
        type="button"
        disabled={opening.isPending}
        aria-label={`Open ${personal ? 'your' : 'the company’s'} ${kind}`}
        onClick={() => opening.mutate()}
        className={cn('block w-full rounded-control text-left transition-colors duration-fast hover:bg-tint', pocketFocusRing)}
      >
        <Row
          className="border-t-0"
          leading={<RoomBadge icon={<Icon name="plus" />} />}
          title={opening.isPending ? 'Opening…' : `Open ${personal ? 'your' : 'the company’s'} ${kind}`}
          action={<Icon name="chev" size={16} className="text-ink-3" />}
        />
      </button>
      {opening.isError ? <Refused error={opening.error} /> : null}
    </div>
  )
}

function Line({
  toAgent,
  personal,
  ours,
  name,
  agentAccount,
  companyAccount,
  currency,
}: {
  toAgent: boolean
  personal: boolean
  ours: string
  name: string
  agentAccount?: CurrencyAccount
  companyAccount?: CurrencyAccount
  currency: string
}) {
  if (companyAccount === undefined)
    return (
      <p className="text-body text-ink-2" data-testid="agent-funding-no-company-account">
        {noOwnAccount(personal, accountWords(currency))}
      </p>
    )
  return (
    <p className="text-body text-ink-2" data-testid="agent-funding-line">
      {toAgent ? (
        <>
          From {ours}. It holds <Money minor={companyAccount.balance_minor} currency={currency} />.
        </>
      ) : (
        <>
          Into {ours}. {name} holds <Money minor={agentAccount?.balance_minor ?? 0} currency={currency} />.
        </>
      )}
    </p>
  )
}

/** pocket.css .seg in the fund and take panels: 50, 100 and 200, the one the amount is now in ink. */
export function Presets({ currency, minor, onPick }: { currency: string; minor: number | null; onPick: (major: number) => void }) {
  return (
    <div role="radiogroup" aria-label="Amount to move" className="flex gap-1.5" data-testid="agent-funding-presets">
      {PRESETS.map((major) => {
        const on = minor === majorMinor(major, currency)
        return (
          <button
            key={major}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onPick(major)}
            className={cn(
              'h-12 flex-1 whitespace-nowrap rounded-pill px-3.5 font-figure text-reading font-semibold transition-colors duration-fast wide:h-9.5',
              on ? 'bg-primary text-on-primary' : 'bg-cloud text-ink-2 shadow-edge hover:bg-cloud-2',
              pocketFocusRing,
            )}
          >
            <Money minor={majorMinor(major, currency)} currency={currency} />
          </button>
        )
      })}
    </div>
  )
}

/** Lens's refusal, in its own sentence. */
function Refused({ error }: { error: unknown }) {
  return (
    <p className="flex items-start gap-1.5 text-body text-danger" role="alert">
      <Icon name="x" size={16} />
      <span>
        <RefusalWords error={error} fallback={refusalText(error)} />
      </span>
    </p>
  )
}
