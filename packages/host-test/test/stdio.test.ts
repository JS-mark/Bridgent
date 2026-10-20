import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { describe, expect, it } from 'vitest'

const FIXTURE = fileURLToPath(new URL('./fixtures/stdio-server.ts', import.meta.url))

describe('host-test stdio', () => {
  it('a 2025-era client can list + call tools over the legacy handshake', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [
        '--experimental-strip-types',
        '--no-warnings=ExperimentalWarning',
        FIXTURE,
      ],
    })
    // No versionNegotiation: the client speaks the 2025 initialize handshake
    // byte-for-byte like a v1 host. serveStdio pins one server instance.
    const client = new Client({ name: 'host-test', version: '0.0.1' }, { capabilities: {} })

    try {
      await client.connect(transport)
      expect(client.getProtocolEra()).toBe('legacy')
      const list = await client.listTools()
      const names = list.tools.map(t => t.name).sort()
      expect(names).toEqual(['add', 'echo'])

      const result = await client.callTool({
        name: 'add',
        arguments: { a: 2, b: 3 },
      }) as { content: { type: string, text: string }[] }
      expect(result.content[0]?.text).toBe('5')
    }
    finally {
      await client.close().catch(() => {})
    }
  })

  it('a 2026-07-28 client negotiates the modern per-request era', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [
        '--experimental-strip-types',
        '--no-warnings=ExperimentalWarning',
        FIXTURE,
      ],
    })
    const client = new Client(
      { name: 'host-test', version: '0.0.1' },
      { capabilities: {}, versionNegotiation: { mode: 'auto' } },
    )

    try {
      await client.connect(transport)
      expect(client.getProtocolEra()).toBe('modern')

      const list = await client.listTools()
      expect(list.tools.map(t => t.name).sort()).toEqual(['add', 'echo'])

      const result = await client.callTool({
        name: 'echo',
        arguments: { message: 'modern' },
      }) as { content: { type: string, text: string }[] }
      expect(result.content[0]?.text).toBe('modern')
    }
    finally {
      await client.close().catch(() => {})
    }
  })
})
