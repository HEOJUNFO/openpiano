import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import keys from '../../src/instrument/keys.json'
import { planPerformance } from '../../src/fingering'
import { parseMidi } from '../../src/music/midi'
import { Performer } from '../../src/motion/pose'
import { prepare } from '../../src/motion/score'

// The last movement of the Moonlight sonata puts the thumb on a black key in almost each bar.
// The hand is then deep in the keys while the other fingers play white keys.
const bytes = readFileSync(new URL('../../public/music/classics/031.mid', import.meta.url))
const music = parseMidi(Uint8Array.from(bytes).buffer, 'Moonlight.mid')
const { events } = prepare(planPerformance(music.notes).notes)
const opening = events.filter((e) => e.time < 60)

test('A finger on a white key stays curved when the hand is deep in the keys', () => {
  const player = new Performer(events)
  let notes = 0
  let posts = 0
  let reversed = 0
  for (const event of opening) {
    if (event.dark || event.finger === 1) continue
    player.at(Math.min(event.time + 0.02, (event.time + event.release) / 2))
    const [knuckle, middle, last, pad] = player[event.hand].handJoints[event.finger - 1]
    const length = knuckle.distanceTo(middle) + middle.distanceTo(last) + last.distanceTo(pad)
    const span = knuckle.distanceTo(pad)
    const slope = (Math.asin((knuckle.y - pad.y) / span) * 180) / Math.PI
    notes++
    // A post is a finger that is steep and straight at the same time.
    if (slope > 60 && span / length > 0.9) posts++
    // A reversed finger has its pad nearer to the pianist than its knuckle.
    if (pad.z - knuckle.z > 12) reversed++
  }
  assert.ok(notes > 150, `Only ${notes} notes are on white keys`)
  assert.ok(posts / notes < 0.15, `${posts} of ${notes} fingers stand straight and upright`)
  assert.ok(reversed / notes < 0.03, `${reversed} of ${notes} fingers point back to the pianist`)
})

test('A pad between the black keys is at the centre of the narrow part of its key', () => {
  let deep = 0
  for (const event of opening) {
    if (event.dark || event.finger === 1 || event.touchZ > -56) continue
    const { stem } = keys[event.pitch - 21]
    deep++
    assert.ok(
      Math.abs(event.x - (stem[0] + stem[1]) / 2) < 0.2,
      `The pad for pitch ${event.pitch} at ${event.time.toFixed(2)} s is off centre`,
    )
  }
  assert.ok(deep > 50, `Only ${deep} pads are between the black keys`)
})
