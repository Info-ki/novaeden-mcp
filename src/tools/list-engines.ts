/**
 * list_engines
 *
 * Returns the engines supported by the connected NovaEden gateway.
 * Args: {} (no parameters)
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { listEngines } from "../gateway-client.js";
import { ToolExecutionError } from "../types.js";

export function registerListEnginesTool(server: McpServer): void {
  server.registerTool(
    "list_engines",
    {
      description:
        "List the game engines supported by the connected NovaEden gateway, including their versions.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await listEngines();
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (err) {
        if (err instanceof ToolExecutionError) {
          return {
            content: [
              {
                type: "text" as const,
                text: `[${err.code}] ${err.message}`,
              },
            ],
            isError: true,
          };
        }
        const msg = err instanceof Error ? err.message : String(err);
        return {
          content: [
            { type: "text" as const, text: `Unexpected error: ${msg}` },
          ],
          isError: true,
        };
      }
    },
  );
}
