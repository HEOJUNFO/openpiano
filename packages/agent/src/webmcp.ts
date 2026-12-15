import type { BridgeHandle } from './bridge'
import type { AgentTool, ToolResult } from './tools'

/** The part of the WebMCP interface that this page uses. */
interface ModelContext {
  registerTool(tool: object, options?: { signal?: AbortSignal }): unknown
}

/** The same tools for an agent that can run a script in a browser without WebMCP. */
export interface PageTools {
  listTools(): Pick<AgentTool, 'name' | 'title' | 'description' | 'inputSchema'>[]
  callTool(name: string, input?: Record<string, unknown>): Promise<ToolResult>
  /** Live MCP WebSocket bridge handle when enabled in the browser. */
  bridge?: BridgeHandle
}

declare global {
  interface Window {
    openPiano?: PageTools
  }
}

export interface ShareToolsOptions {
  /** Called whenever an agent invokes a tool through WebMCP or `window.openPiano`. */
  onToolCall?: (name: string) => void
}

/**
 * Give the tools to the agents of the browser through WebMCP.
 *
 * Uses `document.modelContext` (2026 W3C WebMCP draft / Chrome 150+) with fallback to
 * `navigator.modelContext` (early preview builds). A browser without WebMCP still receives
 * `window.openPiano` and can be controlled by external MCP clients over the bridge.
 *
 * The result is a function that removes the tools.
 */
export function shareTools(
  tools: AgentTool[],
  bridge?: BridgeHandle,
  options?: ShareToolsOptions,
): () => void {
  const run = async (tool: AgentTool, input: unknown): Promise<ToolResult> => {
    options?.onToolCall?.(tool.name)
    try {
      return await tool.run(input && typeof input === 'object' ? { ...input } : {})
    } catch (error) {
      // A browser replaces the text of a thrown error. Give the fault as a result.
      return { ok: false, error: error instanceof Error ? error.message : 'The tool failed.' }
    }
  }
  const controller = new AbortController()
  const scope = globalThis as unknown as {
    document?: { modelContext?: ModelContext }
    navigator?: { modelContext?: ModelContext }
  }
  const context = scope.document?.modelContext ?? scope.navigator?.modelContext
  if (typeof context?.registerTool === 'function') {
    for (const tool of tools) {
      try {
        const registered = context.registerTool(
          {
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: { readOnlyHint: tool.readOnly },
            execute: (input: unknown) => run(tool, input),
          },
          { signal: controller.signal },
        )
        // A policy of the page can refuse a tool. The page works without it.
        void Promise.resolve(registered).catch(() => {})
      } catch {
        // An old version of the interface can reject the descriptor.
      }
    }
  }
  if (typeof window !== 'undefined') {
    window.openPiano = {
      listTools: () =>
        tools.map(({ name, title, description, inputSchema }) => ({
          name,
          title,
          description,
          inputSchema,
        })),
      async callTool(name, input) {
        const tool = tools.find((t) => t.name === name)
        return tool ? run(tool, input) : { ok: false, error: `No tool has the name "${name}".` }
      },
      ...(bridge ? { bridge } : {}),
    }
  }
  return () => {
    controller.abort()
    bridge?.disconnect()
    if (typeof window !== 'undefined') delete window.openPiano
  }
}
