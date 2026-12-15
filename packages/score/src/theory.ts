import type { Sketch, Tone } from './midi/write'

const LETTER_PC: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
}

const PC_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const

const MIN_MIDI = 21 // A0
const MAX_MIDI = 108 // C8

/** Parse a MIDI integer (21–108) or scientific pitch name ("C4", "F#3", "Bb4") into a MIDI pitch. */
export function parsePitch(input: number | string): number {
  if (typeof input === 'number') {
    if (!Number.isInteger(input) || input < MIN_MIDI || input > MAX_MIDI) {
      throw Error(
        `Pitch ${input} must be a whole number from ${MIN_MIDI} (A0) to ${MAX_MIDI} (C8).`,
      )
    }
    return input
  }
  const trimmed = String(input).trim()
  if (/^-?\d+$/.test(trimmed)) {
    return parsePitch(Number(trimmed))
  }
  const normalized = trimmed.replaceAll('♯', '#').replaceAll('♭', 'b').replaceAll('𝄪', '##')
  const match = /^([A-Ga-g])(##|bb|x|[#b]?)(-?\d+)$/.exec(normalized)
  if (!match) {
    throw Error(
      `Invalid note "${input}". Use a note name like "C4", "F#3", "Bb4" or MIDI number 21–108.`,
    )
  }
  const letter = match[1].toUpperCase()
  const acc = match[2]
  const octave = Number(match[3])
  let offset = 0
  if (acc === '#') offset = 1
  else if (acc === 'b') offset = -1
  else if (acc === '##' || acc === 'x') offset = 2
  else if (acc === 'bb') offset = -2
  const midi = (octave + 1) * 12 + LETTER_PC[letter] + offset
  if (midi < MIN_MIDI || midi > MAX_MIDI) {
    throw Error(`Note "${input}" (MIDI ${midi}) is outside the 88-key piano range (A0–C8).`)
  }
  return midi
}

/** Format a MIDI pitch (21–108) as scientific pitch notation (e.g. 60 -> "C4"). */
export function formatPitch(midi: number): string {
  const rounded = Math.round(midi)
  const pc = ((rounded % 12) + 12) % 12
  const octave = Math.floor(rounded / 12) - 1
  return `${PC_NAMES[pc]}${octave}`
}

function parsePitchClass(token: string): number {
  const normalized = token.replaceAll('♯', '#').replaceAll('♭', 'b')
  const match = /^([A-Ga-g])([#b]?)$/.exec(normalized)
  if (!match) throw Error(`Invalid pitch name "${token}".`)
  const base = LETTER_PC[match[1].toUpperCase()]
  const acc = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0
  return (base + acc + 12) % 12
}

export interface ChordOptions {
  /** Base octave for the right-hand chord voicing (2–6). Default 4. */
  octave?: number
  /** Chord inversion (0 = root position, 1 = first, 2 = second, 3 = third). Default 0. */
  inversion?: number
  /** Include a left-hand bass note (root or slash bass). Default true. */
  bass?: boolean
}

export interface VoicedChord {
  symbol: string
  /** Right-hand MIDI pitches (staff 0), low to high. */
  right: number[]
  /** Left-hand MIDI pitches (staff 1), low to high. */
  left: number[]
  /** All MIDI pitches sorted low to high. */
  pitches: number[]
  /** Note names for all voiced pitches, low to high. */
  names: string[]
}

function parseChordIntervals(rawSpec: string, originalSymbol: string): number[] {
  // Normalize unicode symbols and strip optional parentheses around alterations.
  let rest = rawSpec
    .trim()
    .replaceAll('♯', '#')
    .replaceAll('♭', 'b')
    .replaceAll('Δ', 'maj')
    .replaceAll('°', 'dim')
    .replace(/ø7?/g, 'm7b5')
    .replace(/[()]/g, '')

  // Base quality + primary extension.
  let intervals: number[]
  const take = (re: RegExp): string | undefined => {
    const m = re.exec(rest)
    if (!m) return undefined
    rest = rest.slice(m[0].length)
    return m[0]
  }

  // Handle 6/9 first since "/" also denotes slash bass (which has already been stripped).
  if (take(/^(?:m|min|-)(?:6\/9|69)/)) {
    intervals = [0, 3, 7, 9, 14]
  } else if (take(/^(?:[Mm]aj|M)?(?:6\/9|69)/)) {
    intervals = [0, 4, 7, 9, 14]
  } else if (take(/^(?:m|min|-)(?:[Mm]aj|M)13/)) {
    intervals = [0, 3, 11, 14, 21]
  } else if (take(/^(?:m|min|-)(?:[Mm]aj|M)9/)) {
    intervals = [0, 3, 7, 11, 14]
  } else if (take(/^(?:m|min|-)(?:[Mm]aj|M)7/)) {
    intervals = [0, 3, 7, 11]
  } else if (take(/^(?:[Mm]aj|M)13/)) {
    intervals = [0, 4, 11, 14, 21]
  } else if (take(/^(?:[Mm]aj|M)11/)) {
    intervals = [0, 4, 11, 14, 17]
  } else if (take(/^(?:[Mm]aj|M)9/)) {
    intervals = [0, 4, 7, 11, 14]
  } else if (take(/^(?:[Mm]aj|M)7/)) {
    intervals = [0, 4, 7, 11]
  } else if (take(/^(?:m|min|-)13/)) {
    intervals = [0, 3, 10, 14, 21]
  } else if (take(/^(?:m|min|-)11/)) {
    intervals = [0, 3, 10, 14, 17]
  } else if (take(/^(?:m|min|-)9/)) {
    intervals = [0, 3, 7, 10, 14]
  } else if (take(/^(?:m|min|-)7/)) {
    intervals = [0, 3, 7, 10]
  } else if (take(/^(?:m|min|-)6/)) {
    intervals = [0, 3, 7, 9]
  } else if (take(/^dim7/)) {
    intervals = [0, 3, 6, 9]
  } else if (take(/^dim/)) {
    intervals = [0, 3, 6]
  } else if (take(/^(?:aug|\+)(?:[Mm]aj|M)7/)) {
    intervals = [0, 4, 8, 11]
  } else if (take(/^(?:aug|\+)7/)) {
    intervals = [0, 4, 8, 10]
  } else if (take(/^(?:aug|\+)/)) {
    intervals = [0, 4, 8]
  } else if (take(/^13/)) {
    intervals = [0, 4, 10, 14, 21]
  } else if (take(/^11/)) {
    intervals = [0, 5, 7, 10, 14]
  } else if (take(/^9/)) {
    intervals = [0, 4, 7, 10, 14]
  } else if (take(/^7alt/)) {
    intervals = [0, 4, 8, 10, 13]
  } else if (take(/^7/)) {
    intervals = [0, 4, 7, 10]
  } else if (take(/^6/)) {
    intervals = [0, 4, 7, 9]
  } else if (take(/^5/)) {
    intervals = [0, 7]
  } else if (take(/^(?:m|min|-)/)) {
    intervals = [0, 3, 7]
  } else if (take(/^(?:[Mm]aj|M)/)) {
    intervals = [0, 4, 7]
  } else {
    intervals = [0, 4, 7]
  }

  const set = new Set(intervals)

  // Parse trailing modifiers & alterations (sus2, sus4, b5, #5, b9, #9, #11, b13, add9, no5...).
  while (rest.length > 0) {
    if (take(/^sus4|^sus(?![2])/)) {
      set.delete(3)
      set.delete(4)
      set.add(5)
    } else if (take(/^sus2/)) {
      set.delete(3)
      set.delete(4)
      set.add(2)
    } else if (take(/^b5|^-5/)) {
      set.delete(7)
      set.add(6)
    } else if (take(/^#5|^\+5|^\+/)) {
      set.delete(7)
      set.add(8)
    } else if (take(/^b9|^-9/)) {
      set.delete(14)
      set.add(13)
    } else if (take(/^#9|^\+9/)) {
      set.delete(14)
      set.add(15)
    } else if (take(/^#11|^\+11/)) {
      set.delete(17)
      set.add(18)
    } else if (take(/^b13|^-13/)) {
      set.delete(21)
      set.add(20)
    } else if (take(/^add9/)) {
      set.add(14)
    } else if (take(/^add2/)) {
      set.add(2)
    } else if (take(/^add11/)) {
      set.add(17)
    } else if (take(/^add4/)) {
      set.add(5)
    } else if (take(/^add13|^add6/)) {
      set.add(9)
    } else if (take(/^no5|^omit5/)) {
      set.delete(7)
    } else if (take(/^no3|^omit3/)) {
      set.delete(3)
      set.delete(4)
    } else if (take(/^alt/)) {
      set.delete(7)
      set.add(8)
      set.delete(14)
      set.add(13)
    } else if (take(/^[,\s]+/)) {
      // Allow separators like "C7 b9"
    } else {
      throw Error(
        `Unknown chord symbol "${originalSymbol}". Examples: C, Am, Dm7, G7, Cmaj7, F#m7b5, C/E.`,
      )
    }
  }

  return [...set].sort((a, b) => a - b)
}

/** Parse a standard chord symbol (e.g. "Cmaj7", "F#m7b5", "C/E", "G7b9") into two-hand piano pitches. */
export function parseChord(symbol: string, options: ChordOptions = {}): VoicedChord {
  const cleaned = String(symbol).trim()
  if (!cleaned) throw Error('Chord symbol cannot be empty. Examples: C, Am, Dm7, G7, Cmaj7, C/E.')

  const octave = options.octave == null ? 4 : Math.round(options.octave)
  if (!Number.isInteger(octave) || octave < 2 || octave > 6) {
    throw Error('`octave` must be a whole number from 2 to 6.')
  }
  const inversion = options.inversion == null ? 0 : Math.round(options.inversion)
  if (!Number.isInteger(inversion) || inversion < 0 || inversion > 4) {
    throw Error('`inversion` must be a whole number from 0 to 4.')
  }

  // Split optional slash bass note (careful not to split "6/9").
  let body = cleaned
  let slashBassPc: number | undefined
  const slashMatch = /^(.+?)\/([A-Ga-g][#♯b♭]?)$/.exec(cleaned)
  if (slashMatch) {
    body = slashMatch[1].trim()
    slashBassPc = parsePitchClass(slashMatch[2])
  }

  const rootMatch = /^([A-Ga-g][#♯b♭]?)(.*)$/.exec(body)
  if (!rootMatch) {
    throw Error(
      `Unknown chord symbol "${cleaned}". Start with a note letter A–G, for example "Cmaj7" or "F#m".`,
    )
  }
  const rootPc = parsePitchClass(rootMatch[1])
  const intervals = parseChordIntervals(rootMatch[2], cleaned)

  // Build right-hand voicing around `octave`.
  let base = (octave + 1) * 12 + rootPc
  // Keep voicings centred comfortably near middle C so high roots like B4 don't leap excessively.
  let right = intervals.map((semi) => base + semi)

  // Apply inversion by rotating the lowest chord tone up an octave.
  for (let i = 0; i < inversion; i++) {
    const low = right.shift()
    if (low == null) break
    let lifted = low + 12
    while (lifted <= right[right.length - 1]) lifted += 12
    right.push(lifted)
  }

  // Keep right-hand voicing strictly within piano range (and ≤ 5 notes for realistic 5-finger play).
  while (right[right.length - 1] > MAX_MIDI) right = right.map((p) => p - 12)
  while (right[0] < MIN_MIDI) right = right.map((p) => p + 12)
  if (right.length > 5) {
    // Drop the perfect 5th if present; otherwise keep outer tones + color tones.
    const fifthPc = (rootPc + 7) % 12
    const idx = right.findIndex((p, i) => i > 0 && p % 12 === fifthPc)
    if (idx >= 0) right.splice(idx, 1)
    else right.splice(1, right.length - 5)
  }

  // Optional left-hand bass note (root or slash bass) placed cleanly below the right hand.
  const includeBass = options.bass !== false || slashBassPc !== undefined
  const left: number[] = []
  if (includeBass) {
    const bassPc = slashBassPc ?? rootPc
    let bassMidi = octave * 12 + bassPc // One octave below `octave`
    while (bassMidi > right[0] - 5) bassMidi -= 12
    while (bassMidi < 28) bassMidi += 12 // Avoid overly muddy sub-contrabass unless forced
    if (bassMidi >= MIN_MIDI && bassMidi < right[0]) {
      left.push(bassMidi)
    }
  }

  const pitches = [...left, ...right].sort((a, b) => a - b)
  return {
    symbol: cleaned,
    right,
    left,
    pitches,
    names: pitches.map(formatPitch),
  }
}

export const DEFAULT_LEAD_IN = 1.25

export type NotePlayStyle = 'sequence' | 'chord' | 'arpeggio'

export interface NotesSketchOptions {
  pitches: number[]
  style?: NotePlayStyle
  duration?: number
  step?: number
  velocity?: number
  sustain?: boolean
  hand?: 'left' | 'right'
  /** Natural silence before the first note so the hands glide smoothly onto the keys. Default 1.25 s. */
  leadIn?: number
  title?: string
}

/** Build a playable Sketch (tones + pedals) for individual notes, a melody, a chord, or an arpeggio. */
export function buildNotesSketch(options: NotesSketchOptions): Sketch {
  const { pitches } = options
  if (!pitches.length) throw Error('Provide at least one note to play.')
  const style: NotePlayStyle = options.style ?? 'sequence'
  const velocity = options.velocity ?? 0.72
  const duration = options.duration ?? (style === 'sequence' ? 0.55 : 2.0)
  const step = options.step ?? (style === 'arpeggio' ? 0.1 : 0.4)
  const sustain = options.sustain ?? style === 'arpeggio'
  const leadIn = Math.max(0, options.leadIn ?? DEFAULT_LEAD_IN)

  const tones: Tone[] = []
  const span = Math.max(...pitches) - Math.min(...pitches)
  const splitHands = !options.hand && span > 12

  const pickStaff = (pitch: number): number | undefined => {
    if (options.hand) return options.hand === 'left' ? 1 : 0
    if (splitHands) return pitch < 60 ? 1 : 0
    return undefined
  }

  let endTime = leadIn
  if (style === 'chord') {
    for (const pitch of pitches) {
      const staff = pickStaff(pitch)
      tones.push({ pitch, time: leadIn, duration, velocity, ...(staff != null ? { staff } : {}) })
    }
    endTime = leadIn + duration
  } else if (style === 'arpeggio') {
    const total = Math.max(duration, (pitches.length - 1) * step + 0.8)
    for (const [i, pitch] of pitches.entries()) {
      const start = leadIn + i * step
      const hold = Math.max(0.25, leadIn + total - start)
      const staff = pickStaff(pitch)
      tones.push({
        pitch,
        time: start,
        duration: hold,
        velocity,
        ...(staff != null ? { staff } : {}),
      })
    }
    endTime = leadIn + total
  } else {
    for (const [i, pitch] of pitches.entries()) {
      const start = leadIn + i * step
      const staff = pickStaff(pitch)
      tones.push({ pitch, time: start, duration, velocity, ...(staff != null ? { staff } : {}) })
      endTime = Math.max(endTime, start + duration)
    }
  }

  const pedals = sustain
    ? [{ time: leadIn + 0.02, duration: Math.max(0.1, endTime - leadIn - 0.02) }]
    : []
  const names = pitches.map(formatPitch)
  const defaultTitle =
    names.length <= 5 ? names.join(' ') : `${names.slice(0, 4).join(' ')}… (${names.length} notes)`
  return {
    title: options.title?.trim() || defaultTitle,
    tones,
    pedals,
  }
}

export type ChordPlayStyle = 'block' | 'arpeggio' | 'broken'

export interface ChordSketchOptions {
  chords: VoicedChord[]
  style?: ChordPlayStyle
  duration?: number
  velocity?: number
  sustain?: boolean
  /** Natural silence before the first chord so the hands glide smoothly onto the keys. Default 1.25 s. */
  leadIn?: number
  title?: string
}

/** Build a playable two-hand Sketch (with clean re-pedaling) for one chord or a chord progression. */
export function buildChordSketch(options: ChordSketchOptions): Sketch {
  const { chords } = options
  if (!chords.length) throw Error('Provide at least one chord to play.')
  const style: ChordPlayStyle = options.style ?? 'block'
  const duration = options.duration ?? (chords.length === 1 ? 2.2 : 1.6)
  const velocity = options.velocity ?? 0.72
  const sustain = options.sustain !== false
  const leadIn = Math.max(0, options.leadIn ?? DEFAULT_LEAD_IN)

  const tones: Tone[] = []
  const pedals: { time: number; duration: number }[] = []

  for (const [index, chord] of chords.entries()) {
    const start = leadIn + index * duration
    const isLast = index === chords.length - 1
    // Slight breathing gap before the next chord so repeated keys re-strike cleanly.
    const slotHold = isLast ? duration : Math.max(0.15, duration - 0.06)

    if (style === 'arpeggio') {
      const all = [
        ...chord.left.map((pitch) => ({ pitch, staff: 1 })),
        ...chord.right.map((pitch) => ({ pitch, staff: 0 })),
      ]
      const spread = Math.min(0.11, (slotHold * 0.45) / Math.max(1, all.length))
      for (const [i, note] of all.entries()) {
        const t = start + i * spread
        const hold = Math.max(0.2, start + slotHold - t)
        const v = Math.min(1, velocity * (i === all.length - 1 ? 1.04 : 0.94))
        tones.push({ pitch: note.pitch, time: t, duration: hold, velocity: v, staff: note.staff })
      }
    } else if (style === 'broken') {
      // Musical broken-chord pattern: bass on beat 1, right hand rolling across the bar.
      const step = slotHold / 4
      for (const pitch of chord.left) {
        tones.push({ pitch, time: start, duration: slotHold, velocity: velocity * 0.92, staff: 1 })
      }
      const rh = chord.right
      if (rh.length === 1) {
        tones.push({
          pitch: rh[0],
          time: start + step,
          duration: slotHold - step,
          velocity,
          staff: 0,
        })
      } else {
        const order = [0, 1, rh.length - 1, Math.max(0, rh.length - 2)]
        for (let i = 0; i < 4; i++) {
          const pitch = rh[order[i] % rh.length]
          const t = start + i * step
          tones.push({
            pitch,
            time: t,
            duration: Math.max(0.12, step * 1.15),
            velocity: velocity * (i === 0 ? 0.95 : 0.86),
            staff: 0,
          })
        }
      }
    } else {
      for (const pitch of chord.left) {
        tones.push({ pitch, time: start, duration: slotHold, velocity: velocity * 0.92, staff: 1 })
      }
      for (const pitch of chord.right) {
        tones.push({ pitch, time: start, duration: slotHold, velocity, staff: 0 })
      }
    }

    if (sustain) {
      // Depress slightly after onset and lift right before next chord for clean harmonic transitions.
      const pedalDown = start + 0.02
      const pedalDur = Math.max(0.1, (isLast ? duration : duration - 0.05) - 0.02)
      pedals.push({ time: pedalDown, duration: pedalDur })
    }
  }

  const symbols = chords.map((c) => c.symbol)
  const defaultTitle =
    symbols.length <= 5 ? symbols.join(' – ') : `${symbols.slice(0, 4).join(' – ')}…`
  return {
    title: options.title?.trim() || defaultTitle,
    tones,
    pedals,
  }
}
