import type { Hand, Note } from '@openpiano/score'
import type { Part } from './hands'
import { handSpan, inTime, settled, x } from './reach'

/** A note that a hand plays later than the score, as one note of a rolled chord. */
export interface LateNote extends Note {
  /** The time between the score and the key press, in seconds. */
  delay: number
}

// A pianist rolls a chord that is wider than the hand: the bass first, then the top note.
// The roll of a tenth takes more than 0.1 s. A much longer delay is easy to see as a fault.
const delays = [0.12, 0.135, 0.15, 0.165, 0.18]
// The two hands keep this distance, in white keys, when one of them rolls a note.
const clear = 0.5
// The notes of one chord start in this time, in seconds.
const together = 0.06
// A hand rolls a chord that it then holds. With less time than this before its next note,
// the late note looks like one more fast note of the line.
const hold = 0.15

interface Reach {
  first: number
  last: number
  low: number
  high: number
}

function reach(part: Part): Reach {
  const times = part.notes.map((note) => note.time)
  const keys = part.notes.map((note) => x[note.pitch])
  return {
    first: Math.min(...times),
    last: Math.max(...times),
    low: Math.min(...keys),
    high: Math.max(...keys),
  }
}

/** True if the hand can be on the key at this time, between its other notes. */
function free(own: Reach[], other: Reach[], hand: Hand, time: number, key: number): boolean {
  for (const part of own) {
    if (part.first > time + settled) break
    if (part.last < time - settled) continue
    if (part.first > time && part.first < time + hold) return false
    const dt = part.last <= time ? time - part.last : part.first - time
    if (!inTime(Math.max(part.high, key) - Math.min(part.low, key), Math.max(0, dt))) return false
  }
  // The hand does not go across the other hand for one late note.
  for (const part of other) {
    if (part.first > time + settled) break
    if (part.last < time - settled) continue
    if (hand === 'left' ? part.low < key + clear : part.high > key - clear) return false
  }
  return true
}

// A hand rolls a chord that is a little wider than its span, for example a tenth or a twelfth.
// A larger distance is a leap, not a roll.
const widest = handSpan + 3

/**
 * The width, in white keys, of the chord that the hand plays at this time, with the key added.
 * A roll is for a key that makes the chord too wide. A key in the span of the chord has a
 * different cause, for example no free finger, and a late finger does not help there.
 */
function width(own: Reach[], scoreTime: number, key: number): number {
  let span = 0
  for (const part of own) {
    if (part.first > scoreTime + together) break
    if (part.last < scoreTime - together) continue
    span = Math.max(span, Math.max(part.high, key) - Math.min(part.low, key))
  }
  return span
}

function insert<T extends { time: number }>(list: T[], item: T): number {
  let index = list.length
  while (index > 0 && list[index - 1].time > item.time) index--
  list.splice(index, 0, item)
  return index
}

/**
 * Give each note that no hand reached on time to a hand that can play it a moment later.
 * The function adds the late notes to the parts. A note that no hand can roll stays out.
 */
export function rollChords(parts: Record<Hand, Part[]>, notes: readonly Note[]): void {
  const played = new Set<number>()
  // The times during which each key is down.
  const keys = new Map<number, Note[]>()
  for (const hand of ['left', 'right'] as const) {
    for (const part of parts[hand]) {
      for (const note of part.notes) {
        played.add(note.id)
        keys.set(note.pitch, [...(keys.get(note.pitch) ?? []), note])
      }
    }
  }
  const reaches = { left: parts.left.map(reach), right: parts.right.map(reach) }
  const missed = notes
    .filter(
      (note) =>
        !played.has(note.id) &&
        Number.isInteger(note.pitch) &&
        note.pitch >= 21 &&
        note.pitch <= 108 &&
        note.duration > 0,
    )
    .sort((a, b) => a.time - b.time || a.pitch - b.pitch)

  for (const note of missed) {
    const others = keys.get(note.pitch) ?? []
    for (const delay of delays) {
      const time = note.time + delay
      // The key must be up, and it must stay free for the time of the note.
      const next = Math.min(...others.filter((o) => o.time > time).map((o) => o.time))
      const duration = Math.min(Math.max(0.05, note.duration - delay), next - time - 0.03)
      if (
        duration < 0.04 ||
        others.some((o) => o.time <= time && o.time + o.duration > time - 0.03)
      )
        continue
      const key = x[note.pitch]
      // The hand with the narrower chord rolls the note, if it can come and go in time.
      const hand = (['left', 'right'] as const)
        .map((hand) => ({ hand, span: width(reaches[hand], note.time, key) }))
        .filter(({ span }) => span > handSpan && span <= widest)
        .sort((a, b) => a.span - b.span)
        .find(({ hand }) =>
          free(reaches[hand], reaches[hand === 'left' ? 'right' : 'left'], hand, time, key),
        )?.hand
      if (!hand) continue
      const late: LateNote = { ...note, time, duration, delay }
      const part: Part = { time, notes: [late] }
      reaches[hand].splice(insert(parts[hand], part), 0, reach(part))
      others.push(late)
      keys.set(note.pitch, others)
      break
    }
  }
}
