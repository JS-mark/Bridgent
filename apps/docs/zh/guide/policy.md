# 策略（Policy）

`withPolicy` 用一份本地、声明式的策略包装生成的工具列表，并在运行时强制执行——被拒绝的调用会在工具的 `run` 执行**之前**fail closed。它与传输层无关：包装一次，照常传给 `createStdioServer`、`createHttpServer` 或 `createWebHandler`。

```ts
import { createStdioServer, withPolicy } from '@bridgent/core'
import { fromOpenApi } from '@bridgent/source-openapi'

const tools = withPolicy(await fromOpenApi({ spec }), {
  sourceKinds: { allow: ['openapi'] },
  readOnly: true,
  maxTools: 40,
})

await createStdioServer({ name: 'catalog', version: '1.0.0', tools })
```

## 执行模型

1. **包装期** — 校验并规范化配置，对完整输入列表检查 `maxTools`，并为每个工具编译不可变的允许/拒绝决定。配置非法、工具重名或超出 `maxTools` 会立即抛出 `BridgentPolicySetupError`，配置错误的服务器不会启动。
2. **注册期** — 包括被拒工具在内的所有工具仍会注册到 transport。宿主调用被拒工具时得到的是一致的 policy 错误，而不是 unknown-tool 错误。
3. **调用期** — wrapper 在进入原始 `run` 之前读取已编译的决定。被拒的调用永远不会触达原始回调（调用次数保持 0），并返回单行 JSON payload、`isError: true`：

```json
{ "ok": false, "error": { "kind": "policy", "code": "BRIDGENT_POLICY_DENIED", "violation": "READ_ONLY", "tool": "openapi_createThing", "message": "Policy denied tool \"openapi_createThing\": readOnly policy requires metadata.capability \"read\"; observed \"write\"." } }
```

稳定的机器可读字段是 `kind`、`code`、`violation`、`tool`；message 固定以 `Policy denied tool "<name>": ` 开头。

## 配置参考

| 字段 | 含义 | 拒绝码 |
|---|---|---|
| `tools.allow` / `tools.deny` | 精确、区分大小写的工具名；不支持 glob | `TOOL_NOT_ALLOWED` / `TOOL_DENIED` |
| `sourceKinds.allow` / `sourceKinds.deny` | 精确 source kind：`zod` `openapi` `prisma` `drizzle` `trpc` | `SOURCE_KIND_NOT_ALLOWED` / `SOURCE_KIND_DENIED` |
| `readOnly: true` | 仅允许 metadata 标注 `capability: 'read'` 的工具 | `READ_ONLY` |
| `maxTools` | 对输入工具总数的 setup 期护栏 | setup error，服务器拒绝启动 |
| `limits.rows` / `limits.outputBytes` | 对 adapter 自强制的 `rowLimit` / `outputLimit` 上限提示设天花板 | `ROW_LIMIT_EXCEEDED` / `OUTPUT_LIMIT_EXCEEDED` |
| `require.auditForWrites` | 写工具必须声明 `safety.hasAudit: true` | `AUDIT_REQUIRED` |
| `require.previewTokenForWrites` | 写工具必须声明 `safety.hasPreviewToken: true` | `PREVIEW_TOKEN_REQUIRED` |

选择器语义要点：

- `allow` 必须命中；`deny` 命中永远优先，即使工具已在 allowlist 里。
- 工具与 source 的 allowlist 取交集（都要通过）；deny 命中任一即拒绝。
- `readOnly`、写入安全与 limit 规则优先于 allowlist——allowlist 不能豁免安全规则。
- 空 `allow: []` 表示全部拒绝；空 `deny: []` 无效果。

## Metadata 要求

依赖 source metadata 的策略规则按 fail-closed 读取。配置的规则需要某个字段而工具未声明时，调用以 `METADATA_MISSING`（未知值则是 `METADATA_INVALID`）拒绝，而不是放行：

- `sourceKinds` 选择器要求 `metadata.source.kind`。
- `readOnly` 与写入安全规则要求 `metadata.capability` 为 `read` 或 `write`。
- limit 规则比较的是 **adapter 自己强制执行**的上限（`metadata.limits.rowLimit` / `outputLimit`）；policy 不会 clamp 输入或截断输出。hint 缺省默认拒绝，需要按规则显式豁免：

```ts
const tools = withPolicy(await fromDrizzle({ db, tables }), {
  limits: {
    rows: { max: 100, onMissing: 'deny' },
    outputBytes: { max: 256_000, onMissing: 'ignore' },
  },
})
```

纯名称策略（`tools.allow` / `tools.deny`）不读取 metadata，因此也适用于没有 metadata 的手写 `defineTool` 工具。

## Prisma 写入走 allowlist

`@bridgent/source-prisma` 生成的写入可以钉死在显式工具 allowlist 上，并要求声明审计与 preview-token 安全性：

```ts
const tools = withPolicy(await fromPrisma({
  client: prisma,
  namespace: 'prisma_',
  allow: { mutating: true },
  writes: {
    allowTools: ['prisma_user_update'],
    audit: { write: auditSink },
  },
}), {
  tools: { allow: ['prisma_user_findMany', 'prisma_user_update'] },
  sourceKinds: { allow: ['prisma'] },
  require: {
    auditForWrites: true,
    previewTokenForWrites: true,
  },
})
```

## tRPC：一个 query + 一个显式 allowlist 的 mutation

```ts
const tools = withPolicy(fromTrpc({
  router,
  allow: { mutating: true, tools: ['trpc_user_update'] },
}), {
  tools: { allow: ['trpc_user_getById', 'trpc_user_update'] },
  sourceKinds: { allow: ['trpc'] },
})
```

## Inspector

`bridgent inspect --probe` 会把 enforced policy（来自 `withPolicy` 内部标记）输出为独立区块，与 advisory metadata 警告明确区分：

```text
Policy: enforced at runtime (withPolicy); denied calls fail closed before run
  tools.allow: prisma_user_findMany, prisma_user_update
  sourceKinds.allow: prisma
  require.auditForWrites: true
  require.previewTokenForWrites: true
```

metadata 警告保持 advisory——描述的是 adapter 声明了什么；Policy 行描述的是运行时实际强制了什么。
