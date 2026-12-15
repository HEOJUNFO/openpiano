import {
  buildChordSketch,
  buildNotesSketch,
  formatPitch,
  parseAbc,
  parseChord,
  parsePitch,
  searchPieces,
  writeMidi,
} from '@openpiano/score'
import type { ChordPlayStyle, NotePlayStyle, Piece, Tone } from '@openpiano/score'

export const CAMERA_VIEWS = ['auto', 'treble', 'bass', 'touch', 'level', 'intimate', 'pov'] as const

export type CameraView = (typeof CAMERA_VIEWS)[number]

const CAMERA_ALIASES: Record<string, CameraView> = {
  auto: 'auto',
  film: 'auto',
  treble: 'treble',
  bass: 'bass',
  touch: 'touch',
  key_level: 'touch',
  'key level': 'touch',
  level: 'level',
  action: 'level',
  intimate: 'intimate',
  overhead: 'intimate',
  pov: 'pov',
  first_person: 'pov',
  'first person': 'pov',
}

export interface LoadReport {
  /** The fault text when the score did not load. */
  error?: string
  warnings: string[]
}

export interface PlayerState {
  title: string
  composer: string
  /** The length of the score in seconds. */
  duration: number
  /** The play position in seconds. */
  position: number
  playing: boolean
  /** The number of notes in the score. */
  notes: number
  camera?: CameraView
  speed?: number
  volume?: number
  hands?: boolean
  cinema?: boolean
}

export interface PlayerConfig {
  camera?: CameraView
  speed?: number
  volume?: number
  muted?: boolean
  hands?: boolean
  cinema?: boolean
}

/** What the agent tools need from the player. The page gives this object. */
export interface PlayerPort {
  pieces: readonly Piece[]
  /** Load a MIDI file or a piece of the library. `composer` is the name for a file. */
  load(source: File | Piece, composer?: string): Promise<LoadReport>
  /** Start the play. The result is false when the browser holds the sound until the user acts. */
  play(): Promise<boolean>
  pause(): void
  seek(seconds: number): void
  configure?(config: PlayerConfig): void
  state(): PlayerState
}

export type ToolResult = Record<string, unknown> & { ok: boolean }

export interface ToolDefinition {
  name: string
  title: string
  description: string
  /** A JSON Schema for the input. */
  inputSchema: Record<string, unknown>
  /** True when the tool only reads the state of the player. */
  readOnly: boolean
}

export interface AgentTool extends ToolDefinition {
  /** A fault is a result with `ok: false`, because a browser hides the text of a thrown error. */
  run(input: Record<string, unknown>): Promise<ToolResult>
}

const HELD =
  'The browser holds the sound until the user clicks the page. ' +
  'Ask the user to select the Play button.'
const fail = (error: string): ToolResult => ({ ok: false, error })
const message = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback
const round = (value: number) => Math.round(value * 10) / 10

function normalizeVelocity(raw: unknown, fallback: number): number | string {
  if (raw == null) return fallback
  let v = Number(raw)
  if (v > 1 && v <= 127) v /= 127
  if (!(v > 0 && v <= 1)) return '`velocity` must be from 0 to 1 (or MIDI 1 to 127).'
  return v
}

/** Read the `notes` input of `play_music`. The result is the tones, or the text of the first fault. */
function readMusicNotes(input: Record<string, unknown>): Tone[] | string {
  const list = input.notes
  if (!Array.isArray(list) || !list.length) return '`notes` must be a list with one note or more.'
  if (list.length > 20000) return '`notes` can have a maximum of 20,000 notes.'
  const beats = input.unit === 'beats'
  if (input.unit != null && !beats && input.unit !== 'seconds') {
    return '`unit` must be "seconds" or "beats".'
  }
  const tempo = input.tempo == null ? 120 : Number(input.tempo)
  if (!(tempo >= 10 && tempo <= 400)) return '`tempo` must be from 10 to 400.'
  const scale = beats ? 60 / tempo : 1
  const tones: Tone[] = []
  for (const [index, item] of list.entries()) {
    const at = `notes[${index}]`
    if (!item || typeof item !== 'object') return `${at} must be an object.`
    const note = item as Record<string, unknown>
    let pitch: number
    if (typeof note.pitch === 'string') {
      try {
        pitch = parsePitch(note.pitch)
      } catch (err) {
        return `${at}.pitch: ${message(err, 'invalid pitch.')}`
      }
    } else {
      pitch = Number(note.pitch)
      if (!Number.isInteger(pitch) || pitch < 21 || pitch > 108) {
        return `${at}.pitch must be a whole number from 21 to 108. Middle C is 60.`
      }
    }
    const time = Number(note.time)
    const duration = Number(note.duration)
    let velocity = note.velocity == null ? 0.7 : Number(note.velocity)
    if (!(time >= 0) || !Number.isFinite(time) || time * scale > MAX_TIMELINE_SECONDS) {
      return `${at}.time must be 0 or more and within range.`
    }
    if (
      !(duration > 0) ||
      !Number.isFinite(duration) ||
      (time + duration) * scale > MAX_TIMELINE_SECONDS
    ) {
      return `${at}.duration must be more than 0 and within range.`
    }
    // Many writers send the MIDI range from 1 to 127.
    if (velocity > 1 && velocity <= 127) velocity /= 127
    if (!(velocity > 0 && velocity <= 1)) return `${at}.velocity must be from 0 to 1.`
    if (note.hand != null && note.hand !== 'left' && note.hand !== 'right') {
      return `${at}.hand must be "left" or "right".`
    }
    const tone: Tone = { pitch, time: time * scale, duration: duration * scale, velocity }
    if (note.hand) tone.staff = note.hand === 'left' ? 1 : 0
    tones.push(tone)
  }
  return tones
}

const MAX_PEDALS = 20000
const MAX_MIDI_BASE64_CHARS = 20_000_000
const MAX_TIMELINE_SECONDS = 268_000

function readMusicPedals(
  input: Record<string, unknown>,
): { time: number; duration: number }[] | string {
  if (input.pedals == null) return []
  if (!Array.isArray(input.pedals)) return '`pedals` must be a list of { time, duration } objects.'
  if (input.pedals.length > MAX_PEDALS) {
    return `\`pedals\` can have a maximum of ${MAX_PEDALS.toLocaleString()} entries.`
  }
  const beats = input.unit === 'beats'
  const tempo = input.tempo == null ? 120 : Number(input.tempo)
  const scale = beats ? 60 / tempo : 1
  const out: { time: number; duration: number }[] = []
  for (const [index, item] of input.pedals.entries()) {
    if (!item || typeof item !== 'object') return `pedals[${index}] must be an object.`
    const p = item as Record<string, unknown>
    const time = Number(p.time)
    const duration = Number(p.duration)
    if (!(time >= 0) || !Number.isFinite(time) || time * scale > MAX_TIMELINE_SECONDS) {
      return `pedals[${index}].time must be a finite number within range.`
    }
    if (
      !(duration > 0) ||
      !Number.isFinite(duration) ||
      (time + duration) * scale > MAX_TIMELINE_SECONDS
    ) {
      return `pedals[${index}].duration must be more than 0 and within range.`
    }
    out.push({ time: time * scale, duration: duration * scale })
  }
  return out
}

function readMidi(text: string): Uint8Array | string {
  if (text.length > MAX_MIDI_BASE64_CHARS) {
    return '`midi_base64` exceeds the maximum allowed size.'
  }
  let bytes: Uint8Array
  try {
    const binary = atob(text.replace(/^data:[^,]*,/, '').replace(/\s+/g, ''))
    bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  } catch {
    return '`midi_base64` is not valid base64 text.'
  }
  if (bytes.length < 14 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'MThd') {
    return '`midi_base64` is not a Standard MIDI File.'
  }
  return bytes
}

const DEFINITIONS: readonly ToolDefinition[] = [
  {
    name: 'play_notes',
    title: 'Play notes',
    description:
      'Play one or more piano notes by name (for example "C4", "F#3", "Bb4") or MIDI number ' +
      '(21 to 108). Play them in sequence (melody/scale), together as a chord, or rolled as an ' +
      'arpeggio. Animated hands play the notes on the piano.',
    inputSchema: {
      type: 'object',
      properties: {
        notes: {
          type: 'array',
          description: 'Note names ("C4", "E4", "G4", "Bb3") or MIDI numbers (21-108).',
          items: {
            oneOf: [{ type: 'string' }, { type: 'integer', minimum: 21, maximum: 108 }],
          },
        },
        style: {
          type: 'string',
          enum: ['sequence', 'chord', 'arpeggio'],
          description: 'How to play the notes: sequence (default), chord, or arpeggio.',
        },
        duration: {
          type: 'number',
          description: 'Hold time of each note in seconds. Default 0.55 (sequence) or 2.0 (chord).',
        },
        step: {
          type: 'number',
          description: 'Seconds between note starts for sequence (default 0.4) or arpeggio (0.1).',
        },
        velocity: {
          type: 'number',
          description: 'Loudness from 0 to 1 (or MIDI 1 to 127). Default 0.72.',
        },
        sustain: {
          type: 'boolean',
          description: 'Hold the sustain pedal. Default true for arpeggio, false otherwise.',
        },
        hand: {
          type: 'string',
          enum: ['left', 'right'],
          description: 'Optional hand assignment. Omit for automatic two-hand split.',
        },
        title: { type: 'string', description: 'Optional title shown in the player.' },
        autoplay: {
          type: 'boolean',
          description: 'Start the play after loading. Default true.',
        },
      },
      required: ['notes'],
    },
    readOnly: false,
  },
  {
    name: 'play_chord',
    title: 'Play a chord or progression',
    description:
      'Play a named piano chord (for example "Cmaj7", "F#m7b5", "C/E", "G7b9") or a chord ' +
      'progression (for example ["Dm7", "G7", "Cmaj7"]) with two-hand pianistic voicing and ' +
      'clean sustain re-pedaling.',
    inputSchema: {
      type: 'object',
      properties: {
        chord: {
          type: 'string',
          description:
            'Single chord symbol (e.g. "Cmaj7", "Am", "C/E") or progression "Dm7 | G7 | Cmaj7".',
        },
        chords: {
          type: 'array',
          description: 'List of chord symbols to play in sequence, e.g. ["Dm7", "G7", "Cmaj7"].',
          items: { type: 'string' },
        },
        style: {
          type: 'string',
          enum: ['block', 'arpeggio', 'broken'],
          description: 'Voicing style: block (default), arpeggio (rolled), or broken pattern.',
        },
        octave: {
          type: 'integer',
          description: 'Right-hand base octave from 2 to 6. Default 4 (around middle C).',
        },
        inversion: {
          type: 'integer',
          description: 'Chord inversion: 0 root (default), 1 first, 2 second, 3 third.',
        },
        bass: {
          type: 'boolean',
          description: 'Include left-hand bass root (or slash bass note). Default true.',
        },
        duration: {
          type: 'number',
          description: 'Seconds per chord. Default 2.2 for one chord, 1.6 for progressions.',
        },
        velocity: {
          type: 'number',
          description: 'Loudness from 0 to 1 (or MIDI 1 to 127). Default 0.72.',
        },
        sustain: {
          type: 'boolean',
          description: 'Use sustain pedal with clean re-pedaling between chords. Default true.',
        },
        title: { type: 'string', description: 'Optional title shown in the player.' },
        autoplay: {
          type: 'boolean',
          description: 'Start the play after loading. Default true.',
        },
      },
    },
    readOnly: false,
  },
  {
    name: 'play_music',
    title: 'Play music',
    description:
      'Play full music on the piano. Animated hands play each note. Give the music in ONE of ' +
      'three forms. `abc`: ABC notation text, best when writing a piece yourself. ' +
      '`notes`: exact timed note events (with optional `pedals`). `midi_base64`: a Standard MIDI ' +
      'File. Check `warnings` for bar length or voice sync issues.',
    inputSchema: {
      type: 'object',
      properties: {
        abc: {
          type: 'string',
          description:
            'ABC 2.1 text with M:, L:, Q: (for example Q:1/4=96) and K:. ' +
            'Use V:1 for the right hand and V:2 clef=bass for the left hand. Chords: [CEG].',
        },
        notes: {
          type: 'array',
          description: 'Exact note events. Use this for timing that ABC cannot give.',
          items: {
            type: 'object',
            properties: {
              pitch: {
                oneOf: [{ type: 'integer', minimum: 21, maximum: 108 }, { type: 'string' }],
                description: 'MIDI pitch (21 to 108) or note name (e.g. "C4"). Middle C is 60.',
              },
              time: { type: 'number', description: 'Start time in the selected `unit`.' },
              duration: { type: 'number', description: 'Hold time in the selected `unit`.' },
              velocity: { type: 'number', description: 'Loudness from 0 to 1. Default 0.7.' },
              hand: { type: 'string', enum: ['left', 'right'], description: 'Optional hand.' },
            },
            required: ['pitch', 'time', 'duration'],
          },
        },
        pedals: {
          type: 'array',
          description: 'Optional sustain pedal spans for `notes`, in the selected `unit`.',
          items: {
            type: 'object',
            properties: {
              time: { type: 'number', description: 'Pedal down time in the selected `unit`.' },
              duration: { type: 'number', description: 'Pedal hold time in the selected `unit`.' },
            },
            required: ['time', 'duration'],
          },
        },
        unit: {
          type: 'string',
          enum: ['seconds', 'beats'],
          description: 'The unit of `time` and `duration` in `notes`. Default: seconds.',
        },
        tempo: {
          type: 'number',
          description: 'Beats (quarter notes) for each minute, for the unit "beats". Default 120.',
        },
        midi_base64: { type: 'string', description: 'A Standard MIDI File as base64 text.' },
        title: { type: 'string', description: 'The title that the player shows.' },
        autoplay: {
          type: 'boolean',
          description: 'Start the play after the load. Default true.',
        },
      },
    },
    readOnly: false,
  },
  {
    name: 'find_pieces',
    title: 'Find pieces in the library',
    description:
      'Search the built-in library of 332 classical piano pieces by composer or by title. ' +
      'The result gives an `id` for each piece. Give that `id` to `play_piece`.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Words from the composer or the title, for example "chopin nocturne".',
        },
        limit: { type: 'integer', description: 'The maximum number of pieces. Default 8.' },
      },
    },
    readOnly: true,
  },
  {
    name: 'play_piece',
    title: 'Play a piece from the library',
    description:
      'Load one piece of the built-in library and play it. Get the `id` from `find_pieces`.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The `id` of the piece from `find_pieces`.' },
        autoplay: {
          type: 'boolean',
          description: 'Start the play after the load. Default true.',
        },
      },
      required: ['id'],
    },
    readOnly: false,
  },
  {
    name: 'control_playback',
    title: 'Control the play',
    description:
      'Start the play, pause it, start again from the beginning, or go to a position ' +
      'in the score that the player has now.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['play', 'pause', 'restart', 'seek'],
          description: 'What the player must do.',
        },
        seconds: { type: 'number', description: 'The position for the action "seek".' },
      },
      required: ['action'],
    },
    readOnly: false,
  },
  {
    name: 'configure_player',
    title: 'Configure camera and playback',
    description:
      'Adjust the piano stage and player settings: camera angle (auto/film, treble, bass, ' +
      'touch, level, intimate/overhead, pov/first person), speed, volume, mute, hands, or 21:9 frame.',
    inputSchema: {
      type: 'object',
      properties: {
        camera: {
          type: 'string',
          enum: [...CAMERA_VIEWS],
          description:
            'Camera view: auto, treble, bass, touch, level, intimate (overhead), or pov.',
        },
        speed: {
          type: 'number',
          description: 'Playback speed multiplier from 0.25 to 2.0 (default 1.0).',
        },
        volume: {
          type: 'number',
          description: 'Output volume from 0 (muted) to 1 (full).',
        },
        muted: {
          type: 'boolean',
          description: 'Mute (true) or unmute (false) audio output.',
        },
        hands: {
          type: 'boolean',
          description: 'Show (true) or hide (false) the animated pianist hands.',
        },
        cinema: {
          type: 'boolean',
          description: 'Enable (true) or disable (false) the 21:9 widescreen frame.',
        },
      },
    },
    readOnly: false,
  },
  {
    name: 'get_player_state',
    title: 'Read the state of the player',
    description:
      'Read the current piece title, composer, note count, duration, position, playing state, ' +
      'camera angle, speed, volume, hands visibility, and frame mode.',
    inputSchema: { type: 'object', properties: {} },
    readOnly: true,
  },
]

/** Static metadata for every OpenPiano tool, shared by WebMCP and MCP server adapters. */
export function toolDefinitions(): ToolDefinition[] {
  return DEFINITIONS.map((def) => ({ ...def }))
}

/** The tools that let an agent play and control the piano. */
export function agentTools(port: PlayerPort): AgentTool[] {
  const report = () => {
    const state = port.state()
    return {
      title: state.title,
      composer: state.composer,
      notes: state.notes,
      duration_seconds: round(state.duration),
      position_seconds: round(state.position),
      playing: state.playing,
      ...(state.camera != null ? { camera: state.camera } : {}),
      ...(state.speed != null ? { speed: state.speed } : {}),
      ...(state.volume != null ? { volume: round(state.volume * 10) / 10 } : {}),
      ...(state.hands != null ? { hands: state.hands } : {}),
      ...(state.cinema != null ? { cinema: state.cinema } : {}),
    }
  }
  /** Start the play if the caller wants it, and describe the result. */
  const start = async (
    wanted: boolean,
    warnings: string[],
    extra: Record<string, unknown> = {},
  ): Promise<ToolResult> => {
    const started = wanted ? await port.play() : false
    return {
      ok: true,
      ...report(),
      ...extra,
      playing: started,
      warnings,
      ...(wanted && !started ? { sound: HELD } : {}),
    }
  }

  const byName = (name: string): ToolDefinition => {
    const def = DEFINITIONS.find((d) => d.name === name)
    if (!def) throw Error(`Missing tool definition: ${name}`)
    return def
  }

  return [
    {
      ...byName('play_notes'),
      async run(input) {
        const rawNotes = input.notes
        if (!Array.isArray(rawNotes) || !rawNotes.length) {
          return fail('`notes` must be a non-empty list of note names ("C4") or MIDI numbers (60).')
        }
        if (rawNotes.length > 500)
          return fail('`notes` can have at most 500 notes; use `play_music` for longer scores.')
        const pitches: number[] = []
        for (const [index, entry] of rawNotes.entries()) {
          if (typeof entry !== 'string' && typeof entry !== 'number') {
            return fail(`notes[${index}] must be a note name ("C4") or MIDI number (21–108).`)
          }
          try {
            pitches.push(parsePitch(entry))
          } catch (err) {
            return fail(`notes[${index}]: ${message(err, 'invalid pitch.')}`)
          }
        }
        const style = (input.style ?? 'sequence') as NotePlayStyle
        if (style !== 'sequence' && style !== 'chord' && style !== 'arpeggio') {
          return fail('`style` must be "sequence", "chord", or "arpeggio".')
        }
        const duration = input.duration == null ? undefined : Number(input.duration)
        if (
          duration != null &&
          (!(duration >= 0.05 && duration <= 15) || !Number.isFinite(duration))
        ) {
          return fail('`duration` must be between 0.05 and 15 seconds.')
        }
        const step = input.step == null ? undefined : Number(input.step)
        if (step != null && (!(step >= 0.02 && step <= 5) || !Number.isFinite(step))) {
          return fail('`step` must be between 0.02 and 5 seconds.')
        }
        const velocity = normalizeVelocity(input.velocity, 0.72)
        if (typeof velocity === 'string') return fail(velocity)
        if (input.hand != null && input.hand !== 'left' && input.hand !== 'right') {
          return fail('`hand` must be "left" or "right".')
        }
        const title = typeof input.title === 'string' ? input.title.trim().slice(0, 120) : undefined
        const sketch = buildNotesSketch({
          pitches,
          style,
          duration,
          step,
          velocity,
          sustain: typeof input.sustain === 'boolean' ? input.sustain : undefined,
          hand: input.hand as 'left' | 'right' | undefined,
          title,
        })
        const bytes = writeMidi(sketch)
        const file = new File([bytes as BlobPart], sketch.title + '.mid', { type: 'audio/midi' })
        const loaded = await port.load(file, '')
        if (loaded.error) return fail(loaded.error)
        return start(input.autoplay !== false, loaded.warnings, {
          played_notes: pitches.map(formatPitch),
          style,
        })
      },
    },
    {
      ...byName('play_chord'),
      async run(input) {
        let symbols: string[] = []
        if (Array.isArray(input.chords) && input.chords.length) {
          symbols = input.chords.map((c) => String(c).trim()).filter(Boolean)
        } else if (typeof input.chord === 'string' && input.chord.trim()) {
          // Support both single chord ("Cmaj7") and bar/comma-separated progression ("Dm7 | G7 | Cmaj7").
          symbols = input.chord
            .split(/[|,]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        }
        if (!symbols.length) {
          return fail('Give `chord` (e.g. "Cmaj7") or `chords` (e.g. ["Dm7", "G7", "Cmaj7"]).')
        }
        if (symbols.length > 64) return fail('Provide at most 64 chords per call.')
        const style = (input.style ?? 'block') as ChordPlayStyle
        if (style !== 'block' && style !== 'arpeggio' && style !== 'broken') {
          return fail('`style` must be "block", "arpeggio", or "broken".')
        }
        const octave = input.octave == null ? undefined : Number(input.octave)
        const inversion = input.inversion == null ? undefined : Number(input.inversion)
        const bass = typeof input.bass === 'boolean' ? input.bass : true
        const duration = input.duration == null ? undefined : Number(input.duration)
        if (
          duration != null &&
          (!(duration >= 0.15 && duration <= 12) || !Number.isFinite(duration))
        ) {
          return fail('`duration` must be between 0.15 and 12 seconds.')
        }
        const velocity = normalizeVelocity(input.velocity, 0.72)
        if (typeof velocity === 'string') return fail(velocity)

        const voiced = []
        for (const symbol of symbols) {
          try {
            voiced.push(parseChord(symbol, { octave, inversion, bass }))
          } catch (err) {
            return fail(message(err, `Unknown chord "${symbol}".`))
          }
        }
        const title = typeof input.title === 'string' ? input.title.trim().slice(0, 120) : undefined
        const sketch = buildChordSketch({
          chords: voiced,
          style,
          duration,
          velocity,
          sustain: typeof input.sustain === 'boolean' ? input.sustain : true,
          title,
        })
        const bytes = writeMidi(sketch)
        const file = new File([bytes as BlobPart], sketch.title + '.mid', { type: 'audio/midi' })
        const loaded = await port.load(file, '')
        if (loaded.error) return fail(loaded.error)
        return start(input.autoplay !== false, loaded.warnings, {
          chords: voiced.map((c) => ({ symbol: c.symbol, notes: c.names })),
          style,
        })
      },
    },
    {
      ...byName('play_music'),
      async run(input) {
        const given = ['abc', 'notes', 'midi_base64'].filter(
          (k) => input[k] != null && input[k] !== '',
        )
        if (given.length !== 1) return fail('Give exactly one of `abc`, `notes` and `midi_base64`.')
        const title = typeof input.title === 'string' ? input.title.trim().slice(0, 120) : ''
        const warnings: string[] = []
        let composer = ''
        let bytes: Uint8Array
        if (given[0] === 'abc') {
          try {
            const tune = parseAbc(String(input.abc))
            composer = tune.composer
            warnings.push(...tune.warnings)
            bytes = writeMidi({ title: title || tune.title, tones: tune.tones })
          } catch (error) {
            return fail(message(error, 'The ABC text could not be read.'))
          }
        } else if (given[0] === 'notes') {
          const tones = readMusicNotes(input)
          if (typeof tones === 'string') return fail(tones)
          const pedals = readMusicPedals(input)
          if (typeof pedals === 'string') return fail(pedals)
          bytes = writeMidi({ title, tones, pedals })
        } else {
          const midi = readMidi(String(input.midi_base64))
          if (typeof midi === 'string') return fail(midi)
          bytes = midi
        }
        const file = new File([bytes as BlobPart], (title || 'Agent score') + '.mid', {
          type: 'audio/midi',
        })
        const loaded = await port.load(file, composer)
        if (loaded.error) return fail(loaded.error)
        return start(input.autoplay !== false, [...warnings, ...loaded.warnings])
      },
    },
    {
      ...byName('find_pieces'),
      async run(input) {
        const limit = Math.min(20, Math.max(1, Math.round(Number(input.limit) || 8)))
        const found = searchPieces(port.pieces, String(input.query ?? ''))
        return {
          ok: true,
          total: found.length,
          pieces: found.slice(0, limit).map((piece) => ({
            id: piece.path,
            title: piece.title,
            composer: piece.composer,
            minutes: round(piece.seconds / 60),
          })),
        }
      },
    },
    {
      ...byName('play_piece'),
      async run(input) {
        const rawId = String(input.id ?? '').trim()
        const piece = port.pieces.find(
          (p) => p.path === rawId || p.path === `classics/${rawId}.mid`,
        )
        if (!piece) return fail('No piece has this `id`. Call `find_pieces` to get a valid `id`.')
        const loaded = await port.load(piece)
        if (loaded.error) return fail(loaded.error)
        return start(input.autoplay !== false, loaded.warnings)
      },
    },
    {
      ...byName('control_playback'),
      async run(input) {
        if (!port.state().notes) return fail('The player has no score. Call `play_music` first.')
        if (input.action === 'pause') port.pause()
        else if (input.action === 'seek') {
          const seconds = Number(input.seconds)
          if (!(seconds >= 0) || !Number.isFinite(seconds)) {
            return fail('Give `seconds` as a finite number 0 or more for the action "seek".')
          }
          port.seek(seconds)
        } else if (input.action === 'play' || input.action === 'restart') {
          if (input.action === 'restart') port.seek(0)
          return start(true, [])
        } else return fail('`action` must be "play", "pause", "restart" or "seek".')
        return { ok: true, ...report() }
      },
    },
    {
      ...byName('configure_player'),
      async run(input) {
        if (!port.configure) return fail('This player does not support stage configuration.')
        const config: PlayerConfig = {}
        let changed = false
        if (input.camera != null) {
          const key = String(input.camera).trim().toLowerCase()
          const normalized = Object.hasOwn(CAMERA_ALIASES, key) ? CAMERA_ALIASES[key] : undefined
          if (!normalized) {
            return fail(`\`camera\` must be one of: ${CAMERA_VIEWS.join(', ')}.`)
          }
          config.camera = normalized
          changed = true
        }
        if (input.speed != null) {
          const speed = Number(input.speed)
          if (!(speed >= 0.25 && speed <= 2) || !Number.isFinite(speed)) {
            return fail('`speed` must be between 0.25 and 2.0.')
          }
          config.speed = speed
          changed = true
        }
        if (input.volume != null) {
          const volume = Number(input.volume)
          if (!(volume >= 0 && volume <= 1) || !Number.isFinite(volume)) {
            return fail('`volume` must be between 0 and 1.')
          }
          config.volume = volume
          changed = true
        }
        if (input.muted != null) {
          if (typeof input.muted !== 'boolean') return fail('`muted` must be true or false.')
          config.muted = input.muted
          changed = true
        }
        if (input.hands != null) {
          if (typeof input.hands !== 'boolean') return fail('`hands` must be true or false.')
          config.hands = input.hands
          changed = true
        }
        if (input.cinema != null) {
          if (typeof input.cinema !== 'boolean') return fail('`cinema` must be true or false.')
          config.cinema = input.cinema
          changed = true
        }
        if (!changed) {
          return fail(
            'Provide at least one setting: `camera`, `speed`, `volume`, `muted`, `hands`, or `cinema`.',
          )
        }
        port.configure(config)
        return { ok: true, ...report() }
      },
    },
    {
      ...byName('get_player_state'),
      async run() {
        return { ok: true, ...report() }
      },
    },
  ]
}
