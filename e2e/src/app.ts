// B17.3 — a synthetic user driving the real web app in a headless browser: sign in through the BFF's
// POST /auth/synthetic (B17.2), then use Chat the way a person does — type, press Enter, read the
// answer and the line under it. Every question reserves its worst case against the spend cap first.

import type { Browser, BrowserContext, Locator, Page, Request } from 'playwright'
import { type Hold, type SpendCap, worstInputTokens } from './budget.ts'
import type { Recorder, Tag } from './coverage.ts'
import type { SyntheticUser } from './lens.ts'
import { type CatalogModel, type Footer, listPriceUSD, networkDrop, parseFooter } from './oracles.ts'

/** The most output a chat answer may produce: the web app sends max_tokens 4096 (chatApi.ts). */
const CHAT_MAX_OUTPUT_TOKENS = 4096
const ANSWER_TIMEOUT_MS = 120_000

export interface Turn {
  question: string
  answer: string
  footerText: string
  footer: Footer
  /** What this answer cost at list price, from the tokens its footer states; undefined when not priced. */
  costUSD: number | undefined
  error?: string
}

/** B28.369 — one column of a comparison on /chat/compare: its model's answer and the line under it, or what refused it. */
export interface ComparedColumn {
  model: string
  answer: string
  footerText: string
  footer: Footer
  costUSD?: number
  error?: string
}

export interface Compared {
  page: Page
  columns: ComparedColumn[]
  /** Each column's answer length, every time it changed before its footer appeared. */
  lengths: number[][]
  /** Each request to a model, when it started and when its stream ended (ms since the epoch). */
  streams: { started: number; ended?: number }[]
}

export class SignInRefused extends Error {}

/** B35.8 — an answer refused because the testers' own network dropped ("Failed to fetch", net::ERR_…): the run's ERROR, never a FAIL. */
export class NetworkDropped extends Error {}

/** B34.1 — the most API requests a tester's browser sends a second, and in one burst: well under Lens's 1,000 a minute. */
const API_PER_SECOND = 13
const API_BURST = 100

/** A token bucket: `take` waits until the browser may send its next request. */
export class Pace {
  private readonly perSecond: number
  private readonly burst: number
  private tokens: number
  private last = Date.now()

  constructor(perSecond: number, burst: number) {
    this.perSecond = perSecond
    this.burst = burst
    this.tokens = burst
  }

  async take(): Promise<void> {
    for (;;) {
      const now = Date.now()
      this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.perSecond)
      this.last = now
      if (this.tokens >= 1) {
        this.tokens--
        return
      }
      await new Promise((r) => setTimeout(r, ((1 - this.tokens) / this.perSecond) * 1000))
    }
  }
}

/** B27.16 — the longest a new context or page may take to open on a browser that is still up. */
const OPEN_MS = 60_000

/** What whileUp needs of a Browser. */
interface Goes {
  isConnected(): boolean
  once(event: 'disconnected', listener: () => void): unknown
  off(event: 'disconnected', listener: () => void): unknown
}

/**
 * B27.16 — `work` (a newContext or newPage), ended as soon as `browser` goes: Playwright leaves those
 * unsettled for ever on a browser that was killed. One that takes longer than OPEN_MS also fails.
 */
export function whileUp<T>(browser: Goes, what: string, work: Promise<T>, ms = OPEN_MS): Promise<T> {
  let end = (): void => undefined
  const gone = new Promise<never>((_, reject) => {
    const went = (): void => reject(new Error(`${what}: the browser went away`))
    const timer = setTimeout(() => reject(new Error(`${what}: nothing within ${ms / 1000} s`)), ms)
    browser.once('disconnected', went)
    end = () => {
      clearTimeout(timer)
      browser.off('disconnected', went)
    }
    if (!browser.isConnected()) went()
  })
  // What it opens after all, too late, is closed: nobody holds it.
  void work.then((x) => gone.catch(() => (x as { close?: () => Promise<void> }).close?.().catch(() => undefined)), () => undefined)
  return Promise.race([work, gone]).finally(() => end())
}

/** `work`, or an error saying `what` once `ms` pass. */
function timedOut<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} within ${ms / 1000} s`)), ms)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/** B26.20 — what the Chat screen showed when neither an answer nor its failure line came. */
export interface Stalled {
  question: string
  /** What is still in the message box. */
  box: string
  /** Documents still shown as uploading. */
  uploading: string[]
  /** The answer's text so far, or undefined when no answer was started. */
  partial: string | undefined
}

/** B26.20 — why no answer came, in words: a bare timeout says nothing about where the question stopped. */
export function noAnswer(s: Stalled, seconds: number): string {
  const after = `no answer and no error after ${seconds} s`
  if (s.partial !== undefined) return `${after}: the answer started but never finished ("${s.partial.slice(0, 200)}")`
  if (s.box.trim() === s.question.trim()) {
    return `${after}: the question was never sent — it is still in the message box` +
      (s.uploading.length > 0 ? `, with ${s.uploading.join(', ')} still uploading` : '')
  }
  return `${after}: the question left the message box but no answer was started`
}

/** A file a person picks with Attach (Playwright's setInputFiles payload). */
export interface Attachment {
  name: string
  mimeType: string
  buffer: Buffer
}

export interface Charged {
  /** Answers charged for: the spend rows the ledger must hold. */
  count: number
  /** What they should have cost, in µLXC, from the tokens the screen showed at list price. */
  ulxc: number
  /** How far the total may honestly differ: a shared answer's charge is shown to two figures only. */
  slack: number
  /** B35.8 — answers lost to a network drop: each may or may not have reached Lens and been charged. */
  unseen: number
}

/**
 * Dollars → µLXC as Lens debits a charge: rounded UP (talyvor-lens internal/proxy/shadow_lxc.go).
 * B17.294 — snapped to a millionth of a µLXC first, so a float error (3364.0000000000005) is not a fraction to round up.
 */
export function chargeULXC(usd: number, usdPerLXC: number): number {
  return Math.ceil(Math.round((usd / usdPerLXC) * 1e12) / 1e6)
}

/**
 * What each workspace was charged for, across every browser context signed in as it and every judge
 * call — what its ledger must show when the run is over.
 */
export class ChargeBook {
  private readonly charged = new Map<string, Charged>()

  /** `requests`: B28.349 — an answer that called a tool first is that many requests, each its own spend row. */
  add(workspaceID: string, ulxc: number, slack = 0, requests = 1): void {
    const c = this.of(workspaceID)
    this.charged.set(workspaceID, { ...c, count: c.count + requests, ulxc: c.ulxc + ulxc, slack: c.slack + slack })
  }

  /** B35.8 — an answer whose charge the harness never saw: its question left the browser and the network dropped. */
  lost(workspaceID: string): void {
    const c = this.of(workspaceID)
    this.charged.set(workspaceID, { ...c, unseen: c.unseen + 1 })
  }

  of(workspaceID: string): Charged {
    return this.charged.get(workspaceID) ?? { count: 0, ulxc: 0, slack: 0, unseen: 0 }
  }
}

/**
 * B35.8 — what an answer's footer says it cost, booked to `workspaceID`: a priced answer at the catalog's list price (one
 * by a model the catalog does not name, at any price), a shared one at the credits it states, a replay at nothing.
 */
export function bookAnswer(book: ChargeBook, workspaceID: string, footerText: string, catalog: readonly CatalogModel[],
  usdPerLXC: number): { footer: Footer; costUSD: number | undefined } {
  const footer = parseFooter(footerText)
  if (footer.kind === 'priced') {
    const m = catalog.find((c) => c.display_name === footer.model)
    const costUSD = m === undefined ? undefined : listPriceUSD(m, footer.inputTokens, footer.outputTokens)
    // B28.362 — what Lens said it charged is booked as it is.
    if (footer.chargedULXC !== undefined) book.add(workspaceID, footer.chargedULXC, 0, footer.requests)
    // A model the catalog does not name cannot be priced: its charge is anyone's guess.
    else book.add(workspaceID, costUSD === undefined ? 0 : chargeULXC(costUSD, usdPerLXC), costUSD === undefined ? Number.POSITIVE_INFINITY : 0, footer.requests)
    return { footer, costUSD }
  }
  if (footer.kind === 'cache') return { footer, costUSD: 0 }
  if (footer.kind === 'pool') {
    // Lens states a shared answer's charge in credits, shown to two significant figures.
    book.add(workspaceID, footer.figure * 1e6, footer.figure * 1e6 * 0.05 + 1)
    return { footer, costUSD: footer.figure * usdPerLXC }
  }
  return { footer, costUSD: undefined }
}

/**
 * B35.8 — an answered turn, read as the ledger needs it: its footer first, booked (`book`) the moment it is read, then
 * the answer's text. Whatever throws after the footer — the text's read timing out, the scenario's next step — the
 * read-back still expects the spend row this answer wrote.
 */
export async function readAnswered(footerText: () => Promise<string>, answerText: () => Promise<string>,
  book: (footerText: string) => { footer: Footer; costUSD: number | undefined }): Promise<{ footerText: string; footer: Footer; costUSD: number | undefined; answer: string }> {
  const text = (await footerText()).trim()
  const booked = book(text)
  return { footerText: text, ...booked, answer: await answerText() }
}

/**
 * When one compared model's stream started and ended. B54.40 — a page closed before the stream finished ends it
 * there: the scenario has its verdict by then, and nothing is left rejecting with nobody waiting for it.
 */
export function timeStream(r: Request, streams: { started: number; ended?: number }[]): void {
  const s: { started: number; ended?: number } = { started: Date.now() }
  streams.push(s)
  void r.response().then((res) => res?.finished()).catch(() => undefined).finally(() => {
    s.ended = Date.now()
  })
}

export class AppUser {
  readonly user: SyntheticUser
  readonly page: Page
  readonly context: BrowserContext
  private readonly appURL: string
  private readonly cap: SpendCap
  private readonly catalog: CatalogModel[]
  private readonly book: ChargeBook
  private readonly usdPerLXC: number
  private readonly recorder: Recorder | undefined
  /** B25.5 — whose outcome what this browser does now belongs to; run.ts sets it before each scenario. */
  tag: Tag
  private modelName: string
  /** Characters of the open conversation, for the worst-case input estimate. */
  private conversationChars = 0

  private constructor(user: SyntheticUser, context: BrowserContext, page: Page, appURL: string, cap: SpendCap,
    catalog: CatalogModel[], modelName: string, book: ChargeBook, usdPerLXC: number, recorder: Recorder | undefined, tag: Tag) {
    this.user = user
    this.context = context
    this.page = page
    this.appURL = appURL
    this.cap = cap
    this.catalog = catalog
    this.modelName = modelName
    this.book = book
    this.usdPerLXC = usdPerLXC
    this.recorder = recorder
    this.tag = tag
  }

  get modelNameInUse(): string {
    return this.modelName
  }

  /** A fresh browser context signed in as `user`, on the Chat screen with `modelName` chosen. */
  static async signIn(browser: Browser, user: SyntheticUser, opts: {
    appURL: string; syntheticKey: string; cap: SpendCap; catalog: CatalogModel[]; modelName: string; book: ChargeBook
    usdPerLXC: number; recorder?: Recorder; tag?: Tag
    /** B61.1 — a launch run's tester starts on the first screen (B68.7: Chats): Chat is a hidden area, so its composer never shows. */
    home?: boolean
  }): Promise<AppUser> {
    const context = await whileUp(browser, 'opening a browser context', browser.newContext())
    // B27.16 — a sign-in that fails part-way closes what it opened.
    try {
      const tag = opts.tag ?? { scenario: 'sign-in', user: user.index }
      // Watching starts before the first page opens, so sign-in's own requests are recorded too.
      const holder: { app?: AppUser } = {}
      if (opts.recorder !== undefined) watch(context, opts.appURL, opts.recorder, () => holder.app?.tag ?? tag)
      // B34.1 — a person's pace: Lens holds a workspace to 1,000 requests a minute, and every tab reads Lens through the
      // BFF. A tester that reloads Agent Wallets before each click outruns that, so its browser waits its turn.
      const pace = new Pace(API_PER_SECOND, API_BURST)
      await context.route((u) => u.pathname.startsWith('/api/'), async (route) => {
        await pace.take()
        await route.continue()
      })
      const page = await whileUp(browser, 'opening a page', context.newPage())
      // B68.7 — / only sends a person on to /chats now, so the first page is opened at its own address.
      await page.goto(opts.appURL + '/chats')
      // From inside the page, so the request carries the app's own Origin and the cookie lands in
      // this context — exactly the session a person's browser holds.
      const status = await page.evaluate(async ({ u, key }) => {
        const res = await fetch('/auth/synthetic', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Talyvor-Synthetic-Key': key },
          body: JSON.stringify({ workspace_id: u.workspaceID, token: u.token, expires_at: u.expiresAt }),
        })
        return res.status
      }, { u: user, key: opts.syntheticKey })
      if (status !== 200) throw new SignInRefused(`POST /auth/synthetic answered ${status} for ${user.workspaceID}`)
      // B45.1 — Chat opens with its Options and the statement closed, and keeps them open once opened. The scenarios
      // read what is behind them, so this browser has opened both, as a person who uses them has; a first visit is B45.3's.
      await page.evaluate(() => {
        localStorage.setItem('talyvor.chat.options-open', '1')
        localStorage.setItem('talyvor.chat.statement-open', '1')
      })
      const app = new AppUser(user, context, page, opts.appURL, opts.cap, opts.catalog, opts.modelName, opts.book, opts.usdPerLXC,
        opts.recorder, tag)
      holder.app = app
      if (opts.home === true) {
        app.home = true
        await app.openStart()
        return app
      }
      await app.openChat()
      if (!(await app.chooseModel(opts.modelName))) throw new Error(`the model picker does not offer "${opts.modelName}"`)
      return app
    } catch (e) {
      await context.close().catch(() => undefined)
      throw e
    }
  }

  /** B26.18 — a context whose browser has already gone has nothing left to close, and that is not an error. */
  async close(): Promise<void> {
    await this.context.close().catch(() => undefined)
  }

  /** B61.1 — where this tester starts, and goes back to after an ERROR: the first screen (B68.7: Chats) in a launch run, else Chat. */
  home = false

  async openStart(): Promise<void> {
    if (!this.home) return this.openChat()
    // B68.7 — the first screen after the passcode is Chats, at /chats ('/' only redirects there).
    await this.page.goto(this.appURL + '/chats')
    // B17.527 — and waits until Chats has read who is signed in, which is when the app remembers the session
    // (apps/web/src/components/AuthGate.tsx). A tab opened sooner is a browser that was never signed in, and it draws
    // "Checking your session…" at its load event: not the bookmark a person opens, whose browser was signed in before.
    await this.page.waitForFunction(() => localStorage.getItem('talyvor.had-session') === '1')
  }

  async openChat(): Promise<void> {
    await this.page.goto(this.appURL + '/chat')
    await this.page.locator('#chat-message').waitFor({ state: 'visible' })
    // B17.215 — until then the screen is an empty chat that the latest conversation replaces a moment later.
    await this.page.getByText('Reading who is signed in…').waitFor({ state: 'hidden' })
  }

  /**
   * Opens another screen of the app in a second tab of the same browser, signed in as the same user.
   * The Chat tab stays where it is: going back to /chat reopens the latest conversation, which would
   * put the next question into it.
   */
  async tab(path: string): Promise<Page> {
    const browser = this.context.browser()
    const page = await (browser === null ? this.context.newPage() : whileUp(browser, 'opening a tab', this.context.newPage()))
    const t0 = Date.now()
    const res = await page.goto(this.appURL + path)
    this.screenTimed(path, res?.status() ?? 0, Date.now() - t0)
    return page
  }

  /** B25.5 — how long a screen took to open, for the report's timings. */
  screenTimed(path: string, status: number, ms: number): void {
    this.recorder?.hit(this.tag, { kind: 'screen', method: 'GET', path: path.split(/[?#]/)[0], status, ms })
  }

  /** Picks a model in the picker by the name it shows; false, with the picker closed, if it is not offered. */
  async chooseModel(displayName: string): Promise<boolean> {
    const trigger = this.page.locator('button[aria-label^="Model: "], button[aria-label="Choose a model"]').first()
    await trigger.waitFor({ state: 'visible' })
    if ((await trigger.getAttribute('aria-label')) !== `Model: ${displayName}`) {
      await trigger.click()
      await this.page.getByRole('combobox', { name: 'Search models' }).or(this.page.getByLabel('Search models')).first().fill(displayName)
      // An option is named by the model and then its price ("Claude Haiku 4.5 $1.00 / $5.00").
      // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- test-only: the pattern is built from this repo's own source names or the test's own constants, never from a person's input
      const name = new RegExp(`^${displayName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\(selected\\))? \\$`)
      const option = this.page.getByRole('option', { name }).first()
      try {
        await option.waitFor({ state: 'visible', timeout: 5_000 })
      } catch {
        await this.page.keyboard.press('Escape')
        return false
      }
      await option.click()
      await this.page.locator(`button[aria-label="Model: ${displayName}"]`).waitFor({ state: 'visible' })
    }
    this.modelName = displayName
    return true
  }

  async newChat(): Promise<void> {
    this.conversationChars = 0
    // B17.236 — the thread is drawn only once the model catalog is read; before that no question is on screen even with a
    // conversation open, and skipping the click left the question to go into that conversation.
    await this.page.getByText('Reading the model catalog…').waitFor({ state: 'hidden' })
    // The button is disabled on an empty conversation, which is already a new chat.
    if ((await this.page.locator('[data-testid="turn-user"]').count()) === 0) return
    await this.page.getByRole('button', { name: 'New chat' }).first().click()
    await this.page.locator('[data-testid="turn-user"]').first().waitFor({ state: 'detached' })
  }

  /**
   * Asks `question` in the open conversation and waits for the whole answer and its footer. With
   * `lengths`, each length the answer's visible text takes while it arrives; with `files`, they are
   * attached first, as Attach does — or, `attached`, they are in the composer already (dropped there,
   * B28.130) and only counted.
   */
  async ask(question: string, lengths?: number[], files: Attachment[] = [], attached = false): Promise<Turn> {
    // A document is read as input: its whole size counts toward the worst case.
    const hold = this.reserve(question.length + files.reduce((n, f) => n + f.buffer.length, 0))
    const before = await this.page.locator('[data-testid="turn-assistant"]').count()
    if (files.length > 0 && !attached) {
      await this.page.locator('#chat-attach').setInputFiles(files)
      await this.page.getByRole('list', { name: 'Attached documents' }).waitFor({ state: 'visible' })
    }
    if (lengths !== undefined) await this.watchLengths(before)
    await this.page.locator('#chat-message').fill(question)
    await this.page.locator('#chat-message').press('Enter')
    const turn = this.page.locator('[data-testid="turn-assistant"]').nth(before)
    const t = await this.finish(question, turn, hold)
    if (lengths !== undefined) lengths.push(...await this.page.evaluate(() => (window as unknown as { e2eLengths?: number[] }).e2eLengths ?? []))
    return t
  }

  /**
   * B28.130 — drags `files` onto the chat as a person drags them from the desktop and waits for the overlay that says
   * where to drop them. The function returned drops them and waits for them in the composer.
   */
  async dragFiles(files: Attachment[]): Promise<() => Promise<void>> {
    const dataTransfer = await this.page.evaluateHandle((list) => {
      const dt = new DataTransfer()
      for (const f of list) dt.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.mimeType }))
      return dt
    }, files.map((f) => ({ name: f.name, mimeType: f.mimeType, data: f.buffer.toString('base64') })))
    const box = this.page.locator('#chat-message')
    await box.dispatchEvent('dragenter', { dataTransfer })
    await box.dispatchEvent('dragover', { dataTransfer })
    await this.page.getByTestId('drop-overlay').waitFor({ state: 'visible' })
    return async () => {
      await box.dispatchEvent('drop', { dataTransfer })
      await this.page.getByRole('list', { name: 'Attached documents' }).waitFor({ state: 'visible' })
    }
  }

  /**
   * B27.16 — records, inside the page, each length the `nth` answer's text takes until its footer appears.
   * Read from here every 40 ms instead, a loaded machine's round trips missed the 30 ms between pieces and
   * saw too few states of an answer that did stream.
   */
  private async watchLengths(nth: number): Promise<void> {
    await this.page.evaluate((n) => {
      const seen: number[] = []
      ;(window as unknown as { e2eLengths?: number[] }).e2eLengths = seen
      const observer = new MutationObserver(() => {
        const li = document.querySelectorAll('[data-testid="turn-assistant"]')[n]
        if (li === undefined) return
        if (li.querySelector('[data-testid="turn-cost"]') !== null) return observer.disconnect()
        const len = (li.textContent ?? '').length
        if (seen[seen.length - 1] !== len) seen.push(len)
      })
      observer.observe(document.body, { subtree: true, childList: true, characterData: true })
    }, nth)
  }

  /**
   * B28.78 — asks `question` and presses Stop before any of the answer has arrived, which leaves an empty
   * answer in the conversation. The request is held inside this browser until Stop and never reaches
   * the app's server, so it costs nothing and Stop is never too late.
   */
  async stopBeforeAnswer(question: string): Promise<void> {
    const stream = '**/api/ai/stream/**'
    let release = (): void => undefined
    const held = new Promise<void>((r) => {
      release = r
    })
    await this.page.route(stream, async (route) => {
      await held
      // The page has already given the request up; nothing is left to refuse.
      await route.abort().catch(() => undefined)
    }, { times: 1 })
    try {
      await this.page.locator('#chat-message').fill(question)
      await this.page.locator('#chat-message').press('Enter')
      await this.page.getByRole('button', { name: 'Stop' }).click()
      await this.page.getByRole('button', { name: 'Send' }).waitFor({ state: 'visible' })
    } finally {
      release()
      await this.page.unroute(stream).catch(() => undefined)
    }
    // The question stays in the conversation and is sent again with the next one.
    this.conversationChars += question.length
  }

  /**
   * B28.81 — asks `question` and has its answer arrive as `sse`, a stream this browser makes up in the app
   * server's place: a blank answer, or one cut off at the length limit, which no real model sends on demand.
   * The request never leaves the browser, so it costs nothing. Returns the answer once it has ended.
   */
  async askAnswered(question: string, sse: string): Promise<Locator> {
    const stream = '**/api/ai/stream/**'
    // B35.8 — the newest answer once the made-up one is in: a conversation Chat reopened under the question would put
    // older answers at the index counted before it was sent.
    const turn = this.page.locator('[data-testid="turn-assistant"]').last()
    let answered = (): void => undefined
    const madeUp = new Promise<void>((r) => {
      answered = r
    })
    await this.page.route(stream, async (route) => {
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse })
      answered()
    }, { times: 1 })
    try {
      await this.page.locator('#chat-message').fill(question)
      await this.page.locator('#chat-message').press('Enter')
      // B35.8 — the route stays until the made-up answer is in: a question sent after it went would be asked of the model
      // for real, charged, and never booked.
      await timedOut(madeUp, ANSWER_TIMEOUT_MS, `the question "${question}" was never sent for its made-up answer`)
      await turn.locator('[data-testid="turn-blank"], [data-testid="turn-cost"]').first().waitFor({ state: 'visible', timeout: ANSWER_TIMEOUT_MS })
    } finally {
      await this.page.unroute(stream).catch(() => undefined)
    }
    this.conversationChars += question.length + sse.length
    return turn
  }

  /**
   * B28.348 — asks `question` and has it refused with `status` and Lens's JSON `body`, made up in the app
   * server's place: a spending cap, a used-up budget, a chat at its limit, which no test workspace reaches
   * on demand. The request never leaves the browser, so it costs nothing. Returns the refusal line.
   */
  async askRefused(question: string, status: number, body: string): Promise<Locator> {
    const stream = '**/api/ai/stream/**'
    const alert = this.page.locator('ol ~ p[role="alert"]')
    await this.page.route(stream, (route) => route.fulfill({ status, contentType: 'application/json', body }), { times: 1 })
    try {
      await this.page.locator('#chat-message').fill(question)
      await this.page.locator('#chat-message').press('Enter')
      await alert.waitFor({ state: 'visible', timeout: ANSWER_TIMEOUT_MS })
    } finally {
      await this.page.unroute(stream).catch(() => undefined)
    }
    this.conversationChars += question.length
    return alert
  }

  /** B28.81 — presses Retry on a blank last answer — the model is asked afresh — and reads the new answer. */
  async retry(question: string): Promise<Turn> {
    const hold = this.reserve(0)
    const last = this.page.locator('[data-testid="turn-assistant"]').last()
    await last.getByRole('button', { name: 'Retry' }).click()
    return this.finish(question, last, hold)
  }

  /** Presses Regenerate on the last answer — the model is asked afresh — and reads the new answer. */
  async regenerate(question: string): Promise<Turn> {
    const hold = this.reserve(0)
    const last = this.page.locator('[data-testid="turn-assistant"]').last()
    await last.locator('[data-testid="turn-cost"]').evaluate((el) => el.setAttribute('data-e2e-old', '1'))
    await last.getByRole('button', { name: 'Regenerate' }).click()
    return this.finish(question, this.page.locator('[data-testid="turn-assistant"]').last(), hold)
  }

  /**
   * B28.368 — asks `question` with its request's max_tokens set to `max` in place of Chat's, so the model stops at its
   * length limit, which no model does on demand. The request otherwise goes to the app server as Chat made it.
   */
  async askWithMaxTokens(question: string, max: number): Promise<Turn> {
    const stream = '**/api/ai/stream/**'
    await this.page.route(stream, async (route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>
      await route.continue({ postData: JSON.stringify({ ...body, max_tokens: max }) })
    }, { times: 1 })
    try {
      return await this.ask(question)
    } finally {
      await this.page.unroute(stream).catch(() => undefined)
    }
  }

  /**
   * B28.368 — presses Continue under the last answer, which the model cut off, and reads the answer once what it added is
   * in. Its footer then counts both requests; the first was booked when its answer was read, so it is taken back out.
   */
  async continueAnswer(question: string): Promise<Turn> {
    const hold = this.reserve(0)
    const last = this.page.locator('[data-testid="turn-assistant"]').last()
    const cost = last.locator('[data-testid="turn-cost"]')
    const before = new ChargeBook()
    bookAnswer(before, this.user.workspaceID, (await cost.innerText()).trim(), this.catalog, this.usdPerLXC)
    const earlier = before.of(this.user.workspaceID)
    await cost.evaluate((el) => el.setAttribute('data-e2e-old', '1'))
    await last.getByRole('button', { name: 'Continue' }).click()
    return this.finish(question, last, hold, () => this.book.add(this.user.workspaceID, -earlier.ulxc, 0, -earlier.count))
  }

  /**
   * B28.366 — presses Edit on the `nth` question (from 0), puts `question` in its place and sends it: the thread is asked
   * again from that turn, and the turns after it are dropped. Reads the new answer, the `nth` answer in the thread.
   */
  async editAndResend(nth: number, question: string): Promise<Turn> {
    const hold = this.reserve(question.length)
    await this.page.locator('[data-testid="turn-assistant"]').nth(nth).locator('[data-testid="turn-cost"]')
      .evaluate((el) => el.setAttribute('data-e2e-old', '1'))
    await this.page.locator('[data-testid="turn-user"]').nth(nth).getByRole('button', { name: 'Edit' }).click()
    const form = this.page.getByRole('form', { name: 'Edit question' })
    await form.getByRole('textbox').fill(question)
    await form.getByRole('button', { name: 'Send' }).click()
    return this.finish(question, this.page.locator('[data-testid="turn-assistant"]').nth(nth), hold)
  }

  /**
   * B28.364 — presses "Re-ask with <model>" under the last answer: the question is asked afresh of that model, which the
   * conversation then keeps. Reads the new answer.
   */
  async reaskWith(question: string, displayName: string): Promise<Turn> {
    this.modelName = displayName
    const hold = this.reserve(0)
    const last = this.page.locator('[data-testid="turn-assistant"]').last()
    await last.locator('[data-testid="turn-cost"]').evaluate((el) => el.setAttribute('data-e2e-old', '1'))
    await last.getByRole('button', { name: `Re-ask with ${displayName}` }).click()
    return this.finish(question, this.page.locator('[data-testid="turn-assistant"]').last(), hold)
  }

  /**
   * B28.369 — one question to the models named, side by side on /chat/compare, in a tab of its own: each column's model
   * chosen in its picker, the question sent once, and every column read when it finishes — its footer booked the moment
   * it is read, as an answer in Chat is. `lengths` is each column's answer length every time it changed before its footer
   * appeared, recorded inside the page; `streams` is when each request to the model started and ended, from the browser.
   * A model the page does not offer comes back as undefined, with nothing sent.
   */
  async compare(question: string, displayNames: readonly string[]): Promise<Compared | undefined> {
    const page = await this.tab('/chat/compare')
    const box = page.locator('#compare-question')
    await box.waitFor({ state: 'visible' })
    for (const [i, name] of displayNames.entries()) {
      const column = page.getByRole('group', { name: `Column ${i + 1}` })
      const trigger = column.locator('button[aria-label^="Model: "]')
      if ((await trigger.getAttribute('aria-label')) === `Model: ${name}`) continue
      await trigger.click()
      await column.getByLabel('Search models').fill(name)
      const option = column.getByRole('option', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\(selected\\))? \\$`) }).first()
      try {
        await option.waitFor({ state: 'visible', timeout: 5_000 })
      } catch {
        await page.close()
        return undefined
      }
      await option.click()
      await column.locator(`button[aria-label="Model: ${name}"]`).waitFor({ state: 'visible' })
    }
    const holds = displayNames.map((name) => {
      const m = this.catalog.find((c) => c.display_name === name)
      if (m === undefined) throw new Error(`the catalog has no model named "${name}"`)
      return this.cap.reserve(listPriceUSD(m, worstInputTokens(question.length), CHAT_MAX_OUTPUT_TOKENS))
    })
    const streams: { started: number; ended?: number }[] = []
    page.on('request', (r) => {
      if (r.url().includes('/api/ai/stream/')) timeStream(r, streams)
    })
    await page.evaluate((n) => {
      const w = window as unknown as { e2eCompareLengths?: number[][] }
      w.e2eCompareLengths = Array.from({ length: n }, () => [])
      const watch = () => {
        document.querySelectorAll('[data-testid="compare-column"]').forEach((col, i) => {
          if (col.querySelector('[data-testid="compare-cost"]') !== null) return
          const len = (col.querySelector('[data-testid="turn-reply"]')?.textContent ?? '').length
          const seen = w.e2eCompareLengths?.[i]
          if (seen !== undefined && len > 0 && seen[seen.length - 1] !== len) seen.push(len)
        })
        requestAnimationFrame(watch)
      }
      requestAnimationFrame(watch)
    }, displayNames.length)
    await box.fill(question)
    await box.press('Enter')
    const columns: ComparedColumn[] = []
    try {
      for (const [i, name] of displayNames.entries()) {
        const col = page.locator('[data-testid="compare-column"]').nth(i)
        const footer = col.getByTestId('compare-cost')
        await footer.or(col.getByTestId('compare-failure')).or(col.getByTestId('compare-blank')).first().waitFor({ state: 'visible', timeout: ANSWER_TIMEOUT_MS })
        if (!(await footer.isVisible())) {
          this.cap.settle(holds[i], undefined)
          columns.push({ model: name, answer: '', footerText: '', footer: { kind: 'unreadable', text: '' }, error: (await col.getByTestId('compare-failure').or(col.getByTestId('compare-blank')).first().innerText()).trim() })
          continue
        }
        const read = await readAnswered(() => footer.innerText(), async () => (await col.getByTestId('turn-reply').innerText()).trim(), (text) => {
          const booked = bookAnswer(this.book, this.user.workspaceID, text, this.catalog, this.usdPerLXC)
          this.cap.settle(holds[i], booked.costUSD)
          return booked
        })
        columns.push({ model: name, answer: read.answer, footerText: read.footerText, footer: read.footer, costUSD: read.costUSD })
      }
    } catch (e) {
      for (const h of holds.slice(columns.length)) this.cap.settle(h, undefined)
      throw e
    }
    const lengths = await page.evaluate(() => (window as unknown as { e2eCompareLengths?: number[][] }).e2eCompareLengths ?? [])
    return { page, columns, lengths, streams }
  }

  private reserve(extraChars: number): Hold {
    const m = this.model()
    const worstIn = worstInputTokens(this.conversationChars + extraChars)
    return this.cap.reserve(listPriceUSD(m, worstIn, CHAT_MAX_OUTPUT_TOKENS))
  }

  /** `rebooked`, B28.368 — called once the answer's footer is booked, for a footer that counts a request booked before. */
  private async finish(question: string, turn: Locator, hold: Hold, rebooked?: () => void): Promise<Turn> {
    const footer = turn.locator('[data-testid="turn-cost"]:not([data-e2e-old])')
    // The Chat screen's own failure line sits beside the turns (Chat.tsx); nothing else on the page.
    const alert = this.page.locator('ol ~ p[role="alert"]')
    try {
      await footer.or(alert).first().waitFor({ state: 'visible', timeout: ANSWER_TIMEOUT_MS })
    } catch (e) {
      this.cap.settle(hold, undefined)
      if (!(e instanceof Error && e.name === 'TimeoutError')) throw e
      const stalled: Stalled = {
        question,
        box: await this.page.locator('#chat-message').inputValue().catch(() => ''),
        uploading: (await this.page.locator('[data-testid="attachment-uploading"] span').allInnerTexts().catch(() => [])),
        partial: (await turn.count()) > 0 ? (await turn.innerText().catch(() => '')).trim() : undefined,
      }
      throw new Error(noAnswer(stalled, ANSWER_TIMEOUT_MS / 1000))
    }
    if (!(await footer.isVisible())) {
      const error = (await alert.first().innerText()).trim()
      // A refused request may still have reached the provider; count it at its worst.
      this.cap.settle(hold, undefined)
      // B35.8 — the testers' network, not the feature: an ERROR, and an answer the ledger may or may not hold.
      if (networkDrop(error) !== undefined) {
        this.book.lost(this.user.workspaceID)
        throw new NetworkDropped(`the answer to "${question.slice(0, 80)}" was refused for a network drop: ${error}`)
      }
      return { question, answer: '', footerText: '', footer: { kind: 'unreadable', text: error }, costUSD: undefined, error }
    }
    const read = await readAnswered(() => footer.innerText(), () => turn.evaluate((li) => {
      const root = li.firstElementChild
      if (root === null) return ''
      return Array.from(root.children)
        .filter((c) => !c.classList.contains('sr-only') && c.querySelector('[data-testid="turn-cost"]') === null)
        .map((c) => (c as HTMLElement).innerText)
        .join('\n')
        .trim()
    }), (text) => {
      const booked = bookAnswer(this.book, this.user.workspaceID, text, this.catalog, this.usdPerLXC)
      this.cap.settle(hold, booked.costUSD)
      rebooked?.()
      return booked
    })
    this.conversationChars += question.length + read.answer.length
    return { question, answer: read.answer, footerText: read.footerText, footer: read.footer, costUSD: read.costUSD }
  }

  private model(): CatalogModel {
    // B28.363 — Auto may be served by any chat model: the spend cap holds the dearest.
    const m = this.modelName === 'Auto (cheapest good)'
      ? this.catalog.filter((c) => c.output_per_1m > 0).sort((x, y) => y.input_per_1m + y.output_per_1m - x.input_per_1m - x.output_per_1m)[0]
      : this.catalog.find((c) => c.display_name === this.modelName)
    if (m === undefined) throw new Error(`the catalog has no model named "${this.modelName}"`)
    return m
  }
}

/**
 * B25.5 — records what a browser context does for the coverage map: every screen its pages open (by
 * the address, client-side navigations included), every request to the BFF (/api, /auth, and each page
 * load) with its status, its time and the screen that made it, and every uncaught page error. Each is
 * filed under the tag current when it STARTED, so a slow answer is not credited to the next scenario.
 */
function watch(context: BrowserContext, appURL: string, rec: Recorder, tag: () => Tag): void {
  const origin = new URL(appURL).origin
  const started = new WeakMap<Request, { at: number; tag: Tag; from: string }>()
  const bff = (url: URL, req: Request) => url.origin === origin && (/^\/(api|auth)\//.test(url.pathname) || req.isNavigationRequest())
  context.on('request', (req) => {
    let from = ''
    try {
      from = new URL(req.frame().url()).pathname
    } catch {
      // a worker's request has no frame
    }
    started.set(req, { at: Date.now(), tag: { ...tag() }, from })
  })
  const done = (req: Request, status: number) => {
    const url = new URL(req.url())
    const s = started.get(req)
    if (s === undefined || !bff(url, req)) return
    started.delete(req)
    rec.hit(s.tag, { kind: 'bff', method: req.method(), path: url.pathname, status, ms: Date.now() - s.at,
      from: req.isNavigationRequest() ? url.pathname : s.from })
  }
  // B34.5 — at its answer, not once its body is read: a body the page never reads (a revoke's, a restore's) never
  // "finishes", so the request was never recorded and its route read "not covered" though a scenario reached it.
  context.on('response', (res) => done(res.request(), res.status()))
  context.on('requestfailed', (req) => done(req, 0))
  const page = (p: Page) => {
    p.on('framenavigated', (f) => {
      if (f !== p.mainFrame()) return
      const url = new URL(f.url())
      if (url.origin === origin) rec.hit(tag(), { kind: 'screen', method: 'GET', path: url.pathname, status: 200 })
    })
    p.on('pageerror', (e) => {
      let where = ''
      try {
        where = new URL(p.url()).pathname
      } catch {
        // a page closing as it errs
      }
      rec.pageError(tag(), where, e.message)
    })
  }
  context.on('page', page)
}
