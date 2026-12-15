import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, resolve } from 'node:path'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { Server as McpServer } from '@modelcontextprotocol/sdk/server/index.js'
import { WebSocket, WebSocketServer } from 'ws'
import { DEFAULT_MCP_BRIDGE_PORT } from '@openpiano/agent'
import type { ToolResult } from '@openpiano/agent'
import type { BridgeExecutor, BridgeStatus, TabInfo } from './bridge-types'
import { createOpenPianoMcpServer } from './server'

const VERSION = '1.0.0'
const CALL_TIMEOUT_MS = 45_000
const MAX_RPC_BODY_BYTES = 16 * 1024 * 1024 // 16 MiB (handles large base64 MIDI files)

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.flac': 'audio/flac',
  '.mid': 'audio/midi',
  '.midi': 'audio/midi',
  '.txt': 'text/plain; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.dat': 'application/octet-stream',
}

interface ConnectedTab {
  socket: WebSocket
  info: TabInfo
  alive: boolean
}

interface PendingCall {
  resolve: (result: ToolResult) => void
  timer: ReturnType<typeof setTimeout>
  tabId: string
}

interface HttpMcpSession {
  server: McpServer
  transport: StreamableHTTPServerTransport
}

export interface BridgeHubOptions {
  host?: string
  port?: number
  /** Directory containing built static web files (optional, e.g. repo `dist/`). */
  staticDir?: string
  /** Additional origins permitted to open WebSocket bridge connections. */
  allowOrigins?: string[]
}

function isAllowedOrigin(origin: string | undefined, extra: readonly string[]): boolean {
  if (!origin) return true // Non-browser clients / tests
  if (extra.includes(origin)) return true
  try {
    const parsed = new URL(origin)
    return (
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '[::1]'
    )
  } catch {
    return false
  }
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    total += buf.length
    if (total > MAX_RPC_BODY_BYTES) throw Error('Request body too large.')
    chunks.push(buf)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  return text ? JSON.parse(text) : {}
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const data = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(data),
    'cache-control': 'no-store',
  })
  res.end(data)
}

/**
 * Local loopback HTTP + WebSocket bridge hub.
 *
 * Hosts:
 * - `WS  /ws`      Live OpenPiano browser tabs (zero-config on localhost)
 * - `ANY /mcp`     MCP Streamable HTTP transport for HTTP MCP clients
 * - `POST /rpc`    Internal loopback RPC so multiple stdio MCP servers share one hub
 * - `GET /health`  Health & connected tab inventory
 * - `GET /*`       Optional static hosting of built OpenPiano `dist/`
 */
export class BridgeHub implements BridgeExecutor {
  private readonly host: string
  private readonly requestedPort: number
  private readonly staticDir: string | undefined
  private readonly allowOrigins: string[]
  private readonly tabs = new Map<string, ConnectedTab>()
  private readonly pending = new Map<string, PendingCall>()
  private readonly mcpSessions = new Map<string, HttpMcpSession>()
  private readonly server: HttpServer
  private readonly wss: WebSocketServer
  private heartbeat: ReturnType<typeof setInterval> | undefined
  private boundPort: number

  constructor(options: BridgeHubOptions = {}) {
    this.host = options.host ?? '127.0.0.1'
    this.requestedPort = options.port ?? DEFAULT_MCP_BRIDGE_PORT
    this.boundPort = this.requestedPort
    this.staticDir =
      options.staticDir && existsSync(join(options.staticDir, 'index.html'))
        ? resolve(options.staticDir)
        : undefined
    this.allowOrigins = options.allowOrigins ?? []

    this.server = createServer((req, res) => {
      void this.handleHttp(req, res).catch((err) => {
        if (!res.headersSent) {
          sendJson(res, 500, {
            ok: false,
            error: err instanceof Error ? err.message : 'Internal server error.',
          })
        }
      })
    })

    this.wss = new WebSocketServer({ noServer: true })
    this.server.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', `http://${this.host}`)
      if (url.pathname !== '/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n')
        socket.destroy()
        return
      }
      const origin = req.headers.origin
      if (!isAllowedOrigin(origin, this.allowOrigins)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
        socket.destroy()
        return
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.registerSocket(ws)
      })
    })
  }

  get port(): number {
    return this.boundPort
  }

  get bridgeUrl(): string {
    return `ws://${this.host}:${this.boundPort}/ws`
  }

  get mcpUrl(): string {
    return `http://${this.host}:${this.boundPort}/mcp`
  }

  get appUrl(): string | undefined {
    return this.staticDir ? `http://${this.host}:${this.boundPort}/` : undefined
  }

  async start(): Promise<void> {
    await new Promise<void>((resolveStart, rejectStart) => {
      this.server.once('error', rejectStart)
      this.server.listen(this.requestedPort, this.host, () => {
        this.server.off('error', rejectStart)
        const address = this.server.address() as AddressInfo | null
        if (address) this.boundPort = address.port
        resolveStart()
      })
    })
    this.heartbeat = setInterval(() => {
      for (const [id, tab] of this.tabs) {
        if (!tab.alive) {
          tab.socket.terminate()
          this.removeTab(id)
          continue
        }
        tab.alive = false
        try {
          tab.socket.send(JSON.stringify({ type: 'ping', ts: Date.now() }))
        } catch {
          this.removeTab(id)
        }
      }
    }, 25_000)
    this.heartbeat.unref()
  }

  async status(): Promise<BridgeStatus> {
    return {
      app: 'openpiano-mcp',
      version: VERSION,
      bridgeUrl: this.bridgeUrl,
      mcpUrl: this.mcpUrl,
      ...(this.appUrl ? { appUrl: this.appUrl } : {}),
      connectedTabs: this.tabs.size,
      tabs: [...this.tabs.values()].map((t) => ({ ...t.info })),
    }
  }

  async callTool(name: string, input: Record<string, unknown>): Promise<ToolResult> {
    const target = this.pickActiveTab()
    if (!target) {
      const targetHint = this.appUrl
        ? `Open ${this.appUrl} (or your running OpenPiano dev page) in a browser tab`
        : 'Open your running OpenPiano page (e.g. `pnpm dev`) in a browser tab'
      return {
        ok: false,
        connected: false,
        bridge_url: this.bridgeUrl,
        ...(this.appUrl ? { app_url: this.appUrl } : {}),
        error:
          `No OpenPiano browser tab is connected to the MCP bridge. ${targetHint}; ` +
          `it connects automatically to ${this.bridgeUrl}.`,
      }
    }

    const id = randomUUID()
    return new Promise<ToolResult>((resolveCall) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        resolveCall({
          ok: false,
          error: `Timed out waiting for OpenPiano browser tab to respond to "${name}".`,
        })
      }, CALL_TIMEOUT_MS)
      this.pending.set(id, { resolve: resolveCall, timer, tabId: target.info.tabId })
      try {
        target.socket.send(JSON.stringify({ type: 'call', id, name, input }))
      } catch {
        clearTimeout(timer)
        this.pending.delete(id)
        this.removeTab(target.info.tabId)
        resolveCall({
          ok: false,
          error: 'Lost connection to the OpenPiano browser tab. Retry once the tab reconnects.',
        })
      }
    })
  }

  async close(): Promise<void> {
    if (this.heartbeat) {
      clearInterval(this.heartbeat)
      this.heartbeat = undefined
    }
    for (const [, call] of this.pending) {
      clearTimeout(call.timer)
      call.resolve({ ok: false, error: 'Bridge server shut down.' })
    }
    this.pending.clear()
    for (const [, tab] of this.tabs) {
      try {
        tab.socket.close()
      } catch {
        // Ignore close errors.
      }
    }
    this.tabs.clear()
    for (const [, session] of this.mcpSessions) {
      await session.transport.close().catch(() => {})
      await session.server.close().catch(() => {})
    }
    this.mcpSessions.clear()
    await new Promise<void>((done) => this.wss.close(() => done()))
    await new Promise<void>((done) => this.server.close(() => done()))
  }

  private pickActiveTab(): ConnectedTab | undefined {
    let best: ConnectedTab | undefined
    for (const tab of this.tabs.values()) {
      if (tab.socket.readyState !== WebSocket.OPEN) continue
      if (!best) {
        best = tab
        continue
      }
      const rank = (t: ConnectedTab) =>
        (t.info.focused ? 4 : 0) + (t.info.visibility === 'visible' ? 2 : 0)
      const diff = rank(tab) - rank(best)
      if (diff > 0 || (diff === 0 && tab.info.lastActiveAt > best.info.lastActiveAt)) {
        best = tab
      }
    }
    return best
  }

  private registerSocket(ws: WebSocket) {
    let tabId = 'tab-' + randomUUID().slice(0, 8)
    const now = new Date().toISOString()
    const entry: ConnectedTab = {
      socket: ws,
      alive: true,
      info: {
        tabId,
        url: '',
        title: 'OpenPiano',
        visibility: 'visible',
        focused: true,
        connectedAt: now,
        lastActiveAt: now,
      },
    }
    this.tabs.set(tabId, entry)

    ws.on('message', (data) => {
      entry.alive = true
      const raw = typeof data === 'string' ? data : data.toString('utf8')
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(raw) as Record<string, unknown>
      } catch {
        return
      }
      if (msg.type === 'pong') return
      if (msg.type === 'hello' || msg.type === 'status') {
        const nextId = typeof msg.tabId === 'string' && msg.tabId ? msg.tabId : tabId
        if (nextId !== tabId) {
          this.tabs.delete(tabId)
          tabId = nextId
          entry.info.tabId = tabId
          this.tabs.set(tabId, entry)
        }
        if (typeof msg.url === 'string') entry.info.url = msg.url
        if (typeof msg.title === 'string') entry.info.title = msg.title
        if (typeof msg.visibility === 'string') entry.info.visibility = msg.visibility
        if (typeof msg.focused === 'boolean') entry.info.focused = msg.focused
        entry.info.lastActiveAt = new Date().toISOString()
        return
      }
      if (msg.type === 'result' && typeof msg.id === 'string') {
        const pending = this.pending.get(msg.id)
        if (!pending) return
        clearTimeout(pending.timer)
        this.pending.delete(msg.id)
        entry.info.lastActiveAt = new Date().toISOString()
        const result =
          msg.result && typeof msg.result === 'object'
            ? (msg.result as ToolResult)
            : { ok: false, error: 'Malformed tool result from browser tab.' }
        pending.resolve(result)
      }
    })

    ws.on('close', () => this.removeTab(tabId))
    ws.on('error', () => this.removeTab(tabId))
  }

  private removeTab(tabId: string) {
    this.tabs.delete(tabId)
    for (const [id, call] of this.pending) {
      if (call.tabId !== tabId) continue
      clearTimeout(call.timer)
      this.pending.delete(id)
      call.resolve({
        ok: false,
        error: 'The OpenPiano browser tab disconnected before finishing the request.',
      })
    }
  }

  private async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', `http://${this.host}:${this.boundPort}`)

    if (url.pathname === '/health' && req.method === 'GET') {
      sendJson(res, 200, await this.status())
      return
    }

    if (url.pathname === '/rpc' && req.method === 'POST') {
      const body = (await readJsonBody(req)) as Record<string, unknown>
      if (typeof body.name !== 'string') {
        sendJson(res, 400, { ok: false, error: 'Missing tool `name`.' })
        return
      }
      const input =
        body.input && typeof body.input === 'object'
          ? (body.input as Record<string, unknown>)
          : {}
      const result = await this.callTool(body.name, input)
      sendJson(res, 200, result)
      return
    }

    if (url.pathname === '/mcp') {
      await this.handleMcpHttp(req, res)
      return
    }

    if (this.staticDir && (req.method === 'GET' || req.method === 'HEAD')) {
      this.serveStatic(url.pathname, req.method === 'HEAD', res)
      return
    }

    sendJson(res, 404, {
      ok: false,
      error: 'Not found.',
      endpoints: { health: '/health', mcp: '/mcp', ws: '/ws' },
    })
  }

  private async handleMcpHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin
    if (origin && !isAllowedOrigin(origin, this.allowOrigins)) {
      sendJson(res, 403, { error: 'Forbidden origin.' })
      return
    }
    if (origin) {
      res.setHeader('access-control-allow-origin', origin)
      res.setHeader('access-control-allow-methods', 'GET, POST, DELETE, OPTIONS')
      res.setHeader('access-control-allow-headers', 'content-type, accept, mcp-session-id')
      res.setHeader('access-control-expose-headers', 'mcp-session-id')
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    const headerSession = req.headers['mcp-session-id']
    const sessionId = Array.isArray(headerSession) ? headerSession[0] : headerSession

    if (sessionId) {
      const existing = this.mcpSessions.get(sessionId)
      if (!existing) {
        sendJson(res, 404, {
          jsonrpc: '2.0',
          error: { code: -32001, message: 'Session not found.' },
          id: null,
        })
        return
      }
      await existing.transport.handleRequest(req, res)
      return
    }

    if (req.method !== 'POST') {
      sendJson(res, 400, {
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Bad Request: missing mcp-session-id header.' },
        id: null,
      })
      return
    }

    const mcpServer = createOpenPianoMcpServer(this)
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => {
        this.mcpSessions.set(id, { server: mcpServer, transport })
      },
    })
    transport.onclose = () => {
      if (transport.sessionId) this.mcpSessions.delete(transport.sessionId)
      void mcpServer.close().catch(() => {})
    }
    await mcpServer.connect(transport)
    await transport.handleRequest(req, res)
  }

  private serveStatic(pathname: string, headOnly: boolean, res: ServerResponse) {
    if (!this.staticDir) return
    const decoded = decodeURIComponent(pathname)
    const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
    const full = resolve(this.staticDir, rel)
    // Prevent path traversal outside dist/.
    if (!full.startsWith(this.staticDir + '/') && full !== this.staticDir) {
      sendJson(res, 403, { error: 'Forbidden.' })
      return
    }
    let filePath = full
    try {
      const st = statSync(filePath)
      if (st.isDirectory()) filePath = join(filePath, 'index.html')
      const finalStat = statSync(filePath)
      const mime = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
      res.writeHead(200, {
        'content-type': mime,
        'content-length': finalStat.size,
      })
      if (headOnly) {
        res.end()
        return
      }
      createReadStream(filePath).pipe(res)
    } catch {
      sendJson(res, 404, { error: 'File not found.' })
    }
  }
}
