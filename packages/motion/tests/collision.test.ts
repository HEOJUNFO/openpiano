import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { planPerformance } from '@openpiano/fingering'
import { parseMidi } from '@openpiano/score'
import { prepare } from '../src/action'
import { Performer } from '../src/performer'
import type { HandPose } from '../src/performer'

function handSpheres(hand: HandPose, side: -1 | 1) {
  const spheres: { name: string; p: Vector3; r: number }[] = []
  const wPos = (v: Vector3) => new Vector3(v.x * side, v.y, v.z)
  const o = hand.origin
  spheres.push({ name: 'wrist', p: wPos(o), r: 21 })
  const k0 = hand.handJoints[0][0]
  const k1 = hand.handJoints[1][0]
  const k4 = hand.handJoints[4][0]
  spheres.push({ name: 'thenar', p: wPos(o.clone().lerp(k0, 0.55)), r: 18 })
  spheres.push({ name: 'palmM', p: wPos(o.clone().lerp(k1, 0.55)), r: 17 })
  spheres.push({ name: 'palmL', p: wPos(o.clone().lerp(k4, 0.55)), r: 16 })
  for (let i = 0; i < 5; i++) {
    const j = hand.handJoints[i]
    const rBase = i === 0 ? 11.0 : 8.5
    for (let s = 0; s < 3; s++) {
      spheres.push({
        name: `f${i}_${s}`,
        p: wPos(j[s].clone().lerp(j[s + 1], 0.5)),
        r: rBase - s * 1.1,
      })
    }
    spheres.push({ name: `tip${i}`, p: wPos(j[3]), r: i === 0 ? 9.2 : 7.3 })
  }
  return spheres
}

function minInterHandClearance(player: Performer): { clearance: number; pair: string } {
  const ls = handSpheres(player.left, -1)
  const rs = handSpheres(player.right, 1)
  let worst = Infinity
  let pair = ''
  for (const a of ls) {
    for (const b of rs) {
      const d = a.p.distanceTo(b.p) - (a.r + b.r)
      if (d < worst) {
        worst = d
        pair = `${a.name}<->${b.name}`
      }
    }
  }
  return { clearance: worst, pair }
}

function loadPerformer(file: string) {
  const bytes = readFileSync(new URL(`../../../public/music/classics/${file}`, import.meta.url))
  const score = parseMidi(Uint8Array.from(bytes).buffer, file)
  const plan = planPerformance(score.notes, score.pedals)
  const { events } = prepare(plan.notes)
  return { player: new Performer(events), plan }
}

test('Paganini Etude No. 2 (194.mid) has zero inter-hand clipping around t = 8..13 s', () => {
  const { player, plan } = loadPerformer('194.mid')
  assert.equal(plan.unplayed.length, 0)
  // At 10.522s RH uses thumb on F4 (1-3) so its palm clears LH thumb on D4.
  const rh = plan.notes.filter((n) => n.hand === 'right' && Math.abs(n.time - 10.522) < 0.02)
  assert.deepEqual(
    rh.map((n) => [n.pitch, n.finger]),
    [
      [65, 1],
      [69, 3],
    ],
  )
  for (let t = 8.0; t <= 13.0; t += 0.04) {
    player.at(t)
    const { clearance, pair } = minInterHandClearance(player)
    assert.ok(
      clearance >= 0,
      `194.mid clipped at t=${t.toFixed(2)}s (${pair}, clearance=${clearance.toFixed(1)}mm)`,
    )
  }
})

test('La Campanella (195.mid) keeps the two hands clear through rapid register crossings', () => {
  const { player } = loadPerformer('195.mid')
  for (let t = 37.0; t <= 41.0; t += 0.04) {
    player.at(t)
    const { clearance, pair } = minInterHandClearance(player)
    assert.ok(
      clearance >= 0,
      `195.mid clipped at t=${t.toFixed(2)}s (${pair}, clearance=${clearance.toFixed(1)}mm)`,
    )
  }
})

test('Menuet (140.mid) keeps free thumbs clear when the two hands play side by side', () => {
  const { player } = loadPerformer('140.mid')
  for (let t = 0; t <= 30.0; t += 0.04) {
    player.at(t)
    const { clearance, pair } = minInterHandClearance(player)
    assert.ok(
      clearance >= 0,
      `140.mid clipped at t=${t.toFixed(2)}s (${pair}, clearance=${clearance.toFixed(1)}mm)`,
    )
  }
})
