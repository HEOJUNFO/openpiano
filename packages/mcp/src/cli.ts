#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { DEFAULT_MCP_BRIDGE_PORT } from '@openpiano/agent'
import { defaultPort, parseEnvOrigins, parsePort, startMcpServer } from './run'

function printHelp() {
  process.stderr.write(
    [
      'OpenPiano MCP Server - control OpenPiano from any MCP client',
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
      '  --local-only              Only allow loopback origins (disable openpiano.net pairing)',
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
  const { values } = parseArgs({
    args: process.argv.slice(2),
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

  await startMcpServer({
    transport,
    host: values.host ?? (process.env.OPENPIANO_MCP_HOST || '127.0.0.1'),
    port: values.port !== undefined ? parsePort(values.port, true) : defaultPort(),
    allowOrigins: [...parseEnvOrigins(), ...(values['allow-origin'] ?? [])],
    localOnly: Boolean(values['local-only']),
    serveStatic: !values['no-static'],
  })
}

main().catch((err) => {
  process.stderr.write(`OpenPiano MCP error: ${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
