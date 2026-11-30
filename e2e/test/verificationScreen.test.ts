import { describe, expect, it } from 'vitest'
import { type VerificationScreenRead, verificationScreenFaults } from '../src/verificationScreen.ts'

// B17.486 — the Verification screen as B61.20 and B57.173 draw it, read after a Business passed every check on the Test
// provider: the scenario passes on it, and FAILs when a Test pass counts live (STUB_BREAK=test-pass-live) or payments_out
// is listed as needing L0 (STUB_BREAK=level-needed-wrong).
// B17.591 — since B61.140 a workspace that accepted no terms is confirmed but not open: its terms are the steps left.

const confirmed = (): VerificationScreenRead => ({
  steps: {
    contact: 'Email and phone Passed in Sandbox',
    person: 'Who you are Passed in Sandbox',
    company: 'Your company Passed in Sandbox',
  },
  checks: [
    'Your company Passed in Sandbox 18 Nov, 22:40 Reference for support test_kyb_3c1f',
    'Who you are · Nightly Screen Owner Passed in Sandbox 18 Nov, 22:40 Reference for support test_kyc_1eb2',
    'Email and phone Passed in Sandbox 18 Nov, 22:40 Reference for support test_kyc_f092',
  ],
  needs: {
    L0: { state: 'Reached for live money', capabilities: ['talyvor_spend', 'marketplace_buy'] },
    L2: { state: 'Reached in Sandbox', capabilities: ['payments_out', 'cards'] },
    L3: { state: 'Reached in Sandbox', capabilities: ['b2b_credit'] },
  },
  status: {
    text: 'You’re confirmed. Before you can move money Accept the terms for Accounts in pounds, euros, dollars and USDC Accept the terms for Payments out',
    steps: ['/settings/terms?capability=currency_accounts', '/settings/terms?capability=payments_out'],
  },
  body: 'Verification Confirm who you are You’re confirmed. Before you can move money',
})

describe('verification-screen (B17.486)', () => {
  it('passes on the screen once a Business passed every check in Sandbox', () => {
    expect(verificationScreenFaults(confirmed())).toBeUndefined()
  })

  it('FAILs when a Test pass counts for live money', () => {
    const read = confirmed()
    read.needs.L2.state = 'Reached for live money'
    expect(verificationScreenFaults(read)).toBe('the L2 card says "Reached for live money", not "Reached in Sandbox": a Test pass must not count for live money')
  })

  it('FAILs when payments_out is listed as needing L0', () => {
    const read = confirmed()
    read.needs.L2.capabilities = ['cards']
    read.needs.L0.capabilities.push('payments_out')
    expect(verificationScreenFaults(read)).toBe('the screen lists payments_out under L0; its live money needs L2')
  })

  it('FAILs when a check on the record shows no reference for support', () => {
    const read = confirmed()
    read.checks[1] = 'Who you are · Nightly Screen Owner Passed in Sandbox 18 Nov, 22:40'
    expect(verificationScreenFaults(read)).toMatch(/^the L2 check on the record shows no reference for support/)
  })

  it('FAILs when the screen never says the owner is confirmed', () => {
    const read = confirmed()
    read.status = { text: '', steps: [] }
    expect(verificationScreenFaults(read)).toBe('after "Confirm who I am" the screen says "", not "You’re confirmed."')
  })

  it('FAILs when the account is called open with no terms accepted', () => {
    const read = confirmed()
    read.status = { text: 'You’re confirmed. Your account is open.', steps: [] }
    expect(verificationScreenFaults(read)).toBe('the screen says "Your account is open." while the workspace has accepted no terms')
  })

  it('FAILs when payments_out\'s terms are not among the steps left', () => {
    const read = confirmed()
    read.status.steps = ['/settings/terms?capability=currency_accounts']
    expect(verificationScreenFaults(read)).toMatch(/^after "You’re confirmed." the screen lists no step to accept payments_out's terms/)
  })
})
