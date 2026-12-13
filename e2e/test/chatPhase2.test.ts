import { describe, expect, it } from 'vitest'
import { inviteLinkRun, personChatRun, personSendRun } from '../src/chatPhase2.ts'
import type { Evidence, ScenarioCtx } from '../src/scenarios.ts'
import { fakeLens } from './fakeChat.ts'

// B68.36 — the three Phase 2 scenarios against a Lens kept in memory and devices that stand in for native/mls: each
// passes on a Lens that keeps ciphertext, delivers, posts the payment on both sides and lets a link join once, and
// FAILs on the defect planted in it.

const ctx = () => ({ evidence: [] as Evidence[] }) as unknown as ScenarioCtx

describe('B68.36 Talyvor Chat Phase 2 scenarios', () => {
  it('person-chat passes when Lens delivers ciphertext and the photo opens', async () => {
    const v = await personChatRun(ctx(), fakeLens(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['plaintext', /ciphertext only/],
    ['message-lost', /must open/],
    ['photo-altered', /byte for byte/],
  ] as const)('person-chat FAILs on %s', async (defect, why) => {
    const v = await personChatRun(ctx(), fakeLens(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })

  it('person-send passes when the payment is one line on each side, and FAILs when the payee has none', async () => {
    const ok = await personSendRun(ctx(), fakeLens(''))
    expect(ok, ok.detail).toMatchObject({ pass: true })
    const v = await personSendRun(ctx(), fakeLens('pay-unposted'))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/\+150/)
  })

  it('invite-link passes when a link joins once, and FAILs when it joins twice', async () => {
    const ok = await inviteLinkRun(ctx(), fakeLens(''))
    expect(ok, ok.detail).toMatchObject({ pass: true })
    const v = await inviteLinkRun(ctx(), fakeLens('invite-twice'))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(/joins once/)
  })
})
