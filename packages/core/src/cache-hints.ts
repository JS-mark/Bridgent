/**
 * Optional per-operation cache hints for 2026-07-28 clients (SEP-2549).
 *
 * The SDK already emits the conservative defaults (`ttlMs: 0`,
 * `cacheScope: 'private'`) on cacheable results, so this is purely an opt-in
 * for stable read-only surfaces. Responses to 2025-era requests are never
 * affected.
 */
export interface BridgentCacheHints {
  'tools/list'?: BridgentCacheHint
  'prompts/list'?: BridgentCacheHint
  'resources/list'?: BridgentCacheHint
  'resources/templates/list'?: BridgentCacheHint
  'resources/read'?: BridgentCacheHint
  'server/discover'?: BridgentCacheHint
}

export interface BridgentCacheHint {
  /** Cache lifetime in milliseconds. Non-negative safe integer. */
  ttlMs?: number
  /** `public` allows shared caches; `private` restricts to the requesting client. */
  cacheScope?: 'public' | 'private'
}

const CACHEABLE_METHODS = [
  'tools/list',
  'prompts/list',
  'resources/list',
  'resources/templates/list',
  'resources/read',
  'server/discover',
] as const

/**
 * Validate cache hints at transport setup so invalid values fail at startup
 * instead of on the first request (the stateless core constructs the MCP
 * server per request, which would otherwise defer the SDK's RangeError).
 */
export function validateCacheHints(cacheHints: BridgentCacheHints | undefined, path: string): void {
  if (cacheHints === undefined)
    return
  if (typeof cacheHints !== 'object' || cacheHints === null || Array.isArray(cacheHints))
    throw new RangeError(`${path} must be an object keyed by cacheable method.`)
  for (const method of Object.keys(cacheHints)) {
    if (!(CACHEABLE_METHODS as readonly string[]).includes(method))
      throw new RangeError(`${path}["${method}"] is not a cacheable method (${CACHEABLE_METHODS.join(' | ')}).`)
    const hint: unknown = (cacheHints as Record<string, unknown>)[method]
    if (typeof hint !== 'object' || hint === null || Array.isArray(hint))
      throw new RangeError(`${path}["${method}"] must be a cache hint object.`)
    for (const key of Object.keys(hint)) {
      if (key !== 'ttlMs' && key !== 'cacheScope')
        throw new RangeError(`${path}["${method}"].${key} is not a cache hint field (ttlMs | cacheScope).`)
    }
    const { ttlMs, cacheScope } = hint as { ttlMs?: unknown, cacheScope?: unknown }
    if (ttlMs !== undefined && (typeof ttlMs !== 'number' || !Number.isSafeInteger(ttlMs) || ttlMs < 0))
      throw new RangeError(`${path}["${method}"].ttlMs must be a non-negative safe integer.`)
    if (cacheScope !== undefined && cacheScope !== 'public' && cacheScope !== 'private')
      throw new RangeError(`${path}["${method}"].cacheScope must be "public" or "private".`)
  }
}
