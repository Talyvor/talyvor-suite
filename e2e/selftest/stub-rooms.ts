// B32.53 — Lens's rooms (B32.28–B32.29) in the stub Lens, as Chat's rail, the rooms directory, a new room and a
// room's first screen read and write them:
//
//   GET  /v1/rooms?topic=              {rooms, joined, invited, limits}
//   POST /v1/workspaces/{ws}/rooms     a room the workspace owns, the workspace its first member; past
//                                      rooms_plan_limits 402 with Lens's sentence
//   GET  /v1/rooms/{id}                the room, its terms, its members and the caller's membership; a private room
//                                      is 404 to anyone not in it
//   POST /v1/rooms/{id}/join           {terms_version}: joined, on the room's current terms (409 otherwise)
//
// STUB_BREAK=rooms opens a room without making its owner a member — so it is in nobody's rooms.
//
// B32.54 — and the room screen's reads and writes (Lens B32.30–B32.32), for a member of the room:
//
//   GET  /v1/rooms/{id}/messages            {messages, more, events_cursor}, oldest first
//   POST /v1/rooms/{id}/messages            {body}: the message, and a message.posted event
//   GET  /v1/rooms/{id}/events?after=       Server-Sent Events after the cursor (or Last-Event-ID), read twice a second
//   GET  /v1/rooms/{id}/contributions       {contributions}, newest first, each with its tally and the caller's vote
//   POST /v1/rooms/{id}/contributions       a contribution, and its contribution message
//   POST /v1/rooms/{id}/contributions/{c}/fork   the caller's contribution forked from c
//   PUT  /v1/rooms/{id}/contributions/{c}/vote   {value: 1 or -1}, the latest counting
//
// STUB_BREAK=room-stream answers the event stream with nothing — so a message posted elsewhere never reaches the screen.
//
// B32.55 — and room settings (Lens B32.28, B32.29, B32.32, B32.35), for the room's owner or an editor:
//
//   PATCH  /v1/rooms/{id}/members/{ws}          {role | may_spend | remove}; a viewer is never given may_spend
//   GET    /v1/rooms/{id}/invites               {invites}, never a token; POST {max_uses, expires_at} makes a link,
//   DELETE /v1/rooms/{id}/invites/{iid}         its token in that answer only; DELETE revokes it
//   GET    /v1/room-invites/{token}             what a live link opens; 404 once revoked, expired or used up
//   POST   /v1/room-invites/{token}/join        {terms_version}: joined through the link, which counts the use
//   GET    /v1/rooms/{id}/prizes                {prizes}; POST {title, criteria, amount_usd_micros, deadline}, the owner's,
//                                               refused 403 above what the budget has left less the open prizes
//   GET    /v1/workspaces/{ws}/agents/{wallet}/rules   the room wallet's rules; PUT refuses a monthly limit above the
//                                               owner's plan's room_budget_max_usd (or none) 402 naming rooms_plan_limits
//
// B32.91 — and room safety (Lens B32.52), for the moderation scenario:
//
//   POST   /v1/rooms/{id}/reports                 {reason, details}: 201; a public room reported by HIDE_AT workspaces
//   POST   /v1/rooms/{id}/messages/{m}/reports    leaves GET /v1/rooms and reads under_review until the operator reviews it
//   PATCH  /v1/rooms/{id}/members/{ws}            {banned: true|false}: a banned member is removed, its post and join 403
//   POST   /v1/rooms/{id}/runs                    {target, pay}: a run paid by the room is a line on the room wallet's
//   GET    /v1/workspaces/{ws}/agents/{wallet}/statement   statement; a closed room's run, post and join are 409
//   GET    /v1/admin/rooms/reports                the moderator key: the queue, with hide_at
//   POST   /v1/admin/rooms/{id}/moderate          {action: keep|close, reason}: its operator_audit row in the answer
//   GET    /v1/admin/operator-audit               403 to a moderator key, as Lens answers it
//
// STUB_BREAK=room-reports keeps a reported room listed; room-ban lets a banned member post; room-close refuses a closed
// room's run and spends its wallet anyway — each of them a defect the scenario must FAIL on.
//
// B28.295 — and the room screens' last routes (Lens B32.28, B32.29, B32.31, B32.33):
//
//   PUT    /v1/rooms/{id}/terms                 {split_rule, remix_share_bps, default_price_usd_micros, spend_policy}, the
//                                               owner's: the next version
//   GET    /v1/rooms/{id}/contributions/{c}     one, for a member
//   PATCH  /v1/rooms/{id}/contributions/{c}     {status: accepted or rejected}, by the owner or an editor
//   POST   /v1/rooms/{id}/runs                  a prompt run without a variable its template names is 400 naming it, and
//                                               moves nothing
//
// STUB_BREAK=room-invite-uses lets a one-use link admit again after its use; room-decide answers Accept and changes
// nothing; room-run-variables runs a prompt without its variable, on the room's wallet — each a defect room-invite-screen
// or room-decide-run must FAIL on.
//
// B32.83 — and a message's scan, edit, delete and the minute's limit (Lens B32.30):
//
//   POST   /v1/rooms/{id}/messages        in a public room a message carrying an AWS access key is 422 naming
//                                         aws_access_key, and stored nowhere; a member's 21st text message in a minute
//                                         is 429 naming LENS_ROOM_MESSAGES_PER_MINUTE, with Retry-After
//   PATCH  /v1/rooms/{id}/messages/{m}    {body}: its author's edit, and a message.edited event
//   DELETE /v1/rooms/{id}/messages/{m}    its author, or the room's owner or an editor: an empty tombstone, deleted by
//                                         the caller, and a message.deleted event
//
// STUB_BREAK=room-secret stores a public room's message carrying a key — a defect room-messages must FAIL on.
//
// B17.606 — STUB_ROOM_MESSAGES=off answers as Lens does while LENS_ROOM_MESSAGES is off (B68.12): a post, edit or delete
// is 403 {"code":"ROOM_MESSAGES_LATER","error":"Messages in Rooms come with encrypted groups."}, a read is an empty page,
// the stream sends nothing, room_post is refused with those words and room_messages is empty, and the room's AI reads no
// messages. Messages Lens writes itself (runs, prizes, contributions) are still kept, unread.
//
// B32.84 — and a contribution's listing and a fork's lineage (Lens B32.31), as room-contributions reads them:
//
//   GET    /v1/marketplace/listings/{l}          a contribution's listing with its artifact and one per_use offer, at the
//                                                price it named or the room's default, to its author and the room's
//                                                members; 404 to anyone else
//   GET    /v1/marketplace/listings/{l}/lineage  a fork's one room_fork edge to the version it forked, at the room's
//                                                remix share
//
// STUB_BREAK=room-fork-lineage records a fork's edge as a remix at the original's own remix share (0) — a defect
// room-contributions must FAIL on.
//
// B32.85 — and the room's wallet (Lens B32.32), as room-wallet reads it:
//
//   POST   /v1/workspaces/{ws}/rooms                    opens the room's wallet in the stub's Bank (setRoomWallets): an
//                                                       agent of kind room named "Room: <title>", with one key nobody holds
//   GET    /v1/rooms/{id}                               the wallet's balance, and may_spend: the owner, or under
//                                                       members_with_spend a member given may_spend; why_not otherwise
//   GET    /v1/workspaces/{ws}/agents/{wallet}/rules/history   a version for each rules saved, newest first
//
// STUB_BREAK=room-budget-saved answers a monthly limit above the plan's 402, and saves it anyway — a defect room-wallet
// must FAIL on.
//
// B32.86 — and runs in a room (Lens B32.33), as room-runs makes them:
//
//   POST   /v1/rooms/{id}/runs   {target, variables, pay}: paid room — by the owner, or a member given may_spend — a
//                                contribution's use is on the owner's bill with the room's wallet its agent, judged against
//                                the wallet's monthly limit (403 naming it past it); paid self it is on the member's bill;
//                                either way the room gets a run message whose refs name the use, the charge and the payer
//   POST   /v1/rooms/{id}/ask    {question, model, pay}: the room's AI answers, and the room gets a run message carrying
//                                the question and the answer
//
// STUB_BREAK=room-run-limit refuses a run past the wallet's monthly limit with 403, and bills it anyway — a defect
// room-runs must FAIL on.
//
// B32.87 — and a room's prizes (Lens B32.35), as room-prizes posts, awards and closes them:
//
//   POST   /v1/rooms/{id}/prizes                {title, criteria, amount_usd_micros, deadline}: the owner's, refused 403
//                                               above what the wallet's monthly limit has left less the open prizes;
//                                               201 with the prize and the prize message the room got
//   GET    /v1/rooms/{id}/prizes                {prizes}, once those past their deadline are closed, each with its message
//   POST   /v1/rooms/{id}/prizes/{p}/award      {contribution_id}: the owner buys it at the prize's amount — one billed use
//                                               on its bill, the room's wallet its agent, and a perpetual commercial
//                                               licence — and the room is told; a prize closed at its deadline is 409
//
// STUB_BREAK=room-prize-closed-billed answers the award of a prize closed at its deadline 409, and bills it anyway — a
// defect room-prizes must FAIL on.
//
// B32.88 — and an agent in a room over MCP (Lens B32.36), as room-agent-mcp calls the room_* tools on its own key
// (roomAgentTool, from stub-bank.ts's /mcp): room_join as its owner's member, room_messages, room_post (the message
// carries the agent's id and name), room_propose, room_vote and room_run — paid self it is its owner's use with the agent
// as its agent, judged by the agent's own rules; paid room only for an owner given may_spend. Every call is logged,
// refused ones too, and an agent makes at most LENS_ROOM_MESSAGES_PER_MINUTE of them a minute.
//
// STUB_BREAK=room-agent-over-billed refuses a run above the agent's limit per request, and bills it anyway; and
// STUB_BREAK=room-agent-unlogged logs no refused call — defects room-agent-mcp must FAIL on.
//
// B41.148 — and a room's owner changing (Lens B41.148), as room-takeover makes it:
//
//   POST   /v1/rooms/{id}/owner           {workspace_id}: the owner hands the room to a member that is not a viewer; it
//                                         stays as an editor, and nobody keeps may_spend
//   GET    /v1/rooms/{id}/takeover        the owner, its last activity and when notice can be given, 60 days on
//   POST   /v1/rooms/{id}/takeover        409 before those 60 days; DELETE, PUT …/takeover/vote and POST …/fork 409
//                                         without an unanswered notice
//
// STUB_BREAK=room-owner makes the member the owner and leaves the room's owner_workspace_id the old one — a defect
// room-takeover must FAIL on.
//
// B41.141 — and shared ownership, intent only, as room-shared-ownership reads it:
//
//   GET /v1/rooms/{id}/shared-ownership   to a member: {room_id, enabled, pool_bps, notice}; 404 to anyone else
//   PUT /v1/rooms/{id}/shared-ownership   {enabled, pool_bps}: the owner only, 403 to another member; pool_bps
//                                         1000–5000, 2500 left out
//
// Every stub workspace is synthetic, so room_equity's gate is always open here. STUB_BREAK=room-ownership lets any
// member set it — a defect room-shared-ownership must FAIL on.
//
// B41.142 — and the rate card, as room-rate-card reads it, behind the same gate:
//
//   GET /v1/rooms/{id}/rate-card                 to a member: {room_id, pool_points, item_cap_points, sizes}; 404 to anyone else
//   PUT /v1/rooms/{id}/rate-card                 {pool_points, sizes: [{size, hours, points_per_hour}]}: the owner only; a size
//                                                worth more than 5% of the pool is 400
//   PUT /v1/rooms/{id}/contributions/{c}/size    {size}: its author once, or the owner or an editor; fixes the size's points on
//                                                it, and a raise once it is decided is 409
//
// STUB_BREAK=room-rate-raise lets a decided contribution's points be raised — a defect room-rate-card must FAIL on.
//
// B41.143 — and the points ledger, as room-points reads it, behind the same gate:
//
//   GET /v1/rooms/{id}/points   to a member: {room_id, total_points, holders, entries}, newest first; 404 to anyone else
//   GET /v1/rooms/{id}/leaderboard   B41.145, to a member: {enabled, pool_bps, total_points, rows, note, notice}
//
// Accepting a sized contribution writes its author an accepted row of size × quality (its reviewers' median, B40.23; 1.0
// before both score) × survival 100%; a fork passes the room's remix share of it to its original's author; rejecting it
// once accepted writes a withdrawn row. The leaderboard splits 10,000 bps between the identity-checked holders by largest
// remainder, as Lens poolShares does.
// STUB_BREAK=room-points-remix credits a fork's original nothing — a defect room-points must FAIL on;
// room-leaderboard-holder leaves the leaderboard's last holder off — another; room-points-quality writes 1.0 whatever the
// reviewers scored — a defect room-contribution-record must FAIL on.
//
// B41.146 — and the Gate tracker, behind the same gate:
//
//   GET /v1/rooms/{id}/gate               to a member: {thresholds, shipped, used, paid, met, notice}; nobody in a stub room
//                                         has been active 6 weeks, and Shipped and Paid need a published build
//   PUT /v1/rooms/{id}/gate-thresholds    the owner raises a threshold; 409 to a lower one. STUB_BREAK=room-gate-lower
//                                         saves the lower one — a defect room-points must FAIL on.
//
// B41.144 — and a contribution's two reviewers, as room-reviews reads them, behind the same gate:
//
//   GET  /v1/rooms/{id}/contributions/{c}/reviews     to a member: {contribution_id, quality_bps, reviews}
//   POST /v1/rooms/{id}/contributions/{c}/reviewers   any member: fills the empty seats at random with plain members, never
//                                                     the author; whatever the body says
//   PUT  /v1/rooms/{id}/contributions/{c}/review      {score_bps}: a seated reviewer, 5000–15000; 403 to anyone else; once
//                                                     both scored, quality_bps is their median
//
// STUB_BREAK=room-review-pick seats the workspace the body names — a defect room-reviews must FAIL on.
//
// B41.150 — and the contributor agreement, as room-points reads it, behind the same gate:
//
//   GET  /v1/rooms/{id}/agreement   to a member: {room_id, version, draft, marked, text, text_sha256, signature}
//   POST /v1/rooms/{id}/agreement   {version, signed_name}: 201, or 200 with the signature already kept; 409 for any other
//                                   version, 400 for a blank name
//
// A workspace that has not signed earns no points row; withdrawals still take points back. STUB_BREAK=room-agreement-unsigned
// counts its points anyway — a defect room-points must FAIL on.
//
// B41.147 — and objections to the frozen leaderboard, as room-objections makes them, behind the same gate:
//
//   POST /v1/rooms/{id}/leaderboard/freeze        the owner, once: a 14-day objection window
//   GET  /v1/rooms/{id}/objections                to a member: {frozen_at, objections_close_at, rules, objections}
//   POST /v1/rooms/{id}/objections                {contribution_id, points, reason}: in the window, once each, never the
//                                                 author or one linked to it; three plain members linked neither to the
//                                                 objector, the author nor each other (a shared card, from the Bank's trust
//                                                 desk) are drawn at random, or 409
//   PUT  /v1/rooms/{id}/objections/{o}/vote       {uphold}: a panelist; two votes the same way decide it, and upheld it
//                                                 writes an objection row
//
// STUB_BREAK=room-objection-linked draws the panel ignoring shared cards; room-objection-unwritten upholds an objection
// without writing its row — defects room-objections must FAIL on.
//
// B41.152 — and the open tasks board, as room-tasks uses it, behind the same gate:
//
//   GET    /v1/rooms/{id}/tasks                to a member: the board, open tasks first
//   POST   /v1/rooms/{id}/tasks                {title, description, size}: the owner or an editor; any other field is 400
//   POST   /v1/rooms/{id}/tasks/{t}/claim      a member, for itself; 409 when another holds it
//   DELETE /v1/rooms/{id}/tasks/{t}/claim      its claimant lets it go
//
// STUB_BREAK=room-task-assign takes a task body's assignee and makes it the claimant; room-task-steal lets a member claim a
// task another holds — defects room-tasks must FAIL on.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'

const BREAK = process.env.STUB_BREAK ?? ''
/** B17.606 — Lens's LENS_ROOM_MESSAGES: on unless STUB_ROOM_MESSAGES=off. */
const MESSAGES_ON = process.env.STUB_ROOM_MESSAGES !== 'off'
const messagesLater = { code: 'ROOM_MESSAGES_LATER', error: 'Messages in Rooms come with encrypted groups.' }
/** A room's messages as Lens reads them: none while Room messages are off. */
const readable = (roomID: string): Msg[] => (MESSAGES_ON ? messages.get(roomID) ?? [] : [])

/** rooms_plan_limits' proposed values (Lens LENS_ROOMS_PLAN_LIMITS): public and private rooms a workspace opens. -1 is unlimited. */
const LIMITS: Record<string, { public_rooms: number; private_rooms: number; members_per_room: number; agents_per_room: number; room_budget_max_usd: number }> = {
  free: { public_rooms: 3, private_rooms: 0, members_per_room: 50, agents_per_room: 10, room_budget_max_usd: 100 },
  team: { public_rooms: 25, private_rooms: 10, members_per_room: 250, agents_per_room: 50, room_budget_max_usd: 5000 },
  business: { public_rooms: -1, private_rooms: 100, members_per_room: 1000, agents_per_room: 250, room_budget_max_usd: 50000 },
}
const NEXT: Record<string, string> = { free: 'team', team: 'business' }

interface Terms { version: number; split_rule: string; remix_share_bps: number; default_price_usd_micros: number; spend_policy: string; created_at: string }

interface Invite { id: string; token: string; max_uses: number; uses: number; expires_at: string; revoked_at?: string; created_by_workspace_id: string; created_at: string }
interface Prize {
  id: string; room_id: string; poster_workspace_id: string; title: string; criteria: string; amount_usd_micros: number; deadline: string; status: string; created_at: string
  /** B32.87 — once awarded, what won it and the purchase; once closed, when */
  contribution_id?: string; winner_workspace_id?: string; use_id?: string; licence_id?: string; awarded_at?: string; closed_at?: string
}

interface Room {
  id: string; owner_workspace_id: string; title: string; topic: string; description: string; visibility: string; status: string
  terms: Terms; members: { workspace_id: string; role: string; may_spend?: boolean; terms_version: number; joined_at: string }[]
  created_at: string; last_activity_at: string
  /** B32.55 — the owner's plan when it opened the room, its invites and prizes, and its wallet's rules. */
  plan: string; invites: Invite[]; prizes: Prize[]; walletRules: Record<string, unknown>
  /** B32.91 — its reports, the workspaces banned from it, and its wallet's statement lines, newest last. */
  reports: Report[]; banned: string[]; walletLines: { entry_id: string; kind: string; amount_ulxc: number; counterparty: string; ref: string; balance_after_ulxc: number; at: string }[]
  /** B32.85 — its wallet's rules as each save left them, newest first. */
  walletVersions: { version: number; rules: Record<string, unknown>; changed_by: string; change: string; created_at: string }[]
  /** B32.88 — the members' agents in it, as room_join brought them. */
  agents?: { agent_id: string; name: string; workspace_id: string; joined_at: string }[]
  /** B41.148 — when its owner last became the owner, by a hand-over. */
  owner_since?: string
  /** B41.141 — its shared ownership, once the owner has set it. */
  ownership?: { enabled: boolean; pool_bps: number }
  /** B41.142 — its rate card, once the owner has published one. */
  rateCard?: { pool_points: number; sizes: { size: string; hours: number; points_per_hour: number; points: number }[] }
}

interface Report { id: string; ws: string; message_id?: string; reason: string; details: string; created_at: string; resolution?: string }

/** LENS_ROOM_REPORTS_HIDE's default: the workspaces whose open reports take a public room off the list. */
const HIDE_AT = 3
/** The workspaces with an open report of `r`, less any whose earlier report the operator kept (Lens openReporters). */
const openReporters = (r: Room) => new Set(r.reports.filter((x) => x.resolution === undefined && !r.reports.some((k) => k.ws === x.ws && k.resolution === 'kept')).map((x) => x.ws)).size
const underReview = (r: Room) => r.visibility === 'public' && r.status === 'open' && openReporters(r) >= HIDE_AT
const closedRoom = { error: 'rooms: conflict: the room is closed' }
const bannedFrom = { error: "rooms: not allowed: the room's owner or an editor has banned you from this room" }
const audit: { id: number; actor: string; action: string; target: string; detail: string; occurred_at: string; recorded_at: string }[] = []

/** One LXC is ten cents at the peg: µLXC to µUSD. */
const ULXC_PER_USD = 10_000_000
const walletID = (r: Room) => 'ag_room_' + r.id.slice(5, 13)
const budgetMax = (r: Room) => {
  const usd = (LIMITS[r.plan] ?? LIMITS.free).room_budget_max_usd
  return usd < 0 ? -1 : usd * ULXC_PER_USD
}

const rooms = new Map<string, Room>()

/** B32.86 — a run's use as the stub's Bank records it on its buyer's bill. */
interface RoomUse { id: string; listing_id: string; charge: string; price_ulxc: number; agent_id: string; used_at: string }
/**
 * B32.85 — where a room's wallet is opened and what it holds: the stub's Bank, as stub-lens.ts sets it. B32.86 — and a
 * run's use on its buyer's bill, and what the wallet's billed uses cost this month. B32.87 — and a prize's purchase.
 */
interface RoomWallets {
  open(ws: string, agentID: string, name: string): void; balance(agentID: string): number
  use(u: { listing_id: string; seller: string; buyer: string; agent_id: string; price_ulxc: number }): RoomUse; billed(agentID: string): number
  prize(u: { listing_id: string; version: number; seller: string; buyer: string; agent_id: string; price_ulxc: number; title: string }): { use: RoomUse; licence: { id: string } }
  /** B41.147 — whether two workspaces share a card, as the trust desk recorded it. */
  linked?(a: string, b: string): boolean
  /** B40.23 — whether a workspace's owner passed the identity check (L2), so its points share the pool. */
  identityChecked?(ws: string): boolean
}
const noBank = (): never => { throw new Error('stub rooms: no Bank to bill a run or a prize on') }
let wallets: RoomWallets = { open: () => undefined, balance: () => 0, use: noBank, billed: () => 0, prize: noBank }
export function setRoomWallets(w: RoomWallets): void {
  wallets = w
}

interface Msg {
  id: string; cursor: number; room_id: string; author_workspace_id: string; kind: string; body: string; refs: Record<string, unknown>; created_at: string
  /** B32.83 — its edit and its tombstone. */
  edited_at?: string; deleted_at?: string; deleted_by_workspace_id?: string
  /** B32.88 — an agent's: the agent that wrote it, and its name. */
  author_agent_id?: string; author_agent_name?: string
}

/** LENS_ROOM_MESSAGES_PER_MINUTE's default, and Lens's aws_access_key pattern (internal/market/scan.go). */
const PER_MINUTE = 20
const AWS_KEY = /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/
/** Lens's 422 for a public room's message carrying a key, or undefined when the message may be posted (B32.83). */
const secretIn = (r: Room, text: string) => r.visibility !== 'public' || !AWS_KEY.test(text) || BREAK === 'room-secret' ? undefined : {
  error: 'this room is public and the message contains a secret (aws_access_key) — remove it and send it again',
  scan: { secrets: ['aws_access_key'], injection_risk: 0 },
}
interface Contribution {
  id: string; room_id: string; listing_id: string; version: number; kind: string; title: string; author_workspace_id: string
  forked_from?: string; status: string; message_id: string; votes: Map<string, number>; created_at: string
  /** B28.295 — a prompt's template, whose {{variables}} a run must give. */
  template: string
  /** B32.84 — its listing's artifact, its per_use price in µUSD, and who accepted or rejected it. */
  artifact: Record<string, unknown>; price: number; decided_by?: string
  /** B41.142 — the size claimed on the rate card, and its points, fixed then. */
  size?: string; points?: number
}

const messages = new Map<string, Msg[]>()
const events = new Map<string, { cursor: number; kind: string; ref: string; at: string; message: Msg }[]>()
const contributions = new Map<string, Contribution[]>()
/** B41.143 — each room's points ledger, oldest first; only ever appended to. */
interface PointsRow { id: string; contribution_id: string; workspace_id: string; reason: string; size_points: number; received_usd_micros: number
  quality_bps: number; survival_bps: number; remix_share_bps: number; points: number; created_at: string }
const pointsLedger = new Map<string, PointsRow[]>()

/** B41.150 — each room's contributor agreement signatures, by workspace; only ever added to. */
const AGREEMENT_VERSION = 'draft-1'
const AGREEMENT_TEXT = 'Contributor agreement\n\n1. A stub draft: your contributions are assigned to the company formed to own this room\'s work, with a licence back.'
const AGREEMENT_SHA = createHash('sha256').update(AGREEMENT_TEXT).digest('hex')
const signatures = new Map<string, Map<string, { workspace_id: string; user_id: string; signed_name: string; version: string; text_sha256: string; signed_at: string }>>()
const signed = (r: Room, ws: string) => BREAK === 'room-agreement-unsigned' || (signatures.get(r.id)?.has(ws) ?? false)
const gateThresholds = new Map<string, Record<string, number>>()
/** B41.144 — each contribution's reviewer seats, in the order they were drawn. */
const reviewSeats = new Map<string, { ws: string; score: number | null }[]>()
/** B41.147 — each room's leaderboard freeze, and its objections, oldest first. */
const freezes = new Map<string, { frozen_at: string; objections_close_at: string }>()
interface StubObjection { id: string; contribution_id: string; holder_workspace_id: string; objector_workspace_id: string; points: number; reason: string
  status: string; raised_at: string; decide_by: string; decided_at?: string; panel: { workspace_id: string; workspace_name: string; uphold: boolean | null }[] }
const objectionsOf = new Map<string, StubObjection[]>()
/** B41.152 — each room's tasks board, oldest first. */
interface StubTask { id: string; room_id: string; poster_workspace_id: string; title: string; description: string; size: string; points: number
  claimant_workspace_id?: string; claimant_workspace_name?: string; claimed_at?: string; created_at: string }
const tasksOf = new Map<string, StubTask[]>()
let cursor = 0

function post(roomID: string, ws: string, body: string, kind = 'text', refs: Record<string, unknown> = {}, agent?: RoomAgent): Msg {
  const at = new Date().toISOString()
  const m: Msg = { id: 'msg_' + randomBytes(8).toString('hex'), cursor: ++cursor, room_id: roomID, author_workspace_id: ws, kind, body, refs, created_at: at,
    ...(agent === undefined ? {} : { author_agent_id: agent.id, author_agent_name: agent.name }) }
  messages.set(roomID, [...(messages.get(roomID) ?? []), m])
  happened(roomID, 'message.posted', m)
  return m
}

/** One of a room's events, carrying the message as it now reads. */
function happened(roomID: string, kind: string, m: Msg): void {
  events.set(roomID, [...(events.get(roomID) ?? []), { cursor: ++cursor, kind, ref: m.id, at: new Date().toISOString(), message: { ...m } }])
}

const contributionView = (c: Contribution, ws: string) => {
  const votes = [...c.votes.values()]
  return {
    id: c.id, room_id: c.room_id, listing_id: c.listing_id, version: c.version, kind: c.kind, title: c.title, author_workspace_id: c.author_workspace_id,
    ...(c.forked_from ? { forked_from: c.forked_from } : {}), status: c.status, ...(c.decided_by ? { decided_by_workspace_id: c.decided_by } : {}),
    message_id: c.message_id, tally: votes.reduce((a, b) => a + b, 0), up: votes.filter((v) => v > 0).length, down: votes.filter((v) => v < 0).length,
    my_vote: c.votes.get(ws) ?? 0, ...(c.size ? { size: c.size } : {}), points: c.points ?? 0, created_at: c.created_at,
  }
}

/** A room's event stream after `after`, held open for a while as Lens holds it. */
function stream(req: IncomingMessage, res: ServerResponse, roomID: string, after: number): void {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
  res.write('retry: 1000\n\n')
  let last = after
  const send = () => {
    if (BREAK === 'room-stream' || !MESSAGES_ON) return
    for (const e of (events.get(roomID) ?? []).filter((x) => x.cursor > last)) {
      res.write(`id: ${e.cursor}\ndata: ${JSON.stringify(e)}\n\n`)
      last = e.cursor
    }
  }
  send()
  const tick = setInterval(send, 500)
  const end = setTimeout(() => res.end(), 20_000)
  req.on('close', () => (clearInterval(tick), clearTimeout(end)))
}

/** The room screen's routes on a room `ws` is in; false when `p` is not one. */
async function roomScreen(req: IncomingMessage, res: ServerResponse, p: string, url: URL, ws: string, r: Room): Promise<boolean> {
  const sub = /^\/v1\/rooms\/[^/]+\/(messages|events|contributions)(?:\/([^/]+)(?:\/(fork|vote))?)?$/.exec(p)
  if (sub === null || (sub[2] !== undefined && sub[1] === 'events') || (sub[3] !== undefined && sub[1] !== 'contributions')) return false
  const [, what, cid, act] = sub
  if (what === 'messages' && req.method === 'GET') {
    return json(res, 200, { messages: readable(r.id), more: false, events_cursor: cursor }), true
  }
  if (what === 'messages' && !MESSAGES_ON && (req.method === 'POST' || (cid !== undefined && (req.method === 'PATCH' || req.method === 'DELETE')))) {
    return json(res, 403, messagesLater), true
  }
  if (req.method !== 'GET' && r.status === 'closed') return json(res, 409, closedRoom), true
  if (what === 'messages' && req.method === 'POST') {
    if (r.banned.includes(ws) && BREAK !== 'room-ban') return json(res, 403, bannedFrom), true
    if (!r.members.some((m) => m.workspace_id === ws) && !(r.banned.includes(ws) && BREAK === 'room-ban')) {
      return json(res, 403, { error: 'rooms: not allowed: join the room to post in it' }), true
    }
    const text = String((await body(req)).body ?? '')
    if (text.trim() === '') return json(res, 400, { error: 'rooms: invalid request: a message needs a body' }), true
    const minute = (messages.get(r.id) ?? []).filter((m) => m.author_workspace_id === ws && m.kind === 'text' && Date.parse(m.created_at) > Date.now() - 60_000)
    if (minute.length >= PER_MINUTE) {
      const wait = Math.max(Math.round((Date.parse(minute[0].created_at) + 60_000 - Date.now()) / 1000), 1)
      res.setHeader('Retry-After', String(wait))
      return json(res, 429, { error: `rooms: a member posts at most ${PER_MINUTE} messages a minute in a room (LENS_ROOM_MESSAGES_PER_MINUTE); try again in ${wait}s`,
        setting: 'LENS_ROOM_MESSAGES_PER_MINUTE', per_minute: PER_MINUTE }), true
    }
    const secret = secretIn(r, text)
    if (secret !== undefined) return json(res, 422, secret), true
    return json(res, 201, post(r.id, ws, text)), true
  }
  if (what === 'messages' && cid !== undefined && (req.method === 'PATCH' || req.method === 'DELETE')) {
    const m = (messages.get(r.id) ?? []).find((x) => x.id === decodeURIComponent(cid))
    if (m === undefined) return json(res, 404, { error: 'rooms: not found: no such message in this room' }), true
    const role = r.members.find((x) => x.workspace_id === ws)?.role
    if (req.method === 'PATCH') {
      if (m.author_workspace_id !== ws) return json(res, 403, { error: 'rooms: not allowed: only its author edits a message' }), true
      if (m.deleted_at !== undefined) return json(res, 409, { error: 'rooms: conflict: the message was deleted' }), true
      const text = String((await body(req)).body ?? '')
      if (text.trim() === '') return json(res, 400, { error: 'rooms: invalid request: a message needs a body' }), true
      const secret = secretIn(r, text)
      if (secret !== undefined) return json(res, 422, secret), true
      if (text !== m.body) {
        Object.assign(m, { body: text, edited_at: new Date().toISOString() })
        happened(r.id, 'message.edited', m)
      }
      return json(res, 200, m), true
    }
    if (m.author_workspace_id !== ws && role !== 'owner' && role !== 'editor') {
      return json(res, 403, { error: "rooms: not allowed: only its author, or the room's owner or an editor, deletes a message" }), true
    }
    if (m.deleted_at === undefined) {
      Object.assign(m, { body: '', deleted_at: new Date().toISOString(), deleted_by_workspace_id: ws })
      happened(r.id, 'message.deleted', m)
    }
    return json(res, 200, m), true
  }
  if (what === 'messages' && cid !== undefined) return false
  if (what === 'events' && req.method === 'GET') {
    const from = url.searchParams.get('after') ?? String(req.headers['last-event-id'] ?? '')
    stream(req, res, r.id, from === '' ? cursor : Number(from))
    return true
  }
  const list = contributions.get(r.id) ?? []
  if (what === 'contributions' && cid === undefined && req.method === 'GET') {
    return json(res, 200, { contributions: list.map((c) => contributionView(c, ws)) }), true
  }
  const make = (d: Record<string, unknown>, from?: Contribution) => {
    const id = 'rc_' + randomBytes(8).toString('hex')
    const title = String(d.title || from?.title || '').trim()
    const kind = String(from?.kind ?? d.kind ?? 'prompt')
    const m = post(r.id, ws, `proposed a ${kind} “${title}”`, 'contribution', { contribution_id: id, ...(from ? { forked_from: from.id } : {}) })
    const template = String(((d.artifact ?? {}) as Record<string, unknown>).template ?? from?.template ?? '')
    const artifact = (d.artifact ?? from?.artifact ?? {}) as Record<string, unknown>
    const price = typeof d.price_usd_micros === 'number' ? d.price_usd_micros : r.terms.default_price_usd_micros
    const c: Contribution = { id, room_id: r.id, listing_id: 'lst_' + randomBytes(8).toString('hex'), version: 1, kind, title, author_workspace_id: ws,
      ...(from ? { forked_from: from.id } : {}), status: 'proposed', message_id: m.id, votes: new Map(), created_at: m.created_at, template, artifact, price }
    contributions.set(r.id, [c, ...list])
    return json(res, 201, contributionView(c, ws)), true
  }
  if (what === 'contributions' && cid === undefined && req.method === 'POST') {
    const d = await body(req)
    if (String(d.title ?? '').trim() === '') return json(res, 400, { error: 'rooms: invalid request: a contribution needs a title' }), true
    return make(d)
  }
  const c = list.find((x) => x.id === decodeURIComponent(cid ?? ''))
  if (c === undefined) return json(res, 404, { error: 'rooms: not found: no such contribution in this room' }), true
  if (act === 'fork' && req.method === 'POST') return make(await body(req), c)
  if (act === 'vote' && req.method === 'PUT') {
    const v = Number((await body(req)).value)
    if (v !== 1 && v !== -1) return json(res, 400, { error: 'rooms: invalid request: a vote is 1 or -1' }), true
    c.votes.set(ws, v)
    return json(res, 200, contributionView(c, ws)), true
  }
  if (act === undefined && req.method === 'GET') return json(res, 200, contributionView(c, ws)), true
  if (act === undefined && req.method === 'PATCH') {
    const role = r.members.find((m) => m.workspace_id === ws)?.role ?? ''
    if (role !== 'owner' && role !== 'editor') return json(res, 403, { error: 'rooms: not allowed: only the room’s owner or an editor decides a contribution' }), true
    const status = String((await body(req)).status ?? '')
    if (status !== 'accepted' && status !== 'rejected') return json(res, 400, { error: 'rooms: invalid request: status must be accepted or rejected' }), true
    const was = c.status
    if (BREAK !== 'room-decide') Object.assign(c, { status, decided_by: ws })
    if (BREAK !== 'room-decide') recordPoints(r, c, was, status)
    return json(res, 200, { ...contributionView(c, ws), status }), true
  }
  return false
}

/**
 * B46.21 — room `id`'s payout of `amountMinor` for its owner `ws`, split as Lens rooms.Split does under an equal rule: each live
 * member who is not a viewer and is on the current terms, in the order they joined, the minor units left over to the earliest.
 */
export function roomSplit(id: string, ws: string, amountMinor: number): { status: number; error: string } | { wallet: string; agreement: string; shares: { ws: string; minor: number }[] } {
  const r = rooms.get(id)
  if (r === undefined) return { status: 404, error: 'rooms: not found' }
  if (r.owner_workspace_id !== ws) return { status: 403, error: "only the room's owner pays out its earnings" }
  if (r.terms.split_rule !== 'equal') return { status: 400, error: 'rooms: invalid request: the stub splits only equally' }
  const paid = r.members.filter((m) => m.role !== 'viewer' && m.terms_version === r.terms.version).sort((a, b) => a.joined_at.localeCompare(b.joined_at))
  if (!Number.isInteger(amountMinor) || amountMinor <= 0 || paid.length === 0) return { status: 400, error: 'economy: invalid earnings payout: a split is of a positive amount' }
  const each = Math.floor(amountMinor / paid.length)
  const left = amountMinor - each * paid.length
  return { wallet: walletID(r), agreement: `room ${r.id} terms v${r.terms.version} ${r.terms.split_rule}`, shares: paid.map((m, i) => ({ ws: m.workspace_id, minor: each + (i < left ? 1 : 0) })) }
}

/** B32.84 — a contribution's listing, or its lineage, as `ws` reads it; false when `p` names no contribution's listing. */
export function roomListingRoute(res: ServerResponse, p: string, ws: string): boolean {
  const m = /^\/v1\/marketplace\/listings\/([^/]+)(\/lineage)?$/.exec(p)
  const c = m === null ? undefined : [...contributions.values()].flat().find((x) => x.listing_id === decodeURIComponent(m[1]))
  if (m === null || c === undefined) return false
  const r = rooms.get(c.room_id)
  if (r === undefined || (c.author_workspace_id !== ws && !r.members.some((x) => x.workspace_id === ws))) return json(res, 404, { error: 'market: not found: no such listing' }), true
  const siblings = contributions.get(r.id) ?? []
  const from = siblings.find((x) => x.id === c.forked_from)
  const edge = from === undefined ? undefined : { listing_id: from.listing_id, version: from.version, share_bps: BREAK === 'room-fork-lineage' ? 0 : r.terms.remix_share_bps,
    source: BREAK === 'room-fork-lineage' ? 'remix' : 'room_fork', created_at: c.created_at }
  if (m[2] !== undefined) {
    return json(res, 200, { listing_id: c.listing_id, version: c.version, remix_policy: 'none', remix_share_bps: 0,
      ancestors: edge === undefined ? [] : [{ ...edge, title: from?.title, child_listing_id: c.listing_id, child_version: c.version, depth: 1 }],
      descendants: siblings.filter((x) => x.forked_from === c.id).length, max_depth: 5 }), true
  }
  return json(res, 200, {
    id: c.listing_id, workspace_id: c.author_workspace_id, kind: c.kind, title: c.title, description: '', price_per_use_ulxc: c.price * 10, visibility: 'room',
    room_id: r.id, latest_version: c.version, created_at: c.created_at, updated_at: c.created_at, review_status: 'approved', remix_policy: 'none', remix_share_bps: 0,
    offers: c.price > 0 ? [{ id: 'off_' + c.listing_id.slice(4), kind: 'per_use', licence: 'commercial', price_usd_micros: c.price }] : [], capabilities: [],
    versions: [{ version: c.version, artifact_sha256: '', scan: {}, created_at: c.created_at, needs: { input: false, variables: [], model: String(c.artifact.model ?? '') },
      ...(edge === undefined ? {} : { parents: [edge] }), artifact: c.artifact }],
  }), true
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let s = ''
  for await (const chunk of req) s += chunk
  return (JSON.parse(s || '{}') as Record<string, unknown>) ?? {}
}

const view = (r: Room) => ({
  id: r.id, owner_workspace_id: r.owner_workspace_id, title: r.title, topic: r.topic, description: r.description,
  visibility: r.visibility, status: r.status, terms_version: r.terms.version, member_count: r.members.length,
  created_at: r.created_at, last_activity_at: r.last_activity_at,
})

const member = (r: Room, m: Room['members'][number]) => ({
  workspace_id: m.workspace_id, role: m.role, may_spend: m.role === 'owner' || m.may_spend === true, terms_version: m.terms_version,
  terms_current: m.terms_version === r.terms.version, joined_at: m.joined_at,
})

/** Lens whyNotSpend (B32.32): why member `me` may not spend the room's budget; '' when it may. */
const whyNotSpend = (r: Room, me: Room['members'][number]): string => {
  if (r.status === 'closed') return 'the room is closed, and its budget is spent no more'
  if (me.role === 'owner') return ''
  if (r.terms.spend_policy !== 'members_with_spend') return "the room's spend policy is owner_only: only its owner spends the room's budget"
  if (me.may_spend !== true) return "the room's owner has not given you may_spend: ask its owner or an editor"
  return ''
}

const detail = (r: Room, ws: string) => {
  const me = r.members.find((m) => m.workspace_id === ws)
  const whyNot = me === undefined ? '' : whyNotSpend(r, me)
  const wallet = me === undefined ? undefined : {
    agent_id: walletID(r), name: `Room: ${r.title}`, balance_ulxc: wallets.balance(walletID(r)), monthly_limit_ulxc: Number(r.walletRules.monthly_limit_ulxc ?? 0), spent_this_month_ulxc: 0,
    max_per_request_ulxc: 0, approval_above_ulxc: 0, budget_max_ulxc: budgetMax(r), spend_policy: r.terms.spend_policy, may_spend: whyNot === '',
    ...(whyNot === '' ? {} : { why_not: whyNot }),
  }
  return { ...view(r), terms: r.terms, members: r.members.map((m) => member(r, m)), agents: r.agents ?? [], me: me === undefined ? null : member(r, me), ...(wallet ? { wallet } : {}),
    ...(underReview(r) ? { under_review: true } : {}) }
}

/** Answers a rooms route for workspace `ws` on plan `plan`; false when `p` is not one. */
export async function roomsRoute(req: IncomingMessage, res: ServerResponse, p: string, url: URL, ws: string, plan: string): Promise<boolean> {
  const limits = LIMITS[plan] ?? LIMITS.free
  const owned = [...rooms.values()].filter((r) => r.owner_workspace_id === ws && r.status !== 'closed')
  if (p === '/v1/rooms' && req.method === 'GET') {
    const topic = (url.searchParams.get('topic') ?? '').toLowerCase()
    const all = [...rooms.values()].sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at))
    json(res, 200, {
      rooms: all.filter((r) => r.visibility === 'public' && r.status === 'open' && (topic === '' || r.topic.toLowerCase() === topic) && (BREAK === 'room-reports' || !underReview(r))).map(view),
      joined: all.filter((r) => r.members.some((m) => m.workspace_id === ws)).map(view),
      invited: [],
      limits: { plan, limit_as: LIMITS[plan] === undefined ? 'free' : plan, ...limits,
        public_rooms_open: owned.filter((r) => r.visibility === 'public').length, private_rooms_open: owned.filter((r) => r.visibility === 'private').length },
    })
    return true
  }
  if (p === `/v1/workspaces/${ws}/rooms` && req.method === 'POST') {
    const d = await body(req)
    const visibility = d.visibility === 'private' ? 'private' : 'public'
    const title = String(d.title ?? '').trim()
    if (title === '') return json(res, 400, { error: 'rooms: invalid request: a room needs a title' }), true
    const max = visibility === 'public' ? limits.public_rooms : limits.private_rooms
    const open = owned.filter((r) => r.visibility === visibility).length
    if (max >= 0 && open >= max) {
      const noun = `${visibility} rooms`
      const allows = NEXT[plan] ?? ''
      const more = allows === '' ? ' — a contract with Talyvor sets more' : ` — the ${allows} plan allows ${LIMITS[allows][`${visibility}_rooms`] < 0 ? `unlimited ${noun}` : LIMITS[allows][`${visibility}_rooms`]}`
      json(res, 402, { error: `rooms_plan_limits (LENS_ROOMS_PLAN_LIMITS): your ${plan} plan allows ${max} ${noun}${more}`,
        setting: 'rooms_plan_limits', plan, limit: `${visibility}_rooms`, max, allows })
      return true
    }
    const t = (d.terms ?? {}) as Record<string, unknown>
    const now = new Date().toISOString()
    const r: Room = {
      id: 'room_' + randomBytes(12).toString('hex'), owner_workspace_id: ws, title, topic: String(d.topic ?? '').trim(),
      description: String(d.description ?? '').trim(), visibility, status: 'open',
      terms: { version: 1, split_rule: String(t.split_rule || 'owner_decides'), remix_share_bps: Number(t.remix_share_bps ?? 0),
        default_price_usd_micros: Number(t.default_price_usd_micros ?? 0), spend_policy: String(t.spend_policy || 'owner_only'), created_at: now },
      members: BREAK === 'rooms' ? [] : [{ workspace_id: ws, role: 'owner', terms_version: 1, joined_at: now }],
      created_at: now, last_activity_at: now, plan: LIMITS[plan] === undefined ? 'free' : plan, invites: [], prizes: [],
      walletRules: { max_per_request_ulxc: 0, daily_limit_ulxc: 0, monthly_limit_ulxc: 0, approval_above_ulxc: 0, allowed_models: null,
        allowed_providers: null, active_from: '', active_until: '', timezone: '' },
      reports: [], banned: [], walletLines: [], walletVersions: [],
    }
    rooms.set(r.id, r)
    wallets.open(ws, walletID(r), `Room: ${title}`)
    json(res, 201, detail(r, ws))
    return true
  }
  if (await settingsOutsideRoom(req, res, p, ws)) return true
  const one = /^\/v1\/rooms\/([^/]+)(\/join)?$/.exec(p) ?? /^\/v1\/rooms\/([^/]+)()\/(?:messages|events|contributions|members|invites|prizes|reports|runs|ask|terms|owner|takeover|fork|shared-ownership|rate-card|points|leaderboard|gate|agreement|objections|tasks)/.exec(p)
  if (one === null) return false
  const r = rooms.get(decodeURIComponent(one[1]))
  if (r === undefined || (r.visibility === 'private' && !r.members.some((m) => m.workspace_id === ws))) {
    json(res, 404, { error: 'rooms: not found: no such room' })
    return true
  }
  if (await roomSafety(req, res, p, ws, r)) return true
  if (await roomAsk(req, res, p, ws, r)) return true
  if (await roomScreen(req, res, p, url, ws, r)) return true
  if (await roomPrizes(req, res, p, ws, r)) return true
  if (await roomSettings(req, res, p, ws, r)) return true
  if (await roomTakeover(req, res, p, ws, r)) return true
  if (await roomSharedOwnership(req, res, p, ws, r)) return true
  if (await roomRateCard(req, res, p, ws, r)) return true
  if (roomPointsLedger(req, res, p, ws, r)) return true
  if (roomLeaderboard(req, res, p, ws, r)) return true
  if (await roomGate(req, res, p, ws, r)) return true
  if (await roomReviews(req, res, p, ws, r)) return true
  if (await roomAgreement(req, res, p, ws, r)) return true
  if (await roomObjections(req, res, p, ws, r)) return true
  if (await roomTasks(req, res, p, ws, r)) return true
  if (one[2] === undefined && req.method === 'GET') return json(res, 200, detail(r, ws)), true
  if (one[2] === '/join' && req.method === 'POST') {
    if (r.banned.includes(ws)) return json(res, 403, bannedFrom), true
    if (r.status !== 'open') return json(res, 409, closedRoom), true
    const d = await body(req)
    if (d.terms_version !== r.terms.version) {
      json(res, 409, { error: `rooms: conflict: the room's terms are at version ${r.terms.version}; read them and join with terms_version ${r.terms.version}` })
      return true
    }
    const was = r.members.find((m) => m.workspace_id === ws)
    if (was !== undefined) return json(res, 200, member(r, was)), true
    const m = { workspace_id: ws, role: 'member', terms_version: r.terms.version, joined_at: new Date().toISOString() }
    r.members.push(m)
    json(res, 201, member(r, m))
    return true
  }
  return false
}

const inviteView = (r: Room, i: Invite, token = false) => ({
  id: i.id, room_id: r.id, kind: 'link', ...(token ? { token: i.token } : {}), max_uses: i.max_uses, uses: i.uses, expires_at: i.expires_at,
  ...(i.revoked_at ? { revoked_at: i.revoked_at } : {}), live: inviteLive(i), created_by_workspace_id: i.created_by_workspace_id, created_at: i.created_at,
})
const inviteLive = (i: Invite) => !i.revoked_at && Date.parse(i.expires_at) > Date.now() && i.uses < i.max_uses

/** B32.55 — what an invite link opens and joining through it, and the room wallet's rules; false when `p` is neither. */
async function settingsOutsideRoom(req: IncomingMessage, res: ServerResponse, p: string, ws: string): Promise<boolean> {
  const link = /^\/v1\/room-invites\/([^/]+)(\/join)?$/.exec(p)
  if (link !== null) {
    const token = decodeURIComponent(link[1])
    const r = [...rooms.values()].find((x) => x.invites.some((i) => i.token === token && inviteLive(i)))
    const i = r?.invites.find((x) => x.token === token)
    if (r === undefined || i === undefined) return json(res, 404, { error: 'rooms: not found: no such invite' }), true
    if (link[2] === undefined && req.method === 'GET') {
      return json(res, 200, { room: view(r), terms: r.terms, expires_at: i.expires_at, uses_left: i.max_uses - i.uses }), true
    }
    if (link[2] === '/join' && req.method === 'POST') {
      const d = await body(req)
      if (d.terms_version !== r.terms.version) return json(res, 409, { error: `rooms: conflict: the room's terms are at version ${r.terms.version}` }), true
      const was = r.members.find((m) => m.workspace_id === ws)
      if (was !== undefined) return json(res, 200, { room_id: r.id, member: member(r, was) }), true
      const m = { workspace_id: ws, role: 'member', terms_version: r.terms.version, joined_at: new Date().toISOString() }
      r.members.push(m)
      if (BREAK !== 'room-invite-uses') i.uses++
      return json(res, 201, { room_id: r.id, member: member(r, m) }), true
    }
    return false
  }
  const rules = /^\/v1\/workspaces\/([^/]+)\/agents\/(ag_room_[^/]+)\/(rules|rules\/history|statement)$/.exec(p)
  if (rules === null || rules[1] !== ws) return false
  const r = [...rooms.values()].find((x) => walletID(x) === rules[2] && x.owner_workspace_id === ws)
  if (r === undefined) return json(res, 404, { error: 'economy: agent not found' }), true
  if (rules[3] === 'statement') return req.method === 'GET' ? (json(res, 200, { agent_id: walletID(r), lines: [...r.walletLines].reverse() }), true) : false
  if (rules[3] === 'rules/history') return req.method === 'GET' ? (json(res, 200, { versions: r.walletVersions }), true) : false
  if (req.method === 'GET') return json(res, 200, r.walletRules), true
  if (req.method !== 'PUT') return false
  const d = await body(req)
  const monthly = Number(d.monthly_limit_ulxc ?? 0)
  const max = budgetMax(r)
  /** The rules saved, and their version (Lens recordRulesVersion), in the save's own transaction. */
  const save = () => {
    r.walletRules = { ...r.walletRules, ...d }
    r.walletVersions.unshift({ version: r.walletVersions.length + 1, rules: { ...r.walletRules }, changed_by: ws, change: 'set', created_at: new Date().toISOString() })
  }
  if (max >= 0 && (monthly <= 0 || monthly > max)) {
    if (BREAK === 'room-budget-saved') save()
    const usd = max / ULXC_PER_USD
    const allows = NEXT[r.plan] ?? ''
    const what = monthly <= 0 ? "a room's budget is its wallet's monthly limit, and it has none" : `a monthly limit of ${monthly / 1_000_000} LXC is above the room's budget`
    return json(res, 402, { error: `${what}: rooms_plan_limits (LENS_ROOMS_PLAN_LIMITS): your ${r.plan} plan allows a room a budget of at most $${usd} (${max / 1_000_000} LXC) a month${allows ? ` — the ${allows} plan allows $${LIMITS[allows].room_budget_max_usd}` : ''}`,
      setting: 'rooms_plan_limits', plan: r.plan, limit: 'room_budget_max_usd', max: usd, allows }), true
  }
  save()
  return json(res, 200, r.walletRules), true
}

/** B32.55 — a room's members and invites as its owner or an editor changes them; false when `p` is not one. */
async function roomSettings(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  if (p === `/v1/rooms/${r.id}/terms` && req.method === 'PUT') {
    if (!r.members.some((m) => m.workspace_id === ws && m.role === 'owner')) return json(res, 403, { error: 'rooms: not allowed: only the room’s owner changes its terms' }), true
    const d = await body(req)
    r.terms = { version: r.terms.version + 1, split_rule: String(d.split_rule || r.terms.split_rule), remix_share_bps: Number(d.remix_share_bps ?? 0),
      default_price_usd_micros: Number(d.default_price_usd_micros ?? 0), spend_policy: String(d.spend_policy || r.terms.spend_policy), created_at: new Date().toISOString() }
    const owner = r.members.find((m) => m.workspace_id === ws)
    if (owner !== undefined) owner.terms_version = r.terms.version
    return json(res, 200, r.terms), true
  }
  const sub = /^\/v1\/rooms\/[^/]+\/(members|invites)(?:\/([^/]+))?$/.exec(p)
  if (sub === null) return false
  const [, what, which] = sub
  const role = r.members.find((m) => m.workspace_id === ws)?.role ?? ''
  const manager = role === 'owner' || role === 'editor'
  if (!manager) return json(res, 403, { error: 'rooms: not allowed: only the room’s owner or an editor does this' }), true
  if (what === 'members' && which !== undefined && req.method === 'PATCH') {
    const m = r.members.find((x) => x.workspace_id === decodeURIComponent(which))
    if (m === undefined) return json(res, 404, { error: 'rooms: not found: no such member' }), true
    if (m.role === 'owner') return json(res, 400, { error: "rooms: invalid request: the owner's membership does not change" }), true
    const d = await body(req)
    if (d.banned === true) {
      r.members = r.members.filter((x) => x !== m)
      if (!r.banned.includes(m.workspace_id)) r.banned.push(m.workspace_id)
      return json(res, 200, { ...member(r, m), banned_at: new Date().toISOString() }), true
    }
    if (d.remove === true) {
      r.members = r.members.filter((x) => x !== m)
      return json(res, 200, member(r, m)), true
    }
    if (typeof d.role === 'string') m.role = d.role
    if (typeof d.may_spend === 'boolean') {
      if (d.may_spend && m.role === 'viewer') return json(res, 400, { error: 'rooms: invalid request: a viewer cannot be given may_spend' }), true
      m.may_spend = d.may_spend
    }
    return json(res, 200, member(r, m)), true
  }
  if (what === 'invites' && which === undefined && req.method === 'GET') return json(res, 200, { invites: [...r.invites].reverse().map((i) => inviteView(r, i)) }), true
  if (what === 'invites' && which === undefined && req.method === 'POST') {
    if (r.visibility !== 'private') return json(res, 400, { error: 'rooms: invalid request: anyone may join a public room; invites are for private rooms' }), true
    const d = await body(req)
    const max = Number(d.max_uses ?? 0)
    if (!(max >= 1) || typeof d.expires_at !== 'string' || !(Date.parse(d.expires_at) > Date.now())) {
      return json(res, 400, { error: 'rooms: invalid request: a link invite needs max_uses (at least 1) and an expires_at in the future' }), true
    }
    const i: Invite = { id: 'rinv_' + randomBytes(12).toString('hex'), token: 'rinvtok_' + randomBytes(24).toString('base64url'), max_uses: max, uses: 0,
      expires_at: d.expires_at, created_by_workspace_id: ws, created_at: new Date().toISOString() }
    r.invites.push(i)
    return json(res, 201, inviteView(r, i, true)), true
  }
  if (what === 'invites' && which !== undefined && req.method === 'DELETE') {
    const i = r.invites.find((x) => x.id === decodeURIComponent(which))
    if (i === undefined) return json(res, 404, { error: 'rooms: not found: no such invite' }), true
    i.revoked_at ??= new Date().toISOString()
    return json(res, 200, inviteView(r, i)), true
  }
  return false
}

/** "$50.00" for 50,000,000 µUSD, as Lens's prize messages write an amount. */
const DAY_MS = 86_400_000

/** B41.148 — a room's owner can change: the owner hands it to a member (POST …/owner), and the takeover state (GET
 *  …/takeover). Notice, a vote and a fork wait on 60 days of the owner's inactivity, which a stub room never reaches,
 *  so they answer Lens's 409s; false when `p` is none of these.
 *  shortcut: the owner's last activity is when it became the owner, not its last message — enough for rooms a run opens. */
async function roomTakeover(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  const sub = new RegExp(`^/v1/rooms/${r.id}/(owner|takeover|takeover/vote|fork)$`).exec(p)
  if (sub === null) return false
  const me = r.members.find((m) => m.workspace_id === ws)
  if (me === undefined) return json(res, 404, { error: 'rooms: not found: only the room’s members see or take part in a takeover' }), true
  const lastActive = r.owner_since ?? r.created_at
  const noticeFrom = new Date(Date.parse(lastActive) + 60 * DAY_MS).toISOString()
  const voter = (x: string) => r.members.some((m) => m.workspace_id === x && m.role !== 'owner' && m.role !== 'viewer')
  if (sub[1] === 'owner' && req.method === 'POST') {
    if (me.role !== 'owner') return json(res, 403, { error: "rooms: not allowed: only the room's owner hands it to another member" }), true
    const to = String((await body(req)).workspace_id ?? '').trim()
    const them = r.members.find((m) => m.workspace_id === to)
    if (them === undefined || to === ws || them.role === 'viewer') {
      return json(res, 400, { error: 'rooms: invalid request: workspace_id must be another member of the room that is not a viewer' }), true
    }
    for (const m of r.members) {
      m.may_spend = false
      if (m.role === 'owner') m.role = 'editor'
    }
    them.role = 'owner'
    if (BREAK !== 'room-owner') r.owner_workspace_id = to
    r.owner_since = new Date().toISOString()
    return json(res, 200, detail(r, ws)), true
  }
  if (sub[1] === 'takeover' && req.method === 'GET') {
    return json(res, 200, {
      owner_workspace_id: r.owner_workspace_id, owner_last_active_at: lastActive, notice_from: noticeFrom, notice: null, voting: false,
      members: r.members.filter((m) => m.role !== 'viewer').map((m) => ({ workspace_id: m.workspace_id, role: m.role, points: 0 })),
      total_points: 0, tally: {},
    }), true
  }
  if (sub[1] === 'takeover' && req.method === 'POST') {
    if (!voter(ws)) return json(res, 403, { error: 'rooms: not allowed: only a member that is not the owner or a viewer gives the owner notice' }), true
    return json(res, 409, { error: `rooms: conflict: the owner was last active ${lastActive.slice(0, 10)}; notice can be given from ${noticeFrom.slice(0, 10)}` }), true
  }
  if (sub[1] === 'takeover' && req.method === 'DELETE') return json(res, 409, { error: 'rooms: conflict: the owner has no open notice to answer' }), true
  if ((sub[1] === 'takeover/vote' && req.method === 'PUT') || (sub[1] === 'fork' && req.method === 'POST')) {
    const what = sub[1] === 'fork' ? 'fork the room' : 'vote for a lead'
    return json(res, 409, { error: `rooms: conflict: members ${what} only once the owner's notice has gone unanswered for 14 days` }), true
  }
  return false
}

const OWNERSHIP_NOTICE =
  'No shares, options or rights arise unless and until a company is formed, a regulated partner adopts a Contributor Plan, and the Gate is met'

/** B41.141 — a room's shared ownership, intent only: members read it, the owner sets it; false when `p` is not it. */
async function roomSharedOwnership(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  if (p !== `/v1/rooms/${r.id}/shared-ownership`) return false
  const me = r.members.find((m) => m.workspace_id === ws)
  if (me === undefined) return json(res, 404, { error: 'rooms: not found: no such room' }), true
  const read = () => ({ room_id: r.id, enabled: false, pool_bps: 2500, ...r.ownership, notice: OWNERSHIP_NOTICE })
  if (req.method === 'GET') return json(res, 200, read()), true
  if (req.method !== 'PUT') return false
  const d = await body(req)
  const pool = d.pool_bps === undefined ? 2500 : Number(d.pool_bps)
  if (!Number.isInteger(pool) || pool < 1000 || pool > 5000) {
    return json(res, 400, { error: 'rooms: invalid request: the contributor pool is between 1000 and 5000 basis points (10%–50%)' }), true
  }
  if (me.role !== 'owner' && BREAK !== 'room-ownership') return json(res, 403, { error: "rooms: not allowed: only the room's owner sets its shared ownership" }), true
  r.ownership = { enabled: d.enabled === true, pool_bps: pool }
  return json(res, 200, read()), true
}

/** B41.143 — the rows Lens rooms.recordPoints writes when c moves from `was` to `status`. */
function recordPoints(r: Room, c: Contribution, was: string, status: string) {
  const rows = pointsLedger.get(r.id) ?? []
  const add = (workspace_id: string, reason: string, points: number, more: Partial<PointsRow> = {}) => rows.push({ id: 'rpts_' + randomBytes(8).toString('hex'),
    contribution_id: c.id, workspace_id, reason, size_points: 0, received_usd_micros: 0, quality_bps: 10_000, survival_bps: 0, remix_share_bps: 0, points,
    created_at: new Date().toISOString(), ...more })
  if (status === 'accepted' && (c.points ?? 0) > 0) {
    const quality = BREAK === 'room-points-quality' ? 10_000 : qualityOf(c.id)
    const size = Math.floor(((c.points ?? 0) * quality) / 10_000)
    const from = (contributions.get(r.id) ?? []).find((x) => x.id === c.forked_from)
    const bps = from === undefined || BREAK === 'room-points-remix' ? 0 : r.terms.remix_share_bps
    const share = Math.floor((size * bps) / 10_000)
    const row = { size_points: c.points ?? 0, quality_bps: quality, survival_bps: 10_000, remix_share_bps: bps }
    if (from !== undefined && share > 0 && signed(r, from.author_workspace_id)) add(from.author_workspace_id, 'remix_share', share, row)
    if (signed(r, c.author_workspace_id)) add(c.author_workspace_id, 'accepted', size - share, row)
  } else if (was === 'accepted') {
    const held = new Map<string, number>()
    for (const x of rows) if (x.contribution_id === c.id) held.set(x.workspace_id, (held.get(x.workspace_id) ?? 0) + x.points)
    for (const [w, n] of [...held].sort()) if (n !== 0) add(w, 'withdrawn', -n)
  }
  pointsLedger.set(r.id, rows)
}

/** B41.150 — GET a room's contributor agreement with the caller's signature, or POST to sign it; false when `p` is not it. */
async function roomAgreement(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  if (p !== `/v1/rooms/${r.id}/agreement`) return false
  if (!r.members.some((m) => m.workspace_id === ws)) return json(res, 404, { error: 'rooms: not found: no such room' }), true
  const kept = signatures.get(r.id) ?? new Map()
  signatures.set(r.id, kept)
  const read = () => ({ room_id: r.id, version: AGREEMENT_VERSION, draft: true, marked: 'Test rooms only', text: AGREEMENT_TEXT,
    text_sha256: AGREEMENT_SHA, signature: kept.get(ws) ?? null })
  if (req.method === 'GET') return json(res, 200, read()), true
  if (req.method !== 'POST') return false
  const d = await body(req)
  const name = typeof d.signed_name === 'string' ? d.signed_name.trim() : ''
  if (name === '') return json(res, 400, { error: "rooms: invalid request: signed_name is the signer's full name, 1–200 characters" }), true
  if (d.version !== AGREEMENT_VERSION) {
    return json(res, 409, { error: `rooms: conflict: the contributor agreement is at version ${AGREEMENT_VERSION}: read it and sign that version` }), true
  }
  if (kept.has(ws)) return json(res, 200, read()), true
  kept.set(ws, { workspace_id: ws, user_id: `user_${ws}`, signed_name: name, version: AGREEMENT_VERSION, text_sha256: AGREEMENT_SHA, signed_at: new Date().toISOString() })
  return json(res, 201, read()), true
}

/** B41.143 — GET a room's points ledger; false when `p` is not it. */
function roomPointsLedger(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): boolean {
  if (p !== `/v1/rooms/${r.id}/points` || req.method !== 'GET') return false
  if (!r.members.some((m) => m.workspace_id === ws)) return json(res, 404, { error: 'rooms: not found: no such room' }), true
  const rows = pointsLedger.get(r.id) ?? []
  const held = new Map<string, number>()
  for (const x of rows) held.set(x.workspace_id, (held.get(x.workspace_id) ?? 0) + x.points)
  const holders = [...held].map(([workspace_id, points]) => ({ workspace_id, workspace_name: workspace_id, points, identity_checked: wallets.identityChecked?.(workspace_id) ?? false }))
    .sort((a, b) => b.points - a.points || a.workspace_id.localeCompare(b.workspace_id))
  return json(res, 200, { room_id: r.id, total_points: 0, holders, entries: [...rows].reverse() }), true
}

/** B41.145 — GET a room's provisional leaderboard; false when `p` is not it. B40.23: the identity-checked holders with points
 *  share 10,000 bps by largest remainder (Lens poolShares); the rest have none. */
function roomLeaderboard(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): boolean {
  if (p !== `/v1/rooms/${r.id}/leaderboard` || req.method !== 'GET') return false
  if (!r.members.some((m) => m.workspace_id === ws)) return json(res, 404, { error: 'rooms: not found: no such room' }), true
  const held = new Map<string, number>()
  for (const x of pointsLedger.get(r.id) ?? []) held.set(x.workspace_id, (held.get(x.workspace_id) ?? 0) + x.points)
  const rows = [...held].map(([workspace_id, points]) => ({ workspace_id, workspace_name: workspace_id, points,
    identity_checked: wallets.identityChecked?.(workspace_id) ?? false, share_bps: 0 }))
    .sort((a, b) => b.points - a.points || a.workspace_id.localeCompare(b.workspace_id))
  const sharing = rows.filter((x) => x.identity_checked && x.points > 0)
  const total = sharing.reduce((n, x) => n + x.points, 0)
  for (const x of sharing) x.share_bps = Math.floor((x.points * 10_000) / total)
  const left = 10_000 - sharing.reduce((n, x) => n + x.share_bps, 0)
  if (total > 0) for (const x of [...sharing].sort((a, b) => ((b.points * 10_000) % total) - ((a.points * 10_000) % total)).slice(0, left)) x.share_bps++
  if (BREAK === 'room-leaderboard-holder') rows.pop()
  const f = freezes.get(r.id)
  return json(res, 200, { room_id: r.id, enabled: true, pool_bps: 2500, total_points: 0, rows, frozen_at: f?.frozen_at ?? null,
    objections_close_at: f?.objections_close_at ?? null, note: 'Nothing is final until the Gate.', notice: '' }), true
}

/** B41.147 — freezing a room's leaderboard, its objections, raising one and voting on it; false when `p` is none of these. */
async function roomObjections(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  const m = new RegExp(`^/v1/rooms/${r.id}/(?:(leaderboard/freeze)|objections(?:/([^/]+)/vote)?)$`).exec(p)
  if (m === null) return false
  if (!r.members.some((x) => x.workspace_id === ws)) return json(res, 404, { error: 'rooms: not found: no such room' }), true
  const list = objectionsOf.get(r.id) ?? []
  objectionsOf.set(r.id, list)
  const read = () => ({ room_id: r.id, frozen_at: freezes.get(r.id)?.frozen_at ?? null, objections_close_at: freezes.get(r.id)?.objections_close_at ?? null,
    rules: 'Objections are raised within 14 days of the leaderboard freezing. Two votes the same way decide it.', objections: list })
  const linked = (a: string, b: string) => a === b || (wallets.linked?.(a, b) ?? false)
  if (m[1] !== undefined && req.method === 'POST') {
    if (r.owner_workspace_id !== ws) return json(res, 403, { error: "rooms: not allowed: only the room's owner freezes its leaderboard" }), true
    if (freezes.has(r.id)) return json(res, 409, { error: 'rooms: conflict: the leaderboard is already frozen' }), true
    const now = Date.now()
    freezes.set(r.id, { frozen_at: new Date(now).toISOString(), objections_close_at: new Date(now + 14 * 86_400_000).toISOString() })
    return json(res, 200, read()), true
  }
  if (m[1] === undefined && m[2] === undefined && req.method === 'GET') return json(res, 200, read()), true
  if (m[1] === undefined && m[2] === undefined && req.method === 'POST') {
    const d = await body(req)
    const f = freezes.get(r.id)
    if (f === undefined || Date.parse(f.objections_close_at) <= Date.now()) {
      return json(res, 409, { error: 'rooms: conflict: objections are raised in the 14 days after the leaderboard freezes' }), true
    }
    const c = (contributions.get(r.id) ?? []).find((x) => x.id === d.contribution_id)
    if (c === undefined || c.status !== 'accepted') return json(res, 409, { error: 'rooms: conflict: objections are about the points accepted contributions earned' }), true
    const parties = [c.author_workspace_id, ...list.filter((o) => o.contribution_id === c.id).map((o) => o.objector_workspace_id)]
    if (parties.some((x) => linked(x, ws))) {
      return json(res, 409, { error: 'rooms: conflict: objections come from members linked neither to the author nor to anyone who already objected to these points' }), true
    }
    const change = Number(d.points)
    const held = (pointsLedger.get(r.id) ?? []).filter((x) => x.contribution_id === c.id && x.workspace_id === c.author_workspace_id).reduce((a, x) => a + x.points, 0)
    if (!Number.isInteger(change) || change === 0 || held + change < 0 || held + change > Math.floor(((c.points ?? 0) * 15_000) / 10_000)) {
      return json(res, 400, { error: `rooms: invalid request: the change leaves the author between 0 and ${Math.floor(((c.points ?? 0) * 15_000) / 10_000)} points for this contribution; it holds ${held}` }), true
    }
    const apart = [ws, c.author_workspace_id]
    for (const x of r.members.filter((x) => x.role === 'member').map((x) => x.workspace_id).sort(() => Math.random() - 0.5)) {
      if (apart.length < 5 && !apart.some((a) => BREAK === 'room-objection-linked' ? a === x : linked(a, x))) apart.push(x)
    }
    if (apart.length < 5) return json(res, 409, { error: 'rooms: conflict: the room needs 3 members linked neither to you, the author nor each other to hear an objection' }), true
    const o: StubObjection = { id: 'robj_' + randomBytes(8).toString('hex'), contribution_id: c.id, holder_workspace_id: c.author_workspace_id,
      objector_workspace_id: ws, points: change, reason: String(d.reason ?? '').trim(), status: 'open', raised_at: new Date().toISOString(),
      decide_by: new Date(Date.now() + 14 * 86_400_000).toISOString(), panel: apart.slice(2).map((x) => ({ workspace_id: x, workspace_name: x, uphold: null })) }
    list.push(o)
    return json(res, 201, o), true
  }
  if (m[2] !== undefined && req.method === 'PUT') {
    const o = list.find((x) => x.id === decodeURIComponent(m[2]))
    if (o === undefined) return json(res, 404, { error: 'rooms: not found: no such objection' }), true
    if (o.status !== 'open') return json(res, 409, { error: `rooms: conflict: the objection is ${o.status}` }), true
    const seat = o.panel.find((x) => x.workspace_id === ws)
    if (seat === undefined) return json(res, 403, { error: 'rooms: not allowed: only the members Lens drew to decide the objection vote on it' }), true
    seat.uphold = (await body(req)).uphold === true
    const votes = (v: boolean) => o.panel.filter((x) => x.uphold === v).length
    if (votes(true) >= 2 || votes(false) >= 2) {
      o.status = votes(true) >= 2 ? 'upheld' : 'dismissed'
      o.decided_at = new Date().toISOString()
      if (o.status === 'upheld' && BREAK !== 'room-objection-unwritten') {
        pointsLedger.get(r.id)?.push({ id: 'rpts_' + randomBytes(8).toString('hex'), contribution_id: o.contribution_id, workspace_id: o.holder_workspace_id,
          reason: 'objection', size_points: 0, received_usd_micros: 0, quality_bps: 10_000, survival_bps: 10_000, remix_share_bps: 0, points: o.points,
          created_at: o.decided_at })
      }
    }
    return json(res, 200, o), true
  }
  return false
}

/** B41.152 — a room's tasks board, posting a task, and claiming one or letting it go; false when `p` is none of these. */
async function roomTasks(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  const m = new RegExp(`^/v1/rooms/${r.id}/tasks(?:/([^/]+)/claim)?$`).exec(p)
  if (m === null) return false
  const me = r.members.find((x) => x.workspace_id === ws)
  if (me === undefined) return json(res, 404, { error: 'rooms: not found: no such room' }), true
  const list = tasksOf.get(r.id) ?? []
  tasksOf.set(r.id, list)
  if (m[1] === undefined && req.method === 'GET') {
    return json(res, 200, [...list].sort((a, b) => Number(Boolean(a.claimant_workspace_id)) - Number(Boolean(b.claimant_workspace_id)))), true
  }
  if (m[1] === undefined && req.method === 'POST') {
    const d = await body(req)
    const extra = Object.keys(d).filter((k) => !['title', 'description', 'size'].includes(k))
    if (extra.length > 0 && BREAK !== 'room-task-assign') {
      return json(res, 400, { error: `body must be {"title", "description", "size"}: json: unknown field "${extra[0]}"` }), true
    }
    if (me.role !== 'owner' && me.role !== 'editor') return json(res, 403, { error: "rooms: not allowed: only the room's owner or an editor posts a task" }), true
    const z = r.rateCard?.sizes.find((x) => x.size === String(d.size ?? '').trim())
    if (z === undefined) return json(res, 400, { error: `rooms: invalid request: size "${String(d.size)}" is not on the room's rate card` }), true
    const t: StubTask = { id: 'rtsk_' + randomBytes(8).toString('hex'), room_id: r.id, poster_workspace_id: ws, title: String(d.title ?? '').trim(),
      description: String(d.description ?? '').trim(), size: z.size, points: z.points, created_at: new Date().toISOString() }
    if (typeof d.assignee_workspace_id === 'string') Object.assign(t, { claimant_workspace_id: d.assignee_workspace_id, claimed_at: t.created_at })
    list.push(t)
    return json(res, 201, t), true
  }
  if (m[1] === undefined) return false
  const t = list.find((x) => x.id === decodeURIComponent(m[1]))
  if (t === undefined) return json(res, 404, { error: 'rooms: not found: no such task in this room' }), true
  if (req.method === 'POST') {
    if (t.claimant_workspace_id && t.claimant_workspace_id !== ws && BREAK !== 'room-task-steal') {
      return json(res, 409, { error: `rooms: conflict: ${t.claimant_workspace_name ?? t.claimant_workspace_id} has claimed the task` }), true
    }
    Object.assign(t, { claimant_workspace_id: ws, claimant_workspace_name: ws, claimed_at: new Date().toISOString() })
    return json(res, 200, t), true
  }
  if (req.method === 'DELETE') {
    if (t.claimant_workspace_id !== ws) return json(res, 403, { error: 'rooms: not allowed: only the member that claimed a task lets it go' }), true
    delete t.claimant_workspace_id
    delete t.claimant_workspace_name
    delete t.claimed_at
    return json(res, 200, t), true
  }
  return false
}

/** B41.146 — GET a room's Gate tracker, or PUT its thresholds; false when `p` is neither. */
async function roomGate(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  if (p !== `/v1/rooms/${r.id}/gate` && p !== `/v1/rooms/${r.id}/gate-thresholds`) return false
  if (!r.members.some((m) => m.workspace_id === ws)) return json(res, 404, { error: 'rooms: not found: no such room' }), true
  const t = gateThresholds.get(r.id) ?? { shipped_weeks: 8, used_people: 100, used_active_weeks: 6, used_window_weeks: 8, paid_usd_micros: 1_000_000_000, paid_payers: 10 }
  if (p.endsWith('/gate') && req.method === 'GET') {
    const build = { status: 'needs_published_build', note: 'needs a published build' }
    return json(res, 200, {
      room_id: r.id, thresholds: t, shipped: { ...build, weeks: 0 }, used: { status: 'in_progress', people: 0 }, paid: { ...build, usd_micros: 0, payers: 0 },
      met: false, notice: 'No shares, options or rights arise unless and until a company is formed, a regulated partner adopts a Contributor Plan, and the Gate is met',
    }), true
  }
  if (!p.endsWith('/gate-thresholds') || req.method !== 'PUT') return false
  if (r.owner_workspace_id !== ws) return json(res, 403, { error: "rooms: not allowed: only the room's owner sets its Gate thresholds" }), true
  const next = { ...t, ...(await body(req)) } as Record<string, number>
  for (const k of Object.keys(t)) {
    if (next[k] < t[k] && BREAK !== 'room-gate-lower') {
      return json(res, 409, { error: `rooms: conflict: a Gate threshold may be raised, never lowered: ${k} is ${t[k]}` }), true
    }
  }
  gateThresholds.set(r.id, next)
  return json(res, 200, next), true
}

/** B41.144 — a contribution's quality: the median of its two reviewers' scores, 1.0 until both have scored. */
function qualityOf(contributionID: string): number {
  const scores = (reviewSeats.get(contributionID) ?? []).map((v) => v.score)
  return scores.length === 2 && scores.every((x) => x !== null) ? Math.floor(((scores[0] as number) + (scores[1] as number)) / 2) : 10_000
}

/** B41.144 — a contribution's reviewers: reading them, drawing them and scoring it; false when `p` is none of these. */
async function roomReviews(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  const m = new RegExp(`^/v1/rooms/${r.id}/contributions/([^/]+)/(reviews|reviewers|review)$`).exec(p)
  if (m === null) return false
  const c = (contributions.get(r.id) ?? []).find((x) => x.id === decodeURIComponent(m[1]))
  if (c === undefined || !r.members.some((x) => x.workspace_id === ws)) return json(res, 404, { error: 'rooms: not found: no such room' }), true
  const seats = reviewSeats.get(c.id) ?? []
  reviewSeats.set(c.id, seats)
  const read = () => {
    const quality = qualityOf(c.id)
    return { contribution_id: c.id, quality_bps: quality, reviews: seats.map((v) => ({
      reviewer_workspace_id: v.ws, reviewer_workspace_name: v.ws, score_bps: v.score, ring: false, drawn_at: c.created_at })) }
  }
  if (m[2] === 'reviews' && req.method === 'GET') return json(res, 200, read()), true
  if (m[2] === 'reviewers' && req.method === 'POST') {
    const named = (await body(req)).reviewer_workspace_id
    const pool = BREAK === 'room-review-pick' && typeof named === 'string' ? [named]
      : r.members.filter((x) => x.role === 'member' && x.workspace_id !== c.author_workspace_id).map((x) => x.workspace_id).sort(() => Math.random() - 0.5)
    for (const w of pool) if (seats.length < 2 && !seats.some((v) => v.ws === w)) seats.push({ ws: w, score: null })
    return json(res, 200, read()), true
  }
  if (m[2] === 'review' && req.method === 'PUT') {
    const score = Number((await body(req)).score_bps)
    if (!(score >= 5000 && score <= 15_000)) return json(res, 400, { error: 'rooms: invalid request: score_bps is between 5000 (0.5) and 15000 (1.5)' }), true
    const mine = seats.find((v) => v.ws === ws)
    if (mine === undefined) return json(res, 403, { error: 'rooms: not allowed: only the members Lens drew to review the contribution score it' }), true
    mine.score = score
    return json(res, 200, read()), true
  }
  return false
}

/** B41.142 — a room's rate card and a contribution's size on it; false when `p` is neither. */
async function roomRateCard(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  const sized = new RegExp(`^/v1/rooms/${r.id}/contributions/([^/]+)/size$`).exec(p)
  if (p !== `/v1/rooms/${r.id}/rate-card` && sized === null) return false
  const me = r.members.find((m) => m.workspace_id === ws)
  if (me === undefined) return json(res, 404, { error: 'rooms: not found: no such room' }), true
  const card = r.rateCard ?? { pool_points: 0, sizes: [] }
  const read = () => ({ room_id: r.id, ...card, item_cap_points: Math.floor(card.pool_points * 500 / 10_000) })
  if (sized === null && req.method === 'GET') return json(res, 200, read()), true
  if (req.method !== 'PUT') return false
  const d = await body(req)
  const decides = me.role === 'owner' || me.role === 'editor'
  if (sized === null) {
    if (me.role !== 'owner') return json(res, 403, { error: "rooms: not allowed: only the room's owner publishes its rate card" }), true
    const pool = Number(d.pool_points)
    const cap = Math.floor(pool * 500 / 10_000)
    const sizes = (Array.isArray(d.sizes) ? d.sizes : []).map((z: Record<string, unknown>) => ({
      size: String(z.size ?? '').trim(), hours: Number(z.hours), points_per_hour: Number(z.points_per_hour), points: Number(z.hours) * Number(z.points_per_hour) }))
    const big = sizes.find((z) => z.points > cap)
    if (!Number.isInteger(pool) || pool < 1 || sizes.length === 0) return json(res, 400, { error: 'rooms: invalid request: a rate card has a pool and 1 to 12 sizes' }), true
    if (big !== undefined) return json(res, 400, { error: `rooms: invalid request: size "${big.size}" is worth ${big.points} points, more than 5% of the pool (${cap})` }), true
    r.rateCard = { pool_points: pool, sizes }
    return json(res, 200, read()), true
  }
  const c = (contributions.get(r.id) ?? []).find((x) => x.id === decodeURIComponent(sized[1]))
  if (c === undefined) return json(res, 404, { error: 'rooms: not found: no such contribution in this room' }), true
  if (c.author_workspace_id !== ws && !decides) return json(res, 403, { error: "rooms: not allowed: only the contribution's author or the room's owner or an editor sets its size" }), true
  if (!decides && c.size) return json(res, 409, { error: `rooms: conflict: the contribution is claimed at size ${c.size}: the room's owner or an editor changes it` }), true
  const z = card.sizes.find((x) => x.size === d.size)
  if (z === undefined) return json(res, 400, { error: `rooms: invalid request: size "${String(d.size)}" is not on the room's rate card` }), true
  if (c.status !== 'proposed' && z.points > (c.points ?? 0) && BREAK !== 'room-rate-raise') {
    return json(res, 409, { error: `rooms: conflict: the contribution was decided at ${c.points ?? 0} points, and points are never raised after delivery` }), true
  }
  Object.assign(c, { size: z.size, points: z.points })
  return json(res, 200, contributionView(c, ws)), true
}

const usd = (micros: number) => `$${(micros / 1e6).toFixed(2)}`
/** A prize message's refs (Lens rooms.postPrizeMessage): what happened to which prize, and once awarded, its purchase. */
const prizeRefs = (z: Prize, what: string): Record<string, unknown> => ({ prize: what, prize_id: z.id, amount_usd_micros: z.amount_usd_micros, status: z.status,
  ...(z.contribution_id === undefined ? {} : { contribution_id: z.contribution_id, winner_workspace_id: z.winner_workspace_id, use_id: z.use_id, licence_id: z.licence_id }) })

/** B32.87 — the room's open prizes past their deadline closed, charging nothing, and the room told of each. */
function closePrizes(r: Room): void {
  for (const z of r.prizes) {
    if (z.status !== 'open' || Date.parse(z.deadline) > Date.now()) continue
    Object.assign(z, { status: 'closed', closed_at: new Date().toISOString() })
    post(r.id, z.poster_workspace_id, `the prize “${z.title}” closed at its deadline without a winner: nothing was charged for its ${usd(z.amount_usd_micros)}`, 'prize', prizeRefs(z, 'closed'))
  }
}

/** B32.55, B32.87 — a room's prizes: read by its members, posted and awarded by its owner; false when `p` is not one. */
async function roomPrizes(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  const m = /^\/v1\/rooms\/[^/]+\/prizes(?:\/([^/]+)\/award)?$/.exec(p)
  if (m === null) return false
  closePrizes(r)
  if (m[1] === undefined && req.method === 'GET') return json(res, 200, { prizes: r.prizes }), true
  if (req.method !== 'POST') return false
  if (r.owner_workspace_id !== ws) {
    return json(res, 403, { error: `rooms: not allowed: only the room's owner ${m[1] === undefined ? 'posts' : 'awards'} a prize: it is bought on the owner's marketplace bill` }), true
  }
  const d = await body(req)
  if (m[1] === undefined) {
    const amount = Number(d.amount_usd_micros ?? 0)
    if (String(d.title ?? '').trim() === '' || !(amount > 0)) return json(res, 400, { error: 'rooms: invalid request: a prize needs a title and an amount' }), true
    if (!(Date.parse(String(d.deadline ?? '')) > Date.now())) return json(res, 400, { error: "rooms: invalid request: a prize's deadline is in the future" }), true
    const monthly = Number(r.walletRules.monthly_limit_ulxc ?? 0)
    const promised = r.prizes.filter((x) => x.status === 'open').reduce((n, x) => n + x.amount_usd_micros, 0)
    const left = (monthly - wallets.billed(walletID(r))) / 10 - promised
    if (monthly > 0 && amount > left) {
      return json(res, 403, { error: `rooms: over the room's budget: the prize is ${usd(amount)} and the room's budget has ${usd(Math.max(0, left))} left this month` }), true
    }
    const z: Prize = { id: 'rprz_' + randomBytes(12).toString('hex'), room_id: r.id, poster_workspace_id: ws, title: String(d.title).trim(), criteria: String(d.criteria ?? ''),
      amount_usd_micros: amount, deadline: String(d.deadline ?? ''), status: 'open', created_at: new Date().toISOString() }
    r.prizes.unshift(z)
    const said = post(r.id, ws, `posted a prize of ${usd(amount)}: “${z.title}”`, 'prize', prizeRefs(z, 'posted'))
    return json(res, 201, { ...z, message: said }), true
  }
  const z = r.prizes.find((x) => x.id === decodeURIComponent(m[1]))
  if (z === undefined) return json(res, 404, { error: `rooms: not found: the room has no prize ${m[1]}` }), true
  const c = (contributions.get(r.id) ?? []).find((x) => x.id === String(d.contribution_id ?? '').trim())
  if (c === undefined) return json(res, 404, { error: `rooms: not found: the room has no contribution ${String(d.contribution_id ?? '')}` }), true
  const bought = { listing_id: c.listing_id, version: c.version, seller: c.author_workspace_id, buyer: r.owner_workspace_id, agent_id: walletID(r),
    price_ulxc: z.amount_usd_micros * 10, title: c.title }
  if (z.status === 'awarded') return json(res, 409, { error: `rooms: conflict: the prize was awarded already, to ${z.contribution_id}` }), true
  if (z.status === 'closed') {
    if (BREAK === 'room-prize-closed-billed') wallets.prize(bought)
    return json(res, 409, { error: 'rooms: conflict: the prize closed at its deadline without a winner, and nothing was charged' }), true
  }
  if (c.author_workspace_id === ws) return json(res, 400, { error: "rooms: invalid request: the room's owner cannot win their own prize: award it to another member's contribution" }), true
  const over = pastMonthly(r, bought.price_ulxc, `prize of ${usd(z.amount_usd_micros)}`)
  if (over !== undefined) return json(res, 403, { error: over }), true
  const { use, licence } = wallets.prize(bought)
  Object.assign(z, { status: 'awarded', contribution_id: c.id, winner_workspace_id: c.author_workspace_id, use_id: use.id, licence_id: licence.id, awarded_at: new Date().toISOString() })
  const said = post(r.id, ws, `awarded the prize “${z.title}” — ${usd(z.amount_usd_micros)} — to the contribution “${c.title}”, bought on the room's budget`, 'prize', prizeRefs(z, 'awarded'))
  return json(res, 200, { prize: { ...z, message: said }, licence }), true
}

/** B32.91 — reports of a room or a message, and a run in it; false when `p` is neither. */
async function roomSafety(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  const rep = /^\/v1\/rooms\/[^/]+(?:\/messages\/([^/]+))?\/reports$/.exec(p)
  if (rep !== null && req.method === 'POST') {
    const d = await body(req)
    const messageID = rep[1] === undefined ? undefined : decodeURIComponent(rep[1])
    if (messageID !== undefined && !(messages.get(r.id) ?? []).some((m) => m.id === messageID)) return json(res, 404, { error: 'rooms: not found: no such message' }), true
    const was = r.reports.find((x) => x.ws === ws && x.message_id === messageID && x.resolution === undefined)
    if (was !== undefined) return json(res, 200, { id: was.id, room_id: r.id, reason: was.reason, created_at: was.created_at, already_reported: true }), true
    const x: Report = { id: 'rrep_' + randomBytes(10).toString('hex'), ws, ...(messageID ? { message_id: messageID } : {}), reason: String(d.reason ?? ''),
      details: String(d.details ?? ''), created_at: new Date().toISOString() }
    r.reports.push(x)
    return json(res, 201, { id: x.id, room_id: r.id, ...(messageID ? { message_id: messageID } : {}), reason: x.reason, details: x.details, created_at: x.created_at }), true
  }
  if (p !== `/v1/rooms/${r.id}/runs` || req.method !== 'POST') return false
  const me = r.members.find((m) => m.workspace_id === ws)
  if (me === undefined) return json(res, 403, { error: 'rooms: not allowed: join the room to run things in it' }), true
  // STUB_BREAK=room-close: a closed room's run is refused, and its wallet is spent anyway — only the statement shows it.
  const closed = r.status === 'closed'
  if (closed && BREAK !== 'room-close') return json(res, 409, closedRoom), true
  const [status, out] = runIn(r, me, ws, await body(req), closed)
  return json(res, status, out), true
}

/**
 * B32.86 — a run in room `r` by `ws`, its member `me`, as Lens's rooms.Run answers it: its status and body. B32.88 — by
 * `by`'s agent, a run it pays itself is its owner's use with the agent as its agent, judged first by the agent's rules.
 */
function runIn(r: Room, me: Room['members'][number], ws: string, d: Record<string, unknown>, closed: boolean, by?: { agent: RoomAgent; judge: Judge }): [number, unknown] {
  const target = (contributions.get(r.id) ?? []).find((c) => c.id === String(d.target ?? ''))
  if (target === undefined) return [404, { error: 'market: not found: no such listing' }]
  const pay = payOf(d)
  if (pay === undefined) return [400, { error: noPayer }]
  const why = pay === 'room' && !closed ? whyNotSpend(r, me) : ''
  if (why !== '') return [403, { error: `rooms: not allowed: ${why}` }]
  const given = (d.variables ?? {}) as Record<string, unknown>
  const missing = [...target.template.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((v) => v[1]).filter((v) => !(v in given))
  if (missing.length > 0 && BREAK !== 'room-run-variables') {
    return [400, { error: `market: invalid listing: the prompt needs the variables ${missing.join(', ')}` }]
  }
  if (closed) return spendWallet(r, target.listing_id), [409, closedRoom]
  // B32.86 — paid room the owner buys it with the room's wallet as its agent, judged against the wallet's monthly limit.
  const buyer = pay === 'room' ? r.owner_workspace_id : ws
  const agent = pay === 'room' ? walletID(r) : by?.agent.id ?? ''
  const bought = { listing_id: target.listing_id, seller: target.author_workspace_id, buyer, agent_id: agent, price_ulxc: target.price * 10 }
  const charge = buyer === target.author_workspace_id ? 0 : bought.price_ulxc
  const over = pay === 'room' ? pastMonthly(r, charge, `use of “${target.title}”`) : undefined
  if (over !== undefined) {
    if (BREAK === 'room-run-limit') wallets.use(bought)
    return [403, { error: over }]
  }
  // B32.88 — paid self by an agent, its own rules judge the price first.
  const refused = pay === 'self' && by !== undefined ? by.judge(charge, target.listing_id) : undefined
  if (refused !== undefined) {
    if (BREAK === 'room-agent-over-billed') wallets.use(bought)
    return [403, { error: refused }]
  }
  if (pay === 'room') spendWallet(r, target.listing_id)
  const u = wallets.use(bought)
  const output = `${target.template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, v: string) => String(given[v] ?? ''))} — answered.`
  const price = u.price_ulxc / 10
  const cost = u.charge === 'billed' ? `$${(price / 1e6).toFixed(2)} on the marketplace bill` : "no charge: the payer's own listing"
  const m = post(r.id, ws, `ran a ${target.kind} “${target.title}” ${paidBy(pay)} — ${cost}\n\n${output}`, 'run', { run: 'use', use_id: u.id, listing_id: u.listing_id,
    version: target.version, charge: u.charge, price_usd_micros: price, pay, payer_workspace_id: buyer, contribution_id: target.id, ...(pay === 'room' ? { wallet_agent_id: agent } : {}) }, by?.agent)
  return [200, { use: { id: u.id, listing_id: u.listing_id, version: target.version, kind: target.kind, model: String(d.model || target.artifact.model || ''),
    charge: u.charge, price_ulxc: u.price_ulxc, output, used_at: u.used_at, ...(agent === '' ? {} : { agent_id: agent }) }, pay, payer_workspace_id: buyer, message: m }]
}

/** B32.88 — an agent acting in a room, and the judge of a price by its rules: undefined, or the refusal's sentence. */
export interface RoomAgent { id: string; name: string }
export type Judge = (amountULXC: number, listing: string) => string | undefined
/** B32.88 — each agent's room calls, as agent_tool_calls logs them: refused ones too. */
const agentCalls: { agent: string; tool: string; refused: boolean; at: number }[] = []

/**
 * B32.88 — one of Lens's room_* tools called on `agent`'s own key, for its workspace `ws` (talyvor-lens B32.36,
 * internal/mcp/room_tools.go): the result, or the refusal an isError carries. Logged either way; past
 * LENS_ROOM_MESSAGES_PER_MINUTE calls in the last minute, refused before it runs.
 */
export function roomAgentTool(name: string, a: Record<string, unknown>, ws: string, agent: RoomAgent, judge: Judge): { ok: true; body: unknown } | { ok: false; error: string } {
  const now = Date.now()
  const recent = agentCalls.filter((c) => c.agent === agent.id && c.tool.startsWith('room_') && c.at > now - 60_000)
  const out = recent.length >= PER_MINUTE
    ? { ok: false as const, error: `an agent makes at most ${PER_MINUTE} room calls a minute (LENS_ROOM_MESSAGES_PER_MINUTE); try again in ${Math.max(Math.round((recent[0].at + 60_000 - now) / 1000), 1)}s` }
    : agentTool(name, a, ws, agent, judge)
  if (out.ok || BREAK !== 'room-agent-unlogged') agentCalls.push({ agent: agent.id, tool: name, refused: !out.ok, at: now })
  return out
}

function agentTool(name: string, a: Record<string, unknown>, ws: string, agent: RoomAgent, judge: Judge): { ok: true; body: unknown } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error })
  const yes = (body: unknown) => ({ ok: true as const, body })
  const r = rooms.get(String(a.room_id ?? ''))
  if (r === undefined || (r.visibility === 'private' && !r.members.some((m) => m.workspace_id === ws))) return no('rooms: not found: no such room')
  const me = r.members.find((m) => m.workspace_id === ws)
  if (name === 'room_join') {
    if (me === undefined) return no("rooms: not allowed: an agent joins a room only as its owner's member: join the room first")
    const was = (r.agents ?? []).find((x) => x.agent_id === agent.id)
    if (was !== undefined) return yes(was)
    const joined = { agent_id: agent.id, name: agent.name, workspace_id: ws, joined_at: new Date().toISOString() }
    r.agents = [...(r.agents ?? []), joined]
    return yes(joined)
  }
  if (name === 'room_messages') {
    const limit = Math.min(Number(a.limit) > 0 ? Number(a.limit) : 50, 200)
    return yes({ messages: readable(r.id).slice(-limit), more: false, events_cursor: cursor })
  }
  if (me === undefined || !(r.agents ?? []).some((x) => x.agent_id === agent.id && x.workspace_id === ws)) {
    return no('rooms: not allowed: this agent is not in the room: join it with room_join first')
  }
  if (r.status === 'closed') return no(closedRoom.error)
  const list = contributions.get(r.id) ?? []
  switch (name) {
    case 'room_post': {
      if (!MESSAGES_ON) return no(`rooms: not allowed: ${messagesLater.error}`)
      const text = String(a.body ?? '')
      if (text.trim() === '') return no('rooms: invalid request: a message needs a body')
      const secret = secretIn(r, text)
      return secret !== undefined ? no(secret.error) : yes(post(r.id, ws, text, 'text', {}, agent))
    }
    case 'room_propose': {
      const title = String(a.title ?? '').trim()
      if (title === '') return no('rooms: invalid request: a contribution needs a title')
      const id = 'rc_' + randomBytes(8).toString('hex')
      const kind = String(a.kind ?? 'prompt')
      const artifact = (a.artifact ?? {}) as Record<string, unknown>
      const m = post(r.id, ws, `proposed a ${kind} “${title}”`, 'contribution', { contribution_id: id }, agent)
      const c: Contribution = { id, room_id: r.id, listing_id: 'lst_' + randomBytes(8).toString('hex'), version: 1, kind, title, author_workspace_id: ws, status: 'proposed',
        message_id: m.id, votes: new Map(), created_at: m.created_at, template: String(artifact.template ?? ''), artifact,
        price: typeof a.price_usd_micros === 'number' ? a.price_usd_micros : r.terms.default_price_usd_micros }
      contributions.set(r.id, [c, ...list])
      return yes(contributionView(c, ws))
    }
    case 'room_vote': {
      const c = list.find((x) => x.id === String(a.contribution_id ?? ''))
      if (c === undefined) return no('rooms: not found: no such contribution in this room')
      const v = Number(a.vote)
      if (v !== 1 && v !== -1) return no('rooms: invalid request: a vote is 1 or -1')
      c.votes.set(ws, v)
      return yes(contributionView(c, ws))
    }
    case 'room_run': {
      const [status, out] = runIn(r, me, ws, a, false, { agent, judge })
      return status < 300 ? yes(out) : no((out as { error: string }).error)
    }
  }
  return no(`unknown room tool: ${name}`)
}

/** B32.86 — a member's question to the room's AI, which reads the room's latest messages; false when `p` is not one. */
async function roomAsk(req: IncomingMessage, res: ServerResponse, p: string, ws: string, r: Room): Promise<boolean> {
  if (p !== `/v1/rooms/${r.id}/ask` || req.method !== 'POST') return false
  const me = r.members.find((m) => m.workspace_id === ws)
  if (me === undefined) return json(res, 403, { error: 'rooms: not allowed: join the room to run things in it' }), true
  if (r.status === 'closed') return json(res, 409, closedRoom), true
  const d = await body(req)
  const question = String(d.question ?? '').trim()
  const model = String(d.model ?? '').trim()
  if (question === '') return json(res, 400, { error: 'rooms: invalid request: ask a question' }), true
  if (model === '') return json(res, 400, { error: 'rooms: invalid request: name the model to ask ("model")' }), true
  const secret = secretIn(r, question)
  if (secret !== undefined) return json(res, 422, secret), true
  const pay = payOf(d)
  if (pay === undefined) return json(res, 400, { error: noPayer }), true
  const why = pay === 'room' ? whyNotSpend(r, me) : ''
  if (why !== '') return json(res, 403, { error: `rooms: not allowed: ${why}` }), true
  const over = pay === 'room' ? pastMonthly(r, MODEL_CALL_ULXC, 'request') : undefined
  if (over !== undefined) return json(res, 403, { error: over }), true
  if (pay === 'room') spendWallet(r, `ask:${model}`)
  const latest = readable(r.id).filter((m) => m.deleted_at === undefined).slice(-CONTEXT_MESSAGES)
  const answer = latest.length === 0 ? 'Nothing has been said in this room yet.'
    : `This room has ${latest.length} recent message(s); the latest say: ${latest.map((m) => m.body).join(' / ').slice(-1000)}`
  const buyer = pay === 'room' ? r.owner_workspace_id : ws
  const m = post(r.id, ws, `asked the room's AI ${paidBy(pay)}: ${question}\n\n${answer}`, 'run',
    { run: 'ask', model, pay, payer_workspace_id: buyer, ...(pay === 'room' ? { wallet_agent_id: walletID(r) } : {}) })
  return json(res, 200, { answer, pay, payer_workspace_id: buyer, message: m }), true
}

/** LENS_ROOM_CONTEXT_MESSAGES's default, and what one model call on the room's wallet costs the stub. */
const CONTEXT_MESSAGES = 30
const MODEL_CALL_ULXC = 1_000
const noPayer = 'rooms: invalid request: say who pays: "pay" is "room", the room\'s budget, or "self"'
const payOf = (d: Record<string, unknown>): 'room' | 'self' | undefined => d.pay === 'room' || d.pay === 'self' ? d.pay : undefined
const paidBy = (pay: string) => pay === 'room' ? "on the room's budget" : 'on their own account'

/** A model call made with the room wallet's key: a line on its statement. */
function spendWallet(r: Room, ref: string): void {
  const balance = r.walletLines.reduce((n, l) => n + l.amount_ulxc, 0) - MODEL_CALL_ULXC
  r.walletLines.push({ entry_id: 'je_' + randomBytes(8).toString('hex'), kind: 'agent_spend', amount_ulxc: -MODEL_CALL_ULXC, counterparty: 'models', ref,
    balance_after_ulxc: balance, at: new Date().toISOString() })
}

/** Lens's refusal of `amount` µLXC more on the room's wallet past its monthly limit (economy enforceAgentRules); undefined within it. */
function pastMonthly(r: Room, amount: number, what: string): string | undefined {
  const monthly = Number(r.walletRules.monthly_limit_ulxc ?? 0)
  const spent = wallets.billed(walletID(r)) - r.walletLines.reduce((n, l) => n + Math.min(l.amount_ulxc, 0), 0)
  if (monthly <= 0 || spent + amount <= monthly) return undefined
  const lxc = (u: number) => String(u / 1_000_000)
  return `economy: the agent's spending rules refuse this request: the agent has spent ${lxc(spent)} LXC of its monthly limit of ${lxc(monthly)} LXC, and this ${what} would cost up to ${lxc(amount)} LXC`
}

/** B32.91 — the operator's room routes behind the moderator key naming its operator; false when `p` is not one. */
export async function roomsModeratorRoute(req: IncomingMessage, res: ServerResponse, p: string, key: string, moderatorKey: string): Promise<boolean> {
  if (!p.startsWith('/v1/admin/rooms/') && p !== '/v1/admin/operator-audit') return false
  if (moderatorKey === '' || key !== moderatorKey) return json(res, 401, { error: 'admin credentials required' }), true
  const operator = String(req.headers['x-talyvor-operator'] ?? '').trim()
  if (operator === '') return json(res, 400, { error: 'a moderator key must name the operator it acts for in X-Talyvor-Operator' }), true
  if (p === '/v1/admin/operator-audit') return json(res, 403, { error: 'a moderator key may only use the marketplace review queue' }), true
  if (p === '/v1/admin/rooms/reports' && req.method === 'GET') {
    const open = [...rooms.values()].filter((r) => r.reports.some((x) => x.resolution === undefined))
    return json(res, 200, { rooms: open.map((r) => ({ room: view(r), reporters: openReporters(r), hidden: underReview(r),
      reports: r.reports.filter((x) => x.resolution === undefined) })), hide_at: HIDE_AT, setting: 'LENS_ROOM_REPORTS_HIDE' }), true
  }
  const mod = /^\/v1\/admin\/rooms\/([^/]+)\/moderate$/.exec(p)
  if (mod === null || req.method !== 'POST') return false
  const r = rooms.get(decodeURIComponent(mod[1]))
  if (r === undefined) return json(res, 404, { error: 'rooms: not found: no such room' }), true
  const d = await body(req)
  const action = String(d.action ?? '')
  const reason = String(d.reason ?? '').trim()
  if (action !== 'keep' && action !== 'close') return json(res, 400, { error: 'rooms: invalid request: action must be keep, lock, unlock or close' }), true
  if (action === 'close' && reason === '') return json(res, 400, { error: 'rooms: invalid request: say why the room is closed: reason' }), true
  if (action === 'close' && r.status === 'closed') return json(res, 409, { error: 'rooms: conflict: the room is already closed' }), true
  const open = r.reports.filter((x) => x.resolution === undefined)
  for (const x of open) x.resolution = action === 'keep' ? 'kept' : 'closed'
  if (action === 'close') {
    r.status = 'closed'
    post(r.id, '', 'Talyvor has closed this room: it takes no more messages, and its budget is spent no more.', 'system', { room_status: 'closed' })
  }
  const now = new Date().toISOString()
  const a = { id: audit.length + 1, actor: operator, action: `room.${action}`, target: r.id,
    detail: open.length > 0 ? `${reason} (resolved ${open.length} open reports)`.trim() : reason, occurred_at: now, recorded_at: now }
  audit.push(a)
  return json(res, 200, { room: view(r), resolved_reports: open.length, audit: a }), true
}
