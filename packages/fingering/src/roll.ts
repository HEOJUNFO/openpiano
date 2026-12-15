import type { Hand, Note } from '@openpiano/score'
import type { Part } from './hands'
import { choicesWithFallback, DEFAULT_MOVE_MODEL, handSpan, inTime, settled, x } from './reach'

/** A note that a hand plays later than the score, as one note of a rolled chord. */
export interface LateNote extends Note {
  /** The time between the score and the key press, in seconds. */
  delay: number
}

// A pianist rolls a chord that is wider than the hand: the bass first, then the top note.
// Base candidate delays are bounded below by the move model (d - handSpan <= softK * t^2)
// and keep enough time for the bass key to hold before the top finger lands.
const baseDelays = [0.12, 0.135, 0.15, 0.165, 0.18]
// Maximum simultaneous 1-5 span permitted in Step 5 soft-stretch fallback (matches 3D rig tolerance).
const softStretchSpan = handSpan + 0.45

function rollDelays(span: number): number[] {
  const excess = Math.max(0, span - handSpan)
  const moveMin = Math.sqrt(excess / DEFAULT_MOVE_MODEL.softK) + 0.04
  return baseDelays.filter((d) => d >= moveMin - 0.005).length
    ? baseDelays.filter((d) => d >= moveMin - 0.005)
    : [baseDelays[baseDelays.length - 1]]
}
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

  const unrolled: Note[] = []

  for (const note of missed) {
    const others = keys.get(note.pitch) ?? []
    const key = x[note.pitch]
    const candidates = (['left', 'right'] as const)
      .map((hand) => ({ hand, span: width(reaches[hand], note.time, key) }))
      .filter(({ span }) => span > handSpan && span <= widest)
      .sort((a, b) => a.span - b.span)

    let placed = false
    for (const { hand, span } of candidates) {
      for (const delay of rollDelays(span)) {
        const time = note.time + delay
        // The key must be up, and it must stay free for the time of the note.
        let next = Infinity
        for (const o of others) {
          if (o.time > time && o.time < next) next = o.time
        }
        const duration = Math.min(Math.max(0.05, note.duration - delay), next - time - 0.03)
        if (
          duration < 0.04 ||
          others.some((o) => o.time <= time && o.time + o.duration > time - 0.03)
        )
          continue
        if (!free(reaches[hand], reaches[hand === 'left' ? 'right' : 'left'], hand, time, key))
          continue
        const late: LateNote = { ...note, time, duration, delay }
        const part: Part = { time, notes: [late] }
        reaches[hand].splice(insert(parts[hand], part), 0, reach(part))
        others.push(late)
        keys.set(note.pitch, others)
        placed = true
        break
      }
      if (placed) break
    }
    if (!placed) unrolled.push(note)
  }

  // Fallback ladder Step 5 (Balliauw soft stretch): recover simultaneous notes that sit inside
  // a hand's 1-5 span (up to softStretchSpan) with <= 5 notes, where only an internal finger
  // pair slightly exceeded strict MaxPrac (e.g., 5-note dominant 9th chords).
  for (const note of unrolled) {
    const others = keys.get(note.pitch) ?? []
    if (others.some((o) => Math.abs(o.time - note.time) < 0.03)) continue
    let best: { hand: Hand; index: number; penalty: number } | undefined
    for (const hand of ['left', 'right'] as const) {
      const list = parts[hand]
      for (let i = 0; i < list.length; i++) {
        const part = list[i]
        if (part.time > note.time + 0.03) break
        if (part.time < note.time - 0.03) continue
        if (part.notes.length >= 5) continue
        if (part.notes.some((n) => n.pitch === note.pitch)) continue
        const merged = [...part.notes, note].sort((a, b) => a.pitch - b.pitch)
        const span = x[merged[merged.length - 1].pitch] - x[merged[0].pitch]
        if (span > softStretchSpan) continue
        const grips = choicesWithFallback(merged, hand)
        if (!grips.length || grips[0].stretchPenalty > 45) continue
        // Do not cross over the other hand's active keys when rescuing a stretched chord tone.
        const other = reaches[hand === 'left' ? 'right' : 'left']
        const key = x[note.pitch]
        const crosses = other.some(
          (r) =>
            r.first <= note.time + 0.06 &&
            r.last >= note.time - 0.06 &&
            (hand === 'left' ? r.low < key + clear : r.high > key - clear),
        )
        if (crosses) continue
        const penalty = grips[0].stretchPenalty + span * 0.5
        if (!best || penalty < best.penalty) best = { hand, index: i, penalty }
      }
    }
    if (!best) continue
    const target = parts[best.hand][best.index]
    target.notes = [...target.notes, note].sort((a, b) => a.pitch - b.pitch)
    reaches[best.hand][best.index] = reach(target)
    others.push(note)
    keys.set(note.pitch, others)
  }
}
