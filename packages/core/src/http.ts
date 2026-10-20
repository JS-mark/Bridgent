import type { Server as HttpServerInstance } from 'node:http'
import type { BridgentCacheHints } from './cache-hints'
import type { BridgentTool } from './define-tool'
import { createServer } from 'node:http'
import { toNodeHandler } from '@modelcontextprotocol/node'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import { validateCacheHints } from './cache-hints'
import { maybeEmitInspectSummary } from './inspect-summary'
import { renderLandingPage, wantsLandingPage } from './landing-page'
import { registerTools } from './register'

export interface CreateHttpServerOptions {
  name: string
  version: string
  tools: BridgentTool<any, any>[]
  /** Default 3333. */
  port?: number
  /** Default '/mcp'. */
  path?: string
  /** Default '127.0.0.1' (loopback only). Pass '0.0.0.0' to expose. */
  host?: string
  /** Optional cache hints for 2026-07-28 clients (SEP-2549). Defaults: ttlMs 0, cacheScope private. */
  cacheHints?: BridgentCacheHints
}

export interface HttpServerHandle {
  /** The Node http.Server instance. */
  raw: HttpServerInstance
  /** Resolved URL (e.g. http://127.0.0.1:3333/mcp). */
  url: string
  /** Cleanly close the server (and in-flight MCP exchanges). */
  close: () => Promise<void>
}

/**
 * Start an MCP server over Streamable HTTP on the SDK v2 stateless core.
 *
 * Uses Node's built-in `http.createServer` (no express / hono / fastify)
 * wrapping the SDK's `createMcpHandler`. There is no initialize handshake
 * requirement and no `Mcp-Session-Id`: every request is self-describing and
 * answered by a fresh server instance, so the endpoint scales horizontally
 * without sticky sessions. 2025-era hosts keep working through the SDK's
 * stateless legacy serving; modern traffic carries `Mcp-Method` /
 * `Mcp-Name` routing headers per the 2026-07-28 spec.
 */
export async function createHttpServer(opts: CreateHttpServerOptions): Promise<HttpServerHandle> {
  const port = opts.port ?? 3333
  const host = opts.host ?? '127.0.0.1'
  const path = opts.path ?? '/mcp'
  maybeEmitInspectSummary(opts, { kind: 'http', host, port, path })
  validateCacheHints(opts.cacheHints, 'cacheHints')

  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: opts.name, version: opts.version }, { cacheHints: opts.cacheHints })
    registerTools(server, opts.tools)
    return server
  })
  const nodeHandler = toNodeHandler(handler)

  const landingUrl = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}${path}`

  const httpServer = createServer((req, res) => {
    const reqPath = (req.url ?? '').split('?')[0]
    if (reqPath !== path) {
      res.statusCode = 404
      res.setHeader('Content-Type', 'text/plain')
      res.end(`Not Found. MCP endpoint is at ${path}.`)
      return
    }

    // Browser hit (GET + Accept: text/html, no application/json or
    // text/event-stream) → friendly landing page instead of MCP 406.
    if (wantsLandingPage(req.method ?? '', req.headers.accept ?? null)) {
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end(renderLandingPage({ name: opts.name, version: opts.version, url: landingUrl }))
      return
    }

    Promise.resolve(nodeHandler(req, res)).catch((err) => {
      if (!res.writableEnded) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: { message: String(err?.message ?? err) } }))
      }
    })
  })

  await new Promise<void>((resolve) => {
    httpServer.listen(port, host, () => resolve())
  })

  return {
    raw: httpServer,
    url: `http://${host}:${port}${path}`,
    close: async () => {
      await handler.close().catch(() => {})
      await new Promise<void>((resolve, reject) => {
        httpServer.close(err => (err ? reject(err) : resolve()))
      })
    },
  }
}
