---
'@bridgent/core': patch
---

#### Cache hints (SEP-2549)

- All three transports accept an optional `cacheHints` option for 2026-07-28 clients. The SDK emits the conservative defaults (`ttlMs: 0`, `cacheScope: 'private'`) automatically; `cacheHints` is the opt-in for stable read-only surfaces. Invalid hints fail at transport setup.
