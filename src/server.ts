/**
 * Server assembly — creates the McpServer instance and registers all tools
 * via the ToolRegistry pattern.
 *
 * The McpServer is transport-agnostic: callers connect it to either a
 * StdioServerTransport or a StreamableHTTPServerTransport.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { registerGenerateTools } from "./tools/generate.js";
import { registerListEnginesTool } from "./tools/list-engines.js";
import { registerManifestTool } from "./tools/manifest.js";

export const SERVER_NAME = "novaeden-mcp";
export const SERVER_VERSION = "0.1.0";

/**
 * Create a fully-configured McpServer with all NovaEden tools registered.
 * Each call to createServer() returns a fresh, unconnected instance.
 * (HTTP+SSE transport needs one instance per session.)
 */
export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {} } },
  );

  // ToolRegistry: register each tool family here.
  // Order determines list_tools output ordering.
  registerGenerateTools(server);
  registerListEnginesTool(server);
  registerManifestTool(server);

  return server;
}
