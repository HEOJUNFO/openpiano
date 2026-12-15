import { findPieceById } from './_catalog.js'
import { renderOgPng } from './_og-render.js'

const CACHE_CONTROL = 'public, max-age=86400, s-maxage=31536000, stale-while-revalidate=604800'

export default async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') {
    res.statusCode = 405
    res.setHeader('Allow', 'GET, HEAD')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or HEAD.' } }))
    return
  }

  const parsed = new URL(req.url || '/', 'https://openpiano.net')
  const rawId = (parsed.searchParams.get('id') ?? parsed.searchParams.get('piece') ?? '').trim()

  let piece = null
  if (rawId) {
    const idMatch = rawId.match(/^(\d{1,3})(?:-[a-z0-9-]+)?$/i)
    const normalizedId = idMatch ? idMatch[1].padStart(3, '0') : rawId
    piece = findPieceById(normalizedId) ?? null
    if (!piece) {
      res.statusCode = 404
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'public, max-age=60')
      res.end(
        JSON.stringify({
          error: {
            code: 'PIECE_NOT_FOUND',
            message: `No piece found for id "${rawId}".`,
          },
        }),
      )
      return
    }
  }

  try {
    const png = await renderOgPng(piece)
    res.statusCode = 200
    res.setHeader('Content-Type', 'image/png')
    res.setHeader('Content-Length', String(png.length))
    res.setHeader('Cache-Control', CACHE_CONTROL)
    res.end(method === 'HEAD' ? undefined : png)
  } catch (err) {
    res.statusCode = 500
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(
      JSON.stringify({
        error: {
          code: 'OG_RENDER_FAILED',
          message: err instanceof Error ? err.message : 'Failed to render OpenGraph image.',
        },
      }),
    )
  }
}
