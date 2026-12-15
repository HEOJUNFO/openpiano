import {
  createIcons,
  Upload,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  ChevronsUpDown,
  FileMusic,
  Info,
  Search,
  X,
  Clapperboard,
  Video,
  Hand,
} from 'lucide'
import { firstPiece, Piano, pieces, pieceUrl } from './music'
import type { MidiScore, Piece } from './music'
import { createLibrary } from './library'
import { agentTools } from './agent/tools'
import type { LoadReport } from './agent/tools'
import { shareTools } from './agent/webmcp'
import type { PlayedNote } from './score'
import { createStage } from './instrument/stage'
import { imageUrl } from './instrument/assets'
import type { Stage } from './instrument/stage'
import { labels } from './instrument/director'
import type { View } from './instrument/director'
import { button, choices, dialog, el, input, labelTime, popover, transport } from './transport'

const player = el('player')
const screen = el('screen')
const canvas = el<HTMLCanvasElement>('scene')
const roll = transport()
const piano = new Piano()
const movie = dialog('movie')
const details = dialog('details')
const busy = el('busy')
const play = button('play')
const file = input('file')
const save = el<HTMLAnchorElement>('save')
let stage: Stage
const motionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const portrait = matchMedia('(orientation: portrait) and (min-height: 541px)')
let view: View = motionReduced ? 'treble' : 'auto'
let score: MidiScore
// The built-in piece that plays. A file of the user has no piece.
let current: Piece | undefined
// The name of the score for the page title and for an exported file.
let label = ''
// The next score starts to play when its load is complete.
let starting = false
let handsShown = true
let playing = false,
  rendering = false,
  loading = false
let token = 0
let queued = 0
let playback = 0
let worker: Worker | undefined
let cancel: AbortController | undefined
let lastVolume = 0.85
let idle = 0
let noticeTimer = 0
function cameraLabel() {
  el('angleName').textContent = labels[view]
  button('camera').title = 'Camera: ' + labels[view] + ' (C)'
  button('camera').setAttribute('aria-label', 'Camera: ' + labels[view])
  screen.style.setProperty('--poster', 'url("' + imageUrl(view === 'auto' ? 'treble' : view) + '")')
}
cameraLabel()
function status(message = '') {
  el('status').textContent = message
  busy.hidden = !message
}
function notify(message: string, duration = 5000) {
  clearTimeout(noticeTimer)
  el('notice').hidden = false
  el('notice').textContent = message
  noticeTimer = window.setTimeout(() => {
    el('notice').hidden = true
  }, duration)
}
function show() {
  player.classList.remove('quiet')
  clearTimeout(idle)
  if (playing && !motionReduced)
    idle = window.setTimeout(() => {
      if (portrait.matches && !player.classList.contains('wide')) return
      if (
        !document.querySelector(
          '.pop:not([hidden]),dialog[open],:focus-visible,.chrome button:hover,input:hover',
        )
      )
        player.classList.add('quiet')
    }, 2800)
}
function draw(t = piano.time) {
  if (!stage || !score || rendering) return
  stage.frame(t, view)
  roll.setTime(t)
}
function size() {
  if (!stage || rendering) return
  const width = Math.min(
    1920,
    Math.max(720, Math.round((canvas.clientWidth * devicePixelRatio) / 16) * 16),
  )
  stage.size(width, (width * 9) / 16)
  draw()
}
new ResizeObserver(size).observe(canvas)

function setPlaying(value: boolean) {
  playing = value
  player.classList.toggle('playing', value)
  show()
  play.title = value ? 'Pause (Space)' : 'Play (Space)'
  play.setAttribute('aria-label', value ? 'Pause' : 'Play')
}
function stop() {
  playback++
  piano.pause()
  cancelAnimationFrame(queued)
  setPlaying(false)
}
function tick() {
  if (!playing || rendering) return
  // Sample the audio clock on each display refresh, including slow replay.
  draw(piano.time)
  if (piano.playing) queued = requestAnimationFrame(tick)
  else stop()
}
async function toggle() {
  if (rendering || loading || !score || !stage) return
  if (playing) {
    stop()
    status()
    return
  }
  const seq = ++playback
  setPlaying(true)
  try {
    await piano.play()
    if (playing && seq === playback) {
      status()
      tick()
    }
  } catch (e) {
    if (seq !== playback) return
    stop()
    status()
    notify(e instanceof Error ? e.message : 'This browser could not play the audio.')
  }
}
function seek(t: number) {
  if (!score || rendering || loading) return
  piano.seek(t)
  draw()
}
function volume(n: number) {
  if (n > 0) lastVolume = n
  piano.volume = n
  input('volume').value = String(n)
  input('volume').style.setProperty('--v', n * 100 + '%')
  player.classList.toggle('muted', !n)
  button('mute').setAttribute('aria-label', n ? 'Mute' : 'Unmute')
  button('mute').title = n ? 'Mute (M)' : 'Unmute (M)'
}

const stageReady = createStage(canvas)
stageReady
  .then((s) => {
    stage = s
    stage.showHands(handsShown)
    size()
    s.ready
      .then(() => draw())
      .catch(() => notify('Some cameras could not load. Reload to try again.'))
  })
  .catch(() => {
    status()
    notify('The piano needs WebGL 2. Enable hardware acceleration and reload.', 30000)
  })

/** Show the name of a piece in the player bar. A file of the user has no composer. */
function showName(title: string, composer = '') {
  el('title').textContent = title
  el('composer').textContent = composer
  el('composer').hidden = !composer
  // A long title gets a smaller size in the portrait layout.
  el('score').classList.toggle('long', title.length > 28)
}
/** Load a score. `credit` is the composer of a score that is not in the library. */
async function load(source: File | Piece, start = false, credit = ''): Promise<LoadReport> {
  if (rendering) return { error: 'The player makes a video now. Try again later.', warnings: [] }
  const replaced = { error: 'A newer score replaced this score.', warnings: [] }
  const seq = ++token
  const piece = source instanceof File ? undefined : source
  starting = start
  clearTimeout(noticeTimer)
  el('notice').hidden = true
  worker?.terminate()
  worker = undefined
  stop()
  loading = true
  play.disabled = button('export').disabled = true
  status(score ? 'Reading the score' : 'Preparing the piano')
  let loaded = false
  let fault = ''
  const warnings: string[] = []
  try {
    let bytes: ArrayBuffer
    if (source instanceof File) bytes = await source.arrayBuffer()
    else {
      const response = await fetch(pieceUrl(source))
      if (!response.ok) throw Error('This piece could not load. Try again.')
      bytes = await response.arrayBuffer()
    }
    if (seq !== token) return replaced
    const parseWorker = (worker = new Worker(new URL('./read.worker.ts', import.meta.url), {
      type: 'module',
    }))
    const task = new Promise<{ score: MidiScore; notes: PlayedNote[]; skipped: number }>(
      (resolve, reject) => {
        parseWorker.onerror = () =>
          reject(Error('Cannot read the score. Try a different MIDI file.'))
        parseWorker.onmessage = ({ data }) =>
          data.error ? reject(Error(data.error)) : resolve(data)
        parseWorker.postMessage(
          { bytes, name: source instanceof File ? source.name : source.path },
          [bytes],
        )
      },
    )
    const [result, s] = await Promise.all([task, stageReady])
    if (seq !== token) return replaced
    stage = s
    score = result.score
    // The catalogue has a better title than the file of a built-in piece.
    if (piece) score.title = piece.title
    current = piece
    library.setCurrent(piece)
    stage.setNotes(result.notes)
    piano.load(score)
    roll.load(score)
    const title = score.title || (source instanceof File && source.name) || 'Piano'
    showName(title, piece?.composer ?? credit)
    el('detailTitle').textContent = title
    const composer = piece?.composer ?? credit
    label = composer ? composer + ' - ' + title : title
    document.title = label + ' · OpenPiano'
    const count = score.notes.length
    el('caption').textContent =
      (composer ? composer + ' · ' : '') +
      labelTime(score.duration) +
      ' · ' +
      count.toLocaleString() +
      (count === 1 ? ' note' : ' notes')
    const creditLine = el('credit')
    if (piece) {
      const authorLink = document.createElement('a')
      authorLink.href = piece.source
      authorLink.target = '_blank'
      authorLink.rel = 'noopener'
      authorLink.textContent = piece.author
      const licenseLink = document.createElement('a')
      licenseLink.href = piece.licenseUrl
      licenseLink.target = '_blank'
      licenseLink.rel = 'noopener'
      licenseLink.textContent = piece.license
      creditLine.replaceChildren('MIDI by ', authorLink, ' · ', licenseLink)
      creditLine.hidden = false
    } else {
      creditLine.replaceChildren()
      creditLine.hidden = true
    }
    warnings.push(...score.warnings)
    if (result.skipped)
      warnings.push(
        result.skipped === 1
          ? 'The hands do not play 1 note that shares a key, is out of reach, or comes too fast. The audio includes it.'
          : `The hands do not play ${result.skipped} notes that share a key, are out of reach, or come too fast. The audio includes them.`,
      )
    el('warnings').hidden = !warnings.length
    el('warnings').textContent = warnings.join(' ')
    // A built-in piece shows its warnings only in the score details.
    if (warnings.length && !piece) notify(warnings.join(' '), 9000)
    player.classList.remove('pending')
    size()
    status()
    loaded = true
    void piano.prepare().catch((err) => {
      if (seq === token)
        notify(err instanceof Error ? err.message : 'The piano sounds could not load.')
    })
  } catch (err) {
    if (seq !== token) return replaced
    status()
    fault = err instanceof Error ? err.message : 'This file could not load. Choose a MIDI file.'
    notify(fault)
  } finally {
    if (seq === token) {
      worker?.terminate()
      worker = undefined
      loading = false
      starting = false
      play.disabled = button('export').disabled = !score
    }
  }
  if (loaded && start && seq === token && !playing) void toggle()
  return fault ? { error: fault, warnings } : { warnings }
}
/**
 * Start the play for an agent. The result is false when the sound did not start.
 * A tool call is not a user gesture, thus the browser can hold the audio clock.
 */
async function begin() {
  if (!score || rendering || loading) return false
  if (!playing) void toggle()
  const start = performance.now()
  // The first play also loads the piano sounds. Give that load more time than the audio clock.
  while (playing && !piano.playing && performance.now() - start < 30000) {
    if (!piano.audible && performance.now() - start > 1500) break
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  if (playing && piano.playing) return true
  if (playing) {
    stop()
    status()
    notify('An agent sent this music. Select Play to hear it.', 12000)
  }
  return false
}
/** Go to the next or the previous piece of the library. Keep the play state. */
function step(direction: 1 | -1) {
  if (rendering) return
  // The first press of the previous button returns to the start of the piece.
  if (direction < 0 && piano.time > 3 && !loading) return seek(0)
  const index = current ? pieces.indexOf(current) : direction > 0 ? -1 : 0
  void load(pieces[(index + direction + pieces.length) % pieces.length], playing || starting)
}
const library = createLibrary(pieces, (piece) => void load(piece, true))

function browse() {
  details.close()
  file.click()
}
button('open').onclick = browse
document.querySelector<HTMLButtonElement>('[data-open]')!.onclick = browse
file.onchange = () => {
  const f = file.files?.[0]
  file.value = ''
  if (f) void load(f)
}
document.addEventListener('dragover', (event) => {
  event.preventDefault()
  if (!rendering && event.dataTransfer?.types.includes('Files')) {
    event.dataTransfer.dropEffect = 'copy'
    el('drop').hidden = false
  }
})
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) el('drop').hidden = true
})
document.addEventListener('drop', (event) => {
  event.preventDefault()
  el('drop').hidden = true
  if (rendering) return
  const f = event.dataTransfer?.files
  if (!f?.length) return
  if (f.length !== 1) return notify('Drop one MIDI file at a time.')
  details.close()
  movie.close()
  void load(f[0])
})
play.onclick = toggle
button('previous').onclick = () => step(-1)
button('next').onclick = () => step(1)
input('seek').oninput = () => seek(input('seek').valueAsNumber)
input('volume').oninput = () => volume(input('volume').valueAsNumber)
button('mute').onclick = () => volume(piano.volume ? 0 : lastVolume)
volume(piano.volume)
popover('speed', 'speeds')
popover('camera', 'cameras')
button('about').onclick = () => {
  if (score) {
    stop()
    details.showModal()
  }
}
document
  .querySelectorAll<HTMLButtonElement>('[data-close]')
  .forEach((b) => (b.onclick = () => b.closest('dialog')?.close()))
const choose = choices<View>(
  'angles',
  labels,
  view,
  (key) => {
    view = key
    cameraLabel()
    draw()
  },
  (key) => (key === 'auto' ? '' : imageUrl(key)),
)
choices<string>(
  'rates',
  { '0.5': '0.5×', '0.75': '0.75×', '1.0': '1×', '1.25': '1.25×', '1.5': '1.5×', '2.0': '2×' },
  '1.0',
  (key) => {
    piano.speed = Number(key)
    speedLabel()
  },
)
function speedLabel() {
  el('rateName').textContent = piano.speed + '×'
  button('speed').title = 'Speed: ' + piano.speed + '×'
  button('speed').setAttribute('aria-label', 'Speed: ' + piano.speed + '×')
}
speedLabel()
function fullscreen(enabled: boolean) {
  player.classList.toggle('wide', enabled)
  const label = enabled ? 'Exit full screen' : 'Full screen'
  button('full').title = label + ' (F)'
  button('full').setAttribute('aria-label', label)
  show()
  size()
}
button('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if (player.classList.contains('wide')) fullscreen(false)
    else if (player.requestFullscreen) await player.requestFullscreen()
    else fullscreen(true)
  } catch {
    fullscreen(!player.classList.contains('wide'))
  }
}
document.addEventListener('fullscreenchange', () => fullscreen(!!document.fullscreenElement))
/** Show the picture at the full height of the window, or as a 21:9 band. */
function frame(wide: boolean) {
  player.classList.toggle('cinema', wide)
  const label = wide ? 'Full height' : 'Wide frame 21:9'
  button('frame').title = label + ' (W)'
  button('frame').setAttribute('aria-label', label)
  button('frame').setAttribute('aria-pressed', String(wide))
  show()
  size()
}
button('frame').onclick = () => frame(!player.classList.contains('cinema'))
frame(false)
/** Show or hide the hands of the performer. The piano plays in the two cases. */
function hands(shown: boolean) {
  handsShown = shown
  stage?.showHands(shown)
  button('hands').title = (shown ? 'Hide the hands' : 'Show the hands') + ' (H)'
  button('hands').setAttribute('aria-pressed', String(shown))
  draw()
}
button('hands').onclick = () => hands(!handsShown)
hands(true)
portrait.addEventListener('change', show)
for (const name of ['pointermove', 'pointerdown', 'focusin'])
  document.addEventListener(name, show, { passive: true })
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.altKey || e.ctrlKey || document.querySelector('dialog[open]')) return
  show()
  if (e.target instanceof HTMLInputElement && e.key !== ' ') return
  if (
    e.target instanceof HTMLButtonElement &&
    e.target.matches(':focus-visible') &&
    (e.key === ' ' || e.key === 'Enter')
  )
    return
  if (e.key === ' ') {
    e.preventDefault()
    void toggle()
  } else if (e.key === 'Escape') {
    library.close()
    if (!document.fullscreenElement && player.classList.contains('wide')) fullscreen(false)
  } else if (e.key === 'Home') seek(0)
  else if (e.key === 'ArrowLeft') seek(piano.time - 5)
  else if (e.key === 'ArrowRight') seek(piano.time + 5)
  else if (e.key.toLowerCase() === 'm') button('mute').click()
  else if (e.key.toLowerCase() === 'f') button('full').click()
  else if (e.key.toLowerCase() === 'w') button('frame').click()
  else if (e.key.toLowerCase() === 'h') button('hands').click()
  else if (e.key.toLowerCase() === 'l') {
    // The search field gets the focus. The letter must not go into the field.
    e.preventDefault()
    library.toggle()
  } else if (e.key.toLowerCase() === 'n') step(1)
  else if (e.key.toLowerCase() === 'p') step(-1)
  else if (e.key.toLowerCase() === 'c') {
    const all = Object.keys(labels) as View[]
    choose(all[(all.indexOf(view) + 1) % all.length])
    // A small window shows no camera name in the bar. Show the name here.
    if (el('cameras').hidden) notify('Camera: ' + labels[view], 1400)
  }
})
function revoke() {
  if (save.hasAttribute('href')) URL.revokeObjectURL(save.href)
  save.removeAttribute('href')
}
button('export').onclick = () => {
  if (!score || !stage || rendering) return
  stop()
  revoke()
  el('options').hidden = false
  el('encoding').hidden = true
  el('exportCaption').textContent =
    labels[view] + ' · ' + piano.speed + '× · ' + (piano.volume ? 'Stereo' : 'Muted')
  movie.showModal()
}
movie.oncancel = (e) => {
  if (rendering) {
    e.preventDefault()
    cancel?.abort()
  }
}
movie.onclose = () => {
  cancel?.abort()
}
button('cancel').onclick = () => {
  if (rendering) cancel?.abort()
  else movie.close()
}
el('options').onsubmit = async (e) => {
  e.preventDefault()
  if (rendering) return
  const range = el<HTMLSelectElement>('interval').value
  const from = range === 'full' || piano.time >= score.duration ? 0 : piano.time
  const to = range === 'clip' ? Math.min(score.duration, from + 10 * piano.speed) : score.duration
  const width = Number(el<HTMLSelectElement>('resolution').value)
  const fps = Number(el<HTMLSelectElement>('fps').value)
  cancel = new AbortController()
  rendering = true
  const signal = cancel.signal
  el('options').hidden = true
  el('encoding').hidden = false
  save.hidden = true
  button('cancel').textContent = 'Cancel'
  const progress = (value: number, task: string) => {
    el<HTMLProgressElement>('progress').value = value
    el('percent').textContent = task + ' · ' + Math.round(value * 100) + '%'
  }
  progress(0, 'Preparing video')
  try {
    const { makeMovie } = await import('./movie')
    const { blob, extension } = await makeMovie({
      piano,
      canvas,
      stage,
      from,
      to,
      width,
      fps,
      signal,
      view,
      title: label,
      progress,
    })
    signal.throwIfAborted()
    save.href = URL.createObjectURL(blob)
    save.download =
      (label || 'OpenPiano').replace(/[^\p{L}\p{N}_. (),'-]/gu, '_').slice(0, 150) + '.' + extension
    el('percent').textContent =
      extension.toUpperCase() + ' ready · ' + (blob.size / 1e6).toFixed(1) + ' MB'
    button('cancel').textContent = 'Close'
    save.hidden = false
    save.focus()
  } catch (err) {
    if (!signal.aborted)
      notify(err instanceof Error ? err.message : 'Export failed. Try a smaller size.')
    movie.close()
  } finally {
    rendering = false
    cancel = undefined
    size()
  }
}
createIcons({
  icons: {
    Upload,
    SkipBack,
    SkipForward,
    Play,
    Pause,
    Volume2,
    VolumeX,
    Maximize,
    Minimize,
    ChevronsUpDown,
    FileMusic,
    Info,
    Search,
    X,
    Clapperboard,
    Video,
    Hand,
  },
})
// The player starts with one of the popular pieces. It does not start to play. Show the name
// of the piece before the controls come into view, thus no control moves when the piece loads.
shareTools(
  agentTools({
    pieces,
    load: (source, composer) => load(source, false, composer),
    play: begin,
    pause: () => {
      if (playing) stop()
    },
    seek,
    state: () => ({
      title: score?.title ?? '',
      composer: el('composer').textContent ?? '',
      duration: score?.duration ?? 0,
      position: score ? piano.time : 0,
      playing,
      notes: score?.notes.length ?? 0,
    }),
  }),
)
const first = firstPiece()
showName(first.title, first.composer)
// Show the controls when the fonts are in place. Do not wait longer than three seconds.
void Promise.race([
  Promise.allSettled(
    ['"DM Sans"', 'Newsreader'].map((family) => document.fonts.load('1em ' + family)),
  ),
  new Promise((done) => setTimeout(done, 3000)),
]).then(() => player.classList.remove('boot'))
void load(first)
