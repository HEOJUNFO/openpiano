import { readFileSync } from 'node:fs'
import { findPieceById, formatDuration, SITE_DESCRIPTION } from './_catalog.js'

const CACHE_CONTROL = 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800'

let cachedTemplate

function getIndexTemplate() {
  if (cachedTemplate !== undefined) return cachedTemplate
  cachedTemplate = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8')
  return cachedTemplate
}

function escapeHtmlAttr(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function replaceMetaByName(html, attr, key, content) {
  const escaped = escapeHtmlAttr(content)
  const pattern = new RegExp(
    `(<meta\\s+[^>]*${attr}="${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*content=")[^"]*("[^>]*>)`,
    'i',
  )
  return html.replace(pattern, `$1${escaped}$2`)
}

export function renderPieceHtml(template, piece) {
  if (!piece) return template

  const duration = formatDuration(piece.seconds)
  const pageTitle = `${piece.title} — ${piece.composer} | OpenPiano`
  const ogTitle = `${piece.title} — ${piece.composer}`
  const description = `Watch and hear ${piece.title} by ${piece.composer} (${duration}) on OpenPiano — ${SITE_DESCRIPTION}.`
  const ogImage = `https://openpiano.net/og/piece/${piece.slug}.png`
  const ogAlt = `${piece.title} by ${piece.composer} played on OpenPiano 3D upright piano`

  let html = template
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtmlAttr(pageTitle)}</title>`)
  html = html.replace(
    /(<link\s+rel="canonical"\s+href=")[^"]*("\s*\/?>)/i,
    `$1${escapeHtmlAttr(piece.playUrl)}$2`,
  )
  html = replaceMetaByName(html, 'name', 'description', description)
  html = replaceMetaByName(html, 'property', 'og:url', piece.playUrl)
  html = replaceMetaByName(html, 'property', 'og:title', ogTitle)
  html = replaceMetaByName(html, 'property', 'og:description', description)
  html = replaceMetaByName(html, 'property', 'og:image', ogImage)
  html = replaceMetaByName(html, 'property', 'og:image:secure_url', ogImage)
  html = replaceMetaByName(html, 'property', 'og:image:type', 'image/png')
  html = replaceMetaByName(html, 'property', 'og:image:alt', ogAlt)
  html = replaceMetaByName(html, 'name', 'twitter:title', ogTitle)
  html = replaceMetaByName(html, 'name', 'twitter:description', description)
  html = replaceMetaByName(html, 'name', 'twitter:image', ogImage)
  html = replaceMetaByName(html, 'name', 'twitter:image:alt', ogAlt)
  return html
}

export default function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') {
    res.statusCode = 405
    res.setHeader('Allow', 'GET, HEAD')
    res.end('Method Not Allowed')
    return
  }

  const parsed = new URL(req.url || '/', 'https://openpiano.net')
  const rawId = (parsed.searchParams.get('id') ?? '').trim()
  const idMatch = rawId.match(/^(\d{1,3})(?:-[a-z0-9-]+)?$/i)
  const piece = idMatch ? (findPieceById(idMatch[1].padStart(3, '0')) ?? null) : null

  const html = renderPieceHtml(getIndexTemplate(), piece)
  res.statusCode = 200
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', CACHE_CONTROL)
  res.end(method === 'HEAD' ? undefined : html)
}
