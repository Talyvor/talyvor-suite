// B68.56 — the browser's build of the phone's MLS crate (WebAssembly, as the web app loads it) and the phone's build of
// it (native, src/bin/talyvor-mls-phone.rs) in one chat: each way a message goes, the other opens it; and once the phone
// removes the browser, the browser can't read what comes next. B68.57 — and a call's key, derived in each from the chat
// (the exporter under "talyvor call", the call id, 32 bytes), is the same key.
//   node --test apps/web/mls/interop.test.mjs   with TALYVOR_MLS_PHONE set to the built talyvor-mls-phone
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test, after } from 'node:test'
import assert from 'node:assert/strict'

import { initSync, MlsSession } from '../src/areas/lens/people/mls/talyvor_mls_web.js'

const Op = { create: 1, load: 2, save: 3, who: 4, keyPackages: 5, trust: 7, createGroup: 9, addMembers: 10, removeMembers: 11, merge: 12, join: 14, encrypt: 15, receive: 16, exportSecret: 17 }

const encode = (items) => {
  const out = Buffer.alloc(items.reduce((n, i) => n + 4 + i.length, 0))
  let at = 0
  for (const i of items) {
    out.writeUInt32BE(i.length, at)
    Buffer.from(i).copy(out, at + 4)
    at += 4 + i.length
  }
  return out
}
const decode = (bytes) => {
  const b = Buffer.from(bytes)
  const items = []
  for (let at = 0; at < b.length; at += 4 + b.readUInt32BE(at)) items.push(b.subarray(at + 4, at + 4 + b.readUInt32BE(at)))
  return items
}
const u32 = (n) => Buffer.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])

initSync({ module: readFileSync(new URL('../src/areas/lens/people/mls/talyvor_mls_web_bg.wasm', import.meta.url)) })

/** The browser's device: the WebAssembly build. */
function web() {
  let s = new MlsSession()
  return {
    call: async (op, args = []) => decode(s.call(op, encode(args))),
    reload: async (state) => {
      s.free()
      s = new MlsSession()
      s.call(Op.load, encode([state]))
    },
  }
}

/** The phone's device: the native build, one request at a time over its stdin and stdout. */
function phone() {
  const bin = process.env.TALYVOR_MLS_PHONE
  assert.ok(bin, 'TALYVOR_MLS_PHONE names the native talyvor-mls-phone build')
  const child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'inherit'] })
  after(() => child.kill())
  let buffered = Buffer.alloc(0)
  let waiting = null
  child.stdout.on('data', (d) => {
    buffered = Buffer.concat([buffered, d])
    waiting?.()
  })
  const answer = () =>
    new Promise((resolve) => {
      const check = () => {
        if (buffered.length < 5 || buffered.length < 5 + buffered.readUInt32BE(1)) return
        const len = buffered.readUInt32BE(1)
        const out = { ok: buffered[0] === 1, body: buffered.subarray(5, 5 + len) }
        buffered = buffered.subarray(5 + len)
        waiting = null
        resolve(out)
      }
      waiting = check
      check()
    })
  return {
    call: async (op, args = []) => {
      const input = encode(args)
      const head = Buffer.alloc(8)
      head.writeUInt32BE(op, 0)
      head.writeUInt32BE(input.length, 4)
      child.stdin.write(Buffer.concat([head, input]))
      const out = await answer()
      if (!out.ok) throw new Error(out.body.toString())
      return decode(out.body)
    },
  }
}

const said = (s) => Buffer.from(s)

async function pair() {
  const [p, w] = [phone(), web()]
  await p.call(Op.create, [crypto.getRandomValues(new Uint8Array(16))])
  await w.call(Op.create, [crypto.getRandomValues(new Uint8Array(16))])
  const [pId, pKey, pCred] = await p.call(Op.who)
  const [wId, wKey, wCred] = await w.call(Op.who)
  // Each trusts the other as Lens vouches for it (B68.21's directory).
  await p.call(Op.trust, [wCred, wKey])
  await w.call(Op.trust, [pCred, pKey])
  return { p, w, pId, wId }
}

test('a chat the phone starts: the browser joins, and messages go both ways', async () => {
  const { p, w } = await pair()
  const [group] = await p.call(Op.createGroup)
  const [kp] = await w.call(Op.keyPackages, [u32(1)])
  const [commit, welcome] = await p.call(Op.addMembers, [group, kp])
  assert.ok(commit.length && welcome.length)
  await p.call(Op.merge, [group])
  const [joined] = await w.call(Op.join, [welcome])
  assert.deepEqual(Buffer.from(joined), Buffer.from(group))

  const [fromPhone] = await p.call(Op.encrypt, [group, said('hello from the phone')])
  const opened = await w.call(Op.receive, [fromPhone])
  assert.equal(opened[0].toString(), 'application')
  assert.equal(opened[2].toString(), 'hello from the phone')

  const [fromWeb] = await w.call(Op.encrypt, [group, said('hello from the browser')])
  const back = await p.call(Op.receive, [fromWeb])
  assert.equal(back[0].toString(), 'application')
  assert.equal(back[2].toString(), 'hello from the browser')

  // The browser's state, saved and loaded as keyVault.ts keeps it, still reads the chat.
  const [state] = await w.call(Op.save)
  await w.reload(state)
  const [later] = await p.call(Op.encrypt, [group, said('still there')])
  assert.equal((await w.call(Op.receive, [later]))[2].toString(), 'still there')
})

test('a chat the browser starts: the phone joins and reads it', async () => {
  const { p, w } = await pair()
  const [group] = await w.call(Op.createGroup)
  const [kp] = await p.call(Op.keyPackages, [u32(1)])
  const [, welcome] = await w.call(Op.addMembers, [group, kp])
  await w.call(Op.merge, [group])
  await p.call(Op.join, [welcome])
  const [m] = await w.call(Op.encrypt, [group, said('{"v":1,"t":"text","words":"from the web"}')])
  assert.equal((await p.call(Op.receive, [m]))[2].toString(), '{"v":1,"t":"text","words":"from the web"}')
})

test('a browser the phone removed cannot read the next message', async () => {
  const { p, w, wId } = await pair()
  const [group] = await p.call(Op.createGroup)
  const [kp] = await w.call(Op.keyPackages, [u32(1)])
  const [, welcome] = await p.call(Op.addMembers, [group, kp])
  await p.call(Op.merge, [group])
  await w.call(Op.join, [welcome])

  const [removal] = await p.call(Op.removeMembers, [group, wId])
  await p.call(Op.merge, [group])
  const seen = await w.call(Op.receive, [removal])
  assert.equal(seen[0].toString(), 'commit')
  assert.equal(seen[2][0], 1, 'the browser learns it was removed')

  const [secret] = await p.call(Op.encrypt, [group, said('after the browser left')])
  await assert.rejects(w.call(Op.receive, [secret]))
})

// B68.57 — the browser's call key (webChat.callKey) and the phone's (talyvor-mobile src/call-keys.ts, B68.50) for one
// call are the same 32 bytes; another call has another; after the chat moves to a new epoch both switch to the same new
// one, and a browser the phone removed is left with the old.
test('the browser and the phone derive the same key for the same call, and follow the epoch together', async () => {
  const { p, w, wId } = await pair()
  const [group] = await p.call(Op.createGroup)
  const [kp] = await w.call(Op.keyPackages, [u32(1)])
  const [, welcome] = await p.call(Op.addMembers, [group, kp])
  await p.call(Op.merge, [group])
  await w.call(Op.join, [welcome])

  const key = async (d, call) => Buffer.from((await d.call(Op.exportSecret, [group, said('talyvor call'), said(call), u32(32)]))[0])
  const phoneKey = await key(p, 'call_1')
  assert.equal(phoneKey.length, 32)
  assert.deepEqual(await key(w, 'call_1'), phoneKey)
  assert.notDeepEqual(await key(w, 'call_2'), phoneKey)

  // Someone joins: a new epoch, a new key, the same on both.
  const other = phone()
  await other.call(Op.create, [crypto.getRandomValues(new Uint8Array(16))])
  const [, oKey, oCred] = await other.call(Op.who)
  await p.call(Op.trust, [oCred, oKey])
  await w.call(Op.trust, [oCred, oKey])
  const [okp] = await other.call(Op.keyPackages, [u32(1)])
  const [add] = await p.call(Op.addMembers, [group, okp])
  await p.call(Op.merge, [group])
  await w.call(Op.receive, [add])
  const next = await key(p, 'call_1')
  assert.notDeepEqual(next, phoneKey)
  assert.deepEqual(await key(w, 'call_1'), next)

  // The phone removes the browser: the call's next key is one the browser can't derive.
  const [removal] = await p.call(Op.removeMembers, [group, wId])
  await p.call(Op.merge, [group])
  await w.call(Op.receive, [removal])
  const after = await key(p, 'call_1')
  const left = await key(w, 'call_1').catch(() => null)
  assert.ok(left === null || !left.equals(after))
})
