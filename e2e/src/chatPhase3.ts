// B68.47 — Talyvor Chat Phase 3 (B68.37 to B68.46), three scenarios, each once a run on testers of their own it makes.
//
// The testers are in an encrypted group as the phone makes one (talyvor-mobile src/group-chat.ts), with chatPhase2's
// headless devices built from the phone's own native/mls: three testers who are each other's contacts, the first
// starts the group and is its admin, and every add is a Commit from a device with its Welcome, each device trusting
// the group's devices as Lens lists them (B68.85) before it joins or reads.
//
// group-chat: the admin adds the second tester; the second, a member, tries to add the third and Lens refuses the
//   Commit (403, only an admin adds); the admin adds the third. All three read each other's words through the delivery
//   service and Lens holds ciphertext only. The admin's agent is refused to the second tester (only its owner adds it),
//   then added by its owner (B68.39): the third tester's view of the group shows it as an "AI agent" with its owner's
//   name, and the credential their device trusts for it names the same.
// group-pot: the admin opens the group's pot (B68.41); the second and third testers add £1.50 and £2.50 to it, each
//   signed with their passkey. Each reads their own add as theirs and the other's as not, the admin reads both and what
//   the pot holds, and no one reads a balance. The admin returns the pot: each payer is paid back their part of what is
//   left, rounded down, as one pot_return line on their own statement, and the rest stays in the pot.
// gift-drop: the admin drops £1.00 as three equal shares, signed once (B68.42); nothing moves on the drop. The second
//   and third testers each claim one share once (a second claim is 409, the sender's own claim 403), each a 33p
//   person_payment line on both sides, and the third share with the penny over stays with the sender.
//   A share pays its claimer as pay-a-person finds them (B68.81), so this group's testers are made as people.
//
// Nothing here asks a model; the money is £10.00 of Sandbox money, £4.00 added to a pot and returned, and 66p claimed.

import { randomBytes } from 'node:crypto'
import { fail } from './bank.ts'
import { b64, type ChatDeps, gbpAccount, type Line, play, redact, statement, type Tester, testers, type Traffic, unb64, utf8, Wrong } from './chatPhase2.ts'
import { Op } from './mlsHeadless.ts'
import type { Plan } from './pricing.ts'
import type { Scenario, ScenarioCtx, Verdict } from './scenarios.ts'

const ITEMS = ['B68.37', 'B68.39', 'B68.41', 'B68.42', 'B68.47'] as const
/** Lens's ChatAgentLabel: what every member is shown an agent as. */
export const AGENT_LABEL = 'AI agent'
const FUND_MINOR = 500
const ADDS = [150, 250] as const
const GIFT_MINOR = 100
const GIFT_SHARES = 3
/** A group's pot is a private Room: Studio allows none, Company ten (Lens rooms_plan_limits). */
const POT_PLAN: Plan = 'business_company'

interface GroupDevice { device_id: string; person: string | null; agent: { id: string } | null; credential: string; signature_key: string }
interface GroupPerson { person: string | null; name?: string; role: string; agent?: { id: string; name: string; label: string; owner: string | null; owner_name: string } }

/** `x` asks `y`, and `y` accepts: each is the other's contact. */
async function befriend(x: Tester, y: Tester) {
  await x.must('POST', '/v1/chat/contacts', { person: y.id }, [200, 201], `${x.name} asks ${y.name}`)
  await y.must('POST', `/v1/chat/contacts/${x.id}/accept`, {}, [200, 201], `${y.name} accepts ${x.name}`)
}

/** Every live device of the group as Lens lists it, trusted on `x`'s device: what each answers as its identity. */
async function trustGroup(x: Tester, group: Uint8Array): Promise<{ device: GroupDevice; identity: Uint8Array }[]> {
  const got = await x.must<{ devices: GroupDevice[] | null }>('GET', `/v1/chat/groups/${b64(group)}/devices?device_id=${encodeURIComponent(x.deviceID)}`,
    undefined, [200], `${x.name} reads the group's devices`)
  const out: { device: GroupDevice; identity: Uint8Array }[] = []
  for (const d of got.devices ?? []) {
    if (d.device_id === x.deviceID) continue
    const [identity] = await x.device().call(Op.trust, [unb64(d.credential), unb64(d.signature_key)])
    out.push({ device: d, identity })
  }
  return out
}

/** One key package of `of`'s one device, claimed and trusted by `by`'s device. */
async function claimPackage(by: Tester, of: Tester): Promise<Uint8Array> {
  const claimed = await by.must<{ devices: { credential: string; signature_key: string; key_package?: string }[] | null }>('POST',
    `/v1/chat/people/${of.id}/key-packages/claim`, {}, [200], `${by.name} claims ${of.name}'s key packages`)
  const packages: Uint8Array[] = []
  for (const d of claimed.devices ?? []) {
    if (!d.key_package) continue
    await by.device().call(Op.trust, [unb64(d.credential), unb64(d.signature_key)])
    packages.push(unb64(d.key_package))
  }
  if (packages.length !== 1) throw new Wrong(`${of.name} has one device, so the claim must hand out one key package; it handed out ${packages.length}`)
  return packages[0]
}

/** `by`'s device adds the key package to the group: its Commit and Welcome to Lens. Answers Lens's status and words. */
export async function commitAdd(by: Tester, group: Uint8Array, keyPackage: Uint8Array): Promise<{ status: number; text: string }> {
  const [commit, welcome] = await by.device().call(Op.addMembers, [group, keyPackage])
  const r = await by.ask('POST', `/v1/chat/groups/${b64(group)}/messages`, { device_id: by.deviceID, message: b64(commit), welcome: b64(welcome) })
  await by.device().call(r.status === 201 ? Op.mergePendingCommit : Op.discardPendingCommit, [group])
  return r
}

/** `x`'s device trusts the group's devices and joins it from the Welcome Lens kept for it. */
async function join(x: Tester, group: Uint8Array) {
  await trustGroup(x, group)
  const w = await x.must<{ welcomes: { welcome: string }[] | null }>('GET', `/v1/chat/devices/${x.deviceID}/welcomes?after=0`, undefined, [200], `${x.name}'s device reads its invitations`)
  for (const y of w.welcomes ?? []) {
    const got = await x.device().call(Op.join, [unb64(y.welcome)]).catch(() => null)
    if (got && b64(got[0]) === b64(group)) return
  }
  throw new Wrong(`${x.name}'s device must join the group from the Welcome Lens kept for it; none of its ${w.welcomes?.length ?? 0} joined it`)
}

/** What `x`'s device opens of the group now, its devices trusted first so it can take each Commit. */
async function readGroup(x: Tester, group: Uint8Array) {
  await trustGroup(x, group)
  return x.read(group)
}

interface Group { a: Tester; b: Tester; c: Tester; group: Uint8Array; memberAdd?: { status: number; text: string } }

/**
 * Three testers, each other's contacts, each with a device, in a group `a` made and is the admin of. With `memberTries`,
 * `b` (a member by then) first commits an add of `c` and Lens's answer to it is kept.
 */
async function threeInAGroup(deps: ChatDeps, t: Traffic, memberTries: boolean, plan?: Plan, person?: boolean): Promise<Group> {
  const [a, b, c] = await testers(deps, t, 3, 0, plan, person)
  await befriend(a, b)
  await befriend(a, c)
  await befriend(b, c)
  for (const x of [a, b, c]) await x.turnOnChats(deps.device)
  const [group] = await a.device().call(Op.createGroup, [])
  await a.must('POST', '/v1/chat/groups', { device_id: a.deviceID, group_id: b64(group) }, [200, 201], `${a.name} starts the group`)
  const added = await commitAdd(a, group, await claimPackage(a, b))
  if (added.status !== 201) throw new Wrong(`${a.name}, the group's admin, adds ${b.name}: Lens answered ${added.status} ${redact(added.text).slice(0, 300)}`)
  await join(b, group)
  const memberAdd = memberTries ? await commitAdd(b, group, await claimPackage(b, c)) : undefined
  const again = await commitAdd(a, group, await claimPackage(a, c))
  if (again.status !== 201) throw new Wrong(`${a.name}, the group's admin, adds ${c.name}: Lens answered ${again.status} ${redact(again.text).slice(0, 300)}`)
  await join(c, group)
  return { a, b, c, group, memberAdd }
}

async function inAGroup(ctx: ScenarioCtx, deps: ChatDeps | undefined, memberTries: boolean, go: (g: Group, t: Traffic, d: ChatDeps) => Promise<Verdict>, plan?: Plan, person?: boolean) {
  return play(ctx, deps, async (d, t) => {
    const g = await threeInAGroup(d, t, memberTries, plan, person)
    try {
      return await go(g, t, d)
    } finally {
      for (const x of [g.a, g.b, g.c]) x.close()
    }
  })
}

export async function groupChatRun(ctx: ScenarioCtx, deps?: ChatDeps): Promise<Verdict> {
  return inAGroup(ctx, deps, true, async ({ a, b, c, group, memberAdd }, t) => {
    if (memberAdd?.status !== 403 || !/admin/i.test(memberAdd.text)) {
      return fail(`only an admin adds: ${b.name}, a member, committing an add of ${c.name} must be 403 naming admins; Lens answered ${memberAdd?.status} ${redact(memberAdd?.text ?? '').slice(0, 200)}`)
    }
    const hello = `Nightly group hello ${randomBytes(8).toString('hex')}`
    const back = `Nightly group answer ${randomBytes(8).toString('hex')}`
    await a.say(group, { t: 'text', words: hello })
    for (const x of [b, c]) {
      if (!(await readGroup(x, group)).some((m) => m.said.t === 'text' && m.said.words === hello && m.sender === b64(a.identity))) {
        return fail(`${x.name}'s device must open ${a.name}'s words in the group from Lens`)
      }
    }
    await c.say(group, { t: 'text', words: back })
    for (const x of [a, b]) {
      if (!(await readGroup(x, group)).some((m) => m.said.t === 'text' && m.said.words === back && m.sender === b64(c.identity))) {
        return fail(`${x.name}'s device must open ${c.name}'s answer in the group from Lens`)
      }
    }

    const agent = await a.must<{ id: string; name: string }>('POST', '/v1/workspaces/{ws}/agents', { name: `Nightly group agent ${randomBytes(3).toString('hex')}` }, [200, 201], `${a.name} makes an agent`)
    const stranger = await b.ask('POST', `/v1/chat/groups/${b64(group)}/agents`, { device_id: b.deviceID, agent_id: agent.id })
    if (stranger.status !== 403 && stranger.status !== 404) return fail(`only an agent's owner adds it: ${b.name} adding ${a.name}'s agent must be refused; Lens answered ${stranger.status}`)
    const ready = await a.must<{ credential: string; signature_key: string; key_package: string; agent: { id: string } }>('POST', `/v1/chat/groups/${b64(group)}/agents`,
      { device_id: a.deviceID, agent_id: agent.id }, [201], `${a.name} makes their agent ready to add`)
    await a.device().call(Op.trust, [unb64(ready.credential), unb64(ready.signature_key)])
    const added = await commitAdd(a, group, unb64(ready.key_package))
    if (added.status !== 201) return fail(`${a.name}'s device adding their own agent must be taken; Lens answered ${added.status} ${redact(added.text).slice(0, 200)}`)

    const seen = await c.must<{ people: GroupPerson[] | null }>('GET', `/v1/chat/groups/${b64(group)}?device_id=${encodeURIComponent(c.deviceID)}`, undefined, [200], `${c.name} reads the group`)
    const people = seen.people ?? []
    const shown = people.find((p) => p.agent?.id === agent.id)
    if (shown?.agent?.label !== AGENT_LABEL || shown.agent.owner !== a.id || shown.agent.owner_name !== a.name || shown.role !== 'member' || shown.person !== null) {
      return fail(`${c.name} must see ${a.name}'s agent as a member labelled "${AGENT_LABEL}" with its owner ${a.name}; Lens shows ${JSON.stringify(shown ?? null)}`)
    }
    const roles = Object.fromEntries(people.filter((p) => p.person).map((p) => [p.person, p.role]))
    if (roles[a.id] !== 'admin' || roles[b.id] !== 'member' || roles[c.id] !== 'member') {
      return fail(`${a.name} made the group and is its one admin, ${b.name} and ${c.name} members; Lens shows ${JSON.stringify(roles)}`)
    }
    const theAgent = (await trustGroup(c, group)).find((d) => d.device.agent?.id === agent.id)
    const said = theAgent ? Buffer.from(theAgent.identity).toString('utf8') : ''
    if (!said.includes(`"label":"${AGENT_LABEL}"`) || !said.includes(JSON.stringify(a.name))) {
      return fail(`the credential ${c.name}'s device trusts for the agent must name it "${AGENT_LABEL}" and its owner ${a.name}; it names ${theAgent ? JSON.stringify(said.slice(0, 200)) : 'no agent device'}`)
    }

    const leaked = t.leaked({ [`${a.name}'s words`]: utf8(hello), [`${c.name}'s words`]: utf8(back) })
    if (leaked.length > 0) return fail(`Lens must hold ciphertext only; ${leaked.join(', ')} went to or came from Lens readable`)
    return { pass: true, detail: `${a.name} made a group and added ${b.name} and ${c.name}; ${b.name}'s add was ${memberAdd.status}; all three read each other through ${t.bodies.length} bodies holding no words; ${b.name} adding ${a.name}'s agent was ${stranger.status}, and its owner's add shows it to ${c.name} as "${AGENT_LABEL}" of ${a.name}` }
  })
}

interface PotShare { kind: string; mine: boolean; amount_minor: number; entry_id: string }
interface PotView { pot: { room_id: string }; held: { test_minor: number; live_minor: number }; shares: PotShare[] | null }

export async function groupPotRun(ctx: ScenarioCtx, deps?: ChatDeps): Promise<Verdict> {
  return inAGroup(ctx, deps, false, async ({ a, b, c, group }) => {
    // The pot's wallet holds pounds: its owner accepts the accounts' terms as opening an account of their own does.
    await gbpAccount(a, 0)
    const opened = await a.must<{ room_id: string; split_line: string }>('POST', `/v1/chat/groups/${b64(group)}/pot`,
      { title: 'Nightly pot', currency: 'GBP', goal_minor: 1000, split: 'equal' }, [201], `${a.name}, the group's admin, opens its pot`)
    const room = opened.room_id
    const payers = [b, c]
    const accounts: string[] = []
    const entries: string[] = []
    for (const [i, x] of payers.entries()) {
      accounts.push(await gbpAccount(x, FUND_MINOR))
      const add = { amount_minor: ADDS[i], currency: 'GBP', account_id: accounts[i], note: 'Nightly pot add', idempotency_key: `e2e-${randomBytes(8).toString('hex')}` }
      const ch = await x.must<{ challenge: string }>('POST', `/v1/rooms/${room}/pot/add/challenge`, add, [200, 201], `${x.name} asks to add to the pot`)
      const paid = await x.must<{ payment: { id: string; amount_minor: number } }>('POST', `/v1/rooms/${room}/pot/add`, { ...add, assertion: x.signPasskey(ch.challenge) },
        [201], `${x.name} adds £${ADDS[i] / 100} to the pot, signed`)
      if (paid.payment?.amount_minor !== ADDS[i]) return fail(`${x.name}'s add is ${ADDS[i]}; Lens recorded ${JSON.stringify(paid.payment)}`)
      entries.push(paid.payment.id)
    }

    const total = ADDS[0] + ADDS[1]
    for (const [i, x] of payers.entries()) {
      const r = await x.ask<PotView>('GET', `/v1/rooms/${room}/pot`)
      if (r.status !== 200 || !r.value) return fail(`${x.name} reads the pot: Lens answered ${r.status}`)
      if (/balance/i.test(r.text)) return fail(`a member of the group reads who added what, never a balance; ${x.name}'s read of the pot holds one`)
      const adds = (r.value.shares ?? []).filter((s) => s.kind === 'add')
      const mine = adds.filter((s) => s.mine)
      const other = adds.filter((s) => !s.mine)
      if (mine.length !== 1 || mine[0].amount_minor !== ADDS[i] || mine[0].entry_id !== entries[i] || other.length !== 1 || other[0].amount_minor !== ADDS[1 - i]) {
        return fail(`each share is tied to its payer: ${x.name} must read one add of ${ADDS[i]} as theirs (entry ${entries[i]}) and one of ${ADDS[1 - i]} as not; Lens shows ${JSON.stringify(adds)}`)
      }
    }
    const before = await a.must<PotView>('GET', `/v1/rooms/${room}/pot`, undefined, [200], `${a.name} reads the pot`)
    const held = before.held.test_minor + before.held.live_minor
    const owners = (before.shares ?? []).filter((s) => s.kind === 'add')
    if (held !== total || owners.length !== 2 || owners.some((s) => s.mine)) {
      return fail(`the pot's owner reads both adds, neither theirs, and the pot holding ${total}; Lens shows ${held} and ${JSON.stringify(owners)}`)
    }
    for (const [i, x] of payers.entries()) {
      const st = await statement(x, accounts[i])
      const out = st.lines.filter((l) => l.entry_id === entries[i])
      if (out.length !== 1 || out[0].amount_minor !== -ADDS[i] || st.holds !== FUND_MINOR - ADDS[i]) {
        return fail(`${x.name}'s add is one line of −${ADDS[i]} on their statement, leaving ${FUND_MINOR - ADDS[i]}; it holds ${JSON.stringify(out)} and the account ${st.holds}`)
      }
    }

    const back = await a.must<{ returned: { kind: string; amount_minor: number; entry_id: string }[] | null; remainder: { test_minor: number; live_minor: number } }>('POST',
      `/v1/rooms/${room}/pot/return`, { close: true, idempotency_key: `e2e-${randomBytes(8).toString('hex')}` }, [200], `${a.name} returns the pot`)
    const owed = ADDS.map((x) => Math.floor((held * x) / total))
    const lines: Line[] = []
    for (const [i, x] of payers.entries()) {
      const st = await statement(x, accounts[i])
      const got = st.lines.filter((l) => l.kind === 'pot_return')
      if (got.length !== 1 || got[0].amount_minor !== owed[i] || !(back.returned ?? []).some((r) => r.entry_id === got[0].entry_id && r.amount_minor === owed[i])) {
        return fail(`the return pays ${x.name} back their part rounded down, ${owed[i]}, as one pot_return line; their statement holds ${JSON.stringify(got)}, Lens returned ${JSON.stringify(back.returned)}`)
      }
      if (st.holds !== FUND_MINOR - ADDS[i] + owed[i]) return fail(`after the return ${x.name}'s account must hold ${FUND_MINOR - ADDS[i] + owed[i]}; it holds ${st.holds}`)
      lines.push(got[0])
    }
    const left = back.remainder.test_minor + back.remainder.live_minor
    if (left !== held - owed[0] - owed[1]) return fail(`what no one's share pays back stays in the pot: ${held - owed[0] - owed[1]}; Lens says ${left}`)
    return { pass: true, detail: `${a.name} opened the group's pot ("${opened.split_line}"); ${b.name} added ${ADDS[0]} and ${c.name} ${ADDS[1]}, each signed and read as their own; the return paid back ${lines.map((l) => l.amount_minor).join(' and ')} as pot_return lines, ${left} left in the pot` }
  }, POT_PLAN)
}

interface Gift { id: string; share_minor: number; shares: number; shares_left: number; may_claim: boolean; mine: boolean }

export async function giftDropRun(ctx: ScenarioCtx, deps?: ChatDeps): Promise<Verdict> {
  return inAGroup(ctx, deps, false, async ({ a, b, c, group }) => {
    const from = await gbpAccount(a, FUND_MINOR)
    const into = [await gbpAccount(b, 0), await gbpAccount(c, 0)]
    const expires = new Date(Math.floor(Date.now() / 1000) * 1000 + 3_600_000).toISOString().replace('.000Z', 'Z')
    const draft = { total_minor: GIFT_MINOR, currency: 'GBP', shares: GIFT_SHARES, expires_at: expires, account_id: from, note: 'Nightly gift', idempotency_key: `e2e-${randomBytes(8).toString('hex')}` }
    const ch = await a.must<{ challenge: string }>('POST', `/v1/chat/groups/${b64(group)}/gifts/challenge`, draft, [200, 201], `${a.name} asks to drop a gift`)
    const drop = await a.must<Gift>('POST', `/v1/chat/groups/${b64(group)}/gifts`, { ...draft, assertion: a.signPasskey(ch.challenge) }, [201], `${a.name} drops £1.00 in three shares, signed`)
    const share = Math.floor(GIFT_MINOR / GIFT_SHARES)
    if (drop.shares !== GIFT_SHARES || drop.share_minor !== share || drop.shares_left !== GIFT_SHARES) {
      return fail(`a drop of ${GIFT_MINOR} in ${GIFT_SHARES} equal shares is ${GIFT_SHARES} of ${share}, all left; Lens recorded ${JSON.stringify(drop)}`)
    }
    if ((await statement(a, from)).holds !== FUND_MINOR) return fail(`nothing moves on the drop: ${a.name}'s account must still hold ${FUND_MINOR}`)
    await a.say(group, { t: 'gift', drop: drop.id, words: 'Nightly gift' })

    const claims: { entry_id: string; amount_minor: number }[] = []
    for (const x of [b, c]) {
      const told = (await readGroup(x, group)).find((m) => m.said.t === 'gift')
      if (told?.said.drop !== drop.id) return fail(`${x.name}'s device must open ${a.name}'s message naming the drop ${drop.id}; it opened ${JSON.stringify(told?.said)}`)
      const card = await x.must<Gift>('GET', `/v1/chat/gifts/${drop.id}`, undefined, [200], `${x.name} reads the drop`)
      if (!card.may_claim || card.mine) return fail(`${x.name} is in the group and has not claimed, so may claim; Lens's card says ${JSON.stringify(card)}`)
      const got = await x.must<{ claim: { entry_id: string; amount_minor: number } }>('POST', `/v1/chat/gifts/${drop.id}/claim`, {}, [201], `${x.name} claims a share`)
      if (got.claim?.amount_minor !== share) return fail(`${x.name}'s share is ${share}; Lens paid ${JSON.stringify(got.claim)}`)
      claims.push(got.claim)
    }
    const twice = await b.ask('POST', `/v1/chat/gifts/${drop.id}/claim`, {})
    const own = await a.ask('POST', `/v1/chat/gifts/${drop.id}/claim`, {})
    if (twice.status !== 409 || own.status !== 403) {
      return fail(`each share is claimed once and never by its sender: ${b.name} again must be 409 and ${a.name}'s own 403; Lens answered ${twice.status} and ${own.status}`)
    }

    const sender = await statement(a, from)
    for (const [i, x] of [b, c].entries()) {
      const payee = await statement(x, into[i])
      const inn = payee.lines.filter((l) => l.entry_id === claims[i].entry_id && l.kind === 'person_payment')
      const out = sender.lines.filter((l) => l.entry_id === claims[i].entry_id && l.kind === 'person_payment')
      if (inn.length !== 1 || inn[0].amount_minor !== share || out.length !== 1 || out[0].amount_minor !== -share || payee.holds !== share) {
        return fail(`${x.name}'s claim is one person_payment line of +${share} on their statement and −${share} on ${a.name}'s; they hold ${JSON.stringify(inn)} and ${JSON.stringify(out)}, ${x.name}'s account ${payee.holds}`)
      }
    }
    const kept = FUND_MINOR - 2 * share
    const after = await a.must<Gift>('GET', `/v1/chat/gifts/${drop.id}`, undefined, [200], `${a.name} reads the drop`)
    if (sender.holds !== kept || sender.lines.filter((l) => l.kind === 'person_payment').length !== 2 || after.shares_left !== 1) {
      return fail(`the share no one claimed, and the penny over, stay with ${a.name}: their account must hold ${kept} after two claims, with one share left; it holds ${sender.holds}, ${after.shares_left} left`)
    }
    return { pass: true, detail: `${a.name} dropped ${GIFT_MINOR} in ${GIFT_SHARES} shares of ${share}, signed, with nothing moved; ${b.name} and ${c.name} each claimed once (again 409, the sender's own 403), each one person_payment line on both sides; ${a.name} keeps ${kept} with one share left` }
  }, undefined, true)
}

const scenario = (id: string, title: string, run: (ctx: ScenarioCtx) => Promise<Verdict>): Scenario => ({
  id, owner: 'talyvor-lens', items: ITEMS, feature: 'Talyvor Chat', title, run,
})

export const groupChat = (): Scenario => scenario('group-chat',
  "three testers in an encrypted group with an admin: a member's add is refused, and an agent added by its owner shows as an AI agent", (ctx) => groupChatRun(ctx))
export const groupPot = (): Scenario => scenario('group-pot',
  "two testers add to a group's pot, each share tied to its payer; a return pays each back their part rounded down", (ctx) => groupPotRun(ctx))
export const giftDrop = (): Scenario => scenario('gift-drop',
  'a gift dropped in three equal shares is claimed once each; the share no one claimed stays with its sender', (ctx) => giftDropRun(ctx))
