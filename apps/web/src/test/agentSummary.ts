// B61.143 — an agent's page reads GET /api/agents/{id}/summary (B57.12): what a test's mock BFF answers for an agent
// it keeps, with nothing spent, nothing waiting, no card and no accounts unless the test says otherwise.
export function agentSummaryOf(agent: Record<string, unknown>, over: Record<string, unknown> = {}) {
  return {
    as_of: '2026-10-22T09:30:00Z',
    agent,
    made_at: String(agent.created_at ?? '2026-10-01T09:00:00Z'),
    owner_user_id: String(agent.owner_user_id ?? ''),
    safe_to_spend: [],
    month: { start: '2026-10-01T00:00:00Z', end: '2026-11-01T00:00:00Z', spent_ulxc: 0, forecast_ulxc: 0, runs_out_at: null, runs_out_on: null, monthly_limit_ulxc: 0 },
    approvals: [],
    statement: [],
    statement_time_zone: 'UTC',
    rules: { version: 1, saved_at: '2026-10-01T09:00:00Z' },
    card: { status: 'none', last_declined: null },
    currency_accounts: [],
    ...over,
  }
}
