// B48.26 — the request to be paid in the app (talyvor-suite B48.26, on Lens B48.10), once a run, on a workspace of its own and
// a second user's.
//
// On Lens's API the owner registers a passkey and makes a crypto agent whose smart account that passkey owns; another user does
// the same. On the agent's page in the app the owner opens Its wallet, presses Request, asks for 3 USDC on the wallet's own
// network and presses Make the link: the link and the QR code of Lens's EIP-681 URI are shown, and Lens holds that one request,
// open, paid to the agent's address. A stranger (a signed-out browser) opens the link's page: it asks for the 3 USDC left, to
// that address, with the QR code. Then the other user's agent asks the owner's agent, by its address, for 2 USDC: on the owner's
// Approvals the row says "<agent> asks to be paid 2 USDC on <network>", in USDC, with the trust label Lens gave the approval.
// Nothing moves in any of it, so there is no ledger to hold it to: paying a request is agentCryptoWallet's (B48.21).
//
// While Lens has agents' smart accounts or the chain indexer switched off (503), it is a SKIP, never a pass. The nightly never
// reaches a real network: Lens's sandbox networks only.

import { randomBytes } from 'node:crypto'
import { ACTION_TIMEOUT_MS, fail } from './bank.ts'
import type { Answered, SyntheticUser } from './lens.ts'
import { RUN_SALT } from './oracles.ts'
import { softPasskey } from './payees.ts'
import { said } from './routes.ts'
import { CannotTest, type Scenario, type ScenarioCtx } from './scenarios.ts'
import { NETWORK, type CryptoRequest } from './agentCryptoWallet.ts'

/** USDC has 6 decimals: 1 USDC is 1,000,000 micro-USDC. */
const USDC = 1_000_000
/** What the owner asks for in the app, and what the other user's agent asks the owner's agent for. */
const OWN_ASK = 3 * USDC
const ASKED = 2 * USDC

interface Approval { id: string; agent_id: string; status: string; reason?: string; payment_request_id?: string; amount_minor?: number; currency?: string; trust?: string }

export function cryptoRequestPage(): Scenario {
  return {
    id: 'crypto-request-page',
    owner: 'talyvor-suite',
    own: true,
    agents: 1,
    feature: 'Agent Wallets',
    items: ['B48.26'],
    title: "a request to be paid made on the agent's wallet in the app shows its link and QR code, a stranger's page asks for what is " +
      "left to its address with the code, and another Talyvor agent's request is on Approvals in USDC with its trust label",
    run: async (ctx) => run(ctx),
  }
}

async function run(ctx: ScenarioCtx) {
  const { lens } = ctx.env
  const owner = ctx.app.user
  const call = async <T>(user: SyntheticUser, method: string, path: string, body: object | undefined, note: string, headers: Record<string, string> = {}): Promise<Answered<T>> => {
    const got = await lens.act<T>(user, method, path, body, headers)
    ctx.evidence.push({ note, answer: said(got) })
    if (got.status === 503) throw new CannotTest(`${note}: Lens answered 503 (${got.ok ? '' : got.error.slice(0, 200)}): agents' crypto wallets or the chain indexer are not switched on in this Lens`)
    return got
  }
  const text = async (where: { textContent: () => Promise<string | null> }) => ((await where.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim().slice(0, 400)

  // A user's passkey, a crypto agent and its smart account owned by that passkey.
  const wallet = async (user: SyntheticUser, name: string) => {
    const reg = await call<{ challenge: string; rp_id: string }>(user, 'POST', '/v1/workspaces/{ws}/agents/passkeys/challenge', {}, `${name}'s owner asks to register a passkey`)
    if (!reg.ok) return `the passkey registration challenge was refused: ${said(reg)}`
    const passkey = softPasskey(reg.value.rp_id)
    const registered = await call(user, 'POST', '/v1/workspaces/{ws}/agents/passkeys', passkey.register(reg.value.challenge, 'Nightly software passkey'), `${name}'s owner registers a passkey`)
    if (registered.status !== 201) return `registering a passkey must answer 201; Lens answered ${said(registered)}`
    const made = await call<{ id: string }>(user, 'POST', '/v1/workspaces/{ws}/agents', { name: `${name} ${RUN_SALT}`, wallet_kind: 'crypto' }, `the owner makes the crypto agent ${name}`)
    if (made.status !== 201 || !made.ok) return `making a crypto agent must answer 201; Lens answered ${said(made)}`
    const base = `/v1/workspaces/{ws}/agents/${made.value.id}`
    const ach = await call<{ challenge: string }>(user, 'POST', `${base}/smart-account/challenge`, { credential_id: passkey.credentialID }, `${name}'s smart account's challenge`)
    if (!ach.ok) return `the smart account's challenge must answer 200; Lens answered ${said(ach)}`
    const account = await call<{ address: string }>(user, 'POST', `${base}/smart-account`, { credential_id: passkey.credentialID, assertion: passkey.assert(ach.value.challenge) },
      `the owner makes ${name}'s smart account with the passkey`)
    if (!account.ok || !/^0x[0-9a-fA-F]{40}$/.test(account.value.address)) return `the agent's smart account must answer 200 with its address; Lens answered ${said(account)}`
    return { user, name: `${name} ${RUN_SALT}`, id: made.value.id, base, address: account.value.address }
  }

  // 1. The owner's crypto agent, and another user's.
  const own = await wallet(owner, 'Request maker')
  if (typeof own === 'string') return fail(own)
  const [other] = await lens.createUsers(1)
  const asker = await wallet(other, 'Request asker')
  if (typeof asker === 'string') return fail(asker)

  // 2. On the agent's page: Its wallet, Request, 3 USDC, Make the link — the link and its QR code.
  const page = await ctx.app.tab(`/agents/${encodeURIComponent(own.id)}`)
  const origin = new URL(page.url()).origin
  let link = ''
  try {
    await page.getByTestId('agent-page-money').getByRole('button', { name: 'Its wallet', exact: true }).click({ timeout: ACTION_TIMEOUT_MS })
    const card = page.getByTestId('agent-money-wallet')
    await card.getByRole('button', { name: 'Request', exact: true }).click({ timeout: ACTION_TIMEOUT_MS })
    const form = card.getByTestId('wallet-request')
    await form.getByRole('textbox', { name: 'Amount in USDC' }).fill(String(OWN_ASK / USDC))
    await form.getByRole('textbox', { name: 'What it is for' }).fill(`Nightly request ${RUN_SALT}`)
    const network = await form.getByRole('combobox', { name: 'Network' }).inputValue()
    ctx.evidence.push({ note: 'the network the request form offers first (the wallet’s own)', answer: network })
    await form.getByRole('button', { name: 'Make the link' }).click()
    const made = form.getByTestId('wallet-request-link')
    if (!(await made.waitFor({ timeout: ACTION_TIMEOUT_MS }).then(() => true, () => false))) {
      const said503 = /not switched on/i.test(await text(form))
      if (said503) throw new CannotTest(`the request form says ${await text(form)}: the chain indexer is not switched on in this Lens`)
      return fail(`Make the link must show the link and its QR code; the form reads ${await text(form)}`)
    }
    if ((await made.getByRole('img', { name: /^QR code to pay / }).count()) !== 1) return fail(`the new request must show one QR code; it reads ${await text(made)}`)
    link = (await made.getByRole('link').first().getAttribute('href')) ?? ''
    ctx.evidence.push({ note: 'the link the app shows', answer: link })
  } finally {
    await page.close()
  }
  const id = /\/request\/(cpr_[0-9a-f-]+)$/.exec(link)?.[1]
  if (id === undefined) return fail(`the link must be the app's /request/<id> page; it is ${link || 'missing'}`)
  const kept = await call<CryptoRequest>(owner, 'GET', `${own.base}/crypto-requests/${id}`, undefined, 'Lens reads the request the app made')
  if (!kept.ok || kept.value.status !== 'open' || kept.value.amount_minor !== OWN_ASK || kept.value.pay_to.toLowerCase() !== own.address.toLowerCase()) {
    return fail(`Lens must hold the app's request open for ${OWN_ASK}, paid to ${own.address}; it answered ${said(kept)}`)
  }
  const listed = await call<{ requests: CryptoRequest[] | null }>(owner, 'GET', `${own.base}/crypto-requests`, undefined, "the agent's requests")
  if (!listed.ok || (listed.value.requests ?? []).length !== 1) return fail(`pressing Make the link once must make one request; Lens lists ${listed.ok ? (listed.value.requests ?? []).length : said(listed)}`)

  // 3. A stranger opens the link: what is left, where, and the QR code.
  const browser = ctx.app.context.browser()
  if (browser === null) throw new CannotTest('no browser to open a signed-out context in')
  const stranger = await browser.newContext()
  try {
    const pub = await stranger.newPage()
    await pub.goto(`${origin}/request/${id}`)
    const card = pub.getByTestId('request-page')
    if (!(await card.waitFor({ timeout: ACTION_TIMEOUT_MS }).then(() => true, () => false))) return fail(`a stranger's /request/${id} must show the request; it reads ${await text(pub.locator('main'))}`)
    const headline = await text(pub.getByTestId('request-headline'))
    const payTo = await text(card.getByTestId('request-pay-to'))
    const qr = await card.getByRole('img', { name: /^QR code to pay / }).count()
    ctx.evidence.push({ note: "the stranger's page", answer: `${headline} | ${await text(card)}` })
    if (!/^Pay 3\.00/.test(headline) || payTo.toLowerCase() !== own.address.toLowerCase() || qr !== 1) {
      return fail(`the stranger's page must ask "Pay 3.00 USDC" to ${own.address} with one QR code; it reads "${headline}", pays to "${payTo}" with ${qr} QR codes`)
    }
  } finally {
    await stranger.close()
  }

  // 4. The other user's agent asks the owner's agent, by its address, for 2 USDC: on Approvals, in USDC, with its trust label.
  const asked = await call<CryptoRequest>(other, 'POST', `${asker.base}/crypto-requests`, { token: 'USDC', network: NETWORK, amount_minor: ASKED, memo: `Owed ${RUN_SALT}`,
    expires_at: new Date(Date.now() + 3600_000).toISOString(), payer_address: own.address }, "the other user's agent asks the owner's agent for 2 USDC",
  { 'Idempotency-Key': `e2e-crp-${randomBytes(6).toString('hex')}` })
  if (asked.status !== 201 || !asked.ok) return fail(`a request naming the owner's agent must answer 201; Lens answered ${said(asked)}`)
  const approvals = await call<{ approvals: Approval[] | null }>(owner, 'GET', '/v1/workspaces/{ws}/agents/approvals', undefined, "the owner's approvals")
  const approval = (approvals.ok ? approvals.value.approvals ?? [] : []).find((a) => a.payment_request_id === asked.value.id)
  if (approval === undefined || approval.status !== 'pending' || !approval.trust) return fail(`the request must wait in the owner's approvals with a trust label; Lens answered ${said(approvals)}`)
  const inbox = await ctx.app.tab('/approvals')
  try {
    const row = inbox.locator(`[data-approval="${approval.id}"]`)
    if (!(await row.waitFor({ timeout: ACTION_TIMEOUT_MS }).then(() => true, () => false))) return fail(`Approvals must list the request to be paid; it reads ${await text(inbox.locator('main'))}`)
    const says = await text(row.getByTestId('approval-payment-request'))
    const trust = await text(row.getByTestId('approval-trust'))
    const all = await text(row)
    ctx.evidence.push({ note: 'the approval row', answer: all })
    if (!says.startsWith(`${asker.name} asks to be paid 2 USDC on ${NETWORK}`) || trust !== approval.trust || !/2\.00/.test(all) || /LXC/.test(all)) {
      return fail(`the row must say "${asker.name} asks to be paid 2 USDC on ${NETWORK}" with the trust label "${approval.trust}" and 2.00 USDC; it reads "${all}"`)
    }
  } finally {
    await inbox.close()
  }
  return { pass: true, detail: `the app's request ${id} showed its link and QR code; a stranger's page asked for 3.00 USDC to ${own.address} with the code; ` +
    `the other agent's request was on Approvals in USDC with "${approval.trust}"` }
}
