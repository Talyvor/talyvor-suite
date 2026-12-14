import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button, CardHeader, Input, Pill, focusRing } from '@talyvor/ui'
import { formatUSD } from '../lens/format'
import { Lxc } from '../lens/money'
import {
  type Listing,
  type ListingUse,
  type MarketLicence,
  marketApi,
  priceRoseIn,
  refusalText,
  variablesIn,
  variablesNamedIn,
} from './marketApi'
import { Card, Note, selectClass, useRunnableModels } from './parts'

// UseListing.tsx — B20.3: using a listing. Lens runs it as this workspace (B20.2): the models it calls
// are billed as usual, and a paid listing's price goes on the workspace's monthly marketplace bill —
// never on its credits. The seller's own use, and a use by a workspace linked to the seller, cost
// nothing. The listing page mounts this per listing (keyed by its id), so nothing typed for one
// listing survives into the next.
//
// B32.57 — a use a licence covers (Lens B32.19) is charged 'licensed': nothing new goes on the bill. A per-use offer's
// first uses may be free trials (B32.21): the button reads Try it, and a trial's answer is marked "Free trial, not
// billed" with what it would have cost. The version to run is the latest unless the buyer picks another.
//
// B54.49 — the price the page shows is the most a use may cost (max_price_usd_micros, Lens B32.23): a paid use sends its
// per-use offer's price, and one the page says costs nothing sends 0. If the seller raised the price after the page drew
// it, Lens refuses the use, nothing runs and nothing is charged: the page says so, redraws the new price and asks again.

const CHARGED: Record<ListingUse['charge'], (u: ListingUse) => React.ReactNode> = {
  billed: (u) => (
    <>
      <span className="font-figure"><Lxc ulxc={u.price_ulxc} /></span> is on your marketplace bill for this month.
    </>
  ),
  free: () => 'This listing is free.',
  own: () => 'Your own listing: nothing was charged.',
  linked: () => 'Your workspace and the seller’s are linked, so nothing was charged and the seller earns nothing.',
  licensed: () => 'Covered by your licence: nothing new goes on your bill.',
  trial: (u) => (
    <>
      Free trial, not billed.
      {u.would_have_cost_usd_micros ? (
        <>
          {' '}
          Billed, it would have cost <span className="font-figure">{formatUSD(u.would_have_cost_usd_micros)}</span>.
        </>
      ) : null}
      {u.trial_uses_left !== undefined ? (
        <>
          {' '}
          Trial uses left: <span className="font-figure">{u.trial_uses_left}</span>.
        </>
      ) : null}
    </>
  ),
}

function UseResult({ u }: { u: ListingUse }) {
  const cases = u.cases ?? []
  return (
    <Card>
      <CardHeader>What it answered</CardHeader>
      <div className="flex flex-col gap-3 px-gutter py-3" data-testid="market-use-result">
        {u.trial ? (
          <span className="flex" data-testid="market-use-trial">
            <Pill status="held">Free trial, not billed</Pill>
          </span>
        ) : null}
        {u.kind === 'evaluation' ? (
          <>
            <p className="text-body text-ink">
              <span className="font-figure">{cases.filter((c) => c.passed).length}</span> of{' '}
              <span className="font-figure">{cases.length}</span> cases passed on {u.model}.
            </p>
            {cases.map((c, i) => (
              <div key={i} className="flex flex-col gap-1 border-t border-rule pt-2">
                <div className="flex items-center gap-2">
                  <Pill status={c.passed ? 'settled' : 'slashed'}>{c.passed ? 'Passed' : 'Failed'}</Pill>
                  <span className="text-body text-ink">{c.input}</span>
                </div>
                <p className="text-caption text-muted">Expected: {c.expected}</p>
                <p className="whitespace-pre-wrap text-body text-ink">{c.output}</p>
              </div>
            ))}
          </>
        ) : (
          <p className="whitespace-pre-wrap text-body text-ink">{u.output}</p>
        )}
        <p className="text-caption text-muted">
          {u.model} · {CHARGED[u.charge]?.(u) ?? null}
        </p>
      </div>
    </Card>
  )
}

export function UseListing({ listing, own, held }: { listing: Listing; own: boolean; held?: MarketLicence }) {
  const { models, runnable } = useRunnableModels()
  const [model, setModel] = useState('')
  const [input, setInput] = useState('')
  const [version, setVersion] = useState(0)
  // What Lens said of this buyer's trial uses on their last use of it; unknown until they use it.
  const [trialsLeft, setTrialsLeft] = useState<number | undefined>(undefined)
  // B20.8: Lens says what a use of the latest version needs — its input, a prompt's variables, the model
  // it runs on — to everyone who may use it. A Lens that does not say leaves the owner reading the
  // template and anyone else learning the variables from Lens's refusal of a use without them, which
  // runs nothing and charges nothing.
  const latest = listing.versions?.find((v) => v.version === listing.latest_version)
  const needs = latest?.needs
  const template = latest?.artifact?.template
  const [vars, setVars] = useState<string[]>(() =>
    needs ? (needs.variables ?? []) : typeof template === 'string' ? variablesIn(template) : [],
  )
  const [values, setValues] = useState<Record<string, string>>({})
  const qc = useQueryClient()
  const paid = listing.price_per_use_ulxc > 0 && !own && !held
  // The per-use offer Lens bills a use by (its commercial one); a page that says a use costs nothing asks for 0. Lens
  // prices every paid listing from that offer, so a read without it asks for 0 too: never a use with no ceiling.
  const ceiling = paid
    ? (listing.offers?.find((o) => o.kind === 'per_use' && o.licence === 'commercial')?.price_usd_micros ?? 0)
    : 0
  const use = useMutation({
    mutationFn: () =>
      marketApi.use(listing.id, { version, model, input, variables: values, max_price_usd_micros: ceiling }),
    onSuccess: (u) => setTrialsLeft(u.trial ? (u.trial_uses_left ?? 0) : 0),
    onError: (err) => {
      const named = variablesNamedIn(err)
      if (named.length > 0) setVars((v) => [...new Set([...v, ...named])])
      if (priceRoseIn(err) !== null) void qc.invalidateQueries({ queryKey: ['market-listing', listing.id] })
    },
  })
  if (listing.kind === 'pipeline') {
    return <p className="text-body text-muted">Pipelines can be published and found here, but not used yet.</p>
  }
  const needsInput = needs ? needs.input : listing.kind === 'agent' || listing.kind === 'skill'
  // With no model of its own, the person must name one: Lens refuses a use that runs on nothing.
  const needsModel = needs !== undefined && needs.model === '' && model === ''
  const rose = use.isError ? priceRoseIn(use.error) : null
  const trialUses = listing.offers?.find((o) => o.kind === 'per_use' && (o.trial_uses ?? 0) > 0)?.trial_uses ?? 0
  const trying = paid && trialUses > 0 && (trialsLeft === undefined || trialsLeft > 0)
  const versions = [...(listing.versions ?? [])].reverse()
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body text-muted">
        {own ? (
          'This is your own listing: using it charges nothing. The models it calls are billed as usual.'
        ) : held ? (
          <>
            Your licence covers your uses of it
            {held.included_uses ? (
              <>
                {' '}
                (its first <span className="font-figure">{held.included_uses}</span>)
              </>
            ) : null}
            : nothing new goes on your bill. The models it calls are billed to you as usual.
          </>
        ) : trying ? (
          <>
            Your first <span className="font-figure">{trialUses}</span> uses of it are free trials, not billed. After them, each use costs{' '}
            <Lxc ulxc={listing.price_per_use_ulxc} />, on your monthly marketplace bill. The models it calls are billed to you as
            usual.
          </>
        ) : paid ? (
          <>
            Each use costs <Lxc ulxc={listing.price_per_use_ulxc} />, on your monthly marketplace bill, not taken from your
            credits. The models it calls are billed to you as usual.
          </>
        ) : (
          'Free to use. The models it calls are billed to you as usual.'
        )}
      </p>
      <form
        className="flex max-w-2xl flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!use.isPending) use.mutate()
        }}
      >
        {needsInput ? (
          <label className="flex flex-col gap-1 text-caption text-muted">
            Your message
            <textarea
              className={`min-h-28 w-full rounded-control border border-rule bg-surface p-3 text-body text-ink placeholder:text-faint transition-colors duration-200 hover:border-rule-strong disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
          </label>
        ) : null}
        {listing.kind === 'evaluation' && needs?.cases ? (
          <p className="text-caption text-muted">
            Runs its <span className="font-figure">{needs.cases}</span> cases on the model below and shows which pass.
          </p>
        ) : null}
        {listing.kind === 'prompt' && !needs && !(vars.length > 0) ? (
          <p className="text-caption text-muted">
            If this prompt needs values filled in, Lens names them the first time you use it. Nothing runs or is
            charged until they are there.
          </p>
        ) : null}
        {vars.map((name) => (
          <label key={name} className="flex flex-col gap-1 text-caption text-muted">
            {name}
            <Input value={values[name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))} />
          </label>
        ))}
        <div className="flex flex-wrap items-end gap-3">
          {versions.length > 1 ? (
            <label className="text-caption text-muted">
              Version
              <select className={selectClass} value={version} onChange={(e) => setVersion(Number(e.target.value))}>
                <option value={0}>{held ? 'Your licence’s version' : 'The latest'}</option>
                {versions.map((v) => (
                  <option key={v.version} value={v.version}>
                    Version {v.version}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="text-caption text-muted">
            Model
            <select className={selectClass} value={model} onChange={(e) => setModel(e.target.value)}>
              <option value="">
                {needs?.model ? `Its own: ${needs.model}` : needs ? 'Choose a model' : 'The listing’s own model'}
              </option>
              {runnable.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="primary" disabled={use.isPending || needsModel || (needsInput && input.trim() === '')}>
            {use.isPending ? (
              'Running…'
            ) : listing.kind === 'evaluation' ? (
              'Run the evaluation'
            ) : trying ? (
              'Try it'
            ) : paid ? (
              <>
                Use it · <span className="font-figure"><Lxc ulxc={listing.price_per_use_ulxc} /></span>
              </>
            ) : (
              'Use it'
            )}
          </Button>
        </div>
        {models.isError ? <p className="text-caption text-muted">The model list could not be read.</p> : null}
        {rose !== null ? (
          <Note ok={false}>
            The price changed since this page showed it: {rose}. Use it again to pay the new price.
          </Note>
        ) : use.isError ? (
          <Note ok={false}>{refusalText(use.error)}</Note>
        ) : null}
      </form>
      {use.isSuccess ? <UseResult u={use.data} /> : null}
    </div>
  )
}
