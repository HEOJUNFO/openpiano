import type { Finger, Hand, Note } from '@openpiano/score'
import type { Part } from './hands'
import { black, canHold, choicesWithFallback, handSpan, side, square, strain, x } from './reach'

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
  /** Non-zero when Balliauw soft-stretch fallback (step 5) was required. */
  forced?: boolean
}

// Resting fingertip positions relative to the middle of the hand (in white keys).
const offset = [0, -2.3, -0.95, 0, 0.94, 1.88]
const effort = [0, 0.06, 0.02, 0.0, 0.14, 0.17]

function chordScore(keys: Touch[]): number {
  let score = 0
  const allBlack = keys.length > 1 && keys.every((t) => t.dark)
  for (let i = 0; i < keys.length; i++) {
    const { finger, dark, at } = keys[i]
    score += effort[finger]
    if (dark && !allBlack) {
      // Balliauw halved black-key penalties for thumb and little finger in chords.
      if (finger === 1) score += keys.length === 1 ? 1.35 : 0.65
      if (finger === 5) score += 0.45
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

  if (keys.length === 2) {
    // PIG / Yamaha octave convention: thumb on inside, 1-5 on white octaves, 1-4 on black octaves.
    if (width >= 6.5) {
      if (inner.finger !== 1) score += 1.2
      if (outer.dark && inner.dark) {
        if (outer.finger === 4) score -= 2.6
        else if (outer.finger === 5) score += 0.35
      } else if (!outer.dark && outer.finger !== 5) {
        score += 0.45
      }
    } else if (width >= 1.5 && width <= 2.3) {
      // Nakamura PIG: humans prefer 1-3 or 2-4 on isolated thirds over cramped 1-2 or 3-4.
      if (
        (inner.finger === 1 && outer.finger === 3) ||
        (inner.finger === 2 && outer.finger === 4)
      ) {
        score -= 0.12
      }
    }
  }

  if (
    width >= 3.8 &&
    outer.finger !== 5 &&
    !(keys.length === 2 && width >= 6.5 && outer.dark && outer.finger === 4)
  ) {
    score += 0.62
  }
  if (width >= 3.5 && inner.finger !== 1) score += 0.35
  return score
}

/**
 * Keep physical room for the other hand's thumb and medial palm.
 * Checks ALL notes in the other hand that are held during, just ended before, or about to
 * start near this attack — ensuring adjacent hands use their thumbs/index fingers on inside
 * keys (e.g. RH 1-3 on F4-A4 next to LH thumb D4) instead of shoving unused thumbs into each other.
 */
function effectiveEnds(parts: Part[]): number[] {
  return parts.map((p, idx) => {
    let end = p.notes.reduce((m, n) => Math.max(m, n.time + n.duration), p.time)
    const next = parts[idx + 1]
    if (next) {
      let pMin = Infinity
      let pMax = -Infinity
      for (const n of p.notes) {
        const k = x[n.pitch]
        if (k < pMin) pMin = k
        if (k > pMax) pMax = k
      }
      let nMin = Infinity
      let nMax = -Infinity
      let samePitch = false
      for (const n of next.notes) {
        const k = x[n.pitch]
        if (k < nMin) nMin = k
        if (k > nMax) nMax = k
        if (p.notes.some((pn) => pn.pitch === n.pitch)) samePitch = true
      }
      const combinedSpan = Math.max(pMax, nMax) - Math.min(pMin, nMin)
      if (combinedSpan > handSpan || samePitch) {
        const travel = Math.min(0.22, 0.06 + Math.max(0, combinedSpan - handSpan) * 0.025)
        end = Math.min(end, Math.max(p.time + 0.03, next.time - travel))
      }
    }
    return end
  })
}

export function insideLimits(parts: Part[], other: Part[], hand: Hand): number[] {
  const direction = side(hand)
  const partEnds = effectiveEnds(parts)
  const otherEnds = effectiveEnds(other)
  let start = 0
  return parts.map((part, idx) => {
    const inside = direction * x[part.notes[direction === 1 ? 0 : part.notes.length - 1].pitch]
    const partEnd = partEnds[idx]
    while (start < other.length && otherEnds[start] < part.time - 0.18) start++
    let limit = -Infinity
    for (let i = start; i < other.length && other[i].time <= partEnd; i++) {
      const oTime = other[i].time
      const oEnd = otherEnds[i]
      // Once the other hand has already moved on to a later event at or before part.time,
      // this past event no longer occupies the keys.
      if (oEnd < part.time && i + 1 < other.length && other[i + 1].time <= part.time + 0.01)
        continue
      const overlapping = oEnd > part.time + 0.01 && oTime < partEnd - 0.01
      const simultaneous = Math.abs(oTime - part.time) < 0.04
      let proximity = 0
      if (overlapping || simultaneous) {
        proximity = 1
      } else if (oEnd <= part.time) {
        const gap = part.time - oEnd
        if (gap > 0.18) continue
        proximity = 0.5 * (1 - gap / 0.18)
      } else {
        continue
      }
      for (const note of other[i].notes) {
        const pos = direction * x[note.pitch]
        // Medial palm + thumb needs ~3.6 WK clearance from the other hand's inside key to our wrist center.
        if (pos <= inside + 0.5) {
          limit = Math.max(limit, pos + 3.6 * proximity)
        }
      }
    }
    return limit
  })
}

export function poses(part: Part, hand: Hand, limit: number): Pose[] {
  return choicesWithFallback(part.notes, hand).map(({ grip, stretchPenalty }) => {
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
    const intrusion = Math.max(0, limit - center)
    // Strong but bounded penalty when our unused thumb/palm would intrude on the other hand,
    // so it guides hand shape without overriding biomechanical time-floor impossibilities.
    const score = chordScore(keys) + stretchPenalty + Math.min(10, 2.2 * square(intrusion))
    return {
      time: part.time,
      keys,
      center,
      score,
      ...(stretchPenalty > 0 ? { forced: true } : {}),
    }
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
