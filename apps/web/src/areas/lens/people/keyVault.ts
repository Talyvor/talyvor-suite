// keyVault.ts — B68.56: where this browser keeps its chat device. The MLS state (the device's private keys and its
// groups) and the history are sealed with AES-256-GCM under a key WebCrypto made non-extractable: the page can use it
// but never read it, and IndexedDB keeps the key object itself, never its bytes. Nothing sealed here goes to Lens or the
// BFF, and nothing here logs. A browser keeps keys less well than a phone's key store, which is why the web is only ever
// a linked device the phone can remove.

const DB = 'talyvor-chat'
const STORE = 'vault'
const WRAP = 'wrap'

export type Sealed = { iv: Uint8Array; data: ArrayBuffer }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('chat: the vault did not open'))
  })
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = f(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error ?? new Error('chat: the vault did not answer'))
      tx.onabort = () => reject(tx.error ?? new Error('chat: the vault did not answer'))
    })
  } finally {
    db.close()
  }
}

const read = <T>(name: string) => run<T | undefined>('readonly', (s) => s.get(name) as IDBRequest<T | undefined>)
const write = (name: string, value: unknown) => run('readwrite', (s) => s.put(value, name))

/** The vault's key, made the first time: AES-256-GCM, never extractable. */
export async function vaultKey(): Promise<CryptoKey> {
  const kept = await read<CryptoKey>(WRAP)
  if (kept) return kept
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  await write(WRAP, key)
  return key
}

const aad = (name: string) => new TextEncoder().encode(`talyvor-chat-vault-v1:${name}`)

/** Seals bytes under the vault's key, bound to their name, and keeps them. */
export async function seal(name: string, bytes: Uint8Array) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(name) }, await vaultKey(), bytes as Uint8Array<ArrayBuffer>)
  await write(name, { iv, data } satisfies Sealed)
}

/** The bytes kept under name, opened; null when there are none. Bytes altered or kept under another name don't open. */
export async function unseal(name: string): Promise<Uint8Array | null> {
  const kept = await read<Sealed>(name)
  if (!kept) return null
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: kept.iv as Uint8Array<ArrayBuffer>, additionalData: aad(name) }, await vaultKey(), kept.data)
  return new Uint8Array(plain)
}

/** A value that is not secret (this browser's Lens device id). */
export const keep = (name: string, value: string) => write(name, value)
export const kept = (name: string) => read<string>(name)

/** Forgets the device, its keys and its history: the vault's key goes with them. */
export const eraseVault = () => run('readwrite', (s) => s.clear())
