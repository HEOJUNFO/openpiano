import { parseMidi } from './music/midi'
import { planPerformance } from './fingering'

self.onmessage = (event: MessageEvent<{ bytes: ArrayBuffer; name: string }>) => {
  try {
    const score = parseMidi(event.data.bytes, event.data.name)
    const performance = planPerformance(score.notes)
    if (!performance.notes.length) throw new Error('No piano notes fit on the keyboard.')
    self.postMessage({ score, notes: performance.notes, skipped: performance.unplayed.length })
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : 'Cannot read this file.' })
  }
}
