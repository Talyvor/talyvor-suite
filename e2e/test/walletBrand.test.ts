import { describe, expect, it } from 'vitest'
import type { ScenarioCtx } from '../src/scenarios.ts'
import { walletBrand } from '../src/tour.ts'

// B17.610 — the wallet screens as the browser reads them: each path's filled actions, in the page's order, with the
// cards, amounts and approvals that already pass. Pay's round button has no words, only its aria-label, so the page
// names it by that (the 1 Dec nightly read it as an empty string).
function screens(filled: Record<string, string[]>) {
  return async (path: string) => {
    const evaluated = { calls: 0 }
    return {
      locator: () => ({ filter: () => ({ waitFor: async () => undefined }), first: () => ({ waitFor: async () => undefined }) }),
      waitForLoadState: async () => undefined,
      waitForFunction: async () => undefined,
      waitForTimeout: async () => undefined,
      // The first evaluate sets the dark theme; the second reads the page.
      evaluate: async () =>
        evaluated.calls++ === 0
          ? undefined
          : { actions: filled[path] ?? [], cards: 1, offPlane: [], amounts: 0, notFigure: [], waiting: 0, reviewed: 0, unread: undefined },
      url: () => `http://app${path}`,
      close: async () => undefined,
    }
  }
}

const ctx = (filled: Record<string, string[]>) =>
  ({ app: { tab: screens(filled), user: {} }, env: { lens: { agentApprovals: async () => [] } }, evidence: [] }) as unknown as ScenarioCtx

describe('wallet-brand (B17.610)', () => {
  it('passes Chats with the chat design’s New and Pay in ink beside the agents list’s New agent', async () => {
    const chats = ['New', 'Pay', 'New agent']
    const result = await walletBrand().run(ctx({ '/chats?filter=agents': chats, '/chats': chats, '/statements': [] }))
    expect(result).toMatchObject({ pass: true })
  })

  it('fails a Chats that fills a fourth action, and Statements that fills any', async () => {
    const result = await walletBrand().run(
      ctx({ '/chats?filter=agents': ['New', 'Pay', 'New agent'], '/chats': ['New', 'Pay', 'New agent', 'Approve'], '/statements': ['Download'] }),
    )
    expect(result).toMatchObject({ pass: false })
    expect(result.detail).toContain('/chats fills [New, Pay, New agent, Approve] in the accent; want [New, Pay, New agent]')
    expect(result.detail).toContain('/statements fills [Download] in the accent; want nothing')
    expect(result.detail).not.toContain('/chats?filter=agents')
  })
})
