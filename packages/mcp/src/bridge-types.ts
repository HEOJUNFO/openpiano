import type { ToolResult } from '@openpiano/agent'

export const OPENPIANO_VERSION = '1.1.1'

export interface TabInfo {
  tabId: string
  url: string
  title: string
  visibility: string
  focused: boolean
  connectedAt: string
  lastActiveAt: string
}

export interface BridgeStatus {
  app: 'openpiano-mcp'
  version: string
  bridgeUrl: string
  mcpUrl: string
  appUrl?: string
  connectedTabs: number
  tabs: TabInfo[]
}

/** Transport-agnostic bridge interface shared by the local hub and secondary proxy clients. */
export interface BridgeExecutor {
  callTool(name: string, input: Record<string, unknown>): Promise<ToolResult>
  status(): Promise<BridgeStatus>
  close(): Promise<void>
}
