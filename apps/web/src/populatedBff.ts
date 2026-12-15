/**
 * populatedBff — ONE shared fixture that answers every request a console screen makes on mount
 * with a plausible, POPULATED body, so a per-address sweep measures the screen instead of its
 * empty state. W1.1.17b.
 *
 * ── WHY THIS EXISTS ──────────────────────────────────────────────────────────────────────────
 *
 * Every per-address sweep in this repo used a local `mockBff` that answers 404 to everything, and
 * a census taken under that fixture is **a census of twelve failure screens**. It is not a
 * hypothetical: `CardHeaderHeading.test.tsx`'s `CARD_HEADER_CENSUS` row for `/docs` reads 0, and
 * the note merged with it (`6d97481`) records why — AskAI and SearchDocs are gated on the spaces
 * read SUCCEEDING, so that row has ALWAYS measured the OFF state of the address and structurally
 * cannot see two of its three cards. A floor was being read as a count.
 *
 * ── WHY A PER-SCREEN OBJECT AND NOT A DEFAULT ────────────────────────────────────────────────
 *
 * W1.1.17b measured the obvious fix and it does not work: answering 200 with a generic `{}` body
 * crashes the first screen it reaches — `areas/lens/Overview.tsx#SpendCard` throws
 * `TypeError: rows.filter is not a function`, because `{}` is not the array it expects. A useful
 * populated fixture is a map from URL to a body of the RIGHT SHAPE, one entry per endpoint.
 *
 * ── THE POPULATION IS DERIVED, NOT REMEMBERED ────────────────────────────────────────────────
 *
 * The URL list below was taken by RECORDING every request the real `<App/>` makes at each of
 * `CONSOLE_ROUTES`'s addresses, not by reading the source and listing what seemed likely.
 * `populatedBffCoverage.test.tsx` re-derives it on every run and fails when a screen asks for
 * something this file does not answer — which is what stops it going stale one screen at a time,
 * the exact failure mode W1.1.17b warns about.
 *
 * ⚠ UNANSWERED URLS FALL THROUGH TO 404 ON PURPOSE. Silently inventing a body for an endpoint
 * nobody declared would hide the very drift the coverage test exists to report.
 */

/** B48.26 — what Lens's public route answers for a request to be paid: no agent, no workspace, no payer. */
const CRYPTO_REQUEST = {
  id: 'cpr_sample', token: 'USDC', network: 'base', chain_id: 8453, asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  pay_to: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', amount_minor: 40_000_000, memo: 'October research report', expires_at: '2026-11-17T09:00:00Z',
  status: 'partial', received_minor: 15_000_000, remaining_minor: 25_000_000, overpaid_minor: 0, late_minor: 0, created_at: '2026-10-10T09:00:00Z',
  link: 'https://app.talyvor.com/request/cpr_sample',
  uri: 'ethereum:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913@8453/transfer?address=0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed&uint256=25000000',
}

/** A body per endpoint. Keys are matched by exact URL first, then by pathname. */
const BODIES: Record<string, unknown> = {
  // B27.30 — a published board, at the address the public-route sweeps visit (`/board/:token`).
  // B30.97 — an invoice's pay page, at the address the public-route sweeps visit (`/pay/:token`).
  '/api/public/pay/%3Atoken': {
    card: true,
    invoice: {
      id: 'inv_1', issuer: 'Fixture Ltd', number: 'INV-000001', reference: 'a1b2c3d4e5f6', currency: 'GBP', customer_name: 'Acme Hosting',
      lines: [{ description: 'Research, October', quantity: 2, unit_amount_minor: 5000, vat_rate_bps: 2000, net_minor: 10000, vat_minor: 2000 }],
      subtotal_minor: 10000, vat_minor: 2000, total_minor: 12000, paid_minor: 0, due_minor: 12000, due_date: '2026-11-10', remind_days_before: 3,
      status: 'sent', sent_at: '2026-10-10T09:00:00Z', created_at: '2026-10-10T09:00:00Z',
    },
  },
  // B48.26 — a request to be paid, part paid, at the address the public-route sweeps visit (`/request/:id`) and the shots'.
  '/api/public/crypto-requests/%3Aid': CRYPTO_REQUEST,
  '/api/public/crypto-requests/cpr_sample': CRYPTO_REQUEST,
  // B30.97 — the Invoices screen: the workspace's currency accounts and the invoices its agents issued.
  '/api/money/accounts': {
    accounts: [
      { id: 'macc_co', agent_id: '', currency: 'GBP', purpose: 'company', status: 'open', name: 'GBP account', balance_minor: 50000, test_minor: 50000, live_minor: 0 },
      { id: 'macc_agt', agent_id: 'agt_research', currency: 'GBP', purpose: 'agent', status: 'open', name: 'GBP account', balance_minor: 12000, test_minor: 12000, live_minor: 0 },
    ],
  },
  // B61.2 — each account's statement, as Activity lists every payment in and out: a payment out, a card payment and an
  // Instant transfer from the agent's account, and a payment into the company's.
  '/api/money/accounts/macc_co/statement': {
    account_id: 'macc_co', currency: 'GBP', opening_minor: 0, in_minor: 50000, out_minor: 0, closing_minor: 50000,
    lines: [{ entry_id: 'ment_in', line: 1, at: '2026-10-09T09:00:00Z', kind: 'payment_in', amount_minor: 50000, funding: 'test', counterparty: 'Fennel Labs', memo: 'INV-000001', balance_after_minor: 50000 }],
  },
  '/api/money/accounts/macc_agt/statement': {
    account_id: 'macc_agt', agent_id: 'agt_research', currency: 'GBP', opening_minor: 64250, in_minor: 0, out_minor: 52250, closing_minor: 12000,
    lines: [
      { entry_id: 'ment_out', line: 1, at: '2026-10-10T10:00:00Z', kind: 'payment_out', amount_minor: -2000, funding: 'test', counterparty: 'Acme Hosting Ltd', memo: 'October hosting', balance_after_minor: 62250 },
      { entry_id: 'ment_card', line: 1, at: '2026-10-21T15:00:00Z', kind: 'card_charge', amount_minor: -250, funding: 'test', counterparty: 'Hetzner', partner_ref: 'cpay_1', balance_after_minor: 62000 },
      { entry_id: 'ment_itr', line: 1, at: '2026-10-23T09:00:00Z', kind: 'instant_transfer_convert', amount_minor: -50000, funding: 'test', counterparty: 'sandbox', memo: 'Instant transfer itr_sample to Acme Hosting Ltd: £500.00 sent', balance_after_minor: 12000 },
    ],
  },
  // B62.3 — the payment out's proof (Lens B62.1): approved by the owner's phone key, and sent as approved.
  '/api/payment-proofs/ment_out': {
    id: 'pp_out', rule: 'approval_above', rules_version: 3, approval_id: 'apr_out', key_kind: 'device', key_id: 'dk_1', signed_at: '2026-10-10T09:58:00Z',
    shown: { agent_id: 'agt_research', agent_name: 'Researcher', payee: { kind: 'outside', id: 'payee_1', name: 'Acme Hosting Ltd' }, amount_minor: 2000, currency: 'GBP' },
    sent: { agent_id: 'agt_research', payee: { kind: 'outside', id: 'payee_1', name: 'Acme Hosting Ltd' }, amount_minor: 2000, currency: 'GBP', rail: 'account', reference: 'ment_out', task: 'Pay October’s hosting' },
    created_at: '2026-10-10T10:00:00Z', verified: true,
  },
  '/api/payment-proofs/%3Aentry': null, // the route-template sweep's payment, which the rules never judged
  '/api/money/accounts/%3Aaccount/statement': { account_id: ':account', currency: 'GBP', opening_minor: 0, in_minor: 0, out_minor: 0, closing_minor: 0, lines: [] },
  '/api/money/instant-transfers/itr_sample': {
    id: 'itr_sample', agent_id: 'agt_research', from_account_id: 'macc_agt', to_payee_id: 'payee_1', beneficiary_name: 'Acme Hosting Ltd',
    send_minor: 50000, send_currency: 'GBP', fee_minor: 125, receive_minor: 49875, receive_currency: 'GBP', rate: '0.99750000', arrives_in_seconds: true, status: 'received',
    legs: [], reversal_entry_ids: [], created_at: '2026-10-23T09:00:00Z', updated_at: '2026-10-23T09:00:12Z',
  },
  // B30.96 — the Pay screen: saved payees, payments out, mandates and payout batches.
  '/api/money/payees': {
    payees: [
      { id: 'payee_1', name: 'Acme Hosting Ltd', country: 'GB', sort_code: '04-00-04', account_number: '12345678', check: 'exact_match', checked_by: 'test', checked_at: '2026-10-10T09:00:00Z', needs_confirmation: false, created_at: '2026-10-10T09:00:00Z' },
      { id: 'payee_2', name: 'Nord Research GmbH', country: 'DE', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', check: 'close_match', suggested_name: 'Nord Research', checked_by: 'test', checked_at: '2026-10-10T09:00:00Z', needs_confirmation: true, created_at: '2026-10-10T09:00:00Z' },
    ],
  },
  '/api/money/payments': {
    payments: [
      { id: 'mpay_1', account_id: 'macc_agt', agent_id: 'agt_research', payee_id: 'payee_1', payee_name: 'Acme Hosting Ltd', amount_minor: 2000, currency: 'GBP', funding: 'test', reference: 'October hosting', idempotency_key: 'k1', status: 'completed', created_at: '2026-10-10T10:00:00Z', updated_at: '2026-10-10T10:00:05Z' },
    ],
  },
  // B40.9 — a prepared request at the address the console sweep visits (/approve/:id): two to approve, one blocked.
  // B55.10 — the prepared requests still waiting, as Approvals, Home and the sidebar's badge read them.
  '/api/money/payment-requests?status=pending_approval': {
    requests: [
      {
        id: 'preq_1', status: 'pending_approval', summary: '1 payment for Researcher', client: 'mcp:tlv_oc_claude', agent_id: 'agt_research', totals: { GBP: 12000 }, created_at: '2026-10-23T09:00:00Z',
        items: [{ position: 1, payee_id: 'payee_1', payee_name: 'Acme Hosting Ltd', currency: 'GBP', amount_minor: 12000, reference: 'November hosting', decision: 'needs_approval', reason: 'above the £100.00 the mandate pays without asking', rule: 'requires_approval_above' }],
      },
    ],
  },
  // B57.162 — a prepared payment approved and paid, as Approvals' Decided lists it (Lens B57.161).
  '/api/money/payment-requests?status=decided': {
    requests: [
      {
        id: 'preq_2', status: 'approved', decision: 'Approved and paid', summary: '1 payment for Researcher', client: 'chat', agent_id: 'agt_research', totals: { GBP: 18000 },
        created_at: '2026-10-22T09:00:00Z', decided_at: '2026-10-22T09:05:00Z',
        items: [{ position: 1, payee_id: 'payee_1', payee_name: 'Acme Hosting Ltd', currency: 'GBP', amount_minor: 18000, reference: 'October hosting', decision: 'needs_approval', reason: 'above the £100.00 the mandate pays without asking', payment_id: 'mpay_1', pay_status: 'completed' }],
      },
    ],
  },
  // B59.19 — an Instant transfer's receipt, received: converted, moved on chain and paid out.
  '/api/money/instant-transfers/%3Aid': {
    id: 'itr_sample', agent_id: 'agt_research', from_account_id: 'macc_agt', to_payee_id: 'payee_1', beneficiary_name: 'Acme Hosting Ltd',
    send_minor: 50000, send_currency: 'GBP', fee_minor: 125, receive_minor: 49875, receive_currency: 'GBP', rate: '0.99750000', arrives_in_seconds: true, status: 'received',
    legs: [
      { id: 'itr_sample:convert', leg: 'convert', done: true, partner_ref: 'cv_1', sell: { minor: 50000, currency: 'GBP' }, buy: { minor: 631_000_000, currency: 'USDC' } },
      { id: 'itr_sample:move', leg: 'move', done: true, partner_ref: '0x9f3ac41e', sell: { minor: 631_000_000, currency: 'USDC' }, buy: { minor: 631_000_000, currency: 'USDC' } },
      { id: 'itr_sample:payout', leg: 'payout', done: true, partner_ref: 'po_1', sell: { minor: 631_000_000, currency: 'USDC' }, buy: { minor: 49875, currency: 'GBP' } },
    ],
    reversal_entry_ids: [], created_at: '2026-10-23T09:00:00Z', updated_at: '2026-10-23T09:00:12Z',
  },
  '/api/money/payment-requests/%3Aid': {
    id: 'preq_1', status: 'pending_approval', summary: '3 payments for Researcher', client: 'mcp:tlv_oc_claude', agent_id: 'agt_research', totals: { GBP: 32050 }, created_at: '2026-10-23T09:00:00Z',
    items: [
      { position: 1, payee_id: 'payee_1', payee_name: 'Acme Hosting Ltd', currency: 'GBP', amount_minor: 12000, reference: 'November hosting', decision: 'needs_approval', reason: 'above the £100.00 the mandate pays without asking', rule: 'requires_approval_above' },
      { position: 2, payee_id: 'payee_2', payee_name: 'Nord Research GmbH', currency: 'GBP', amount_minor: 19150, reference: 'Survey panel Q4', decision: 'needs_approval', reason: 'no permission mandate the person signed covers this payment' },
      { position: 3, payee_id: 'payee_9', payee_name: 'Quickcash Ventures', currency: 'GBP', amount_minor: 900, reference: 'Fee', decision: 'blocked', reason: "the agent's rules block this payee", rule: 'payee' },
    ],
  },
  '/api/money/mandates': {
    granted: [
      { id: 'mdt_1', agent_id: 'agt_research', account_id: 'macc_agt', currency: 'GBP', payee_business_id: 'acme-hosting', payee_id: 'payee_1', payee_name: 'Acme Hosting Ltd', max_per_pull_minor: 500, max_per_month_minor: 2000, pulled_this_month_minor: 500, expires_at: '2027-10-10T23:59:59Z', status: 'active', created_at: '2026-10-10T09:00:00Z' },
    ],
    received: [],
  },
  // B41.15 — what may act for the workspace, on Keys: a signed permission mandate, a phone and a passkey.
  '/api/money/access': {
    items: [
      { kind: 'mandate', id: 'pm_1', name: 'Claude', may: 'prepare and pay 1 payee in GBP, up to GBP 500.00 a payment', created_at: '2026-10-23T09:10:00Z', last_used_at: '2026-10-23T10:00:00Z', expires_at: '2027-01-31T00:00:00Z', status: 'active', revoke: '/v1/money/permission-mandates/pm_1/revoke' },
      { kind: 'device', id: 'dk_1', name: 'Work iPhone', may: 'sign approvals and mandates', created_at: '2026-10-01T09:00:00Z', last_used_at: '2026-10-22T09:00:00Z', expires_at: null, status: 'active', revoke: '/v1/money/devices/dk_1/revoke' },
      { kind: 'passkey', id: 'cred_1', name: 'MacBook', may: 'sign approvals and mandates', created_at: '2026-09-01T09:00:00Z', last_used_at: null, expires_at: null, status: 'active', revoke: '' },
    ],
  },
  // B41.14 — limits per assistant, on Keys: Claude capped at £200 a day, half of it prepared today.
  '/api/money/assistant-limits': {
    clients: [{ client: 'chat', name: 'Talyvor Chat' }, { client: 'voice', name: 'Voice' }, { client: 'mcp:tlv_oc_claude', name: 'Claude' }],
    limits: [{ client: 'mcp:tlv_oc_claude', name: 'Claude', currency: 'GBP', per_day_minor: 20000, prepared_today_minor: 10000, updated_at: '2026-10-23T09:00:00Z' }],
  },
  // B40.35 — a payee and a permission mandate an assistant asked for over /mcp, waiting for the person.
  '/api/money/assistant-requests': {
    requests: [
      { id: 'ar_m', kind: 'mandate', assistant: 'Claude', created_at: '2026-10-23T09:05:00Z', confirm_url: '/money/pay', status: 'pending_confirmation',
        details: { principal: { type: 'person', name: 'ada@example.com' }, clients: ['mcp:tlv_oc_claude'], scope: { payees: ['payee_1'], currencies: ['GBP'] },
          limits: { per_payment: { GBP: 50000 }, per_month: { GBP: 200000 } }, requires_approval_above: { GBP: 20000 }, new_payee: { policy: 'always_ask' }, expires_at: '2027-01-31T00:00:00Z' } },
      { id: 'ar_p', kind: 'payee', assistant: 'Claude', created_at: '2026-10-23T09:00:00Z', confirm_url: '/money/pay', status: 'pending_confirmation',
        details: { name: 'Brightline Studio Ltd', country: 'GB', sort_code: '200000', account_number: '55779911' } },
      // B45.37 — recurring payments an assistant prepared, at the address the console sweep visits (/money/plans/:id).
      { id: ':id', kind: 'plan', assistant: 'Claude', created_at: '2026-10-23T09:10:00Z', confirm_url: '/money/plans/:id', status: 'pending_confirmation',
        details: { id: 'rpp_1', status: 'awaiting_signature', created_at: '2026-10-23T09:10:00Z',
          mandate: { id: 'pm_r', challenge: 'Y2gx', credential_ids: ['cred_1'], canonical: JSON.stringify({ id: 'pm_r', clients: ['schedule:rpp_1'],
            scope: { payees: ['payee_1', 'payee_2'], currencies: ['GBP'] }, limits: { per_payment: { GBP: 120000 }, per_month: { GBP: 125000 } },
            requires_approval_above: { GBP: 100000 }, new_payee: { policy: 'always_ask' }, expires_at: '2027-06-30T00:00:00Z' }) },
          schedules: [
            { id: 'sch_1', from_agent_id: '', to_agent_id: '', to_payee_id: 'payee_1', amount_minor: 120000, currency: 'GBP', amount_ulxc: 0, memo: 'Office rent', every: 'month', next_run_at: '2026-11-01T09:00:00Z', active: false, awaiting_signature: true, created_at: '2026-10-23T09:10:00Z' },
            { id: 'sch_2', from_agent_id: '', to_agent_id: '', to_payee_id: 'payee_2', amount_minor: 1250, currency: 'GBP', amount_ulxc: 0, memo: 'Survey panel', every: 'week', next_run_at: '2026-10-27T09:00:00Z', active: false, awaiting_signature: true, created_at: '2026-10-23T09:10:00Z' },
          ] } },
    ],
  },
  // B41.1 — an invoice read into a bill, its supplier not yet a saved payee.
  '/api/money/bills': {
    bills: [
      { id: 'bill_1', source: 'upload', filename: 'acme.pdf', supplier: 'Acme Hosting Ltd', invoice_number: 'INV-2041', amount_minor: 12000, currency: 'GBP', due_date: '2026-11-10',
        sort_code: '040004', account_number: '12345678', payee_match: 'new_payee', status: 'due', missing: [], created_at: '2026-10-25T09:00:00Z' },
    ],
  },
  // B41.7 — the one search for the supplier above: its payee, its payment and its bill, as Lens groups them (B41.107).
  '/api/money/search': {
    query: 'acme',
    groups: [
      { kind: 'payee', results: [{ kind: 'payee', id: 'payee_1', title: 'Acme Hosting Ltd', detail: 'GB', status: 'confirmed' }] },
      { kind: 'payment', results: [{ kind: 'payment', id: 'mpay_1', title: 'Acme Hosting Ltd', detail: 'October hosting', agent_id: 'agt_research', amount_minor: 2000, currency: 'GBP', status: 'completed', date: '2026-10-10T10:00:00Z' }] },
      { kind: 'bill', results: [{ kind: 'bill', id: 'bill_1', title: 'Acme Hosting Ltd', detail: 'INV-2041', amount_minor: 12000, currency: 'GBP', status: 'due', date: '2026-11-10T00:00:00Z' }] },
    ],
  },
  '/api/money/payouts': {
    payouts: [
      { id: 'mpob_1', funding: 'test', status: 'approved', rows_total: 3, rows_valid: 2, rows_invalid: 1, totals_minor: { GBP: 1100 }, approved_by: 'owner', approved_at: '2026-10-10T11:00:00Z', created_at: '2026-10-10T10:30:00Z' },
    ],
  },
  '/api/money/invoices': {
    invoices: [
      {
        id: 'inv_1', agent_id: 'agt_research', account_id: 'macc_agt', issuer: 'Fixture Ltd', number: 'INV-000001', reference: 'a1b2c3d4e5f6',
        pay_url: 'https://app.talyvor.com/pay/0123456789abcdef0123456789abcdef0123456789abcdef', currency: 'GBP', customer_name: 'Acme Hosting',
        lines: [{ description: 'Research, October', quantity: 2, unit_amount_minor: 5000, vat_rate_bps: 2000, net_minor: 10000, vat_minor: 2000 }],
        subtotal_minor: 10000, vat_minor: 2000, total_minor: 12000, paid_minor: 12000, due_minor: 0, due_date: '2026-11-10', remind_days_before: 3,
        status: 'paid', sent_at: '2026-10-10T09:00:00Z', paid_at: '2026-10-11T09:00:00Z', created_at: '2026-10-10T09:00:00Z',
        payments: [{ entry_id: 'mentry_1', method: 'card', amount_minor: 12000, paid_at: '2026-10-11T09:00:00Z' }],
      },
    ],
  },
  '/api/public/boards/%3Atoken': {
    workspace: 'Fixture workspace',
    issues: [
      { identifier: 'IMP-1', title: 'Importer drops the last row', status: 'in_progress', priority: 2, updated_at: '2026-08-20T00:00:00Z' },
      { identifier: 'IMP-2', title: 'Map Jira priorities on import', status: 'todo', priority: 0, updated_at: '2026-08-19T00:00:00Z' },
    ],
    truncated: false,
  },
  // B28.127 — a shared chat, at the address the public-route sweeps visit (`/share/:token`).
  '/api/public/chats/%3Atoken': {
    title: 'Why the importer drops the last row',
    created_at: '2026-08-20T00:00:00Z',
    messages: [
      { role: 'user', content: 'Why does the importer drop the last row of a CSV file that has no newline at the end?' },
      { role: 'assistant', content: 'It splits on newlines and discards the final piece as empty. Keep the last piece when it holds text.' },
    ],
  },
  // B28.447 — a shared Docs page, at the address the public-route sweeps visit (`/docs/s/:token`).
  '/api/public/docs/%3Atoken': {
    page: {
      id: 'p-importer',
      title: 'Importer runbook',
      content: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'When an import drops its last row, check that the file ends with a newline, then run the import again from the Track settings page.' }] }] }),
      content_text: 'When an import drops its last row, check that the file ends with a newline, then run the import again from the Track settings page.',
      updated_at: '2026-08-20T00:00:00Z',
    },
  },
  // B27.15 — Docs counts the fixture's person as a member, so the sidebar reads its pins.
  '/api/docs/membership': { member: true },
  // B46.16 — the sidebar shows the workspace's name on every address.
  '/api/workspace/name': { id: 'ws_1', name: 'Acme' },
  '/api/workspace/account': { account_type: 'business', money_kind: 'hybrid' },
  // B52.36 — Members: the owner's invite links and who joined by one.
  '/api/workspace/member-invites': {
    invites: [{ id: 'wsinv_1', max_uses: 5, uses: 1, expires_at: '2026-11-27T10:00:00Z', live: true, created_at: '2026-11-20T10:00:00Z' }],
  },
  '/api/workspace/members': { members: [{ id: 'wsm_1', role: 'member', added_at: '2026-11-20T10:30:00Z' }] },
  // B28.70 — Team and roles: a role the owner gave, and an account shared with the person.
  '/api/workspace/roles': {
    items: [
      { email: 'finn@northwind.example', role: 'finance', signed_in: true, granted_at: '2026-11-24T10:00:00Z', user_id: 'pfinn' },
      { email: 'ada@northwind.example', role: 'approver', signed_in: true, granted_at: '2026-11-24T10:05:00Z', user_id: 'pada' },
    ],
    roles: ['viewer', 'finance', 'approver', 'admin'],
  },
  // B28.40 — the second approver: Ada, above £5,000.
  '/api/workspace/second-approver': { user_id: 'pada', above_minor: 500_000, currency: 'GBP' },
  '/api/roles': {
    emails: ['maya@lind.example'],
    accounts: [{ id: 'ws_3', name: 'Northwind', type: 'business', kind: 'fiat', role: 'viewer', email: 'maya@lind.example', current: false }],
  },
  // B61.9 — Your accounts: the person's two, the workspace above the current one.
  '/api/accounts': {
    accounts: [
      { id: 'ws_1', name: 'Acme', type: 'business', kind: 'hybrid', opened_at: '2026-09-01T00:00:00Z', current: true },
      { id: 'ws_2', name: 'Maya Lind', type: 'personal', kind: 'fiat', opened_at: '2026-11-15T00:00:00Z', current: false },
    ],
  },
  // B57.18 — Home's "2 of 3 on Free" (Lens's plan through GET /api/plan), and the ECB's rates its total is valued at.
  '/api/plan': {
    plan: 'business_studio',
    name: 'Studio',
    account_type: 'business',
    on_contract: false,
    price_minor: { GBP: 1000, EUR: 1000, USD: 1000 },
    agents: 3,
    agents_used: 2,
    seats: 1,
    // B61.116 — Pay's fee line: Studio's local payments this month (Lens B61.58).
    allowances: [{ allowance: 'local', free: 10, used: 7, left: 3, fee_minor: { GBP: 20, EUR: 20, USD: 20 } }],
  },
  '/api/fx': { rate_date: '2026-10-09', usd_per_eur: 1.17, gbp_per_eur: 0.86 },
  // B59.31 — Settings → Company details, as a company with two people with control.
  '/api/workspace/business': {
    company_name: 'Acme Robotics Ltd',
    registration_number: '12345678',
    country: 'GB',
    people: [
      { name: 'Ada Lovelace', role: 'director', share_bps: 6000 },
      { name: 'Grace Hopper', role: 'shareholder', share_bps: 4000 },
    ],
  },
  // B59.25 — one card payment disputed and won, and one merchant's refund.
  '/api/money/card-disputes': {
    card_disputes: [
      { id: 'cdsp_1', payment_id: 'iauth_1', agent_id: 'agt_research', card_id: 'mcard_1', merchant: 'Map Tiles', amount_minor: 3000, currency: 'GBP', reason: 'Charged twice', status: 'won', credited_minor: 3000, decided_at: '2026-10-12T09:00:00Z', created_at: '2026-10-11T09:00:00Z' },
    ],
  },
  '/api/money/card-refunds': {
    card_refunds: [
      { id: 'cref_1', payment_id: 'iauth_2', agent_id: 'agt_research', card_id: 'mcard_1', merchant: 'Print Shop', amount_minor: 1000, currency: 'GBP', credited_minor: 1000, created_at: '2026-10-13T09:00:00Z' },
    ],
  },
  // B61.38 — a Help chat: a question the help pages answer, with its page, and one they do not, with the team's button.
  '/api/help/chat': {
    messages: [
      { by: 'you', text: 'How do I give an agent money?', at: '2026-11-12T09:00:00Z' },
      { by: 'ai', text: 'Open Agents, pick the agent and press Fund. It spends only what its wallet holds.', page: '/agents', at: '2026-11-12T09:00:05Z' },
      { by: 'you', text: 'Can you tell me when my statement for October closes?', at: '2026-11-12T09:01:00Z' },
      { by: 'ai', text: "I don't know that. Our team can help: send it to them and we answer by email.", team: true, at: '2026-11-12T09:01:04Z' },
    ],
    kept_days: 30,
  },
  // B59.28 — one complaint answered and one data export ready to download.
  '/api/workspace/requests': {
    requests: [
      { id: 2, kind: 'data_export', state: 'done', reference: '', message: '', answer: 'Your copy is ready.', filed_at: '2026-09-02T09:00:00Z', updated_at: '2026-09-03T09:00:00Z' },
      { id: 1, kind: 'complaint', state: 'in_progress', reference: 'C-ABCD-EFGH', message: 'A card payment was taken twice.', answer: '', filed_at: '2026-09-01T09:00:00Z', updated_at: '2026-09-01T09:00:00Z' },
    ],
  },
  // B39.34 — Settings → Email branding, as a workspace that branded its Docs email.
  '/api/docs/email-branding': { from_name: 'Acme Robotics', header_color: '#1E40AF', logo_url: '' },
  // B52.6 — the most an assistant may give a new agent: 0.5 LXC a payment, 5 a day, 50 a month.
  '/api/connect/agent-ceiling': { currency: 'GBP', max_per_payment_minor: 5, daily_limit_minor: 50, monthly_limit_minor: 500 },
  // B40.8 — Settings → Connect your AI, with Claude connected and used.
  '/api/connect/assistants': {
    assistants: [
      {
        id: 'g-1',
        name: 'Claude',
        scopes: ['wallets:read', 'invoices:draft', 'payments:prepare'],
        connected_at: '2026-10-20T09:00:00Z',
        last_used_at: '2026-10-23T08:15:00Z',
        // B52.3 — the connection's audit trail, newest first.
        calls: [
          { tool: 'prepare_payment', args_sha256: 'a'.repeat(64), result: 'done', at: '2026-10-23T08:15:00Z' },
          { tool: 'get_balances', args_sha256: 'b'.repeat(64), result: 'done', at: '2026-10-23T08:14:20Z' },
          { tool: 'list_payees', args_sha256: 'c'.repeat(64), result: 'refused', at: '2026-10-22T17:02:00Z' },
        ],
      },
    ],
  },
  '/auth/me': { mode: 'disabled', authenticated: false, user: null },

  '/api/context': {
    workspace_id: 'ws-fixture',
    lens_base_url: 'http://lens.internal',
    lens_public_base_url: 'https://lens.example',
  },

  '/api/lxc/balance': {
    workspace_id: 'ws-fixture',
    balance_ulxc: 4_250_000,
    lifetime_minted_ulxc: 10_000_000,
    lifetime_spent_ulxc: 5_750_000,
    usd_value_uusd: 4_250_000,
  },

  '/api/tokens/balance': {
    workspace_id: 'ws-fixture',
    balance_ulens: 3_000_000,
    held_balance_ulens: 800_000,
    lifetime_earned_ulens: 9_000_000,
    lifetime_spent_ulens: 6_000_000,
    updated_at: '2026-08-20T10:00:00Z',
  },

  '/api/spend/month': { current_month_usd: 12.34 },
  '/api/savings/month': { month_start: '2026-09-01T00:00:00Z', saved_usd: 3.21, list_usd: 15.55, charged_usd: 12.34, requests: 1_200, unmeasured_requests: 0 },
  '/api/ai/providers': { unconfigured: [] },
  // B28.99 — Chat reads the wallet tools on load: they are part of the price it shows before a question is sent.
  '/api/chat/tools': { tools: [] },
  // B68.63 — the person's chat devices: their phone, and one computer linked from it (Settings › Open on another computer).
  '/api/chat/devices': {
    version: 2,
    devices: [
      { id: 'cd_phone', name: 'iPhone', kind: 'app', signature_key: 'a2V5MQ', credential: 'Y3JlZDE', added_at: '2026-12-01T09:00:00Z', key_packages_held: 20, has_last_resort: true },
      { id: 'cd_web', name: 'MacBook, Safari', kind: 'web', signature_key: 'a2V5Mg', credential: 'Y3JlZDI', added_at: '2026-12-10T09:00:00Z', key_packages_held: 20, has_last_resort: true },
    ],
  },
  // B28.370 — and the workspace's prompt library, offered under the box.
  '/api/chat/prompts': { prompts: [{ name: 'support-tone', version: 2, description: 'Replies to customers', content: 'Answer as a calm support agent.' }] },
  // B28.380 — the files uploaded in Chat (/chat/files).
  '/api/documents': { documents: [{ id: 'tdoc_3f2a9c1e-0b7d-4c55-9e21-6a0d1c2b3e4f', media_type: 'application/pdf', filename: 'Q3 report.pdf', size_bytes: 482000, uploaded_at: '2026-10-08T12:00:00Z' }] },

  // The BFF's capability envelope (apps/bff/lens.go#forwardGated), never a bare list. This was
  // `[{ id: 'bond-1', … }]`, which the screen read as switched off; off is what it showed, so off
  // is what it answers now that a bare list is refused as unreadable (B27.12).
  '/api/bonds': { capability: 'bonds', enabled: false },

  '/api/lxc/topup-options': { usd_per_lxc: 0.1, allowed_usd_cents: [1000, 2500, 5000], billing_enabled: true },

  // B28.5 — the public price list, with each plan's included usage as Lens states it (B28.439, h = 0).
  '/api/pricing': {
    usd_per_lxc: 0.1,
    min_usd_cents: 1000,
    max_usd_cents: 1000000,
    preset_usd_cents: [1000, 5000, 10000],
    plans: [
      { id: 'plus', usd_cents: 2000, included_ulxc: 191_200_000 },
      { id: 'pro', usd_cents: 10000, included_ulxc: 968_000_000 },
      { id: 'max', usd_cents: 20000, included_ulxc: 1_939_000_000 },
    ],
    // B61.59 — Lens's two ladders (GET /v1/public/plans), with its defaults.
    ladders: {
      currencies: ['GBP', 'EUR', 'USD'],
      stablecoin_priced_in: 'USD',
      personal: [
        { id: 'personal_solo', name: 'Solo', price_minor: { GBP: 0, EUR: 0, USD: 0 }, agents: 3, people: 1 },
        { id: 'personal_crew', name: 'Crew', price_minor: { GBP: 399, EUR: 399, USD: 399 }, agents: 10, people: 1 },
        { id: 'personal_fleet', name: 'Fleet', price_minor: { GBP: 799, EUR: 899, USD: 999 }, agents: 25, people: 1 },
      ],
      business: [
        { id: 'business_studio', name: 'Studio', price_minor: { GBP: 1000, EUR: 1000, USD: 1000 }, agents: 3, people: 1 },
        { id: 'business_company', name: 'Company', price_minor: { GBP: 3500, EUR: 3500, USD: 3500 }, agents: 25, people: 5 },
        { id: 'business_group', name: 'Group', price_minor: { GBP: 12500, EUR: 12500, USD: 12500 }, agents: -1, people: 25 },
        { id: 'business_custom', name: 'Custom', price_minor: null, by_contract: true, agents: -1, people: -1 },
      ],
    },
  },

  // B18.61 — the subscriber's plan renews at the end of the period.
  '/api/billing/subscription': {
    capability: 'subscriptions',
    enabled: true,
    data: { subscribed: true, status: 'active', current_period_end: '2026-09-01T00:00:00Z', cancel_at_period_end: false, livemode: false },
  },
  '/api/billing/allowance': {
    capability: 'subscriptions',
    enabled: true,
    data: {
      allowance: {
        period_start: '2026-08-01T00:00:00Z',
        period_end: '2026-09-01T00:00:00Z',
        granted_ulxc: 200_000_000,
        consumed_ulxc: 50_000_000,
        remaining_ulxc: 150_000_000,
        fee_usd_cents: 2000,
      },
      earned_ulens: 9_000_000,
      earned_held_ulens: 0,
      earned_usd_cents: 600,
      earned_back_usd_cents: 600,
    },
  },

  '/api/distill': { converted: 12, vision_ocr: 3, days: 30 },

  // B27.27 — Settings' "Your provider keys": the fixture's plan is Plus, so not BYOK and no key held.
  '/api/provider-keys': {
    capability: 'provider_keys',
    enabled: true,
    data: { byok: false, providers: ['anthropic', 'google', 'groq', 'mistral', 'openai'], keys: [] },
  },
  // B68.66 — Talyvor in other chats: a Slack webhook sent approvals, kind and host only.
  '/api/approval-chat': {
    capability: 'approval_chat',
    enabled: true,
    data: { on: true, hook: { kind: 'slack', host: 'hooks.slack.com', approvals: true, receipts: false, updated_at: '2026-10-20T09:00:00Z' } },
  },

  // B61.93 — Settings, Privacy: a person with a Talyvor name, found by phone number only.
  '/api/people/finding': { name: 'maya.l', email: 'maya@example.com', phone: '+447700900456', by_name: false, by_phone: true, by_email: false },

  '/api/earnings': {
    workspace_id: 'ws-fixture',
    contribution_settled_ulens: 6_000_000,
    capital_settled_ulens: 1_000_000,
    settled_ulens: 7_000_000,
    held_ulens: 800_000,
    revoked_ulens: 0,
    contribution_settled_usd_at_peg: 0.6,
    settled_usd_at_peg: 0.7,
    held_usd_at_peg: 0.08,
    lens_per_usd: 10,
    earning_enabled: true,
    disabled_gates: [],
    by_type: [
      {
        type: 'pool_royalty',
        class: 'settled',
        kind: 'contribution',
        amount_ulens: 6_000_000,
        rows: 3,
        reason: 'a cross-tenant pooled hit on this workspace answer, settled',
      },
    ],
    unclassified_types: [],
    reuses: 4,
    helped_workspaces: 3,
  },
}

/** Bodies for endpoints whose URL carries a query string — matched on pathname. */
const SCAN_REPORT = {
    id: 1, series: 'eia.stocks.cushing-crude', family: 'oil', published_at: '2026-09-27T09:00:00Z', title: 'US oil stocks: crude at Cushing',
    what_changed: 'US oil stocks: crude at Cushing read 21,000 thousand barrels on 26 Sep 2026, against a normal of 24,000 to 30,000 thousand barrels for the same weeks of past years: 2.4 standard deviations below it.',
    why_it_matters: "A gap to the normal like this one tends to carry on: the model's likely range for 24 Oct 2026 is 20,000 to 25,000 thousand barrels.",
    confidence: 'Tested on 120 past outlooks from its own history, the model put the outcome on the right side of the normal 71% of the time, missed by 1,450 thousand barrels on average against 2,900 for the normal alone, and its likely range took in 82% of outcomes.',
    what_would_change: 'The view would change if the coming readings moved back towards the normal, or if the model failed its next daily backtest: a model that fails is no longer used.',
    figures: [
      { name: 'unit', text: 'thousand barrels', value: 21_000, unit: 'thousand barrels', at: '2026-09-26T00:00:00Z' },
      { name: 'value', text: '21,000', value: 21_000, unit: 'thousand barrels', at: '2026-09-26T00:00:00Z' },
      { name: 'at', text: '26 Sep 2026', value: 21_000, unit: 'thousand barrels', at: '2026-09-26T00:00:00Z' },
      { name: 'normal_low', text: '24,000', value: 24_000 }, { name: 'normal_high', text: '30,000', value: 30_000 },
      { name: 'outlook_at', text: '24 Oct 2026', value: 20_000 }, { name: 'outlook_low', text: '20,000', value: 20_000 }, { name: 'outlook_high', text: '25,000', value: 25_000 },
    ],
    sources: ['U.S. Energy Information Administration'],
    box: { made_by: "Talyvor's agents wrote this report from Talyvor Scan's figures, and a person checked it before it was published.",
      data: ['U.S. Energy Information Administration (public domain)'], method: 'Normal: the same weeks of the past five years; outlook: the gap to the normal carried forward, from its own history.',
      backtest: 'Backtested on 26 Sep 2026 on this series\' own history from 26 Sep 2021 to 19 Sep 2026: passed.', conflicts: 'Talyvor holds no position in what this report covers.',
      track_record: '/v1/public/scan/track-record' },
  }

const BY_PATH: Record<string, unknown> = {
  // B32.61 — Discover's search: the catalog's two listings, as Lens's search finds them.
  '/api/marketplace/search': {
    listings: [
      { id: 'lst_translate', workspace_id: 'ws-seller', kind: 'prompt', title: 'Translate to French', description: 'Idiomatic French for any English text.', price_per_use_ulxc: 500_000, visibility: 'public', latest_version: 2, created_at: '2026-09-27T09:00:00Z', updated_at: '2026-09-27T10:00:00Z', capabilities: ['translate'], price_per_use_usd_micros: 50_000, distinct_buyers_7d: 4, trending_score: 3.6 },
      { id: 'lst_review', workspace_id: 'ws-seller', kind: 'agent', title: 'Code reviewer', description: 'Reviews a diff for correctness.', price_per_use_ulxc: 0, visibility: 'public', latest_version: 1, created_at: '2026-09-27T11:00:00Z', updated_at: '2026-09-27T11:00:00Z', capabilities: ['code-review'], price_per_use_usd_micros: 0, distinct_buyers_7d: 1, trending_score: 0.9 },
    ],
    sort: 'trending',
    page: 1,
    page_size: 50,
    total: 2,
    has_more: false,
  },
  // B8.2 — the Features screen reads every capability setting on the workspace.
  '/api/features': {
    tare_policy: 'disabled',
    tare_model: false,
    tare_training: false,
    distill_policy: 'always',
    compression_policy: 'disabled',
    logging_policy: 'metadata',
    cache_poolable: false,
    distill_poolable: false,
    cost_optimize_routing: false,
    guardrails: { injection: true, pii: true },
    pattern_mining: { opted_in: false, enabled: true },
  },
  // B11.2 — Tare's savings, summed by the BFF from Lens's per-work-item rows.
  '/api/features/tare-savings': { requests: 14, tokens_before: 52_000, tokens_after: 18_500, cost_saved_usd: 0.084 },
  // B18.22 — the workspace's spending limit, as GET /api/features/budget projects Lens's budget.
  '/api/features/budget': {
    budget: { period: 'monthly', limit_usd: 200, spent_usd: 48.3, enforcement: 'hard_block' },
    several: false,
  },
  // B21.4 — what the workspace has stored, and its requests to delete everything.
  '/api/features/stored-answers': {
    shared_answers: 12,
    private_answers: 30,
    shared_conversions: 2,
    private_conversions: 5,
    confirm_with: 'ws_populated',
  },
  '/api/features/deletion-requests': { requests: [{ id: 1, status: 'requested', requested_at: '2026-09-27T12:00:00Z' }] },
  // B19.4 — the Agent Bank: two agents, one funded with rules, one payment waiting for a person.
  // B20.3 — the marketplace catalog: a paid prompt and a free agent another workspace published.
  '/api/marketplace/listings': {
    listings: [
      { id: 'lst_translate', workspace_id: 'ws-seller', kind: 'prompt', title: 'Translate to French', description: 'Idiomatic French for any English text.', price_per_use_ulxc: 500_000, visibility: 'public', latest_version: 2, created_at: '2026-09-27T09:00:00Z', updated_at: '2026-09-27T10:00:00Z' },
      { id: 'lst_review', workspace_id: 'ws-seller', kind: 'agent', title: 'Code reviewer', description: 'Reviews a diff for correctness.', price_per_use_ulxc: 0, visibility: 'public', latest_version: 1, created_at: '2026-09-27T11:00:00Z', updated_at: '2026-09-27T11:00:00Z' },
    ],
  },
  // B32.61 — Discover (Lens B32.50): the same two listings found by a search, with what a use is billed and the week's
  // buyers; the controlled list of capabilities; one featured and one public collection.
  '/api/marketplace/capabilities': {
    capabilities: [
      { slug: 'translate', label: 'Translate' },
      { slug: 'code-review', label: 'Code review' },
    ],
  },
  '/api/marketplace/collections': {
    collections: [
      { id: 'col_starter', workspace_id: 'ws-talyvor', title: 'Start here', description: 'Listings that do one thing well.', public: true, featured: true, featured_at: '2026-10-06T09:00:00Z', listing_count: 2, created_at: '2026-10-05T09:00:00Z', updated_at: '2026-10-06T09:00:00Z' },
      { id: 'col_lang', workspace_id: 'ws-seller', title: 'Languages', description: 'Everything for words in other languages.', public: true, featured: false, listing_count: 1, created_at: '2026-10-05T10:00:00Z', updated_at: '2026-10-05T10:00:00Z' },
    ],
  },
  // B32.53 — rooms: one this workspace is in, one open room it is not, and its Free plan's room limits.
  '/api/rooms': {
    rooms: [
      { id: 'room_pricing', owner_workspace_id: 'ws_populated', title: 'Agent pricing research', topic: 'research', description: 'What agents pay for, and what they should.', visibility: 'public', status: 'open', terms_version: 1, member_count: 3, created_at: '2026-10-05T09:00:00Z', last_activity_at: '2026-10-06T16:00:00Z' },
      { id: 'room_evals', owner_workspace_id: 'ws-seller', title: 'Open-source evals', topic: 'evaluation', description: 'Evaluations anyone can run.', visibility: 'public', status: 'open', terms_version: 2, member_count: 12, created_at: '2026-10-04T09:00:00Z', last_activity_at: '2026-10-06T12:00:00Z' },
    ],
    joined: [
      { id: 'room_pricing', owner_workspace_id: 'ws_populated', title: 'Agent pricing research', topic: 'research', description: 'What agents pay for, and what they should.', visibility: 'public', status: 'open', terms_version: 1, member_count: 3, created_at: '2026-10-05T09:00:00Z', last_activity_at: '2026-10-06T16:00:00Z' },
    ],
    invited: null,
    limits: { plan: 'free', limit_as: 'free', public_rooms: 3, private_rooms: 0, members_per_room: 50, agents_per_room: 10, room_budget_max_usd: 100, public_rooms_open: 1, private_rooms_open: 0 },
  },
  // B18.25 — the operator screen: one busy workspace and one that never made a request.
  '/api/admin/workspaces': {
    workspaces: [
      { id: 'ws-acme', name: 'Acme', created_at: '2026-08-01T00:00:00Z', current_month_usd: 12.34, all_time_usd: 80.5, requests: 1_200, held_ulens: 822, last_request_at: '2026-09-27T09:00:00Z' },
      { id: 'ws-quiet', name: 'Quiet', created_at: '2026-09-01T00:00:00Z', current_month_usd: 0, all_time_usd: 0, requests: 0, held_ulens: 0, last_request_at: null },
    ],
  },
  // B27.19 — one marketplace use Stripe refused too often to keep retrying.
  '/api/admin/marketplace/parked-uses': {
    parked_uses: [
      { id: 'use_parked', listing_id: 'lst_translate', buyer_workspace_id: 'ws-acme', price_ulxc: 500_000, used_at: '2026-09-27T09:30:00Z', refusals: 5, reason: "resource_missing: No such customer: 'cus_gone'", parked_at: '2026-09-28T12:00:00Z' },
    ],
  },
  // B27.29 — the operator trail: a listing taken down, then one approved.
  '/api/admin/operator-audit': {
    entries: [
      { id: 2, actor: 'ops@example.com sub=110248495', action: 'marketplace.listing.approve', target: 'listing:lst_review', detail: '', occurred_at: '2026-09-28T10:05:00Z', recorded_at: '2026-09-28T10:05:00Z' },
      { id: 1, actor: 'ops@example.com sub=110248495', action: 'marketplace.listing.takedown', target: 'listing:lst_leak', detail: 'exposes a live key', occurred_at: '2026-09-28T10:00:00Z', recorded_at: '2026-09-28T10:00:00Z' },
    ],
  },
  // B30.104 — the Compliance page: yesterday's GBP run with one payment missing from the statement, USDC clean.
  '/api/admin/safeguarding': {
    currencies: [
      { id: 'run_gbp', day: '2026-09-27', currency: 'GBP', funding: 'test', partner: 'test', customers_hold_minor: 120_000, partner_holds_minor: 119_300, shortfall_minor: 700, break_count: 1, breaks: [], ran_at: '2026-09-28T01:00:00Z' },
      { id: 'run_usdc', day: '2026-09-27', currency: 'USDC', funding: 'test', partner: 'test', customers_hold_minor: 2_500_000, partner_holds_minor: 2_500_000, shortfall_minor: 0, break_count: 0, breaks: [], ran_at: '2026-09-28T01:00:00Z' },
    ],
  },
  '/api/admin/reconciliation': {
    runs: [
      { id: 'run_gbp', day: '2026-09-27', currency: 'GBP', funding: 'test', partner: 'test', customers_hold_minor: 120_000, partner_holds_minor: 119_300, shortfall_minor: 700, break_count: 1, breaks: [{ kind: 'missing', workspace_id: 'ws-acme', account_id: 'acc_gbp', payment_ref: 'pay_77', ledger_minor: 700, statement_minor: 0, amount_minor: -700 }], ran_at: '2026-09-28T01:00:00Z' },
      { id: 'run_usdc', day: '2026-09-27', currency: 'USDC', funding: 'test', partner: 'test', customers_hold_minor: 2_500_000, partner_holds_minor: 2_500_000, shortfall_minor: 0, break_count: 0, breaks: [], ran_at: '2026-09-28T01:00:00Z' },
    ],
  },
  // B32.63 — the Tax page: two rates, a GB registration, a quarter's GB tax and one platform report run.
  '/api/admin/tax/status': { stripe_live: false, tax_partner: 'test' },
  '/api/admin/tax/rates': {
    rates: [
      { jurisdiction: 'GB', tax_code: 'digital_service', rate_bps: 2000, valid_from: '2026-01-01T00:00:00Z', source: 'HMRC' },
      { jurisdiction: 'DE', tax_code: 'digital_service', rate_bps: 1900, valid_from: '2026-01-01T00:00:00Z', source: 'BZSt' },
    ],
  },
  '/api/admin/tax/registrations': {
    registrations: [{ jurisdiction: 'GB', scheme: 'GB VAT', number: 'GB123456789', effective_from: '2026-01-01T00:00:00Z' }],
  },
  '/api/admin/tax/return': {
    jurisdiction: 'GB', quarter: '2026Q3', funding: 'live', currency: 'USD',
    lines: [
      { jurisdiction: 'GB', treatment: 'standard', rate_bps: 2000, sales: 9, taxable_usd_micros: 90_000_000, tax_usd_micros: 18_000_000, refunds: 0, refunded_taxable_usd_micros: 0, refunded_tax_usd_micros: 0, net_taxable_usd_micros: 90_000_000, net_tax_usd_micros: 18_000_000 },
    ],
    taxable_usd_micros: 90_000_000, tax_usd_micros: 18_000_000, journal_tax_usd_micros: 18_000_000,
  },
  '/api/admin/platform-reports': {
    runs: [{ id: 'pr_1', year: 2026, funding: 'test', format: 'csv', generated_at: '2026-09-28T10:00:00Z', operator: 'ops@example.com sub=110248495', rows: 2, sha256: 'ab'.repeat(32) }],
  },
  '/api/agents': {
    workspace_balance_ulxc: 100_000_000,
    allocated_ulxc: 12_500_000,
    unallocated_ulxc: 87_500_000,
    spent_ulxc: 1_250_000,
    agents: [
      { id: 'agt_research', name: 'Researcher', balance_ulxc: 10_000_000, spent_ulxc: 1_250_000, keys: ['key_1'], created_at: '2026-09-27T09:00:00Z' },
      { id: 'agt_writer', name: 'Writer', balance_ulxc: 2_500_000, spent_ulxc: 0, keys: [], created_at: '2026-09-27T09:05:00Z' },
    ],
  },
  // B68.8 — the chat list as Lens answers it (B68.5): the agent with a request waiting first, then the newest, Help last.
  '/api/chats': {
    chats: [
      { kind: 'agent', id: 'agt_research', name: 'Researcher', state: 'active', line: 'request', preview: 'Needs your yes · £120.00', at: '2026-10-23T09:00:00Z', waiting: 1, unread: 0 },
      { kind: 'agent', id: 'agt_writer', name: 'Writer', state: 'new', line: 'new', preview: 'Ready. Add money to start', at: '2026-09-27T09:05:00Z', waiting: 0, unread: 0 },
      { kind: 'help', id: 'help', name: 'Talyvor Help', line: 'help', preview: 'Ask how anything in Talyvor works', at: null, waiting: 0, unread: 0 },
    ],
  },
  // B69.27 — no agent has made a plan yet (Lens B69.3).
  '/api/plans': { plans: [] },
  // B69.33 — traveller details in Settings: Lens keeps them masked; nobody has received them yet.
  '/api/travellers': { travellers: [] },
  '/api/traveller-sends': { sends: [] },
  // B69.28 — Lens's list of services as B69.1 seeds it, and the one this agent holds (search only, stage 1).
  '/api/services': {
    services: [
      { id: 'sandbox', name: 'Sandbox test service', kind: 'other', door: 'talyvor', abilities: ['search', 'book', 'change', 'cancel'], mode: 'test', status: 'live', tell_me_when: false },
      { id: 'duffel', name: 'Duffel', kind: 'flights', door: 'talyvor', abilities: ['search', 'book', 'change', 'cancel'], mode: 'live', status: 'not_yet', tell_me_when: false },
      { id: 'ticketmaster', name: 'Ticketmaster', kind: 'events', door: 'talyvor', abilities: ['search'], mode: 'live', status: 'not_yet', tell_me_when: true },
    ],
  },
  '/api/agents/agt_research/services': {
    agent_id: 'agt_research',
    services: [
      {
        service: { id: 'sandbox', name: 'Sandbox test service', kind: 'other', door: 'talyvor', abilities: ['search', 'book', 'change', 'cancel'], mode: 'test', status: 'live', tell_me_when: false },
        abilities: ['search'],
        limit_minor: 30000,
        currency: 'GBP',
        connected_at: '2026-10-23T09:00:00Z',
      },
    ],
  },
  // B19.10 — no passkey yet, so approvals are sent unsigned, as B19.4 sends them.
  '/api/agents/passkeys': { passkeys: [] },
  // B61.106 — the person's sign-in keys, for Settings, Security.
  '/auth/passkey/keys': {
    keys: [
      { id: 'key_1', kind: 'passkey', name: 'Mac, Safari', created_at: '2026-10-14T09:00:00Z', last_used_at: '2026-10-20T08:00:00Z' },
      { id: 'key_2', kind: 'device', name: 'iPhone', created_at: '2026-10-15T09:00:00Z' },
    ],
  },
  // B55.54 — no key recovery waits.
  '/api/agents/keys/recover': { recovery: null },
  '/api/agents/keys': { keys: [] }, // B55.16
  // B55.2 — nor a phone key: with one, the web leaves approving and resuming to the phone.
  '/api/money/devices': { devices: [] },
  '/api/money/lockdown': { active: false },
  // B19.21 — a weekly payment from the Researcher to the Writer, and the Researcher's top-up.
  '/api/agents/schedules': {
    schedules: [{ id: 'sch_1', from_agent_id: 'agt_research', to_agent_id: 'agt_writer', amount_ulxc: 1_000_000, memo: 'drafts', every: 'week', next_run_at: '2026-10-05T09:00:00Z', active: true, created_at: '2026-09-28T09:00:00Z' }],
  },
  // B28.377 — a prompt the Researcher asks every morning, with its first answer and what it cost.
  '/api/agents/prompt-schedules': {
    schedules: [
      {
        id: 'psc_1', agent_id: 'agt_research', prompt: 'Summarise what the agents spent yesterday.', provider: 'anthropic', model: 'claude-haiku-4-5',
        every: 'day', next_run_at: '2026-10-06T08:00:00Z', active: true, created_at: '2026-10-04T08:00:00Z',
        runs: [{ ran_at: '2026-10-05T08:00:00Z', outcome: 'answered', answer: 'The agents spent 2.40 LXC yesterday.', request_id: 'req_s1', charged_ulxc: 1_200, entry_id: 'ent_s1' }],
      },
    ],
  },
  '/api/agents/agt_research/topup': { agent_id: 'agt_research', below_ulxc: 5_000_000, to_ulxc: 8_000_000 },
  // B19.24 — the researcher's test-mode card: one purchase approved within its rules, one declined above them.
  '/api/agents/agt_research/card': {
    card: { id: 'ic_research', agent_id: 'agt_research', last4: '4242', exp_month: 9, exp_year: 2029, currency: 'gbp', livemode: false, created_at: '2026-09-28T09:00:00Z' },
    authorizations: [
      { id: 'cauth_2', authorization_id: 'iauth_2', approved: false, reason: "the agent's spending rules refuse this request: this payment would cost up to 27.943501 LXC; the agent's limit per request is 20 LXC", amount_minor: 200, currency: 'gbp', merchant_name: 'Compute shop', merchant_category: 'computer_software_stores', rate_date: '2026-09-25T00:00:00Z', ecb_usd_per_eur: '1.1672', ecb_currency_per_eur: '0.8354', created_at: '2026-09-28T10:05:00Z' },
      { id: 'cauth_1', authorization_id: 'iauth_1', approved: true, reason: "within the agent's rules and balance", amount_minor: 100, currency: 'gbp', merchant_name: 'Compute shop', merchant_category: 'computer_software_stores', rate_date: '2026-09-25T00:00:00Z', ecb_usd_per_eur: '1.1672', ecb_currency_per_eur: '0.8354', amount_usd_micros: 1_397_176, amount_ulxc: 13_971_751, created_at: '2026-09-28T10:00:00Z' },
    ],
  },
  // B57.20 — the researcher's page in one read (Lens B57.12): 3 LXC waits, so 10 LXC less it is 7 LXC safe to spend; its
  // card is active and its last purchase declined says why in words.
  '/api/agents/agt_research/summary': {
    as_of: '2026-10-05T09:00:00Z',
    agent: { id: 'agt_research', name: 'Researcher', balance_ulxc: 10_000_000, spent_ulxc: 1_250_000, keys: ['key_1'], created_at: '2026-09-27T09:00:00Z' },
    made_at: '2026-09-27T09:00:00Z',
    owner_user_id: '',
    safe_to_spend: [{ currency: 'LXC', balance: 10_000_000, scheduled: 0, bills_due: 0, pending_approvals: 3_000_000, safe_to_spend: 7_000_000 }],
    month: { start: '2026-10-01T00:00:00Z', end: '2026-11-01T00:00:00Z', spent_ulxc: 1_250_000, forecast_ulxc: 7_750_000, runs_out_at: null, runs_out_on: null, monthly_limit_ulxc: 50_000_000 },
    approvals: [
      { id: 'apr_1', agent_id: 'agt_research', amount_ulxc: 3_000_000, model: '', status: 'pending', created_at: '2026-10-05T08:00:00Z', expires_at: '2026-10-06T08:00:00Z',
        payee: { kind: 'agent', id: 'agt_writer', name: 'Writer' } },
    ],
    statement: [
      { entry_id: 'ent_1', kind: 'spend', amount_ulxc: -1_250_000, counterparty: 'provider', at: '2026-10-04T10:00:00Z', balance_after_ulxc: 10_000_000, model: 'claude-haiku-4-5', day: '2026-10-04', requests: 12 },
    ],
    statement_time_zone: 'Europe/London',
    rules: { version: 1, saved_at: '2026-09-27T09:01:00Z' },
    card: { status: 'active', currency: 'gbp', last4: '4242',
      last_declined: { merchant_name: 'Compute shop', amount_minor: 200, currency: 'gbp', words: 'Declined: above its limit per request', reason: "the agent's limit per request is 20 LXC", at: '2026-09-28T10:05:00Z' } },
    currency_accounts: [],
  },
  // The console sweep opens /agents/:id as it is written; it reads the same page.
  '/api/agents/%3Aid/summary': {
    as_of: '2026-10-05T09:00:00Z',
    agent: { id: 'agt_research', name: 'Researcher', balance_ulxc: 10_000_000, spent_ulxc: 1_250_000, keys: ['key_1'], created_at: '2026-09-27T09:00:00Z' },
    made_at: '2026-09-27T09:00:00Z',
    owner_user_id: '',
    safe_to_spend: [{ currency: 'LXC', balance: 10_000_000, scheduled: 0, bills_due: 0, pending_approvals: 3_000_000, safe_to_spend: 7_000_000 }],
    month: { start: '2026-10-01T00:00:00Z', end: '2026-11-01T00:00:00Z', spent_ulxc: 1_250_000, forecast_ulxc: 7_750_000, runs_out_at: null, runs_out_on: null, monthly_limit_ulxc: 50_000_000 },
    approvals: [
      { id: 'apr_1', agent_id: 'agt_research', amount_ulxc: 3_000_000, model: '', status: 'pending', created_at: '2026-10-05T08:00:00Z', expires_at: '2026-10-06T08:00:00Z',
        payee: { kind: 'agent', id: 'agt_writer', name: 'Writer' } },
    ],
    statement: [
      { entry_id: 'ent_1', kind: 'spend', amount_ulxc: -1_250_000, counterparty: 'provider', at: '2026-10-04T10:00:00Z', balance_after_ulxc: 10_000_000, model: 'claude-haiku-4-5', day: '2026-10-04', requests: 12 },
    ],
    statement_time_zone: 'Europe/London',
    rules: { version: 1, saved_at: '2026-09-27T09:01:00Z' },
    card: { status: 'active', currency: 'gbp', last4: '4242',
      last_declined: { merchant_name: 'Compute shop', amount_minor: 200, currency: 'gbp', words: 'Declined: above its limit per request', reason: "the agent's limit per request is 20 LXC", at: '2026-09-28T10:05:00Z' } },
    currency_accounts: [],
  },
  // B57.16 — the writer's card, frozen, so its agent card shows the Card frozen chip.
  '/api/agents/agt_writer/card': {
    card: { id: 'ic_writer', agent_id: 'agt_writer', last4: '1881', exp_month: 3, exp_year: 2029, currency: 'gbp', livemode: false, created_at: '2026-10-01T09:00:00Z', frozen: true, frozen_at: '2026-10-20T09:00:00Z' },
    authorizations: [],
  },
  // B19.20 — this month's forecast, and one unusual-spend alert that paused an agent.
  '/api/agents/safe-to-spend': {
    company: [{ currency: 'LXC', balance: 87_500_000, scheduled: 0, bills_due: 0, pending_approvals: 0, safe_to_spend: 87_500_000 }],
    agents: [
      { agent_id: 'agt_research', name: 'Researcher', figures: [{ currency: 'LXC', balance: 10_000_000, scheduled: 2_000_000, bills_due: 0, pending_approvals: 0, safe_to_spend: 8_000_000 }] },
      { agent_id: 'agt_writer', name: 'Writer', figures: [{ currency: 'LXC', balance: 2_500_000, scheduled: 0, bills_due: 0, pending_approvals: 0, safe_to_spend: 2_500_000 }] },
    ],
  },
  // B41.6 — this morning's briefing: the approval waiting below, and yesterday's two payments.
  '/api/agents/briefing': {
    items: [
      { kind: 'approval', id: 'apr_1', agent_id: 'agt_research', name: 'Acme Hosting', amount: 3_000_000, currency: 'LXC', text: '3 LXC waits for your approval' },
      { kind: 'payment', id: 'ent_1', agent_id: 'agt_research', name: 'Writer', amount: 250_000, currency: 'LXC', text: '0.25 LXC was paid to Writer' },
      { kind: 'payment', id: 'ent_2', agent_id: 'agt_research', name: 'Writer', amount: 500_000, currency: 'LXC', text: '0.5 LXC was paid to Writer' },
    ],
    spent_yesterday: [{ currency: 'LXC', amount: 750_000 }],
    quiet: false,
    line: '1 approval waiting, 2 payments yesterday, spent yesterday 0.75 LXC.',
  },
  '/api/agents/forecast': {
    at: '2026-09-15T00:00:00Z',
    month_start: '2026-09-01T00:00:00Z',
    month_end: '2026-10-01T00:00:00Z',
    spent_ulxc: 1_250_000,
    forecast_ulxc: 2_500_000,
    agents: [{ agent_id: 'agt_research', name: 'Researcher', spent_ulxc: 1_250_000, forecast_ulxc: 2_500_000 }],
  },
  '/api/agents/alerts': {
    alerts: [{ id: 'al_1', agent_id: 'agt_research', last_hour_ulxc: 600_000, usual_per_hour_ulxc: 100_000, paused: true, created_at: '2026-09-27T12:00:00Z' }],
    rule: 'An alert is raised when an agent spends five times its usual hourly rate.',
  },
  // B41.20 — no marketplace licence here: the Marketplace's own fixtures hold those.
  '/api/marketplace/licences': { licences: [] },
  // B41.20 — two subscriptions Lens found recurring: one on the owner's own card, one an agent pays out monthly.
  '/api/money/spending/subscriptions': {
    subscriptions: [
      { merchant: 'Acme Cloud', category: 'ai_and_software', amount_minor: 1_200, currency: 'GBP', interval: 'monthly', charges: 3, last_at: '2026-09-20T09:00:00Z',
        next_at: '2026-10-20T09:00:00Z', remind_on: '2026-10-17T09:00:00Z', monthly_minor: 1_200, yearly_minor: 14_400 },
      { agent_id: 'agt_research', merchant: 'Data Feeds Ltd', category: 'ai_and_software', amount_minor: 2_500, currency: 'GBP', interval: 'weekly', charges: 4,
        last_at: '2026-09-27T09:00:00Z', next_at: '2026-10-04T09:00:00Z', remind_on: '2026-10-01T09:00:00Z', monthly_minor: 10_833, yearly_minor: 130_000 },
    ],
  },
  // B52.28 — a Scan agent watching Cushing's crude stocks, with the one alert it sent, and a scored report.
  '/api/scan/watches': {
    watches: [
      { id: 'swt_1', agent_id: 'agt_research', series: ['eia.stocks.cushing-crude'], rule: 'range', active: true, created_at: '2026-09-20T09:00:00Z',
        alerts: [{ id: 1, series: 'eia.stocks.cushing-crude', observed_at: '2026-09-26T00:00:00Z', body: 'Crude at Cushing read 21,000 thousand barrels, below its five-year range.',
          finding: { at: '2026-09-26T00:00:00Z', value: 21_000, unit: 'thousand barrels', normal_low: 24_000, normal_high: 30_000, z: -2.4,
            outlook_at: '2026-10-24T00:00:00Z', outlook_low: 20_000, outlook_high: 25_000 },
          attribution: ['U.S. Energy Information Administration'], charged_ulxc: 50_000, created_at: '2026-09-26T10:00:00Z' }] },
    ],
  },
  // B52.28 — one published report, in the library and at the address the console sweep visits (/scan/reports/:id).
  '/api/scan/reports': { reports: [SCAN_REPORT] },
  '/api/scan/reports/%3Aid': { report: SCAN_REPORT },
  '/api/scan/track-record': {
    hits: 1, misses: 0, waiting: 0,
    records: [
      { report_id: 1, series: 'eia.stocks.cushing-crude', title: 'Cushing crude stocks fall below their five-year range', sources: ['U.S. Energy Information Administration'],
        published_at: '2026-09-27T09:00:00Z', observed_at: '2026-09-26T00:00:00Z', value: 21_000, unit: 'thousand barrels', normal_low: 24_000, normal_high: 30_000,
        outlook_at: '2026-10-24T00:00:00Z', outlook_low: 20_000, outlook_high: 25_000, outcome: 22_400, outcome_at: '2026-10-24T00:00:00Z', hit: true },
    ],
  },
  // B41.39 — the budget whose 50% alert is just below, at 50% of £500 this month.
  '/api/money/budgets': {
    budgets: [
      { id: 'bdg_1', agent_id: '', category: 'ai_software', period: 'month', amount_minor: 50_000, currency: 'GBP', timezone: 'Europe/London',
        period_start: '2026-09-01T00:00:00Z', period_end: '2026-10-01T00:00:00Z', spent_minor: 25_000, left_minor: 25_000, percent: 50 },
    ],
  },
  // B53.8 — the Spending screen: a month with one eating-out payment that was unusual, the Coach's sentence on it, and notices.
  '/api/money/spending': {
    from: '2026-09-01T00:00:00Z', to: '2026-10-01T00:00:00Z', categories: ['eating_out', 'ai_software'],
    payments: [
      { entry_id: 'ent_2', kind: 'card_charge', merchant: 'Dishoom', agent_id: '', amount_minor: 4_250, currency: 'GBP', category: 'eating_out',
        category_source: 'card', tags: [], created_at: '2026-09-26T20:10:00Z' },
      { entry_id: 'ent_1', kind: 'payment_out', merchant: 'Anthropic', agent_id: 'agt_research', amount_minor: 25_000, currency: 'GBP', category: 'ai_software',
        category_source: 'correction', tags: [], created_at: '2026-09-12T09:00:00Z' },
    ],
    totals: [
      { currency: 'GBP', total_minor: 4_250, by_category: { eating_out: 4_250 }, by_tag: {} },
      { agent_id: 'agt_research', currency: 'GBP', total_minor: 25_000, by_category: { ai_software: 25_000 }, by_tag: {} },
    ],
  },
  // B53.16 — the month plan: payday on the 29th, two bills covered, and the rent short at the last seven days' pace.
  // B53.12 — one active physical card, delivered, with the partner's own PIN screen.
  '/api/money/physical-cards': {
    cards: [{ id: 'pc_1', last4: '4242', state: 'active', design: 'standard', name_on_card: 'Ada Owner',
      address: { line1: '1 High St', line2: '', city: 'London', postcode: 'N1 9GU', country: 'GB' },
      delivery: { status: 'delivered', updated_at: '2026-09-03T09:00:00Z' }, pin_url: 'https://partner.example/pin', replaces: '', replaced_by: '', created_at: '2026-09-01T09:00:00Z' }],
  },
  '/api/money/plan': {
    currency: 'GBP', timezone: 'Europe/London', today: '2026-09-04', until: '2026-09-28', next_income: '2026-09-29', days: 25,
    income: { payday: 29, amount_minor: 250_000, currency: 'GBP', confirmed: true }, money_now_minor: 110_000, upcoming_minor: 73_000,
    budgets_left_minor: 10_000, available_minor: 27_000, safe_per_day_minor: 1080, pace_per_day_minor: 5714,
    payments: [
      { source: 'bill', id: 'bill_phone', payee: 'Phone Co', amount_minor: 3000, currency: 'GBP', due: '2026-09-09', covered: true },
      { source: 'bill', id: 'bill_rent', payee: 'Landlord', amount_minor: 70_000, currency: 'GBP', due: '2026-09-14', covered: true },
    ],
    findings: [{ kind: 'plan_pace_short', urgent: true, payment: { source: 'bill', id: 'bill_rent', payee: 'Landlord', amount_minor: 70_000, currency: 'GBP', due: '2026-09-14', covered: true },
      short_minor: 20_140, pace_per_day_minor: 5714, keep_to_per_day_minor: 3700,
      sentence: 'At this pace, 57.14 GBP a day, the 700.00 GBP payment to Landlord on 14 September is short by 201.40 GBP; keeping to 37.00 GBP a day until then covers it.' }],
  },
  '/api/money/spending/unusual': {
    findings: [{ rule: 'new_merchant', entry_id: 'ent_2', merchant: 'Dishoom', category: 'eating_out', amount_minor: 4_250, currency: 'GBP', at: '2026-09-26T20:10:00Z' }],
  },
  '/api/money/coach': {
    lines: [{ fact: { kind: 'new_merchant', merchant: 'Dishoom', category: 'eating out', amount: '£42.50' }, sentence: 'You paid Dishoom £42.50, the first time you have paid them.', source: 'template' }],
    review: [],
  },
  '/api/money/notices': {
    settings: { timezone: 'Europe/London', quiet_from: '22:00', quiet_until: '07:00', off: ['tip'] },
    notices: [{ id: 'ntc_1', kind: 'payment', title: '£42.50 at Dishoom', body: 'Eating out', urgent: false, data: {}, status: 'sent', created_at: '2026-09-26T20:11:00Z' }],
  },
  '/api/money/budgets/alerts': {
    alerts: [
      { id: 'sal_2', kind: 'agent_limit', subject: 'agt_research', agent_id: 'agt_research', period: 'daily', period_start: '2026-09-27T00:00:00Z',
        percent: 80, spent_minor: 4_000_000, limit_minor: 5_000_000, currency: 'LXC', created_at: '2026-09-27T12:10:00Z' },
      { id: 'sal_1', kind: 'budget', subject: 'bdg_1', category: 'ai_and_software', period: 'month', period_start: '2026-09-01T00:00:00Z',
        percent: 50, spent_minor: 25_000, limit_minor: 50_000, currency: 'GBP', created_at: '2026-09-20T08:00:00Z' },
    ],
  },
  '/api/money/low-balance': {
    thresholds: [{ id: 'bth_1', agent_id: 'agt_research', currency: 'USD', threshold_minor: 50_000, balance_minor: 40_000, has_account: true, below: true }],
  },
  '/api/money/low-balance/alerts': {
    alerts: [{ id: 'lba_1', agent_id: 'agt_research', currency: 'USD', hour_start: '2026-10-05T08:00:00Z', balance_minor: 40_000, threshold_minor: 50_000, created_at: '2026-10-05T08:01:00Z' }],
  },
  '/api/money/allowances': {
    allowances: [{ id: 'mal_1', agent_id: 'agt_research', currency: 'USD', amount_minor: 20_000, day_of_month: 1, sweep_back: true, funding: 'test',
      next_run_at: '2026-11-01T00:00:00Z', created_at: '2026-09-28T10:00:00Z' }],
  },
  '/api/money/allowances/mal_1/runs': {
    runs: [{ allowance_id: 'mal_1', period: '2026-10', swept_minor: 4_500, funded_minor: 20_000, status: 'funded', created_at: '2026-10-01T00:01:00Z' }],
  },
  '/api/money/task-budgets': {
    task_budgets: [{ id: 'mtb_1', agent_id: 'agt_research', task: 'Pull the Q3 filings for the board pack', currency: 'USD', amount_minor: 5_000, funding: 'test',
      expires_at: '2026-10-06T18:00:00Z', status: 'active', spent_minor: 1_200, returned_minor: 0, created_at: '2026-10-05T09:00:00Z' }],
  },
  '/api/money/alerts/channels': {
    channels: [
      { id: 'ach_1', kind: 'push', created_at: '2026-09-18T09:00:00Z' },
      { id: 'ach_2', kind: 'slack', url: 'https://hooks.slack.com/…k3Qz', created_at: '2026-09-18T09:05:00Z' },
    ],
  },
  '/api/money/alerts/deliveries': {
    deliveries: [
      { id: 'adl_4', channel_id: 'ach_2', channel_kind: 'slack', alert_kind: 'limit', alert_id: 'sal_1', title: 'Budget',
        body: 'Your spending is at 50% of this month’s budget: £250.00 of £500.00.', status: 'sent', attempts: 1, created_at: '2026-09-27T12:10:05Z', sent_at: '2026-09-27T12:10:40Z' },
      { id: 'adl_3', channel_id: 'ach_1', channel_kind: 'push', alert_kind: 'limit', alert_id: 'sal_1', title: 'Budget',
        body: 'Your spending is at 50% of this month’s budget: £250.00 of £500.00.', status: 'sent', attempts: 1, created_at: '2026-09-27T12:10:05Z', sent_at: '2026-09-27T12:10:38Z' },
    ],
  },
  // B68.89 — the Sign in with Talyvor page's wait, still waiting for the phone.
  '/api/public/signin/wait': { status: 'waiting' },
  '/api/signin-sites': {
    sites: [{ client_id: 'sis_1', name: 'Shop', logo_url: 'https://shop.test/logo.png', redirect_uris: ['https://shop.test/callback'], test: true, created_at: '2026-12-01T09:00:00Z' }],
    real_sites: false,
  },
  '/api/money/event-webhooks': {
    webhooks: [{ id: 'wwh_1', url: 'https://ops.example.com/talyvor', events: [], added_by: 'u1', created_at: '2026-09-20T09:00:00Z' }],
    event_types: ['transfer.created', 'approval.requested', 'approval.decided', 'alert.limit', 'alert.unusual_spend', 'balance.low'],
  },
  '/api/money/event-webhooks/events': {
    events: [
      { id: 'msg_2', webhook_id: 'wwh_1', type: 'approval.requested', ref: 'apr_1', occurred_at: '2026-09-27T12:20:00Z', data: {},
        status: 'queued', attempts: 1, next_attempt_at: '2026-09-27T12:25:00Z', last_error: 'answered 503', created_at: '2026-09-27T12:20:10Z' },
      { id: 'msg_1', webhook_id: 'wwh_1', type: 'transfer.created', ref: 'atr_1', occurred_at: '2026-09-27T12:10:00Z', data: {},
        status: 'delivered', attempts: 1, delivered_at: '2026-09-27T12:10:41Z', created_at: '2026-09-27T12:10:05Z' },
    ],
  },
  // B28.44 — an agent's request for a higher daily limit (Lens B28.319): none waiting here.
  '/api/agents/limit-requests': { proposals: [] },
  '/api/agents/approvals': {
    approvals: [
      {
        id: 'apr_1', agent_id: 'agt_research', amount_ulxc: 3_000_000, model: '', status: 'pending', created_at: '2026-09-27T12:30:00Z',
        payee: { kind: 'company', id: 'ws_acme', name: 'Acme Hosting' }, memo: 'October invoice',
        paid_from: { kind: 'lxc', account_id: 'agt_research', name: 'Researcher’s LXC balance', currency: 'LXC', amount_minor: 3_000_000, balance_minor: 10_000_000 },
        asks_above_ulxc: 2_000_000, budget_left_after_ulxc: null,
      },
      // B62.10 — the October servers approval, used: its Decided row opens its proof, read by its id (Lens B62.9).
      {
        id: 'apr_out', agent_id: 'agt_research', amount_ulxc: 2_000_000, model: '', status: 'used', created_at: '2026-10-10T09:50:00Z', decided_at: '2026-10-10T09:58:00Z',
        payee: { kind: 'outside', id: 'payee_hetzner', name: 'Hetzner' }, memo: 'October servers', task: 'Pay October’s servers', stopped: null,
      },
      // B62.10 — an approval whose payment was stopped: the agent sent it to another payee than the one approved.
      {
        id: 'apr_stopped', agent_id: 'agt_research', amount_ulxc: 1_500_000, model: '', status: 'approved', created_at: '2026-09-25T09:00:00Z', decided_at: '2026-09-25T09:05:00Z',
        payee: { kind: 'outside', id: 'payee_hetzner', name: 'Hetzner' }, memo: 'September servers', stopped: { changed: 'payee', at: '2026-09-25T09:10:00Z' },
      },
    ],
  },
  '/api/payment-proofs/apr_out': {
    id: 'pp_out', rule: 'approval_above', rules_version: 3, approval_id: 'apr_out', key_kind: 'device', key_id: 'dk_1', signed_at: '2026-10-10T09:58:00Z',
    shown: { agent_id: 'agt_research', agent_name: 'Researcher', payee: { kind: 'outside', id: 'payee_hetzner', name: 'Hetzner' }, amount_minor: 2000, currency: 'GBP' },
    sent: { agent_id: 'agt_research', payee: { kind: 'outside', id: 'payee_hetzner', name: 'Hetzner' }, amount_minor: 2000, currency: 'GBP', rail: 'account', reference: 'ref_hetzner', task: 'Pay October’s servers' },
    created_at: '2026-10-10T10:00:00Z', verified: true,
  },
  '/api/agents/agt_research/rules': {
    max_per_request_ulxc: 0,
    daily_limit_ulxc: 5_000_000,
    monthly_limit_ulxc: 0,
    approval_above_ulxc: 2_000_000,
    allowed_models: null,
    allowed_providers: null,
    active_from: '',
    active_until: '',
    timezone: '',
  },
  // B46.9 — the Researcher's wallet on the money layer, served by the sandbox: nothing to pay into yet.
  // B57.18 — the Writer's wallet, as Home reads every agent's in a workspace that holds coins.
  // B48.36 — the agents' crypto sends: none waiting, none sent yet.
  '/api/agents/agt_writer/crypto-sends': { sends: [] },
  '/api/agents/agt_research/crypto-sends': { sends: [] },
  '/api/agents/agt_writer/wallet': { account_id: 'macc_writer', agent_id: 'agt_writer', asset: 'USDC', partner: 'sandbox', balance_minor: 0, receive: { asset: 'USDC' }, mode: 'TEST' },
  '/api/agents/agt_research/wallet': {
    account_id: 'macc_research',
    agent_id: 'agt_research',
    asset: 'USDC',
    partner: 'sandbox',
    balance_minor: 2_500_000,
    receive: { asset: 'USDC' },
    mode: 'TEST',
  },
  // B48.18 — the Researcher's wallets: a crypto agent, so the one above.
  '/api/agents/agt_research/wallets': {
    agent_id: 'agt_research',
    wallet_kind: 'crypto',
    wallets: [{ account_id: 'macc_research', agent_id: 'agt_research', asset: 'USDC', partner: 'sandbox', balance_minor: 2_500_000, receive: { asset: 'USDC' }, mode: 'TEST' }],
  },
  // B28.31 — the Researcher's rules history: saved with a 5 LXC daily limit, then a person asked to approve above 2 LXC.
  '/api/agents/agt_research/rules/history': {
    versions: [
      {
        version: 2,
        rules: { max_per_request_ulxc: 0, daily_limit_ulxc: 5_000_000, monthly_limit_ulxc: 0, approval_above_ulxc: 2_000_000, allowed_models: null, allowed_providers: null, active_from: '', active_until: '', timezone: '' },
        changed_by: 'jwt:user:ws_1',
        change: 'set',
        created_at: '2026-09-27T12:00:00Z',
      },
      {
        version: 1,
        rules: { max_per_request_ulxc: 0, daily_limit_ulxc: 5_000_000, monthly_limit_ulxc: 0, approval_above_ulxc: 0, allowed_models: null, allowed_providers: null, active_from: '', active_until: '', timezone: '' },
        changed_by: 'jwt:user:ws_1',
        change: 'set',
        created_at: '2026-09-26T09:00:00Z',
      },
    ],
  },
  // B28.32 — the Researcher's daily limit raised from 5 LXC to 8 LXC until the evening.
  '/api/agents/agt_research/rules/boosts': {
    boosts: [{ rule: 'daily_limit_ulxc', raised_from: 5_000_000, value: 8_000_000, until: '2099-09-27T18:00:00Z', created_by: 'jwt:user:ws_1', created_at: '2026-09-27T12:30:00Z' }],
  },
  // B28.6 — the Writer's budget: Home draws each agent's monthly limit against its month's spend.
  '/api/agents/agt_writer/rules': {
    max_per_request_ulxc: 0,
    daily_limit_ulxc: 0,
    monthly_limit_ulxc: 10_000_000,
    approval_above_ulxc: 0,
    allowed_models: null,
    allowed_providers: null,
    active_from: '',
    active_until: '',
    timezone: '',
  },
  // B22.10 — money between owners: the classes, a transfer each way, an incoming request, a company credit line
  // and a loan being repaid. B56.11: each money capability Sandbox for this workspace, as Lens answers today.
  '/api/wallets/capabilities': {
    capabilities: [
      { capability: 'spend_on_talyvor', name: 'Spending on Talyvor', class: 'GREEN', real_money: true, level_needed: 'L0', label: 'sandbox' },
      { capability: 'pay_another_owner', name: 'Sending and requesting money between different owners', class: 'AMBER', real_money: false, level_needed: 'L2', label: 'sandbox' },
      { capability: 'company_credit_line', name: 'Talyvor’s credit line to companies, for Talyvor services', class: 'GREEN', real_money: true, level_needed: 'L0', label: 'sandbox' },
      { capability: 'loans_between_companies', name: 'Loans between companies', class: 'AMBER', real_money: false, level_needed: 'L3', label: 'sandbox' },
      { capability: 'rules_approvals_statements_pots', name: 'Rules, approvals, statements and pots', class: 'GREEN', real_money: true, level_needed: 'L0' },
      { capability: 'escrow', name: 'Escrow between agents', class: 'AMBER', real_money: false, level_needed: 'L2', label: 'sandbox' },
      { capability: 'cash_out', name: 'Cashing credits out as money', class: 'RED', real_money: false, level_needed: 'L2', label: 'sandbox' },
      { capability: 'invest_and_trade', name: 'Investing and trading real assets', class: 'RED', real_money: false, level_needed: 'L2', label: 'sandbox' },
    ],
  },
  // B30.116 — the owner's verification: L2 on the Test provider's checks, so the live level is still L0.
  '/api/verification': {
    workspace_id: 'ws-1',
    level: 'L2',
    meaning: 'identity checked',
    live_level: 'L0',
    live_meaning: 'signed in',
    checks: [
      { level: 'L2', subject: 'person', method: 'test', test: true, status: 'completed', evidence_ref: 'kyc_test_8f2c41d07a', verified_name: 'Ada Owner', country: 'GB', started_at: '2026-10-08T09:12:00Z', checked_at: '2026-10-08T09:12:00Z' },
      { level: 'L1', subject: 'contact', method: 'test', test: true, status: 'completed', evidence_ref: 'kyc_test_31be09c5d2', started_at: '2026-10-08T09:10:00Z', checked_at: '2026-10-08T09:10:00Z' },
    ],
  },
  // B55.28 — where the workspace is paid: euros to an IBAN, its holder being checked.
  '/api/money/payout-details': {
    payout_details: [
      { workspace_id: 'ws-1', asset: 'EUR', holder: 'Fixture Ltd', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', partner: 'test', status: 'pending', updated_at: '2026-10-10T09:00:00Z' },
    ],
  },
  // B30.103 — each capability's terms: fx accepted, payments_out's new version asking again, b2b_credit never accepted.
  '/api/terms': {
    terms: [
      { capability: 'fx', name: 'Converting between currencies', class: 'RED', version: 1, text_path: 'docs/terms/fx.md', body_sha256: '', published_by: 'lens', published_at: '2026-10-09T07:00:00Z', accepted: { workspace_id: 'ws-1', capability: 'fx', version: 1, person: 'ada@example.com', accepted_at: '2026-10-09T08:00:00Z' } },
      { capability: 'payments_out', name: 'Paying people and companies outside Talyvor', class: 'RED', version: 2, text_path: 'docs/terms/payments_out.md', body_sha256: '', published_by: 'lens', published_at: '2026-10-09T07:00:00Z', previously_accepted_version: 1 },
      { capability: 'b2b_credit', name: 'Credit lines and loans to companies', class: 'AMBER', version: 1, text_path: 'docs/terms/b2b_credit.md', body_sha256: '', published_by: 'lens', published_at: '2026-10-09T07:00:00Z' },
    ],
  },
  '/api/agents/agt_research/transfers': {
    transfers: [
      { id: 'xfer_2', from_workspace_id: 'ws-other', from_agent_id: 'agt_bea', to_workspace_id: 'ws-1', to_agent_id: 'agt_research', amount_ulxc: 2_000_000, memo: 'expenses', class: 'AMBER', test_funded_ulxc: 2_000_000, created_at: '2026-09-28T12:00:00Z' },
      { id: 'xfer_1', from_workspace_id: 'ws-1', from_agent_id: 'agt_research', to_workspace_id: 'ws-other', to_agent_id: 'agt_bea', amount_ulxc: 5_000_000, memo: 'design work', class: 'AMBER', test_funded_ulxc: 5_000_000, created_at: '2026-09-28T11:00:00Z' },
    ],
  },
  // B28.355 — Chat names another company's agent by its wallet, as Send does.
  '/api/wallets/address/agt_bea': { wallet_id: 'agt_bea', name: 'Bea' },
  '/api/wallets/requests': {
    requests: [
      { id: 'mreq_1', from_workspace_id: 'ws-other', from_agent_id: 'agt_bea', to_workspace_id: 'ws-1', to_agent_id: 'agt_research', amount_ulxc: 1_000_000, memo: 'invoice 12', status: 'pending', created_at: '2026-09-28T13:00:00Z' },
    ],
  },
  '/api/wallets/credit-line': {
    workspace_id: 'ws-1',
    limit_ulxc: 100_000_000,
    used_ulxc: 30_000_000,
    available_ulxc: 70_000_000,
    paused: false,
    invoices: [{ id: 'cli_1', period_end: '2026-09-01T00:00:00Z', amount_ulxc: 12_000_000, amount_cents: 120, due_at: '2026-09-15T00:00:00Z', paid_at: '2026-09-10T00:00:00Z', late: false }],
  },
  '/api/wallets/loans': {
    loans: [
      {
        id: 'loan_1', lender_workspace_id: 'ws-1', lender_agent_id: 'agt_research', borrower_workspace_id: 'ws-other', borrower_agent_id: 'agt_co',
        principal_ulxc: 50_000_000, interest_bps: 500, instalments: 5, every: 'month', late_fee_ulxc: 1_000_000, memo: 'working capital',
        status: 'active', paid_instalments: 1, next_due_at: '2026-10-28T09:00:00Z', offered_at: '2026-08-27T09:00:00Z', decided_at: '2026-08-28T09:00:00Z',
        events: [
          { kind: 'payout', principal_ulxc: 50_000_000, transfer_id: 'xfer_p', at: '2026-08-28T09:00:00Z' },
          { kind: 'instalment', instalment: 1, principal_ulxc: 10_000_000, interest_ulxc: 500_000, transfer_id: 'xfer_i1', at: '2026-09-28T09:00:00Z' },
        ],
      },
    ],
  },
  // B22.12 — escrow, pots, simulated investing and cash-out: an escrow held for another owner's agent, a locked
  // pot, a portfolio holding euros with a filled and an open order, and a cash-out with the partner.
  '/api/wallets/escrows': {
    escrows: [
      {
        id: 'esc_1', payer_workspace_id: 'ws-1', payer_agent_id: 'agt_research', payee_workspace_id: 'ws-other', payee_agent_id: 'agt_bea',
        amount_ulxc: 8_000_000, memo: 'logo design', class: 'AMBER', test_funded_ulxc: 8_000_000, release_at: '2026-10-12T00:00:00Z',
        status: 'held', created_at: '2026-09-28T10:00:00Z', events: [{ kind: 'held', actor: 'payer', at: '2026-09-28T10:00:00Z' }],
      },
    ],
  },
  '/api/agents/agt_research/pots': {
    pots: [
      { id: 'pot_1', agent_id: 'agt_research', name: 'Conference', kind: 'goal', target_ulxc: 30_000_000, locked_until: '2026-12-01T00:00:00Z', balance_ulxc: 12_000_000, created_at: '2026-09-01T09:00:00Z' },
    ],
  },
  '/api/wallets/quotes': {
    simulated: true,
    market_data: 'European Central Bank euro foreign exchange reference rates (source: ECB, free at www.ecb.europa.eu)',
    rate_date: '2026-09-28',
    quotes: [
      { instrument: 'EUR', price_usd: '1.08000000', rate_date: '2026-09-28' },
      { instrument: 'GBP', price_usd: '1.30000000', rate_date: '2026-09-28' },
    ],
  },
  '/api/agents/agt_research/portfolios': {
    notice: 'Simulated: executed by Talyvor’s simulator at the ECB reference rate. No order is ever sent to a market.',
    portfolios: [
      {
        id: 'pf_1', agent_id: 'agt_research', name: 'FX test', simulated: true,
        notice: 'Simulated: executed by Talyvor’s simulator at the ECB reference rate. No order is ever sent to a market.',
        market_data: 'European Central Bank euro foreign exchange reference rates (source: ECB, free at www.ecb.europa.eu)',
        rate_date: '2026-09-28', starting_cash_uusd: 10_000_000_000, cash_uusd: 8_920_000_000, value_uusd: 10_000_000_000,
        positions: [{ instrument: 'EUR', quantity_micros: 1_000_000_000, price_usd: '1.08000000', value_uusd: 1_080_000_000 }],
        orders: [
          { id: 'ord_2', portfolio_id: 'pf_1', instrument: 'GBP', side: 'buy', type: 'limit', quantity_micros: 500_000_000, limit_price_usd: '1.25', status: 'open', cash_uusd: 0, simulated: true, created_at: '2026-09-28T11:00:00Z' },
          { id: 'ord_1', portfolio_id: 'pf_1', instrument: 'EUR', side: 'buy', type: 'market', quantity_micros: 1_000_000_000, status: 'filled', fill_price_usd: '1.08000000', fill_rate_date: '2026-09-28', cash_uusd: -1_080_000_000, simulated: true, created_at: '2026-09-28T10:30:00Z' },
        ],
        created_at: '2026-09-28T10:00:00Z',
      },
    ],
  },
  '/api/wallets/cash-outs': {
    cash_outs: [
      { id: 'co_1', workspace_id: 'ws-1', agent_id: 'agt_research', amount_ulxc: 5_000_000, amount_uusd: 50_000, test_funded_ulxc: 5_000_000, destination: 'Operating account', partner: 'test', partner_ref: 'test_co_1', status: 'submitted', created_at: '2026-09-28T12:00:00Z' },
    ],
  },
  '/api/agents/agt_research/statement': {
    agent_id: 'agt_research',
    lines: [
      // B28.356 — a call's lines name its model and source (B28.93), which Chat's Recent calls shows.
      { entry_id: 'e2', kind: 'spend', amount_ulxc: -1_250_000, counterparty: 'spend', ref: 'req_1', model: 'claude-sonnet-4', source: 'Chat', balance_after_ulxc: 10_000_000, at: '2026-09-27T11:00:00Z' },
      { entry_id: 'e1', kind: 'fund', amount_ulxc: 11_250_000, counterparty: 'workspace', balance_after_ulxc: 11_250_000, at: '2026-09-27T10:00:00Z' },
    ],
  },
  // B28.53 — the statement's one line out, as Lens's analytics bucket it.
  '/api/agents/agt_research/analytics': {
    agent_id: 'agt_research',
    time_zone: 'UTC',
    out_ulxc: 1_250_000,
    returned_ulxc: 0,
    spent_ulxc: 1_250_000,
    buckets: [{ day: '2026-09-27', model: 'claude-sonnet-4', destination: 'spend', out_ulxc: 1_250_000, returned_ulxc: 0, spent_ulxc: 1_250_000, postings: 1 }],
  },
  '/api/usage': {
    period_days: 7,
    models: [
      { model: 'claude-sonnet-4', requests: 120, input_tokens: 240_000, output_tokens: 60_000, cost_usd: 3.2, cache_hits: 40 },
      { model: 'gpt-4o-mini', requests: 80, input_tokens: 90_000, output_tokens: 20_000, cost_usd: 0.6, cache_hits: 25 },
    ],
    cache: { total_requests: 200, cache_hits: 65, misses: 135, hit_rate: 0.325 },
  },
}

// B57.23 — the console sweep opens /agents/:id/rules as it is written; its page reads the rules and their history at once.
BY_PATH['/api/agents/%3Aid/rules'] = BY_PATH['/api/agents/agt_research/rules']
BY_PATH['/api/agents/%3Aid/rules/history'] = BY_PATH['/api/agents/agt_research/rules/history']

/**
 * Endpoints that legitimately answer with a JSON array.
 *
 * ⚠ THESE ARE POPULATED, NOT `[]`. An empty array is a 200, so it satisfies the coverage check
 * while still rendering the screen's EMPTY state — which is the same floor this fixture exists to
 * stop measuring, arrived at from the other side.
 */
const ARRAYS: Record<string, unknown[]> = {
  '/api/tokens/history': [
    {
      id: 'lens-1',
      workspace_id: 'ws-fixture',
      amount_ulens: 6_000_000,
      balance_after_ulens: 6_000_000,
      type: 'pool_royalty',
      description: 'a pooled hit on this workspace answer',
      metadata: {},
      created_at: '2026-08-20T09:00:00Z',
    },
  ],
  '/api/lxc/history': [
    {
      id: 'lxc-1',
      workspace_id: 'ws-fixture',
      amount_ulxc: -260_000,
      balance_after_ulxc: 4_250_000,
      type: 'spend',
      description: 'a served request',
      metadata: {},
      created_at: '2026-08-20T09:05:00Z',
    },
  ],
  '/api/spend/by-feature': [
    { feature: 'chat', cost_usd: 2.35, requests: 96 },
    { feature: 'docs.ask', cost_usd: 1.1, requests: 42 },
    { feature: 'track.triage', cost_usd: 0.4, requests: 12 },
  ],
  '/api/models': [
    { id: 'claude-sonnet-4', provider: 'anthropic', display_name: 'Claude Sonnet 4', input_per_1m: 3, output_per_1m: 15, release_date: '2025-05-22', tier: 'balanced' },
    { id: 'gpt-4o-mini', provider: 'openai', display_name: 'GPT-4o mini', input_per_1m: 0.15, output_per_1m: 0.6, release_date: '2024-07-18', tier: 'fast' },
  ],
  '/api/models/waiting': [
    { provider: 'openai', id: 'gpt-6-nova', first_seen_at: '2026-09-26T01:00:00Z', needs_price: true },
  ],
  '/api/keys': [
    {
      id: 'key-1',
      workspace_id: 'ws-fixture',
      key_prefix: 'tlv_ab',
      name: 'the key a service holds',
      scopes: ['proxy'],
      created_at: '2026-08-01T00:00:00Z',
    },
  ],
  '/api/members': [
    { id: 'mem-1', name: 'Ada Owner', email: 'ada@corp.example', role: 'owner', avatar_url: '' },
    { id: 'mem-2', name: 'Bo Member', email: 'bo@corp.example', role: 'member', avatar_url: '' },
  ],
  '/api/track/workspaces': [
    { id: 'tw-1', name: 'Engineering', slug: 'eng', logo_url: '', plan: 'pro', created_at: '2026-01-01T00:00:00Z' },
  ],
  '/api/track/issues': [
    {
      id: 'iss-1',
      workspace_id: 'tw-1',
      team_id: 'team-1',
      identifier: 'ENG-1',
      title: 'The importer drops a column',
      description: '',
      state: 'open',
      priority: 2,
      labels: [],
      sort_order: 1,
      created_at: '2026-08-01T00:00:00Z',
      updated_at: '2026-08-20T00:00:00Z',
    },
  ],
  // B4.2 — the issue list's Project filter reads the workspace's projects.
  '/api/track/projects': [
    { id: 'pr-1', team_id: 'team-1', name: 'Importer', identifier: 'IMP', description: '', status: 'active' },
  ],
  // B27.30 — the board link's live list, on /track/board.
  '/api/track/boards': [],
  // B18.27 — the sidebar's pinned Docs pages, kept by Docs.
  '/api/docs/pins': [],
  '/api/docs/webhooks': [],
  '/api/docs/spaces': [
    {
      id: 'sp-eng',
      workspace_id: 'ws-fixture',
      name: 'Engineering',
      slug: 'eng',
      description: 'How the thing works',
      icon: '',
      color: '',
    },
  ],
}

export interface PopulatedResult {
  /** every URL the fixture was asked for, in order */
  asked: string[]
  /** the URLs it had no body for, so they fell through to 404 */
  unanswered: string[]
}

/**
 * Install the fixture on `globalThis.fetch`. Returns the record of what was asked, so a caller can
 * assert coverage rather than assume it.
 *
 * `spy` is the caller's `vi.spyOn(globalThis, 'fetch')` mock function — passed in rather than
 * created here so this module needs no vitest import and can be used from any harness.
 */
export function populatedBff(
  install: (impl: (input: unknown) => Promise<Response>) => void,
  /**
   * Per-call replacements, by exact URL. The one real user is `/auth/me`: some sweeps need the
   * SIGNED-OUT shell, which is a different screen rather than a different fixture. Anything here
   * still counts as answered, so the coverage census is unaffected.
   */
  overrides: Record<string, unknown> = {},
): PopulatedResult {
  const result: PopulatedResult = { asked: [], unanswered: [] }
  install(async (input: unknown) => {
    const url = String(input)
    result.asked.push(url)
    const body = url in overrides ? overrides[url] : bodyFor(url)
    if (body === undefined) {
      result.unanswered.push(url)
      return new Response('null', { status: 404 })
    }
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  return result
}

/** The body for a URL, or undefined when this fixture does not answer it. */
export function bodyFor(url: string): unknown {
  if (url in BODIES) return BODIES[url]
  const path = url.split('?')[0]
  if (path in ARRAYS) return ARRAYS[path]
  if (path in BY_PATH) return BY_PATH[path]
  if (path in BODIES) return BODIES[path]
  return undefined
}

/** Every URL this fixture answers — for a coverage census to compare against. */
export function answeredUrls(): string[] {
  return [...new Set([...Object.keys(BODIES), ...Object.keys(BY_PATH), ...Object.keys(ARRAYS)])].sort()
}

/**
 * Wait until nothing is in flight, so a census reads the SCREEN rather than its spinner.
 *
 * ⚠ THIS IS THE THIRD BLINDNESS, AND W1.1.17b DOES NOT NAME IT. Every per-address sweep in this
 * repo awaits `findByRole('navigation')` — the SIDEBAR, which renders immediately and is part of
 * the shell — and then counts. No query has resolved at that point, so the census measures each
 * screen's LOADING state. Measured while migrating the first sweep: swapping the 404 fixture for a
 * populated one changed exactly ONE row, because the sweep was never looking at data either way.
 * A populated fixture without this is a no-op dressed as a repair.
 *
 * It waits on the query client rather than sleeping a fixed number of milliseconds: a sleep is a
 * guess that gets slower to stay safe and still races on a loaded machine.
 */
export async function settleQueries(
  client: { isFetching: () => number },
  waitFor: (cb: () => void) => Promise<unknown>,
): Promise<void> {
  await waitFor(() => {
    if (client.isFetching() !== 0) throw new Error('still fetching')
  })
  // ⚠ NO EXTRA TIMER TURN HERE, AND THAT IS A MEASURED CHOICE RATHER THAN AN OMISSION. The first
  // version ended with `await new Promise((r) => setTimeout(r, 0))` to let a component commit off
  // the resolved query, and timerCleanup.test.tsx refused it: that sweep looks for a cleanup
  // RETURNED to React (`return () => clearTimeout(...)`), which a module with no component cannot
  // write, so clearing the handle inline did not satisfy it either. Dressing the code up to match
  // a matcher would have been the wrong repair. Measured instead: `waitFor` already retries inside
  // `act`, so by the time its condition holds the commit has happened and the extra turn changed
  // no assertion in any migrated sweep.
}
