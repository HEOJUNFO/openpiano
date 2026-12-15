import type { Sound } from './sequence'

const music = (import.meta.env?.BASE_URL ?? '/') + 'music/'
export const creditsUrl = music + 'credits.txt'
export type Progress = (fraction: number) => void

const MAX_CONCURRENCY = 6

function cacheBudgetBytes(): number {
  const nav =
    typeof navigator !== 'undefined' ? (navigator as { deviceMemory?: number }) : undefined
  if (nav?.deviceMemory && nav.deviceMemory <= 4) return 96 * 1024 * 1024
  return 160 * 1024 * 1024
}

interface CacheEntry {
  buffer: AudioBuffer
  bytes: number
}

/** Shared byte-bounded LRU cache of decoded lossless piano samples across piece changes. */
const sharedCache = new Map<string, CacheEntry>()
let sharedCacheBytes = 0
let sharedDecoder: OfflineAudioContext | undefined

function bufferBytes(buffer: AudioBuffer): number {
  return buffer.length * buffer.numberOfChannels * 4
}

function readCached(key: string): AudioBuffer | undefined {
  const hit = sharedCache.get(key)
  if (!hit) return undefined
  sharedCache.delete(key)
  sharedCache.set(key, hit)
  return hit.buffer
}

function writeCached(key: string, buffer: AudioBuffer) {
  const bytes = bufferBytes(buffer)
  const budget = cacheBudgetBytes()
  const existing = sharedCache.get(key)
  if (existing) {
    sharedCacheBytes -= existing.bytes
    sharedCache.delete(key)
  }
  if (bytes > budget) return
  while (sharedCacheBytes + bytes > budget && sharedCache.size > 0) {
    const oldest = sharedCache.entries().next().value
    if (!oldest) break
    sharedCacheBytes -= oldest[1].bytes
    sharedCache.delete(oldest[0])
  }
  sharedCache.set(key, { buffer, bytes })
  sharedCacheBytes += bytes
}

function getDecoder(): OfflineAudioContext {
  // Decoding needs no playback permission. Only play() opens the audio device.
  sharedDecoder ??= new OfflineAudioContext(2, 1, 48000)
  return sharedDecoder
}

interface PendingJob {
  key: string
  promise: Promise<void>
  resolve: () => void
  reject: (err: unknown) => void
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted)
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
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
  async prepare(progress?: Progress, signal?: AbortSignal) {
    await this.ensure(this.names, false, progress, signal)
  }

  /** Prioritize and await only the samples needed around `[fromSeconds - lookbackSeconds, fromSeconds + lookaheadSeconds]`. */
  async prepareRange(
    fromSeconds: number,
    lookaheadSeconds = 14,
    progress?: Progress,
    lookbackSeconds = 28,
    signal?: AbortSignal,
  ) {
    const needed = this.namesInRange(fromSeconds, lookaheadSeconds, lookbackSeconds)
    await this.ensure(needed, true, progress, signal)
  }

  /** True when all samples needed around `[fromSeconds - lookbackSeconds, fromSeconds + lookaheadSeconds]` are ready. */
  hasRange(fromSeconds: number, lookaheadSeconds = 10, lookbackSeconds = 28): boolean {
    for (const key of this.namesInRange(fromSeconds, lookaheadSeconds, lookbackSeconds)) {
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
  }

  private fraction() {
    return this.names.size ? this.samples.size / this.names.size : 1
  }

  private namesInRange(
    fromSeconds: number,
    lookaheadSeconds: number,
    lookbackSeconds = 28,
  ): Set<string> {
    const oldest = fromSeconds - lookbackSeconds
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

  private async ensure(
    keys: Iterable<string>,
    urgent: boolean,
    progress?: Progress,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted()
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
      await raceWithSignal(Promise.all(waits), signal)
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
    const decoder = getDecoder()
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
