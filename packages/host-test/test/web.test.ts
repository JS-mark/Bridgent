import type { WebHandler } from '@bridgent/core'
import { createWebHandler } from '@bridgent/core'
import { afterEach, describe, expect, it } from 'vitest'
import { makeHelloTools } from '../src/make-server'

let handler: WebHandler | undefined

afterEach(async () => {
  if (handler) {
    await handler.close()
    handler = undefined
  }
})

async function readSse(res: Response): Promise<unknown> {
  const text = await res.text()
  const dataLine = text.split('\n').find(line => line.startsWith('data:'))
  if (!dataLine)
    throw new Error(`No data: line:\n${text}`)
  return JSON.parse(dataLine.slice(5).trim())
}

function jsonRpc(id: number, method: string, params: unknown): Request {
  return new Request('http://test.invalid/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  })
}

describe('host-test Web Standard handler', () => {
  it('serves 2025-era JSON-RPC statelessly with no session header', async () => {
    handler = await createWebHandler({
      name: 'host-test-web',
      version: '0.0.1',
      tools: makeHelloTools(),
    })

    // initialize still works for legacy hosts, but the stateless core never
    // mints a session id and later requests carry no session header.
    const initRes = await handler.fetch(jsonRpc(1, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'host-test', version: '0.0.1' },
    }))
    expect(initRes.status).toBe(200)
    expect(initRes.headers.get('mcp-session-id')).toBeNull()

    const listRes = await handler.fetch(jsonRpc(2, 'tools/list', {}))
    const listBody = await readSse(listRes) as { result: { tools: { name: string }[] } }
    expect(listBody.result.tools.map(t => t.name).sort()).toEqual(['add', 'echo'])

    const callRes = await handler.fetch(jsonRpc(3, 'tools/call', {
      name: 'add',
      arguments: { a: 7, b: 8 },
    }))
    const callBody = await readSse(callRes) as { result: { content: { text: string }[] } }
    expect(callBody.result.content[0]?.text).toBe('15')
  })
})
