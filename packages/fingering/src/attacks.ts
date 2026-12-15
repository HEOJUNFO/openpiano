import type { Hand, Note } from '@openpiano/score'
import { canPlay, handSpan, x } from './reach'

export interface Attack {
  time: number
  notes: Note[]
  /** Each value is a possible count of notes for the left hand. */
  splits: number[]
}

export function byTime(a: Note, b: Note): number {
  return a.time - b.time || a.pitch - b.pitch || a.id - b.id
}

function splits(notes: Note[]): number[] {
  const options: number[] = []
  for (let i = Math.max(0, notes.length - 5); i <= Math.min(notes.length, 5); i++) {
    if (canPlay(notes.slice(0, i), 'left') && canPlay(notes.slice(i), 'right')) options.push(i)
  }
  return options
}

interface Selection {
  weight: number
  notes: Note[]
}

// Use only if no division of a chord fits both hands. At each possible
// division, find the best playable subset for one hand. Prioritize note count,
// then the melody and bass, then loud notes and longer notes.
function selections(notes: Note[], hand: Hand): Selection[] {
  const left = hand === 'left'
  const step = left ? 1 : -1
  const result: Selection[] = []
  const keys: Note[] = []
  const weights = notes.map(
    (note, i) =>
      100 +
      note.velocity * 2 +
      Math.min(1, note.duration) +
      (i === 0 || i === notes.length - 1 ? 6 : 0),
  )
  let best: Selection = { weight: 0, notes: [] }
  function include(index: number, weight: number): void {
    if (left) keys.unshift(notes[index])
    else keys.push(notes[index])
    if (canPlay(keys, hand)) {
      const total = weight + weights[index]
      if (total > best.weight) best = { weight: total, notes: keys.slice() }
      if (keys.length < 5) {
        for (let next = index - step; notes[next] !== undefined; next -= step) {
          const count = left ? next + 1 : notes.length - next
          if (total + Math.min(count, 5 - keys.length) * 109 <= best.weight) break
          const first = keys[left ? keys.length - 1 : 0]
          if (Math.abs(x[first.pitch] - x[notes[next].pitch]) > handSpan) break
          include(next, total)
        }
      }
    }
    if (left) keys.shift()
    else keys.pop()
  }

  result[left ? 0 : notes.length] = best
  for (let i = left ? 0 : notes.length - 1; notes[i] !== undefined; i += step) {
    include(i, 0)
    result[left ? i + 1 : i] = best
  }
  return result
}

function playableSubset(notes: Note[]): Note[] {
  const left = selections(notes, 'left')
  const right = selections(notes, 'right')
  let best = 0
  for (let i = 1; i <= notes.length; i++) {
    if (left[i].weight + right[i].weight > left[best].weight + right[best].weight) best = i
  }
  return [...left[best].notes, ...right[best].notes]
}

/** Group small timing differences without moving an onset. */
export function groupAttacks(source: readonly Note[]): Attack[] {
  const ordered = source.filter(
    (note) =>
      Number.isInteger(note.pitch) &&
      note.pitch >= 21 &&
      note.pitch <= 108 &&
      Number.isFinite(note.time) &&
      Number.isFinite(note.duration) &&
      note.duration > 0,
  )
  ordered.sort(byTime)
  const groups: Attack[] = []
  for (let i = 0; i < ordered.length;) {
    const time = ordered[i].time
    const unique = new Map<number, Note>()
    do {
      const note = ordered[i++]
      const other = unique.get(note.pitch)
      if (
        !other ||
        (note.time === other.time &&
          (note.duration > other.duration ||
            (note.duration === other.duration && note.velocity > other.velocity)))
      ) {
        unique.set(note.pitch, note)
      } else if (note.time + note.duration > other.time + other.duration) {
        // Two voices can start the same key a few milliseconds apart.
        // Keep the first attack and wait for the last voice to release it.
        unique.set(note.pitch, { ...other, duration: note.time + note.duration - other.time })
      }
      // Nakamura et al. (2020) / Hu et al. (2026): group chords within a 30 ms window
      // while keeping each note's exact recorded onset time.
    } while (i < ordered.length && ordered[i].time - time < 0.03)

    let notes = [...unique.values()].sort((a, b) => a.pitch - b.pitch)
    let options = splits(notes)
    if (options.length === 0) {
      notes = playableSubset(notes)
      options = splits(notes)
    }
    groups.push({ time, notes, splits: options })
  }
  return groups
}
