import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Dialog, Icon, type IconName, pocketFocusRing } from '@talyvor/ui/pocket'
import { cn } from '@talyvor/ui'
import type { VideoTrack } from 'livekit-client'
import { chatApi, type ChatPerson } from './chatApi'
import { type CallKind, type CallSession, type CallView, callStatus, currentCall, onCurrentCall, ringingCall, setCurrentCall } from './calls'
import type { ChatView } from './webChat'
import { chatDevice, firstName, initials } from './PeopleChats'

// ChatCall.tsx — B68.57: calls in a person's chat on the web (CHAT-DESIGN.md section 8, screen 8), as the phone has them
// (talyvor-mobile src/app/call.tsx, B68.52): one Call button in the chat's header opens Voice call or Video call; the
// call takes Chats' right-hand pane. Top: the chip "End-to-end encrypted", shown only once LiveKit reports the call
// encrypted with the chat's key (webCall.ts). Voice: their initials at 128, the name, "Voice call · 00:42". Video: their
// camera as one large tile with a small "You" tile. Four round controls 64 wide with a word under each: Mute, Speaker or
// Flip, Video or Camera, End (danger fill, the only one). A closed tab can't ring, so a call rings here only while
// Talyvor is open in a tab; the phone rings as before. LiveKit loads only once a call is placed or answered.
// B57.270 — in Pocket, as the reference's screen 8 (talyvor-chat chat2.css) and the phone's call screen (B57.267) draw it:
// their initials 128 on glass, breathing while it is a voice call; their camera's tile is the account's two colours
// over the dark tile at 150°, its caption and the small "You" tile dark in both themes; the words under the controls
// and the Call sheet's last line in the reference's small type.

/** The call on in this tab, kept as it changes. */
export function useCurrentCall(): CallSession | null {
  return useSyncExternalStore(onCurrentCall, currentCall)
}

function useCallView(session: CallSession): CallView {
  return useSyncExternalStore(
    (f) => session.watch(() => f()),
    () => session.view,
  )
}

/** Places a call from this browser: LiveKit and the call's code load now, never before. */
async function place(person: string, group: string, kind: CallKind) {
  const { placeCall } = await import('./webCall')
  placeCall(person, group, kind)
}

async function answer(person: string, group: string, callId: string) {
  const { answerCall } = await import('./webCall')
  answerCall(person, group, callId)
}

/** Call in a person's chat: Voice call or Video call, each end-to-end encrypted. */
export function CallButton({ person, group }: { person: ChatPerson; group: string | undefined }) {
  const [picking, setPicking] = useState(false)
  const first = firstName(person.name)
  const pick = (kind: CallKind) => {
    setPicking(false)
    if (group) void place(person.id, group, kind)
  }
  return (
    <>
      <Button variant="secondary" disabled={!group} onClick={() => setPicking(true)} aria-label={`Call ${person.name}`} data-testid="people-call">
        <Icon name="call" size={18} />
        <span className="hidden wide:inline">Call</span>
      </Button>
      <Dialog open={picking} onClose={() => setPicking(false)} title={`Call ${first}`}>
        <div className="grid rounded-card bg-cloud px-4 shadow-edge" data-testid="people-call-pick">
          {(['voice', 'video'] as const).map((kind, i) => (
            <button
              key={kind}
              type="button"
              onClick={() => pick(kind)}
              className={cn('flex items-center gap-3 py-3 text-left', i ? 'border-t border-line' : '', pocketFocusRing)}
            >
              <span className="grid size-10.5 shrink-0 place-items-center rounded-pill bg-cloud-2 text-ink">
                <Icon name={kind === 'voice' ? 'call' : 'video'} size={20} />
              </span>
              <span className="grid min-w-0 flex-1">
                <span className="text-reading font-semibold text-ink">{kind === 'voice' ? 'Voice call' : 'Video call'}</span>
                <span className="text-body text-ink-2">End-to-end encrypted</span>
              </span>
              <Icon name="chev" size={18} className="text-ink-3" />
            </button>
          ))}
        </div>
        <p data-testid="people-call-note" className="m-0 text-body text-ink-3">
          A call rings on the other phone’s own call screen.
        </p>
      </Dialog>
    </>
  )
}

/** One round control, as the phone's .cb draws it: a 64-wide circle over its word; ink when on, danger for End. */
function Control({ icon, label, on, end, disabled, onPress }: { icon: IconName; label: string; on?: boolean; end?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={end ? undefined : !!on}
      disabled={disabled}
      onClick={onPress}
      className={cn('grid w-19 justify-items-center gap-1.75 rounded-control transition-opacity duration-fast disabled:opacity-40', pocketFocusRing)}
    >
      <span
        data-testid={`call-${label.toLowerCase()}`}
        data-fill={end ? 'danger' : on ? 'ink' : 'cloud'}
        className={cn('grid size-16 place-items-center rounded-pill', end ? 'bg-danger text-on-primary' : on ? 'bg-primary text-on-primary' : 'bg-cloud text-ink shadow-edge')}
      >
        <Icon name={icon} size={24} />
      </span>
      <span className="text-micro font-semibold text-ink">{label}</span>
    </button>
  )
}

/** A video track drawn in a <video> while it lasts. */
function TrackVideo({ track, mirror, label }: { track: VideoTrack; mirror?: boolean; label?: string }) {
  const ref = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    track.attach(el)
    return () => void track.detach(el)
  }, [track])
  return <video ref={ref} autoPlay playsInline muted aria-label={label} className={cn('absolute inset-0 size-full object-cover', mirror && '-scale-x-100')} />
}

/** Their initials at 128, on glass with its hairline (the reference's .av.xl). */
function Face({ name }: { name: string }) {
  return (
    <span aria-hidden="true" data-testid="call-face" className="grid size-32 place-items-center rounded-pill bg-cloud font-display text-title text-ink">
      {initials(name)}
    </span>
  )
}

/** Their camera's tile before a picture arrives: the account's two colours over the dark tile, at 150° (the reference's .vid). */
export const CAMERA_TILE = 'linear-gradient(150deg, color-mix(in srgb, var(--h1) 55%, var(--ink)), color-mix(in srgb, var(--h2) 50%, var(--ink)))'

/** Screen 8 on the web: the call, in Chats' right-hand pane. */
export function CallPane({ session, people }: { session: CallSession; people: ChatPerson[] }) {
  const view = useCallView(session)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!view.since || view.ended) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [view.since, view.ended])
  // Their name as Lens holds it for this person's contacts.
  const who = people.find((p) => p.id === session.person)?.name || 'Talyvor'
  const video = view.camera || view.theirs != null
  const status = callStatus(video ? 'video' : 'voice', view.since, now)
  return (
    <section data-design="pocket" data-testid="call" className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex min-h-6.5 items-center">
        {view.encrypted ? (
          <span data-testid="call-encrypted" className="flex h-6.5 items-center gap-1 rounded-pill bg-cloud-2 px-2.5 text-body font-medium text-ink-2 shadow-edge">
            <Icon name="lock" size={14} />
            End-to-end encrypted
          </span>
        ) : null}
      </div>
      {view.ended && view.error ? (
        <div role="alert" className="grid flex-1 content-center justify-items-start gap-4">
          <p className="text-reading text-ink">{view.error}</p>
          <Button onClick={() => setCurrentCall(null)}>Back</Button>
        </div>
      ) : video ? (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5">
          <div role="img" aria-label={`${firstName(who)}’s camera`} className="relative mb-2.5 grid min-h-90 flex-1 place-items-center overflow-hidden rounded-sheet">
            {/* The dark under the account's colours, the caption and the "You" tile are ink as the light theme reads it, in both themes. */}
            <span aria-hidden="true" data-theme="light" data-testid="call-camera-tile" className="absolute inset-0" style={{ background: CAMERA_TILE }} />
            {view.theirs ? <TrackVideo track={view.theirs} /> : <span className="relative"><Face name={who} /></span>}
            <span data-theme="light" className="absolute bottom-3 left-3.5 rounded-pill bg-primary px-2.5 py-1 text-micro font-semibold text-on-primary">
              {`${firstName(who)}’s camera`}
            </span>
            <span
              data-theme="light"
              data-testid="call-you"
              className="absolute right-3 top-3 grid h-29.5 w-21 place-items-center overflow-hidden rounded-inset bg-primary text-body font-semibold text-on-primary"
              style={{ boxShadow: '0 0 0 2px color-mix(in srgb, var(--page) 50%, transparent)' }}
            >
              {view.mine ? <TrackVideo track={view.mine} mirror label="You" /> : view.camera ? 'You' : <Icon name="video" />}
            </span>
          </div>
          <p className="text-center font-display text-head text-ink">{who}</p>
          <p data-testid="call-status" className="text-center text-reading text-ink">
            {status}
          </p>
        </div>
      ) : (
        <div className="grid flex-1 content-center justify-items-center gap-1.5">
          {/* Their initials breathe while the call is on: the soft tangerine halo, never under reduced motion. */}
          <span data-testid="call-ring" className="pk-breathe rounded-pill p-2.5">
            <Face name={who} />
          </span>
          <p className="mt-2.5 text-center font-display text-title text-ink">{who}</p>
          <p data-testid="call-status" className="text-center text-reading text-ink">
            {status}
          </p>
        </div>
      )}
      {view.ended ? null : (
        <div className="flex justify-around pb-3 pt-2.5" data-testid="call-controls">
          <Control icon="mic" label={view.muted ? 'Muted' : 'Mute'} on={view.muted} disabled={!view.encrypted} onPress={() => void session.mute()} />
          {video ? (
            <Control icon="repeat" label="Flip" disabled={!view.encrypted || !view.cameras || !view.camera} onPress={() => void session.flip()} />
          ) : (
            <Control icon="speaker" label="Speaker" on={view.speaker} disabled={!view.encrypted || !view.speakers} onPress={() => void session.speaker()} />
          )}
          <Control icon="video" label={video ? 'Camera' : 'Video'} on={video && view.camera} disabled={!view.encrypted} onPress={() => void session.camera()} />
          <Control icon="hangup" label="End" end onPress={() => void session.end()} />
        </div>
      )}
    </section>
  )
}

/** How often an open tab looks for a call ringing in its chats. */
const RING_POLL_MS = 4000

/** A call ringing in one of this browser's chats with a person, while this tab is open and calls are on. */
export function useRingingCall(chats: ChatView[], linked: boolean) {
  const on = useQuery({ queryKey: ['chat-calls-on'], queryFn: chatApi.callsOn, enabled: linked, retry: false, staleTime: 60_000 })
  const groups = chats.filter((c) => c.kind === 'person' && !c.left).map((c) => c.group)
  const ringing = useQuery({
    queryKey: ['chat-calls-ringing', groups],
    queryFn: async () => {
      const device = await chatDevice.callDevice()
      if (!device) return null
      for (const group of groups) {
        const call = ringingCall(await chatApi.groupCalls(device, group).catch(() => []), Date.now())
        if (call) return { group, call: call.call_id }
      }
      return null
    },
    enabled: linked && on.data?.on === true && groups.length > 0,
    refetchInterval: RING_POLL_MS,
    retry: false,
  })
  const found = ringing.data
  const chat = found ? chats.find((c) => c.group === found.group) : undefined
  return found && chat ? { ...found, person: chat.people[0] } : null
}

/** A call ringing in a chat while this tab is open: Answer joins it here; Not now leaves it ringing on the phone. */
export function IncomingCall({ chats, people, linked }: { chats: ChatView[]; people: ChatPerson[]; linked: boolean }) {
  const ringing = useRingingCall(chats, linked)
  const [dismissed, setDismissed] = useState<string | null>(null)
  if (!ringing || ringing.call === dismissed) return null
  const who = people.find((p) => p.id === ringing.person)?.name ?? ''
  return (
    <div role="alert" data-testid="call-ringing" className="mb-3 flex items-center gap-3 rounded-card bg-page p-3 shadow-pocket">
      <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-pill bg-cloud-2 font-semibold text-ink-2">
        {initials(who)}
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-reading font-semibold text-ink">{who}</span>
        <span className="text-body text-ink-2">Call · End-to-end encrypted</span>
      </span>
      <Button variant="secondary" size="sm" onClick={() => setDismissed(ringing.call)}>
        Not now
      </Button>
      <Button size="sm" onClick={() => void answer(ringing.person, ringing.group, ringing.call)}>
        Answer
      </Button>
    </div>
  )
}
