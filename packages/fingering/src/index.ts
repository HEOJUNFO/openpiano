import type { Note, Pedal, PlayedNote } from '@openpiano/score'
import { byTime, groupAttacks } from './attacks'
import { distribute } from './hands'
import { assign } from './fingers'
import { prepareReleases } from './release'
import { rollChords } from './roll'

export {
  createHandProfile,
  DEFAULT_MOVE_MODEL,
  defaultHand,
  HAND_PRESETS,
} from './reach'
export type {
  FingerPair,
  HandProfile,
  MoveModel,
  PairLimits,
  SpanTiers,
} from './reach'

export interface Performance {
  notes: PlayedNote[]
  /** Unisons, notes outside the keyboard and notes that no hand can reach, or reach in time. */
  unplayed: Note[]
}

export function planPerformance(
  notes: readonly Note[],
  pedals?: readonly Pedal[],
): Performance {
  const parts = distribute(groupAttacks(notes))
  rollChords(parts, notes)
  const { left, right } = parts
  const played = assign('left', left, right)
    .concat(assign('right', right, left))
    .sort(byTime)
  prepareReleases(played, pedals)
  const ids = new Set(played.map((note) => note.id))
  return { notes: played, unplayed: notes.filter((note) => !ids.has(note.id)) }
}

export function planFingering(
  notes: readonly Note[],
  pedals?: readonly Pedal[],
): PlayedNote[] {
  return planPerformance(notes, pedals).notes
}
