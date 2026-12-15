/** Run with node --import tsx packages/score/tests/make-demo.ts. */
import { writeFileSync } from 'node:fs'

const ppq = 960
const title = 'After Rain'
const text = (value: string) => Array.from(new TextEncoder().encode(value))
const word = (value: number) => [(value >> 8) & 255, value & 255]
function vlq(value: number) {
  const result = [value & 127]
  while ((value >>= 7) > 0) result.unshift(128 | (value & 127))
  return result
}

class Track {
  events: { tick: number; bytes: number[] }[] = []
  constructor(name: string) {
    const label = text(name)
    this.at(0, 255, 3, ...vlq(label.length), ...label)
  }

  at(beat: number, ...bytes: number[]) {
    this.events.push({ tick: Math.round(beat * ppq), bytes })
  }

  chunk() {
    let previous = 0
    const data = this.events
      .sort((a, b) => a.tick - b.tick)
      .flatMap(({ tick, bytes }) => {
        const delay = tick - previous
        previous = tick
        return [...vlq(delay), ...bytes]
      })
    data.push(0, 255, 47, 0)
    return [...text('MTrk'), ...word(data.length >> 16), ...word(data.length), ...data]
  }
}

// A short test piece in D major. Each bar has two groups of three eighth notes.
const conductor = new Track(title)
const right = new Track('Right hand')
const left = new Track('Left hand')
conductor.at(0, 255, 88, 4, 6, 3, 36, 8)
conductor.at(0, 255, 89, 2, 2, 0)
right.at(0, 192, 0)
left.at(0, 193, 0)

const voicings = {
  D: [38, 45, 50, 54],
  Fsm: [42, 49, 54, 57],
  G: [43, 50, 55, 59],
  A: [45, 52, 57, 61],
  Bm: [35, 42, 47, 50],
  DF: [42, 45, 50, 54],
  Em: [40, 47, 52, 55],
  A7: [33, 40, 45, 55],
  G6: [43, 50, 52, 59],
  D9: [38, 45, 52, 54],
  C: [36, 43, 48, 52],
  E7: [40, 47, 50, 56],
  F7: [42, 49, 52, 58],
  DA: [33, 45, 50, 54],
  B7: [35, 42, 51, 57],
  Gm: [43, 50, 55, 58],
}

type Measure = [keyof typeof voicings, number[], number?]
// A zero extends the preceding note. Half steps inside a beat form a turn.
const phrases: Measure[][] = [
  [
    ['D9', [69, 0, 73, 74, 0, 76], 66],
    ['Fsm', [73, 0, 69, 66, 68, 69]],
    ['G', [71, 74, 78, 81, 0, 79], 67],
    ['D', [78, 0, 76, 74, 0, 69], 66],
    ['Bm', [71, 0, 73, 74, 76, 78]],
    ['DF', [76, 0, 74, 69, 66, 64]],
    ['Em', [67, 71, 74, 78, 76, 74], 64],
    ['A7', [73, 0, 71, 69, 0, 0], 67],
  ],
  [
    ['D', [69, 0, 73, 74, 76, 78], 66],
    ['Fsm', [76, 0, 73, 69, 73, 76], 66],
    ['G6', [79, 0, 78, 76, 0, 74], 71],
    ['A', [73, 76, 81, 85, 0, 83], 69],
    ['Bm', [81, 0, 78, 74, 0, 76], 71],
    ['G', [79, 0, 76, 71, 74, 78], 67],
    ['A7', [76, 73, 69, 67, 69, 73], 64],
    ['D', [74, 0, 0, 69, 0, 66], 66],
  ],
  [
    ['C', [67, 71, 72, 76, 0, 79], 64],
    ['G', [78, 76, 74, 71, 0, 67], 67],
    ['B7', [66, 69, 75, 78, 81, 0], 63],
    ['Em', [79, 78, 76, 71, 67, 64]],
    ['E7', [68, 71, 74, 76, 0, 80], 64],
    ['A', [81, 0, 76, 73, 69, 66], 69],
    ['F7', [70, 73, 76, 78, 82, 85], 66],
    ['Bm', [83, 0, 78, 74, 0, 73], 74],
  ],
  [
    ['G', [71, 74, 79, 83, 81, 79], 67],
    ['D', [78, 76, 74, 69, 73, 74], 66],
    ['Em', [76, 79, 83, 86, 0, 83], 67],
    ['A7', [85, 81, 79, 76, 73, 69], 76],
    ['D9', [69, 0, 73, 74, 0, 76], 66],
    ['Fsm', [73, 0, 69, 66, 68, 69], 64],
    ['G', [71, 74, 78, 81, 0, 79], 67],
    ['Bm', [78, 0, 76, 74, 0, 69], 71],
  ],
  [
    ['G6', [71, 0, 74, 76, 78, 79], 67],
    ['Gm', [82, 0, 79, 74, 0, 70], 74],
    ['DA', [69, 74, 78, 81, 0, 76], 66],
    ['A7', [79, 0, 76, 73, 71, 69], 69],
    ['D', [74, 0, 69, 66, 0, 64], 66],
    ['G6', [67, 0, 71, 74, 0, 76], 64],
    ['A7', [73, 0, 69, 64, 0, 61], 67],
    ['D', [62, 0, 66, 69, 0, 74]],
  ],
]

function tempo(at: number, bpm: number) {
  const usec = Math.round(60_000_000 / bpm)
  conductor.at(at, 255, 81, 3, usec >> 16, ...word(usec))
}

for (const [section, bars] of phrases.entries()) {
  for (const [i, [key, melody, inner]] of bars.entries()) {
    const bar = section * 8 + i
    const start = 3 * bar
    const last = bar === 39
    const beat =
      [74, 77, 84, 81, 70][section] + [0, 2, 4, 0, 3, 2, 1, -6][i] - Math.max(0, bar - 36) * 5
    const strength =
      [62, 69, 74, 79, 63][section] + [0, -4, 7, -2, 1, -5, 4, -9][i] - Math.max(0, bar - 36) * 3
    for (let j = 0; j < 6; j++) {
      const turn = i % 4 === 3 && j >= 4
      tempo(start + j / 2, beat + [0, 1, 2, 0, 1, -2][j] - (turn ? 4 * (j - 3) : 0))
    }
    for (let channel = 0; channel < 2; channel++) {
      conductor.at(start + 0.069, 176 + channel, 64, 98)
      conductor.at(start + (last ? 4.69 : 3.012), 176 + channel, 64, 0)
    }
    function play(track: Track, at: number, pitch: number, duration: number, accent: number) {
      const channel = track === left ? 1 : 0
      const phase = pitch * 1.17 + bar * 5.29 + at * 0.87
      const time = start + at + (channel ? 0.006 : 0.018) + 0.003 * Math.sin(phase)
      const velocity = Math.max(21, Math.round(strength + accent + 1.8 * Math.cos(phase)))
      track.at(time, 144 + channel, pitch, velocity)
      track.at(time + duration, 128 + channel, pitch, 36)
    }
    const [root, fifth, mid, top] = voicings[key]
    if (last) {
      play(left, 0, root, 3.95, 2)
      play(left, 0.14, mid, 3.81, -6)
      play(right, 0.42, 62, 3.55, 1)
      play(right, 0.65, 66, 3.4, -4)
      play(right, 0.94, 69, 3.1, -6)
      play(right, 1.67, 74, 2.4, 9)
      continue
    }
    const bass =
      bar >= 36
        ? [root, fifth, mid, top]
        : section === 2 || (section === 3 && i < 4)
          ? [root, mid, fifth, top, mid, fifth]
          : [root, fifth, mid, top, mid, fifth]
    bass.forEach((p, j) =>
      play(
        left,
        j * 0.5,
        p,
        j === 0 ? 0.67 : j === 3 && bar >= 36 ? 0.91 : 0.429,
        [-1, -14, -9, -7, -12, -18][j],
      ),
    )
    if (inner !== undefined) play(right, 0.005, inner, 0.423, -13)
    for (let j = 0; j < 6; j++) {
      const p = melody[j]
      if (!p) continue
      const next = melody.findIndex((n, k) => n > 0 && k > j)
      const duration = ((next < 0 ? 6 : next) - j) / 2
      const accent = [8, 0, 3, 7, 1, -3][j]
      const ornament = (bar === 10 || bar === 20 || bar === 26) && j === 3 && duration >= 1
      if (ornament) {
        play(right, j * 0.5, p, 0.22, accent)
        play(right, j * 0.5 + 0.25, p + (p === 86 ? 2 : 1), 0.21, -3)
        play(right, j * 0.5 + 0.5, p, 0.41, -2)
      } else play(right, j * 0.5, p, duration * (duration > 0.5 ? 0.966 : 0.921), accent)
    }
  }
}

writeFileSync(
  new URL('../../../tests/fixtures/after-rain.mid', import.meta.url),
  Uint8Array.from([
    ...text('MThd'),
    0,
    0,
    0,
    6,
    ...word(1),
    ...word(3),
    ...word(ppq),
    ...conductor.chunk(),
    ...right.chunk(),
    ...left.chunk(),
  ]),
)
