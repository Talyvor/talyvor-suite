import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { cardMerchantCategories } from '../src/cardMerchantCategories.ts'
import { LensClient } from '../src/lens.ts'
import type { ScenarioCtx, Verdict } from '../src/scenarios.ts'

// B28.48 — card-merchant-categories against the stub Lens, whose card desk judges a charge by its agent's merchant categories
// as Lens B61.43 does (selftest/stub-payees.ts): it passes on a Lens that declines a blocked category, and FAILs on one that
// approves it.

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })
}

let stub: ChildProcess | undefined
afterEach(() => {
  stub?.kill()
  stub = undefined
})

async function runOnStub(broken: string): Promise<Verdict> {
  const port = await freePort()
  stub = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('../selftest/stub-lens.ts', import.meta.url).pathname], {
    env: { ...process.env, STUB_PORT: String(port), LENS_SYNTHETIC_KEY: 'card-merchant-categories', STUB_BREAK: broken },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((resolve, reject) => {
    stub?.stdout?.on('data', (b: Buffer) => /stub lens on/.test(b.toString()) && resolve())
    stub?.on('exit', (code) => reject(new Error(`the stub exited ${code}`)))
  })
  const lens = new LensClient(`http://127.0.0.1:${port}`, 'card-merchant-categories')
  const [user] = await lens.createUsers(1)
  return cardMerchantCategories().run({ app: { user }, env: { lens }, evidence: [] } as unknown as ScenarioCtx)
}

describe('card-merchant-categories (B28.48)', () => {
  it('passes on a Lens whose blocked category declines the charge and writes zero postings', async () => {
    const verdict = await runOnStub('')
    expect(verdict).toMatchObject({ pass: true })
    expect(verdict.detail).toMatch(/bet365 card was declined once gambling was blocked \("bet365 \(merchant category 7995\) is outside the agent's merchants and categories"\), zero postings, the account at 6000 minor; its Tesco card paid, one card_charge of 500, the account 6000 → 6500$/)
  })

  it('FAILs on a Lens that approves a charge in a blocked category', async () => {
    const verdict = await runOnStub('merchant-category-ignored')
    expect(verdict).toMatchObject({ pass: false })
    expect(verdict.detail).toMatch(/a charge at bet365 on a card whose agent's rules block gambling must be declined/)
  })

  it("names B28.322, Lens's side of B28.48, so the B28 report counts it as tested", () => {
    expect(cardMerchantCategories().items).toContain('B28.322')
  })
})
