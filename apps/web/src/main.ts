import {
  ChevronsUpDown,
  Clapperboard,
  FileMusic,
  Hand,
  Info,
  Maximize,
  Minimize,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  Upload,
  Video,
  Volume2,
  VolumeX,
  X,
  createIcons,
} from 'lucide'
import { agentTools, shareTools } from '@openpiano/agent'
import { labels } from '@openpiano/motion'
import type { View } from '@openpiano/motion'
import { firstPiece, pieces } from '@openpiano/score'
import { imageUrl } from '@openpiano/stage'
import { PlayerController } from './app/player'
import { createChrome } from './ui/chrome'
import { button, dialog, el, input } from './ui/dom'
import { bindExportDialog } from './ui/export-dialog'
import { createLibrary } from './ui/library'
import { bindFileDrop, bindShortcuts } from './ui/shortcuts'
import { bindPopover, createRadioGroup, createTimeline } from './ui/transport'

const playerRoot = el('player')
const canvas = el<HTMLCanvasElement>('scene')
const detailsDialog = dialog('details')

let player: PlayerController
const chrome = createChrome(() => player?.resize())
const timeline = createTimeline()
const library = createLibrary(pieces, (piece) => void player.load(piece, true))

player = new PlayerController({
  canvas,
  pieces,
  chrome,
  timeline,
  onPieceChange: (piece) => library.setCurrent(piece),
})

// Transport and popover controls
button('play').onclick = () => void player.toggle()
button('previous').onclick = () => player.step(-1)
button('next').onclick = () => player.step(1)
input('seek').oninput = () => player.seek(input('seek').valueAsNumber)
input('volume').oninput = () => player.setVolume(input('volume').valueAsNumber)
button('mute').onclick = () => player.toggleMute()
bindPopover('speed', 'speeds')
bindPopover('camera', 'cameras')

button('about').onclick = () => {
  if (player.score) {
    player.stop()
    detailsDialog.showModal()
  }
}
document
  .querySelectorAll<HTMLButtonElement>('[data-close]')
  .forEach((btn) => (btn.onclick = () => btn.closest('dialog')?.close()))

const selectCamera = createRadioGroup<View>(
  'angles',
  labels,
  player.view,
  (view) => player.setView(view),
  (view) => (view === 'auto' ? '' : imageUrl(view)),
)
createRadioGroup<string>(
  'rates',
  { '0.5': '0.5×', '0.75': '0.75×', '1.0': '1×', '1.25': '1.25×', '1.5': '1.5×', '2.0': '2×' },
  '1.0',
  (rate) => player.setSpeed(Number(rate)),
)

// Display mode toggles
button('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if (chrome.isFullscreen) chrome.setFullscreen(false)
    else if (playerRoot.requestFullscreen) await playerRoot.requestFullscreen()
    else chrome.setFullscreen(true)
  } catch {
    chrome.setFullscreen(!chrome.isFullscreen)
  }
}
document.addEventListener('fullscreenchange', () =>
  chrome.setFullscreen(!!document.fullscreenElement),
)
button('frame').onclick = () => chrome.setCinemaFrame(!chrome.isCinemaFrame)
chrome.setCinemaFrame(false)
button('hands').onclick = () => player.setHandsShown(!player.handsShown)

const movieDialog = bindExportDialog(player, chrome)
bindFileDrop({ player, chrome, detailsDialog, movieDialog })
bindShortcuts({ player, chrome, library, selectCamera })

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

shareTools(agentTools(player.toAgentPort()))

// Show the initial piece name before controls fade in so layout never shifts on load.
const first = firstPiece()
chrome.showPieceName(first.title, first.composer)
void Promise.race([
  Promise.allSettled(
    ['"DM Sans"', 'Newsreader'].map((family) => document.fonts.load('1em ' + family)),
  ),
  new Promise((done) => setTimeout(done, 3000)),
]).then(() => chrome.setBooted())
void player.load(first)
