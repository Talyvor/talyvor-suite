import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Button, Card, Dialog, Eyebrow, Face, Icon, type IconName, Input, Money, Shapes, Tabs, pocketFocusRing } from '@talyvor/ui/pocket'
import { cn } from '@talyvor/ui'
import { getJSON } from '../../lib/api'
import { useWorkspaceAreas } from '../../lib/workspaceAreas'
import { InlineFailure } from '../../components/SessionExpiredBar'
import { helpHref } from '../../components/HelpChat'
import { BOOK_KEY } from './AgentBank'
import { AgentThread } from './AgentThread'
import { Agents, NewAgent } from './Agents'
import { type Plan, agentBankApi, useAccount, type Shows } from './agentBankApi'
import { PLANS_KEY } from './ThreadServices'
import { useYourTotal } from './Home'
import { ApprovalsScreen } from './WalletScreens'
import { type ChatPerson } from './people/chatApi'
import { type ChatView } from './people/webChat'
import { GroupThread, LinkThisComputer, PersonThread, groupName, firstName, saidPreview, usePeopleChats } from './people/PeopleChats'
import { CallPane, IncomingCall, useCurrentCall } from './people/ChatCall'

// ChatsPage.tsx — B68.8: Chats, the first screen after the passcode (talyvor-chat CHAT-DESIGN.md section 2, in its Phase 1
// form, section 6). On the left, 392 wide with a hairline: "Chats" and New, the money strip (Your total, opening Money,
// and Pay), the filters All, Agents and Rooms, and one row per chat as Lens's GET /api/chats lists them (B68.5, B68.6):
// a chat that waits for your yes first, then the newest, Talyvor Help last. On the right, the open chat: an agent's is
// its thread (AgentThread.tsx, B68.9), and with no chat pressed the right is what B68.7 put on Chats:
// what waits for your yes (approved there with the passkey, B68.10 moves it into the thread) and the agents with their
// alerts, or the agents alone under the Agents filter. A Room opens the Room as built, Talyvor Help opens today's Help chat. Tangerine counts only requests waiting for your yes; unread is counted in
// ink. Every agent carries the "AI agent" label, which nothing turns off, and a Room carries "Room". Search filters by
// name. This page reads; it moves no money. B69.27: an agent whose newest news is a plan it made says "Plan ready: [title]",
// read from Lens's plans (B69.3); a request waiting for your yes still comes first.
// B68.56: People and Groups, the encrypted chats this browser holds as a device the person's phone linked
// (people/PeopleChats.tsx): a person's row is one of their contacts, a group's is named by its people. Their previews,
// times and unread counts come from this browser, never from Lens, which can't read them. Until the phone links this
// browser, opening one shows the code to scan. B57.262: in Pocket, a person's or a group's line carries its mark as
// talyvor-chat draws it: a mic for a voice note, a file's page, two ticks for your own last message.

/** One row of the chat list, as Lens answers it (talyvor-lens internal/economy/chat_list.go, ChatRow). */
export interface ChatRow {
  kind: 'agent' | 'room' | 'help' | 'person' | 'group'
  id: string
  name: string
  colour?: string
  face?: string
  /** An agent's: active, paused, or new (no money has moved yet). */
  state?: 'active' | 'paused' | 'new'
  /** What the second line is about: request, receipt, decision, paused, new, message, room or help; a person's or a
   * group's voice or file. */
  line: string
  /** The second line's words, as Lens writes them ("Needs your yes · €412.00"). */
  preview: string
  /** On a message line, whose it is: owner or agent. */
  author?: string
  at: string | null
  /** Requests waiting for a yes. */
  waiting: number
  /** The agent's messages after the caller's read marker. */
  unread: number
}

export const CHATS_KEY = ['chats'] as const

export async function readChats(): Promise<ChatRow[]> {
  const body = await getJSON<{ chats: ChatRow[] | null }>('/api/chats', { chats: 'list' })
  return body.chats ?? []
}

export const CHAT_FILTERS = ['All', 'People', 'Agents', 'Groups', 'Rooms'] as const
export type ChatFilter = (typeof CHAT_FILTERS)[number]

const FILTER_PARAM: Record<ChatFilter, string> = { All: '', People: 'people', Agents: 'agents', Groups: 'groups', Rooms: 'rooms' }
const KIND_OF: Record<Exclude<ChatFilter, 'All'>, ChatRow['kind']> = { People: 'person', Agents: 'agent', Groups: 'group', Rooms: 'room' }

/** B68.56 — a row for each contact and each group this browser holds, from what this browser opened. */
export function peopleRows(people: ChatPerson[], chats: ChatView[]): ChatRow[] {
  const row = (kind: 'person' | 'group', id: string, name: string, chat: ChatView | undefined): ChatRow => {
    const last = chat?.lines[chat.lines.length - 1]
    const who = last?.from === 'them' && kind === 'group' ? `${firstName(people.find((p) => p.id === last.who)?.name ?? '')}: ` : ''
    return {
      kind,
      id,
      name,
      line: last?.said.t === 'voice' ? 'voice' : last?.said.t === 'file' ? 'file' : 'message',
      preview: last ? who + saidPreview(last.said) : '',
      author: last?.from === 'me' ? 'owner' : undefined,
      at: last?.at ?? null,
      waiting: 0,
      unread: chat?.unread ?? 0,
    }
  }
  return [
    ...people.map((p) => row('person', p.id, p.name, chats.find((c) => c.kind === 'person' && c.people[0] === p.id))),
    ...chats.filter((c) => c.kind === 'group').map((c) => row('group', c.group, groupName(c.people, people), c)),
  ]
}

/** Lens's rows in its order, with the people and groups among them: a request waiting first, then the newest, Talyvor
 * Help last. With no people or groups, Lens's order as it is. */
export function mergedRows(lens: ChatRow[], mine: ChatRow[]): ChatRow[] {
  if (!mine.length) return lens
  const waiting = lens.filter((r) => r.waiting > 0)
  const help = lens.filter((r) => r.kind === 'help' && r.waiting === 0)
  const rest = [...lens.filter((r) => r.waiting === 0 && r.kind !== 'help'), ...mine].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
  return [...waiting, ...rest, ...help]
}

/** The rows a filter and a search show, in Lens's order. */
export function shownChats(rows: ChatRow[], filter: ChatFilter, search: string): ChatRow[] {
  const q = search.trim().toLowerCase()
  return rows.filter((r) => (filter === 'All' || r.kind === KIND_OF[filter]) && (q === '' || r.name.toLowerCase().includes(q)))
}

/** What the list says when nothing is shown (CHAT-DESIGN.md section 2). */
export function emptyLine(filter: ChatFilter, search: string): string {
  if (search.trim() !== '') return 'No chat with that name.'
  return filter === 'Agents' ? 'No agents yet. Press the plus to make one.' : 'Nothing here yet.'
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

/** A row's time: the clock today, then "Yesterday", then the date ("12 Nov"). */
export function chatTime(at: string | null, now: Date = new Date()): string {
  if (!at) return ''
  const t = new Date(at)
  if (Number.isNaN(t.getTime())) return ''
  if (sameDay(t, now)) return t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (sameDay(t, yesterday)) return 'Yesterday'
  return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

/**
 * B69.27 — an agent's row with the plan it made since its last line: "Plan ready: [title]" with the plan's mark. A row with
 * a request waiting keeps "Needs your yes"; a plan with nothing in it, or cancelled, changes nothing. B69.32: a booked
 * plan says "Booked: [title]" with the ticket mark, and one booked part by part "Booked in part: [title]".
 */
export function withPlans(rows: ChatRow[], plans: Plan[]): ChatRow[] {
  const newest = new Map<string, Plan>()
  for (const p of plans) {
    const had = newest.get(p.agent_id)
    if (!had || p.updated_at > had.updated_at) newest.set(p.agent_id, p)
  }
  return rows.map((r) => {
    const p = r.kind === 'agent' ? newest.get(r.id) : undefined
    if (!p || r.line === 'request' || !(p.items ?? []).length || p.status === 'cancelled') return r
    if (r.at && new Date(p.updated_at) < new Date(r.at)) return r
    // B69.32 — booked, or booked one part at a time: "Booked: [title]", "Booked in part: [title]".
    const booked = (p.items ?? []).some((i) => i.state === 'booked')
    if (p.status === 'booked') return { ...r, line: 'booked', preview: `Booked: ${p.title}`, at: p.updated_at }
    if (booked) return { ...r, line: 'booked', preview: `Booked in part: ${p.title}`, at: p.updated_at }
    return { ...r, line: 'plan', preview: `Plan ready: ${p.title}`, at: p.updated_at }
  })
}

/** The small icon before a row's second line. */
function lineIcon(r: ChatRow): IconName | null {
  switch (r.line) {
    case 'request':
    case 'decision':
      return 'check'
    case 'receipt':
      return 'payments'
    case 'paused':
      return 'pause'
    case 'new':
      return 'plus'
    case 'room':
      return 'rooms'
    case 'plan':
      return 'doc'
    case 'booked':
      return 'sheet'
    case 'message':
      return r.author !== 'owner' ? null : r.kind === 'person' || r.kind === 'group' ? 'ticks' : 'send'
    case 'voice':
      return 'mic'
    case 'file':
      return 'doc'
  }
  return null
}

/** "AI agent" on every agent, "AI" on Talyvor Help, "Room" on a Room: 20 high, nobody can hide it. */
function KindLabel({ kind }: { kind: ChatRow['kind'] }) {
  if (kind === 'person' || kind === 'group') return null
  const word = kind === 'agent' ? 'AI agent' : kind === 'help' ? 'AI' : 'Room'
  return (
    <span data-testid="chat-label" className="inline-flex h-5 shrink-0 items-center gap-1 rounded-pill px-1.5 text-caption text-ink-2 shadow-edge">
      {kind === 'room' ? null : <Icon name="agents" size={13} />}
      {word}
    </span>
  )
}

function Picture({ r }: { r: ChatRow }) {
  if (r.kind === 'agent')
    return <Face agent={{ id: r.id, name: r.name, colour: r.colour, face: r.face }} state={r.state === 'paused' ? 'asleep' : 'happy'} size={52} />
  if (r.kind === 'help') return <img src="/brand/logo/talyvor-app-icon-rounded.svg" alt="" className="size-13 shrink-0 rounded-pill" />
  const initials = r.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
  return (
    <span aria-hidden="true" className="grid size-13 shrink-0 place-items-center rounded-pill bg-cloud-2 font-semibold text-ink-2">
      {initials}
    </span>
  )
}

function Row({ r, to, open }: { r: ChatRow; to: string; open: boolean }) {
  const loud = r.waiting > 0 || r.unread > 0
  const icon = lineIcon(r)
  return (
    <li className="border-t border-line first:border-t-0">
      <Link
        to={to}
        aria-current={open ? 'true' : undefined}
        data-testid="chat-row"
        data-chat={r.id}
        className={cn(
          'flex min-h-18 items-center gap-3 rounded-inset px-2 py-2.5 transition-colors duration-fast hover:bg-cloud',
          open && 'bg-cloud',
          pocketFocusRing,
        )}
      >
        <Picture r={r} />
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className={cn('truncate text-reading text-ink', loud ? 'font-bold' : 'font-semibold')}>{r.name}</span>
            <KindLabel kind={r.kind} />
            <span className={cn('ml-auto shrink-0 pl-2 font-figure text-micro', loud ? 'font-semibold text-ink' : 'text-ink-3')}>{chatTime(r.at)}</span>
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <span className={cn('flex min-w-0 flex-1 items-center gap-1.5 text-body', loud ? 'font-semibold text-ink' : 'text-ink-2')}>
              {icon ? (
                <span data-testid="chat-line-mark" className={cn('shrink-0', r.line === 'request' ? 'text-tangerine-ink' : 'text-ink-3')}>
                  <Icon name={icon} size={16} />
                </span>
              ) : null}
              <span className="truncate" data-testid="chat-preview">
                {r.preview}
              </span>
            </span>
            {r.waiting > 0 ? (
              <span
                data-testid="chat-waiting"
                aria-label={`${r.waiting} waiting for your yes`}
                className="grid h-6 min-w-6 shrink-0 place-items-center rounded-pill bg-tangerine-50 px-1.5 font-figure text-caption text-tangerine-ink"
              >
                {r.waiting}
              </span>
            ) : r.unread > 0 ? (
              <span
                data-testid="chat-unread"
                aria-label={`${r.unread} unread`}
                className="grid h-6 min-w-6 shrink-0 place-items-center rounded-pill bg-primary px-1.5 font-figure text-caption text-on-primary"
              >
                {r.unread}
              </span>
            ) : null}
          </span>
        </span>
      </Link>
    </li>
  )
}

/** Your total, which opens Money, and Pay (CHAT-DESIGN.md section 2, the money strip). */
function MoneyStrip({ shows }: { shows: Shows }) {
  const book = useQuery({ queryKey: BOOK_KEY, queryFn: agentBankApi.book })
  const agents = (book.data?.agents ?? []).filter((a) => !a.archived_at)
  const { accounts, total, shown, reading } = useYourTotal(agents, shows)
  return (
    <Card tone="white" tight className="flex min-h-16 items-center gap-2 py-2 pl-4 pr-2.5" data-testid="chats-money">
      <Link to="/money" className={cn('grid min-w-0 flex-1 gap-0.5 rounded-control', pocketFocusRing)}>
        <Eyebrow>{shows.total}</Eyebrow>
        {accounts.isError ? null : reading ? (
          <Shapes figure rows={0} />
        ) : total === null ? null : (
          <span className="font-display text-title font-bold text-ink" data-testid="chats-total">
            <Money minor={total} currency={shown.fiat} />
          </span>
        )}
      </Link>
      <Link
        to="/money/pay"
        aria-label="Pay"
        className={cn('grid size-11 shrink-0 place-items-center rounded-pill bg-primary text-on-primary', pocketFocusRing)}
      >
        <Icon name="send" size={20} />
      </Link>
    </Card>
  )
}

/** New (the plus): New agent and, where the workspace has Rooms, New Room. Scan a code comes with screen 7 (Phase 2). */
function NewSheet({ open, onClose, onNewAgent, rooms }: { open: boolean; onClose: () => void; onNewAgent: () => void; rooms: boolean }) {
  const choice = (icon: IconName, title: string, line: string) => (
    <>
      <span className="grid size-11 shrink-0 place-items-center rounded-pill bg-cloud-2 text-ink">
        <Icon name={icon} size={20} />
      </span>
      <span className="grid min-w-0 flex-1 text-left">
        <span className="font-semibold text-ink">{title}</span>
        <span className="text-body text-ink-3">{line}</span>
      </span>
      <Icon name="chev" size={16} />
    </>
  )
  const row = cn('flex min-h-16 w-full items-center gap-3 rounded-inset px-2 py-2 transition-colors duration-fast hover:bg-cloud', pocketFocusRing)
  return (
    <Dialog open={open} onClose={onClose} title="New">
      <div className="grid gap-1">
        <button type="button" className={row} onClick={onNewAgent}>
          {choice('agents', 'New agent', 'Its own account, card and limits')}
        </button>
        {rooms ? (
          <Link to="/rooms/new" className={row} onClick={onClose}>
            {choice('rooms', 'New Room', 'People and agents, with a shared wallet')}
          </Link>
        ) : null}
      </div>
    </Dialog>
  )
}

export function ChatsPage() {
  const [params, setParams] = useSearchParams()
  const { search } = useLocation()
  const { shows } = useAccount()
  const areas = useWorkspaceAreas()
  const rooms = areas.has('rooms')
  const chats = useQuery({ queryKey: CHATS_KEY, queryFn: readChats })
  const encrypted = usePeopleChats()
  // B68.57 — a call in this tab takes the right-hand pane until it ends (people/ChatCall.tsx).
  const call = useCurrentCall()
  const plans = useQuery({ queryKey: PLANS_KEY, queryFn: agentBankApi.plans, retry: false })
  const [searching, setSearching] = useState(false)
  const [name, setName] = useState('')
  const [menu, setMenu] = useState(false)
  const [creating, setCreating] = useState(false)

  const filters = rooms ? CHAT_FILTERS : CHAT_FILTERS.filter((f) => f !== 'Rooms')
  const asked = params.get('filter')
  const filter = filters.find((f) => FILTER_PARAM[f] === asked && f !== 'All') ?? 'All'
  const all = mergedRows(
    withPlans(chats.data ?? [], plans.data?.plans ?? []).filter((r) => r.kind !== 'room' || rooms),
    peopleRows(encrypted.people, encrypted.chats),
  )
  const rows = shownChats(all, filter, name)
  // The open chat, the one the address names; on a phone the list gives way to it.
  const agents = all.filter((r) => r.kind === 'agent')
  const open = agents.find((r) => r.id === params.get('chat'))
  const openPerson = encrypted.people.find((p) => p.id === params.get('person'))
  const openGroup = encrypted.chats.find((c) => c.kind === 'group' && c.group === params.get('group'))
  const openId = open?.id ?? openPerson?.id ?? openGroup?.group
  const opened = !!(open || openPerson || openGroup)
  // B68.56: People and Groups need this browser linked; until it is, the right shows the code to scan.
  const linkFirst = encrypted.unlinked && (!!openPerson || filter === 'People' || filter === 'Groups')

  const go = (change: (q: URLSearchParams) => void) => {
    const q = new URLSearchParams(params)
    change(q)
    return `/chats${q.toString() ? `?${q.toString()}` : ''}`
  }
  const setFilter = (f: ChatFilter) =>
    setParams((q) => {
      if (FILTER_PARAM[f]) q.set('filter', FILTER_PARAM[f])
      else q.delete('filter')
      return q
    })
  const toggleSearch = () => {
    setSearching(!searching)
    setName('')
  }
  const only = (key: 'chat' | 'person' | 'group', id: string) =>
    go((q) => {
      for (const k of ['chat', 'person', 'group']) q.delete(k)
      q.set(key, id)
    })
  const hrefOf = (r: ChatRow) =>
    r.kind === 'agent'
      ? only('chat', r.id)
      : r.kind === 'person'
        ? only('person', r.id)
        : r.kind === 'group'
          ? only('group', r.id)
          : r.kind === 'room'
            ? `/rooms/${encodeURIComponent(r.id)}`
            : helpHref('/chats', search)

  return (
    <div className="grid min-w-0 items-start gap-5 wide:grid-cols-chats wide:gap-0" data-testid="chats">
      <div className={cn('grid min-w-0 content-start gap-3 wide:border-r wide:border-line wide:pr-4', opened && 'hidden wide:grid')}>
        <div className="flex items-center gap-2">
          <p aria-hidden="true" className="flex-1 font-display text-pocket-question text-ink">
            Chats
          </p>
          <button
            type="button"
            aria-label="Search chats"
            aria-pressed={searching}
            onClick={toggleSearch}
            className={cn('grid size-11 place-items-center rounded-pill bg-cloud text-ink transition-colors duration-fast hover:bg-cloud-2', pocketFocusRing)}
          >
            <Icon name="search" size={20} />
          </button>
          <Button icon={<Icon name="plus" size={18} />} onClick={() => setMenu(true)}>
            New
          </Button>
        </div>
        {searching ? (
          <Input
            autoFocus
            type="search"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Search chats"
            aria-label="Search chats by name"
          />
        ) : null}
        {shows ? <MoneyStrip shows={shows} /> : null}
        <Tabs label="Show" tabs={filters} value={filter} onChange={setFilter} />
        {chats.isError ? (
          <div role="alert" className="grid justify-items-start gap-3">
            <InlineFailure error={chats.error} failed="Couldn’t load your chats" />
            <Button variant="secondary" size="sm" onClick={() => void chats.refetch()}>
              Try again
            </Button>
          </div>
        ) : !chats.data ? (
          <Card tone="white">
            <Shapes rows={4} />
          </Card>
        ) : rows.length === 0 ? (
          <Card tone="white" className="text-center text-body text-ink-2" data-testid="chats-empty">
            {emptyLine(filter, name)}
          </Card>
        ) : (
          <Card tone="white" className="px-2 py-1">
            <ul aria-label="Chats" data-testid="chats-list">
              {rows.map((r) => (
                <Row key={`${r.kind}:${r.id}`} r={r} to={hrefOf(r)} open={r.id === openId && r.kind !== 'room' && r.kind !== 'help'} />
              ))}
            </ul>
          </Card>
        )}
      </div>
      <div className="min-w-0 wide:pl-6">
        {encrypted.linked && !call ? <IncomingCall chats={encrypted.chats} people={encrypted.people} linked={encrypted.linked} /> : null}
        {call ? (
          <div data-testid="chats-call" className="flex h-below-header flex-col wide:sticky wide:top-header">
            <CallPane session={call} people={encrypted.people} />
          </div>
        ) : linkFirst ? (
          <LinkThisComputer />
        ) : openPerson || openGroup ? (
          <div data-testid="chats-open" data-chat={openId} className="flex h-below-header flex-col wide:sticky wide:top-header">
            <Link to={go((q) => ['chat', 'person', 'group'].forEach((k) => q.delete(k)))} className={cn('mb-2 inline-flex items-center gap-1 self-start text-body font-semibold text-ink wide:hidden', pocketFocusRing)}>
              <Icon name="back" size={18} />
              Back to Chats
            </Link>
            {openPerson ? <PersonThread key={openPerson.id} person={openPerson} people={encrypted.people} /> : openGroup ? <GroupThread key={openGroup.group} chat={openGroup} people={encrypted.people} /> : null}
          </div>
        ) : open ? (
          <div data-testid="chats-open" data-chat={open.id} className="flex h-below-header flex-col wide:sticky wide:top-header">
            <Link to={go((q) => q.delete('chat'))} className={cn('mb-2 inline-flex items-center gap-1 self-start text-body font-semibold text-ink wide:hidden', pocketFocusRing)}>
              <Icon name="back" size={18} />
              Back to Chats
            </Link>
            <AgentThread key={open.id} id={open.id} />
          </div>
        ) : (
          <div className="grid min-w-0 gap-8">
            {filter === 'Agents' ? null : <ApprovalsScreen />}
            <Agents />
          </div>
        )}
      </div>
      <NewSheet
        open={menu}
        rooms={rooms}
        onClose={() => setMenu(false)}
        onNewAgent={() => {
          setMenu(false)
          setCreating(true)
        }}
      />
      <NewAgent open={creating} onClose={() => setCreating(false)} names={agents.map((a) => a.name)} />
    </div>
  )
}
