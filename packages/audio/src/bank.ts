import type { Sound } from './sequence'

const music = (import.meta.env?.BASE_URL ?? '/') + 'music/'
export const creditsUrl = music + 'credits.txt'
export type Progress = (fraction: number) => void

/** Keep decoded samples only for the current score. */
export class Bank {
  private names: Set<string>
  private samples = new Map<string, AudioBuffer>()
  private loading?: Promise<void>
  private listeners = new Set<Progress>()
  private requests = new AbortController()

  constructor(sounds: Sound[], previous?: Bank) {
    this.names = new Set(sounds.map((s) => s.sample))
    if (previous) {
      for (const [key, sample] of previous.samples) {
        if (this.names.has(key)) this.samples.set(key, sample)
      }
    }
  }

  async prepare(progress?: Progress) {
    if (progress) {
      this.listeners.add(progress)
      progress(this.fraction())
    }
    try {
      if (this.samples.size !== this.names.size) {
        this.loading ??= this.fetchSamples().finally(() => {
          this.loading = undefined
        })
        await this.loading
      }
    } finally {
      if (progress) this.listeners.delete(progress)
    }
  }

  get(name: string) {
    const sample = this.samples.get(name)
    if (!sample) throw new Error('The piano samples are not ready.')
    return sample
  }

  cancel() {
    this.listeners.clear()
    this.requests.abort()
  }

  private fraction() {
    return this.names.size ? this.samples.size / this.names.size : 1
  }

  private async fetchSamples() {
    // Decoding needs no playback permission. Only play() opens the audio device.
    const decoder = new OfflineAudioContext(2, 1, 48000)
    const files = [...this.names].filter((name) => !this.samples.has(name))
    const signal = this.requests.signal
    let next = 0
    const worker = async () => {
      while (next < files.length && !signal.aborted) {
        const key = files[next++]
        try {
          const response = await fetch(music + 'grand/' + key + '.flac', { signal })
          if (!response.ok) throw new Error(response.statusText)
          const sample = await decoder.decodeAudioData(await response.arrayBuffer())
          if (signal.aborted) return
          this.samples.set(key, sample)
          this.listeners.forEach((notify) => notify(this.fraction()))
        } catch (cause) {
          if (signal.aborted) return
          next = files.length
          throw new Error('Could not load the piano samples. Check the connection and try again.', {
            cause,
          })
        }
      }
    }
    await Promise.all(Array.from({ length: 8 }, worker))
  }
}
