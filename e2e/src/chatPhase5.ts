// B68.105 — Talyvor Chat Phase 5 (B68.58 to B68.60, B68.93, B68.97), two scenarios, each once a run on testers of their own.
//
// sign-in-with-talyvor: a business tester registers a test site (a .test address, B68.58). The site's browser opens
//   /signin/authorize and is sent to the page that shows the code; the person's phone, a headless chat device built from
//   the phone's own native/mls (mlsHeadless.ts), reads the ask, which names the address the browser goes back to (B68.97),
//   and signs SignInApprovalMessage over exactly it. The browser is handed the code once and the site swaps it, with its
//   PKCE verifier, for an ID token signed with a key from Lens's jwks and a userinfo of sub, name and checked_adult only.
//   A reused code, an unregistered address and an unsigned approval (none, and one over another address) are refused.
//   The per-site cap (B68.93, 100 waiting by default) is not reachable within a run: its 429 is not checked, and the
//   verdict says so.
// connect-agent: a builder's Ed25519 key signs a connect code (B68.60) asking for its own account, its own card, to pay
//   up to £5 on its own and to read chats. The owner reads exactly those asks, what it never gets and what the builder
//   sees (["account_name"]), and approves with the workspace's device key (its passkey where Lens refuses a test device
//   key, said in the verdict); exactly one agent is made, its rules asking above 500 GBP. A code asking for the balance
//   or other agents is refused whole; the used code is 410; the builder takes the agent's key once, and again 410.
// B68.64 — web-linked: a computer is linked to a person's chats as B68.55 to B68.63 do it on the web. The computer's own
//   headless device makes fresh keys and asks Lens for a pairing; the person's phone signs the pairing and the computer's
//   key (native/mls op 30, as it does on scanning the code), and Lens lists the computer as the person's web device once.
//   The phone adds it to a chat with a contact, and it reads the contact's message. Once the phone removes it (revoked at
//   Lens and taken out of the chat by the phone's Commit), Lens refuses it the chat and the contact's next message does
//   not open on it even as ciphertext. A pairing with no signature, one signed over another key and a second approval are
//   refused.
//
// Nothing here asks a model or moves money.

import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto'
import { fail } from './bank.ts'
import { b64, play, redact, runDeps as chatDeps, Tester, testers, twoInAChat, unb64, utf8, type ChatDeps, type Traffic } from './chatPhase2.ts'
import { softDevice } from './deviceKeyApproval.ts'
import { Op } from './mlsHeadless.ts'
import type { Scenario, ScenarioCtx, Verdict } from './scenarios.ts'

const ITEMS = ['B68.58', 'B68.59', 'B68.60', 'B68.93', 'B68.97', 'B68.105'] as const
const PAY_UP_TO_MINOR = 500
/** What a site may learn of a person, as Lens's discovery lists its claims: never an email, a phone or a date of birth. */
const ID_CLAIMS = ['iss', 'sub', 'aud', 'exp', 'iat', 'auth_time', 'nonce', 'name', 'checked_adult']

/** A site's browser and server reaching Lens's public sign-in routes: no credential, a redirect answered, never followed. */
export interface SiteWire {
  site(method: string, path: string, body?: string, headers?: Record<string, string>): Promise<{ status: number; location: string; text: string }>
}

export type Phase5Deps = ChatDeps & SiteWire

export function runDeps(ctx: ScenarioCtx): Phase5Deps {
  const lens = ctx.env.lens
  return {
    ...chatDeps(ctx),
    site: async (method, path, body, headers) => {
      const r = await lens.site(method, path, body, headers)
      return { status: r.status, location: r.headers.get('location') ?? '', text: r.text }
    },
  }
}

/** What the evidence may show of a sign-in: never its code, wait token, verifier or tokens. */
export function hush(text: string): string {
  return redact(text)
    .replace(/"(access_token|id_token|code|wait|redirect_to|code_verifier)"\s*:\s*"(?:[^"\\]|\\.)*("|$)/g, '"$1":"…"')
    .replace(/([?&#;](?:request|code|wait|code_verifier|code_challenge|state|nonce)=)[^&\s"]+/g, '$1…')
}

async function siteCall(d: Phase5Deps, ctx: ScenarioCtx, note: string, method: string, path: string, body?: string, headers?: Record<string, string>) {
  const r = await d.site(method, path, body, headers)
  ctx.evidence.push({ note: `${note}: ${method} ${path.split('?')[0]}`, answer: r.location ? `${r.status} → ${hush(r.location.split('#')[0])}` : `${r.status} ${hush(r.text).slice(0, 300)}` })
  let value: Record<string, unknown> = {}
  try {
    value = JSON.parse(r.text) as Record<string, unknown>
  } catch {
    // not JSON: value stays empty
  }
  return { ...r, value }
}

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString()
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' }

/** The JWT's claims, once its ES256 signature verifies with one of `keys`; undefined when none does. */
function verifiedClaims(jwt: string, keys: { kid?: string; kty: string; crv: string; x: string; y: string }[]): Record<string, unknown> | undefined {
  const [head, payload, sig] = jwt.split('.')
  if (!head || !payload || !sig) return undefined
  const { kid, alg } = JSON.parse(Buffer.from(head, 'base64url').toString()) as { kid?: string; alg?: string }
  if (alg !== 'ES256') return undefined
  for (const k of keys.filter((j) => j.kid === kid)) {
    const key = createPublicKey({ key: { kty: k.kty, crv: k.crv, x: k.x, y: k.y }, format: 'jwk' })
    if (verify('sha256', Buffer.from(`${head}.${payload}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))) {
      return JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<string, unknown>
    }
  }
  return undefined
}

interface SiteAsk { request_id: string; client_id: string; site: string; host: string; redirect_uri: string; status: string; gets: Record<string, unknown> }

export async function signInWithTalyvorRun(ctx: ScenarioCtx, deps?: Phase5Deps): Promise<Verdict> {
  return play<Phase5Deps>(ctx, deps, async (d: Phase5Deps, t: Traffic) => {
    const [business, person] = await testers(d, t, 2)
    try {
      const tag = randomBytes(5).toString('hex')
      const back = `https://nightly-${tag}.test/callback`
      const site = await business.must<{ client_id: string; test: boolean; redirect_uris: string[] }>('POST', '/v1/workspaces/{ws}/signin-sites',
        { name: `Nightly Test Site ${tag}`, logo_url: '', redirect_uris: [back] }, [201], `${business.name} registers a test site`)
      if (!site.test || site.redirect_uris?.[0] !== back) return fail(`a site returning to ${back} must be registered as a test site with that address; Lens answered ${JSON.stringify(site)}`)
      await person.turnOnChats(d.device)

      const verifier = b64(randomBytes(32))
      const state = b64(randomBytes(12))
      const nonce = b64(randomBytes(12))
      const authorize = (redirect: string) => '/signin/authorize?' + new URLSearchParams({
        response_type: 'code', client_id: site.client_id, redirect_uri: redirect, scope: 'openid profile', state, nonce,
        code_challenge: b64(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
      }).toString()

      const stray = await siteCall(d, ctx, 'the browser asks to go back to an address the site did not register', 'GET', authorize(`https://nightly-${tag}.test/elsewhere`))
      if (stray.status !== 400 || stray.location !== '') return fail(`an address the site did not register must be refused 400 with no redirect; Lens answered ${stray.status}${stray.location ? ' and redirected' : ''}`)

      const opened = await siteCall(d, ctx, "the site's browser opens Sign in with Talyvor", 'GET', authorize(back))
      const fragment = new URLSearchParams(opened.location.split('#')[1] ?? '')
      const requestID = fragment.get('request') ?? ''
      const wait = fragment.get('wait') ?? ''
      if (opened.status !== 302 || !requestID || !wait) return fail(`/signin/authorize must send the browser to the page with the request and its wait token in the fragment; Lens answered ${opened.status}`)

      const ask = await person.must<SiteAsk>('GET', `/v1/signin/requests/${requestID}`, undefined, [200], `${person.name}'s phone reads the sign-in`)
      const gets = Object.keys(ask.gets ?? {}).sort()
      if (ask.client_id !== site.client_id || ask.redirect_uri !== back || ask.host !== `nightly-${tag}.test` || ask.status !== 'waiting') {
        return fail(`the phone must be shown the site, its host and the exact address it goes back to (${back}), waiting; Lens showed ${JSON.stringify({ ...ask, gets: undefined })}`)
      }
      if (gets.join() !== 'checked_adult,name' || ask.gets.name !== person.name) return fail(`the phone must show that the site gets ${person.name}'s name and checked adult only; it shows ${JSON.stringify(ask.gets)}`)

      const waiting = (when: string) =>
        siteCall(d, ctx, `the browser waits (${when})`, 'POST', `/signin/requests/${requestID}/wait`, JSON.stringify({ wait }), { 'Content-Type': 'application/json' })
      const none = await person.ask('POST', `/v1/signin/requests/${requestID}/approve`, { device_id: person.deviceID })
      const [elsewhere] = await person.device().call(Op.signIn, [utf8(requestID), utf8(site.client_id), utf8(`https://nightly-${tag}.test/elsewhere`)])
      const other = await person.ask('POST', `/v1/signin/requests/${requestID}/approve`, { device_id: person.deviceID, signature: b64(elsewhere) })
      const still = await waiting('after the unsigned approvals')
      if (none.status < 400 || none.status >= 500 || other.status !== 403 || still.value.status !== 'waiting') {
        return fail(`an approval with no signature, and one signed over another address, must each be refused and the sign-in still waiting; Lens answered ${none.status} and ${other.status}, and the browser reads ${String(still.value.status)}`)
      }

      const [signature] = await person.device().call(Op.signIn, [utf8(requestID), utf8(site.client_id), utf8(back)])
      await person.must('POST', `/v1/signin/requests/${requestID}/approve`, { device_id: person.deviceID, signature: b64(signature) }, [200], `${person.name} approves on the phone`)
      const done = await waiting('after the approval')
      const to = typeof done.value.redirect_to === 'string' ? new URL(done.value.redirect_to) : undefined
      const code = to?.searchParams.get('code') ?? ''
      if (done.value.status !== 'approved' || !to || `${to.origin}${to.pathname}` !== back || to.searchParams.get('state') !== state || !code) {
        return fail(`once approved, the browser must be sent back to ${back} with the code and its own state; it read ${String(done.value.status)}`)
      }

      const swap = () => siteCall(d, ctx, 'the site swaps the code', 'POST', '/signin/token',
        form({ grant_type: 'authorization_code', code, client_id: site.client_id, redirect_uri: back, code_verifier: verifier }), FORM)
      const grant = await swap()
      if (grant.status !== 200 || typeof grant.value.id_token !== 'string' || typeof grant.value.access_token !== 'string') return fail(`the site must swap its code once for an ID token; Lens answered ${grant.status}`)
      const jwks = await siteCall(d, ctx, "the site reads Lens's keys", 'GET', '/signin/jwks')
      const claims = verifiedClaims(grant.value.id_token, (jwks.value.keys ?? []) as never)
      if (!claims) return fail("the ID token must be ES256, signed with a key from Lens's /signin/jwks")
      const extra = Object.keys(claims).filter((k) => !ID_CLAIMS.includes(k))
      if (extra.length > 0 || claims.aud !== site.client_id || claims.nonce !== nonce || claims.name !== person.name || claims.checked_adult !== ask.gets.checked_adult) {
        return fail(`the ID token must be for this site and nonce, naming ${person.name} and checked adult ${String(ask.gets.checked_adult)} only; it holds ${JSON.stringify({ ...claims, sub: '…' })}`)
      }
      const info = await siteCall(d, ctx, "the site reads the person's userinfo", 'GET', '/signin/userinfo', undefined, { Authorization: `Bearer ${grant.value.access_token}` })
      if (info.status !== 200 || Object.keys(info.value).sort().join() !== 'checked_adult,name,sub' || info.value.sub !== claims.sub || info.value.name !== person.name) {
        return fail(`userinfo must answer sub, name and checked_adult only, as the ID token says; it answered ${info.status} with ${Object.keys(info.value).sort().join(', ')}`)
      }
      const again = await swap()
      if (again.status !== 400 || again.value.error !== 'invalid_grant') return fail(`a code works once: swapped again it must be 400 invalid_grant; Lens answered ${again.status} ${String(again.value.error)}`)

      return { pass: true, detail: `${business.name}'s test site sent the browser to Talyvor; ${person.name}'s phone read the ask naming ${back} and signed it; the site swapped the code once for a verified ID token and a userinfo of sub, name and checked adult (${String(ask.gets.checked_adult)}) only. Refused: an unregistered address (400), an approval with no signature (${none.status}) and one over another address (403), the reused code (400). The per-site cap's 429 was not checked: 100 waiting sign-ins by default is not reachable within a run` }
    } finally {
      person.close()
      business.close()
    }
  }, runDeps)
}

interface Ask { kind: string; currency?: string; up_to_minor?: number }
interface ConnectView { request: string; name: string; asks: Ask[]; never_gets: string[]; builder_sees: string[]; challenge: string }

/** An agent's builder, in software: its Ed25519 key signs the connect code and, later, the taking of the agent's key. */
export function softBuilder() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const raw = (publicKey.export({ format: 'jwk' }) as { x: string }).x
  return {
    code(name: string, asks: readonly Ask[], extra: Record<string, unknown> = {}): string {
      const request = Buffer.from(JSON.stringify({ key: raw, name, built_by: 'Nightly Builders', runs_on: 'Nightly test runner', asks,
        nonce: randomBytes(16).toString('hex'), issued_at: new Date().toISOString(), ...extra }))
      const prefix = 'talyvor-agent-v1:'
      return `${prefix}${b64(request)}.${b64(sign(null, Buffer.concat([Buffer.from(prefix), request]), privateKey))}`
    },
    take(request: string) {
      const at = new Date().toISOString()
      return { at, signature: b64(sign(null, Buffer.from(`talyvor-agent-key-v1:${request}:${at}`), privateKey)) }
    },
  }
}

/** The workspace's device key the owner approves with, or its passkey where Lens refuses a test device key. */
async function ownerKey(owner: Tester): Promise<{ via: string; assert: (challenge: string) => unknown }> {
  const ch = await owner.ask<{ challenge: string }>('POST', '/v1/money/devices/challenge', {})
  const phone = softDevice()
  const reg = ch.value?.challenge ? await owner.ask<{ id: string }>('POST', '/v1/money/devices', phone.register(ch.value.challenge, 'Nightly phone')) : undefined
  if (reg?.status === 201 && reg.value?.id) {
    const id = reg.value.id
    return { via: 'the device key', assert: (c) => phone.assert(id, c) }
  }
  await owner.addPasskey()
  return { via: `the passkey (Lens refused a test device key: ${reg?.status ?? ch.status})`, assert: (c) => owner.signPasskey(c) }
}

export async function connectAgentRun(ctx: ScenarioCtx, deps?: ChatDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, t) => {
    const [owner] = await testers(d, t, 1)
    const agents = async () => (await owner.must<{ agents: { id: string; name: string }[] | null }>('GET', '/v1/workspaces/{ws}/agents', undefined, [200], `${owner.name} lists the agents`)).agents ?? []
    const key = await ownerKey(owner)
    const builder = softBuilder()
    const name = `Nightly Connected ${randomBytes(4).toString('hex')}`
    const asks: Ask[] = [{ kind: 'account' }, { kind: 'card' }, { kind: 'pay', currency: 'GBP', up_to_minor: PAY_UP_TO_MINOR }, { kind: 'read_chats' }]
    const before = await agents()

    // Asking for more is refused whole, before anything is made.
    const wider: string[] = []
    for (const [what, code] of [
      ['the balance', builder.code(name, [...asks, { kind: 'balance' }])],
      ['other agents', builder.code(name, [...asks, { kind: 'other_agents' }])],
      ['a field beyond the asks', builder.code(name, asks, { scopes: ['balance'] })],
    ] as const) {
      const r = await owner.ask('POST', '/v1/workspaces/{ws}/agent-connects/read', { code })
      if (r.status !== 400) wider.push(`a code asking for ${what} must be refused 400; Lens answered ${r.status}`)
      const c = await owner.ask('POST', '/v1/workspaces/{ws}/agent-connects', { code, assertion: key.assert(b64(randomBytes(32))) })
      if (c.status < 400) wider.push(`connecting a code asking for ${what} must be refused; Lens answered ${c.status}`)
    }
    if (wider.length > 0) return fail(wider.join('; '))
    if ((await agents()).length !== before.length) return fail('a refused code must make no agent')

    const code = builder.code(name, asks)
    const view = await owner.must<ConnectView>('POST', '/v1/workspaces/{ws}/agent-connects/read', { code }, [200], `${owner.name}'s phone reads the agent's code`)
    if (JSON.stringify(view.asks) !== JSON.stringify(asks) || view.name !== name) return fail(`the owner must be shown exactly the agent's asks; Lens showed ${JSON.stringify(view.asks)}`)
    if (!['balance', 'other_agents'].every((n) => view.never_gets?.includes(n)) || JSON.stringify(view.builder_sees) !== '["account_name"]') {
      return fail(`the owner must be told the agent never gets the balance or other agents, and its builder sees the account's name only; Lens showed never_gets ${JSON.stringify(view.never_gets)}, builder_sees ${JSON.stringify(view.builder_sees)}`)
    }
    const take = () => t.ask({ ...owner.user, token: '' }, 'POST', `/agent-connects/${view.request}/key`, builder.take(view.request))
    const early = await take()
    if (early.status !== 404) return fail(`the builder must not get a key before the owner approves; Lens answered ${early.status}`)

    const assertion = key.assert(view.challenge)
    const made = await owner.must<{ agent: { id: string; name: string }; rules: { currency: string; approval_above_minor: number } }>('POST',
      '/v1/workspaces/{ws}/agent-connects', { code, assertion }, [201], `${owner.name} approves with ${key.via}`)
    const after = await agents()
    const added = after.filter((a) => !before.some((b) => b.id === a.id))
    if (added.length !== 1 || added[0].id !== made.agent.id || added[0].name !== name) return fail(`approving must make exactly one agent, ${name}; the workspace gained ${JSON.stringify(added)}`)
    const rules = await owner.must<{ currency: string; approval_above_minor: number }>('GET', `/v1/workspaces/{ws}/agents/${made.agent.id}/rules`, undefined, [200], `${owner.name} reads its rules`)
    if (rules.currency !== 'GBP' || rules.approval_above_minor !== PAY_UP_TO_MINOR) return fail(`the agent must ask a person above ${PAY_UP_TO_MINOR} GBP, as it asked; its rules are ${rules.currency} above ${rules.approval_above_minor}`)

    const reread = await owner.ask('POST', '/v1/workspaces/{ws}/agent-connects/read', { code })
    const reused = await owner.ask('POST', '/v1/workspaces/{ws}/agent-connects', { code, assertion })
    if (reread.status !== 410 || reused.status !== 410 || (await agents()).length !== after.length) {
      return fail(`a code connects once: read again and connected again it must be 410 with no agent made; Lens answered ${reread.status} and ${reused.status}`)
    }

    const first = await take()
    const got = first.value as { agent_id?: string; key?: string; connected_to?: string } | undefined
    if (first.status !== 200 || got?.agent_id !== made.agent.id || !got.key) return fail(`the builder must take ${name}'s key once with its own signature; Lens answered ${first.status}`)
    const second = await take()
    if (second.status !== 410) return fail(`the agent's key is taken once: a second take must be 410; Lens answered ${second.status}`)
    return { pass: true, detail: `${owner.name} read ${name}'s asks (account, card, pay up to 500 GBP, read chats), approved with ${key.via}: one agent, asking above 500 GBP. Refused: codes asking for the balance, other agents or another field (400, no agent), the used code (410), the key before approval (404) and a second time (410)` }
  })
}

interface Pairing { pairing_id: string; signature_key: string; status: string; device_id?: string }
interface ChatDeviceRow { id: string; kind: string; revoked_at?: string }

export async function webLinkedRun(ctx: ScenarioCtx, deps?: ChatDeps): Promise<Verdict> {
  return play(ctx, deps, async (d, t) => {
    const { a: phone, b: friend, group } = await twoInAChat(d, t)
    // The computer is the same person, signed in on the web, with a chat device of its own.
    const web = new Tester(phone.user, phone.handle, `${phone.name}'s computer`, t)
    const mls = await d.device()
    try {
      await mls.call(Op.create, [randomBytes(16)])
      const [webIdentity, webKey, webCredential] = await mls.call(Op.who, [])
      const pairing = await web.must<Pairing>('POST', '/v1/chat/web-pairings', { ciphersuite: 1, signature_key: b64(webKey), credential: b64(webCredential) },
        [201], `${web.name} asks to be linked`)
      if (pairing.status !== 'waiting' || pairing.signature_key !== b64(webKey)) return fail(`a new pairing must be waiting on the computer's own key; Lens answered ${JSON.stringify({ ...pairing, pairing_id: '…' })}`)
      const approve = `/v1/chat/web-pairings/${pairing.pairing_id}/approve`

      const none = await phone.ask('POST', approve, { device_id: phone.deviceID })
      const [swapped] = await phone.device().call(Op.linkWeb, [utf8(pairing.pairing_id), randomBytes(32)])
      const other = await phone.ask('POST', approve, { device_id: phone.deviceID, signature: b64(swapped) })
      const still = await web.must<Pairing>('GET', `/v1/chat/web-pairings/${pairing.pairing_id}`, undefined, [200], `${web.name} waits`)
      if (none.status !== 400 || other.status !== 403 || still.status !== 'waiting') {
        return fail(`a pairing approved with no signature (400), or signed over another computer's key (403), must link nothing; Lens answered ${none.status} and ${other.status}, and the pairing reads ${still.status}`)
      }

      const [signature] = await phone.device().call(Op.linkWeb, [utf8(pairing.pairing_id), webKey])
      const linked = await phone.must<{ device: ChatDeviceRow }>('POST', approve, { device_id: phone.deviceID, signature: b64(signature) }, [201], `${phone.name}'s phone links the computer`)
      const webID = linked.device.id
      const read = await web.must<Pairing>('GET', `/v1/chat/web-pairings/${pairing.pairing_id}`, undefined, [200], `${web.name} reads the pairing`)
      const again = await phone.ask('POST', approve, { device_id: phone.deviceID, signature: b64(signature) })
      if (linked.device.kind !== 'web' || read.status !== 'linked' || read.device_id !== webID || again.status !== 410) {
        return fail(`a signed pairing must link the computer once, as a web device: Lens made a ${linked.device.kind} device, the pairing reads ${read.status}${read.device_id === webID ? '' : ' naming another device'}, and approving it again answered ${again.status}`)
      }
      await web.useDevice(mls, webID)

      // The phone adds its computer to the chat, as it adds a new device of its own.
      const mine = await phone.must<{ devices: { device_id: string; credential: string; signature_key: string; key_package?: string }[] | null }>('POST',
        `/v1/chat/people/${phone.id}/key-packages/claim`, {}, [200], `${phone.name}'s phone claims the computer's key package`)
      const computer = (mine.devices ?? []).find((x) => x.device_id === webID && x.key_package)
      if (!computer) return fail(`once linked, the computer must be one of ${phone.name}'s devices with a key package; Lens listed ${(mine.devices ?? []).length} without it`)
      await phone.device().call(Op.trust, [unb64(computer.credential), unb64(computer.signature_key)])
      const [commit, welcome] = await phone.device().call(Op.addMembers, [group, unb64(computer.key_package!)])
      await phone.must('POST', `/v1/chat/groups/${b64(group)}/messages`, { device_id: phone.deviceID, message: b64(commit), welcome: b64(welcome) }, [201], `${phone.name}'s phone adds the computer to the chat`)
      await phone.device().call(Op.mergePendingCommit, [group])

      const trustDevicesOf = async (x: Tester, of: Tester) => {
        const list = await x.must<{ devices: { credential: string; signature_key: string }[] | null }>('GET', `/v1/chat/people/${of.id}/devices`, undefined, [200], `${x.name} reads ${of.name}'s devices`)
        for (const y of list.devices ?? []) await x.device().call(Op.trust, [unb64(y.credential), unb64(y.signature_key)])
      }
      await trustDevicesOf(friend, phone)
      await friend.read(group)
      web.id = phone.id
      await trustDevicesOf(web, phone)
      await trustDevicesOf(web, friend)
      const w = await web.must<{ welcomes: { welcome: string }[] | null }>('GET', `/v1/chat/devices/${webID}/welcomes?after=0`, undefined, [200], `${web.name} reads its invitations`)
      let joined: Uint8Array | undefined
      for (const x of w.welcomes ?? []) joined ??= (await mls.call(Op.join, [unb64(x.welcome)]).catch(() => null))?.[0]
      if (!joined || b64(joined) !== b64(group)) return fail(`the computer must join the chat from the Welcome Lens kept for it; it joined ${joined ? 'another' : 'none'}`)

      const hello = `Nightly hello to the computer ${randomBytes(8).toString('hex')}`
      await friend.say(group, { t: 'text', words: hello })
      if (!(await web.read(group)).some((m) => m.said.t === 'text' && m.said.words === hello && m.sender === b64(friend.identity))) {
        return fail(`the linked computer must open ${friend.name}'s message from Lens`)
      }

      // Remove: revoked at Lens at once, and taken out of the chat by the phone's Commit.
      const left = await phone.must<{ devices: ChatDeviceRow[] | null }>('POST', `/v1/chat/devices/${webID}/revoke`, {}, [200], `${phone.name}'s phone removes the computer`)
      if (!left.devices?.find((x) => x.id === webID)?.revoked_at) return fail('a removed computer must be listed revoked at once')
      const [removal] = await phone.device().call(Op.removeMembers, [group, webIdentity])
      await phone.must('POST', `/v1/chat/groups/${b64(group)}/messages`, { device_id: phone.deviceID, message: b64(removal) }, [201], `${phone.name}'s phone takes the computer out of the chat`)
      await phone.device().call(Op.mergePendingCommit, [group])
      await friend.read(group)
      const next = `Nightly next message ${randomBytes(8).toString('hex')}`
      await friend.say(group, { t: 'text', words: next })

      const refused = await web.ask('GET', `/v1/chat/groups/${b64(group)}/messages?device_id=${encodeURIComponent(webID)}&after=0&limit=100`)
      if (refused.status < 400 || refused.status >= 500) return fail(`Lens must refuse a removed computer the chat; it answered ${refused.status}`)
      const page = await phone.must<{ messages: { message: string }[] | null }>('GET',
        `/v1/chat/groups/${b64(group)}/messages?device_id=${encodeURIComponent(phone.deviceID)}&after=0&limit=100`, undefined, [200], `${phone.name}'s phone reads the chat`)
      for (const m of page.messages ?? []) {
        const got = await mls.call(Op.receive, [unb64(m.message)]).catch(() => null)
        if (got && Buffer.from(got[0]).toString() === 'application' && Buffer.from(got[2]).toString('utf8').includes(next)) {
          return fail(`once removed, the computer must not open ${friend.name}'s next message, even given its ciphertext`)
        }
      }
      const leaked = t.leaked({ 'the message the computer read': utf8(hello), 'the next message': utf8(next) })
      if (leaked.length > 0) return fail(`Lens must hold ciphertext only; ${leaked.join(', ')} went to or came from Lens readable`)
      return { pass: true, detail: `${phone.name}'s phone linked a computer once by signing its pairing (refused: no signature 400, another key 403, again 410); the computer joined the chat with ${friend.name} and read their message; removed, it was refused the chat (${refused.status}) and could not open the next message's ciphertext` }
    } finally {
      mls.close()
      phone.close()
      friend.close()
    }
  })
}

const scenario = (id: string, title: string, run: (ctx: ScenarioCtx) => Promise<Verdict>, items: readonly string[] = ITEMS): Scenario => ({
  id, owner: 'talyvor-lens', items, feature: 'Talyvor Chat', title, run,
})

export const signInWithTalyvor = (): Scenario => scenario('sign-in-with-talyvor',
  "a test site's sign-in is approved on the person's phone over the exact return address and swapped once for name and checked adult only",
  (ctx) => signInWithTalyvorRun(ctx))
export const connectAgent = (): Scenario => scenario('connect-agent',
  "an agent's signed code connects once with exactly its asks; asking for more is refused whole and its builder takes the key once",
  (ctx) => connectAgentRun(ctx))
export const webLinked = (): Scenario => scenario('web-linked',
  "a computer linked by the phone's signature reads the person's chat, and once removed it can't read the next message",
  (ctx) => webLinkedRun(ctx), ['B68.55', 'B68.56', 'B68.63', 'B68.64'])
