import init, { initSync, MlsSession } from './mls/talyvor_mls_web.js'

// mls.ts — B68.56: Talyvor Chat's encryption in the browser. The phone's own crate (talyvor-mobile native/mls, OpenMLS
// 0.9.2, RFC 9420 suite 1) built to WebAssembly by apps/web/mls/build.sh, reached as the phone's native modules reach it:
// one call naming an operation, its arguments and its answer each a list of byte strings (4-byte big-endian length, then
// the bytes). The state Op.save answers holds the device's private keys: only keyVault.ts sees it, to seal it.

/** The crate's operations, numbered as talyvor_mls::ffi::op numbers them. */
export const Op = {
  create: 1,
  load: 2,
  save: 3,
  who: 4,
  keyPackages: 5,
  lastResortKeyPackage: 6,
  trust: 7,
  forget: 8,
  createGroup: 9,
  addMembers: 10,
  removeMembers: 11,
  mergePendingCommit: 12,
  discardPendingCommit: 13,
  join: 14,
  encrypt: 15,
  receive: 16,
  exportSecret: 17,
  members: 18,
  epoch: 19,
  /** B68.63 — [handle, keys fingerprint] → [signature]: the device's mark on the person's code (B68.32), and its check. */
  signCode: 24,
  verifyCode: 25,
  /** [challenge, device id] → [signature]: the device's Ed25519 signature opening its session with Lens (B50.73). */
  signSession: 26,
} as const

/** RFC 9420 suite 1, MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519: the crate's only one. */
export const CIPHERSUITE = 1

export function encodeList(items: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(items.reduce((n, i) => n + 4 + i.length, 0))
  const view = new DataView(out.buffer)
  let at = 0
  for (const item of items) {
    view.setUint32(at, item.length)
    out.set(item, at + 4)
    at += 4 + item.length
  }
  return out
}

export function decodeList(bytes: Uint8Array): Uint8Array[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const items: Uint8Array[] = []
  for (let at = 0; at < bytes.length; ) {
    if (bytes.length - at < 4) throw new Error('chat: a list cut short')
    const len = view.getUint32(at)
    if (bytes.length - at - 4 < len) throw new Error('chat: a list cut short')
    items.push(bytes.slice(at + 4, at + 4 + len))
    at += 4 + len
  }
  return items
}

let ready: Promise<unknown> | null = null

/** Loads the WebAssembly once per page. */
export function loadMls(): Promise<unknown> {
  ready ??= init({ module_or_path: new URL('./mls/talyvor_mls_web_bg.wasm', import.meta.url) })
  return ready
}

/** Loads the WebAssembly from its bytes, where there is no page to fetch it from (the tests). */
export function loadMlsFrom(wasm: BufferSource) {
  initSync({ module: wasm })
  ready = Promise.resolve()
}

/** One MLS device in the page. */
export class Mls {
  private readonly session = new MlsSession()

  call(op: number, args: Uint8Array[] = []): Uint8Array[] {
    return decodeList(this.session.call(op, encodeList(args)))
  }

  free() {
    this.session.free()
  }
}
