import { Fragment, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cn, playSound } from '@talyvor/ui'
import { Button, Card, Facts, Icon, type IconName, Money, Row, Shapes, pocketFocusRing, showSnack } from '@talyvor/ui/pocket'
import { useAuthMeReader } from '../../lib/authMe'
import { usePanelName } from '../../lib/pagePanel'
import { isSessionExpired } from '../../lib/productState'
import { BOOK_KEY, rulesKey } from './AgentBank'
import { ResumeAgent } from './AgentCard'
import { AgentFace } from './AgentFace'
import { ItsServices, serviceCurrency } from './AgentServices'
import { summaryKey } from './AgentPage'
import { useVerification } from './IdentityChecks'
import { heldMinor } from './RulesPage'
import { type AgentRules, type AgentSummary, type WorkspaceVerification, WORKSPACE_NAME_KEY, agentBankApi } from './agentBankApi'
import { pegQuery } from './money'
import { CURRENCY_WORDS, type MinorLimit, agentCurrency, heldIn } from './rulesCurrency'

// AgentProfile.tsx — B68.11: the agent card, screen 3 of Talyvor Chat on the web (talyvor-chat CHAT-DESIGN.md section 8),
// a right panel opened from the agent's name in its chat's header. Its face, name, the "AI agent" label (26 high here),
// its job and state; who owns it, its own account and its own card, all from Lens's records: Lens keeps no "Built by" or
// "Runs on" for an agent, so those are left out, never made up. Its four limits with Change for its owner (today's rules
// page), the three rules it works under, "Money, rules and payments" (its page) and Pause, today's pause call unchanged.
// B69.28: "Its services" before "What it can and can't do" (AgentServices.tsx, Lens B69.1).

/** The agent card's address: a panel over Chats. */
export const agentCardTo = (id: string) => `/chats/agent/${encodeURIComponent(id)}`

/** The four limits the card shows, in the design's words. */
export const CARD_LIMITS = [
  ['max_per_payment_minor', 'Per payment'],
  ['daily_limit_minor', 'Per day'],
  ['monthly_limit_minor', 'Per month'],
  ['approval_above_minor', 'Asks its owner above'],
] as const satisfies readonly (readonly [MinorLimit, string])[]

/** The three rules every agent works under, as rows. */
export const CARD_RULES: readonly { icon: IconName; title: string; line: string }[] = [
  { icon: 'user', title: 'Takes money instructions only from its owner', line: 'Anyone else who asks it to pay is refused' },
  { icon: 'eye', title: 'Sees only the chats it was added to', line: 'Everyone in a chat sees when it joins or leaves' },
  { icon: 'lock', title: 'Can’t remove its label', line: 'It always shows as an AI agent, with its owner’s name' },
]

/** The owner as Talyvor checked them: the name a completed identity check confirmed, with the mark; else the workspace's name. */
export function ownerOf(v: WorkspaceVerification | undefined, workspace: string | undefined): { name: string; checked: boolean } | null {
  const person = (v?.checks ?? []).find((c) => c.subject === 'person' && c.status === 'completed' && !!c.verified_name)
  if (person?.verified_name) return { name: person.verified_name, checked: true }
  return workspace ? { name: workspace, checked: false } : null
}

function Hero({ s }: { s: AgentSummary }) {
  const { agent } = s
  const paused = !!agent.paused_at || !!s.all_paused_at
  const job = agent.description?.trim()
  return (
    <div className="grid justify-items-center gap-1.5 pb-1 text-center" data-testid="acard-hero">
      <AgentFace agent={agent} size={96} />
      <p className="mt-1.5 font-display text-pocket-question font-bold text-ink">{agent.name}</p>
      <p className="flex flex-wrap items-center justify-center gap-2">
        <span data-testid="acard-label" className="inline-flex h-6.5 items-center gap-1.5 rounded-pill bg-cloud px-2.5 text-body font-semibold text-ink shadow-edge">
          <Icon name="agents" size={15} />
          AI agent
        </span>
        <span className="text-reading text-ink" data-testid="acard-state">
          {job ? `${job} · ` : null}
          {paused ? 'Paused' : 'Running'}
        </span>
      </p>
    </div>
  )
}

function SectionHead({ title, change }: { title: string; change?: string }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3">
      <h3 className="font-display text-head font-bold text-ink">{title}</h3>
      {change ? (
        <Link to={change} data-testid="acard-change" className={cn('rounded-control text-body font-semibold text-ink-2', pocketFocusRing)}>
          Change
        </Link>
      ) : null}
    </div>
  )
}

/** Its own accounts' balances, and the currency it pays in: "€600.00 · pays in euros". */
function AccountFact({ s }: { s: AgentSummary }) {
  const held = (s.currency_accounts ?? []).filter((a) => a.purpose === 'agent')
  const pays = agentCurrency(s.agent)
  return (
    <span data-testid="acard-account">
      {held.length > 0 ? (
        held.map((a, i) => (
          <Fragment key={a.id}>
            {i > 0 ? ' and ' : null}
            <Money minor={a.balance_minor} currency={a.currency} />
          </Fragment>
        ))
      ) : (
        <Money minor={0} currency={pays ?? 'USD'} />
      )}
      {pays && CURRENCY_WORDS[pays] ? ` · pays in ${CURRENCY_WORDS[pays]}` : null}
    </span>
  )
}

function Limits({ rules, peg }: { rules: AgentRules; peg: number }) {
  const currency = rules.currency ? heldIn(rules) : 'USD'
  return (
    <Facts
      on="cloud"
      className="shadow-edge"
      facts={CARD_LIMITS.map(([f, label]) => {
        const v = heldMinor(rules, f, peg)
        return { label, value: v > 0 ? <Money minor={v} currency={currency} /> : 'No limit' }
      })}
    />
  )
}

function AgentCardView({ s, resuming, onResuming }: { s: AgentSummary; resuming: boolean; onResuming: (open: boolean) => void }) {
  const { agent, card } = s
  const qc = useQueryClient()
  const me = useAuthMeReader().data?.user?.sub
  const mine = !!me && (s.owner_user_id || agent.owner_user_id) === me
  const verification = useVerification()
  const workspace = useQuery({ queryKey: WORKSPACE_NAME_KEY, queryFn: agentBankApi.workspaceName, staleTime: 60_000, retry: false })
  const rules = useQuery({ queryKey: rulesKey(agent.id), queryFn: () => agentBankApi.rules(agent.id) })
  const needsPeg = !!rules.data && !rules.data.currency
  const peg = useQuery({ ...pegQuery, enabled: needsPeg })
  const pause = useMutation({
    mutationFn: () => agentBankApi.pause(agent.id, 'paused from its card'),
    onSuccess: () => {
      playSound('pause')
      showSnack({ title: `${agent.name} is paused`, line: 'Talyvor refuses its next request or payment until you resume it.' })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: BOOK_KEY }),
  })
  usePanelName(agent.name)

  const owner = mine ? ownerOf(verification.data, workspace.data?.name) : null
  const page = `/agents/${encodeURIComponent(agent.id)}`
  const live = !agent.archived_at
  const paused = !!agent.paused_at || !!s.all_paused_at
  const facts: { label: string; value: React.ReactNode }[] = []
  if (owner) {
    facts.push({
      label: 'Owner',
      value: (
        <span className="inline-flex items-center gap-1.5" data-testid="acard-owner">
          {`${owner.name} (you)`}
          {owner.checked ? (
            <span className="text-ink-2" data-testid="acard-owner-checked" aria-label="Identity checked" role="img">
              <Icon name="shield" size={15} />
            </span>
          ) : null}
        </span>
      ),
    })
  }
  if (agentCurrency(agent) || (s.currency_accounts ?? []).some((a) => a.purpose === 'agent')) facts.push({ label: 'Its own account', value: <AccountFact s={s} /> })
  // Its card only when Lens holds one: a card it doesn't have is left out.
  if (card.status === 'active' || card.status === 'frozen') facts.push({ label: 'Its own card', value: `Virtual · ${card.status}` })

  return (
    <div className="grid gap-3" data-testid="agent-card-screen" data-agent={agent.id}>
      <Hero s={s} />
      {facts.length > 0 ? <Facts on="cloud" className="shadow-edge" facts={facts} /> : null}

      <SectionHead title="Its limits" change={mine ? `${page}/rules` : undefined} />
      {rules.isError || peg.isError ? (
        <p className="text-body text-ink-2">
          {isSessionExpired(rules.error ?? peg.error) ? 'Its limits can’t be read until you sign in again.' : `${agent.name}’s limits could not be read just now.`}
        </p>
      ) : !rules.data || (needsPeg && peg.data?.usd_per_lxc === undefined) ? (
        <Shapes rows={2} />
      ) : (
        <Limits rules={rules.data} peg={peg.data?.usd_per_lxc ?? 0} />
      )}

      <ItsServices agentId={agent.id} agentName={agent.name} currency={serviceCurrency(agent)} mine={mine} />

      <SectionHead title="What it can and can’t do" />
      <Card tone="white" tight className="py-1" data-testid="acard-rules">
        {CARD_RULES.map((r) => (
          <Row
            key={r.title}
            wrap
            leading={
              <span className="grid size-10 place-items-center rounded-pill bg-cloud-2 text-ink">
                <Icon name={r.icon} size={18} />
              </span>
            }
            title={r.title}
            line={r.line}
          />
        ))}
      </Card>

      <div className="mt-2 grid gap-2">
        <Button asChild>
          <Link to={page} data-testid="acard-page">
            Money, rules and payments
          </Link>
        </Button>
        {live && !paused ? (
          <Button variant="secondary" icon={<Icon name="pause" size={18} />} disabled={pause.isPending} onClick={() => pause.mutate()} data-testid="acard-pause">
            {`Pause ${agent.name}`}
          </Button>
        ) : live && paused ? (
          <Button variant="secondary" icon={<Icon name="arrow" size={18} />} onClick={() => onResuming(true)} data-testid="acard-resume">
            {`Resume ${agent.name}`}
          </Button>
        ) : null}
        {pause.isError ? (
          <p role="alert" className="text-caption text-ink">
            {isSessionExpired(pause.error) ? `${agent.name} is still running. Sign in again, then try once more.` : `${agent.name} is still running. You can try again.`}
          </p>
        ) : null}
      </div>
      <ResumeAgent agent={agent} allPaused={!!s.all_paused_at} open={resuming} onClose={() => onResuming(false)} />
    </div>
  )
}

/** The agent card at /chats/agent/:id, in the right panel over Chats. */
export function AgentProfile() {
  const { id = '' } = useParams()
  const summary = useQuery({ queryKey: summaryKey(id), queryFn: () => agentBankApi.summary(id), retry: false })
  // The resume sheet belongs to the agent the card shows: another agent's card opens with it closed.
  const [resumingOf, setResumingOf] = useState(id)
  const [resuming, setResuming] = useState(false)
  if (resumingOf !== id) {
    setResumingOf(id)
    setResuming(false)
  }
  if (summary.isError) {
    return (
      <p className="text-body text-ink-2">
        {isSessionExpired(summary.error) ? 'This agent can’t be read until you sign in again.' : 'This agent could not be read just now. Nothing changed.'}
      </p>
    )
  }
  if (!summary.data) return <Shapes rows={4} />
  return <AgentCardView s={summary.data} resuming={resuming} onResuming={setResuming} />
}
