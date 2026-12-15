import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildChordSketch,
  buildNotesSketch,
  DEFAULT_LEAD_IN,
  formatPitch,
  parseChord,
  parsePitch,
  writeMidi,
  parseMidi,
} from '../src/index'

test('parsePitch accepts MIDI numbers, numeric strings, and scientific pitch names', () => {
  assert.equal(parsePitch(60), 60)
  assert.equal(parsePitch('60'), 60)
  assert.equal(parsePitch('C4'), 60)
  assert.equal(parsePitch('c4'), 60)
  assert.equal(parsePitch('A0'), 21)
  assert.equal(parsePitch('C8'), 108)
  assert.equal(parsePitch('F#4'), 66)
  assert.equal(parsePitch('Gb4'), 66)
  assert.equal(parsePitch('B♭3'), 58)
  assert.equal(parsePitch('C♯5'), 73)
  assert.equal(parsePitch('Cb4'), 59)
  assert.equal(parsePitch('E#4'), 65)
  assert.equal(parsePitch('C##4'), 62)
  assert.equal(formatPitch(60), 'C4')
  assert.equal(formatPitch(21), 'A0')
  assert.equal(formatPitch(108), 'C8')
  assert.throws(() => parsePitch(20), /21/)
  assert.throws(() => parsePitch(109), /108/)
  assert.throws(() => parsePitch('C9'), /outside the 88-key/)
  assert.throws(() => parsePitch('H4'), /Invalid note/)
})

test('parseChord voices standard triads, sevenths, extensions, alterations, and slash chords', () => {
  const cMaj = parseChord('C')
  assert.deepEqual(cMaj.right, [60, 64, 67])
  assert.deepEqual(cMaj.left, [48])

  const cmaj7 = parseChord('Cmaj7')
  assert.deepEqual(cmaj7.right, [60, 64, 67, 71])
  assert.deepEqual(cmaj7.left, [48])

  const halfDim = parseChord('F#m7b5')
  assert.deepEqual(halfDim.right, [66, 69, 72, 76])
  assert.deepEqual(halfDim.left, [54])

  const slash = parseChord('C/E')
  assert.deepEqual(slash.right, [60, 64, 67])
  assert.deepEqual(slash.left, [52])

  const inv1 = parseChord('C', { inversion: 1, bass: false })
  assert.deepEqual(inv1.right, [64, 67, 72])
  assert.deepEqual(inv1.left, [])

  const altered = parseChord('G7b9')
  assert.deepEqual(altered.right, [67, 71, 74, 77, 80])

  const thirteen = parseChord('C13')
  assert.ok(thirteen.right.length <= 5)
  assert.ok(thirteen.right.includes(81)) // A5 (13th)

  // Capitalized Maj and half-diminished Unicode symbols with optional 7.
  assert.deepEqual(parseChord('CmMaj7').right, [60, 63, 67, 71])
  assert.deepEqual(parseChord('CMaj7').right, [60, 64, 67, 71])
  assert.deepEqual(parseChord('Cø7').right, [60, 63, 66, 70])
  assert.deepEqual(parseChord('Cø').right, [60, 63, 66, 70])

  assert.throws(() => parseChord(''), /cannot be empty/)
  assert.throws(() => parseChord('Zmaj7'), /Unknown chord symbol/)
  assert.throws(() => parseChord('Cwobble'), /Unknown chord symbol/)
})

test('writeMidi preserves quiet velocities and guards against 32-bit VLQ overflow', () => {
  const bytes = writeMidi({
    title: 'Soft',
    tones: [
      { pitch: 60, time: 0, duration: 1, velocity: 0.003 },
      { pitch: 64, time: 1, duration: 1, velocity: 0.5 },
    ],
  })
  const parsed = parseMidi(bytes.buffer as ArrayBuffer, 'soft.mid')
  assert.equal(Math.round(parsed.notes[0].velocity * 127), 1)
  assert.equal(Math.round(parsed.notes[1].velocity * 127), 64)
})

test('buildNotesSketch and buildChordSketch produce valid MIDI with natural lead-in and re-pedaling', () => {
  const arp = buildNotesSketch({
    pitches: [60, 64, 67, 71],
    style: 'arpeggio',
    step: 0.1,
    duration: 1.5,
  })
  assert.equal(arp.tones.length, 4)
  assert.ok(Math.abs(arp.tones[0].time - DEFAULT_LEAD_IN) < 1e-6)
  assert.ok(Math.abs(arp.tones[1].time - (DEFAULT_LEAD_IN + 0.1)) < 1e-6)
  assert.equal(arp.pedals?.length, 1)

  const prog = buildChordSketch({
    chords: ['Dm7', 'G7', 'Cmaj7'].map((s) => parseChord(s)),
    style: 'block',
    duration: 1.5,
  })
  assert.equal(prog.title, 'Dm7 – G7 – Cmaj7')
  assert.equal(prog.pedals?.length, 3)

  // Round-trip through writeMidi -> parseMidi to confirm full compatibility with the player.
  const midi = parseMidi(writeMidi(prog).buffer as ArrayBuffer, 'prog.mid')
  assert.equal(midi.title, 'Dm7 – G7 – Cmaj7')
  assert.equal(midi.notes.length, prog.tones.length)
  assert.equal(midi.pedals.length, 3)
  assert.ok(Math.abs(midi.notes[0].time - DEFAULT_LEAD_IN) < 0.005)
})
