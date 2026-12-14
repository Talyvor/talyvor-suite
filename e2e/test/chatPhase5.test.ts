import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { connectAgentRun, signInWithTalyvorRun, type Phase5Deps } from '../src/chatPhase5.ts'
import type { SyntheticUser } from '../src/lens.ts'
import { Op, type Mls } from '../src/mlsHeadless.ts'
import type { Evidence, ScenarioCtx } from '../src/scenarios.ts'

// B68.105 — sign-in-with-talyvor and connect-agent against a Lens kept in memory that checks the phone's Ed25519
// signature, the PKCE verifier and the builder's signature as Lens does: each passes there, and FAILs on its planted defect.

type Defect = '' | 'signin-unsigned' | 'signin-code-twice' | 'signin-email' | 'connect-wider' | 'connect-code-twice' | 'connect-key-twice'
type Body = Record<string, unknown>

const ctx = () => ({ evidence: [] as Evidence[] }) as unknown as ScenarioCtx
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url')
const ed = (x: string) => createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' })

/** A phone's chat device in software: an Ed25519 signature key that signs sessions and sign-ins as native/mls does. */
function fakeDevice(): Mls {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const raw = Buffer.from((publicKey.export({ format: 'jwk' }) as { x: string }).x, 'base64url')
  const s = (m: string) => [new Uint8Array(sign(null, Buffer.from(m), privateKey))]
  return {
    call: async (op, a) => {
      const t = a.map((x) => Buffer.from(x).toString())
      switch (op) {
        case Op.create: return []
        case Op.who: return [randomBytes(16), raw, randomBytes(8)]
        case Op.signSession: return s(`session:${t[0]}:${t[1]}`)
        case Op.keyPackages: return [randomBytes(8)]
        case Op.lastResortKeyPackage: return [randomBytes(8)]
        case Op.signIn: return s(`talyvor-sign-in-v1:${t[0]}:${t[1]}:${t[2]}`)
      }
      throw new Error(`op ${op}`)
    },
    close: () => {},
  }
}

function fakeLens(defect: Defect): Phase5Deps {
  const names = new Map<string, string>()
  const deviceKeys = new Map<string, Buffer>()
  const sites = new Map<string, { redirects: string[] }>()
  const requests = new Map<string, { site: string; redirect: string; state: string; challenge: string; nonce: string; wait: string; person?: string; handed?: boolean }>()
  const codes = new Map<string, { request: string; used: boolean }>()
  const tokens = new Map<string, string>()
  const agents = new Map<string, { id: string; name: string }[]>()
  const connects = new Map<string, { agent: string; taken: boolean; key: string }>()
  const es = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = { ...(es.publicKey.export({ format: 'jwk' }) as { kty: string; crv: string; x: string; y: string }), kid: 'k1', alg: 'ES256' }
  let n = 0
  const id = (p: string) => `${p}${++n}`

  const parse = (code: string): [number, Body] => {
    const [req, sig] = code.slice('talyvor-agent-v1:'.length).split('.')
    const raw = Buffer.from(req, 'base64url')
    const r = JSON.parse(raw.toString()) as Body & { key: string; asks: { kind: string }[] }
    if (!verify(null, Buffer.concat([Buffer.from('talyvor-agent-v1:'), raw]), ed(r.key), Buffer.from(sig, 'base64url'))) return [400, { error: 'unsigned' }]
    const known = ['key', 'name', 'built_by', 'runs_on', 'asks', 'nonce', 'issued_at']
    const fine = ['account', 'card', 'pay', 'read_chats']
    if (defect !== 'connect-wider' && (Object.keys(r).some((k) => !known.includes(k)) || r.asks.some((a) => !fine.includes(a.kind)))) return [400, { error: 'asks for more' }]
    const request = `acr_${createHash('sha256').update(raw).digest('hex').slice(0, 32)}`
    return [0, { ...r, request }]
  }

  const route = (ws: string, method: string, path: string, body: Body): [number, unknown] => {
    const m = (re: RegExp) => path.match(re)
    let g: RegExpMatchArray | null
    if (method === 'PUT' && path === '/v1/chat/me') { names.set(ws, String(body.name)); return [200, { id: `cp_${ws}`, handle: body.handle }] }
    if (path === `/v1/workspaces/${ws}/agents/passkeys/challenge`) return [200, { challenge: 'pk', rp_id: 'talyvor.test' }]
    if (path === `/v1/workspaces/${ws}/agents/passkeys`) return [201, {}]
    if (path === '/v1/chat/devices/challenge') return [200, { challenge: 'dc', first: true }]
    if (path === '/v1/chat/devices') { const d = id('cdev_'); deviceKeys.set(d, Buffer.from(String(body.signature_key), 'base64url')); return [201, { device: { id: d } }] }
    if (m(/^\/v1\/chat\/devices\/[^/]+\/session\/challenge$/)) return [200, { challenge: 'sc' }]
    if (m(/^\/v1\/chat\/devices\/[^/]+\/session$/)) return [200, { token: 'dt' }]
    if (m(/^\/v1\/chat\/devices\/[^/]+\/key-packages$/)) return [201, {}]

    // Sign in with Talyvor.
    if (method === 'POST' && path === `/v1/workspaces/${ws}/signin-sites`) {
      const s = id('sis_')
      sites.set(s, { redirects: body.redirect_uris as string[] })
      return [201, { client_id: s, test: true, redirect_uris: body.redirect_uris }]
    }
    if ((g = m(/^\/v1\/signin\/requests\/([^/]+)$/))) {
      const r = requests.get(g[1])
      if (!r) return [404, { error: 'no such sign-in' }]
      return [200, { request_id: g[1], client_id: r.site, site: 'Nightly', host: new URL(r.redirect).hostname, redirect_uri: r.redirect,
        status: r.person ? 'approved' : 'waiting', gets: { name: names.get(ws), checked_adult: false } }]
    }
    if ((g = m(/^\/v1\/signin\/requests\/([^/]+)\/approve$/))) {
      const r = requests.get(g[1])
      if (!r) return [404, {}]
      if (!body.device_id || !body.signature) return [400, { error: 'body must be {device_id, signature}' }]
      const key = deviceKeys.get(String(body.device_id))
      const raw = key && createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: b64(key) }, format: 'jwk' })
      const ok = raw && verify(null, Buffer.from(`talyvor-sign-in-v1:${g[1]}:${r.site}:${r.redirect}`), raw, Buffer.from(String(body.signature), 'base64url'))
      if (!ok && defect !== 'signin-unsigned') return [403, { error: 'the signature does not verify' }]
      r.person = ws
      return [200, { status: 'approved' }]
    }

    // Connecting an agent.
    if (path === '/v1/money/devices/challenge') return [200, { challenge: 'mdc' }]
    if (path === '/v1/money/devices') return [201, { id: id('dk_'), platform: 'test' }]
    if (method === 'GET' && path === `/v1/workspaces/${ws}/agents`) return [200, { agents: agents.get(ws) ?? [] }]
    if ((g = m(/^\/v1\/workspaces\/[^/]+\/agents\/([^/]+)\/rules$/))) return [200, { currency: 'GBP', approval_above_minor: 500 }]
    if (path === `/v1/workspaces/${ws}/agent-connects/read` || path === `/v1/workspaces/${ws}/agent-connects`) {
      const [bad, r] = parse(String(body.code))
      if (bad) return [bad, r]
      const used = connects.has(String(r.request))
      if (used && !(defect === 'connect-code-twice' && path.endsWith('/agent-connects'))) return [410, { error: 'used' }]
      if (path.endsWith('/read')) {
        return [200, { request: r.request, name: r.name, asks: r.asks, never_gets: ['balance', 'other_agents', 'face_id'], builder_sees: ['account_name'], challenge: 'acc' }]
      }
      if (!(body.assertion as Body | undefined)?.signature) return [403, { error: 'unsigned' }]
      const agent = { id: id('agt_'), name: String(r.name) }
      agents.set(ws, [...(agents.get(ws) ?? []), agent])
      connects.set(String(r.request), { agent: agent.id, taken: false, key: String(r.key) })
      return [201, { request: r.request, agent, rules: { currency: 'GBP', approval_above_minor: 500 } }]
    }
    if ((g = m(/^\/agent-connects\/([^/]+)\/key$/))) {
      const c = connects.get(g[1])
      if (!c) return [404, { status: 'waiting' }]
      if (!verify(null, Buffer.from(`talyvor-agent-key-v1:${g[1]}:${String(body.at)}`), ed(c.key), Buffer.from(String(body.signature), 'base64url'))) return [400, {}]
      if (c.taken && defect !== 'connect-key-twice') return [410, { error: 'taken' }]
      c.taken = true
      return [200, { agent_id: c.agent, key: 'tlv_agent', connected_to: 'Nightly' }]
    }
    return [404, { error: `no route ${method} ${path}` }]
  }

  const site = async (_method: string, path: string, body?: string, headers: Record<string, string> = {}) => {
    const u = new URL(`https://lens.test${path}`)
    const q = u.searchParams
    const answer = (status: number, value: unknown, location = '') => ({ status, location, text: JSON.stringify(value) })
    if (u.pathname === '/signin/authorize') {
      if (!sites.get(q.get('client_id') ?? '')?.redirects.includes(q.get('redirect_uri') ?? '')) return answer(400, { error: 'invalid_client' })
      const r = id('sir_')
      const wait = `w${randomBytes(4).toString('hex')}`
      requests.set(r, { site: q.get('client_id')!, redirect: q.get('redirect_uri')!, state: q.get('state')!, challenge: q.get('code_challenge')!, nonce: q.get('nonce')!, wait })
      return answer(302, {}, `https://app.test/sign-in-with-talyvor#request=${r}&wait=${wait}`)
    }
    let g: RegExpMatchArray | null
    if ((g = u.pathname.match(/^\/signin\/requests\/([^/]+)\/wait$/))) {
      const r = requests.get(g[1])!
      if (JSON.parse(body ?? '{}').wait !== r.wait) return answer(404, {})
      if (!r.person) return answer(200, { status: 'waiting' })
      if (r.handed) return answer(200, { status: 'done' })
      r.handed = true
      const code = `sic_${randomBytes(6).toString('hex')}`
      codes.set(code, { request: g[1], used: false })
      return answer(200, { status: 'approved', redirect_to: `${r.redirect}?code=${code}&state=${r.state}&iss=x` })
    }
    if (u.pathname === '/signin/token') {
      const f = new URLSearchParams(body)
      const c = codes.get(f.get('code') ?? '')
      const r = c && requests.get(c.request)
      const pkce = r && b64(createHash('sha256').update(f.get('code_verifier') ?? '').digest()) === r.challenge
      if (!c || !r || !pkce || (c.used && defect !== 'signin-code-twice')) return answer(400, { error: 'invalid_grant' })
      c.used = true
      const now = Math.floor(Date.now() / 1000)
      const head = b64(Buffer.from(JSON.stringify({ alg: 'ES256', kid: 'k1' })))
      const claims = { iss: 'https://lens.test/signin', sub: `pw_${r.person}`, aud: r.site, exp: now + 300, iat: now, auth_time: now, nonce: r.nonce, name: names.get(r.person!), checked_adult: false }
      const payload = b64(Buffer.from(JSON.stringify(claims)))
      const sig = b64(sign('sha256', Buffer.from(`${head}.${payload}`), { key: es.privateKey, dsaEncoding: 'ieee-p1363' }))
      const access = `sia_${randomBytes(6).toString('hex')}`
      tokens.set(access, r.person!)
      return answer(200, { access_token: access, id_token: `${head}.${payload}.${sig}`, token_type: 'Bearer' })
    }
    if (u.pathname === '/signin/jwks') return answer(200, { keys: [jwk] })
    if (u.pathname === '/signin/userinfo') {
      const p = tokens.get((headers.Authorization ?? '').replace('Bearer ', ''))
      if (!p) return answer(401, {})
      return answer(200, { sub: `pw_${p}`, name: names.get(p), checked_adult: false, ...(defect === 'signin-email' ? { email: 'tester@example.test' } : {}) })
    }
    return answer(404, {})
  }

  let users = 0
  return {
    wire: {
      json: async (u, method, path, body) => {
        const [status, value] = route(u.token === '' ? '' : u.workspaceID, method, path.replace('{ws}', u.workspaceID).split('?')[0], (body ?? {}) as Body)
        return { status, text: JSON.stringify(value) }
      },
      bytes: async () => ({ status: 404, bytes: new Uint8Array() }),
    },
    users: async (count) => Array.from({ length: count }, (): SyntheticUser => {
      const k = ++users
      return { index: k, workspaceID: `ws${k}`, token: `tok${k}`, expiresAt: '', plan: 'business_studio' }
    }),
    device: async () => fakeDevice(),
    site,
  }
}

describe('B68.105 Sign in with Talyvor and connecting an agent', () => {
  it('sign-in-with-talyvor passes on a Lens that checks the phone, the code and the verifier', async () => {
    const v = await signInWithTalyvorRun(ctx(), fakeLens(''))
    expect(v, v.detail).toMatchObject({ pass: true })
    expect(v.detail).toMatch(/429 was not checked/)
  })

  it.each([
    ['signin-unsigned', /unsigned approvals|must each be refused/],
    ['signin-code-twice', /a code works once/],
    ['signin-email', /sub, name and checked_adult only/],
  ] as const)('sign-in-with-talyvor FAILs on %s', async (defect, why) => {
    const v = await signInWithTalyvorRun(ctx(), fakeLens(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })

  it('connect-agent passes on a Lens that connects a code once with exactly its asks', async () => {
    const v = await connectAgentRun(ctx(), fakeLens(''))
    expect(v, v.detail).toMatchObject({ pass: true })
  })

  it.each([
    ['connect-wider', /asking for the balance/],
    ['connect-code-twice', /a code connects once/],
    ['connect-key-twice', /taken once/],
  ] as const)('connect-agent FAILs on %s', async (defect, why) => {
    const v = await connectAgentRun(ctx(), fakeLens(defect))
    expect(v.pass).toBe(false)
    expect(v.detail).toMatch(why)
  })
})
