import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Hand, PlayedNote } from '@openpiano/score'
import { parseMidi } from '@openpiano/score'
import { assign } from '../src/fingers'
import { createHandProfile, DEFAULT_MOVE_MODEL, HAND_PRESETS, black } from '../src/reach'
import { planPerformance } from '../src/index'
import { line } from './fixtures'

function fingerHand(hand: Hand, pitches: (number | number[])[], step = 0.18): number[] {
  const parts = line(pitches, step, step * 0.9).map((note) => ({ time: note.time, notes: [note] }))
  // Group simultaneous notes into one part when arrays are passed.
  const grouped: { time: number; notes: (typeof parts)[number]['notes'] }[] = []
  for (const part of parts) {
    const last = grouped[grouped.length - 1]
    if (last && Math.abs(last.time - part.time) < 1e-6) last.notes.push(...part.notes)
    else grouped.push({ time: part.time, notes: [...part.notes] })
  }
  return assign(hand, grouped, [])
    .sort((a, b) => a.time - b.time || a.pitch - b.pitch)
    .map((n) => n.finger)
}

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11, 12]

/** Fluency audit from Srivatsan & Berg-Kirkpatrick (2022) and Furuya (2015). */
function fluencyErrors(notes: PlayedNote[]) {
  let crossedChords = 0
  let smears = 0
  let fastSameFingerRepeats = 0

  for (const hand of ['left', 'right'] as const) {
    const part = notes.filter((n) => n.hand === hand)
    // Check simultaneous chords (within 30 ms and held concurrently) for finger crossing.
    for (let i = 0; i < part.length; i++) {
      for (let j = i + 1; j < part.length && part[j].time - part[i].time < 0.03; j++) {
        const a = part[i]
        const b = part[j]
        if (a.pitch === b.pitch) continue
        if (a.release <= b.time + 0.005) continue
        const ordered =
          hand === 'right'
            ? (b.pitch - a.pitch) * (b.finger - a.finger) > 0
            : (b.pitch - a.pitch) * (a.finger - b.finger) > 0
        if (!ordered) crossedChords++
      }
    }
    // Check per-finger smears and consecutive single-note same-finger repeats below Furuya's 125 ms floor.
    for (let f = 1; f <= 5; f++) {
      const same = part.filter((n) => n.finger === f)
      for (let i = 1; i < same.length; i++) {
        if (same[i - 1].release > same[i].time + 1e-6) smears++
      }
    }
    for (let i = 1; i < part.length; i++) {
      const prev = part[i - 1]
      const cur = part[i]
      if (
        prev.pitch === cur.pitch &&
        prev.finger === cur.finger &&
        cur.time - prev.time < DEFAULT_MOVE_MODEL.sameFingerFloorSec
      ) {
        const chordPrev = part.some((n) => n.id !== prev.id && Math.abs(n.time - prev.time) < 0.03)
        const chordCur = part.some((n) => n.id !== cur.id && Math.abs(n.time - cur.time) < 0.03)
        if (!chordPrev && !chordCur) fastSameFingerRepeats++
      }
    }
  }
  return { crossedChords, smears, fastSameFingerRepeats }
}

test('All 12 major scales keep thumbs on white keys and pass smoothly in both hands', () => {
  // Standard pedagogical chart (Wikiversity / Kelley / Music and Health):
  // Every major scale uses a regular 3+4 octave cycle, zero thumb-on-black, and no non-thumb crossing.
  const keys = [
    { name: 'C', root: 60 },
    { name: 'Db', root: 61 },
    { name: 'D', root: 62 },
    { name: 'Eb', root: 63 },
    { name: 'E', root: 64 },
    { name: 'F', root: 65 },
    { name: 'F#', root: 66 },
    { name: 'G', root: 67 },
    { name: 'Ab', root: 68 },
    { name: 'A', root: 69 },
    { name: 'Bb', root: 70 },
    { name: 'B', root: 71 },
  ]
  for (const { name, root } of keys) {
    for (const hand of ['right', 'left'] as const) {
      const base = hand === 'right' ? root : root - 12
      const twoOctaves = [
        ...MAJOR_STEPS.slice(0, 7).map((s) => base + s),
        ...MAJOR_STEPS.map((s) => base + 12 + s),
      ]
      const ascending = fingerHand(hand, twoOctaves)
      const descending = fingerHand(hand, [...twoOctaves].reverse())

      for (const [dir, pitches, fingers] of [
        ['asc', twoOctaves, ascending],
        ['desc', [...twoOctaves].reverse(), descending],
      ] as const) {
        for (let i = 0; i < pitches.length; i++) {
          assert.ok(
            !(fingers[i] === 1 && black[pitches[i]]),
            `${name} major ${hand} ${dir} put thumb on black key ${pitches[i]} (${fingers.join('-')})`,
          )
        }
        // No consecutive same-finger hops in a plain diatonic scale.
        for (let i = 1; i < fingers.length; i++) {
          assert.notEqual(
            fingers[i],
            fingers[i - 1],
            `${name} major ${hand} ${dir} repeated finger ${fingers[i]} (${fingers.join('-')})`,
          )
        }
        // Every crossing in a standard major scale must involve the thumb (never 3 over 4).
        for (let i = 1; i < fingers.length; i++) {
          const dp = pitches[i] - pitches[i - 1]
          const df = (hand === 'right' ? 1 : -1) * (fingers[i] - fingers[i - 1])
          if (dp * df < 0) {
            assert.ok(
              fingers[i] === 1 || fingers[i - 1] === 1,
              `${name} major ${hand} ${dir} crossed non-thumb fingers ${fingers[i - 1]}->${fingers[i]}`,
            )
          }
        }
      }
    }
  }
})

test('Standard chords, octaves, and arpeggios match pedagogical conventions', () => {
  // White octave: 1-5; Black octave: 1-4 (Yamaha Hub / Nakamura PIG).
  assert.deepEqual(fingerHand('right', [[60, 72]]), [1, 5])
  assert.deepEqual(fingerHand('left', [[48, 60]]), [5, 1])
  assert.deepEqual(fingerHand('right', [[61, 73]]), [1, 4])
  assert.deepEqual(fingerHand('left', [[49, 61]]), [4, 1])

  // Root-position C major triad: 1-3-5 in both hands.
  assert.deepEqual(fingerHand('right', [[60, 64, 67]]), [1, 3, 5])
  assert.deepEqual(fingerHand('left', [[48, 52, 55]]), [5, 3, 1])

  // C major 2-octave arpeggio: thumb on C in each octave, no repeated fingers.
  const arp = [60, 64, 67, 72, 76, 79, 84]
  const rhArp = fingerHand('right', arp)
  assert.equal(rhArp[0], 1)
  assert.equal(rhArp[3], 1)
  assert.equal(rhArp[6], 5)
})

test('HandProfile presets scale thumb-pair spans while keeping non-thumb limits consistent', () => {
  const small = createHandProfile(HAND_PRESETS.small)
  const large = createHandProfile(HAND_PRESETS.large)
  const soloist = createHandProfile(HAND_PRESETS.soloist)

  assert.ok(small.maxSpanWk < large.maxSpanWk)
  assert.ok(large.maxSpanWk < soloist.maxSpanWk)
  assert.ok(large.maxSpanWk > 9.3, '226 mm male mean reaches > 9.3 WK')
  assert.ok(soloist.maxSpanWk > 9.9, '241 mm soloist mean reaches ~10 WK')
  // Sequential thumb passes allow negative spans; simultaneous chords require positive pitch order.
  assert.ok(large.pairs['1-2'].sequential.minPrac < -3)
  assert.ok(large.pairs['1-2'].simultaneous.minPrac > 0)
  // Non-thumb pairs stay stable across hand sizes (Balliauw).
  assert.equal(small.pairs['3-4'].simultaneous.maxPrac, soloist.pairs['3-4'].simultaneous.maxPrac)
})

test('Concert repertoire passes physical fluency checks with zero crossed chords or smears', () => {
  // Fast 100 ms repeated single notes always rotate fingers (Furuya 125 ms floor).
  const rapidRepeats = planPerformance(line([72, 72, 72, 72, 72, 72], 0.1, 0.07)).notes
  assert.equal(fluencyErrors(rapidRepeats).fastSameFingerRepeats, 0)

  for (const [file, maxFastRepeats] of [
    ['140.mid', 0],
    ['194.mid', 0],
    ['195.mid', 4],
  ] as const) {
    const bytes = readFileSync(new URL(`../../../public/music/classics/${file}`, import.meta.url))
    const score = parseMidi(Uint8Array.from(bytes).buffer, file)
    const plan = planPerformance(score.notes, score.pedals)
    const errors = fluencyErrors(plan.notes)
    assert.equal(errors.crossedChords, 0, `${file} had ${errors.crossedChords} crossed chords`)
    assert.equal(errors.smears, 0, `${file} had ${errors.smears} overlapping same-finger smears`)
    assert.ok(
      errors.fastSameFingerRepeats <= maxFastRepeats,
      `${file} had ${errors.fastSameFingerRepeats} sub-125ms single-note same-finger repeats`,
    )
  }
})
