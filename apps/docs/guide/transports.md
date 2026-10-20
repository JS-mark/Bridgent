# Transports

Bridgent supports three transports for the same tool list:

| Transport | API | When to use |
|---|---|---|
| **stdio** | `createStdioServer` | local IDE-agent integration (Claude Code / Cursor / Codex / Gemini CLI) |
| **HTTP (Streamable)** | `createHttpServer` | self-hosted Node, headless inspection |
| **Web Handler** | `createWebHandler` | Cloudflare / Deno / Bun / Vercel Edge — anywhere with a fetch handler runtime |

All three wrap the same `BridgentTool[]` — switching is just changing one factory.

## stdio

The default. CLI: `bridgent dev <file>`.

```ts
import { createStdioServer, defineTool } from '@bridgent/core'

await createStdioServer({
  name: 'hello',
  version: '0.0.1',
  tools: [/* ... */],
})
```

## HTTP

Built on the [Streamable HTTP](https://modelcontextprotocol.io/) binding — a single endpoint that handles plain JSON-RPC POSTs **and** SSE-style streaming responses.

```ts
import { createHttpServer, defineTool } from '@bridgent/core'

const handle = await createHttpServer({
  name: 'hello-http',
  version: '0.0.1',
  port: 3333, // default 3333
  path: '/mcp', // default '/mcp'
  host: '127.0.0.1', // default loopback only — pass '0.0.0.0' to expose
  tools: [/* ... */],
})

console.error(`Listening at ${handle.url}`)
// handle.close() to shut down cleanly
```

CLI: `bridgent serve <file>`.

### Stateless core (MCP 2026-07-28)

There is no session state: no initialize requirement, no `Mcp-Session-Id`. Every request is self-describing and is answered by a fresh server instance, so the endpoint scales horizontally behind a plain load balancer, and serverless platforms work out of the box. 2025-era hosts keep working through the SDK's stateless legacy serving; modern clients carry the `Mcp-Method` / `Mcp-Name` routing headers per the 2026-07-28 spec.

### Cache hints

For 2026-07-28 clients, cacheable results (including `tools/list`) are emitted with the spec's conservative defaults (`ttlMs: 0`, `cacheScope: 'private'`) automatically. Stable read-only surfaces can opt into longer TTLs:

```ts
await createHttpServer({
  name: 'catalog',
  version: '0.0.1',
  tools,
  cacheHints: { 'tools/list': { ttlMs: 60_000, cacheScope: 'private' } },
})
```

Invalid hints (negative or fractional `ttlMs`, unknown methods or fields) throw at startup, not on the first request. Responses to 2025-era requests are never affected.

### Built on Node's built-in HTTP

Bridgent does **not** add Express, Hono, or Fastify. `createHttpServer` is a thin wrapper around Node's built-in `http.createServer` plus the MCP SDK v2 `createMcpHandler` stateless core.

If you want auth, rate limits, or TLS, mount Bridgent behind a reverse proxy (Caddy / nginx / Cloudflare) — Bridgent is intentionally a single-responsibility server.

## Web Handler

`createWebHandler` returns a runtime-agnostic fetch handler — the same `(Request) => Promise<Response>` shape every modern Web platform speaks. Drop it into Cloudflare Workers, Deno Deploy, Bun, Vercel Edge, or any framework that takes a fetch handler.

```ts
import { createWebHandler, defineTool } from '@bridgent/core'
import { z } from 'zod'

const handler = await createWebHandler({
  name: 'hello-web',
  version: '0.0.1',
  tools: [
    defineTool({
      name: 'add',
      inputSchema: z.object({ a: z.number(), b: z.number() }),
      run: ({ a, b }) => ({ sum: a + b }),
    }),
  ],
})

// handler.fetch: (request: Request) => Promise<Response>
// handler.close: () => Promise<void>
```

### Cloudflare Workers

```ts
export default {
  fetch: handler.fetch,
}
```

### Deno Deploy

```ts
Deno.serve(handler.fetch)
```

### Bun

```ts
Bun.serve({ port: 3333, fetch: handler.fetch })
```

### Vercel Edge / Next.js Route Handler

```ts
// app/mcp/route.ts
export const runtime = 'edge'
export const POST = handler.fetch
export const GET = handler.fetch
export const DELETE = handler.fetch
```

### Hono (any runtime)

```ts
import { Hono } from 'hono'

const app = new Hono()
app.all('/mcp', c => handler.fetch(c.req.raw))
export default app
```

### Web Handler vs HTTP

- **Use HTTP (`createHttpServer`)** when you want a self-hosted Node process — the simplest path for `pnpm start`, systemd, pm2.
- **Use Web Handler (`createWebHandler`)** when deploying to a Web platform that hands you a `Request` and expects a `Response` — Workers, Edge, Deno, Bun.

The transport on the wire is identical (Streamable HTTP); only the integration point differs.

### Migration from v0.4 (`stateful`)

The `stateful` option is gone. The stateless core serves every platform natively — there is nothing to configure for serverless. Cross-call state belongs in explicit tool inputs (handles), not transport sessions. `createStdioServer` now returns a `{ close() }` handle instead of the SDK `McpServer` instance.
