import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { DEFAULT_MCP_BRIDGE_PORT } from '../../agent/src/index'
import {
  acquireBridge,
  BridgeHub,
  createOpenPianoMcpServer,
  RemoteBridgeClient,
} from '../../mcp/src/index'
import { parseChord, pieces, searchPieces } from '../../score/src/index'
import {
  buildAppUrl,
  DEFAULT_WINDOW_SIZE,
  openBrowserUrl,
  openStandaloneApp,
  parseWindowSize,
  type WindowSize,
} from './browser'

const VERSION = '1.1.0'

interface McpOptions {
  transport: 'stdio' | 'http'
  host: string
  port: number
  allowOrigins: string[]
  localOnly: boolean
  serveStatic: boolean
  app: boolean
  browser?: string
  size?: WindowSize
  url?: string
}

interface OpenOptions {
  app: boolean
  port: number
  mcp: boolean
  browser?: string
  size: WindowSize
  url?: string
}

function defaultPort(): number {
  const envPort = Number(process.env.OPENPIANO_MCP_PORT)
  return Number.isInteger(envPort) && envPort > 0 && envPort <= 65535
    ? envPort
    : DEFAULT_MCP_BRIDGE_PORT
}

function parsePort(raw: string): number {
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw Error(`Invalid port: ${raw}`)
  }
  return port
}

function printHelp() {
  process.stderr.write(
    [
      `OpenPiano CLI v${VERSION} - 3D Concert Piano MIDI Player & MCP Server`,
      '',
      'Usage:',
      '  openpiano [mcp] [options]        Start the MCP server (default: stdio)',
      '  openpiano app [options]          Open OpenPiano in Chrome standalone app mode',
      '  openpiano open [options]         Open OpenPiano in your browser (add --app for standalone)',
      '  openpiano pieces [query] [opts]  Search the 332 built-in classical piano works',
      '  openpiano play <input> [opts]    Play a chord, progression, or piece on a connected tab',
      '',
      'App / Open Options:',
      '  --app                     Launch Chrome/Chromium as a standalone chromeless app window',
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

function runPieces(args: string[]) {
  let limit = 15
  let asJson = false
  const terms: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--json') asJson = true
    else if (arg === '--limit' && args[i + 1]) {
      limit = Math.max(1, Math.min(332, Number(args[++i]) || 15))
    } else if (arg === '-h' || arg === '--help') {
      printHelp()
      return
    } else {
      terms.push(arg)
    }
  }
  const query = terms.join(' ').trim()
  const matches = searchPieces(pieces, query)
  const slice = matches.slice(0, limit)
  if (asJson) {
    process.stdout.write(
      JSON.stringify(
        {
          total: matches.length,
          pieces: slice.map((p) => ({
            id: p.path.replace(/^classics\/|\.mid$/g, ''),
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
    const id = p.path.replace(/^classics\/|\.mid$/g, '')
    process.stdout.write(
      `${id}  ${formatDuration(p.seconds).padStart(5)}  ${p.composer} - ${p.title}\n`,
    )
  }
  if (matches.length > slice.length) {
    process.stdout.write(`...and ${matches.length - slice.length} more (use --limit to see more)\n`)
  }
}

async function runPlay(args: string[]) {
  let style = 'arpeggio'
  let port = defaultPort()
  let host = process.env.OPENPIANO_MCP_HOST || '127.0.0.1'
  const parts: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--style' && args[i + 1]) style = args[++i]
    else if (arg === '--port' && args[i + 1]) port = parsePort(args[++i])
    else if (arg === '--host' && args[i + 1]) host = args[++i]
    else if (arg === '-h' || arg === '--help') {
      printHelp()
      return
    } else {
      parts.push(arg)
    }
  }
  const target = parts.join(' ').trim()
  if (!target) {
    throw Error(
      'Provide a chord (e.g. "Cmaj7", "Dm7 | G7 | Cmaj7") or piece query (e.g. "clair de lune").',
    )
  }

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
  try {
    if (isChordInput) {
      result = await client.callTool('play_chord', {
        chords: tokens,
        style,
      })
    } else {
      const exact = pieces.find((p) => p.path === target || p.path === `classics/${target}.mid`)
      const piece = exact ?? searchPieces(pieces, target)[0]
      if (!piece) {
        throw Error(`No piece or chord matched "${target}".`)
      }
      result = await client.callTool('play_piece', { id: piece.path })
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (message.includes('fetch failed') || message.includes('ECONNREFUSED')) {
      throw Error(
        `Could not reach local OpenPiano bridge at http://${host}:${port}. Start it with "openpiano" (or "openpiano mcp --http") and open https://openpiano.net/?mcp=1.`,
      )
    }
    throw err
  }

  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  if (!result.ok) process.exitCode = 1
}

function parseOpenOptions(args: string[], defaultApp: boolean): OpenOptions | null {
  const opts: OpenOptions = {
    app: defaultApp,
    port: defaultPort(),
    mcp: true,
    size: DEFAULT_WINDOW_SIZE,
  }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '-h' || arg === '--help') {
      printHelp()
      return null
    }
    if (arg === '--app') opts.app = true
    else if (arg === '--no-app') opts.app = false
    else if (arg === '--no-mcp') opts.mcp = false
    else if (arg === '--port' && args[i + 1]) opts.port = parsePort(args[++i])
    else if ((arg === '--size' || arg === '--window-size') && args[i + 1]) {
      opts.size = parseWindowSize(args[++i])
    } else if (arg === '--browser' && args[i + 1]) opts.browser = args[++i]
    else if (arg === '--url' && args[i + 1]) opts.url = args[++i]
    else throw Error(`Unknown option: ${arg}`)
  }
  return opts
}

async function runOpen(args: string[], defaultApp = false) {
  const opts = parseOpenOptions(args, defaultApp)
  if (!opts) return
  const url = buildAppUrl({
    baseUrl: opts.url,
    port: opts.port,
    defaultPort: DEFAULT_MCP_BRIDGE_PORT,
    mcp: opts.mcp,
  })
  if (!opts.app) {
    process.stdout.write(`Opening ${url}\n`)
    await openBrowserUrl(url)
    return
  }
  const outcome = await openStandaloneApp(url, {
    browser: opts.browser,
    size: opts.size,
  })
  if (outcome.launched === 'app') {
    process.stdout.write(
      `Opening OpenPiano app window (${opts.size.width}x${opts.size.height}): ${url}\n`,
    )
  } else {
    process.stderr.write(
      'Chrome/Chromium not found for standalone app mode (set --browser <path> or OPENPIANO_BROWSER). Opening in your default browser instead.\n',
    )
    process.stdout.write(`Opening ${url}\n`)
  }
}

function parseMcpOptions(args: string[]): McpOptions {
  const opts: McpOptions = {
    transport: 'stdio',
    host: process.env.OPENPIANO_MCP_HOST || '127.0.0.1',
    port: defaultPort(),
    allowOrigins: process.env.OPENPIANO_MCP_ORIGINS
      ? process.env.OPENPIANO_MCP_ORIGINS.split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
    localOnly: false,
    serveStatic: true,
    app: false,
  }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--http') opts.transport = 'http'
    else if (arg === '--stdio') opts.transport = 'stdio'
    else if (arg === '--app') opts.app = true
    else if (arg === '--transport' && args[i + 1]) {
      const t = args[++i]
      if (t !== 'stdio' && t !== 'http') throw Error(`Unknown transport "${t}". Use stdio or http.`)
      opts.transport = t
    } else if (arg === '--port' && args[i + 1]) {
      opts.port = parsePort(args[++i])
    } else if (arg === '--host' && args[i + 1]) {
      opts.host = args[++i]
    } else if (arg === '--allow-origin' && args[i + 1]) {
      opts.allowOrigins.push(args[++i])
    } else if (arg === '--local-only') {
      opts.localOnly = true
    } else if (arg === '--no-static') {
      opts.serveStatic = false
    } else if ((arg === '--size' || arg === '--window-size') && args[i + 1]) {
      opts.size = parseWindowSize(args[++i])
    } else if (arg === '--browser' && args[i + 1]) {
      opts.browser = args[++i]
    } else if (arg === '--url' && args[i + 1]) {
      opts.url = args[++i]
    } else {
      throw Error(`Unknown option: ${arg}`)
    }
  }
  return opts
}

function isOpenPianoDist(dir: string): boolean {
  return (
    existsSync(resolve(dir, 'index.html')) &&
    existsSync(resolve(dir, 'stage')) &&
    existsSync(resolve(dir, 'openapi.json'))
  )
}

async function launchPairedApp(opts: McpOptions, boundPort: number, localAppUrl?: string) {
  const url = buildAppUrl({
    baseUrl: opts.url ?? localAppUrl,
    port: boundPort,
    defaultPort: DEFAULT_MCP_BRIDGE_PORT,
    mcp: true,
  })
  const outcome = await openStandaloneApp(url, {
    browser: opts.browser,
    size: opts.size ?? DEFAULT_WINDOW_SIZE,
  })
  if (outcome.launched === 'app') {
    process.stderr.write(`OpenPiano Standalone App:      ${url}\n`)
  } else {
    process.stderr.write(
      `Chrome/Chromium not found for standalone app mode; opened ${url} in your default browser.\n`,
    )
  }
}

async function runMcp(args: string[]) {
  const opts = parseMcpOptions(args)
  const repoDist = resolve(import.meta.dirname, '../../../dist')
  const staticDir = opts.serveStatic && isOpenPianoDist(repoDist) ? repoDist : undefined

  if (opts.transport === 'http') {
    const hub = new BridgeHub({
      host: opts.host,
      port: opts.port,
      staticDir,
      allowOrigins: opts.allowOrigins,
      localOnly: opts.localOnly,
    })
    await hub.start()
    const boundPort = Number(new URL(hub.bridgeUrl).port) || DEFAULT_MCP_BRIDGE_PORT
    process.stderr.write(`OpenPiano MCP Streamable HTTP: ${hub.mcpUrl}\n`)
    process.stderr.write(`OpenPiano Browser WS Bridge:   ${hub.bridgeUrl}\n`)
    if (hub.appUrl) process.stderr.write(`OpenPiano Web App:             ${hub.appUrl}\n`)
    else process.stderr.write(`Open in browser:               https://openpiano.net/?mcp=1\n`)

    if (opts.app) {
      await launchPairedApp(opts, boundPort, hub.appUrl ?? undefined)
    }

    const shutdown = async () => {
      await hub.close()
      process.exit(0)
    }
    process.once('SIGINT', () => void shutdown())
    process.once('SIGTERM', () => void shutdown())
    return
  }

  // Stdio transport: keep stdout strictly reserved for MCP JSON-RPC frames.
  const { executor, mode, status } = await acquireBridge({
    host: opts.host,
    port: opts.port,
    staticDir,
    allowOrigins: opts.allowOrigins,
    localOnly: opts.localOnly,
  })
  const server = createOpenPianoMcpServer(executor)
  const transport = new StdioServerTransport()
  await server.connect(transport)

  process.stderr.write(
    `OpenPiano MCP server ready (stdio, ${mode} @ ${status.bridgeUrl}` +
      (status.appUrl ? `, web @ ${status.appUrl}` : ', pair with https://openpiano.net/?mcp=1') +
      ')\n',
  )

  if (opts.app) {
    const boundPort = Number(new URL(status.bridgeUrl).port) || DEFAULT_MCP_BRIDGE_PORT
    await launchPairedApp(opts, boundPort, status.appUrl ?? undefined)
  }

  const shutdown = async () => {
    await server.close().catch(() => {})
    await executor.close().catch(() => {})
    process.exit(0)
  }
  process.once('SIGINT', () => void shutdown())
  process.once('SIGTERM', () => void shutdown())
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
    if (argv.includes('-h') || argv.includes('--help')) {
      printHelp()
      return
    }
    await runMcp(argv.slice(1))
    return
  }
  if (argv.includes('-h') || argv.includes('--help')) {
    printHelp()
    return
  }
  await runMcp(argv)
}

main().catch((err) => {
  process.stderr.write(`openpiano error: ${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
