// B68.106 — included agent answers, one per reply turn (Lens B68.94, B68.100), once a run on a Solo tester of its own.
//
// included-answers: a new Solo tester funds an agent and reads the plan's answers (Lens's GET /v1/workspaces/{ws}/plan, which
//   the web's GET /api/plan passes on as answers_included and answers_used). The agent then answers:
//   - a named question in its own thread (B68.3): one model call;
//   - in an encrypted chat of only its owner and itself (B68.87), a question it can answer only by calling agent_balance
//     first (B68.88): two model calls, the tool step and the reply. Its reply must name the balance, so the tool step is
//     seen; a model that answers without the tool twice is a SKIP, since no two-call turn was made.
//   While the month has answers left, each turn takes exactly one answer whatever its model calls, and the agent's
//   statement gains no line. Paused, the agent's next turn is refused by its rules: the owner's message is kept with the
//   line saying so, and no answer is taken.
//
// Reads the ledger and the plan route only; never sets a plan's allowance. The model calls are on Talyvor's line.

import { randomBytes } from 'node:crypto'
import { b64, play, redact, runDeps, testers, unb64, Wrong, type ChatDeps, type Tester } from './chatPhase2.ts'
import { commitAdd } from './chatPhase3.ts'
import { fail } from './bank.ts'
import type { AgentLine } from './lens.ts'
import { Op } from './mlsHeadless.ts'
import { CannotTest, type Scenario, type ScenarioCtx, type Verdict } from './scenarios.ts'

const ITEMS = ['B68.94', 'B68.100', 'B68.106'] as const
/** An amount no model guesses: the agent's balance its reply must name, read with agent_balance. */
export const FUND_ULXC = 246_813
const QUESTION = 'What is the capital of Japan? Reply with the city only.'
const CITY = /\btokyo\b/i
const TOOL_QUESTION = 'Call your agent_balance tool, then reply with your balance_ulxc as a plain number and nothing else.'
/** A reply turn runs for at most 3 minutes in Lens (threadTurnTimeout). */
const TURN_MS = 200_000
const POLL_MS = 3_000

/** What the scenario waits with: the run's clock, or none in the tests. */
export interface Waits { pause(ms: number): Promise<void>; turnMs: number }
const realWaits: Waits = { pause: (ms) => new Promise((r) => setTimeout(r, ms)), turnMs: TURN_MS }

interface PlanAnswers { included: number; used: number }
interface ThreadMessage { id: string; author: 'owner' | 'agent'; body: string; stopped?: string }

async function answers(x: Tester, when: string): Promise<PlanAnswers> {
  const p = await x.must<{ plan: string; answers_included?: number; answers_used?: number }>('GET', '/v1/workspaces/{ws}/plan', undefined, [200], `${x.name} reads the plan ${when}`)
  if (typeof p.answers_included !== 'number' || typeof p.answers_used !== 'number') {
    throw new Wrong(`the plan route must say the answers ${p.plan} includes and uses this month (B68.94); ${when} it answered ${JSON.stringify(p).slice(0, 200)}`)
  }
  return { included: p.answers_included, used: p.answers_used }
}

async function lines(x: Tester, agentID: string, when: string): Promise<AgentLine[]> {
  const s = await x.must<{ lines: AgentLine[] | null }>('GET', `/v1/workspaces/{ws}/agents/${agentID}/statement`, undefined, [200], `${x.name} reads the agent's statement ${when}`)
  return s.lines ?? []
}

/** Polls `got` until it answers something, or the turn's time is up. */
async function until<T>(w: Waits, got: () => Promise<T | undefined>): Promise<T | undefined> {
  for (const end = Date.now() + w.turnMs; ;) {
    const v = await got()
    if (v !== undefined || Date.now() > end) return v
    await w.pause(POLL_MS)
  }
}

/** The owner writes `body` in the agent's own thread; answers the agent's reply after it, or the line kept on it. */
async function threadTurn(x: Tester, w: Waits, agentID: string, body: string): Promise<{ reply?: string; stopped?: string }> {
  const mine = await x.must<ThreadMessage>('POST', `/v1/workspaces/{ws}/agents/${agentID}/messages`, { body }, [201], `${x.name} writes in the agent's thread`)
  const turn = await until(w, async () => {
    const t = await x.must<{ items: { kind: string; message?: ThreadMessage }[] | null }>('GET', `/v1/workspaces/{ws}/agents/${agentID}/thread`, undefined, [200], `${x.name} reads the thread`)
    const messages = (t.items ?? []).flatMap((i) => (i.kind === 'message' && i.message ? [i.message] : []))
    const at = messages.findIndex((m) => m.id === mine.id)
    if (at < 0) return undefined
    const reply = messages.slice(at + 1).find((m) => m.author === 'agent')
    if (reply) return { reply: reply.body }
    return messages[at].stopped ? { stopped: messages[at].stopped } : undefined
  })
  if (!turn) throw new Wrong(`the agent must answer in its thread, or its owner's message say why not, within ${w.turnMs / 1000}s; neither happened`)
  return turn
}

/** The agent's words in the chat, as the owner's device opens them, from seq `after` on. */
class AgentLines {
  readonly texts: string[] = []
  private after = 0
  private readonly x: Tester
  private readonly group: Uint8Array
  private readonly agent: string
  constructor(x: Tester, group: Uint8Array, agent: string) {
    this.x = x
    this.group = group
    this.agent = agent
  }
  async read(): Promise<string[]> {
    const page = await this.x.must<{ messages: { seq: number; message: string }[] | null }>('GET',
      `/v1/chat/groups/${b64(this.group)}/messages?device_id=${encodeURIComponent(this.x.deviceID)}&after=${this.after}&limit=100`, undefined, [200], `${this.x.name} reads the chat`)
    for (const m of page.messages ?? []) {
      this.after = Math.max(this.after, m.seq)
      // A message opens once: each is read here once, and kept.
      const got = await this.x.device().call(Op.receive, [unb64(m.message)]).catch(() => null)
      if (got && Buffer.from(got[0]).toString() === 'application' && b64(got[1]) === this.agent) this.texts.push(Buffer.from(got[2]).toString('utf8'))
    }
    return this.texts
  }
}

/** Not the lines the agent posts on joining (Lens ChatAgentFirstLine, ChatAgentNameLine): a reply. */
const isReply = (s: string) => !s.startsWith('Messages between the people here') && !s.endsWith('answers when someone writes its name.')

export async function includedAnswersRun(ctx: ScenarioCtx, deps?: ChatDeps, w: Waits = realWaits): Promise<Verdict> {
  return play(ctx, deps, async (d, t) => {
    const [x] = await testers(d, t, 1, 0, 'personal_solo')
    try {
      const agent = await x.must<{ id: string; name: string }>('POST', '/v1/workspaces/{ws}/agents', { name: `Nightly Answers ${randomBytes(3).toString('hex')}` }, [200, 201], `${x.name} makes an agent`)
      const funded = await x.ask('POST', `/v1/workspaces/{ws}/agents/${agent.id}/fund`, { amount_ulxc: FUND_ULXC })
      if (funded.status !== 200 && funded.status !== 201) throw new CannotTest(`funding the agent with ${FUND_ULXC} µLXC answered ${funded.status} ${redact(funded.text).slice(0, 200)}`)
      const ledger = await lines(x, agent.id, 'once funded')
      const start = await answers(x, 'before any turn')
      if (start.included !== -1 && start.included - start.used < 3) throw new CannotTest(`the plan has ${start.included - start.used} answers left this month; the scenario takes two`)
      const unmoved = async (when: string) => {
        const now = await lines(x, agent.id, when)
        if (now.length !== ledger.length || now[0]?.balance_after_ulxc !== ledger[0]?.balance_after_ulxc) {
          throw new Wrong(`while the month has answers left the agent's balance moves by 0: ${when} its statement went from ${ledger.length} lines holding ${ledger[0]?.balance_after_ulxc} µLXC to ${now.length} holding ${now[0]?.balance_after_ulxc} (newest ${now[0]?.kind} ${now[0]?.amount_ulxc})`)
        }
      }
      const tookOne = async (before: PlanAnswers, what: string) => {
        const after = await answers(x, `after ${what}`)
        if (after.used !== before.used + 1) throw new Wrong(`${what} must take exactly one included answer whatever its model calls; answers_used went from ${before.used} to ${after.used}`)
        await unmoved(`after ${what}`)
        return after
      }

      // In its own thread: one model call.
      const asked = await threadTurn(x, w, agent.id, QUESTION)
      if (!asked.reply || !CITY.test(asked.reply)) return fail(`asked "${QUESTION}" in its thread, the agent must answer Tokyo; it ${asked.reply ? `answered "${asked.reply.slice(0, 120)}"` : `did not: "${asked.stopped}"`}`)
      const afterThread = await tookOne(start, 'the turn in its own thread')

      // In a chat of only its owner and itself, a turn with a tool step: two model calls.
      await x.turnOnChats(d.device)
      const [group] = await x.device().call(Op.createGroup, [])
      await x.must('POST', '/v1/chat/groups', { device_id: x.deviceID, group_id: b64(group) }, [200, 201], `${x.name} starts a chat`)
      const ready = await x.must<{ credential: string; signature_key: string; key_package: string }>('POST', `/v1/chat/groups/${b64(group)}/agents`,
        { device_id: x.deviceID, agent_id: agent.id }, [201], `${x.name} makes their agent ready to add`)
      const [identity] = await x.device().call(Op.trust, [unb64(ready.credential), unb64(ready.signature_key)])
      const added = await commitAdd(x, group, unb64(ready.key_package))
      if (added.status !== 201) return fail(`${x.name}'s device adding their own agent must be taken; Lens answered ${added.status} ${redact(added.text).slice(0, 200)}`)
      const theirs = new AgentLines(x, group, b64(identity))
      // Asked only once it has joined: its join posts who reads the chat and that it answers to its name.
      if (await until(w, async () => (await theirs.read()).some((s) => !isReply(s)) || undefined) === undefined) {
        return fail(`added to the chat, the agent must join and say who reads it within ${w.turnMs / 1000}s; it said nothing`)
      }
      let before = afterThread
      let reply: string | undefined
      for (let attempt = 1; attempt <= 2 && reply === undefined; attempt++) {
        const seen = (await theirs.read()).length
        await x.say(group, { t: 'text', words: `${agent.name}, ${TOOL_QUESTION}` })
        const said = await until(w, async () => (await theirs.read()).slice(seen).find(isReply))
        if (said === undefined) return fail(`asked in the chat, the agent must answer within ${w.turnMs / 1000}s; it said nothing but ${JSON.stringify(theirs.texts.map((s) => s.slice(0, 60)))}`)
        before = await tookOne(before, `the turn in the chat (try ${attempt})`)
        if (said.replace(/\D/g, '').includes(String(FUND_ULXC))) reply = said
        else ctx.evidence.push({ note: `try ${attempt}: the agent answered without its balance, so no tool step is seen`, answer: said.slice(0, 200) })
      }
      if (reply === undefined) throw new CannotTest(`twice the model answered without calling agent_balance, so no turn of two model calls was made; each still took one answer`)

      // Paused, its next turn is refused by its rules and takes nothing.
      await x.must('POST', `/v1/workspaces/{ws}/agents/${agent.id}/pause`, { reason: 'nightly: a refused turn' }, [200], `${x.name} pauses the agent`)
      const refused = await threadTurn(x, w, agent.id, QUESTION)
      if (refused.reply !== undefined) return fail(`a paused agent's rules refuse its turn; it answered "${refused.reply.slice(0, 120)}"`)
      const last = await answers(x, 'after the refused turn')
      if (last.used !== before.used) return fail(`a turn refused by the agent's rules takes no answer; answers_used went from ${before.used} to ${last.used} ("${refused.stopped}")`)
      await unmoved('after the refused turn')
      return {
        pass: true,
        detail: `on ${start.included} answers a month: the thread's turn (Tokyo) and the chat's turn with its tool step (it named ${FUND_ULXC} µLXC) took one answer each, ` +
          `${start.used} → ${afterThread.used} → ${before.used}; the refused turn ("${refused.stopped}") took none; the agent's statement stayed at ${ledger.length} lines holding ${ledger[0]?.balance_after_ulxc} µLXC`,
      }
    } finally {
      x.close()
    }
  }, runDeps)
}

export const includedAnswers = (): Scenario => ({
  id: 'included-answers',
  owner: 'talyvor-lens',
  items: ITEMS,
  feature: 'Plans',
  title: "a Solo tester's agent answers in its thread and in a chat with a tool step: one included answer a turn, its balance unmoved; a refused turn takes none",
  run: (ctx) => includedAnswersRun(ctx),
})

