import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { formatDuration } from './_catalog.js'

const require = createRequire(import.meta.url)

const BG_DATA_URI =
  'data:image/jpeg;base64,' +
  readFileSync(new URL('./_og-assets/bg.jpg', import.meta.url)).toString('base64')

const FONT_BUFFERS = [
  new Uint8Array(readFileSync(new URL('./_og-assets/newsreader-400.ttf', import.meta.url))),
  new Uint8Array(readFileSync(new URL('./_og-assets/dm-sans-400.ttf', import.meta.url))),
  new Uint8Array(readFileSync(new URL('./_og-assets/dm-sans-500.ttf', import.meta.url))),
]

let wasmReady

async function ensureWasm() {
  if (!wasmReady) {
    const wasmBytes = readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm'))
    wasmReady = initWasm(wasmBytes)
  }
  await wasmReady
}

function escapeXml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** Wrap text cleanly into at most `maxLines` lines by approximate character width. */
function wrapLines(text, maxCharsPerLine, maxLines) {
  const words = String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length) return ['']
  const lines = []
  let current = ''
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    const next = current ? `${current} ${word}` : word
    if (next.length <= maxCharsPerLine || !current) {
      current = next
    } else {
      lines.push(current)
      current = word
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ')
        if (rest.length <= maxCharsPerLine) {
          lines.push(rest)
        } else {
          let trimmed = rest.slice(0, Math.max(1, maxCharsPerLine - 1)).trimEnd()
          const lastSpace = trimmed.lastIndexOf(' ')
          if (lastSpace > maxCharsPerLine * 0.6) trimmed = trimmed.slice(0, lastSpace)
          lines.push(trimmed + '…')
        }
        return lines
      }
    }
  }
  if (current) lines.push(current)
  return lines.slice(0, maxLines)
}

/** Latest thickened, anti-aliased calligraphic OP monogram paths (632x460 space). */
const MARK_DEFS = `<linearGradient id="og-o" x1=".13" x2=".85" y2="1"><stop stop-color="#fff2d5"/><stop offset=".28" stop-color="#e9c58d"/><stop offset=".57" stop-color="#c49b66"/><stop offset=".83" stop-color="#e8c38b"/><stop offset="1" stop-color="#fff0d0"/></linearGradient><linearGradient id="og-s" x2=".25" y2="1"><stop stop-color="#a77e4d"/><stop offset=".24" stop-color="#d6ae77"/><stop offset=".72" stop-color="#e4bf85"/><stop offset="1" stop-color="#f6d9a4"/></linearGradient><linearGradient id="og-w" y1=".7" y2=".3"><stop stop-color="#d1ad78"/><stop offset=".28" stop-color="#fff1d0"/><stop offset=".57" stop-color="#fff5df"/><stop offset=".75" stop-color="#f2d5a3"/><stop offset=".9" stop-color="#c69e6a"/><stop offset="1" stop-color="#e4bc83"/></linearGradient>`

const MARK_PATHS = `<path fill="url(#og-o)" d="M243 0c104 0 187 85 187 189s-83 187-186 187S52 293 52 190 141 0 243 0Zm0 14c-86 0-155 79-155 176s70 172 156 172 154-78 154-173S329 14 243 14Z"/><path fill="url(#og-s)" d="M398 163l27-17c4 14 5 28 5 43v218c0 31 9 41 51 42v11H347v-11c42-1 51-11 51-42Z"/><path fill="url(#og-w)" d="M0 267c22 50 56 68 109 60 95-10 181-114 289-170 43-22 85-32 121-30 67 1 112 38 112 91 0 67-56 109-130 109h-71v-14h71c55 0 95-35 95-94 0-46-32-78-78-78-44-2-80 11-116 29-109 56-193 159-291 166C57 343 23 324 0 267Z"/>`

/**
 * Build the 1200x630 OpenGraph SVG.
 * Keeps the 3D upright piano scene 100% undimmed; places the latest OP monogram brand
 * in the natural dark top-left studio space and a compact obsidian-glass info plaque in
 * the naturally dark bottom-left ebony keybed corner.
 */
export function buildOgSvg(piece = null) {
  let cardSvg = ''

  if (piece) {
    const title = String(piece.title ?? '').trim()
    const composer = String(piece.composer ?? '')
      .trim()
      .toUpperCase()
    const duration = formatDuration(piece.seconds)
    const eyebrow = composer ? `${composer}  ·  ${duration}` : duration
    const footer = 'openpiano.net  ·  WebGL MIDI piano player'

    let titleSize = 38
    let maxChars = 30
    if (title.length > 52) {
      titleSize = 27
      maxChars = 42
    } else if (title.length > 30) {
      titleSize = 31
      maxChars = 37
    }

    const lines = wrapLines(title, maxChars, 2)
    const lineHeight = Math.round(titleSize * 1.2)
    const padX = 28
    const padTop = 24
    const padBot = 24

    // Tightly size the card width to its content so more of the undimmed piano stays uncovered.
    const maxTitlePx = Math.max(...lines.map((l) => l.length * titleSize * 0.5))
    const eyebrowPx = eyebrow.length * 9.8
    const footerPx = footer.length * 8.1
    const cardW = Math.min(
      648,
      Math.max(396, Math.ceil(Math.max(maxTitlePx, eyebrowPx, footerPx) + padX * 2 + 12)),
    )

    const eyebrowH = 14
    const eyebrowGap = 14
    const titleBlockH = lines.length * lineHeight
    const footerGap = 12
    const footerH = 16
    const cardH = padTop + eyebrowH + eyebrowGap + titleBlockH + footerGap + footerH + padBot
    const cardX = 44
    const cardY = 588 - cardH

    const eyebrowY = cardY + padTop + 11
    const firstLineY = eyebrowY + eyebrowGap + Math.round(titleSize * 0.78)
    const footerY = cardY + cardH - padBot - 2

    const titleTspans = lines
      .map(
        (line, idx) =>
          `<text x="${cardX + padX}" y="${firstLineY + idx * lineHeight}" font-family="Newsreader 48pt" font-size="${titleSize}" fill="#f7efe2" letter-spacing="-0.4">${escapeXml(line)}</text>`,
      )
      .join('')

    cardSvg = `
      <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="18" fill="#090706" fill-opacity="0.82" stroke="#e5c393" stroke-opacity="0.28" stroke-width="1.5"/>
      <text x="${cardX + padX}" y="${eyebrowY}" font-family="DM Sans Medium" font-size="13.5" fill="#e5c393" letter-spacing="2">${escapeXml(eyebrow)}</text>
      ${titleTspans}
      <text x="${cardX + padX}" y="${footerY}" font-family="DM Sans" font-size="15" fill="#c7b9a5">${escapeXml(footer)}</text>
    `
  } else {
    const descLines = [
      'WebGL MIDI piano player with photo-realistic render,',
      'automated fingering, and MCP control',
    ]
    const cardX = 44
    const cardW = 632
    const cardH = 132
    const cardY = 588 - cardH
    const padX = 28

    cardSvg = `
      <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="18" fill="#090706" fill-opacity="0.82" stroke="#e5c393" stroke-opacity="0.28" stroke-width="1.5"/>
      <text x="${cardX + padX}" y="${cardY + 34}" font-family="DM Sans Medium" font-size="13" fill="#e5c393" letter-spacing="2.2">OPENPIANO.NET</text>
      <text x="${cardX + padX}" y="${cardY + 70}" font-family="Newsreader 48pt" font-size="25.5" fill="#f7efe2" letter-spacing="-0.2">${escapeXml(descLines[0])}</text>
      <text x="${cardX + padX}" y="${cardY + 104}" font-family="Newsreader 48pt" font-size="25.5" fill="#f7efe2" letter-spacing="-0.2">${escapeXml(descLines[1])}</text>
    `
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" shape-rendering="geometricPrecision">
  <defs>
    ${MARK_DEFS}
    <filter id="brand-shadow" x="-15%" y="-15%" width="130%" height="140%">
      <feDropShadow dx="0" dy="2" stdDeviation="6" flood-color="#000000" flood-opacity="0.65"/>
    </filter>
  </defs>
  <image x="0" y="0" width="1200" height="630" href="${BG_DATA_URI}" preserveAspectRatio="xMidYMid slice"/>
  <g filter="url(#brand-shadow)">
    <g transform="translate(46 42) scale(0.1044)">
      ${MARK_PATHS}
    </g>
    <text x="128" y="80" font-family="Newsreader 48pt" font-size="40" fill="#f7efe2" letter-spacing="-0.5">OpenPiano</text>
  </g>
  ${cardSvg}
</svg>`
}

/** Render a crisp 1200x630 PNG buffer for either the default site or a specific piece. */
export async function renderOgPng(piece = null) {
  await ensureWasm()
  const svg = buildOgSvg(piece)
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: {
      fontBuffers: FONT_BUFFERS,
      loadSystemFonts: false,
      defaultFontFamily: 'DM Sans',
    },
  })
  const rendered = resvg.render()
  return rendered.asPng()
}
