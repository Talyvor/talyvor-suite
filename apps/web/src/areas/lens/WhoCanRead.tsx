import { Link } from 'react-router-dom'
import { Card, Icon, KindTile, Row, pocketFocusRing, type IconName } from '@talyvor/ui/pocket'
import { cn } from '@talyvor/ui'
import { firstLine } from './AgentThread'

// WhoCanRead.tsx — B68.33: Talyvor Chat's screen 11, "Who can read what" (CHAT-DESIGN.md section 8), a panel over
// Settings on the web, and the card in Settings that opens it. Words as texts-light.json's "wb sheet:privacy" and
// "wb settings". B68.63 — the card's three rows: My code, Who can read what, Open on another computer (people/
// ChatSettings.tsx); the phone's You card is B68.34.

export const PRIVACY_PATH = '/settings/privacy'

type ReadRow = readonly [IconName, string, string]

const CANT_READ: readonly ReadRow[] = [
  ['chat', 'A chat between people', 'Only you and the people in it'],
  ['phone', 'A voice or video call', 'Only you and the people on it'],
  ['doc', 'Photos, files and voice notes', 'Only you and who you send them to'],
  ['key', 'Your backup', 'Only you. Its key comes from your passkey'],
]

const CAN_READ: readonly ReadRow[] = [
  ['agents', 'A chat with an agent in it', 'The people in it, Talyvor’s agent service, and the company that runs the agent’s AI'],
  ['coin', 'A payment', 'You, who you pay, and Talyvor. Payments are never hidden'],
  ['message', 'A report you send', 'Only the messages you choose to send'],
]

function ReadList({ icon, heading, rows }: { icon?: IconName; heading: string; rows: readonly ReadRow[] }) {
  return (
    <section className="grid gap-2">
      <h3 className="flex items-center gap-2 text-head text-ink">
        {icon ? <Icon name={icon} size={16} className="text-ink-2" /> : null}
        {heading}
      </h3>
      <Card className="py-2.5">
        {rows.map(([i, title, line]) => (
          <Row key={title} wrap leading={<KindTile icon={<Icon name={i} size={18} />} />} title={title} line={line} />
        ))}
      </Card>
    </section>
  )
}

/** Screen 11: what Talyvor can't read, what it can, and the first line of an agent's chat as the chat shows it. */
export function WhoCanReadScreen() {
  return (
    <div data-design="pocket" className="grid content-start gap-4.5" data-testid="who-can-read">
      <Card className="grid gap-1.5">
        <p className="font-display text-title text-ink">Talyvor can’t read your chats with people.</p>
        <p className="text-reading text-ink-2">They are encrypted on your phone, always. Money is different: it is never hidden.</p>
      </Card>
      <ReadList icon="lock" heading="Talyvor can’t read" rows={CANT_READ} />
      <ReadList icon="eye" heading="Talyvor can read" rows={CAN_READ} />
      <section className="grid gap-2">
        <h3 className="text-head text-ink">The first time you chat with an agent</h3>
        <p className="flex items-start gap-2 rounded-card-tight bg-cloud px-3.5 py-2.5 text-caption text-ink-2 shadow-edge">
          <span className="mt-0.5 shrink-0 text-ink-3">
            <Icon name="eye" size={15} />
          </span>
          <span>{firstLine('Juno')}</span>
        </p>
      </section>
      <p className="flex items-start gap-2 text-body text-ink-2">
        <Icon name="shield" size={18} className="mt-0.5 shrink-0" />
        <span>Everyone on Talyvor is an identity-checked adult. You block or report anyone in two taps.</span>
      </p>
    </div>
  )
}

export const MY_CODE_PATH = '/settings/my-code'
export const ANOTHER_COMPUTER_PATH = '/settings/another-computer'

const CHAT_ROWS: readonly (readonly [IconName, string, string, string])[] = [
  ['scan', 'My code', 'People scan it to add you or pay you', MY_CODE_PATH],
  ['eye', 'Who can read what', 'Chats, calls, payments, agents', PRIVACY_PATH],
  ['link', 'Open on another computer', 'Scan a code with your phone', ANOTHER_COMPUTER_PATH],
]

/** Settings' chat card (CHAT-DESIGN.md section 8): one card of three rows, as "wb settings" draws it. */
export function ChatSettingsCard() {
  return (
    <nav aria-label="Chats" className="rounded-card bg-cloud px-4 py-1.5">
      {CHAT_ROWS.map(([icon, title, line, to]) => (
        <Link key={to} to={to} className={cn('flex items-center gap-3 border-t border-line py-2.5 text-ink first:border-t-0', pocketFocusRing)}>
          <KindTile icon={<Icon name={icon} size={18} />} />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="text-reading font-semibold">{title}</span>
            <span className="text-body text-ink-3">{line}</span>
          </span>
          <Icon name="chev" size={16} className="shrink-0 text-ink-3" />
        </Link>
      ))}
    </nav>
  )
}
