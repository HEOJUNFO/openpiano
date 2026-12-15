import {
  COMPOSERS,
  PIECES,
  PLAYER_TOOLS,
  findPieceById,
  searchCatalog,
  toPublicPiece,
} from './_catalog.js'

function sendJson(res, status, payload, cache = 'public, max-age=300') {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept')
  res.setHeader('API-Version', '1.0.0')
  res.setHeader('RateLimit-Policy', '120;w=60')
  res.setHeader('RateLimit-Limit', '120')
  res.setHeader('RateLimit-Remaining', '119')
  res.setHeader('RateLimit-Reset', '60')
  res.setHeader('Cache-Control', cache)
  res.end(JSON.stringify(payload))
}

function sendError(res, status, code, message, hint) {
  sendJson(
    res,
    status,
    {
      error: {
        code,
        message,
        hint,
        docs: 'https://openpiano.net/docs',
        openapi: 'https://openpiano.net/openapi.json',
      },
    },
    'no-store',
  )
}

export default function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept')
    res.end()
    return
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD, OPTIONS')
    sendError(
      res,
      405,
      'METHOD_NOT_ALLOWED',
      `HTTP method ${req.method} is not supported on this read-only API.`,
      'Use GET to query OpenPiano catalog and tool metadata, or POST https://openpiano.net/mcp for MCP JSON-RPC.',
    )
    return
  }

  const url = new URL(req.url, 'https://openpiano.net')
  const rawRoute = url.searchParams.get('route') ?? url.pathname.replace(/^\/api\/v1\/?/, '')
  const route = rawRoute.replace(/^\/+|\/+$/g, '')

  if (route === '' || route === 'health') {
    const includeCapabilities = url.searchParams.get('capabilities') !== 'false'
    sendJson(res, 200, {
      status: 'ok',
      service: 'openpiano',
      version: '1.0.0',
      pieces: PIECES.length,
      composers: COMPOSERS.length,
      audio: '48 kHz 16-bit stereo lossless FLAC (Accurate-Salamander Grand Piano V6.3)',
      mcpEndpoint: 'https://openpiano.net/mcp',
      openapi: 'https://openpiano.net/openapi.json',
      ...(includeCapabilities
        ? { capabilities: ['rest-v1', 'streamable-http-mcp', 'webmcp'] }
        : {}),
    })
    return
  }

  if (route === 'pieces') {
    const q = url.searchParams.get('q') ?? ''
    const composer = url.searchParams.get('composer') ?? ''
    const limitParam = url.searchParams.get('limit')
    const offsetParam = url.searchParams.get('offset')
    const limit = limitParam === null ? 20 : Number(limitParam)
    const offset = offsetParam === null ? 0 : Number(offsetParam)

    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      sendError(
        res,
        400,
        'INVALID_LIMIT',
        'Query parameter `limit` must be an integer between 1 and 100.',
        'Example: GET /api/v1/pieces?q=chopin&limit=10',
      )
      return
    }
    if (!Number.isInteger(offset) || offset < 0) {
      sendError(
        res,
        400,
        'INVALID_OFFSET',
        'Query parameter `offset` must be a non-negative integer.',
        'Example: GET /api/v1/pieces?limit=20&offset=0',
      )
      return
    }

    sendJson(res, 200, searchCatalog({ q, composer, limit, offset }))
    return
  }

  if (route.startsWith('pieces/')) {
    const id = decodeURIComponent(route.slice('pieces/'.length))
    const piece = findPieceById(id)
    if (!piece) {
      sendError(
        res,
        404,
        'PIECE_NOT_FOUND',
        `No classical piece with id "${id}" exists in the OpenPiano catalog.`,
        'Search valid piece IDs with GET /api/v1/pieces?q=beethoven (IDs run from 001 to 332).',
      )
      return
    }
    sendJson(res, 200, toPublicPiece(piece))
    return
  }

  if (route === 'composers') {
    const sort = url.searchParams.get('sort') ?? 'name'
    if (sort !== 'name' && sort !== 'pieces') {
      sendError(
        res,
        400,
        'INVALID_SORT',
        'Query parameter `sort` must be "name" or "pieces".',
        'Example: GET /api/v1/composers?sort=pieces',
      )
      return
    }
    const list =
      sort === 'pieces'
        ? [...COMPOSERS].sort((a, b) => b.pieceCount - a.pieceCount || a.name.localeCompare(b.name))
        : COMPOSERS
    sendJson(res, 200, {
      total: list.length,
      composers: list,
    })
    return
  }

  if (route === 'tools') {
    const transport = url.searchParams.get('transport') ?? ''
    if (transport && !['webmcp', 'local-mcp', 'remote-mcp'].includes(transport)) {
      sendError(
        res,
        400,
        'INVALID_TRANSPORT',
        'Query parameter `transport` must be "webmcp", "local-mcp", or "remote-mcp".',
        'Example: GET /api/v1/tools?transport=webmcp',
      )
      return
    }
    const filtered = transport
      ? PLAYER_TOOLS.filter((t) => t.transport.includes(transport))
      : PLAYER_TOOLS
    sendJson(res, 200, {
      total: filtered.length,
      webmcpUrl: 'https://openpiano.net/',
      mcpEndpoint: 'https://openpiano.net/mcp',
      tools: filtered,
    })
    return
  }

  sendError(
    res,
    404,
    'ENDPOINT_NOT_FOUND',
    `API endpoint "/api/v1/${route}" does not exist.`,
    'Available endpoints: /api/v1/health, /api/v1/pieces, /api/v1/pieces/{id}, /api/v1/composers, /api/v1/tools.',
  )
}
