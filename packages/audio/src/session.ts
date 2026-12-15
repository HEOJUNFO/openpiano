interface NavigatorAudioSession {
  type: 'auto' | 'playback' | 'transient' | 'transient-solo' | 'ambient' | 'play-and-record'
}

type NavigatorWithAudioSession = Navigator & {
  audioSession?: NavigatorAudioSession
}

/**
 * Detect iOS and iPadOS browsers (Safari, Chrome on iOS, and in-app WKWebViews).
 * All browsers on iOS use WebKit and route Web Audio to the hardware-muted ambient
 * session unless explicitly promoted to playback.
 */
export function isIOSDevice(
  nav:
    Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> | undefined = typeof navigator !==
  'undefined'
    ? navigator
    : undefined,
): boolean {
  if (!nav) return false
  if (/iPad|iPhone|iPod/.test(nav.userAgent)) return true
  return nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1
}

/**
 * Build a minimal spec-compliant 16-bit signed mono PCM silent WAV buffer.
 * Signed 16-bit zero samples avoid DC-offset clicks when looped on iOS.
 */
export function createSilentWav(seconds = 0.5, sampleRate = 8000): Uint8Array<ArrayBuffer> {
  const frames = Math.max(1, Math.round(seconds * sampleRate))
  const dataBytes = frames * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }

  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM fmt chunk length
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeAscii(36, 'data')
  view.setUint32(40, dataBytes, true)

  return new Uint8Array(buffer)
}

/**
 * Promotes mobile Web Audio out of iOS's ringer-muted ambient session into the
 * media playback session so audio plays even when the hardware silent switch is on.
 */
export class PlaybackSession {
  private silentEl?: HTMLAudioElement
  private silentUrl?: string
  private primedContexts = new WeakSet<AudioContext>()

  /** Call synchronously inside a user gesture before or while starting playback. */
  activate(context?: AudioContext) {
    this.setAudioSessionPlayback()
    if (context) this.primeContext(context)
    if (isIOSDevice()) this.playSilentChannel()
  }

  /** Pause the iOS silent channel helper when playback stops or finishes. */
  deactivate() {
    if (this.silentEl && !this.silentEl.paused) {
      this.silentEl.pause()
    }
  }

  dispose() {
    if (this.silentEl) {
      this.silentEl.pause()
      this.silentEl.removeAttribute('src')
      this.silentEl.load()
      this.silentEl = undefined
    }
    if (this.silentUrl) {
      URL.revokeObjectURL(this.silentUrl)
      this.silentUrl = undefined
    }
  }

  private setAudioSessionPlayback() {
    const nav =
      typeof navigator !== 'undefined' ? (navigator as NavigatorWithAudioSession) : undefined
    if (!nav?.audioSession || nav.audioSession.type === 'playback') return
    try {
      nav.audioSession.type = 'playback'
    } catch {
      // Ignore restricted or read-only audioSession implementations.
    }
  }

  private primeContext(context: AudioContext) {
    if (!this.primedContexts.has(context)) {
      this.primedContexts.add(context)
      try {
        const buffer = context.createBuffer(1, 1, context.sampleRate)
        const source = context.createBufferSource()
        source.buffer = buffer
        source.connect(context.destination)
        source.start(0)
      } catch {
        // Ignore if the context cannot schedule nodes yet.
      }
    }
    if ((context.state as string) !== 'running') {
      void context.resume().catch(() => {})
    }
  }

  private playSilentChannel() {
    if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
      return
    }
    if (!this.silentEl) {
      const blob = new Blob([createSilentWav()], { type: 'audio/wav' })
      this.silentUrl = URL.createObjectURL(blob)
      const audio = document.createElement('audio')
      audio.src = this.silentUrl
      audio.loop = true
      audio.muted = false
      audio.preload = 'auto'
      audio.setAttribute('playsinline', '')
      audio.setAttribute('x-webkit-airplay', 'deny')
      this.silentEl = audio
    }
    if (this.silentEl.paused) {
      void this.silentEl.play().catch(() => {})
    }
  }
}
