import { parseAbc } from '../music/abc'
import type { Piece } from '../music/catalogue'
import { writeMidi } from '../music/write'
import type { Tone } from '../music/write'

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
  state(): PlayerState
}

export type ToolResult = Record<string, unknown> & { ok: boolean }

export interface AgentTool {
  name: string
  title: string
  description: string
  /** A JSON Schema for the input. */
  inputSchema: Record<string, unknown>
  /** True when the tool only reads the state of the player. */
  readOnly: boolean
  /** A fault is a result with `ok: false`, because a browser hides the text of a thrown error. */
  run(input: Record<string, unknown>): Promise<ToolResult>
}

const HELD =
  'The browser holds the sound until the user clicks the page. ' +
  'Ask the user to select the Play button.'
const fail = (error: string): ToolResult => ({ ok: false, error })
const message = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback
const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const round = (value: number) => Math.round(value * 10) / 10

/** Read the `notes` input. The result is the tones, or the text of the first fault. */
function readNotes(input: Record<string, unknown>): Tone[] | string {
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
    const pitch = Number(note.pitch)
    const time = Number(note.time)
    const duration = Number(note.duration)
    let velocity = note.velocity == null ? 0.7 : Number(note.velocity)
    if (!Number.isInteger(pitch) || pitch < 21 || pitch > 108) {
      return `${at}.pitch must be a whole number from 21 to 108. Middle C is 60.`
    }
    if (!(time >= 0) || !Number.isFinite(time)) return `${at}.time must be 0 or more.`
    if (!(duration > 0) || !Number.isFinite(duration)) return `${at}.duration must be more than 0.`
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

function readMidi(text: string): Uint8Array | string {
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

/** The tools that let an agent play the piano. */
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
    }
  }
  /** Start the play if the caller wants it, and describe the result. */
  const start = async (wanted: boolean, warnings: string[]): Promise<ToolResult> => {
    const started = wanted ? await port.play() : false
    return {
      ok: true,
      ...report(),
      playing: started,
      warnings,
      ...(wanted && !started ? { sound: HELD } : {}),
    }
  }

  return [
    {
      name: 'play_music',
      title: 'Play music',
      description:
        'Play music on the grand piano. Animated hands play each note. Give the music in ONE of ' +
        'three forms. `abc`: ABC notation text, the best form when you write the music yourself. ' +
        '`notes`: a list of exact note events. `midi_base64`: a Standard MIDI File. The result ' +
        'gives the note count, the length and warnings, for example a bar with a wrong length. ' +
        'Correct the music and call again if a warning shows a fault.',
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
                pitch: { type: 'integer', description: 'MIDI pitch, 21 to 108. Middle C is 60.' },
                time: { type: 'number', description: 'Start time in the selected `unit`.' },
                duration: { type: 'number', description: 'Hold time in the selected `unit`.' },
                velocity: { type: 'number', description: 'Loudness from 0 to 1. Default 0.7.' },
                hand: { type: 'string', enum: ['left', 'right'], description: 'Optional hand.' },
              },
              required: ['pitch', 'time', 'duration'],
            },
          },
          unit: {
            type: 'string',
            enum: ['seconds', 'beats'],
            description: 'The unit of `time` and `duration` in `notes`. Default: seconds.',
          },
          tempo: {
            type: 'number',
            description:
              'Beats (quarter notes) for each minute, for the unit "beats". Default 120.',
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
          const tones = readNotes(input)
          if (typeof tones === 'string') return fail(tones)
          bytes = writeMidi({ title, tones })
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
      name: 'find_pieces',
      title: 'Find pieces in the library',
      description:
        'Search the built-in library of classical piano pieces by composer or by title. ' +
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
      async run(input) {
        const words = fold(String(input.query ?? ''))
          .split(/\s+/)
          .filter(Boolean)
        const limit = Math.min(20, Math.max(1, Math.round(Number(input.limit) || 8)))
        const found = port.pieces.filter((piece) => {
          const text = fold(piece.composer + ' ' + piece.title)
          return words.every((word) => text.includes(word))
        })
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
      async run(input) {
        const piece = port.pieces.find((p) => p.path === input.id)
        if (!piece) return fail('No piece has this `id`. Call `find_pieces` to get a valid `id`.')
        const loaded = await port.load(piece)
        if (loaded.error) return fail(loaded.error)
        return start(input.autoplay !== false, loaded.warnings)
      },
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
      async run(input) {
        if (!port.state().notes) return fail('The player has no score. Call `play_music` first.')
        if (input.action === 'pause') port.pause()
        else if (input.action === 'seek') {
          const seconds = Number(input.seconds)
          if (!(seconds >= 0)) return fail('Give `seconds` as 0 or more for the action "seek".')
          port.seek(seconds)
        } else if (input.action === 'play' || input.action === 'restart') {
          if (input.action === 'restart') port.seek(0)
          return start(true, [])
        } else return fail('`action` must be "play", "pause", "restart" or "seek".')
        return { ok: true, ...report() }
      },
    },
    {
      name: 'get_player_state',
      title: 'Read the state of the player',
      description:
        'Read the title, the composer, the length, the position and the play state of the player.',
      inputSchema: { type: 'object', properties: {} },
      readOnly: true,
      async run() {
        return { ok: true, ...report() }
      },
    },
  ]
}
