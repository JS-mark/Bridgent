---
'@bridgent/core': minor
---

#### MCP 2026-07-28 / SDK v2 stateless core

- All transports run on the MCP SDK v2 stateless core: no initialize requirement, no `Mcp-Session-Id`, horizontal scaling without sticky sessions, serverless out of the box. 2025-era hosts keep working through stateless legacy serving; the same server file serves both protocol eras.
- Under the hood the dependency moved from `@modelcontextprotocol/sdk` (v1 maintenance line) to the v2 split packages `@modelcontextprotocol/server` + `@modelcontextprotocol/node`.
- Breaking (0.x minor, per ADR-034): the `stateful` option is removed from `createHttpServer` / `createWebHandler`; `createStdioServer` returns a `{ close() }` handle instead of the SDK `McpServer` instance.
