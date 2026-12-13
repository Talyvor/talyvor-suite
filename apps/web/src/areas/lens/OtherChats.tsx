import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Card, Chip, Input, KindTile, Row, Switch } from '@talyvor/ui/pocket'
import { isSessionExpired } from '../../lib/productState'
import { useConnectedAssistants } from './ConnectAI'
import { APPROVAL_CHAT_KEY, ApprovalChatError, approvalChatApi, type ChatHook, type ChatKind } from './approvalChatApi'

// OtherChats.tsx — B68.66, "Talyvor in other chats" on Settings (Lens B56.16 and B68.65).
//
// Claude, through Talyvor's connector, connected or not and the way to connect it; then Slack, Teams and Discord, each
// with what it gets (approvals, receipts, or both) and what it never gets. One way: nothing comes back from a chat, and
// every decision is made in Talyvor. One webhook per workspace, so saving one replaces whichever was saved; its address
// is typed once into a password field and what is drawn afterwards is Lens's answer, the kind and the host.
//
// B57.258 — drawn in Pocket as Connect your AI draws an assistant (design/pocket w-connect): each row led by its
// letter tile, and a Connected chip at its end once it is connected.

export const CHAT_NAMES: Record<ChatKind, string> = { slack: 'Slack', teams: 'Teams', discord: 'Discord' }
const KINDS: ChatKind[] = ['slack', 'teams', 'discord']

/** What a chat never gets, on every row. */
export const NEVER_GETS = 'Never gets a decision, a balance, an account number or a card.'

/** What a saved webhook is sent, in words. */
export function getsWords(h: Pick<ChatHook, 'approvals' | 'receipts'>): string {
  if (h.approvals && h.receipts) return 'approvals and receipts'
  return h.approvals ? 'approvals' : 'receipts'
}

/** Lens's sentence for a refused save or removal, as the screen says it. */
function refusal(err: unknown, nothing: string): string {
  if (isSessionExpired(err)) return `${nothing}. Sign in again.`
  if (err instanceof ApprovalChatError && err.sentence) {
    const s = err.sentence.replace(/^approvalchat: /, '')
    return `${s.charAt(0).toUpperCase()}${s.slice(1)}${s.endsWith('.') ? '' : '.'}`
  }
  return `${nothing}. You can try again.`
}

const tile = (name: string) => <KindTile className="font-bold" icon={name.charAt(0)} />

const connectedChip = (
  <Chip tone="good" dot>
    Connected
  </Chip>
)

function ClaudeRow() {
  const q = useConnectedAssistants()
  const connected = q.data?.some((a) => /claude/i.test(a.name)) ?? false
  const status = q.isPending ? ' · Reading…' : q.isError ? ' · Couldn’t be read just now' : connected ? '' : ' · Not connected'
  return (
    <div data-testid="other-chats-claude-row">
      <Row
        wrap
        leading={tile('Claude')}
        title="Claude"
        line={<span data-testid="other-chats-claude">Through our connector{status}</span>}
        action={
          <>
            {connected ? connectedChip : null}
            <Button asChild variant="secondary" size="sm">
              <Link to="/settings/connect">{connected ? 'Manage' : 'How to connect'}</Link>
            </Button>
          </>
        }
      />
    </div>
  )
}

function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled: boolean }) {
  const id = useId()
  return (
    <span className="flex items-center gap-2">
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
      <label htmlFor={id} className="text-body text-ink">
        {label}
      </label>
    </span>
  )
}

function ChatRow({ kind, saved, canConnect }: { kind: ChatKind; saved: ChatHook | null; canConnect: boolean }) {
  const qc = useQueryClient()
  const name = CHAT_NAMES[kind]
  const mine = saved?.kind === kind ? saved : null
  const [mode, setMode] = useState<'idle' | 'editing' | 'removing'>('idle')
  const [typed, setTyped] = useState('')
  const [approvals, setApprovals] = useState(mine?.approvals ?? true)
  const [receipts, setReceipts] = useState(mine?.receipts ?? false)
  const done = () => {
    setTyped('')
    setMode('idle')
    void qc.invalidateQueries({ queryKey: APPROVAL_CHAT_KEY })
  }
  const save = useMutation({
    mutationFn: () => approvalChatApi.save(kind, typed.trim(), approvals, receipts),
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: () => approvalChatApi.remove(),
    onSuccess: done,
  })
  const failed = save.isError
    ? refusal(save.error, 'The webhook was not saved')
    : remove.isError
      ? refusal(remove.error, 'The webhook was not removed')
      : null
  const replaces = saved && saved.kind !== kind ? CHAT_NAMES[saved.kind] : null

  return (
    <div className="grid gap-2 border-t border-line py-2.5" data-testid={`other-chats-${kind}`}>
      <Row
        wrap
        leading={tile(name)}
        title={name}
        line={mine ? `${mine.host} · gets ${getsWords(mine)}` : 'Not connected · can get approvals, receipts or both'}
        className="py-0"
        action={
          mode === 'idle' ? (
            <>
              {mine ? connectedChip : null}
              {canConnect ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    remove.reset()
                    setApprovals(mine?.approvals ?? true)
                    setReceipts(mine?.receipts ?? false)
                    setMode('editing')
                  }}
                >
                  {mine ? 'Change' : `Connect ${name}`}
                </Button>
              ) : null}
              {mine ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    save.reset()
                    setMode('removing')
                  }}
                >
                  Remove
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      />
      {/* Under the title, past the letter tile. */}
      <div className="flex gap-3">
        <span aria-hidden="true" className="w-9.5 shrink-0" />
        <p className="text-caption text-ink-3">{NEVER_GETS}</p>
      </div>
      {mode === 'editing' ? (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (typed.trim() && (approvals || receipts)) save.mutate()
          }}
        >
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-label={`${name} incoming webhook address`}
            placeholder="Paste the incoming webhook’s address"
            className="font-mono"
            disabled={save.isPending}
          />
          <div className="flex flex-wrap gap-4">
            <Toggle label="Approvals" checked={approvals} onChange={setApprovals} disabled={save.isPending} />
            <Toggle label="Receipts" checked={receipts} onChange={setReceipts} disabled={save.isPending} />
          </div>
          {replaces ? <p className="text-body text-ink">This replaces your {replaces} webhook.</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={!typed.trim() || !(approvals || receipts) || save.isPending}>
              {save.isPending ? 'Saving…' : 'Save webhook'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={save.isPending}
              onClick={() => {
                setTyped('')
                save.reset()
                setMode('idle')
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : mode === 'removing' ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body text-ink">Nothing more then goes to {name}.</span>
          <Button variant="danger" size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? 'Removing…' : `Remove ${name} webhook`}
          </Button>
          <Button variant="secondary" size="sm" disabled={remove.isPending} onClick={() => setMode('idle')}>
            Keep it
          </Button>
        </div>
      ) : null}
      {failed ? (
        <p role="alert" className="text-body text-ink">
          {failed}
        </p>
      ) : null}
    </div>
  )
}

/** Settings' card: Claude through the connector, then Slack, Teams and Discord, one way. */
export function OtherChatsCard() {
  const q = useQuery({
    queryKey: APPROVAL_CHAT_KEY,
    queryFn: approvalChatApi.read,
    retry: false,
  })
  const data = q.data?.enabled ? q.data.data : null

  return (
    <Card data-testid="other-chats">
      <h2 className="font-display text-reading font-bold text-ink">Talyvor in other chats</h2>
      <p className="mt-1 text-body text-ink-2">
        One way: these chats are told what you choose, and every decision is made in Talyvor, with your passkey or Face ID.
      </p>
      <div className="mt-2 grid">
        <ClaudeRow />
      </div>
      {q.isPending ? (
        <p className="mt-1 text-body text-ink-2">Reading your chats…</p>
      ) : q.isError ? (
        <p className="mt-1 text-body text-ink-2">
          {isSessionExpired(q.error)
            ? 'Slack, Teams and Discord can’t be read until you sign in again.'
            : 'Slack, Teams and Discord couldn’t be read just now.'}
        </p>
      ) : !data ? (
        <p className="mt-1 text-body text-ink-2">This deployment doesn’t hold chat webhooks, so Slack, Teams and Discord aren’t available here.</p>
      ) : (
        <>
          {!data.on ? (
            <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
              <p className="text-body text-ink-2" data-testid="other-chats-plan">
                Slack, Teams and Discord approvals aren’t part of your plan.
              </p>
              <Button asChild variant="secondary" size="sm">
                <Link to="/plans">See plans</Link>
              </Button>
            </div>
          ) : null}
          <div className="grid">
            {KINDS.map((k) => (
              <ChatRow key={k} kind={k} saved={data.hook} canConnect={data.on} />
            ))}
          </div>
        </>
      )}
    </Card>
  )
}
