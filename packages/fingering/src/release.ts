import type { PlayedNote } from '@openpiano/score'
import { black, canHold, handSpan, side, x } from './reach'

const maxLead = 0.43
const reach = [0, -2.3, -1.19, -0.22, 0.74, 1.66]

function lead(a: PlayedNote, b: PlayedNote): number {
  if (a.pitch === b.pitch) return 0.042
  const delta = side(a.hand) * (x[b.pitch] - x[a.pitch])
  if (a.hand !== b.hand && delta < 0) return 0
  if (a.hand === b.hand && canHold(a.finger, b.finger, delta)) {
    // A detached octave lets the ring finger lift as the hand turns inward.
    // Keep a written hold intact when the two voices overlap.
    if (
      a.finger === 4 &&
      b.finger === 1 &&
      delta <= -6.5 &&
      !black[a.pitch] &&
      !black[b.pitch] &&
      a.time + a.duration < b.time
    )
      return 0.14
    return 0
  }
  const distance = Math.abs(delta)
  // A rolled chord is not a leap. The hand opens to its full span, and the old finger stays
  // on its key until a moment before the late note.
  if (a.hand === b.hand && b.delay) return 0.035 + 0.02 * Math.max(0, distance - handSpan)
  if (a.hand === b.hand && a.finger === b.finger) {
    // Reserve a curved path for the fingertip before the next key goes down.
    // One white key spans 23.5 mm. A smooth transfer is fastest at mid-flight.
    const transit = 0.084 + 0.027 * distance
    if (black[a.pitch] === black[b.pitch]) return Math.min(maxLead, transit)
    // The finger must also move along the key. The thumb and little finger
    // need more time to reach the back of the keyboard.
    const depth = a.finger === 1 ? 0.145 : a.finger === 5 ? 0.135 : 0.125
    return Math.min(maxLead, Math.max(transit, depth + 0.013 * Math.max(0, distance - 1)))
  }
  if (
    a.hand === b.hand &&
    (a.finger === 1 || b.finger === 1) &&
    Math.max(a.finger, b.finger) <= 4 &&
    distance <= 1.65
  ) {
    const thumb = a.finger === 1 ? a : b
    return (black[thumb.pitch] ? 0.138 : 0.055) + 0.007 * distance
  }
  // A leap begins when the old finger releases. Allow the palm to cover
  // the span remaining after the fingers have opened to a resting position.
  if (a.hand === b.hand) {
    const shift = Math.abs(delta - (reach[b.finger] - reach[a.finger]))
    const cross = (b.finger - a.finger) * delta < 0
    return Math.min(maxLead, (cross ? 0.13 : 0.077) + 0.026 * shift)
  }
  return Math.min(0.235, 0.05 + 0.013 * distance)
}

/** Set the physical key-up time. Keep the written durations for sound. */
export function prepareReleases(notes: PlayedNote[]): void {
  const recent: PlayedNote[] = []
  for (const note of notes) {
    for (let i = recent.length - 1; i >= 0; i--) {
      const prior = recent[i]
      if (prior.release <= note.time - maxLead) {
        recent.splice(i, 1)
        continue
      }
      const travel = lead(prior, note)
      if (!travel) continue
      const minimum = Math.min(0.036, (note.time - prior.time) * 0.47)
      const cutoff = Math.max(prior.time + minimum, note.time - travel)
      prior.release = Math.min(prior.release, cutoff)
    }
    recent.push(note)
  }
}
