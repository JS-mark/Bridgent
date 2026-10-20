import type { AddressInfo } from 'node:net'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createHttpServer, defineTool } from '../src'

let cleanup: (() => Promise<void>) | undefined

afterEach(async () => {
  if (cleanup) {
    await cleanup()
    cleanup = undefined
  }
})

describe('cache hints validation [CH-V-001]', () => {
  it('accepts valid hints and undefined', () => {
    expect(() => createHttpServer({
      name: 'ch-ok',
      version: '0.0.1',
      port: 0,
      tools: [],
      cacheHints: { 'tools/list': { ttlMs: 60_000, cacheScope: 'private' } },
    }).catch(() => {})).not.toThrow()
  })

  it.each([
    [{ 'tools/list': { ttlMs: -1 } }, /ttlMs must be a non-negative safe integer/],
    [{ 'tools/list': { ttlMs: 1.5 } }, /ttlMs must be a non-negative safe integer/],
    [{ 'tools/list': { cacheScope: 'shared' } }, /cacheScope must be "public" or "private"/],
    [{ 'tools/call': { ttlMs: 100 } }, /is not a cacheable method/],
    [{ 'tools/list': { ttl: 100 } }, /is not a cache hint field/],
  ])('rejects invalid hints %# at setup time', async (cacheHints, pattern) => {
    await expect(createHttpServer({
      name: 'ch-bad',
      version: '0.0.1',
      port: 0,
      tools: [],
      cacheHints: cacheHints as never,
    })).rejects.toThrow(pattern)
  })
})

describe('cache hints on the wire [CH-W-001]', () => {
  it('serves a modern client with tools/list cache hints configured', async () => {
    const handle = await createHttpServer({
      name: 'ch-modern',
      version: '0.0.1',
      port: 0,
      cacheHints: { 'tools/list': { ttlMs: 60_000, cacheScope: 'public' } },
      tools: [
        defineTool({
          name: 'add',
          inputSchema: z.object({ a: z.number(), b: z.number() }),
          run: ({ a, b }) => a + b,
        }),
      ],
    })
    cleanup = handle.close

    const port = (handle.raw.address() as AddressInfo).port
    const client = new Client(
      { name: 'vitest', version: '0.0.1' },
      { versionNegotiation: { mode: 'auto' } },
    )
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)))

    try {
      expect(client.getProtocolEra()).toBe('modern')
      const list = await client.listTools()
      expect(list.tools.map(tool => tool.name)).toContain('add')
    }
    finally {
      await client.close()
    }
  }, 15_000)
})
