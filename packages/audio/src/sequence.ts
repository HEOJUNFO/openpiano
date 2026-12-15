import type { Note, Pedal, Score } from '@openpiano/score'

/** Event positions use the score clock. Sound lengths use the audio clock. */
export interface Sound {
  time: number
  sample: string
  speed: number
  level: number
  /** Start and length of a segment in the source recording. */
  offset: number
  length: number
  /** When a damper touches the string, in score seconds. */
  release: number
  /** Time for the damped string to lose 60 dB, in real seconds. */
  decay: number
}

// Center pitches run from A0 through C8 in minor thirds. This correction
// uses the retuned sample map and retains a small amount of octave stretch.
const tuning = [
  10, 13, 11, -3, -9, -9, -11, -7, -4, 0, -6, -3, -3, -6, -3, 0, -4, -8, -8, -5, -7, -8, -12, -13,
  -12, -17, -17, -27, -38, -38,
]

function layer(v: number) {
  if (v < 37) return 2
  if (v < 53) return 5
  if (v < 72) return 8
  if (v < 96) return 11
  if (v < 116) return 14
  return 16
}

function noteSound(note: Note, release: number, repeated: boolean): Sound {
  const { pitch, time, velocity } = note
  const root = Math.round(pitch / 3) * 3
  const cents = tuning[(root - 21) / 3] * 0.87
  // There are no dampers in the highest register.
  const decay = repeated ? 0.13 : pitch >= 89 ? 3.6 : 0.16 + 0.43 * ((89 - pitch) / 68) ** 1.6
  return {
    time,
    sample: `${root}-${layer(Math.round(velocity * 127))}`,
    speed: 2 ** ((pitch - root + cents / 100) / 12),
    level: 0.012 + 0.78 * velocity ** 1.45,
    offset: 0,
    length: Infinity,
    release,
    decay,
  }
}

function mechanical(time: number, offset: number, length: number, level: number): Sound {
  return { time, sample: 'mechanics', speed: 1, level, offset, length, release: Infinity, decay: 0 }
}

function dampAt(pedals: Pedal[], release: number) {
  let low = 0
  let high = pedals.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (pedals[mid].time <= release) low = mid + 1
    else high = mid
  }
  if (!low) return release
  const pedal = pedals[low - 1]
  return Math.max(release, pedal.time + pedal.duration)
}

export function sequence(score: Score): Sound[] {
  const timeline: Sound[] = []
  const pedals = Array.from({ length: 16 }, () => [] as Pedal[])
  // The piano has a single physical pedal even in a file with two staves.
  let down = -1
  let change = 0
  for (const pedal of score.pedals) {
    pedals[pedal.channel].push(pedal)
    if (pedal.time > down + 0.003) {
      if (down >= 0) timeline.push(mechanical(down, 47 + 1.5 * (change % 2), 1.49, 0.033))
      timeline.push(mechanical(pedal.time, 44 + 1.5 * (change % 2), 1.49, 0.018))
      change++
    }
    down = Math.max(down, pedal.time + pedal.duration)
  }
  if (down >= 0) timeline.push(mechanical(down, 47 + 1.5 * (change % 2), 1.49, 0.033))

  const next = new Float64Array(128).fill(Infinity)
  for (let i = score.notes.length - 1; i >= 0; i--) {
    const note = score.notes[i]
    const { pitch, time, duration, velocity } = note
    const again = next[pitch]
    const lift = Math.min(time + duration, again)
    const damp = dampAt(pedals[note.channel], lift)
    timeline.push(noteSound(note, Math.min(damp, again), again <= damp))
    timeline.push(mechanical(lift, (pitch - 21) * 0.5, 0.49, 0.018 * Math.sqrt(velocity)))
    next[pitch] = time
  }
  return timeline.sort((a, b) => a.time - b.time)
}
