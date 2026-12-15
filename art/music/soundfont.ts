// Import the Accurate-Salamander Grand Piano V6.3 lossless 48 kHz 16-bit FLAC
// sample bank (https://github.com/jlearman/zynthian-salamander-grand, derived
// from Chisato Yamauchi's Accurate-Salamander Project and Alexander Holm's
// Salamander Grand Piano V3, CC BY 3.0) into public/music/grand/ and extract
// per-key tuning, gain, release, and string-resonance calibration into
// packages/audio/src/calibration.json.
//
// All note samples are standardized to 48,000 Hz 16-bit stereo lossless FLAC
// via high-order windowed-sinc resampling (preserving sub-cent Narikawa header
// tuning while ensuring universal Web Audio decodeAudioData compatibility across
// Chrome, Safari, and Firefox), trimmed by their calibrated 16 ms lead-in for
// zero-latency attack synchronization with a 1 ms anti-click onset ramp.
//
// Usage: node --import tsx art/music/soundfont.ts <path to zynthian-salamander-grand>
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const sourceDir = process.argv[2]
if (!sourceDir) {
  console.error('Give the path of the zynthian-salamander-grand directory.')
  process.exit(1)
}

const sampleDir = join(sourceDir, '48khz16bit')
const sfz = readFileSync(join(sourceDir, 'AccurateSalamanderGrand-Z.sfz'), 'utf8')
const outDir = 'public/music/grand'

const NOTE_SEMITONES: Record<string, number> = {
  C: 0,
  'C#': 1,
  D: 2,
  'D#': 3,
  E: 4,
  F: 5,
  'F#': 6,
  G: 7,
  'G#': 8,
  A: 9,
  'A#': 10,
  B: 11,
}

function noteNameToMidi(name: string): number {
  const m = /^([A-G]#?)(-?\d+)$/.exec(name)
  if (!m) throw Error('Unknown note name: ' + name)
  return (Number(m[2]) + 1) * 12 + NOTE_SEMITONES[m[1]]
}

interface KeyCalibration {
  root: number
  tune: number
  release: number
  /** Per-velocity-layer dB trim for layers 1..16. */
  gains: number[]
}

interface ResonanceCalibration {
  root: number
  decayL: number
  decayS: number
  decayV3: number
}

// 1. Parse Notes section (keys 21..108, 16 velocity layers each).
const notesSection = sfz.split('//Notes\n')[1]?.split('// Pseudo Pedal Resonance')[0]
if (!notesSection) throw Error('Could not locate Notes section in SFZ.')

const keys = new Map<number, KeyCalibration>()
const hivelLimits = new Array<number>(16).fill(127)
const noteFiles = new Map<string, string>()

let currentRelease = 0.5
let currentKey = -1
let currentTune = 0

for (const rawLine of notesSection.split(/\r?\n/)) {
  const line = rawLine.split('//')[0].trim()
  if (!line) continue
  const relMatch = /ampeg_release=([0-9.]+)/.exec(line)
  if (relMatch) currentRelease = Number(relMatch[1])

  if (line.startsWith('<group>')) {
    const tuneM = /tune=([+-]?\d+)/.exec(line)
    const grpM = /group=(\d+)/.exec(line)
    if (grpM) {
      currentKey = Number(grpM[1])
      currentTune = tuneM ? Number(tuneM[1]) : 0
    }
    continue
  }

  if (line.startsWith('<region>')) {
    const sampleM = /sample=\$SAMPLES\/([^\s]+\.flac)/.exec(line)
    const volM = /volume=([+-]?\d+\.\d+)/.exec(line)
    const keyM = /lokey=(\d+)/.exec(line)
    const centerM = /pitch_keycenter=(\d+)/.exec(line)
    const hivelM = /hivel=(\d+)/.exec(line)
    if (!sampleM || !keyM || !centerM) continue
    const pitch = Number(keyM[1])
    if (pitch !== currentKey) throw Error(`Key mismatch: ${pitch} vs ${currentKey}`)
    const root = Number(centerM[1])
    const file = sampleM[1]
    const layerM = /v(\d{2})\.flac$/.exec(file)
    if (!layerM) throw Error('Unexpected note sample name: ' + file)
    const layer = Number(layerM[1])
    if (hivelM) hivelLimits[layer - 1] = Number(hivelM[1])
    noteFiles.set(`${root}-${layer}`, file)

    let entry = keys.get(pitch)
    if (!entry) {
      // Undamped treble strings (F#6 and above) ring out naturally rather than 100s.
      const release = currentRelease > 10 ? 3.6 : currentRelease
      entry = {
        root,
        tune: currentTune,
        release,
        gains: new Array<number>(16).fill(0),
      }
      keys.set(pitch, entry)
    }
    entry.gains[layer - 1] = volM ? Number(volM[1]) : 0
  }
}

if (keys.size !== 88) throw Error(`Expected 88 keys, parsed ${keys.size}`)
if (noteFiles.size !== 480) throw Error(`Expected 480 note FLACs, found ${noteFiles.size}`)

// 2. Parse Sampled Release (sympathetic string resonance) section (keys 21..88).
const releaseSection = sfz.split('//Sampled release')[1]?.split('//HammerNoise')[0]
if (!releaseSection) throw Error('Could not locate Sampled release section in SFZ.')

const resonances = new Map<number, ResonanceCalibration>()
const harmFiles = new Map<string, string>()

for (const rawLine of releaseSection.split(/\r?\n/)) {
  const line = rawLine.split('//')[0].trim()
  if (!line.startsWith('<region>')) continue
  const sampleM = /sample=\$SAMPLES\/(harm(L|S|V3)([A-G]#?\d)\.flac)/.exec(line)
  const keyM = /lokey=(\d+)/.exec(line)
  const centerM = /pitch_keycenter=(\d+)/.exec(line)
  const decayM = /rt_decay=([0-9.]+)/.exec(line)
  if (!sampleM || !keyM || !centerM || !decayM) continue
  const [, file, kind, noteName] = sampleM
  const pitch = Number(keyM[1])
  const root = Number(centerM[1])
  if (noteNameToMidi(noteName) !== root) throw Error(`Harmonic root mismatch: ${file} vs ${root}`)
  const decay = Number(decayM[1])
  harmFiles.set(`harm${kind}-${root}`, file)

  let res = resonances.get(pitch)
  if (!res) {
    res = { root, decayL: 6, decayS: 7, decayV3: 2 }
    resonances.set(pitch, res)
  }
  if (kind === 'L') res.decayL = decay
  else if (kind === 'S') res.decayS = decay
  else res.decayV3 = decay
}

if (resonances.size !== 68)
  throw Error(`Expected 68 damped resonance keys, found ${resonances.size}`)
if (harmFiles.size !== 69) throw Error(`Expected 69 harmonic FLACs, found ${harmFiles.size}`)

// 3. Process all 480 note FLACs and 69 string-resonance FLACs to standard 48,000 Hz
//    16-bit stereo lossless FLAC using parallel ffmpeg workers.
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

async function runPool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) {
  let next = 0
  const workers = Array.from({ length: concurrency }, async () => {
    while (next < items.length) {
      const item = items[next++]
      await fn(item)
    }
  })
  await Promise.all(workers)
}

const jobs: { src: string; dest: string; filter: string }[] = [
  ...[...noteFiles.entries()].map(([dest, src]) => ({
    src: join(sampleDir, src),
    dest: join(outDir, dest + '.flac'),
    // Resample to universal 48 kHz with high-order windowed-sinc resampling (preserving exact
    // sub-cent pitch tuning), trim the calibrated 16 ms lead-in (768 samples @ 48 kHz),
    // and apply a 1 ms anti-click onset ramp matching SFZ ampeg_attack=0.001.
    filter:
      'aresample=48000:filter_size=64:phase_shift=10:cutoff=0.98,atrim=start_sample=768,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.001',
  })),
  ...[...harmFiles.entries()].map(([dest, src]) => ({
    src: join(sampleDir, src),
    dest: join(outDir, dest + '.flac'),
    filter: 'aresample=48000:filter_size=64:phase_shift=10:cutoff=0.98',
  })),
]

const concurrency = Math.max(4, Math.min(8, cpus().length))
await runPool(jobs, concurrency, async ({ src, dest, filter }) => {
  await execFileAsync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    src,
    '-af',
    filter,
    '-ac',
    '2',
    '-sample_fmt',
    's16',
    '-c:a',
    'flac',
    '-compression_level',
    '8',
    dest,
  ])
})

// 4. Pack 88 chromatic hammer release noises (0.5s slots) + 4 pedal sounds (1.5s slots)
//    into a single lossless 48 kHz 16-bit stereo mechanics.flac.
const work = mkdtempSync(join(tmpdir(), 'openpiano-mech-'))
try {
  const slotDefs: { src: string; slotSec: number; idx: number }[] = [
    ...Array.from({ length: 88 }, (_, i) => ({
      src: `rel${i + 1}.flac`,
      slotSec: 0.5,
      idx: i + 1,
    })),
    { src: 'pedalD1.flac', slotSec: 1.5, idx: 89 },
    { src: 'pedalD2.flac', slotSec: 1.5, idx: 90 },
    { src: 'pedalU1.flac', slotSec: 1.5, idx: 91 },
    { src: 'pedalU2.flac', slotSec: 1.5, idx: 92 },
  ]
  const slotFiles: string[] = new Array(slotDefs.length)
  await runPool(slotDefs, concurrency, async ({ src, slotSec, idx }) => {
    const out = join(work, `slot_${String(idx).padStart(3, '0')}.wav`)
    const fadeStart = (slotSec - 0.025).toFixed(3)
    await execFileAsync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-i',
      join(sampleDir, src),
      '-af',
      `aresample=48000:filter_size=64:phase_shift=10:cutoff=0.98,apad=whole_dur=${slotSec},atrim=0:${slotSec},afade=t=out:st=${fadeStart}:d=0.025`,
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      out,
    ])
    slotFiles[idx - 1] = out
  })

  const concatList = join(work, 'list.txt')
  writeFileSync(concatList, slotFiles.map((f) => `file '${f}'`).join('\n') + '\n')
  await execFileAsync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    concatList,
    '-c:a',
    'flac',
    '-compression_level',
    '8',
    join(outDir, 'mechanics.flac'),
  ])
} finally {
  rmSync(work, { recursive: true, force: true })
}

// 5. Write compact calibration table for @openpiano/audio.
const orderedKeys = Array.from({ length: 88 }, (_, i) => keys.get(21 + i)!)
const orderedResonances = Array.from({ length: 68 }, (_, i) => resonances.get(21 + i)!)

const calibration = {
  sampleRate: 48000,
  layers: hivelLimits,
  keys: orderedKeys,
  resonances: orderedResonances,
}

writeFileSync('packages/audio/src/calibration.json', JSON.stringify(calibration, null, 2) + '\n')

console.log(
  `Installed ${noteFiles.size} note FLACs, ${harmFiles.size} string-resonance FLACs, mechanics.flac (all 48 kHz 16-bit lossless), and calibration.json.`,
)
