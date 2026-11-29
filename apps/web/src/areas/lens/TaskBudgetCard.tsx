import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Card, Chip, Eyebrow, Field, Input, Money, Row, Select, showSnack } from '@talyvor/ui/pocket'
import { InlineFailure } from '../../components/SessionExpiredBar'
import { typedMinor } from './AgentFunding'
import { type CurrencyAccount, type MoneyTaskBudget, agentBankApi, useAccount, newMoveKey, refusalText } from './agentBankApi'

// TaskBudgetCard.tsx — B28.34: an agent's budgets for one task each, on its page under the monthly allowance. The owner
// names the task, picks the pound, euro or dollar account, an amount and when it ends; Lens pays it from the company's
// account at once (B28.310, POST /api/money/task-budgets) and, at that time or when the owner ends it first, sends what
// the agent did not spend back in one entry. Drawn as the Monthly allowance card above it: a white card under its own
// heading, a hairline between the budgets, and End now the danger button named for the task it ends.
// B57.231: the Give form drawn as the allowance's form, under its eyebrow with From beside Amount, and a return Lens
// refused said in a danger chip, its reason on the line under the task.

export const TASK_BUDGETS_KEY = ['task-budgets']

/** Lens gives a task budget in GBP, EUR or USD only. */
const TASK_BUDGET_CURRENCIES = ['GBP', 'EUR', 'USD']
const ACCOUNT_WORDS: Record<string, string> = { USD: 'US dollar account', GBP: 'Pound account', EUR: 'Euro account' }
const accountWords = (currency: string) => ACCOUNT_WORDS[currency] ?? `${currency} account`

/** d as a datetime-local input shows it: this browser's time zone, to the minute. */
function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** A day from now, at the whole hour: when a new task budget ends unless the owner says otherwise. */
function aDayFromNow(now = new Date()): Date {
  const d = new Date(now.getTime() + 24 * 3600_000)
  d.setMinutes(0, 0, 0)
  return d
}

/** "1 December 2026 at 18:00", in this browser's time zone. */
const timeWords = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** What a budget says once it is set: until when, or what came of it. */
function BudgetLine({ b }: { b: MoneyTaskBudget }) {
  if (b.status === 'active')
    return (
      <span className="font-figure">
        <Money minor={b.amount_minor} currency={b.currency} /> until {timeWords(b.expires_at)}
      </span>
    )
  if (b.status === 'refused') return b.detail ? <span>{b.detail}</span> : null
  return (
    <span className="font-figure">
      <Money minor={b.spent_minor} currency={b.currency} /> spent, <Money minor={b.returned_minor} currency={b.currency} /> back to the company
    </span>
  )
}

function TaskBudget({ b }: { b: MoneyTaskBudget }) {
  const qc = useQueryClient()
  const end = useMutation({
    mutationFn: () => agentBankApi.endTaskBudget(b.id),
    onSuccess: () => {
      showSnack({ title: 'Task budget ended' })
      void qc.invalidateQueries({ queryKey: TASK_BUDGETS_KEY })
    },
  })
  return (
    <div className="border-t border-line first:border-t-0" data-testid={`task-budget-${b.id}`}>
      <Row
        wrap
        title={b.task}
        line={<BudgetLine b={b} />}
        action={
          b.status === 'returned' ? null : (
            <span className="flex items-center gap-2">
              {b.status === 'refused' ? <Chip tone="bad">Not sent back yet</Chip> : null}
              <Button type="button" variant="danger" size="sm" aria-label={`End the budget for ${b.task}`} disabled={end.isPending} onClick={() => end.mutate()}>
                End now
              </Button>
            </span>
          )
        }
      />
      {end.isError ? (
        <p role="alert" className="pb-2.5 text-body text-ink-2">
          {refusalText(end.error)}
        </p>
      ) : null}
    </div>
  )
}

function GiveTaskBudget({ agentId, accounts }: { agentId: string; accounts: CurrencyAccount[] }) {
  const qc = useQueryClient()
  const [task, setTask] = useState('')
  const [currency, setCurrency] = useState(accounts[0].currency)
  const [amount, setAmount] = useState('')
  const [ends, setEnds] = useState(() => localInput(aDayFromNow()))
  // One key per budget being given, so a Give pressed twice, or retried after a lost answer, pays it once.
  const [key, setKey] = useState(newMoveKey)
  const minor = typedMinor(amount, currency)
  const endsAt = ends ? new Date(ends) : null
  const endsOK = endsAt !== null && !Number.isNaN(endsAt.getTime()) && endsAt.getTime() > Date.now()
  const give = useMutation({
    mutationFn: (m: number) =>
      agentBankApi.giveTaskBudget({ agent_id: agentId, task: task.trim(), currency, amount_minor: m, expires_at: (endsAt as Date).toISOString(), idempotency_key: key }),
    onSuccess: () => {
      setTask('')
      setAmount('')
      setEnds(localInput(aDayFromNow()))
      setKey(newMoveKey())
      showSnack({ title: 'Task budget given' })
      void qc.invalidateQueries({ queryKey: TASK_BUDGETS_KEY })
    },
  })
  const why = task.trim() === '' ? 'Say what it is for first.' : minor === null ? 'Add an amount first.' : !endsOK ? 'Pick a time that has not passed.' : undefined
  return (
    <form
      className="grid gap-2 border-t border-line py-2.5 first:border-t-0"
      aria-label="Give a task budget"
      data-testid="task-budget-form"
      onSubmit={(ev) => {
        ev.preventDefault()
        if (why === undefined && minor !== null) give.mutate(minor)
      }}
    >
      <Eyebrow>Give a task budget</Eyebrow>
      <Field label="What it is for">
        <Input aria-label="Task" value={task} maxLength={200} onChange={(ev) => setTask(ev.target.value)} />
      </Field>
      {/* grid-cols-1 on each field: a field's own column is otherwise as wide as its input's natural width, past the card. */}
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="From" className="grid-cols-1">
          <Select aria-label="Task budget account" value={currency} onChange={(ev) => setCurrency(ev.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.currency}>
                {accountWords(a.currency)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Amount" className="grid-cols-1">
          <Input aria-label={`Task budget amount, ${currency}`} inputMode="decimal" unit={currency} value={amount} onChange={(ev) => setAmount(ev.target.value)} />
        </Field>
      </div>
      <Field label="Ends">
        <Input type="datetime-local" aria-label="Task budget ends" className="font-figure" value={ends} onChange={(ev) => setEnds(ev.target.value)} />
      </Field>
      <span className="flex gap-2">
        <Button type="submit" size="sm" disabled={why !== undefined || give.isPending} disabledReason={why}>
          Give budget
        </Button>
      </span>
      {give.isError ? (
        <p role="alert" className="text-body text-ink-2">
          {refusalText(give.error)}
        </p>
      ) : null}
    </form>
  )
}

export function TaskBudgetCard({ agent, accounts }: { agent: { id: string; name: string }; accounts: CurrencyAccount[] }) {
  const list = useQuery({ queryKey: [...TASK_BUDGETS_KEY, agent.id], queryFn: () => agentBankApi.taskBudgets(agent.id) })
  const ownAccount = useAccount().shows?.ownAccount ?? 'your account'
  const payable = accounts.filter((a) => TASK_BUDGET_CURRENCIES.includes(a.currency))
  const budgets = (list.data?.task_budgets ?? []).filter((b) => b.agent_id === agent.id).slice(0, 5)
  return (
    <Card tone="white" className="grid gap-2" data-testid="agent-page-task-budgets">
      <h2 className="font-display text-reading font-bold text-ink">Task budgets</h2>
      <p className="text-body text-ink-3">Give {agent.name} an amount for one task, until a time. What it does not spend goes back to {ownAccount} then.</p>
      {list.isError ? (
        <div role="alert" className="grid justify-items-start gap-3">
          <InlineFailure error={list.error} failed="Couldn’t load the task budgets" />
          <Button variant="secondary" size="sm" onClick={() => void list.refetch()}>
            Try again
          </Button>
        </div>
      ) : list.isPending ? (
        <p className="text-body text-ink-3">Reading…</p>
      ) : payable.length === 0 ? (
        <p className="text-body text-ink-2">{agent.name} has no pound, euro or dollar account yet, so there is nowhere to pay a task budget.</p>
      ) : (
        <div>
          {budgets.map((b) => (
            <TaskBudget key={b.id} b={b} />
          ))}
          <GiveTaskBudget agentId={agent.id} accounts={payable} />
        </div>
      )}
    </Card>
  )
}
