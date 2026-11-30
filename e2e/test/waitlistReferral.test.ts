import { describe, expect, it } from 'vitest'
import { referralVerdict, type Seen } from '../src/waitlistReferral.ts'

// B45.44 — the referral link's oracle: one referral for the referrer, under the code their link carries, none for the friend.

const referrer = 'referrer-41-mhx3k2ab@e2e.talyvor.test'
const friend = 'friend-41-mhx3k2ab@e2e.talyvor.test'
const seen: Seen = { referrer, friend, joins: [{ status: 200, ref_code: 'q7rt2kzmwa' }, { status: 200, ref_code: 'b4cdxypl5e' }],
  link: 'https://app.talyvor.com/marketing?ref=q7rt2kzmwa',
  rows: [{ email: referrer, ref_code: 'q7rt2kzmwa', referrals: 1 }, { email: friend, ref_code: 'b4cdxypl5e', referrals: 0 }] }

describe('the referral link oracle (B45.44)', () => {
  it("passes one row each, the link's code counting one referral and the friend's own counting none", () => {
    expect(referralVerdict(seen).pass).toBe(true)
  })

  it('fails a referral that counts for nobody, twice, or a code that holds its address', () => {
    expect(referralVerdict({ ...seen, rows: [{ ...seen.rows[0], referrals: 0 }, seen.rows[1]] }).detail).toContain('counts 0 referrals for the referrer, not 1')
    expect(referralVerdict({ ...seen, rows: [{ ...seen.rows[0], referrals: 2 }, seen.rows[1]] }).detail).toContain('counts 2 referrals for the referrer, not 1')
    expect(referralVerdict({ ...seen, rows: [...seen.rows, seen.rows[1]] }).detail).toContain('Lens holds 2 rows for the friend, not 1')
    expect(referralVerdict({ ...seen, rows: [seen.rows[0], { ...seen.rows[1], ref_code: 'friendxyz2' }] }).detail).toContain('holds "friend" from its address')
  })
})
