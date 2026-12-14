// B68.36 — the nightly testers' headless encrypted-chat device: talyvor-mobile's native/mls (B68.27), built from the
// run's checkout (E2E_MOBILE_SRC, as the phone journeys use) with e2e/mls-headless/main.rs as its program, and driven
// over stdin and stdout. Each device is a process of its own holding one ffi Session, as one phone holds one; its
// private keys never leave it. The operations are ffi.rs's numbers.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { CannotTest } from './scenarios.ts'

/** talyvor-mobile native/mls/src/ffi.rs `op`. */
export const Op = {
  create: 1,
  who: 4,
  keyPackages: 5,
  lastResortKeyPackage: 6,
  trust: 7,
  createGroup: 9,
  addMembers: 10,
  /** `[group id, identity…]` → `[commit]` or `[commit, welcome]`. */
  removeMembers: 11,
  mergePendingCommit: 12,
  discardPendingCommit: 13,
  join: 14,
  encrypt: 15,
  receive: 16,
  exportSecret: 17,
  members: 18,
  signSession: 26,
  /** B68.55 — `[pairing id, the computer's signature key]` → `[signature]`: the phone links a computer to its chats. */
  linkWeb: 30,
  /** B68.59 — `[request id, site id, redirect address]` → `[signature]`: the phone signs its person in to a site. */
  signIn: 31,
} as const

/** One encrypted-chat device: an operation and its byte strings in, the answer's byte strings out; a refusal throws. */
export interface Mls {
  call(op: number, args: readonly Uint8Array[]): Promise<Uint8Array[]>
  close(): void
}

const HERE = dirname(fileURLToPath(import.meta.url))
const MAIN_RS = resolve(HERE, '../mls-headless/main.rs')
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')

let built: Promise<string> | undefined

/** Builds the headless device against `mobileSrc`'s native/mls, once a run, and answers the program's path. */
export function buildHeadless(mobileSrc = process.env.E2E_MOBILE_SRC ?? ''): Promise<string> {
  built ??= (async () => {
    const crate = mobileSrc === '' ? '' : resolve(mobileSrc, 'native/mls')
    if (crate === '' || !existsSync(join(crate, 'Cargo.toml'))) {
      throw new CannotTest('no encrypted-chat device to drive: set E2E_MOBILE_SRC to a talyvor-mobile checkout (its native/mls is the headless client)')
    }
    if (spawnSync('cargo', ['--version']).status !== 0) throw new CannotTest('no encrypted-chat device to drive: cargo (rustup) is not on this machine')
    const dir = join(tmpdir(), 'talyvor-mls-headless')
    mkdirSync(join(dir, 'src'), { recursive: true })
    copyFileSync(MAIN_RS, join(dir, 'src/main.rs'))
    // The phone's pinned versions: its lock file, with this program added to it.
    if (existsSync(join(crate, 'Cargo.lock'))) copyFileSync(join(crate, 'Cargo.lock'), join(dir, 'Cargo.lock'))
    writeFileSync(join(dir, 'Cargo.toml'), [
      '[package]', 'name = "talyvor-mls-headless"', 'version = "0.1.0"', 'edition = "2021"', 'publish = false', '',
      '[dependencies]', `talyvor-mls = { path = ${JSON.stringify(crate)} }`, '',
    ].join('\n'))
    const cargo = spawnSync('cargo', ['build', '--release', '--quiet'], { cwd: dir, encoding: 'utf8', timeout: 20 * 60_000 })
    if (cargo.status !== 0) throw new Error(`building the headless encrypted-chat device failed: ${(cargo.stderr || cargo.error?.message || '').slice(-1500)}`)
    return join(dir, 'target/release/talyvor-mls-headless')
  })()
  built.catch(() => (built = undefined))
  return built
}

/** A new headless device: a process of its own, holding no keys until Op.create. */
export async function headlessDevice(program?: string): Promise<Mls> {
  const proc: ChildProcessWithoutNullStreams = spawn(program ?? (await buildHeadless()), [], { stdio: ['pipe', 'pipe', 'pipe'] })
  const waiting: { ok: (v: Uint8Array[]) => void; no: (e: Error) => void }[] = []
  let gone = ''
  proc.on('exit', (code) => {
    gone = `the headless device stopped (${code})`
    for (const w of waiting.splice(0)) w.no(new Error(gone))
  })
  createInterface({ input: proc.stdout }).on('line', (line) => {
    const w = waiting.shift()
    if (!w) return
    if (line.startsWith('ok')) w.ok(line.split(' ').slice(1).map((h) => new Uint8Array(Buffer.from(h, 'hex'))))
    else w.no(new Error(`the MLS device refused: ${line.slice(4)}`))
  })
  return {
    call: (op, args) => new Promise((ok, no) => {
      if (gone) return no(new Error(gone))
      waiting.push({ ok, no })
      proc.stdin.write(`${op}${args.map((a) => ` ${hex(a)}`).join('')}\n`)
    }),
    close: () => proc.stdin.end(),
  }
}
