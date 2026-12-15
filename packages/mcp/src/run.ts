import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { DEFAULT_MCP_BRIDGE_PORT } from '@openpiano/agent'
import { acquireBridge } from './bridge-client'
import { BridgeHub } from './bridge-hub'
import { createOpenPianoMcpServer } from './server'

export interface McpRunOptions {
  transport: 'stdio' | 'http'
  host: string
  port: number
  allowOrigins: string[]
  localOnly: boolean
  serveStatic: boolean
  /** Optional directory override when checking for a built local OpenPiano dist/. */
  repoDistDir?: string
  /** Optional hook invoked once the HTTP/bridge server is listening. */
  onReady?: (info: {
    boundPort: number
    bridgeUrl: string
    appUrl?: string
  }) => Promise<void> | void
}

export function defaultPort(): number {
  const envPort = Number(process.env.OPENPIANO_MCP_PORT)
  return Number.isInteger(envPort) && envPort > 0 && envPort <= 65535
    ? envPort
    : DEFAULT_MCP_BRIDGE_PORT
}

export function parsePort(raw: string, allowZero = false): number {
  const trimmed = raw.trim()
  const port = trimmed ? Number(trimmed) : NaN
  const min = allowZero ? 0 : 1
  if (!Number.isInteger(port) || port < min || port > 65535) {
    throw Error(`Invalid port: ${raw} (expected ${min}..65535)`)
  }
  return port
}

export function parseEnvOrigins(): string[] {
  return process.env.OPENPIANO_MCP_ORIGINS
    ? process.env.OPENPIANO_MCP_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : []
}

export function isOpenPianoDist(dir: string): boolean {
  return (
    existsSync(resolve(dir, 'index.html')) &&
    existsSync(resolve(dir, 'stage')) &&
    existsSync(resolve(dir, 'openapi.json'))
  )
}

export function parseBridgePort(bridgeUrl: string): number {
  const parsed = new URL(bridgeUrl)
  if (parsed.port) return Number(parsed.port)
  return parsed.protocol === 'wss:' || parsed.protocol === 'https:' ? 443 : 80
}

/**
 * Start the OpenPiano MCP server (stdio or Streamable HTTP) plus its local loopback WebSocket bridge.
 * Wires idempotent clean shutdown on SIGINT, SIGTERM, and (in stdio mode) stdin EOF / transport close.
 */
export async function startMcpServer(opts: McpRunOptions): Promise<void> {
  const repoDist = opts.repoDistDir ?? resolve(import.meta.dirname, '../../../dist')
  const staticDir = opts.serveStatic && isOpenPianoDist(repoDist) ? repoDist : undefined
  const pairHint = opts.localOnly
    ? ''
    : `https://openpiano.net/?mcp=${opts.port === DEFAULT_MCP_BRIDGE_PORT ? '1' : opts.port}`

  if (opts.transport === 'http') {
    const hub = new BridgeHub({
      host: opts.host,
      port: opts.port,
      staticDir,
      allowOrigins: opts.allowOrigins,
      localOnly: opts.localOnly,
    })
    await hub.start()
    const boundPort = hub.port
    const remoteHint = opts.localOnly
      ? undefined
      : `https://openpiano.net/?mcp=${boundPort === DEFAULT_MCP_BRIDGE_PORT ? '1' : boundPort}`

    process.stderr.write(`OpenPiano MCP Streamable HTTP: ${hub.mcpUrl}\n`)
    process.stderr.write(`OpenPiano Browser WS Bridge:   ${hub.bridgeUrl}\n`)
    if (hub.appUrl) process.stderr.write(`OpenPiano Web App:             ${hub.appUrl}\n`)
    else if (remoteHint) process.stderr.write(`Open in browser:               ${remoteHint}\n`)

    if (opts.onReady) {
      await opts.onReady({ boundPort, bridgeUrl: hub.bridgeUrl, appUrl: hub.appUrl })
    }

    let closing = false
    const shutdown = () => {
      if (closing) return
      closing = true
      void hub.close().finally(() => process.exit(0))
    }
    process.once('SIGINT', shutdown)
    process.once('SIGTERM', shutdown)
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
  const boundPort = parseBridgePort(status.bridgeUrl)
  const server = createOpenPianoMcpServer(executor)
  const transport = new StdioServerTransport()
  await server.connect(transport)

  const suffix = status.appUrl
    ? `, web @ ${status.appUrl}`
    : pairHint
      ? `, pair with ${pairHint}`
      : ''
  process.stderr.write(
    `OpenPiano MCP server ready (stdio, ${mode} @ ${status.bridgeUrl}${suffix})\n`,
  )

  if (opts.onReady) {
    await opts.onReady({ boundPort, bridgeUrl: status.bridgeUrl, appUrl: status.appUrl })
  }

  let closing = false
  const shutdown = () => {
    if (closing) return
    closing = true
    void Promise.allSettled([server.close(), executor.close()]).finally(() => process.exit(0))
  }
  transport.onclose = shutdown
  process.stdin.once('end', shutdown)
  process.stdin.once('close', shutdown)
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}
