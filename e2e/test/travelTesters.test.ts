import { describe, expect, it } from 'vitest'
import type { SyntheticUser } from '../src/lens.ts'
import type { Evidence, ScenarioCtx } from '../src/scenarios.ts'
import { CannotTest } from '../src/scenarios.ts'
import { bookingTicketsRun, memberRoutesRun, SPECIMEN, travellerDetailsRun, type Answer, type TravelDeps } from '../src/travelTesters.ts'

// B69.49 — booking-tickets, traveller-details and member-routes against Lens's routes kept in memory: each passes on a
// Lens that keeps them as B69.7, B69.8 and B54.15 say, and FAILs on the defect planted in it.

type Defect = '' | 'ticket-sniffable' | 'ticket-as-html' | 'other-workspace-reads' | 'paid-twice' | 'no-booking-code'
  | 'passport-unmasked' | 'role-reads-travellers' | 'not-removed' | 'detail-in-header' | 'member-reads-keys' | 'member-refused-agents' | 'no-member-door'

const ctx = () => ({ evidence: [] as Evidence[] }) as unknown as ScenarioCtx
const PDF = '%PDF-1.4\n% Sandbox test ticket\n%%EOF\n'

function fakeLens(defect: Defect): TravelDeps {
  let n = 0
  const id = (p: string) => `${p}_${++n}`
  const users = new Map<string, SyntheticUser>()
  const roles = new Set<string>()
  const members = new Map<string, string>()
  const agentKeys = new Map<string, string>()
  const travellers = new Map<string, { id: string; ws: string; first: string; passport: string }>()
  const lines: number[] = []
  let balance = 0
  let agent = ''
  let account = ''
  const plans = new Map<string, { ws: string; items: { id: string; ref: string; kind: string; from: string; price: number }[]; booked: string[] }>()
  const answer = (status: number, body: unknown, headers: Record<string, string> = {}): Answer =>
    ({ status, headers: new Headers({ 'Content-Type': 'application/json', ...headers }), text: body === undefined ? '' : JSON.stringify(body) })

  const tool = (name: string, a: Record<string, unknown>): unknown => {
    if (name === 'plan_create') {
      const p = id('pln')
      plans.set(p, { ws: [...users.values()][0].workspaceID, items: [], booked: [] })
      return { id: p }
    }
    if (name === 'service_search') {
      const from = `${a.from_date as string}T19:30:00Z`
      return a.kind === 'events'
        ? { options: [{ ref: `test_event-comedy_${a.from_date as string}`, kind: 'events', from, price: { amount_minor: 2200, currency: 'GBP' } }] }
        : { options: [{ ref: `test_table-bistro_${a.from_date as string}`, kind: 'tables', from, price: { amount_minor: 0, currency: 'GBP' } }] }
    }
    const p = plans.get(a.plan as string)!
    if (name === 'plan_add_option') {
      const ref = a.ref as string
      const it = { id: id('itm'), ref, kind: ref.includes('event') ? 'events' : 'tables', from: `${ref.slice(-8, -4)}-${ref.slice(-4, -2)}-${ref.slice(-2)}T19:30:00Z`,
        price: ref.includes('event') ? 2200 : 0, state: 'chosen' }
      p.items.push(it)
      return { item: it, plan: { id: a.plan } }
    }
    const it = p.items.find((x) => x.id === a.item)!
    p.booked.push(it.id)
    for (let i = 0; i < (defect === 'paid-twice' ? 2 : 1) && it.price > 0; i++) {
      lines.unshift(-it.price)
      balance -= it.price
    }
    return { booking: { status: 'booked' } }
  }

  const route = (token: string, method: string, path: string, body: Record<string, unknown>): Answer => {
    const u = [...users.values()].find((x) => x.token === token)
    let x: RegExpMatchArray | null
    if (path === '/mcp') {
      const params = body.params as { name: string; arguments: Record<string, unknown> }
      return answer(200, { result: { content: [{ type: 'text', text: JSON.stringify(tool(params.name, params.arguments)) }] } })
    }
    if (members.has(token)) {
      const ws = members.get(token)!
      if (path === `/v1/workspaces/${ws}/agents`) return defect === 'member-refused-agents' ? answer(403, { error: 'no' }) : answer(200, { agents: [{ id: agent }] })
      if (path === `/v1/workspaces/${ws}/agents/approvals`) return answer(200, { approvals: [] })
      if (path === `/v1/workspaces/${ws}/api-keys` && defect === 'member-reads-keys') return answer(200, { keys: [] })
      return answer(403, { error: 'a member of this workspace may only read its agents, their money and its approvals' })
    }
    if (roles.has(token)) return defect === 'role-reads-travellers' && method === 'GET' && path.endsWith('/travellers')
      ? answer(200, { travellers: [...travellers.values()].map((t) => ({ id: t.id })) }) : answer(403, { error: 'only the workspace\'s owner, signed in, keeps its travellers' })
    if (agentKeys.has(token)) return answer(403, { error: 'only the workspace\'s owner, signed in, reads booking codes and tickets' })
    if (!u) return answer(401, { error: 'who?' })
    const ws = `/v1/workspaces/${u.workspaceID}`
    if (path === `${ws}/terms`) return answer(200, { terms: [{ capability: 'currency_accounts', version: 1 }] })
    if (path.startsWith(`${ws}/terms/`)) return answer(201, {})
    if (method === 'POST' && path === `${ws}/agents`) return agent = id('agt'), answer(201, { id: agent, name: body.name })
    if (path === '/v1/money/accounts' && method === 'POST') {
      const a = id('macc')
      if (body.agent_id) account = a
      return answer(201, { id: a })
    }
    if (path === '/v1/money/accounts') return answer(200, { accounts: [{ id: account, balance_minor: balance }] })
    if (path.endsWith('/test-money')) return answer(201, {})
    if (path.endsWith('/funding')) return balance += body.amount_minor as number, lines.unshift(body.amount_minor as number), answer(201, {})
    if (path.endsWith('/statement')) return answer(200, { lines: lines.map((m) => ({ amount_minor: m, balance_after_minor: 0 })) })
    if (path === `${ws}/agents/passkeys/challenge`) return answer(200, { challenge: 'reg', rp_id: 'app.talyvor.test' })
    if (path === `${ws}/agents/passkeys`) return answer(201, {})
    if (path.endsWith('/services/sandbox/challenge')) return answer(200, { widens: true, challenge: 'grant' })
    if (path.endsWith('/services/sandbox')) return answer(200, {})
    if ((x = path.match(/\/agents\/([^/]+)\/keys$/))) {
      const k = id('tlv_key')
      agentKeys.set(k, x[1])
      return answer(201, { key: k })
    }
    if (path === `${ws}/roles`) return answer(200, {})
    if (path === `${ws}/member-invites`) return answer(201, { token: 'invite-token' })
    if (method === 'POST' && path === `${ws}/travellers`) {
      const t = { id: id('trv'), ws: u.workspaceID, first: body.given_names as string, passport: (body.passport_number as string | undefined) ?? '' }
      travellers.set(t.id, t)
      return answer(201, masked(t))
    }
    if (method === 'GET' && path === `${ws}/travellers`) {
      return answer(200, { travellers: [...travellers.values()].filter((t) => t.ws === u.workspaceID).map(masked) },
        defect === 'detail-in-header' ? { 'X-Debug-Traveller': SPECIMEN.surname } : {})
    }
    if (method === 'DELETE' && (x = path.match(/\/travellers\/([^/]+)$/))) {
      if (defect !== 'not-removed') travellers.delete(x[1])
      return answer(204, undefined)
    }
    if ((x = path.match(/^\/v1\/workspaces\/([^/]+)\/plans\/([^/]+)\/bookings(?:\/([^/]+)\/tickets\/([^/]+))?$/))) {
      const p = plans.get(x[2])
      if (!p || (p.ws !== x[1] && defect !== 'other-workspace-reads')) return answer(404, { error: 'not found' })
      if (x[4]) {
        const type = defect === 'ticket-as-html' ? 'text/html' : 'application/pdf'
        return { status: 200, text: PDF, headers: new Headers({ 'Content-Type': type, 'Content-Disposition': 'attachment; filename=ticket-1.pdf', 'Cache-Control': 'no-store',
          ...(defect === 'ticket-sniffable' ? {} : { 'X-Content-Type-Options': 'nosniff' }) }) }
      }
      // Lens answers them in the order they were booked; the plan's times say which is next.
      return answer(200, { bookings: p.booked.map((itemID, i) => {
        const it = p.items.find((y) => y.id === itemID)!
        return { id: `sbk_${i}`, item_id: itemID, kind: it.kind, booking_code: defect === 'no-booking-code' ? '' : `SBX-${i}`,
          tickets: it.kind === 'events' ? [{ id: `tkt_${i}`, file_name: 'ticket-1.pdf', content_type: 'application/pdf', size: PDF.length }] : [] }
      }) }, { 'Cache-Control': 'no-store' })
    }
    return answer(404, { error: `no fake route for ${method} ${path}` })
  }
  const masked = (t: { id: string; first: string; passport: string }) => ({
    id: t.id, first_name: t.first, passport: defect === 'passport-unmasked' ? `Passport ${t.passport}` : t.passport ? `Passport on file, ends ${t.passport.slice(-2)}` : undefined,
    fields: t.passport ? { name: 'On file', date_of_birth: 'On file', nationality: 'On file', passport_number: 'On file', passport_expiry: 'On file' } : { name: 'On file' },
  })

  return {
    users: async (count) => Array.from({ length: count }, () => {
      const u = { index: users.size, workspaceID: id('sws'), token: id('owner-token'), expiresAt: '' }
      users.set(u.workspaceID, u)
      return u
    }),
    as: async (token, method, path, body) => route(token, method, path.split('?')[0], (body ?? {}) as Record<string, unknown>),
    roleSession: async () => {
      const t = id('role-token')
      roles.add(t)
      return { status: 200, text: '{}', token: t }
    },
    memberToken: async (owner) => {
      if (defect === 'no-member-door') throw new CannotTest('no member door')
      const t = id('member-token')
      members.set(t, owner.workspaceID)
      return { status: 200, text: '{}', token: t }
    },
  }
}

describe('B69.49 tickets, booking codes and traveller details, and a member key reading only its routes', () => {
  it('booking-tickets passes on a Lens that keeps codes and tickets for the owner only, and pays once', async () => {
    const v = await bookingTicketsRun(ctx(), fakeLens(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['ticket-sniffable', /nosniff/],
    ['ticket-as-html', /only as a PDF, PNG or pkpass/],
    ['other-workspace-reads', /another workspace's tester .* must get 404/],
    ['paid-twice', /one payment of 2200/],
    ['no-booking-code', /its booking code/],
  ] as const)('booking-tickets FAILs on %s', async (defect, why) => {
    const v = await bookingTicketsRun(ctx(), fakeLens(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })

  it('traveller-details passes on a Lens that masks them, refuses roles and removes them', async () => {
    const v = await travellerDetailsRun(ctx(), fakeLens(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['passport-unmasked', /Passport on file, ends C3/],
    ['role-reads-travellers', /must be refused 403/],
    ['not-removed', /still on it/],
    ['detail-in-header', /a response header/],
  ] as const)('traveller-details FAILs on %s', async (defect, why) => {
    const v = await travellerDetailsRun(ctx(), fakeLens(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })

  it('member-routes passes on a Lens whose member token reads only the member routes', async () => {
    const v = await memberRoutesRun(ctx(), fakeLens(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['member-reads-keys', /api-keys must be refused 403/],
    ['member-refused-agents', /must read the workspace's agents/],
  ] as const)('member-routes FAILs on %s', async (defect, why) => {
    const v = await memberRoutesRun(ctx(), fakeLens(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })

  it('member-routes SKIPs when the run has no way to mint a member token', async () => {
    await expect(memberRoutesRun(ctx(), fakeLens('no-member-door'))).rejects.toBeInstanceOf(CannotTest)
  })
})
