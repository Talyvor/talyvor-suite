// B17.603 — an agent's own key reads only its own approvals (Lens B28.476), once a run, on a workspace of its own. On Lens's API the
// owner opens two agents, funds each 0.4 LXC, sets each one's approval amount at 0.05 LXC and gives each a key of its own, as an
// agent's SDK holds one. Each pays the other 0.1 LXC on its own key and is held, filing an approval. The owner's list holds both.
// Each agent's key lists only its own approval, in the JSON and the CSV; it reads its own approval and gets 404 on the other's and
// on the other's evidence. The owner approves the first agent's approval, and that agent's retry on its key is paid once: one pay
// line of 0.1 LXC on its account and the same in on the other's. A Lens whose agent key reads every approval in its workspace FAILs.

import { fail } from './bank.ts'
import type { AgentApproval, AgentLine, Answered } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { CannotTest, type Scenario } from './scenarios.ts'

const FUND_ULXC = 400_000
const APPROVAL_ABOVE_ULXC = 50_000
const PAY_ULXC = 100_000
/** Lens's answer, in a line. */
const said = <T>(r: Answered<T>): string => `${r.status} ${r.ok ? JSON.stringify(r.value).slice(0, 300) : `"${r.error}"`}`

export function agentKeyOwnApprovals(): Scenario {
  return {
    id: 'agent-key-own-approvals',
    owner: 'talyvor-lens',
    own: true,
    agents: 2,
    feature: 'Agent Wallets',
    items: ['B28.476'],
    title: "two agents each held for an approval: each agent's own key lists and reads only its own approval, 404 on the other's " +
      "and its evidence, the owner reads both, and the approved agent's retry is paid once",
    run: async (ctx) => {
      const { lens } = ctx.env
      const user = ctx.app.user
      const ws = user.workspaceID

      // 1. Two agents, each funded 0.4 LXC, asking the owner above 0.05 LXC, each with a key of its own.
      const book = await lens.agentBook(user)
      if (book.unallocated_ulxc < 2 * FUND_ULXC) throw new CannotTest(`the workspace has ${book.unallocated_ulxc} µLXC free, under the ${2 * FUND_ULXC} µLXC its two agents are funded`)
      const agents = [await lens.createAgent(user, `Own approvals A ${RUN_SALT}`), await lens.createAgent(user, `Own approvals B ${RUN_SALT}`)]
      const keys: string[] = []
      for (const a of agents) {
        await lens.fundAgent(user, a.id, FUND_ULXC)
        const rules = await lens.act(user, 'PUT', `/v1/workspaces/{ws}/agents/${a.id}/rules`, { ...await lens.agentRules(user, a.id), approval_above_ulxc: APPROVAL_ABOVE_ULXC })
        if (!rules.ok) return fail(`setting ${a.name}'s approval amount to ${APPROVAL_ABOVE_ULXC} µLXC answered ${said(rules)}`)
        const k = await lens.act<{ key: string }>(user, 'POST', `/v1/workspaces/{ws}/agents/${a.id}/keys`, { name: 'agent-key-own-approvals' })
        if (!k.ok) throw new Error(`issuing ${a.name} a key answered ${k.status} ${k.error}`)
        keys.push(k.value.key)
      }
      const pay = async (i: number, note: string) => {
        const got = await lens.payAsAgent(keys[i], ws, agents[i].id, agents[1 - i].id, PAY_ULXC, `own approvals ${RUN_SALT}`)
        ctx.evidence.push({ note: `${agents[i].name} pays ${agents[1 - i].name} ${PAY_ULXC} µLXC on its key, ${note}`, answer: got.ok ? `${got.status} ${got.value.entry_id}` : `${got.status} ${got.error}` })
        return got
      }

      // 2. Each pays the other above its approval amount: held, each on an approval of its own.
      const held: string[] = []
      for (const i of [0, 1]) {
        const asked = await pay(i, 'above its approval amount')
        if (asked.ok || !asked.held) return fail(`${PAY_ULXC} µLXC above ${agents[i].name}'s approval amount must be held pending_approval naming an approval; Lens answered ${asked.status} ${asked.ok ? asked.value.entry_id : asked.error}`)
        held.push(asked.held)
      }
      if (held[0] === held[1]) return fail(`two agents' payments must each file an approval of their own; both name ${held[0]}`)

      // 3. The owner reads both.
      const owners = (await lens.agentApprovals(user)).map((a) => a.id)
      ctx.evidence.push({ note: "the owner's approvals list", answer: owners.join(', ') })
      if (!held.every((id) => owners.includes(id))) return fail(`the owner's approvals list must hold both ${held.join(' and ')}; it holds ${owners.join(', ') || 'none'}`)

      // 4. Each agent's own key lists and reads only its own approval; the other's, and its evidence, are 404.
      for (const i of [0, 1]) {
        const own = held[i]
        const other = held[1 - i]
        const name = agents[i].name
        const list = await lens.as(keys[i], 'GET', `/v1/workspaces/${ws}/agents/approvals`)
        ctx.evidence.push({ note: `${name}'s own key lists the approvals`, answer: `${list.status} ${list.text.slice(0, 400)}` })
        if (list.status !== 200) return fail(`${name}'s own key must list its own approvals; Lens answered ${list.status} ${list.text.slice(0, 200)}`)
        const listed = ((JSON.parse(list.text) as { approvals?: AgentApproval[] | null }).approvals ?? []).map((a) => a.id)
        if (!listed.includes(own) || listed.includes(other)) {
          return fail(`${name}'s own key must list its own approval ${own} and never ${agents[1 - i].name}'s ${other} (Lens B28.476); it lists ${listed.join(', ') || 'none'}`)
        }
        const csv = await lens.as(keys[i], 'GET', `/v1/workspaces/${ws}/agents/approvals?format=csv`)
        ctx.evidence.push({ note: `${name}'s own key reads the approvals CSV`, answer: `${csv.status} ${csv.text.slice(0, 400)}` })
        if (csv.status !== 200 || !csv.text.includes(own) || csv.text.includes(other)) {
          return fail(`${name}'s own key must read its own approval ${own} in the approvals CSV and never ${other} (Lens B28.476); Lens answered ${csv.status} ${csv.text.slice(0, 300)}`)
        }
        const mine = await lens.as(keys[i], 'GET', `/v1/workspaces/${ws}/agents/approvals/${own}`)
        if (mine.status !== 200) return fail(`${name}'s own key must read its own approval ${own}; Lens answered ${mine.status} ${mine.text.slice(0, 200)}`)
        for (const path of [`/agents/approvals/${other}`, `/agents/approvals/${other}/evidence`]) {
          const theirs = await lens.as(keys[i], 'GET', `/v1/workspaces/${ws}${path}`)
          ctx.evidence.push({ note: `${name}'s own key reads ${path}`, answer: `${theirs.status} ${theirs.text.slice(0, 300)}` })
          if (theirs.status !== 404) return fail(`${name}'s own key must get 404 on ${agents[1 - i].name}'s ${path} (Lens B28.476); Lens answered ${theirs.status} ${theirs.text.slice(0, 200)}`)
        }
      }

      // 5. The owner approves A's approval, and A's retry on its key is paid once: the ledger rows on both accounts.
      const approved = await lens.act<AgentApproval>(user, 'POST', `/v1/workspaces/{ws}/agents/approvals/${held[0]}/approve`, {})
      ctx.evidence.push({ note: `the owner approves ${held[0]}`, answer: said(approved) })
      if (!approved.ok) return fail(`the owner approving ${held[0]} answered ${said(approved)}`)
      const was = { a: await lens.agentLines(user, agents[0].id), b: await lens.agentLines(user, agents[1].id) }
      const paid = await pay(0, 'once approved')
      const added = (now: AgentLine[], before: AgentLine[]) => now.filter((l) => !before.some((o) => o.entry_id === l.entry_id))
      const out = added(await lens.agentLines(user, agents[0].id), was.a)
      const into = added(await lens.agentLines(user, agents[1].id), was.b)
      const line = (l: AgentLine) => `${l.kind} ${l.amount_ulxc} → ${l.balance_after_ulxc}`
      if (!paid.ok || out.length !== 1 || out[0].amount_ulxc !== -PAY_ULXC || into.length !== 1 || into[0].amount_ulxc !== PAY_ULXC) {
        return fail(`approved, ${agents[0].name}'s retry must be paid once: ${-PAY_ULXC} µLXC on its account and ${PAY_ULXC} on ${agents[1].name}'s; Lens answered ` +
          `${paid.status} ${paid.ok ? paid.value.entry_id : paid.error.slice(0, 200)} and posted ${[...out, ...into].map(line).join(', ') || 'nothing'}`)
      }

      return {
        pass: true,
        detail: `${agents[0].name} held on ${held[0]} and ${agents[1].name} on ${held[1]}; the owner lists both, each agent's key lists and reads only its own ` +
          `(JSON and CSV) and gets 404 on the other's and its evidence; approved, ${agents[0].name}'s retry paid ${PAY_ULXC} µLXC once ` +
          `(${line(out[0])} on ${agents[0].name}, ${line(into[0])} on ${agents[1].name})`,
      }
    },
  }
}
