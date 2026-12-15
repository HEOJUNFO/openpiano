import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { DEFAULT_MCP_BRIDGE_PORT } from '../../agent/src/index'
import {
  defaultPort,
  OPENPIANO_VERSION,
  parseEnvOrigins,
  parsePort,
  RemoteBridgeClient,
  startMcpServer,
} from '../../mcp/src/index'
import { findPiece, parseChord, pieceId, pieces, searchPieces } from '../../score/src/index'
import {
  buildAppUrl,
  DEFAULT_WINDOW_SIZE,
  openBrowserUrl,
  openStandaloneApp,
  parseWindowSize,
  type WindowSize,
} from './browser'

const VERSION = OPENPIANO_VERSION

function printHelp() {
  process.stderr.write(
    [
      `OpenPiano CLI v${VERSION} - 3D Concert Piano MIDI Player & MCP Server`,
      '',
      'Usage:',
      '  openpiano [mcp] [options]        Start the MCP server (default: stdio)',
      '  openpiano app [options]          Open OpenPiano in Chrome standalone app mode',
      '  openpiano open [options]         Open OpenPiano in your browser (add --app for standalone)',
      `  openpiano pieces [query] [opts]  Search all ${pieces.length} built-in classical piano works`,
      '  openpiano play <input> [opts]    Play a chord, progression, or piece on a connected tab',
      '',
      'App / Open Options:',
      '  --app / --no-app          Launch Chrome/Chromium as a standalone chromeless app window',
      '  --size <WxH>              Window size in standalone mode (default: 1280x720)',
      '  --browser <path>          Path to Chrome/Chromium binary (or set OPENPIANO_BROWSER)',
      `  --port <n>                Bridge port to pair with (default: ${DEFAULT_MCP_BRIDGE_PORT})`,
      '  --url <url>               Custom OpenPiano URL (default: https://openpiano.net)',
      '  --no-mcp                  Open without appending ?mcp=... pairing parameter',
      '',
      'MCP Options:',
      '  --transport <stdio|http>  MCP transport mode (default: stdio)',
      '  --http                    Shorthand for --transport http (Streamable HTTP)',
      '  --app                     Also open OpenPiano in standalone Chrome app mode once ready',
      '  --size <WxH>              Window size when --app is used (default: 1280x720)',
      '  --browser <path>          Browser binary path when --app is used',
      '  --url <url>               Custom OpenPiano URL when --app is used',
      `  --port <n>                Local bridge/HTTP port (default: ${DEFAULT_MCP_BRIDGE_PORT})`,
      '  --host <ip>               Bind host (default: 127.0.0.1)',
      '  --allow-origin <origin>   Extra allowed browser Origin for WebSocket bridge',
      '  --local-only              Only allow loopback origins (disable openpiano.net pairing)',
      '  --no-static               Disable serving built local dist/ on the bridge HTTP port',
      '',
      'Pieces Options:',
      '  --limit <n>               Max results to show (default: 15)',
      '  --json                    Print JSON output',
      '',
      'Play Options:',
      '  --style <block|arpeggio|broken>  Chord voicing style (default: arpeggio)',
      `  --port <n>                       Bridge port (default: ${DEFAULT_MCP_BRIDGE_PORT})`,
      '  --host <ip>                      Bridge host (default: 127.0.0.1)',
      '',
      'General:',
      '  -v, --version             Show version',
      '  -h, --help                Show this help text',
      '',
      'Docs: https://openpiano.net/docs',
      '',
    ].join('\n'),
  )
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

async function launchWindow(
  url: string,
  options: { app: boolean; browser?: string; size: WindowSize },
  stream: NodeJS.WriteStream,
  labelPrefix = '',
) {
  if (!options.app) {
    stream.write(`${labelPrefix}Opening ${url}\n`)
    await openBrowserUrl(url)
    return
  }
  const outcome = await openStandaloneApp(url, {
    browser: options.browser,
    size: options.size,
  })
  if (outcome.launched === 'app') {
    stream.write(
      labelPrefix
        ? `${labelPrefix}${url}\n`
        : `Opening OpenPiano app window (${options.size.width}x${options.size.height}): ${url}\n`,
    )
  } else {
    process.stderr.write(
      'Chrome/Chromium not found for standalone app mode (set --browser <path> or OPENPIANO_BROWSER). Opening in your default browser instead.\n',
    )
    if (stream === process.stdout) stream.write(`Opening ${url}\n`)
  }
}

function runPieces(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    strict: true,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      json: { type: 'boolean', default: false },
      limit: { type: 'string' },
    },
  })
  if (values.help) {
    printHelp()
    return
  }
  let limit = 15
  if (values.limit !== undefined) {
    const parsed = Number(values.limit)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > pieces.length) {
      throw Error(`Invalid --limit "${values.limit}" (expected 1..${pieces.length}).`)
    }
    limit = parsed
  }

  const query = positionals.join(' ').trim()
  const matches = searchPieces(pieces, query)
  const slice = matches.slice(0, limit)
  if (values.json) {
    process.stdout.write(
      JSON.stringify(
        {
          total: matches.length,
          pieces: slice.map((p) => ({
            id: pieceId(p),
            path: p.path,
            title: p.title,
            composer: p.composer,
            seconds: p.seconds,
          })),
        },
        null,
        2,
      ) + '\n',
    )
    return
  }
  if (!slice.length) {
    process.stdout.write(`No pieces matched "${query}".\n`)
    return
  }
  for (const p of slice) {
    process.stdout.write(
      `${pieceId(p)}  ${formatDuration(p.seconds).padStart(5)}  ${p.composer} - ${p.title}\n`,
    )
  }
  if (matches.length > slice.length) {
    process.stdout.write(`...and ${matches.length - slice.length} more (use --limit to see more)\n`)
  }
}

async function runPlay(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    strict: true,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      style: { type: 'string', default: 'arpeggio' },
      port: { type: 'string' },
      host: { type: 'string' },
    },
  })
  if (values.help) {
    printHelp()
    return
  }
  const target = positionals.join(' ').trim()
  if (!target) {
    throw Error(
      'Provide a chord (e.g. "Cmaj7", "Dm7 | G7 | Cmaj7") or piece query (e.g. "clair de lune").',
    )
  }

  const port = values.port !== undefined ? parsePort(values.port, false) : defaultPort()
  const host = values.host ?? (process.env.OPENPIANO_MCP_HOST || '127.0.0.1')
  const client = new RemoteBridgeClient(host, port)

  const tokens = target
    .split(/[|,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const isChordInput =
    tokens.length > 0 &&
    tokens.every((tok) => {
      try {
        parseChord(tok)
        return true
      } catch {
        return false
      }
    })

  let result: Record<string, unknown>
  if (isChordInput) {
    result = await client.callTool('play_chord', {
      chords: tokens,
      style: values.style,
    })
  } else {
    const piece = findPiece(pieces, target) ?? searchPieces(pieces, target)[0]
    if (!piece) throw Error(`No piece or chord matched "${target}".`)
    result = await client.callTool('play_piece', { id: piece.path })
  }

  if (
    !result.ok &&
    typeof result.error === 'string' &&
    /Failed to reach OpenPiano bridge|fetch failed|ECONNREFUSED/i.test(result.error)
  ) {
    throw Error(
      `Could not reach local OpenPiano bridge at http://${host}:${port}. ` +
        'Start it with "openpiano mcp --http --app" (or run "openpiano" and "openpiano app").',
    )
  }

  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  if (!result.ok) process.exitCode = 1
}

async function runOpen(args: string[], defaultApp = false) {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      app: { type: 'boolean' },
      'no-app': { type: 'boolean' },
      'no-mcp': { type: 'boolean', default: false },
      port: { type: 'string' },
      size: { type: 'string' },
      'window-size': { type: 'string' },
      browser: { type: 'string' },
      url: { type: 'string' },
    },
  })
  if (values.help) {
    printHelp()
    return
  }

  const app = values['no-app'] ? false : (values.app ?? defaultApp)
  const port = values.port !== undefined ? parsePort(values.port, false) : defaultPort()
  const rawSize = values.size ?? values['window-size']
  const size = rawSize ? parseWindowSize(rawSize) : DEFAULT_WINDOW_SIZE
  const url = buildAppUrl({
    baseUrl: values.url,
    port,
    defaultPort: DEFAULT_MCP_BRIDGE_PORT,
    mcp: !values['no-mcp'],
  })

  await launchWindow(url, { app, browser: values.browser, size }, process.stdout)
}

async function runMcp(args: string[]) {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      http: { type: 'boolean', default: false },
      stdio: { type: 'boolean', default: false },
      transport: { type: 'string' },
      port: { type: 'string' },
      host: { type: 'string' },
      'allow-origin': { type: 'string', multiple: true },
      'local-only': { type: 'boolean', default: false },
      'no-static': { type: 'boolean', default: false },
      app: { type: 'boolean', default: false },
      size: { type: 'string' },
      'window-size': { type: 'string' },
      browser: { type: 'string' },
      url: { type: 'string' },
    },
  })

  if (values.help) {
    printHelp()
    return
  }

  let transport: 'stdio' | 'http' = values.http ? 'http' : 'stdio'
  if (values.transport) {
    if (values.transport !== 'stdio' && values.transport !== 'http') {
      throw Error(`Unknown transport "${values.transport}". Use stdio or http.`)
    }
    transport = values.transport
  } else if (values.stdio) {
    transport = 'stdio'
  }

  const rawSize = values.size ?? values['window-size']
  const size = rawSize ? parseWindowSize(rawSize) : DEFAULT_WINDOW_SIZE
  const localOnly = Boolean(values['local-only'])

  await startMcpServer({
    transport,
    host: values.host ?? (process.env.OPENPIANO_MCP_HOST || '127.0.0.1'),
    port: values.port !== undefined ? parsePort(values.port, true) : defaultPort(),
    allowOrigins: [...parseEnvOrigins(), ...(values['allow-origin'] ?? [])],
    localOnly,
    serveStatic: !values['no-static'],
    repoDistDir: resolve(import.meta.dirname, '../../../dist'),
    onReady: values.app
      ? async ({ boundPort, appUrl }) => {
          if (localOnly && !values.url && !appUrl) {
            throw Error(
              'Cannot combine --local-only and --app without a local build or --url (for example, --url http://127.0.0.1:5187).',
            )
          }
          const url = buildAppUrl({
            baseUrl: values.url ?? appUrl,
            port: boundPort,
            defaultPort: DEFAULT_MCP_BRIDGE_PORT,
            mcp: true,
          })
          await launchWindow(
            url,
            { app: true, browser: values.browser, size },
            process.stderr,
            'OpenPiano Standalone App:      ',
          )
        }
      : undefined,
  })
}

async function main() {
  const argv = process.argv.slice(2)
  const first = argv[0]
  if (first === '-h' || first === '--help') {
    printHelp()
    return
  }
  if (first === '-v' || first === '--version') {
    process.stdout.write(`openpiano ${VERSION}\n`)
    return
  }
  if (first === 'pieces') {
    runPieces(argv.slice(1))
    return
  }
  if (first === 'play') {
    await runPlay(argv.slice(1))
    return
  }
  if (first === 'app') {
    await runOpen(argv.slice(1), true)
    return
  }
  if (first === 'open') {
    await runOpen(argv.slice(1), false)
    return
  }
  if (first === 'mcp') {
    await runMcp(argv.slice(1))
    return
  }
  await runMcp(argv)
}

main().catch((err) => {
  process.stderr.write(`openpiano error: ${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
