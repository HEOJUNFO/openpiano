import type { Hand, Note } from '@openpiano/score'
import type { Attack } from './attacks'
import { canPlay, handSpan, inTime, moveEffort, settled, square, x } from './reach'

interface Source {
  field: 'track' | 'channel'
  lower: number
  weight: number
}

// Treat a track as a staff only if a second track plays at the same time,
// usually in a different register. Track order and channel numbers have no side.
function staffEvidence(groups: Attack[], field: Source['field']): Source | undefined {
  const streams = new Map<number, { sum: number; count: number }>()
  for (const group of groups) {
    for (const note of group.notes) {
      const stream = streams.get(note[field]) ?? { sum: 0, count: 0 }
      stream.sum += note.pitch
      stream.count++
      streams.set(note[field], stream)
    }
    if (streams.size > 2) return
  }
  if (streams.size !== 2) return

  const [[lower, bass], [, treble]] = [...streams].sort(
    (a, b) => a[1].sum / a[1].count - b[1].sum / b[1].count,
  )
  const separation = treble.sum / treble.count - bass.sum / bass.count
  if (separation < 2) return

  let pairs = 0
  let order = 0
  let low: Note | undefined
  let high: Note | undefined
  for (const group of groups) {
    for (const note of group.notes) {
      if (note[field] === lower) low = note
      else high = note
      if (low && high && Math.abs(low.time - high.time) < 0.3) {
        pairs++
        order += Math.sign(high.pitch - low.pitch)
      }
    }
  }
  if (pairs === 0 || order / pairs < 0.55) return
  const overlap = Math.min(1, pairs / Math.min(bass.count, treble.count))
  const weight = Math.min(4, 1.3 + separation * 0.24) * (order / pairs) * Math.sqrt(overlap)
  return { field, lower, weight }
}

export interface Part {
  time: number
  notes: Note[]
}

interface Position extends Part {
  id: string
  held: Note[]
  low: number
  high: number
  center: number
  cost: number
  /** The first and the last key-down time of the notes. An attack can take 0.018 s. */
  first: number
  last: number
}

function position(
  id: number,
  time: number,
  notes: Note[],
  hand: Hand,
  staff?: Source,
): Position | undefined {
  if (!notes.length) return
  const low = x[notes[0].pitch]
  const high = x[notes[notes.length - 1].pitch]
  let cost = Math.max(0, high - low - 5) * 0.12
  for (const note of notes) {
    const distance = hand === 'left' ? note.pitch - 59.5 : 59.5 - note.pitch
    // Gentle preference near middle C; steeper penalty far into the opposite extreme register
    // so the left hand does not wander into octave 6-7 unless genuinely needed.
    if (distance > 0) {
      const mild = Math.min(0.7, distance * 0.037)
      const extreme = Math.max(0, distance - 14) * 0.14
      cost += mild + extreme
    }
    if (staff && (note[staff.field] === staff.lower) !== (hand === 'left')) cost += staff.weight
  }
  const times = notes.map((note) => note.time)
  return {
    time,
    notes,
    held: notes,
    id: String(id),
    low,
    high,
    center: (low + high) / 2,
    cost,
    first: Math.min(...times),
    last: Math.max(...times),
  }
}

interface Division {
  left?: Position
  right?: Position
  cost: number
}

// The cost of a note that no hand plays. It is larger than the cost of a move that a hand can do.
const skip = 50
const skipLimit = skip + 13

// The bass, the melody, a loud note and a long note are the last notes to leave out.
function skipCost(note: Note, outer: boolean): number {
  return skip + 4 * note.velocity + 3 * Math.min(1, note.duration) + (outer ? 6 : 0)
}

function divisions(group: Attack, id: number, staff?: Source): Division[] {
  const { notes, time } = group
  const count = notes.length
  const pair = (left?: Position, right?: Position): number => {
    let cost = (left?.cost ?? 0) + (right?.cost ?? 0)
    if (left && right) {
      const gap = right.low - left.high
      cost += 0.55 + 0.47 * Math.max(0, 4 - gap)
    }
    return cost
  }
  // The left hand plays the lowest notes and the right hand plays the highest notes.
  const lefts: (Position | undefined)[] = []
  const rights: (Position | undefined)[] = []
  for (let n = 1; n <= count && n <= 5; n++) {
    const low = notes.slice(0, n)
    if (canPlay(low, 'left')) lefts[n] = position(id * 16 + n, time, low, 'left', staff)
    const high = notes.slice(count - n)
    if (canPlay(high, 'right'))
      rights[n] = position(id * 16 + count - n, time, high, 'right', staff)
  }
  const result: Division[] = group.splits.map((split) => {
    const left = lefts[split]
    const right = rights[count - split]
    return { left, right, cost: pair(left, right) }
  })
  // A hand that is far away cannot come in time. Thus each division also has a form in which
  // no hand plays the notes in the middle, or the part of one hand, or all the notes.
  const skips = notes.map((note, i) => skipCost(note, i === 0 || i === count - 1))
  for (let low = 0; low < count && low <= 5; low++) {
    if (low && !lefts[low]) continue
    for (let high = 0; low + high < count && high <= 5; high++) {
      if (high && !rights[high]) continue
      let cost = pair(lefts[low], rights[high])
      for (let i = low; i < count - high; i++) cost += skips[i]
      result.push({ left: lefts[low], right: rights[high], cost })
    }
  }
  return result
}

interface Path {
  division: Division
  cost: number
  prev?: Path
  left?: Position
  right?: Position
}

function motion(last: Position | undefined, current: Position): number {
  if (!last) return 0
  const dt = current.time - last.time
  const move = Math.abs(current.center - last.center)
  const gap = Math.max(0, current.low - last.high, last.low - current.high)
  // Kalman-style variance growth: tight tracking on rapid notes, freeing the hand after silence.
  const urgency = dt > 1.5 ? 0 : Math.min(2.6, 0.25 / Math.max(0.06, dt))
  const span = Math.max(last.high, current.high) - Math.min(last.low, current.low)
  let cost =
    urgency * (0.055 * move + 0.08 * Math.max(0, gap - 3) + 0.095 * square(Math.max(0, move - 5))) +
    moveEffort(span, Math.max(0, current.first - last.last))

  // A pianist can replace a short overlap with a small lift. Avoid cutting
  // a held bass note just to play the start of another voice.
  for (const prior of last.held) {
    const overlap = prior.time + prior.duration - current.time
    if (overlap < 0.025 || current.notes.some((n) => n.pitch === prior.pitch)) continue
    const reach = Math.max(current.high - x[prior.pitch], x[prior.pitch] - current.low)
    if (reach > handSpan || current.notes.length === 5) cost += Math.min(3, overlap * 7)
    else if (reach > 5) cost += (reach - 5) * Math.min(0.37, overlap)
  }
  return cost
}

// Compare with each attack of the hand in the last moments, not only with the last one.
// A rolled chord can put three attacks of one hand in 0.05 s.
function outOfReach(path: Path, hand: Hand, current: Position): boolean {
  for (let step: Path | undefined = path; step; step = step.prev) {
    const part = step.division[hand]
    if (!part) continue
    const dt = current.first - part.last
    if (dt > settled) break
    const span = Math.max(part.high, current.high) - Math.min(part.low, current.low)
    if (!inTime(span, dt)) return true
  }
  return false
}

/** A hand that plays notes it cannot reach is worse than a hand that does not play them. */
const impossible = (part: Position) => 30 + skipLimit * part.notes.length

// A hand can keep a key down through several changes in the other voice.
// The five fingers limit the number of notes in each history.
function carry(last: Position | undefined, next: Position | undefined): Position | undefined {
  if (!last || !next) return next ?? last
  let result = next
  for (const note of last.held) {
    if (result.held.length === 5) break
    if (note.time + note.duration <= next.time + 0.025) continue
    if (
      result.held.some(
        (n) => n.pitch === note.pitch || Math.abs(x[n.pitch] - x[note.pitch]) > handSpan,
      )
    )
      continue
    if (result === next) result = { ...next, held: next.notes.slice() }
    result.held.push(note)
    result.id += `,${note.id}`
  }
  return result
}

function changeHands(last: Position | undefined, other: Position, current: Position): number {
  const delay = current.time - other.time
  if (delay > 0.85) return 0
  const gap = Math.abs(current.center - other.center)
  const legato = Math.min(1, (0.85 - delay) * 2)
  // If the hands alternate, prefer the one which is already over the note.
  const nearby =
    last && current.time - last.time < 0.8 && Math.abs(current.center - last.center) + 0.5 < gap
  return legato * (nearby ? 0.24 : 0.45 + 0.48 * Math.max(0, 5.5 - gap))
}

function interference(other: Position | undefined, current: Position, hand: Hand): number {
  if (!other) return 0
  let cost = 0
  for (const note of other.held) {
    const gap = hand === 'left' ? x[note.pitch] - current.high : current.low - x[note.pitch]
    const overlap = note.time + note.duration - current.time
    const time = current.time - note.time
    const near = Math.min(1, Math.max(0, 1 - time / 0.55, overlap * 5))
    // Soft crossing penalty (Hadjakos / Research Doc #8): strongly discourage gratuitous
    // overlaps while still allowing genuine hand crossings when musically necessary.
    if (gap <= 0) cost += near * (4.2 - gap * 1.1)
    else if (gap < 2.2) cost += near * (2.2 - gap) * 0.55
  }
  return cost
}

function transition(last: Path, current: Division): number {
  let cost = last.cost + current.cost
  const { left, right } = current
  if (!left && !right) return cost
  if (last.left && last.right) {
    const age = (left ?? right!).time - Math.min(last.left.time, last.right.time)
    const active = Math.min(1, Math.max(0, 1.8 - age))
    if (left && right) cost -= 0.55 * active
    else {
      const part = left ?? right!
      if (
        part.high - part.low >= 4 &&
        Math.abs(part.low - last.left.high) < 4.1 &&
        Math.abs(part.high - last.right.low) < 4.1
      ) {
        cost += 0.55 * active
      }
    }
  }
  if (left) {
    cost += motion(last.left, left)
    if (outOfReach(last, 'left', left)) cost += impossible(left)
    if (!right) {
      cost += interference(last.right, left, 'left')
      if (last.division.right && !last.division.left)
        cost += changeHands(last.left, last.division.right, left)
    }
  }
  if (right) {
    cost += motion(last.right, right)
    if (outOfReach(last, 'right', right)) cost += impossible(right)
    if (!left) {
      cost += interference(last.left, right, 'right')
      if (last.division.left && !last.division.right)
        cost += changeHands(last.right, last.division.left, right)
    }
  }
  return cost
}

/** Trace both hands through the score before choosing individual fingers. */
export function distribute(groups: Attack[]): Record<Hand, Part[]> {
  const track = staffEvidence(groups, 'track')
  const channel = staffEvidence(groups, 'channel')
  const staff = (track?.weight ?? 0) >= (channel?.weight ?? 0) ? track : channel
  const root: Path = { division: { cost: 0 }, cost: 0 }
  let paths = [root]
  for (let i = 0; i < groups.length; i++) {
    // Histories with the same two hand positions have the same future costs.
    const next = new Map<string, Path>()
    for (const division of divisions(groups[i], i, staff)) {
      for (const prev of paths) {
        const cost = transition(prev, division)
        const left = carry(prev.left, division.left)
        const right = carry(prev.right, division.right)
        const key = `${left?.id}/${right?.id}`
        if ((next.get(key)?.cost ?? Infinity) > cost)
          next.set(key, { division, cost, prev, left, right })
      }
    }
    paths = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, 24)
  }
  const left: Part[] = []
  const right: Part[] = []
  for (let path = paths[0]; path.prev; path = path.prev) {
    if (path.division.left) left.push(path.division.left)
    if (path.division.right) right.push(path.division.right)
  }
  return { left: left.reverse(), right: right.reverse() }
}
