import { useSounds } from '@talyvor/ui'
import { vi } from 'vitest'

/**
 * B61.128 — the sounds a test's presses asked the browser for, by name (`sent` for /sounds/sent.wav), in order. It reads
 * HTMLMediaElement.play, which test-setup.ts answers as a browser that played; vi.restoreAllMocks puts it back.
 * B61.157 — sounds are off on the web until the person switches them on, so listening is a person who has.
 */
export function listenForSounds(): () => string[] {
  useSounds.setState({ on: true })
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play')
  return () => play.mock.contexts.map((el) => new URL((el as HTMLAudioElement).src).pathname.replace(/^\/sounds\/(.*)\.wav$/, '$1'))
}
