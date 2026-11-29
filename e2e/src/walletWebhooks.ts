// B17.588 — AN AGENT'S TRANSFER REACHES THE OWNER'S WALLET WEBHOOK, SIGNED, ITS AMOUNT THE POSTING. B28.344 (talyvor-lens
// economy/wallet_webhooks.go) sends a workspace's wallet events to the https endpoints its owner added, signed the Standard
// Webhooks way; B28.74 relays them in the app (/api/money/event-webhooks). One scenario, once a run:
//   wallet-webhook-signed — the owner makes two agents and funds the first in the app, then adds a receiver this run serves
//     for transfer.created only (an http address is refused first), the whsec_ secret kept from the answer, and has the
//     first agent send the second credits. The receiver gets exactly one POST naming that transfer, whose webhook-signature
//     verifies under the secret; its amount is the transfer's, and its postings are the two lines the transfer wrote on the
//     two agents' statements (the ledger), to the µLXC. The app's event log reads it delivered, under the same webhook-id.
// Lens refuses anything but https on the public internet, so the receiver is reached the way track-webhook-signed's is
// (--hook-tunnel); Lens queues and sends on its minute sweep, and reading the log queues at once.

import type { ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fail, lxcText } from './bank.ts'
import type { AgentLine, AgentTransfer } from './lens.ts'
import { appAgent, bff, memoOf, said } from './routes.ts'
import { CannotTest, type Scenario } from './scenarios.ts'
import { receiver, tunnel, verifies } from './trackWebhooks.ts'

/** Lens sends on its minute sweep (cmd/lens sweepWalletWebhooks); a delivery is given this long to arrive. */
const DELIVERY_MS = 180_000
/** After the first delivery for the transfer, this long more for a second one that must not come. */
const QUIET_MS = 20_000
/** How long Lens is given to see a new quick tunnel's name as a public address. */
const RESOLVE_MS = 180_000
/** Standard Webhooks' replay window: a timestamp further than this from the receiver's clock is refused. */
const TOLERANCE_S = 300

interface Hook { id: string; url: string; events: string[]; secret: string }
interface Posting { account: string; amount_ulxc: number }
/** economy.WalletWebhookEvent, as the app's event log reads it. */
interface LoggedEvent { id: string; webhook_id: string; type: string; ref: string; status: string; attempts: number }
/** One POST the receiver got: its headers and body. */
export interface WalletDelivery { at: number; headers: Record<string, string | string[] | undefined>; body: string }

/** What the scenario sent, and what the receiver, the two statements and the event log read after. */
export interface WalletWebhookRun {
  secret: string
  transfer: Pick<AgentTransfer, 'id' | 'from_agent_id' | 'to_agent_id' | 'amount_ulxc'>
  deliveries: WalletDelivery[]
  /** The sender's and the receiver's statement lines. */
  lines: readonly [AgentLine[], AgentLine[]]
  log: LoggedEvent[]
}

/** The oracle: one signed transfer.created naming the transfer, its amount and postings the two statement lines it wrote. */
export function walletWebhookVerdict(r: WalletWebhookRun): { pass: boolean; detail: string } {
  const parsed = r.deliveries.map((d) => {
    try { return JSON.parse(d.body) as { type?: string; data?: Record<string, unknown> } } catch { return {} }
  })
  const unsigned = r.deliveries.filter((d) => !verifies(r.secret, String(d.headers['webhook-id'] ?? ''), String(d.headers['webhook-timestamp'] ?? ''), d.body,
    String(d.headers['webhook-signature'] ?? '')))
  if (unsigned.length > 0) return { pass: false, detail: `${unsigned.length} of ${r.deliveries.length} POST(s) carry a webhook-signature that does not verify under the secret Lens gave` }
  const ours = r.deliveries.filter((_, i) => parsed[i].type === 'transfer.created' && parsed[i].data?.transfer_id === r.transfer.id)
  if (ours.length !== 1) return { pass: false, detail: `the receiver got ${ours.length} transfer.created POST(s) naming transfer ${r.transfer.id}, not exactly one (${r.deliveries.length} POST(s) in all)` }
  const [d] = ours
  const data = (JSON.parse(d.body) as { data: Record<string, unknown> }).data
  const id = String(d.headers['webhook-id'] ?? '')
  const ts = String(d.headers['webhook-timestamp'] ?? '')
  const wrong: string[] = []
  if (id === '' || !/^\d+$/.test(ts)) wrong.push(`webhook-id "${id}", webhook-timestamp "${ts}"`)
  else if (Math.abs(Number(ts) - d.at / 1000) > TOLERANCE_S) wrong.push(`webhook-timestamp ${ts} is more than ${TOLERANCE_S} s from when it arrived`)
  const x = r.transfer.amount_ulxc
  if (data.amount_ulxc !== x || data.currency !== 'LXC') wrong.push(`the event moves ${String(data.amount_ulxc)} ${String(data.currency)}, not the transfer's ${x} µLXC`)
  if (data.from_agent_id !== r.transfer.from_agent_id || data.to_agent_id !== r.transfer.to_agent_id || data.direction !== 'internal') {
    wrong.push(`the event is ${String(data.direction)} from ${String(data.from_agent_id)} to ${String(data.to_agent_id)}, not internal from ${r.transfer.from_agent_id} to ${r.transfer.to_agent_id}`)
  }
  // The ledger: the transfer's entry is one line on each agent's statement, -x and +x, and the event's postings are those.
  const entry = String(data.entry_id ?? '')
  const [out, into] = r.lines.map((ls) => ls.filter((l) => l.entry_id === entry))
  if (out.length !== 1 || out[0].amount_ulxc !== -x || into.length !== 1 || into[0].amount_ulxc !== x) {
    wrong.push(`entry ${entry} is ${out.map((l) => l.amount_ulxc).join(', ') || 'no line'} on the sender's statement and ${into.map((l) => l.amount_ulxc).join(', ') || 'no line'} on the receiver's, not one line of ${-x} and one of ${x} µLXC`)
  }
  const want: Posting[] = [{ account: `agent:${r.transfer.from_agent_id}`, amount_ulxc: -x }, { account: `agent:${r.transfer.to_agent_id}`, amount_ulxc: x }]
  const key = (ps: readonly Posting[]) => ps.map((p) => `${p.account} ${p.amount_ulxc}`).sort().join(', ')
  const got = Array.isArray(data.postings) ? (data.postings as Posting[]) : []
  if (key(got) !== key(want)) wrong.push(`the event's postings are [${key(got)}], not the statements' [${key(want)}]`)
  const logged = r.log.find((e) => e.id === id)
  if (logged === undefined || logged.type !== 'transfer.created' || logged.ref !== r.transfer.id || logged.status !== 'delivered') {
    wrong.push(`the app's event log reads ${logged === undefined ? `no event ${id}` : `${logged.type} ${logged.ref} ${logged.status}`}, not transfer.created ${r.transfer.id} delivered`)
  }
  return wrong.length === 0
    ? { pass: true, detail: `one signed transfer.created for ${lxcText(x)} LXC, its postings the two statement lines of entry ${entry}, delivered in the app's event log` }
    : { pass: false, detail: wrong.join('; ') }
}

/** How long the scenario waits; the unit test against the stub's 2-second tick waits less. */
export interface WalletWebhookWaits { deliveryMs: number; quietMs: number; pollMs: number }

export function walletWebhookSigned(seed: number, waits: WalletWebhookWaits = { deliveryMs: DELIVERY_MS, quietMs: QUIET_MS, pollMs: 5_000 }): Scenario {
  const amount = 250_000
  return {
    id: 'wallet-webhook-signed',
    owner: 'talyvor-lens',
    items: ['B28.344', 'B28.74'],
    feature: 'Wallet webhooks',
    title: "wallet webhooks: the owner adds a URL for transfer.created and one agent sends another credits; the URL gets exactly one POST " +
      "for that transfer, signed the Standard Webhooks way, whose amount and postings are the two lines it wrote on the agents' statements",
    run: async (ctx) => {
      const { env } = ctx
      const probe = `e2e-${randomBytes(8).toString('hex')}`
      const rx = await receiver(probe)
      let proc: ChildProcess | undefined
      let hook: Hook | undefined
      try {
        let to = `http://127.0.0.1:${rx.port}/hook`
        if (ctx.env.hookTunnel !== 'none') {
          const t = await tunnel(rx.port, probe)
          proc = t.proc
          to = `${t.url}/hook`
        }
        ctx.evidence.push({ note: `the receiver: ${to}` })

        // The agents are made and funded before the webhook, so the one transfer it may see is the send below.
        const a = await appAgent(ctx, `Webhook payer ${seed}`, 1e6)
        if (typeof a === 'string') return fail(a)
        const b = await appAgent(ctx, `Webhook payee ${seed}`, 0)
        if (typeof b === 'string') return fail(b)

        const plain = await bff(ctx, 'POST', '/api/money/event-webhooks', { url: `http://hooks.example.com/${probe}`, events: ['transfer.created'] })
        ctx.evidence.push({ note: `an http address: ${said(plain)}` })
        if (plain.ok) return fail(`Lens added a webhook at an http address, which it refuses: ${said(plain)}`)

        // A quick tunnel's name can take a moment to resolve from Lens: a 400 is asked again until it does.
        const until = Date.now() + RESOLVE_MS
        let reg = await bff<Hook>(ctx, 'POST', '/api/money/event-webhooks', { url: to, events: ['transfer.created'] })
        while (!reg.ok && reg.status === 400 && Date.now() < until) {
          await new Promise((ok) => setTimeout(ok, 5_000))
          reg = await bff<Hook>(ctx, 'POST', '/api/money/event-webhooks', { url: to, events: ['transfer.created'] })
        }
        ctx.evidence.push({ note: `added: ${reg.ok ? `${reg.status} id ${reg.value.id}, events ${reg.value.events.join(',')}, a ${reg.value.secret?.slice(0, 6)}… secret` : said(reg)}` })
        // Lens keeps the secrets sealed under LENS_PROVIDER_SECRET_KEK, and adds none without it (B28.472).
        if (!reg.ok && reg.status === 503) throw new CannotTest(`Lens adds no wallet webhook (503): LENS_PROVIDER_SECRET_KEK is not set on this Lens`)
        if (!reg.ok) return fail(`Lens did not add the webhook: ${said(reg)}`)
        hook = reg.value
        if (!/^whsec_[A-Za-z0-9+/=]+$/.test(hook.secret ?? '')) return fail(`Lens's add answer carried no whsec_ secret: ${JSON.stringify(hook).slice(0, 200)}`)
        const listed = await bff<{ webhooks: Record<string, unknown>[] | null }>(ctx, 'GET', '/api/money/event-webhooks')
        if (!listed.ok || !(listed.value.webhooks ?? []).some((w) => w.id === hook?.id)) return fail(`the webhooks list does not name ${hook.id}: ${said(listed)}`)
        if (JSON.stringify(listed.value).includes('whsec_')) return fail('the webhooks list carries a secret, which Lens gives only on add and rotate')

        const send = await bff<AgentTransfer>(ctx, 'POST', `/api/agents/${a.agent}/send`, { to: b.agent, amount_ulxc: amount, memo: memoOf('webhook', seed) })
        ctx.evidence.push({ note: `sent in the app: ${said(send)}` })
        if (!send.ok) return fail(`sending ${lxcText(amount)} LXC from ${a.who} to ${b.who} was refused: ${send.status} ${send.error}`)
        const sent = Date.now()

        const mine = () => rx.got.filter((d) => { try { return (JSON.parse(d.body) as { data?: { transfer_id?: string } }).data?.transfer_id === send.value.id } catch { return false } })
        // Reading the log queues at once (the handler does not wait for the sweep); the sweep sends.
        let log: LoggedEvent[] = []
        while (mine().length === 0 && Date.now() - sent < waits.deliveryMs) {
          const l = await bff<{ events: LoggedEvent[] | null }>(ctx, 'GET', '/api/money/event-webhooks/events')
          if (l.ok) log = l.value.events ?? []
          await new Promise((ok) => setTimeout(ok, waits.pollMs))
        }
        if (mine().length > 0) await new Promise((ok) => setTimeout(ok, waits.quietMs))
        const l = await bff<{ events: LoggedEvent[] | null }>(ctx, 'GET', '/api/money/event-webhooks/events')
        if (l.ok) log = l.value.events ?? []
        ctx.evidence.push({ note: `${rx.got.length} POST(s) in ${Math.round((Date.now() - sent) / 1000)} s: ` +
          rx.got.map((d) => `${d.headers['webhook-id']} at ${d.headers['webhook-timestamp']} sig ${String(d.headers['webhook-signature']).slice(0, 12)}… ${d.body.slice(0, 300)}`).join(' | ') })
        ctx.evidence.push({ note: `the app's event log: ${log.filter((e) => e.webhook_id === hook?.id).map((e) => `${e.id} ${e.type} ${e.ref} ${e.status} ×${e.attempts}`).join('; ') || 'nothing'}` })

        const lines = [await env.lens.agentLines(a.user, a.agent), await env.lens.agentLines(a.user, b.agent)] as const
        return walletWebhookVerdict({ secret: hook.secret, transfer: send.value, deliveries: rx.got, lines, log })
      } finally {
        if (hook !== undefined) await bff(ctx, 'DELETE', `/api/money/event-webhooks/${encodeURIComponent(hook.id)}`).catch(() => undefined)
        proc?.kill()
        await rx.close()
      }
    },
  }
}
