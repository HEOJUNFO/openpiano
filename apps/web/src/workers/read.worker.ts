import { parseMidi } from '@openpiano/score'
import type { MidiScore, PlayedNote } from '@openpiano/score'
import { planPerformance } from '@openpiano/fingering'

export interface WorkerRequest {
  bytes: ArrayBuffer
  name: string
}

export type WorkerResponse =
  | { score: MidiScore; notes: PlayedNote[]; skipped: number }
  | { error: string }

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  try {
    const score = parseMidi(event.data.bytes, event.data.name)
    const performance = planPerformance(score.notes, score.pedals)
    if (!performance.notes.length) throw new Error('No piano notes fit on the keyboard.')
    const response: WorkerResponse = {
      score,
      notes: performance.notes,
      skipped: performance.unplayed.length,
    }
    self.postMessage(response)
  } catch (err) {
    const response: WorkerResponse = {
      error: err instanceof Error ? err.message : 'Cannot read this file.',
    }
    self.postMessage(response)
  }
}
