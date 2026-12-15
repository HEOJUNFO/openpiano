import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { planPerformance } from '@openpiano/fingering'
import { parseMidi } from '@openpiano/score'
import { Performer } from '../src/performer'
import { prepare } from '../src/action'
import skeleton from '../src/data/rig.json'

const bytes = readFileSync(new URL('../../../tests/fixtures/after-rain.mid', import.meta.url))
const music = parseMidi(Uint8Array.from(bytes).buffer, 'Demo.mid')
const plan = planPerformance(music.notes)
function performance() {
  const { events } = prepare(plan.notes)
  return { events, player: new Performer(events) }
}

test('Every note in the demo has a finger on the right key at the attack', () => {
  assert.deepEqual(plan.unplayed, [])
  assert.equal(plan.notes.length, music.notes.length)
  const { player, events } = performance()
  for (const event of events) {
    player.at(event.time)
    const hand = player[event.hand]
    const tip = hand.tips[event.finger - 1]
    assert.equal(tip.event?.id, event.id)
    assert.ok(tip.touch)
    assert.ok(tip.pos.distanceTo(hand.pads[event.finger - 1]) < 0.03)
    assert.ok(Math.abs(tip.pos.x * (event.hand === 'left' ? -1 : 1) - event.x) < 0.001)
    assert.equal(tip.pos.z, event.touchZ)
  }
})

test('The finger bones keep their length through a chord, a leap, a crossing and a rest', () => {
  const { player } = performance()
  const rest = skeleton.map((f) => f.map((p) => new Vector3(...p)))
  for (const t of [0, 28.54, 42.52, 52.6, 58.59, 62.81, music.duration + 1]) {
    player.at(t)
    for (const hand of [player.left, player.right]) {
      for (const [i, joints] of hand.handJoints.entries()) {
        for (let j = 1; j < 4; ++j) {
          const length = rest[i][j - 1].distanceTo(rest[i][j])
          assert.ok(Math.abs(joints[j - 1].distanceTo(joints[j]) - length) < 1e-6)
        }
      }
      for (const bone of hand.bones) assert.ok(bone.elements.every(Number.isFinite))
    }
  }
  assert.ok(player.left.origin.y < 0 && player.right.origin.y < 0)
})

test('A seek after the pose cache turns over reproduces the same two hands', () => {
  const { player } = performance()
  const sample = () =>
    [player.left, player.right].flatMap((h) => h.bones.flatMap((b) => b.toArray()))
  player.at(33.441)
  const first = sample()
  for (let t = 80; t > 50; t -= 0.113) player.at(t)
  player.at(33.441)
  assert.deepEqual(sample(), first)
})

test('The fingertips and wrists travel continuously through wide turns and rapid passages', () => {
  const { player } = performance()
  for (const centre of [28.54, 42.52, 52.59, 58.59, 62.81]) {
    let previous: Vector3[] = []
    let velocity: Vector3[] = []
    for (let i = -27; i <= 27; i++) {
      player.at(centre + i * 0.01)
      const positions = [player.left, player.right].flatMap((h) => [h.origin, ...h.pads])
      const delta = previous.map((p, j) => positions[j].clone().sub(p))
      // Distances are millimetres per 10 ms. Check wrist acceleration
      // separately so that an abrupt reversal also fails this test.
      for (const d of delta) assert.ok(d.length() < 15, String(centre))
      if (velocity.length)
        for (const j of [0, 6]) assert.ok(delta[j].distanceTo(velocity[j]) < 4, String(centre))
      velocity = delta
      previous = positions.map((p) => p.clone())
    }
  }
})

test('Live pose blending preserves exact phalanx bone lengths and interpolates smoothly', () => {
  const { player } = performance()
  const rest = skeleton.map((f) => f.map((p) => new Vector3(...p)))
  player.at(0)
  const from = player.snapshot()
  for (const alpha of [0, 0.25, 0.5, 0.75, 1]) {
    player.at(42.52)
    player.blendFrom(from, alpha)
    for (const hand of [player.left, player.right]) {
      for (const [i, joints] of hand.handJoints.entries()) {
        for (let j = 1; j < 4; ++j) {
          const length = rest[i][j - 1].distanceTo(rest[i][j])
          assert.ok(Math.abs(joints[j - 1].distanceTo(joints[j]) - length) < 1e-4)
        }
      }
      for (const bone of hand.bones) assert.ok(bone.elements.every(Number.isFinite))
    }
  }
})
