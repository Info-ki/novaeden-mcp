/**
 * get_composition_manifest
 *
 * Returns the composition manifest for a project (vendor_id, universe_id,
 * parent_chain) used for royalty tracking.
 *
 * For MVP: if the gateway returns 404 or is unreachable, falls back to a
 * placeholder manifest with the same shape.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getCompositionManifest } from "../gateway-client.js";
import { type CompositionManifest, ToolExecutionError } from "../types.js";

// ---------- MVP stub ----------------------------------------------------------
// Same shape as the gateway's manifest response.
// Used when the gateway is unavailable or has no manifest for the project.

function buildStubManifest(projectId: string): CompositionManifest {
  return {
    project_id: projectId,
    vendor_id: "novaeden-mvp",
    universe_id: "universe-0",
    parent_chain: [],
  };
}

// ---------- Registration ------------------------------------------------------

export function registerManifestTool(server: McpServer): void {
  server.registerTool(
    "get_composition_manifest",
    {
      description:
        "Return the composition manifest (vendor_id, universe_id, parent_chain) for a commissioned game project. Used for royalty tracking across the NovaEden universe graph.",
      inputSchema: {
        project_id: z
          .string()
          .min(1)
          .describe("The project ID returned by a generate_*_project call"),
      },
    },
    async (args: { project_id: string }) => {
      let manifest: CompositionManifest;

      try {
        const result = await getCompositionManifest(args.project_id);
        manifest = result.manifest;
      } catch (err) {
        if (
          err instanceof ToolExecutionError &&
          (err.code === "gateway_unreachable" || err.statusCode === 404)
        ) {
          // MVP fallback: return stub manifest
          manifest = buildStubManifest(args.project_id);
        } else if (err instanceof ToolExecutionError) {
          return {
            content: [
              {
                type: "text" as const,
                text: `[${err.code}] ${err.message}`,
              },
            ],
            isError: true,
          };
        } else {
          const msg = err instanceof Error ? err.message : String(err);
          return {
            content: [
              { type: "text" as const, text: `Unexpected error: ${msg}` },
            ],
            isError: true,
          };
        }
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(manifest, null, 2),
          },
        ],
      };
    },
  );
}
