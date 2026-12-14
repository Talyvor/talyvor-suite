import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Button, Icon, KindTile, pocketFocusRing, type IconName } from '@talyvor/ui/pocket'
import { cn } from '@talyvor/ui'
import { getJSONArray } from '../lib/api'
import { useAuthMeReader } from '../lib/authMe'
import { useWorkspaceAreas } from '../lib/workspaceAreas'
import { WORKSPACE_NAME_KEY, agentBankApi, useAccount } from '../areas/lens/agentBankApi'
import type { RosterMember } from '../areas/lens/Members'
import { useFinding } from '../areas/lens/FindMe'
import { teamTitle } from '../areas/lens/rolesApi'

/**
 * B57.8 — a page's links to the pages that left the sidebar, as Pocket draws them (pocket.css .card.setc): Billing
 * links Overview and Ledger, the Marketplace its own pages, Settings the settings. Drawn in Pocket on a page that is
 * still today's design, so the links carry their own marker.
 */
export interface PageLink {
  to: string
  title: string
  line?: string
}

export function PageLinks({ links, label, className }: { links: readonly PageLink[]; label: string; className?: string }) {
  return (
    <nav aria-label={label} data-design="pocket" className={cn('grid gap-3 wide:grid-cols-2', className)}>
      {links.map((l) => (
        <Link
          key={l.to}
          to={l.to}
          className={cn('flex items-center justify-between gap-3 rounded-card bg-cloud p-4 text-ink', pocketFocusRing)}
        >
          <span className="grid min-w-0 gap-0.5">
            <span className="text-reading font-semibold">{l.title}</span>
            {l.line ? <span className="text-body text-ink-3">{l.line}</span> : null}
          </span>
          <Icon name="chev" size={16} className="text-ink-3" />
        </Link>
      ))}
    </nav>
  )
}

/** Billing: where the workspace's money went, which left the sidebar's Billing group. */
export const BILLING_LINKS: readonly PageLink[] = [
  { to: '/overview', title: 'Spend and earnings', line: 'Overview: what this workspace has, spends and earns' },
  { to: '/ledger', title: 'Ledger', line: 'Every movement of the workspace’s LXC, in words' },
]

/** The Marketplace's own pages; the review queue only for someone the BFF's operator gate admits. */
export function MarketplaceLinks() {
  const operator = useAuthMeReader().data?.operator === true
  const links: PageLink[] = [
    { to: '/marketplace/licences', title: 'Your licences' },
    { to: '/marketplace/selling', title: 'Your listings and earnings' },
    { to: '/marketplace/publish', title: 'Publish' },
    { to: '/marketplace/compare', title: 'Compare listings' },
    { to: '/marketplace/bill', title: 'Your bill' },
    { to: '/marketplace/content-filter', title: 'Content filter' },
    ...(operator ? [{ to: '/marketplace/review', title: 'Review queue' }] : []),
  ]
  return <PageLinks label="Marketplace pages" links={links} className="mb-4.5" />
}

/** B57.42 — one settings page's card on /settings (pocket.css .card.setc): its tile, its name and its line. */
export interface SettingsLink extends PageLink {
  icon: IconName
}

/** Settings' cards: every settings page, two to a row, each a link; then what is drawn in place (Look and sound). */
export function SettingsCards({ links, children }: { links: readonly SettingsLink[]; children?: React.ReactNode }) {
  return (
    <nav aria-label="Settings pages" className="grid content-start gap-3 wide:grid-cols-2">
      {links.map((l) => (
        <Link key={l.to} to={l.to} className={cn('flex items-center gap-3 rounded-card bg-cloud p-4 text-ink', pocketFocusRing)}>
          <KindTile icon={<Icon name={l.icon} size={18} />} />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="text-reading font-semibold">{l.title}</span>
            {l.line ? <span className="text-body text-ink-3">{l.line}</span> : null}
          </span>
          <Icon name="chev" size={16} className="shrink-0 text-ink-3" />
        </Link>
      ))}
      {children}
    </nav>
  )
}

/** Each settings page's tile. */
const SETTINGS_ICON: Record<string, IconName> = {
  '/settings/profile': 'user',
  '/settings/devices': 'faceid',
  '/settings/security': 'lock',
  '/settings/connect': 'model',
  '/members': 'rooms',
  '/billing': 'billing',
  '/settings/company': 'statements',
  '/settings/team': 'rooms',
  '/settings/sites': 'key',
  '/settings/verification': 'shield',
  '/settings/payout-details': 'coin',
  '/settings/terms': 'check',
  '/settings/webhooks': 'send',
  '/settings/wallet-webhooks': 'send',
  '/settings/email-branding': 'bell',
  '/settings/help': 'phone',
  '/settings/data': 'download',
  '/settings/close': 'x',
  '/operator': 'key',
  '/setup': 'code',
}

/** "1 person" or "3 people". */
const people = (n: number) => (n === 1 ? `${n} person` : `${n} people`)

/** Every settings page this person may open: a page for an area the workspace does not have is not linked (B59.2). */
export function useSettingsLinks(): SettingsLink[] {
  const me = useAuthMeReader()
  const operator = me.data?.operator === true
  const areas = useWorkspaceAreas()
  const { account, shows } = useAccount()
  // B59.10 — Members only for a Business; B59.31 — the company details once the account is known to be one.
  const team = shows?.team !== false
  const business = account?.account_type === 'business'
  // B61.148 — the roster is Track's, and a Personal account has none: it is asked for once the account is known to
  // have a team, never while the type is still being read.
  const roster = useQuery({
    queryKey: ['members'],
    queryFn: () => getJSONArray<{ id: string }>('/api/members'),
    enabled: shows?.team === true,
  })
  const links: PageLink[] = [
    // B57.196 — Profile first, as Pocket Live's settings draws it: your Talyvor name and who can find you (B61.93).
    { to: '/settings/profile', title: 'Profile', line: 'Name, phone number, who can find you' },
    // B57.43 — the keys that approve, next, as w-settings draws it.
    { to: '/settings/devices', title: 'Approvals and devices', line: 'Your passkeys, your phone, and notifications' },
    // B61.106 — how a person signs in.
    { to: '/settings/security', title: 'Security', line: 'Your passkeys, passcode and phone number' },
    { to: '/settings/connect', title: 'Connect your AI', line: 'Use Talyvor from Claude, ChatGPT and others' },
    ...(team ? [{ to: '/members', title: 'Members', line: roster.data ? people(roster.data.length) : undefined }] : []),
    // B61.3 — Billing and Plans, as one row. B57.171 — in Pocket Live's w-settings words; the plan's name is on its page.
    { to: '/billing', title: 'Plan', line: 'What you have and what it costs' },
    ...(business ? [{ to: '/settings/company', title: 'Company details', line: 'Company name, number and country, and the people with control' }] : []),
    // B28.70 — roles on a Business account; on a Personal one, only the accounts shared with the person.
    { to: '/settings/team', title: teamTitle(business), line: business ? 'Who in your team can see, pay and approve' : 'Open an account someone gave you a role in' },
    { to: '/settings/verification', title: 'Verification', line: 'What Talyvor has checked about you' },
    // B55.28 — where the workspace is paid its earnings.
    { to: '/settings/payout-details', title: 'Payout details', line: 'Where Talyvor pays you' },
    { to: '/settings/terms', title: 'Capability terms', line: 'The terms each money feature asks you to accept' },
    // B28.74 — signed events from the wallets to the owner's server.
    { to: '/settings/wallet-webhooks', title: 'Wallet webhooks', line: 'Transfers, approvals, alerts and low balances, sent to your server' },
    { to: '/settings/webhooks', title: 'Webhooks', line: 'Docs tells your server about approvals and comments' },
    { to: '/settings/email-branding', title: 'Email branding', line: 'How Docs email looks: its name, colour and logo' },
    { to: '/settings/help', title: 'Help and complaints', line: 'Ask us something, or make a complaint' },
    { to: '/settings/data', title: 'Your data', line: 'A copy of your data, or ask for it to be deleted' },
    { to: '/settings/close', title: 'Close this account', line: 'What must be empty first, and asking to close' },
    ...(operator ? [{ to: '/operator', title: 'Talyvor operators', line: 'Workspaces, tax, compliance and the review queue. Shown only to Talyvor’s operators' }] : []),
    // B68.89 — the business's sites people sign in to with Talyvor.
    ...(business ? [{ to: '/settings/sites', title: 'Sign in with Talyvor', line: 'Your sites people sign in to with Talyvor' }] : []),
    // B61.3 — Connect an agent and API keys, as one row at the end, for a Business only. B57.171 — w-settings' words.
    ...(business ? [{ to: '/setup', title: 'Developer tools', line: 'API keys, connect an agent' }] : []),
  ]
  return links.filter((l) => areas.shows(l.to)).map((l) => ({ ...l, icon: SETTINGS_ICON[l.to] ?? 'settings' }))
}

/** Who is signed in, to which workspace and as what, and the way out (moved here from the top bar by B57.8). */
export function SignedIn() {
  const me = useAuthMeReader()
  const qc = useQueryClient()
  const { shows } = useAccount()
  // B61.148 — only a Business has a roster to name the person's role from.
  const roster = useQuery({
    queryKey: ['members'],
    queryFn: () => getJSONArray<RosterMember>('/api/members'),
    enabled: shows?.team === true,
  })
  const workspace = useQuery({
    queryKey: WORKSPACE_NAME_KEY,
    queryFn: agentBankApi.workspaceName,
    staleTime: 60_000,
    retry: false,
  })
  const email = me.data?.user?.email ?? ''
  // B61.146 — a person who signed in by phone has no email: their Talyvor name or phone number is read instead.
  const finding = useFinding(Boolean(me.data?.authenticated && me.data.user && !email))
  if (!me.data?.authenticated || !me.data.user) return null
  const self = email ? roster.data?.find((m) => m.email === email) : undefined
  // B55.39 — Lens names a new workspace by its id; it is never shown.
  const named = workspace.data?.name && workspace.data.name !== workspace.data.id ? workspace.data.name : null
  const where = named ?? 'your workspace'
  const known = email ? null : finding.data
  const who = self?.name || email || (known?.name ? `@${known.name}` : '') || known?.phone || ''
  // With nothing to name the person by, the line is left out rather than read "Signed in as ."
  const line = !who ? null : self ? `Signed in as ${who}, ${self.role === 'owner' ? 'the owner' : 'a member'} of ${where}.` : `Signed in as ${who}.`
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      {line && (
        <p className="min-w-0 truncate text-reading pk-on-bg" title={email || who} data-testid="settings-signed-in">
          {line}
        </p>
      )}
      <Button
        variant="secondary"
        onClick={() => {
          void fetch('/auth/logout', { method: 'POST' }).then(() => {
            // The session is dead server-side; re-probe so the gate re-renders.
            void qc.invalidateQueries({ queryKey: ['auth-me'] })
          })
        }}
      >
        Sign out
      </Button>
    </div>
  )
}
