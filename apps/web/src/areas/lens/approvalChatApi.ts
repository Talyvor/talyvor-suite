// B68.66 — "Talyvor in other chats" on Settings (Lens B56.16 and B68.65).
//
//   GET    /api/approval-chat  → Capability<ApprovalChat>   (apps/bff/approval_chat.go)
//   PUT    /api/approval-chat  {"kind", "url", "approvals", "receipts"} → ChatHook
//   DELETE /api/approval-chat  → 204
//
// One webhook per workspace: saving another replaces it. Its address goes in and never comes back out: Lens answers
// with the kind and the host. `enabled:false` is a deployment that holds no webhooks — not a fault.

import { ApiError, getCapability, type Capability } from '../../lib/api'

export type ChatKind = 'slack' | 'teams' | 'discord'

/** What is ever shown of a saved webhook (talyvor-lens internal/approvalchat.Hook). */
export interface ChatHook {
  kind: ChatKind
  host: string
  approvals: boolean
  receipts: boolean
  updated_at: string
}

export interface ApprovalChat {
  /** The workspace's plan has Slack, Teams and Discord approvals. */
  on: boolean
  hook: ChatHook | null
}

export const APPROVAL_CHAT_KEY = ['approval-chat']
const PATH = '/api/approval-chat'

/** A save or removal Lens refused, with the sentence it gave (402: not on the plan; 400: not a webhook; 403: not the owner). */
export class ApprovalChatError extends ApiError {
  constructor(
    status: number,
    path: string,
    readonly sentence: string,
  ) {
    super(status, path)
  }
}

async function send(init: RequestInit): Promise<Response> {
  const res = await fetch(PATH, {
    ...init,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
  })
  if (res.ok) return res
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  throw new ApprovalChatError(res.status, PATH, res.status < 500 ? (body.error ?? '') : '')
}

export const approvalChatApi = {
  read: (): Promise<Capability<ApprovalChat>> => getCapability<ApprovalChat>(PATH, { on: 'boolean' }),
  save: async (kind: ChatKind, url: string, approvals: boolean, receipts: boolean): Promise<ChatHook> =>
    (await (await send({ method: 'PUT', body: JSON.stringify({ kind, url, approvals, receipts }) })).json()) as ChatHook,
  remove: async (): Promise<void> => {
    await send({ method: 'DELETE' })
  },
}
