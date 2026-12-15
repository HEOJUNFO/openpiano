import assert from 'node:assert/strict'
import test from 'node:test'
import { parseAbc } from '../src/abc/compile'
import { parseMidi } from '../src/midi/parse'
import { writeMidi } from '../src/midi/write'

const read = (bytes: Uint8Array, name = 'agent.mid') =>
  parseMidi(Uint8Array.from(bytes).buffer, name)

test('The MIDI reader gets back the notes that the writer puts in a file', () => {
  const tones = [
    { pitch: 60, time: 0, duration: 0.5, velocity: 0.5, staff: 0 },
    { pitch: 64, time: 0.25, duration: 1.2, velocity: 1, staff: 0 },
    { pitch: 36, time: 0, duration: 2, velocity: 0.2, staff: 1 },
    { pitch: 60, time: 0.5, duration: 0.5, velocity: 0.7, staff: 0 },
  ]
  const score = read(writeMidi({ title: 'A Small Piece', tones }))
  assert.equal(score.title, 'A Small Piece')
  assert.deepEqual(score.warnings, [])
  assert.equal(score.notes.length, 4)
  for (const tone of tones) {
    const note = score.notes.find(
      (n) => n.pitch === tone.pitch && Math.abs(n.time - tone.time) < 0.001,
    )
    assert.ok(note, `The note ${tone.pitch} at ${tone.time} s is missing`)
    assert.ok(Math.abs(note.duration - tone.duration) < 0.002)
    assert.ok(Math.abs(note.velocity - tone.velocity) < 0.005)
    assert.equal(note.track, tone.staff + 1)
  }
})

test('The writer keeps the pedal and ignores notes that cannot sound', () => {
  const score = read(
    writeMidi({
      title: '',
      tones: [
        { pitch: 60, time: 0, duration: 1, velocity: 0.6 },
        { pitch: 200, time: 0, duration: 1, velocity: 0.6 },
        { pitch: 62, time: -1, duration: 1, velocity: 0.6 },
        { pitch: 64, time: 1, duration: 0, velocity: 0.6 },
      ],
      pedals: [{ time: 0.1, duration: 0.8 }],
    }),
    'Agent score.mid',
  )
  assert.equal(score.title, 'Agent score')
  assert.equal(score.notes.length, 1)
  assert.equal(score.pedals.length, 1)
  assert.ok(Math.abs(score.pedals[0].time - 0.1) < 0.002)
  assert.ok(Math.abs(score.pedals[0].duration - 0.8) < 0.002)
})

test('A tune in ABC notation becomes a MIDI file with one track for each hand', () => {
  const abc = [
    'X:1',
    'T:Two Hands',
    'M:3/4',
    'L:1/8',
    'Q:1/4=90',
    'K:G',
    'V:1',
    'V:2 clef=bass',
    "[V:1] d2 (3gab c'2 | !f! [gbd']6 |]",
    '[V:2] G,2 [B,D]2 [B,D]2 | G,,6 |]',
  ].join('\n')
  const tune = parseAbc(abc)
  assert.deepEqual(tune.warnings, [])
  const score = read(writeMidi({ title: tune.title, tones: tune.tones }))
  assert.equal(score.title, 'Two Hands')
  assert.equal(score.notes.length, tune.tones.length)
  assert.deepEqual([...new Set(score.notes.map((n) => n.track))].sort(), [1, 2])
  assert.ok(score.notes.filter((n) => n.track === 2).every((n) => n.pitch < 64))
  assert.ok(Math.abs(score.duration - (4 + 1.5)) < 0.01)
})

test('Unsorted adjacent pedals release before re-depressing on the same tick', () => {
  const score = read(
    writeMidi({
      title: 'Pedals',
      tones: [
        { pitch: 60, time: 0, duration: 0.9, velocity: 0.7 },
        { pitch: 64, time: 1, duration: 0.9, velocity: 0.7 },
      ],
      pedals: [
        { time: 1, duration: 1 },
        { time: 0, duration: 1 },
      ],
    }),
  )
  assert.equal(score.pedals.length, 2)
  assert.ok(Math.abs(score.pedals[0].time - 0) < 0.002)
  assert.ok(Math.abs(score.pedals[0].duration - 1) < 0.002)
  assert.ok(Math.abs(score.pedals[1].time - 1) < 0.002)
  assert.ok(Math.abs(score.pedals[1].duration - 1) < 0.002)
})
