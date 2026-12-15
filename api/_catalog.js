import { readFileSync } from 'node:fs'

export const SITE_DESCRIPTION =
  'WebGL MIDI piano player with photo-realistic render, automated fingering, and MCP control'

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

const raw = JSON.parse(
  readFileSync(new URL('../packages/score/src/catalogue/classics.json', import.meta.url), 'utf8'),
)

export function normalize(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function makeSlug(id, title) {
  const words = normalize(title).split(' ').filter(Boolean)
  let slug = ''
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word
    if (next.length > 52 && slug) break
    slug = next
  }
  return slug ? `${id}-${slug}` : id
}

export const PIECES = raw.map((item) => {
  const match = item.path.match(/(\d+)\.mid$/)
  const id = match ? match[1] : item.path
  const slug = makeSlug(id, item.title)
  return {
    id,
    slug,
    path: item.path,
    title: item.title,
    composer: item.composer,
    seconds: item.seconds,
    playUrl: `https://openpiano.net/piece/${slug}`,
    midiUrl: `https://openpiano.net/music/${item.path}`,
    author: item.author,
    source: item.source,
    license: item.license,
    licenseUrl: item.licenseUrl,
    _search: normalize(`${item.composer} ${item.title} ${id}`),
    _composer: normalize(item.composer),
  }
})

export const COMPOSERS = (() => {
  const map = new Map()
  for (const p of PIECES) {
    const existing = map.get(p.composer)
    if (existing) {
      existing.pieceCount += 1
      existing.totalSeconds += p.seconds
    } else {
      map.set(p.composer, {
        name: p.composer,
        pieceCount: 1,
        totalSeconds: p.seconds,
      })
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
})()

export function toPublicPiece(p) {
  return {
    id: p.id,
    path: p.path,
    title: p.title,
    composer: p.composer,
    seconds: p.seconds,
    playUrl: p.playUrl,
    midiUrl: p.midiUrl,
    author: p.author,
    source: p.source,
    license: p.license,
    licenseUrl: p.licenseUrl,
  }
}

export function searchCatalog({ q = '', composer = '', limit = 20, offset = 0 } = {}) {
  const qWords = normalize(q).split(' ').filter(Boolean)
  const cQuery = normalize(composer)
  const matched = PIECES.filter((p) => {
    if (cQuery && !p._composer.includes(cQuery)) return false
    if (qWords.length && !qWords.every((w) => p._search.includes(w))) return false
    return true
  })
  return {
    total: matched.length,
    limit,
    offset,
    pieces: matched.slice(offset, offset + limit).map(toPublicPiece),
  }
}

export function findPieceById(idOrPath) {
  const key = String(idOrPath ?? '').trim()
  if (!key) return undefined
  return PIECES.find((p) => p.id === key || p.path === key)
}

export const PLAYER_TOOLS = [
  {
    name: 'play_notes',
    transport: ['webmcp', 'local-mcp'],
    readOnly: false,
    description:
      'Play individual notes by name ("C4", "F#3", "Bb4") or MIDI pitch (21-108) as a sequence, simultaneous chord, or arpeggio.',
  },
  {
    name: 'play_chord',
    transport: ['webmcp', 'local-mcp'],
    readOnly: false,
    description:
      'Play a named chord ("Cmaj7", "F#m7b5", "C/E") or progression (["Dm7", "G7", "Cmaj7"]) with two-hand pianistic voicing.',
  },
  {
    name: 'play_music',
    transport: ['webmcp', 'local-mcp'],
    readOnly: false,
    description:
      'Perform full two-hand music via ABC notation (V:1 right hand, V:2 left hand), exact timed note events with sustain pedals, or base64 MIDI.',
  },
  {
    name: 'find_pieces',
    transport: ['webmcp', 'local-mcp', 'remote-mcp'],
    readOnly: true,
    description: 'Search the 332-piece built-in classical piano library by composer or title.',
  },
  {
    name: 'get_piece',
    transport: ['remote-mcp'],
    readOnly: true,
    description:
      'Retrieve full metadata, duration, direct MIDI URL, and CC BY-SA 3.0 DE attribution for one piece by catalog ID (001-332).',
  },
  {
    name: 'list_composers',
    transport: ['remote-mcp'],
    readOnly: true,
    description:
      'List all 25 classical composers in the built-in OpenPiano repertoire with piece counts and total duration.',
  },
  {
    name: 'list_player_tools',
    transport: ['remote-mcp'],
    readOnly: true,
    description:
      'List all interactive WebMCP, local MCP, and remote MCP piano tools and their transport endpoints.',
  },
  {
    name: 'play_piece',
    transport: ['webmcp', 'local-mcp'],
    readOnly: false,
    description: 'Load and play a built-in classical piece by id from find_pieces.',
  },
  {
    name: 'control_playback',
    transport: ['webmcp', 'local-mcp'],
    readOnly: false,
    description: 'Play, pause, restart, or seek to a timestamp in the currently loaded piece.',
  },
  {
    name: 'configure_player',
    transport: ['webmcp', 'local-mcp'],
    readOnly: false,
    description:
      'Configure camera angle (auto, treble, bass, touch, level, intimate, pov), playback speed (0.25-2.0), volume, mute, hands visibility, or 21:9 cinema frame.',
  },
  {
    name: 'get_player_state',
    transport: ['webmcp', 'local-mcp'],
    readOnly: true,
    description:
      'Read active piece metadata, playback position, playing status, camera angle, speed, volume, hands visibility, and frame mode.',
  },
]

export const COMPOSING_GUIDE = `# Composing Piano Music for OpenPiano

Use \`play_music\` with **ABC 2.1 notation** when writing full two-hand compositions. It is ~6x more token-efficient than JSON note lists and requires no time arithmetic.

## Template

\`\`\`abc
X:1
T:Evening Prelude
M:3/4
L:1/8
Q:1/4=96
K:C
V:1 clef=treble
E2 G2 c2 | B4 A2 | G2 e2 d2 | c6 |
V:2 clef=bass
C,4 G,2 | F,4 C2 | G,4 B,2 | C,6 |
\`\`\`

## Guidelines
- Use \`V:1\` for right hand and \`V:2 clef=bass\` for left hand.
- Keep pitches within piano range A0 (MIDI 21) through C8 (MIDI 108).
- Inspect \`warnings\` in the tool response to fix bar-length or voice-sync mismatches.
- For quick chord demonstrations, prefer \`play_chord\` with symbols like \`["Dm9", "G13", "Cmaj9"]\`.
`
