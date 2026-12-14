import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Button, Card, Icon, KindTile, Row, Shapes } from '@talyvor/ui/pocket'
import { inlineLink } from '@talyvor/ui'
import { QrCode } from '../AgentMoneyWallet'
import { ANOTHER_COMPUTER_PATH } from '../WhoCanRead'
import { chatApi, type ChatDevice } from './chatApi'
import { LINKED_KEY, LinkThisComputer, PEOPLE_CHATS_KEY, chatDevice, chatsInThisBrowser } from './PeopleChats'

// ChatSettings.tsx — B68.63: the two panels over Settings that its chat card opens beside Who can read what
// (CHAT-DESIGN.md section 8, screens 7 and 9 on the web). Open on another computer: the code the phone scans, its three
// steps and its countdown ("wb sheet:linkWeb"), then every computer linked to the person's chats with when it was added
// and a Remove that unlinks it at Lens at once. My code: the person's code ("wb sheet:myCode"), made as the phone makes
// it and signed by this browser's own chat device, so it is shown only once this computer is linked.

export const LINKED_COMPUTERS_KEY = ['chat-linked-computers'] as const

type Computer = ChatDevice & { here: boolean }

const added = (at: string | undefined) => {
  const day = at ? new Date(at) : null
  return day && !Number.isNaN(day.getTime()) ? `Added ${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Added'
}

/** Whether this browser is linked: the same question, and the same answer, as Chats asks. */
function useLinked() {
  return useQuery({ queryKey: LINKED_KEY, queryFn: () => chatDevice.isLinked(), retry: false, enabled: chatsInThisBrowser() })
}

function NotInThisBrowser() {
  return <p className="text-body text-ink-2">This browser can’t keep encrypted chats. Open Talyvor in a current browser to link it.</p>
}

/** Every computer linked to the person's chats, the newest first, each with a Remove that works at once. */
function LinkedComputers() {
  const qc = useQueryClient()
  const list = useQuery({
    queryKey: LINKED_COMPUTERS_KEY,
    queryFn: async (): Promise<Computer[]> => {
      const [devices, mine] = await Promise.all([chatApi.devices(), chatDevice.thisDevice()])
      return devices
        .filter((d) => d.kind === 'web' && !d.revoked_at)
        .sort((a, b) => (b.added_at ?? '').localeCompare(a.added_at ?? ''))
        .map((d) => ({ ...d, here: d.id === mine }))
    },
    retry: false,
  })
  const remove = useMutation({
    // This computer forgets its own keys and history too; another one is cut off by Lens and forgets them when it next asks.
    mutationFn: (c: Computer) => (c.here ? chatDevice.unlink() : chatApi.revokeDevice(c.id).then(() => undefined)),
    onSuccess: (_, c) => {
      qc.setQueryData<Computer[]>(LINKED_COMPUTERS_KEY, (had) => had?.filter((d) => d.id !== c.id))
      void qc.invalidateQueries({ queryKey: LINKED_COMPUTERS_KEY })
      if (c.here) {
        void qc.invalidateQueries({ queryKey: LINKED_KEY })
        qc.removeQueries({ queryKey: PEOPLE_CHATS_KEY })
      }
    },
  })
  return (
    <section className="grid gap-2" data-testid="linked-computers">
      <h3 className="text-head text-ink">Linked computers</h3>
      <Card className="py-2.5">
        {list.isError ? (
          <p role="alert" className="py-2 text-body text-ink-2">
            Your linked computers could not be read just now.
          </p>
        ) : !list.data ? (
          <Shapes rows={2} />
        ) : list.data.length === 0 ? (
          <p className="py-2 text-body text-ink-2">No computer is linked yet.</p>
        ) : (
          list.data.map((c) => (
            <Row
              key={c.id}
              wrap
              leading={<KindTile icon={<Icon name="keyboard" size={18} />} />}
              title={c.name || 'A computer'}
              line={c.here ? `${added(c.added_at)} · This computer` : added(c.added_at)}
              action={
                <Button variant="secondary" size="sm" aria-label={`Remove ${c.name || 'this computer'}`} disabled={remove.isPending} onClick={() => remove.mutate(c)}>
                  Remove
                </Button>
              }
            />
          ))
        )}
        {remove.isError ? (
          <p role="alert" className="py-2 text-body text-ink-2">
            That computer could not be removed just now. Nothing changed.
          </p>
        ) : null}
      </Card>
    </section>
  )
}

/** Open on another computer: the code to scan while this computer isn't linked, then the linked computers. */
export function AnotherComputerScreen() {
  const linked = useLinked()
  return (
    <div data-design="pocket" className="grid content-start gap-4.5" data-testid="another-computer">
      {!chatsInThisBrowser() ? (
        <NotInThisBrowser />
      ) : linked.data === false ? (
        // Only once Lens answered that it isn't: starting a link forgets the device this browser holds.
        <LinkThisComputer heading={false} />
      ) : linked.data === true ? (
        <Card className="grid gap-1.5">
          <p className="text-reading font-semibold text-ink">This computer is linked.</p>
          <p className="text-body text-ink-2">To add another, open Talyvor there and scan its code with your phone.</p>
        </Card>
      ) : linked.isError ? (
        <p role="alert" className="text-body text-ink-2">
          Whether this computer is linked could not be read just now.
        </p>
      ) : (
        <Shapes rows={3} />
      )}
      <LinkedComputers />
    </div>
  )
}

/** My code: the person's QR code, their name and handle; made only on a linked computer, as its device signs it. */
export function MyCodeScreen() {
  const linked = useLinked()
  const code = useQuery({ queryKey: ['chat-my-code'], queryFn: () => chatDevice.myCode(), enabled: linked.data === true, retry: false, gcTime: 0 })
  return (
    <div data-design="pocket" className="grid content-start justify-items-center gap-4.5" data-testid="my-code">
      {!chatsInThisBrowser() ? (
        <NotInThisBrowser />
      ) : linked.data === false ? (
        <Card className="grid w-full gap-1.5">
          <p className="text-reading font-semibold text-ink">Link this computer first.</p>
          <p className="text-body text-ink-2">
            Your code is signed by a device your phone approved.{' '}
            <Link to={ANOTHER_COMPUTER_PATH} className={inlineLink}>
              Open on another computer
            </Link>
          </p>
        </Card>
      ) : code.isError || linked.isError ? (
        <p role="alert" className="text-body text-ink-2">
          Your code could not be made just now.
        </p>
      ) : code.data ? (
        <>
          {/* B57.291 — as talyvor-chat's WSH.code: the code, the name and the handle in one card, the line under it. */}
          <Card data-testid="my-code-card" className="grid w-full justify-items-center gap-2 px-4 py-5.5 text-center">
            <QrCode text={code.data.text} label="Your code" className="size-58" />
            <p className="font-display text-title text-ink">{code.data.me.name}</p>
            <p className="flex items-center gap-1.5 text-body text-ink-2">
              @{code.data.me.handle}
              {code.data.me.identity_checked ? (
                <>
                  {' · '}
                  <Icon name="shield" size={14} /> Identity checked
                </>
              ) : null}
            </p>
          </Card>
          <p className="max-w-80 text-center text-body text-ink-2">People scan this to add you or to pay you.</p>
        </>
      ) : (
        <Shapes rows={3} />
      )}
    </div>
  )
}
