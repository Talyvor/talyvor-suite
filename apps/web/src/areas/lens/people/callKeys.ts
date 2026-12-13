// callKeys.ts — B68.57: a call's keys in the browser, as the phone has them (talyvor-mobile src/call-keys.ts, B68.50).
// Each call's media key comes from the chat's MLS group: the exporter under "talyvor call", the call id as its context,
// 32 bytes (webChat.callKey). Only a member device of the chat can derive it, so a device that isn't one hears and sees
// nothing even with a LiveKit token. The key goes to LiveKit's key provider in this page (webCall.ts) and nowhere else:
// never to Lens, never to LiveKit's server, never to a log. When the chat's epoch changes during a call, the next key is
// derived and the call switches to it.

/** The exporter label every Talyvor call key is derived under (native/mls's CALL_KEY_LABEL). */
export const callKeyLabel = 'talyvor call'
/** A call key's length in bytes. */
export const callKeyBytes = 32

/** What a call's keys are given to. */
export type CallKeyProvider = { setSharedKey(key: Uint8Array, keyIndex?: number): Promise<void> }

/** How a call reads the chat it is in: its epoch and the call's key at that epoch (webChat.ts). */
export type CallKeySource = { epoch(group: string): Promise<number>; key(group: string, callId: string): Promise<Uint8Array> }

const watching = new Map<string, Set<() => void>>()

/** Tells the calls in the chat group that its epoch may have moved: a Commit was read or merged here. */
export function chatEpochMoved(group: string) {
  for (const f of watching.get(group) ?? []) f()
}

/** One call's keys: derived for the chat's epoch when the call starts, and again at each new epoch while it lasts. */
export class CallKeys {
  private epoch: number | null = null
  private queue: Promise<void> = Promise.resolve()
  private stopped = false
  private unwatch = () => {}

  /** onLost runs once this browser can no longer derive the key (it left the chat, or its keys went): the call ends. */
  constructor(
    readonly group: string,
    readonly callId: string,
    private readonly provider: CallKeyProvider,
    private readonly source: CallKeySource,
    private readonly onLost: () => void = () => {},
  ) {}

  /** Gives the provider the key for the chat's current epoch, and from then on the next one at each new epoch. Rejects
   * when this browser can't derive it: then the call doesn't start. */
  async start(): Promise<void> {
    await this.next()
    const moved = () => void this.next().catch(() => this.lose())
    const set = watching.get(this.group) ?? new Set()
    watching.set(this.group, set.add(moved))
    this.unwatch = () => {
      set.delete(moved)
      if (!set.size) watching.delete(this.group)
    }
  }

  /** Resolves once the call has the key of the latest epoch this browser heard of. */
  ready(): Promise<void> {
    return this.queue
  }

  /** Stops switching keys. */
  stop() {
    this.stopped = true
    this.unwatch()
  }

  private lose() {
    if (this.stopped) return
    this.stop()
    this.onLost()
  }

  /** One at a time: derives the key when the epoch moved and switches the call to it. LiveKit keeps one shared key, so
   * the old one is gone at once and a member who left hears nothing from here on. */
  private next(): Promise<void> {
    const run = this.queue.then(async () => {
      if (this.stopped) return
      const epoch = await this.source.epoch(this.group)
      if (epoch === this.epoch) return
      await this.provider.setSharedKey(await this.source.key(this.group, this.callId), 0)
      this.epoch = epoch
    })
    this.queue = run.catch(() => {})
    return run
  }
}
