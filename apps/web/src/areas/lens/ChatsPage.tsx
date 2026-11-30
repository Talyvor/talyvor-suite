import { useSearchParams } from 'react-router-dom'
import { Agents } from './Agents'
import { ApprovalsScreen } from './WalletScreens'

// B68.7 — Chats, the first screen after the passcode, until B68.8 draws the chat list (talyvor-chat CHAT-DESIGN.md 1):
// what waits for your yes first, as a chat that waits is first in the list, then the agents. With the Agents filter,
// which /agents opens, the agents alone.
export function ChatsPage() {
  const [params] = useSearchParams()
  const agentsOnly = params.get('filter') === 'agents'
  return (
    <div className="grid min-w-0 gap-8">
      {agentsOnly ? null : <ApprovalsScreen />}
      <Agents />
    </div>
  )
}
