import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Dialog, Field, Input, Money, Row as PocketRow, Select, Shapes, showSnack } from '@talyvor/ui/pocket'
import { ApiError, getJSON, readable } from '../../lib/api'
import { FIATS, minorOf } from './agentBankApi'

// B41.14 — limits per assistant, through the BFF's /api/money/assistant-limits (apps/bff/money_assistant_limits.go) to
// Lens B41.114. Each assistant — Claude or ChatGPT through the connector, voice, Talyvor Chat, an agent's own key — is
// capped on its own: Lens refuses a payment request that would take its assistant over that day's limit (UTC), and every
// other assistant is judged as before. The BFF names each assistant in words; its client id is only sent back on a save.

interface Client {
  client: string
  name: string
}
interface Limit {
  client: string
  name: string
  currency: string
  per_day_minor: number
  prepared_today_minor: number
}
interface Limits {
  clients: Client[]
  limits: Limit[]
}

const PATH = '/api/money/assistant-limits'
const LIMITS_KEY = ['assistant-limits']

/** Lens's 4xx in its own words, or the status alone. */
class Refused extends ApiError {
  constructor(
    status: number,
    readonly reason: string,
  ) {
    super(status, PATH)
    this.name = 'Refused'
  }
}

async function setLimit(client: string, currency: string, perDayMinor: number): Promise<void> {
  const res = await fetch(PATH, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client, currency, per_day_minor: perDayMinor }),
  })
  if (res.ok) return
  const said = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error
  throw new Refused(res.status, typeof said === 'string' ? said : '')
}

function limitFacts(limits: Limit[]): React.ReactNode {
  if (!limits.length) return 'No limit'
  return limits.map((l, i) => (
    <span key={l.currency}>
      {i ? ' · ' : null}
      <Money minor={l.per_day_minor} currency={l.currency} /> a day · <Money minor={l.prepared_today_minor} currency={l.currency} /> prepared
      today
    </span>
  ))
}

function failure(e: unknown): string {
  if (e instanceof ApiError && e.status === 403) return 'Only the workspace’s owner or an admin sets these limits.'
  if (e instanceof Refused && e.reason && e.status < 500) return e.reason
  return 'The limit was not saved. Nothing was changed. Try again.'
}

/** SetLimit — the dialog that sets, changes or removes one assistant's daily limit in one currency. */
function SetLimit({ c, limits, onClose }: { c: Client; limits: Limit[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [currency, setCurrency] = useState(limits[0]?.currency ?? 'GBP')
  const current = limits.find((l) => l.currency === currency)
  const [amount, setAmount] = useState(current ? String(current.per_day_minor / 100) : '')
  const minor = minorOf(amount)
  const save = useMutation({
    mutationFn: (perDayMinor: number) => setLimit(c.client, currency, perDayMinor),
    onSuccess: (_, perDayMinor) => {
      showSnack(
        perDayMinor
          ? { title: `${c.name}’s limit is saved`, line: 'A payment request over it is refused.' }
          : { title: `${c.name}: no limit in ${currency}`, line: 'Its payment requests are judged as before.' },
      )
      onClose()
    },
    onSettled: () => qc.invalidateQueries({ queryKey: LIMITS_KEY }),
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Daily limit for ${c.name}`}
      actions={
        <>
          {current ? (
            <Button variant="secondary" onClick={() => save.mutate(0)} disabled={save.isPending}>
              Remove limit
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          )}
          <Button
            onClick={() => minor !== null && save.mutate(minor)}
            disabled={save.isPending}
            disabledReason={minor === null ? 'Type an amount first.' : undefined}
          >
            {save.isPending ? 'Saving…' : 'Save limit'}
          </Button>
        </>
      }
    >
      <p>The most {c.name} may prepare in payment requests in a day. Each payment still needs your approval.</p>
      <Field label="Currency">
        <Select
          value={currency}
          onChange={(e) => {
            const next = limits.find((l) => l.currency === e.target.value)
            setCurrency(e.target.value)
            setAmount(next ? String(next.per_day_minor / 100) : '')
          }}
        >
          {FIATS.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Most it may prepare in a day">
        <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" unit={currency} className="font-mono" />
      </Field>
      {save.isError ? (
        <p role="alert" className="text-body text-ink">
          {failure(save.error)}
        </p>
      ) : null}
    </Dialog>
  )
}

/** Each assistant as a Pocket row with its daily limits and what it prepared today; Set limit opens the dialog. */
export function AssistantLimits() {
  const [setting, setSetting] = useState<Client | null>(null)
  const list = useQuery({
    queryKey: LIMITS_KEY,
    queryFn: async () => readable<Limits>(PATH, await getJSON<unknown>(PATH), { clients: 'array', limits: 'array' }),
  })

  if (list.isPending) return <Shapes label="Loading…" />
  if (list.isError)
    return (
      <p className="text-body text-ink-2">
        {list.error instanceof ApiError && list.error.status === 403
          ? 'Only the workspace’s owner or an admin sees and sets the limits per assistant.'
          : 'The limits per assistant were not read. This is a fault, not an empty list.'}
      </p>
    )
  const of = (c: Client) => list.data.limits.filter((l) => l.client === c.client)
  return (
    <div>
      {list.data.clients.map((c) => (
        <PocketRow
          key={c.client}
          wrap
          title={c.name}
          line={limitFacts(of(c))}
          action={
            <Button variant="outline" size="sm" aria-label={`Set limit for ${c.name}`} onClick={() => setSetting(c)}>
              Set limit
            </Button>
          }
        />
      ))}
      {setting ? <SetLimit c={setting} limits={of(setting)} onClose={() => setSetting(null)} /> : null}
    </div>
  )
}
