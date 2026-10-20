# Progress Log

按日记录 Bridgent AI 的开发进度。最新日期在最上面。

---

## 2026-10-20 — v0.5.1 评估收口 + v0.5.2 cacheHints shipped + ADR-035 Prisma 7 调研闭环

### v0.5.1 MRTR 评估（ADR-036：设计已验证、实现推迟）

- ✅ 实测 SDK v2.3.1 类型：`ToolCallback` 可返回 `InputRequiredResult`；`inputRequired.elicit` + `acceptedContent(ctx.mcpReq.inputResponses, key, schema)` 构成完整确认回路；`requestState` 为攻击者可控输入，跨实例需 `createRequestStateCodec` HMAC。SDK 文档 deploy 示例与 Prisma 写确认 1:1 同构。
- ✅ 决策推迟实现：需要先扩展 core `run` 契约（ctx + 协议返回值透传哨兵，应另立 ADR）+ source-prisma 七类写工具的第二确认模式 + 真实 host 集成数据支撑信任模型切换。触发条件记录在 ADR-036。

### v0.5.2 工具目录缓存提示（shipped）

- ✅ `packages/core/src/cache-hints.ts`：`BridgentCacheHints` 类型 + setup 期校验（SDK 的构造期 RangeError 在按请求建实例模型下会推迟到首个请求，自行提前校验保证 fail-fast）。
- ✅ 三个 transport 均接受 `cacheHints` 并透传给 `McpServerOptions`；SDK 默认已发送 `ttlMs: 0 / cacheScope: 'private'`（规范合规自动获得）。
- ✅ 测试：7 个用例（非法 hints 五类启动期拒绝 + 合法值 + 现代客户端 e2e）。
- ✅ 文档：EN/ZH transports「缓存提示」小节、changelog、changeset（core patch）。

### ADR-035 Prisma 7 调研（结论 = ADR-037）

- ✅ 关键事实：`Prisma.dmmf` 在 v7 运行时已移除（orm#27028）；v7 generator `output` 必填、客户端不再进 node_modules，`readDefaultDmmf()` 的 `import('@prisma/client')` 集成缝失效；DMMF 本就是内部 API（discussion #20412）；官方方向是构建期元数据（`@prisma/get-dmmf` / companion generator）。
- ✅ 决策：维持 6.19.x（ADR-014 继续有效）；Prisma 7 支持设计为显式元数据输入的新集成模式 `fromPrisma({ client, models })`，触发条件是出现真实 Prisma 7 用户。

### 验证

- ✅ `pnpm --filter @bridgent/core test`（cacheHints 7/7；随后跑完整门禁见下）
- ✅ `pnpm turbo run build test typecheck lint`

---

## 2026-10-20 — v0.5.0 SDK v2 无状态核心迁移 shipped

### 调研结论（与 roadmap 假设的差异）

- **没有 `@modelcontextprotocol/sdk@2` 单包**：v2 把单包拆成了 `@modelcontextprotocol/server` / `client` / `core` / `node` / `express` / `hono` / `fastify` / `server-legacy` / `codemod`。npm 上的 `sdk@2.3.1` 不是迁移目标。
- 服务端新入口：stdio 走 `serveStdio(factory)`（返回 `{ close() }` handle，每个连接 pin 一个 factory 实例）；HTTP/Web 走 `createMcpHandler(factory)`（返回 web-standard `{ fetch, close }`），Node 侧用 `@modelcontextprotocol/node` 的 `toNodeHandler` 适配。
- 默认 `legacy: 'stateless'`：同一端点同时服务 2026-07-28 每请求时代（无 initialize、无 `Mcp-Session-Id`、`Mcp-Method`/`Mcp-Name` 路由头）和 2025 时代（无状态 legacy serving，2025 的 GET/DELETE 会话操作返回 405）。
- `registerTool` v2 直接收 zod object（Standard Schema），旧的 `.shape` 传法变成 deprecated 重载。
- zod peer 要求 `^4.2.0`，catalog 已是 `^4.4.3` ✓。

### 已完成

- catalog：`@modelcontextprotocol/sdk ^1.29.0` → `@modelcontextprotocol/server ^2.3.1` + `@modelcontextprotocol/node ^2.1.1`（+ 测试用 `@modelcontextprotocol/client ^2.3.1`）。
- `packages/core`：`register.ts` 直接传 zod object；`server.ts` 改 `serveStdio`（返回类型 `StdioServerHandle`）；`http.ts` 改 `createMcpHandler` + `toNodeHandler`；`web.ts` 改 `createMcpHandler`。**`stateful` 选项从 http/web 移除**（ADR-034 允许的 0.x minor 破坏性变更），landing page / 404 路由 / inspect summary 行为保持。
- tsdown neverBundle（core + cli）：`@modelcontextprotocol/sdk` 精确项 → `/^@modelcontextprotocol\//.*/` 作用域正则。
- core 测试：http/web 增加新协议时代端到端用例（SDK client `versionNegotiation: { mode: 'auto' }` → `getProtocolEra() === 'modern'` → listTools/callTool），旧时代断言改为无会话（`mcp-session-id` 为 null、无会话头直接 tools/list）；metadata 测试的 inputSchema 断言更新为 zod object。
- host-test（协议级 harness）：三个测试文件迁到 v2 client；stdio/http 各增加 modern-era 用例并断言 era；web 原始 JSON-RPC 断言改为无会话；CLI 冒烟不变（走 v2 client 默认 2025 握手）。
- 公开文档：EN/ZH transports 重写 stateful 章节为「无状态核心」+ 迁移说明；changelog v0.5.0 条目（含 breaking 说明）；getting-started 路线图行更新。
- changeset：`@bridgent/core` minor。

### 验证

- ✅ `pnpm turbo run build test typecheck lint`：31/31 tasks 全绿（core 58 tests + host-test 6 tests 双时代 e2e + cli 20 tests）
- 🟡 examples 无需改动（grep 确认无人使用 `stateful`；`await createStdioServer(...)` 用法不受返回类型变化影响）

---

## 2026-10-20 — v0.4.0 policy runtime shipped

### 已完成

- ✅ `packages/core/src/policy.ts`：按 ADR-033 契约实现 `withPolicy(tools, policy)`
  - config 校验与规范化：未知 key / 错误类型 / NaN / 负数小数 / 未知 enum → `BRIDGENT_POLICY_INVALID`（带 path）；后期修改原 policy 对象不影响已编译决定
  - setup 期护栏：`maxTools` 按预过滤总数计数（固定消息）、重复工具名直接 invalid
  - 逐工具编译不可变 decision，10 级优先级：metadata 完整性 → tool/source deny → tool/source allow → readOnly → audit → previewToken → rows → outputBytes；deny 高于 allow，安全规则不可被 allowlist 豁免
  - metadata 依赖 fail-closed（`METADATA_MISSING` / `METADATA_INVALID`）；limits 比较的是 adapter 自强制 hint，缺省默认 deny，`onMissing: 'ignore'` 显式豁免
  - wrapper 为 async run：拒绝在进入原始回调前抛 `BridgentPolicyError`（原始 run 调用次数保持 0）
  - 返回数组带 non-enumerable policy marker（core 内部，非 public API）
- ✅ `registerTools` 只捕获 `BridgentPolicyError`，映射为单行 `BRIDGENT_POLICY_DENIED` JSON payload + `isError: true`；其它异常照旧交给 MCP SDK；被拒工具仍注册（宿主拿到 policy 错误而非 unknown-tool）
- ✅ `createInspectSummary` 从 marker 输出 server 级 `policy: { enforced: true, rules }`；无 policy 时字段缺省
- ✅ CLI `inspect --probe`：enforced policy 输出为独立区块（与 advisory metadata 警告明确区分），summary 解析新增 policy 形状校验
- ✅ 测试：core 新增 43 个 policy 用例（全部 11 个 violation code、setup errors、MCP payload 精确匹配、marker 不可枚举、决定不可变）；CLI 新增 3 个 policy 用例
- ✅ 公开文档：EN/ZH `Policy` 指南（ADR 三个示例 + limits + Inspector 章节）、changelog v0.4.0 条目、双语言 sidebar、getting-started 引导行
- ✅ changeset：`@bridgent/core` minor、`@bridgent/cli` patch
- ✅ `docs/roadmap.md` v0.4 契约状态更新为 shipped（2026-10-20）

### 验证

- ✅ `pnpm turbo run build test typecheck lint`：31/31 tasks 全绿（core 58 tests、cli 20 tests、docs lint + build）
- 实现过程中处理的问题：`isRecord` 收窄导致后续属性类型退化为 `unknown`（守卫后用接口类型局部别名恢复）、`Error.name` 覆盖需 `override` 修饰符、`noUncheckedIndexedAccess`（测试加 `first()` helper）、antfu 规范（import 排序、for 循环花括号、示例 JSON 经 `lint --fix` 规范化）

---

## 2026-10-20 — v0.5 规划校准：协议跟进主线

### 背景

对照 2026-10 的 MCP 生态做 roadmap 评估：v0.1–v0.3 已发布（npm 最后 publish 2026-07-13），v0.4 Policy Runtime 处于 ADR-033 已冻结、验收基线测试已建、runtime 未实现的阶段。评估发现两个 roadmap 盲区：

1. MCP 规范 2026-07-28 破坏性更新（无状态协议核心、MRTR、`Mcp-Method`/`Mcp-Name` 路由头、`ttlMs` 缓存提示）在 roadmap 中没有任何迁移条目；官方 TS SDK v2 线已实现新规范（2026-10 到 2.3.1），v1.x 进入维护线，而 catalog 钉在 `^1.29.0`。
2. Prisma 7（GA 2025-11-19，至今约 11 个月）仍被 ADR-014 / v0.3 non-goals 当作条件性非目标，新用户开箱即 7.x，摩擦在变大。

### 已完成

- ✅ 新增 ADR-034：v0.5 主题定为「协议跟进」（SDK v2 / 无状态核心迁移 / MRTR 写入确认评估 / 工具目录缓存提示），v0.4 按 ADR-033 原样收尾不扩 scope。
- ✅ 新增 ADR-035：Prisma 7 升级路径从条件性非目标转为 v0.5 并行排期调研，结论落地前 ADR-014 继续有效。
- ✅ `docs/roadmap.md` 新增「v0.5 Planned Scope: Protocol Currency」章节：v0.5.0 SDK v2 无状态迁移 / v0.5.1 MRTR 确认流评估 / v0.5.2 工具目录缓存提示 / 并行 Prisma 7 调研 / Explicit Non-Goals / 验收标准。
- ✅ `docs/roadmap.md` 原「Deferred v0.5+ Ecosystem Directions」更名 v0.6+，Hub 条目注明对齐官方 MCP registry 元数据格式而非自建私有格式。
- ✅ 同步公开文档 roadmap 口径：EN/ZH getting-started 路线图行补 v0.5 协议迁移；`changelog.md` 的 Current Roadmap 章节原先还把 tRPC 列为 next（已过期），改为 v0.4 policy → v0.5 协议跟进 → GraphQL → deferred。

### 验证

- ✅ `PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false CI=true pnpm --filter @bridgent/docs lint`
- ✅ `PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false CI=true pnpm --filter @bridgent/docs build`（VitePress build complete）
- 说明：内部 `docs/`（roadmap / decisions / progress）不在任何 lint 任务覆盖范围内，本次未改动 packages 代码，未跑完整 `pnpm check`。

---

## 2026-07-08 — v0.4 planning calibration

### 已完成

- ✅ Review v0.4 design,确认原 `v0.4+ Ecosystem` 同时包含 GraphQL、Hub、private registry、hosted control plane、trace export、Policy DSL、Python bridge,范围过宽。
- ✅ 将 v0.4 收敛为 `Policy Runtime MVP`:
  - 基于 v0.3 metadata,但从 advisory hints 升级为 runtime enforcement
  - 本地 code-authored policy,不引入 hosted config / registry / control plane
  - 覆盖 allowed tools、read-only mode、tool count guard、row/output limits、mutating safety metadata requirement
- ✅ 将 GraphQL source、Hub/private registry、hosted control plane、OTel/Langfuse/Grafana trace export、Python bridge 明确后置为 v0.5+ ecosystem directions。
- ✅ 同步公开 README / getting-started / what-is 文案,避免继续把 v0.3 tRPC、metadata、inspect hints 写成待办。

### 验证

- ✅ `PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false CI=true pnpm --filter @bridgent/docs lint`
- ✅ `PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false CI=true pnpm --filter @bridgent/docs build`

---

## 2026-07-08 — v0.3.1 metadata + v0.3.2 inspect hints

### 已完成

- ✅ `@bridgent/core` 新增 additive `BridgentTool.metadata` contract:
  - source kind/name/reference
  - read/write capability
  - auth/context、audit、preview-token safety flags
  - row/output limit hints
- ✅ 新增 inspect summary probe:
  - `createStdioServer` / `createHttpServer` 在 `BRIDGENT_INSPECT_HINTS=1` 下输出 sentinel JSON summary 后退出
  - 正常 transport 注册行为不变,metadata 不进入 MCP SDK `registerTool` options
- ✅ `@bridgent/source-trpc` / OpenAPI / Prisma / Drizzle 回填 source metadata
- ✅ `bridgent inspect --probe` 显式启用 metadata probe,并在打开官方 MCP Inspector 前打印:
  - source/tool 分组
  - stdio 与默认 HTTP host config snippets
  - mutating tools、缺 audit metadata、大量工具数量 warning
- ✅ 补充 focused tests:
  - core metadata / summary
  - adapter metadata
  - CLI inspect formatter/parser

### 验证

- ✅ `pnpm --filter @bridgent/source-trpc test`
- ✅ `pnpm --filter @bridgent/source-openapi test`
- ✅ `pnpm --filter @bridgent/source-drizzle test`
- ✅ `pnpm --filter @bridgent/source-prisma test`
- ✅ `pnpm --filter @bridgent/cli test`
- 🟡 `@bridgent/core` metadata test 通过;完整 core HTTP tests 在默认 sandbox 中因 `listen EPERM 127.0.0.1` 需要提升权限验证

### 仍然 deferred

- GraphQL source、Hub/private registry、hosted control plane、custom inspector web UI、tRPC subscriptions、OAuth2 PKCE、recursive Prisma relation graph writes、Prisma 7 support 继续保持 v0.4+ / explicit non-goals。

---

## 2026-06-15 — v0.3.0 tRPC source MVP implementation

**Spec**: [`superpowers/specs/2026-06-12-v0.3-trpc-source-design.md`](./superpowers/specs/2026-06-12-v0.3-trpc-source-design.md)

**Plan**: [`superpowers/plans/2026-06-12-v0.3-trpc-source.md`](./superpowers/plans/2026-06-12-v0.3-trpc-source.md)

### 已完成

- ✅ 新增 `@bridgent/source-trpc` package scaffold,使用 workspace catalog 管理 `@trpc/server`
- ✅ 实测 tRPC v10/v11 runtime shape:
  - v11 procedure kind: `_def.type`
  - v10 procedure kind: `_def.query` / `_def.mutation` / `_def.subscription`
  - 两者都可通过 `router._def.procedures` 获取扁平 procedure path map
- ✅ 实现 `fromTrpc({ router, createContext?, toolPrefix?, procedureFilter?, allow? })`
- ✅ Query procedure 默认暴露为 MCP tool;mutation 默认隐藏;subscription 不暴露
- ✅ Mutation 需要 `allow.mutating: true` + `allow.tools` 最终工具名 allowlist
- ✅ Zod object input 映射为 MCP input schema;无输入 procedure 映射为空 strict object schema;非 object / opaque parser 明确失败
- ✅ Review 后补强:
  - Zod v4 object-like input 使用结构化识别,避免跨 package 同版本 Zod instance 被误拒
  - `allow.tools` 中未知或非 mutation 的最终工具名启动即报错
  - 新增 v10-style `_def.query` / `_def.mutation` 兼容测试
  - 公开文档在 publish 前使用待发布口径,publish 准备阶段切回 v0.3 已发布口径
- ✅ 新增 `examples/06-trpc-router`,默认 query server + 显式 mutating variant
- ✅ 新增中英文 `From tRPC` 文档、source overview、getting-started、README 与 changelog 更新
- ✅ `bridgent dev` 启动提示明确 stdio 无 HTTP URL,并引导使用 `bridgent inspect <file>`

### 验证

- ✅ `pnpm --filter @bridgent/source-trpc test`(12 tests)
- ✅ `pnpm --filter @bridgent/source-trpc typecheck`
- ✅ `pnpm --filter @bridgent/source-trpc build`
- ✅ `pnpm docs:build`
- ✅ `pnpm turbo run build test typecheck lint`
- ✅ `pnpm --filter @bridgent/source-trpc publish --dry-run --no-git-checks`

### 待继续

- ✅ v0.3.1 source capability metadata
- ✅ v0.3.2 `bridgent inspect` / CLI hints
- ✅ 发布前确认 `@bridgent/source-prisma@0.2.4` 已在 npm registry 上

---

## 2026-06-12 — v0.3 tRPC source planning

**Spec**: [`superpowers/specs/2026-06-12-v0.3-trpc-source-design.md`](./superpowers/specs/2026-06-12-v0.3-trpc-source-design.md)

**Plan**: [`superpowers/plans/2026-06-12-v0.3-trpc-source.md`](./superpowers/plans/2026-06-12-v0.3-trpc-source.md)

### 已完成

- ✅ 将 v0.3 主线收敛为 `@bridgent/source-trpc` MVP,避免同时启动 GraphQL、Hub、hosted control plane 等平台化方向
- ✅ 明确 tRPC query 默认暴露、mutation 显式 allowlist、subscription 暂不支持
- ✅ 明确 source capability metadata 作为 tRPC MVP 之后的增量,为 inspector hints 与后续 policy DSL 铺路
- ✅ 更新 `docs/roadmap.md`,把 GraphQL、Hub、private registry、hosted control plane 移到 v0.4+ ecosystem

---

## 2026-06-11 — v0.2.4 Prisma relation write inputs

**Spec**: [`superpowers/specs/2026-06-11-prisma-relation-writes-design.md`](./superpowers/specs/2026-06-11-prisma-relation-writes-design.md)

### 已完成

- ✅ `@bridgent/source-prisma` 写入 data schema 新增一层 relation `connect` / shallow nested `create`
- ✅ 覆盖范围:
  - `create.data`
  - `update.data`
  - `upsert.create`
  - `upsert.update`
- ✅ `createMany` / `updateMany` 保持 scalar-only,与 Prisma nested write 能力对齐
- ✅ nested create 会省略父 relation 自动填充的 backlink foreign-key scalar 字段
- ✅ 测试覆盖 schema 级 relation 输入和工具 commit 透传
- ✅ package README、VitePress 中英文文档、changelog、roadmap、设计文档同步到 v0.2.4

---

## 2026-06-09 — v0.2.3 Prisma writes hardening

### 已完成

- ✅ 新增 `createJsonlAuditSink({ path })`,内置本地 JSONL 审计文件 helper
- ✅ 新增 `idempotencyKey`,支持同进程 in-flight 去重和成功提交短期重放,避免宿主重试造成重复写入
- ✅ Changelog / README / VitePress 中英文文档按实际包版本拆分:
  - `@bridgent/source-drizzle@0.2.0`:第四种数据源路径 Drizzle
  - `@bridgent/*@0.2.1`:版本线同步,no behavior changes
  - `@bridgent/source-prisma@0.2.2`:Prisma 审计写工具初始实现
  - `@bridgent/source-prisma@0.2.3`:JSONL audit helper + idempotency hardening
- ✅ 发布流按真实包版本校准:
  - `.changeset/config.json` 移除 `linked`,避免 `source-prisma@0.2.3` 带动无关包空 bump
  - `docs/release-checklist.md` 明确当前 release 是已发布的 `@bridgent/source-prisma@0.2.3` 单包补丁
  - `docs/launch/*` 改为 0.2.3 已发布后的推广文案

---

## 2026-06-08 — v0.2.2 Prisma writes runtime

**Spec**: [`superpowers/specs/2026-06-08-prisma-writes-impl-design.md`](./superpowers/specs/2026-06-08-prisma-writes-impl-design.md)

### 已完成

- ✅ `@bridgent/source-prisma` 新增写工具运行时:
  - `create`
  - `createMany`
  - `update`
  - `updateMany`
  - `upsert`
  - `delete`
  - `deleteMany`
- ✅ 写操作必须同时满足:
  - `allow.mutating: true`
  - `writes.allowTools` 非空
  - `writes.audit.write` 存在
- ✅ 所有写工具走 `dryRun -> previewToken -> commit` 两步协议
- ✅ Preview token 为内存一次性 token,默认 60000 ms 过期,绑定工具名和参数 hash
- ✅ `updateMany/deleteMany` 拒绝空 `where`;`update/upsert/delete` 限制 unique-only `where`
- ✅ `create` 输入不会强制要求 Prisma default/generated 字段;`update` 输入默认排除 id/unique/generated/updatedAt
- ✅ 大影响写入需要 `confirmLargeImpact: true`
- ✅ audit sink fail-closed:commit-attempt 审计失败时不执行数据库写入,并记录 attempted/final 状态
- ✅ 新增 `examples/03b-prisma-writes` SQLite 示例
- ✅ 中英文 Prisma 文档、package README、roadmap、设计文档同步

### 后续规划

- 一层 relation connect/create 输入 schema 已在 v0.2.4 按 Prisma DMMF 能力补齐;更深层 relation graph writes 继续保持 deferred。

---

## 2026-06-07 — v0.2 complete

**Plan**: [`superpowers/plans/2026-06-07-v0.2-complete.md`](./superpowers/plans/2026-06-07-v0.2-complete.md)

### 已完成

- ✅ `bridgent init` 默认写入改成原子 `wx`,避免 check-then-write 覆盖竞态
- ✅ `@bridgent/source-openapi` 新增 API-key 鉴权:
  - header
  - query parameter
  - cookie
- ✅ 新增 `@bridgent/source-drizzle`
  - 每张表生成只读 `findMany` 工具
  - `limit` 默认值与 `maxLimit` clamp
  - 支持 `offset` 与 `tableFilter`
  - 不接受 raw SQL,不生成写工具
- ✅ 新增 Prisma writes 设计文档: [`design/prisma-writes-v0.2.md`](./design/prisma-writes-v0.2.md)
- ✅ release/checklist/docs/source overview/中英文文档同步到 v0.2 范围

### 明确未做

- `bridgent expose` 继续等待配置模型稳定
- Prisma runtime write tools 未开放,只完成设计
- tRPC / GraphQL 留到 v0.3+ 或明确用户集成后再做

---

## 2026-06-07 — v0.2 CLI init

**Plan**: [`superpowers/plans/2026-06-07-v0.2-cli-init.md`](./superpowers/plans/2026-06-07-v0.2-cli-init.md)

### 已完成

- ✅ 新增 `bridgent init [file] [--force]`
  - 默认生成 `server.ts`
  - 支持自定义路径并递归创建父目录
  - 默认保护已有文件,`--force` 才覆盖
  - 生成可编辑的 `@bridgent/core` + Zod + `createStdioServer` starter
- ✅ CLI 单测覆盖默认生成、嵌套路径、覆盖保护、force 覆盖、生成内容
- ✅ 英文/中文 getting-started、CLI 文档、README 同步 `init` 入口

### 后续规划

- v0.2 下一步不要同时开 Drizzle、tRPC、GraphQL;先根据实际用户路径选择一个主 source adapter。
- `bridgent expose` 仍等待配置模型稳定后再做。

---

## 2026-06-07 — Roadmap calibration

### 已完成

- ✅ 新增 [`roadmap.md`](./roadmap.md) 作为当前有效规划源；旧 proposal 与 `docs/plans/` 只保留历史背景
- ✅ ADR-027：CLI npm 包名确认使用 `@bridgent/cli`，安装后的 binary 继续叫 `bridgent`
- ✅ 修正文档口径：
  - v0.1 alpha 已发布范围固定为 Zod / OpenAPI / Prisma(read-only) + stdio / HTTP / Web handler + thin CLI
  - Drizzle / tRPC / GraphQL、Prisma writes、custom Inspector、hosted control plane 均为后续规划
  - OpenAPI v0.1 只承诺 Bearer auth；API key / OAuth2 后续再做

### 后续规划

- v0.2 优先级：CLI onboarding、Drizzle 或 tRPC source、OpenAPI API-key auth、Prisma write design（审计日志 + allowlist + dry-run 方案先行）
- v0.3+：Hub / private registry / hosted control plane / OTel trace / policy DSL / Python bridge

## 2026-06-06 — Plan 6: Bridgent AI 品牌 + changesets 发布流 + 发布渠道文案

**Plan**: [`plans/2026-06-06-plan-6-launch.md`](./plans/2026-06-06-plan-6-launch.md)

### 已完成

- ✅ **品牌升级 Bridgent → Bridgent AI**（仅显示名）
  - README hero + npm badge / VitePress title / docs 顶页 hero / what-is-bridgent.md / 4 个 publishable 包 metadata（description / keywords / homepage / repo / bugs）
  - npm 包名（`bridgent` / `@bridgent/*`）与 CLI binary 名保持不变（避免无收益 breaking change）
- ✅ **changesets 发布流**：
  - `.changeset/config.json` — 当时使用 `linked` 模式让 4 个 publishable 包同步版本，private 包（host-test / docs / examples）忽略；该决策后续已由 ADR-032 改为按包独立版本
  - `.changeset/inaugural-release.md` — 0.0.1 → 0.1.0 首发 changeset，描述三 source + 三 transport
  - root devDeps 加 `@changesets/cli@^2.31` + `@changesets/changelog-github@^0.7`
  - 三个 npm script：`changeset` / `version-packages` / `release`
- ✅ **`.github/workflows/release.yml`**：`changesets/action@v1` 标准配置，PR 模式 + npm provenance
- ✅ **发布前 checklist + Release notes 模板**：
  - `docs/release-checklist.md` —— pre-flight、secret 二选一（NPM_TOKEN vs OIDC trusted publisher）、当时的 Version PR 流、回滚说明；后续已改为本地手动 publish checklist
  - `.github/RELEASE_TEMPLATE.md` —— 含 changelog placeholder 与 hosts 跳转
- ✅ **5 篇发布渠道文案**（中英双语）：
  - 英文：`docs/launch/{hn,ph,twitter}.md`（HN Show / Product Hunt / X thread）
  - 中文：`docs/launch/{v2ex,zhihu}.md`（V2EX 创意工坊 + 知乎专栏）
  - `docs/launch/README.md` 总 playbook，按时区编排发布顺序
- ✅ ADR-024 ~ ADR-026 进 `docs/decisions.md`

### 关键技术决策（详见 ADR-024 ~ ADR-026）

1. 品牌仅改显示名，npm 名 / CLI 名 / import 名保持
2. 当时 4 个 publishable 包用 changesets `linked` 同步版本，alpha 期降低用户记忆成本；后续 0.2.3 发布流已改为按包独立版本
3. 发布渠道文案中英双语并行，覆盖国际 + 国内开发者两个战场

### 端到端验证（全绿 ✅）

| 步 | 命令 | 结果 |
|---|---|---|
| 1 | `pnpm install`（catalog 加 `@changesets/cli` + `@changesets/changelog-github`） | ✅ |
| 2 | `@changesets/read` 解析 `.changeset/*.md` | ✅ 1 个 pending changeset，影响 4 个 publishable 包，全部 minor |
| 3 | `pnpm turbo run lint typecheck test build` | ✅ **22/22 tasks**，host-test 3 transport e2e 仍全过 |
| 4 | VitePress build / 标签栏 title | ✅ "Bridgent AI" |
| 5 | publishable 包 metadata（description / keywords / homepage / repository / bugs） | ✅ 4 包全部带新品牌 |
| 6 | `.changeset/config.json` 当时 linked + ignore 私包；后续已由 ADR-032 改为独立版本 | ✅ |
| 7 | `.github/workflows/release.yml` 静态合法（YAML） | ✅ |

> `pnpm changeset status` 在仓库尚未有任何 git commit 时会因为找不到 `main` 分支基线报错；首个 commit 后即可正常使用。这是 changesets 的预期行为（有记录在 `docs/release-checklist.md` 的 pre-flight）。

### 下一步

- Plan 7+：自写 Bridgent Inspector（差异化 web UI）+ source-prisma v0.2（写操作 + audit log）
- Plan 8+：source-drizzle / source-trpc / source-graphql

---

## 2026-06-06 — Plan 5: 跨宿主 harness + WebStandard transport + 4 份 host 配置

**Plan**: [`plans/2026-06-06-plan-5-cross-host.md`](./plans/2026-06-06-plan-5-cross-host.md)

### 已完成

- ✅ `packages/core/src/web.ts` — `createWebHandler({ tools, stateful? })` → `{ fetch, close }`，基于 SDK `WebStandardStreamableHTTPServerTransport`，可贴进 Cloudflare/Deno/Bun
- ✅ `packages/core/test/web.test.ts` — fetch() 直打 handler 验证 init + tools/list（无端口监听）
- ✅ `packages/host-test`（**private** workspace 包）— 跨 stdio / HTTP / Web 三 transport 的协议层 e2e harness，用官方 SDK Client 直连，等价"任何 1.x 客户端"
- ✅ `examples/05-web-handler` — 纯 fetch handler + ~25 行 Node http adapter，README 演示 Cloudflare/Deno/Bun 一行集成
- ✅ 4 份 host 配置文档：`apps/docs/guide/hosts/{claude-code,cursor,codex,gemini-cli}.md`；sidebar 增 "Hosts" 分组
- ✅ README hero 加 `assets/demo.gif` placeholder + Hosts 跳转区
- ✅ `docs/recording.md` — vhs 录制配方（demo GIF 留给后续手工交付）
- ✅ ADR-021 ~ ADR-023 进 `docs/decisions.md`

### 关键技术决策（详见 ADR-021 ~ ADR-023）

1. WebStandard transport：纯 Web Handler，Node-HTTP adapter 自写 ~25 行（零额外 framework）
2. 跨宿主验证 = 协议层 harness + 配置文档（不做 GUI 自动化）
3. Host 配置进 docs sidebar，README 只留 hero + 跳转

### 端到端验证（全绿 ✅）

| 步 | 命令 | 结果 |
|---|---|---|
| 1 | `pnpm turbo run lint typecheck test build` | ✅ **22/22 tasks** |
| 2 | core 6 单测（含 web.test.ts SSE init+list） | ✅ 全过 |
| 3 | host-test 三 transport e2e | ✅ stdio + HTTP + Web 各 1 case 全过（3/3） |
| 4 | example 05 e2e curl | ✅ initialize → session id → `tools/list` → `tools/call add{a:7,b:8}` → `{"sum":15}` |
| 5 | 25 行 Node-HTTP→Web-Standard adapter | ✅ Readable.toWeb / fromWeb + duplex:'half' 工作正常 |

### 下一步

- Plan 6：发布流（changesets）+ awesome-* PR + HN/PH 文案 + 真录 demo GIF

---

## 2026-06-05 — Plan 4: HTTP/SSE 双协议 + `bridgent serve` / `inspect`

**Plan**: [`plans/2026-06-04-plan-4-http-inspect.md`](./plans/2026-06-04-plan-4-http-inspect.md)

### 已完成

- ✅ `packages/core` 新增：
  - `register.ts` — 抽出 `registerTools(server, tools)` helper（stdio / http 共享）
  - `http.ts` — `createHttpServer({ tools, port, path, host, stateful })`（基于 SDK `StreamableHTTPServerTransport` + Node 内置 http.createServer，零额外 framework 依赖）
  - `http.test.ts` — vitest 跑 ephemeral 端口，验证 `initialize → tools/list` 走 HTTP；2 cases 全过
  - `server.ts` 瘦身（用 `registerTools`）
- ✅ `packages/cli` 新增：
  - `serve <file>` — 跑 user 的 createHttpServer 文件
  - `inspect <file>` — spawn 官方 `@modelcontextprotocol/inspector` 走 stdio（pickLauncher 自动嗅探 pnpm/npx）
- ✅ `examples/04-http-server` — 最小 HTTP MCP server + curl JSON-RPC 用法 README
- ✅ VitePress: `transports.md` + `inspect.md` + sidebar "Transports & Tooling" 分组
- ✅ ADR-018 ~ ADR-020 进 `docs/decisions.md`

### 关键技术决策（详见 ADR-018 ~ ADR-020）

1. HTTP transport 用 SDK 内置 `StreamableHTTPServerTransport`，零额外 web framework
2. 默认 stateful + 127.0.0.1 + 3333 + `/mcp`（安全 by default）
3. `bridgent inspect` 是官方 MCP Inspector 的薄包装（自写 inspector 留给 v0.5+ 差异化）

### 端到端验证（全绿 ✅）

| 步 | 命令 | 结果 |
|---|---|---|
| 1 | `pnpm turbo run lint typecheck test build` | ✅ **19/19 tasks** |
| 2 | core HTTP vitest（initialize → tools/list） | ✅ 2/2 cases |
| 3 | example 04 e2e curl | ✅ initialize 拿 `mcp-session-id` |
| 4 | `tools/list` over SSE event-stream | ✅ 返回 `add` + `echo` 完整 inputSchema |
| 5 | `tools/call add {a:2,b:3}` | ✅ `{"sum":5}` |
| 6 | 404 path / SIGTERM clean shutdown | ✅ |

### 下一步

- Plan 5：跨宿主 e2e（Claude Code / Codex / Cursor / Gemini CLI）+ 30s demo GIF + WebStandard transport（Cloudflare/Deno）

---

## 2026-06-04 — Plan 3: `@bridgent/source-prisma`

**Plan**: [`plans/2026-06-04-plan-3-source-prisma.md`](./plans/2026-06-04-plan-3-source-prisma.md)

### 已完成

- ✅ 新增 `packages/source-prisma@0.0.1`：
  - `dmmf.ts` — Prisma 6.19.3 的公开稳定 API `Prisma.dmmf.datamodel.models[]`，模型/字段筛选、Bytes 排除
  - `schema.ts` — DMMF field → zod 三件套（where / select / orderBy）+ 单测 4 cases
  - `slug.ts` — `{namespace}{modelCamel}_{method}` + 64 字节截断
  - `filter.ts` — method / model / tool 三段过滤
  - `guard.ts` — `withTimeout` + `clampTake` + `sanitizeSelect` + 错误打包
  - `tools/{find-many,find-first,find-unique,count,aggregate}.ts` — 5 个只读方法
  - `from-prisma.ts` — 主入口编排
- ✅ Example `examples/03-prisma-readonly`：SQLite + User/Post/Comment 三表 + seed + setup 脚本
- ✅ VitePress: `apps/docs/guide/from-prisma.md` + sidebar Sources 增条目
- ✅ ADR-014 ~ ADR-017 进 `docs/decisions.md`
- ✅ pnpm catalog 增 `prisma + @prisma/client ^6.19.3`

### 关键技术决策（详见 ADR-014 ~ ADR-017）

1. Prisma 6.19.x 锁定（不支持 7.x，datasource 重构 breaking change）
2. v0.1 仅 5 个只读方法；groupBy / include / 写操作 → v0.2
3. 三件套护栏：LIMIT clamp + soft timeout + raw SQL 永久禁用
4. Bytes 排除 + DateTime/BigInt/Decimal 字符串透传

### 端到端验证（全绿 ✅）

| 步 | 命令 | 结果 |
|---|---|---|
| 1 | `pnpm install`（catalog 增 prisma + @prisma/client；workspace 加 onlyBuiltDependencies 让 prisma 跑 postinstall） | ✅ |
| 2 | `pnpm turbo run lint typecheck test build` | ✅ **19/19 tasks** |
| 3 | source-prisma 单测 | ✅ **26 passed**（schema 6 / slug 4 / filter 9 / find-many 7） |
| 4 | example 03 setup（generate + migrate + seed） | ✅ SQLite `prisma/dev.db` 三表已建 + 假数据 |
| 5 | MCP 联通性 e2e | ✅ 15 个工具（3 model × 5 method），写操作 100% 隐藏 |
| 6 | **真实查询**：`db_user_findMany take=3` | ✅ 返回 alice + bob |
| 7 | **LIMIT clamp**：`take=999999` | ✅ `meta.warning: "take clamped from 999999 to 10000"` |
| 8 | **where filter**：`db_post_count where: { published: { equals: true } }` | ✅ `result: 1` |

### 下一步

- Plan 4：`bridgent inspect` web UI + HTTP/SSE 双协议

---

## 2026-06-04 (later) — Plan 2: `@bridgent/source-openapi`

**Plan**: [`plans/bridgent-plan-2-source-openapi.md`](./plans/bridgent-plan-2-source-openapi.md)（待归档）

### 已完成

- ✅ 新增 `packages/source-openapi@0.0.1`：
  - `jsonschema-to-zod.ts` — ~150 行 narrow converter（覆盖 9 类 schema 形态，含 3.0/3.1 nullable、enum/const、oneOf/anyOf、allOf-merge、format）
  - `slug.ts` — operationId 优先 + `${method}_${path}` fallback + 64 字节截断 + 重名检测
  - `filter.ts` — method/pathFilter/extension/deny/allow 五段过滤管线
  - `parse-openapi.ts` — `@scalar/openapi-parser` 包装：URL/file/object/string 四种 spec 来源统一 dereference
  - `http.ts` — fetch 包装；4xx/5xx 不 throw，结构化错误喂给 LLM
  - `operation-to-tool.ts` — flatten path/query/header/body 到一个 `z.object()`
  - `from-openapi.ts` — 主入口编排
  - 单测：`jsonschema-to-zod`（12 cases）/ `slug`（6 cases）/ `filter`（7 cases）
- ✅ 两个 example：
  - `examples/02-openapi-petstore` —— 零 auth、PetStore 3.1 spec
  - `examples/02-openapi-github` —— Bearer auth + pathFilter 缩到 issues/pulls/releases
- ✅ VitePress 文档：`apps/docs/guide/from-openapi.md` + sidebar 增 "Sources" 分组
- ✅ ADR-009 ~ ADR-013 落 `docs/decisions.md`
- ✅ pnpm catalog 增 `@scalar/openapi-parser ^0.28.5`

### 关键技术决策（详见 ADR-009 ~ ADR-013）

1. Parser = `@scalar/openapi-parser` 0.28.x（ESM、3.0→3.1 自动升、内置 dereference/load）
2. JSON Schema → Zod 自写 narrow converter，不引入 codegen 包
3. 默认 read-only（仅 GET/HEAD），写需显式 `allow: { mutating: true }`
4. HTTP 走原生 fetch，4xx/5xx 结构化返回不 throw
5. Vendor extension 用 `x-bridgent-*` 命名空间（首个是 `x-bridgent-allow`）

### 端到端验证（全绿 ✅）

| 步 | 命令 | 结果 |
|---|---|---|
| 1 | `pnpm install`（catalog 增 @scalar/openapi-parser@^0.28.5） | ✅ |
| 2 | `pnpm turbo run lint typecheck test build` | ✅ 15/15 tasks（7 packages × 4 task 减去 examples 没 lint/test 的） |
| 3 | source-openapi 单测 | ✅ 29 passed（jsonschema-to-zod 13 / slug 6 / filter 10） |
| 4 | MCP 联通性 e2e（用内联 PetStore 子集 spec） | ✅ `tools/list` 返回 `getPet` + `listPets`；`createPet`（POST）**默认隐藏**，验证 read-only by default 生效 |

### 处置中的非阻塞坑

- 🟡 GitHub example 实测需要 PAT + 网络访问 `raw.githubusercontent.com`，留给用户自验
- 🟡 远程 PetStore yaml 拉取在国内 npmmirror 环境下可能慢或超时；改用本地内联 spec 验证通过；建议用户用 `npx @modelcontextprotocol/inspector` 直接挂上 example，看实际行为

### 下一步

- Plan 3：`packages/source-prisma` 只读 4 件套 + LIMIT 10000 + query timeout 护栏

---

## 2026-06-04 — Day 1-2 Monorepo 骨架

**Plan**: [`plans/2026-06-04-day-1-2-skeleton.md`](./plans/2026-06-04-day-1-2-skeleton.md)

### 已完成

- ✅ 仓库根脚手架：`package.json` / `pnpm-workspace.yaml` / `turbo.json` / `tsconfig.base.json` / `eslint.config.ts` / `.npmrc` / `.gitignore` / `LICENSE` / `README.md`
- ✅ `packages/core@0.0.1`：`defineTool` + `createStdioServer`（基于 MCP SDK 1.29 `registerTool` API）+ vitest smoke 测试
- ✅ `packages/cli@0.0.1`（npm 名 `bridgent`）：citty 入口 + `bridgent dev <file>` 子命令，TS 文件通过 Node 22.18+ 原生 `--experimental-strip-types` 运行
- ✅ `examples/01-zod-hello`：`add` + `echo` 两个工具的最小示例
- ✅ `apps/docs` (VitePress)：首页 + 2 页 guide（What is / Getting Started）
- ✅ `.github/workflows/ci.yml`：Node 22.18 / 24 矩阵跑 lint / typecheck / test / build
- ✅ AI 进度档案：本目录初始化

### 端到端验证（全绿 ✅）

| 步 | 命令 | 结果 |
|---|---|---|
| 1 | `pnpm install`（catalog + workspace link） | ✅ |
| 2 | `pnpm turbo run build` | ✅ 11/11 tasks，core/cli `dist/*.mjs + *.d.mts`，docs `.vitepress/dist` |
| 3 | `pnpm turbo run test` | ✅ core 3 tests passed |
| 4 | `pnpm turbo run typecheck` | ✅ |
| 5 | `pnpm turbo run lint` | ✅ |
| 6 | MCP stdio 联通性 | ✅ `initialize` / `tools/list` / `tools/call add(2,3)` → `{"sum":5}` |
| 7 | `bridgent --version` / `--help` | ✅ |

### 处置中的非阻塞坑

- 🟡 **rolldown 平台 binding 在弱网 install 时可能 ECONNRESET 跳过**：临时把 `@rolldown/binding-darwin-arm64` 写进 root devDeps（catalog 同步声明）当本机兜底；CI 跑 Linux/Win 时此 dep 走 optional resolution 不影响。**TODO**：等 npm 镜像稳定后改用 pnpm `supportedArchitectures` / `onlyBuiltDependencies` 替代。
- 🟡 **antfu 的 `no-top-level-await` 规则**：`examples/01-zod-hello/server.ts` 用 file-level disable 注释绕过；后续 source-* 包内不再 top-level await，这条注释自然消失。
- 🟡 **vitest 4.x 与 vitepress 1.x 的 vite peer 不兼容**：降到 `vitest@^3.2.6`（接受 vite ^5/^6/^7）。等 vitepress 2.x 稳定再升 vitest 4。

### 下一步

- 准备 Plan 2：`packages/source-openapi` + Linear OpenAPI 跑通示例 02
