/**
 * generate_godot_project / generate_unity_project / generate_unreal_project
 *
 * Each tool wraps a POST /v1/generate call to the FastAPI gateway with the
 * engine hard-coded. The args shape is identical across all three:
 *   { prompt: string, target_platforms?: string[] }
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { generateProject } from "../gateway-client.js";
import { ToolExecutionError } from "../types.js";

// ---------- Shared schema ------------------------------------------------------

const GenerateInputShape = {
  prompt: z
    .string()
    .min(1)
    .describe("Natural-language description of the game to generate"),
  target_platforms: z
    .array(z.string())
    .optional()
    .describe(
      "Target build platforms (e.g. ['windows', 'linux', 'web']). Informational for MVP.",
    ),
} as const;

// ---------- Handler factory ---------------------------------------------------

type Engine = "godot" | "unity" | "unreal";

function makeGenerateHandler(engine: Engine) {
  return async (args: { prompt: string; target_platforms?: string[] }) => {
    try {
      const result = await generateProject({
        prompt: args.prompt,
        engine,
        target_platforms: args.target_platforms,
      });

      const fileBlocks = result.files.map((f) => ({
        type: "text" as const,
        text: `### ${f.path}\n\n\`\`\`\n${f.content}\n\`\`\``,
      }));

      return {
        content: [
          {
            type: "text" as const,
            text: `Generated ${result.files.length} file(s) for engine="${engine}"`,
          },
          ...fileBlocks,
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
        content: [{ type: "text" as const, text: `Unexpected error: ${msg}` }],
        isError: true,
      };
    }
  };
}

// ---------- Registration ------------------------------------------------------

export function registerGenerateTools(server: McpServer): void {
  server.registerTool(
    "generate_godot_project",
    {
      description:
        "Generate a complete Godot 4.x game project from a natural-language prompt via the NovaEden AI orchestrator. Returns the full file tree.",
      inputSchema: GenerateInputShape,
    },
    makeGenerateHandler("godot"),
  );

  server.registerTool(
    "generate_unity_project",
    {
      description:
        "Generate a complete Unity game project from a natural-language prompt via the NovaEden AI orchestrator. Returns the full file tree.",
      inputSchema: GenerateInputShape,
    },
    makeGenerateHandler("unity"),
  );

  server.registerTool(
    "generate_unreal_project",
    {
      description:
        "Generate a complete Unreal Engine game project from a natural-language prompt via the NovaEden AI orchestrator. Returns the full file tree.",
      inputSchema: GenerateInputShape,
    },
    makeGenerateHandler("unreal"),
  );
}
