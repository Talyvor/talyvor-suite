import { useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getJSON } from '../../lib/api'
import type { AccountType, MoneyKind, WorkspaceAccount } from './agentBankApi'
import { AgentBankError, WORKSPACE_NAME_KEY, agentBankApi } from './agentBankApi'

// accountsApi.ts — B61.9: the signed-in person's accounts (the BFF's accounts.go, B61.8, over Lens's B61.7), switching
// between them, and opening another. Lens says which accounts are the person's; a switch or an open moves the session.

/** One account of the person's, as GET /api/accounts lists it: the first one opened first, the session's marked. */
export interface PersonAccount {
  id: string
  name: string
  type: AccountType | ''
  kind: MoneyKind | ''
  opened_at: string
  current: boolean
  /** B28.70 — the role the person holds in an account that is someone else's; absent on their own. */
  role?: string
}

export const ACCOUNTS_KEY = ['person-accounts'] as const

/** GET /api/accounts. */
export async function readAccounts(): Promise<PersonAccount[]> {
  return (await getJSON<{ accounts: PersonAccount[] | null }>('/api/accounts', { accounts: 'list' })).accounts ?? []
}

/**
 * B61.151 — the account the session is in, as "Your accounts" marks it, and the name the sidebar's tile gives it. The
 * tile names this account and no other: the workspace's own read names it only while it is the same account (it is the
 * fresher after a rename), so a name read for an account the session has left is never shown. `known` is false while
 * neither read has answered. The list is read again when the tab comes back, since another tab may have moved the session.
 */
export function useCurrentAccount(): { id: string | null; name: string | null; known: boolean } {
  const list = useQuery({ queryKey: ACCOUNTS_KEY, queryFn: readAccounts, retry: false, refetchOnWindowFocus: true })
  const workspace = useQuery({ queryKey: WORKSPACE_NAME_KEY, queryFn: agentBankApi.workspaceName, staleTime: 60_000, retry: false })
  const current = list.data?.find((a) => a.current)
  const named = (w: { id: string; name: string }) => (!w.name || w.name === w.id ? 'Your workspace' : w.name)
  if (list.isPending) return { id: null, name: null, known: false }
  if (!current) {
    // A list that could not be read leaves the workspace's own read to name it, as before B61.151.
    if (workspace.isPending) return { id: null, name: null, known: false }
    return { id: workspace.data?.id ?? null, name: named(workspace.data ?? { id: '', name: '' }), known: true }
  }
  const name = workspace.data?.id === current.id ? named(workspace.data) : named(current)
  return { id: current.id, name, known: true }
}

/**
 * B61.151 — when the list says the session is in another account than the one the screen's reads were made for (a switch
 * or a sign-in in another tab, a read cached from before), every other read is thrown away and asked again, so the
 * tile, Pay's From and its balance and the list name one account together. Once until the two reads agree, so two that
 * kept disagreeing could not ask again for ever.
 */
export function useCurrentAccountWatch() {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ACCOUNTS_KEY, queryFn: readAccounts, retry: false, refetchOnWindowFocus: true })
  const workspace = useQuery({ queryKey: WORKSPACE_NAME_KEY, queryFn: agentBankApi.workspaceName, staleTime: 60_000, retry: false })
  const current = list.data?.find((a) => a.current)?.id
  const left = workspace.data !== undefined && current !== undefined && workspace.data.id !== current
  const agree = workspace.data !== undefined && workspace.data.id === current
  const reset = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (agree) reset.current = undefined
    else if (left && reset.current !== current) {
      reset.current = current
      void qc.resetQueries({ predicate: (q) => q.queryKey[0] !== ACCOUNTS_KEY[0] })
    }
  }, [qc, current, left, agree])
}

/** The row's type and kind, when Lens has said both (a test session's one account says neither). */
export function accountOf(a: PersonAccount): WorkspaceAccount | null {
  return a.type && a.kind ? { account_type: a.type, money_kind: a.kind } : null
}

/** Sign-up's answers for another account (the BFF's parseSignupAccount). */
export interface OpenAccountBody {
  type: AccountType
  kind: MoneyKind
  name: string
  country: string
  registration_number?: string
}

async function post(path: string, body: object): Promise<{ account_id: string }> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    let body: Record<string, unknown> = {}
    try {
      const parsed: unknown = await res.json()
      if (parsed !== null && typeof parsed === 'object') body = parsed as Record<string, unknown>
    } catch {
      // a body that is not JSON carries no sentence
    }
    // B61.110 — the whole body too, so a refused country is read from Lens's code.
    throw new AgentBankError(res.status, path, typeof body.error === 'string' ? body.error : '', '', body)
  }
  return (await res.json()) as { account_id: string }
}

/** POST /api/accounts/switch: the session moves to that account. */
export const switchAccount = (accountID: string) => post('/api/accounts/switch', { account_id: accountID })

/** POST /api/accounts: opens another account with sign-up's answers, and moves the session to it. */
export const openAccount = (body: OpenAccountBody) => post('/api/accounts', body)
