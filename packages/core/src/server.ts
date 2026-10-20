import type { BridgentCacheHints } from './cache-hints'
import type { BridgentTool } from './define-tool'
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { validateCacheHints } from './cache-hints'
import { maybeEmitInspectSummary } from './inspect-summary'
import { registerTools } from './register'

export interface CreateStdioServerOptions {
  name: string
  version: string
  tools: BridgentTool<any, any>[]
  /** Optional cache hints for 2026-07-28 clients (SEP-2549). Defaults: ttlMs 0, cacheScope private. */
  cacheHints?: BridgentCacheHints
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
  validateCacheHints(opts.cacheHints, 'cacheHints')
  return serveStdio(() => {
    const server = new McpServer({ name: opts.name, version: opts.version }, { cacheHints: opts.cacheHints })
    registerTools(server, opts.tools)
    return server
  })
}
