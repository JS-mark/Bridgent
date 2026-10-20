import type { BridgentSourceKind, BridgentTool } from './define-tool'

/**
 * Local, declarative policy for generated tool surfaces (ADR-033).
 *
 * `withPolicy(tools, policy)` validates the config at setup time, compiles an
 * immutable allow/deny decision per tool, and returns a copy of the tools whose
 * `run` enforces that decision before the original callback executes. Rejected
 * calls throw `BridgentPolicyError`, which `registerTools` maps to a stable
 * `BRIDGENT_POLICY_DENIED` MCP result with `isError: true`.
 */

export interface BridgentPolicySelector<T extends string> {
  allow?: readonly T[]
  deny?: readonly T[]
}

export interface BridgentPolicyLimitRule {
  max: number
  onMissing?: 'deny' | 'ignore'
}

export interface BridgentPolicy {
  tools?: BridgentPolicySelector<string>
  sourceKinds?: BridgentPolicySelector<BridgentSourceKind>
  readOnly?: boolean
  maxTools?: number
  limits?: {
    rows?: BridgentPolicyLimitRule
    outputBytes?: BridgentPolicyLimitRule
  }
  require?: {
    auditForWrites?: boolean
    previewTokenForWrites?: boolean
  }
}

export type BridgentPolicyViolationCode
  = | 'METADATA_MISSING'
    | 'METADATA_INVALID'
    | 'TOOL_DENIED'
    | 'TOOL_NOT_ALLOWED'
    | 'SOURCE_KIND_DENIED'
    | 'SOURCE_KIND_NOT_ALLOWED'
    | 'READ_ONLY'
    | 'AUDIT_REQUIRED'
    | 'PREVIEW_TOKEN_REQUIRED'
    | 'ROW_LIMIT_EXCEEDED'
    | 'OUTPUT_LIMIT_EXCEEDED'

export interface BridgentPolicyViolation {
  code: BridgentPolicyViolationCode
  tool: string
  message: string
}

export class BridgentPolicyError extends Error {
  override readonly name = 'BridgentPolicyError'
  readonly code = 'BRIDGENT_POLICY_DENIED'
  readonly violation: BridgentPolicyViolation

  constructor(violation: BridgentPolicyViolation) {
    super(`Policy denied tool "${violation.tool}": ${violation.message}`)
    this.violation = violation
  }
}

export type BridgentPolicySetupErrorCode
  = | 'BRIDGENT_POLICY_INVALID'
    | 'BRIDGENT_POLICY_MAX_TOOLS'

export class BridgentPolicySetupError extends Error {
  override readonly name = 'BridgentPolicySetupError'
  readonly code: BridgentPolicySetupErrorCode
  readonly path?: string

  constructor(code: BridgentPolicySetupErrorCode, message: string, path?: string) {
    super(message)
    this.code = code
    this.path = path
  }
}

export interface BridgentPolicyRejectionPayload {
  ok: false
  error: {
    kind: 'policy'
    code: 'BRIDGENT_POLICY_DENIED'
    violation: BridgentPolicyViolationCode
    tool: string
    message: string
  }
}

export function toPolicyRejectionPayload(error: BridgentPolicyError): BridgentPolicyRejectionPayload {
  return {
    ok: false,
    error: {
      kind: 'policy',
      code: 'BRIDGENT_POLICY_DENIED',
      violation: error.violation.code,
      tool: error.violation.tool,
      message: error.message,
    },
  }
}

const SOURCE_KINDS: readonly BridgentSourceKind[] = ['zod', 'openapi', 'prisma', 'drizzle', 'trpc']

interface NormalizedSelector<T extends string> {
  allow?: ReadonlySet<T>
  deny?: ReadonlySet<T>
}

interface NormalizedLimitRule {
  max: number
  onMissing: 'deny' | 'ignore'
}

interface NormalizedPolicy {
  tools?: NormalizedSelector<string>
  sourceKinds?: NormalizedSelector<BridgentSourceKind>
  readOnly: boolean
  maxTools?: number
  rows?: NormalizedLimitRule
  outputBytes?: NormalizedLimitRule
  auditForWrites: boolean
  previewTokenForWrites: boolean
}

/** Serializable normalized rules; the shape `createInspectSummary` reports. */
export interface BridgentPolicyRules {
  tools?: { allow?: string[], deny?: string[] }
  sourceKinds?: { allow?: string[], deny?: string[] }
  readOnly?: boolean
  maxTools?: number
  limits?: {
    rows?: { max: number, onMissing: 'deny' | 'ignore' }
    outputBytes?: { max: number, onMissing: 'deny' | 'ignore' }
  }
  require?: { auditForWrites?: boolean, previewTokenForWrites?: boolean }
}

const policyMarker: unique symbol = Symbol('bridgent.policy')

export function readPolicyRules(tools: readonly unknown[]): BridgentPolicyRules | undefined {
  return (tools as { [policyMarker]?: BridgentPolicyRules })[policyMarker]
}

type Decision = { allowed: true } | { allowed: false, violation: BridgentPolicyViolation }

export function withPolicy<TTool extends BridgentTool<any, any>>(
  tools: readonly TTool[],
  policy: BridgentPolicy,
): TTool[] {
  const normalized = normalizePolicy(policy)
  assertUniqueToolNames(tools)
  assertMaxTools(tools, normalized)

  const decisions = new Map<string, Decision>()
  for (const tool of tools) {
    decisions.set(tool.name, compileDecision(tool, normalized))
  }

  const wrapped = tools.map((tool) => {
    const decision = decisions.get(tool.name)
    if (!decision)
      throw new BridgentPolicySetupError('BRIDGENT_POLICY_INVALID', `Invalid tools input at "tools": tool "${tool.name}" has no compiled decision.`)
    return {
      ...tool,
      run: async (input: any) => {
        if (!decision.allowed)
          throw new BridgentPolicyError(decision.violation)
        return await tool.run(input)
      },
    } as TTool
  })

  Object.defineProperty(wrapped, policyMarker, {
    value: toRulesSummary(normalized),
    enumerable: false,
    writable: false,
    configurable: false,
  })

  return wrapped
}

// --- config validation ---

function normalizePolicy(policyInput: BridgentPolicy): NormalizedPolicy {
  if (!isRecord(policyInput) || Array.isArray(policyInput))
    throw invalid('policy', 'a policy object', policyInput)
  // Re-alias so property access keeps the declared BridgentPolicy field types
  // instead of the Record<string, unknown> index signature from the guard.
  const policy = policyInput as BridgentPolicy

  for (const key of Object.keys(policy)) {
    if (!['tools', 'sourceKinds', 'readOnly', 'maxTools', 'limits', 'require'].includes(key))
      throw invalid(`policy.${key}`, 'one of tools | sourceKinds | readOnly | maxTools | limits | require', key)
  }

  const normalized: NormalizedPolicy = {
    readOnly: policy.readOnly === true,
    auditForWrites: policy.require?.auditForWrites === true,
    previewTokenForWrites: policy.require?.previewTokenForWrites === true,
  }

  if (policy.tools !== undefined)
    normalized.tools = normalizeSelector(policy.tools, 'tools')
  if (policy.readOnly !== undefined && typeof policy.readOnly !== 'boolean')
    throw invalid('readOnly', 'a boolean', policy.readOnly)
  if (policy.sourceKinds !== undefined) {
    normalized.sourceKinds = normalizeSelector(policy.sourceKinds, 'sourceKinds', (item) => {
      if (!(SOURCE_KINDS as readonly string[]).includes(item))
        throw invalid('sourceKinds', `a selector over ${SOURCE_KINDS.join(' | ')}`, item)
      return true
    })
  }
  if (policy.maxTools !== undefined) {
    assertNonNegativeSafeInteger(policy.maxTools, 'maxTools')
    normalized.maxTools = policy.maxTools
  }
  if (policy.limits !== undefined) {
    if (!isRecord(policy.limits) || Array.isArray(policy.limits))
      throw invalid('limits', 'an object', policy.limits)
    const limits = policy.limits as { rows?: BridgentPolicyLimitRule, outputBytes?: BridgentPolicyLimitRule }
    for (const key of Object.keys(limits)) {
      if (key !== 'rows' && key !== 'outputBytes')
        throw invalid(`limits.${key}`, 'one of rows | outputBytes', key)
    }
    if (limits.rows !== undefined)
      normalized.rows = normalizeLimitRule(limits.rows, 'limits.rows')
    if (limits.outputBytes !== undefined)
      normalized.outputBytes = normalizeLimitRule(limits.outputBytes, 'limits.outputBytes')
  }
  if (policy.require !== undefined) {
    if (!isRecord(policy.require) || Array.isArray(policy.require))
      throw invalid('require', 'an object', policy.require)
    for (const key of Object.keys(policy.require)) {
      if (key !== 'auditForWrites' && key !== 'previewTokenForWrites')
        throw invalid(`require.${key}`, 'one of auditForWrites | previewTokenForWrites', key)
      if (typeof (policy.require as Record<string, unknown>)[key] !== 'boolean')
        throw invalid(`require.${key}`, 'a boolean', (policy.require as Record<string, unknown>)[key])
    }
  }

  return normalized
}

function normalizeSelector<T extends string>(
  value: BridgentPolicySelector<string>,
  path: string,
  validateItem?: (item: string) => boolean,
): NormalizedSelector<T> {
  if (!isRecord(value) || Array.isArray(value))
    throw invalid(path, 'an object with optional allow / deny arrays', value)

  for (const key of Object.keys(value)) {
    if (key !== 'allow' && key !== 'deny')
      throw invalid(`${path}.${key}`, 'one of allow | deny', key)
  }

  const selector: NormalizedSelector<T> = {}
  if (value.allow !== undefined)
    selector.allow = normalizeStringSet(value.allow, `${path}.allow`, validateItem) as ReadonlySet<T>
  if (value.deny !== undefined) {
    // An empty deny list has no effect; treat it as unconfigured.
    const deny = normalizeStringSet(value.deny, `${path}.deny`, validateItem) as ReadonlySet<T>
    if (deny.size > 0)
      selector.deny = deny
  }
  return selector
}

function normalizeStringSet(value: unknown, path: string, validateItem?: (item: string) => boolean): ReadonlySet<string> {
  if (!Array.isArray(value))
    throw invalid(path, 'an array of strings', value)
  const set = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string')
      throw invalid(path, 'an array of strings', item)
    if (validateItem && !validateItem(item))
      throw invalid(path, 'a valid selector entry', item)
    set.add(item)
  }
  return set
}

function normalizeLimitRule(value: BridgentPolicyLimitRule, path: string): NormalizedLimitRule {
  if (!isRecord(value) || Array.isArray(value))
    throw invalid(path, 'a limit rule object', value)
  for (const key of Object.keys(value)) {
    if (key !== 'max' && key !== 'onMissing')
      throw invalid(`${path}.${key}`, 'one of max | onMissing', key)
  }
  assertNonNegativeSafeInteger(value.max, `${path}.max`)
  if (value.onMissing !== undefined && value.onMissing !== 'deny' && value.onMissing !== 'ignore')
    throw invalid(`${path}.onMissing`, '"deny" or "ignore"', value.onMissing)
  return { max: value.max, onMissing: value.onMissing ?? 'deny' }
}

function assertNonNegativeSafeInteger(value: unknown, path: string): void {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw invalid(path, 'a non-negative safe integer', value)
}

function assertUniqueToolNames(tools: readonly BridgentTool<any, any>[]): void {
  const seen = new Set<string>()
  for (const tool of tools) {
    if (typeof tool?.name !== 'string')
      throw invalid('tools', 'BridgentTool objects with string names', tool)
    if (seen.has(tool.name)) {
      throw new BridgentPolicySetupError(
        'BRIDGENT_POLICY_INVALID',
        `Invalid tools input at "tools": duplicate tool name "${tool.name}"; MCP registration cannot distinguish same-named tools and policy cannot pick which metadata to use.`,
        'tools',
      )
    }
    seen.add(tool.name)
  }
}

function assertMaxTools(tools: readonly BridgentTool<any, any>[], policy: NormalizedPolicy): void {
  if (policy.maxTools === undefined || tools.length <= policy.maxTools)
    return
  throw new BridgentPolicySetupError(
    'BRIDGENT_POLICY_MAX_TOOLS',
    `Policy maxTools exceeded: received ${tools.length} tools, maximum ${policy.maxTools}.`,
    'maxTools',
  )
}

function invalid(path: string, expected: string, observed: unknown): BridgentPolicySetupError {
  return new BridgentPolicySetupError(
    'BRIDGENT_POLICY_INVALID',
    `Invalid policy config at "${path}": expected ${expected}, observed ${describeObserved(observed)}.`,
    path,
  )
}

function describeObserved(observed: unknown): string {
  if (observed === undefined)
    return 'none'
  if (typeof observed === 'string')
    return JSON.stringify(observed)
  if (typeof observed === 'object' && observed !== null)
    return Array.isArray(observed) ? 'an array' : 'an object'
  return String(observed)
}

// --- decision compilation ---

function compileDecision(tool: BridgentTool<any, any>, policy: NormalizedPolicy): Decision {
  const metadata = tool.metadata
  const deny = (code: BridgentPolicyViolationCode, message: string): Decision =>
    ({ allowed: false, violation: { code, tool: tool.name, message } })

  // 1. metadata completeness and value domain required by the configured rules
  const sourceSelectorActive = policy.sourceKinds !== undefined
    && (policy.sourceKinds.allow !== undefined || policy.sourceKinds.deny !== undefined)
  let kind: BridgentSourceKind | undefined
  if (sourceSelectorActive) {
    const observedKind = metadata?.source?.kind
    if (observedKind === undefined)
      return deny('METADATA_MISSING', `sourceKinds selector requires metadata.source.kind; observed none.`)
    if (typeof observedKind !== 'string' || !(SOURCE_KINDS as readonly string[]).includes(observedKind))
      return deny('METADATA_INVALID', `sourceKinds selector requires metadata.source.kind to be one of ${SOURCE_KINDS.join(' | ')}; observed ${JSON.stringify(observedKind)}.`)
    kind = observedKind
  }

  const capabilityRulesActive = policy.readOnly || policy.auditForWrites || policy.previewTokenForWrites
  let capability: 'read' | 'write' | undefined
  if (capabilityRulesActive) {
    const observedCapability = metadata?.capability
    if (observedCapability === undefined)
      return deny('METADATA_MISSING', `readOnly / write-safety rules require metadata.capability; observed none.`)
    if (observedCapability !== 'read' && observedCapability !== 'write')
      return deny('METADATA_INVALID', `readOnly / write-safety rules require metadata.capability "read" or "write"; observed ${JSON.stringify(observedCapability)}.`)
    capability = observedCapability
  }

  const rowHint = evaluateLimitHint(policy.rows, metadata?.limits?.rowLimit)
  if (rowHint.kind === 'missing')
    return deny('METADATA_MISSING', `limits.rows requires metadata.limits.rowLimit; observed none. Set onMissing: "ignore" if tools without this limit semantics are allowed.`)
  if (rowHint.kind === 'invalid')
    return deny('METADATA_INVALID', `limits.rows requires metadata.limits.rowLimit to be a non-negative safe integer; observed ${describeObserved(rowHint.observed)}.`)
  const outputHint = evaluateLimitHint(policy.outputBytes, metadata?.limits?.outputLimit)
  if (outputHint.kind === 'missing')
    return deny('METADATA_MISSING', `limits.outputBytes requires metadata.limits.outputLimit; observed none. Set onMissing: "ignore" if tools without this limit semantics are allowed.`)
  if (outputHint.kind === 'invalid')
    return deny('METADATA_INVALID', `limits.outputBytes requires metadata.limits.outputLimit to be a non-negative safe integer; observed ${describeObserved(outputHint.observed)}.`)

  // 2. tool deny
  if (policy.tools?.deny?.has(tool.name))
    return deny('TOOL_DENIED', `tool name is listed in tools.deny.`)

  // 3. source kind deny
  if (kind !== undefined && policy.sourceKinds?.deny?.has(kind))
    return deny('SOURCE_KIND_DENIED', `source kind "${kind}" is listed in sourceKinds.deny.`)

  // 4. tool allow
  if (policy.tools?.allow !== undefined && !policy.tools.allow.has(tool.name))
    return deny('TOOL_NOT_ALLOWED', `tool name is not in tools.allow.`)

  // 5. source kind allow
  const sourceAllow = policy.sourceKinds?.allow
  if (sourceAllow !== undefined && kind !== undefined && !sourceAllow.has(kind))
    return deny('SOURCE_KIND_NOT_ALLOWED', `source kind "${kind}" is not in sourceKinds.allow.`)

  // 6. readOnly
  if (policy.readOnly && capability === 'write')
    return deny('READ_ONLY', `readOnly policy requires metadata.capability "read"; observed "write".`)

  // 7. audit for writes
  if (policy.auditForWrites && capability === 'write' && metadata?.safety?.hasAudit !== true)
    return deny('AUDIT_REQUIRED', `require.auditForWrites applies to write tools; metadata.safety.hasAudit must be true; observed ${describeObserved(metadata?.safety?.hasAudit)}.`)

  // 8. preview token for writes
  if (policy.previewTokenForWrites && capability === 'write' && metadata?.safety?.hasPreviewToken !== true)
    return deny('PREVIEW_TOKEN_REQUIRED', `require.previewTokenForWrites applies to write tools; metadata.safety.hasPreviewToken must be true; observed ${describeObserved(metadata?.safety?.hasPreviewToken)}.`)

  // 9. rows limit
  if (rowHint.kind === 'hint' && rowHint.value > policy.rows!.max)
    return deny('ROW_LIMIT_EXCEEDED', `metadata.limits.rowLimit ${rowHint.value} exceeds limits.rows.max ${policy.rows!.max}.`)

  // 10. output bytes limit
  if (outputHint.kind === 'hint' && outputHint.value > policy.outputBytes!.max)
    return deny('OUTPUT_LIMIT_EXCEEDED', `metadata.limits.outputLimit ${outputHint.value} exceeds limits.outputBytes.max ${policy.outputBytes!.max}.`)

  return { allowed: true }
}

type LimitHint
  = | { kind: 'none' }
    | { kind: 'skip' }
    | { kind: 'missing' }
    | { kind: 'invalid', observed: unknown }
    | { kind: 'hint', value: number }

function evaluateLimitHint(rule: NormalizedLimitRule | undefined, hint: unknown): LimitHint {
  if (rule === undefined)
    return { kind: 'none' }
  if (hint === undefined)
    return rule.onMissing === 'ignore' ? { kind: 'skip' } : { kind: 'missing' }
  if (typeof hint !== 'number' || !Number.isSafeInteger(hint) || hint < 0)
    return { kind: 'invalid', observed: hint }
  return { kind: 'hint', value: hint }
}

function toRulesSummary(policy: NormalizedPolicy): BridgentPolicyRules {
  const summary: BridgentPolicyRules = {}
  if (policy.tools !== undefined)
    summary.tools = selectorSummary(policy.tools)
  if (policy.sourceKinds !== undefined)
    summary.sourceKinds = selectorSummary(policy.sourceKinds)
  if (policy.readOnly)
    summary.readOnly = true
  if (policy.maxTools !== undefined)
    summary.maxTools = policy.maxTools
  if (policy.rows !== undefined || policy.outputBytes !== undefined) {
    summary.limits = {
      ...(policy.rows !== undefined ? { rows: policy.rows } : {}),
      ...(policy.outputBytes !== undefined ? { outputBytes: policy.outputBytes } : {}),
    }
  }
  if (policy.auditForWrites || policy.previewTokenForWrites) {
    summary.require = {
      ...(policy.auditForWrites ? { auditForWrites: true } : {}),
      ...(policy.previewTokenForWrites ? { previewTokenForWrites: true } : {}),
    }
  }
  return summary
}

function selectorSummary(selector: NormalizedSelector<string>): { allow?: string[], deny?: string[] } {
  const summary: { allow?: string[], deny?: string[] } = {}
  if (selector.allow !== undefined)
    summary.allow = [...selector.allow].sort()
  if (selector.deny !== undefined)
    summary.deny = [...selector.deny].sort()
  return summary
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
