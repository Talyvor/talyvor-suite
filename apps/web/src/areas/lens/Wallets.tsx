import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cn, inlineLink, playSound } from '@talyvor/ui'
import {
  Button as PocketButton,
  Card as PocketCard,
  Dialog,
  Eyebrow,
  Face,
  Facts,
  Field,
  Icon,
  Input as PocketInput,
  Money,
  Row,
  Select as PocketSelect,
  moneyMoved,
  useDoneTick,
} from '@talyvor/ui/pocket'
import { BOOK_KEY } from './AgentBank'
import { PAYEES_KEY, AddPayee } from './Pay'
import { MONEY_ACCOUNTS_KEY } from './Invoices'
import { accountCurrency } from './Budgets'
import { readFailure } from './WalletMoney'
import { assertOver } from './passkeys'
import { rateText } from './InstantTransfer'
import {
  type CurrencyAccount,
  type OutsidePayee,
  type Shows,
  type SideConversion,
  FIATS,
  KIND_LABEL,
  agentBankApi,
  newMoveKey,
  refusalText,
  useAccount,
} from './agentBankApi'
import { DESIGN_ATTR } from '../../pocketPending'
import { AgentFundingButtons } from './AgentFunding'
import { MoneySteps, RefusalWords, STEPS_FIRST, useMoneySteps } from './MoneySteps'
import { HeldActions, useHeldNotice } from './accountHeld'
import { AllStatements, ApprovalsWaiting, DRAG_TYPE, MoveBetweenAgents, movePairs } from './WalletsTogether'

// Wallets.tsx — B59.53: Wallets on the web, the twin of the phone's (B59.33). Each side the account's kind shows (SPEC
// 3.3): Fiat only the fiat side, Stablecoin and crypto only the stablecoin side, Hybrid both, fiat first. Each side has a
// tile per currency, then each account in it with what it holds, the company's first. Add money adds Sandbox money to one
// of the company's accounts; Withdraw pays one out to a bank saved as the owner's own; Convert (Hybrid only) sells a
// currency for USDC or USDC for a currency, between the company's accounts on the two sides. Each has a confirm step,
// and Withdraw and Convert are signed there with the owner's passkey once the workspace has one (BFF B59.52, Lens B59.51).
// Home's Add money, Withdraw and Convert open it at that action (?do=). Lens decides everything and every refusal is its own
// sentence. A side, an action or a field the kind does not have is not rendered.
// B61.84 — beside each agent's account, Add money from the company's account in its currency and Take back (AgentFunding.tsx).
// B57.168 — drawn as Pocket Live's Balances (design/pocket-live, the phone's view wallets): each side a card with a row per
// currency, what the agents hold of it or "All yours"; the actions under it (Home's, with Withdraw and Convert opening
// here); the agents beside it, each account with Add money and Take back; then which kind of account this is.
// B48.19 — the owner's money in one place (WalletsTogether.tsx): an agent's wallet dragged onto another's, or Move between
// agents, moves money between them; the approvals waiting, with the way to them; every wallet's month in one download.
// B61.137 — an owner with no account of their own in the currency opens it inside Add money or Withdraw, in one step, in
// the account's own currency (Budgets' accountCurrency), then the amount. "All yours" only where that account exists.

export type Side = 'fiat' | 'stablecoin'
export type WalletAction = 'top-up' | 'withdraw' | 'convert'

const SIDE_WORD: Record<Side, string> = { fiat: 'Fiat', stablecoin: 'Stablecoin' }
/** The currencies by name, as Home and the phone name them. */
export const CURRENCY_NAME: Record<string, string> = { USD: 'US dollar', EUR: 'Euro', GBP: 'British pound' }
const FIAT_ORDER = ['USD', 'EUR', 'GBP']
const isCoin = (currency: string) => !FIATS.includes(currency)

/** Each side the kind shows: what each currency holds across it and how much of that the agents hold, and the agents'
 * open accounts on it. */
export function walletSides(accounts: readonly CurrencyAccount[], shows: Pick<Shows, 'bankTransfers' | 'onChain'>) {
  const open = accounts.filter((a) => a.status !== 'closed')
  const sides: Side[] = [...(shows.bankTransfers ? (['fiat'] as const) : []), ...(shows.onChain ? (['stablecoin'] as const) : [])]
  const rank = (c: string) => (isCoin(c) ? 10 : FIAT_ORDER.indexOf(c))
  return sides.map((side) => {
    const own = open.filter((a) => isCoin(a.currency) === (side === 'stablecoin'))
    const sums = new Map<string, { minor: number; agents: number; yours: boolean }>()
    for (const a of own) {
      const sum = sums.get(a.currency) ?? { minor: 0, agents: 0, yours: false }
      sum.minor += a.balance_minor
      if (a.purpose === 'agent') sum.agents += a.balance_minor
      else sum.yours = true
      sums.set(a.currency, sum)
    }
    return {
      side,
      totals: [...sums].map(([currency, sum]) => ({ currency, ...sum })).sort((a, b) => rank(a.currency) - rank(b.currency) || a.currency.localeCompare(b.currency)),
      agentAccounts: own.filter((a) => a.purpose === 'agent' && a.agent_id).sort((a, b) => rank(a.currency) - rank(b.currency)),
    }
  })
}

/** "12.50" → 1250, or for USDC (six places) 12500000: a typed amount in the currency's minor units; null when not positive. */
export function amountMinor(text: string, currency: string): number | null {
  const places = currency === 'USDC' ? 6 : 2
  const m = new RegExp(`^\\s*(\\d+)(?:\\.(\\d{1,${places}}))?\\s*$`).exec(text)
  if (m === null) return null
  const minor = Number(m[1]) * 10 ** places + Number((m[2] ?? '').padEnd(places, '0'))
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null
}

/** The mark in a currency's round tile, as the reference draws it: "$", "€", "£", or a stablecoin's first letter. */
const SYMBOL: Record<string, string> = { USD: '$', EUR: '€', GBP: '£' }
const symbolOf = (currency: string) => SYMBOL[currency] ?? currency.slice(0, 1)

/** B59.53, drawn as Pocket Live's Balances (B57.168) — /money/wallets. */
export function WalletsScreen() {
  const { account, shows } = useAccount()
  const [params, setParams] = useSearchParams()
  const accounts = useQuery({ queryKey: MONEY_ACCOUNTS_KEY, queryFn: agentBankApi.moneyAccounts })
  const book = useQuery({ queryKey: BOOK_KEY, queryFn: agentBankApi.book })
  const agents = book.data?.agents ?? []
  const asked = params.get('do')
  const open = (a: WalletAction | null) => setParams(a ? { do: a } : {}, { replace: true })
  const all = accounts.data?.accounts ?? []
  // B30.150 — a held account opens none of the money dialogs, even from a link that asks for one.
  const held = useHeldNotice()
  const action: WalletAction | null =
    held !== undefined ? null : asked === 'top-up' || (asked === 'withdraw' && shows?.bankTransfers) || (asked === 'convert' && shows?.convert) ? (asked as WalletAction) : null
  const sides = shows ? walletSides(all, shows) : []
  const agentAccounts = sides.flatMap((s) => s.agentAccounts)
  const movable = movePairs(agentAccounts)
  const [moving, setMoving] = useState<{ from?: string; to?: string } | null>(null)
  const [dragged, setDragged] = useState<CurrencyAccount | null>(null)
  const takes = (a: CurrencyAccount) => dragged !== null && dragged.currency === a.currency && dragged.agent_id !== a.agent_id

  return (
    <div {...{ [DESIGN_ATTR]: 'pocket' }} className="grid gap-5 pb-10">
      {!shows || accounts.isPending ? (
        <p className="text-body text-ink-3">Reading…</p>
      ) : accounts.isError ? (
        <p className="text-body text-ink-2">{readFailure(accounts.error, 'Your accounts')}</p>
      ) : (
        <div className={cn('grid items-start gap-5', agentAccounts.length > 0 && 'wide:grid-cols-12')}>
          <div className="grid min-w-0 content-start gap-5 wide:col-span-7">
            {sides.map((s) => (
              <section key={s.side} aria-label={SIDE_WORD[s.side]} data-testid={`wallets-${s.side}`} className="grid content-start gap-3">
                <Eyebrow>{SIDE_WORD[s.side]}</Eyebrow>
                {s.totals.length === 0 ? (
                  <p className="text-body text-ink-2">{s.side === 'fiat' ? 'Add money to get started.' : 'Receive stablecoins to get started.'}</p>
                ) : (
                  <PocketCard tone="white" className="grid">
                    {s.totals.map(({ currency, minor, agents: held, yours }) => (
                      <div key={currency} data-testid={`wallets-tile-${currency}`}>
                        <Row
                          leading={
                            <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-pill bg-cloud font-display font-bold text-ink">
                              {symbolOf(currency)}
                            </span>
                          }
                          title={CURRENCY_NAME[currency] ?? currency}
                          line={held > 0 || !yours ? <>Agents hold <Money minor={held} currency={currency} className="font-normal text-ink-3" /></> : 'All yours'}
                          amount={<Money minor={minor} currency={currency} />}
                        />
                      </div>
                    ))}
                  </PocketCard>
                )}
              </section>
            ))}
            {held !== undefined ? (
              <HeldActions
                words={['Add money', 'Pay', ...(shows.bankTransfers ? ['Withdraw'] : []), ...(shows.convert ? ['Convert'] : []), ...(shows.instantTransfer ? ['Instant transfer'] : [])]}
                notice={held}
              />
            ) : (
              <div className="flex flex-wrap gap-2" data-testid="wallets-actions">
                <PocketButton type="button" icon={<Icon name="plus" size={18} />} onClick={() => open('top-up')}>
                  Add money
                </PocketButton>
                <PocketButton asChild variant="white">
                  <Link to="/money/pay">Pay</Link>
                </PocketButton>
                {shows.bankTransfers ? (
                  <PocketButton type="button" variant="white" onClick={() => open('withdraw')}>
                    Withdraw
                  </PocketButton>
                ) : null}
                {shows.convert ? (
                  <PocketButton type="button" variant="white" onClick={() => open('convert')}>
                    Convert
                  </PocketButton>
                ) : null}
                {shows.instantTransfer ? (
                  <PocketButton asChild variant="white">
                    <Link to="/money/pay/instant-transfer">Instant transfer</Link>
                  </PocketButton>
                ) : null}
              </div>
            )}
          </div>
          {agentAccounts.length > 0 ? (
            <PocketCard tone="white" aria-labelledby="wallets-agents" className="min-w-0 wide:col-span-5" data-testid="wallets-agents">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="wallets-agents" className="font-display text-head font-bold text-ink">
                  {shows.agents}
                </h3>
                {movable.length > 0 ? (
                  <PocketButton type="button" variant="outline" size="sm" icon={<Icon name="arrow" size={16} />} onClick={() => setMoving({})}>
                    Move between agents
                  </PocketButton>
                ) : null}
              </div>
              {movable.length > 0 ? <p className="mt-1 text-body text-ink-3">Drag an agent onto another to move money between them.</p> : null}
              <div className="mt-1 grid">
                {agentAccounts.map((a) => {
                  const agent = agents.find((x) => x.id === a.agent_id)
                  const paused = !!agent?.paused_at || !!book.data?.all_paused_at
                  const job = (agent?.description ?? '').split(' · ')[0].trim()
                  // B57.179 — pocket.css .agmove: the agent's row, then Add money and Take back side by side under it.
                  return (
                    <div
                      key={a.id}
                      className={cn('border-t border-line pb-3.5 first:border-t-0', takes(a) && 'rounded-card-tight bg-cloud')}
                      data-testid={`wallets-agent-${a.id}`}
                      draggable={movable.includes(a)}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(DRAG_TYPE, a.id)
                        e.dataTransfer.effectAllowed = 'move'
                        setDragged(a)
                      }}
                      onDragEnd={() => setDragged(null)}
                      onDragOver={(e) => {
                        if (takes(a)) e.preventDefault()
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        const id = e.dataTransfer.getData(DRAG_TYPE) || dragged?.id
                        const from = movable.find((x) => x.id === id)
                        setDragged(null)
                        if (from && from.currency === a.currency && from.agent_id !== a.agent_id) setMoving({ from: from.id, to: a.id })
                      }}
                    >
                      <Row
                        className="border-t-0"
                        leading={agent ? <Face agent={agent} size={40} state={paused ? 'asleep' : 'happy'} /> : undefined}
                        title={agent?.name ?? a.name}
                        line={agent ? [job, paused ? 'Paused' : 'Running'].filter((x) => x !== '').join(' · ') : CURRENCY_NAME[a.currency] ?? a.currency}
                        amount={<Money minor={a.balance_minor} currency={a.currency} />}
                      />
                      <AgentFundingButtons agent={{ id: a.agent_id ?? '', name: agent?.name ?? a.name }} currency={a.currency} />
                    </div>
                  )
                })}
              </div>
            </PocketCard>
          ) : null}
        </div>
      )}
      {shows && !accounts.isPending && !accounts.isError ? (
        <>
          <ApprovalsWaiting />
          <AllStatements />
        </>
      ) : null}
      {moving ? <MoveBetweenAgents accounts={agentAccounts} agents={agents} from={moving.from} to={moving.to} onClose={() => setMoving(null)} /> : null}
      {account ? (
        <p className="flex items-start gap-2 text-body text-ink-3" data-testid="wallets-kind">
          <Icon name="lock" size={16} />
          <span>This is a {KIND_LABEL[account.money_kind]} account. Another kind of money is another account, opened and checked on its own.</span>
        </p>
      ) : null}
      {shows ? (
        <>
          <TopUp open={action === 'top-up'} onClose={() => open(null)} shows={shows} />
          {shows.bankTransfers ? <Withdraw open={action === 'withdraw'} onClose={() => open(null)} shows={shows} /> : null}
          {shows.convert ? <Convert open={action === 'convert'} onClose={() => open(null)} shows={shows} /> : null}
        </>
      ) : null}
    </div>
  )
}

/** The company's open accounts on the sides the kind shows (only the fiat side with fiatOnly), and their read. */
function useCompanyAccounts(shows: Shows, fiatOnly = false) {
  const read = useQuery({ queryKey: MONEY_ACCOUNTS_KEY, queryFn: agentBankApi.moneyAccounts })
  const accounts = (read.data?.accounts ?? []).filter(
    (a) => a.status === 'open' && a.purpose === 'company' && (isCoin(a.currency) ? shows.onChain && !fiatOnly : shows.bankTransfers),
  )
  return { read, accounts }
}

/** A refusal or a failure, in Lens's own sentence; a passkey prompt the owner closed changed nothing. */
function Refused({ error }: { error: unknown }) {
  const text = error instanceof Error && error.message === 'The approval was not signed.' ? 'Nothing changed.' : refusalText(error)
  return (
    <p className="flex items-start gap-1.5 text-body text-danger" role="alert">
      <Icon name="x" size={16} />
      <span>
        <RefusalWords error={error} fallback={text} />
      </span>
    </p>
  )
}

/** B61.137 — no account of the owner's own yet: opened here, in one step, in the account's own currency; then the amount. */
function OpenOwnAccount({ shows, doing }: { shows: Shows; doing: string }) {
  const qc = useQueryClient()
  const all = useQuery({ queryKey: MONEY_ACCOUNTS_KEY, queryFn: agentBankApi.moneyAccounts }).data?.accounts ?? []
  const currency = accountCurrency(all)
  const name = CURRENCY_NAME[currency] ?? currency
  const opening = useMutation({
    mutationFn: () => agentBankApi.openMoneyAccount(currency, ''),
    onSuccess: () => qc.invalidateQueries({ queryKey: MONEY_ACCOUNTS_KEY }),
    onError: () => playSound('refused'),
  })
  // B61.138 — Lens refuses the opening while the identity check or its terms are missing: the steps, in place of the button.
  const { steps, missing } = useMoneySteps('open', currency)
  const whose = shows.ownAccount
  return (
    <div className="grid gap-3" data-testid="wallets-open-own">
      <p className="text-body text-ink-2">
        To {doing}, open {whose} in {name} first.
      </p>
      {missing ? (
        <MoneySteps steps={steps} />
      ) : (
        <PocketButton type="button" variant="outline" className="justify-self-start" disabled={opening.isPending} onClick={() => opening.mutate()}>
          {opening.isPending ? 'Opening…' : `Open ${whose} in ${name}`}
        </PocketButton>
      )}
      {opening.isError ? <Refused error={opening.error} /> : null}
    </div>
  )
}

function NoAccount() {
  return (
    <p className="text-body text-ink-2" data-testid="wallets-no-account">
      Open an account on{' '}
      <Link className={`text-ink ${inlineLink}`} to="/money/invoices">
        Invoices
      </Link>{' '}
      first.
    </p>
  )
}

/** The account picker and the amount, shared by Top up and Withdraw. */
function AccountAndAmount({
  accounts,
  owner,
  accountID,
  setAccountID,
  amount,
  setAmount,
}: {
  accounts: CurrencyAccount[]
  owner: string
  accountID: string
  setAccountID: (id: string) => void
  amount: string
  setAmount: (a: string) => void
}) {
  const account = accounts.find((a) => a.id === accountID) ?? accounts[0]
  return (
    <div className="grid gap-3 wide:grid-cols-2">
      <Field label="Account">
        <PocketSelect aria-label="Account" value={account?.id ?? ''} onChange={(e) => setAccountID(e.target.value)}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {owner} · {a.currency}
            </option>
          ))}
        </PocketSelect>
      </Field>
      <Field label="Amount">
        <PocketInput aria-label="Amount" inputMode="decimal" unit={account?.currency} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
    </div>
  )
}

/** Add money (B61.80; was Top up): Sandbox money into one of the company's accounts, once under its key. */
function TopUp({ open, onClose, shows }: { open: boolean; onClose: () => void; shows: Shows }) {
  const qc = useQueryClient()
  const { read, accounts } = useCompanyAccounts(shows)
  const owner = shows.owner
  const [accountID, setAccountID] = useState('')
  const [amount, setAmount] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [key, setKey] = useState(newMoveKey)
  const account = accounts.find((a) => a.id === accountID) ?? accounts[0]
  const minor = account ? amountMinor(amount, account.currency) : null
  const { steps, missing } = useMoneySteps('add')
  const close = () => {
    setConfirming(false)
    setAmount('')
    top.reset()
    onClose()
  }
  // B61.129 — a small job: once Lens has answered, Add money ticks, then the panel closes.
  const tick = useDoneTick()
  const top = useMutation({
    mutationFn: () => agentBankApi.walletTopUp(account?.id ?? '', minor ?? 0, key),
    onSuccess: () => {
      playSound('moneyin')
      moneyMoved('in')
      void qc.invalidateQueries({ queryKey: MONEY_ACCOUNTS_KEY })
      setKey(newMoveKey())
      tick.finish(close)
    },
    onError: () => playSound('refused'),
  })
  return (
    <Dialog
      position="panel"
      open={open}
      onClose={close}
      title="Add money"
      actions={
        confirming ? (
          <>
            <PocketButton type="button" variant="secondary" disabled={top.isPending} onClick={() => setConfirming(false)}>
              Back
            </PocketButton>
            <PocketButton type="button" disabled={top.isPending} done={tick.done} onClick={() => top.mutate()}>
              {top.isPending ? 'Adding…' : 'Add money'}
            </PocketButton>
          </>
        ) : (
          <>
            <PocketButton type="button" variant="secondary" onClick={close}>
              Cancel
            </PocketButton>
            <PocketButton
              type="button"
              disabled={missing || minor === null}
              disabledReason={missing ? STEPS_FIRST : minor === null ? 'Add an amount first.' : undefined}
              onClick={() => setConfirming(true)}
            >
              Continue
            </PocketButton>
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
      ) : accounts.length === 0 ? (
        shows.bankTransfers ? <OpenOwnAccount shows={shows} doing="add money" /> : <NoAccount />
      ) : confirming && account && minor !== null ? (
        <div className="grid gap-3" data-testid="top-up-confirm">
          <p className="font-display text-title font-bold text-ink">
            <Money minor={minor} currency={account.currency} />
          </p>
          <Facts facts={[{ label: 'To', value: `${owner} · ${account.currency}` }]} />
          {top.isError ? <Refused error={top.error} /> : null}
        </div>
      ) : (
        <AccountAndAmount accounts={accounts} owner={owner} accountID={account?.id ?? ''} setAccountID={setAccountID} amount={amount} setAmount={setAmount} />
      )}
    </Dialog>
  )
}

/** "Ada Lovelace · account ending 9911". */
const bankLine = (p: OutsidePayee) => {
  const number = p.iban || p.account_number || ''
  return number ? `${p.name} · account ending ${number.slice(-4)}` : p.name
}

/** Withdraw: one of the company's fiat accounts paid out to a bank saved as the owner's own, signed with the passkey. */
function Withdraw({ open, onClose, shows }: { open: boolean; onClose: () => void; shows: Shows }) {
  const qc = useQueryClient()
  const { read, accounts } = useCompanyAccounts(shows, true)
  const owner = shows.owner
  const payees = useQuery({ queryKey: PAYEES_KEY, queryFn: agentBankApi.payees, enabled: open })
  const banks = (payees.data?.payees ?? []).filter((p) => p.own && !p.address)
  const [accountID, setAccountID] = useState('')
  const [payeeID, setPayeeID] = useState('')
  const [amount, setAmount] = useState('')
  const [adding, setAdding] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [key, setKey] = useState(newMoveKey)
  const account = accounts.find((a) => a.id === accountID) ?? accounts[0]
  const bank = banks.find((p) => p.id === payeeID) ?? banks[0]
  const minor = account ? amountMinor(amount, account.currency) : null
  const close = () => {
    setConfirming(false)
    setAmount('')
    withdraw.reset()
    onClose()
  }
  const withdraw = useMutation({
    mutationFn: async () => {
      const body = { payee_id: bank?.id ?? '', amount_minor: minor ?? 0 }
      const c = await agentBankApi.walletWithdrawChallenge(account?.id ?? '', body, key)
      const assertion = (c.allow_credentials ?? []).length > 0 ? await assertOver(c) : undefined
      return agentBankApi.walletWithdraw(account?.id ?? '', body, key, assertion)
    },
    onSuccess: () => {
      playSound('sent')
      moneyMoved('out')
      void qc.invalidateQueries({ queryKey: MONEY_ACCOUNTS_KEY })
      setKey(newMoveKey())
      close()
    },
    onError: () => playSound('refused'),
  })
  const { steps, missing } = useMoneySteps('withdraw')
  const why = missing ? STEPS_FIRST : minor === null ? 'Add an amount first.' : !bank ? 'Add your own bank first.' : undefined
  return (
    <>
      <Dialog
        position="panel"
        open={open && !adding}
        onClose={close}
        title="Withdraw"
        actions={
          confirming ? (
            <>
              <PocketButton type="button" variant="secondary" disabled={withdraw.isPending} onClick={() => setConfirming(false)}>
                Back
              </PocketButton>
              <PocketButton type="button" disabled={withdraw.isPending} onClick={() => withdraw.mutate()}>
                {withdraw.isPending ? 'Withdrawing…' : 'Withdraw with your passkey'}
              </PocketButton>
            </>
          ) : (
            <>
              <PocketButton type="button" variant="secondary" onClick={close}>
                Cancel
              </PocketButton>
              <PocketButton type="button" disabled={why !== undefined} disabledReason={why} onClick={() => setConfirming(true)}>
                Continue
              </PocketButton>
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
        ) : accounts.length === 0 ? (
          <OpenOwnAccount shows={shows} doing="withdraw" />
        ) : confirming && account && bank && minor !== null ? (
          <div className="grid gap-3" data-testid="withdraw-confirm">
            <p className="font-display text-title font-bold text-ink">
              <Money minor={minor} currency={account.currency} />
            </p>
            <Facts
              facts={[
                { label: 'From', value: `${owner} · ${account.currency}` },
                { label: 'To', value: bankLine(bank) },
              ]}
            />
            <p className="flex items-start gap-2 rounded-card-tight bg-cloud p-3.5 text-body text-ink-2">
              <Icon name="key" size={16} />
              <span>Your passkey or Face ID asks before anything is sent.</span>
            </p>
            {withdraw.isError ? <Refused error={withdraw.error} /> : null}
          </div>
        ) : (
          <div className="grid gap-3">
            <AccountAndAmount accounts={accounts} owner={owner} accountID={account?.id ?? ''} setAccountID={setAccountID} amount={amount} setAmount={setAmount} />
            <Field label="To your own bank">
              {payees.isError ? (
                <p className="text-body text-ink-3">{readFailure(payees.error, 'Your payees')}</p>
              ) : payees.isPending ? (
                <p className="text-body text-ink-3">Reading…</p>
              ) : banks.length === 0 ? (
                <p className="text-body text-ink-2" data-testid="withdraw-no-bank">
                  No bank of your own yet.
                </p>
              ) : (
                <PocketSelect aria-label="To your own bank" value={bank?.id ?? ''} onChange={(e) => setPayeeID(e.target.value)}>
                  {banks.map((p) => (
                    <option key={p.id} value={p.id}>
                      {bankLine(p)}
                    </option>
                  ))}
                </PocketSelect>
              )}
            </Field>
            {payees.isSuccess ? (
              <PocketButton type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => setAdding(true)}>
                Add your own bank
              </PocketButton>
            ) : null}
          </div>
        )}
      </Dialog>
      <AddPayee own open={open && adding} onClose={() => setAdding(false)} />
    </>
  )
}

/** Convert (Hybrid only): a currency for USDC or USDC for a currency, quoted, then converted once, signed with the passkey. */
function Convert({ open, onClose, shows }: { open: boolean; onClose: () => void; shows: Shows }) {
  const qc = useQueryClient()
  const { read, accounts } = useCompanyAccounts(shows)
  const held = [...new Set(accounts.map((a) => a.currency))]
  const [sell, setSell] = useState('')
  const [buy, setBuy] = useState('')
  const [amount, setAmount] = useState('')
  const [quote, setQuote] = useState<SideConversion | null>(null)
  const [key, setKey] = useState(newMoveKey)
  const from = sell || held.find((c) => !isCoin(c)) || held[0] || 'USD'
  const targets = isCoin(from) ? FIATS.filter((c) => held.includes(c)) : held.filter(isCoin)
  const to = targets.includes(buy) ? buy : (targets[0] ?? '')
  const minor = amountMinor(amount, from)
  const close = () => {
    setQuote(null)
    setAmount('')
    ask.reset()
    convert.reset()
    onClose()
  }
  const ask = useMutation({
    mutationFn: () => agentBankApi.sideConvertQuote({ sell_currency: from, buy_currency: to, sell_minor: minor ?? 0 }),
    onSuccess: setQuote,
  })
  const convert = useMutation({
    mutationFn: async () => {
      const id = quote?.id ?? ''
      const c = await agentBankApi.sideConvertChallenge(id, key)
      const assertion = (c.allow_credentials ?? []).length > 0 ? await assertOver(c) : undefined
      return agentBankApi.sideConvert(id, key, assertion)
    },
    onSuccess: () => {
      playSound('moved')
      moneyMoved('inside')
      void qc.invalidateQueries({ queryKey: MONEY_ACCOUNTS_KEY })
      setKey(newMoveKey())
      close()
    },
    onError: () => playSound('refused'),
  })
  const why = read.isError ? 'We couldn’t read your accounts.' : targets.length === 0 ? 'Open an account on the other side first.' : minor === null ? 'Add an amount first.' : undefined
  return (
    <Dialog
      position="panel"
      open={open}
      onClose={close}
      title="Convert"
      actions={
        quote ? (
          <>
            <PocketButton
              type="button"
              variant="secondary"
              disabled={convert.isPending}
              onClick={() => {
                setQuote(null)
                convert.reset()
              }}
            >
              Back
            </PocketButton>
            <PocketButton type="button" disabled={convert.isPending} onClick={() => convert.mutate()}>
              {convert.isPending ? 'Converting…' : 'Convert with your passkey'}
            </PocketButton>
          </>
        ) : (
          <>
            <PocketButton type="button" variant="secondary" onClick={close}>
              Cancel
            </PocketButton>
            <PocketButton type="button" disabled={why !== undefined || ask.isPending} disabledReason={why} onClick={() => ask.mutate()}>
              {ask.isPending ? 'Getting your quote…' : 'Continue'}
            </PocketButton>
          </>
        )
      }
    >
      {read.isError ? (
        <p className="text-body text-ink-2">{readFailure(read.error, 'Your accounts')}</p>
      ) : read.isPending ? (
        <p className="text-body text-ink-3">Reading…</p>
      ) : held.length === 0 ? (
        <NoAccount />
      ) : quote ? (
        <div className="grid gap-3" data-testid="convert-confirm">
          <p className="font-display text-title font-bold text-ink">
            <Money minor={quote.buy_minor} currency={quote.buy_currency} />
          </p>
          <Facts
            facts={[
              { label: 'You convert', value: <Money minor={quote.sell_minor} currency={quote.sell_currency} /> },
              { label: 'Rate', value: rateText(quote.rate, quote.sell_currency, quote.buy_currency) },
              { label: 'Fee', value: <Money minor={quote.margin_minor} currency={quote.sell_currency} /> },
              { label: 'You get', value: <Money minor={quote.buy_minor} currency={quote.buy_currency} /> },
            ]}
          />
          <p className="flex items-start gap-2 rounded-card-tight bg-cloud p-3.5 text-body text-ink-2">
            <Icon name="key" size={16} />
            <span>Your passkey or Face ID asks before anything is converted.</span>
          </p>
          {convert.isError ? <Refused error={convert.error} /> : null}
        </div>
      ) : (
        <div className="grid gap-3">
          <div className="grid gap-3 wide:grid-cols-2">
            <Field label="From">
              <PocketSelect
                aria-label="From"
                value={from}
                onChange={(e) => {
                  setSell(e.target.value)
                  setBuy('')
                }}
              >
                {held.map((c) => (
                  <option key={c} value={c}>
                    {CURRENCY_NAME[c] ?? c}
                  </option>
                ))}
              </PocketSelect>
            </Field>
            <Field label="To">
              <PocketSelect aria-label="To" value={to} onChange={(e) => setBuy(e.target.value)}>
                {targets.map((c) => (
                  <option key={c} value={c}>
                    {CURRENCY_NAME[c] ?? c}
                  </option>
                ))}
              </PocketSelect>
            </Field>
          </div>
          <Field label="Amount">
            <PocketInput aria-label="Amount" inputMode="decimal" unit={from} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          {ask.isError ? <Refused error={ask.error} /> : null}
        </div>
      )}
    </Dialog>
  )
}
