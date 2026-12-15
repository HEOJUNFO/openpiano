import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import type { Note, Score } from '../../src/score'
import { sequence } from '../../src/music/sequence'

function note(time: number, pitch: number, velocity = 0.6, channel = 0): Note {
  return { id: time, track: 1, time, pitch, duration: 0.3, velocity, channel }
}

function score(notes: Note[]): Score {
  return { title: 'Test', duration: 5, notes, pedals: [] }
}

test('Pedal holds strings past the key lift on its own channel', () => {
  const music = score([note(0, 60), note(0, 63, 0.6, 1)])
  music.pedals = [{ time: 0.2, duration: 1.8, channel: 0 }]
  const sounds = sequence(music)
  assert.equal(sounds.find((s) => s.sample.startsWith('60-'))?.release, 2)
  assert.equal(sounds.find((s) => s.sample.startsWith('63-'))?.release, 0.3)
  assert.equal(sounds.filter((s) => s.sample === 'mechanics' && s.time === 0.3).length, 2)
})

test('A new strike damps the old string and pedal changes have one sound', () => {
  const music = score([note(0, 64), note(0.7, 64)])
  music.pedals = [0, 1].map((channel) => ({ time: 0.1, duration: 2.5, channel }))
  const sounds = sequence(music)
  const tones = sounds.filter((s) => s.sample !== 'mechanics')
  assert.equal(tones[0].release, 0.7)
  assert.equal(tones[1].release, 2.6)
  assert.equal(sounds.filter((s) => s.sample === 'mechanics').length, 4)
})

test('Every pitch and dynamic has a local sample within one semitone', () => {
  const velocities = [1, 41, 66, 88, 110, 127]
  const pitches = Array.from({ length: 88 }, (_, i) => i + 21)
  const music = score(velocities.flatMap((v) => pitches.map((p) => note(v, p, v / 127))))
  const sounds = sequence(music)
  const samples = new Set(sounds.map((s) => s.sample))
  assert.equal(samples.size, 181)
  for (const name of samples) {
    assert.ok(existsSync(new URL(`../../public/music/grand/${name}.mp3`, import.meta.url)), name)
  }
  for (const sound of sounds) {
    assert.ok(Number.isFinite(sound.level) && sound.level > 0)
    assert.ok(Math.abs(Math.log2(sound.speed) * 12) <= 1.34)
  }
  const layers = sounds.filter(
    (s) => s.sample.startsWith('60-') && Math.abs(Math.log2(s.speed) * 12) < 0.5,
  )
  assert.equal(layers.length, 6)
  for (let i = 1; i < layers.length; i++) assert.ok(layers[i].level > layers[i - 1].level)
})
