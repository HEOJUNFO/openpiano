/** One note of a score that does not come from a MIDI file. */
export interface Tone {
  /** The MIDI pitch. Middle C is 60. The piano has the pitches from 21 to 108. */
  pitch: number
  /** The start time in seconds. */
  time: number
  /** The key hold time in seconds. */
  duration: number
  /** The loudness from 0 to 1. */
  velocity: number
  /** The staff: 0 is the right hand and 1 is the left hand. Omit it when the hand is not known. */
  staff?: number
}

export interface Sketch {
  title: string
  tones: Tone[]
  /** The times when the damper pedal is down, in seconds. */
  pedals?: { time: number; duration: number }[]
}

const MAX_VLQ = 0x0fffffff

function quantity(value: number) {
  let v = Math.min(MAX_VLQ, Math.max(0, Math.round(value))) >>> 0
  const bytes = [v & 127]
  while ((v >>>= 7) > 0) bytes.unshift((v & 127) | 128)
  return bytes
}

function chunk(id: string, data: number[]) {
  const size = data.length
  return [
    ...[...id].map((c) => c.charCodeAt(0)),
    (size >>> 24) & 255,
    (size >>> 16) & 255,
    (size >>> 8) & 255,
    size & 255,
    ...data,
  ]
}

/**
 * Write a Standard MIDI File, format 1. One tick is one millisecond.
 *
 * Each staff gets its own track, because the hand plan reads a track as a staff.
 */
export function writeMidi(sketch: Sketch): Uint8Array {
  const text = [...new TextEncoder().encode(sketch.title.slice(0, 120))]
  // 500 ticks for each quarter note and 500,000 microseconds for each quarter note.
  const first = [0, 255, 3, ...quantity(text.length), ...text, 0, 255, 81, 3, 7, 161, 32]
  const staffs = [...new Set(sketch.tones.map((t) => t.staff ?? 0))].sort((a, b) => a - b)
  const tracks = staffs.map((staff, index) => {
    // At one tick, a release comes before the pedal and before an attack on the same key.
    const events: { tick: number; order: number; bytes: number[] }[] = []
    for (const tone of sketch.tones) {
      if ((tone.staff ?? 0) !== staff) continue
      const pitch = Math.round(tone.pitch)
      if (
        !(pitch >= 0 && pitch <= 127) ||
        !(tone.duration > 0) ||
        !(tone.time >= 0) ||
        !Number.isFinite(tone.time) ||
        !Number.isFinite(tone.duration)
      ) {
        continue
      }
      const on = Math.min(MAX_VLQ - 1, Math.round(tone.time * 1000))
      const off = Math.min(
        MAX_VLQ,
        Math.max(on + 1, Math.round((tone.time + tone.duration) * 1000)),
      )
      const rawVel = Number.isFinite(tone.velocity) ? Math.round(tone.velocity * 127) : 84
      const velocity = Math.min(127, Math.max(1, rawVel))
      events.push({ tick: on, order: 3, bytes: [144, pitch, velocity] })
      events.push({ tick: off, order: 0, bytes: [128, pitch, 0] })
    }
    if (index === 0) {
      for (const pedal of sketch.pedals ?? []) {
        if (
          !(pedal.duration > 0) ||
          !(pedal.time >= 0) ||
          !Number.isFinite(pedal.time) ||
          !Number.isFinite(pedal.duration)
        ) {
          continue
        }
        const down = Math.min(MAX_VLQ - 1, Math.round(pedal.time * 1000))
        // Order on identical ticks: Note-Off (0), Pedal-Up (1), Pedal-Down (2), Note-On (3).
        events.push({ tick: down, order: 2, bytes: [176, 64, 127] })
        events.push({
          tick: Math.min(
            MAX_VLQ,
            Math.max(down + 1, Math.round((pedal.time + pedal.duration) * 1000)),
          ),
          order: 1,
          bytes: [176, 64, 0],
        })
      }
    }
    events.sort((a, b) => a.tick - b.tick || a.order - b.order)
    const data: number[] = []
    let tick = 0
    for (const event of events) {
      data.push(...quantity(event.tick - tick), ...event.bytes)
      tick = event.tick
    }
    return chunk('MTrk', [...data, 0, 255, 47, 0])
  })
  const count = tracks.length + 1
  return Uint8Array.from([
    ...chunk('MThd', [0, 1, count >> 8, count & 255, 500 >> 8, 500 & 255]),
    ...chunk('MTrk', [...first, 0, 255, 47, 0]),
    ...tracks.flat(),
  ])
}
