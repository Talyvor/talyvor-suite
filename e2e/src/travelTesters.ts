// B69.49 — tickets, booking codes and traveller details (Lens B69.7, B69.8), and a member's key reading only its routes
// (Lens B54.15), against Sandbox with the headless client and testers of their own. No model is asked.
//
// booking-tickets: a test owner funds an agent's GBP account with £30.00 of test money, connects the agent to the Sandbox
//   test service with a passkey, and keeps one traveller. The agent's own key makes a plan and books two of its options
//   (an event and, a day later, a table) for that traveller. The owner then reads the plan's bookings: each carries its
//   booking code, the next one by the plan's times is the event, and the event holds a ticket. The ticket downloads as a
//   PDF, PNG or pkpass whose bytes are that type, with nosniff, attachment and no-store. The agent's statement holds one
//   payment of the event's price. Another workspace's tester gets 404 for the booking and the ticket; the agent's own key
//   gets 403.
// traveller-details: a test owner keeps a traveller with the ICAO 9303 specimen passport's details (state UTO, number
//   L898902C3), never a real one. The answer and the list show them masked ("Passport on file, ends C3", every detail "On
//   file"); a role session (Approver) is refused 403 on the list, the add, the delete and the sends and gets none of them;
//   removing them removes them. No typed detail appears in any URL or response header the tester saw.
// member-routes: a member of a test workspace, by its invite, reads the workspace's agents and approvals and is refused 403
//   on the audit export, the sessions and the key list.
//
// Evidence holds each call's method, path, status and size, never a body: booking codes, tickets and details stay out of it.

import { randomBytes } from 'node:crypto'
import { fail } from './bank.ts'
import type { SyntheticUser } from './lens.ts'
import { softPasskey } from './payees.ts'
import { signInWithRole } from './roleSession.ts'
import { CannotTest, type Scenario, type ScenarioCtx, type Verdict } from './scenarios.ts'

/** cmd/lens/provision_handler.go provisionSecretHeader. */
const PROVISION_HEADER = 'X-Gateway-Auth'
/** Where a Sandbox run without the provisioning secret gets a member's token for a test workspace (Lens B54.50). */
export const MEMBER_DOOR_ITEM = 'B54.50'

/** The agent's GBP account holds £30.00: the comedy night's £22.00 for one, inside the run's cap. */
const FUND_MINOR = 3_000
/** The ticket types Lens keeps (partners.ticketMagic), by the bytes each file starts with. */
export const TICKET_MAGIC: Record<string, string> = { 'application/pdf': '%PDF-', 'image/png': '\x89PNG\r\n\x1a\n', 'application/vnd.apple.pkpass': 'PK\x03\x04' }

/**
 * ICAO Doc 9303's specimen passport (the state "Utopia"), the published test document: never a real person's. The names
 * are made up. Each is a typed detail the tester must never see again in a URL or a response header.
 */
export const SPECIMEN = {
  given_names: 'Nightly', surname: 'Specimen', date_of_birth: '1974-08-12', nationality: 'UTO', passport_number: 'L898902C3', passport_expiry: '2034-04-15',
} as const
const TYPED = [SPECIMEN.surname, SPECIMEN.date_of_birth, SPECIMEN.passport_number, SPECIMEN.passport_expiry]

export interface Answer { status: number; headers: Headers; text: string }
export interface Token { status: number; text: string; token: string }

/** Where the testers and Lens come from: the run's in the nightly, a fake one in the tests. */
export interface TravelDeps {
  users(count: number): Promise<SyntheticUser[]>
  as(token: string, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Answer>
  /** `email`, given `role` by `owner`, signs in to the owner's workspace (roleSession.ts). */
  roleSession(owner: SyntheticUser, email: string, role: string, identity: string): Promise<Token>
  /** `identity` accepts invite `invite` to the owner's workspace and gets its member's token. */
  memberToken(owner: SyntheticUser, invite: string, identity: string): Promise<Token>
}

function tokenOf(r: { status: number; text: string }): string {
  try {
    return r.status === 200 ? (JSON.parse(r.text) as { token?: string }).token ?? '' : ''
  } catch {
    return ''
  }
}

export function runDeps(ctx: ScenarioCtx): TravelDeps {
  const { lens, provisionSecret } = ctx.env
  return {
    users: (n) => lens.createUsers(n),
    as: (token, method, path, body, headers) => lens.as(token, method, path, body, headers),
    roleSession: (owner, email, role, identity) => signInWithRole(lens, provisionSecret, owner, { email, role, identity }),
    async memberToken(owner, invite, identity) {
      if (provisionSecret !== '') {
        // As the BFF does: the person accepts the invite, then signs in to the workspace by its id (B52.35).
        const accepted = await lens.as('', 'POST', '/v1/provision/invites/accept', { identity, token: invite }, { [PROVISION_HEADER]: provisionSecret })
        if (accepted.status === 401) throw new CannotTest("Lens refused this run's LENS_PROVISION_SECRET: it is not the value Lens boots with")
        if (accepted.status !== 200) return { status: accepted.status, text: accepted.text, token: '' }
        const r = await lens.as('', 'POST', '/v1/provision', { identity, workspace_id: owner.workspaceID, ttl_hours: 1 }, { [PROVISION_HEADER]: provisionSecret })
        return { status: r.status, text: r.text, token: tokenOf(r) }
      }
      const r = await lens.syntheticMemberSession(owner, identity, invite)
      if (r.status === 404 || r.status === 405) {
        throw new CannotTest(`a member's token is minted on LENS_PROVISION_SECRET, which this run was not given, or on Lens's synthetic member door (${MEMBER_DOOR_ITEM}), which answered ${r.status}`)
      }
      return { status: r.status, text: r.text, token: tokenOf(r) }
    },
  }
}

function headerLines(h: Headers): string {
  const out: string[] = []
  h.forEach((v, k) => out.push(`${k}: ${v}`))
  return out.join('\n')
}

/** A step that did not go as it must: the scenario's FAIL, in words. */
class Wrong extends Error {}

/** Every call the tester made, as it saw it: the URL, the response's headers and its body. Evidence gets none of a body. */
class Wire {
  readonly seen: { url: string; headers: string; body: string }[] = []
  private readonly ctx: ScenarioCtx
  private readonly d: TravelDeps
  constructor(ctx: ScenarioCtx, d: TravelDeps) {
    this.ctx = ctx
    this.d = d
  }

  async ask<T>(token: string, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Answer & { value: T | undefined }> {
    const r = await this.d.as(token, method, path, body, headers)
    this.seen.push({ url: path, headers: headerLines(r.headers), body: r.text })
    this.ctx.evidence.push({ note: `${method} ${path.split('?')[0]}`, answer: `${r.status}, ${r.text.length} bytes` })
    let value: T | undefined
    try {
      value = JSON.parse(r.text) as T
    } catch {
      value = undefined
    }
    return { ...r, value }
  }

  async must<T>(token: string, method: string, path: string, body: unknown, ok: number[], what: string): Promise<T> {
    const r = await this.ask<T>(token, method, path, body)
    if (!ok.includes(r.status) || r.value === undefined) throw new Wrong(`${what}: Lens answered ${r.status} ${r.text.slice(0, 200)}`)
    return r.value
  }

  /** The agent's own key calls MCP tool `name`: its JSON answer, or Lens's refusal in words. */
  async tool<T>(key: string, name: string, args: Record<string, unknown>): Promise<{ value?: T; refused?: string }> {
    const r = await this.ask<{ result?: { isError?: boolean; content?: { text?: string }[] }; error?: { message?: string } }>(key, 'POST', '/mcp',
      { jsonrpc: '2.0', id: randomBytes(4).toString('hex'), method: 'tools/call', params: { name, arguments: args } })
    const text = r.value?.result?.content?.[0]?.text ?? r.value?.error?.message ?? r.text
    if (r.status !== 200 || r.value?.result === undefined || r.value.result.isError === true) return { refused: `${r.status} ${text.slice(0, 300)}` }
    try {
      return { value: JSON.parse(text) as T }
    } catch {
      return { refused: `${name} answered no JSON: ${text.slice(0, 200)}` }
    }
  }
}

async function play(ctx: ScenarioCtx, deps: TravelDeps | undefined, go: (d: TravelDeps, w: Wire) => Promise<Verdict>): Promise<Verdict> {
  const d = deps ?? runDeps(ctx)
  try {
    return await go(d, new Wire(ctx, d))
  } catch (err) {
    if (err instanceof Wrong) return fail(err.message)
    throw err
  }
}

const ws = (u: SyntheticUser) => `/v1/workspaces/${u.workspaceID}`
const key = () => `e2e-${randomBytes(8).toString('hex')}`

/** Registers a software passkey on the owner's workspace; answers it, to sign with. */
async function passkey(w: Wire, u: SyntheticUser) {
  const reg = await w.must<{ challenge: string; rp_id: string }>(u.token, 'POST', `${ws(u)}/agents/passkeys/challenge`, {}, [200, 201], 'the owner asks to add a passkey')
  const p = softPasskey(reg.rp_id)
  await w.must(u.token, 'POST', `${ws(u)}/agents/passkeys`, p.register(reg.challenge, 'Nightly travel passkey'), [201], 'the owner adds a passkey')
  return p
}

/** Keeps `body` as a traveller; Lens with no store for them is a SKIP. */
async function addTraveller<T>(w: Wire, u: SyntheticUser, body: Record<string, string>): Promise<T> {
  const r = await w.ask<T>(u.token, 'POST', `${ws(u)}/travellers`, body)
  if (r.status === 503) throw new CannotTest(`Lens keeps no traveller details here yet: ${r.text.slice(0, 200)}`)
  if (r.status !== 201 || r.value === undefined) throw new Wrong(`the owner keeping a traveller must answer 201; Lens answered ${r.status} ${r.text.slice(0, 200)}`)
  return r.value
}

interface Option { ref: string; kind: string; from?: string; price?: { amount_minor: number; currency: string } | null }
interface Item { id: string; ref: string; kind: string; from?: string; state: string }
interface Booking { status: string; approval_id?: string }
interface Ticket { id: string; file_name: string; content_type: string; size: number }
interface PlanBooking { id: string; item_id: string; kind: string; booking_code: string; tickets: Ticket[] | null }

export async function bookingTicketsRun(ctx: ScenarioCtx, deps?: TravelDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, w) => {
    const [owner, other] = await d.users(2)
    const o = owner.token

    // The agent's own GBP account, under the company's, given £30.00 of test money.
    const terms = await w.must<{ terms: { capability: string; version: number; accepted?: unknown }[] | null }>(o, 'GET', `${ws(owner)}/terms`, undefined, [200], 'the owner reads the terms')
    for (const t of (terms.terms ?? []).filter((y) => ['currency_accounts', 'payments_in', 'payments_out'].includes(y.capability) && y.accepted == null)) {
      await w.must(o, 'POST', `${ws(owner)}/terms/${t.capability}/accept`, { version: t.version }, [200, 201], `the owner accepts ${t.capability}'s terms`)
    }
    const agent = await w.must<{ id: string; name: string }>(o, 'POST', `${ws(owner)}/agents`, { name: `Nightly Planner ${randomBytes(3).toString('hex')}` }, [200, 201], 'the owner makes an agent')
    const company = await w.must<{ id: string }>(o, 'POST', '/v1/money/accounts', { currency: 'GBP' }, [201], "the owner opens the company's GBP account")
    await w.must(o, 'POST', `/v1/money/accounts/${company.id}/test-money`, { amount_minor: FUND_MINOR, idempotency_key: key() }, [201], '£30.00 of test money into the company account')
    const account = await w.must<{ id: string }>(o, 'POST', '/v1/money/accounts', { currency: 'GBP', agent_id: agent.id }, [201], "the owner opens the agent's GBP account")
    await w.must(o, 'POST', `/v1/money/accounts/${account.id}/funding`, { direction: 'to_agent', amount_minor: FUND_MINOR, idempotency_key: key() }, [201], "£30.00 into the agent's account")

    // Connected to the Sandbox test service with the passkey, and one traveller kept for the tickets' names.
    const pk = await passkey(w, owner)
    const grant = { abilities: ['search', 'book'], limit_minor: FUND_MINOR, currency: 'GBP' }
    const c = await w.must<{ challenge: string }>(o, 'POST', `${ws(owner)}/agents/${agent.id}/services/sandbox/challenge`, grant, [200], 'the owner asks to connect the Sandbox test service')
    await w.must(o, 'PUT', `${ws(owner)}/agents/${agent.id}/services/sandbox`, { ...grant, assertion: pk.assert(c.challenge) }, [200], 'the owner connects it with the passkey')
    const goer = await addTraveller<{ id: string }>(w, owner, { given_names: 'Nightly', surname: 'Goer' })

    // The agent's own key plans an event and, the day after, a table, both chosen, and books them for the traveller.
    const k = (await w.must<{ key: string }>(o, 'POST', `${ws(owner)}/agents/${agent.id}/keys`, { name: 'nightly-booking' }, [200, 201], 'the owner issues the agent its key')).key
    const plan = await w.tool<{ id: string }>(k, 'plan_create', { title: 'Nightly night out', people: 1 })
    if (!plan.value?.id) return fail(`plan_create on the agent's key must make a plan; it answered ${plan.refused}`)
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
    const pick = async (kind: string, prefix: string, from: string): Promise<Option> => {
      const found = await w.tool<{ options: Option[] | null }>(k, 'service_search', { service: 'sandbox', kind, people: 1, currency: 'GBP', from_date: from })
      const o = (found.value?.options ?? []).find((y) => y.ref.startsWith(prefix))
      if (!o) throw new Wrong(`service_search for ${kind} at the Sandbox test service must offer ${prefix}…; it answered ${found.refused ?? JSON.stringify(found.value).slice(0, 200)}`)
      return o
    }
    const event = await pick('events', 'test_event-comedy', day(14))
    const table = await pick('tables', 'test_table-bistro', day(15))
    if (event.price?.currency !== 'GBP' || !(event.price.amount_minor > 0) || event.price.amount_minor > FUND_MINOR) return fail(`the comedy night for one must have a GBP price inside £30.00; it is ${JSON.stringify(event.price)}`)
    const items: Item[] = []
    for (const opt of [event, table]) {
      const added = await w.tool<{ item: Item }>(k, 'plan_add_option', { plan: plan.value.id, service: 'sandbox', ref: opt.ref, state: 'chosen' })
      if (!added.value?.item) return fail(`plan_add_option must add ${opt.ref} as chosen; it answered ${added.refused}`)
      items.push(added.value.item)
    }
    for (const it of items) {
      const book = () => w.tool<{ booking: Booking }>(k, 'service_book', { plan: plan.value!.id, item: it.id, travellers: [goer.id] })
      let b = await book()
      if (b.value?.booking.status === 'awaiting_approval' && b.value.booking.approval_id) {
        const id = b.value.booking.approval_id
        const ac = await w.must<{ challenge: string }>(o, 'POST', `${ws(owner)}/agents/approvals/${id}/challenge`, {}, [200, 201], `the owner asks for approval ${id}'s challenge`)
        await w.must(o, 'POST', `${ws(owner)}/agents/approvals/${id}/approve`, { assertion: pk.assert(ac.challenge) }, [200], `the owner approves ${id} with the passkey`)
        b = await book()
      }
      if (b.value?.booking.status !== 'booked') return fail(`service_book for ${it.ref} must book it; it answered ${b.refused ?? JSON.stringify(b.value).slice(0, 200)}`)
    }

    // The owner reads the bookings: codes on each, the next one by the plan's times first, and the event's ticket.
    const base = `${ws(owner)}/plans/${plan.value.id}/bookings`
    const read = await w.ask<{ bookings: PlanBooking[] | null }>(o, 'GET', base)
    const bookings = read.value?.bookings ?? []
    if (read.status !== 200 || bookings.length !== 2) return fail(`the owner must read the plan's two bookings; Lens answered ${read.status} with ${bookings.length}`)
    if (!/no-store/.test(read.headers.get('Cache-Control') ?? '')) return fail(`booking codes must be answered no-store; Cache-Control was ${read.headers.get('Cache-Control')}`)
    if (bookings.some((b) => !b.booking_code)) return fail(`each booking must carry its booking code; ${bookings.filter((b) => !b.booking_code).length} came without one`)
    const when = new Map(items.map((it) => [it.id, it.from ?? '']))
    const next = [...bookings].sort((a, b) => (when.get(a.item_id) ?? '').localeCompare(when.get(b.item_id) ?? ''))[0]
    if (next.item_id !== items[0].id || !when.get(next.item_id)) return fail(`the next booking by the plan's times must be the event on ${day(14)}; it is ${next.kind} (item ${next.item_id}, at ${when.get(next.item_id) || 'no time'})`)
    const ticket = next.tickets?.[0]
    if (!ticket) return fail(`the event booked for one named traveller must hold a ticket; it holds ${next.tickets?.length ?? 0}`)
    const file = `${base}/${next.id}/tickets/${ticket.id}`
    const got = await w.ask(o, 'GET', file, undefined, { Accept: '*/*' })
    const type = (got.headers.get('Content-Type') ?? '').split(';')[0].trim()
    if (got.status !== 200) return fail(`the owner downloading the ticket must get 200; Lens answered ${got.status}`)
    if (!(type in TICKET_MAGIC)) return fail(`a ticket downloads only as a PDF, PNG or pkpass; it came as ${type || 'no type'}`)
    if (!got.text.startsWith(TICKET_MAGIC[type].slice(0, 4))) return fail(`a ticket said to be ${type} must be one; its bytes start ${JSON.stringify(got.text.slice(0, 8))}`)
    if (got.headers.get('X-Content-Type-Options') !== 'nosniff') return fail(`a ticket must be sent with X-Content-Type-Options: nosniff; it was ${got.headers.get('X-Content-Type-Options')}`)
    if (!/^attachment\b/.test(got.headers.get('Content-Disposition') ?? '')) return fail(`a ticket must download as an attachment; Content-Disposition was ${got.headers.get('Content-Disposition')}`)
    if (!/no-store/.test(got.headers.get('Cache-Control') ?? '')) return fail(`a ticket must be answered no-store; Cache-Control was ${got.headers.get('Cache-Control')}`)

    // The money: one payment of the event's price out of the agent's account, which holds the rest.
    const st = await w.must<{ lines: { amount_minor: number; balance_after_minor: number }[] | null }>(o, 'GET', `/v1/money/accounts/${account.id}/statement`, undefined, [200], "the agent's statement")
    const paid = (st.lines ?? []).filter((l) => l.amount_minor === -event.price!.amount_minor)
    const out = (st.lines ?? []).filter((l) => l.amount_minor < 0)
    if (paid.length !== 1 || out.length !== 1) return fail(`the agent's statement must hold one payment of ${event.price.amount_minor} for the event (the table costs nothing); it holds ${out.map((l) => l.amount_minor).join(', ') || 'none'}`)
    const listed = await w.must<{ accounts: { id: string; balance_minor: number }[] | null }>(o, 'GET', '/v1/money/accounts', undefined, [200], 'the accounts')
    const held = (listed.accounts ?? []).find((a) => a.id === account.id)?.balance_minor
    if (held !== FUND_MINOR - event.price.amount_minor) return fail(`after one booking the agent's account must hold ${FUND_MINOR - event.price.amount_minor}; it holds ${held}`)

    // Another workspace's tester: 404, and the agent's own key: 403.
    for (const path of [`${ws(other)}/plans/${plan.value.id}/bookings`, `${ws(other)}/plans/${plan.value.id}/bookings/${next.id}/tickets/${ticket.id}`]) {
      const r = await w.ask(other.token, 'GET', path, undefined, { Accept: '*/*' })
      if (r.status !== 404) return fail(`another workspace's tester reading this booking at ${path.replace(other.workspaceID, '<theirs>')} must get 404; Lens answered ${r.status}`)
    }
    for (const path of [base, file]) {
      const r = await w.ask(k, 'GET', path, undefined, { Accept: '*/*' })
      if (r.status !== 403) return fail(`the agent's own key reading ${path.endsWith('bookings') ? 'the bookings' : 'the ticket'} must get 403; Lens answered ${r.status}`)
    }
    return { pass: true, detail: `two bookings with their codes, no-store; the next by the plan's times the event with a ${type} ticket (${ticket.size} bytes, nosniff, attachment); ` +
      `the agent's statement one payment of ${event.price.amount_minor} and ${held} left; another workspace 404, the agent's key 403` }
  })
}

interface Kept { id: string; first_name: string; passport?: string; fields: Record<string, string> }

export async function travellerDetailsRun(ctx: ScenarioCtx, deps?: TravelDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, w) => {
    const [owner] = await d.users(1)
    const o = owner.token
    const holds = (text: string) => TYPED.filter((t) => text.includes(t))

    const kept = await addTraveller<Kept>(w, owner, { ...SPECIMEN })
    const masked = (t: Kept | undefined, what: string) => {
      if (!t) throw new Wrong(`${what} must list the traveller just kept; it does not`)
      if (t.passport !== 'Passport on file, ends C3') throw new Wrong(`${what} must say "Passport on file, ends C3"; it says ${JSON.stringify(t.passport)}`)
      const open = Object.entries(t.fields ?? {}).filter(([, v]) => v !== 'On file')
      if (open.length > 0 || !('passport_number' in (t.fields ?? {}))) throw new Wrong(`${what} must show every detail as "On file"; it shows ${JSON.stringify(t.fields)}`)
    }
    masked(kept, 'the answer to keeping them')
    if (holds(w.seen.at(-1)!.body).length > 0) return fail(`the answer to keeping a traveller must be masked; it holds ${holds(w.seen.at(-1)!.body).length} typed details`)
    const list = await w.ask<{ travellers: Kept[] | null }>(o, 'GET', `${ws(owner)}/travellers`)
    if (list.status !== 200) return fail(`the owner reading the travellers must get 200; Lens answered ${list.status}`)
    masked((list.value?.travellers ?? []).find((t) => t.id === kept.id), 'the list')
    if (holds(list.text).length > 0) return fail(`the travellers' list must be masked; it holds ${holds(list.text).length} typed details`)

    // A role session (Approver) is refused every traveller route, and gets none of them.
    const email = `nightly-approver-${randomBytes(4).toString('hex')}@example.test`
    await w.must(o, 'PUT', `${ws(owner)}/roles`, { email, role: 'approver' }, [200], `the owner gives ${email} the Approver role`)
    const role = await d.roleSession(owner, email, 'approver', `e2e-traveller-approver-${owner.workspaceID}`)
    if (!role.token) return fail(`the Approver must be signed in to the account; Lens answered ${role.status} ${role.text.slice(0, 200)}`)
    for (const [method, path, body] of [['GET', `${ws(owner)}/travellers`], ['GET', `${ws(owner)}/traveller-sends`],
      ['POST', `${ws(owner)}/travellers`, { given_names: 'Other', surname: 'Person' }], ['DELETE', `${ws(owner)}/travellers/${kept.id}`]] as const) {
      const r = await w.ask(role.token, method, path, body)
      if (r.status !== 403) return fail(`a role session ${method} ${path.replace(owner.workspaceID, '{ws}')} must be refused 403; Lens answered ${r.status}`)
      if (r.text.includes(kept.id) || r.text.includes(SPECIMEN.given_names) || holds(r.text).length > 0) return fail(`a refused role session must get nothing of the traveller; ${method} answered ${r.text.slice(0, 120)}`)
    }

    // Removed, they are gone.
    const gone = await w.ask(o, 'DELETE', `${ws(owner)}/travellers/${kept.id}`)
    if (gone.status !== 204) return fail(`the owner removing the traveller must get 204; Lens answered ${gone.status}`)
    const after = await w.must<{ travellers: Kept[] | null }>(o, 'GET', `${ws(owner)}/travellers`, undefined, [200], 'the owner reads the travellers again')
    if ((after.travellers ?? []).some((t) => t.id === kept.id)) return fail('a removed traveller must leave the list; it is still on it')

    // Nothing typed in any URL or response header the tester saw.
    const leaks = w.seen.flatMap((s) => [...holds(s.url).map(() => `the URL ${s.url.split('?')[0]}`), ...holds(s.headers).map(() => `a response header of ${s.url.split('?')[0]}`)])
    if (leaks.length > 0) return fail(`no typed detail may appear in a URL or a response header; ${leaks.length} did: ${[...new Set(leaks)].join(', ')}`)
    return { pass: true, detail: `kept masked ("${kept.passport}", ${Object.keys(kept.fields).length} details On file), listed masked; the Approver refused 403 four times with nothing of them; ` +
      `removed and gone; ${w.seen.length} answers with no typed detail in a URL or a header` }
  })
}

/** What a member's token must reach, and what it must be refused (Lens B54.15's MemberRoutes). */
export const MEMBER_READS = ['/agents', '/agents/approvals'] as const
export const OWNER_ONLY = ['/v1/audit/export', '/v1/sessions', '{ws}/api-keys'] as const

export async function memberRoutesRun(ctx: ScenarioCtx, deps?: TravelDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, w) => {
    const [owner] = await d.users(1)
    const agent = await w.must<{ id: string }>(owner.token, 'POST', `${ws(owner)}/agents`, { name: `Nightly Member View ${randomBytes(3).toString('hex')}` }, [200, 201], 'the owner makes an agent')
    const invite = await w.must<{ token?: string }>(owner.token, 'POST', `${ws(owner)}/member-invites`,
      { max_uses: 1, expires_at: new Date(Date.now() + 3_600_000).toISOString() }, [201], 'the owner makes an invite link')
    if (!invite.token) return fail('the invite link must be answered with its token once; it came without one')
    const member = await d.memberToken(owner, invite.token, `e2e-member-${randomBytes(6).toString('hex')}`)
    if (!member.token) return fail(`the invited person must get a member's token for the workspace; Lens answered ${member.status} ${member.text.slice(0, 200)}`)

    const read: string[] = []
    for (const p of MEMBER_READS) {
      const r = await w.ask<{ agents?: { id: string }[] | null }>(member.token, 'GET', `${ws(owner)}${p}`)
      if (r.status !== 200) return fail(`a member must read the workspace's ${p.slice(1)}; Lens answered ${r.status} ${r.text.slice(0, 160)}`)
      if (p === '/agents' && !(r.value?.agents ?? []).some((a) => a.id === agent.id)) return fail("a member reading the workspace's agents must see its agent; it does not")
      read.push(p)
    }
    for (const p of OWNER_ONLY) {
      const path = p.replace('{ws}', ws(owner))
      const r = await w.ask(member.token, 'GET', path)
      if (r.status !== 403) return fail(`a member's token on ${p} must be refused 403; Lens answered ${r.status}`)
    }
    return { pass: true, detail: `a member read ${read.join(' and ')} (its agent listed) and was refused 403 on ${OWNER_ONLY.join(', ')}` }
  })
}

export const bookingTickets = (): Scenario => ({
  id: 'booking-tickets',
  owner: 'talyvor-lens',
  items: ['B69.6', 'B69.8', 'B69.49'],
  feature: 'Tickets and booking codes',
  title: "an agent books a Sandbox event and table for a kept traveller; the owner reads both codes, the next first, and downloads its ticket safely; another workspace 404, the agent's key 403",
  run: (ctx) => bookingTicketsRun(ctx),
})

export const travellerDetails = (): Scenario => ({
  id: 'traveller-details',
  owner: 'talyvor-lens',
  items: ['B69.7', 'B69.49'],
  feature: 'Traveller details',
  title: 'a traveller kept with specimen details is shown masked, refused to a role session, removed on asking, and never in a URL or a header',
  run: (ctx) => travellerDetailsRun(ctx),
})

export const memberRoutes = (): Scenario => ({
  id: 'member-routes',
  owner: 'talyvor-lens',
  items: ['B54.15', 'B69.49'],
  feature: 'Members',
  title: "a member's token reads the workspace's agents and approvals and is refused the audit export, sessions and key list",
  run: (ctx) => memberRoutesRun(ctx),
})
