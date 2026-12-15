import { Vector3 } from 'three'
import keys from './data/keys.json'
import type { Hand, PlayedNote } from '@openpiano/score'

export const limit = (x: number, a = 0, b = 1) => Math.max(a, Math.min(x, b))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function ease(x: number) {
  const t = limit(x)
  return t * t * (3 - 2 * t)
}
export function pulse(t: number, center: number, width: number) {
  return Math.exp(-(((t - center) / width) ** 2))
}

export interface Strike extends PlayedNote {
  x: number
  dark: boolean
  down: number
  up: number
  leave: number
  touchZ: number
  center: number
}

export function after(notes: Strike[], t: number) {
  let l = 0
  let r = notes.length
  while (l < r) {
    const m = (l + r) >> 1
    if (notes[m].time > t) r = m
    else l = m + 1
  }
  return l
}

export function depression(a: Strike, t: number) {
  if (t < a.down || t > a.up) return 0
  if (t < a.time) return ease((t - a.down) / (a.time - a.down))
  if (t > a.release) return 1 - ease((t - a.release) / (a.up - a.release))
  return 1
}

export const KEY_TRAVEL = 0.0454
export const BALANCE = 222

export function surface(dark: boolean, z: number, depression: number) {
  const angle = KEY_TRAVEL * depression
  return ((dark ? 12.5 : 0) + 15 - Math.sin(angle) * (z + BALANCE)) / Math.cos(angle) - 15
}

export function prepare(notes: PlayedNote[]) {
  const keysDown: Strike[][] = keys.map(() => [])
  const events: Strike[] = []
  const last = new Map<string, Strike>()
  for (const note of notes) {
    const key = keys[note.pitch - 21]
    const bucket = keysDown[note.pitch - 21]
    const other = bucket.at(-1)
    const before = last.get(note.hand + note.finger)
    const start = note.time
    const n: Strike = {
      ...note,
      x: key.x,
      dark: key.black,
      down: start - mix(0.078, 0.031, note.velocity),
      up: note.release + 0.049,
      leave: note.release + 0.018,
      touchZ: 0,
      center: 0,
    }
    if (other) {
      n.down = Math.max(n.down, mix(other.release, start, 0.49))
      other.up = Math.min(other.up, n.down)
    }
    if (before) {
      if (before.pitch !== n.pitch) {
        const gap = start - before.release
        const cut = before.release + Math.max(gap * 0.7, gap - Math.max(0.018, gap * 0.223))
        n.down = Math.max(n.down, cut)
        before.up = Math.min(before.up, before.release + gap * 0.29)
      }
    }
    if (before) before.leave = Math.min(before.leave, before.up)
    if (other) other.leave = Math.min(other.leave, other.up)
    last.set(note.hand + note.finger, n)
    bucket.push(n)
    events.push(n)
  }
  return { keysDown, events }
}

export class Action {
  /** Pairs of key travel and hammer travel in pitch order. */
  readonly data = new Float32Array(88 * 2)
  private readonly byKey: Strike[][]
  constructor(byKey: Strike[][]) {
    this.byKey = byKey
  }
  at(t: number) {
    for (let i = 0; i < 88; ++i) {
      const list = this.byKey[i]
      let key = 0,
        hammer = 0
      const stop = after(list, t + 0.09)
      for (let k = Math.max(0, stop - 3); k < stop; k++) {
        const a = list[k]
        if (t < a.down || t > a.up) continue
        const d = depression(a, t)
        key = Math.max(key, d)
        const strike = t < a.time ? d * d : 0.46 + 0.54 * Math.exp(-(t - a.time) * 62)
        hammer = Math.max(hammer, t < a.release ? strike : d * strike)
      }
      this.data[i * 2] = key
      this.data[i * 2 + 1] = hammer
    }
    return this.data
  }
}

// Solve in a right hand frame. Reflect the completed left hand at the end.
export const home = [-54, -28, -5, 17, 39]
const reaches = [112, 160, 174, 165, 146]
const offsetsBlack = [63.5, 75, 82, 77, 68]

export class Part {
  readonly side: number
  readonly all: Strike[]
  readonly fingers: Strike[][]
  constructor(events: Strike[], hand: Hand) {
    this.side = hand === 'right' ? 1 : -1
    this.all = events.filter((n) => n.hand === hand)
    this.fingers = Array.from({ length: 5 }, (_, i) => this.all.filter((n) => n.finger === i + 1))
    for (const n of this.all) n.center = n.x * this.side - home[n.finger - 1]
    // Pick a point on the key once. A held finger must not slide with the wrist.
    for (const n of this.all) {
      const landing = this.phrase(n.time)
      const z = 0.5 * (landing.position.z + this.phrase(n.release).position.z)
      const natural = limit(
        reaches[n.finger - 1] - z,
        n.finger === 1 ? 8 : 36,
        n.finger === 1 ? 12 : 42.3,
      )
      const deeper = n.finger === 1 ? 0 : limit(83 - z, 0, 28) * 0.77
      n.touchZ = -(n.dark ? offsetsBlack[n.finger - 1] + deeper : natural)
      if (!n.dark && n.finger !== 1) {
        // In an octave the little finger lands further forward. This leaves
        // the wrist back and lets the long fingers curve onto the white caps.
        if (n.finger === 5) this.place(n, limit(natural - 14, 22, 28))
        else this.place(n, Math.min(n.finger === 3 ? 35.5 : 38.5, natural))
      } else if (!n.dark) {
        // Leave room for the outer edge of the thumb on a wide reach.
        const reach = landing.position.x - n.x * this.side
        n.x -= 1.42 * this.side * ease((reach - 30) / 38)
        n.touchZ = -4.7
      }
    }
  }

  /**
   * Put the pad of a finger on a white key, at a depth from the front edge. Only the narrow
   * part of a white key goes between the black keys, thus a deep pad moves to its centre.
   */
  place(n: Strike, depth: number) {
    const { x, stem } = keys[n.pitch - 21]
    n.touchZ = -depth
    n.x = mix(x, (stem[0] + stem[1]) * 0.5, mix(0.45, 1, ease((depth - 42) / 10)))
  }

  rest(t: number) {
    const next = this.all[after(this.all, t)]
    let last = -Infinity
    // A held bass can outlast many attacks in a second voice.
    for (const list of this.fingers) {
      const prev = list[after(list, t) - 1]
      if (prev) last = Math.max(last, prev.leave)
    }
    const gap = (next?.down ?? Infinity) - last
    const pause = Math.min(t - last, (next?.down ?? Infinity) - t)
    return ease((gap - 1.82) / 0.96) * ease((pause - 0.36) / 1.12)
  }

  phrase(t: number) {
    const i = after(this.all, t)
    let sx = 0,
      w = 0,
      black = 0,
      thumb = 0,
      weight = 0,
      accent = 0,
      raise = 0,
      roll = 0,
      outer = 0,
      inside = 0
    const prior = this.all[i - 1],
      next = this.all[i]
    const recent: Strike[] = []
    for (let j = Math.max(i - 22, 0); j < Math.min(this.all.length, i + 21); j++) {
      const n = this.all[j]
      if (n.time > t + 1.05) break
      const dt = Math.max(0, n.down - t, t - n.leave)
      const strength = 0.75 + 0.45 * n.velocity
      const ww = strength * pulse(dt, 0, t < n.time ? 0.262 : 0.226)
      const c = strength * pulse(dt, 0, 0.139)
      sx += ww * n.center
      w += ww
      weight += c
      if (n.dark) black += c
      if (n.dark && n.finger === 5) outer = Math.max(outer, pulse(dt, 0, 0.132))
      if (!n.dark && n.finger !== 1) inside = Math.max(inside, pulse(dt, 0, 0.123))
      if (n.finger === 1) thumb = Math.max(thumb, pulse(dt, 0, 0.14) * (n.dark ? 2 : 1))
      if (dt < 0.35) {
        recent.push(n)
        accent = Math.max(accent, pulse(t, n.time + 0.021, 0.102) * (0.4 + n.velocity))
        raise = Math.max(raise, pulse(t, n.time - 0.105, 0.106) * (0.36 + n.velocity))
        roll += ww * (n.finger - 3) * 0.04
      }
    }
    let x = sx / (w || 1)
    if (w < 0.0001) {
      x = next && (!prior || t > next.time - 0.78) ? next.center : (prior?.center ?? 159)
    }
    // Stop the wrist drifting through a chord when its notes have different lengths.
    let low = -Infinity,
      high = Infinity
    for (const n of recent) {
      const gap = Math.max(n.down - t, t - n.release, 0)
      const p = n.x * this.side,
        move = (gap * 1.6) ** 2 * 1000
      low = Math.max(low, p - [-7, 12, 36, 63, 93][n.finger - 1] - move)
      high = Math.min(high, p - [-103, -75, -46, -18, 1][n.finger - 1] + move)
    }
    if (Number.isFinite(low)) x = low <= high ? limit(x, low, high) : (low + high) / 2
    const depth = black / (weight + 0.0001)
    const idle = 1 - ease(w / 0.4)
    let leap = 0
    if (prior && next && prior.release < next.time) {
      const gap = next.down - prior.leave
      const phase = limit((t - prior.leave) / Math.max(0.01, gap))
      const drift = Math.abs(prior.center - next.center)
      leap = Math.min(26, Math.max(0, drift - 42) * 0.132) * Math.sin(phase * Math.PI) ** 2
      if (gap > 0.78) {
        x = mix(prior.center, next.center, ease(phase))
      } else if (gap > 0.08 && drift > 82) {
        const arc = ease((drift - 82) / 74) * ease((gap - 0.08) / 0.085)
        const approach = ease((phase + 0.13) / 1.26)
        x = mix(x, mix(prior.center, next.center, approach), arc)
      }
    }
    const breath = Math.sin(t * 2.9 + this.side)
    const across = limit(thumb - 1)
    const extension = outer * (1 - 0.9 * across)
    const y =
      51.4 +
      3.6 * depth +
      3 * extension * inside +
      2.6 * raise -
      2.6 * accent +
      1.3 * breath +
      idle * 10 +
      leap -
      // A thumb on a black key takes the hand in. A low and level hand keeps the fingers curved.
      5 * across
    const z = mix(122 - 19 * depth - 22 * limit(thumb), 47, across) + 2.1 * breath + idle * 18
    return {
      position: new Vector3(x, y, z),
      idle,
      leap,
      recent,
      roll:
        limit(-roll / (w + 0.002), -0.12, 0.12) -
        0.238 * extension -
        0.105 * limit(thumb) * (1 - across),
      pitch:
        0.016 +
        0.034 * raise -
        0.021 * accent +
        0.02 * breath +
        0.05 * across +
        0.099 * limit(thumb) +
        0.072 * extension * inside,
      yaw: limit((184 - x) * 0.00055, -0.24, 0.25) - 0.16 * across,
    }
  }
}
