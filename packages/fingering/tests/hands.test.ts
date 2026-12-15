import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Note, PlayedNote } from '@openpiano/score'
import { groupAttacks } from '../src/attacks'
import { distribute } from '../src/hands'
import { planPerformance } from '../src/index'
import { handSpan, x } from '../src/reach'
import { parseMidi } from '@openpiano/score'
import { line } from './fixtures'

function hands(notes: Note[]) {
  const parts = distribute(groupAttacks(notes))
  return [parts.left, parts.right].map((hand) =>
    hand.flatMap((part) => part.notes.map((note) => note.pitch)),
  )
}

test('A scale can pass middle C without changing hands', () => {
  const bass = [48, 50, 52, 53, 55, 57, 59, 60, 62]
  const treble = [59, 61, 63, 64, 66, 68, 70, 71]
  assert.deepEqual(hands(line(bass)), [bass, []])
  assert.deepEqual(hands(line(treble)), [[], treble])
})

test('Both hands follow parallel octaves in the middle register', () => {
  const bass = [48, 50, 52, 53, 55, 57, 59, 60]
  assert.deepEqual(
    hands(
      line(
        bass.map((p) => [p, p + 12]),
        0.12,
      ),
    ),
    [bass, bass.map((p) => p + 12)],
  )
})

test('A single track can contain two independent voices', () => {
  const song = line([[43, 67], 50, 55, 69, 55, 50, [45, 72], 52, 57, 71, 57, 52])
  assert.deepEqual(hands(song), [
    [43, 50, 55, 55, 50, 45, 52, 57, 57, 52],
    [67, 69, 72, 71],
  ])
})

test('The track numbers do not select a hand', () => {
  const bass = [63, 67, 72, 67, 65, 69, 74, 69]
  const treble = [78, 80, 84, 82]
  for (const index of [1, 2]) {
    const notes = [...line(bass, 0.17, 0.15, index), ...line(treble, 0.34, 0.33, 3 - index)]
    assert.deepEqual(hands(notes), [bass, treble])
    assert.deepEqual(hands(notes.map((note) => ({ ...note, track: 0 }))), [bass, treble])
  }
})

test('Separate instruments in sequence do not force a hand change', () => {
  const notes = [...line([67, 69, 71, 72], 0.3), ...line([74, 76, 77, 79], 0.3, 0.3, 1, 2)]
  assert.deepEqual(hands(notes), [[], [67, 69, 71, 72, 74, 76, 77, 79]])
})

test('A bass note can continue under the melody', () => {
  const song = [...line([40], 1, 1.2), ...line([65, 67, 69, 71], 0.22, 0.22, 0, 0.22)]
  assert.deepEqual(hands(song), [[40], [65, 67, 69, 71]])
})

test('The free hand holds the bass through a rising scale', () => {
  const melody = [60, 62, 64, 65, 67, 69, 71, 72]
  for (const bass of [53, 55, 57]) {
    const notes = [...line([bass], 1, 2), ...line(melody, 0.2, 0.19)]
    notes.forEach((note, i) => (note.id = i))
    assert.deepEqual(hands(notes), [[bass], melody])
    assert.equal(planPerformance(notes).notes[0].release, 2)
  }
})

/** One note for each pair of a time and a pitch. The time is in seconds. */
function score(events: [number, number, number?][]): Note[] {
  return events.map(([time, pitch, duration = 0.08], id) => ({
    id,
    pitch,
    time,
    duration,
    track: 0,
    channel: 0,
    velocity: 0.6,
  }))
}

// The chord G, D, B is a tenth, which is wider than one hand.
test('The free hand takes the top note of a chord that is wider than one hand', () => {
  const notes = score([
    [0, 43, 1.2],
    [0, 50, 1.2],
    [0, 59, 1.2],
  ])
  assert.deepEqual(hands(notes), [[43, 50], [59]])
  assert.deepEqual(planPerformance(notes).unplayed, [])
})

// The right hand plays a fast line 10 white keys away. It cannot take the B.
const tenthUnderLine: [number, number, number?][] = [
  [0, 76],
  [0.03, 43, 1.2],
  [0.03, 50, 1.2],
  [0.03, 59, 1.2],
  [0.08, 78],
  [0.15, 76],
  [0.27, 71],
]

test('A hand that plays a fast line far away does not take a note of a wide chord', () => {
  assert.deepEqual(hands(score(tenthUnderLine)), [
    [43, 50],
    [76, 78, 76, 71],
  ])
})

test('The hand rolls a chord that is wider than its span', () => {
  const plan = planPerformance(score(tenthUnderLine))
  assert.deepEqual(plan.unplayed, [])
  const left = plan.notes.filter((note) => note.hand === 'left')
  assert.deepEqual(
    left.map((note) => [note.pitch, note.finger, note.delay ?? 0]),
    [
      [43, 5, 0],
      [50, 2, 0],
      [59, 1, 0.12],
    ],
  )
  const [bass, , top] = left
  // The thumb comes late, and the note ends at the same time as in the score.
  assert.ok(Math.abs(top.time - 0.15) < 1e-9)
  assert.ok(Math.abs(top.time + top.duration - 1.23) < 1e-9)
  // The little finger holds the bass, then leaves it a moment before the thumb plays.
  assert.ok(
    bass.release > bass.time + 0.05,
    `the bass stays down for ${bass.release - bass.time} s`,
  )
  assert.ok(bass.release < top.time)
  // The right hand plays its line with no change.
  assert.deepEqual(
    plan.notes.filter((note) => note.hand === 'right').map((note) => note.pitch),
    [76, 78, 76, 71],
  )
})

test('The hand does not roll a wide chord when its next note comes soon', () => {
  // The same chord three times, 0.2 s apart. A late thumb looks like one more note of the line.
  const notes = score([
    [0, 76],
    ...[0.03, 0.23, 0.43].flatMap((time): [number, number, number][] => [
      [time, 43, 0.15],
      [time, 50, 0.15],
      [time, 59, 0.15],
    ]),
    [0.08, 78],
    [0.15, 76],
    [0.27, 78],
    [0.34, 76],
    [0.48, 78],
  ])
  const plan = planPerformance(notes)
  const late = plan.notes.filter((note) => note.delay)
  // Only the last chord has the time for a roll.
  assert.deepEqual(
    late.map((note) => note.time.toFixed(2)),
    ['0.55'],
  )
  assert.deepEqual(
    plan.unplayed.map((note) => note.pitch),
    [59, 59],
  )
})

test('A late finger does not roll a chord that sits inside one hand span', () => {
  // The five high notes fit inside one octave (8.0 WK) and are rescued by Balliauw soft-stretch
  // (fallback Step 5) rather than rolled late.
  const five = score(
    [35, 47, 69, 71, 75, 78, 83].map((pitch): [number, number, number] => [0, pitch, 1]),
  )
  const plan = planPerformance(five)
  assert.equal(plan.unplayed.length, 0)
  assert.equal(plan.notes.filter((note) => note.delay).length, 0)
  assert.ok(plan.notes.some((note) => note.forced))

  // Six simultaneous high notes exceed five fingers and still cannot be turned into a roll.
  const six = score(
    [35, 47, 69, 71, 73, 75, 78, 83].map((pitch): [number, number, number] => [0, pitch, 1]),
  )
  const overflow = planPerformance(six)
  assert.equal(overflow.unplayed.length, 1)
  assert.equal(overflow.notes.filter((note) => note.delay).length, 0)
})

test('A hand does not play the two ends of a tenth 25 ms apart', () => {
  const notes = score([
    [0, 43, 1.1],
    [0.025, 50, 1.1],
    [0.025, 76],
    [0.037, 59, 1.1],
    [0.085, 78],
  ])
  assert.deepEqual(hands(notes), [
    [43, 50],
    [76, 78],
  ])
})

test('A hand has the time to roll a tenth in 0.2 s', () => {
  const notes = score([
    [0, 43, 1.1],
    [0.1, 50, 1.1],
    [0.1, 76],
    [0.2, 59, 1.1],
    [0.2, 78],
  ])
  assert.deepEqual(hands(notes), [
    [43, 50, 59],
    [76, 78],
  ])
})

/** The count of moves that put one hand farther than its span in too short a time. */
function impossibleMoves(notes: PlayedNote[]): number {
  let count = 0
  for (const hand of ['left', 'right']) {
    const part = notes.filter((note) => note.hand === hand)
    for (let i = 1; i < part.length; i++) {
      for (let j = i - 1; j >= 0; j--) {
        const dt = part[i].time - part[j].time
        if (dt > 0.25) break
        const travel = Math.abs(x[part[i].pitch] - x[part[j].pitch]) - handSpan
        if (travel > 800 * dt * dt) {
          count++
          break
        }
      }
    }
  }
  return count
}

test('No hand makes an impossible move in a piece with tenths in the left hand', () => {
  const bytes = readFileSync(new URL('../../../public/music/classics/140.mid', import.meta.url))
  const music = parseMidi(Uint8Array.from(bytes).buffer, 'Menuet.mid')
  const plan = planPerformance(music.notes)
  assert.equal(impossibleMoves(plan.notes), 0)
  // The left hand rolls the two tenths, thus the hands play all 2311 notes.
  assert.equal(plan.unplayed.length, 0)
  assert.deepEqual(
    plan.notes.filter((note) => note.delay).map((note) => [note.hand, note.pitch, note.finger]),
    [
      ['left', 57, 1],
      ['left', 58, 1],
    ],
  )
})
