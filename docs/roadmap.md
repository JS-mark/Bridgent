# Bridgent AI Roadmap

This is the current planning source for Bridgent AI. Older proposal files are historical market research and should not be treated as the active scope.

## Current Position

Bridgent AI exposes existing APIs, databases, and code as MCP servers. The alpha is intentionally runtime/API-first: users compose source adapters in a server file, then run that file through the CLI or host configuration.

The product is **not** trying to become an agent framework. It does not own prompts, memory, planning, chains, or model orchestration.

## v0.1 Alpha

v0.1 is the first public alpha and should stay narrow:

- Sources:
  - Hand-written Zod tools via `@bridgent/core`
  - OpenAPI 3.x via `@bridgent/source-openapi`
  - Prisma 6.x read-side tools via `@bridgent/source-prisma`
- Transports:
  - stdio via `createStdioServer`
  - Streamable HTTP via `createHttpServer`
  - Web Standard fetch handler via `createWebHandler`
- CLI:
  - `bridgent dev <file>`
  - `bridgent serve <file>`
  - `bridgent inspect <file>` as a thin wrapper around the official MCP Inspector
- Verification:
  - Protocol-level host harness for stdio, HTTP, and Web handler
  - Host configuration docs for Claude Code, Cursor, Codex, and Gemini CLI
- Packaging:
  - Publishable packages are `@bridgent/cli`, `@bridgent/core`, `@bridgent/source-openapi`, and `@bridgent/source-prisma`
  - The installed CLI binary remains `bridgent`

v0.1 does **not** include `bridgent init`, `bridgent expose`, a custom inspector UI, OAuth flows, Prisma writes, Drizzle, tRPC, GraphQL, a hosted control plane, or a real GUI-driven host test suite.

## v0.2.0 Completed Scope

v0.2.0 improves onboarding and closes the most visible source/auth/design gaps without changing the core runtime shape:

- `bridgent init [file] [--force]` generates an editable starter server file.
- OpenAPI API-key auth supports header, query, and cookie locations.
- `@bridgent/source-drizzle` exposes read-only `findMany` tools with row caps and no raw SQL.
- Prisma write-side design is documented in `docs/design/prisma-writes-v0.2.md`.
- Custom Inspector UI remains deferred; `bridgent inspect` continues to use the official Inspector.
- Publishable packages are now `@bridgent/cli`, `@bridgent/core`, `@bridgent/source-openapi`, `@bridgent/source-prisma`, and `@bridgent/source-drizzle`.

## v0.2.2 Increment: Prisma Writes

`@bridgent/source-prisma` now implements audited write tools as a follow-up to the v0.2 design:

- `create`, `createMany`, `update`, `updateMany`, `upsert`, `delete`, and `deleteMany` can be generated.
- Writes require `allow.mutating: true`, `writes.allowTools`, and `writes.audit.write`.
- `allow.mutating: true` without `writes` throws instead of silently exposing or dropping writes.
- Write commits require a two-step `dryRun` / `previewToken` protocol.
- Preview tokens are in-memory, one-use, time-limited, and bound to the final tool name plus write args hash.
- `updateMany` / `deleteMany` reject empty `where`; `update` / `upsert` / `delete` require unique-only `where`.
- `create` inputs account for Prisma default/generated fields; `update` inputs exclude id/unique/generated/updatedAt fields by default.
- Large-impact previews require `confirmLargeImpact: true` on commit.
- Audit is fail-closed before commit and records attempted/final commit status.
- `examples/03b-prisma-writes` demonstrates the pattern against SQLite.

## v0.2.3 Increment: Prisma Writes Hardening

`@bridgent/source-prisma@0.2.3` hardens the v0.2.2 write path:

- `createJsonlAuditSink({ path })` provides a built-in local JSONL audit sink.
- Optional `idempotencyKey` deduplicates same-process in-flight commits and caches successful commit results for host retry safety.

## v0.2.4 Increment: Prisma Relation Write Inputs

`@bridgent/source-prisma@0.2.4` closes the most immediate relation-write gap:

- `create`, `update`, and `upsert` data accept one-level relation `connect` and shallow nested `create`.
- `createMany` and `updateMany` remain scalar-only because Prisma does not support nested writes there.
- Relation reads through `include` remain deferred.

## v0.3 Planned Scope

v0.3 should continue the runtime/API-first strategy by adding one high-value source adapter and the metadata needed to make larger source surfaces understandable.

The primary v0.3 theme is **type-preserving application-code exposure**:

- Add `@bridgent/source-trpc` so teams can expose existing tRPC routers as MCP tools without rewriting procedures as hand-written Zod tools.
- Add source/tool metadata that helps hosts, docs, and a future inspector explain where tools came from, whether they are read-only or mutating, and what safety controls apply.
- Keep all changes compatible with the existing explicit server-file model. Users should still compose adapters in code.

### v0.3.0: tRPC Source Adapter MVP

`@bridgent/source-trpc` should support a narrow but useful tRPC v10/v11 router surface:

- Input:
  - `fromTrpc({ router, createContext?, toolPrefix?, procedureFilter?, allow? })`
  - Router can be imported from the user's existing app package.
  - `createContext` can be sync or async and receives a minimal invocation context.
- Procedure mapping:
  - `query` procedures become read tools.
  - `mutation` procedures are disabled by default.
  - Mutations require an explicit opt-in, ideally `allow.mutating: true` plus a procedure allowlist.
  - `subscription` procedures are not exposed in the first release because MCP tool calls are request/response.
- Tool naming:
  - Stable names derived from router path, for example `trpc_user_getById`.
  - Optional `toolPrefix` for multi-source servers.
  - Collision detection should throw during tool generation.
- Schemas:
  - Reuse tRPC procedure input parsers where possible.
  - Zod-backed inputs should preserve generated MCP input schemas.
  - Unsupported or opaque input parsers should fail clearly instead of generating permissive `any` inputs.
- Execution:
  - Calls should execute through the router caller API, not HTTP round-trips.
  - Procedure errors should map to clear MCP text results or structured errors following existing Bridgent patterns.
  - Non-string results should continue to be JSON-stringified by the shared core wrapper.
- Safety:
  - No mutation exposure by default.
  - No subscriptions in v0.3.0.
  - No implicit auth bypass. Context creation remains the host app's responsibility.
- Example:
  - Add `examples/06-trpc-router` with at least one query and one disabled-by-default mutation.
- Docs:
  - Add package README.
  - Add VitePress English and Chinese `From tRPC` pages.
  - Update source overview, changelog, roadmap, and getting-started next steps.

### v0.3.1: Source Capability Metadata

Completed after the tRPC MVP. Bridgent tools now support an optional shared metadata contract that adapters can attach without changing the `BridgentTool[]` shape:

- Source identity:
  - source kind: `zod`, `openapi`, `prisma`, `drizzle`, `trpc`
  - optional source name / namespace
  - original operation path, model name, table name, or procedure path
- Capability flags:
  - read-only vs mutating
  - requires auth/context
  - has audit
  - has preview token
  - row/output limits when applicable
- Intended consumers:
  - docs examples
  - `bridgent inspect` output hints
  - future custom inspector UI
  - future policy DSL

This is additive. Existing adapters keep returning normal `BridgentTool[]`, and transports continue registering only the MCP-facing tool description and input schema.

### v0.3.2: Inspector and CLI Hints

Completed as console hints around the official Inspector. v0.3 does not include a full custom inspector UI.

- `bridgent inspect --probe` explicitly enables a short best-effort metadata probe before opening the official MCP Inspector; the default path does not execute the server an extra time.
- When metadata is available, it prints grouped source/tool hints.
- It prints copyable host configuration snippets for stdio and default HTTP paths.
- It surfaces warnings for risky generated surfaces, such as:
  - mutating tools enabled
  - missing audit for a source that supports writes
  - very large generated tool count

### v0.3 Explicit Non-Goals

- No hosted control plane.
- No Bridgent Hub, package index, or private registry.
- No GraphQL source adapter unless a concrete integration user appears before v0.3 starts.
- No tRPC subscriptions.
- No generic policy DSL enforcement engine.
- No OAuth2 PKCE platform flow.
- No recursive Prisma relation graph writes.
- No Prisma 7 support unless Prisma 7 adoption becomes a blocker for active users.
- No change to ESM-only packaging or the explicit server-file runtime model.

### v0.3 Acceptance Criteria

v0.3 is complete when:

- `@bridgent/source-trpc` can expose a real tRPC router query as an MCP tool.
- tRPC mutations remain hidden unless explicitly allowlisted.
- Unsupported input parser shapes fail with actionable errors.
- A runnable tRPC example is covered by tests.
- Existing full gate still passes: `pnpm turbo run build test typecheck lint`.
- Public docs clearly state shipped vs roadmap sources in English and Chinese.
- Changelog entries use real package versions, not generic `0.3.x` placeholders.

## v0.4 Planned Scope: Policy Runtime MVP

v0.4 should turn v0.3's advisory source metadata into an enforceable local runtime policy layer. This keeps the next release close to Bridgent's current explicit server-file model and avoids prematurely starting a platform/control-plane track.

The primary v0.4 theme is **local policy enforcement for generated tool surfaces**:

- Add a small policy contract that can be supplied in code alongside `tools`.
- Enforce policy before calling `tool.run`, not just in CLI hints.
- Keep policy local and deterministic. No hosted config, remote registry, prompt runtime, or hidden background service.
- Use v0.3 metadata as input to policy decisions, but do not treat metadata as trusted policy by itself.

### v0.4.0: Policy Runtime MVP

Contract status: **ADR-033 accepted and implemented; shipped 2026-10-20.** ADR-033 remains the binding contract for policy behavior. In particular:

- The public API is the transport-independent `withPolicy(tools, policy)` helper; transports and source adapter return types stay unchanged.
- `maxTools` is a setup-time guard over the complete generated list. Per-tool selectors, read-only, safety, and declared-limit checks reject immediately before the original `tool.run`.
- Deny rules and safety constraints override allow rules. Policy-dependent missing, invalid, or unknown metadata fails closed; limit rules require an explicit `onMissing` choice when opting out of the default denial.
- Rejected calls use the stable `BRIDGENT_POLICY_DENIED` MCP error payload with `isError: true`; allowed calls retain the existing result stringification.
- CLI policy labels come from the internal `withPolicy` marker, not from trusting advisory source metadata.
- The runtime, focused tests (43 policy cases covering the full ADR-033 matrix), CLI policy hints, bilingual public docs, and the full repository gate (`pnpm turbo run build test typecheck lint`, 31/31 tasks) landed on 2026-10-20. Policy support is shipped as `withPolicy` in `@bridgent/core`.

`@bridgent/core` should support an additive policy wrapper for existing `BridgentTool[]`:

- API shape:
  - Use `withPolicy(tools, policy)`; do not add separate policy options to each transport.
  - Existing `defineTool` and adapter outputs remain valid without policy.
  - Policy config must be serializable enough to document and test, but it is still authored in code for v0.4.
- Enforcement:
  - allowed / denied tool names or source kinds
  - read-only mode that rejects tools with `metadata.capability === 'write'`
  - max generated tool count guard
  - max row/output hints where adapters expose limits
  - optional requirement that mutating tools declare audit / preview-token metadata
- Error behavior:
  - fail closed when a configured policy cannot be evaluated
  - return actionable MCP tool errors without crashing the server
  - preserve existing result stringification for allowed calls
- CLI/docs:
  - `bridgent inspect` should distinguish advisory warnings from enforced policy.
  - Docs should show policy examples for OpenAPI, Prisma writes, and tRPC mutation allowlists.

### v0.4 Acceptance Criteria

v0.4 is complete when:

- Policy can reject a mutating tool before its `run` function is called.
- Policy can restrict a server to an explicit allowlist of tools.
- Policy can fail closed for missing required mutating safety metadata.
- Existing source adapters do not need behavior changes to keep working without policy.
- Focused tests cover allowed calls, rejected calls, missing metadata, and unchanged no-policy behavior.
- Existing full gate still passes: `pnpm turbo run build test typecheck lint`.

## v0.5 Planned Scope: Protocol Currency (MCP 2026-07-28 Spec / SDK v2)

The MCP specification shipped a breaking revision on 2026-07-28: a stateless protocol core (initialize handshake and `Mcp-Session-Id` retired), Multi Round-Trip Requests (`input_required`) replacing held-open server-initiated requests, `Mcp-Method` / `Mcp-Name` routing headers on Streamable HTTP, and `ttlMs` / `cacheScope` caching hints on list responses. The official TypeScript SDK implements the new spec on the v2 line; v1.x is maintenance-only and covers at most the 2025-11-25 spec. Bridgent currently pins `@modelcontextprotocol/sdk@^1.29.0`, and the HTTP transport's `stateful` option is built on the retired session model.

The deprecation window for the old wire shape is roughly twelve months (into mid-2027), so v0.5 turns protocol currency into the next planned theme after v0.4. This is a runtime upgrade plus product opportunity, not a scope expansion: the stateless core simplifies Bridgent transports, MRTR matches the existing Prisma write preview flow, and cache hints serve large generated tool surfaces.

ADR-034 is the binding contract for this track. v0.4 stays unchanged per ADR-033 and is not re-scoped.

### v0.5.0: SDK v2 Stateless Core Migration

Status: **shipped 2026-10-20** — the catalog pins `@modelcontextprotocol/server@^2.3.1` + `@modelcontextprotocol/node@^2.1.1` (the v1 `@modelcontextprotocol/sdk` monolith has no v2 line; it was replaced by the split packages). `stateful` is removed, `createStdioServer` returns a `{ close() }` handle, `packages/host-test` asserts both protocol eras end to end (2025 handshake + 2026-07-28 per-request), and the full gate passes 31/31.

- Bump catalog `@modelcontextprotocol/sdk` to the v2 line.
- HTTP transport drops initialize-handshake and `Mcp-Session-Id` coupling; Streamable HTTP relies on the SDK v2 stateless core with `Mcp-Method` / `Mcp-Name` routing headers.
- The `stateful` option is removed or redefined; cross-call state must be expressed as explicit tool-argument handles, not transport sessions.
- stdio and Web handler paths are adapted to the same SDK v2 registration shape.
- `packages/host-test` protocol harness assertions are updated to the 2026-07-28 wire shape.

### v0.5.1: MRTR Confirmation Flow for Writes (Evaluation)

Status: **evaluated 2026-10-20 — implementation deferred by ADR-036.** The SDK surface was verified against v2.3.1 (`ToolCallback` may return `InputRequiredResult`; `inputRequired.elicit` + `acceptedContent(ctx.mcpReq.inputResponses, …)`; `requestState` requires HMAC via `createRequestStateCodec` for cross-instance safety). Deferred because it first needs a core `run`-contract extension (ctx + protocol passthrough), a second confirmation mode across all seven Prisma write tools, and real host-integration data on the trust-model shift. Triggers are recorded in the ADR.

- Evaluate carrying the Prisma write `dryRun` / `previewToken` confirmation through MRTR `resultType: 'input_required'`.
- The existing two-step token protocol stays compatible; MRTR is an additive enhancement, not a breaking replacement.
- If the evaluation defers MRTR, record the decision in an ADR instead of shipping it half-way.

### v0.5.2: Tool Catalog Cache Hints

Status: **shipped 2026-10-20** — all three transports accept an optional `cacheHints` option (validated at setup). The SDK emits the spec's conservative defaults (`ttlMs: 0`, `cacheScope: 'private'`) on every cacheable 2026-07-28 result by default, so compliance is automatic; `cacheHints` is the opt-in for stable read-only surfaces.

- tools/list responses carry `ttlMs` / `cacheScope` hints and deterministic ordering, matching the spec, so hosts can cache large generated tool surfaces.

### v0.5 Parallel Investigation: Prisma 7 Upgrade Path

Status: **concluded 2026-10-20 by ADR-037** — stay on 6.19.x. `Prisma.dmmf` is removed from the v7 runtime and the v7 generator's required `output` breaks the `@prisma/client` import seam; Prisma 7 support will be a new explicit-metadata integration mode (`fromPrisma({ client, models })` with build-time DMMF via `@prisma/get-dmmf`) when a real user appears.

- Promote Prisma 7 from a conditional non-goal to a scheduled investigation (ADR-035): verify schema introspection / DMMF availability under the Prisma 7 Rust-free client and the write-path compatibility story.
- The output is a follow-up ADR deciding the upgrade path or an explicit stay-on-6.x rationale.
- This investigation does not gate the protocol migration.

### v0.5 Explicit Non-Goals

- No new dependency on Roots, Sampling, or Logging (deprecated by the 2026-07-28 spec).
- No `io.modelcontextprotocol/tasks` extension work without a concrete integration user.
- No OAuth2 authorization hardening (RFC 9207 issuer validation, CIMD); revisit when a hosted / remote deployment track becomes active.
- No change to ESM-only packaging or the explicit server-file runtime model.

### v0.5 Acceptance Criteria

v0.5 is complete when:

- All transports run on the SDK v2 line and pass the protocol-level host harness.
- `stateful` is removed or redefined with a documented migration note.
- MRTR evaluation is either shipped with a runnable example or explicitly deferred by an ADR.
- The Prisma 7 investigation concludes in a follow-up ADR.
- The full gate still passes: `pnpm turbo run build test typecheck lint`.

### Deferred v0.6+ Ecosystem Directions

These remain real product directions, but they should not block v0.4 or v0.5:

- GraphQL source adapter, after a concrete integration target is chosen
- Bridgent Hub or package index — aligned with the official MCP registry metadata format rather than a proprietary hub format
- Private registry or team catalog
- Hosted control plane
- OTel/Langfuse/Grafana trace export
- Python SDK or bridge

## Explicit Non-Goals

- No prompt/chain/memory/agent runtime.
- No raw SQL exposure by default.
- No GUI automation as the main compatibility claim; protocol-level harness remains the CI contract.
- No custom web framework dependency in core HTTP transport.
- No CJS output unless there is strong user demand for a separate compatibility package.

## Planning Rules

- ADRs in `docs/decisions.md` are binding until superseded by a newer ADR.
- `docs/progress.md` records what happened; it is not the active plan.
- `docs/plans/` files are historical execution plans.
- Public docs must not claim roadmap sources are shipped.
- Release and install docs must refer to `@bridgent/cli` as the npm package and `bridgent` as the binary.
