import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../../App'
import { populatedBff, settleQueries } from '../../../populatedBff'
import { chatDevice } from './PeopleChats'
import type { ChatDevice } from './chatApi'

// B68.63 — Settings' chat card of three rows, and its two new panels: Open on another computer (the code with its
// countdown, refreshed when it runs out, and the linked computers with a Remove that unlinks at once) and My code.

const computer = (id: string, name: string, added_at: string, kind: 'web' | 'app' = 'web'): ChatDevice => ({
  id,
  name,
  kind,
  signature_key: `key_${id}`,
  credential: 'cred',
  added_at,
  key_packages_held: 3,
  has_last_resort: true,
})

const lens = { linked: false, devices: [] as ChatDevice[], revoked: [] as string[] }

async function open(address: string) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  populatedBff((impl) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown, init?: RequestInit) => {
      const url = String(input)
      const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      if (url === '/api/chat/devices') return json({ version: 1, devices: lens.devices.filter((d) => !d.revoked_at) })
      const revoke = url.match(/^\/api\/chat\/devices\/([^/]+)\/revoke$/)
      if (revoke && init?.method === 'POST') {
        lens.revoked.push(revoke[1])
        lens.devices = lens.devices.map((d) => (d.id === revoke[1] ? { ...d, revoked_at: new Date().toISOString() } : d))
        return json({ version: 2 })
      }
      return impl(input)
    }) as never),
  )
  window.history.pushState({}, '', address)
  render(<App />)
  await settleQueries(queryClient, waitFor)
}

/** A pairing as Lens gives it, lasting ms by Lens's clock. */
const pairing = (id: string, ms: number) => {
  const asked = Date.parse('2026-12-14T10:00:00Z')
  return { pairing_id: id, signature_key: `k_${id}`, device: 'Mac, Safari', where: '', asked_at: new Date(asked).toISOString(), expires_at: new Date(asked + ms).toISOString(), status: 'waiting' as const }
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', {})
  lens.linked = false
  lens.revoked = []
  lens.devices = [computer('dev_phone', 'iPhone', '2026-12-01T09:00:00Z', 'app'), computer('dev_old', 'Windows, Edge', '2026-12-02T09:00:00Z'), computer('dev_here', 'MacBook, Safari', '2026-12-10T09:00:00Z')]
  vi.spyOn(chatDevice, 'isLinked').mockImplementation(async () => lens.linked)
  vi.spyOn(chatDevice, 'thisDevice').mockImplementation(async () => (lens.linked ? 'dev_here' : null))
  vi.spyOn(chatDevice, 'checkLink').mockResolvedValue('waiting')
  vi.spyOn(chatDevice, 'startLink').mockResolvedValue(pairing('wp_1', 120_000))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe('Settings’ chat card and its panels (B68.63)', () => {
  it('is one card of three rows: My code, Who can read what, Open on another computer', async () => {
    await open('/settings')
    const card = await screen.findByRole('navigation', { name: 'Chats' })
    expect(within(card).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['My codePeople scan it to add you or pay you', '/settings/my-code'],
      ['Who can read whatChats, calls, payments, agents', '/settings/privacy'],
      ['Open on another computerScan a code with your phone', '/settings/another-computer'],
    ])
    fireEvent.click(within(card).getByRole('link', { name: /^Open on another computer/ }))
    const panel = await screen.findByRole('dialog', { name: 'Open on another computer' })
    expect(await within(panel).findByRole('img', { name: 'The code your phone scans to link this computer' })).toBeTruthy()
    expect(within(panel).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['1Open Talyvor on your phone', '2Press Scan on the chat list', '3Point it at this code and say yes'])
    expect(within(panel).getByTestId('link-code-left').textContent).toBe('A new code in 2:00')
  })

  it('shows a new code when the countdown runs out', async () => {
    vi.mocked(chatDevice.startLink).mockResolvedValueOnce(pairing('wp_1', 1_000)).mockResolvedValueOnce(pairing('wp_2', 120_000))
    await open('/settings/another-computer')
    const panel = await screen.findByRole('dialog', { name: 'Open on another computer' })
    expect(within(panel).getByTestId('link-code-left').textContent).toBe('A new code in 0:01')
    await waitFor(() => expect(within(panel).getByTestId('link-code-left').textContent).toBe('A new code in 2:00'), { timeout: 4000 })
    expect(chatDevice.startLink).toHaveBeenCalledTimes(2)
  })

  it('lists the linked computers with when each was added, and Remove unlinks one at Lens at once', async () => {
    lens.linked = true
    await open('/settings/another-computer')
    const panel = await screen.findByRole('dialog', { name: 'Open on another computer' })
    // This computer is linked already: no code is made, since making one forgets this browser's device.
    expect(chatDevice.startLink).not.toHaveBeenCalled()
    expect(within(panel).getByText('This computer is linked.')).toBeTruthy()
    const list = within(panel).getByTestId('linked-computers')
    await waitFor(() => expect(within(list).getAllByRole('button', { name: /^Remove/ })).toHaveLength(2))
    expect(list).toHaveTextContent('MacBook, SafariAdded 10 Dec 2026 · This computer')
    expect(list).toHaveTextContent('Windows, EdgeAdded 2 Dec 2026')
    expect(list).not.toHaveTextContent('iPhone')

    fireEvent.click(within(list).getByRole('button', { name: 'Remove Windows, Edge' }))
    await waitFor(() => expect(list).not.toHaveTextContent('Windows, Edge'))
    expect(lens.revoked).toEqual(['dev_old'])
  })

  it('Remove on this computer unlinks it and forgets it here, then offers the code', async () => {
    lens.linked = true
    const unlink = vi.spyOn(chatDevice, 'unlink').mockImplementation(async () => {
      lens.linked = false
      lens.devices = lens.devices.filter((d) => d.id !== 'dev_here')
    })
    await open('/settings/another-computer')
    const panel = await screen.findByRole('dialog', { name: 'Open on another computer' })
    fireEvent.click(await within(panel).findByRole('button', { name: 'Remove MacBook, Safari' }))
    await waitFor(() => expect(unlink).toHaveBeenCalledTimes(1))
    expect(await within(panel).findByRole('img', { name: 'The code your phone scans to link this computer' })).toBeTruthy()
    expect(within(panel).getByTestId('linked-computers')).not.toHaveTextContent('MacBook, Safari')
  })

  it('My code shows the person’s code once this computer is linked, and asks to link it first until then', async () => {
    vi.spyOn(chatDevice, 'myCode').mockResolvedValue({ me: { id: 'cp_me', name: 'Maya Lind', handle: 'maya', identity_checked: true }, text: 'talyvor-chat-code-v1:maya:f:s' })
    await open('/settings/my-code')
    let panel = await screen.findByRole('dialog', { name: 'My code' })
    expect(within(panel).getByText('Link this computer first.')).toBeTruthy()
    expect(within(panel).getByRole('link', { name: 'Open on another computer' }).getAttribute('href')).toBe('/settings/another-computer')
    expect(chatDevice.myCode).not.toHaveBeenCalled()
    cleanup()
    queryClient.clear()

    lens.linked = true
    await open('/settings/my-code')
    panel = await screen.findByRole('dialog', { name: 'My code' })
    expect(await within(panel).findByRole('img', { name: 'Your code' })).toBeTruthy()
    expect(panel).toHaveTextContent('Maya Lind')
    expect(panel).toHaveTextContent('@maya · Identity checked')
    expect(panel).toHaveTextContent('People scan this to add you or to pay you.')
  })
})

// B57.291 — the same card and panels in Pocket, as talyvor-chat's src/chat2.js draws them on the web (WSH.code,
// WSH.linkWeb, chatYouRows): My code's row wears the code mark, each code sits with its words in one card, and the
// three steps are a card of rows.
describe('Settings’ chat card and its panels, in Pocket (B57.291)', () => {
  it('draws My code’s row with the code mark, not the sidebar’s chart', async () => {
    await open('/settings')
    const card = await screen.findByRole('navigation', { name: 'Chats' })
    expect(within(card).getByRole('link', { name: /^My code/ }).querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('qr')
  })

  it('Open on another computer: the code over “Scan this with your phone” in one card, then the steps as rows of a card', async () => {
    await open('/settings/another-computer')
    const panel = await screen.findByRole('dialog', { name: 'Open on another computer' })
    const code = within(panel).getByTestId('link-code-card')
    const img = await within(code).findByRole('img', { name: 'The code your phone scans to link this computer' })
    const line = within(code).getByText('Scan this with your phone')
    expect(img.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const steps = within(panel).getByRole('list', { name: 'How to link this computer' })
    expect(steps.className).toContain('bg-cloud')
    expect(within(steps).getAllByRole('listitem').map((l) => l.querySelector('[aria-hidden="true"]')?.textContent)).toEqual(['1', '2', '3'])
  })

  it('My code: the code, the name and the handle with its shield in one card', async () => {
    lens.linked = true
    vi.spyOn(chatDevice, 'myCode').mockResolvedValue({ me: { id: 'cp_me', name: 'Maya Lind', handle: 'maya', identity_checked: true }, text: 'talyvor-chat-code-v1:maya:f:s' })
    await open('/settings/my-code')
    const panel = await screen.findByRole('dialog', { name: 'My code' })
    const card = await within(panel).findByTestId('my-code-card')
    expect(within(card).getByRole('img', { name: 'Your code' })).toBeTruthy()
    expect(card).toHaveTextContent('Maya Lind')
    expect(card).toHaveTextContent('@maya · Identity checked')
    expect(card.querySelector('[data-icon="shield"]')).toBeTruthy()
  })
})
