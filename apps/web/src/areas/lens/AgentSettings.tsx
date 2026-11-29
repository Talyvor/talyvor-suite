import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Card,
  Dialog,
  Face,
  Field,
  Icon,
  type IconName,
  Input,
  KindTile,
  Money,
  faceColours,
  faceOf,
  faceShapes,
  pocketFocusRing,
  showSnack,
} from '@talyvor/ui/pocket'
import type { FaceColour, FaceShape } from '@talyvor/ui/pocket'
import { BOOK_KEY, SCHEDULES_KEY, rulesKey, statementKey, useKeys } from './AgentBank'
import { cardKey } from './AgentCardPanel'
import { AgentFace } from './AgentFace'
import { DESIGN_ATTR } from '../../pocketPending'
import { useWorkspaceAreas } from '../../lib/workspaceAreas'
import { PictureGallery } from '../../cards/HelperPicker'
import { AGENT_PICTURES, lookFor, pictureOf } from '../../cards/agentPictures'
import { type Agent, type AgentArchive, type AgentEndLeft, agentBankApi, refusalText, useAccount } from './agentBankApi'
import { setAgentEndDate } from './passkeys'

// AgentSettings.tsx — B57.22: the Settings section of an agent's page, as Pocket's w-agent-research draws it. One row
// for each thing the agent's owner can set or do; a row opens it over the page. Name and look and Archive are drawn
// here; the rest are the agent view's own forms, given to this section, so each posts what it posted before.
// B57.167 — those seven are drawn in Pocket too, and each opens over the page as the rest do.

/** What a row opens: the agent view's form for it. */
export interface SettingsForms {
  keyForm: React.ReactNode
  card: React.ReactNode
  boost: React.ReactNode
  schedules: React.ReactNode
  credential: React.ReactNode
}

// B61.14 — Automatic top-up and Pay another agent move LXC, which is parked: they are not drawn.
type Open = 'look' | 'key' | 'card' | 'boost' | 'schedules' | 'prompts' | 'credential' | 'end' | 'archive' | null

const CARD_CURRENCY: Record<string, string> = {
  gbp: 'pounds',
  eur: 'euros',
  usd: 'US dollars',
}

const rowClass = `flex w-full items-center gap-3 border-t border-line py-2.5 text-left text-reading first:border-t-0 rounded-control ${pocketFocusRing}`

function RowBody({ icon, title, line, lineId, chevron = true }: { icon: IconName; title: React.ReactNode; line: React.ReactNode; lineId?: string; chevron?: boolean }) {
  return (
    <>
      <KindTile on="white" icon={<Icon name={icon} size={18} />} />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-ink">{title}</span>
        <span id={lineId} className="block text-body font-normal text-ink-3">
          {line}
        </span>
      </span>
      {chevron ? <Icon name="chev" size={16} className="shrink-0 text-ink-3" /> : null}
    </>
  )
}

function SettingRow({ icon, title, line, onOpen }: { icon: IconName; title: string; line: React.ReactNode; onOpen: () => void }) {
  const lineId = useId()
  return (
    // The whole row is one control, named by its title, with its line as what it says now: an empty button over the
    // row, so the words under it wrap as the row's words and not as a button's label.
    <div className={`relative ${rowClass}`} data-testid={`agent-setting-${title}`}>
      <RowBody icon={icon} title={title} line={line} lineId={lineId} />
      <button
        type="button"
        className={`absolute inset-0 rounded-control ${pocketFocusRing}`}
        onClick={onOpen}
        aria-haspopup="dialog"
        aria-label={title}
        aria-describedby={lineId}
      />
    </div>
  )
}

/** B57.22 — the agent's name, what it is for, and the colour and face it wears everywhere it is drawn. B61.102 — and its
 *  picture, one of the gallery's 27: a picture sets its colour, and a colour picked alone takes that colour's helper, as
 *  Lens does, so the two never disagree. */
export function LookDialog({ agent, open, onClose }: { agent: Agent; open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const now = faceOf(agent)
  const [name, setName] = useState(agent.name)
  const [description, setDescription] = useState(agent.description ?? '')
  const nowPicture = pictureOf({ picture: agent.picture, colour: now.colour })
  const [colour, setColour] = useState<FaceColour>(now.colour)
  const [picture, setPicture] = useState(nowPicture)
  const [shape, setShape] = useState<FaceShape>(now.shape)
  const save = useMutation({
    // Only what moved is sent as a colour or a face, so Lens keeps the rest as it is.
    mutationFn: () =>
      agentBankApi.update(agent.id, {
        name: name.trim(),
        description: description.trim(),
        ...(picture && picture.id !== nowPicture?.id ? lookFor(picture) : colour !== now.colour ? { colour } : {}),
        ...(shape !== now.shape ? { face: shape } : {}),
      }),
    onSuccess: onClose,
    onSettled: () => qc.invalidateQueries({ queryKey: BOOK_KEY }),
  })
  const changed =
    name.trim() !== agent.name || description.trim() !== (agent.description ?? '') || colour !== now.colour || picture?.id !== nowPicture?.id || shape !== now.shape
  const look = { id: agent.id, name: name || agent.name, colour, face: shape }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${agent.name}’s name and look`}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!changed || name.trim() === '' || save.isPending}
            disabledReason={name.trim() === '' ? 'Name it first.' : !changed ? 'Change something first.' : undefined}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </>
      }
    >
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid gap-1.5">
        <label htmlFor={`what-${agent.id}`} className="text-body font-semibold text-ink-2">
          What it is for
        </label>
        <textarea
          id={`what-${agent.id}`}
          maxLength={500}
          rows={3}
          placeholder="What it is for"
          className={`w-full rounded-control bg-page px-3.5 py-2.5 text-reading text-ink shadow-edge placeholder:text-faint transition-colors duration-200 hover:border-rule-strong disabled:cursor-not-allowed disabled:opacity-50 ${pocketFocusRing}`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <span className="text-body font-semibold text-ink-2">Picture</span>
        <PictureGallery
          label="Picture"
          value={picture?.id ?? null}
          onChange={(p) => {
            if (!p) return
            setPicture(p)
            setColour(p.colour)
          }}
        />
      </div>
      <div className="grid gap-1.5" role="radiogroup" aria-label="Colour">
        <span className="text-body font-semibold text-ink-2">Colour</span>
        <div className="flex flex-wrap gap-2">
          {faceColours.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={colour === c}
              aria-label={c}
              onClick={() => {
                setColour(c)
                setPicture(AGENT_PICTURES.find((p) => p.id === c))
              }}
              className={`h-9 w-9 rounded-pill ${colour === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-page' : ''} ${pocketFocusRing}`}
              style={{ background: `var(--agent-${c})` }}
            />
          ))}
        </div>
      </div>
      <div className="grid gap-1.5" role="radiogroup" aria-label="Face">
        <span className="text-body font-semibold text-ink-2">Face</span>
        <div className="flex flex-wrap gap-2">
          {faceShapes.map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={shape === f}
              aria-label={`A ${f} face`}
              onClick={() => setShape(f)}
              className={`grid h-12 w-12 place-items-center rounded-tile ${shape === f ? 'bg-cloud ring-2 ring-ink' : 'bg-page shadow-edge'} ${pocketFocusRing}`}
            >
              <Face agent={{ ...look, face: f }} size={36} />
            </button>
          ))}
        </div>
      </div>
      {save.isError ? (
        <p role="alert" className="text-caption text-ink">
          {refusalText(save.error)}
        </p>
      ) : null}
    </Dialog>
  )
}

/** d as a datetime-local input shows it: this browser's time zone, to the minute. */
function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

function endDateText(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** B57.238 — one balance an ended agent still holds, drawn as one of its Settings rows: what it is, and why it stayed. */
function EndLeftRow({ left: l }: { left: AgentEndLeft }) {
  const currency = (l.currency ?? '').toUpperCase()
  const title =
    l.what === 'crypto_wallet' ? (
      `Its crypto wallet${l.network ? ` on ${l.network}` : ''}`
    ) : (
      <>
        {l.currency && l.amount_minor !== undefined ? <Money minor={l.amount_minor} currency={currency} /> : null} in its {currency} account
      </>
    )
  return (
    <li className="flex w-full items-center gap-3 border-t border-line py-2.5 text-reading first:border-t-0">
      <RowBody icon={l.what === 'crypto_wallet' ? 'key' : 'coin'} title={title} line={l.why} chevron={false} />
    </li>
  )
}

/** B28.35 — the agent's end date, as its Settings row says it. */
export function endDateLine(agent: Agent): string {
  const n = agent.name
  if (agent.ended_at && agent.ends_at) {
    const left = agent.end_left?.length ?? 0
    return `Ended ${endDateText(agent.ends_at)}: ${n} is paused and what it held went back to the workspace${left > 0 ? `. ${left} left for you to move` : ''}`
  }
  if (agent.ends_at) return `Ends ${endDateText(agent.ends_at)}: then ${n} is paused and what it holds goes back to the workspace`
  return `${n} has no end date. Give it one and at it ${n} is paused and what it holds goes back to the workspace`
}

/**
 * B28.35 — an agent can be given an end date (Lens B28.311): at it the agent is paused and its whole balance goes back
 * to the workspace in one withdraw, and each currency account to the company's. A first or earlier date applies at once;
 * a later one, or none, is signed with the passkey once the workspace has one, as starting a paused agent again is.
 */
export function EndDateDialog({ agent, open, onClose }: { agent: Agent; open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const n = agent.name
  const current = agent.ends_at ?? null
  const [when, setWhen] = useState(current ? localInput(new Date(current)) : '')
  const { thisBrowserSigns } = useKeys()
  const set = useMutation({
    mutationFn: (endsAt: string | null) => setAgentEndDate(agent.id, endsAt, current),
    // B57.238 — said once it is saved, as Resume says it (the resume confirmation, w-agent-research).
    onSuccess: (_, endsAt) => {
      onClose()
      showSnack(
        endsAt
          ? { title: `${n} ends ${endDateText(endsAt)}`, line: 'Then it is paused and what it holds goes back to the workspace.' }
          : { title: `${n} has no end date` },
      )
    },
    onSettled: () => qc.invalidateQueries({ queryKey: BOOK_KEY }),
  })
  // A datetime-local value carries no zone, and is read in this browser's.
  const at = new Date(when)
  const valid = when !== '' && !Number.isNaN(at.getTime())
  const past = valid && at.getTime() <= Date.now()
  const same = valid && current !== null && at.getTime() === Date.parse(current)
  // B57.238 — a later date is signed (setAgentEndDate), so its button says so, as the resume confirmation's does.
  const signs = thisBrowserSigns && valid && current !== null && at.getTime() > Date.parse(current)
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${n}’s end date`}
      actions={
        <>
          <Button variant="secondary" disabled={set.isPending} onClick={onClose}>
            Cancel
          </Button>
          {current ? (
            <Button variant="secondary" disabled={set.isPending} onClick={() => set.mutate(null)}>
              No end date
            </Button>
          ) : null}
          <Button
            disabled={!valid || past || same || set.isPending}
            disabledReason={!valid ? 'Pick a date first.' : past ? 'Pick a time still to come.' : same ? 'Change the date first.' : undefined}
            onClick={() => set.mutate(at.toISOString())}
          >
            {set.isPending ? 'Saving…' : signs ? 'Save with your passkey' : 'Save'}
          </Button>
        </>
      }
    >
      <p>
        At its end date {n} is paused and refused every payment of its own, and what it holds goes back to the workspace.
        A later date, or none, asks for your passkey, as starting it again does.
      </p>
      <Field label="Ends">
        <Input type="datetime-local" className="font-figure" value={when} disabled={set.isPending} onChange={(e) => setWhen(e.target.value)} />
      </Field>
      {agent.ended_at && (agent.end_left?.length ?? 0) > 0 ? (
        <div className="grid gap-1.5" data-testid="agent-end-left">
          <h3 className="text-body font-semibold text-ink-2">Left for you to move</h3>
          <ul>
            {(agent.end_left ?? []).map((l, i) => (
              <EndLeftRow key={`${l.what}-${l.account_id ?? l.network ?? i}`} left={l} />
            ))}
          </ul>
        </div>
      ) : null}
      {set.isError ? (
        <p role="alert" className="text-caption text-ink">
          {refusalText(set.error)}
        </p>
      ) : null}
    </Dialog>
  )
}

/** B57.22 — archive asks first, and says what it does, before it does it. */
export function ArchiveDialog({
  agent,
  open,
  onClose,
  onArchived,
}: {
  agent: Agent
  open: boolean
  onClose: () => void
  onArchived: (done: AgentArchive) => void
}) {
  const qc = useQueryClient()
  const archive = useMutation({
    mutationFn: () => agentBankApi.archive(agent.id),
    onSuccess: (done) => {
      onArchived(done)
      onClose()
    },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: BOOK_KEY }), qc.invalidateQueries({ queryKey: statementKey(agent.id) })]),
  })
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Archive ${agent.name}?`}
      actions={
        <>
          <Button variant="secondary" disabled={archive.isPending} onClick={onClose}>
            Keep it
          </Button>
          <Button variant="danger" disabled={archive.isPending} onClick={() => archive.mutate()}>
            {archive.isPending ? 'Archiving…' : `Yes, archive ${agent.name}`}
          </Button>
        </>
      }
    >
      <p>
        Archiving {agent.name} stops its keys working and ends its schedules. Its statement is kept. It cannot be undone.
      </p>
      {archive.isError ? (
        <p role="alert" className="text-caption text-ink">
          {refusalText(archive.error)}
        </p>
      ) : null}
    </Dialog>
  )
}

function PromptSchedules({ agent }: { agent: Agent }) {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['prompt-schedules'],
    queryFn: agentBankApi.promptSchedules,
  })
  const stop = useMutation({
    mutationFn: agentBankApi.stopPromptSchedule,
    onSettled: () => qc.invalidateQueries({ queryKey: ['prompt-schedules'] }),
  })
  const mine = (q.data?.schedules ?? []).filter((s) => s.agent_id === agent.id && s.active)
  if (q.isError) return <p>{agent.name}’s prompt schedules could not be read just now.</p>
  if (q.isPending) return <p>Reading…</p>
  if (mine.length === 0) return <p>None. In Chat, /schedule asks a prompt at a time you set, on {agent.name}’s wallet.</p>
  return (
    <div>
      {mine.map((s) => (
        <div key={s.id} className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-ink">{s.prompt}</span>
            <span className="block text-caption text-ink-3">
              {s.every === 'once' ? 'Once' : `Every ${s.every}`}
              {s.next_run_at ? (
                <>
                  {' '}
                  · next{' '}
                  <span className="font-figure">
                    {new Date(s.next_run_at).toLocaleString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </>
              ) : null}
            </span>
          </span>
          <Button variant="secondary" size="sm" disabled={stop.isPending} onClick={() => stop.mutate(s.id)}>
            Stop
          </Button>
        </div>
      ))}
    </div>
  )
}

/** B61.147 — in the account's own words: a Personal account's owner is the person, a Business's is the company. */
function ownershipLine(agent: Agent, business: boolean): string {
  if (agent.owner_user_id === undefined) return `${agent.name}’s owner could not be read just now`
  if (agent.owner_user_id === '') return `Nobody owns ${agent.name} yet. Claim it above`
  if (agent.verified)
    return business ? 'Its owner is verified: the company has paid by card, or Talyvor vouches for it' : 'Its owner is verified: you have paid by card, or Talyvor vouches for you'
  return `Its owner is not verified yet: paying by card verifies ${business ? 'the company' : 'you'}`
}

/**
 * B19.23 — Lens B19.11 gives an agent with no owner no money, so it is claimed first. B61.143: on its page, above its
 * Settings, as the old agent view's Money card said it.
 */
export function ClaimAgent({ agent }: { agent: Agent }) {
  const qc = useQueryClient()
  const claim = useMutation({
    mutationFn: () => agentBankApi.claim(agent.id),
    onSettled: () => qc.invalidateQueries({ queryKey: BOOK_KEY }),
  })
  if (agent.owner_user_id !== '')
    return claim.isSuccess && claim.data.agent_id === agent.id ? (
      <p role="status" className="text-caption text-ink">
        You own {agent.name} now.
      </p>
    ) : null
  return (
    // B57.235 — drawn as the page's waiting row (w-agent-research): its face, what having no owner means, and Claim.
    <Card tone="white" tight className="grid gap-2" data-testid="agent-page-claim">
      {/* On a phone Claim goes under the sentence, the width of the card; beside it on a wide screen. */}
      <div className="grid gap-3 wide:flex wide:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <AgentFace agent={agent} size={34} />
          <div className="min-w-0 flex-1" data-testid="agent-ownerless">
            <div className="font-semibold text-ink">{agent.name} has no owner, so it cannot be funded</div>
            <p className="text-caption text-ink-3">
              An agent is given money or a payment only once someone on this account owns it. Claim it to become its owner.
            </p>
          </div>
        </div>
        <Button size="sm" className="w-full wide:w-auto" disabled={claim.isPending} onClick={() => claim.mutate()}>
          Claim {agent.name}
        </Button>
      </div>
      {claim.isError ? (
        <p role="alert" className="text-caption text-ink">
          {refusalText(claim.error)}
        </p>
      ) : null}
    </Card>
  )
}

/** B28.21 — an archived agent's Settings keep its name, description, colour and face (B61.143: the old view's form). */
export function ArchivedSettings({ agent }: { agent: Agent }) {
  const [open, setOpen] = useState(false)
  const { colour, shape } = faceOf(agent)
  return (
    <Card tone="white" className="grid gap-2" data-testid="agent-settings" {...{ [DESIGN_ATTR]: 'pocket' }}>
      <h2 className="font-display text-reading font-bold text-ink">Settings</h2>
      <div>
        <SettingRow icon="settings" title="Name, description, colour and face" line={`${agent.name}: ${colour}, a ${shape} face`} onOpen={() => setOpen(true)} />
      </div>
      {open ? <LookDialog agent={agent} open onClose={() => setOpen(false)} /> : null}
    </Card>
  )
}

/** B57.22 — the Settings section: one row for everything an agent's owner can set or do on its page. */
export function AgentSettings({ agent, forms, onArchived }: { agent: Agent; forms: SettingsForms; onArchived: (done: AgentArchive) => void }) {
  const [open, setOpen] = useState<Open>(null)
  const close = () => setOpen(null)
  const { colour, shape } = faceOf(agent)
  const n = agent.name
  const card = useQuery({
    queryKey: cardKey(agent.id),
    queryFn: () => agentBankApi.card(agent.id),
  })
  const schedules = useQuery({
    queryKey: SCHEDULES_KEY,
    queryFn: agentBankApi.schedules,
  })
  // B61.149 — prompt schedules are Chat's: without that area the row is not there and nothing is asked.
  const chat = useWorkspaceAreas().has('chat')
  const prompts = useQuery({
    queryKey: ['prompt-schedules'],
    queryFn: agentBankApi.promptSchedules,
    enabled: chat,
  })
  const rules = useQuery({
    queryKey: rulesKey(agent.id),
    queryFn: () => agentBankApi.rules(agent.id),
  })
  const paying = (schedules.data?.schedules ?? []).filter((s) => s.from_agent_id === agent.id && s.active).length
  const asking = (prompts.data?.schedules ?? []).filter((s) => s.agent_id === agent.id && s.active).length
  const unusual = rules.data?.pause_on_unusual_spend ?? false
  const business = useAccount().shows?.team === true
  const cardCurrency = card.data?.card?.currency
  const panels: [Exclude<Open, null>, string, React.ReactNode][] = [
    ['key', 'Its key', forms.keyForm],
    ['card', 'Its card', forms.card],
    ['boost', 'Limit boost', forms.boost],
    ['schedules', 'Scheduled payments', forms.schedules],
    ['credential', 'Its credential', forms.credential],
  ]
  return (
    <>
      <Card tone="white" className="grid gap-2" data-testid="agent-settings" {...{ [DESIGN_ATTR]: 'pocket' }}>
        <h2 className="font-display text-reading font-bold text-ink">Settings</h2>
        <div>
          <SettingRow icon="settings" title="Name, description, colour and face" line={`${n}: ${colour}, a ${shape} face`} onOpen={() => setOpen('look')} />
          <SettingRow
            icon="key"
            title="Its key"
            line={`A proxy key that spends only ${n}’s balance, under its rules; shown once`}
            onOpen={() => setOpen('key')}
          />
          <SettingRow
            icon="card"
            title="Its card"
            line={
              cardCurrency
                ? `Issued in ${CARD_CURRENCY[cardCurrency] ?? cardCurrency.toUpperCase()}: each purchase is paid from its wallet only if its rules allow it`
                : `${n} has no card yet. Each purchase on one is paid from its wallet only if its rules allow it`
            }
            onOpen={() => setOpen('card')}
          />
          <SettingRow
            icon="arrow"
            title="Limit boost"
            line="Raise one of its limits for a while, signed like an approval; it goes back by itself"
            onOpen={() => setOpen('boost')}
          />
          <SettingRow
            icon="clock"
            title="Scheduled payments"
            line={paying === 0 ? `${n} pays nothing on a schedule` : `${n} makes ${paying} ${paying === 1 ? 'payment' : 'payments'} on a schedule`}
            onOpen={() => setOpen('schedules')}
          />
          {chat ? (
            <SettingRow
              icon="chat"
              title="Prompt schedules"
              line={`Prompts asked at a time you set, on ${n}’s wallet. ${asking === 0 ? 'None' : asking}`}
              onOpen={() => setOpen('prompts')}
            />
          ) : null}
          <Link to={`/agents/${encodeURIComponent(agent.id)}/rules`} className={rowClass} data-testid="agent-setting-Unusual spend">
            <RowBody
              icon="pause"
              title="Unusual spend"
              line={
                unusual ? `On: ${n} is paused when Talyvor raises an unusual-spend alert` : `Off: ${n} is not paused when Talyvor raises an unusual-spend alert`
              }
            />
          </Link>
          <SettingRow
            icon="shield"
            title="Its credential"
            line={`Signed by Talyvor: who owns ${n}, how far they are verified, and what it may do with live money`}
            onOpen={() => setOpen('credential')}
          />
          <div className="flex w-full items-center gap-3 border-t border-line py-2.5 text-reading" data-testid="agent-setting-Ownership">
            <RowBody icon="agents" title="Ownership" line={ownershipLine(agent, business)} chevron={false} />
          </div>
          <SettingRow icon="clock" title="End date" line={endDateLine(agent)} onOpen={() => setOpen('end')} />
          <SettingRow
            icon="download"
            title="Archive"
            line={`Moves what ${n} holds back to the workspace and stops its keys. It asks first`}
            onOpen={() => setOpen('archive')}
          />
        </div>
        {open === 'look' ? <LookDialog agent={agent} open onClose={close} /> : null}
        {chat ? (
          <Dialog open={open === 'prompts'} onClose={close} title="Prompt schedules">
            <PromptSchedules agent={agent} />
          </Dialog>
        ) : null}
        {open === 'end' ? <EndDateDialog agent={agent} open onClose={close} /> : null}
        <ArchiveDialog agent={agent} open={open === 'archive'} onClose={close} onArchived={onArchived} />
      </Card>
      {/* A form is drawn only while its dialog is open, so a key shown once is gone when it closes. */}
      {panels.map(([which, title, body]) => (
        <Dialog key={which} open={open === which} onClose={close} title={title} className="max-h-screen overflow-y-auto">
          {body}
        </Dialog>
      ))}
    </>
  )
}
