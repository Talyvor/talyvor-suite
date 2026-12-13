import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../../App'
import { populatedBff, settleQueries } from '../../../populatedBff'
import type { ChatView, Line } from './webChat'
import { chatDevice, openedType } from './PeopleChats'

// B68.56 — People and Groups on Chats (CHAT-DESIGN.md sections 2 and 8, screens 4 and 6 on the web), drawn from what
// this browser's chat device opened (webChat.ts, tested end to end in webChat.test.ts and against the phone's build in
// apps/web/mls/interop.test.mjs). Until the phone links this browser, the code to scan; then a person's chat with its
// encrypted first line, and a group with each person's name on their lines.

const engine = {
  linked: false,
  chats: [] as ChatView[],
  sent: [] as unknown[],
}


const dana = { id: 'cp_dana', name: 'Dana Reyes', handle: 'dana', identity_checked: true }
const luca = { id: 'cp_luca', name: 'Luca Moretti', handle: 'luca', identity_checked: true }
const at = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

async function open(address: string) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  populatedBff((impl) => vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown) => impl(input)) as never), {
    '/api/chats': { chats: [] },
    '/api/chat/contacts': { contacts: [dana, luca], asked_me: [], asked: [], blocked: [] },
  })
  window.history.pushState({}, '', address)
  render(<App />)
  await screen.findByTestId('chats')
  await settleQueries(queryClient, waitFor)
}

beforeEach(() => {
  // This browser keeps a chat device: IndexedDB is there (the device itself is webChat.ts's, stood in for here).
  vi.stubGlobal('indexedDB', {})
  vi.spyOn(chatDevice, 'isLinked').mockImplementation(async () => engine.linked)
  vi.spyOn(chatDevice, 'startLink').mockResolvedValue({ pairing_id: 'wp_1', signature_key: 'a2V5', device: 'Mac, Safari', where: '', asked_at: '', expires_at: '', status: 'waiting' })
  vi.spyOn(chatDevice, 'checkLink').mockResolvedValue('waiting')
  vi.spyOn(chatDevice, 'syncChats').mockImplementation(async () => engine.chats)
  vi.spyOn(chatDevice, 'openPersonChat').mockImplementation(async (person: string) => engine.chats.find((c) => c.kind === 'person' && c.people[0] === person)!)
  vi.spyOn(chatDevice, 'markRead').mockResolvedValue(undefined)
  vi.spyOn(chatDevice, 'send').mockImplementation(async (group, said) => {
    engine.sent.push([group, said])
    return { key: 's9', at: new Date().toISOString(), from: 'me', said } satisfies Line
  })
  engine.linked = false
  engine.sent = []
  engine.chats = [
    {
      group: 'g_dana',
      kind: 'person',
      people: ['cp_dana'],
      unread: 1,
      left: false,
      lines: [
        { key: 's1', at: at(30), from: 'me', said: { t: 'text', words: 'Dinner came to $240.00. Can you send me your half?' } },
        { key: 's2', at: at(20), from: 'them', who: 'cp_dana', said: { t: 'text', words: 'Sending it now' } },
      ],
    },
    {
      group: 'g_trip',
      kind: 'group',
      people: ['cp_dana', 'cp_luca'],
      unread: 0,
      left: false,
      lines: [{ key: 's1', at: at(10), from: 'them', who: 'cp_luca', said: { t: 'text', words: 'Found a flat' } }],
    },
  ]
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe('encrypted chats with people and groups on the web (B68.56)', () => {
  it('shows the code to scan with its three steps until the phone links this browser', async () => {
    await open('/chats?filter=people')
    const panel = await screen.findByTestId('link-this-computer')
    expect(within(panel).getByRole('heading', { name: 'Open on another computer' })).toBeTruthy()
    expect(await within(panel).findByRole('img', { name: 'The code your phone scans to link this computer' })).toBeTruthy()
    expect(within(panel).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      '1Open Talyvor on your phone',
      '2Press Scan on the chat list',
      '3Point it at this code and say yes',
    ])
    expect(panel.textContent).toContain('Your phone approves every computer and can unlink it at any time.')
  })

  it('never starts a link, which forgets this browser’s device, while it is still reading whether it is linked', async () => {
    let answer: (linked: boolean) => void = () => {}
    vi.spyOn(chatDevice, 'isLinked').mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const opening = open('/chats?filter=people')
    await screen.findAllByTestId('chat-row')
    expect(screen.queryByTestId('link-this-computer')).toBeNull()
    expect(chatDevice.startLink).not.toHaveBeenCalled()
    answer(true)
    await opening
    expect(chatDevice.startLink).not.toHaveBeenCalled()
  })

  it('lists people and groups from this browser, and a person’s chat says it is encrypted and sends what is written', async () => {
    engine.linked = true
    await open('/chats?filter=people')
    await waitFor(() => expect(screen.getAllByTestId('chat-preview').map((p) => p.textContent)).toEqual(['Sending it now', '']))
    expect(screen.getAllByTestId('chat-row').map((r) => r.getAttribute('data-chat'))).toEqual(['cp_dana', 'cp_luca'])
    const [danaRow] = screen.getAllByTestId('chat-row')
    expect(within(danaRow).getByTestId('chat-unread').textContent).toBe('1')
    expect(within(danaRow).queryByTestId('chat-label')).toBeNull()

    fireEvent.click(danaRow)
    const chat = await screen.findByTestId('person-chat')
    expect(within(chat).getByTestId('people-first-line').textContent).toBe(
      'Messages and calls with Dana are end-to-end encrypted. Talyvor can’t read them. Payments are never hidden.',
    )
    expect(within(chat).getByText('Identity checked')).toBeTruthy()
    await waitFor(() => expect(within(chat).getAllByTestId('people-bubble').map((b) => b.getAttribute('data-from'))).toEqual(['me', 'them']))
    expect(within(chat).getByRole('link', { name: 'Money with Dana' }).getAttribute('href')).toBe('/money/pay')

    fireEvent.change(within(chat).getByRole('textbox', { name: 'Message Dana' }), { target: { value: 'Thanks!' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(engine.sent).toEqual([['g_dana', { t: 'text', words: 'Thanks!' }]]))
  })

  it('names a group by its people and each line by who wrote it', async () => {
    engine.linked = true
    await open('/chats?filter=groups')
    const row = await screen.findByTestId('chat-row')
    expect(within(row).getByText('Dana, Luca and you')).toBeTruthy()
    expect(within(row).getByTestId('chat-preview').textContent).toBe('Luca: Found a flat')
    fireEvent.click(row)
    const chat = await screen.findByTestId('group-chat')
    expect(within(chat).getByTestId('people-first-line').textContent).toBe('Messages between the people here are end-to-end encrypted. Talyvor can’t read them.')
    expect(within(chat).getByTestId('people-bubble').textContent).toContain('Luca')
  })

  it('in Pocket (B57.262): a row’s line carries its mark, and the thread has its day pills and sits by the composer', async () => {
    engine.linked = true
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    yesterday.setHours(18, 5, 0, 0)
    engine.chats[0].lines = [{ key: 's0', at: yesterday.toISOString(), from: 'them', who: 'cp_dana', said: { t: 'text', words: 'Dinner came to $240.00. Can you send me your half?' } }, ...engine.chats[0].lines]
    engine.chats.push({
      group: 'g_luca',
      kind: 'person',
      people: ['cp_luca'],
      unread: 1,
      left: false,
      lines: [{ key: 's1', at: at(5), from: 'them', who: 'cp_luca', said: { t: 'voice', media: { id: 'm1', token: 't1', key: 'k'.repeat(43), bytes: 10 }, ms: 14_000 } }],
    })
    engine.chats[0].lines.push({ key: 's3', at: at(1), from: 'me', said: { t: 'text', words: 'Thanks!' } })
    await open('/chats?filter=people')
    await waitFor(() => expect(screen.getAllByTestId('chat-preview').map((p) => p.textContent)).toEqual(['Thanks!', 'Voice note · 0:14']))
    const [danaRow, lucaRow] = screen.getAllByTestId('chat-row')
    expect(danaRow.querySelector('[data-testid="chat-line-mark"] svg')?.getAttribute('data-icon')).toBe('ticks')
    expect(lucaRow.querySelector('[data-testid="chat-line-mark"] svg')?.getAttribute('data-icon')).toBe('mic')

    fireEvent.click(danaRow)
    const chat = await screen.findByTestId('person-chat')
    await waitFor(() => expect(within(chat).getAllByTestId('people-day').map((d) => d.textContent)).toEqual(['Yesterday', 'Today']))
    const mine = within(chat).getAllByTestId('people-bubble').filter((b) => b.getAttribute('data-from') === 'me')
    expect(mine.every((b) => b.querySelector('[aria-label="Sent"] svg')?.getAttribute('data-icon') === 'ticks')).toBe(true)
    expect(within(chat).getByTestId('people-lines').className).toContain('content-end')
  })

  it('opens a received file as bytes to save, never as the page type its sender named', () => {
    const media = { id: 'm1', token: 't1', key: 'k'.repeat(43), bytes: 10 }
    expect(openedType({ t: 'file', media, name: 'invoice.html', type: 'text/html' })).toBe('application/octet-stream')
    expect(openedType({ t: 'file', media, name: 'logo.svg', type: 'image/svg+xml' })).toBe('application/octet-stream')
    expect(openedType({ t: 'photo', media, width: 1, height: 1 })).toBe('image/jpeg')
  })
})
