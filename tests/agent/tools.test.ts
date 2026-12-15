import assert from 'node:assert/strict'
import test from 'node:test'
import { agentTools } from '../../src/agent/tools'
import type { PlayerPort } from '../../src/agent/tools'
import { shareTools } from '../../src/agent/webmcp'
import { parseMidi } from '../../src/music/midi'
import type { MidiScore } from '../../src/music/midi'
import { writeMidi } from '../../src/music/write'

const meta = {
  author: 'Bernd Krueger',
  source: 'http://www.piano-midi.de',
  license: 'CC BY-SA 3.0 DE',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/de/deed.en',
}

const pieces = [
  {
    path: 'classics/041.mid',
    composer: 'Ludwig van Beethoven',
    title: 'Für Elise',
    seconds: 167,
    ...meta,
  },
  {
    path: 'classics/088.mid',
    composer: 'Frédéric Chopin',
    title: 'Nocturne in D-flat',
    seconds: 310,
    ...meta,
  },
  {
    path: 'classics/141.mid',
    composer: 'Claude Debussy',
    title: 'Clair de lune',
    seconds: 250,
    ...meta,
  },
]

/** A player that reads the file as the page does, but has no picture and no sound. */
function desk(sound = true) {
  const log: string[] = []
  let score: MidiScore | undefined
  let composer = ''
  let playing = false
  let position = 0
  const port: PlayerPort = {
    pieces,
    async load(source, name = '') {
      if (source instanceof File) {
        try {
          score = parseMidi(await source.arrayBuffer(), source.name)
        } catch (error) {
          return { error: (error as Error).message, warnings: [] }
        }
        composer = name
      } else {
        score = {
          title: source.title,
          notes: [],
          pedals: [],
          duration: source.seconds,
          warnings: [],
        }
        score.notes.length = 100
        composer = source.composer
      }
      playing = false
      position = 0
      log.push('load ' + score.title)
      return { warnings: score.warnings }
    },
    async play() {
      log.push('play')
      return (playing = sound)
    },
    pause() {
      log.push('pause')
      playing = false
    },
    seek(seconds) {
      log.push('seek ' + seconds)
      position = seconds
    },
    state: () => ({
      title: score?.title ?? '',
      composer,
      duration: score?.duration ?? 0,
      position,
      playing,
      notes: score?.notes.length ?? 0,
    }),
  }
  const tools = agentTools(port)
  const call = (name: string, input: Record<string, unknown> = {}) =>
    tools.find((tool) => tool.name === name)!.run(input)
  return { log, tools, call, score: () => score! }
}

test('Each tool follows the size limits that a browser gives for a tool', () => {
  const { tools } = desk()
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['play_music', 'find_pieces', 'play_piece', 'control_playback', 'get_player_state'],
  )
  const check = (schema: Record<string, any>, path: string) => {
    for (const [name, property] of Object.entries<Record<string, any>>(schema.properties ?? {})) {
      assert.ok(property.description.length <= 150, `${path}.${name} has a long description`)
      if (property.items) check(property.items, `${path}.${name}`)
    }
  }
  for (const tool of tools) {
    assert.ok(tool.name.length <= 30)
    assert.ok(tool.description.length <= 500, `${tool.name} has a long description`)
    assert.equal(tool.inputSchema.type, 'object')
    check(tool.inputSchema, tool.name)
  }
  assert.deepEqual(
    tools.filter((tool) => tool.readOnly).map((tool) => tool.name),
    ['find_pieces', 'get_player_state'],
  )
})

test('An agent plays a tune that it writes in ABC notation', async () => {
  const { call, log, score } = desk()
  const result = await call('play_music', {
    abc: 'X:1\nT:Two Bars\nC:An Agent\nM:4/4\nL:1/4\nQ:1/4=120\nK:G\nV:1\nG A B c | d4 |]\nV:2 clef=bass\nG,4 | [G,B,D]4 |]',
  })
  assert.deepEqual(result, {
    ok: true,
    title: 'Two Bars',
    composer: 'An Agent',
    notes: 9,
    duration_seconds: 5.5,
    position_seconds: 0,
    playing: true,
    warnings: [],
  })
  assert.deepEqual(log, ['load Two Bars', 'play'])
  assert.deepEqual(
    score()
      .notes.filter((note) => note.track === 1)
      .map((note) => note.pitch),
    [67, 69, 71, 72, 74],
  )
})

test('A warning tells the agent which bar of its tune has a wrong length', async () => {
  const { call } = desk()
  const result = await call('play_music', { abc: 'M:4/4\nL:1/4\nK:C\nC D E F | G A B | c4 |]' })
  assert.equal(result.ok, true)
  assert.match((result.warnings as string[])[0], /bar 2: the notes fill 3 units/)
})

test('An agent plays exact notes in seconds or in beats', async () => {
  const { call, score } = desk()
  const seconds = await call('play_music', {
    title: 'Exact',
    autoplay: false,
    notes: [
      { pitch: 60, time: 0, duration: 0.5 },
      { pitch: 48, time: 0.5, duration: 1, velocity: 100, hand: 'left' },
    ],
  })
  assert.equal(seconds.ok, true)
  assert.equal(seconds.title, 'Exact')
  assert.equal(seconds.playing, false)
  assert.equal(seconds.sound, undefined)
  assert.ok(Math.abs(score().notes[0].velocity - 0.7) < 0.005)
  assert.ok(Math.abs(score().notes[1].velocity - 100 / 127) < 0.005)
  assert.equal(score().notes[1].track, 2)

  await call('play_music', {
    unit: 'beats',
    tempo: 90,
    notes: [
      { pitch: 60, time: 0, duration: 1 },
      { pitch: 62, time: 3, duration: 1.5 },
    ],
  })
  assert.ok(Math.abs(score().notes[1].time - 2) < 0.002)
  assert.ok(Math.abs(score().notes[1].duration - 1) < 0.002)
  assert.equal(score().title, 'Agent score')
})

test('An agent plays a MIDI file that it sends as base64 text', async () => {
  const { call, score } = desk()
  const bytes = writeMidi({
    title: 'From a File',
    tones: [{ pitch: 64, time: 0, duration: 1, velocity: 0.5 }],
  })
  const text = Buffer.from(bytes).toString('base64')
  const result = await call('play_music', { midi_base64: 'data:audio/midi;base64,' + text })
  assert.equal(result.ok, true)
  assert.equal(result.title, 'From a File')
  assert.equal(score().notes[0].pitch, 64)
})

test('A wrong input gives a fault text that tells the agent what to correct', async () => {
  const { call, log } = desk()
  const fault = async (input: Record<string, unknown>) => {
    const result = await call('play_music', input)
    assert.equal(result.ok, false)
    return String(result.error)
  }
  assert.match(await fault({}), /exactly one of `abc`, `notes` and `midi_base64`/)
  assert.match(await fault({ abc: 'K:C\nC', notes: [] }), /exactly one/)
  assert.match(await fault({ abc: 'X:1\nT:Empty\nK:C\n' }), /no notes/)
  assert.match(await fault({ notes: [] }), /one note or more/)
  assert.match(await fault({ notes: [{ pitch: 200, time: 0, duration: 1 }] }), /notes\[0\]\.pitch/)
  assert.match(await fault({ notes: [{ pitch: 60, time: -1, duration: 1 }] }), /notes\[0\]\.time/)
  assert.match(
    await fault({
      notes: [
        { pitch: 60, time: 0, duration: 1 },
        { pitch: 60, time: 1 },
      ],
    }),
    /notes\[1\]\.duration/,
  )
  assert.match(
    await fault({ notes: [{ pitch: 60, time: 0, duration: 1 }], unit: 'bars' }),
    /`unit`/,
  )
  assert.match(await fault({ midi_base64: '%%%' }), /not valid base64/)
  assert.match(await fault({ midi_base64: 'aGVsbG8gd29ybGQgaGVsbG8=' }), /not a Standard MIDI File/)
  assert.deepEqual(log, [])
})

test('The result tells the agent when the browser holds the sound', async () => {
  const { call } = desk(false)
  const result = await call('play_music', { abc: 'L:1/4\nK:C\nC D E F' })
  assert.equal(result.ok, true)
  assert.equal(result.playing, false)
  assert.match(String(result.sound), /Ask the user to select the Play button/)
})

test('An agent finds a piece in the library and plays it', async () => {
  const { call, log } = desk()
  const found = await call('find_pieces', { query: 'chopin NOCTURNE' })
  assert.deepEqual(found, {
    ok: true,
    total: 1,
    pieces: [
      {
        id: 'classics/088.mid',
        title: 'Nocturne in D-flat',
        composer: 'Frédéric Chopin',
        minutes: 5.2,
      },
    ],
  })
  assert.equal((await call('find_pieces', { query: 'fur elise' })).total, 1)
  assert.equal((await call('find_pieces', {})).total, 3)
  assert.equal(((await call('find_pieces', { limit: 2 })).pieces as unknown[]).length, 2)

  const played = await call('play_piece', { id: 'classics/088.mid' })
  assert.equal(played.ok, true)
  assert.equal(played.title, 'Nocturne in D-flat')
  assert.equal(played.playing, true)
  assert.deepEqual(log, ['load Nocturne in D-flat', 'play'])
  assert.match(String((await call('play_piece', { id: 'nocturne' })).error), /Call `find_pieces`/)
})

test('An agent controls the play and reads the state', async () => {
  const { call, log } = desk()
  assert.match(String((await call('control_playback', { action: 'play' })).error), /no score/)
  await call('play_piece', { id: 'classics/141.mid', autoplay: false })
  assert.equal((await call('control_playback', { action: 'play' })).playing, true)
  assert.equal(
    (await call('control_playback', { action: 'seek', seconds: 30 })).position_seconds,
    30,
  )
  assert.equal((await call('control_playback', { action: 'pause' })).playing, false)
  assert.equal((await call('control_playback', { action: 'restart' })).position_seconds, 0)
  assert.match(String((await call('control_playback', { action: 'seek' })).error), /`seconds`/)
  assert.match(String((await call('control_playback', { action: 'fly' })).error), /`action`/)
  assert.deepEqual(log, ['load Clair de lune', 'play', 'seek 30', 'pause', 'seek 0', 'play'])
  assert.deepEqual(await call('get_player_state'), {
    ok: true,
    title: 'Clair de lune',
    composer: 'Claude Debussy',
    notes: 100,
    duration_seconds: 250,
    position_seconds: 0,
    playing: true,
  })
})

test('The page gives each tool to WebMCP and removes it on request', async () => {
  const registered = new Map<string, any>()
  const scope = globalThis as any
  scope.document = {
    modelContext: {
      async registerTool(tool: any, options: { signal: AbortSignal }) {
        registered.set(tool.name, tool)
        options.signal.addEventListener('abort', () => registered.delete(tool.name))
      },
    },
  }
  try {
    const { tools } = desk()
    const remove = shareTools(tools)
    assert.deepEqual(
      [...registered.keys()],
      tools.map((tool) => tool.name),
    )
    const state = registered.get('get_player_state')
    assert.deepEqual(state.annotations, { readOnlyHint: true })
    assert.equal(registered.get('play_music').annotations.readOnlyHint, false)
    assert.equal((await state.execute({}, { signal: new AbortController().signal })).ok, true)
    // A fault in a tool is a result, not a thrown error.
    const broken = registered.get('find_pieces')
    assert.equal((await broken.execute(null)).ok, true)
    remove()
    assert.equal(registered.size, 0)
  } finally {
    delete scope.document
  }
})
