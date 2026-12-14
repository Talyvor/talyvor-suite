import { act, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EXPIRED, SignInWithTalyvor, WAIT_EVERY_MS, signInCodeText } from './SignInWithTalyvor'

// B68.89 — the page a site sends the browser to. The request id and the wait token come from the fragment alone and
// never ride in an address the page asks for; the page goes back to the site only once Lens says approved or refused.

const REQUEST = 'sir_AAAAAAAAAAAAAAAAAAAAAA'
const WAIT = 'siw_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

/** The BFF answering each wait in turn with the next of answers; every request the page made, with its address. */
function mockWait(answers: Array<[number, unknown]>) {
  const asked: Array<{ url: string; method: string; body: string; credentials?: RequestCredentials }> = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    asked.push({ url: String(input), method: init?.method ?? 'GET', body: String(init?.body ?? ''), credentials: init?.credentials })
    const [status, body] = answers[Math.min(asked.length - 1, answers.length - 1)]
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  })
  return asked
}

async function tick(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

describe('Sign in with Talyvor page', () => {
  it('reads both values from the fragment only, and never puts them in an address it asks for', async () => {
    window.history.replaceState(null, '', `/sign-in-with-talyvor?request=sir_FROMQUERY000000000000&wait=siw_FROMQUERY00000000000#request=${REQUEST}&wait=${WAIT}`)
    const asked = mockWait([[200, { status: 'waiting' }]])
    const go = vi.fn()
    render(<SignInWithTalyvor go={go} />)
    await tick()
    await tick(WAIT_EVERY_MS)
    await tick(WAIT_EVERY_MS)

    expect(asked.length).toBe(3)
    for (const a of asked) {
      expect(a.url).toBe('/api/public/signin/wait')
      expect(a.url).not.toContain(REQUEST)
      expect(a.url).not.toContain(WAIT)
      expect(a.method).toBe('POST')
      expect(a.credentials).toBe('omit')
      expect(JSON.parse(a.body)).toEqual({ request_id: REQUEST, wait: WAIT })
    }
    expect(screen.getByRole('img', { name: 'The code your phone scans to sign in' })).toBeInTheDocument()
    expect(signInCodeText(REQUEST)).toBe(`talyvor-sign-in-v1:${REQUEST}`)
    expect(screen.getByText('Scan with Talyvor on your phone')).toBeInTheDocument()
    expect(go).not.toHaveBeenCalled()
  })

  it('asks nothing and says it has expired when the fragment has no request', async () => {
    window.history.replaceState(null, '', `/sign-in-with-talyvor?request=${REQUEST}&wait=${WAIT}`)
    const asked = mockWait([[200, { status: 'approved', redirect_to: 'https://shop.test/cb?code=c' }]])
    const go = vi.fn()
    render(<SignInWithTalyvor go={go} />)
    await tick(WAIT_EVERY_MS)
    expect(asked).toEqual([])
    expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED)
    expect(go).not.toHaveBeenCalled()
  })

  it.each(['approved', 'refused'])('goes to redirect_to once the person has %s, and asks no more', async (status) => {
    window.history.replaceState(null, '', `/sign-in-with-talyvor#request=${REQUEST}&wait=${WAIT}`)
    const to = `https://shop.test/cb?${status === 'approved' ? 'code=c1' : 'error=access_denied'}&state=s1`
    const asked = mockWait([
      [200, { status: 'waiting' }],
      [200, { status, redirect_to: to }],
    ])
    const go = vi.fn()
    render(<SignInWithTalyvor go={go} />)
    await tick()
    expect(go).not.toHaveBeenCalled()
    await tick(WAIT_EVERY_MS)
    expect(go).toHaveBeenCalledTimes(1)
    expect(go).toHaveBeenCalledWith(to)
    await tick(WAIT_EVERY_MS * 3)
    expect(asked.length).toBe(2)
  })

  it.each<[string, number, unknown]>([
    ['expired', 200, { status: 'expired', redirect_to: 'https://shop.test/cb' }],
    ['done', 200, { status: 'done' }],
    ['gone', 410, { error: 'this sign-in was used or has expired' }],
    ['unknown', 404, { error: 'no such sign-in' }],
    ['not an address', 200, { status: 'approved', redirect_to: 'javascript:alert(1)' }],
  ])('never follows anything once the sign-in is %s, and says it has expired', async (_, code, body) => {
    window.history.replaceState(null, '', `/sign-in-with-talyvor#request=${REQUEST}&wait=${WAIT}`)
    mockWait([[code, body]])
    const go = vi.fn()
    render(<SignInWithTalyvor go={go} />)
    await tick()
    expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED)
    expect(go).not.toHaveBeenCalled()
  })

  it('is drawn as the sign-in page: the logo, and Privacy and Terms on the card (B57.282)', async () => {
    window.history.replaceState(null, '', `/sign-in-with-talyvor#request=${REQUEST}&wait=${WAIT}`)
    mockWait([[200, { status: 'waiting' }]])
    render(<SignInWithTalyvor go={vi.fn()} />)
    await tick()
    const page = screen.getByTestId('sign-in-with-talyvor')
    expect(within(page).getByRole('link', { name: 'Talyvor website' })).toHaveAttribute('href', '/marketing')
    expect(within(page).getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy')
    expect(within(page).getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms')
    expect(screen.getByRole('main')).toContainElement(page)
  })
})
