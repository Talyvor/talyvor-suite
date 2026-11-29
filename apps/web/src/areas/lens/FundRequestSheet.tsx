import { useId, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { playSound } from '@talyvor/ui'
import { Button, Face, Layer, Money, SheetFrame, moneyMoved, showSnack } from '@talyvor/ui/pocket'
import { ApiError } from '../../lib/api'
import { useAuthMeReader } from '../../lib/authMe'
import { isSessionExpired } from '../../lib/productState'
import { BOOK_KEY, OnThePhone, useKeys } from './AgentBank'
import { type AgentFundRequest, AgentBankError, agentBankApi, useAccount } from './agentBankApi'
import { keysApi } from './keysApi'
import { useMoney } from './money'
import { approveFundRequestSigned } from './passkeys'

// FundRequestSheet.tsx — B28.471: the approval link the owner's SDK and the owner_fund_agent tool answer (Lens B28.73),
// https://app.talyvor.com/agents/<agent id>?fund_request=<id>, opens over the agent's page a sheet in the approval
// sheet's frame: the amount, the agent and who asked, with Approve and Decline. Nothing moves until the person signed in
// approves it; then Lens funds the agent once, its posting's ref the request's key. A decided one says how it was decided.
// B57.232 — in Pocket, as the reference's fund sheet: the account it comes from and what that holds, and in words when
// the request is for more than is there. Approve stays: Lens is the one that refuses.
// B28.478 — once the workspace holds a key, Approve is signed (Lens B50.67): each press reads a fresh challenge and the
// passkey signs it here, as an approval card's does. When only the phone holds a key it is approved there, as Approvals
// says (B61.153); Decline is never signed.

export const fundRequestKey = (id: string) => ['fund-request', id]

/** "29 Nov at 09:17", on this device's clock. */
function whenText(iso: string): string {
  const d = new Date(iso)
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`
}

/** Who filed or decided it, in words, from Lens's "<method>:user:<id>:key:<id>:role:<role>". */
function useWho() {
  const me = useAuthMeReader().data?.user?.sub ?? ''
  const keys = useQuery({ queryKey: ['keys'], queryFn: keysApi.list, retry: false })
  return (by: string | undefined): string => {
    const parts = (by ?? '').split(':')
    const after = (name: string) => {
      const i = parts.indexOf(name)
      return i >= 0 ? (parts[i + 1] ?? '') : ''
    }
    const key = after('key')
    if (key) {
      const name = keys.data?.find((k) => k.id === key)?.name
      return name ? `Your key “${name}”` : 'A key of this workspace'
    }
    if (parts[0] === 'connect') return 'An assistant you connected'
    const user = after('user')
    if (user && user === me) return 'You'
    if (user) return 'A person in this workspace'
    return 'Someone in this workspace'
  }
}

/** What went wrong, in words: never Lens's sentence or a µLXC count. */
function refusal(err: unknown): string {
  if (err instanceof DOMException && err.name === 'NotAllowedError') return 'Cancelled. Nothing moved.'
  if (isSessionExpired(err)) return 'Nothing was decided. Sign in again, then try once more.'
  if (err instanceof AgentBankError && err.status === 403) return 'Only the owner, an admin or Finance can decide this, signed in. Nothing moved.'
  if (err instanceof AgentBankError && err.status === 409) return 'This can’t be approved: the company’s account may not hold enough. Nothing moved.'
  return 'Nothing was decided. You can try again.'
}

/** Mounted on the agent's page: the sheet, while the address asks for a fund request. */
export function FundRequestSheetHost() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const id = new URLSearchParams(search).get('fund_request')
  if (!id) return null
  const close = () => {
    const q = new URLSearchParams(search)
    q.delete('fund_request')
    const rest = q.toString()
    navigate({ pathname, search: rest ? `?${rest}` : '' }, { replace: true })
  }
  return <FundRequestSheet key={id} id={id} onClose={close} />
}

function SheetLine({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <Layer label="Add money" onClose={onClose} position="panel">
      <SheetFrame head={<span className="font-semibold text-ink">Add money</span>} amount={null} only={children} onClose={onClose} />
    </Layer>
  )
}

function FundRequestSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: fundRequestKey(id), queryFn: () => agentBankApi.fundRequest(id), retry: false })
  if (q.isPending) return <SheetLine onClose={onClose}>Reading…</SheetLine>
  if (q.isError)
    return (
      <SheetLine onClose={onClose}>
        {q.error instanceof ApiError && q.error.status === 404
          ? 'This workspace has no request to add money at this address.'
          : isSessionExpired(q.error)
          ? 'This request can’t be read until you sign in again.'
          : 'The request could not be read just now. Close this and try again.'}
      </SheetLine>
    )
  return <Sheet r={q.data} onClose={onClose} />
}

function Sheet({ r, onClose }: { r: AgentFundRequest; onClose: () => void }) {
  const qc = useQueryClient()
  const titleId = useId()
  const who = useWho()
  const money = useMoney()
  const book = useQuery({ queryKey: BOOK_KEY, queryFn: agentBankApi.book })
  const agent = (book.data?.agents ?? []).find((x) => x.id === r.agent_id)
  const name = agent?.name ?? 'Your agent'
  const amountOnce = money(r.amount_ulxc) ?? <Money ulxc={r.amount_ulxc} />
  // The reference's words for a person's own account; this sheet's own for a company's.
  const ours = useAccount().shows?.owner === 'Your account' ? 'your account' : 'your company’s account'
  const holds = book.data?.unallocated_ulxc
  const keys = useKeys()
  const onThePhone = keys.onlyThePhone || keys.noLiveKey

  // One press decides once: a second press before the first answer sends nothing.
  const sent = useRef(false)
  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'decline') =>
      decision === 'approve' ? approveFundRequestSigned(r.id) : agentBankApi.decideFundRequest(r.id, decision),
    onSuccess: (got, decision) => {
      qc.setQueryData(fundRequestKey(r.id), got)
      playSound(decision === 'approve' ? 'approved' : 'declined')
      if (decision === 'approve') moneyMoved('in')
      onClose()
      showSnack(
        decision === 'approve'
          ? { title: <>Added {amountOnce} to {name}</>, line: 'It is on its statement now.' }
          : { title: `Declined. Nothing was added to ${name}`, line: 'Nothing moved.' },
      )
    },
    onError: () => {
      sent.current = false
      playSound('refused')
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: fundRequestKey(r.id) }),
        qc.invalidateQueries({ queryKey: BOOK_KEY }),
        qc.invalidateQueries({ queryKey: ['agent-statement'] }),
      ]),
  })

  const press = (decision: 'approve' | 'decline') => {
    if (sent.current) return
    sent.current = true
    decide.mutate(decision)
  }

  const facts: { label: React.ReactNode; value: React.ReactNode }[] = [
    { label: 'Asked by', value: who(r.requested_by) },
    { label: 'Asked', value: whenText(r.created_at) },
  ]
  const pending = r.status === 'pending'
  const by = who(r.decided_by)
  const decidedBy = `${by.charAt(0).toLowerCase()}${by.slice(1)}${r.decided_at ? ` on ${whenText(r.decided_at)}` : ''}`
  const decided = r.status === 'approved' ? `Approved by ${decidedBy}. It was added to ${name}.` : `Declined by ${decidedBy}. Nothing moved.`

  return (
    <Layer labelledBy={titleId} onClose={onClose} position="panel">
      <SheetFrame
        onClose={onClose}
        head={
          <>
            <Face agent={agent ?? { id: r.agent_id, name }} state="happy" size={40} waiting={pending} />
            <div className="min-w-0">
              <div id={titleId} className="font-semibold text-ink">
                Add money to {name}
              </div>
              <div className="text-caption text-ink-3" data-testid="fund-request-from">
                From {ours}
                {holds === undefined ? null : <>. It holds {money(holds) ?? <Money ulxc={holds} />}.</>}
              </div>
            </div>
          </>
        }
        amount={<Money ulxc={r.amount_ulxc} size="sheet" />}
        facts={facts}
        only={pending ? 'This approves this amount only, once.' : undefined}
        actions={
          pending ? (
            <>
              {holds !== undefined && r.amount_ulxc > holds && !decide.isError ? (
                <p className="text-body text-ink" data-testid="fund-request-short">
                  That is more than it holds, so approving it would be refused. Add money to the account first.
                </p>
              ) : null}
              {decide.isError ? (
                <p role="alert" className="text-body text-ink">
                  {refusal(decide.error)}
                </p>
              ) : null}
              {onThePhone ? (
                <OnThePhone>Approve this on your phone: it is waiting in Talyvor there.</OnThePhone>
              ) : (
                <Button size="lg" className="w-full" disabled={decide.isPending} onClick={() => press('approve')}>
                  Approve
                </Button>
              )}
              <Button variant="secondary" size="lg" className="w-full" disabled={decide.isPending} onClick={() => press('decline')}>
                Decline
              </Button>
            </>
          ) : (
            <>
              <p className="text-body text-ink" data-testid="fund-request-state">
                {decided}
              </p>
              <Button variant="secondary" size="lg" className="w-full" onClick={onClose}>
                Close
              </Button>
            </>
          )
        }
      />
    </Layer>
  )
}
