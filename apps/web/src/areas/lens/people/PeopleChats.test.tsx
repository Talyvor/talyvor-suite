import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App, queryClient } from '../../../App'
import { populatedBff, settleQueries } from '../../../populatedBff'
import type { ChatView, Line } from './webChat'
import { chatDevice, openedType } from './PeopleChats'
import type { CallKind, CallView } from './calls'
import type { ChatDeviceSession } from './deviceSession'

// B68.56 — People and Groups on Chats (CHAT-DESIGN.md sections 2 and 8, screens 4 and 6 on the web), drawn from what
// this browser's chat device opened (webChat.ts, tested end to end in webChat.test.ts and against the phone's build in
// apps/web/mls/interop.test.mjs). Until the phone links this browser, the code to scan; then a person's chat with its
// encrypted first line, and a group with each person's name on their lines.

// B68.57 — a call as the pane drives it (webCall.ts, which LiveKit and its encryption are tested in, in webCall.test.ts).
const calls = vi.hoisted(() => {
  class FakeCall {
    call: string | null = 'call_1'
    pressed: string[] = []
    seen = new Set<(v: CallView) => void>()
    view: CallView
    constructor(
      readonly person: string,
      readonly group: string,
      readonly kind: CallKind,
    ) {
      this.view = { encrypted: false, since: null, ended: false, error: '', muted: false, speaker: false, speakers: true, camera: kind === 'video', cameras: true, theirs: null, mine: null }
    }
    watch(f: (v: CallView) => void) {
      this.seen.add(f)
      return () => void this.seen.delete(f)
    }
    set(change: Partial<CallView>) {
      this.view = { ...this.view, ...change }
      for (const f of this.seen) f(this.view)
    }
    mute = async () => void this.pressed.push('mute')
    speaker = async () => void this.pressed.push('speaker')
    camera = async () => void this.pressed.push('camera')
    flip = async () => void this.pressed.push('flip')
    end = async () => {
      this.pressed.push('end')
      this.set({ ended: true })
      calls.close?.()
    }
  }
  return { FakeCall, last: null as FakeCall | null, placed: [] as unknown[][], answered: [] as unknown[][], close: null as null | (() => void) }
})
vi.mock('./webCall', async () => {
  const { setCurrentCall } = await import('./calls')
  calls.close = () => setCurrentCall(null)
  const open = (s: InstanceType<typeof calls.FakeCall>) => {
    calls.last = s
    setCurrentCall(s)
    return s
  }
  return {
    placeCall: (person: string, group: string, kind: CallKind) => {
      calls.placed.push([person, group, kind])
      return open(new calls.FakeCall(person, group, kind))
    },
    answerCall: (person: string, group: string, call: string) => {
      calls.answered.push([person, group, call])
      return open(new calls.FakeCall(person, group, 'voice'))
    },
  }
})

const engine = {
  linked: false,
  chats: [] as ChatView[],
  sent: [] as unknown[],
}


const dana = { id: 'cp_dana', name: 'Dana Reyes', handle: 'dana', identity_checked: true }
const luca = { id: 'cp_luca', name: 'Luca Moretti', handle: 'luca', identity_checked: true }
const at = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

async function open(address: string, more: Record<string, unknown> = {}) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  populatedBff((impl) => vi.spyOn(globalThis, 'fetch').mockImplementation(((input: unknown) => impl(input)) as never), {
    '/api/chats': { chats: [] },
    '/api/chat/contacts': { contacts: [dana, luca], asked_me: [], asked: [], blocked: [] },
    ...more,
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

afterEach(async () => {
  await act(async () => void (await calls.last?.end()))
  calls.last = null
  calls.placed = []
  calls.answered = []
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
    expect(within(chat).getByTestId('people-lines-end').className).toContain('mt-auto')
  })

  it('opens a received file as bytes to save, never as the page type its sender named', () => {
    const media = { id: 'm1', token: 't1', key: 'k'.repeat(43), bytes: 10 }
    expect(openedType({ t: 'file', media, name: 'invoice.html', type: 'text/html' })).toBe('application/octet-stream')
    expect(openedType({ t: 'file', media, name: 'logo.svg', type: 'image/svg+xml' })).toBe('application/octet-stream')
    expect(openedType({ t: 'photo', media, width: 1, height: 1 })).toBe('image/jpeg')
  })
})

// B68.103 — a group's people from Lens (B68.37), with its agent Nova and who may ask it (Lens B68.102). The device's
// calls go through this browser's own chat device, stood in for here so each one can be read as Lens would receive it.
describe('a group’s admin approves an agent and picks who may ask it (B68.103)', () => {
  const nova = { id: 'ag_nova', name: 'Nova', label: 'AI agent', owner: 'cp_dana', owner_name: 'Dana' }
  const groupAs = (role: 'admin' | 'member', who: string) => ({
    epoch: 3,
    name: null,
    picture: null,
    people: [
      { person: 'cp_me', role, you: true, since: at(60) },
      { person: 'cp_dana', role: 'admin', since: at(59) },
      { person: null, agent: { ...nova, who_may_ask: who }, role: 'member', since: at(50) },
    ],
  })
  const sent: { method: string; path: string; body: unknown }[] = []
  const device = (group: unknown) => {
    sent.length = 0
    vi.spyOn(chatDevice, 'callDevice').mockResolvedValue({
      deviceId: 'dev_web',
      fetch: async (path: string, init?: RequestInit) => {
        sent.push({ method: init?.method ?? 'GET', path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
        return new Response(JSON.stringify(init?.method === 'PUT' ? { agent_id: 'ag_nova', who_may_ask: 'owner' } : group), { status: 200 })
      },
    } as unknown as ChatDeviceSession)
  }
  async function people() {
    engine.linked = true
    await open('/chats?filter=groups')
    fireEvent.click(await screen.findByTestId('chat-row'))
    fireEvent.click(await screen.findByTestId('group-people-open'))
    return screen.findByTestId('group-people')
  }

  it('a member sees “Waiting for an admin” on the agent’s row and no Approve; once approved, who may ask it', async () => {
    device(groupAs('member', 'pending'))
    const sheet = await people()
    const ask = await within(sheet).findByTestId('group-agent-ask')
    expect(ask.textContent).toBe('Waiting for an admin')
    expect(within(sheet).queryByRole('button', { name: 'Approve' })).toBeNull()
    expect(within(sheet).queryByRole('checkbox')).toBeNull()
    expect(sent).toEqual([{ method: 'GET', path: '/api/chat/groups/g_trip?device_id=dev_web', body: undefined }])
    cleanup()
    queryClient.clear()
    device(groupAs('member', 'owner'))
    expect((await within(await people()).findByTestId('group-agent-ask')).textContent).toBe('Only Dana can ask it')
  })

  it('an admin approves Nova for its owner only, and that choice reaches Lens exactly, from this browser’s device', async () => {
    device(groupAs('admin', 'pending'))
    const sheet = await people()
    const approve = await within(sheet).findByRole('button', { name: 'Approve' })
    expect((approve as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(sheet).getByRole('checkbox', { name: 'Only Dana can ask it' }))
    fireEvent.click(approve)
    await waitFor(() => expect(sent.filter((r) => r.method === 'PUT')).toEqual([{ method: 'PUT', path: '/api/chat/groups/g_trip/agents/ag_nova', body: { device_id: 'dev_web', who_may_ask: 'owner' } }]))
  })

  it('an admin changes an approved agent from its row at any time', async () => {
    device(groupAs('admin', 'owner'))
    const sheet = await people()
    const owner = await within(sheet).findByRole('checkbox', { name: 'Only Dana can ask it' })
    expect(owner.getAttribute('aria-checked')).toBe('true')
    expect(within(sheet).queryByRole('button', { name: 'Approve' })).toBeNull()
    fireEvent.click(within(sheet).getByRole('checkbox', { name: 'Everyone here can ask it' }))
    await waitFor(() => expect(sent.filter((r) => r.method === 'PUT').map((r) => r.body)).toEqual([{ device_id: 'dev_web', who_may_ask: 'everyone' }]))
  })
})

describe('calls in the browser (B68.57)', () => {
  it('Call in Dana’s chat opens Voice or Video; the call takes the pane, its chip only once encrypted, with four controls', async () => {
    engine.linked = true
    await open('/chats?person=cp_dana')
    const chat = await screen.findByTestId('person-chat')
    fireEvent.click(await within(chat).findByRole('button', { name: 'Call Dana Reyes' }))
    const pick = await screen.findByRole('dialog', { name: 'Call Dana' })
    expect(within(pick).getAllByText('End-to-end encrypted')).toHaveLength(2)
    expect(pick.textContent).toContain('A call rings on the other phone’s own call screen.')
    fireEvent.click(within(pick).getByText('Voice call'))

    const call = await screen.findByTestId('call')
    expect(calls.placed).toEqual([['cp_dana', 'g_dana', 'voice']])
    // Not yet encrypted: no chip, and no control but End does anything.
    expect(within(call).queryByTestId('call-encrypted')).toBeNull()
    expect(within(call).getByTestId('call-status').textContent).toBe('Voice call · Ringing')
    expect((within(call).getByRole('button', { name: 'Mute' }) as HTMLButtonElement).disabled).toBe(true)

    act(() => calls.last!.set({ encrypted: true, since: Date.now() }))
    expect(within(call).getByTestId('call-encrypted').textContent).toBe('End-to-end encrypted')
    expect(within(call).getByText('Dana Reyes')).toBeTruthy()
    expect(within(call).getByText('DR')).toBeTruthy()
    expect(within(call).getByTestId('call-status').textContent).toBe('Voice call · 00:00')
    expect(within(within(call).getByTestId('call-controls')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Mute', 'Speaker', 'Video', 'End'])
    // End alone is drawn in the danger fill.
    expect(['mute', 'speaker', 'video', 'end'].map((c) => within(call).getByTestId(`call-${c}`).getAttribute('data-fill'))).toEqual(['cloud', 'cloud', 'cloud', 'danger'])
    fireEvent.click(within(call).getByRole('button', { name: 'Mute' }))
    fireEvent.click(within(call).getByRole('button', { name: 'Speaker' }))

    // Video: their camera as the large tile, You in the small one, and Flip and Camera in place of Speaker and Video.
    act(() => calls.last!.set({ camera: true, muted: true }))
    expect(within(call).getByRole('img', { name: 'Dana’s camera' })).toBeTruthy()
    expect(within(call).getByTestId('call-you')).toBeTruthy()
    expect(within(call).getByTestId('call-status').textContent).toBe('Video call · 00:00')
    expect(within(within(call).getByTestId('call-controls')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Muted', 'Flip', 'Camera', 'End'])
    fireEvent.click(within(call).getByRole('button', { name: 'Flip' }))
    fireEvent.click(within(call).getByRole('button', { name: 'Camera' }))
    fireEvent.click(within(call).getByRole('button', { name: 'End' }))
    expect(calls.last!.pressed).toEqual(['mute', 'speaker', 'flip', 'camera', 'end'])
    expect(await screen.findByTestId('person-chat')).toBeTruthy()
    expect(screen.queryByTestId('call')).toBeNull()
  })

  it('in Pocket (B57.270): the sheet’s note in small type, initials on glass breathing, the camera tile in the account’s two colours', async () => {
    engine.linked = true
    await open('/chats?person=cp_dana')
    const chat = await screen.findByTestId('person-chat')
    fireEvent.click(await within(chat).findByRole('button', { name: 'Call Dana Reyes' }))
    const pick = await screen.findByRole('dialog', { name: 'Call Dana' })
    expect(within(pick).getByTestId('people-call-note').className).toContain('text-ink-3')
    fireEvent.click(within(pick).getByText('Voice call'))

    const call = await screen.findByTestId('call')
    act(() => calls.last!.set({ encrypted: true, since: Date.now() }))
    expect(within(call).getByTestId('call-ring').className).toContain('pk-breathe')
    expect(within(call).getByTestId('call-face').className).toContain('bg-cloud')

    act(() => calls.last!.set({ camera: true }))
    const tile = within(call).getByTestId('call-camera-tile')
    expect(tile.getAttribute('data-theme')).toBe('light')
    expect(tile.getAttribute('style')).toContain('linear-gradient(150deg, color-mix(in srgb, var(--h1) 55%, var(--ink)), color-mix(in srgb, var(--h2) 50%, var(--ink)))')
    const you = within(call).getByTestId('call-you')
    expect(you.getAttribute('data-theme')).toBe('light')
    expect(you.className).toContain('bg-primary')
  })

  it('rings in the open tab for a call ringing in Dana’s chat: Answer joins it here', async () => {
    engine.linked = true
    vi.spyOn(chatDevice, 'callDevice').mockResolvedValue({ deviceId: 'dev_web', fetch: (path: string, init?: RequestInit) => fetch(path, init) } as unknown as ChatDeviceSession)
    await open('/chats', {
      '/api/chat/calls': { on: true },
      '/api/chat/groups/g_dana/calls?device_id=dev_web': { calls: [{ call_id: 'call_9', started_at: new Date().toISOString(), ended_at: null, answered: false }] },
    })
    const ringing = await screen.findByTestId('call-ringing')
    expect(within(ringing).getByText('Dana Reyes')).toBeTruthy()
    expect(within(ringing).getByText('Call · End-to-end encrypted')).toBeTruthy()
    fireEvent.click(within(ringing).getByRole('button', { name: 'Answer' }))
    expect(await screen.findByTestId('call')).toBeTruthy()
    expect(calls.answered).toEqual([['cp_dana', 'g_dana', 'call_9']])
  })
})
