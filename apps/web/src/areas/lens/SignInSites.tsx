import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { formatDay } from '@talyvor/ui'
import { Button, Card, Chip, Crumb, Field, Input } from '@talyvor/ui/pocket'
import { useId, useState } from 'react'

import { ApiError } from '../../lib/api'
import { isSessionExpired } from '../../lib/productState'
import { AgentBankError, type SignInSite, agentBankApi, refusalText } from './agentBankApi'

// B68.89 — Settings › Sign in with Talyvor: a business account's owner registers a site people sign in to with
// Talyvor (its name, its logo's address and the exact addresses it returns to), lists its sites and removes one,
// which stops its sign-ins at once. Lens decides everything (B68.58): the owner only, a business account only, and
// while real sites are off, only addresses on localhost or a test domain, which the form says.

export const SIGN_IN_SITES_PATH = '/settings/sites'

const SITES_KEY = ['signin-sites']
const OWNER_ONLY = 'Only this account’s owner can register its sites.'
export const TEST_ONLY = 'For now, only test sites: every address must be on localhost, or end in .test or .example.'

/** Lens's sentence where it gave one (a test site only, a business account only), the owner's line for a bare 403. */
function refusal(err: unknown): string {
  if (err instanceof ApiError && err.status === 403 && !(err instanceof AgentBankError && err.sentence)) return OWNER_ONLY
  return refusalText(err)
}

/** "https://a.test/cb https://a.test/cb2" or one per line → each address once. */
const addresses = (text: string) => [...new Set(text.split(/[\s,]+/).filter(Boolean))]

function AddSite({ realSites }: { realSites: boolean }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [logo, setLogo] = useState('')
  const [back, setBack] = useState('')
  const add = useMutation({
    mutationFn: () => agentBankApi.addSignInSite(name.trim(), logo.trim(), addresses(back)),
    onSuccess: async () => {
      setName('')
      setLogo('')
      setBack('')
      await qc.invalidateQueries({ queryKey: SITES_KEY })
    },
  })
  const ready = name.trim() !== '' && addresses(back).length > 0
  const waitId = useId()
  return (
    <form
      aria-label="Add a site"
      className="mt-2 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready && !add.isPending) add.mutate()
      }}
    >
      <Field label="Site name">
        <Input aria-label="Site name" value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Logo address">
        <Input aria-label="Logo address" className="font-mono" type="url" placeholder="https://" value={logo} autoComplete="off" onChange={(e) => setLogo(e.target.value)} />
      </Field>
      <Field label="Addresses to return to">
        <Input
          aria-label="Addresses to return to"
          className="font-mono"
          placeholder="https://"
          value={back}
          autoComplete="off"
          onChange={(e) => setBack(e.target.value)}
        />
      </Field>
      <p className="text-body text-ink-3">Exactly as your site sends them. More than one: put a space between them.</p>
      {realSites ? null : (
        <p className="text-body text-ink-2" data-testid="signin-sites-test-only">
          {TEST_ONLY}
        </p>
      )}
      <div className="grid gap-1.5">
        <Button type="submit" className="justify-self-start" disabled={!ready || add.isPending} aria-describedby={ready ? undefined : waitId}>
          {add.isPending ? 'Adding…' : 'Add site'}
        </Button>
        {ready ? null : (
          <p id={waitId} className="text-body text-ink-3">
            Type the site’s name and an address to return to, to add it.
          </p>
        )}
      </div>
      {add.isError ? (
        <p className="text-body text-ink" role="alert">
          {refusal(add.error)}
        </p>
      ) : null}
    </form>
  )
}

function SiteRow({ site }: { site: SignInSite }) {
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: () => agentBankApi.removeSignInSite(site.client_id),
    onSuccess: () => qc.invalidateQueries({ queryKey: SITES_KEY }),
  })
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 border-t border-line py-2.5 first:border-t-0" data-testid="signin-site">
      <div className="grid min-w-0 gap-0.5">
        <p className="flex flex-wrap items-center gap-2 text-body font-semibold text-ink">
          {site.name}
          {site.test ? <Chip tone="wait">Test</Chip> : null}
        </p>
        <p className="break-all text-body text-ink-3">
          Client ID <span className="font-mono text-ink-2">{site.client_id}</span> · added <span className="font-figure">{formatDay(site.created_at)}</span>
        </p>
        {(site.redirect_uris ?? []).map((u) => (
          <p key={u} className="break-all font-mono text-body text-ink-2">
            {u}
          </p>
        ))}
        {remove.isError ? (
          <p className="text-body text-ink" role="alert">
            {refusal(remove.error)}
          </p>
        ) : null}
      </div>
      <Button aria-label={`Remove ${site.name}`} variant="danger" size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>
        {remove.isPending ? 'Removing…' : 'Remove'}
      </Button>
    </li>
  )
}

export function SignInSitesScreen() {
  const sites = useQuery({ queryKey: SITES_KEY, queryFn: agentBankApi.signInSites })
  const notOwner = sites.error instanceof ApiError && sites.error.status === 403
  const list = sites.data?.sites ?? []

  // B57.282 — Pocket's w-docs-webhooks: the crumb and the line, the sites in a white card, adding one beside it (white too, so
  // its fields keep their edge in dark).
  return (
    <div data-design="pocket" className="grid min-w-0 gap-5" data-testid="signin-sites">
      <Crumb trail={[{ label: 'Settings', href: '/settings' }, { label: 'Sign in with Talyvor' }]} />
      <p className="max-w-3xl text-reading text-ink-2">
        People sign in to your sites with Talyvor on their phone. A site gets their name and whether they are a checked adult, and nothing else.
        Removing a site stops its sign-ins at once.
      </p>
      {notOwner ? (
        <p className="max-w-2xl text-body text-ink-2">{OWNER_ONLY}</p>
      ) : sites.isError ? (
        <p className="max-w-2xl text-body text-ink-2">
          {isSessionExpired(sites.error) ? 'Your sites can’t be read until you sign in again.' : 'Your sites could not be read just now.'}
        </p>
      ) : sites.isPending ? (
        <p className="text-body text-ink-2">Reading your sites…</p>
      ) : (
        <div className="grid items-start gap-4 wide:grid-cols-12">
          <Card tone="white" className="wide:col-span-8">
            <h2 className="font-display text-reading font-bold text-ink">Your sites</h2>
            {list.length === 0 ? (
              <p className="mt-1 text-body text-ink-2">No sites yet. Add one beside this.</p>
            ) : (
              <ul className="mt-2">
                {list.map((s) => (
                  <SiteRow key={s.client_id} site={s} />
                ))}
              </ul>
            )}
          </Card>
          <Card tone="white" className="wide:col-span-4">
            <h2 className="font-display text-reading font-bold text-ink">Add a site</h2>
            <AddSite realSites={sites.data?.real_sites === true} />
          </Card>
        </div>
      )}
    </div>
  )
}
