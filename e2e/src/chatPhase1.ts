// B68.20 — Talyvor Chat Phase 1 (B68.1), five scenarios, each once a run on a workspace of its own.
//
// chats-home: after sign-in the first screen is Chats, and an agent with a request waiting is its first row with the count,
//   above an agent whose chat is newer. Lens's GET /v1/workspaces/{ws}/chats (B68.5) and the rows the web draws (B68.8).
// agent-thread-approve: an agent asks above its approval amount; in its chat the request card's Approve goes up signed with the
//   passkey (B68.10), the agent's retry is paid once on both accounts, the decision card and the receipt land in that order in
//   Lens's thread (B68.4) and on the screen, and the agent's row on Chats waits for nothing.
// owner-agent-message: the owner writes in the chat's message box (B68.9); the agent's own key reads it with
//   read_owner_messages and answers with message_owner (B68.3), and the answer shows in the chat after the owner's message.
//   The agent holds no money, so the reply turn Lens starts for the owner's message is refused by its rules and asks no model.
// room-row: a Room's row in Chats shows its tasks and the money its wallet holds, as Lens words them, and opens the Room with its
//   tasks and no message list or message box (B68.13).
// room-message-off: a Room message answers 403 ROOM_MESSAGES_LATER, the room's messages read empty and its tasks still answer
//   (Lens B68.12).
//
// The two Room scenarios need the workspace to have Rooms (Lens's areas, B59.1). Until Lens lists Rooms for every workspace
// (talyvor-lens B68.68), the run switches it on with the operator's admin key, and without that key they are a SKIP.
// Nothing here asks a model; the money is 0.4 LXC moved between two agents of one workspace.

import { ACTION_TIMEOUT_MS, fail } from './bank.ts'
import type { AgentApproval, AgentLine, Answered, LensClient, SyntheticUser } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { turnOnPasskey } from './pocketProblems/press.ts'
import { notMessagesLater } from './roomMessagesLater.ts'
import { CannotTest, type Scenario, type ScenarioCtx, type Verdict } from './scenarios.ts'

const ITEMS = ['B68.1', 'B68.20'] as const
const FUND_ULXC = 400_000
const APPROVAL_ABOVE_ULXC = 50_000
const PAY_ULXC = 100_000
/** How long the screen may take to show what Lens already holds. */
const SHOW_MS = 30_000

const said = <T>(r: Answered<T>): string => `${r.status} ${r.ok ? JSON.stringify(r.value).slice(0, 300) : `"${r.error}"`}`

/** Lens economy.ChatRow (talyvor-lens internal/economy/chat_list.go), as GET /v1/workspaces/{ws}/chats answers it. */
export interface LensChatRow {
  kind: 'agent' | 'room' | 'help'
  id: string
  name: string
  line: string
  preview: string
  at: string | null
  waiting: number
  unread: number
  tasks?: { total: number; taken: number }
  held?: { minor: number; currency: string }
}

/** Lens economy.ThreadMessage. */
export interface LensThreadMessage { id: string; author: 'owner' | 'agent'; author_id: string; body: string; created_at: string; stopped?: string }

/** Lens economy.ThreadItem (internal/economy/agent_thread_timeline.go). */
export interface LensThreadItem {
  kind: 'message' | 'request' | 'decision' | 'receipt'
  at: string
  message?: LensThreadMessage
  request?: { approval_id: string; outcome?: string }
  receipt?: { id: string; approved: boolean; approval_id?: string }
}

/** One row of Chats as the web draws it (apps/web/src/areas/lens/ChatsPage.tsx). */
export interface ShownRow { id: string; label: string; preview: string; waiting: number; unread: number }

/** One item of an agent's chat as the web draws it (AgentThread.tsx): its data-testid and its words. */
export interface ShownItem { kind: 'thread-request' | 'thread-decision' | 'thread-receipt' | 'thread-bubble'; text: string }

/** What pressing Approve on the request card sent, what the BFF answered, and the card's words before it. */
export interface Approved { card: string; sent: string; status: number; body: string }

/** A Room as the web opens it from its row: where it landed, whether its task shows, and whether any message list or box does. */
export interface RoomShown { path: string; task: boolean; messageList: boolean; messageBox: boolean }

/** The screens these scenarios press and read. The nightly's are the web app's, in the tester's browser (onTheWeb). */
export interface ChatScreens {
  /** The app opened at '/': where it landed and the rows of Chats. */
  home(ctx: ScenarioCtx): Promise<{ path: string; rows: ShownRow[] } | string>
  /** The rows of Chats under a filter ('' for All). */
  rows(ctx: ScenarioCtx, filter: '' | 'agents' | 'rooms'): Promise<ShownRow[] | string>
  /** Turns on the passkey, lets `unsigned` check Lens refuses an unsigned approval, then presses Approve on the request card. */
  approve(ctx: ScenarioCtx, agentID: string, approvalID: string, unsigned: () => Promise<string | undefined>): Promise<Approved | string>
  /** The agent's chat once every one of `words` shows in it (or SHOW_MS has passed): its cards and bubbles in order. */
  thread(ctx: ScenarioCtx, agentID: string, words: string[]): Promise<ShownItem[] | string>
  /** Writes `body` in the agent's message box and sends it: the BFF's status. */
  write(ctx: ScenarioCtx, agentID: string, body: string): Promise<number | string>
  /** Presses the Room's row on Chats under Rooms. */
  room(ctx: ScenarioCtx, roomID: string, task: string): Promise<RoomShown | string>
}

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()

async function readRows(page: import('playwright').Page): Promise<ShownRow[]> {
  await page.getByTestId('chats-list').or(page.getByTestId('chats-empty')).first().waitFor({ timeout: SHOW_MS })
  const rows: ShownRow[] = []
  for (const row of await page.getByTestId('chat-row').all()) {
    const count = async (id: string) => {
      const c = row.getByTestId(id)
      return (await c.count()) === 0 ? 0 : Number(flat(await c.innerText()))
    }
    rows.push({
      id: (await row.getAttribute('data-chat')) ?? '',
      label: flat(await row.getByTestId('chat-label').innerText()),
      preview: flat(await row.getByTestId('chat-preview').innerText()),
      waiting: await count('chat-waiting'),
      unread: await count('chat-unread'),
    })
  }
  return rows
}

const THREAD_ITEMS = '[data-testid="thread-request"], [data-testid="thread-decision"], [data-testid="thread-receipt"], [data-testid="thread-bubble"]'

/** ChatScreens in the web app, in tabs of the tester's own. */
export const onTheWeb: ChatScreens = {
  async home(ctx) {
    const page = await ctx.app.tab('/')
    try {
      await page.waitForURL((u) => u.pathname === '/chats', { timeout: ACTION_TIMEOUT_MS }).catch(() => undefined)
      const path = new URL(page.url()).pathname
      if (path !== '/chats') return { path, rows: [] }
      return { path, rows: await readRows(page) }
    } finally {
      await page.close()
    }
  },
  async rows(ctx, filter) {
    const page = await ctx.app.tab(filter === '' ? '/chats' : `/chats?filter=${filter}`)
    try {
      return await readRows(page)
    } catch (e) {
      return `Chats drew no list: ${(e as Error).message.split('\n')[0]}`
    } finally {
      await page.close()
    }
  },
  async approve(ctx, agentID, approvalID, unsigned) {
    const page = await ctx.app.tab(`/chats?chat=${encodeURIComponent(agentID)}`)
    try {
      const made = await turnOnPasskey(ctx, page)
      if (made !== undefined) return made
      const refused = await unsigned()
      if (refused !== undefined) return refused
      const card = page.getByTestId('thread-request')
      await card.waitFor({ timeout: SHOW_MS }).catch(() => undefined)
      const approve = card.getByRole('button', { name: 'Approve', exact: true })
      const words = flat(await card.innerText().catch(() => ''))
      if (!(await approve.isEnabled().catch(() => false))) return `the request card in the chat offers no Approve to press; it reads "${words.slice(0, 300) || '(no card)'}"`
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/agents/approvals/${approvalID}/approve`, { timeout: SHOW_MS }),
        approve.click({ timeout: ACTION_TIMEOUT_MS }),
      ])
      return { card: words, sent: res.request().postData() ?? '', status: res.status(), body: (await res.text().catch(() => '')).slice(0, 300) }
    } finally {
      await page.close()
    }
  },
  async thread(ctx, agentID, words) {
    const page = await ctx.app.tab(`/chats?chat=${encodeURIComponent(agentID)}`)
    try {
      const thread = page.getByTestId('thread')
      await thread.waitFor({ timeout: SHOW_MS })
      const until = Date.now() + SHOW_MS
      for (;;) {
        await page.getByTestId('thread-first-line').waitFor({ timeout: SHOW_MS }).catch(() => undefined)
        const items: ShownItem[] = []
        for (const el of await thread.locator(THREAD_ITEMS).all()) {
          items.push({ kind: (await el.getAttribute('data-testid')) as ShownItem['kind'], text: flat(await el.innerText()) })
        }
        const all = items.map((i) => i.text).join(' ')
        if (words.every((w) => all.includes(w)) || Date.now() > until) return items
        await page.waitForTimeout(2_000)
        await page.reload()
      }
    } finally {
      await page.close()
    }
  },
  async write(ctx, agentID, body) {
    const page = await ctx.app.tab(`/chats?chat=${encodeURIComponent(agentID)}`)
    try {
      const box = page.getByTestId('thread-composer').getByRole('textbox')
      await box.waitFor({ timeout: SHOW_MS })
      await box.fill(body)
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/agents/${agentID}/messages`, { timeout: SHOW_MS }),
        page.getByTestId('thread-composer').getByRole('button', { name: 'Send', exact: true }).click({ timeout: ACTION_TIMEOUT_MS }),
      ])
      return res.status()
    } catch (e) {
      return `the chat's message box could not send: ${(e as Error).message.split('\n')[0]}`
    } finally {
      await page.close()
    }
  },
  async room(ctx, roomID, task) {
    const page = await ctx.app.tab('/chats?filter=rooms')
    try {
      const row = page.locator(`[data-testid="chat-row"][data-chat="${roomID}"]`)
      await row.waitFor({ timeout: SHOW_MS }).catch(() => undefined)
      if ((await row.count()) === 0) return `Chats under Rooms shows no row for room ${roomID}`
      await Promise.all([page.waitForURL((u) => u.pathname.startsWith('/rooms/'), { timeout: ACTION_TIMEOUT_MS }).catch(() => undefined), row.click()])
      const shown = await page.getByText(task).first().waitFor({ timeout: SHOW_MS }).then(() => true, () => false)
      return {
        path: new URL(page.url()).pathname,
        task: shown,
        messageList: (await page.getByRole('list', { name: 'Messages' }).count()) > 0,
        messageBox: (await page.getByRole('textbox', { name: /^Message/ }).count()) > 0,
      }
    } finally {
      await page.close()
    }
  },
}

/** Lens's chat list for the owner. */
async function chats(ctx: ScenarioCtx, when: string): Promise<LensChatRow[]> {
  const got = await ctx.env.lens.act<{ chats: LensChatRow[] | null }>(ctx.app.user, 'GET', '/v1/workspaces/{ws}/chats')
  ctx.evidence.push({ note: `Lens's chat list ${when}`, answer: said(got) })
  if (!got.ok) throw new Error(`Lens's chat list ${when} answered ${got.status} ${got.error}`)
  return got.value.chats ?? []
}

/** Lens's thread of `agentID`, oldest first, every page. */
async function thread(ctx: ScenarioCtx, agentID: string, when: string): Promise<LensThreadItem[]> {
  const pages: LensThreadItem[][] = []
  let cursor = ''
  for (let i = 0; i < 10; i++) {
    const got = await ctx.env.lens.act<{ items: LensThreadItem[] | null; next_cursor?: string }>(ctx.app.user, 'GET',
      `/v1/workspaces/{ws}/agents/${agentID}/thread${cursor === '' ? '' : `?cursor=${encodeURIComponent(cursor)}`}`)
    if (!got.ok) throw new Error(`Lens's thread of ${agentID} ${when} answered ${got.status} ${got.error}`)
    pages.unshift(got.value.items ?? [])
    cursor = got.value.next_cursor ?? ''
    if (cursor === '') break
  }
  const items = pages.flat()
  ctx.evidence.push({ note: `Lens's thread of ${agentID} ${when}`, answer: items.map(itemLine).join(' | ').slice(0, 600) })
  return items
}

const itemLine = (i: LensThreadItem): string =>
  i.kind === 'message' ? `${i.message?.author} "${i.message?.body.slice(0, 60)}"`
    : i.kind === 'receipt' ? `receipt ${i.receipt?.id}${i.receipt?.approved ? ` approved ${i.receipt.approval_id}` : ''}`
      : `${i.kind} ${i.request?.approval_id}${i.request?.outcome ? ` ${i.request.outcome}` : ''}`

/** The agent `payer`, funded, asking above APPROVAL_ABOVE_ULXC, with its own key; and a payee agent. */
async function asker(ctx: ScenarioCtx, name: string): Promise<{ payer: { id: string; name: string }; payee: { id: string; name: string }; key: string } | string> {
  const { lens } = ctx.env
  const user = ctx.app.user
  const payer = await lens.createAgent(user, `${name} ${RUN_SALT}`)
  const payee = await lens.createAgent(user, `${name} payee ${RUN_SALT}`)
  const book = await lens.agentBook(user)
  if (book.unallocated_ulxc < FUND_ULXC) throw new CannotTest(`the workspace has ${book.unallocated_ulxc} µLXC free, under the ${FUND_ULXC} µLXC its agent is funded`)
  await lens.fundAgent(user, payer.id, FUND_ULXC)
  const rules = await lens.act(user, 'PUT', `/v1/workspaces/{ws}/agents/${payer.id}/rules`, { ...await lens.agentRules(user, payer.id), approval_above_ulxc: APPROVAL_ABOVE_ULXC })
  ctx.evidence.push({ note: `${payer.name} asks its owner above ${APPROVAL_ABOVE_ULXC} µLXC`, answer: said(rules) })
  if (!rules.ok) return `setting ${payer.name}'s approval amount to ${APPROVAL_ABOVE_ULXC} µLXC answered ${said(rules)}`
  const k = await lens.act<{ key: string }>(user, 'POST', `/v1/workspaces/{ws}/agents/${payer.id}/keys`, { name: name })
  if (!k.ok) return `issuing ${payer.name} a key answered ${said(k)}`
  return { payer, payee, key: k.value.key }
}

/** The payer pays the payee PAY_ULXC on its key: held (the approval it filed) or paid. */
async function pay(ctx: ScenarioCtx, a: { payer: { id: string; name: string }; payee: { id: string; name: string }; key: string }, note: string) {
  const got = await ctx.env.lens.payAsAgent(a.key, ctx.app.user.workspaceID, a.payer.id, a.payee.id, PAY_ULXC, `chat ${RUN_SALT}`)
  ctx.evidence.push({ note: `${a.payer.name} pays ${a.payee.name} ${PAY_ULXC} µLXC on its key, ${note}`, answer: got.ok ? `${got.status} ${got.value.entry_id}` : `${got.status} ${got.error}` })
  return got
}

export function chatsHome(screens: ChatScreens = onTheWeb): Scenario {
  return {
    id: 'chats-home',
    owner: 'talyvor-suite',
    own: true,
    agents: 3,
    feature: 'Chats',
    items: [...ITEMS, 'B68.5', 'B68.7', 'B68.8'],
    title: 'after sign-in the first screen is Chats, and the agent with a request waiting for your yes is its first row, with its count, ' +
      'above an agent whose chat is newer',
    run: async (ctx): Promise<Verdict> => {
      const a = await asker(ctx, 'Chats home asker')
      if (typeof a === 'string') return fail(a)
      const held = await pay(ctx, a, 'above its approval amount')
      if (held.ok || !held.held) return fail(`${PAY_ULXC} µLXC above ${a.payer.name}'s approval amount must wait for its owner, naming an approval; Lens answered ${held.status} ${held.ok ? held.value.entry_id : held.error}`)
      // A chat newer than the request: the owner writes to another agent, which holds no money, so no reply turn is paid.
      const newer = await ctx.env.lens.createAgent(ctx.app.user, `Chats home newer ${RUN_SALT}`)
      const wrote = await ctx.env.lens.act(ctx.app.user, 'POST', `/v1/workspaces/{ws}/agents/${newer.id}/messages`, { body: `Morning, ${newer.name}.` })
      ctx.evidence.push({ note: `the owner writes to ${newer.name}, after the request`, answer: said(wrote) })
      if (!wrote.ok) return fail(`the owner writing to ${newer.name} on Lens answered ${said(wrote)}`)

      const list = await chats(ctx, 'with one request waiting')
      const first = list[0]
      if (first?.id !== a.payer.id || first.waiting !== 1) {
        return fail(`Lens's chat list must put ${a.payer.name}, with one request waiting, first with waiting 1; it starts ` +
          `${first ? `${first.name} with waiting ${first.waiting}` : 'with no row'} (${list.map((r) => `${r.name}:${r.waiting}`).join(', ')})`)
      }

      const shown = await screens.home(ctx)
      if (typeof shown === 'string') return fail(shown)
      ctx.evidence.push({ note: 'the app opened at /', answer: `${shown.path}: ${JSON.stringify(shown.rows).slice(0, 500)}` })
      if (shown.path !== '/chats') return fail(`after sign-in the app must open on Chats (/chats); opened at / it landed on ${shown.path}`)
      const top = shown.rows[0]
      if (top?.id !== a.payer.id || top.waiting !== 1 || top.label !== 'AI agent') {
        return fail(`Chats' first row must be ${a.payer.name}, labelled "AI agent", with 1 waiting for your yes; it is ` +
          `${top ? `${top.id} "${top.label}" with ${top.waiting} waiting` : 'none'}`)
      }
      if (!shown.rows.some((r) => r.id === newer.id && r.waiting === 0)) return fail(`Chats must list ${newer.name}, waiting for nothing, below; its rows are ${JSON.stringify(shown.rows).slice(0, 300)}`)
      return { pass: true, detail: `opened at /, the app landed on Chats with ${a.payer.name} first, "AI agent", 1 waiting for your yes, above ${newer.name}, written to after it` }
    },
  }
}

export function agentThreadApprove(screens: ChatScreens = onTheWeb): Scenario {
  return {
    id: 'agent-thread-approve',
    owner: 'talyvor-suite',
    own: true,
    agents: 2,
    feature: 'Chats',
    items: [...ITEMS, 'B68.4', 'B68.9', 'B68.10'],
    title: "an agent asks above its approval amount; Approve on the request card in its chat goes up signed with the passkey, its retry " +
      'is paid once on both accounts, the decision card and the receipt land in that order, and its row on Chats waits for nothing',
    run: async (ctx): Promise<Verdict> => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const a = await asker(ctx, 'Thread asker')
      if (typeof a === 'string') return fail(a)
      const held = await pay(ctx, a, 'above its approval amount')
      if (held.ok || !held.held) return fail(`${PAY_ULXC} µLXC above ${a.payer.name}'s approval amount must wait for its owner, naming an approval; Lens answered ${held.status} ${held.ok ? held.value.entry_id : held.error}`)
      const id = held.held
      const before = (await chats(ctx, 'with the request waiting')).find((r) => r.id === a.payer.id)
      if (before?.waiting !== 1) return fail(`Lens's chat list must show ${a.payer.name} with 1 waiting; it shows ${before ? before.waiting : 'no row'}`)

      const lines = async () => ({ payer: await lens.agentLines(user, a.payer.id), payee: await lens.agentLines(user, a.payee.id) })
      const unsigned = async (): Promise<string | undefined> => {
        const was = await lines()
        const r = await lens.act(user, 'POST', `/v1/workspaces/{ws}/agents/approvals/${id}/approve`, {})
        ctx.evidence.push({ note: 'with a passkey on, the owner approves on Lens, unsigned', answer: said(r) })
        const now = await lines()
        if (r.status !== 403) return `with a passkey on, an unsigned approval must be refused 403; Lens answered ${said(r)}`
        if (now.payer.length !== was.payer.length || now.payee.length !== was.payee.length) return 'the refused unsigned approval posted on an agent\'s account'
        return undefined
      }
      const pressed = await screens.approve(ctx, a.payer.id, id, unsigned)
      if (typeof pressed === 'string') return fail(pressed)
      ctx.evidence.push({ note: 'Approve on the request card in the chat', answer: `sent ${pressed.sent.slice(0, 200)} — ${pressed.status} ${pressed.body} — the card read "${pressed.card.slice(0, 300)}"` })
      if (!pressed.card.includes('Needs your yes') || !pressed.card.includes(`${a.payer.name} wants to pay`)) {
        return fail(`the request card must say "Needs your yes" and "${a.payer.name} wants to pay"; it read "${pressed.card.slice(0, 300)}"`)
      }
      let sent: Record<string, unknown> = {}
      try { sent = JSON.parse(pressed.sent || '{}') as Record<string, unknown> } catch { /* sent stays empty: the failure below */ }
      if (typeof sent.assertion !== 'object' || sent.assertion === null) return fail(`with a passkey on, Approve on the card must go up signed {assertion}; it sent ${pressed.sent.slice(0, 200) || 'no body'}`)
      if (pressed.status !== 200) return fail(`Approve on the card, signed, must answer 200; the BFF answered ${pressed.status} ${pressed.body}`)
      const approval = (await lens.agentApprovals(user)).find((x: AgentApproval) => x.id === id)
      if (approval?.status !== 'approved') return fail(`approved from the chat, ${id} must read approved on Lens; it reads ${approval?.status ?? 'nowhere'}`)

      // The agent's retry is paid once: one line out of its account and one into the payee's.
      const was = await lines()
      const paid = await pay(ctx, a, 'once approved')
      const now = await lines()
      const added = (n: AgentLine[], o: AgentLine[]) => n.filter((l) => !o.some((x) => x.entry_id === l.entry_id))
      const out = added(now.payer, was.payer)
      const into = added(now.payee, was.payee)
      if (!paid.ok || out.length !== 1 || out[0].amount_ulxc !== -PAY_ULXC || into.length !== 1 || into[0].amount_ulxc !== PAY_ULXC) {
        return fail(`approved, ${a.payer.name}'s retry must be paid once: ${-PAY_ULXC} µLXC on its account and ${PAY_ULXC} on ${a.payee.name}'s; ` +
          `Lens answered ${paid.status} and posted ${[...out, ...into].map((l) => `${l.kind} ${l.amount_ulxc}`).join(', ') || 'nothing'}`)
      }

      // Lens's thread: the decision, then the receipt of the payment it approved; no request left waiting.
      const items = await thread(ctx, a.payer.id, 'once paid')
      const decision = items.findIndex((i) => i.kind === 'decision' && i.request?.approval_id === id && i.request.outcome === 'approved')
      const receipt = items.findIndex((i) => i.kind === 'receipt' && i.receipt?.approved === true && i.receipt.approval_id === id)
      if (decision < 0 || receipt < 0 || receipt < decision || items.some((i) => i.kind === 'request')) {
        return fail(`${a.payer.name}'s thread must hold the approved decision on ${id} and then the receipt of the payment it approved, with no request ` +
          `left; it holds ${items.map(itemLine).join(' | ').slice(0, 400) || 'nothing'}`)
      }

      // The chat shows them in the same order, and Chats' row waits for nothing.
      const shown = await screens.thread(ctx, a.payer.id, ['Approved', 'Receipt'])
      if (typeof shown === 'string') return fail(shown)
      ctx.evidence.push({ note: `${a.payer.name}'s chat once paid`, answer: shown.map((s) => `${s.kind}: ${s.text.slice(0, 80)}`).join(' | ').slice(0, 600) })
      const card = shown.findIndex((s) => s.kind === 'thread-decision' && s.text.includes('Approved'))
      const slip = shown.findIndex((s) => s.kind === 'thread-receipt' && s.text.includes('Approved'))
      if (card < 0 || slip < 0 || slip < card || shown.some((s) => s.kind === 'thread-request')) {
        return fail(`the chat must show the decision card "Approved" and then the receipt of the approved payment, with no request card left; it shows ` +
          `${shown.map((s) => s.kind).join(', ') || 'nothing'}`)
      }
      const rows = await screens.rows(ctx, '')
      if (typeof rows === 'string') return fail(rows)
      const row = rows.find((r) => r.id === a.payer.id)
      if (row === undefined || row.waiting !== 0) return fail(`once approved, ${a.payer.name}'s row on Chats must wait for nothing; it shows ${row ? `${row.waiting} waiting` : 'no row'}`)
      return {
        pass: true,
        detail: `${id} approved from its card in the chat, signed {assertion}; the retry paid ${PAY_ULXC} µLXC once (${out[0].entry_id} out, ${into[0].entry_id} in); ` +
          `the thread holds the decision then the receipt, the chat shows them in that order, and the row waits for nothing`,
      }
    },
  }
}

/** One tools/call on POST /mcp with an agent's own key: its result's text, or why there is none. */
async function tool(ctx: ScenarioCtx, key: string, name: string, args: Record<string, unknown>): Promise<{ text: string } | string> {
  const got = await ctx.env.lens.as(key, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  ctx.evidence.push({ note: `the agent calls ${name}`, answer: `${got.status} ${got.text.slice(0, 400)}` })
  let body: { result?: { content?: { text?: string }[]; isError?: boolean }; error?: { message?: string } } = {}
  try { body = JSON.parse(got.text) as typeof body } catch { /* the status and text say what happened */ }
  if (got.status !== 200 || body.result === undefined || body.result.isError === true) return `${name} on the agent's key answered ${got.status} ${(body.result?.content?.[0]?.text ?? body.error?.message ?? got.text).slice(0, 300)}`
  return { text: body.result.content?.[0]?.text ?? '' }
}

export function ownerAgentMessage(screens: ChatScreens = onTheWeb): Scenario {
  return {
    id: 'owner-agent-message',
    owner: 'talyvor-suite',
    own: true,
    agents: 1,
    feature: 'Chats',
    items: [...ITEMS, 'B68.2', 'B68.3', 'B68.9'],
    title: "the owner writes in an agent's chat; the agent's own key reads it with read_owner_messages and answers with message_owner, " +
      "and the answer shows in the chat after the owner's message",
    run: async (ctx): Promise<Verdict> => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const agent = await lens.createAgent(user, `Messages ${RUN_SALT}`)
      const k = await lens.act<{ key: string }>(user, 'POST', `/v1/workspaces/{ws}/agents/${agent.id}/keys`, { name: 'owner-agent-message' })
      if (!k.ok) return fail(`issuing ${agent.name} a key answered ${said(k)}`)
      const mine = `Which supplier did you pick for the run ${RUN_SALT}?`
      const theirs = `The cheaper one, for the run ${RUN_SALT}.`

      const status = await screens.write(ctx, agent.id, mine)
      ctx.evidence.push({ note: `the owner writes "${mine}" in ${agent.name}'s chat`, answer: String(status) })
      if (typeof status === 'string') return fail(status)
      if (status !== 201) return fail(`sending from the chat's message box must answer 201; the BFF answered ${status}`)

      const read = await tool(ctx, k.value.key, 'read_owner_messages', {})
      if (typeof read === 'string') return fail(read)
      let messages: LensThreadMessage[] = []
      try { messages = (JSON.parse(read.text) as { messages?: LensThreadMessage[] | null }).messages ?? [] } catch { /* none read: the failure below */ }
      if (!messages.some((m) => m.author === 'owner' && m.body === mine)) {
        return fail(`read_owner_messages on ${agent.name}'s key must hand it the owner's "${mine}"; it read ${messages.map((m) => `${m.author} "${m.body.slice(0, 60)}"`).join(', ') || 'nothing'}`)
      }
      const answered = await tool(ctx, k.value.key, 'message_owner', { body: theirs })
      if (typeof answered === 'string') return fail(answered)

      const items = await thread(ctx, agent.id, "once the agent answered")
      const asked = items.findIndex((i) => i.message?.author === 'owner' && i.message.body === mine)
      const reply = items.findIndex((i) => i.message?.author === 'agent' && i.message.body === theirs)
      if (asked < 0 || reply < asked) return fail(`${agent.name}'s thread on Lens must hold the owner's message and then the agent's answer; it holds ${items.map(itemLine).join(' | ').slice(0, 400)}`)

      const shown = await screens.thread(ctx, agent.id, [mine, theirs])
      if (typeof shown === 'string') return fail(shown)
      ctx.evidence.push({ note: `${agent.name}'s chat`, answer: shown.map((s) => `${s.kind}: ${s.text.slice(0, 80)}`).join(' | ').slice(0, 600) })
      const q = shown.findIndex((s) => s.kind === 'thread-bubble' && s.text.includes(mine))
      const r = shown.findIndex((s) => s.kind === 'thread-bubble' && s.text.includes(theirs))
      if (q < 0 || r < q) return fail(`the chat must show the owner's "${mine}" and then ${agent.name}'s "${theirs}", each as a bubble; it shows ${shown.map((s) => `${s.kind} "${s.text.slice(0, 60)}"`).join(', ') || 'nothing'}`)
      return { pass: true, detail: `written in the chat (201), read by ${agent.name}'s key with read_owner_messages, answered with message_owner, and the answer shows after it` }
    },
  }
}

/** Rooms for the owner's workspace: on already, or switched on with the operator's admin key; a SKIP without it. */
async function withRooms(ctx: ScenarioCtx, lens: LensClient, user: SyntheticUser): Promise<void> {
  const areas = await lens.act<{ areas: string[] | null }>(user, 'GET', '/v1/workspaces/{ws}/areas')
  ctx.evidence.push({ note: 'the areas the workspace has', answer: said(areas) })
  if (areas.ok && (areas.value.areas ?? []).includes('rooms')) return
  if (!lens.canAdmin) throw new CannotTest('the workspace has no Rooms until Lens lists them for every workspace (talyvor-lens B68.68), and switching them on needs the admin key: LENS_API_KEY')
  const on = await lens.asAdmin('PUT', `/v1/admin/workspaces/${user.workspaceID}/areas/rooms`, { on: true, actor: 'e2e chat phase 1' })
  ctx.evidence.push({ note: 'the operator switches Rooms on for the workspace', answer: `${on.status} ${on.text.slice(0, 200)}` })
  if (on.status !== 200 && on.status !== 204) throw new Error(`switching Rooms on for ${user.workspaceID} answered ${on.status} ${on.text.slice(0, 200)}`)
}

/** A private Room of the owner's, with one M-size task when `task` is given. */
async function privateRoom(ctx: ScenarioCtx, title: string, task?: string): Promise<string> {
  const { lens } = ctx.env
  const owner = ctx.app.user
  await withRooms(ctx, lens, owner)
  const made = await lens.act<{ id: string }>(owner, 'POST', '/v1/workspaces/{ws}/rooms', {
    title, topic: `e2e-chat-${RUN_SALT}`, visibility: 'private', description: 'A nightly test room.',
  })
  ctx.evidence.push({ note: `the owner opens the private room "${title}"`, answer: said(made) })
  if (!made.ok) throw new Error(`opening a room answered ${said(made)}`)
  const room = `/v1/rooms/${encodeURIComponent(made.value.id)}`
  if (task !== undefined) {
    const card = await lens.act(owner, 'PUT', `${room}/rate-card`, { pool_points: 10000, sizes: [{ size: 'M', hours: 4, points_per_hour: 100 }] })
    if (!card.ok) throw new Error(`publishing the room's rate card answered ${said(card)}`)
    const posted = await lens.act(owner, 'POST', `${room}/tasks`, { title: task, description: 'A task for the chat list.', size: 'M' })
    ctx.evidence.push({ note: `the owner posts the task "${task}"`, answer: said(posted) })
    if (!posted.ok) throw new Error(`posting a task answered ${said(posted)}`)
  }
  return made.value.id
}

export function roomRow(screens: ChatScreens = onTheWeb): Scenario {
  return {
    id: 'room-row',
    owner: 'talyvor-suite',
    own: true,
    feature: 'Chats',
    items: [...ITEMS, 'B68.5', 'B68.13'],
    title: "a Room's row on Chats shows its tasks and the money its wallet holds, and opens the Room with its task and no message list or box",
    run: async (ctx): Promise<Verdict> => {
      const task = `Write the launch FAQ ${RUN_SALT}`
      const id = await privateRoom(ctx, `Chat room ${RUN_SALT}`, task)
      const row = (await chats(ctx, 'with the room open')).find((r) => r.kind === 'room' && r.id === id)
      if (row === undefined) return fail(`Lens's chat list must list the owner's room ${id}`)
      if (row.tasks?.total !== 1 || row.tasks.taken !== 0 || row.held === undefined || !row.preview.startsWith('0 of 1 tasks taken · ') || !row.preview.endsWith(' held')) {
        return fail(`the room's row must count its one task, none taken, and the money held: "0 of 1 tasks taken · … held"; Lens has ` +
          `tasks ${JSON.stringify(row.tasks ?? null)}, held ${JSON.stringify(row.held ?? null)}, "${row.preview}"`)
      }
      const rows = await screens.rows(ctx, 'rooms')
      if (typeof rows === 'string') return fail(rows)
      const shown = rows.find((r) => r.id === id)
      ctx.evidence.push({ note: 'Chats under Rooms', answer: JSON.stringify(rows).slice(0, 400) })
      if (shown?.preview !== row.preview || shown.label !== 'Room') return fail(`Chats under Rooms must show the room labelled "Room" with "${row.preview}"; it shows ${shown ? `"${shown.label}" "${shown.preview}"` : 'no row'}`)
      const opened = await screens.room(ctx, id, task)
      if (typeof opened === 'string') return fail(opened)
      ctx.evidence.push({ note: 'the room opened from its row', answer: JSON.stringify(opened) })
      if (opened.path !== `/rooms/${id}` || !opened.task) return fail(`the row must open /rooms/${id} showing "${task}"; it opened ${opened.path}${opened.task ? '' : ' without the task'}`)
      if (opened.messageList || opened.messageBox) return fail(`a Room opens with no message list and no message box until encrypted groups; it shows ${[opened.messageList && 'a message list', opened.messageBox && 'a message box'].filter(Boolean).join(' and ')}`)
      return { pass: true, detail: `the room's row reads "${row.preview}" on Lens and on Chats, labelled Room, and opens /rooms/${id} with its task and no messages` }
    },
  }
}

export function roomMessageOff(): Scenario {
  return {
    id: 'room-message-off',
    owner: 'talyvor-lens',
    own: true,
    feature: 'Chats',
    items: [...ITEMS, 'B68.12'],
    title: 'a Room message answers 403 ROOM_MESSAGES_LATER with its words, the room reads no messages, and its tasks still answer',
    run: async (ctx): Promise<Verdict> => {
      const { lens } = ctx.env
      const owner = ctx.app.user
      const id = await privateRoom(ctx, `Quiet room ${RUN_SALT}`)
      const room = `/v1/rooms/${encodeURIComponent(id)}`
      const post = await lens.as(owner.token, 'POST', `${room}/messages`, { body: `Hello room ${RUN_SALT}` })
      ctx.evidence.push({ note: 'the owner posts a room message', answer: `${post.status} ${post.text.slice(0, 300)}` })
      const wrong = notMessagesLater(post.status, post.text)
      if (wrong !== undefined) return fail(`a room message must be refused until encrypted groups: it ${wrong}`)
      const read = await lens.roomMessages(owner, id)
      ctx.evidence.push({ note: 'the room\'s messages', answer: `${read.length}` })
      if (read.length > 0) return fail(`the room must read no messages; it reads ${read.length}: ${JSON.stringify(read.map((m) => m.body)).slice(0, 200)}`)
      const tasks = await lens.act<unknown[]>(owner, 'GET', `${room}/tasks`)
      ctx.evidence.push({ note: 'the room\'s tasks', answer: said(tasks) })
      if (!tasks.ok) return fail(`the room's tasks must still answer while its messages are off; Lens answered ${said(tasks)}`)
      return { pass: true, detail: `a room message answered 403 ROOM_MESSAGES_LATER with its words, the room read no messages and its tasks answered ${tasks.status}` }
    },
  }
}

/** The five, in the order a journey plays them. */
export function chatPhase1(): Scenario[] {
  return [chatsHome(), agentThreadApprove(), ownerAgentMessage(), roomRow(), roomMessageOff()]
}
