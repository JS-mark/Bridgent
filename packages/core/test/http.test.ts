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

const addTool = defineTool({
  name: 'add',
  description: 'Add two numbers',
  inputSchema: z.object({ a: z.number(), b: z.number() }),
  run: ({ a, b }) => a + b,
})

async function jsonRpc(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
    },
    body: JSON.stringify(body),
  })
}

function initializeRequest(id: number): unknown {
  return {
    jsonrpc: '2.0',
    id,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'vitest', version: '0.0.1' },
    },
  }
}

describe('createHttpServer (SDK v2 stateless core)', () => {
  it('serves 2025-era hosts statelessly with no Mcp-Session-Id', async () => {
    const handle = await createHttpServer({
      name: 'http-legacy-test',
      version: '0.0.1',
      port: 0, // ephemeral
      tools: [addTool],
    })
    cleanup = handle.close

    const port = (handle.raw.address() as AddressInfo).port
    const url = `http://127.0.0.1:${port}/mcp`

    // The 2025 initialize handshake still works, but the stateless core
    // never mints a session id.
    const init = await jsonRpc(url, initializeRequest(1))
    expect(init.status).toBe(200)
    expect(init.headers.get('mcp-session-id')).toBeNull()

    // tools/list without any session header — every request is self-sufficient.
    const list = await jsonRpc(url, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    })
    expect(list.status).toBe(200)
    const text = await list.text()
    expect(text).toMatch(/"name":\s*"add"/)
  }, 15_000)

  it('serves the 2026-07-28 per-request era end to end', async () => {
    const handle = await createHttpServer({
      name: 'http-modern-test',
      version: '0.0.1',
      port: 0,
      tools: [addTool],
    })
    cleanup = handle.close

    const port = (handle.raw.address() as AddressInfo).port
    const url = `http://127.0.0.1:${port}/mcp`

    // versionNegotiation 'auto' probes server/discover: a v2 server answers
    // in the modern era, so the client never falls back to the handshake.
    const client = new Client(
      { name: 'vitest', version: '0.0.1' },
      { versionNegotiation: { mode: 'auto' } },
    )
    await client.connect(new StreamableHTTPClientTransport(new URL(url)))

    try {
      expect(client.getProtocolEra()).toBe('modern')

      const list = await client.listTools()
      expect(list.tools.map(tool => tool.name)).toContain('add')

      const call = await client.callTool({ name: 'add', arguments: { a: 2, b: 3 } })
      const content = call.content[0]
      expect(content?.type).toBe('text')
      if (content?.type === 'text')
        expect(content.text).toBe('5')
    }
    finally {
      await client.close()
    }
  }, 15_000)

  it('returns 404 for non-MCP paths', async () => {
    const handle = await createHttpServer({
      name: 'http-test',
      version: '0.0.1',
      port: 0,
      tools: [],
    })
    cleanup = handle.close

    const port = (handle.raw.address() as AddressInfo).port
    const res = await fetch(`http://127.0.0.1:${port}/some-other-path`)
    expect(res.status).toBe(404)
  })
})
