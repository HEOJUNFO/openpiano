import type { Pedal, PlayedNote } from '@openpiano/score'
import { black, canHold, handSpan, side, x } from './reach'

const maxLead = 0.43
const reach = [0, -2.3, -1.19, -0.22, 0.74, 1.66]

function isPedaled(pedals: readonly Pedal[] | undefined, t: number): boolean {
  if (!pedals?.length) return false
  let lo = 0
  let hi = pedals.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const p = pedals[mid]
    if (t < p.time) hi = mid - 1
    else if (t > p.time + p.duration) lo = mid + 1
    else return true
  }
  // Linear fallback for overlapping pedal intervals from multi-channel scores.
  for (let i = Math.max(0, hi); i >= 0; i--) {
    const p = pedals[i]
    if (p.time + p.duration >= t && p.time <= t) return true
    if (t - p.time > 10) break
  }
  return false
}

function lead(a: PlayedNote, b: PlayedNote): number {
  if (a.pitch === b.pitch) return a.hand === b.hand ? 0.042 : 0.105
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

/** Set the physical key-up time. Keep the written durations for sound.
 *  When sustain pedal is down, allow fingers to lift slightly earlier for position changes
 *  and wide hand shifts because the damper pedal sustains the tone (Parncutt et al. 1997). */
export function prepareReleases(notes: PlayedNote[], pedals?: readonly Pedal[]): void {
  const sortedPedals = pedals?.length ? [...pedals].sort((a, b) => a.time - b.time) : undefined
  const recent: PlayedNote[] = []
  for (const note of notes) {
    for (let i = recent.length - 1; i >= 0; i--) {
      const prior = recent[i]
      if (prior.release <= note.time - maxLead) {
        recent.splice(i, 1)
        continue
      }
      // Simultaneous chord notes share an onset and must not prematurely cut off each other.
      if (note.time <= prior.time + 0.001) continue
      let travel = lead(prior, note)
      if (sortedPedals && prior.hand === note.hand && prior.pitch !== note.pitch) {
        const pedaled = isPedaled(sortedPedals, note.time - 0.04)
        if (pedaled) {
          if (travel > 0) {
            travel = Math.min(maxLead, travel + 0.045)
          } else {
            // Even if fingers could barely hold a stretched interval, release early under pedal
            // when the palm must shift noticeably (> 2.5 WK) to prepare the next attack.
            const delta = side(prior.hand) * (x[note.pitch] - x[prior.pitch])
            const shift = Math.abs(delta - (reach[note.finger] - reach[prior.finger]))
            if (shift > 2.5 && note.time - prior.time > 0.14) {
              travel = Math.min(0.24, 0.065 + 0.022 * (shift - 2.5))
            }
          }
        }
      }
      if (!travel) continue
      const minimum = Math.min(0.036, (note.time - prior.time) * 0.47)
      const cutoff = Math.max(prior.time + minimum, note.time - travel)
      prior.release = Math.min(prior.release, cutoff)
    }
    recent.push(note)
  }
}
