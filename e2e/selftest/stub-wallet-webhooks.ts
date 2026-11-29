// B17.588 — Lens B28.344's signed wallet webhooks (economy/wallet_webhooks.go) in the stub Lens, as wallet-webhook-signed
// reads and writes them through the app (the BFF relays /api/money/event-webhooks to these, apps/bff/money_webhooks.go):
//
//   GET    /v1/money/event-webhooks             the endpoints, oldest first, without their secrets, and every event type
//   POST   /v1/money/event-webhooks             {url, events}: an https endpoint (or, for the self-test's receiver, http on
//                                               loopback) taking those events (none: every one); its whsec_ secret this once
//   POST   /v1/money/event-webhooks/{id}/rotate a new secret, shown this once; the old one signs beside it for a day
//   DELETE /v1/money/event-webhooks/{id}        remove one, and its events
//   GET    /v1/money/event-webhooks/events      each event queued, delivered or failed to each endpoint, newest first
//
// stub-bank.ts tells the desk of each transfer it posts; tick() POSTs the queued ones, signed the Standard Webhooks way
// (webhook-id the event's id, webhook-timestamp, webhook-signature "v1,<base64 HMAC-SHA256 of id.timestamp.body>"), a
// 2xx delivered and never sent again, anything else tried again on a later tick. Its defects, each one wallet-webhook-signed
// must FAIL on:
//   wallet-webhook-unsent   — an endpoint is added and no event is ever queued or sent to it
//   wallet-webhook-unsigned — the POST is signed with the secret's text, not its base64 key
//   wallet-webhook-amount   — a transfer's event carries twice its amount, not the amount its postings moved

import type { IncomingMessage, ServerResponse } from 'node:http'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'

/** economy.WalletEventTypes. */
const EVENT_TYPES = ['transfer.created', 'approval.requested', 'approval.decided', 'alert.limit', 'alert.unusual_spend', 'balance.low']
const ROTATION_GRACE_MS = 24 * 3600_000

interface Hook { id: string; workspace_id: string; url: string; events: string[]; secret: string; previous?: string; previous_until?: string; created_by: string; created_at: string }
interface WalletEvent {
  id: string; workspace_id: string; webhook_id: string; type: string; ref: string; occurred_at: string; data: Record<string, unknown>
  status: 'queued' | 'delivered' | 'failed'; attempts: number; last_error: string; delivered_at?: string; created_at: string; sending?: boolean
}
/** What the bank posted for a transfer: its row, and the postings on each workspace's book. */
export interface PostedTransfer {
  id: string; entry_id: string; from_workspace_id: string; from_agent_id: string; to_workspace_id: string; to_agent_id: string
  amount_ulxc: number; memo: string; class: string; refund_of?: string; created_at: string
  postings: { workspace_id: string; account: string; amount_ulxc: number }[]
}

/** Lens's AddWalletWebhook refuses anything but https on the public internet; the self-test's receiver is http on loopback. */
function allowed(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol === 'https:') return u.hostname !== '' && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(u.hostname)
    return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')
  } catch { return false }
}

export class WalletWebhookDesk {
  private readonly hooks: Hook[] = []
  private readonly events: WalletEvent[] = []
  private readonly json: (res: ServerResponse, status: number, body: unknown) => void
  private readonly body: <T>(req: IncomingMessage) => Promise<T>
  private readonly broken: (name: string) => boolean

  constructor(json: WalletWebhookDesk['json'], body: WalletWebhookDesk['body'], broken: WalletWebhookDesk['broken']) {
    this.json = json
    this.body = body
    this.broken = broken
  }

  private out(h: Hook, withSecret = false): object {
    return { id: h.id, url: h.url, events: h.events, created_by: h.created_by, created_at: h.created_at, ...(withSecret ? { secret: h.secret } : {}) }
  }

  async route(req: IncomingMessage, res: ServerResponse, ws: string, path: string): Promise<boolean> {
    if (!path.startsWith('/v1/money/event-webhooks')) return false
    const mine = this.hooks.filter((h) => h.workspace_id === ws)
    if (path === '/v1/money/event-webhooks' && req.method === 'GET') {
      return this.json(res, 200, { webhooks: mine.map((h) => this.out(h)), event_types: EVENT_TYPES }), true
    }
    if (path === '/v1/money/event-webhooks' && req.method === 'POST') {
      const b = await this.body<{ url?: string; events?: string[] }>(req)
      if (!allowed(b.url ?? '')) return this.json(res, 400, { error: 'economy: webhook: the url must be https, on the public internet' }), true
      const events = [...new Set(b.events ?? [])]
      const unknown = events.find((e) => !EVENT_TYPES.includes(e))
      if (unknown !== undefined) return this.json(res, 400, { error: `economy: webhook: no event ${JSON.stringify(unknown)}` }), true
      const h: Hook = { id: `whk_${randomUUID()}`, workspace_id: ws, url: b.url ?? '', events, secret: `whsec_${randomBytes(32).toString('base64')}`,
        created_by: `user:${ws}`, created_at: new Date().toISOString() }
      this.hooks.push(h)
      return this.json(res, 201, this.out(h, true)), true
    }
    if (path === '/v1/money/event-webhooks/events' && req.method === 'GET') {
      const list = this.events.filter((e) => e.workspace_id === ws).slice(0, 200).map(({ workspace_id: _w, sending: _s, ...e }) => e)
      return this.json(res, 200, { events: list }), true
    }
    const rotate = /^\/v1\/money\/event-webhooks\/([^/]+)\/rotate$/.exec(path)
    if (rotate !== null && req.method === 'POST') {
      const h = mine.find((x) => x.id === rotate[1])
      if (h === undefined) return this.json(res, 404, { error: 'economy: no such webhook' }), true
      h.previous = h.secret
      h.previous_until = new Date(Date.now() + ROTATION_GRACE_MS).toISOString()
      h.secret = `whsec_${randomBytes(32).toString('base64')}`
      return this.json(res, 200, this.out(h, true)), true
    }
    const one = /^\/v1\/money\/event-webhooks\/([^/]+)$/.exec(path)
    if (one !== null && req.method === 'DELETE') {
      const at = this.hooks.findIndex((x) => x.workspace_id === ws && x.id === one[1])
      if (at < 0) return this.json(res, 404, { error: 'economy: no such webhook' }), true
      this.hooks.splice(at, 1)
      for (let i = this.events.length - 1; i >= 0; i--) if (this.events[i].webhook_id === one[1]) this.events.splice(i, 1)
      return this.json(res, 200, { deleted: one[1] }), true
    }
    return false
  }

  /** One transfer.created event to each endpoint of either side's workspace that takes it, its data as Lens builds it. */
  transfer(t: PostedTransfer): void {
    if (this.broken('wallet-webhook-unsent')) return
    for (const ws of new Set([t.from_workspace_id, t.to_workspace_id])) {
      const direction = t.from_workspace_id === t.to_workspace_id ? 'internal' : t.from_workspace_id === ws ? 'out' : 'in'
      const data = {
        transfer_id: t.id, entry_id: t.entry_id, from_agent_id: t.from_agent_id, to_agent_id: t.to_agent_id, direction,
        amount_ulxc: this.broken('wallet-webhook-amount') ? 2 * t.amount_ulxc : t.amount_ulxc, currency: 'LXC', memo: t.memo, class: t.class,
        refund_of: t.refund_of ?? null,
        postings: t.postings.filter((p) => p.workspace_id === ws).map(({ account, amount_ulxc }) => ({ account, amount_ulxc })),
        created_at: t.created_at,
      }
      this.queue(ws, 'transfer.created', t.id, t.created_at, data)
    }
  }

  private queue(ws: string, type: string, ref: string, at: string, data: Record<string, unknown>): void {
    for (const h of this.hooks.filter((x) => x.workspace_id === ws && (x.events.length === 0 || x.events.includes(type)) && x.created_at <= at)) {
      if (this.events.some((e) => e.webhook_id === h.id && e.type === type && e.ref === ref)) continue
      this.events.unshift({ id: `msg_${randomUUID()}`, workspace_id: ws, webhook_id: h.id, type, ref, occurred_at: at, data, status: 'queued',
        attempts: 0, last_error: '', created_at: new Date().toISOString() })
    }
  }

  /** Lens's minute sweep: every queued event POSTed once, signed with the endpoint's secret (and, a day after a rotation, its last). */
  tick(): void {
    for (const e of this.events.filter((x) => x.status === 'queued' && x.sending !== true)) {
      const h = this.hooks.find((x) => x.id === e.webhook_id)
      if (h === undefined) continue
      e.sending = true
      const body = JSON.stringify({ type: e.type, timestamp: e.occurred_at, data: e.data })
      const ts = String(Math.floor(Date.now() / 1000))
      const secrets = [h.secret, ...(h.previous !== undefined && h.previous_until !== undefined && Date.parse(h.previous_until) > Date.now() ? [h.previous] : [])]
      const sig = secrets.map((s) => {
        const key = this.broken('wallet-webhook-unsigned') ? Buffer.from(s) : Buffer.from(s.replace(/^whsec_/, ''), 'base64')
        return `v1,${createHmac('sha256', key).update(`${e.id}.${ts}.${body}`).digest('base64')}`
      }).join(' ')
      void fetch(h.url, { method: 'POST', headers: { 'content-type': 'application/json', 'webhook-id': e.id, 'webhook-timestamp': ts, 'webhook-signature': sig }, body })
        .then((r) => { if (r.status < 200 || r.status > 299) throw new Error(`answered ${r.status}`) })
        .then(() => { e.status = 'delivered'; e.last_error = ''; e.delivered_at = new Date().toISOString() }, (err: unknown) => { e.last_error = String(err) })
        .finally(() => { e.attempts++; e.sending = false })
    }
  }
}
