export type Hand = 'left' | 'right'
export type Finger = 1 | 2 | 3 | 4 | 5

export interface Note {
  id: number
  pitch: number
  /** The time in seconds from the start of the score. */
  time: number
  /** The key hold time in seconds. This excludes the pedal. */
  duration: number
  /** The MIDI attack velocity divided by 127. */
  velocity: number
  track: number
  channel: number
}

export interface PlayedNote extends Note {
  hand: Hand
  /** The thumb is 1 on each hand. */
  finger: Finger
  /** The absolute time of key release, in seconds. */
  release: number
  /**
   * The hand plays this note this many seconds after the score, as one note of a rolled chord.
   * The time of the note includes the delay.
   */
  delay?: number
  /** True when the fallback ladder used soft stretch beyond MaxPrac to keep the note playable. */
  forced?: boolean
}

export interface Pedal {
  time: number
  duration: number
  channel: number
}

export interface Score {
  notes: Note[]
  duration: number
  pedals: Pedal[]
  title: string
}
