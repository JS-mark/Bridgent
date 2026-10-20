# Getting Started

::: warning Prerequisites
- Node **≥ 22.18** (Bridgent uses native `--experimental-strip-types` to run TS without a build step)
- pnpm **≥ 10**
:::

## 1. Install

```bash
pnpm add -D @bridgent/cli @bridgent/core zod
```

## 2. Create your first server

Use the starter generator:

```bash
bridgent init ./server.ts
```

Or create `server.ts` manually:


```ts
import { createStdioServer, defineTool } from '@bridgent/core'
import { z } from 'zod'

await createStdioServer({
  name: 'hello',
  version: '0.0.1',
  tools: [
    defineTool({
      name: 'add',
      description: 'Add two numbers',
      inputSchema: z.object({
        a: z.number(),
        b: z.number(),
      }),
      run: ({ a, b }) => ({ sum: a + b }),
    }),
  ],
})
```

## 3. Run it

```bash
bridgent dev ./server.ts
```

That's it — your file is now an MCP server speaking stdio.

## 4. Try it from Claude Code

Add this to `~/.claude.json` (or your IDE-agent config):

```json
{
  "mcpServers": {
    "hello": {
      "command": "bridgent",
      "args": ["dev", "./server.ts"]
    }
  }
}
```

Restart Claude Code, and you'll see `add` show up in the tool picker.

## 5. Verify with the official inspector

```bash
pnpm dlx @modelcontextprotocol/inspector bridgent dev ./server.ts
```

The inspector lets you list tools, send `tools/call`, and inspect results without an LLM in the loop.

## Next steps

- Browse [examples](https://github.com/js-mark/bridgent/tree/main/examples)
- Try shipped source adapters: [OpenAPI](./from-openapi), [Prisma](./from-prisma), [Drizzle](./from-drizzle), [tRPC](./from-trpc), or [Zod](./from-zod)
- Lock a generated surface down with [local policy](./policy) before sharing the server
- Roadmap: v0.5 adopts the MCP 2026-07-28 spec (stateless core and catalog cache hints shipped; MRTR write confirmation evaluated and deferred by ADR-036); GraphQL remains later until a concrete integration target appears
