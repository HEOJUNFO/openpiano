import type { Sound } from './sequence'

const music = (import.meta.env?.BASE_URL ?? '/') + 'music/'
export const creditsUrl = music + 'credits.txt'
export type Progress = (fraction: number) => void

const MAX_CACHE_ENTRIES = 180
const MAX_CONCURRENCY = 6

/** Shared LRU cache of decoded lossless piano samples across piece changes. */
const sharedCache = new Map<string, AudioBuffer>()

function readCached(key: string): AudioBuffer | undefined {
  const hit = sharedCache.get(key)
  if (!hit) return undefined
  sharedCache.delete(key)
  sharedCache.set(key, hit)
  return hit
}

function writeCached(key: string, buffer: AudioBuffer) {
  if (sharedCache.has(key)) sharedCache.delete(key)
  else if (sharedCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = sharedCache.keys().next().value
    if (oldest !== undefined) sharedCache.delete(oldest)
  }
  sharedCache.set(key, buffer)
}

interface PendingJob {
  key: string
  promise: Promise<void>
  resolve: () => void
  reject: (err: unknown) => void
}

/** Progressive, priority-scheduled decoded sample bank for a single score. */
export class Bank {
  private readonly events: readonly Sound[]
  private readonly names: Set<string>
  private readonly samples = new Map<string, AudioBuffer>()
  private readonly pending = new Map<string, PendingJob>()
  private readonly urgentQueue: PendingJob[] = []
  private readonly normalQueue: PendingJob[] = []
  private readonly listeners = new Set<Progress>()
  private readonly requests = new AbortController()
  private decoder?: OfflineAudioContext
  private activeWorkers = 0

  constructor(sounds: Sound[], previous?: Bank) {
    this.events = sounds
    this.names = new Set(sounds.map((s) => s.sample))
    for (const key of this.names) {
      const hit = previous?.samples.get(key) ?? readCached(key)
      if (hit) this.samples.set(key, hit)
    }
  }

  /** Wait until every sample used anywhere in the score is decoded. */
  async prepare(progress?: Progress) {
    await this.ensure(this.names, false, progress)
  }

  /** Prioritize and await only the samples needed around `[fromSeconds, fromSeconds + lookaheadSeconds]`. */
  async prepareRange(fromSeconds: number, lookaheadSeconds = 14, progress?: Progress) {
    const needed = this.namesInRange(fromSeconds, lookaheadSeconds)
    await this.ensure(needed, true, progress)
  }

  /** True when all samples needed around `[fromSeconds, fromSeconds + lookaheadSeconds]` are ready. */
  hasRange(fromSeconds: number, lookaheadSeconds = 10): boolean {
    for (const key of this.namesInRange(fromSeconds, lookaheadSeconds)) {
      if (!this.samples.has(key)) return false
    }
    return true
  }

  has(name: string): boolean {
    return this.samples.has(name)
  }

  get(name: string) {
    const sample = this.samples.get(name)
    if (!sample) throw new Error('The piano samples are not ready.')
    return sample
  }

  cancel() {
    this.listeners.clear()
    this.requests.abort()
    this.urgentQueue.length = 0
    this.normalQueue.length = 0
    for (const job of this.pending.values()) job.resolve()
    this.pending.clear()
    this.decoder = undefined
  }

  private fraction() {
    return this.names.size ? this.samples.size / this.names.size : 1
  }

  private namesInRange(fromSeconds: number, lookaheadSeconds: number): Set<string> {
    const oldest = fromSeconds - 28
    const until = fromSeconds + lookaheadSeconds
    const result = new Set<string>()
    let low = 0
    let high = this.events.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (this.events[mid].time < oldest) low = mid + 1
      else high = mid
    }
    for (let i = low; i < this.events.length && this.events[i].time <= until; i++) {
      result.add(this.events[i].sample)
    }
    if (this.names.has('mechanics')) result.add('mechanics')
    return result
  }

  private async ensure(keys: Iterable<string>, urgent: boolean, progress?: Progress) {
    if (progress) {
      this.listeners.add(progress)
      progress(this.fraction())
    }
    try {
      const missing: string[] = []
      for (const key of keys) {
        if (!this.samples.has(key)) missing.push(key)
      }
      if (!missing.length || this.requests.signal.aborted) return
      const waits = missing.map((key) => this.enqueue(key, urgent))
      this.pump()
      await Promise.all(waits)
    } finally {
      if (progress) this.listeners.delete(progress)
    }
  }

  private enqueue(key: string, urgent: boolean): Promise<void> {
    const existing = this.pending.get(key)
    if (existing) {
      if (urgent) {
        const idx = this.normalQueue.indexOf(existing)
        if (idx >= 0) {
          this.normalQueue.splice(idx, 1)
          this.urgentQueue.push(existing)
        }
      }
      return existing.promise
    }
    let resolve!: () => void
    let reject!: (err: unknown) => void
    const promise = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })
    const job: PendingJob = { key, promise, resolve, reject }
    this.pending.set(key, job)
    if (urgent) this.urgentQueue.push(job)
    else this.normalQueue.push(job)
    return promise
  }

  private nextJob(): PendingJob | undefined {
    return this.urgentQueue.shift() ?? this.normalQueue.shift()
  }

  private hasQueuedJobs(): boolean {
    return this.urgentQueue.length > 0 || this.normalQueue.length > 0
  }

  private pump() {
    const signal = this.requests.signal
    while (this.activeWorkers < MAX_CONCURRENCY && this.hasQueuedJobs() && !signal.aborted) {
      this.activeWorkers++
      void this.runWorker()
    }
  }

  private async runWorker() {
    const signal = this.requests.signal
    // Decoding needs no playback permission. Only play() opens the audio device.
    this.decoder ??= new OfflineAudioContext(2, 1, 48000)
    const decoder = this.decoder
    try {
      while (!signal.aborted) {
        const job = this.nextJob()
        if (!job) break
        try {
          const response = await fetch(music + 'grand/' + job.key + '.flac', { signal })
          if (!response.ok) throw new Error(response.statusText)
          const sample = await decoder.decodeAudioData(await response.arrayBuffer())
          if (signal.aborted) {
            job.resolve()
            break
          }
          this.samples.set(job.key, sample)
          writeCached(job.key, sample)
          this.pending.delete(job.key)
          job.resolve()
          this.listeners.forEach((notify) => notify(this.fraction()))
        } catch (cause) {
          this.pending.delete(job.key)
          if (signal.aborted) {
            job.resolve()
            break
          }
          job.reject(
            new Error('Could not load the piano samples. Check the connection and try again.', {
              cause,
            }),
          )
        }
      }
    } finally {
      this.activeWorkers--
      if (this.hasQueuedJobs() && !signal.aborted) this.pump()
    }
  }
}
