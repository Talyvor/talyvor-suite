import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bar, Button, Card, Dialog, Eyebrow, Icon, type IconName, Input, KindTile, Money, moneyMoved, pocketFocusRing } from '@talyvor/ui/pocket'
import { cn, inlineLink, playSound } from '@talyvor/ui'
import { DESIGN_ATTR } from '../../pocketPending'
import { isSessionExpired } from '../../lib/productState'
import { useKeys } from '../lens/AgentBank'
import { PRESETS, Presets, typedMinor } from '../lens/AgentFunding'
import { MONEY_ACCOUNTS_KEY } from '../lens/Invoices'
import { CURRENCY_NAME } from '../lens/Wallets'
import { addToRoomPotSigned } from '../lens/passkeys'
import { AgentBankError, type RoomPotHeld, type RoomPotShare, type RoomPotView, agentBankApi, newMoveKey, refusalText } from '../lens/agentBankApi'
import { useMoneyFigures } from '../lens/money'
import { ROOMS_KEY, type RoomDetail } from './roomsApi'

// RoomPot.tsx — B68.45: a group's pot on its Room's page (Lens B68.41; CHAT-DESIGN.md screen 6, web: the amount in the
// header and a "The pot" button). Under the header, the pot: what it holds, a bar toward its goal, Add, and the split
// agreed up front in one line. "The pot" opens the panel: what it holds, Add to the pot, who added what — never anyone's
// balance — and, for its owner only, Return the pot. An add is a payment to the pot's owner signed exactly as a payment
// to a person is (passkeys.ts addToRoomPotSigned); the owner funds the room's wallet instead, so the owner is never
// offered Add. Lens decides every refusal and says it.
// B57.278 — in Pocket as the reference draws screen 6 (ph gchat, ph sheet:potMoney, wb sheet:potAdd): Add with its plus,
// the panel's choices as list rows with their tile and chevron, who added what as rows with the amount in its column,
// and the three amounts as the fund panel's segmented row.

export const roomPotKey = (roomID: string) => [...ROOMS_KEY, 'room', roomID, 'pot']

/** The pot as this member reads it; a room without a pot (Lens 404) is no pot, not a failure. */
export function useRoomPot(roomID: string, enabled: boolean) {
  return useQuery({
    queryKey: roomPotKey(roomID),
    queryFn: async (): Promise<RoomPotView | null> => {
      try {
        return await agentBankApi.roomPot(roomID)
      } catch (err) {
        if (err instanceof AgentBankError && err.status === 404) return null
        throw err
      }
    },
    enabled,
  })
}

const heldMinor = (h: RoomPotHeld | undefined) => (h?.test_minor ?? 0) + (h?.live_minor ?? 0)

/** " · pot €1,240.00", after the room's people in its header, as the web draws a group's header. */
export function RoomPotHeader({ room }: { room: RoomDetail }) {
  const pot = useRoomPot(room.id, true).data
  if (!pot) return null
  return (
    <>
      {' · '}
      <span data-testid="room-pot-header">
        pot <Money minor={heldMinor(pot.held)} currency={pot.pot.currency} />
      </span>
    </>
  )
}

/** Why an add or a return did not go through, said so: a cancelled passkey, a lapsed session, or Lens's words. */
function potRefusal(err: unknown, nothing: string): string {
  if (err instanceof DOMException && err.name === 'NotAllowedError') return `Cancelled. ${nothing}`
  if (isSessionExpired(err)) return `${nothing} Sign in again.`
  if (err instanceof AgentBankError && err.status < 500 && err.sentence) return `${refusalText(err)} ${nothing}`
  return `${nothing} You can try again.`
}

/** The pot under the Room's header, and its panel and sheets. Nothing for a room without a pot. */
export function RoomPot({ room }: { room: RoomDetail }) {
  const read = useRoomPot(room.id, true)
  const [open, setOpen] = useState<'panel' | 'add' | 'return' | null>(null)
  const inMoney = useMoneyFigures().minor
  const view = read.data
  if (!view) return null
  const { pot } = view
  const held = heldMinor(view.held)
  const closed = pot.closed_at !== undefined && pot.closed_at !== null
  const canAdd = !pot.owner && !closed
  return (
    <div {...{ [DESIGN_ATTR]: 'pocket' }}>
      <Card tone="white" className="grid gap-3" data-testid="room-pot">
        <Eyebrow>The pot</Eyebrow>
        <Money size="card" minor={held} currency={pot.currency} />
        {pot.goal_minor > 0 ? (
          <Bar
            value={held / pot.goal_minor}
            label={`${inMoney(held, pot.currency)} of the ${inMoney(pot.goal_minor, pot.currency)} goal`}
            on="white"
          />
        ) : null}
        <p className="text-body text-ink-2">{pot.split_line}</p>
        {closed ? <p className="text-body text-ink-3">This pot was returned and closed, so it takes nothing more.</p> : null}
        <div className="flex flex-wrap gap-2">
          {canAdd ? (
            <Button type="button" icon={<Icon name="plus" size={18} />} onClick={() => setOpen('add')}>
              Add
            </Button>
          ) : null}
          <Button type="button" variant="secondary" onClick={() => setOpen('panel')}>
            The pot
          </Button>
        </div>
      </Card>
      {open === 'panel' ? (
        <PotPanel
          title={room.title}
          view={view}
          canAdd={canAdd}
          onAdd={() => setOpen('add')}
          onReturn={() => setOpen('return')}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open === 'add' ? <AddToPot roomID={room.id} view={view} onClose={() => setOpen(null)} /> : null}
      {open === 'return' ? <ReturnPot roomID={room.id} view={view} onClose={() => setOpen(null)} /> : null}
    </div>
  )
}

/** One move of the pot as the group sees it: who and how much, the amount in its column. "You" for the reader's own. */
function ShareRow({ s }: { s: RoomPotShare }) {
  return (
    <li className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
      <span className="min-w-0 flex-1">
        {s.mine ? 'You' : s.payer} {s.kind === 'return' ? 'got back' : 'added'}{' '}
      </span>
      <span className="shrink-0 whitespace-nowrap text-right font-figure font-semibold">
        <Money minor={s.amount_minor} currency={s.currency} />
      </span>
    </li>
  )
}

/** One of the panel's choices, as the reference's list row: its tile, the title over what it does, the chevron. */
function ChoiceRow({ icon, title, line, onClick }: { icon: IconName; title: string; line: string; onClick: () => void }) {
  return (
    <div className="relative flex items-center gap-3 rounded-control border-t border-line py-2.5 transition-colors duration-fast first:border-t-0 hover:bg-tint">
      <KindTile on="white" icon={<Icon name={icon} size={18} />} />
      <span className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onClick}
          className={cn('block text-left text-reading font-semibold text-ink after:absolute after:inset-0 after:rounded-control', pocketFocusRing)}
        >
          {title}
        </button>
        <span className="block text-body text-ink-3">{line}</span>
      </span>
      <Icon name="chev" size={16} className="shrink-0 text-ink-3" />
    </div>
  )
}

function PotPanel({
  title,
  view,
  canAdd,
  onAdd,
  onReturn,
  onClose,
}: {
  title: string
  view: RoomPotView
  canAdd: boolean
  onAdd: () => void
  onReturn: () => void
  onClose: () => void
}) {
  const { pot } = view
  const shares = view.shares ?? []
  const closed = pot.closed_at !== undefined && pot.closed_at !== null
  const canReturn = pot.owner && !closed && shares.some((s) => s.kind === 'add' && !s.returned)
  return (
    <Dialog position="panel" open onClose={onClose} title="The pot">
      <p className="text-body text-ink-2">
        {title} holds <Money minor={heldMinor(view.held)} currency={pot.currency} />. Everyone here sees every move.
      </p>
      <p className="text-body text-ink-3">{pot.split_line}</p>
      {canAdd || canReturn ? (
        <div data-testid="room-pot-choices">
          {canAdd ? (
            <ChoiceRow icon="plus" title="Add to the pot" line={`From your ${CURRENCY_NAME[pot.currency] ?? pot.currency} balance`} onClick={onAdd} />
          ) : null}
          {canReturn ? (
            <ChoiceRow icon="repeat" title="Return the pot" line="Each person gets back their part of what is left" onClick={onReturn} />
          ) : null}
        </div>
      ) : null}
      {shares.length > 0 ? (
        <>
          <Eyebrow>Who added what</Eyebrow>
          <ul className="text-reading text-ink" data-testid="room-pot-shares">
            {shares.map((s) => (
              <ShareRow key={`${s.kind}-${s.entry_id}-${s.payer}`} s={s} />
            ))}
          </ul>
        </>
      ) : null}
      {pot.owner && view.remainder && heldMinor(view.remainder) > 0 ? (
        <p className="text-body text-ink-3" data-testid="room-pot-remainder">
          Not anyone’s share: <Money minor={heldMinor(view.remainder)} currency={pot.currency} />, in the room’s wallet.
        </p>
      ) : null}
    </Dialog>
  )
}

/** The sheet: three amounts or one typed, from the member's own account in the pot's currency, signed with the passkey. */
function AddToPot({ roomID, view, onClose }: { roomID: string; view: RoomPotView; onClose: () => void }) {
  const qc = useQueryClient()
  const keys = useKeys()
  const { pot } = view
  const accounts = useQuery({ queryKey: MONEY_ACCOUNTS_KEY, queryFn: agentBankApi.moneyAccounts })
  const account = (accounts.data?.accounts ?? []).find((a) => a.status === 'open' && a.purpose === 'company' && a.currency === pot.currency)
  // The reference's sheet opens on the middle of its three amounts, as the fund panel does.
  const [amount, setAmount] = useState(String(PRESETS[1]))
  const minor = typedMinor(amount, pot.currency)
  const [key, setKey] = useState(newMoveKey)
  // Another amount is another add: a retry of this one keeps its key, so it is added once.
  useEffect(() => setKey(newMoveKey()), [minor])
  const add = useMutation({
    mutationFn: () => addToRoomPotSigned(roomID, { amount_minor: minor ?? 0, currency: pot.currency, account_id: account?.id ?? '', note: '', idempotency_key: key }),
    onSuccess: () => {
      playSound('sent')
      moneyMoved('out')
      void qc.invalidateQueries({ queryKey: roomPotKey(roomID) })
      void qc.invalidateQueries({ queryKey: MONEY_ACCOUNTS_KEY })
    },
    onError: () => playSound('refused'),
  })
  const done = add.isSuccess ? add.data.payment : null
  return (
    <Dialog
      open
      onClose={onClose}
      title={done ? 'Added' : 'Add to the pot'}
      actions={
        done ? (
          <Button type="button" className="w-full" onClick={onClose}>
            Done
          </Button>
        ) : (
          <Button
            type="button"
            className="w-full"
            disabled={add.isPending}
            disabledReason={account === undefined ? `Open a ${pot.currency} account first.` : minor === null ? 'Choose an amount first.' : undefined}
            onClick={() => {
              if (!add.isPending && minor !== null && account !== undefined) add.mutate()
            }}
          >
            {add.isPending ? (
              'Adding…'
            ) : minor === null ? (
              'Add'
            ) : (
              <span>
                Add <Money minor={minor} currency={pot.currency} />
                {keys.thisBrowserSigns ? ' with your passkey' : null}
              </span>
            )}
          </Button>
        )
      }
    >
      {done ? (
        <p className="text-reading text-ink-2" data-testid="room-pot-added">
          <Money minor={done.amount_minor} currency={done.currency} /> added to the pot.
        </p>
      ) : accounts.isSuccess && account === undefined ? (
        <p className="text-body text-ink-2" data-testid="room-pot-no-account">
          No {pot.currency} account yet: open one on{' '}
          <Link className={`text-ink ${inlineLink}`} to="/money/invoices">
            Invoices
          </Link>
          , then add from it here.
        </p>
      ) : (
        <div className="grid gap-3">
          <p className="text-body text-ink-3">From your {CURRENCY_NAME[pot.currency] ?? pot.currency} balance.</p>
          <Presets currency={pot.currency} minor={minor} onPick={(major) => setAmount(String(major))} />
          <Input
            aria-label={`Amount in ${pot.currency}`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            className="font-figure"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <p className="text-body text-ink-3">{pot.split_line}</p>
          {add.isError ? (
            <p role="alert" className="text-body text-danger" data-testid="room-pot-refused">
              {potRefusal(add.error, 'Nothing was added.')}
            </p>
          ) : null}
        </div>
      )}
    </Dialog>
  )
}

/** The owner's return: each payer gets back their part of what is left, rounded down, once under one key. */
function ReturnPot({ roomID, view, onClose }: { roomID: string; view: RoomPotView; onClose: () => void }) {
  const qc = useQueryClient()
  const { pot } = view
  const [key] = useState(newMoveKey)
  const back = useMutation({
    mutationFn: () => agentBankApi.returnRoomPot(roomID, key),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: roomPotKey(roomID) })
    },
  })
  const done = back.isSuccess ? back.data : null
  return (
    <Dialog
      open
      onClose={onClose}
      title={done ? 'Returned' : 'Return the pot'}
      actions={
        done ? (
          <Button type="button" className="w-full" onClick={onClose}>
            Done
          </Button>
        ) : (
          <Button type="button" className="w-full" disabled={back.isPending} onClick={() => back.mutate()}>
            {back.isPending ? (
              'Returning…'
            ) : (
              <span>
                Return <Money minor={heldMinor(view.held)} currency={pot.currency} />
              </span>
            )}
          </Button>
        )
      }
    >
      {done ? (
        <div className="grid gap-2">
          <ul className="text-reading text-ink" data-testid="room-pot-returned">
            {(done.returned ?? []).map((s) => (
              <ShareRow key={`${s.entry_id}-${s.payer}`} s={s} />
            ))}
          </ul>
          {heldMinor(done.remainder) > 0 ? (
            <p className="text-body text-ink-3">
              <Money minor={heldMinor(done.remainder)} currency={pot.currency} /> stays in the room’s wallet.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-3">
          <Money size="sheet" minor={heldMinor(view.held)} currency={pot.currency} />
          <p className="text-body text-ink-2">Each person who added gets back their part of what is left, rounded down. What rounding leaves stays in the room’s wallet.</p>
          {back.isError ? (
            <p role="alert" className="text-body text-danger" data-testid="room-pot-return-refused">
              {potRefusal(back.error, 'Nothing was returned.')}
            </p>
          ) : null}
        </div>
      )}
    </Dialog>
  )
}
