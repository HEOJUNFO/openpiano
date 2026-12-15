import {
  COMPOSERS,
  COMPOSING_GUIDE,
  PIECES,
  PLAYER_TOOLS,
  findPieceById,
  searchCatalog,
  toPublicPiece,
} from './_catalog.js'
import { applyRateLimit } from './_rate-limit.js'

const PROTOCOL_VERSION = '2025-03-26'
const MAX_BODY_BYTES = 256_000
const MAX_BATCH_SIZE = 20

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
      'List all interactive WebMCP, local MCP, and remote MCP piano tools (play_notes, play_chord, play_music, find_pieces, play_piece, control_playback, configure_player, get_player_state).',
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
    name: 'OpenPiano Classical Library Summary (332 works)',
    description:
      'Composer counts and catalog summary for OpenPiano’s 332 built-in classical piano pieces (use find_pieces or /api/v1/pieces to query individual works).',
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
        name: 'progression',
        description: 'Chord symbols or mood, e.g. "ii-V-I in C major" or "Dm7 G7 Cmaj7"',
        required: false,
      },
      {
        name: 'style',
        description: 'Voicing style: block, arpeggio, or broken',
        required: false,
      },
    ],
  },
  {
    name: 'compose-piano-piece',
    description:
      'Compose a short two-hand solo piano piece in ABC 2.1 notation for OpenPiano play_music.',
    arguments: [
      {
        name: 'mood',
        description: 'Style, key, or mood, e.g. "nocturne in F minor" or "waltz"',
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
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
}

function sendJson(res, status, payload) {
  res.statusCode = status
  setCors(res)
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(payload))
}

function rpcOk(id, result) {
  return { jsonrpc: '2.0', id, result }
}

function rpcErr(id, code, message, data) {
  return { jsonrpc: '2.0', id, error: data ? { code, message, data } : { code, message } }
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function readBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        return Promise.reject(new Error('Request payload too large.'))
      }
      if (!req.body.trim()) return Promise.resolve(null)
      try {
        return Promise.resolve(JSON.parse(req.body))
      } catch {
        return Promise.reject(new Error('Invalid JSON body.'))
      }
    }
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > MAX_BODY_BYTES) {
        return Promise.reject(new Error('Request payload too large.'))
      }
      const text = req.body.toString('utf8').trim()
      if (!text) return Promise.resolve(null)
      try {
        return Promise.resolve(JSON.parse(text))
      } catch {
        return Promise.reject(new Error('Invalid JSON body.'))
      }
    }
    if (typeof req.body === 'object') return Promise.resolve(req.body)
  }
  return new Promise((resolve, reject) => {
    const chunks = []
    let bytes = 0
    let done = false
    const fail = (err) => {
      if (done) return
      done = true
      reject(err)
    }
    req.on('data', (chunk) => {
      if (done) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8')
      bytes += buf.length
      if (bytes > MAX_BODY_BYTES) {
        req.destroy?.()
        fail(new Error('Request payload too large.'))
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => {
      if (done) return
      done = true
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) return resolve(null)
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new Error('Invalid JSON body.'))
      }
    })
    req.on('error', fail)
  })
}

function executeTool(name, rawArgs) {
  const args = isPlainObject(rawArgs) ? rawArgs : {}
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
  if (!isPlainObject(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcErr(msg?.id ?? null, -32600, 'Invalid JSON-RPC 2.0 request.')
  }
  const { id, method } = msg
  // Per JSON-RPC 2.0 section 4.1, any request omitting `id` is a notification and gets no response.
  if (id === undefined) return null

  if (msg.params !== undefined && !isPlainObject(msg.params)) {
    return rpcErr(id, -32602, 'Invalid params: expected a JSON object.')
  }
  const params = msg.params ?? {}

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
      if (typeof params.name !== 'string' || !params.name) {
        return rpcErr(id, -32602, 'Missing required string parameter `name`.')
      }
      if (params.arguments !== undefined && !isPlainObject(params.arguments)) {
        return rpcErr(id, -32602, 'Invalid `arguments`: expected a JSON object.')
      }
      const outcome = executeTool(params.name, params.arguments)
      if (!outcome) return rpcErr(id, -32602, `Unknown tool: ${params.name}`)
      return rpcOk(id, outcome)
    }
    case 'resources/list':
      return rpcOk(id, { resources: RESOURCES })
    case 'resources/read': {
      if (params.uri === 'openpiano://library') {
        const summary = {
          total_pieces: PIECES.length,
          composers: COMPOSERS.map((c) => ({ composer: c.name, pieces: c.pieceCount })),
          catalog_api: 'https://openpiano.net/api/v1/pieces',
        }
        return rpcOk(id, {
          contents: [
            {
              uri: 'openpiano://library',
              mimeType: 'application/json',
              text: JSON.stringify(summary, null, 2),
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
      const promptArgs = isPlainObject(params.arguments) ? params.arguments : {}
      if (params.name === 'play-chord-progression') {
        const progression = promptArgs.progression || promptArgs.mood || 'Dm7, G7, Cmaj7'
        const style = promptArgs.style || 'arpeggio'
        return rpcOk(id, {
          description: 'Generate a piano chord progression for OpenPiano',
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `Suggest or play the chord progression "${progression}" in "${style}" style formatted for OpenPiano's play_chord tool.`,
              },
            },
          ],
        })
      }
      if (params.name === 'compose-piano-piece') {
        const mood = promptArgs.mood || promptArgs.style || 'gentle evening waltz in C major'
        const bars = promptArgs.bars || '8'
        return rpcOk(id, {
          description: 'Compose a two-hand ABC notation piece for OpenPiano',
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `Compose a ${bars}-bar piece (${mood}) for solo piano in ABC 2.1 notation with V:1 (treble) and V:2 clef=bass (left hand) for OpenPiano's play_music tool.`,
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

  const rate = applyRateLimit(req, res)
  if (!rate.allowed) {
    sendJson(res, 429, {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Wait before retrying.',
        hint: `Retry after ${rate.resetSeconds} seconds.`,
      },
    })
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
      if (body.length === 0) {
        sendJson(res, 400, rpcErr(null, -32600, 'Invalid Request: batch array must not be empty.'))
        return
      }
      if (body.length > MAX_BATCH_SIZE) {
        sendJson(
          res,
          400,
          rpcErr(null, -32600, `Batch size exceeds maximum of ${MAX_BATCH_SIZE} requests.`),
        )
        return
      }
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
    const message = err instanceof Error ? err.message : 'Parse error'
    const status = message === 'Request payload too large.' ? 413 : 400
    sendJson(res, status, rpcErr(null, -32700, message))
  }
}
