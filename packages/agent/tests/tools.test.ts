import assert from 'node:assert/strict'
import test from 'node:test'
import { agentTools, resolveBridgeUrl, shareTools, toolDefinitions } from '../src/index'
import type { CameraView, PlayerPort } from '../src/index'
import { parseMidi, writeMidi } from '@openpiano/score'
import type { MidiScore } from '@openpiano/score'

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
  let camera: CameraView = 'auto'
  let speed = 1
  let volume = 0.85
  let lastVolume = 0.85
  let hands = true
  let cinema = false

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
    configure(config) {
      if (config.camera) camera = config.camera
      if (config.speed != null) speed = config.speed
      if (config.muted != null) {
        if (config.muted && volume > 0) volume = 0
        else if (!config.muted && volume === 0) volume = lastVolume
      }
      if (config.volume != null) {
        if (config.volume > 0) lastVolume = config.volume
        volume = config.volume
      }
      if (config.hands != null) hands = config.hands
      if (config.cinema != null) cinema = config.cinema
      log.push('configure')
    },
    state: () => ({
      title: score?.title ?? '',
      composer,
      duration: score?.duration ?? 0,
      position,
      playing,
      notes: score?.notes.length ?? 0,
      camera,
      speed,
      volume,
      hands,
      cinema,
    }),
  }
  const tools = agentTools(port)
  const call = (name: string, input: Record<string, unknown> = {}) =>
    tools.find((tool) => tool.name === name)!.run(input)
  return { log, tools, call, score: () => score! }
}

test('Each tool follows the size limits that a browser gives for a tool', () => {
  const { tools } = desk()
  const expected = [
    'play_notes',
    'play_chord',
    'play_music',
    'find_pieces',
    'play_piece',
    'control_playback',
    'configure_player',
    'get_player_state',
  ]
  assert.deepEqual(
    tools.map((tool) => tool.name),
    expected,
  )
  assert.deepEqual(
    toolDefinitions().map((tool) => tool.name),
    expected,
  )
  const check = (schema: Record<string, any>, path: string) => {
    for (const [name, property] of Object.entries<Record<string, any>>(schema.properties ?? {})) {
      assert.ok(property.description.length <= 150, `${path}.${name} has a long description`)
      if (property.items) check(property.items, `${path}.${name}`)
    }
  }
  for (const tool of tools) {
    assert.ok(tool.name.length <= 30, `${tool.name} exceeds 30 chars`)
    assert.ok(tool.description.length <= 500, `${tool.name} has a long description`)
    assert.equal(tool.inputSchema.type, 'object')
    check(tool.inputSchema, tool.name)
  }
  assert.deepEqual(
    tools.filter((tool) => tool.readOnly).map((tool) => tool.name),
    ['find_pieces', 'get_player_state'],
  )
})

test('An agent plays individual notes, chords, and arpeggios via play_notes', async () => {
  const { call, score } = desk()
  const seq = await call('play_notes', { notes: ['C4', 'D4', 'E4', 'F4', 'G4'] })
  assert.equal(seq.ok, true)
  assert.equal(seq.playing, true)
  assert.deepEqual(seq.played_notes, ['C4', 'D4', 'E4', 'F4', 'G4'])
  assert.deepEqual(
    score().notes.map((n) => n.pitch),
    [60, 62, 64, 65, 67],
  )

  const arp = await call('play_notes', {
    notes: [48, 'E4', 'G4', 'B4'],
    style: 'arpeggio',
    step: 0.08,
    duration: 1.5,
  })
  assert.equal(arp.ok, true)
  assert.equal(arp.style, 'arpeggio')
  assert.equal(score().notes.length, 4)
  assert.equal(score().pedals.length, 1)

  assert.equal((await call('play_notes', { notes: [] })).ok, false)
  assert.match(String((await call('play_notes', { notes: ['Z9'] })).error), /notes\[0\]/)
})

test('An agent plays named chords and chord progressions via play_chord', async () => {
  const { call, score } = desk()
  const single = await call('play_chord', { chord: 'Cmaj7', style: 'arpeggio' })
  assert.equal(single.ok, true)
  assert.equal(single.title, 'Cmaj7')
  assert.equal(single.playing, true)
  assert.deepEqual(single.chords, [{ symbol: 'Cmaj7', notes: ['C3', 'C4', 'E4', 'G4', 'B4'] }])
  assert.equal(score().notes.length, 5)
  assert.equal(score().pedals.length, 1)

  const prog = await call('play_chord', {
    chords: ['Dm7', 'G7', 'Cmaj7'],
    style: 'block',
    duration: 1.2,
  })
  assert.equal(prog.ok, true)
  assert.equal(prog.title, 'Dm7 – G7 – Cmaj7')
  assert.equal(score().pedals.length, 3)

  const pipeProg = await call('play_chord', { chord: 'C | G/B | Am', style: 'broken' })
  assert.equal(pipeProg.ok, true)
  assert.equal((pipeProg.chords as unknown[]).length, 3)

  assert.equal((await call('play_chord', {})).ok, false)
  assert.match(String((await call('play_chord', { chord: 'Qmaj7' })).error), /Unknown chord/)
})

test('An agent plays a tune that it writes in ABC notation', async () => {
  const { call, log, score } = desk()
  const result = await call('play_music', {
    abc: 'X:1\nT:Two Bars\nC:An Agent\nM:4/4\nL:1/4\nQ:1/4=120\nK:G\nV:1\nG A B c | d4 |]\nV:2 clef=bass\nG,4 | [G,B,D]4 |]',
  })
  assert.equal(result.ok, true)
  assert.equal(result.title, 'Two Bars')
  assert.equal(result.composer, 'An Agent')
  assert.equal(result.notes, 9)
  assert.equal(result.duration_seconds, 5.5)
  assert.equal(result.position_seconds, 0)
  assert.equal(result.playing, true)
  assert.deepEqual(result.warnings, [])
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

test('An agent plays exact notes (with optional note names and pedals) in seconds or beats', async () => {
  const { call, score } = desk()
  const seconds = await call('play_music', {
    title: 'Exact',
    autoplay: false,
    notes: [
      { pitch: 'C4', time: 0, duration: 0.5 },
      { pitch: 48, time: 0.5, duration: 1, velocity: 100, hand: 'left' },
    ],
    pedals: [{ time: 0, duration: 1.4 }],
  })
  assert.equal(seconds.ok, true)
  assert.equal(seconds.title, 'Exact')
  assert.equal(seconds.playing, false)
  assert.equal(seconds.sound, undefined)
  assert.equal(score().notes[0].pitch, 60)
  assert.ok(Math.abs(score().notes[0].velocity - 0.7) < 0.005)
  assert.ok(Math.abs(score().notes[1].velocity - 100 / 127) < 0.005)
  assert.equal(score().notes[1].track, 2)
  assert.equal(score().pedals.length, 1)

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

test('An agent controls playback, stage settings, and reads state', async () => {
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

  const configured = await call('configure_player', {
    camera: 'first_person',
    speed: 0.75,
    volume: 0.5,
    hands: false,
    cinema: true,
  })
  assert.equal(configured.ok, true)
  assert.equal(configured.camera, 'pov')
  assert.equal(configured.speed, 0.75)
  assert.equal(configured.volume, 0.5)
  assert.equal(configured.hands, false)
  assert.equal(configured.cinema, true)
  assert.equal((await call('configure_player', {})).ok, false)
  assert.equal((await call('configure_player', { camera: 'drone' })).ok, false)

  assert.deepEqual(log, [
    'load Clair de lune',
    'play',
    'seek 30',
    'pause',
    'seek 0',
    'play',
    'configure',
  ])
  const state = await call('get_player_state')
  assert.equal(state.title, 'Clair de lune')
  assert.equal(state.composer, 'Claude Debussy')
  assert.equal(state.camera, 'pov')
  assert.equal(state.hands, false)
  assert.equal(state.cinema, true)
})

test('resolveBridgeUrl respects query overrides and loopback safety', () => {
  assert.equal(
    resolveBridgeUrl({
      hostname: '127.0.0.1',
      host: '127.0.0.1:5173',
      protocol: 'http:',
      port: '5173',
      search: '',
    }),
    'ws://127.0.0.1:4177/ws',
  )
  assert.equal(
    resolveBridgeUrl({
      hostname: '127.0.0.1',
      host: '127.0.0.1:5173',
      protocol: 'http:',
      port: '5173',
      search: '?mcp=off',
    }),
    undefined,
  )
  assert.equal(
    resolveBridgeUrl({
      hostname: 'openpiano.example.com',
      host: 'openpiano.example.com',
      protocol: 'https:',
      port: '',
      search: '',
    }),
    undefined,
  )
  assert.equal(
    resolveBridgeUrl({
      hostname: 'openpiano.example.com',
      host: 'openpiano.example.com',
      protocol: 'https:',
      port: '',
      search: '?mcp=4555',
    }),
    'ws://127.0.0.1:4555/ws',
  )
  // Reject non-loopback WebSocket targets and out-of-range ports in query strings.
  assert.equal(
    resolveBridgeUrl({
      hostname: 'openpiano.net',
      host: 'openpiano.net',
      protocol: 'https:',
      port: '',
      search: '?mcp=wss://evil.example/ws',
    }),
    undefined,
  )
  assert.equal(
    resolveBridgeUrl({
      hostname: 'openpiano.net',
      host: 'openpiano.net',
      protocol: 'https:',
      port: '',
      search: '?mcp=99999',
    }),
    undefined,
  )
  assert.equal(
    resolveBridgeUrl({
      hostname: 'openpiano.net',
      host: 'openpiano.net',
      protocol: 'https:',
      port: '',
      search: '?mcp=ws://127.0.0.1:4555/ws',
    }),
    'ws://127.0.0.1:4555/ws',
  )
  assert.equal(
    resolveBridgeUrl({
      hostname: '[::1]',
      host: '[::1]:4200',
      protocol: 'http:',
      port: '4200',
      search: '?mcp=4200',
    }),
    'ws://[::1]:4200/ws',
  )
})

test('Tools reject prototype property keys, non-finite seek values, boolean coercion, and accept short numeric piece IDs', async () => {
  const { call } = desk()
  const protoCam = await call('configure_player', { camera: 'constructor' })
  assert.equal(protoCam.ok, false)
  const protoCam2 = await call('configure_player', { camera: '__proto__' })
  assert.equal(protoCam2.ok, false)

  const boolVel = await call('play_notes', { notes: ['C4'], velocity: true })
  assert.equal(boolVel.ok, false)
  const emptyTime = await call('play_music', {
    notes: [{ pitch: 'C4', time: '', duration: 1 }],
  })
  assert.equal(emptyTime.ok, false)

  await call('play_piece', { id: '088' })
  const infSeek = await call('control_playback', { action: 'seek', seconds: Infinity })
  assert.equal(infSeek.ok, false)
})

test('The page gives each tool to WebMCP (document or navigator) and removes it on request', async () => {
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
    assert.equal(registered.get('play_chord').annotations.readOnlyHint, false)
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
