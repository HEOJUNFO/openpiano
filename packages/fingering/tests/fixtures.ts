import type { Note } from '@openpiano/score'

export function line(
  pitches: (number | number[])[],
  step = 0.2,
  duration = step,
  track = 0,
  start = 0,
): Note[] {
  return pitches.flatMap((pitch, i) =>
    [pitch].flat().map((p, j) => ({
      id: track * 1_000_000 + i * 100 + j,
      pitch: p,
      time: start + i * step,
      duration,
      track,
      channel: track,
      velocity: 0.7,
    })),
  )
}
