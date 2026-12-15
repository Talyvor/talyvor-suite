import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { QueryCache, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  generatePath,
  matchPath,
  matchRoutes,
  useHref,
  useLinkClickHandler,
  useLocation,
  useNavigate,
  useNavigationType,
  type Location,
} from 'react-router-dom'
import { LogoSymbol, cn, inlineLink, useCalmMark } from '@talyvor/ui'
import {
  Button as PocketButton,
  CloseX,
  EmptyState,
  Icon as PocketIcon,
  Layer,
  PageBackground,
  PageHeading,
  Shell as PocketShell,
  agentHues,
  businessHues,
  personalHues,
  SnackHost,
  pocketFocusRing,
  type IconName as PocketIconName,
} from '@talyvor/ui/pocket'
import { AuthGate } from './components/AuthGate'
import { EveryAgentSwitch, KillBanner } from './components/EveryAgent'
import { AccountHeldBanner } from './areas/lens/accountHeld'
import { TalyButton } from './taly/TalyButton'
import { useDocumentTitle } from './documentTitle'
import { ApiError, UnreadableError } from './lib/api'
import { Overview } from './areas/lens/Overview'
import { Home } from './areas/lens/Home'
import { AppMoney } from './areas/lens/money'
import { type Shows, accountChip, agentBankApi, useAccount, usePersonal } from './areas/lens/agentBankApi'
import { Ledger } from './areas/lens/Ledger'
import { Earnings, EarningsMoved, ROYALTIES_PATH } from './areas/lens/Earnings'
import { Keys } from './areas/lens/Keys'
import { Setup } from './areas/lens/Setup'
import { Spend } from './areas/lens/Spend'
import { Members } from './areas/lens/Members'
import { JoinWorkspace } from './areas/lens/JoinWorkspace'
import { Settings, TeamOnly } from './areas/lens/Sharing'
import { WELCOME_PATH, Welcome, WelcomeRedirect } from './areas/auth/Welcome'
import { CloseAccountScreen, HelpScreen, YourDataScreen } from './areas/lens/HelpAndAccount'
import { CompanyDetailsScreen } from './areas/lens/CompanyDetails'
import { TeamRolesScreen } from './areas/lens/TeamRoles'
import { SignedInFooter } from './components/HelpLinks'
import { HelpChatHost } from './components/HelpChat'
import { YourAccountsHost, withAccountsOpen } from './areas/lens/YourAccounts'
import { useCurrentAccount, useCurrentAccountWatch } from './areas/lens/accountsApi'
import { Features } from './areas/lens/Features'
import { AgentPage, AgentRulesPage } from './areas/lens/AgentPageRoute'
import { BOOK_KEY } from './areas/lens/AgentBank'
import { AgentProfile } from './areas/lens/AgentProfile'
import { ChatsPage } from './areas/lens/ChatsPage'
import { CardsScreen } from './areas/lens/Cards'
import { StatementsScreen, usePendingApprovals } from './areas/lens/WalletScreens'
import { ApprovalSheetHost } from './areas/lens/ApprovalSheet'
import { MarketplaceArea } from './areas/marketplace/Marketplace'
import { TryConversion, TryTare } from './areas/lens/TryIt'
import { PlanSettings } from './areas/lens/PlanSettings'
import { WhoCanReadScreen } from './areas/lens/WhoCanRead'
import { AnotherComputerScreen, MyCodeScreen } from './areas/lens/people/ChatSettings'
import { SignInSitesScreen } from './areas/lens/SignInSites'
import { SignInWithTalyvor } from './areas/auth/SignInWithTalyvor'
import { TravellersScreen } from './areas/lens/TravelDetails'
import { BillingCancel, BillingSuccess } from './areas/lens/BillingReturn'
import { Chat } from './areas/chat/Chat'
import { ChatHelp } from './areas/chat/ChatHelp'
import { CompareModels } from './areas/chat/CompareModels'
import { ConnectorsPage } from './areas/chat/ConnectorsPage'
import { InstructionsPage } from './areas/chat/InstructionsPage'
import { PromptsPage } from './areas/chat/PromptsPage'
import { ScheduledPage } from './areas/chat/ScheduledPage'
import { FilesPage } from './areas/chat/FilesPage'
import { MemoryPage } from './areas/chat/MemoryPage'
import { RoomsArea } from './areas/rooms/Rooms'
import { TrackArea } from './areas/track/TrackArea'
import { PublicBoard } from './areas/board/PublicBoard'
import { SharedChat } from './areas/share/SharedChat'
import { SharedPlan } from './areas/share/SharedPlan'
import { SharedDocsPage } from './areas/share/SharedDocsPage'
import { DocsArea } from './areas/docs/DocsArea'
import { OperatorTax } from './areas/lens/OperatorTax'
import { OperatorCompliance } from './areas/lens/OperatorCompliance'
import { VerificationScreen } from './areas/lens/Verification'
import { DevicesScreen } from './areas/lens/Devices'
import { SecurityScreen } from './areas/lens/Security'
import { ProfileScreen } from './areas/lens/FindMe'
import { PayoutDetailsScreen } from './areas/lens/PayoutDetails'
import { CapabilityTermsScreen } from './areas/lens/CapabilityTerms'
import { ConnectAI } from './areas/lens/ConnectAI'
import { DocsEmailBranding } from './areas/docs/DocsEmailBranding'
import { DocsWebhooks } from './areas/docs/DocsWebhooks'
import { WalletWebhooks } from './areas/lens/WalletWebhooks'
import { InvoicesScreen } from './areas/lens/Invoices'
import { PayBillsScreen, PayBulkPayoutsScreen, PayMandatesScreen, PayScreen, PayStandingOrdersScreen } from './areas/lens/Pay'
import { PayInstantTransferScreen } from './areas/lens/InstantTransfer'
import { WalletsScreen } from './areas/lens/Wallets'
import { InstantTransferScreen } from './areas/lens/InstantTransferReceipt'
import { ActivityScreen } from './areas/lens/Activity'
import { ActivityPaymentScreen } from './areas/lens/ActivityPayment'
import { RecurringPlanScreen } from './areas/lens/RecurringPlan'
import { SubscriptionsScreen } from './areas/lens/Subscriptions'
import { BudgetsScreen } from './areas/lens/Budgets'
import { ScanAgentsScreen, ScanReportsScreen, ScanTrackRecordScreen } from './areas/lens/Scan'
import { ScanReportScreen } from './areas/lens/ScanReport'
import { SpendingScreen } from './areas/lens/Spending'
import { PhysicalCardScreen, physicalCardSource } from './areas/lens/PhysicalCard'
import { ApproveScreen } from './areas/lens/Approve'
import { PayInvoicePage } from './areas/pay/PayInvoice'
import { CryptoRequestPage } from './areas/pay/CryptoRequestPage'
import { OperatorWorkspaces } from './areas/lens/OperatorWorkspaces'
import { Landing } from './areas/marketing/Landing'
import { Pricing } from './areas/marketing/Pricing'
import { YourMoney } from './areas/marketing/YourMoney'
import { Documentation } from './areas/documentation/Documentation'
import { CLAUDE_CONNECTOR_PATH, DOCUMENTATION_PATH } from './areas/documentation/content'
import { ClaudeConnector } from './areas/documentation/ClaudeConnector'
import { MetaPixel } from './areas/marketing/MetaPixel'
import { Privacy } from './routes/Privacy'
import { Terms } from './routes/Terms'
import { SignIn } from './areas/auth/Entry'
import { OpenAnotherAccount, OpenAnotherConfirm, SignUp, SignUpConfirm, SignUpKey } from './areas/auth/SignUp'
import { SessionExpiredBar } from './components/SessionExpiredBar'
import { KeyRecoveryNotice, RecoveryCodeSheet } from './areas/lens/KeyRecovery'
import { CommandPalette, ariaKeys, shortcutText, type PalettePage } from './components/CommandPalette'
import { ScreenBoundary } from './components/ScreenBoundary'
import { useAuthMeReader } from './lib/authMe'
import { designOf } from './pocketPending'
import { WorkspaceStatus } from './labels/workspace'
import { AreaRoute, IfArea, useWorkspaceAreas } from './lib/workspaceAreas'
import { PanelNameProvider } from './lib/pagePanel'
import { ACTIVITY_TABS, PlaceTabs } from './components/PlaceTabs'

// App.tsx is a SHARED file (see README §Directory ownership): it owns routing
// and the nav for every area. Area work happens inside src/areas/<area>/ —
// changing THIS file requires its own PR, because five parallel tracks depend
// on it not moving under them.

// Exported as a test seam: route-level tests need to clear cached probes between cases so one
// test's /auth/me answer cannot be read as the next one's.
export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err) => {
      // A 401 mid-session (expiry, signed out elsewhere) re-probes the gate, so
      // the sign-in card appears instead of a screen of silent per-card failures.
      if (err instanceof ApiError && err.status === 401) {
        void queryClient.invalidateQueries({ queryKey: ['auth-me'] })
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      // A 401 or 403 is a verdict, not a flake — retrying it just delays the gate or the refusal.
      // So is an answer that arrived and cannot be read (B27.12): asking again a second later gets
      // the same body, and the screen's own "try again" is the person's to press.
      retry: (failureCount, error) =>
        failureCount < 1 &&
        !(error instanceof UnreadableError) &&
        !(error instanceof ApiError && (error.status === 401 || error.status === 403)),
    },
  },
})

/**
 * THE CONSOLE'S PAGES — ONE TABLE, because two tables that must agree do not.
 *
 * ⚠ WHAT THIS REPLACED, MEASURED AT `c9e1e8a` WITH EVERY GATE GREEN. The route list and a
 * separate `titleFor()` each held their own copy of the paths, and they disagreed on every
 * address that has no page:
 *   · `titleFor` ended `exact[pathname] ?? 'Overview'`, so /admin — the retired operator
 *     console someone still has bookmarked — rendered the header "Overview" above the body
 *     "Nothing at this address". The sidebar highlighted nothing, so the ONLY name on the
 *     screen was the wrong one.
 *   · the three prefix rules over-matched by a character: /billingx titled "Billing",
 *     /trackers "Track", /docs-old "Docs", each of them routed to the catch-all.
 * Eight addresses measured, eight titled as a page they were not. ConsoleTitle.test.tsx drives
 * the real `<App />` to each one and reads the banner, so the assertion survives this table
 * being replaced again.
 *
 * The title now travels WITH the route, so a new page cannot be added without naming itself,
 * and `matchRoutes` answers "which page is this" with the same matcher `<Routes>` uses —
 * `startsWith` was never that matcher, which is the whole defect above.
 */
export const NOT_FOUND_TITLE = 'Not found'

export interface ConsoleRoute {
  /** Exactly the string `<Route path>` receives — splats included, so the two cannot drift. */
  path: string
  /** What the sticky top bar says while this route is matched. */
  title: string
  element: React.ReactElement
  /**
   * B61.121 — the page opens in the right panel, over the page it was opened from; at its own address it opens over this
   * one (a path pattern, filled from the panel's own params), and the panel is named by the title unless the page names it.
   */
  panel?: string
}

export const CONSOLE_ROUTES: readonly ConsoleRoute[] = [
  // B28.6 — the first screen after sign-in is the wallet home: total balance, credit not yet given to
  // agents, each agent's budget used, approvals waiting, the month forecast and pause-all. Overview —
  // what the workspace has, spends and earns across both tokens — moved one address over, unchanged.
  //
  // B68.7 — Talyvor Chat Phase 1: the first screen after the passcode is Chats, and Home is Money, as it is, one address
  // over. Every address the old sidebar had still lands (talyvor-chat CHAT-DESIGN.md 1): / and /approvals open Chats,
  // /agents opens Chats with the Agents filter, /pay opens Pay. Until B68.8 draws the chat list, Chats is what waits for
  // your yes and the agents list.
  { path: '/', title: 'Chats', element: <Moved to="/chats" /> },
  { path: '/chats', title: 'Chats', element: <ChatsPage /> },
  // B68.11 — the agent card (talyvor-chat screen 3), opened from the agent's name in its chat's header.
  { path: '/chats/agent/:id', title: 'Chats', element: <AgentProfile />, panel: '/chats' },
  { path: '/money', title: 'Money', element: <Home /> },
  { path: '/approvals', title: 'Chats', element: <Moved to="/chats" /> },
  { path: '/pay', title: 'Pay', element: <Moved to="/money/pay" /> },
  { path: '/statements', title: 'Statements', element: <StatementsScreen /> },
  { path: '/overview', title: 'Overview', element: <Overview /> },
  { path: '/ledger', title: 'Ledger', element: <Ledger /> },
  // W4.6.1 step 7 — the earnings screen. It sits beside the Ledger because they answer adjacent
  // questions off the SAME ledger table, and deliberately is NOT a panel on Overview: the field
  // Overview would have reached for, lifetime_earned, is lifetime CREDITED (talyvor-lens #472),
  // and putting an honest earnings figure next to a misleading one invites a reader to average
  // them.
  //
  // B28.10 — it is "Royalties" now, under Statements: a royalty on a shared answer is a side effect
  // of a cost saving, not the product's revenue, so it sits beside the agents' statements and
  // carries the LENS→LXC conversion. The old /earnings address redirects here (below the table).
  { path: '/statements/royalties', title: 'Royalties', element: <Earnings /> },
  // W4.6.1 step 6 — the chat screen. It sits directly under Overview because it is the first
  // surface a subscriber uses, not an administrative one.
  { path: '/chat', title: 'Chat', element: <Chat /> },
  // B10.3 — the chat carries no instructions; they live here, linked from its rail.
  { path: '/chat/help', title: 'How to use Chat', element: <ChatHelp /> },
  // B28.369 — one question to three models at once, side by side, each answer priced. Linked from Chat's rail.
  { path: '/chat/compare', title: 'Compare models', element: <CompareModels /> },
  // B28.115 — custom instructions, sent with every question in every chat. Linked from Chat's rail.
  { path: '/chat/instructions', title: 'Custom instructions', element: <InstructionsPage /> },
  // B28.370 — the prompt library: the workspace's named prompts in Lens, used in any chat by name. Linked from Chat's rail.
  { path: '/chat/prompts', title: 'Prompts', element: <PromptsPage /> },
  // B28.377 — prompts scheduled with /schedule, each asked on an agent's wallet, and their answers. Linked from Chat's rail.
  { path: '/chat/scheduled', title: 'Scheduled prompts', element: <ScheduledPage /> },
  // B28.371 — memory: what Chat remembers about the person, opt-in, every fact listed and deleted. Linked from Chat's rail.
  { path: '/chat/memory', title: 'Memory', element: <MemoryPage /> },
  // B28.380 — uploaded files: every file attached in Chat, kept in Lens, listed and deleted for good. Linked from Chat's rail.
  { path: '/chat/files', title: 'Files', element: <FilesPage /> },
  // B28.122 — connectors: the person's own MCP servers, whose tools Chat offers beside Talyvor's. Linked from Chat's rail.
  { path: '/chat/connectors', title: 'Connectors', element: <ConnectorsPage /> },
  // B32.53 — rooms: open chats other workspaces join, the directory and a new room. Chat's rail lists them too.
  { path: '/rooms/*', title: 'Rooms', element: <RoomsArea /> },
  // THESE TWO PATHS ARE NOT OURS TO CHOOSE. Lens's Stripe redirect targets already default to
  // app.talyvor.com/billing/success?session_id={CHECKOUT_SESSION_ID} and /billing/cancel — the
  // design assumed the suite owned them. A customer arrives here by full page load from Stripe,
  // so both must resolve on a cold navigation, not only in-app. They title as Billing because
  // that is the page the customer is on, not as Overview.
  // B61.59 — Settings, Plan: the account's plan and its ladder, one page; /plans opens it.
  { path: '/billing', title: 'Plan', element: <PlanSettings /> },
  { path: '/plans', title: 'Plan', element: <PlanSettings /> },
  { path: '/billing/success', title: 'Billing', element: <BillingSuccess /> },
  { path: '/billing/cancel', title: 'Billing', element: <BillingCancel /> },
  { path: '/keys', title: 'API keys', element: <Keys /> },
  // B19.4 — each AI agent's own wallet: balance, rules, statement, payments and approvals. B57.8: Pocket's Agents.
  // B57.19 — the agents as Pocket's w-agents, and New agent with the plan's limit said first.
  { path: '/agents', title: 'Chats', element: <Moved to="/chats" filter="agents" /> },
  // B57.16 — an agent's rules: today's agent view with that agent open, until B57.23 draws them.
  // B57.20 — an agent's page, from one read; today's agent view under it until B57.21 and B57.22 redraw the rest.
  { path: '/agents/:id', title: 'Agents', element: <AgentPage /> },
  { path: '/agents/:id/rules', title: 'Agents', element: <AgentRulesPage />, panel: '/agents/:id' },
  // B59.45 — every agent's card, Frozen or not, its limits, Freeze card, its purchases, and its details behind the passkey.
  { path: '/cards', title: 'Cards', element: <CardsScreen /> },
  // B20.3 — browse, use and publish agents, prompts, skills, evaluations and pipelines; what they earned.
  { path: '/marketplace/*', title: 'Marketplace', element: <MarketplaceArea /> },
  { path: '/setup', title: 'Connect an agent', element: <Setup /> },
  { path: '/spend', title: 'Spend and routing', element: <Spend /> },
  { path: '/members', title: 'Members', element: <Members /> },
  // B52.36 — a workspace's invite link opens here, signed in: Join adds the session's person to that workspace.
  { path: '/join', title: 'Join a workspace', element: <JoinWorkspace /> },
  { path: '/settings', title: 'Settings', element: <Settings /> },
  // B57.196 — your Talyvor name and who can find you, to pay you (B61.93's Privacy, moved here).
  { path: '/settings/profile', title: 'Profile', element: <ProfileScreen />, panel: '/settings' },
  // B68.33 — Talyvor Chat's screen 11: what Talyvor can and can't read, a panel over Settings.
  { path: '/settings/privacy', title: 'Who can read what', element: <WhoCanReadScreen />, panel: '/settings' },
  // B68.63 — the chat card's other two rows: the person's code, and linking a computer with its list of linked ones.
  { path: '/settings/my-code', title: 'My code', element: <MyCodeScreen />, panel: '/settings' },
  { path: '/settings/another-computer', title: 'Open on another computer', element: <AnotherComputerScreen />, panel: '/settings' },
  // B69.33 — Talyvor Chat's screen 20: the travellers Lens keeps locked, what an agent sees, and who received them.
  { path: '/settings/travellers', title: 'Traveller details', element: <TravellersScreen />, panel: '/settings' },
  // B57.43 — every passkey and the phone's key by name, added and removed, the waiting phone and Stop everything.
  { path: '/settings/devices', title: 'Approvals and devices', element: <DevicesScreen />, panel: '/settings' },
  // B61.106 — how a person signs in: their passkeys, their passcode and their phone number, each changed here.
  { path: '/settings/security', title: 'Security', element: <SecurityScreen />, panel: '/settings' },
  // B30.116 — the owner's verification level, each check, and the level each capability needs for live money.
  { path: '/settings/verification', title: 'Verification', element: <VerificationScreen />, panel: '/settings' },
  // B55.28 — where the workspace is paid its share of a room, its marketplace sales and royalties.
  { path: '/settings/payout-details', title: 'Payout details', element: <PayoutDetailsScreen /> },
  // B30.103 — each money capability's terms, read and accepted before its first use.
  { path: '/settings/terms', title: 'Capability terms', element: <CapabilityTermsScreen />, panel: '/settings' },
  // B39.25 — a Docs workspace's owner adds, rotates and deletes its signed webhooks.
  { path: '/settings/webhooks', title: 'Webhooks', element: <DocsWebhooks />, panel: '/settings' },
  // B28.74 — the owner adds, rotates and deletes the signed webhooks for wallet events, and reads each event sent.
  { path: '/settings/wallet-webhooks', title: 'Wallet webhooks', element: <WalletWebhooks />, panel: '/settings' },
  // B39.34 — a Docs workspace's owner sets the From name, header colour and logo of its Docs email.
  { path: '/settings/email-branding', title: 'Email branding', element: <DocsEmailBranding />, panel: '/settings' },
  // B40.8 — the MCP address, how to add it to each assistant, and the assistants connected, each revocable.
  { path: '/settings/connect', title: 'Connect your AI', element: <ConnectAI />, panel: '/settings' },
  // B59.28 — help and complaints, closing the account and the account's data, each answered by a person at Talyvor.
  { path: '/settings/help', title: 'Help and complaints', element: <HelpScreen />, panel: '/settings' },
  { path: '/settings/close', title: 'Close this account', element: <CloseAccountScreen />, panel: '/settings' },
  { path: '/settings/data', title: 'Your data', element: <YourDataScreen />, panel: '/settings' },
  // B59.31 — a Business account's company details and the people with control.
  { path: '/settings/company', title: 'Company details', element: <CompanyDetailsScreen />, panel: '/settings' },
  // B28.70 — a Business owner's roles (Viewer, Finance, Approver, Admin), and opening an account someone gave you one in.
  { path: '/settings/team', title: 'Team and roles', element: <TeamRolesScreen />, panel: '/settings' },
  // B68.89 — a Business owner's sites for Sign in with Talyvor: register, list and remove.
  { path: '/settings/sites', title: 'Sign in with Talyvor', element: <SignInSitesScreen />, panel: '/settings' },
  // B30.97 — invoices from an agent's currency account, each with its public pay link.
  { path: '/money/invoices', title: 'Invoices', element: <InvoicesScreen /> },
  // B59.53 — Wallets: each side the kind shows, a tile per currency and each account, with Top up, Withdraw and Convert.
  { path: '/money/wallets', title: 'Wallets', element: <WalletsScreen /> },
  // B30.96 — pay a saved payee, standing orders, mandates and bulk payouts, with an agent's approvals inline.
  { path: '/money/pay', title: 'Pay', element: <PayScreen /> },
  // B57.32 — Pay's standing orders, mandates, bulk payouts and bills, each on its own page reached from Also on Pay.
  { path: '/money/pay/standing-orders', title: 'Standing orders', element: <PayStandingOrdersScreen /> },
  { path: '/money/pay/mandates', title: 'Mandates', element: <PayMandatesScreen /> },
  { path: '/money/pay/bulk-payouts', title: 'Bulk payouts', element: <PayBulkPayoutsScreen /> },
  { path: '/money/pay/bills', title: 'Bills you received', element: <PayBillsScreen /> },
  // B59.19 — Instant transfer, for a Hybrid account: the quote and the send, then its progress and its receipt.
  { path: '/money/pay/instant-transfer', title: 'Instant transfer', element: <PayInstantTransferScreen /> },
  { path: '/money/pay/instant-transfer/:id', title: 'Instant transfer', element: <InstantTransferScreen /> },
  // B61.2 — Activity, as the phone has it: every payment in and out, and each one's own page.
  { path: '/activity', title: 'Activity', element: <ActivityScreen /> },
  { path: '/activity/:account/:entry', title: 'Activity', element: <ActivityPaymentScreen />, panel: '/activity' },
  // B45.37 — the page an assistant's recurring-payments link opens: its standing orders, and one passkey signature.
  { path: '/money/plans/:id', title: 'Sign recurring payments', element: <RecurringPlanScreen /> },
  // B41.20 — every recurring payment, standing order and renewing rental, with its next charge, monthly cost and reminder.
  { path: '/money/subscriptions', title: 'Subscriptions', element: <SubscriptionsScreen /> },
  // B41.39 — a weekly or monthly budget per category, its progress from the postings, and its 50/80/100% alerts.
  { path: '/money/budgets', title: 'Budgets', element: <BudgetsScreen /> },
  // B52.28 — the published Scan reports, each with its chart, sources and how it was made; Scan agents watch the data their owner picks and alert on what is unusual; the track record scores every report.
  { path: '/scan/reports', title: 'Scan reports', element: <ScanReportsScreen /> },
  { path: '/scan/reports/:id', title: 'Scan report', element: <ScanReportScreen /> },
  { path: '/scan/agents', title: 'Scan agents', element: <ScanAgentsScreen /> },
  { path: '/scan/track-record', title: 'Track record', element: <ScanTrackRecordScreen /> },
  // B53.8 — the week's and month's spending by category, budgets, subscriptions, the unusual with the Coach's sentence, notices.
  { path: '/money/spending', title: 'Spending', element: <SpendingScreen /> },
  // B53.12 — order, activate and replace the physical card; while Lens's switch is off it sends the person to Spending.
  { path: '/money/card', title: 'Talyvor Card', element: <PhysicalCardScreen /> },
  // B40.9 — the page a prepared request's approval link opens (Lens B40.3), from Chat, an assistant or a push.
  { path: '/approve/:id', title: 'Approve payments', element: <ApproveScreen /> },
  // B8.2 — every capability, what it does and costs, whether it is on, and its switch.
  { path: '/features', title: 'Gateway features', element: <Features /> },
  // B11.3 — run Tare or document conversion on your own input: no model call, no charge.
  { path: '/features/try/tare', title: 'Try Tare', element: <TryTare /> },
  { path: '/features/try/conversion', title: 'Try document conversion', element: <TryConversion /> },
  { path: '/track/*', title: 'Track', element: <TrackArea /> },
  { path: '/docs/*', title: 'Docs', element: <DocsArea /> },
  // B18.25 — every workspace's spend, held LENS and last activity; the BFF answers only OPERATOR_SUBS.
  { path: '/operator', title: 'Operator', element: <OperatorWorkspaces /> },
  // B32.63 — tax rates, registrations, each quarter's tax and the platform report.
  { path: '/operator/tax', title: 'Tax', element: <OperatorTax /> },
  // B30.104 — every capability's class and clearance, safeguarding, and the daily reconciliation with its breaks.
  { path: '/operator/compliance', title: 'Compliance', element: <OperatorCompliance /> },
]

// Built once: matchRoutes only needs the paths, and rebuilding this per render would allocate
// a table on every navigation for an answer that cannot change.
const TITLE_MATCHERS = CONSOLE_ROUTES.map(({ path }) => ({ path }))

/** B61.38 — a page the Help chat points to, by the title its heading shows; a public page by its own words. */
function helpPageName(pathname: string): string {
  const t = titleFor(pathname)
  return t !== NOT_FOUND_TITLE ? t : 'this page'
}

function titleFor(pathname: string): string {
  // B17.82 — /earnings draws Royalties before its address catches up, so it is titled as Royalties.
  const matches = matchRoutes(TITLE_MATCHERS, pathname === '/earnings' ? ROYALTIES_PATH : pathname)
  const matched = matches?.[matches.length - 1]?.route.path
  return CONSOLE_ROUTES.find((r) => r.path === matched)?.title ?? NOT_FOUND_TITLE
}

/**
 * B61.121 — THE PAGES THAT OPEN IN THE RIGHT PANEL, and what is drawn behind each. Opened from a page in the app, the page
 * it was opened from stays drawn behind it, mounted and at its scroll; at its own address (a link, a reload) the page it
 * belongs to is. Each history entry remembers its own page behind, so Back and Forward draw it again, and a panel opened
 * from a panel keeps the first one's page. Back closes it; Esc, the scrim and the close x go back the same way.
 */
const PANEL_ROUTES = CONSOLE_ROUTES.filter((r): r is ConsoleRoute & { panel: string } => r.panel !== undefined)

interface PanelPlace {
  route: ConsoleRoute & { panel: string }
  /** The page drawn behind the panel. */
  behind: Pick<Location, 'pathname' | 'search' | 'hash'>
  /** How many entries back the page behind is; 0 when it is not in this tab's history (the panel's address opened straight). */
  depth: number
}

// By the entry's key and its address: a first entry's key is "default" at every address.
const PANEL_ENTRIES = new Map<string, { behind: PanelPlace['behind']; depth: number }>()
const entryOf = (l: Pick<Location, 'key' | 'pathname'>) => `${l.key} ${l.pathname}`

function panelRouteOf(pathname: string) {
  const matches = matchRoutes(TITLE_MATCHERS, pathname)
  const last = matches?.[matches.length - 1]
  const route = PANEL_ROUTES.find((r) => r.path === last?.route.path)
  return route && last ? { route, params: last.params } : null
}

/** The page behind the panel at a history entry, if a panel is open there. */
const behindAt = (l: Pick<Location, 'key' | 'pathname'>) => PANEL_ENTRIES.get(entryOf(l))?.behind.pathname

function usePanelPlace(): PanelPlace | null {
  const location = useLocation()
  const navigationType = useNavigationType()
  const left = useRef<{ behind: PanelPlace['behind']; depth: number } | null>(null)
  return useMemo(() => {
    const hit = panelRouteOf(location.pathname)
    if (hit === null) {
      left.current = { behind: location, depth: 0 }
      return null
    }
    let at = PANEL_ENTRIES.get(entryOf(location))
    if (at === undefined) {
      const from = navigationType === 'POP' ? null : left.current
      at = from
        ? { behind: from.behind, depth: from.depth + (navigationType === 'PUSH' ? 1 : 0) }
        : { behind: { pathname: generatePath(hit.route.panel, hit.params), search: '', hash: '' }, depth: 0 }
      PANEL_ENTRIES.set(entryOf(location), at)
    }
    left.current = at
    return { route: hit.route, ...at }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one answer per history entry: `key` changes on every move
  }, [location.key, location.pathname])
}

/** B61.121 — the panel a page opens in: its name and the close x at the top, the page under them. */
function PagePanel({ place, onClose }: { place: PanelPlace; onClose: () => void }) {
  const { pathname } = useLocation()
  const heading = useId()
  const [name, setName] = useState<string | null>(null)
  return (
    <Layer labelledBy={heading} onClose={onClose} position="panel">
      <div data-design="pocket" data-page-panel="" className="grid content-start">
        <div className="flex items-center justify-between gap-3 px-gutter pt-5">
          <h2 id={heading} className="min-w-0 font-display text-title font-bold text-ink">
            {name ?? place.route.title}
          </h2>
          <CloseX onClose={onClose} className="shrink-0" />
        </div>
        <PanelNameProvider value={setName}>
          <ScreenBoundary address={pathname} onRetry={() => void queryClient.resetQueries({ type: 'inactive' })}>
            {/* Padded as the shell's main pads a page, so a page that leans on it sits the same in the panel. */}
            <div className="px-gutter pb-6 pt-4" data-design={designOf(pathname, ROUTE_PATHS)}>
              <Routes>
                {PANEL_ROUTES.map((r) => (
                  <Route key={r.path} path={r.path} element={<AreaRoute path={r.path}>{r.element}</AreaRoute>} />
                ))}
              </Routes>
            </div>
          </ScreenBoundary>
        </PanelNameProvider>
      </div>
    </Layer>
  )
}

/**
 * ⚠ A DESTINATION, NOT A COMMAND — AND THE RULE IS THE ONE THIS FILE ALREADY STATES BELOW FOR
 * PRIVACY AND TERMS. These ten rows were `<NavItem onClick={() => navigate(to)}>`: `<button>`s
 * with no `href`. MEASURED by driving the real app to all twelve gated addresses and clicking
 * every button on the page from a freshly mounted app — 9 or 10 of them changed the address, and
 * not one carried an href. So on every screen behind the gate, the whole product was unreachable
 * by cmd-click, by middle click (which raises `auxclick`, never `click`), by the context menu's
 * "Open link in new tab" or "Copy link address", and by a screen reader's links list, which held
 * Privacy and Terms and nothing else. See ConsoleNavLinks.test.tsx.
 *
 * ⚠ NOT A HAND-ROLLED MODIFIER CHECK. "Which clicks belong to the browser" is a rule react-router
 * already owns. `useHref` + `useLinkClickHandler` are exactly what `Link` itself is built from: the
 * handler preventDefaults and routes a plain left click, and returns untouched on a modified one,
 * so the browser opens the new tab it was asked for.
 *
 * B57.8 — drawn as Pocket's row (pocket.css .nav a): its line icon, the label, and the selected row on cloud.
 * B68.7 — an entry of the rail of four: 64 high, its icon over its word, and the count of what waits at its top.
 */
function NavDestination({
  to,
  label,
  icon,
  active,
  marked,
  badge,
}: {
  to: string
  label: string
  icon: PocketIconName
  active: boolean
  /** B61.74 — the sliding marker is under this row, so the row draws no cloud of its own. */
  marked: boolean
  /** B28.7 — a count beside the label (approvals waiting); nothing is drawn at zero or while unknown. */
  badge?: number | null
}) {
  const href = useHref(to)
  const onClick = useLinkClickHandler<HTMLAnchorElement>(to)
  return (
    <a
      href={href}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex h-16 w-full flex-col items-center justify-center gap-1 rounded-tile text-caption font-semibold',
        active ? cn('text-ink', !marked && 'bg-cloud') : 'text-ink-2',
        pocketFocusRing,
      )}
    >
      <PocketIcon name={icon} size={22} />
      <span className="max-w-full truncate">{label}</span>
      {badge ? (
        // Your move: what waits for you (pocket.css .nav a .n), in the tangerine that may carry words.
        <span
          data-tangerine="your-move"
          className="absolute left-1/2 top-1 ml-1.5 grid h-4.5 min-w-4.5 place-items-center rounded-pill bg-tangerine-50 px-1 font-figure text-caption text-tangerine-ink ring-2 ring-page"
        >
          {badge}
          <span className="sr-only"> waiting</span>
        </span>
      ) : null}
    </a>
  )
}

/**
 * B61.74 — where the sidebar's marker sits: measured off the row that carries aria-current, after each move. It slides
 * from the second place on (the first is simply there), and is not drawn while no row is selected or nothing has a size
 * (then the selected row draws its own cloud, as before).
 */
function useNavMarker(pathname: string) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [at, setAt] = useState<{ y: number; h: number; moves: boolean } | null>(null)
  useLayoutEffect(() => {
    const row = ref.current?.querySelector<HTMLElement>('a[aria-current="page"]')
    const h = row?.offsetHeight ?? 0
    setAt((was) => (row && h > 0 ? { y: row.offsetTop, h, moves: was !== null } : null))
  }, [pathname])
  return {
    ref,
    placed: at !== null,
    moves: at?.moves ?? false,
    style: at ? { height: at.h, transform: `translateY(${at.y}px)` } : undefined,
  }
}

/** A path owns itself and everything below it; `/` owns only itself. */
const under = (pathname: string, ...paths: string[]) =>
  paths.some((p) => pathname === p || (p !== '/' && pathname.startsWith(`${p}/`)))

function Sidebar() {
  const { pathname, search } = useLocation()
  const pending = usePendingApprovals()
  // B46.16 — the name sign-up gave the workspace. B61.151 — of the account the session is in, as "Your accounts" marks
  // it, never a name read for one it has left. B55.39 — never Lens's id for it.
  const workspace = useCurrentAccount()
  const workspaceLabel = workspace.name ?? 'Your workspace'
  // B59.10 — the account's type and kind, said with its name.
  const account = useAccount()
  const marker = useNavMarker(pathname)
  const item = (to: string, label: string, icon: PocketIconName, active: boolean, badge?: number | null) => (
    <NavDestination to={to} label={label} icon={icon} active={active} marked={marker.placed} badge={badge} />
  )
  // B68.7 — the rail of four (talyvor-chat CHAT-DESIGN.md 1), in place of B61.3's seven: Agents and Approvals are in
  // Chats, Pay and Activity open from Money, and ⌘K finds every page where it now lives.
  const money = under(pathname, '/money', '/activity', '/statements') && !under(pathname, '/money/card', '/money/plans')
  return (
    <nav className="flex w-full flex-1 flex-col items-center gap-3" aria-label="Sections">
      {/* B68.7 — the small symbol at 54, light or dark by the theme, to Chats. */}
      <Link to="/chats" aria-label="Talyvor, Chats" className={cn('grid h-11 place-items-center rounded-tile', pocketFocusRing)}>
        <LogoSymbol width={54} />
      </Link>
      <div ref={marker.ref} className="relative grid w-full gap-1">
        {/* B61.74 — the selected entry's cloud, one shape that slides to the entry you go to (Pocket Live's move 4). */}
        <span
          aria-hidden="true"
          data-nav-marker=""
          style={marker.style}
          className={cn(
            'absolute inset-x-0 top-0 rounded-tile bg-cloud',
            marker.placed ? 'opacity-100' : 'opacity-0',
            marker.moves && 'transition-transform duration-press-out ease-pop',
          )}
        />
        {/* The count on Chats is the number of requests waiting for your yes. */}
        {item('/chats', 'Chats', 'chat', under(pathname, '/chats', '/agents', '/approvals', '/approve', '/money/plans'), pending)}
        {item('/money', 'Money', 'wallet', money)}
        {item('/cards', 'Cards', 'card', under(pathname, '/cards', '/money/card'))}
        {item(
          '/settings',
          'Settings',
          'settings',
          under(pathname, '/settings', '/members', '/operator', '/billing', '/plans', '/overview', '/ledger', '/setup', '/keys'),
        )}
      </div>
      {/* ── THE POLICIES, AND WHY HERE ────────────────────────────────────────────────
          Both routes have always resolved, and until B28 nothing inside the app linked to them: they appeared on the
          marketing page, the sign-in card and the consent screen — three surfaces a signed-in person has already passed
          and does not return to. The rail is sticky, so they are reachable from any route without scrolling. Small and
          muted, because they are not destinations you visit in the course of work. */}
      <div className="mt-auto grid justify-items-center gap-1 text-caption font-normal text-ink-3">
        <Link className={inlineLink} to="/privacy">
          Privacy
        </Link>
        <Link className={inlineLink} to="/terms">
          Terms
        </Link>
      </div>
      {!workspace.known ? null : (
        // B68.7 — the account's round picture, at the bottom of the rail; it opens Your accounts (B61.9) over the page.
        <Link
          to={withAccountsOpen(pathname, search)}
          aria-label={`Switch account. ${workspaceLabel}${account.account ? `, ${accountChip(account.account)}` : ''}`}
          title={workspaceLabel}
          className={cn('grid place-items-center rounded-pill p-1', pocketFocusRing)}
          data-testid="sidebar-workspace"
        >
          <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-pill bg-primary font-bold text-on-primary">
            {workspaceLabel.charAt(0).toUpperCase()}
          </span>
          <span className="sr-only" data-testid="sidebar-workspace-name">
            {workspaceLabel}
          </span>
          {account.account ? (
            <span className="sr-only" data-testid="sidebar-account-chip">
              {accountChip(account.account)}
            </span>
          ) : null}
        </Link>
      )}
    </nav>
  )
}

/** B61.151 — the shell's watch on which account the session is in (accountsApi.ts), at every width. */
function CurrentAccountWatch() {
  useCurrentAccountWatch()
  return null
}

/**
 * B68.7 — Pay left the rail: it opens from Money (and from the chat list's Pay), so it carries the way back there.
 */
function BackToMoney() {
  return (
    <Link
      to="/money"
      className={cn('mb-2 inline-flex h-9 items-center gap-1 rounded-pill pr-3 text-body font-semibold pk-on-bg', pocketFocusRing)}
      data-testid="back-to-money"
    >
      <PocketIcon name="back" size={18} />
      Back
    </Link>
  )
}

/**
 * B68.7 — an address the rail of four replaced opens where its page went, keeping what the link asked for. /approvals
 * #approval-<id>, the address B55.2's notifications open, opens that request's sheet over Chats (ApprovalSheet.tsx).
 */
function Moved({ to, filter }: { to: string; filter?: string }) {
  const { search, hash } = useLocation()
  const q = new URLSearchParams(search)
  if (filter) q.set('filter', filter)
  if (hash.startsWith('#approval-') && !q.has('approval')) q.set('approval', decodeURIComponent(hash.slice('#approval-'.length)))
  const asked = q.toString()
  return <Navigate to={{ pathname: to, search: asked ? `?${asked}` : '' }} replace />
}

/** B68.7 — the addresses that only send a person on: never offered by ⌘K, which offers the page they open. */
const MOVED = new Set(['/', '/approvals', '/agents', '/pay'])

/**
 * B28.135 — the pages the command palette opens: the console's routes by their own titles, so a page cannot be added
 * without the palette finding it. Stripe's two return pages are where Stripe sends a person, not somewhere to go, and
 * the operator's are offered only to someone the BFF's operator gate admits, as in the sidebar.
 *
 * B61.142 — and only the pages an address alone opens: one that needs an id (an agent's, a payment's, a request's) or
 * Join's invite is reached from its own link, never from here; and each title once, the first route that has it.
 */
function palettePages(operator: boolean, shows: (path: string) => boolean): PalettePage[] {
  return CONSOLE_ROUTES.filter(
    (r) =>
      r.path !== '/billing/success' &&
      r.path !== '/billing/cancel' &&
      r.path !== '/join' &&
      !MOVED.has(r.path) &&
      !r.path.includes(':') &&
      (operator || !r.path.startsWith('/operator')) &&
      shows(r.path),
  )
    .filter((r, i, all) => all.findIndex((o) => o.title === r.title) === i)
    .map((r) => ({ path: r.path.replace(/\/\*$/, ''), title: r.title, place: PLACE_OF[r.path] }))
}

/** B61.3 — the sidebar row a page that left the sidebar now opens from, which the palette says beside its title. */
const PLACE_OF: Record<string, string> = {
  ...Object.fromEntries(ACTIVITY_TABS.tabs.filter((t) => t.to !== '/activity').map((t) => [t.to, 'Activity'])),
  '/money/invoices': 'Pay',
  // B68.7 — Activity and Pay open from Money.
  '/activity': 'Money',
  '/money/pay': 'Money',
  '/billing': 'Settings',
  '/plans': 'Settings',
  '/setup': 'Settings',
  '/keys': 'Settings',
}

/** B61.3 — what a Personal account is never offered: Members, Pay's Invoices and the Developers pages. */
const BUSINESS_ONLY = new Set(['/members', '/money/invoices', '/setup', '/keys', '/settings/company'])

/**
 * B61.142 — the pages whose screen sends an account it is not for somewhere else, offered only once the account is read
 * and is one they open for, by the same test each screen makes: Bulk payouts, Instant transfer, and the Talyvor Card,
 * which opens Spending until this deployment serves physical cards.
 */
const OFFERED_WHEN: Record<string, (shows: Shows) => boolean> = {
  '/money/pay/bulk-payouts': (s) => !s.bankTransfers || s.payoutBatches,
  '/money/pay/instant-transfer': (s) => s.instantTransfer,
  '/money/card': () => physicalCardSource.served,
}

/** B59.10 — Members is a Business's team; a Personal account is never offered it (B61.3: nor Invoices or Developers). Its own component, told only
 * what the account is, so the account's read re-renders the palette once at most and never the whole shell. */
function Palette({ pages, trigger }: { pages: PalettePage[]; trigger: (open: () => void) => React.ReactNode }) {
  const { account, shows } = useAccount()
  const personal = account?.account_type === 'personal'
  const offered = useMemo(
    () =>
      pages.filter((p) => {
        if (personal && BUSINESS_ONLY.has(p.path)) return false
        const when = OFFERED_WHEN[p.path]
        return when === undefined || (shows !== null && when(shows))
      }),
    [pages, personal, shows],
  )
  return <CommandPalette pages={offered} trigger={trigger} />
}

/**
 * B61.70 — the moving background behind every signed-in page: the account's two colours (Personal tangerine and cobalt,
 * Business cobalt and mint), and on an agent's page and its rules page the agent's own colour. Its own component, so
 * the account's and the book's reads re-render the background alone and never the shell. The book is the agent page's
 * own read (one cache entry), asked for only on an agent's page.
 */
function Background({ pathname, search }: { pathname: string; search: string }) {
  const personal = usePersonal()
  // B68.9 — a chat with an agent (/chats?chat=<id>) takes the agent's colour as its page does, its streams at alpha .22.
  const chat = pathname === '/chats' ? (new URLSearchParams(search).get('chat') ?? undefined) : undefined
  const agentId = matchPath('/agents/:id/*', pathname)?.params.id ?? chat
  const agent = useQuery({
    queryKey: BOOK_KEY,
    queryFn: agentBankApi.book,
    enabled: agentId !== undefined,
    select: (b) => b.agents.find((a) => a.id === agentId),
  }).data
  // B61.129 — the streams stop and turn grey while every agent is paused, or on an agent's page while that agent is.
  // The book is the top bar's own read (EveryAgentSwitch), so this asks for nothing more.
  const still = useQuery({
    queryKey: BOOK_KEY,
    queryFn: agentBankApi.book,
    select: (b) => {
      if (b.all_paused_at) return true
      if (agentId !== undefined) return Boolean(b.agents.find((a) => a.id === agentId)?.paused_at)
      const working = b.agents.filter((a) => !a.archived_at)
      return working.length > 0 && working.every((a) => a.paused_at)
    },
  }).data
  const hues = agentId ? agentHues(agent ?? { id: agentId }) : personal ? personalHues : businessHues
  return <PageBackground hues={hues} still={still === true} reading={chat !== undefined} />
}

/** B57.50 — behind the gate: a new workspace's first page in its own layout, and every other address in the console's shell. */
function AppShell() {
  return useLocation().pathname === WELCOME_PATH ? <Welcome /> : <ConsoleShell />
}

function ConsoleShell() {
  const location = useLocation()
  const { pathname } = location
  // B61.121 — a page open in the right panel, and the page drawn behind it: the shell is that page's (its heading, tab
  // title, background and tabs), so nothing behind the panel moves when it opens or closes.
  const place = usePanelPlace()
  const navigate = useNavigate()
  const closePanel = () => {
    if (place === null) return
    if (place.depth > 0) void navigate(-place.depth)
    else void navigate(place.behind, { replace: true })
  }
  const shown = place?.behind.pathname ?? pathname
  const me = useAuthMeReader().data
  const operator = me?.operator === true
  // B59.2 — and no page of an area this workspace does not have.
  const areas = useWorkspaceAreas()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `areas.key` changes exactly when `areas.shows` answers differently
  const pages = useMemo(() => palettePages(operator, areas.shows), [operator, areas.key])
  // ONE expression, two consumers: the page's heading paints it and the browser tab is told it. They
  // cannot drift into naming different pages because there is nothing to drift between —
  // documentTitle.test.tsx asserts the tab's page half IS the heading's string, at every address.
  // B61.121 — but while a page is open in the right panel, the heading is the page behind it and the tab names the panel's
  // page, the address it is at.
  const page = titleFor(shown)
  useDocumentTitle(titleFor(pathname))
  // B47.2 — Chat has the whole page: the suite's sidebar waits off to the left until Menu asks for it.
  const chat = pathname === '/chat' || pathname.startsWith('/chat/')
  return (
    <>
    {/* B57.50 — an unnamed workspace's first page in a tab is /welcome. */}
    <WelcomeRedirect firstSignIn={me?.needs_pooling_choice === true} />
    {/* B57.8 — Pocket's shell: the sidebar, the top bar, the kill banner and the page's heading. B57.9 drew the ⌘K bar;
        Taly and the theme switch are still today's design until B57.159 and B57.42 draw them, and carry their own marker. */}
    <div className="contents" data-design="pocket">
    <PocketShell
      drawer={chat}
      rail
      page={shown}
      background={<Background pathname={shown} search={place?.behind.search ?? location.search} />}
      sidebar={<Sidebar />}
      bar={
        <>
          <Palette
            pages={pages}
            trigger={(open) => (
              // pocket.css .top .search: the search that opens ⌘K (B57.9).
              // Below 840 it is the pill and its icon alone, so the bar fits 320; its words stay its name.
              <button
                type="button"
                onClick={open}
                aria-label="Search agents, payees, bills… or type a command"
                aria-keyshortcuts={ariaKeys('palette')}
                className={cn(
                  'flex h-10 min-w-0 flex-1 items-center gap-2 rounded-pill bg-cloud px-3.5 text-left text-body text-ink-3 wide:max-w-md',
                  'transition-press active:scale-97',
                  pocketFocusRing,
                )}
              >
                <PocketIcon name="search" size={16} />
                <span className="hidden min-w-0 flex-1 truncate wide:block">Search agents, payees, bills… or type a command</span>
                <kbd className="hidden rounded-tile bg-page px-1.5 py-1 font-figure text-caption text-ink-3 shadow-edge wide:inline">
                  {shortcutText('palette').replace('Cmd+', '⌘')}
                </kbd>
              </button>
            )}
          />
          <span className="flex-1" />
          <TeamOnly />
          {/* B57.118 — the label, top right on every screen, before Pause every agent (the launch pack's W2 to W5). */}
          <WorkspaceStatus />
          <EveryAgentSwitch />
        </>
      }
    >
      {/* B57.8 — while every agent is paused, on every page, with its own Start every agent again. */}
      <KillBanner />
      {/* B30.150 — while Lens holds the account for review, on every page: the one sentence, and money actions greyed out. */}
      <AccountHeldBanner />
      {/* ABOVE THE CONTENT, ON EVERY ROUTE. When the workspace credential dies, every panel
          below is empty for one reason; this says it once. Renders nothing when nothing is
          refused, so it costs an unbroken app a null. */}
      <SessionExpiredBar />
      {/* B55.54 — a recovery waiting, on every page for everyone in the workspace, and a recovery code Lens answered,
          shown once wherever the key was made. */}
      <KeyRecoveryNotice />
      <RecoveryCodeSheet />
      {/* THE ONE HEADING ON A GATED SCREEN. It is the same computed `page` the tab title takes, so
          the browser tab and the heading are one answer rather than two that agree today.
          ConsoleHeading.test.tsx pins the name at every address. B57.8 — Pocket sets it at the top of
          the content as the page's heading; Chat keeps the whole page, so there it is for a screen
          reader only. */}
      {under(shown, '/money/pay', '/money/invoices') ? <BackToMoney /> : null}
      {/* B68.8 — Chats draws its own "Chats" over its list, beside New, so here it is for a screen reader only. */}
      <PageHeading className={pathname === '/chat' || pathname === '/chats' ? 'sr-only' : 'mb-4.5'}>{page}</PageHeading>
      {/* B61.3 — Activity's tabs, and Pay's on a Business: the pages that left the sidebar, under the section they belong to. */}
      <PlaceTabs pathname={shown} />
      {/* B27.12 — a screen that throws while drawing shows "couldn't be read" here, with the shell
          still standing. Try again drops the failed screen's cached reads and asks for them anew. */}
      <ScreenBoundary address={shown} onRetry={() => void queryClient.resetQueries({ type: 'inactive' })}>
        <div className="contents" data-design={designOf(shown, ROUTE_PATHS)}>
        {/* Always given its location, the page behind or this one: Routes wraps a location it is given, and a tree that
            changed shape as the panel opened would draw the page behind anew, at the top. */}
        <Routes location={place?.behind ?? location}>
          {/* EVERY ROUTE COMES FROM CONSOLE_ROUTES, which is also what titles the page. A page
              declared here and nowhere else would be a page the heading cannot name — that was
              the state this table replaced. */}
          {CONSOLE_ROUTES.map((r) => (
            <Route key={r.path} path={r.path} element={<AreaRoute path={r.path}>{r.element}</AreaRoute>} />
          ))}
          {/* B28.10 — a retired address that still has somewhere to go. Not in CONSOLE_ROUTES for
              the catch-all's reason: a redirect is not a page, so it has no title of its own. */}
          <Route path="/earnings" element={<EarningsMoved />} />
          {/* A catch-all, added when /admin was removed. Before it, an unmatched in-app path
              rendered the shell with an EMPTY content area and no explanation — so an
              operator's /admin bookmark would have shown a blank page. A silent blank is the
              same failure class as an invented number: the page says nothing true about what
              happened. This covers every mistyped or retired path, not just that one.
              ⚠ It is NOT in CONSOLE_ROUTES: it is the absence of a page, and putting it there
              would make "no page" a page with a name, which is the lie this replaced. */}
          <Route
            path="*"
            element={
              // B57.5 — drawn in Pocket: its empty state, and the one way on.
              <div data-design="pocket" className="mx-auto max-w-3xl px-gutter py-4">
                <EmptyState
                  icon={
                    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current" strokeWidth={1.9} strokeLinecap="round">
                      <circle cx="11" cy="11" r="6" />
                      <path d="m20 20-4.5-4.5" />
                    </svg>
                  }
                  title="Nothing at this address"
                  line="There is no page here: pick a section from the sidebar."
                  action={
                    <PocketButton asChild size="sm" variant="secondary">
                      <Link to="/chats">Go to Chats</Link>
                    </PocketButton>
                  }
                />
              </div>
            }
          />
        </Routes>
        </div>
      </ScreenBoundary>
      {place ? <PagePanel place={place} onClose={closePanel} /> : null}
      {/* B59.28 — Help and complaints, Close this account and Your data at the foot of every page; Chat has the whole page. */}
      {chat ? null : <SignedInFooter />}
      {/* B45.6 — Taly, on every signed-in page, told which page it is on. Today's design until B57.159. */}
      {/* B59.2 — Taly goes with Chat. */}
      <IfArea area="chat">
        <div className="contents" data-design="today">
          <TalyButton page={page} path={pathname} />
        </div>
      </IfArea>
      {/* B57.5 — the confirmation after an action, shown once on the next view, and the short messages. */}
      <SnackHost view={pathname} />
      {/* B57.15 — the approval sheet, over whichever page ?approval=<id> (or /approvals#approval-<id>) is on. */}
      <ApprovalSheetHost />
      {/* B61.38 — the Help panel, over whichever page ?help=open is on. */}
      <HelpChatHost pageName={helpPageName} />
      {/* B61.9 — Your accounts, over whichever page ?accounts=open is on. */}
      <YourAccountsHost />
      {/* B61.151 — every read asked again once the session is in another account than the one they were read for. */}
      <CurrentAccountWatch />
    </PocketShell>
    </div>
    </>
  )
}

/**
 * B57.3 — the public pages' paths, exactly as the `<Route path>`s in App() below declare them
 * (pocketPending.test.tsx reads that block and fails if the two differ).
 */
const PUBLIC_PATHS = [
  '/marketing/*', '/pricing', '/your-money', DOCUMENTATION_PATH, CLAUDE_CONNECTOR_PATH, '/privacy', '/terms', '/signup', '/signup/key', '/signup/confirm', '/accounts/new', '/accounts/new/confirm', '/signin',
  '/board/:token', '/share/:token', '/pay/:token', '/request/:id', '/docs/s/:token', '/plan/:token', '/sign-in-with-talyvor',
]

/** Every path the app routes, public and console, and the retired /earnings address. */
export const ROUTE_PATHS: readonly string[] = [...PUBLIC_PATHS, ...CONSOLE_ROUTES.map((r) => r.path), '/earnings']

/**
 * B57.3 — every page says which design it is held to, `data-design="pocket"` or "today", from
 * pocketPending.ts. The audits read it. `display: contents`, so it draws nothing.
 */
function DesignScope({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  return (
    <div className="contents" data-design={designOf(pathname, ROUTE_PATHS)}>
      {children}
    </div>
  )
}

/**
 * ⚠ THE ONE THING A REAL NAVIGATION DID FOR FREE, AND CLIENT-SIDE ROUTING DOES NOT.
 *
 * A browser puts a newly loaded document at the top. Replacing page loads with in-app
 * navigation replaced that too, with nothing: the scroll offset of the page you left was
 * carried into the page you asked for. MEASURED IN CHROME ON THE BUILT ARTIFACT, the same
 * pair of pages from the same offset, differing only in how the navigation was made:
 *
 *     /terms at y=900  --full page load-->    /privacy   y = 0
 *     /terms at y=900  --click the link-->    /privacy   y = 900   (its maximum is 1881, so
 *                                                                   900 was carried, not clamped)
 *
 * and from the tallest gated address, /setup at its bottom, both /settings and /privacy opened
 * at their LAST line. See scrollReset.test.tsx for the full rows.
 *
 * ⚠ ON PUSH AND REPLACE ONLY — POP IS THE BROWSER'S AND IT ALREADY DOES IT RIGHT.
 * `history.scrollRestoration` is `auto` and, measured in the same session, back and forward
 * restore the offsets of these client-side entries exactly (900 and 300). A scroll-to-top on
 * every location change would break the half that works: the back button would drop a reader
 * at the top of a page they had read most of. A first mount is a POP too, so a deep link and a
 * reload are left alone as well.
 *
 * Layout effect, not effect: the reset happens before paint, so there is no frame in which the
 * new page is shown scrolled. `theme.css` never sets `scroll-behavior: smooth`, so this is an
 * instant jump rather than an animation the reader watches.
 */
function ScrollToTopOnPush() {
  const location = useLocation()
  const { pathname } = location
  const navigationType = useNavigationType()
  const was = useRef(location)
  useLayoutEffect(() => {
    const from = was.current
    was.current = location
    if (navigationType === 'POP') return
    // B61.121 — a page opening in the right panel, or closing back to the page behind it, leaves that page where it was.
    if (panelRouteOf(pathname) !== null || behindAt(from) === pathname) return
    window.scrollTo(0, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `location` is read for the entry it is; the move is the address
  }, [pathname, navigationType])
  return null
}

/** B61.158 — <html data-calm> while Settings' Calm is on or the computer asks for reduced motion, on every page. */
function CalmMark() {
  useCalmMark()
  return null
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppMoney>
      <BrowserRouter>
        {/* ABOVE `<Routes>`, NOT INSIDE THE CONSOLE'S SHELL. The legal pages, the two front
            doors and the marketing landing are siblings of the gate, not children of it — a
            reset mounted in `AppShell` would be correct on all twelve gated addresses and
            absent from every page a stranger sees. */}
        <ScrollToTopOnPush />
        <CalmMark />
        {/* B44.2 — the cookie banner and Meta pixel; it renders nothing off the public pages. */}
        <MetaPixel />
        <DesignScope>
          <Routes>
            {/* Public marketing landing — OUTSIDE the AuthGate by design. */}
            <Route path="/marketing/*" element={<Landing />} />
            {/* B5.2 — the price list, public for the same reason: a buyer reads it before signing up. */}
            <Route path="/pricing" element={<Pricing />} />
            {/* B57.62 — how your money is held, public for the same reason: a buyer reads it before signing up. */}
            <Route path="/your-money" element={<YourMoney />} />
            {/* B27.31 — what the product does, each claim linked to its screen. Public for the same
                reason as the price list. Not /docs: that is the Docs product, behind the gate. */}
            <Route path={DOCUMENTATION_PATH} element={<Documentation />} />
            {/* B40.20 — the Claude connector's page, which Claude's directory links to. Public for the same reason. */}
            <Route path={CLAUDE_CONNECTOR_PATH} element={<ClaudeConnector />} />
            {/* Legal pages are public for the same reason: someone deciding whether to sign up must
                be able to read what the service does with their data BEFORE creating an account.
                Putting these behind the gate would mean you had to agree in order to read. */}
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            {/* The two front doors, also OUTSIDE the gate — a signup page you must already be
                signed in to read is not a signup page. The same door (the phone number), different
                words: see areas/auth/Entry.tsx. */}
            <Route path="/signup" element={<SignUp />} />
            {/* B59.8 — sign-up's step 3, where the identity provider sends a new workspace: a passkey or the phone. */}
            <Route path="/signup/key" element={<SignUpKey />} />
            {/* B61.20 — step 4: the identity check, then Home. */}
            <Route path="/signup/confirm" element={<SignUpConfirm />} />
            {/* B61.9 — Open another account: sign-up's steps for someone signed in, then the new account's identity
                check. Outside the gate for the reason step 3 is: a new account's Home asks its sharing choice. */}
            <Route path="/accounts/new" element={<OpenAnotherAccount />} />
            <Route path="/accounts/new/confirm" element={<OpenAnotherConfirm />} />
            <Route path="/signin" element={<SignIn />} />
            {/* B27.30 — a Track board its workspace published as a link, read by anyone holding it.
                Outside the gate: the reader has no account. Read-only — see areas/board/PublicBoard.tsx. */}
            <Route path="/board/:token" element={<PublicBoard />} />
            {/* B28.127 — a chat its person shared as a link, read by anyone holding it until it is turned off.
                Outside the gate for the same reason. Read-only — see areas/share/SharedChat.tsx. */}
            <Route path="/share/:token" element={<SharedChat />} />
            {/* B30.97 — an invoice's pay page, opened by whoever holds its link. Outside the gate: the payer has no
                account here. See areas/pay/PayInvoice.tsx. */}
            <Route path="/pay/:token" element={<PayInvoicePage />} />
            {/* B48.26 — a request to be paid into an agent's wallet, opened by whoever holds its link. Outside the gate:
                the payer may have no account here. See areas/pay/CryptoRequestPage.tsx. */}
            <Route path="/request/:id" element={<CryptoRequestPage />} />
            {/* B28.447 — a Docs page its admin shared as a link, read by anyone holding it. Outside the gate for the same
                reason. Read-only — see areas/share/SharedDocsPage.tsx. */}
            <Route path="/docs/s/:token" element={<SharedDocsPage />} />
            {/* B69.29 — a plan its owner shared as a link, opened by anyone holding it until it is switched off. Outside
                the gate: the reader has no account. Read-only — see areas/share/SharedPlan.tsx. */}
            <Route path="/plan/:token" element={<SharedPlan />} />
            {/* B68.89 — the page a site sends the browser to for Sign in with Talyvor: the code the phone scans, and the
                wait. Outside the gate: the person may have no session in this browser. See areas/auth/SignInWithTalyvor.tsx. */}
            <Route path="/sign-in-with-talyvor" element={<SignInWithTalyvor />} />
            <Route
              path="/*"
              element={
                <AuthGate>
                  <AppShell />
                </AuthGate>
              }
            />
          </Routes>
        </DesignScope>
      </BrowserRouter>
      </AppMoney>
    </QueryClientProvider>
  )
}
