import { useQuery } from '@tanstack/react-query'
import { type AgentApproval } from './agentBankApi'
import { GIVEN_ROLES_KEY, MY_ROLES_KEY, rolesApi, roleName } from './rolesApi'

// decisionRecord.tsx — B28.42: who approved or declined an approval, and the note they kept with it (Lens B28.317's
// decided_by and decision_note). Lens names the person as its audit rows do: "jwt:user:<id>" for the owner,
// "jwt:user:<id>:role:<role>" for a member deciding by their role, "agent:<id>" for an approver agent. Lens leaves both
// out of what an agent's own key reads, so this is the people's record only.

const ROLE_DECIDER = /^jwt:user:([^:]+):role:([^:]+)$/
const OWNER_DECIDER = /^jwt:user:[^:]+$/

/** " by <who>" for a decided_by, or "" when Lens names no one this screen can say. */
export function decidedBy(
  by: string | undefined,
  { nameOf, emailOf, actingInRole }: { nameOf: (agentID: string) => string; emailOf: (userID: string) => string | undefined; actingInRole: boolean },
): string {
  if (!by) return ''
  if (by.startsWith('agent:')) return ` by ${nameOf(by.slice('agent:'.length))}`
  const member = ROLE_DECIDER.exec(by)
  if (member) {
    const email = emailOf(member[1])
    const role = roleName(member[2])
    return email ? ` by ${email}` : ` by ${/^[AEIOU]/.test(role) ? 'an' : 'a'} ${role}`
  }
  if (OWNER_DECIDER.test(by)) return actingInRole ? ' by the owner' : ' by you'
  return ''
}

/**
 * The record line for each decided approval: " by <who>" and the note. The roles are read only when a member decided
 * one by their role, and whether this person is in someone else's account only when anyone is named, so a list Lens
 * kept no record on reads nothing more.
 */
export function useDecisionRecord(approvals: readonly AgentApproval[], nameOf: (agentID: string) => string) {
  const named = approvals.some((a) => !!a.decided_by)
  const byRole = approvals.some((a) => ROLE_DECIDER.test(a.decided_by ?? ''))
  const mine = useQuery({ queryKey: MY_ROLES_KEY, queryFn: rolesApi.mine, enabled: named, retry: false })
  const given = useQuery({ queryKey: GIVEN_ROLES_KEY, queryFn: rolesApi.given, enabled: byRole, retry: false })
  const actingInRole = (mine.data?.accounts ?? []).some((x) => x.current)
  const emailOf = (userID: string) => (given.data ?? []).find((g) => g.user_id === userID)?.email
  return {
    /** " by <who>", or "" — nothing when the agent that approved it is already named by approved_by_agent_id. */
    by: (a: AgentApproval) => (a.approved_by_agent_id ? '' : decidedBy(a.decided_by, { nameOf, emailOf, actingInRole })),
    note: (a: AgentApproval) =>
      a.decision_note ? (
        <span className="block" data-testid="decision-note">
          Note: “{a.decision_note}”
        </span>
      ) : null,
  }
}
