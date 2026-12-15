import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Finger, PlayedNote } from '@openpiano/score'
import { prepareReleases } from '../src/release'
import { line } from './fixtures'

function transfer(from: number, to: number, finger: Finger, step = 0.4, next: Finger = finger) {
  const notes: PlayedNote[] = line([from, to], step).map((note, i) => ({
    ...note,
    hand: 'right',
    finger: i ? next : finger,
    release: note.time + note.duration,
  }))
  prepareReleases(notes)
  return step - notes[0].release
}

test('One finger needs time to move between black and white keys', () => {
  assert.ok(transfer(65, 63, 1) >= 0.145)
  assert.ok(transfer(63, 65, 1) >= 0.145)
  assert.ok(transfer(60, 61, 3) >= 0.125)
  assert.ok(transfer(61, 60, 5) > transfer(61, 60, 3))
  assert.ok(transfer(60, 70, 1) > transfer(60, 61, 1))
})

test('A detached octave lets the hand turn without cutting off a held voice', () => {
  for (const hand of ['right', 'left'] as const) {
    for (const duration of [0.36, 0.72]) {
      const pitches = hand === 'right' ? [83, 71] : [48, 60]
      const notes: PlayedNote[] = line(pitches, 0.4, duration).map((note, i) => ({
        ...note,
        hand,
        finger: i ? 1 : 4,
        release: note.time + note.duration,
      }))
      prepareReleases(notes)
      const expected = duration > 0.4 ? duration : 0.26
      assert.ok(Math.abs(notes[0].release - expected) < 1e-8)
      assert.equal(notes[0].duration, duration)
    }
  }
})

test('A fast change keeps part of the first note and a free finger can play legato', () => {
  assert.ok(Math.abs(transfer(65, 63, 1, 0.06) - 0.06 * 0.53) < 1e-8)
  assert.equal(transfer(60, 61, 1, 0.4, 2), 0)
})

test('A wide leap reserves time for the wrist to move before the next attack', () => {
  assert.ok(transfer(52, 35, 5, 0.44) > 0.31)
  assert.ok(transfer(60, 67, 3) > transfer(60, 62, 3))
  // The little finger cannot pass under a held thumb.
  assert.ok(transfer(60, 55, 1, 0.4, 5) > 0.22)
  assert.equal(transfer(60, 67, 1, 0.4, 5), 0)
})

test('Sustain pedal lets a hand release slightly earlier for a wide shift without cutting sound', () => {
  const mk = () =>
    line([60, 67], 0.4, 0.5).map((note, i) => ({
      ...note,
      hand: 'right' as const,
      finger: (i ? 3 : 3) as Finger,
      release: note.time + note.duration,
    }))
  const dry = mk()
  const wet = mk()
  prepareReleases(dry)
  prepareReleases(wet, [{ time: 0, duration: 1, channel: 0 }])
  assert.ok(wet[0].release < dry[0].release, 'pedaled shift releases slightly earlier')
  assert.equal(wet[0].duration, dry[0].duration, 'written audio duration is untouched')
})
