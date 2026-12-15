import { execFile } from 'node:child_process'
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

const VERSION = '1.0.0'

interface McpOptions {
  transport: 'stdio' | 'http'
  host: string
  port: number
  allowOrigins: string[]
  localOnly: boolean
  serveStatic: boolean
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
      '  openpiano pieces [query] [opts]  Search the 332 built-in classical piano works',
      '  openpiano play <input> [opts]    Play a chord, progression, or piece on a connected tab',
      '  openpiano open [--port <n>]      Open https://openpiano.net/?mcp=1 in your browser',
      '',
      'MCP Options:',
      '  --transport <stdio|http>  MCP transport mode (default: stdio)',
      '  --http                    Shorthand for --transport http (Streamable HTTP)',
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

function openBrowserUrl(url: string): Promise<void> {
  const cmd =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]]
  return new Promise((resolveOpen, rejectOpen) => {
    execFile(cmd[0] as string, cmd[1] as string[], (err) => {
      if (err) rejectOpen(err)
      else resolveOpen()
    })
  })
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

async function runOpen(args: string[]) {
  let port = defaultPort()
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-h' || args[i] === '--help') {
      printHelp()
      return
    }
    if (args[i] === '--port' && args[i + 1]) port = parsePort(args[++i])
  }
  const param = port === DEFAULT_MCP_BRIDGE_PORT ? '1' : String(port)
  const url = `https://openpiano.net/?mcp=${param}`
  process.stdout.write(`Opening ${url}\n`)
  await openBrowserUrl(url)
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
  }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--http') opts.transport = 'http'
    else if (arg === '--stdio') opts.transport = 'stdio'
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
    process.stderr.write(`OpenPiano MCP Streamable HTTP: ${hub.mcpUrl}\n`)
    process.stderr.write(`OpenPiano Browser WS Bridge:   ${hub.bridgeUrl}\n`)
    if (hub.appUrl) process.stderr.write(`OpenPiano Web App:             ${hub.appUrl}\n`)
    else process.stderr.write(`Open in browser:               https://openpiano.net/?mcp=1\n`)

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
  if (first === 'open') {
    await runOpen(argv.slice(1))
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
