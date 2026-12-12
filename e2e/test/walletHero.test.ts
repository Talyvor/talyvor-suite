import { describe, expect, it } from 'vitest'
import { walletHeroFaults } from '../src/scenarios.ts'

// /marketing as version 5 draws it (B70.1, design/website-2026-12-11-v5, Nick approved 12 Dec 2026).
const v5 = {
  h1: 'Chats. Money. AI agents. One app.',
  sections: [
    'Your agents live in your chats.',
    'Stop lending your agent your card.',
    'Agent money shouldn’t need a manual.',
    'One minute. The whole app.',
    'Press it. You’ll get it in ten seconds.',
    'Ask for a weekend. Get a plan.',
    'Your shopping agent. Your company’s agent army.',
    'Claude does the legwork. You keep the final say.',
    'Your chats are yours. Money is never hidden.',
    'They built it for engineers. We built it for you.',
    'Start free. Seriously.',
    'Built. Running. Moving fast.',
    'Your move.',
  ],
  text: [
    'Chats. Money.',
    'AI agents.',
    'One app.',
    'Talyvor is where you, your people and your AI agents talk and pay. Every agent gets its own account and card. It pays inside your rules and asks you in the chat before anything else.',
    'The idea',
    'Stop lending your agent your card.',
    'It gets its own account and its own card. Your rules sit on top, and anything outside them waits for your yes.',
  ].join('\n'),
  footer: 'Chat\nHow it works\nTry it\nPlans\nPricing\nOpen an account\nPrivacy\nTerms\nTALYVOR LTD · Registered in England and Wales · Company number 00000000',
  ids: ['top', 'chat', 'simple', 'how', 'try', 'services', 'everyone', 'privacy', 'pricing'],
}

describe('wallet-hero reads version 5 of the front door (B17.478, B70.1)', () => {
  it('passes the page Nick approved on 12 Dec: chats, money and AI agents in one app, the three new sections, no old hero', () => {
    expect(walletHeroFaults(v5)).toEqual([])
  })

  it('fails version 4: its hero, its hero line, and none of the chat, plans or privacy sections', () => {
    expect(
      walletHeroFaults({
        ...v5,
        h1: 'Your AI agent wants your card. Give it its own.',
        text: 'Your AI agent wants your card.\nGive it its own.\nIt gets its own account and its own card. Your rules sit on top, and anything outside them waits for your yes.',
        ids: ['top', 'simple', 'how', 'try', 'everyone', 'pricing'],
      }),
    ).toEqual([
      'the hero (h1 reads "Your AI agent wants your card. Give it its own.")',
      'version 4’s hero line is still there',
      'the hero line: every agent gets its own account and card',
      'no section #chat',
      'no section #services',
      'no section #privacy',
    ])
  })

  it('names what is missing when the front door leads with something else, and a hidden area’s section', () => {
    expect(
      walletHeroFaults({
        h1: 'Pool your AI spend.',
        sections: ['Repeated questions cost less'],
        text: 'Prices fall toward zero.',
        footer: '',
        ids: [],
      }),
    ).toEqual([
      'the hero (h1 reads "Pool your AI spend.")',
      'the hero line: every agent gets its own account and card',
      'no section #chat',
      'no section #services',
      'no section #privacy',
      'the rules line: anything outside them waits for your yes',
      'the idea section heading',
      "a hidden area's section /repeated questions cost less/i",
      'the price-curve claim is still there',
      'the footer line',
    ])
  })
})
