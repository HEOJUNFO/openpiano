import {
  COMPOSERS,
  COMPOSING_GUIDE,
  PIECES,
  PLAYER_TOOLS,
  findPieceById,
  searchCatalog,
  toPublicPiece,
} from './_catalog.js'

const PROTOCOL_VERSION = '2025-03-26'

const REMOTE_TOOLS = [
  {
    name: 'find_pieces',
    description:
      'Search OpenPiano’s 332-piece built-in classical piano library by composer or work title. Returns piece IDs, durations, direct MIDI URLs, and license attribution.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Search keywords from composer or title, e.g. "chopin nocturne" or "clair de lune".',
        },
        composer: {
          type: 'string',
          description: 'Optional composer name filter, e.g. "Ludwig van Beethoven".',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          default: 10,
          description: 'Maximum number of matching pieces to return (1-50).',
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'get_piece',
    description:
      'Retrieve full metadata, duration, direct MIDI file URL, and CC BY-SA 3.0 DE attribution for one classical piece by its catalog ID (001-332).',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Piece ID from find_pieces, e.g. "041" (Für Elise) or "classics/041.mid".',
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'list_composers',
    description:
      'List all 25 classical composers in the OpenPiano built-in library with piece counts and total repertoire duration.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'list_player_tools',
    description:
      'List all eight live interactive WebMCP and local MCP piano performance tools (play_notes, play_chord, play_music, find_pieces, play_piece, control_playback, configure_player, get_player_state).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
]

const RESOURCES = [
  {
    uri: 'openpiano://library',
    name: 'OpenPiano Classical Library (332 works)',
    description:
      'Complete JSON catalog of all 332 built-in classical piano pieces with direct MIDI URLs.',
    mimeType: 'application/json',
  },
  {
    uri: 'openpiano://guide/composing',
    name: 'OpenPiano ABC & Piano Composing Guide',
    description: 'Instructions and templates for writing two-hand piano pieces in ABC notation.',
    mimeType: 'text/markdown',
  },
]

const PROMPTS = [
  {
    name: 'play-chord-progression',
    description:
      'Build a two-hand pianistic chord progression ready for OpenPiano WebMCP or local MCP.',
    arguments: [
      {
        name: 'mood',
        description: 'Musical mood or genre, e.g. "warm jazz ballad"',
        required: false,
      },
      { name: 'key', description: 'Musical key, e.g. "C major" or "D minor"', required: false },
    ],
  },
  {
    name: 'compose-piano-piece',
    description:
      'Compose a short two-hand solo piano piece in ABC 2.1 notation for OpenPiano play_music.',
    arguments: [
      {
        name: 'style',
        description: 'Style or character, e.g. "nocturne" or "waltz"',
        required: false,
      },
      { name: 'bars', description: 'Approximate number of bars (4-16)', required: false },
    ],
  },
]

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id',
  )
  res.setHeader('MCP-Protocol-Version', PROTOCOL_VERSION)
}

function sendJson(res, status, payload) {
  res.statusCode = status
  setCors(res)
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('RateLimit-Policy', '120;w=60')
  res.setHeader('RateLimit-Limit', '120')
  res.setHeader('RateLimit-Remaining', '119')
  res.setHeader('RateLimit-Reset', '60')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(payload))
}

function rpcOk(id, result) {
  return { jsonrpc: '2.0', id, result }
}

function rpcErr(id, code, message, data) {
  return { jsonrpc: '2.0', id, error: data ? { code, message, data } : { code, message } }
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body)
  return new Promise((resolve, reject) => {
    let text = ''
    req.on('data', (chunk) => {
      text += chunk
      if (text.length > 256_000) reject(new Error('Request payload too large.'))
    })
    req.on('end', () => {
      if (!text.trim()) return resolve(null)
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new Error('Invalid JSON body.'))
      }
    })
    req.on('error', reject)
  })
}

function executeTool(name, args = {}) {
  if (name === 'find_pieces') {
    const limit = Math.max(1, Math.min(50, Number(args.limit ?? 10) || 10))
    const result = searchCatalog({
      q: String(args.query ?? ''),
      composer: String(args.composer ?? ''),
      limit,
      offset: 0,
    })
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: false }
  }
  if (name === 'get_piece') {
    const piece = findPieceById(args.id)
    if (!piece) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              error: 'PIECE_NOT_FOUND',
              message: `No piece found for id "${args.id ?? ''}".`,
              hint: 'Call find_pieces first to discover valid IDs from 001 to 332.',
            }),
          },
        ],
        isError: true,
      }
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(toPublicPiece(piece), null, 2) }],
      isError: false,
    }
  }
  if (name === 'list_composers') {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ total: COMPOSERS.length, composers: COMPOSERS }, null, 2),
        },
      ],
      isError: false,
    }
  }
  if (name === 'list_player_tools') {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              webmcpUrl: 'https://openpiano.net/',
              localMcpBridge: 'ws://127.0.0.1:4177/ws',
              tools: PLAYER_TOOLS,
            },
            null,
            2,
          ),
        },
      ],
      isError: false,
    }
  }
  return null
}

function handleRpc(msg) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcErr(msg?.id ?? null, -32600, 'Invalid JSON-RPC 2.0 request.')
  }
  const { id, method, params = {} } = msg
  if (id === undefined && method.startsWith('notifications/')) return null

  switch (method) {
    case 'initialize':
      return rpcOk(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
          prompts: { listChanged: false },
        },
        serverInfo: {
          name: 'openpiano',
          title: 'OpenPiano MCP Server',
          version: '1.0.0',
        },
        instructions:
          'Query OpenPiano’s 332-piece classical piano catalog and composing guides remotely, or open https://openpiano.net/ for live WebMCP 3D piano playback.',
      })
    case 'ping':
      return rpcOk(id, {})
    case 'tools/list':
      return rpcOk(id, { tools: REMOTE_TOOLS })
    case 'tools/call': {
      const outcome = executeTool(params.name, params.arguments)
      if (!outcome) return rpcErr(id, -32602, `Unknown tool: ${params.name}`)
      return rpcOk(id, outcome)
    }
    case 'resources/list':
      return rpcOk(id, { resources: RESOURCES })
    case 'resources/read': {
      if (params.uri === 'openpiano://library') {
        return rpcOk(id, {
          contents: [
            {
              uri: 'openpiano://library',
              mimeType: 'application/json',
              text: JSON.stringify(PIECES.map(toPublicPiece)),
            },
          ],
        })
      }
      if (params.uri === 'openpiano://guide/composing') {
        return rpcOk(id, {
          contents: [
            {
              uri: 'openpiano://guide/composing',
              mimeType: 'text/markdown',
              text: COMPOSING_GUIDE,
            },
          ],
        })
      }
      return rpcErr(id, -32602, `Unknown resource URI: ${params.uri}`)
    }
    case 'prompts/list':
      return rpcOk(id, { prompts: PROMPTS })
    case 'prompts/get': {
      if (params.name === 'play-chord-progression') {
        const mood = params.arguments?.mood || 'lyrical piano ballad'
        const key = params.arguments?.key || 'C major'
        return rpcOk(id, {
          description: 'Generate a piano chord progression for OpenPiano',
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `Suggest a 4-chord ${mood} progression in ${key} formatted as a JSON payload for OpenPiano's play_chord tool.`,
              },
            },
          ],
        })
      }
      if (params.name === 'compose-piano-piece') {
        const style = params.arguments?.style || 'waltz'
        const bars = params.arguments?.bars || '8'
        return rpcOk(id, {
          description: 'Compose a two-hand ABC notation piece for OpenPiano',
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `Compose a ${bars}-bar ${style} for solo piano in ABC 2.1 notation with V:1 (treble) and V:2 clef=bass (left hand) for OpenPiano's play_music tool.`,
              },
            },
          ],
        })
      }
      return rpcErr(id, -32602, `Unknown prompt: ${params.name}`)
    }
    default:
      return rpcErr(id, -32601, `Method not found: ${method}`)
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    setCors(res)
    res.end()
    return
  }

  if (req.method === 'GET') {
    sendJson(res, 200, {
      name: 'openpiano',
      title: 'OpenPiano MCP Server',
      version: '1.0.0',
      protocolVersion: PROTOCOL_VERSION,
      transport: 'streamable-http',
      endpoint: 'https://openpiano.net/mcp',
      documentationUrl: 'https://openpiano.net/docs',
      serverCardUrl: 'https://openpiano.net/.well-known/mcp/server-card.json',
      tools: REMOTE_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    })
    return
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, OPTIONS')
    sendJson(res, 405, {
      error: {
        code: 'METHOD_NOT_ALLOWED',
        message: 'Send MCP JSON-RPC 2.0 requests via POST https://openpiano.net/mcp.',
        hint: 'Start with {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"client","version":"1.0"}}}',
      },
    })
    return
  }

  try {
    const body = await readBody(req)
    if (Array.isArray(body)) {
      const responses = body.map(handleRpc).filter(Boolean)
      if (!responses.length) {
        res.statusCode = 202
        setCors(res)
        res.end()
        return
      }
      sendJson(res, 200, responses)
      return
    }
    const response = handleRpc(body)
    if (!response) {
      res.statusCode = 202
      setCors(res)
      res.end()
      return
    }
    sendJson(res, 200, response)
  } catch (err) {
    sendJson(res, 400, rpcErr(null, -32700, err instanceof Error ? err.message : 'Parse error'))
  }
}
