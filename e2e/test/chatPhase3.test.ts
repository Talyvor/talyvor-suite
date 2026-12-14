import { describe, expect, it } from 'vitest'
import type { ChatDeps } from '../src/chatPhase2.ts'
import { AGENT_LABEL, giftDropRun, groupChatRun, groupPotRun } from '../src/chatPhase3.ts'
import type { Evidence, ScenarioCtx } from '../src/scenarios.ts'
import { fakeLens } from './fakeChat.ts'

// B68.47 — the three Phase 3 scenarios against Lens's group, pot and gift routes kept in memory on top of chatPhase2's
// in-memory chat: each passes on a Lens that keeps admins, labels agents, ties pot shares to payers and pays each gift
// share once, and FAILs on the defect planted in it.

type Defect = '' | 'member-adds' | 'agent-unlabelled' | 'shares-pooled' | 'return-short' | 'claim-twice' | 'drop-takes-all'

const ctx = () => ({ evidence: [] as Evidence[] }) as unknown as ScenarioCtx
const hex = (s: string) => Buffer.from(s).toString('hex')
/** A byte string as Lens sends it: the fake device reads a credential as `c` and its identity in hex, a key package as `kp:` and the same. */
const wire = (s: string) => Buffer.from(s).toString('base64url')

interface Body {
  device_id: string; group_id: string; agent_id: string; name: string; amount_minor: number; account_id: string
  total_minor: number; shares: number; welcome?: string
}

function fakeGroups(defect: Defect): ChatDeps {
  const chat = fakeLens('')
  let n = 0
  const cp = (ws: string) => `cp_${ws}`
  const names = new Map<string, string>()
  const groups = new Map<string, { roles: Map<string, string>; pending: Map<string, string[]>; agents: string[] }>()
  const agents = new Map<string, { ws: string; name: string; device: string; pending?: string }>()
  const pots = new Map<string, { owner: string; held: number; adds: { ws: string; account: string; amount: number; entry: string }[] }>()
  const gifts = new Map<string, { ws: string; account: string; share: number; shares: number; claims: number; claimed: Set<string> }>()

  const agentShown = (id: string) => {
    const x = agents.get(id)!
    return { id, name: x.name, label: defect === 'agent-unlabelled' ? '' : AGENT_LABEL, owner: cp(x.ws), owner_name: names.get(x.ws) }
  }
  const credential = (id: string) => wire(`c${hex(JSON.stringify({ ...agentShown(id), agent: id }))}`)

  const route = async (ws: string, method: string, path: string, body: Body, ask: ChatDeps['wire']['json'], user: Parameters<ChatDeps['wire']['json']>[0]): Promise<[number, unknown] | undefined> => {
    let x: RegExpMatchArray | null
    const me = cp(ws)
    if (method === 'PUT' && path === '/v1/chat/me') names.set(ws, body.name)
    if ((x = path.match(/^\/v1\/chat\/people\/(.+)\/key-packages\/claim$/))) {
      // An add's Commit names the claimed devices: remembered per claimer, for the group the next Commit is in.
      for (const g of groups.values()) g.pending.set(me, [x[1]])
      return undefined
    }
    if (method === 'POST' && path === '/v1/chat/groups') {
      groups.set(body.group_id, { roles: new Map([[me, 'admin']]), pending: new Map(), agents: [] })
      return undefined
    }
    if (method === 'POST' && (x = path.match(/^\/v1\/chat\/groups\/([^/]+)\/messages$/)) && body.welcome) {
      const g = groups.get(x[1])!
      const adding = g.pending.get(me) ?? []
      const agent = [...agents].find(([, a]) => a.pending === x![1] && a.ws === ws)
      if (g.roles.get(me) !== 'admin' && defect !== 'member-adds' && !agent) return [403, { error: 'Only an admin of this chat can add or remove people, or change who is an admin' }]
      if (agent) {
        g.agents.push(agent[0])
        agent[1].pending = undefined
      } else for (const p of adding) g.roles.set(p, 'member')
      g.pending.delete(me)
      return undefined
    }
    if (method === 'POST' && path === '/v1/workspaces/{ws}/agents') {
      const id = `agent_${++n}`
      agents.set(id, { ws, name: body.name, device: `cd_agent_${n}` })
      return [201, { id, name: body.name }]
    }
    if ((x = path.match(/^\/v1\/chat\/groups\/([^/]+)\/agents$/))) {
      const a = agents.get(body.agent_id)
      if (!a || a.ws !== ws) return [403, { error: 'Only the agent’s owner can add it to a chat or tell it to move money' }]
      a.pending = x[1]
      return [201, { device_id: a.device, credential: credential(body.agent_id), signature_key: wire('agentkey'), key_package: wire(`kp:${hex(body.agent_id)}`), agent: agentShown(body.agent_id) }]
    }
    if (method === 'GET' && (x = path.match(/^\/v1\/chat\/groups\/([^/]+)\/devices$/))) {
      const g = groups.get(x[1])!
      const devices: unknown[] = []
      for (const p of g.roles.keys()) {
        const r = await ask(user, 'GET', `/v1/chat/people/${p}/devices`)
        for (const d of (JSON.parse(r.text) as { devices: object[] }).devices) devices.push({ ...d, person: p, agent: null })
      }
      for (const id of g.agents) devices.push({ device_id: agents.get(id)!.device, person: null, agent: agentShown(id), credential: credential(id), signature_key: wire('agentkey') })
      return [200, { devices }]
    }
    if (method === 'GET' && (x = path.match(/^\/v1\/chat\/groups\/([^/]+)$/))) {
      const g = groups.get(x[1])!
      return [200, { epoch: 3, name: null, picture: null, people: [
        ...[...g.roles].map(([person, role]) => ({ person, role, ...(person === me ? { you: true } : {}) })),
        ...g.agents.map((id) => ({ person: null, agent: agentShown(id), role: 'member' })),
      ] }]
    }

    if ((x = path.match(/^\/v1\/chat\/groups\/([^/]+)\/pot$/))) {
      if (groups.get(x[1])!.roles.get(me) !== 'admin') return [403, { error: 'only an admin opens the pot' }]
      const room = `room_${++n}`
      pots.set(room, { owner: ws, held: 0, adds: [] })
      return [201, { room_id: room, currency: 'GBP', split: 'equal', split_line: 'Split equally between 3', owner: true }]
    }
    if ((x = path.match(/^\/v1\/rooms\/([^/]+)\/pot(\/.*)?$/))) {
      const pot = pots.get(x[1])!
      if (x[2] === '/add/challenge') return [200, { challenge: 'pot' }]
      if (x[2] === '/add') {
        const entry = `me_pot_${++n}`
        chat.ledger.post(body.account_id, entry, 'person_payment', -body.amount_minor)
        pot.held += body.amount_minor
        pot.adds.push({ ws: defect === 'shares-pooled' ? pot.adds[0]?.ws ?? ws : ws, account: body.account_id, amount: body.amount_minor, entry })
        return [201, { payment: { id: entry, amount_minor: body.amount_minor }, split_line: 'Split equally between 3' }]
      }
      if (x[2] === '/return') {
        if (pot.owner !== ws) return [403, { error: "only the pot's owner returns it" }]
        const total = pot.adds.reduce((s, a) => s + a.amount, 0)
        const returned = pot.adds.map((a) => {
          const payback = Math.floor((pot.held * a.amount) / total) - (defect === 'return-short' ? 1 : 0)
          const entry = `me_ret_${++n}`
          chat.ledger.post(a.account, entry, 'pot_return', payback)
          return { kind: 'return', amount_minor: payback, entry_id: entry }
        })
        pot.held -= returned.reduce((s, r) => s + r.amount_minor, 0)
        return [200, { returned, remainder: { test_minor: pot.held, live_minor: 0 } }]
      }
      return [200, { pot: { room_id: x[1] }, held: { test_minor: pot.held, live_minor: 0 },
        shares: pot.adds.map((a) => ({ kind: 'add', mine: a.ws === ws, amount_minor: a.amount, entry_id: a.entry })), remainder: null }]
    }

    if (path.endsWith('/gifts/challenge')) return [200, { challenge: 'gift' }]
    if (path.match(/^\/v1\/chat\/groups\/[^/]+\/gifts$/)) {
      const id = `gd_${++n}`
      const share = Math.floor(body.total_minor / body.shares)
      gifts.set(id, { ws, account: body.account_id, share, shares: body.shares, claims: 0, claimed: new Set() })
      if (defect === 'drop-takes-all') chat.ledger.post(body.account_id, `me_drop_${n}`, 'person_payment', -body.total_minor)
      return [201, { id, shares: body.shares, share_minor: share, shares_left: body.shares, mine: true, may_claim: false }]
    }
    if ((x = path.match(/^\/v1\/chat\/gifts\/([^/]+)(\/claim)?$/))) {
      const g = gifts.get(x[1])!
      const card = () => ({ id: x![1], shares: g.shares, share_minor: g.share, shares_left: g.shares - g.claims, mine: g.ws === ws,
        may_claim: g.ws !== ws && !g.claimed.has(ws) && g.claims < g.shares })
      if (!x[2]) return [200, card()]
      if (g.ws === ws) return [403, { error: 'This gift is yours: the people in the chat claim it' }]
      // B68.81 — a share pays its claimer as pay-a-person finds them (Lens giftRecipient): a tester who is no person is refused.
      if (!chat.ledger.isPerson(ws)) return [403, { error: 'Confirm who you are before you claim' }]
      if (g.claimed.has(ws) && defect !== 'claim-twice') return [409, { error: 'You claimed your share' }]
      g.claimed.add(ws)
      g.claims++
      const entry = `me_gift_${++n}`
      chat.ledger.post(g.account, entry, 'person_payment', -g.share)
      chat.ledger.post(chat.ledger.accountOf(ws)!, entry, 'person_payment', g.share)
      return [201, { claim: { share: g.claims, amount_minor: g.share, entry_id: entry }, gift: card() }]
    }
    return undefined
  }

  return {
    ...chat,
    wire: {
      ...chat.wire,
      json: async (u, method, path, body, headers) => {
        const got = await route(u.workspaceID, method, path.split('?')[0], (body ?? {}) as Body, chat.wire.json, u)
        return got ? { status: got[0], text: JSON.stringify(got[1]) } : chat.wire.json(u, method, path, body, headers)
      },
    },
  }
}

describe('B68.47 Talyvor Chat Phase 3 scenarios', () => {
  it('group-chat passes when only the admin adds and the agent shows its label', async () => {
    const v = await groupChatRun(ctx(), fakeGroups(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['member-adds', /only an admin adds/],
    ['agent-unlabelled', /AI agent/],
  ] as const)('group-chat FAILs on %s', async (defect, why) => {
    const v = await groupChatRun(ctx(), fakeGroups(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })

  it('group-pot passes when each share is its payer\'s and the return pays each back', async () => {
    const v = await groupPotRun(ctx(), fakeGroups(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['shares-pooled', /tied to its payer/],
    ['return-short', /rounded down/],
  ] as const)('group-pot FAILs on %s', async (defect, why) => {
    const v = await groupPotRun(ctx(), fakeGroups(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })

  it('gift-drop passes when each share is claimed once and the rest stays with the sender', async () => {
    const v = await giftDropRun(ctx(), fakeGroups(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['claim-twice', /claimed once/],
    ['drop-takes-all', /nothing moves on the drop/],
  ] as const)('gift-drop FAILs on %s', async (defect, why) => {
    const v = await giftDropRun(ctx(), fakeGroups(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })
})
