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

test('A live pose blend turns the wrists and the fingers, and ends at the new pose', () => {
  const { player } = performance()
  const turns = () => {
    const pose = player.snapshot()
    return [pose.left, pose.right].flatMap((hand) => [hand.rot, ...hand.boneRots.slice(1, 16)])
  }
  player.at(0)
  const from = player.snapshot()
  const start = turns()
  player.at(42.52)
  const end = turns()
  const blended = (alpha: number) => {
    player.at(42.52)
    player.blendFrom(from, alpha)
    return turns()
  }
  const last = blended(0.99)
  const middle = blended(0.5)
  for (const [i, turn] of end.entries()) {
    const whole = start[i].angleTo(turn)
    assert.ok(last[i].angleTo(turn) < 0.002 + whole * 0.01, `joint ${i} jumps at the end`)
    assert.ok(Math.abs(middle[i].angleTo(turn) - whole / 2) < 0.002, `joint ${i} is not halfway`)
  }
})

test('Wrists glide monotonically across chord rests and arpeggios without neutral detours or mid-move pauses', () => {
  // 1. Ballade No. 1 (048.mid): 2.6 s right-hand rests stay poised over the keyboard and
  // glide directly between calibrated chord poses without diving to the lap or reversing.
  const balladeBytes = readFileSync(
    new URL('../../../public/music/classics/048.mid', import.meta.url),
  )
  const ballade = parseMidi(Uint8Array.from(balladeBytes).buffer, 'Ballade.mid')
  const balladePlan = planPerformance(ballade.notes, ballade.pedals)
  const { events: balladeEvents } = prepare(balladePlan.notes)
  const balladePlayer = new Performer(balladeEvents)
  let prevX = Infinity
  for (let t = 0.45; t <= 3.15; t += 0.05) {
    balladePlayer.at(t)
    const o = balladePlayer.right.origin
    assert.ok(o.z < 120, `RH detoured toward lap at t=${t.toFixed(2)}s (z=${o.z.toFixed(1)}mm)`)
    assert.ok(
      o.x <= prevX + 0.5,
      `RH reversed direction during 0.45..3.15s glide at t=${t.toFixed(2)}s`,
    )
    prevX = o.x
  }

  // 2. After Rain LH: flowing broken chords carry momentum through notes with zero mid-move pauses.
  const { player } = performance()
  const dt = 0.02
  const xs: number[] = []
  for (let t = 0; t <= 30; t += dt) {
    player.at(t)
    xs.push(-player.left.origin.x)
  }
  const vxs = xs.slice(1).map((x, i) => (x - xs[i]) / dt)
  let pausesMidMove = 0
  for (let i = 5; i < vxs.length - 5; i++) {
    const before = Math.max(...vxs.slice(i - 5, i).map(Math.abs))
    const after = Math.max(...vxs.slice(i + 1, i + 6).map(Math.abs))
    if (vxs[i - 3] * vxs[i + 3] > 0 && before > 55 && Math.abs(vxs[i]) < 18 && after > 55) {
      pausesMidMove++
    }
  }
  assert.equal(pausesMidMove, 0, `After Rain LH had ${pausesMidMove} mid-move pauses`)

  // 3. Paganini No. 2 RH entrance (1.2..2.35 s): one continuous curved sweep from lap to keys
  // without stalling early or making a secondary Z-lurch before contact.
  const pagBytes = readFileSync(new URL('../../../public/music/classics/194.mid', import.meta.url))
  const pag = parseMidi(Uint8Array.from(pagBytes).buffer, 'Paganini.mid')
  const pagPlan = planPerformance(pag.notes, pag.pedals)
  const { events: pagEvents } = prepare(pagPlan.notes)
  const pagPlayer = new Performer(pagEvents)
  let prevZ = Infinity
  for (let t = 1.3; t <= 2.3; t += 0.05) {
    pagPlayer.at(t)
    const z = pagPlayer.right.origin.z
    assert.ok(z <= prevZ + 0.5, `RH entrance reversed in Z at t=${t.toFixed(2)}s`)
    prevZ = z
  }
})

test('Hands that start on the keys do not move to the lap before the first notes', () => {
  // The right hand starts 0.7 s after the left hand, as in a waltz.
  const notes = [43, 78].map((pitch, i) => ({
    id: i,
    pitch,
    time: i * 0.7,
    duration: 0.3,
    velocity: 0.5,
    track: i,
    channel: i,
  }))
  const { events } = prepare(planPerformance(notes).notes)
  const highest = (player: Performer) => {
    let z = -Infinity
    for (let t = 0; t <= 0.7; t += 0.05) {
      player.at(t)
      z = Math.max(z, player.right.origin.z)
    }
    return z
  }
  assert.ok(highest(new Performer(events)) > 250, 'a first score starts with the hand in the lap')
  assert.ok(highest(new Performer(events, true)) < 160, 'a live score keeps the hand at the keys')
})
