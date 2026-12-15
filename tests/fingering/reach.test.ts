import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { canHold, canPlay, choices, x } from '../../src/fingering/reach'
import type { Note } from '../../src/score'

function chord(pitches: number[]): Note[] {
  return pitches.map((pitch, id) => ({
    pitch,
    id,
    time: 0,
    duration: 0.5,
    track: 0,
    channel: 0,
    velocity: 0.7,
  }))
}

test('Key positions include the offset on the two sides of a black key group', () => {
  assert.ok(x[61] - x[60] < 0.5)
  assert.ok(x[63] - x[62] > 0.5)
  assert.equal(x[68] - x[67], 0.5)
  assert.equal(x[72] - x[60], 7)
})

test('An octave can use a thumb and a little finger, but not a ring and a little finger', () => {
  assert.ok(canHold(1, 5, 7))
  assert.ok(!canHold(4, 5, 7))
  assert.ok(!canHold(2, 2, 0))
  assert.ok(!canHold(5, 1, 2))
})

test('All pairs in a chord must fit the hand at the same time', () => {
  assert.deepEqual(choices(chord([60, 62, 64, 65, 67]), 'left'), [[5, 4, 3, 2, 1]])
  assert.deepEqual(choices(chord([60, 62, 64, 65, 67]), 'right'), [[1, 2, 3, 4, 5]])
  assert.equal(canPlay(chord([60, 61, 62, 63, 72]), 'right'), false)
  assert.equal(canPlay(chord([60, 64, 67, 72]), 'left'), true)
  assert.equal(canPlay(chord([60, 76]), 'right'), false)
  assert.equal(canPlay(chord([60, 62, 64, 65, 67, 69]), 'left'), false)
})

test('The thumb and middle finger can hold adjacent white and black keys', () => {
  assert.ok(canHold(1, 3, x[61] - x[60]))
  assert.ok(canHold(3, 1, x[62] - x[63]))
})

test('One hand holds an octave chord with the index finger a sixth or a seventh from the little finger', () => {
  // B major and A-flat seventh, each with the octave. A pianist plays them with one hand.
  const grips = (pitches: number[]) => choices(chord(pitches), 'left').map((grip) => grip.join(''))
  assert.ok(grips([54, 59, 63, 66]).includes('5321'))
  assert.ok(grips([56, 60, 66, 68]).includes('5421'))
  assert.equal(canPlay(chord([60, 62, 68, 72]), 'right'), true)
  // An octave is still too wide for these two fingers.
  assert.ok(canHold(2, 5, 5.95))
  assert.ok(!canHold(2, 5, 7))
})
