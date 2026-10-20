# Changelog

This page summarizes the user-visible product changes by alpha line. For engineering notes and daily implementation logs, see [`docs/progress.md`](https://github.com/js-mark/bridgent/blob/main/docs/progress.md) in the repository.

## v0.5.0 — Protocol Currency: MCP 2026-07-28 / SDK v2 Stateless Core

`@bridgent/core@0.5.0` migrates every transport onto the MCP SDK v2 stateless core implementing the 2026-07-28 spec revision. ADR-034 is the binding contract.

### Changed

- HTTP and Web transports have no session state: no initialize requirement, no `Mcp-Session-Id`. Every request is self-describing and answered by a fresh server instance — horizontal scaling without sticky sessions, serverless out of the box. Modern traffic carries `Mcp-Method` / `Mcp-Name` routing headers per the new spec.
- 2025-era hosts keep working unchanged through the SDK's stateless legacy serving; the same server file serves both protocol eras.
- `registerTool` now passes the Zod object to the SDK directly (Standard Schema); the SDK validates tool inputs before the handler runs.
- Under the hood the dependency moved from `@modelcontextprotocol/sdk` (v1 maintenance line) to the v2 split packages `@modelcontextprotocol/server` + `@modelcontextprotocol/node`.

### Added

- Optional `cacheHints` on all three transports (`createStdioServer` / `createHttpServer` / `createWebHandler`) for 2026-07-28 clients (SEP-2549). The conservative defaults (`ttlMs: 0`, `cacheScope: 'private'`) are emitted automatically; stable read-only surfaces can opt into longer TTLs. Invalid hints fail at startup.

### Evaluated, deferred

- MRTR (`input_required`) write confirmation: the design was verified against the SDK and deferred with triggers recorded in ADR-036.
- Prisma 7 upgrade path: the investigation concluded in ADR-037 — stay on 6.19.x; Prisma 7 support will be a new explicit-metadata integration mode when a real user appears.

### Breaking (0.x minor, per ADR-034)

- The `stateful` option is removed from `createHttpServer` and `createWebHandler`.
- `createStdioServer` returns a `{ close() }` handle instead of the SDK `McpServer` instance.

Migration notes are in the [Transports guide](./guide/transports).

## v0.4.0 — Local Policy Runtime

`@bridgent/core@0.4.0` adds `withPolicy(tools, policy)`: a local, declarative policy layer enforced at runtime before a tool's `run` executes. ADR-033 is the binding contract.

### Added

- `withPolicy(tools, policy)` wraps any `BridgentTool[]` and returns a transport-agnostic list; existing adapters and transports are unchanged, and policy is strictly opt-in.
- Tool / source-kind selectors with deny-overrides-allow semantics, exact case-sensitive matching, and AND-ed allowlists. An empty `allow: []` denies everything.
- `readOnly` mode, a `maxTools` setup guard, `limits.rows` / `limits.outputBytes` ceilings over adapter-enforced hints, and `require.auditForWrites` / `require.previewTokenForWrites` for mutating surfaces.
- Rejected calls fail closed before the original callback runs and return the stable `BRIDGENT_POLICY_DENIED` single-line JSON payload with `isError: true`. Denied tools stay registered so hosts get the policy error, not unknown-tool.
- Policy-dependent missing or unknown metadata fails closed (`METADATA_MISSING` / `METADATA_INVALID`); limit rules support an explicit `onMissing: 'deny' | 'ignore'` choice.
- `bridgent inspect --probe` prints enforced policy rules as a separate block, clearly distinct from advisory metadata warnings.
- New [Policy guide](./guide/policy) in English and Chinese.

## v0.3.0 — tRPC Source Adapter

`@bridgent/source-trpc@0.3.0` exposes tRPC v10/v11 routers as MCP tools through the existing explicit server-file model.

### v0.3.x follow-up

- `@bridgent/core` tools can now carry optional Bridgent metadata describing source identity, read/write capability, safety controls, and row/output limits.
- Generated OpenAPI, Prisma, Drizzle, and tRPC tools attach low-risk metadata for CLI/docs/Inspector consumers.
- `bridgent inspect` prints best-effort source/tool hints, host configuration snippets, and risk warnings before opening the official MCP Inspector when metadata is available.

### Added

- `fromTrpc({ router, createContext?, toolPrefix?, procedureFilter?, allow? })`.
- Query procedures become read tools by default.
- Procedure path `user.getById` becomes tool name `trpc_user_getById`.
- `toolPrefix` replaces the default `trpc` prefix.
- Zod object inputs are reused as MCP input schemas.
- Procedures without input get an empty strict object schema.
- `examples/06-trpc-router` demonstrates default query exposure and an explicit mutating variant.

### Guardrails

- Mutations remain hidden unless `allow.mutating: true` and `allow.tools` list final generated mutation tool names.
- Subscriptions are not exposed because MCP tool calls are request/response.
- Unsupported or opaque input parser shapes fail during tool generation instead of falling back to permissive `any`.

## v0.2.4 — Prisma Relation Write Inputs

`@bridgent/source-prisma@0.2.4` expands audited Prisma write schemas with narrow relation input support.

### Added

- One-level relation `connect` / nested `create` inputs for:
  - `create.data`
  - `update.data`
  - `upsert.create`
  - `upsert.update`
- List relation fields accept a single value or an array for `connect` and `create`.
- Nested create uses a shallow scalar-only schema for the related model and omits backlink foreign-key scalar fields that Prisma fills from the parent relation.

### Guardrails

- `createMany` and `updateMany` remain scalar-only because Prisma does not support nested relation writes there.
- Nested relation writes still require the existing write controls: explicit tool allowlist, audit sink, dry-run preview token, and commit guardrails.
- Relation reads through `include` remain out of scope.

## v0.2.3 — Prisma Writes Hardening

`@bridgent/source-prisma@0.2.3` hardens the audited write path added in `0.2.2`.

### Added

- Built-in `createJsonlAuditSink({ path })` helper for local JSONL audit files.
  - Creates parent directories automatically.
  - Appends one `PrismaAuditEvent` per line.
- Optional `idempotencyKey` write control for host retry safety.
  - Same-process in-flight commits are deduplicated by `(toolName, idempotencyKey, argsHash)`.
  - Successful commit results are cached for short-lived replay.
  - The replay cache is in-memory; it is not a cross-process or persistent idempotency store.

## v0.2.2 — Prisma Writes Increment

`@bridgent/source-prisma@0.2.2` supports audited write tools as an explicit opt-in. This release does not add a fourth source path; Drizzle shipped earlier in `@bridgent/source-drizzle@0.2.0`.

### Added

- Prisma write methods:
  - `create`
  - `createMany`
  - `update`
  - `updateMany`
  - `upsert`
  - `delete`
  - `deleteMany`
- Required write controls:
  - `allow: { mutating: true }`
  - non-empty `writes.allowTools`
  - `writes.audit.write`
- Two-step write protocol:
  - call with `dryRun: true`
  - receive `preview` and `previewToken`
  - commit with the same write args plus `previewToken`
- One-use in-memory preview tokens with TTL and argument hash binding.
- Large-impact write confirmation through `confirmLargeImpact: true`.
- Fail-closed commit audit: if the commit-attempt audit event fails, the database write does not run.
- `examples/03b-prisma-writes` demonstrating SQLite + Prisma writes.

### Guardrails

- `updateMany` and `deleteMany` reject empty `where`.
- `update`, `upsert`, and `delete` require unique-only `where`.
- `create` inputs account for Prisma default/generated fields.
- `update` inputs exclude id, unique, generated, and `@updatedAt` fields by default.
- Raw SQL remains permanently unavailable.

## v0.2.1 — Version-Line Sync

v0.2.1 is a no-behavior-change patch release used to catch all publishable packages up to the same alpha version line at that time.

### Changed

- `@bridgent/core` and `@bridgent/source-prisma` were bumped to `0.2.1`.
- `@bridgent/cli`, `@bridgent/source-openapi`, and `@bridgent/source-drizzle` also received no-op patch releases.
- No runtime behavior, API surface, source adapter behavior, or documentation-site routing changed in this release.

## v0.2.0 — Onboarding, Auth, and Drizzle

v0.2.0 improves first-run onboarding and expands shipped source adapters without changing the core runtime model.

### Added

- `bridgent init [file] [--force]`
  - generates an editable starter server file
  - protects existing files by default
  - supports custom output paths
- OpenAPI API-key auth support:
  - header
  - query parameter
  - cookie
- `@bridgent/source-drizzle@0.2.0`
  - read-only `findMany` tools
  - limit/defaultLimit guardrails
  - table filtering
  - no raw SQL and no write tools
- Prisma write-side design, later implemented in `@bridgent/source-prisma@0.2.2`.

### Kept Deferred

- `bridgent expose`
- tRPC source adapter
- GraphQL source adapter
- Custom Bridgent Inspector UI
- Hosted control plane

## v0.1 — First Public Alpha

v0.1 established the runtime and package foundation.

### Sources

- Hand-written Zod tools through `@bridgent/core`.
- OpenAPI 3.x tools through `@bridgent/source-openapi`.
- Prisma 6.x read tools through `@bridgent/source-prisma`.

### Transports

- stdio through `createStdioServer`.
- Streamable HTTP through `createHttpServer`.
- Web Standard fetch handler through `createWebHandler`.

### CLI

- `bridgent dev <file>`
- `bridgent serve <file>`
- `bridgent inspect <file>`

### Compatibility and Safety

- Node `>= 22.18`.
- ESM-only packages.
- Protocol-level host harness for MCP 1.x clients.
- Prisma read guardrails:
  - row caps
  - soft query timeout
  - `Bytes` field stripping
  - raw SQL disabled
- OpenAPI read-only by default with Bearer auth baseline.

## Current Roadmap

Next likely areas:

- v0.4 local policy enforcement for generated tool surfaces.
- v0.5 protocol currency: MCP 2026-07-28 spec / SDK v2 stateless-core migration, MRTR write-confirmation evaluation, tool catalog cache hints, and a parallel Prisma 7 upgrade investigation.
- GraphQL source adapter once a concrete integration target appears.
- Improved Inspector UX and a hosted control plane remain deferred.
