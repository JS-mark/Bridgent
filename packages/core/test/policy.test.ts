import type { BridgentPolicy, BridgentSourceKind, BridgentTool, BridgentToolCapability } from '../src'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  BridgentPolicyError,
  BridgentPolicySetupError,
  createInspectSummary,
  defineTool,
  registerTools,
  withPolicy,
} from '../src'
import { createPolicyFixtureTools } from './fixtures/policy-tools'

function first<T>(tools: readonly T[]): T {
  return tools[0]!
}

function createRuns() {
  return {
    read: vi.fn(({ id }: { id: string }) => ({ id, operation: 'read' })),
    unsafeWrite: vi.fn(({ id }: { id: string }) => ({ id, operation: 'unsafe-write' })),
    safeWrite: vi.fn(({ id }: { id: string }) => ({ id, operation: 'safe-write' })),
    noMetadata: vi.fn(({ id }: { id: string }) => ({ id, operation: 'legacy-read' })),
  }
}

function fixtureTools(runs = createRuns()) {
  const tools = createPolicyFixtureTools(runs)
  return { runs, tools, list: [tools.read, tools.unsafeWrite, tools.safeWrite, tools.noMetadata] }
}

function toolWithMetadata(
  name: string,
  kind: string,
  capability: string,
  extra?: { hasAudit?: boolean, hasPreviewToken?: boolean, rowLimit?: number, outputLimit?: number },
): BridgentTool<{ id: z.ZodString }, unknown> {
  const hasSafety = extra?.hasAudit !== undefined || extra?.hasPreviewToken !== undefined
  const hasLimits = extra?.rowLimit !== undefined || extra?.outputLimit !== undefined
  return defineTool({
    name,
    metadata: {
      source: { kind: kind as BridgentSourceKind },
      capability: capability as BridgentToolCapability,
      ...(hasSafety ? { safety: { hasAudit: extra?.hasAudit, hasPreviewToken: extra?.hasPreviewToken } } : {}),
      ...(hasLimits ? { limits: { rowLimit: extra?.rowLimit, outputLimit: extra?.outputLimit } } : {}),
    },
    inputSchema: z.object({ id: z.string() }),
    run: vi.fn(({ id }: { id: string }) => ({ id })),
  })
}

function captureServer() {
  const handlers = new Map<string, (args: unknown) => Promise<unknown>>()
  const server = {
    registerTool(name: string, _options: unknown, handler: (args: unknown) => Promise<unknown>) {
      handlers.set(name, handler)
    },
  }
  return { server: server as never, handlers }
}

function policyErrorOf(call: unknown): Promise<BridgentPolicyError> {
  return Promise.resolve(call).then(() => {
    throw new TypeError('expected the policy call to reject')
  }, (error: unknown) => {
    if (error instanceof BridgentPolicyError)
      return error
    throw new TypeError(`expected BridgentPolicyError, got ${String(error)}`)
  })
}

describe('v0.4 policy runtime — allowed calls', () => {
  it('passes every call through when the policy is empty [POL-A-001]', async () => {
    const { runs, list } = fixtureTools()
    const wrapped = withPolicy(list, {})

    expect(await first(wrapped).run({ id: 'u1' })).toEqual({ id: 'u1', operation: 'read' })
    expect(await wrapped[1]!.run({ id: 'u2' })).toEqual({ id: 'u2', operation: 'unsafe-write' })
    expect(runs.read).toHaveBeenCalledOnce()
    expect(runs.unsafeWrite).toHaveBeenCalledOnce()
  })

  it('keeps input and result untouched for allowed tools [POL-A-002]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], { tools: { allow: ['manual_user_get'] } })
    const input = { id: 'u1' }

    expect(await first(wrapped).run(input)).toEqual({ id: 'u1', operation: 'read' })
    expect(first(wrapped).run).toBeDefined()
  })

  it('allows explicitly allowlisted mutating tools with audit and preview metadata [POL-A-003]', async () => {
    const { runs, tools } = fixtureTools()
    const wrapped = withPolicy([tools.safeWrite], {
      tools: { allow: ['prisma_user_create'] },
      sourceKinds: { allow: ['prisma'] },
      require: { auditForWrites: true, previewTokenForWrites: true },
    })

    expect(await first(wrapped).run({ id: 'u1' })).toEqual({ id: 'u1', operation: 'safe-write' })
    expect(runs.safeWrite).toHaveBeenCalledOnce()
  })
})

describe('v0.4 policy runtime — rejected before run', () => {
  it('rejects a write tool under readOnly before its callback runs [POL-R-001]', async () => {
    const { runs, tools } = fixtureTools()
    const wrapped = withPolicy([tools.unsafeWrite], { readOnly: true })

    const error = await policyErrorOf(first(wrapped).run({ id: 'u1' }))
    expect(error.code).toBe('BRIDGENT_POLICY_DENIED')
    expect(error.violation.code).toBe('READ_ONLY')
    expect(error.violation.tool).toBe('openapi_createThing')
    expect(error.message).toMatch(/^Policy denied tool "openapi_createThing": /)
    expect(runs.unsafeWrite).not.toHaveBeenCalled()
  })

  it('setup failures throw synchronously from withPolicy, not from run [POL-R-002]', () => {
    const { list } = fixtureTools()
    expect(() => withPolicy(list, { maxTools: 3 })).toThrow(BridgentPolicySetupError)
  })
})

describe('v0.4 policy runtime — selector semantics', () => {
  it('deny overrides allow for the same tool name [POL-S-001]', async () => {
    const { runs, tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], {
      tools: { allow: ['manual_user_get'], deny: ['manual_user_get'] },
    })

    const error = await policyErrorOf(first(wrapped).run({ id: 'u1' }))
    expect(error.violation.code).toBe('TOOL_DENIED')
    expect(runs.read).not.toHaveBeenCalled()
  })

  it('an empty allowlist denies every tool [POL-S-002]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], { tools: { allow: [] } })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('TOOL_NOT_ALLOWED')
  })

  it('tool and source allowlists intersect (AND) [POL-S-003]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], {
      tools: { allow: ['manual_user_get'] },
      sourceKinds: { allow: ['openapi'] },
    })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('SOURCE_KIND_NOT_ALLOWED')
  })

  it('source kind deny rejects matching kinds [POL-S-004]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.unsafeWrite], { sourceKinds: { deny: ['openapi'] } })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('SOURCE_KIND_DENIED')
  })

  it('name-only policies still evaluate metadata-less hand-written tools [POL-S-005]', async () => {
    const { runs, tools } = fixtureTools()
    const denied = withPolicy([tools.noMetadata], { tools: { deny: ['legacy_user_get'] } })
    const allowed = withPolicy([tools.noMetadata], { tools: { allow: ['legacy_user_get'] } })

    expect((await policyErrorOf(first(denied).run({ id: 'u1' }))).violation.code).toBe('TOOL_DENIED')
    expect(await first(allowed).run({ id: 'u2' })).toEqual({ id: 'u2', operation: 'legacy-read' })
    expect(runs.noMetadata).toHaveBeenCalledOnce()
  })

  it('deduplicates repeated selector entries [POL-S-006]', () => {
    const { list } = fixtureTools()
    expect(() => withPolicy(list, { tools: { allow: ['manual_user_get', 'manual_user_get'] } })).not.toThrow()
  })
})

describe('v0.4 policy runtime — metadata requirements', () => {
  it('source selectors fail closed on missing kind metadata [POL-M-001]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.noMetadata], { sourceKinds: { allow: ['zod'] } })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('METADATA_MISSING')
  })

  it('source selectors reject unknown source kinds [POL-M-002]', async () => {
    const tool = toolWithMetadata('graphql_query', 'graphql', 'read')
    const wrapped = withPolicy([tool], { sourceKinds: { allow: ['openapi'] } })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('METADATA_INVALID')
  })

  it('readOnly and write-safety rules require capability metadata [POL-M-003]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.noMetadata], { readOnly: true })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('METADATA_MISSING')
  })

  it('unknown capability values are invalid, not missing [POL-M-004]', async () => {
    const tool = toolWithMetadata('admin_tool', 'zod', 'admin')
    const wrapped = withPolicy([tool], { readOnly: true })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('METADATA_INVALID')
  })

  it('auditForWrites rejects write tools without audit metadata [POL-M-005]', async () => {
    const { runs, tools } = fixtureTools()
    const wrapped = withPolicy([tools.unsafeWrite], { require: { auditForWrites: true } })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('AUDIT_REQUIRED')
    expect(runs.unsafeWrite).not.toHaveBeenCalled()
  })

  it('auditForWrites does not apply to read tools [POL-M-006]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], { require: { auditForWrites: true } })

    await expect(first(wrapped).run({ id: 'u1' })).resolves.toEqual({ id: 'u1', operation: 'read' })
  })

  it('previewTokenForWrites rejects writes lacking a preview token [POL-M-007]', async () => {
    const tool = toolWithMetadata('prisma_user_update', 'prisma', 'write', { hasAudit: true, hasPreviewToken: false })
    const wrapped = withPolicy([tool], { require: { previewTokenForWrites: true } })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('PREVIEW_TOKEN_REQUIRED')
  })

  it('readOnly cannot be bypassed by allowlisting the write tool [POL-M-008]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.unsafeWrite], {
      tools: { allow: ['openapi_createThing'] },
      readOnly: true,
    })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('READ_ONLY')
  })
})

describe('v0.4 policy runtime — limit rules', () => {
  it('accepts row hints within the ceiling [POL-L-001]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], { limits: { rows: { max: 30 } } })

    await expect(first(wrapped).run({ id: 'u1' })).resolves.toEqual({ id: 'u1', operation: 'read' })
  })

  it('rejects row hints above the ceiling [POL-L-002]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], { limits: { rows: { max: 10 } } })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('ROW_LIMIT_EXCEEDED')
  })

  it('missing row hints deny by default and pass only with onMissing ignore [POL-L-003]', async () => {
    const { tools } = fixtureTools()
    const denied = withPolicy([tools.noMetadata], { limits: { rows: { max: 100 } } })
    const allowed = withPolicy([tools.noMetadata], { limits: { rows: { max: 100, onMissing: 'ignore' } } })

    expect((await policyErrorOf(first(denied).run({ id: 'u1' }))).violation.code).toBe('METADATA_MISSING')
    await expect(first(allowed).run({ id: 'u2' })).resolves.toEqual({ id: 'u2', operation: 'legacy-read' })
  })

  it('invalid row hints fail closed as METADATA_INVALID [POL-L-004]', async () => {
    const tool = toolWithMetadata('drizzle_row_scan', 'drizzle', 'read', { rowLimit: -1 })
    const wrapped = withPolicy([tool], { limits: { rows: { max: 100 } } })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('METADATA_INVALID')
  })

  it('outputBytes compares the adapter output limit hint [POL-L-005]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], { limits: { outputBytes: { max: 2048 } } })

    expect((await policyErrorOf(first(wrapped).run({ id: 'u1' }))).violation.code).toBe('OUTPUT_LIMIT_EXCEEDED')
  })
})

describe('v0.4 policy runtime — setup errors', () => {
  it('maxTools counts all input tools before filtering [POL-E-001]', () => {
    const { list } = fixtureTools()
    try {
      withPolicy(list, { maxTools: 3, tools: { allow: ['manual_user_get'] } })
      expect.unreachable('withPolicy should throw')
    }
    catch (error) {
      expect(error).toBeInstanceOf(BridgentPolicySetupError)
      const setupError = error as BridgentPolicySetupError
      expect(setupError.code).toBe('BRIDGENT_POLICY_MAX_TOOLS')
      expect(setupError.message).toBe('Policy maxTools exceeded: received 4 tools, maximum 3.')
    }
  })

  it('duplicate tool names are invalid even with identical metadata [POL-E-002]', () => {
    const { tools } = fixtureTools()
    expect(() => withPolicy([tools.read, tools.read], {})).toThrow(BridgentPolicySetupError)
    expect(() => withPolicy([tools.read, tools.read], {})).toThrow(/duplicate tool name "manual_user_get"/)
  })

  it.each([
    [{ unknownKey: true } as BridgentPolicy, 'policy.unknownKey'],
    [{ tools: { allow: 'manual_user_get' } } as unknown as BridgentPolicy, 'tools.allow'],
    [{ sourceKinds: { allow: ['graphql'] } } as unknown as BridgentPolicy, 'sourceKinds'],
    [{ maxTools: -1 } as BridgentPolicy, 'maxTools'],
    [{ maxTools: 1.5 } as BridgentPolicy, 'maxTools'],
    [{ readOnly: 'true' } as unknown as BridgentPolicy, 'readOnly'],
    [{ limits: { rows: { max: 10, onMissing: 'skip' } } } as unknown as BridgentPolicy, 'limits.rows.onMissing'],
    [{ require: { auditForWrites: 'yes' } } as unknown as BridgentPolicy, 'require.auditForWrites'],
  ])('rejects invalid config %# with the offending path [POL-E-003]', (policy, path) => {
    try {
      withPolicy([], policy)
      expect.unreachable('withPolicy should throw')
    }
    catch (error) {
      expect(error).toBeInstanceOf(BridgentPolicySetupError)
      const setupError = error as BridgentPolicySetupError
      expect(setupError.code).toBe('BRIDGENT_POLICY_INVALID')
      expect(setupError.path).toBe(path)
    }
  })
})

describe('v0.4 policy runtime — immutability and shape', () => {
  it('decisions are immune to later policy mutation [POL-I-001]', async () => {
    const { tools } = fixtureTools()
    const policy: BridgentPolicy = { tools: { allow: ['manual_user_get'] } }
    const wrapped = withPolicy([tools.read, tools.unsafeWrite], policy)
    ;(policy.tools?.allow as string[] | undefined)?.push('openapi_createThing')

    expect((await policyErrorOf(wrapped[1]!.run({ id: 'u1' }))).violation.code).toBe('TOOL_NOT_ALLOWED')
  })

  it('wrapped tools keep name, description, schema, and metadata [POL-I-002]', () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], {})

    expect(first(wrapped).name).toBe(tools.read.name)
    expect(first(wrapped).description).toBe(tools.read.description)
    expect(first(wrapped).inputSchema).toBe(tools.read.inputSchema)
    expect(first(wrapped).metadata).toBe(tools.read.metadata)
  })

  it('the policy marker stays non-enumerable on the returned array [POL-I-003]', () => {
    const { list } = fixtureTools()
    const wrapped = withPolicy(list, { readOnly: true })

    expect(JSON.parse(JSON.stringify(wrapped)).length).toBe(4)
    expect(Object.getOwnPropertyNames(wrapped)).toEqual(['0', '1', '2', '3', 'length'])
  })
})

describe('v0.4 policy runtime — MCP mapping', () => {
  it('maps rejections to the stable BRIDGENT_POLICY_DENIED payload [POL-C-001]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.unsafeWrite], { readOnly: true })
    const { server, handlers } = captureServer()

    registerTools(server, wrapped)
    const result = await handlers.get('openapi_createThing')!({ id: 'u1' }) as {
      content: Array<{ type: string, text: string }>
      isError: boolean
    }

    expect(result.isError).toBe(true)
    expect(result.content).toHaveLength(1)
    expect(result.content[0]?.type).toBe('text')
    expect(result.content[0]?.text).not.toContain('\n')
    expect(JSON.parse(result.content[0]?.text ?? '{}')).toEqual({
      ok: false,
      error: {
        kind: 'policy',
        code: 'BRIDGENT_POLICY_DENIED',
        violation: 'READ_ONLY',
        tool: 'openapi_createThing',
        message: expect.stringMatching(/^Policy denied tool "openapi_createThing": /) as unknown as string,
      },
    })
  })

  it('registers denied tools so hosts get the policy error, not unknown-tool [POL-C-002]', () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.unsafeWrite], { readOnly: true })
    const { server, handlers } = captureServer()

    registerTools(server, wrapped)

    expect(handlers.has('openapi_createThing')).toBe(true)
  })

  it('allowed results keep the existing stringification rules [POL-C-003]', async () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], {})
    const { server, handlers } = captureServer()

    registerTools(server, wrapped)
    const result = await handlers.get('manual_user_get')!({ id: 'u1' }) as {
      content: Array<{ type: string, text: string }>
      isError?: boolean
    }

    expect(result.isError).toBeUndefined()
    expect(JSON.parse(result.content[0]?.text ?? '{}')).toEqual({ id: 'u1', operation: 'read' })
  })

  it('non-policy errors keep going to the MCP SDK [POL-C-004]', async () => {
    const tool = defineTool({
      name: 'boom_tool',
      inputSchema: z.object({ id: z.string() }),
      run: () => {
        throw new Error('boom')
      },
    })
    const wrapped = withPolicy([tool], {})
    const { server, handlers } = captureServer()

    registerTools(server, wrapped)
    await expect(handlers.get('boom_tool')!({ id: 'u1' })).rejects.toThrow('boom')
  })
})

describe('v0.4 policy runtime — inspect summary', () => {
  it('reports enforced policy with normalized rules [POL-X-001]', () => {
    const { tools } = fixtureTools()
    const wrapped = withPolicy([tools.read], {
      tools: { allow: ['manual_user_get', 'manual_user_get'] },
      readOnly: true,
      maxTools: 40,
      limits: { rows: { max: 100 } },
    })

    expect(createInspectSummary({ name: 'app', version: '1.0.0', tools: wrapped }).policy).toEqual({
      enforced: true,
      rules: {
        tools: { allow: ['manual_user_get'] },
        readOnly: true,
        maxTools: 40,
        limits: { rows: { max: 100, onMissing: 'deny' } },
      },
    })
  })

  it('summaries without withPolicy carry no policy field [POL-X-002]', () => {
    const { tools } = fixtureTools()

    expect(createInspectSummary({ name: 'app', version: '1.0.0', tools: [tools.read] }).policy).toBeUndefined()
  })
})
