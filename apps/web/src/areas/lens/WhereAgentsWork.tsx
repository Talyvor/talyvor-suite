import { Link } from 'react-router-dom'
import { inlineLink } from '@talyvor/ui'

// B61.159 — Chat, Marketplace and Rooms are hidden in the first version (Nick, 15 Nov), so Agents, and Home before the
// first agent, say in one line where an agent is used — from the person's own AI assistant — and open Connect your AI.

export function WhereAgentsWork() {
  return (
    <p className="max-w-3xl text-body text-ink-2" data-testid="where-agents-work">
      Your agents work from the AI assistant you already use.{' '}
      <Link to="/settings/connect" className={inlineLink}>
        Connect your AI
      </Link>
    </p>
  )
}
