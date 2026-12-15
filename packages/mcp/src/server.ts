import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { findPiecesResult, toolDefinitions } from '@openpiano/agent'
import type { ToolResult } from '@openpiano/agent'
import { pieces, popular } from '@openpiano/score'
import { OPENPIANO_VERSION } from './bridge-types'
import type { BridgeExecutor } from './bridge-types'

const COMPOSING_GUIDE = `# OpenPiano Agent Composing Guide

OpenPiano exposes 8 tools to play and control an 88-key sampled concert grand piano
(Accurate-Salamander V6.3, 48 kHz lossless FLAC) with animated two-hand performance.

## 1. Playing single notes, scales, or custom voicings (\`play_notes\`)
- Note names use scientific pitch notation: \`"A0"\` through \`"C8"\` (middle C is \`"C4"\`, MIDI 60).
- Accidentals: \`"F#4"\`, \`"Bb3"\`, \`"Eb5"\`, \`"C#3"\`.
- Styles:
  - \`"sequence"\` (default): play notes one after another (melody or scale).
  - \`"chord"\`: strike all notes simultaneously.
  - \`"arpeggio"\`: roll notes bottom-to-top with sustain pedal.

Example:
\`play_notes({ notes: ["C4", "E4", "G4", "B4", "C5"], style: "arpeggio" })\`

## 2. Playing named chords and progressions (\`play_chord\`)
- Supports triads (\`C\`, \`Am\`, \`Bdim\`, \`Csus4\`), 6ths (\`C6\`, \`Cm6\`, \`C6/9\`),
  7ths (\`Cmaj7\`, \`Dm7\`, \`G7\`, \`F#m7b5\`, \`Bdim7\`, \`CmMaj7\`),
  extensions & alterations (\`G9\`, \`C13\`, \`G7b9\`, \`Cadd9\`, \`D7#11\`, \`G7alt\`),
  and slash chords (\`C/E\`, \`Dm7/G\`, \`A/C#\`).
- Pass \`chord: "Cmaj7"\` for one chord or \`chords: ["Dm7", "G7", "Cmaj7"]\` for a progression.
- Styles: \`"block"\` (default), \`"arpeggio"\`, or \`"broken"\`.
- Two-hand voicing with automatic clean re-pedaling at every chord change.

## 3. Playing full two-hand compositions (\`play_music\`)
- Best format for original compositions: **ABC 2.1 notation** (\`abc\`).
  - Include \`T:\` (title), \`M:\` (meter), \`L:\` (default note length), \`Q:1/4=BPM\`, \`K:\` (key).
  - Use \`V:1\` for the right hand and \`V:2 clef=bass\` for the left hand.
  - Use brackets for chords: \`[CEG]\`, \`[G,B,D]\`.
- Use \`notes\` (with optional \`pedals\`) when you need exact millisecond/beat timing.
- Use \`midi_base64\` when sending an existing Standard MIDI File.

## 4. Classical library (332 open-license pieces)
- Call \`find_pieces({ query: "chopin nocturne" })\` to find a piece \`id\`.
- Call \`play_piece({ id })\` to load and perform it.

## 5. Stage & playback controls
- \`control_playback\`: \`play\`, \`pause\`, \`restart\`, or \`seek\`.
- \`configure_player\`: \`camera\` (\`auto\`, \`treble\`, \`bass\`, \`touch\`, \`level\`, \`intimate\`, \`pov\`),
  \`speed\` (0.25–2.0), \`volume\` (0–1), \`muted\`, \`hands\`, \`cinema\` (21:9 frame).
`

const round = (value: number) => Math.round(value * 10) / 10

function summarizeLibrary() {
  const counts = new Map<string, number>()
  for (const piece of pieces) {
    counts.set(piece.composer, (counts.get(piece.composer) ?? 0) + 1)
  }
  const composers = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([composer, count]) => ({ composer, pieces: count }))
  const highlights = pieces
    .filter((p) => popular.includes(p.path))
    .map((p) => ({
      id: p.path,
      title: p.title,
      composer: p.composer,
      minutes: round(p.seconds / 60),
    }))
  return {
    total_pieces: pieces.length,
    composers,
    popular: highlights,
  }
}

/** Create an MCP Server exposing all OpenPiano tools, resources, and prompts. */
export function createOpenPianoMcpServer(executor: BridgeExecutor): Server {
  const defs = toolDefinitions()
  const defByName = new Map(defs.map((d) => [d.name, d]))

  const server = new Server(
    { name: 'openpiano', version: OPENPIANO_VERSION },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {},
      },
    },
  )

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: defs.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema as {
        type: 'object'
        properties?: Record<string, object>
        required?: string[]
      },
      annotations: {
        title: tool.title,
        readOnlyHint: tool.readOnly,
        destructiveHint: false,
        idempotentHint: tool.readOnly,
        openWorldHint: false,
      },
    })),
  }))

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: rawArgs } = request.params
    const input = rawArgs && typeof rawArgs === 'object' ? { ...rawArgs } : {}

    if (!defByName.has(name)) {
      const error = { ok: false, error: `Unknown tool "${name}".` }
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(error, null, 2) }],
        structuredContent: error,
      }
    }

    let result: ToolResult
    if (name === 'find_pieces') {
      // Searching the built-in classical library works immediately, even without a browser tab.
      result = findPiecesResult(pieces, input)
    } else if (name === 'get_player_state') {
      try {
        const status = await executor.status()
        if (status.connectedTabs === 0) {
          result = {
            ok: true,
            connected: false,
            connected_tabs: 0,
            bridge_url: status.bridgeUrl,
            ...(status.appUrl ? { app_url: status.appUrl } : {}),
            hint:
              `No OpenPiano browser tab is connected yet. Open ` +
              (status.appUrl ? `${status.appUrl} or ` : '') +
              `your running OpenPiano dev/preview page in a browser; it connects automatically to ${status.bridgeUrl}.`,
          }
        } else {
          const live = await executor.callTool(name, input)
          result = {
            ...live,
            connected: true,
            connected_tabs: status.connectedTabs,
          }
        }
      } catch (err) {
        result = {
          ok: false,
          connected: false,
          error:
            err instanceof Error
              ? `OpenPiano MCP bridge is unreachable: ${err.message}`
              : 'OpenPiano MCP bridge is unreachable.',
        }
      }
    } else {
      result = await executor.callTool(name, input)
    }

    return {
      isError: !result.ok,
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      structuredContent: result,
    }
  })

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      {
        uri: 'openpiano://state',
        name: 'Player & Bridge State',
        description: 'Live connection status and current OpenPiano player state.',
        mimeType: 'application/json',
      },
      {
        uri: 'openpiano://library',
        name: 'Classical Piano Library',
        description: 'Summary of the 332 classical pieces and composers built into OpenPiano.',
        mimeType: 'application/json',
      },
      {
        uri: 'openpiano://guide/composing',
        name: 'Composing & Playing Guide',
        description:
          'Quick reference for play_notes, play_chord, ABC notation, and camera controls.',
        mimeType: 'text/markdown',
      },
    ],
  }))

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const { uri } = request.params
    if (uri === 'openpiano://state') {
      let payload: Record<string, unknown>
      try {
        const status = await executor.status()
        const player =
          status.connectedTabs > 0 ? await executor.callTool('get_player_state', {}) : null
        payload = { bridge: status, player }
      } catch (err) {
        payload = {
          bridge: {
            connected: false,
            error: err instanceof Error ? err.message : 'OpenPiano MCP bridge is unreachable.',
          },
          player: null,
        }
      }
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      }
    }
    if (uri === 'openpiano://library') {
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(summarizeLibrary(), null, 2),
          },
        ],
      }
    }
    if (uri === 'openpiano://guide/composing') {
      return {
        contents: [
          {
            uri,
            mimeType: 'text/markdown',
            text: COMPOSING_GUIDE,
          },
        ],
      }
    }
    throw Error(`Unknown resource URI: ${uri}`)
  })

  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: [
      {
        name: 'play-chord-progression',
        description: 'Play a named chord progression on OpenPiano with two-hand voicing.',
        arguments: [
          {
            name: 'progression',
            description: 'Chord symbols or style (e.g. "ii-V-I in C major", "Dm7 G7 Cmaj7").',
            required: true,
          },
          {
            name: 'style',
            description: 'Voicing style: block, arpeggio, or broken.',
            required: false,
          },
        ],
      },
      {
        name: 'compose-piano-piece',
        description: 'Compose and perform an original two-hand piano piece in ABC notation.',
        arguments: [
          {
            name: 'mood',
            description:
              'Musical mood, key, or style (e.g. "nocturne in F minor", "upbeat waltz").',
            required: true,
          },
        ],
      },
    ],
  }))

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const { name, arguments: args } = request.params
    if (name === 'play-chord-progression') {
      const progression = args?.progression || 'Dm7, G7, Cmaj7'
      const style = args?.style || 'arpeggio'
      return {
        description: 'Play a chord progression on OpenPiano',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text:
                `Play the chord progression "${progression}" on OpenPiano using the \`play_chord\` tool ` +
                `with style "${style}" and bass enabled. Report the voiced notes played.`,
            },
          },
        ],
      }
    }
    if (name === 'compose-piano-piece') {
      const mood = args?.mood || 'gentle evening waltz in C major'
      return {
        description: 'Compose and perform a two-hand piano piece',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text:
                `Compose a short, musical two-hand piano piece (${mood}) in ABC 2.1 notation ` +
                `with V:1 (treble) and V:2 clef=bass (left hand), explicit M:, L:, Q:, and K: headers, ` +
                `and perform it on OpenPiano using \`play_music\`. If \`warnings\` report bar-length ` +
                `or voice-alignment issues, fix them and play it again.`,
            },
          },
        ],
      }
    }
    throw Error(`Unknown prompt: ${name}`)
  })

  return server
}
