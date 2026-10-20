import type { BridgentTool } from './define-tool'
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { maybeEmitInspectSummary } from './inspect-summary'
import { registerTools } from './register'

export interface CreateStdioServerOptions {
  name: string
  version: string
  tools: BridgentTool<any, any>[]
}

export interface StdioServerHandle {
  /** Close the stdio connection: the pinned server instance and the transport. */
  close: () => Promise<void>
}

/**
 * Serve Bridgent tools over stdio on the SDK v2 stateless core.
 *
 * One factory instance is pinned per connection; the opening exchange selects
 * the protocol era (2026-07-28 per-request or the 2025 initialize handshake),
 * so both modern and legacy hosts connect to the same server file.
 */
export async function createStdioServer(opts: CreateStdioServerOptions): Promise<StdioServerHandle> {
  maybeEmitInspectSummary(opts, { kind: 'stdio' })
  return serveStdio(() => {
    const server = new McpServer({ name: opts.name, version: opts.version })
    registerTools(server, opts.tools)
    return server
  })
}
