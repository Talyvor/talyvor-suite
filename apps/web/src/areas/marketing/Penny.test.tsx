import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Landing } from './Landing'

// B70.5: Penny in a chat (#try), in the 14 situations design/website-2026-12-11-v5/FOR-V7.md section 5 lists and its
// checks/check5.js plays, with index.html's words. Nothing here touches money or Lens: it is the page's own demo.

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function penny() {
  vi.useFakeTimers()
  const { container } = render(<Landing />)
  const tryIt = container.querySelector<HTMLElement>('#try')!
  const thr = tryIt.querySelector<HTMLElement>('#thr')!
  const settle = () => act(() => void vi.runAllTimers())
  const press = (name: string | RegExp) => {
    fireEvent.click(within(tryIt).getByRole('button', { name }))
    settle()
  }
  return {
    tryIt,
    thr,
    settle,
    press,
    bill: (payee: string) => press(new RegExp(payee)),
    /** The last piece in the chat, its words joined with spaces as a visitor reads them. */
    last: () => words(thr.lastElementChild!),
    pieces: () => [...thr.children].map(words),
    reasons: () => thr.lastElementChild!.querySelector('.why span:last-child')!.textContent,
    balance: () => tryIt.querySelector('#bal')!.textContent,
    statement: () => [...tryIt.querySelectorAll('#stmt .line')].map(words),
    faceId: () => tryIt.querySelector<HTMLElement>('#fid')!,
    rule: (id: 'ask' | 'day', value: number) => fireEvent.change(tryIt.querySelector(`#${id}`)!, { target: { value: String(value) } }),
    toggle: (id: 'payees' | 'hours') => fireEvent.click(tryIt.querySelector(`#${id}`)!),
  }
}

function words(el: Element): string {
  const out: string[] = []
  const walk = (n: Node) => (n.nodeType === Node.TEXT_NODE ? out.push(n.textContent ?? '') : n.childNodes.forEach(walk))
  walk(el)
  return out.map((s) => s.trim()).filter(Boolean).join(' ')
}

describe('Try Penny, in a chat (B70.5)', () => {
  it('1. pays a bill inside the rules on her own, with a receipt card, the balance rolled and a statement line', () => {
    const p = penny()
    p.bill('Acme Hosting')
    expect(p.pieces().slice(-3)).toEqual([
      'Pay Acme Hosting $34.00',
      '$34.00 to Acme Hosting is inside your rules, so it’s paid.',
      'Receipt Paid $34.00 to Acme Hosting Inside Penny’s rules',
    ])
    expect(p.balance()).toBe('$366.00')
    expect(p.statement()).toEqual(['Acme Hosting Paid on its own −$34.00'])
  })

  it('2. asks in the thread for a bill outside the rules, tangerine only on the request card’s strip', () => {
    const p = penny()
    p.bill('Northwind Data')
    expect(p.last()).toBe('Needs your yes Penny wants to pay $180.00 to Northwind Data Why it’s asking Above your $50 line Decline Approve')
    expect(p.thr.querySelectorAll('.yes')).toHaveLength(1)
    expect(p.thr.lastElementChild!.firstElementChild).toHaveClass('yes')
    expect(p.balance()).toBe('$400.00')
    expect(p.statement()).toEqual([])
  })

  it('3. approves with Face ID over the chat: the card becomes Approved by you, the balance rolls and a receipt lands', () => {
    const p = penny()
    p.bill('Acme Hosting')
    p.bill('Northwind Data')
    fireEvent.click(within(p.thr).getByRole('button', { name: 'Approve' }))
    expect(p.faceId()).toHaveClass('on')
    expect(p.faceId()).toHaveTextContent('Approving')
    p.settle()
    expect(p.faceId()).not.toHaveClass('on')
    expect(p.pieces().slice(-3)).toEqual([
      'Approved by you Approved $180.00 to Northwind Data',
      'Thank you. Northwind Data is paid.',
      'Receipt Paid $180.00 to Northwind Data Approved by you',
    ])
    expect(p.balance()).toBe('$186.00')
    expect(p.statement()[0]).toBe('Northwind Data You approved −$180.00')
  })

  it('4. declines: the card becomes Declined by you, nothing is paid and Penny says so', () => {
    const p = penny()
    p.bill('Brightline Leads')
    p.press('Decline')
    expect(p.pieces().slice(-2)).toEqual(['Declined by you Declined $95.00 to Brightline Leads', 'Understood. I won’t pay Brightline Leads.'])
    expect(p.faceId()).not.toHaveClass('on')
    expect(p.balance()).toBe('$400.00')
    expect(p.statement()).toEqual(['Brightline Leads You declined $95.00'])
  })

  it('5. lists both reasons for a new payee above the line', () => {
    const p = penny()
    p.bill('Brightline Leads')
    expect(p.reasons()).toBe('Above your $50 line. A payee you haven’t chosen')
  })

  it('6. pauses every agent: her card freezes and the statement says You paused every agent', () => {
    const p = penny()
    p.press('Pause every agent')
    expect(p.tryIt).toHaveClass('paused')
    expect(p.tryIt.querySelector('#pstate')).toHaveTextContent('Paused')
    expect(within(p.tryIt).getByRole('button', { name: 'Resume every agent' })).toBeInTheDocument()
    expect(p.last()).toBe('Every agent is paused. Nothing gets paid.')
    expect(p.statement()).toEqual(['Every agent You paused every agent'])
  })

  it('7. pays nothing while paused, a new bill or an approval already in the chat', () => {
    const p = penny()
    p.bill('Northwind Data')
    p.press('Pause every agent')
    p.bill('Acme Hosting')
    expect(p.last()).toBe('Penny is paused. She pays nothing until you resume her.')
    expect(p.statement()[0]).toBe('Acme Hosting Stopped, Penny is paused $34.00')
    p.press('Approve')
    expect(p.last()).toBe('Penny is paused. Resume her first.')
    expect(p.faceId()).not.toHaveClass('on')
    expect(p.balance()).toBe('$400.00')
  })

  it('8. resumes only through Face ID', () => {
    const p = penny()
    p.press('Pause every agent')
    fireEvent.click(within(p.tryIt).getByRole('button', { name: 'Resume every agent' }))
    expect(p.faceId()).toHaveClass('on')
    expect(p.faceId()).toHaveTextContent('Resuming')
    expect(p.tryIt).toHaveClass('paused')
    p.settle()
    expect(p.tryIt).not.toHaveClass('paused')
    expect(p.tryIt.querySelector('#pstate')).toHaveTextContent('Bookkeeping')
    expect(p.last()).toBe('Every agent is running again.')
    expect(p.statement()[0]).toBe('Every agent Resumed with Face ID')
  })

  it('9. approves a second time from the balance the first one left', () => {
    const p = penny()
    p.bill('Acme Hosting')
    for (let i = 0; i < 2; i++) {
      p.bill('Northwind Data')
      p.press('Approve')
    }
    expect(p.balance()).toBe('$6.00')
    expect(p.statement().slice(0, 2)).toEqual(['Northwind Data You approved −$180.00', 'Northwind Data You approved −$180.00'])
  })

  it('10. says when there is not enough in her account, and pays nothing', () => {
    const p = penny()
    p.bill('Acme Hosting')
    for (let i = 0; i < 2; i++) {
      p.bill('Northwind Data')
      p.press('Approve')
    }
    p.bill('Acme Hosting')
    expect(p.last()).toBe('I hold $6.00. That isn’t enough for Acme Hosting.')
    expect(p.statement()[0]).toBe('Acme Hosting Not enough in Penny’s account $34.00')
    expect(p.balance()).toBe('$6.00')
  })

  it('11. starts over: the chat back to her hello, the statement empty, $400 and running', () => {
    const p = penny()
    p.bill('Acme Hosting')
    p.bill('Northwind Data')
    p.press('Pause every agent')
    p.press('Start over')
    expect(p.pieces()).toEqual(['Hi, I’m Penny. Send me a bill and I’ll pay it inside your rules. Anything outside them, I ask you here first.'])
    expect(p.statement()).toEqual([])
    expect(p.tryIt.querySelector('#stmt')).toHaveTextContent('Nothing yet. Send Penny a bill.')
    expect(p.balance()).toBe('$400.00')
    expect(p.tryIt).not.toHaveClass('paused')
  })

  it('12. pays a new payee on her own once the line is moved above it and chosen payees is off', () => {
    const p = penny()
    p.rule('ask', 250)
    expect(p.tryIt.querySelector('#askv')).toHaveTextContent('$250')
    p.toggle('payees')
    expect(p.tryIt.querySelector('#payees')).toHaveAttribute('aria-checked', 'false')
    p.bill('Brightline Leads')
    expect(p.last()).toBe('Receipt Paid $95.00 to Brightline Leads Inside Penny’s rules')
    expect(p.balance()).toBe('$305.00')
  })

  it('13. asks for every bill while nights off is on', () => {
    const p = penny()
    p.toggle('hours')
    expect(p.tryIt.querySelector('#hours')).toHaveAttribute('aria-checked', 'true')
    p.bill('Acme Hosting')
    expect(p.reasons()).toBe('Nights off is on')
  })

  it('14. asks for a bill that would go over the daily limit', () => {
    const p = penny()
    p.rule('ask', 250)
    p.toggle('payees')
    p.bill('Brightline Leads')
    p.rule('day', 100)
    expect(p.tryIt.querySelector('#dayv')).toHaveTextContent('$100')
    p.bill('Acme Hosting')
    expect(p.reasons()).toBe('Over the $100 daily limit')
    expect(p.balance()).toBe('$305.00')
  })

  it('scrolls the chat inside itself and never asks the page to scroll', () => {
    const page = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const into = vi.fn()
    const before = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = into
    try {
      const inside = vi.fn()
      const p = penny()
      p.thr.scrollTo = inside as typeof p.thr.scrollTo
      for (let i = 0; i < 12; i++) p.bill('Acme Hosting')
      expect(p.thr.children).toHaveLength(16)
      expect(inside).toHaveBeenCalled()
      expect(page).not.toHaveBeenCalled()
      expect(into).not.toHaveBeenCalled()
    } finally {
      Element.prototype.scrollIntoView = before
    }
  })
})
