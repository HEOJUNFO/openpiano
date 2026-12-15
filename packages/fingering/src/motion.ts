import type { Pose, Touch } from './pose'
import { compatible, spanEffort } from './pose'
import { square } from './reach'

// A rest makes a change of position less costly. A player has to prepare a
// jump earlier if the preceding note was long or if the next attack is fast.
function connection(a: Touch, b: Touch): number {
  return Math.max(0.04, Math.min(1, (0.42 - (b.note.time - a.end)) * 3.4))
}

function repetition(a: Touch, b: Touch): number {
  const fast = Math.max(0, Math.min(1, (0.17 - (b.note.time - a.note.time)) / 0.06))
  if (a.finger === b.finger) return 1.4 * fast
  const diff = Math.abs(a.finger - b.finger)
  return 0.72 * (1 - fast) + 0.17 * (diff - 1)
}

function melody(a: Touch, b: Touch): number {
  if (a.at === b.at) return repetition(a, b)
  const distance = Math.abs(a.at - b.at)
  const fingers = Math.abs(a.finger - b.finger)
  const linked = connection(a, b)
  const lift = 2.8 * linked + (distance < 3 ? 0.5 : 0.1)
  if (a.finger === b.finger) return lift
  if (compatible(a, b)) {
    const compressed = Math.max(0, fingers - Math.ceil(distance))
    const effort = 0.57 * spanEffort(a, b) + 0.45 * compressed
    return Math.min(lift, effort + 0.08 * Math.abs(fingers - distance))
  }
  // In a run, the wrist carries the thumb under 2, 3 or 4. Avoid placing
  // the thumb on a raised key at the point of that passage.
  if ((b.finger - a.finger) * (b.at - a.at) < 0 && (a.finger === 1 || b.finger === 1)) {
    const thumb = a.finger === 1 ? a : b
    const pivot = a.finger === 1 ? b : a
    const fee = [0, 0, 0.3, 0, 0.17, 1.8][pivot.finger]
    const reach = 0.64 * square(Math.max(0, distance - 1))
    const cost = 0.61 + fee + reach + (pivot.dark ? -0.18 : 0)
    // A thumb trapped between raised keys cannot swing freely below the hand.
    const pivotCost = pivot.finger === 5 ? 4.5 : pivot.finger === 4 ? 1.08 : 0
    const jump = Math.min(1.8, square(Math.max(0, distance - 1.5)) * 0.35)
    return Math.min(lift, cost) + ((thumb.dark ? 3.1 : 0) + pivotCost + jump) * linked
  }
  return lift + ((b.finger - a.finger) * (b.at - a.at) < 0 ? 2 * linked : 0)
}

function nearest(key: Touch, keys: Touch[]): Touch {
  let best = keys[0]
  for (let i = 1; i < keys.length; i++) {
    if (Math.abs(keys[i].at - key.at) < Math.abs(best.at - key.at)) best = keys[i]
  }
  return best
}

function chordMotion(a: Pose, b: Pose): number {
  // Use the nearest chord tone to connect a single note in either direction.
  if (a.keys.length === 1) return melody(a.keys[0], nearest(a.keys[0], b.keys))
  if (b.keys.length === 1) {
    const target = b.keys[0]
    const from = nearest(target, a.keys)
    // The nearest note can hide a thumb that must move off a black key.
    // Leave the thumb free for the next white key when the notes connect.
    const thumb =
      target.finger === 1 && !target.dark && a.keys.find((key) => key.finger === 1 && key.dark)
    const travel =
      thumb && thumb !== from
        ? 2.3 * connection(thumb, target) * Math.min(1, Math.abs(thumb.at - target.at) / 3)
        : 0
    return melody(from, target) + travel
  }
  let score = 0
  for (const key of b.keys) {
    const before = nearest(key, a.keys)
    if (before.at === key.at) {
      if (before.finger !== key.finger) score += 1.28
    } else if (before.finger === key.finger) {
      score += 0.34
    }
  }
  return score / b.keys.length
}

function sequence(a: Touch, b: Touch, c: Touch): number {
  if (a.at === c.at) {
    if (a.at !== b.at) {
      // Keep one position at a turn if the hand can span the interval.
      const turn = a.finger === c.finger ? 0 : 1.24
      if (Math.abs(a.at - b.at) > 7.2) return turn
      return turn + (!compatible(a, b) || !compatible(b, c) ? 4 : 0)
    }
    if (c.note.time - a.note.time > 0.32) return 0
    // Use a cycle of three strong fingers for rapid repeated notes.
    if (
      (a.finger === 3 && b.finger === 2 && c.finger === 1) ||
      (a.finger === 2 && b.finger === 1 && c.finger === 3) ||
      (a.finger === 1 && b.finger === 3 && c.finger === 2)
    )
      return -0.42
    return 0
  }
  if (b.finger === 1 && (b.at - a.at) * (c.at - b.at) > 0) return 0
  if (a.at === b.at || b.at === c.at) return 0
  if (compatible(a, c)) return 0.11 * Math.min(4, spanEffort(a, c))
  if (a.finger === 1 || c.finger === 1) return 0.28
  return 0.69
}

export function motion(old: Pose | undefined, from: Pose, to: Pose): number {
  const dt = to.time - from.time
  if (dt > 1.5) return 0
  const single = from.keys.length === 1 && to.keys.length === 1
  let score = single ? melody(from.keys[0], to.keys[0]) : chordMotion(from, to)
  if (single && old?.keys.length === 1 && to.time - old.time < 1.25) {
    score += sequence(old.keys[0], from.keys[0], to.keys[0])
  }
  const travel = Math.abs(to.center - from.center)
  const urgency = Math.max(0.18, Math.min(2.6, 0.21 / dt))
  score += urgency * (0.065 * travel + 0.038 * square(Math.max(0, travel - 1.3)))
  return score * Math.min(1, 1.5 - dt)
}
