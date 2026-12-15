import type { Finger, Hand, Note } from '@openpiano/score'
import type { Part } from './hands'
import { black, canHold, choices, side, square, strain, x } from './reach'

export interface Touch {
  note: Note
  finger: Finger
  /** Key position in the direction from thumb to little finger. */
  at: number
  dark: boolean
  end: number
}

export interface Pose {
  time: number
  keys: Touch[]
  center: number
  score: number
}

// Resting fingertip positions relative to the middle of the hand.
const offset = [0, -2.3, -0.95, 0, 0.94, 1.88]
const effort = [0, 0.06, 0.02, 0.0, 0.15, 0.17]

function chordScore(keys: Touch[]): number {
  let score = 0
  const allBlack = keys.length > 1 && keys.every((t) => t.dark)
  for (let i = 0; i < keys.length; i++) {
    const { finger, dark, at } = keys[i]
    score += effort[finger]
    if (dark && !allBlack) {
      if (finger === 1) score += keys.length === 1 ? 1.35 : 0.74
      if (finger === 5) score += 0.54
      if (finger === 4) score -= 0.08
    }
    for (let j = 0; j < i; j++) {
      const lower = keys[j]
      const distance = at - lower.at
      score += strain(lower.finger, finger, distance) / (i - j)
      score += 0.23 * Math.max(0, finger - lower.finger - distance)
    }
  }
  const inner = keys[0]
  const outer = keys[keys.length - 1]
  const width = outer.at - inner.at
  if (width >= 3.8 && outer.finger !== 5) score += 0.62
  if (width >= 3.5 && inner.finger !== 1) score += 0.35
  return score
}

// Keep room for the other wrist. Adjacent hands can share the inside keys
// with their thumbs and index fingers, but not with their little fingers.
export function insideLimits(parts: Part[], other: Part[], hand: Hand): number[] {
  let start = 0
  return parts.map((part) => {
    const direction = side(hand)
    const inside = direction * x[part.notes[direction === 1 ? 0 : part.notes.length - 1].pitch]
    while (start < other.length && other[start].time < part.time - 0.35) start++
    let limit = -Infinity
    for (let i = start; i < other.length && other[i].time <= part.time + 0.16; i++) {
      const gap = Math.abs(part.time - other[i].time)
      for (const note of other[i].notes) {
        const pos = direction * x[note.pitch]
        if (pos < inside) limit = Math.max(limit, pos + 1.7 - gap * 4)
      }
    }
    return limit
  })
}

export function poses(part: Part, hand: Hand, limit: number): Pose[] {
  return choices(part.notes, hand).map((grip) => {
    const keys: Touch[] = part.notes.map((note, i) => ({
      note,
      finger: grip[i],
      at: side(hand) * x[note.pitch],
      dark: black[note.pitch],
      end: note.time + note.duration,
    }))
    if (hand === 'left') keys.reverse()
    let total = 0
    let weight = 0
    for (const key of keys) {
      const w = key.finger === 1 ? 0.6 : 1
      weight += w
      total += w * (key.at - offset[key.finger])
    }
    const center = total / weight
    const score = chordScore(keys) + 1.7 * square(Math.max(0, limit - center))
    return { time: part.time, keys, center, score }
  })
}

export function compatible(a: Touch, b: Touch): boolean {
  return canHold(a.finger, b.finger, b.at - a.at)
}

export function spanEffort(a: Touch, b: Touch): number {
  return a.finger < b.finger
    ? strain(a.finger, b.finger, b.at - a.at)
    : strain(b.finger, a.finger, a.at - b.at)
}
