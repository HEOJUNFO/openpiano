import type { ToolResult } from '@openpiano/agent'
import { DEFAULT_MCP_BRIDGE_PORT } from '@openpiano/agent'
import { BridgeHub } from './bridge-hub'
import type { BridgeHubOptions } from './bridge-hub'
import type { BridgeExecutor, BridgeStatus } from './bridge-types'

function formatHost(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
}

/** HTTP client that forwards tool calls to an already-running local OpenPiano BridgeHub. */
export class RemoteBridgeClient implements BridgeExecutor {
  private readonly baseUrl: string

  constructor(host = '127.0.0.1', port = DEFAULT_MCP_BRIDGE_PORT) {
    this.baseUrl = `http://${formatHost(host)}:${port}`
  }

  async status(): Promise<BridgeStatus> {
    const res = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(3000) })
    if (!res.ok) throw Error(`Bridge health check failed (${res.status}).`)
    return (await res.json()) as BridgeStatus
  }

  async callTool(name: string, input: Record<string, unknown>): Promise<ToolResult> {
    try {
      const res = await fetch(`${this.baseUrl}/rpc`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, input }),
        signal: AbortSignal.timeout(48_000),
      })
      return (await res.json()) as ToolResult
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Failed to reach OpenPiano bridge at ${this.baseUrl}: ${err.message}`
            : `Failed to reach OpenPiano bridge at ${this.baseUrl}.`,
      }
    }
  }

  async close(): Promise<void> {
    // Nothing to close; the primary hub owns the socket.
  }
}

export interface AcquiredBridge {
  executor: BridgeExecutor
  mode: 'hub' | 'proxy'
  status: BridgeStatus
}

/**
 * Start a local BridgeHub on `host:port`, or attach seamlessly to an existing
 * OpenPiano BridgeHub if another MCP client already bound the port.
 */
export async function acquireBridge(options: BridgeHubOptions = {}): Promise<AcquiredBridge> {
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? DEFAULT_MCP_BRIDGE_PORT
  const hub = new BridgeHub({ ...options, host, port })
  try {
    await hub.start()
    return { executor: hub, mode: 'hub', status: await hub.status() }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code !== 'EADDRINUSE' || port === 0) throw err
    const proxy = new RemoteBridgeClient(host, port)
    const status = await proxy.status().catch(() => undefined)
    if (status?.app !== 'openpiano-mcp') {
      throw Error(
        `Port ${port} is already in use by another process. ` +
          `Specify another port with --port <n> or OPENPIANO_MCP_PORT.`,
      )
    }
    return { executor: proxy, mode: 'proxy', status }
  }
}
