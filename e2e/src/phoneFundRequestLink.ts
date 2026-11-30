// B17.602 — approve a fund request from its link, on the phone (talyvor-mobile B28.475, the phone side of B28.471), once a run, on
// a workspace of its own, in the phone app's web export (phoneJourneys.ts openPhone, E2E_MOBILE_SRC). The run is fund-request-link's
// own (fundRequestLink.ts): the owner's SDK asks twice on its key to fund an agent, gets two links with nothing funded, and the key
// approving its own request is refused 403. On the phone, the owner first turns on this phone's key in Approvals (the phone approves
// only signed, B50.10). The first link, /agents/<agent>?fund_request=<request>, opens the phone's sheet "Add money to <agent>" over
// the agent's page, naming the owner's key as who asked; Approve with Face ID reads the request's challenge, signs it and sends
// POST /api/fund-requests/{id}/approve, and the agent's statement holds exactly one fund line under the request's key. Opened again,
// the link says it was approved. Decline on the second link moves nothing. Where Lens refuses the phone's test key (production)
// it SKIPs, as the phone journeys do; a run without the phone is a SKIP.

import { fundRequestLink, type OpenLink, type SheetSeen } from './fundRequestLink.ts'
import { openPhone, type Phone, type Sent, sentWords, TEST_KEY_REFUSED, turnOnPhoneKey } from './phoneJourneys.ts'
import { CannotTest, type Scenario } from './scenarios.ts'

const TIMEOUT_MS = 30_000

/** What the sheet reads when the phone draws no fund request's sheet over the agent's page: the feature is not there. */
export const NO_SHEET = 'the phone drew no fund request sheet (fund-request.tsx FundRequestSheet) at the link'

/** The first request after the phone's first `from` that is method to path, once the BFF has answered it. */
async function sentAfter(phone: Phone, from: number, method: string, path: string): Promise<Sent | undefined> {
  const until = Date.now() + TIMEOUT_MS
  while (Date.now() < until) {
    const s = phone.sent.slice(from).find((x) => x.method === method && x.path === path)
    if (s !== undefined) return s
    await phone.page.waitForTimeout(250)
  }
  return undefined
}

/** The link opened on a phone already open, whose key is `key` (turnOnPhoneKey's answer): the sheet, pressed as asked. */
export function onPhone(phone: Phone, key: { device?: string; refused?: string }): OpenLink {
  return async (ctx, link, agentName, press): Promise<SheetSeen> => {
    const { page } = phone
    await phone.open(link)
    // The development export's own warning toast (#error-overlay) sits over the sheet's bottom button; a phone never draws it.
    await page.addStyleTag({ content: '#error-overlay { display: none !important; }' })
    const sheet = page.getByTestId('fund-request').filter({ hasText: `Add money to ${agentName}` })
    // Read once who asked is named, or how it was decided.
    const read = await sheet.getByText(/Your key “|Approved by|Declined by/).first().waitFor({ timeout: TIMEOUT_MS }).then(() => true, () => false)
    if (!read) return { text: NO_SHEET }
    const text = (await sheet.innerText()).replace(/\s+/g, ' ').trim()
    if (press === undefined) return { text }
    if (press === 'Approve' && key.device === undefined) {
      const refused = key.refused ?? ''
      if (TEST_KEY_REFUSED.test(refused)) {
        throw new CannotTest(`ran: the sheet at ${link} read "${text.slice(0, 160)}". SKIPPED: Approve with Face ID, as Lens refuses the phone's test key ` +
          `(${refused.slice(0, 160)}) — it needs LENS_DEVICE_TEST_ATTESTATION=true in lens.env`)
      }
      return { text, status: 0, body: `turning on this phone's key failed: ${refused}` }
    }
    const id = new URL(link, 'http://phone').searchParams.get('fund_request') ?? ''
    const path = `/api/fund-requests/${id}/${press === 'Approve' ? 'approve' : 'decline'}`
    const from = phone.sent.length
    const button = press === 'Approve' ? sheet.getByRole('button', { name: /^Approve with (Face ID|your fingerprint)$/ }) : sheet.getByRole('button', { name: 'Decline', exact: true })
    const shown = await button.first().waitFor({ timeout: TIMEOUT_MS }).then(() => true, () => false)
    if (!shown) return { text, status: 0, body: `the sheet at ${link} offers no ${press}` }
    await button.first().click()
    const s = await sentAfter(phone, from, 'POST', path)
    ctx.evidence.push({ note: `the phone presses ${press} on ${link}`, answer: sentWords(phone.sent.slice(from)) })
    if (s === undefined) return { text, status: 0, body: `${press} sent no POST ${path}; the phone sent ${sentWords(phone.sent.slice(from))}` }
    return { text, status: s.status, body: s.answer.slice(0, 300) }
  }
}

/** `open` stands in for the phone (the unit test's Lens); without it the run opens the phone and turns on its key. */
export function phoneFundRequestLink(open?: OpenLink): Scenario {
  const web = fundRequestLink(open)
  return {
    ...web,
    id: 'phone-fund-request-link',
    items: ['B28.475', 'B17.602'],
    title: "on the phone, the owner's SDK asks on its key to fund an agent and gets an approval link, nothing moved and the key refused when it approves; " +
      "the link opens the phone's sheet over the agent's page and Approve with Face ID, signed by the phone's key, puts one fund line on the agent's " +
      'statement under the request\'s key; a second request declined from its link on the phone moves nothing',
    run: async (ctx) => {
      if (open !== undefined) return web.run(ctx)
      const phone = await openPhone(ctx)
      try {
        const key = await turnOnPhoneKey(phone)
        ctx.evidence.push({ note: "Approvals' Turn on, on the phone", answer: key.device ?? key.refused ?? '' })
        return await fundRequestLink(onPhone(phone, key)).run(ctx)
      } finally {
        await phone.close()
      }
    },
  }
}
