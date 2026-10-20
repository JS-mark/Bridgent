import type { BridgentTool } from './define-tool'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import { maybeEmitInspectSummary } from './inspect-summary'
import { renderLandingPage, wantsLandingPage } from './landing-page'
import { registerTools } from './register'

export interface CreateWebHandlerOptions {
  name: string
  version: string
  tools: BridgentTool<any, any>[]
}

export interface WebHandler {
  /** Web-standard fetch handler. Wire into Cloudflare/Deno/Bun/Hono/Vercel Edge. */
  fetch: (request: Request) => Promise<Response>
  /** Cleanly close in-flight MCP exchanges. */
  close: () => Promise<void>
}

/**
 * Build a runtime-agnostic MCP handler over the SDK v2 stateless core using
 * Web Standard `Request` / `Response`.
 *
 * Drop-in for Cloudflare Workers, Deno, Bun, Hono, Vercel Edge — anything
 * that accepts a `(request: Request) => Response` handler. Every request is
 * self-describing (no `Mcp-Session-Id`); 2025-era hosts keep working through
 * the SDK's stateless legacy serving.
 */
export async function createWebHandler(opts: CreateWebHandlerOptions): Promise<WebHandler> {
  maybeEmitInspectSummary(opts, { kind: 'web' })

  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: opts.name, version: opts.version })
    registerTools(server, opts.tools)
    return server
  })

  return {
    fetch: async (req) => {
      // Browser hit → friendly landing page instead of MCP 406.
      if (wantsLandingPage(req.method, req.headers.get('accept'))) {
        return new Response(
          renderLandingPage({
            name: opts.name,
            version: opts.version,
            url: req.url,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          },
        )
      }

      return handler.fetch(req)
    },
    close: handler.close,
  }
}
