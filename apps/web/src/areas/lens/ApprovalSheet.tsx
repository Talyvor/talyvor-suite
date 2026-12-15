import { useId, useState } from 'react'
// B57.17 — the Decline form opened from the address.
import { useEffect } from 'react'
import { Link, useLocation, useNavigate, type To } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { inlineLink, playSound } from '@talyvor/ui'
import { Button, Dialog, Face, Field, Input, Layer, Money, SheetFrame, pocketFocusRing, showSnack, moneyMoved } from '@talyvor/ui/pocket'
import { WorkspaceLabel, approvalCapability } from '../../labels/workspace'
import { isSessionExpired } from '../../lib/productState'
import { APPROVALS_KEY, BOOK_KEY, OnThePhone, rulesKey, useKeys } from './AgentBank'
import { type AgentApproval, AgentBankError, agentBankApi } from './agentBankApi'
import { useMoney } from './money'
import { signApproval } from './passkeys'
import { useDecisionRecord } from './decisionRecord'
import { PaymentProofSection, TaskSays, stoppedSentence } from './PaymentProof'
import { networkName } from './AgentWalletActions'
import { useAssistantName } from './ConnectAI'

// ApprovalSheet.tsx — B57.15: the approval sheet (Pocket w-home+sheet-A, w-home+sheet-L), over the page you are on.
// ?approval=<id> on any page opens it, for links from pushes and emails, and so does /approvals#approval-<id>, the
// address B55.2's notifications open. It says what pays (Lens B57.11's paid_from), why it asks, the budget left after
// and when it expires; Approve and Decline are each signed over the approval's own challenge, as Approvals' rows are.

/** The approval whose sheet is open on this page, if any. */
function useOpenApproval(): string | null {
  const { pathname, search, hash } = useLocation()
  const asked = new URLSearchParams(search).get('approval')
  if (asked) return asked
  if (pathname === '/approvals' && hash.startsWith('#approval-')) return decodeURIComponent(hash.slice('#approval-'.length))
  return null
}

/** The address that opens approval `id`'s sheet over the page at `pathname` and `search`. */
export function approvalSheetTo({ pathname, search }: { pathname: string; search: string }, id: string): To {
  const q = new URLSearchParams(search)
  q.set('approval', id)
  return { pathname, search: `?${q}` }
}

/** B57.17 — approval `id`'s sheet opened on its Decline form: Approvals' d key. */
export function approvalDeclineTo(at: { pathname: string; search: string }, id: string): To {
  const q = new URLSearchParams(at.search)
  q.set('approval', id)
  q.set('decline', '1')
  return { pathname: at.pathname, search: `?${q}` }
}

/** Mounted once on every signed-in page: the sheet, while the address asks for one. */
export function ApprovalSheetHost() {
  const id = useOpenApproval()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  if (id === null) return null
  const close = () => {
    const q = new URLSearchParams(search)
    q.delete('approval')
    q.delete('decline')
    const rest = q.toString()
    navigate({ pathname, search: rest ? `?${rest}` : '' }, { replace: true })
  }
  return <ApprovalSheet key={id} id={id} onClose={close} />
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/**
 * B57.292 — who asks to be paid, and on which network, from Lens's sentence ("Fennel Scout asks to be paid 12.5 USDC on
 * base", B48.10), so Pocket can draw the amount as a figure and the network by name; null when the sentence says otherwise.
 */
export function requestAsker(a: Pick<AgentApproval, 'reason'>): { who: string; network: string } | null {
  const m = /^(.+?) asks to be paid .+ on ([\w-]+)$/.exec(a.reason ?? '')
  return m ? { who: m[1], network: networkName(m[2]) } : null
}

/** "Tomorrow at 09:17", "Today at 18:02" or "16 Nov at 09:17", on this device's clock. */
export function expiresText(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const at = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
  const ahead = Math.round((day(d) - day(now)) / 86_400_000)
  if (ahead === 0) return `Today at ${at}`
  if (ahead === 1) return `Tomorrow at ${at}`
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${at}`
}

/**
 * B68.10 — the one call that decides an approval, the sheet's and the thread's request card's: once the workspace holds
 * a key (signed), signed over that approval's own challenge (Lens refuses either decision unsigned then), otherwise sent
 * as it is.
 */
export async function decideApproval(id: string, decision: 'approve' | 'deny', signed: boolean, reason?: string, note?: string) {
  return agentBankApi.decide(id, decision, signed ? await signApproval(id) : undefined, undefined, reason, note)
}

/** What went wrong, in words: never Lens's sentence or a µLXC count (problem 8). */
export function refusal(err: unknown): string {
  if (err instanceof DOMException && err.name === 'NotAllowedError') return 'Cancelled. Nothing changed.'
  if (isSessionExpired(err)) return 'Nothing was decided. Sign in again, then try once more.'
  // B28.40 — over the second-approver line (Lens B28.315's codes): two different people approve, one of them the second approver.
  const code = err instanceof AgentBankError ? err.body.code : undefined
  if (code === 'same_approver') return WAITING_FOR_SECOND
  if (code === 'second_approver_needed') return 'Your second approver must be one of the two approvals. Nothing was paid.'
  if (code === 'approver_unknown') return 'Over the second approver line, only a person signed in to Talyvor can approve. Nothing was paid.'
  return 'Nothing was decided. You can try again.'
}

/** DESIGN.md P8: a Business payment over the second-approver line, after the first of its two approvals. */
export const WAITING_FOR_SECOND = 'Approved by you. Waiting for a second approver.'

const DECIDED: Record<string, string> = { approved: 'approved', used: 'approved and used', denied: 'declined' }

/** The frame while there is no approval to fill it: reading, unreadable, or not this workspace's. */
function SheetLine({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <Layer label="Approval" onClose={onClose} position="panel">
      <SheetFrame head={<span className="font-semibold text-ink">Approval</span>} amount={null} only={children} onClose={onClose} />
    </Layer>
  )
}

function ApprovalSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const list = useQuery({ queryKey: APPROVALS_KEY, queryFn: agentBankApi.approvals })
  const a = (list.data?.approvals ?? []).find((x) => x.id === id)
  if (list.isError) return <SheetLine onClose={onClose}>The approval could not be read just now. Close this and try again.</SheetLine>
  if (list.isPending) return <SheetLine onClose={onClose}>Reading…</SheetLine>
  if (!a) return <SheetLine onClose={onClose}>This workspace has no approval at this address.</SheetLine>
  return <Sheet a={a} onClose={onClose} />
}

function Sheet({ a, onClose }: { a: AgentApproval; onClose: () => void }) {
  const qc = useQueryClient()
  const titleId = useId()
  const keys = useKeys()
  const money = useMoney()
  const assistant = useAssistantName([a.connect_client_id])(a.connect_client_id)
  const book = useQuery({ queryKey: BOOK_KEY, queryFn: agentBankApi.book })
  const budgetLeft = a.budget_left_after_ulxc ?? null
  const rules = useQuery({ queryKey: rulesKey(a.agent_id), queryFn: () => agentBankApi.rules(a.agent_id), enabled: budgetLeft !== null })
  const [declining, setDeclining] = useState(false)
  const [why, setWhy] = useState('')
  // B28.42 — a note for the record, kept with either decision (Lens B28.317); the agent is never told it.
  const [note, setNote] = useState('')
  // B57.17 — ?decline=1 opens the Decline form, only where this browser may decide: the address does not get round B55.2.
  const { search } = useLocation()
  const declineAsked = new URLSearchParams(search).get('decline') === '1'
  const mayDecide = a.status === 'pending' && !keys.hold && !keys.onlyThePhone && !keys.noLiveKey
  useEffect(() => {
    if (declineAsked && mayDecide) setDeclining(true)
  }, [declineAsked, mayDecide])

  const agents = book.data?.agents ?? []
  const agent = agents.find((x) => x.id === a.agent_id)
  const name = agent?.name ?? 'Your agent'
  const record = useDecisionRecord([a], (id) => agents.find((x) => x.id === id)?.name ?? 'an agent')
  const noteField = (
    <Field label="Note for the record (optional, the agent does not see it)">
      <Input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
    </Field>
  )
  const paused = !!agent?.paused_at || !!book.data?.all_paused_at
  const uses = a.payee?.kind === 'listing' || (!a.payee && !!a.model)
  // B48.26 — another Talyvor agent's request to be paid by this one (Lens B48.10): it asks in its own currency, and
  // Lens's sentence says who asks, how much and on which network.
  const asked = a.payment_request_id ? { minor: a.amount_minor ?? 0, currency: a.currency || 'USDC' } : null
  const payeeName = asked ? 'the request to be paid' : a.payee ? a.payee.name || a.payee.id : a.model
  // B57.292 — as the sheet draws "Research wants to pay <amount> to Acme Hosting": "<agent> asks to be paid <amount> on Base".
  const asker = asked ? requestAsker(a) : null
  const from = a.paid_from ?? null
  // An account in another currency pays its own amount; otherwise the LXC the rules judge, dollars first.
  const ownCurrency = from?.kind === 'account' && from.currency !== 'USD'
  const amount = asked ? (
    <Money minor={asked.minor} currency={asked.currency} />
  ) : ownCurrency ? (
    <Money minor={from.amount_minor} currency={from.currency} />
  ) : (
    <Money ulxc={a.amount_ulxc} />
  )
  // The snack's title names the amount once, in dollars where the peg is known.
  const amountOnce = asked || ownCurrency ? amount : (money(a.amount_ulxc) ?? amount)

  const decide = useMutation({
    mutationFn: ({ decision, reason }: { decision: 'approve' | 'deny'; reason?: string }) =>
      decideApproval(a.id, decision, keys.signed, reason, note.trim() || undefined),
    onSuccess: (got, { decision }) => {
      playSound(decision === 'approve' ? 'approved' : 'declined')
      if (decision === 'approve') moneyMoved('in')
      onClose()
      showSnack(
        decision === 'approve' && got?.waiting_for_second_approver
          ? { title: WAITING_FOR_SECOND, line: 'Nothing is paid until a second person approves it.' }
          : decision === 'approve'
          ? {
              title: (
                <>
                  Approved: {payeeName}, {amountOnce}
                </>
              ),
              line: paused
                ? `${name} is paused: it goes through once ${name} runs again and sends it, within 24 hours.`
                : `It goes through the next time ${name} sends it, once, within 24 hours.${from?.kind === 'marketplace_bill' ? ' It goes on your monthly bill.' : ''}`,
            }
          : { title: `Declined. ${name}’s ${a.payee ? 'payment' : 'request'} is refused`, line: 'And the same request is refused without asking you for 24 hours.' },
      )
    },
    onError: () => playSound('refused'),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: APPROVALS_KEY }),
        qc.invalidateQueries({ queryKey: BOOK_KEY }),
        qc.invalidateQueries({ queryKey: ['agent-statement'] }),
      ]),
  })
  const failed = decide.isError ? (
    <p role="alert" className="text-body text-ink">
      {refusal(decide.error)}
    </p>
  ) : null

  if (declining) {
    const decline = () => decide.mutate({ decision: 'deny', reason: why.trim() || undefined })
    return (
      <Dialog
        open
        onClose={() => setDeclining(false)}
        title={`Decline ${name}’s ${a.payee ? 'payment' : 'request'}?`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setDeclining(false)}>
              Cancel
            </Button>
            <Button variant="danger" disabled={keys.hold || decide.isPending} onClick={decline}>
              Decline
            </Button>
          </>
        }
      >
        <p>
          {amount}
          {payeeName ? ` to ${payeeName}` : ''}. The same request is then refused without asking you for 24 hours.
        </p>
        <Field label="Why (optional, the agent sees it)">
          <Input
            autoFocus
            maxLength={200}
            placeholder="For example: not this month"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') decline()
            }}
          />
        </Field>
        {noteField}
        {failed}
        {keys.signed ? <p className="text-caption text-ink-3">Declining asks for your passkey.</p> : null}
      </Dialog>
    )
  }

  const facts: { label: React.ReactNode; value: React.ReactNode }[] = []
  // B48.26 — how far Talyvor trusts the agent asking to be paid: its owner's verified name, or that it is not verified.
  if (asked && a.trust) facts.push({ label: 'Who is asking', value: <span data-testid="approval-sheet-trust">{a.trust}</span> })
  // B52.42 — the connected assistant it was asked through (Lens's connect_client_id).
  if (assistant) facts.push({ label: 'Asked through', value: <span data-testid="approval-sheet-assistant">{assistant}</span> })
  if (a.over_second_approver_line) facts.push({ label: 'Why it’s asking', value: 'Over the second approver line' })
  else if (a.in_quiet_hours && a.asks_above_ulxc == null) facts.push({ label: 'Why it’s asking', value: 'Started in its quiet hours' })
  else if (a.payee_country_asked && a.asks_above_ulxc == null) facts.push({ label: 'Why it’s asking', value: 'Its payee’s country' })
  else if (a.payee_currency_asked && a.asks_above_ulxc == null) facts.push({ label: 'Why it’s asking', value: 'The currency its payee is paid in' })
  else if (a.asks_above_ulxc != null)
    facts.push({
      label: 'Why it’s asking',
      value: (
        <>
          It asks you above <Money ulxc={a.asks_above_ulxc} />
        </>
      ),
    })
  // B61.14 — the LXC balance is parked and not drawn, so a request it pays names no "Paid from".
  if (from && from.kind !== 'lxc') {
    const b = from.balance_minor
    facts.push({
      label: 'Paid from',
      value:
        b == null ? (
          from.name
        ) : (
          <>
            {from.name} (holds <Money minor={b} currency={from.currency} />)
          </>
        ),
    })
  }
  const limit = rules.data?.monthly_limit_ulxc ?? 0
  if (budgetLeft !== null && limit > 0) {
    const sign = budgetLeft < 0 ? '−' : ''
    const left = money(Math.abs(budgetLeft))
    const of = money(limit)
    facts.push({
      label: 'Budget left after',
      value: (
        <span data-testid="approval-budget-left" className="font-figure">
          {left !== null && of !== null ? `${sign}${left} of ${of}` : '…'}
        </span>
      ),
    })
  }
  // B57.239 — once Lens reads it expired, its end is past: the fact says it expired, not when it expires.
  if (a.expires_at) facts.push({ label: a.status === 'expired' ? 'Expired' : 'Expires', value: expiresText(a.expires_at) })

  const pending = a.status === 'pending'
  const decides = pending && !keys.onlyThePhone && !keys.noLiveKey
  const closeButton = (
    <Button variant="secondary" size="lg" className="w-full" onClick={onClose}>
      Close
    </Button>
  )
  const ownAgent = (id: string) => agents.some((x) => x.id === id)

  return (
    <Layer labelledBy={titleId} onClose={onClose} position="panel">
      <SheetFrame
        onClose={onClose}
        head={
          <>
            <Link to={`/agents/${a.agent_id}`} aria-label={`Open ${name}`} className={`block rounded-pill leading-none ${pocketFocusRing}`}>
              <Face agent={agent ?? { id: a.agent_id, name }} state={agent?.paused_at ? 'asleep' : 'happy'} size={40} waiting={pending} />
            </Link>
            <div className="min-w-0">
              <div id={titleId} className="font-semibold text-ink">
                {asked ? (asker ? `${asker.who} asks to be paid` : a.reason || `${name} is asked to pay a request`) : `${name} wants to ${uses ? 'use' : 'pay'}`}
              </div>
              {asked ? (
                a.memo ? <div className="text-caption text-ink-3">{a.memo}</div> : null
              ) : a.memo || a.reason ? (
                <div className="text-caption text-ink-3">{a.memo || a.reason}</div>
              ) : null}
              <TaskSays task={a.task} className="text-caption text-ink-2" />
            </div>
          </>
        }
        label={<WorkspaceLabel capability={approvalCapability(a, ownAgent)} />}
        amount={
          asked ? (
            <Money minor={asked.minor} currency={asked.currency} size="sheet" />
          ) : ownCurrency ? (
            <Money minor={from.amount_minor} currency={from.currency} size="sheet" />
          ) : (
            <Money ulxc={a.amount_ulxc} size="sheet" />
          )
        }
        to={
          asker ? (
            <span data-testid="approval-sheet-network">on {asker.network}</span>
          ) : payeeName && !asked ? (
            <>
              to{' '}
              {a.payee?.kind === 'agent' ? (
                <Link to={`/agents/${a.payee.id}`} className={`${inlineLink} font-semibold`}>
                  {payeeName}
                </Link>
              ) : (
                <b className="text-ink">{payeeName}</b>
              )}
            </>
          ) : null
        }
        facts={facts}
        only={
          decides ? (
            `This approves this payment only.${keys.signed ? ' Approving or declining asks for your passkey.' : ''}`
          ) : a.status === 'approved' && a.expires_at ? (
            // B57.239 — an approval not used yet says until when, on the sheet's line under its facts (w-home+sheet-A's
            // "You approved this payment"), in #1411's words.
            <span data-testid="approval-sheet-ends">
              Not used yet: it goes through the next time {name} sends it, once, until {lower(expiresText(a.expires_at))}. After that it expires
              and {name} asks you again.
            </span>
          ) : undefined
        }
        actions={
          !pending ? (
            <>
              <p className="text-body text-ink" data-testid="approval-sheet-state">
                {a.status !== 'expired'
                  ? `Already decided: ${DECIDED[a.status] ?? 'closed'}.`
                  : a.decided_at
                  ? `This approval expired: ${name} did not use it within 24 hours, so nothing was paid. If ${name} asks again, it waits for you again.`
                  : `This request expired. If ${name} asks again, it waits for you again.`}
              </p>
              {/* B28.42 — who decided it, and the note they kept. */}
              {record.by(a) || a.decision_note ? (
                <p className="text-body text-ink-2" data-testid="approval-sheet-record">
                  {record.by(a) ? `${a.status === 'denied' ? 'Declined' : 'Approved'}${record.by(a)}.` : null}
                  {record.note(a)}
                </p>
              ) : null}
              {/* B62.10 — a payment it approved that was stopped says why (Lens B62.9), and a used one opens its proof. */}
              {a.stopped ? (
                <p className="text-body text-danger" data-testid="approval-stopped">
                  {stoppedSentence(a.stopped.changed)}
                </p>
              ) : null}
              {a.status === 'used' ? <PaymentProofSection entry={a.id} task={a.task} /> : null}
              {closeButton}
            </>
          ) : !decides ? (
            <>
              <OnThePhone>Approve this on your phone: it is waiting in Talyvor there.</OnThePhone>
              {closeButton}
            </>
          ) : (
            <>
              {paused ? (
                <p className="rounded-inset bg-tangerine-50 px-3.5 py-2.5 text-body text-ink" data-testid="approval-sheet-paused">
                  {name} is paused: nothing goes through until it runs again. An approval lasts 24 hours.
                </p>
              ) : null}
              {a.waiting_for_second_approver ? (
                <p className="rounded-inset bg-tangerine-50 px-3.5 py-2.5 text-body text-ink" data-testid="approval-sheet-second">
                  Approved once. Waiting for a second approver.
                </p>
              ) : null}
              {noteField}
              {failed}
              <Button size="lg" className="w-full" disabled={keys.hold || decide.isPending} onClick={() => decide.mutate({ decision: 'approve' })}>
                {keys.signed ? 'Approve with your passkey' : 'Approve'}
              </Button>
              <Button variant="secondary" size="lg" className="w-full" disabled={keys.hold || decide.isPending} onClick={() => setDeclining(true)}>
                Decline
              </Button>
            </>
          )
        }
      />
    </Layer>
  )
}
