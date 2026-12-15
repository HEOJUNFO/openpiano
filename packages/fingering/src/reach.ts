import type { Finger, Hand, Note } from '@openpiano/score'

// Distances are in white keys. The black keys do not sit at equal intervals.
const inset = 1.5 / 23.5
const centers = [0, 0.5 - inset, 1, 1.5 + inset, 2, 3, 3.5 - inset, 4, 4.5, 5, 5.5 + inset, 6]
export const x = Array.from(
  { length: 128 },
  (_, pitch) => Math.floor(pitch / 12) * 7 + centers[pitch % 12],
)
export const black = x.map((center) => !Number.isInteger(center))
export const side = (hand: Hand) => (hand === 'right' ? 1 : -1)
export const square = (n: number) => n * n

// A thumb can extend farther than the other fingers. Ring fingers have
// less freedom. Row f and column g give the span for f < g on either hand.
const largest = [
  [],
  [0, 0, 5.05, 6.35, 7.25, 8.15],
  [0, 0, 0, 2.6, 3.85, 6],
  [0, 0, 0, 0, 2.12, 3.65],
  [0, 0, 0, 0, 0, 2.6],
]
export const handSpan = largest[1][5]

// A hand covers its full span without travel. For a larger distance the hand must move, and
// the distance that it can move increases with the square of the time. A two-octave leap
// needs about 0.1 s. A hand cannot be 10 white keys away after 0.03 s.
const agility = 800
/** After this time in seconds, a hand can be at each place on the keyboard. */
export const settled = 0.25

/** True if one hand can play two keys that are `distance` white keys and `dt` seconds apart. */
export function inTime(distance: number, dt: number): boolean {
  return distance - handSpan <= agility * dt * dt
}
const smallest = [
  [],
  // The thumb can play a white key with the middle finger on the next black key.
  [0, 0, 0.4, 0.4, 1.42, 2.1],
  [0, 0, 0, 0.4, 0.85, 1.42],
  [0, 0, 0, 0, 0.4, 0.85],
  [0, 0, 0, 0, 0, 0.4],
]

export function canHold(f: Finger, g: Finger, distance: number): boolean {
  if (f === g) return false
  if (g < f) return -distance >= smallest[g][f] && -distance <= largest[g][f]
  return distance >= smallest[f][g] && distance <= largest[f][g]
}

// At rest, each fingertip can cover a small range without wrist travel.
const rest = [
  [],
  [0, 0, 2.25, 3.2, 4.25, 5.15],
  [0, 0, 0, 1, 2, 3.1],
  [0, 0, 0, 0, 1, 2],
  [0, 0, 0, 0, 0, 1.05],
]

/** Score a pair with increasing finger numbers and no crossing. */
export function strain(f: Finger, g: Finger, distance: number): number {
  const delta = distance - rest[f][g]
  if (f === 1) {
    const extra = Math.max(0, delta - 0.8)
    return 0.09 * delta * delta + 0.29 * extra * extra
  }
  const effort = delta < 0 ? 0.85 : f === 3 && g === 4 ? 2.65 : 1.45
  return effort * delta * delta
}

const grips: Finger[][][] = Array.from({ length: 6 }, () => [])
for (let mask = 0; mask < 32; mask++) {
  const fingers = ([1, 2, 3, 4, 5] as Finger[]).filter((f) => mask & (1 << (f - 1)))
  grips[fingers.length].push(fingers)
}

// The notes go from low to high pitch. The fingers go from thumb to little finger.
export function fits(notes: readonly Note[], hand: Hand, grip: readonly Finger[]): boolean {
  const step = side(hand)
  const start = step === 1 ? 0 : notes.length - 1
  for (let j = 1; j < notes.length; j++) {
    const high = x[notes[start + j * step].pitch]
    for (let i = 0; i < j; i++) {
      const distance = step * (high - x[notes[start + i * step].pitch])
      if (!canHold(grip[i], grip[j], distance)) return false
    }
  }
  return true
}

export function canPlay(notes: readonly Note[], hand: Hand): boolean {
  if (notes.length > 5) return false
  return grips[notes.length].some((grip) => fits(notes, hand, grip))
}

export function choices(notes: readonly Note[], hand: Hand): Finger[][] {
  const options = grips[notes.length].filter((grip) => fits(notes, hand, grip))
  return hand === 'right' ? options : options.map((grip) => [...grip].reverse())
}
