import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { groupAttacks } from '../../src/fingering/attacks'
import { line } from './fixtures'

test('A strum keeps its exact onset times and sorts by key', () => {
  const rolled = line([67, 64, 60], 0.006)
  const groups = groupAttacks(rolled)
  assert.equal(groups.length, 1)
  assert.deepEqual(
    groups[0].notes.map((note) => note.time),
    [0.012, 0.006, 0],
  )
  assert.deepEqual(
    rolled.map((note) => note.pitch),
    [67, 64, 60],
  )
})

test('A chord with six notes keeps all playable divisions', () => {
  const [group] = groupAttacks(line([[48, 52, 55, 60, 64, 67]]))
  assert.deepEqual(group.splits, [2, 3, 4])
})

test('One attack on a key can carry more than one MIDI voice', () => {
  const [group] = groupAttacks([...line([60]), ...line([60], 1, 1, 1)])
  assert.equal(group.notes.length, 1)
  assert.equal(group.notes[0].duration, 1)
})

test('A chord with three distant notes keeps the bass and the melody', () => {
  const [group] = groupAttacks(line([[21, 60, 108]]))
  assert.deepEqual(
    group.notes.map((note) => note.pitch),
    [21, 108],
  )
  assert.deepEqual(group.splits, [1])
})

test('An impossible stack can use all ten fingers without losing the outside voices', () => {
  const [group] = groupAttacks(line([[36, 38, 40, 41, 43, 51, 55, 72, 74, 76, 77, 79]]))
  assert.equal(group.notes.length, 10)
  assert.deepEqual(group.splits, [5])
  assert.equal(group.notes[0].pitch, 36)
  assert.equal(group.notes[9].pitch, 79)
})

test('Two voices on the same key keep the first start and the last release', () => {
  const [first] = line([60], 1, 0.12)
  const [second] = line([60], 1, 1.2, 1, 0.01)
  const [group] = groupAttacks([second, first])
  assert.deepEqual(group.notes, [{ ...first, duration: 1.21 }])
  assert.equal(first.duration, 0.12)
})
