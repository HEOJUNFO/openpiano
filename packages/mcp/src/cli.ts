#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { DEFAULT_MCP_BRIDGE_PORT } from '@openpiano/agent'
import { acquireBridge } from './bridge-client'
import { BridgeHub } from './bridge-hub'
import { createOpenPianoMcpServer } from './server'

interface CliOptions {
  transport: 'stdio' | 'http'
  host: string
  port: number
  allowOrigins: string[]
  serveStatic: boolean
  help: boolean
}

function parseArgs(argv: string[]): CliOptions {
  const envPort = Number(process.env.OPENPIANO_MCP_PORT)
  const opts: CliOptions = {
    transport: 'stdio',
    host: process.env.OPENPIANO_MCP_HOST || '127.0.0.1',
    port:
      Number.isInteger(envPort) && envPort > 0 && envPort <= 65535
        ? envPort
        : DEFAULT_MCP_BRIDGE_PORT,
    allowOrigins: process.env.OPENPIANO_MCP_ORIGINS
      ? process.env.OPENPIANO_MCP_ORIGINS.split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
    serveStatic: true,
    help: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') opts.help = true
    else if (arg === '--http') opts.transport = 'http'
    else if (arg === '--stdio') opts.transport = 'stdio'
    else if (arg === '--transport' && argv[i + 1]) {
      const t = argv[++i]
      if (t !== 'stdio' && t !== 'http') throw Error(`Unknown transport "${t}". Use stdio or http.`)
      opts.transport = t
    } else if (arg === '--port' && argv[i + 1]) {
      const p = Number(argv[++i])
      if (!Number.isInteger(p) || p < 0 || p > 65535) throw Error(`Invalid port: ${p}`)
      opts.port = p
    } else if (arg === '--host' && argv[i + 1]) {
      opts.host = argv[++i]
    } else if (arg === '--allow-origin' && argv[i + 1]) {
      opts.allowOrigins.push(argv[++i])
    } else if (arg === '--no-static') {
      opts.serveStatic = false
    } else {
      throw Error(`Unknown option: ${arg}`)
    }
  }
  return opts
}

function printHelp() {
  process.stderr.write(
    [
      'OpenPiano MCP Server — control OpenPiano from any MCP client',
      '',
      'Usage:',
      '  openpiano-mcp [options]',
      '',
      'Options:',
      '  --transport <stdio|http>  MCP transport mode (default: stdio)',
      '  --http                    Shorthand for --transport http (Streamable HTTP)',
      `  --port <n>                Local bridge/HTTP port (default: ${DEFAULT_MCP_BRIDGE_PORT})`,
      '  --host <ip>               Bind host (default: 127.0.0.1)',
      '  --allow-origin <origin>   Extra allowed browser Origin for WebSocket bridge',
      '  --no-static               Disable serving built dist/ on the bridge HTTP port',
      '  -h, --help                Show this help text',
      '',
      'Environment:',
      '  OPENPIANO_MCP_PORT        Default bridge port',
      '  OPENPIANO_MCP_HOST        Default bind host',
      '  OPENPIANO_MCP_ORIGINS     Comma-separated extra allowed origins',
      '',
    ].join('\n'),
  )
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    printHelp()
    return
  }

  const repoDist = resolve(import.meta.dirname, '../../../dist')
  const staticDir = opts.serveStatic && existsSync(repoDist) ? repoDist : undefined

  if (opts.transport === 'http') {
    const hub = new BridgeHub({
      host: opts.host,
      port: opts.port,
      staticDir,
      allowOrigins: opts.allowOrigins,
    })
    await hub.start()
    process.stderr.write(`OpenPiano MCP Streamable HTTP: ${hub.mcpUrl}\n`)
    process.stderr.write(`OpenPiano Browser WS Bridge:   ${hub.bridgeUrl}\n`)
    if (hub.appUrl) process.stderr.write(`OpenPiano Web App:             ${hub.appUrl}\n`)

    const shutdown = async () => {
      await hub.close()
      process.exit(0)
    }
    process.once('SIGINT', () => void shutdown())
    process.once('SIGTERM', () => void shutdown())
    return
  }

  // Stdio transport: never write anything to stdout except MCP JSON-RPC frames!
  const { executor, mode, status } = await acquireBridge({
    host: opts.host,
    port: opts.port,
    staticDir,
    allowOrigins: opts.allowOrigins,
  })
  const server = createOpenPianoMcpServer(executor)
  const transport = new StdioServerTransport()
  await server.connect(transport)

  process.stderr.write(
    `OpenPiano MCP server ready (stdio, ${mode} @ ${status.bridgeUrl}` +
      (status.appUrl ? `, web @ ${status.appUrl}` : '') +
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

main().catch((err) => {
  process.stderr.write(`OpenPiano MCP error: ${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
