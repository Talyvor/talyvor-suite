import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Money as PocketMoney, Button as PocketButton, Row as PocketRow, Face, Layer, SheetFrame } from '@talyvor/ui/pocket'
import { BOOK_KEY, rulesHistoryKey, rulesKey } from './AgentBank'
import { agentBankApi, refusalText, type LimitRequest } from './agentBankApi'
import { formatWhen } from './format'
import { useLensWords, useMoneyFigures } from './money'
import { assertOver } from './passkeys'
import { DESIGN_ATTR } from '../../pocketPending'

/** B28.44 — the agents' own requests for a higher daily limit (Lens B28.319), read by Approvals and the sidebar's badge. */
export const LIMIT_REQUESTS_KEY = ['agent-limit-requests']

/** The requests an agent filed itself through MCP; a proposal the owner's assistant filed is not one of them. */
export function agentLimitRequests(list: { proposals: LimitRequest[] | null } | undefined): LimitRequest[] {
  return (list?.proposals ?? []).filter((p) => p.filed_by === 'agent' && p.daily_limit_minor && p.currency)
}

/** The challenge is read fresh for each approval: Lens signs over the rules in force at that moment. */
async function approveSigned(r: LimitRequest) {
  const c = await agentBankApi.limitRequestChallenge(r.agent_id, r.id)
  const signs = c.looser && c.challenge && (c.allow_credentials ?? []).length > 0
  return agentBankApi.approveLimitRequest(r.agent_id, r.id, signs ? await assertOver({ challenge: c.challenge!, allow_credentials: c.allow_credentials }) : undefined)
}

/**
 * B28.44 — an agent asked, through MCP, for a higher daily limit. Nothing changes until a person approves it, signed
 * with the passkey as any raise is; approving raises only the daily limit, and declining leaves it as it was. With only the
 * phone's key, this browser cannot sign. B57.236 — Review opens it in Pocket's approval sheet (w-home+sheet-A).
 */
export function LimitRequestRow({
  r,
  nameOf,
  onlyThePhone,
  hold,
  onOutcome,
}: {
  r: LimitRequest
  nameOf: (id: string) => string
  onlyThePhone: boolean
  hold: boolean
  onOutcome: (o: { ok: boolean; text: string }) => void
}) {
  const [open, setOpen] = useState(false)
  const name = nameOf(r.agent_id)
  return (
    // In Pocket's row, wrapped as MandateRequestRow is, so it reads the same as the other requests on Approvals.
    <div data-limit-request={r.id} {...{ [DESIGN_ATTR]: 'pocket' }} className="border-t border-line first:border-t-0">
      <PocketRow
        wrap
        title={
          <span className="whitespace-normal">
            {name} asks for a daily limit of <PocketMoney minor={r.daily_limit_minor ?? 0} currency={r.currency ?? ''} />
          </span>
        }
        line={
          <span>
            “{r.reason}” · asked <span className="font-figure">{formatWhen(r.created_at)}</span>
          </span>
        }
        action={
          <PocketButton variant="secondary" size="sm" data-tangerine="your-move" onClick={() => setOpen(true)}>
            Review
          </PocketButton>
        }
      />
      {open ? <LimitRequestSheet r={r} name={name} onlyThePhone={onlyThePhone} hold={hold} onOutcome={onOutcome} onClose={() => setOpen(false)} /> : null}
    </div>
  )
}

function LimitRequestSheet({
  r,
  name,
  onlyThePhone,
  hold,
  onOutcome,
  onClose,
}: {
  r: LimitRequest
  name: string
  onlyThePhone: boolean
  hold: boolean
  onOutcome: (o: { ok: boolean; text: string }) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const titleId = useId()
  const words = useLensWords()
  const figures = useMoneyFigures()
  const daily = r.daily_limit_minor ?? 0
  const currency = r.currency ?? ''
  // What approving changes, in Lens's words: the daily limit from what it is now to what is asked.
  const judged = useQuery({
    // Its own key, so the list read again after a decision does not ask for a decided request's challenge.
    queryKey: ['agent-limit-request-challenge', r.id],
    queryFn: () => agentBankApi.limitRequestChallenge(r.agent_id, r.id),
  })
  const decide = useMutation({
    mutationFn: async (approve: boolean) => {
      await (approve ? approveSigned(r) : agentBankApi.declineLimitRequest(r.agent_id, r.id))
    },
    onSuccess: (_, approve) => {
      onClose()
      onOutcome({
        ok: true,
        text: approve ? `Approved. ${name}’s daily limit is now ${figures.minor(daily, currency)}.` : `Declined. ${name}’s daily limit stays as it was.`,
      })
    },
    onError: (err) =>
      onOutcome({ ok: false, text: err instanceof DOMException && err.name === 'NotAllowedError' ? 'Cancelled. Nothing changed.' : refusalText(err) }),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: LIMIT_REQUESTS_KEY }),
        qc.invalidateQueries({ queryKey: rulesKey(r.agent_id) }),
        qc.invalidateQueries({ queryKey: rulesHistoryKey(r.agent_id) }),
        qc.invalidateQueries({ queryKey: BOOK_KEY }),
      ]),
  })
  const changes = (judged.data?.changes ?? []).map(words)
  const signs = !!judged.data?.looser && !!judged.data.challenge && (judged.data.allow_credentials ?? []).length > 0
  const facts: { label: React.ReactNode; value: React.ReactNode }[] = []
  if (changes.length > 0)
    facts.push({
      label: 'What changes',
      value: (
        <span className="flex flex-col" data-testid="limit-request-changes">
          {changes.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </span>
      ),
    })
  facts.push({ label: 'Asked', value: <span className="font-figure">{formatWhen(r.created_at)}</span> })
  const closeButton = (
    <PocketButton variant="secondary" size="lg" className="w-full" onClick={onClose}>
      Close
    </PocketButton>
  )
  return (
    <Layer labelledBy={titleId} onClose={onClose} position="panel">
      <SheetFrame
        onClose={onClose}
        head={
          <>
            <Face agent={{ id: r.agent_id, name }} size={40} waiting />
            <div className="min-w-0">
              <div id={titleId} className="font-semibold text-ink">
                {name} asks for a daily limit
              </div>
              {r.reason ? <div className="text-caption text-ink-3">“{r.reason}”</div> : null}
            </div>
          </>
        }
        amount={<PocketMoney minor={daily} currency={currency} size="sheet" />}
        facts={facts}
        only={onlyThePhone ? undefined : `This approves this daily limit only.${signs ? ' Approving asks for your passkey.' : ''}`}
        actions={
          onlyThePhone ? (
            <>
              <p className="text-body text-ink-2">Approve this limit with a passkey on this browser: add this browser first.</p>
              {closeButton}
            </>
          ) : (
            <>
              <PocketButton size="lg" className="w-full" disabled={hold || judged.isPending || decide.isPending} onClick={() => decide.mutate(true)}>
                {signs ? 'Approve with your passkey' : 'Approve'}
              </PocketButton>
              <PocketButton variant="secondary" size="lg" className="w-full" disabled={hold || decide.isPending} onClick={() => decide.mutate(false)}>
                Decline
              </PocketButton>
            </>
          )
        }
      />
    </Layer>
  )
}
