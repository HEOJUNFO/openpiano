import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parseMidi } from '../src/midi/parse'

const end = [0, 255, 47, 0]

function midi(tracks: number[][], division = 100, format = tracks.length > 1 ? 1 : 0) {
  const word = (value: number) => [(value >> 8) & 255, value & 255]
  const header = [
    77,
    84,
    104,
    100,
    0,
    0,
    0,
    6,
    ...word(format),
    ...word(tracks.length),
    ...word(division),
  ]
  const data = tracks.flatMap((bytes) => [77, 84, 114, 107, 0, 0, ...word(bytes.length), ...bytes])
  return Uint8Array.from([...header, ...data]).buffer
}

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `Expected ${actual} to be close to ${expected}.`)
}

test('Read running status, variable times and a silent note-on in a type 0 file', () => {
  const track = [
    0,
    192,
    0,
    0,
    208,
    30, // Two one-byte messages.
    0,
    144,
    64,
    66,
    0,
    60,
    127,
    129,
    72,
    64,
    0,
    20,
    60,
    0,
    ...end,
  ]
  const score = parseMidi(midi([track]), 'Duet.MIDI')
  assert.equal(score.title, 'Duet')
  assert.equal(score.notes.length, 2)
  assert.deepEqual(
    score.notes.map(({ id, pitch }) => [id, pitch]),
    [
      [0, 60],
      [1, 64],
    ],
  )
  near(score.notes[0].duration, 1.1)
  near(score.notes[1].duration, 1)
  near(score.notes[1].velocity, 66 / 127)
  assert.equal(score.notes[0].velocity, 1)
  assert.deepEqual(score.warnings, [])
})

test('Use one tempo map across tracks, with pedal time separate from key time', () => {
  const tempo = [
    0,
    255,
    3,
    5,
    78,
    111,
    116,
    116,
    101,
    0,
    255,
    81,
    3,
    7,
    161,
    32,
    100,
    255,
    81,
    3,
    15,
    66,
    64,
    ...end,
  ]
  const keys = [50, 145, 69, 73, 100, 129, 69, 0, ...end]
  const sustain = [80, 177, 64, 64, 20, 64, 120, 100, 64, 63, ...end]
  const score = parseMidi(midi([tempo, keys, sustain]), 'song.mid')
  assert.equal(score.title, 'Notte')
  assert.equal(score.notes[0].track, 1)
  assert.equal(score.notes[0].channel, 1)
  near(score.notes[0].time, 0.25)
  near(score.notes[0].duration, 0.75)
  assert.equal(score.pedals.length, 1)
  near(score.pedals[0].time, 0.4)
  near(score.pedals[0].duration, 1.1)
  assert.equal(score.pedals[0].channel, 1)
  assert.ok(score.duration > 1.5)
})

test('Frame timing ignores tempo events, including 29.97 drop frame', () => {
  const notes = [0, 255, 81, 3, 1, 0, 0, 0, 144, 45, 88, 100, 128, 45, 0, ...end]
  for (const fps of [24, 25, 29, 30]) {
    const score = parseMidi(midi([notes], ((256 - fps) << 8) + 40), 'Frames.mid')
    near(score.notes[0].duration, 100 / ((fps === 29 ? 30000 / 1001 : fps) * 40))
  }
})

test('Keep separate attacks and merge only simultaneous unisons', () => {
  const a = [0, 144, 66, 60, 50, 66, 70, 40, 66, 0, 20, 66, 0, ...end]
  const b = [0, 144, 66, 97, 80, 128, 66, 0, ...end]
  const score = parseMidi(midi([a, b]), 'Unison.mid')
  assert.equal(score.notes.length, 2)
  near(score.notes[0].velocity, 97 / 127)
  near(score.notes[0].duration, 0.45)
  near(score.notes[1].time, 0.25)
  near(score.notes[1].duration, 0.3)
})

test('Handle all notes off, reset controllers, and all sound off', () => {
  const track = [
    0,
    176,
    64,
    127,
    0,
    144,
    60,
    80,
    30,
    176,
    123,
    0,
    20,
    176,
    121,
    0,
    10,
    176,
    64,
    90,
    0,
    144,
    62,
    78,
    20,
    176,
    120,
    0,
    ...end,
  ]
  const score = parseMidi(midi([track]), 'Controllers.mid')
  assert.equal(score.notes.length, 2)
  assert.equal(score.pedals.length, 2)
  near(score.notes[0].duration, 0.15)
  near(score.notes[1].duration, 0.1)
  near(score.pedals[0].duration, 0.25)
  near(score.pedals[1].duration, 0.1)
  assert.deepEqual(score.warnings, [])
})

test('Report unplayable pitches, drums and missing releases without shifting any pitch', () => {
  const track = [0, 153, 42, 120, 0, 144, 20, 83, 10, 21, 30, 10, 108, 90, 10, 109, 57, ...end]
  const score = parseMidi(midi([track]), 'Example.mid')
  assert.deepEqual(
    score.notes.map((n) => n.pitch),
    [21, 108],
  )
  assert.equal(score.warnings.length, 3)
  assert.ok(score.notes.every((n) => n.duration > 0))
})

test('Skip system exclusive events without reusing invalid running status', () => {
  const start = [0, 144, 59, 82, 20, 240, 3, 65, 1, 247]
  const score = parseMidi(midi([[...start, 20, 128, 59, 0, ...end]]), 'Test.mid')
  near(score.notes[0].duration, 0.2)
  assert.throws(() => parseMidi(midi([[...start, 20, 59, 0, ...end]]), 'Test.mid'), /status/)
})

test('Reject invalid chunks, events and timing without a partial result', () => {
  const note = [0, 144, 62, 48, 30, 128, 62, 0, ...end]
  const invalid = [
    new ArrayBuffer(0),
    midi([note]).slice(0, -1),
    midi([note], 0),
    midi([note], 0xa001),
    midi([note], 100, 2),
    midi([end]),
    midi([[0, 255, 81, 3, 0, 0, 0, ...note]]),
    midi([[0, 144, 43, 200, ...end]]),
    midi([[0, 255, 1, 80, ...end]]),
    midi([[128, 128, 128, 128, 128, ...note]]),
    midi([[0, 144, 15, 85, ...end]]),
  ]
  for (const data of invalid) assert.throws(() => parseMidi(data, 'Broken.mid'), Error)
})

test('The demo has two hands, musical dynamics and pedal changes', () => {
  const file = readFileSync(new URL('../../../tests/fixtures/after-rain.mid', import.meta.url))
  const score = parseMidi(Uint8Array.from(file).buffer, 'after-rain.mid')
  assert.equal(score.title, 'After Rain')
  assert.deepEqual(score.warnings, [])
  assert.ok(score.notes.length > 400 && score.duration >= 90 && score.duration <= 110)
  assert.ok(score.pedals.length > 50)
  assert.deepEqual([...new Set(score.notes.map((n) => n.track))].sort(), [1, 2])
  assert.ok(new Set(score.notes.map((n) => n.velocity)).size >= 50)
  for (const [i, note] of score.notes.entries()) {
    assert.equal(note.id, i)
    assert.ok(note.duration > 0 && note.time + note.duration <= score.duration)
    assert.ok(note.velocity > 0 && note.velocity <= 1)
    assert.ok(i === 0 || score.notes[i - 1].time <= note.time)
  }
})
