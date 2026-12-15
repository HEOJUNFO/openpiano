import type { AgentTool, ToolResult } from './tools'

export const DEFAULT_MCP_BRIDGE_PORT = 4177

export type BridgeState = 'disabled' | 'connecting' | 'connected' | 'disconnected'

export interface BridgeHandle {
  status(): BridgeState
  url(): string | undefined
  connect(url?: string): void
  disconnect(): void
}

export interface BridgeOptions {
  /** Override the WebSocket URL (e.g. "ws://127.0.0.1:4177/ws"). */
  url?: string
  /** Called whenever the bridge connection state changes. */
  onStateChange?: (state: BridgeState) => void
  /** Optional custom WebSocket constructor for testing. */
  WebSocketImpl?: typeof WebSocket
}

interface IncomingCall {
  type: 'call'
  id: string
  name: string
  input?: Record<string, unknown>
}

interface IncomingPing {
  type: 'ping'
  ts?: number
}

type BridgeMessage = IncomingCall | IncomingPing

function isLoopbackHost(hostname: string): boolean {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]'
}

function parseLoopbackWsUrl(raw: string): string | undefined {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') return undefined
    if (!isLoopbackHost(parsed.hostname)) return undefined
    return parsed.toString()
  } catch {
    return undefined
  }
}

/** Resolve the MCP bridge WebSocket URL from query parameters or loopback location. */
export function resolveBridgeUrl(loc?: {
  hostname: string
  host: string
  protocol: string
  port: string
  search: string
}): string | undefined {
  if (!loc) return undefined
  const params = new URLSearchParams(loc.search)
  const raw = params.get('mcp')?.trim()
  const bridgeHost = isLoopbackHost(loc.hostname) ? loc.hostname : '127.0.0.1'
  if (raw != null) {
    const lower = raw.toLowerCase()
    if (lower === '0' || lower === 'off' || lower === 'false' || lower === 'no') return undefined
    // Query-string bridge targets are strictly restricted to loopback to prevent remote hijack.
    if (lower.startsWith('ws://') || lower.startsWith('wss://')) return parseLoopbackWsUrl(raw)
    if (/^\d{1,5}$/.test(raw)) {
      const port = Number(raw)
      if (port >= 1 && port <= 65535) return `ws://${bridgeHost}:${port}/ws`
      return undefined
    }
    if (lower === '' || lower === '1' || lower === 'true' || lower === 'on') {
      return `ws://${bridgeHost}:${DEFAULT_MCP_BRIDGE_PORT}/ws`
    }
  }
  if (!isLoopbackHost(loc.hostname)) return undefined
  // If served directly by the OpenPiano MCP hub, connect on the same host/port.
  if (loc.port === String(DEFAULT_MCP_BRIDGE_PORT)) {
    const scheme = loc.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${scheme}//${loc.host}/ws`
  }
  return `ws://${bridgeHost}:${DEFAULT_MCP_BRIDGE_PORT}/ws`
}

function makeTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'tab-' + Math.random().toString(36).slice(2, 10)
}

/**
 * Connect this browser tab to a local OpenPiano MCP bridge over WebSocket so external
 * MCP agents (Claude, Antigravity, Cursor, Codex, etc.) can play and control the piano.
 */
export function connectMcpBridge(tools: AgentTool[], options: BridgeOptions = {}): BridgeHandle {
  const WS = options.WebSocketImpl ?? (typeof WebSocket !== 'undefined' ? WebSocket : undefined)
  const tabId = makeTabId()
  const toolMap = new Map(tools.map((t) => [t.name, t]))

  let targetUrl =
    options.url ?? (typeof location !== 'undefined' ? resolveBridgeUrl(location) : undefined)
  let socket: WebSocket | undefined
  let state: BridgeState = targetUrl && WS ? 'disconnected' : 'disabled'
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let retryDelay = 1500
  let closed = false

  const setState = (next: BridgeState) => {
    if (state === next) return
    state = next
    options.onStateChange?.(next)
  }

  const clearTimer = () => {
    if (retryTimer != null) {
      clearTimeout(retryTimer)
      retryTimer = undefined
    }
  }

  const pageMeta = () => ({
    tabId,
    url: typeof location !== 'undefined' ? location.href : '',
    title: typeof document !== 'undefined' ? document.title : 'OpenPiano',
    visibility: typeof document !== 'undefined' ? document.visibilityState : 'visible',
    focused:
      typeof document !== 'undefined' && typeof document.hasFocus === 'function'
        ? document.hasFocus()
        : true,
  })

  const send = (payload: object) => {
    if (socket && socket.readyState === 1) {
      try {
        socket.send(JSON.stringify(payload))
      } catch {
        // Ignore transient send errors during disconnect.
      }
    }
  }

  const sendStatus = () => send({ type: 'status', ...pageMeta() })

  const handleMessage = async (raw: string) => {
    let msg: BridgeMessage
    try {
      msg = JSON.parse(raw) as BridgeMessage
    } catch {
      return
    }
    if (msg.type === 'ping') {
      send({ type: 'pong', ts: msg.ts ?? Date.now() })
      return
    }
    if (msg.type !== 'call' || typeof msg.id !== 'string' || typeof msg.name !== 'string') return
    const tool = toolMap.get(msg.name)
    let result: ToolResult
    if (!tool) {
      result = { ok: false, error: `No tool has the name "${msg.name}".` }
    } else {
      try {
        result = await tool.run(msg.input && typeof msg.input === 'object' ? { ...msg.input } : {})
      } catch (error) {
        result = { ok: false, error: error instanceof Error ? error.message : 'The tool failed.' }
      }
    }
    send({ type: 'result', id: msg.id, result })
  }

  const scheduleReconnect = () => {
    if (closed || !targetUrl || !WS) return
    clearTimer()
    // Avoid polling background tabs; visibilitychange/focus will reconnect immediately.
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      openSocket()
    }, retryDelay)
    retryDelay = Math.min(15000, Math.round(retryDelay * 1.7))
  }

  const openSocket = () => {
    if (closed || !targetUrl || !WS) return
    clearTimer()
    if (socket) {
      try {
        socket.close()
      } catch {
        // Ignore close errors.
      }
      socket = undefined
    }
    setState('connecting')
    let ws: WebSocket
    try {
      ws = new WS(targetUrl)
    } catch {
      setState('disconnected')
      scheduleReconnect()
      return
    }
    socket = ws
    ws.addEventListener('open', () => {
      if (socket !== ws) return
      setState('connected')
      retryDelay = 1500
      send({
        type: 'hello',
        ...pageMeta(),
        tools: tools.map((t) => t.name),
      })
    })
    ws.addEventListener('message', (event) => {
      if (socket !== ws) return
      if (typeof event.data === 'string') void handleMessage(event.data)
    })
    ws.addEventListener('close', () => {
      if (socket !== ws) return
      socket = undefined
      if (!closed) {
        setState('disconnected')
        scheduleReconnect()
      }
    })
    ws.addEventListener('error', () => {
      // Errors are always followed by 'close'; avoid unhandled noise.
    })
  }

  const onBlur = () => {
    if (!closed && state === 'connected') sendStatus()
  }

  const onFocusOrVisible = () => {
    if (closed) return
    if (state === 'connected') {
      sendStatus()
      return
    }
    if (
      state === 'disconnected' &&
      targetUrl &&
      (typeof document === 'undefined' || document.visibilityState !== 'hidden')
    ) {
      retryDelay = 1500
      openSocket()
    }
  }

  let listenersAttached = false
  const attachListeners = () => {
    if (listenersAttached || typeof window === 'undefined' || typeof document === 'undefined') {
      return
    }
    listenersAttached = true
    window.addEventListener('focus', onFocusOrVisible)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onFocusOrVisible)
  }
  const detachListeners = () => {
    if (!listenersAttached || typeof window === 'undefined' || typeof document === 'undefined') {
      return
    }
    listenersAttached = false
    window.removeEventListener('focus', onFocusOrVisible)
    window.removeEventListener('blur', onBlur)
    document.removeEventListener('visibilitychange', onFocusOrVisible)
  }

  attachListeners()
  if (targetUrl && WS) openSocket()

  return {
    status: () => state,
    url: () => targetUrl,
    connect(nextUrl?: string) {
      closed = false
      if (nextUrl) targetUrl = nextUrl
      else if (!targetUrl) targetUrl = `ws://127.0.0.1:${DEFAULT_MCP_BRIDGE_PORT}/ws`
      retryDelay = 1500
      attachListeners()
      openSocket()
    },
    disconnect() {
      closed = true
      clearTimer()
      detachListeners()
      if (socket) {
        const active = socket
        socket = undefined
        try {
          active.close()
        } catch {
          // Ignore close errors.
        }
      }
      setState('disabled')
    },
  }
}
