import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Chip, Field, Icon, Input, Money, Row, Select, pocketFocusRing, type ChipTone, moneyMoved } from '@talyvor/ui/pocket'
import { inlineLink, playSound } from '@talyvor/ui'
import { OnThePhone, SCHEDULES_KEY, useKeys } from './AgentBank'
import { NETWORKS, STATUS, cryptoSendsKey, feeText, networkName, sendsTo, shortAddress } from './AgentCryptoSend'
import { formatWhen } from './format'
import { assertOver, createScheduleSigned, scheduleRefusal } from './passkeys'
import { Note, PanelForm, readFailure } from './WalletMoney'
import {
  AgentBankError,
  type Agent,
  type AgentSchedule,
  type CryptoBatch,
  type CryptoBatchChallenge,
  type CryptoBatchRequest,
  type CryptoBatchResult,
  agentBankApi,
  cryptoSendApi,
  newMoveKey,
  refusalText,
  usdcMinorOf,
} from './agentBankApi'

// AgentCryptoRepeat.tsx — B48.57: the rest of B48.13 on an agent's crypto wallet (Lens B48.13).
// "Repeat this payment": a standing order of USDC out of the agent's crypto wallet to a 0x address, name.eth or saved
// name, every hour, day, week or month from a first day until an end, signed with the owner's passkey over Lens's
// challenge for exactly that order. Each tick pays on its own inside the agent's spend permission; one outside it waits
// on Approvals, saying why (AgentCryptoSend's AwaitingCryptoSend).
// "Pay several": many lines pasted or added, one network; Review asks Lens for every line's quote and the one challenge,
// under the batch's own Idempotency-Key, kept until Lens answers; Pay signs them all with one passkey. Each line is paid
// once and fails alone, and its result is shown line by line.

const EVERY: { value: AgentSchedule['every']; words: string }[] = [
  { value: 'hour', words: 'Every hour' },
  { value: 'day', words: 'Every day' },
  { value: 'week', words: 'Every week' },
  { value: 'month', words: 'Every month' },
]

/** A day as the tick's time: nine in the morning, UTC, as Pay's standing orders are set. */
const morningOf = (date: string) => `${date}T09:00:00Z`
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const minorText = (minor: number) => {
  const whole = Math.floor(minor / 1e6)
  const frac = String(minor % 1e6).padStart(6, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : String(whole)
}

/** What "Repeat this payment" starts from: the send just made, or nothing. */
export interface RepeatFrom {
  to: string
  network: string
  amount_minor: number
}

/** The agent's standing orders out of its crypto wallet, each with Stop. */
function CryptoStandingOrders({ agent }: { agent: Agent }) {
  const qc = useQueryClient()
  const schedules = useQuery({ queryKey: SCHEDULES_KEY, queryFn: agentBankApi.schedules })
  const stop = useMutation({ mutationFn: (sid: string) => agentBankApi.stopSchedule(sid), onSettled: () => qc.invalidateQueries({ queryKey: SCHEDULES_KEY }) })
  if (schedules.isPending) return <p className="text-body text-ink-3">Reading…</p>
  if (schedules.isError) return <p className="text-body text-ink-2">{readFailure(schedules.error, `${agent.name}’s repeat payments`)}</p>
  const mine = (schedules.data.schedules ?? []).filter((s) => s.from_agent_id === agent.id && s.to_crypto && s.active)
  return (
    <section aria-label="Repeat payments" className="grid gap-1" data-testid="crypto-repeat-list">
      <h3 className="font-semibold text-ink">Repeat payments</h3>
      {mine.length === 0 ? (
        <p className="text-body text-ink-3">{agent.name} repeats no USDC payment yet.</p>
      ) : (
        mine.map((s) => (
          <div key={s.id} data-crypto-schedule={s.id} className="border-t border-line first:border-t-0">
            <Row
              wrap
              title={`To ${s.to_crypto && s.to_crypto !== s.crypto_address ? `${s.to_crypto} (${shortAddress(s.crypto_address ?? '')})` : shortAddress(s.to_crypto ?? '')}`}
              line={
                <span>
                  {EVERY.find((e) => e.value === s.every)?.words ?? s.every} on {networkName(s.network ?? '')} · next <span className="font-figure">{formatWhen(s.next_run_at)}</span>
                  {s.end_at ? (
                    <>
                      {' '}
                      · ends <span className="font-figure">{formatWhen(s.end_at)}</span>
                    </>
                  ) : null}
                  {s.paused ? ' · paused' : ''}
                </span>
              }
              amount={<Money minor={s.amount_minor ?? 0} currency="USDC" />}
              action={
                <Button variant="secondary" size="sm" aria-label={`Stop the repeat payment to ${s.to_crypto}`} disabled={stop.isPending} onClick={() => stop.mutate(s.id)}>
                  Stop
                </Button>
              }
            />
          </div>
        ))
      )}
      {stop.isError ? <Note ok={false}>{refusalText(stop.error)}</Note> : null}
    </section>
  )
}

/** Repeat this payment: to, network, amount, every, first day and end → signed with the owner's passkey → the order. */
export function RepeatCryptoPayment({ agent, from }: { agent: Agent; from?: RepeatFrom }) {
  const qc = useQueryClient()
  const [to, setTo] = useState(from?.to ?? '')
  const [network, setNetwork] = useState(from?.network ?? NETWORKS[0].value)
  const [amount, setAmount] = useState(from ? minorText(from.amount_minor) : '')
  const [every, setEvery] = useState<AgentSchedule['every']>('month')
  const [first, setFirst] = useState(() => inDays(from ? 30 : 1))
  const [end, setEnd] = useState('')
  const { onlyThePhone } = useKeys()
  const minor = usdcMinorOf(amount)
  const ready = to.trim() !== '' && minor !== null && first !== '' && (end === '' || end > first)
  const create = useMutation({
    mutationFn: () =>
      createScheduleSigned(agent.id, {
        to_agent_id: '',
        to_listing_id: '',
        to_crypto: to.trim(),
        network,
        amount_ulxc: 0,
        amount_minor: minor ?? 0,
        memo: '',
        every,
        first_run_at: morningOf(first),
        ...(end !== '' ? { end_at: morningOf(end) } : {}),
      }),
    onSuccess: () => setAmount(''),
    onSettled: () => qc.invalidateQueries({ queryKey: SCHEDULES_KEY }),
  })
  const made = create.data
  return (
    <div className="grid gap-4" data-testid="crypto-repeat">
      <PanelForm onSubmit={() => (ready && !onlyThePhone && !create.isPending ? create.mutate() : undefined)}>
        <Field label="Wallet address, name.eth or saved name">
          <Input placeholder="0x… or name.eth" spellCheck={false} autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <div className="grid gap-3 wide:grid-cols-2">
          <Field label="Network">
            <Select value={network} onChange={(e) => setNetwork(e.target.value)}>
              {NETWORKS.map((n) => (
                <option key={n.value} value={n.value}>
                  {n.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Amount in USDC">
            <Input inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Every">
            <Select value={every} onChange={(e) => setEvery(e.target.value as AgentSchedule['every'])}>
              {EVERY.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.words}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="First day">
            <Input type="date" value={first} onChange={(e) => setFirst(e.target.value)} />
          </Field>
          <Field label="End (optional)">
            <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <p className="flex items-start gap-2 rounded-card-tight bg-cloud p-3.5 text-body text-ink-2">
          <Icon name="key" size={16} />
          <span>Each payment inside {agent.name}’s spend permission goes on its own. One outside it waits for you on Approvals.</span>
        </p>
        {onlyThePhone ? (
          <OnThePhone>Set up this repeat payment with a passkey on this browser: add this browser first.</OnThePhone>
        ) : (
          <div>
            <Button
              type="submit"
              disabled={create.isPending}
              disabledReason={ready ? undefined : end !== '' && end <= first ? 'Pick an end after the first day' : 'Type who it goes to and an amount first'}
            >
              {create.isPending ? 'Setting up…' : 'Repeat this payment'}
            </Button>
          </div>
        )}
        {create.isError ? <Note ok={false}>{scheduleRefusal(create.error)}</Note> : null}
        {made ? (
          <p role="status" data-testid="crypto-repeat-made" className="text-body text-ink">
            <Money minor={made.amount_minor ?? 0} currency="USDC" /> to {made.to_crypto} {EVERY.find((e) => e.value === made.every)?.words.toLowerCase() ?? made.every}, first on{' '}
            <span className="font-figure">{formatWhen(made.next_run_at)}</span>
            {made.end_at ? (
              <>
                , last before <span className="font-figure">{formatWhen(made.end_at)}</span>
              </>
            ) : null}
            .
          </p>
        ) : null}
      </PanelForm>
      <div className="border-t border-line pt-3">
        <CryptoStandingOrders agent={agent} />
      </div>
    </div>
  )
}

interface Line {
  to: string
  amount: string
}

const emptyLine = (): Line => ({ to: '', amount: '' })

/** "0x…, 1.5" or "name.eth 2" a line: the address first, the amount last. */
function parseLines(text: string): Line[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .map((l) => {
      const parts = l.split(/[\s,;]+/).filter((p) => p !== '')
      return { to: parts[0] ?? '', amount: parts.length > 1 ? parts[parts.length - 1] : '' }
    })
}

/** A batch Lens did not answer may have gone: pressing Pay again under the same key pays each line once. */
function batchFailure(err: unknown): string {
  if (err instanceof DOMException && err.name === 'NotAllowedError') return 'Cancelled. Nothing was sent.'
  return err instanceof AgentBankError && err.status < 500 ? refusalText(err) : 'There was no answer. Press Pay again: each line is paid once, however many times you press.'
}

/** Pay signs over Lens's challenge asked again for the same body and key; a line that now resolves elsewhere, or for
 *  another amount, than the one reviewed is refused here, and nothing is signed or sent. */
async function payBatch(agentID: string, body: CryptoBatchRequest, key: string, reviewed: CryptoBatchResult[]): Promise<CryptoBatch> {
  const c = await cryptoSendApi.batchChallenge(agentID, body, key)
  for (const l of c.lines ?? []) {
    const r = reviewed.find((x) => x.line === l.line)
    if (l.quote && (!r?.quote || r.quote.to.toLowerCase() !== l.quote.to.toLowerCase() || r.quote.amount_minor !== l.quote.amount_minor)) {
      throw new AgentBankError(409, `/api/agents/${agentID}/crypto-batches/challenge`, `The address changed: line ${l.line + 1}, ${l.to}, now goes to ${l.quote.to}, not the address you reviewed. Nothing was sent: review it again.`)
    }
  }
  return cryptoSendApi.sendBatch(agentID, body, key, (c.allow_credentials ?? []).length > 0 ? await assertOver(c) : undefined)
}

/** A line's status in words: a send's as Send USDC says it, or Ready before it is paid, or Failed when it never became
 *  a send. Read when drawn, as AgentCryptoSend imports this file too. */
function lineStatus(status: CryptoBatchResult['status']): { words: string; tone: ChipTone } {
  if (status === 'quoted') return { words: 'Ready', tone: 'plain' }
  if (status === 'failed') return { words: 'Failed', tone: 'bad' }
  return STATUS[status] ?? { words: status, tone: 'plain' }
}

/** One line: who it goes to, how it stands, why it failed or waits, and its transaction. */
function BatchLine({ l, network }: { l: CryptoBatchResult; network: string }) {
  const q = l.send ?? l.quote
  const st = lineStatus(l.status)
  const why =
    l.status === 'failed' || l.status === 'refused'
      ? l.reason || l.send?.reason || 'Nothing was sent.'
      : l.status === 'awaiting_owner'
        ? 'A first send to a new address waits for you on Approvals.'
        : l.status === 'quoted' && q
          ? `Network fee at most ${feeText(q.max_fee_wei)}`
          : ''
  return (
    <div data-testid="crypto-batch-line" data-line={l.line} className="border-t border-line first:border-t-0">
      <Row
        wrap
        title={`${l.line + 1}. To ${q ? sendsTo(q) : l.to}`}
        line={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Chip tone={st.tone}>{st.words}</Chip>
            {why ? <span className="whitespace-normal">{why}</span> : null}
            {l.status === 'quoted' && l.quote?.new_address ? <span>A new address</span> : null}
            {l.send?.explorer_url ? (
              <a href={l.send.explorer_url} target="_blank" rel="noreferrer" className={`font-semibold text-ink ${inlineLink}`}>
                See it on the explorer
              </a>
            ) : null}
            {l.status === 'quoted' ? null : <span>{networkName(network)}</span>}
          </span>
        }
        amount={<Money minor={l.amount_minor} currency="USDC" />}
      />
    </div>
  )
}

/** The batch once paid, each line read again while any is still on its way. */
function BatchResult({ agent, paid }: { agent: Agent; paid: CryptoBatch }) {
  const batch = useQuery({
    queryKey: ['agent-crypto-batch', agent.id, paid.id],
    queryFn: () => cryptoSendApi.batch(agent.id, paid.id),
    initialData: paid,
    refetchInterval: (q) => ((q.state.data?.lines ?? []).some((l) => l.status === 'sending' || l.status === 'sent') ? 5000 : false),
  })
  const lines = batch.data.lines ?? []
  return (
    <section aria-label="Each line" className="grid gap-1" data-testid="crypto-batch-result" role="status">
      <h3 className="font-semibold text-ink">Each line</h3>
      {lines.map((l) => (
        <BatchLine key={l.line} l={l} network={batch.data.network} />
      ))}
    </section>
  )
}

/** Pay several: lines pasted or added → each line's quote and the total → Pay, one passkey → each line's result. */
export function PayCryptoSeveral({ agent }: { agent: Agent }) {
  const qc = useQueryClient()
  const [lines, setLines] = useState<Line[]>([emptyLine()])
  const [pasted, setPasted] = useState('')
  const [network, setNetwork] = useState(NETWORKS[0].value)
  const [reviewed, setReviewed] = useState<{ body: CryptoBatchRequest; c: CryptoBatchChallenge } | null>(null)
  // One key per batch, kept through every retry until Lens answers it.
  const [key, setKey] = useState(newMoveKey)
  const { onlyThePhone } = useKeys()
  const ready = lines.length > 0 && lines.every((l) => l.to.trim() !== '' && usdcMinorOf(l.amount) !== null)
  const body = (): CryptoBatchRequest => ({ network, token: 'USDC', lines: lines.map((l) => ({ to: l.to.trim(), amount_minor: usdcMinorOf(l.amount) ?? 0 })) })
  const ask = useMutation({
    mutationFn: (b: CryptoBatchRequest) => cryptoSendApi.batchChallenge(agent.id, b, key).then((c) => ({ body: b, c })),
    onSuccess: setReviewed,
  })
  const pay = useMutation({
    mutationFn: (r: { body: CryptoBatchRequest; c: CryptoBatchChallenge }) => payBatch(agent.id, r.body, key, r.c.lines ?? []),
    onSuccess: () => {
      playSound('sent')
      moneyMoved('out')
    },
    onError: () => playSound('refused'),
    onSettled: () => qc.invalidateQueries({ queryKey: cryptoSendsKey(agent.id) }),
  })
  const change = () => {
    // Another batch is another key: Lens refuses a different batch under a key it has seen.
    setReviewed(null)
    setKey(newMoveKey())
    ask.reset()
    pay.reset()
  }
  const again = () => {
    change()
    setLines([emptyLine()])
  }
  const setLine = (i: number, l: Partial<Line>) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, ...l } : x)))

  if (pay.data) {
    return (
      <div className="grid gap-4" data-testid="crypto-batch">
        <BatchResult agent={agent} paid={pay.data} />
        <div>
          <Button variant="secondary" onClick={again}>
            Pay several more
          </Button>
        </div>
      </div>
    )
  }

  if (reviewed) {
    const quoted = (reviewed.c.lines ?? []).filter((l) => l.status === 'quoted')
    const total = quoted.reduce((n, l) => n + l.amount_minor, 0)
    return (
      <div className="grid gap-3" data-testid="crypto-batch">
        <section aria-label="Each line’s quote" className="grid gap-1" data-testid="crypto-batch-quotes">
          {(reviewed.c.lines ?? []).map((l) => (
            <BatchLine key={l.line} l={l} network={reviewed.body.network} />
          ))}
        </section>
        <p className="flex items-baseline justify-between border-t border-line pt-3 text-reading">
          <span className="font-semibold text-ink">You send, on {networkName(reviewed.body.network)}</span>
          <span data-testid="crypto-batch-total" className="font-display text-title font-bold">
            <Money minor={total} currency="USDC" />
          </span>
        </p>
        {quoted.length < (reviewed.c.lines ?? []).length ? <p className="text-body text-ink-2">A line that failed is not sent. The others are paid without it.</p> : null}
        {onlyThePhone ? (
          <OnThePhone>Pay these lines with a passkey on this browser: add this browser first.</OnThePhone>
        ) : (
          <Button size="lg" className="w-full" disabled={pay.isPending || quoted.length < 1} onClick={() => pay.mutate(reviewed)}>
            {pay.isPending ? 'Paying…' : `Pay ${quoted.length} ${quoted.length === 1 ? 'line' : 'lines'}`}
          </Button>
        )}
        <Button variant="secondary" className="w-full" disabled={pay.isPending} onClick={change}>
          Change
        </Button>
        <p className="flex items-start gap-2 rounded-card-tight bg-cloud p-3.5 text-body text-ink-2">
          <Icon name="key" size={16} />
          <span>Your passkey or Face ID asks once, for every line, before anything is sent.</span>
        </p>
        {pay.isError ? <Note ok={false}>{batchFailure(pay.error)}</Note> : null}
      </div>
    )
  }

  return (
    <div className="grid gap-4" data-testid="crypto-batch">
      <div className="grid gap-1.5">
        <label htmlFor={`batch-paste-${agent.id}`} className="text-body font-semibold text-ink-2">
          Paste lines: one address and amount a line
        </label>
        <textarea
          id={`batch-paste-${agent.id}`}
          rows={3}
          spellCheck={false}
          placeholder={'0x…, 25\nname.eth 10'}
          className={`w-full rounded-control bg-page px-3.5 py-2.5 font-figure text-reading text-ink shadow-edge placeholder:text-faint transition-colors duration-200 hover:border-rule-strong disabled:cursor-not-allowed disabled:opacity-50 ${pocketFocusRing}`}
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
        />
        <div>
          <Button
            variant="secondary"
            size="sm"
            disabledReason={parseLines(pasted).length < 1 ? 'Paste an address and an amount first' : undefined}
            onClick={() => {
              setLines((ls) => [...ls.filter((l) => l.to.trim() !== '' || l.amount.trim() !== ''), ...parseLines(pasted)])
              setPasted('')
            }}
          >
            Add these lines
          </Button>
        </div>
      </div>
      <PanelForm onSubmit={() => (ready && !ask.isPending ? ask.mutate(body()) : undefined)}>
        <Field label="Network">
          <Select value={network} onChange={(e) => setNetwork(e.target.value)}>
            {NETWORKS.map((n) => (
              <option key={n.value} value={n.value}>
                {n.name}
              </option>
            ))}
          </Select>
        </Field>
        {lines.map((l, i) => (
          <div key={i} className="flex flex-wrap items-end gap-3" data-testid="crypto-batch-input">
            <Field className="min-w-0 grow basis-64" label={`Line ${i + 1} address`}>
              <Input placeholder="0x…, name.eth or saved name" spellCheck={false} autoComplete="off" value={l.to} onChange={(e) => setLine(i, { to: e.target.value })} />
            </Field>
            <Field className="w-40 shrink-0" label={`Line ${i + 1} amount in USDC`}>
              <Input inputMode="decimal" placeholder="0.00" value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} />
            </Field>
            <Button variant="secondary" size="sm" aria-label={`Remove line ${i + 1}`} disabledReason={lines.length > 1 ? undefined : 'A batch keeps at least one line'} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
              Remove
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
            Add a line
          </Button>
          <Button type="submit" disabled={ask.isPending} disabledReason={ready ? undefined : 'Type an address and an amount on every line first'}>
            {ask.isPending ? 'Reading the quotes…' : 'Review'}
          </Button>
        </div>
        {ask.isError ? <Note ok={false}>{refusalText(ask.error)}</Note> : null}
      </PanelForm>
    </div>
  )
}
