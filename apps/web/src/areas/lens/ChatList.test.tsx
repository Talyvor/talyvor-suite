import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../App'
import { populatedBff, settleQueries } from '../../populatedBff'
import { areaSource } from '../../lib/workspaceAreas'
import { chatTime } from './ChatsPage'

// B68.8 — Chats on the web (talyvor-chat CHAT-DESIGN.md section 2, Phase 1): the list from /api/chats in Lens's order,
// tangerine only for requests waiting, unread in ink, the "AI agent" label on every agent and "Room" on a Room, the
// filters All, Agents and Rooms, search by name, the empty states, New, and an agent's chat open beside it.

const now = new Date()
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString()

const CHATS = {
  chats: [
    { kind: 'agent', id: 'agt_research', name: 'Juno', state: 'active', line: 'request', preview: 'Needs your yes · €412.00', at: minutesAgo(5), waiting: 2, unread: 0 },
    { kind: 'agent', id: 'agt_writer', name: 'Scout', state: 'active', line: 'message', author: 'agent', preview: 'Found three flats', at: minutesAgo(10), waiting: 0, unread: 3 },
    { kind: 'room', id: 'room_1', name: 'Lisbon trip', line: 'room', preview: '2 of 5 tasks taken · €1,240.00 held', at: minutesAgo(20), waiting: 0, unread: 0 },
    { kind: 'agent', id: 'agt_pixel', name: 'Pixel', state: 'paused', line: 'paused', preview: 'Paused. It pays nothing', at: minutesAgo(30), waiting: 0, unread: 0 },
    { kind: 'help', id: 'help', name: 'Talyvor Help', line: 'help', preview: 'Ask how anything in Talyvor works', at: null, waiting: 0, unread: 0 },
  ],
}

let calls: [unknown, RequestInit | undefined][] = []

async function at(address: string, chats: unknown = CHATS) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  calls = []
  populatedBff(
    (impl) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown, init?: RequestInit) => {
        calls.push([input, init])
        return impl(input)
      }) as never),
    { '/api/chats': chats },
  )
  window.history.pushState({}, '', address)
  render(<App />)
  const list = await screen.findByTestId(chats === CHATS ? 'chats-list' : 'chats')
  await settleQueries(queryClient, waitFor)
  return list
}

const names = () => screen.getAllByTestId('chat-row').map((r) => r.getAttribute('data-chat'))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  queryClient.clear()
  document.body.replaceChildren()
})

describe('the chat list (B68.8)', () => {
  it('lists the chats in Lens’s order, a request waiting first and Talyvor Help last', async () => {
    await at('/chats')
    expect(names()).toEqual(['agt_research', 'agt_writer', 'room_1', 'agt_pixel', 'help'])
    expect(screen.getAllByTestId('chat-preview').map((p) => p.textContent)).toEqual(CHATS.chats.map((c) => c.preview))
  })

  it('counts requests waiting in tangerine and unread in ink, and nothing else', async () => {
    await at('/chats')
    const [juno, scout, room, pixel, help] = screen.getAllByTestId('chat-row')
    const waiting = within(juno).getByTestId('chat-waiting')
    expect(waiting.textContent).toBe('2')
    expect(waiting.getAttribute('aria-label')).toBe('2 waiting for your yes')
    expect(waiting.className).toContain('bg-tangerine-50')
    const unread = within(scout).getByTestId('chat-unread')
    expect(unread.textContent).toBe('3')
    expect(unread.className).toContain('bg-primary')
    expect(unread.className).not.toContain('tangerine')
    for (const r of [room, pixel, help]) {
      expect(within(r).queryByTestId('chat-waiting')).toBeNull()
      expect(within(r).queryByTestId('chat-unread')).toBeNull()
    }
  })

  it('labels every agent “AI agent”, a Room “Room” and Help “AI”', async () => {
    await at('/chats')
    expect(screen.getAllByTestId('chat-label').map((l) => l.textContent)).toEqual(['AI agent', 'AI agent', 'Room', 'AI agent', 'AI'])
  })

  it('opens an agent’s chat beside the list, a Room as built and Help as today’s Help chat', async () => {
    await at('/chats')
    // Until an agent's chat is pressed, what waits for your yes and the agents are beside the list, as B68.7 left them.
    expect(screen.queryByTestId('chats-open')).toBeNull()
    expect(screen.getByRole('group', { name: 'Waiting for you' })).toBeTruthy()
    const [, scout, room, , help] = screen.getAllByTestId('chat-row')
    expect(room.getAttribute('href')).toBe('/rooms/room_1')
    expect(help.getAttribute('href')).toBe('/chats?help=open')
    fireEvent.click(scout)
    await waitFor(() => expect(screen.getByTestId('chats-open').getAttribute('data-chat')).toBe('agt_writer'))
    expect(window.location.search).toBe('?chat=agt_writer')
    expect(scout.getAttribute('aria-current')).toBe('true')
    fireEvent.click(screen.getByRole('link', { name: 'Back to Chats' }))
    await waitFor(() => expect(screen.queryByTestId('chats-open')).toBeNull())
  })

  it('filters by Agents and by Rooms, and /agents lands on the Agents filter', async () => {
    await at('/agents')
    await waitFor(() => expect(window.location.search).toBe('?filter=agents'))
    expect(screen.getByRole('tab', { name: 'Agents' }).getAttribute('aria-selected')).toBe('true')
    expect(names()).toEqual(['agt_research', 'agt_writer', 'agt_pixel'])
    fireEvent.click(screen.getByRole('tab', { name: 'Rooms' }))
    await waitFor(() => expect(names()).toEqual(['room_1']))
    fireEvent.click(screen.getByRole('tab', { name: 'All' }))
    await waitFor(() => expect(names()).toHaveLength(5))
  })

  it('has no Rooms filter and no Room where the workspace has no Rooms', async () => {
    areaSource.initial = ['chat']
    areaSource.read = () => Promise.resolve(['chat'])
    await at('/chats')
    expect(within(screen.getByRole('tablist', { name: 'Show' })).getAllByRole('tab').map((t) => t.textContent)).toEqual(['All', 'People', 'Agents', 'Groups'])
    expect(names()).not.toContain('room_1')
  })

  it('search filters by name, says when nothing has that name, and clears when pressed again', async () => {
    await at('/chats')
    const search = screen.getByRole('button', { name: 'Search chats' })
    fireEvent.click(search)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search chats by name' }), { target: { value: 'sc' } })
    expect(names()).toEqual(['agt_writer'])
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search chats by name' }), { target: { value: 'nobody' } })
    expect(screen.getByTestId('chats-empty').textContent).toBe('No chat with that name.')
    fireEvent.click(search)
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(names()).toHaveLength(5)
  })

  it('says how to make an agent when the Agents filter has none', async () => {
    await at('/chats?filter=agents', { chats: [CHATS.chats[4]] })
    expect((await screen.findByTestId('chats-empty')).textContent).toBe('No agents yet. Press the plus to make one.')
  })

  it('New offers New agent and New Room, and no scanner', async () => {
    await at('/chats')
    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    const sheet = await screen.findByRole('dialog', { name: 'New' })
    expect(within(sheet).getByRole('button', { name: /^New agent/ })).toBeTruthy()
    expect(within(sheet).getByRole('link', { name: /^New Room/ }).getAttribute('href')).toBe('/rooms/new')
    expect(within(sheet).queryByText(/Scan/)).toBeNull()
    fireEvent.click(within(sheet).getByRole('button', { name: /^New agent/ }))
    expect(await screen.findByRole('dialog', { name: 'New agent' })).toBeTruthy()
  })

  it('shows your total, opening Money, and Pay; and calls no money route', async () => {
    await at('/chats')
    const strip = screen.getByTestId('chats-money')
    await waitFor(() => expect(within(strip).getByTestId('chats-total').textContent).not.toBe(''))
    expect(within(strip).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/money', '/money/pay'])
    expect(calls.filter(([, init]) => (init?.method ?? 'GET') !== 'GET').map(([u, init]) => `${init?.method} ${String(u)}`)).toEqual([])
  })
})

describe('a row’s time (B68.8)', () => {
  const today = new Date(2026, 10, 30, 21, 5)
  it('is the clock today, then Yesterday, then the date', () => {
    expect(chatTime(new Date(2026, 10, 30, 9, 17).toISOString(), today)).toBe('09:17')
    expect(chatTime(new Date(2026, 10, 29, 23, 59).toISOString(), today)).toBe('Yesterday')
    expect(chatTime(new Date(2026, 10, 12, 14, 5).toISOString(), today)).toBe('12 Nov')
    expect(chatTime(null, today)).toBe('')
  })
})
