import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { cn, inlineLink } from '@talyvor/ui'
import {
  Button as PocketButton,
  Card,
  Chip,
  EmptyState,
  Face,
  Facts,
  Icon,
  Money,
  RoomBadge,
  Row,
  Select,
  pocketFocusRing,
  showSnack,
  type ChipTone,
} from '@talyvor/ui/pocket'
import { Region, RegionScreen } from '../../components/Region'
import { WorkspaceLabel, approvalCapability } from '../../labels/workspace'
import { ApiError } from '../../lib/api'
import { isSessionExpired } from '../../lib/productState'
import {
  APPROVALS_KEY,
  BOOK_KEY,
  DECIDED,
  MANDATE_REQUESTS_KEY,
  MandateRequestRow,
  PAYEE_KIND,
  PREPARED_KEY,
  PreparedRow,
  SWIPE_PX,
  preparedBy,
  preparedWords,
  useKeys,
} from './AgentBank'
import { AllowedUpTo, AlwaysAllow } from './AlwaysAllow'
import { approvalDeclineTo, approvalSheetTo, expiresText, requestAsker } from './ApprovalSheet'
import { agentBankApi, useAccount, type Agent, type AgentApproval, type PayeeAllowance, type PaymentRequest } from './agentBankApi'
import { formatDecided } from './format'
import { signApproval } from './passkeys'
import { AccountStatement, StatementDownloads, accountOwner, balanceName, statementPeriods } from './AccountStatement'
import { MONEY_ACCOUNTS_KEY } from './Invoices'
import { DESIGN_ATTR } from '../../pocketPending'
import { CardExport } from './CardDisputes'
import { TaskSays, stoppedSentence } from './PaymentProof'
import { ListFileDownload } from './ListFile'
import { AwaitingCryptoSend, useCryptoSendsWaiting } from './AgentCryptoSend'
import { LIMIT_REQUESTS_KEY, LimitRequestRow, agentLimitRequests } from './LimitRequests'
import { useAssistantName } from './ConnectAI'
import { useDecisionRecord } from './decisionRecord'

// B28.7 — the sidebar is wallet-first: Approvals and Statements are destinations of their own, not
// regions a person scrolls to inside Agent Wallets. Both read the same cache as Agent Wallets and Home,
// so a decision made on any of them is the figure the others show.

function readFailure(err: unknown, what: string): string {
  return isSessionExpired(err) ? `${what} can’t be read until you sign in again.` : `${what} could not be read just now.`
}

function useAgentNames() {
  const book = useQuery({ queryKey: BOOK_KEY, queryFn: agentBankApi.book })
  const agents = book.data?.agents ?? []
  return { book, agents, nameOf: (id: string) => agents.find((a) => a.id === id)?.name ?? 'an agent' }
}

/** B28.45 — how often the sidebar asks again while the tab is showing. */
export const PENDING_POLL_MS = 10_000

/**
 * How many approvals and prepared payments are waiting for a person — the sidebar's badge. Null until it is known.
 * B28.45: live. An agent files an approval, or a person decides one from a push or another device,
 * with no click on this page — so the count is read again every PENDING_POLL_MS while the tab is
 * showing, and on coming back to it. B17.322: a read that fails keeps the last count and the polling,
 * so a busy minute does not freeze the badge; only a 401 or 403 verdict stops it.
 */
export function usePendingApprovals(): number | null {
  const poll = {
    refetchInterval: (q: { state: { error: unknown } }) => {
      const err = q.state.error
      return err instanceof ApiError && (err.status === 401 || err.status === 403) ? false : PENDING_POLL_MS
    },
    refetchOnWindowFocus: true,
  }
  const list = useQuery({ queryKey: APPROVALS_KEY, queryFn: agentBankApi.approvals, ...poll })
  // B55.10 — a payment Chat or an assistant prepared waits for a person too, so the badge counts it.
  const prepared = useQuery({ queryKey: PREPARED_KEY, queryFn: agentBankApi.pendingPaymentRequests, ...poll })
  // B55.40 — and so does an agent's mandate request.
  const mandates = useQuery({ queryKey: MANDATE_REQUESTS_KEY, queryFn: agentBankApi.requestedMandates, ...poll })
  // B28.44 — and an agent's request for a higher daily limit.
  const limits = useQuery({ queryKey: LIMIT_REQUESTS_KEY, queryFn: agentBankApi.limitRequests, ...poll })
  // B57.202 — and an agent's send to a new address. Read once and on focus, not polled: one read per agent; Approvals and the
  // agent's Send USDC panel refresh the same lists.
  const { shows } = useAccount()
  const book = useQuery({ queryKey: BOOK_KEY, queryFn: agentBankApi.book, enabled: Boolean(shows?.onChain) })
  const sends = useCryptoSendsWaiting(book.data?.agents ?? [], Boolean(shows?.onChain))
  return list.data
    ? (list.data.approvals ?? []).filter((a) => a.status === 'pending').length +
        (prepared.data?.requests ?? []).length +
        (mandates.data?.granted ?? []).filter((m) => m.status === 'requested').length +
        agentLimitRequests(limits.data).length +
        sends.waiting.length
    : null
}

/** B57.17 — Approvals in Pocket. */
export function ApprovalsScreen() {
  return <ApprovalsPage />
}

// B57.17 — /approvals as Pocket's w-approvals. What waits for the person (each agent's request and each
// payment Chat or an assistant prepared, with Review), the newest five decided with their date, how approving works, and a
// way to each agent's rules. Deciding happens in B57.15's sheet; a and d decide the focused row from the keyboard. The keys
// are on Approvals and devices (B57.43).

/** The newest this many decided approvals are listed. */
export const DECIDED_SHOWN = 5

const DECIDED_TONE: Record<string, ChipTone> = { approved: 'good', used: 'good', denied: 'bad', expired: 'bad' }

/** B57.162 — the prepared payments approved, cancelled or expired (Lens B57.161), listed in Decided with the agents' requests. */
const DECIDED_PREPARED_KEY = ['money-payment-requests', 'decided']
const PREPARED_TONE: Record<string, ChipTone> = { approved: 'good', cancelled: 'bad', expired: 'bad' }
// Lens says how each was decided ("Approved and paid"); these are its words for a request it sent without one.
const PREPARED_DECIDED: Record<string, string> = { approved: 'Approved', cancelled: 'Declined', expired: 'Expired' }

/** A decided prepared payment, as w-approvals draws it: "A payment to Northwind Data", "Prepared by Chat · today at 10:31". */
function DecidedPreparedRow({ r, nameOf }: { r: PaymentRequest; nameOf: (id: string) => string }) {
  const items = r.items ?? []
  return (
    <div data-decided={r.id} className="border-t border-line first:border-t-0">
      <Row
        wrap
        leading={<RoomBadge icon={<Icon name="chat" />} />}
        title={items.length === 1 ? `A payment to ${items[0].payee_name}` : `${items.length} payments`}
        line={
          <>
            Prepared by {preparedBy(r.client)} · <span className="font-figure">{formatDecided(r.decided_at ?? r.created_at)}</span>
          </>
        }
        amount={preparedWords(r, nameOf).total}
        action={<Chip tone={PREPARED_TONE[r.status] ?? 'plain'}>{r.decision || PREPARED_DECIDED[r.status] || 'Closed'}</Chip>}
      />
    </div>
  )
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
// "Tomorrow at 09:17" inside a line: "expires tomorrow at 09:17", and "16 Nov" keeps its capital.
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** A card's title, as Pocket draws it (pocket.css .h3). */
function Title({ children }: { children: React.ReactNode }) {
  return <h2 className="font-display text-reading font-bold text-ink">{children}</h2>
}

/** What a request is, in words: its memo, the agent's reason, or the kind of thing it pays (B55.31). */
function whatOf(a: AgentApproval): string {
  if (a.memo) return a.memo
  if (a.payment_request_id) return 'A request to be paid'
  if (a.reason) return a.reason
  if (a.model) return `A request to ${a.model}`
  return a.payee ? capital(`a payment to ${PAYEE_KIND[a.payee.kind] ?? 'an account'}`) : 'A payment'
}

/**
 * Where it is paid from: "from its US dollar account", "on your monthly marketplace bill"; nothing when `what` says it
 * already, or when it is the LXC balance (B61.14: parked, and not drawn).
 */
function whereOf(a: AgentApproval, agentName: string, what: string): string | null {
  const from = a.paid_from
  if (!from || from.kind === 'lxc') return null
  const own = `${agentName}’s `
  const where =
    from.kind === 'marketplace_bill' ? 'on your monthly marketplace bill' : `from ${from.name.startsWith(own) ? `its ${from.name.slice(own.length)}` : from.name}`
  return what.includes(where) ? null : where
}

/** B52.42 — "asked through Claude", for a request a connected assistant filed; nothing when `what` names it already. */
function throughOf(assistant: string | null, what: string): string | null {
  if (!assistant || what.includes(`asked by ${assistant}`)) return null
  return `asked through ${assistant === 'A connected assistant' ? 'a connected assistant' : assistant}`
}

/** The amount as the sheet shows it: an account in another currency pays its own amount; otherwise the LXC, dollars first. */
function amountOf(a: AgentApproval) {
  // B48.26 — another Talyvor agent's request to be paid asks in its own currency, never LXC.
  if (a.payment_request_id) return <Money minor={a.amount_minor ?? 0} currency={a.currency || 'USDC'} />
  const from = a.paid_from
  return from?.kind === 'account' && from.currency !== 'USD' ? <Money minor={from.amount_minor} currency={from.currency} /> : <Money ulxc={a.amount_ulxc} />
}

/** "Research wants to pay Acme Hosting", the agent and a listing as links. */
function Asks({ a, agent, name }: { a: AgentApproval; agent: Agent | undefined; name: string }) {
  // B48.26 — another Talyvor agent asks this one to pay its request: Lens's sentence ("Remy asks to be paid 12.5 USDC on
  // base") says who asks, how much and where, and the trust Talyvor has in it follows.
  if (a.payment_request_id) return <RequestAsks a={a} />
  const uses = a.payee?.kind === 'listing' || (!a.payee && !!a.model)
  const payee = a.payee ? a.payee.name || a.payee.id : a.model
  return (
    <span className="whitespace-normal">
      {agent ? (
        <Link to={`/agents/${encodeURIComponent(a.agent_id)}`} className={inlineLink}>
          {name}
        </Link>
      ) : (
        name
      )}{' '}
      wants to {uses ? 'use' : 'pay'}
      {payee ? ' ' : null}
      {a.payee?.kind === 'listing' ? (
        <Link to={`/marketplace/listings/${encodeURIComponent(a.payee.id)}`} className={inlineLink}>
          {payee}
        </Link>
      ) : a.payee?.kind === 'agent' ? (
        <Link to={`/agents/${encodeURIComponent(a.payee.id)}`} className={inlineLink}>
          {payee}
        </Link>
      ) : (
        payee
      )}
    </span>
  )
}

/**
 * B48.26 — "<agent> asks to be paid <amount> USDC on <network>", then the trust Talyvor has in the agent asking. B57.292:
 * in Pocket, the amount a figure and the network by name ("12.50 USDC on Base"), as w-approvals draws "wants to pay".
 */
export function RequestAsks({ a }: { a: AgentApproval }) {
  const asker = requestAsker(a)
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-normal" data-testid="approval-payment-request">
      <span>
        {asker ? (
          <>
            {asker.who} asks to be paid <Money minor={a.amount_minor ?? 0} currency={a.currency || 'USDC'} /> on {asker.network}
          </>
        ) : (
          a.reason || 'Another Talyvor agent asks to be paid'
        )}
      </span>
      {a.trust ? (
        <Chip tone={a.trust.startsWith('Verified') ? 'good' : 'plain'} data-testid="approval-trust">
          {a.trust}
        </Chip>
      ) : null}
    </span>
  )
}

function AgentFace({ a, agent, name, waiting }: { a: AgentApproval; agent: Agent | undefined; name: string; waiting: boolean }) {
  const face = <Face agent={agent ?? { id: a.agent_id, name }} state={agent?.paused_at ? 'asleep' : 'happy'} waiting={waiting} />
  return agent ? (
    <Link to={`/agents/${encodeURIComponent(a.agent_id)}`} aria-label={`Open ${name}`} tabIndex={-1} className="block leading-none">
      {face}
    </Link>
  ) : (
    face
  )
}

/** When a decided row was decided, or ran out unanswered (B55.41). */
const decidedAt = (a: AgentApproval) => a.decided_at ?? (a.status === 'expired' ? a.expires_at : undefined) ?? a.created_at

function ApprovalsPage() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const list = useQuery({ queryKey: APPROVALS_KEY, queryFn: agentBankApi.approvals })
  const prepared = useQuery({ queryKey: PREPARED_KEY, queryFn: agentBankApi.pendingPaymentRequests })
  const decidedPrepared = useQuery({ queryKey: DECIDED_PREPARED_KEY, queryFn: agentBankApi.decidedPaymentRequests })
  // B55.40 — an agent's mandate request waits here too.
  const mandateRequests = useQuery({ queryKey: MANDATE_REQUESTS_KEY, queryFn: agentBankApi.requestedMandates })
  // B28.44 — an agent's request for a higher daily limit waits here too.
  const limitRequests = useQuery({ queryKey: LIMIT_REQUESTS_KEY, queryFn: agentBankApi.limitRequests })
  const book = useQuery({ queryKey: BOOK_KEY, queryFn: agentBankApi.book })
  const keys = useKeys()
  const { shows } = useAccount()
  const agents = book.data?.agents ?? []
  const agentOf = (id: string) => agents.find((x) => x.id === id)
  const nameOf = (id: string) => agentOf(id)?.name ?? 'Your agent'
  const all = list.data?.approvals ?? []
  // B52.42 — the connected assistant a request was asked through.
  const assistantOf = useAssistantName(all.map((a) => a.connect_client_id))
  const waiting = all.filter((a) => a.status === 'pending')
  const requests = prepared.data?.requests ?? []
  const asked = (mandateRequests.data?.granted ?? []).filter((m) => m.status === 'requested')
  const limits = agentLimitRequests(limitRequests.data)
  // B57.202 — an agent's send to a new address, for a workspace with the on-chain side, is a row here too.
  const sends = useCryptoSendsWaiting(agents, Boolean(shows?.onChain))
  // The sidebar's badge counts the same five lists (usePendingApprovals).
  const count = waiting.length + requests.length + asked.length + limits.length + sends.waiting.length
  // B57.162 — the newest five of the agents' decided requests and the decided prepared payments together.
  const decided = [
    ...all.filter((a) => a.status !== 'pending').map((a) => ({ a, at: decidedAt(a) })),
    ...(decidedPrepared.data?.requests ?? []).map((r) => ({ r, at: r.decided_at ?? r.created_at })),
  ]
    .sort((x, y) => Date.parse(y.at) - Date.parse(x.at))
    .slice(0, DECIDED_SHOWN)
  // B28.42 — who decided each one, and the note they kept (Lens B28.317).
  const record = useDecisionRecord(
    decided.flatMap((d) => ('a' in d ? [d.a] : [])),
    nameOf,
  )
  const decides = !keys.onlyThePhone && !keys.noLiveKey && !keys.hold
  // B61.153 (B41.33) — ticking several is for a workspace that signs nothing: one passkey over many approvals needs Lens B41.204.
  const pickable = decides && !keys.signed

  // B61.153 (B41.33) — narrowed by agent and kind; the count above stays everything waiting, as the sidebar's badge counts.
  const [byAgent, setByAgent] = useState('')
  const [byKind, setByKind] = useState<'' | 'payment' | 'model'>('')
  const ofAgent = (id: string | undefined) => byAgent === '' || id === byAgent
  const shown = waiting.filter((a) => ofAgent(a.agent_id) && (byKind === '' || (byKind === 'payment') === !a.model))
  const requestsShown = requests.filter((r) => ofAgent(r.agent_id) && byKind !== 'model')
  const askedShown = asked.filter((m) => ofAgent(m.agent_id) && byKind !== 'model')
  const limitsShown = limits.filter((r) => ofAgent(r.agent_id) && byKind !== 'model')
  const sendsShown = sends.waiting.filter(({ a }) => ofAgent(a.id) && byKind !== 'model')
  const filterAgents = [
    ...new Set([...waiting.map((a) => a.agent_id), ...requests.map((r) => r.agent_id ?? ''), ...asked.map((m) => m.agent_id), ...limits.map((r) => r.agent_id), ...sends.waiting.map(({ a }) => a.id)]),
  ].filter(Boolean)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const chosen = shown.filter((a) => picked.has(a.id))
  const toggle = (id: string) =>
    setPicked((p) => {
      const next = new Set(p)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const swipeFrom = useRef<{ id: string; x: number; y: number } | null>(null)
  const [swiping, setSwiping] = useState<{ id: string; dx: number } | null>(null)

  const settled = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: APPROVALS_KEY }),
      qc.invalidateQueries({ queryKey: BOOK_KEY }),
      qc.invalidateQueries({ queryKey: ['agent-statement'] }),
    ])
  const failed = (err: unknown) =>
    showSnack({
      title:
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Cancelled. Nothing changed.'
          : isSessionExpired(err)
            ? 'Nothing was decided. Sign in again, then try once more.'
            : 'Nothing was decided. You can try again.',
    })
  // a approves the focused request, signed as the sheet signs it; the snack says what happens next, as the sheet's does.
  // B61.153 (B41.4) — Approve and always allow sends the allowance with the approval, and the passkey signs it too (B54.34).
  const approve = useMutation({
    mutationFn: async ({ a, allow }: { a: AgentApproval; allow?: PayeeAllowance }) =>
      agentBankApi.decide(a.id, 'approve', keys.signed ? await signApproval(a.id, allow) : undefined, allow),
    onSuccess: (_, { a, allow }) => {
      const payee = a.payee ? a.payee.name || a.payee.id : a.model || 'the request'
      showSnack({
        title: `Approved: ${payee}`,
        line: allow
          ? (
              <>
                From now on {nameOf(a.agent_id)} pays {payee} <AllowedUpTo allow={allow} /> without asking you.
              </>
            )
          : `It goes through the next time ${nameOf(a.agent_id)} sends it, once, within 24 hours.`,
      })
    },
    onError: failed,
    onSettled: settled,
  })
  // B61.153 (B41.33) — the ticked requests, decided one after another, unsigned as the workspace signs nothing.
  const bulk = useMutation({
    mutationFn: async ({ chosen, decision }: { chosen: AgentApproval[]; decision: 'approve' | 'deny' }) => {
      for (const a of chosen) await agentBankApi.decide(a.id, decision)
    },
    onSuccess: (_, { chosen, decision }) => {
      const n = chosen.length
      showSnack({
        title:
          decision === 'approve'
            ? `Approved ${n}. Each agent’s next identical request goes through, once.`
            : `Declined ${n}. Those requests are refused, and the same requests are refused without asking you for 24 hours.`,
      })
      setPicked(new Set())
    },
    onError: failed,
    onSettled: settled,
  })
  const busy = approve.isPending || bulk.isPending

  // j and k (or the arrows) move between the agents' requests; a approves, d opens the sheet on its Decline form.
  const onKeys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-approval]'))
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-approval]')
    if (!row || e.target !== row) return
    const a = waiting.find((x) => x.id === row.dataset.approval)
    const at = rows.indexOf(row)
    if (e.key === 'j' || e.key === 'ArrowDown') rows[Math.min(at + 1, rows.length - 1)]?.focus()
    else if (e.key === 'k' || e.key === 'ArrowUp') rows[Math.max(at - 1, 0)]?.focus()
    else if (a && decides && !busy && e.key === 'a') approve.mutate({ a })
    else if (a && decides && e.key === 'd') navigate(approvalDeclineTo(location, a.id))
    else return
    e.preventDefault()
  }

  return (
    <div className="grid min-w-0 gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-reading text-ink">
          A request or payment waits here when it is above an agent’s approval amount. Approve it and the agent’s next identical request goes through,
          once; decline it and the request is refused, and asking again the same way is refused for 24 hours.
        </p>
        <div className="flex flex-wrap items-start gap-2">
          {/* B28.59 — every request, waiting and decided, as Lens's CSV. */}
          <ListFileDownload list="approvals" />
          {/* B57.43 — passkeys, the phone's key and notifications have their own page. */}
          <PocketButton asChild variant="secondary">
            <Link to="/settings/devices">Approvals and devices</Link>
          </PocketButton>
        </div>
      </div>
      <div className="grid items-start gap-4 wide:grid-cols-12">
        <div className="grid min-w-0 gap-4 wide:col-span-7">
          <Card tone="white" aria-label="Waiting for you">
            <div className="flex items-baseline justify-between gap-3">
              <Title>Waiting for you</Title>
              {list.isSuccess && prepared.isSuccess ? (
                <span className="text-body text-ink-3" data-testid="approvals-waiting">
                  {count === 0 ? (
                    'Nothing waiting'
                  ) : (
                    <>
                      <span className="font-figure">{count}</span> waiting
                    </>
                  )}
                </span>
              ) : null}
            </div>
            {list.isError ? (
              <p className="mt-2 text-body text-ink-2">
                {isSessionExpired(list.error) ? 'The approvals can’t be read until you sign in again.' : 'The approvals could not be read just now.'}
              </p>
            ) : list.isPending || prepared.isPending ? (
              <p className="mt-2 text-body text-ink-2">Reading…</p>
            ) : (
              <>
                {count > 0 ? (
                  <div className="mt-3 grid gap-2" data-testid="approvals-filters">
                    <div className="flex flex-wrap items-center gap-2">
                      <Select aria-label="Show approvals for" className="w-48" value={byAgent} onChange={(e) => setByAgent(e.target.value)}>
                        <option value="">Every agent</option>
                        {filterAgents.map((id) => (
                          <option key={id} value={id}>
                            {nameOf(id)}
                          </option>
                        ))}
                      </Select>
                      <Select aria-label="Show which kind" className="w-60" value={byKind} onChange={(e) => setByKind(e.target.value as typeof byKind)}>
                        <option value="">Payments and requests</option>
                        <option value="payment">Payments</option>
                        <option value="model">Requests to a model</option>
                      </Select>
                      {pickable && shown.length > 0 ? (
                        <label className="inline-flex items-center gap-2 text-body text-ink">
                          <input
                            type="checkbox"
                            className={`h-4 w-4 accent-ink transition-colors duration-200 hover:border-rule-strong disabled:cursor-not-allowed disabled:opacity-50 ${pocketFocusRing}`}
                            checked={chosen.length === shown.length}
                            onChange={() => setPicked(chosen.length === shown.length ? new Set() : new Set(shown.map((a) => a.id)))}
                          />
                          Select all {shown.length}
                        </label>
                      ) : null}
                    </div>
                    {pickable && chosen.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        <PocketButton variant="secondary" size="sm" disabled={busy} onClick={() => bulk.mutate({ chosen, decision: 'approve' })}>
                          Approve {chosen.length}
                        </PocketButton>
                        <PocketButton variant="secondary" size="sm" disabled={busy} onClick={() => bulk.mutate({ chosen, decision: 'deny' })}>
                          Decline {chosen.length}
                        </PocketButton>
                      </div>
                    ) : null}
                    {decides ? <p className="text-caption text-ink-3 wide:hidden">Swipe a request right to approve it.</p> : null}
                  </div>
                ) : null}
                {count > 0 && shown.length + requestsShown.length + askedShown.length + limitsShown.length + sendsShown.length === 0 ? (
                  <p className="mt-2 text-body text-ink-3">Nothing waiting matches these filters. Choose Every agent, or Payments and requests, to see the rest.</p>
                ) : count > 0 ? (
                  <div role="group" aria-label="Waiting for you" className="mt-2" onKeyDown={onKeys}>
                    {shown.map((a) => {
                      const agent = agentOf(a.agent_id)
                      const name = nameOf(a.agent_id)
                      const what = whatOf(a)
                      const slid = swiping?.id === a.id ? swiping.dx : 0
                      return (
                        // B57.237 — while a row is swiped, what the swipe does shows behind it: Approve, with its tick once far enough.
                        <div key={a.id} className="relative overflow-hidden border-t border-line first:border-t-0">
                          {slid > 0 ? (
                            <div
                              aria-hidden="true"
                              data-testid="swipe-approve"
                              data-ready={slid >= SWIPE_PX ? '' : undefined}
                              className={cn(
                                'pk-done absolute inset-0 flex items-center gap-2 rounded-control pl-4 text-body font-medium',
                                slid >= SWIPE_PX ? 'opacity-100' : 'opacity-60',
                              )}
                            >
                              {slid >= SWIPE_PX ? <Icon name="check" /> : null}
                              Approve
                            </div>
                          ) : null}
                          <div
                            tabIndex={0}
                            data-approval={a.id}
                            // A request waiting for the person is their move: the face's tangerine dot has its reason.
                            data-tangerine="your-move"
                            id={`approval-${a.id}`}
                            className={cn(
                              'relative touch-pan-y rounded-control bg-page',
                              swiping?.id === a.id ? '' : 'transition-transform duration-200',
                              pocketFocusRing,
                            )}
                            style={swiping?.id === a.id ? { transform: `translateX(${swiping.dx}px)` } : undefined}
                            // B61.153 (B41.33) — a swipe right approves, signed as a approves, and never declines by accident; not from
                            // inside the always-allow form.
                            onTouchStart={(e) => {
                              if (!decides || (e.target as HTMLElement).closest('form')) return
                              swipeFrom.current = { id: a.id, x: e.touches[0].clientX, y: e.touches[0].clientY }
                            }}
                            onTouchMove={(e) => {
                              const from = swipeFrom.current
                              const dx = e.touches[0].clientX - (from?.x ?? 0)
                              if (from && dx > 0 && dx > Math.abs(e.touches[0].clientY - from.y)) setSwiping({ id: a.id, dx: Math.min(dx, SWIPE_PX * 1.5) })
                            }}
                            onTouchEnd={(e) => {
                              const from = swipeFrom.current
                              swipeFrom.current = null
                              setSwiping(null)
                              const dx = e.changedTouches[0].clientX - (from?.x ?? 0)
                              if (from?.id === a.id && decides && !busy && dx >= SWIPE_PX && dx > Math.abs(e.changedTouches[0].clientY - from.y)) approve.mutate({ a })
                            }}
                          >
                            <div className="flex items-center gap-3">
                              {pickable ? (
                                <input
                                  type="checkbox"
                                  className={`h-4 w-4 shrink-0 accent-ink transition-colors duration-200 hover:border-rule-strong disabled:cursor-not-allowed disabled:opacity-50 ${pocketFocusRing}`}
                                  checked={picked.has(a.id)}
                                  onChange={() => toggle(a.id)}
                                  aria-label={`Select ${name}’s ${lower(what)}`}
                                />
                              ) : null}
                              <Row
                                wrap
                                className="min-w-0 flex-1"
                                leading={<AgentFace a={a} agent={agent} name={name} waiting />}
                                title={<Asks a={a} agent={agent} name={name} />}
                                line={
                                  // Sandbox or live, as the prepared rows and the sheet say it (B56.11).
                                  <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <WorkspaceLabel capability={approvalCapability(a, (id) => !!agentOf(id))} />
                                    <span>
                                      {[what, whereOf(a, name, what), throughOf(assistantOf(a.connect_client_id), what), a.expires_at ? `expires ${lower(expiresText(a.expires_at))}` : null]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </span>
                                    {/* B62.3 — the agent's task, in its own words. */}
                                    <TaskSays inline task={a.task} className="basis-full text-ink-2" />
                                  </span>
                                }
                                amount={amountOf(a)}
                                action={
                                  <PocketButton asChild variant="secondary" size="sm" data-tangerine="your-move">
                                    <Link to={approvalSheetTo(location, a.id)}>Review</Link>
                                  </PocketButton>
                                }
                              />
                            </div>
                            {/* B61.153 (B41.4) — approve it and save a rule for its payee, previewed in Lens's simulator first. */}
                            {decides ? (
                              <div className="pb-3">
                                <AlwaysAllow pocket a={a} agentName={name} signed={keys.signed} disabled={busy} onApprove={(allow) => approve.mutate({ a, allow })} />
                              </div>
                            ) : null}
                          </div>
                        </div>
                      )
                    })}
                    {requestsShown.map((r) => (
                      <PreparedRow key={r.id} r={r} nameOf={nameOf} labelled />
                    ))}
                    {askedShown.map((m) => (
                      <MandateRequestRow
                        key={m.id}
                        m={m}
                        nameOf={nameOf}
                        onlyThePhone={keys.onlyThePhone}
                        hold={keys.hold}
                        onOutcome={(o) => showSnack({ title: o.text })}
                      />
                    ))}
                    {limitsShown.map((r) => (
                      <LimitRequestRow
                        key={r.id}
                        r={r}
                        nameOf={nameOf}
                        onlyThePhone={keys.onlyThePhone}
                        hold={keys.hold}
                        onOutcome={(o) => showSnack({ title: o.text })}
                      />
                    ))}
                    {sendsShown.map(({ a, s }) => (
                      <AwaitingCryptoSend key={s.id} agent={a} s={s} />
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-body text-ink-3">
                    Nothing is waiting. A request or payment appears here when it is above an agent’s approval amount, or when Chat or an assistant
                    prepares a payment.
                  </p>
                )}
                {prepared.isError ? <p className="mt-2 text-body text-ink-2">The prepared payments could not be read just now.</p> : null}
                {mandateRequests.isError ? <p className="mt-2 text-body text-ink-2">The mandate requests could not be read just now.</p> : null}
                {limitRequests.isError ? <p className="mt-2 text-body text-ink-2">The limit requests could not be read just now.</p> : null}
                {sends.failed ? <p className="mt-2 text-body text-ink-2">Some agents’ sends could not be read just now.</p> : null}
              </>
            )}
          </Card>
          {list.isSuccess ? (
            <Card aria-label="Decided">
              <Title>Decided</Title>
              {decided.length > 0 ? (
                <div className="mt-2" data-testid="approvals-decided">
                  {decided.map((d) => {
                    if ('r' in d) return <DecidedPreparedRow key={d.r.id} r={d.r} nameOf={nameOf} />
                    const a = d.a
                    const agent = agentOf(a.agent_id)
                    const name = nameOf(a.agent_id)
                    const what =
                      a.status !== 'expired' ? whatOf(a) : a.decided_at ? 'Approved, but not used within 24 hours' : 'Not answered within 24 hours'
                    return (
                      <div key={a.id} data-decided={a.id} className="border-t border-line first:border-t-0">
                        <Row
                          wrap
                          leading={<AgentFace a={a} agent={agent} name={name} waiting={false} />}
                          title={<Asks a={a} agent={agent} name={name} />}
                          line={
                            <>
                              {what} · <span className="font-figure">{formatDecided(decidedAt(a))}</span>
                              {a.approved_by_agent_id ? ` by ${nameOf(a.approved_by_agent_id)}` : null}
                              {record.by(a)}
                              {record.note(a)}
                              {/* B28.39 — an approval not used yet says when it ends. */}
                              {a.status === 'approved' && a.expires_at ? (
                                <span className="block" data-testid="decided-ends">
                                  Not used yet: it expires <span className="font-figure">{lower(expiresText(a.expires_at))}</span>
                                </span>
                              ) : null}
                              {/* B62.10 — a payment it approved that was stopped says why (Lens B62.9). */}
                              {a.stopped ? (
                                <span className="block text-danger" data-testid="decided-stopped">
                                  {stoppedSentence(a.stopped.changed)}
                                </span>
                              ) : null}
                            </>
                          }
                          amount={amountOf(a)}
                          action={
                            <span className="inline-flex items-center gap-2">
                              <Chip tone={DECIDED_TONE[a.status] ?? 'plain'}>{DECIDED[a.status]?.label ?? 'Closed'}</Chip>
                              {/* B62.10 — a used approval opens its sheet, with the proof of the payment it approved. */}
                              {a.status === 'used' ? (
                                <PocketButton asChild variant="secondary" size="sm">
                                  <Link to={approvalSheetTo(location, a.id)}>Proof</Link>
                                </PocketButton>
                              ) : null}
                            </span>
                          }
                        />
                      </div>
                    )
                  })}
                </div>
              ) : null}
              {decidedPrepared.isError ? <p className="mt-2 text-body text-ink-2">The decided payments could not be read just now.</p> : null}
              <p className="mt-2 text-caption text-ink-3">The newest five. A request lasts 24 hours, and so does an approval its agent has not used yet.</p>
            </Card>
          ) : null}
        </div>
        <div className="grid min-w-0 gap-4 wide:col-span-5">
          <Card tone="white" aria-label="How you approve">
            <Title>How you approve</Title>
            <Facts
              className="mt-2"
              facts={[
                { label: 'On the web', value: 'With your passkey' },
                { label: 'On your phone', value: 'With Face ID' },
                { label: 'One approval covers', value: 'That payment only' },
                { label: 'If you decline', value: 'That request is refused, and asking again the same way is refused for 24 hours' },
              ]}
            />
            <p className="mt-3 text-caption text-ink-3">You can say why you declined; the agent sees it. Keys: a approves, d declines.</p>
          </Card>
          <Card aria-label="Ask less often">
            <Title>Ask less often</Title>
            <p className="mt-1 text-body text-ink-2">Raise an agent’s approval amount, or always allow a payee up to a limit, in its rules.</p>
            {agents.some((x) => !x.archived_at) ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {agents
                  .filter((x) => !x.archived_at)
                  .map((x) => (
                    <PocketButton key={x.id} asChild variant="secondary" size="sm">
                      <Link to={`/agents/${encodeURIComponent(x.id)}/rules`}>{x.name}’s rules</Link>
                    </PocketButton>
                  ))}
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  )
}

/** B61.134 — a row of pills that choose one thing, as Pocket's segments do: the one chosen in ink. */
function Choice({ label, options, value, onChange }: { label: string; options: readonly { id: string; name: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={o.id === value}
          onClick={() => onChange(o.id)}
          className={cn(
            // A choice is a control: Pocket's 1.5 px control edge at 3:1 until it is chosen and fills with ink.
            'inline-flex h-8.5 items-center whitespace-nowrap rounded-pill px-3.5 text-body font-semibold text-ink-2 shadow-edge transition-press hover:text-ink active:scale-97',
            'aria-checked:bg-primary aria-checked:text-on-primary aria-checked:shadow-none',
            pocketFocusRing,
          )}
        >
          {o.name}
        </button>
      ))}
    </div>
  )
}

/**
 * B61.134 — Statements as one sheet of paper (Pocket Live DESIGN.md 16.2): the statement on the left, and at the right
 * three cards, Download (PDF, Excel and CSV), Statement for (the balances, then the agents) and Period. A choice redraws
 * the paper, and each file is the statement on it.
 */
export function StatementsScreen() {
  const { book, agents } = useAgentNames()
  const accounts = useQuery({ queryKey: MONEY_ACCOUNTS_KEY, queryFn: agentBankApi.moneyAccounts })
  const [params, setParams] = useSearchParams()
  // B56.15 — every currency account the company or an agent holds: the company's balances first, then the agents'.
  const list = accounts.data?.accounts ?? []
  const balances = list.filter((a) => a.purpose !== 'agent')
  const agentAccounts = list.filter((a) => a.purpose === 'agent')
  const account = list.find((a) => a.id === params.get('wallet')) ?? balances[0] ?? agentAccounts[0] ?? null
  const agent = account?.purpose === 'agent' ? (agents.find((a) => a.id === account.agent_id) ?? null) : null
  const periods = statementPeriods(account?.created_at)
  const period = periods.find((p) => p.id === params.get('period')) ?? periods[0]
  const choose = (next: { wallet?: string; period?: string }) =>
    setParams({ wallet: next.wallet ?? account?.id ?? '', period: next.period ?? period.id }, { replace: true })
  // An agent with more than one balance names its currency beside it.
  const agentLabel = (a: (typeof list)[number]) => {
    const name = accountOwner(a, agents)
    return agentAccounts.filter((x) => x.agent_id === a.agent_id).length > 1 ? `${name} · ${a.currency}` : name
  }
  return (
    <RegionScreen>
      <Region index="00" label="Statements" sectionClassName="pb-10 pt-4 wide:pb-12" className="flex max-w-6xl flex-col gap-4">
        {accounts.isError ? (
          <p className="text-body text-muted">{readFailure(accounts.error, 'The currency accounts')}</p>
        ) : accounts.isPending || book.isPending ? (
          <p className="text-body text-muted">Reading…</p>
        ) : account === null ? (
          // B17.477 — Pocket's empty card, as every other wallet screen says it has nothing yet.
          <div {...{ [DESIGN_ATTR]: 'pocket' }}>
            <EmptyState icon={<Icon name="statements" />} title="No accounts yet" line="An account’s statement starts with its first payment in or out." />
          </div>
        ) : (
          <div {...{ [DESIGN_ATTR]: 'pocket' }} className="grid items-start gap-4 wide:grid-cols-statements">
            <AccountStatement key={`${account.id}-${period.id}`} account={account} agent={agent} period={period} />
            <div className="grid gap-4">
              <StatementDownloads account={account} agentName={account.purpose === 'agent' ? accountOwner(account, agents) : ''} period={period} />
              <Card>
                <h3 className="font-display text-reading font-bold text-ink">Statement for</h3>
                <div className="mt-3 grid gap-2">
                  {balances.length > 0 ? (
                    <Choice label="Balance" options={balances.map((a) => ({ id: a.id, name: balanceName(a.currency).replace(/ balance$/, '') }))} value={account.id} onChange={(id) => choose({ wallet: id })} />
                  ) : null}
                  {agentAccounts.length > 0 ? (
                    <Choice label="Agent" options={agentAccounts.map((a) => ({ id: a.id, name: agentLabel(a) }))} value={account.id} onChange={(id) => choose({ wallet: id })} />
                  ) : null}
                </div>
              </Card>
              <Card>
                <h3 className="font-display text-reading font-bold text-ink">Period</h3>
                <div className="mt-3">
                  <Choice label="Period" options={periods} value={period.id} onChange={(id) => choose({ period: id })} />
                </div>
              </Card>
              {/* B59.25 — every card payment, dispute and refund of a date range, as one file. */}
              <div className="flex justify-end">
                <CardExport />
              </div>
            </div>
          </div>
        )}
      </Region>
    </RegionScreen>
  )
}
