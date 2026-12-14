import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Button, Card, Icon, Input, Shapes, pocketFocusRing } from '@talyvor/ui/pocket'
import { cn, inlineLink } from '@talyvor/ui'
import { agentBankApi } from '../agentBankApi'
import { MONEY_ACCOUNTS_KEY } from '../Invoices'
import { QrCode } from '../AgentMoneyWallet'
import { currencySign, dayPill } from '../AgentThread'
import { chatApi, type ChatPerson } from './chatApi'
import * as webChat from './webChat'
import type { ChatView, Line, MediaSaid, Said } from './webChat'
import { CallButton } from './ChatCall'
import { GroupPeople } from './GroupPeople'

// PeopleChats.tsx — B68.56: encrypted chats with people (screen 4) and groups (screen 6) on the web, as the phone has
// them, in Chats' right-hand pane (CHAT-DESIGN.md sections 2 and 8). This browser is a linked device: until the phone
// links it, the pane shows the code to scan ("wb sheet:linkWeb"). Words from texts-light.json ("wb home:dana", "wb
// home:lisbon"). Money in a person's chat is today's pay-a-person, unchanged, opened from Money.
// B57.262 — in Pocket, as the agent's thread (B68.9) and talyvor-chat's person and group shots draw them: a day pill
// before each day's first line, two ticks on what you sent, and a short chat sitting at the bottom, by the composer.
// B68.57 — and one Call button in a person's chat, beside Money (ChatCall.tsx).
// B68.103 — and People in a group's header: its people, its agents and who may ask each one (GroupPeople.tsx).

export const CONTACTS_KEY = ['chat-contacts'] as const
export const LINKED_KEY = ['chat-linked'] as const
export const PEOPLE_CHATS_KEY = ['chat-people-chats'] as const
const personKey = (id: string) => ['chat-person', id] as const

/** What the screens ask of this browser's chat device (webChat.ts), in one place a test can stand in for. */
export const chatDevice = {
  isLinked: webChat.isLinked,
  startLink: webChat.startLink,
  checkLink: webChat.checkLink,
  thisDevice: webChat.thisDevice,
  unlink: webChat.unlink,
  myCode: webChat.myCode,
  syncChats: webChat.syncChats,
  openPersonChat: webChat.openPersonChat,
  markRead: webChat.markRead,
  send: webChat.send,
  sendFile: webChat.sendFile,
  openMedia: webChat.openMedia,
  callDevice: webChat.callDevice,
}

/** Whether this browser can keep a chat device: IndexedDB, WebCrypto and WebAssembly. */
export const chatsInThisBrowser = () => typeof indexedDB !== 'undefined' && typeof WebAssembly !== 'undefined' && !!globalThis.crypto?.subtle

/** The person's contacts, whether this browser is linked, and once it is, its chats with them, read every 10 seconds. */
export function usePeopleChats() {
  const supported = chatsInThisBrowser()
  const contacts = useQuery({ queryKey: CONTACTS_KEY, queryFn: chatApi.contacts, retry: false, enabled: supported })
  const linked = useQuery({ queryKey: LINKED_KEY, queryFn: () => chatDevice.isLinked(), retry: false, enabled: supported })
  const people = contacts.data?.contacts ?? []
  const chats = useQuery({
    queryKey: PEOPLE_CHATS_KEY,
    queryFn: () => chatDevice.syncChats(people),
    enabled: linked.data === true && contacts.isSuccess,
    refetchInterval: 10_000,
    retry: false,
  })
  // Unlinked only once Lens answered: starting a link forgets any device this browser holds, so a page still reading
  // whether it is linked must never show the code.
  return { supported, linked: linked.data === true, unlinked: linked.data === false, people, chats: chats.data ?? [] }
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

/** A group's name: the people in it by first name, then you ("Dana, Luca and you"). */
export function groupName(people: string[], all: ChatPerson[]): string {
  const names = people.map((id) => firstName(all.find((p) => p.id === id)?.name ?? '')).filter(Boolean)
  return [...names, 'you'].join(', ').replace(/, you$/, names.length ? ' and you' : 'you')
}

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

/** One line of preview for what was said. */
export function saidPreview(said: Said): string {
  switch (said.t) {
    case 'text':
      return said.words
    case 'photo':
      return 'Photo'
    case 'voice':
      return `Voice note · ${clock(said.ms)}`
    case 'file':
      return said.name
    case 'device':
      return 'A new device was added'
  }
  return 'A message this browser can’t show'
}

export function initials(name: string): string {
  return name
    .split(/[\s,]+/)
    .filter((w) => w && w !== 'and' && w !== 'you')
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
}

/** B68.63 — the seconds a pairing has left, counted here from when it arrived for as long as Lens gave it (its expiry less
 * when it was asked, both Lens's clock, so this computer's clock being off moves nothing); null when Lens named neither. */
function useSecondsLeft(pairing: { asked_at: string; expires_at: string } | undefined): number | null {
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    const lasts = pairing ? Date.parse(pairing.expires_at) - Date.parse(pairing.asked_at) : NaN
    if (!(lasts > 0)) {
      setLeft(null)
      return
    }
    const until = Date.now() + lasts
    const tick = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)))
    tick()
    const every = setInterval(tick, 1000)
    return () => clearInterval(every)
  }, [pairing])
  return left
}

const minutesAndSeconds = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** The code the phone scans, its three steps, and the wait: a new code each time one runs out (Lens's 2 minutes), when
 * Lens says so or when its countdown here reaches 0. Settings' panel names it in its own title, so drops the heading. */
export function LinkThisComputer({ heading = true }: { heading?: boolean }) {
  const qc = useQueryClient()
  const [round, setRound] = useState(0)
  const pairing = useQuery({ queryKey: ['chat-pairing', round], queryFn: () => chatDevice.startLink(), retry: false, staleTime: Infinity, gcTime: 0 })
  const id = pairing.data?.pairing_id
  const left = useSecondsLeft(pairing.data)
  useEffect(() => {
    if (left === 0) setRound((r) => r + 1)
  }, [left])
  useEffect(() => {
    if (!id) return
    const tick = setInterval(() => {
      void chatDevice.checkLink(id).then(
        (status) => {
          if (status === 'linked') void qc.invalidateQueries({ queryKey: LINKED_KEY })
          else if (status === 'expired') setRound((r) => r + 1)
        },
        () => undefined,
      )
    }, 2000)
    return () => clearInterval(tick)
  }, [id, qc])
  return (
    // B57.291 — as talyvor-chat's WSH.linkWeb: the code over its line in one card, the steps as a card of rows, the foot.
    <section data-design="pocket" data-testid="link-this-computer" className="mx-auto grid w-full max-w-110 content-start gap-4 pt-6">
      {heading ? <h2 className="justify-self-center font-display text-title text-ink">Open on another computer</h2> : null}
      <Card data-testid="link-code-card" className="grid justify-items-center gap-2 px-4 py-5.5 text-center">
        {pairing.isError ? (
          <div role="alert" className="grid justify-items-center gap-2">
            <p className="text-body text-ink-2">
              {pairing.error instanceof Error && 'status' in pairing.error && pairing.error.status === 409
                ? 'Turn on encrypted chats on your phone first. Then this computer can be linked from it.'
                : 'The code could not be made just now.'}
            </p>
            <Button variant="secondary" size="sm" onClick={() => setRound((r) => r + 1)}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            {pairing.data ? (
              <QrCode text={webChat.linkCodeText(pairing.data)} label="The code your phone scans to link this computer" className="size-58" />
            ) : (
              <Shapes rows={3} />
            )}
            <p className="text-reading font-semibold text-ink">Scan this with your phone</p>
            {pairing.data && left !== null ? (
              <p data-testid="link-code-left" aria-live="off" className="text-body text-ink-2">
                A new code in <span className="font-figure">{minutesAndSeconds(left)}</span>
              </p>
            ) : null}
          </>
        )}
      </Card>
      <ol aria-label="How to link this computer" className="rounded-card bg-cloud px-4 py-1.5">
        {['Open Talyvor on your phone', 'Press Scan on the chat list', 'Point it at this code and say yes'].map((step, i) => (
          <li key={step} className="flex items-center gap-3 border-t border-line py-2.5 text-reading font-semibold text-ink first:border-t-0">
            <span aria-hidden="true" className="grid size-10.5 shrink-0 place-items-center rounded-pill bg-cloud-2 font-figure text-body font-bold">
              {i + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
      <p className="text-caption text-ink-3">Your phone approves every computer and can unlink it at any time.</p>
    </section>
  )
}

function LockLine({ children }: { children: string }) {
  return (
    <p data-testid="people-first-line" className="mx-auto flex max-w-80 items-start gap-2 rounded-card-tight bg-cloud px-3.5 py-2.5 text-center text-caption text-ink-2 shadow-edge">
      <span className="mt-0.5 shrink-0 text-ink-3">
        <Icon name="lock" size={15} />
      </span>
      <span>{children}</span>
    </p>
  )
}

/** The type an opened photo, voice note or file is given here. A file is only ever bytes to save: the type its sender
 * named (text/html, image/svg+xml) would make it a page of this app's own, so it is never used. */
export function openedType(said: MediaSaid): string {
  return said.t === 'photo' ? 'image/jpeg' : said.t === 'voice' ? 'audio/mp4' : 'application/octet-stream'
}

/** A photo, a voice note or a file: fetched and opened in this browser when pressed. */
function MediaLine({ said, mine }: { said: MediaSaid; mine: boolean }) {
  const [url, setUrl] = useState<string | null>(null)
  const open = useMutation({
    mutationFn: async () => {
      const bytes = await chatDevice.openMedia(said.media)
      return URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: openedType(said) }))
    },
    onSuccess: setUrl,
  })
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])
  if (url && said.t === 'photo') return <img src={url} alt="Photo" className="max-h-80 max-w-full rounded-control" />
  if (url && said.t === 'voice') return <audio controls src={url} className="max-w-full" />
  if (url && said.t === 'file')
    return (
      <a href={url} download={said.name} className={cn('inline-flex items-center gap-2 font-semibold', inlineLink)}>
        <Icon name="doc" size={16} />
        {said.name}
      </a>
    )
  return (
    <button type="button" onClick={() => open.mutate()} disabled={open.isPending} className={cn('inline-flex items-center gap-2 font-semibold', pocketFocusRing, mine ? 'text-on-primary' : 'text-ink')}>
      <Icon name={said.t === 'voice' ? 'message' : said.t === 'photo' ? 'eye' : 'doc'} size={16} />
      {open.isError ? 'It could not be opened. Press to try again' : saidPreview(said)}
    </button>
  )
}

/** The lines with a day pill ("Today", "Yesterday", "12 Nov") before the first line of each day. */
export function linesByDay(lines: Line[], now: Date = new Date()): ({ day: string; key: string } | { line: Line; key: string })[] {
  const rows: ({ day: string; key: string } | { line: Line; key: string })[] = []
  let last = ''
  for (const line of lines) {
    const day = dayPill(line.at, now)
    if (day !== last) rows.push({ day, key: `day:${line.key}` })
    last = day
    rows.push({ line, key: line.key })
  }
  return rows
}

function DayPill({ day }: { day: string }) {
  return (
    <p data-testid="people-day" className="mx-auto rounded-pill bg-cloud px-3 py-1 text-micro font-semibold text-ink-2 shadow-edge">
      {day}
    </p>
  )
}

function Bubble({ line, name }: { line: Line; name?: string }) {
  if (line.from === 'talyvor')
    return (
      <p data-testid="people-centre-line" className="mx-auto rounded-pill bg-cloud px-3 py-1 text-micro font-semibold text-ink-2 shadow-edge">
        {saidPreview(line.said)}
      </p>
    )
  const mine = line.from === 'me'
  return (
    <div data-testid="people-bubble" data-from={line.from} className={cn('grid max-w-130 gap-1', mine ? 'ml-10 justify-self-end' : 'mr-10 justify-self-start')}>
      <div className={cn('grid gap-1 rounded-bubble px-4 py-2.5 text-reading', mine ? 'rounded-br-tick bg-primary text-on-primary' : 'rounded-bl-tick bg-cloud text-ink shadow-edge')}>
        {name ? <span className="text-caption font-semibold">{name}</span> : null}
        {'media' in line.said ? <MediaLine said={line.said} mine={mine} /> : <p className="whitespace-pre-wrap break-words">{saidPreview(line.said)}</p>}
        <span className={cn('justify-self-end font-figure text-micro', mine ? 'text-on-primary opacity-75' : 'text-ink-3')}>
          {new Date(line.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
          {mine ? (
            <span aria-label="Sent" className="ml-1 inline-flex align-middle">
              <Icon name="ticks" size={14} />
            </span>
          ) : null}
        </span>
      </div>
    </div>
  )
}

/** The composer: Money (a person's chat), a photo or file, and the message. */
function Composer({ group, name, money, onSent }: { group: string; name: string; money?: string; onSent: () => void }) {
  const [text, setText] = useState('')
  const file = useRef<HTMLInputElement | null>(null)
  const write = useMutation({
    mutationFn: (what: string | File) => (typeof what === 'string' ? chatDevice.send(group, { t: 'text', words: what }) : chatDevice.sendFile(group, what)),
    onSuccess: (_l, what) => {
      if (typeof what === 'string') setText('')
      onSent()
    },
  })
  const body = text.trim()
  return (
    <div className="grid gap-1.5 pb-3" data-testid="people-composer">
      <form
        className="flex items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (body && !write.isPending) write.mutate(body)
        }}
      >
        {money ? (
          <Link
            to="/money/pay"
            aria-label={`Money with ${name}`}
            className={cn('grid size-13 shrink-0 place-items-center rounded-pill bg-page font-display text-title font-bold text-ink shadow-pocket', pocketFocusRing)}
          >
            {money}
          </Link>
        ) : null}
        <input
          ref={file}
          type="file"
          className="sr-only"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) write.mutate(f)
          }}
        />
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={4000}
          placeholder="Message"
          aria-label={`Message ${name}`}
          className="h-13 min-w-0 flex-1 rounded-pill pl-1.5 pr-1.5"
          lead={
            <button
              type="button"
              aria-label="Send a photo or a file"
              onClick={() => file.current?.click()}
              className={cn('grid size-11 shrink-0 place-items-center rounded-pill text-ink transition-colors duration-fast hover:bg-cloud', pocketFocusRing)}
            >
              <Icon name="plus" size={20} />
            </button>
          }
          unit={
            <button
              type="submit"
              aria-label="Send"
              disabled={!body || write.isPending}
              className={cn('grid size-11 shrink-0 place-items-center rounded-pill bg-primary text-on-primary transition-opacity duration-fast disabled:opacity-40', pocketFocusRing)}
            >
              <Icon name="arrow" size={20} className="-rotate-90" />
            </button>
          }
        />
      </form>
      {write.isError ? (
        <p role="alert" className="text-caption text-ink">
          {write.error instanceof Error && write.error.message.includes('100 MB') ? write.error.message : 'Not sent. You can try again.'}
        </p>
      ) : null}
    </div>
  )
}

function Thread({ chat, people, lock, header, money, name }: { chat: ChatView | undefined; people: ChatPerson[]; lock: string; header: React.ReactNode; money?: string; name: string }) {
  const qc = useQueryClient()
  const scroller = useRef<HTMLDivElement | null>(null)
  const count = chat?.lines.length ?? 0
  const group = chat?.group
  const unread = chat?.unread ?? 0
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [count])
  useEffect(() => {
    if (group && unread > 0) void chatDevice.markRead(group).then(() => qc.invalidateQueries({ queryKey: PEOPLE_CHATS_KEY }))
  }, [group, unread, qc])
  const nameOf = (id?: string) => firstName(people.find((p) => p.id === id)?.name ?? '')
  return (
    <section data-design="pocket" className="flex min-h-0 min-w-0 flex-1 flex-col gap-3" data-testid="people-thread">
      {header}
      <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-2 pr-1" data-testid="people-lines">
        {/* mt-auto takes only the room a short chat leaves, so a long one still scrolls to its first line. */}
        <div className="mt-auto grid gap-1.75" data-testid="people-lines-end">
          <LockLine>{lock}</LockLine>
          {!chat ? (
            <Shapes rows={3} />
          ) : (
            linesByDay(chat.lines).map((r) =>
              'day' in r ? <DayPill key={r.key} day={r.day} /> : <Bubble key={r.key} line={r.line} name={chat.kind === 'group' && r.line.from === 'them' ? nameOf(r.line.who) : undefined} />,
            )
          )}
        </div>
      </div>
      {chat && chat.left ? (
        <p className="text-center text-body text-ink-2">You are no longer in this chat.</p>
      ) : chat ? (
        <Composer group={chat.group} name={name} money={money} onSent={() => void qc.invalidateQueries({ queryKey: PEOPLE_CHATS_KEY })} />
      ) : null}
    </section>
  )
}

function Avatar({ text }: { text: string }) {
  return (
    <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-pill bg-cloud-2 font-semibold text-ink-2">
      {initials(text)}
    </span>
  )
}

/** Screen 4 on the web: a chat with a person. */
export function PersonThread({ person, people }: { person: ChatPerson; people: ChatPerson[] }) {
  const chat = useQuery({ queryKey: personKey(person.id), queryFn: () => chatDevice.openPersonChat(person.id, people), refetchInterval: 5000, retry: false })
  const accounts = useQuery({ queryKey: MONEY_ACCOUNTS_KEY, queryFn: agentBankApi.moneyAccounts, retry: false })
  const currency = accounts.data?.accounts?.find((a) => a.status !== 'closed')?.currency
  const first = firstName(person.name)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="person-chat" data-person={person.id}>
      {chat.isError ? (
        <div role="alert" className="grid justify-items-start gap-2">
          <p className="text-body text-ink-2">{chat.error instanceof Error && chat.error.message.startsWith('They have no device') ? `${first} hasn’t turned on encrypted chats yet.` : 'This chat could not be read just now.'}</p>
          <Button variant="secondary" size="sm" onClick={() => void chat.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}
      <Thread
        chat={chat.data}
        people={people}
        name={first}
        money={currency ? currencySign(currency) : '$'}
        lock={`Messages and calls with ${first} are end-to-end encrypted. Talyvor can’t read them. Payments are never hidden.`}
        header={
          <div className="flex min-h-14.5 items-center gap-3" data-testid="people-header">
            <Avatar text={person.name} />
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate font-display text-head font-bold text-ink">{person.name}</span>
              {person.identity_checked ? (
                <span className="flex items-center gap-1 text-body text-ink-2">
                  <Icon name="shield" size={14} />
                  Identity checked
                </span>
              ) : null}
            </span>
            <CallButton person={person} group={chat.data?.left ? undefined : chat.data?.group} />
            <Button variant="secondary" asChild>
              <Link to="/money/pay" className="hidden items-center gap-2 wide:inline-flex">
                <span className="font-display font-bold">{currency ? currencySign(currency) : '$'}</span>
                Money
              </Link>
            </Button>
          </div>
        }
      />
    </div>
  )
}

/** Screen 6 on the web: a group, its people by name on each of their lines. */
export function GroupThread({ chat, people }: { chat: ChatView; people: ChatPerson[] }) {
  const name = groupName(chat.people, people)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="group-chat" data-group={chat.group}>
      <Thread
        chat={chat}
        people={people}
        name={name}
        lock="Messages between the people here are end-to-end encrypted. Talyvor can’t read them."
        header={
          <div className="flex min-h-14.5 items-center gap-3" data-testid="people-header">
            <Avatar text={name} />
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate font-display text-head font-bold text-ink">{name}</span>
              <span className="truncate text-body text-ink-2">{chat.people.length + 1} people</span>
            </span>
            {chat.left ? null : <GroupPeople group={chat.group} name={name} contacts={people} />}
          </div>
        }
      />
    </div>
  )
}
