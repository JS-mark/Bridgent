import type { McpServer } from '@modelcontextprotocol/server'
import type { BridgentTool } from './define-tool'
import { BridgentPolicyError, toPolicyRejectionPayload } from './policy'

/**
 * Wire a list of BridgentTools into an MCP server using `registerTool`. The
 * handler stringifies non-string return values into a single text content
 * block. The Zod object is passed to the SDK directly (Standard Schema), so
 * the SDK validates tool inputs before the handler runs.
 *
 * Policy rejections thrown by `withPolicy` wrappers are mapped to a stable
 * `BRIDGENT_POLICY_DENIED` JSON payload with `isError: true`; every other
 * error keeps going to the MCP SDK unchanged.
 *
 * Used by every transport.
 */
export function registerTools(server: McpServer, tools: BridgentTool<any, any>[]): void {
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.inputSchema,
      },
      async (args: unknown) => {
        try {
          const result = await tool.run(args as never)
          const text = typeof result === 'string'
            ? result
            : JSON.stringify(result)
          return {
            content: [{ type: 'text' as const, text }],
          }
        }
        catch (error) {
          if (error instanceof BridgentPolicyError) {
            return {
              content: [{ type: 'text' as const, text: JSON.stringify(toPolicyRejectionPayload(error)) }],
              isError: true,
            }
          }
          throw error
        }
      },
    )
  }
}
