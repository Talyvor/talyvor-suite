import { useParams } from 'react-router-dom'
import { AgentPageApprovals } from './AgentBank'
import { AgentSummaryView } from './AgentPage'
import { RulesPage } from './RulesPage'

// B57.20 — /agents/:id: the agent's page. B61.143: the old agent view is no longer drawn under it, and what only it had
// (the claim, Settings, an archived agent's details) is the page's own; only its Approvals region stays below, until the
// controls only it draws are drawn on Approvals. The page's state is AgentPage.tsx's, mounted afresh for each id by its
// key, so nothing of one agent's page survives into the next one's.
export function AgentPage() {
  const { id } = useParams()
  return id ? (
    <>
      <AgentSummaryView key={id} id={id} />
      <AgentPageApprovals />
    </>
  ) : null
}

// B57.23 — /agents/:id/rules: the agent's rules on their own page, mounted afresh for each id by its key.
export function AgentRulesPage() {
  const { id = '' } = useParams()
  return <RulesPage key={id} id={id} />
}
