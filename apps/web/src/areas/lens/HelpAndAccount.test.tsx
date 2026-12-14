import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'

// B59.28 — Settings' Help and complaints, Close this account and Your data, on a BFF that answers as Lens B59.27 does:
// each form sends its kind and message only, a complaint shows its reference, closing an account that holds money is
// refused naming each balance, a finished export downloads, and every signed-in page and both legal pages link to them.

const at = '2026-11-12T09:00:00Z'
const req = (p: Record<string, unknown>) => ({ id: 1, kind: 'support', state: 'received', reference: '', message: '', answer: '', filed_at: at, updated_at: at, ...p })

function mockBff(start: unknown[] = [], closure?: { balances: Record<string, number> }, readLags = false) {
  const posts: unknown[] = []
  let requests = start
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
    if (url !== '/api/workspace/requests') return new Response('null', { status: 404 })
    if (init?.method !== 'POST') return json({ requests: readLags ? start : requests })
    const body = JSON.parse(String(init.body)) as { kind: string; message: string }
    posts.push(body)
    if (body.kind === 'account_closure' && closure) {
      return json({ error: 'support: the account still holds money', code: 'balances_not_empty', balances: closure.balances }, 409)
    }
    const filed = req({ id: requests.length + 1, kind: body.kind, message: body.message, reference: body.kind === 'complaint' ? 'C-ABCD-EFGH' : '' })
    requests = [filed, ...requests]
    return json(filed, 201)
  })
  return posts
}

function open(path: string) {
  window.history.pushState({}, '', path)
  render(<App />)
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
})

describe('help and complaints, closing the account, your data (B59.28)', () => {
  it('sends a complaint with its message only and shows its reference', async () => {
    const posts = mockBff()
    open('/settings/help')
    fireEvent.change(await screen.findByLabelText('What is it?'), { target: { value: 'complaint' } })
    fireEvent.change(screen.getByLabelText('Your message'), { target: { value: 'A card payment was taken twice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send complaint' }))

    await waitFor(() => expect(screen.getByTestId('request-1').textContent).toContain('Reference C-ABCD-EFGH'))
    expect(posts).toEqual([{ kind: 'complaint', message: 'A card payment was taken twice' }])
    expect((await screen.findByRole('status')).textContent).toContain('Its reference is C-ABCD-EFGH.')
  })

  it('lists what was sent with its state and Talyvor’s answer', async () => {
    mockBff([req({ id: 3, kind: 'support', state: 'done', message: 'How do I add an agent?', answer: 'From Agents, press New agent.' })])
    open('/settings/help')
    const row = await screen.findByTestId('request-3')
    expect(row.textContent).toContain('Question or problem')
    expect(row.textContent).toContain('Done')
    expect(row.textContent).toContain('Talyvor’s answer: From Agents, press New agent.')
  })

  it('refuses to close an account that holds money, naming each balance', async () => {
    const posts = mockBff([], { balances: { GBP: 1250, USDC: 3_000_000 } })
    open('/settings/close')
    fireEvent.click(await screen.findByRole('button', { name: 'Ask to close this account' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent?.replace(/\u00a0/g, ' ')).toBe('This account still holds £12.50, 3.00 USDC. Move the money out, then ask again.')
    expect(posts).toEqual([{ kind: 'account_closure', message: '' }])
  })

  // B52.38 — deleting the account asks for the email typed back, shows Lens's refusal in its words, and on success
  // re-reads who is signed in, so the sign-in page takes over.
  it('deletes your account once your email is typed back', async () => {
    const deletes: unknown[] = []
    let mes = 0
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
      if (url === '/auth/me') {
        mes++
        return json({ mode: 'disabled', authenticated: false, user: { sub: 'sub-ada', email: 'ada@example.com' } })
      }
      if (url === '/auth/account/delete') {
        deletes.push(JSON.parse(String(init?.body)))
        return deletes.length === 1
          ? json({ error: 'your account still holds £12.50, so it can’t be deleted yet. Move the money out and finish or cancel what is open, then try again.' }, 409)
          : new Response(null, { status: 204 })
      }
      if (url === '/api/workspace/requests') return json({ requests: [] })
      return new Response('null', { status: 404 })
    })
    open('/settings/close')
    fireEvent.click(await screen.findByRole('button', { name: 'Delete your account' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' })
    const yes = within(dialog).getByRole('button', { name: 'Yes, delete my account' }) as HTMLButtonElement
    fireEvent.change(within(dialog).getByLabelText('Type ada@example.com to confirm'), { target: { value: 'ada@example' } })
    expect(yes.disabled).toBe(true)
    fireEvent.change(within(dialog).getByLabelText('Type ada@example.com to confirm'), { target: { value: 'ada@example.com' } })
    fireEvent.click(yes)

    expect((await within(dialog).findByRole('alert')).textContent).toContain('still holds £12.50')
    const before = mes
    fireEvent.click(yes)
    await waitFor(() => expect(mes).toBeGreaterThan(before))
    expect(deletes).toEqual([{ confirm: 'ada@example.com' }, { confirm: 'ada@example.com' }])
  })

  // B57.209 — the dialog as Pocket Live's close-account sheet: the lead line ends "can’t be undone", and Keep my account,
  // drawn first, closes it having asked nothing.
  it('keeps your account when Keep my account is pressed', async () => {
    const deletes: unknown[] = []
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: { sub: 'sub-ada', email: 'ada@example.com' } })
      if (url === '/auth/account/delete') deletes.push(url)
      if (url === '/api/workspace/requests') return json({ requests: [] })
      return new Response('null', { status: 404 })
    })
    open('/settings/close')
    const card = await screen.findByRole('region', { name: 'Delete your account' })
    fireEvent.click(within(card).getByRole('button', { name: 'Delete your account' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' })
    expect(dialog.textContent).toContain('This can’t be undone.')
    const [keep, yes] = within(dialog).getAllByRole('button', { name: /account/ })
    expect([keep.textContent, yes.textContent]).toEqual(['Keep my account', 'Yes, delete my account'])
    fireEvent.click(keep)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete your account?' })).toBeNull())
    expect(deletes).toEqual([])
  })

  it('asks for a copy of the data and downloads it once it is done', async () => {
    const posts = mockBff([req({ id: 5, kind: 'data_export', state: 'done' }), req({ id: 4, kind: 'data_deletion', state: 'in_progress' })])
    open('/settings/data')
    const done = await screen.findByTestId('request-5')
    expect(within(done).getByRole('link', { name: 'Download your data' }).getAttribute('href')).toBe('/api/workspace/requests/5/export')
    expect(within(screen.getByTestId('request-4')).queryByRole('link')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Ask for a copy' }))
    await waitFor(() => expect(posts).toEqual([{ kind: 'data_export', message: '' }]))
  })

  // B17.499 — the copy asked for is listed from Lens's answer to the ask, even while a read of the list does not show it yet.
  it('lists a copy asked for as A copy of your data, Received, before a read shows it', async () => {
    mockBff([], undefined, true)
    open('/settings/data')
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a copy' }))
    const row = await screen.findByTestId('request-1')
    expect(row.textContent).toContain('A copy of your data')
    expect(row.textContent).toContain('Received')
  })

  // B17.524 — the page's first read of the list is still out when the ask is answered; that read, sent before the ask,
  // lands after it and must not take the copy off the page.
  it('keeps a copy asked for while the first read of the list is still out', async () => {
    let answerRead: (r: Response) => void = () => {}
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
      if (url === '/auth/me') return json({ mode: 'disabled', authenticated: false, user: null })
      if (url !== '/api/workspace/requests') return new Response('null', { status: 404 })
      if (init?.method === 'POST') return json(req({ id: 81, kind: 'data_export' }), 201)
      return new Promise<Response>((resolve) => (answerRead = resolve))
    })
    open('/settings/data')
    await screen.findByText('Reading…')
    fireEvent.click(screen.getByRole('button', { name: 'Ask for a copy' }))
    await screen.findByTestId('request-81')
    answerRead(new Response(JSON.stringify({ requests: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await new Promise((r) => setTimeout(r, 50))
    const row = screen.getByTestId('request-81')
    expect(row.textContent).toContain('A copy of your data')
    expect(row.textContent).toContain('Received')
  })

  // B57.139 — drawn as Pocket's w-card: the crumb back to Settings, the page's heading and its line, then what was
  // sent in the wide column with the form beside it.
  it('draws each page as w-card: crumb, heading, then what was sent before the form', async () => {
    for (const [path, heading, button] of [
      ['/settings/help', 'Ask us something, or make a complaint', 'Send'],
      ['/settings/close', 'What must be empty first, and asking to close', 'Ask to close this account'],
      ['/settings/data', 'A copy of your data, or ask for it to be deleted', 'Ask for a copy'],
    ]) {
      mockBff()
      open(path)
      const crumb = await screen.findByRole('navigation', { name: 'Breadcrumb' })
      expect(within(crumb).getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/settings')
      expect(screen.getByRole('heading', { level: 2, name: heading })).toBeTruthy()
      const sent = await screen.findByTestId('sent-requests')
      const form = screen.getByRole('button', { name: button })
      expect(sent.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      cleanup()
      vi.restoreAllMocks()
      queryClient.clear()
    }
  })

  it('says what deleting your data does in the privacy notice’s words', async () => {
    mockBff()
    open('/settings/data')
    const del = (await screen.findByRole('heading', { level: 3, name: 'Delete your data' })).parentElement
    expect(del?.textContent).toContain('Ask, and we delete it.')
  })

  it('links all three from the foot of a signed-in page and from both legal pages', async () => {
    mockBff()
    for (const path of ['/agents', '/privacy', '/terms']) {
      open(path)
      const nav = await screen.findByRole('navigation', { name: 'Help and your account' })
      expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
        ['Help and complaints', '/settings/help'],
        ['Close this account', '/settings/close'],
        ['Your data', '/settings/data'],
      ])
      cleanup()
      queryClient.clear()
    }
  })
})
