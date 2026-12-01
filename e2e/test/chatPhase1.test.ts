import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  type ChatScreens, type LensChatRow, type LensThreadItem, type LensThreadMessage, type ShownItem,
  agentThreadApprove, chatsHome, ownerAgentMessage, roomMessageOff, roomRow,
} from '../src/chatPhase1.ts'
import { LensClient, type SyntheticUser } from '../src/lens.ts'
import type { Evidence, Scenario, ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B68.20 — the five Talyvor Chat Phase 1 scenarios against a Lens of this file's own, which answers the routes they use as
// talyvor-lens B68.2 to B68.5 and B68.12 do: the chat list waiting first, an agent's thread as one timeline, its key's
// read_owner_messages and message_owner, a passkey's approval refused unsigned, and Room messages off. The screens are drawn
// from what it holds, as the web app draws them; the nightly presses the web app's (onTheWeb). Each passes there and FAILs on
// the one defect `broken` plants.

type Broken = '' | 'waiting-not-first' | 'unsigned-approves' | 'owner-message-unread' | 'room-box' | 'room-messages-on'

interface Agent { id: string; name: string; balance: number; above: number; key: string; at: number }
interface Approval { id: string; agent: string; amount: number; status: 'pending' | 'approved' | 'used'; at: number; decided?: number }
interface Line { entry_id: string; kind: string; amount_ulxc: number; counterparty: string; balance_after_ulxc: number; at: string }

class FakeLens {
  seq = 0
  passkey = false
  agents = new Map<string, Agent>()
  approvals: Approval[] = []
  lines = new Map<string, Line[]>()
  messages = new Map<string, LensThreadMessage[]>()
  receipts = new Map<string, { id: string; at: number; approval: string }[]>()
  rooms = new Map<string, { title: string; tasks: string[] }>()
  readonly ws: string
  readonly token: string
  readonly broken: Broken
  constructor(ws: string, token: string, broken: Broken) {
    this.ws = ws
    this.token = token
    this.broken = broken
  }

  tick(): number { return ++this.seq }
  iso(at: number): string { return new Date(Date.UTC(2026, 11, 1, 9) + at * 1000).toISOString() }

  chatRows(): LensChatRow[] {
    const waiting = (a: string) => this.approvals.filter((x) => x.agent === a && x.status === 'pending').length
    const last = (a: Agent) => Math.max(a.at, ...this.approvals.filter((x) => x.agent === a.id).map((x) => x.decided ?? x.at),
      ...(this.messages.get(a.id) ?? []).map((m) => Number(m.id)), ...(this.receipts.get(a.id) ?? []).map((r) => r.at))
    const agents = [...this.agents.values()].map((a): LensChatRow & { t: number } => ({ kind: 'agent', id: a.id, name: a.name, line: 'new', preview: '', at: this.iso(last(a)),
      waiting: waiting(a.id), unread: 0, t: last(a) }))
    agents.sort((x, y) => (this.broken === 'waiting-not-first' ? 0 : Number(y.waiting > 0) - Number(x.waiting > 0)) || y.t - x.t)
    const rooms = [...this.rooms].map(([id, r]): LensChatRow => ({ kind: 'room', id, name: r.title, line: 'room', at: this.iso(0), waiting: 0, unread: 0,
      tasks: { total: r.tasks.length, taken: 0 }, held: { minor: 0, currency: 'USD' },
      preview: r.tasks.length > 0 ? `0 of ${r.tasks.length} tasks taken · $0.00 held` : '$0.00 held' }))
    return [...agents.map(({ t: _, ...r }) => r), ...rooms]
  }

  thread(agent: string): LensThreadItem[] {
    const items: (LensThreadItem & { t: number })[] = [
      ...(this.messages.get(agent) ?? []).map((m) => ({ kind: 'message' as const, at: m.created_at, message: m, t: Number(m.id) })),
      ...this.approvals.filter((x) => x.agent === agent).map((x) => x.status === 'pending'
        ? { kind: 'request' as const, at: this.iso(x.at), request: { approval_id: x.id }, t: x.at }
        : { kind: 'decision' as const, at: this.iso(x.decided ?? 0), request: { approval_id: x.id, outcome: 'approved' }, t: x.decided ?? 0 }),
      ...(this.receipts.get(agent) ?? []).map((r) => ({ kind: 'receipt' as const, at: this.iso(r.at), receipt: { id: r.id, approved: true, approval_id: r.approval }, t: r.at })),
    ]
    return items.sort((a, b) => a.t - b.t).map(({ t: _, ...i }) => i)
  }

  post(agent: string, author: 'owner' | 'agent', body: string): LensThreadMessage {
    const t = this.tick()
    const m = { id: String(t), author, author_id: author === 'owner' ? 'usr_owner' : agent, body, created_at: this.iso(t) }
    this.messages.set(agent, [...(this.messages.get(agent) ?? []), m])
    return m
  }

  line(agent: string, kind: string, amount: number, counterparty: string): void {
    const a = this.agents.get(agent)!
    a.balance += amount
    this.lines.set(agent, [...(this.lines.get(agent) ?? []), { entry_id: `ent_${this.tick()}`, kind, amount_ulxc: amount, counterparty, balance_after_ulxc: a.balance, at: this.iso(this.seq) }])
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://lens')
    const p = url.pathname
    const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '')
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const body = (chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString()) : {}) as Record<string, unknown>
    const send = (status: number, v: unknown): void => void res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(v))
    const keyed = [...this.agents.values()].find((a) => a.key !== '' && a.key === bearer)

    if (p === '/mcp' && keyed !== undefined) {
      const params = body.params as { name: string; arguments: { body?: string } }
      const result = (v: unknown) => send(200, { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: JSON.stringify(v) }] } })
      if (params.name === 'read_owner_messages') return result({ messages: this.broken === 'owner-message-unread' ? [] : this.messages.get(keyed.id) ?? [], cursor: '', more: false })
      if (params.name === 'message_owner') return result(this.post(keyed.id, 'agent', params.arguments.body ?? ''))
      return send(200, { jsonrpc: '2.0', id: body.id, result: { isError: true, content: [{ type: 'text', text: 'unknown tool' }] } })
    }
    const pay = /^\/v1\/workspaces\/[^/]+\/agents\/([^/]+)\/pay$/.exec(p)
    if (pay !== null && keyed?.id === pay[1]) {
      const amount = body.amount_ulxc as number
      let ok = this.approvals.find((x) => x.agent === keyed.id && x.amount === amount && x.status === 'approved')
      if (amount > keyed.above && ok === undefined) {
        const held = { id: `apr_${this.tick()}`, agent: keyed.id, amount, status: 'pending' as const, at: this.seq }
        this.approvals.push(held)
        return send(202, { status: 'pending_approval', approval_id: held.id, message: 'held for your approval' })
      }
      if (ok !== undefined) ok.status = 'used'
      this.line(keyed.id, 'pay', -amount, body.to_agent_id as string)
      this.line(body.to_agent_id as string, 'pay', amount, keyed.id)
      this.receipts.set(keyed.id, [...(this.receipts.get(keyed.id) ?? []), { id: `prf_${this.tick()}`, at: this.seq, approval: ok?.id ?? '' }])
      ok = undefined
      return send(200, { entry_id: this.lines.get(keyed.id)!.at(-1)!.entry_id })
    }
    if (bearer !== this.token) return send(keyed === undefined ? 401 : 403, { error: 'not yours' })

    const ws = `/v1/workspaces/${this.ws}`
    if (p === `${ws}/agents` && req.method === 'POST') {
      const a = { id: `agt_${this.tick()}`, name: body.name as string, balance: 0, above: 10_000_000, key: '', at: this.seq }
      this.agents.set(a.id, a)
      return send(201, { id: a.id, name: a.name })
    }
    if (p === `${ws}/agents` && req.method === 'GET') return send(200, { unallocated_ulxc: 10_000_000, agents: [] })
    if (p === `${ws}/agents/approvals`) return send(200, { approvals: this.approvals.map((x) => ({ id: x.id, agent_id: x.agent, amount_ulxc: x.amount, status: x.status })) })
    const approve = /^\/v1\/workspaces\/[^/]+\/agents\/approvals\/([^/]+)\/approve$/.exec(p)
    if (approve !== null) {
      const x = this.approvals.find((a) => a.id === approve[1])
      if (x === undefined) return send(404, { error: 'no such approval' })
      if (this.passkey && body.assertion === undefined && this.broken !== 'unsigned-approves') return send(403, { error: 'sign it with your passkey' })
      x.status = 'approved'
      x.decided = this.tick()
      return send(200, { id: x.id, status: x.status })
    }
    const one = /^\/v1\/workspaces\/[^/]+\/agents\/([^/]+)\/(fund|rules|keys|statement|thread|messages)$/.exec(p)
    const agent = one === null ? undefined : this.agents.get(one[1])
    if (one !== null && agent !== undefined) {
      if (one[2] === 'fund') return this.line(agent.id, 'fund', body.amount_ulxc as number, 'company'), send(200, {})
      if (one[2] === 'rules' && req.method === 'GET') return send(200, { approval_above_ulxc: agent.above })
      if (one[2] === 'rules') return (agent.above = body.approval_above_ulxc as number), send(200, { approval_above_ulxc: agent.above })
      if (one[2] === 'keys') return (agent.key = `tlv_agent_${agent.id}`), send(201, { key: agent.key })
      if (one[2] === 'statement') return send(200, { lines: [...(this.lines.get(agent.id) ?? [])].reverse() })
      if (one[2] === 'thread') return send(200, { agent_id: agent.id, items: this.thread(agent.id) })
      if (one[2] === 'messages' && req.method === 'POST') return send(201, this.post(agent.id, 'owner', body.body as string))
    }
    if (p === `${ws}/chats`) return send(200, { chats: this.chatRows() })
    if (p === `${ws}/areas`) return send(200, { areas: ['rooms'] })
    if (p === `${ws}/rooms`) {
      const id = `room_${this.tick()}`
      this.rooms.set(id, { title: body.title as string, tasks: [] })
      return send(201, { id })
    }
    const room = /^\/v1\/rooms\/([^/]+)\/(rate-card|tasks|messages)$/.exec(p)
    const r = room === null ? undefined : this.rooms.get(room[1])
    if (room !== null && r !== undefined) {
      if (room[2] === 'rate-card') return send(200, {})
      if (room[2] === 'tasks' && req.method === 'POST') return r.tasks.push(body.title as string), send(201, { id: `tsk_${this.tick()}` })
      if (room[2] === 'tasks') return send(200, r.tasks.map((t) => ({ title: t })))
      if (room[2] === 'messages' && req.method === 'POST') {
        if (this.broken === 'room-messages-on') return send(201, { id: 'msg_1', body: body.body })
        return send(403, { code: 'ROOM_MESSAGES_LATER', error: 'Messages in Rooms come with encrypted groups.' })
      }
      if (room[2] === 'messages') return send(200, { messages: [] })
    }
    return send(404, { error: `the fake has no ${req.method} ${p}` })
  }
}

/** The web app's screens, drawn from what the fake holds (ChatsPage.tsx, AgentThread.tsx, Room.tsx). */
function screensOf(lens: FakeLens, broken: Broken): ChatScreens {
  const rows = () => lens.chatRows().map((r) => ({ id: r.id, label: r.kind === 'room' ? 'Room' : 'AI agent', preview: r.preview, waiting: r.waiting, unread: r.unread }))
  const drawn = (i: LensThreadItem): ShownItem =>
    i.kind === 'message' ? { kind: 'thread-bubble', text: i.message?.body ?? '' }
      : i.kind === 'receipt' ? { kind: 'thread-receipt', text: 'Receipt Paid Approved by you Open' }
        : i.kind === 'decision' ? { kind: 'thread-decision', text: 'Approved by you Approved' }
          : { kind: 'thread-request', text: 'Needs your yes' }
  return {
    home: async () => ({ path: '/chats', rows: rows() }),
    rows: async (_ctx, filter) => rows().filter((r) => filter === '' || (filter === 'rooms') === (r.label === 'Room')),
    approve: async (_ctx, agentID, approvalID, unsigned) => {
      lens.passkey = true
      const refused = await unsigned()
      if (refused !== undefined) return refused
      const name = lens.agents.get(agentID)?.name
      const res = await fetch(`${base}/v1/workspaces/${lens.ws}/agents/approvals/${approvalID}/approve`, {
        method: 'POST', headers: { Authorization: `Bearer ${lens.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ assertion: { id: 'cred' } }),
      })
      return { card: `Needs your yes ${name} wants to pay`, sent: JSON.stringify({ assertion: { id: 'cred' } }), status: res.status, body: await res.text() }
    },
    thread: async (_ctx, agentID) => lens.thread(agentID).map(drawn),
    write: async (_ctx, agentID, body) => (lens.post(agentID, 'owner', body), 201),
    room: async (_ctx, roomID, task) => ({ path: `/rooms/${roomID}`, task: lens.rooms.get(roomID)?.tasks.includes(task) ?? false, messageList: false, messageBox: broken === 'room-box' }),
  }
}

let server: Server | undefined
let base = ''
afterEach(() => {
  server?.close()
  server = undefined
})

async function play(make: (screens: ChatScreens) => Scenario, broken: Broken = ''): Promise<{ verdict: Verdict; evidence: Evidence[] }> {
  const user: SyntheticUser = { index: 0, workspaceID: 'ws_chat', token: 'tok_owner', expiresAt: '' }
  const fake = new FakeLens(user.workspaceID, user.token, broken)
  server = createServer((req, res) => void fake.handle(req, res))
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const evidence: Evidence[] = []
  const ctx = { env: { lens: new LensClient(base, 'chat-key') }, app: { user }, evidence } as unknown as ScenarioCtx
  return { verdict: await make(screensOf(fake, broken)).run(ctx), evidence }
}

describe('Talyvor Chat Phase 1 scenarios (B68.20)', () => {
  it('chats-home passes when the waiting agent is first, and FAILs when the newest chat is', async () => {
    expect((await play(chatsHome)).verdict).toMatchObject({ pass: true })
    const { verdict } = await play(chatsHome, 'waiting-not-first')
    expect(verdict.pass).toBe(false)
    expect(JSON.stringify(verdict)).toContain('waiting 1')
  })

  it('agent-thread-approve passes on a signed approval paid once, and FAILs when Lens takes the approval unsigned', async () => {
    const ok = await play(agentThreadApprove)
    expect(ok.verdict).toMatchObject({ pass: true })
    expect(ok.verdict.pass && ok.verdict.detail).toContain('the thread holds the decision then the receipt')
    const { verdict } = await play(agentThreadApprove, 'unsigned-approves')
    expect(verdict.pass).toBe(false)
    expect(JSON.stringify(verdict)).toContain('must be refused 403')
  })

  it('owner-agent-message passes when the agent reads and answers, and FAILs when its key reads nothing', async () => {
    expect((await play(ownerAgentMessage)).verdict).toMatchObject({ pass: true })
    const { verdict } = await play(ownerAgentMessage, 'owner-message-unread')
    expect(verdict.pass).toBe(false)
    expect(JSON.stringify(verdict)).toContain('read_owner_messages')
  })

  it('room-row passes on the tasks and money held with no message box, and FAILs when the Room draws one', async () => {
    expect((await play(roomRow)).verdict).toMatchObject({ pass: true })
    const { verdict } = await play(roomRow, 'room-box')
    expect(verdict.pass).toBe(false)
    expect(JSON.stringify(verdict)).toContain('a message box')
  })

  it('room-message-off passes on 403 ROOM_MESSAGES_LATER, and FAILs when a room message is kept', async () => {
    expect((await play(() => roomMessageOff())).verdict).toMatchObject({ pass: true })
    const { verdict } = await play(() => roomMessageOff(), 'room-messages-on')
    expect(verdict.pass).toBe(false)
    expect(JSON.stringify(verdict)).toContain('ROOM_MESSAGES_LATER')
  })
})
