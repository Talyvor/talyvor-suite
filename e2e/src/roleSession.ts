// B17.585 — a role person signs in to a test user's account with the role the owner gave their email. A run given the
// provisioning secret signs them in as the BFF does once they have proved their email (POST /v1/provision/roles); every other
// run, production's included, on the synthetic key (POST /v1/synthetic/workspaces/{ws}/role-session, talyvor-lens B17.584),
// which mints the same role session for a test workspace only. So the role scenarios run every night, never a SKIP for the
// provisioning secret the testers are rightly not given.

import type { LensClient, SyntheticUser } from './lens.ts'
import { CannotTest } from './scenarios.ts'

/** cmd/lens/provision_handler.go provisionSecretHeader. */
const PROVISION_HEADER = 'X-Gateway-Auth'

export interface RoleSession {
  /** Lens's answer, its body as sent. */
  status: number
  text: string
  /** The session, '' unless Lens answered 200 with one. */
  token: string
  /** Which door signed them in, for the evidence. */
  via: 'the provisioning secret' | 'the synthetic key'
}

/**
 * `email`, given `role` by the owner of `user`'s account, signs in to it. `identity` names the person on the provisioning
 * secret; the synthetic door names one person per email itself. A 401 on the provisioning secret is a SKIP: the run was given
 * a secret Lens does not boot with.
 */
export async function signInWithRole(lens: LensClient, provisionSecret: string, user: SyntheticUser,
  p: { email: string; role: string; identity: string }): Promise<RoleSession> {
  const provisioned = provisionSecret !== ''
  const r = provisioned
    ? await lens.as('', 'POST', '/v1/provision/roles',
      { identity: p.identity, email: p.email, mode: 'session', account_id: user.workspaceID, ttl_hours: 1 },
      { [PROVISION_HEADER]: provisionSecret })
    : await lens.syntheticRoleSession(user, p.email, p.role)
  if (provisioned && r.status === 401) throw new CannotTest("Lens refused this run's LENS_PROVISION_SECRET: it is not the value Lens boots with")
  let token = ''
  try {
    token = r.status === 200 ? (JSON.parse(r.text) as { token?: string }).token ?? '' : ''
  } catch {
    token = ''
  }
  return { status: r.status, text: r.text, token, via: provisioned ? 'the provisioning secret' : 'the synthetic key' }
}

/** What the evidence says Lens answered: never the token. */
export function sessionAnswer(s: RoleSession): string {
  return `${s.status} on ${s.via} ${s.status === 200 ? '(token withheld)' : s.text.slice(0, 200)}`
}
