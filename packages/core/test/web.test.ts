import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createWebHandler, defineTool } from '../src'

let cleanup: (() => Promise<void>) | undefined

afterEach(async () => {
  if (cleanup) {
    await cleanup()
    cleanup = undefined
  }
})

async function readSseFirstMessage(res: Response): Promise<unknown> {
  const text = await res.text()
  const dataLine = text.split('\n').find(line => line.startsWith('data:'))
  if (!dataLine)
    throw new Error(`No data: line in response\n${text}`)
  return JSON.parse(dataLine.slice(5).trim())
}

function jsonRpcRequest(id: number, method: string, params: unknown): Request {
  return new Request('http://test.invalid/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  })
}

const addTool = defineTool({
  name: 'add',
  description: 'Add two numbers',
  inputSchema: z.object({ a: z.number(), b: z.number() }),
  run: ({ a, b }) => a + b,
})

describe('createWebHandler (SDK v2 stateless core)', () => {
  it('serves 2025-era hosts statelessly with no Mcp-Session-Id', async () => {
    const handler = await createWebHandler({
      name: 'web-legacy-test',
      version: '0.0.1',
      tools: [addTool],
    })
    cleanup = handler.close

    const initRes = await handler.fetch(jsonRpcRequest(1, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'vitest', version: '0.0.1' },
    }))
    expect(initRes.status).toBe(200)
    expect(initRes.headers.get('mcp-session-id')).toBeNull()
    const initBody = await readSseFirstMessage(initRes) as { result: { serverInfo: { name: string } } }
    expect(initBody.result.serverInfo.name).toBe('web-legacy-test')

    const listRes = await handler.fetch(jsonRpcRequest(2, 'tools/list', {}))
    expect(listRes.status).toBe(200)
    const listBody = await readSseFirstMessage(listRes) as { result: { tools: { name: string }[] } }
    expect(listBody.result.tools.map(t => t.name)).toContain('add')
  }, 15_000)

  it('serves the 2026-07-28 per-request era end to end', async () => {
    const handler = await createWebHandler({
      name: 'web-modern-test',
      version: '0.0.1',
      tools: [addTool],
    })
    cleanup = handler.close

    const client = new Client(
      { name: 'vitest', version: '0.0.1' },
      { versionNegotiation: { mode: 'auto' } },
    )
    const transport = new StreamableHTTPClientTransport(new URL('http://test.invalid/mcp'), {
      fetch: (url, init) => handler.fetch(new Request(url, init)),
    })
    await client.connect(transport)

    try {
      expect(client.getProtocolEra()).toBe('modern')

      const call = await client.callTool({ name: 'add', arguments: { a: 20, b: 22 } })
      const content = call.content[0]
      if (content?.type === 'text')
        expect(content.text).toBe('42')
      else
        throw new Error(`expected text content, got ${JSON.stringify(content)}`)
    }
    finally {
      await client.close()
    }
  }, 15_000)

  it('returns the landing page for browser GET (Accept: text/html)', async () => {
    const handler = await createWebHandler({
      name: 'web-landing-test',
      version: '0.1.0',
      tools: [addTool],
    })
    cleanup = handler.close

    const browserGet = await handler.fetch(new Request('http://test.invalid/mcp', {
      method: 'GET',
      headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
    }))

    expect(browserGet.status).toBe(200)
    expect(browserGet.headers.get('content-type')).toMatch(/text\/html/)
    const html = await browserGet.text()
    expect(html).toContain('web-landing-test')
    expect(html).toContain('v0.1.0')
    expect(html).toContain('Streamable HTTP')
    expect(html).toContain('http://test.invalid/mcp')
  })

  it('still routes MCP-shaped GET (Accept: text/event-stream) to the transport', async () => {
    const handler = await createWebHandler({
      name: 'web-mcp-get',
      version: '0.1.0',
      tools: [],
    })
    cleanup = handler.close

    // MCP clients can issue GET /mcp to open the server-initiated SSE
    // stream. They advertise text/event-stream in Accept, so this MUST
    // hit the transport (not the landing page).
    const mcpGet = await handler.fetch(new Request('http://test.invalid/mcp', {
      method: 'GET',
      headers: { Accept: 'application/json, text/event-stream' },
    }))

    // Response shape comes from the transport, not the landing page.
    expect(mcpGet.headers.get('content-type')).not.toMatch(/text\/html/)
  })
})
