import { describe, expect, it } from 'vitest'
import type { ChatDeps } from '../src/chatPhase2.ts'
import { FUND_ULXC, includedAnswersRun } from '../src/includedAnswers.ts'
import { Op } from '../src/mlsHeadless.ts'
import { CannotTest, type Evidence, type ScenarioCtx } from '../src/scenarios.ts'
import { fakeDevice, fakeLens } from './fakeChat.ts'

// B68.106 — included-answers against Lens's plan, thread, statement and chat-agent routes kept in memory on top of
// chatPhase2's in-memory chat: it passes on a Lens that takes one answer a turn and moves no balance, and FAILs on the
// defect planted in it.

type Defect = '' | 'answer-per-call' | 'refused-counted' | 'balance-moved' | 'no-tool'

const ctx = () => ({ evidence: [] as Evidence[] }) as unknown as ScenarioCtx
const hex = (s: Uint8Array | string) => Buffer.from(s).toString('hex')
const wire = (s: string | Uint8Array) => Buffer.from(s).toString('base64url')
const noWait = { pause: async () => {}, turnMs: 0 }

interface Body { name: string; amount_ulxc: number; body: string; agent_id: string; message: string; welcome?: string }

function fakeAnswers(defect: Defect): ChatDeps {
  const chat = fakeLens('')
  let n = 0
  let used = 0
  const agents = new Map<string, { name: string; paused: boolean; lines: { entry_id: string; kind: string; amount_ulxc: number; balance_after_ulxc: number }[]
    thread: { id: string; author: string; body: string; stopped?: string }[]; identity: Buffer; group?: string }>()
  const post = (id: string, kind: string, amount: number) => {
    const a = agents.get(id)!
    a.lines.unshift({ entry_id: `e_${++n}`, kind, amount_ulxc: amount, balance_after_ulxc: (a.lines[0]?.balance_after_ulxc ?? 0) + amount })
  }

  const route = async (u: Parameters<ChatDeps['wire']['json']>[0], method: string, path: string, body: Body): Promise<[number, unknown] | undefined> => {
    let x: RegExpMatchArray | null
    if (method === 'GET' && path === '/v1/workspaces/{ws}/plan') return [200, { plan: 'personal_solo', answers_included: 50, answers_used: used }]
    if (method === 'POST' && path === '/v1/workspaces/{ws}/agents') {
      const id = `agent_${++n}`
      agents.set(id, { name: body.name, paused: false, lines: [], thread: [], identity: Buffer.from(`agent-${id}`) })
      return [201, { id, name: body.name }]
    }
    if ((x = path.match(/^\/v1\/workspaces\/\{ws\}\/agents\/([^/]+)\/(fund|statement|pause|messages|thread)$/))) {
      const a = agents.get(x[1])!
      if (x[2] === 'fund') return post(x[1], 'fund', body.amount_ulxc), [200, {}]
      if (x[2] === 'statement') return [200, { lines: a.lines }]
      if (x[2] === 'pause') return a.paused = true, [200, {}]
      if (x[2] === 'thread') return [200, { items: a.thread.map((m) => ({ kind: 'message', message: m })) }]
      const mine = { id: `m_${++n}`, author: 'owner', body: body.body } as { id: string; author: string; body: string; stopped?: string }
      a.thread.push(mine)
      if (a.paused) {
        if (defect === 'refused-counted') used++
        mine.stopped = `${a.name}’s limits stopped its reply.`
      } else {
        used++
        if (defect === 'balance-moved') post(x[1], 'model_call', -1200)
        a.thread.push({ id: `m_${++n}`, author: 'agent', body: 'Tokyo' })
      }
      return [201, mine]
    }
    if ((x = path.match(/^\/v1\/chat\/groups\/([^/]+)\/agents$/))) {
      const a = agents.get(body.agent_id)!
      a.group = x[1]
      return [201, { device_id: 'cd_agent', credential: wire(`c${hex(a.identity)}`), signature_key: wire('agentkey'), key_package: wire(`kp:${hex(a.identity)}`) }]
    }
    if (method === 'POST' && (x = path.match(/^\/v1\/chat\/groups\/([^/]+)\/messages$/))) {
      const said = await chat.wire.json(u, method, path, body)
      const a = [...agents.values()].find((y) => y.group === x![1])
      if (!a) return [said.status, JSON.parse(said.text)]
      const device = fakeDevice('')
      await device.call(Op.create, [a.identity])
      const speak = async (words: string) => {
        const [ct] = await device.call(Op.encrypt, [new Uint8Array(), Buffer.from(words)])
        await chat.wire.json(u, 'POST', path, { device_id: 'cd_agent', message: wire(ct) })
      }
      if (body.welcome) {
        // The add's pass: it joins and says who reads the chat, and that it answers to its name.
        await speak(`Messages between the people here are end-to-end encrypted. ${a.name} is an AI agent in this chat, so Talyvor’s agent service and the company that runs its AI read it too.`)
        await speak(`${a.name} answers when someone writes its name.`)
        return [said.status, JSON.parse(said.text)]
      }
      // The tool step and the reply: two model calls, one answer.
      used += defect === 'answer-per-call' ? 2 : 1
      await speak(defect === 'no-tool' ? 'I cannot see that.' : `${(a.lines[0]?.balance_after_ulxc ?? 0).toLocaleString('en-GB')} µLXC`)
      return [said.status, JSON.parse(said.text)]
    }
    return undefined
  }

  return {
    ...chat,
    wire: {
      ...chat.wire,
      json: async (u, method, path, body, headers) => {
        const got = await route(u, method, path.split('?')[0], (body ?? {}) as Body)
        return got ? { status: got[0], text: JSON.stringify(got[1]) } : chat.wire.json(u, method, path, body, headers)
      },
    },
  }
}

describe('B68.106 included agent answers, one per reply turn', () => {
  it('passes when each turn takes one answer, the balance stays put and a refused turn takes none', async () => {
    const v = await includedAnswersRun(ctx(), fakeAnswers(''), noWait)
    expect(v, v.detail).toMatchObject({ pass: true })
    expect(v.detail).toContain(String(FUND_ULXC))
  })

  it.each([
    ['answer-per-call', /exactly one included answer/],
    ['refused-counted', /refused by the agent's rules takes no answer/],
    ['balance-moved', /balance moves by 0/],
  ] as const)('FAILs on %s', async (defect, why) => {
    const v = await includedAnswersRun(ctx(), fakeAnswers(defect), noWait)
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })

  it('SKIPs when the model never calls the tool, since no two-call turn was made', async () => {
    await expect(includedAnswersRun(ctx(), fakeAnswers('no-tool'), noWait)).rejects.toBeInstanceOf(CannotTest)
  })
})
