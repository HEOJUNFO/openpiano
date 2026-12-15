import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createSilentWav, isIOSDevice, PlaybackSession } from '../src/session'

test('createSilentWav builds a valid 16-bit mono silent PCM WAV header and zero payload', () => {
  const wav = createSilentWav(0.5, 8000)
  assert.equal(wav.byteLength, 44 + 4000 * 2)

  const ascii = (offset: number, len: number) =>
    String.fromCharCode(...wav.subarray(offset, offset + len))
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)

  assert.equal(ascii(0, 4), 'RIFF')
  assert.equal(view.getUint32(4, true), wav.byteLength - 8)
  assert.equal(ascii(8, 4), 'WAVE')
  assert.equal(ascii(12, 4), 'fmt ')
  assert.equal(view.getUint32(16, true), 16)
  assert.equal(view.getUint16(20, true), 1)
  assert.equal(view.getUint16(22, true), 1)
  assert.equal(view.getUint32(24, true), 8000)
  assert.equal(view.getUint32(28, true), 16000)
  assert.equal(view.getUint16(32, true), 2)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(ascii(36, 4), 'data')
  assert.equal(view.getUint32(40, true), 8000)
  assert.equal(
    wav.subarray(44).every((b) => b === 0),
    true,
  )
})

test('isIOSDevice detects iPhone, iPad, and iPadOS desktop-mode Safari only', () => {
  assert.equal(
    isIOSDevice({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
    }),
    true,
  )
  assert.equal(
    isIOSDevice({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    }),
    true,
  )
  assert.equal(
    isIOSDevice({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      platform: 'MacIntel',
      maxTouchPoints: 0,
    }),
    false,
  )
  assert.equal(
    isIOSDevice({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
    }),
    false,
  )
})

test('PlaybackSession promotes navigator.audioSession, primes AudioContext, and manages iOS silent channel', () => {
  const origNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const origDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const origCreateObjectURL = URL.createObjectURL
  const origRevokeObjectURL = URL.revokeObjectURL

  const audioSession = { type: 'auto' as string }
  let playCalls = 0
  let pauseCalls = 0
  let loadCalls = 0
  const revokedUrls: string[] = []
  const createdAudios: Array<{
    src: string
    loop: boolean
    muted: boolean
    playsInline: boolean
    paused: boolean
    attrs: Map<string, string>
  }> = []

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) CriOS/131.0',
      platform: 'iPhone',
      maxTouchPoints: 5,
      audioSession,
    },
  })
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement(tag: string) {
        assert.equal(tag, 'audio')
        const attrs = new Map<string, string>()
        const el = {
          src: '',
          loop: false,
          muted: false,
          preload: '',
          playsInline: false,
          paused: true,
          attrs,
          setAttribute(k: string, v: string) {
            attrs.set(k, v)
          },
          removeAttribute(k: string) {
            attrs.delete(k)
            if (k === 'src') el.src = ''
          },
          play() {
            playCalls++
            el.paused = false
            return Promise.resolve()
          },
          pause() {
            pauseCalls++
            el.paused = true
          },
          load() {
            loadCalls++
          },
        }
        createdAudios.push(el)
        return el
      },
    },
  })
  URL.createObjectURL = () => 'blob:https://openpiano.net/silent-wav'
  URL.revokeObjectURL = (url: string) => {
    revokedUrls.push(url)
  }

  let startedSilentNodes = 0
  let resumeCalls = 0
  const fakeContext = {
    state: 'interrupted',
    sampleRate: 48000,
    destination: {},
    createBuffer: () => ({}),
    createBufferSource: () => ({
      buffer: null as unknown,
      connect() {},
      start() {
        startedSilentNodes++
      },
    }),
    resume() {
      resumeCalls++
      fakeContext.state = 'running'
      return Promise.resolve()
    },
  }
  const asAudioContext = fakeContext as unknown as AudioContext

  try {
    const session = new PlaybackSession()
    session.activate(asAudioContext)

    assert.equal(audioSession.type, 'playback')
    assert.equal(startedSilentNodes, 1)
    assert.equal(resumeCalls, 1)
    assert.equal(createdAudios.length, 1)
    assert.equal(createdAudios[0].src, 'blob:https://openpiano.net/silent-wav')
    assert.equal(createdAudios[0].loop, true)
    assert.equal(createdAudios[0].muted, false)
    assert.equal(createdAudios[0].attrs.get('playsinline'), '')
    assert.equal(createdAudios[0].attrs.get('x-webkit-airplay'), 'deny')
    assert.equal(playCalls, 1)

    // Re-activating while already primed does not create duplicate elements or prime nodes.
    session.activate(asAudioContext)
    assert.equal(startedSilentNodes, 1)
    assert.equal(createdAudios.length, 1)
    assert.equal(playCalls, 1)

    // Pausing stops the iOS silent channel cleanly.
    session.deactivate()
    assert.equal(pauseCalls, 1)
    assert.equal(createdAudios[0].paused, true)

    // Re-activating resumes the silent channel.
    session.activate(asAudioContext)
    assert.equal(playCalls, 2)

    // Disposing revokes the blob URL and resets the element.
    session.dispose()
    assert.equal(loadCalls, 1)
    assert.deepEqual(revokedUrls, ['blob:https://openpiano.net/silent-wav'])
  } finally {
    if (origNavigator) Object.defineProperty(globalThis, 'navigator', origNavigator)
    if (origDocument) Object.defineProperty(globalThis, 'document', origDocument)
    else delete (globalThis as { document?: unknown }).document
    URL.createObjectURL = origCreateObjectURL
    URL.revokeObjectURL = origRevokeObjectURL
  }
})

test('PlaybackSession does not create an HTML audio element on non-iOS browsers', () => {
  const origNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const origDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  let audioElementCreated = false

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0',
      platform: 'MacIntel',
      maxTouchPoints: 0,
    },
  })
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement() {
        audioElementCreated = true
        return {}
      },
    },
  })

  try {
    const session = new PlaybackSession()
    session.activate()
    assert.equal(audioElementCreated, false)
    session.deactivate()
    session.dispose()
  } finally {
    if (origNavigator) Object.defineProperty(globalThis, 'navigator', origNavigator)
    if (origDocument) Object.defineProperty(globalThis, 'document', origDocument)
    else delete (globalThis as { document?: unknown }).document
  }
})
