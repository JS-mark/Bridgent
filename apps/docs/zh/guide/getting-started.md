# 快速开始

::: warning 先决条件
- Node **≥ 22.18**(Bridgent 使用原生 `--experimental-strip-types` 直接运行 TS,无需构建步骤)
- pnpm **≥ 10**
:::

## 1. 安装

```bash
pnpm add -D @bridgent/cli @bridgent/core zod
```

## 2. 创建第一个服务器

使用 starter 生成器:

```bash
bridgent init ./server.ts
```

或者手动创建 `server.ts`:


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

## 3. 运行它

```bash
bridgent dev ./server.ts
```

搞定 —— 你的文件现在就是一个走 stdio 的 MCP 服务器。

## 4. 在 Claude Code 中使用

把这段加到 `~/.claude.json`(或你的 IDE-agent 配置):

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

重启 Claude Code,你就能在工具选择器里看到 `add`。

## 5. 用官方 Inspector 验证

```bash
pnpm dlx @modelcontextprotocol/inspector bridgent dev ./server.ts
```

Inspector 让你列出工具、发送 `tools/call`、查看结果,全程不需要 LLM 介入。

## 后续步骤

- 浏览[示例](https://github.com/js-mark/bridgent/tree/main/examples)
- 试试已发布的数据源适配器:[OpenAPI](./from-openapi)、[Prisma](./from-prisma)、[Drizzle](./from-drizzle)、[tRPC](./from-trpc) 或 [Zod](./from-zod)
- 共享服务器前,用[本地策略](./policy)收紧生成的工具面
- 路线图:v0.5 落地 MCP 2026-07-28 规范(无状态核心与目录缓存提示已发布;MRTR 写入确认已评估、按 ADR-036 推迟);GraphQL 会等具体集成目标出现后再做
