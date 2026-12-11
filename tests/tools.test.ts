/**
 * Tests for tool registration and handlers.
 *
 * Strategy: mock gateway-client module, create a real McpServer, call tools
 * via the in-process client SDK (Client + InMemoryTransport). This exercises
 * the full MCP stack without real HTTP.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createServer } from "../src/server.js";

// ---- mock gateway-client (must be before dynamic imports) --------------------

vi.mock("../src/gateway-client.js", () => ({
  generateProject: vi.fn(),
  listEngines: vi.fn(),
  getCompositionManifest: vi.fn(),
}));

// ---- helpers -----------------------------------------------------------------

async function buildClientServer() {
  const server = createServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  const client = new Client(
    { name: "test-client", version: "0.0.1" },
    { capabilities: {} },
  );

  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  return { client, server };
}

// ---- list_tools --------------------------------------------------------------

describe("server.listTools", () => {
  it("exposes exactly 5 tools", async () => {
    const { client } = await buildClientServer();
    const { tools } = await client.listTools();

    expect(tools).toHaveLength(5);

    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "generate_godot_project",
      "generate_unity_project",
      "generate_unreal_project",
      "get_composition_manifest",
      "list_engines",
    ]);
  });
});

// ---- generate_godot_project --------------------------------------------------

describe("generate_godot_project", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it("returns file content on success", async () => {
    const { generateProject } = await import("../src/gateway-client.js");
    vi.mocked(generateProject).mockResolvedValue({
      files: [{ path: "project.godot", content: "[gd_resource]" }],
    });

    const { client } = await buildClientServer();
    const result = await client.callTool({
      name: "generate_godot_project",
      arguments: { prompt: "make a platformer" },
    });

    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)
      .map((c) => c.text)
      .join("\n");
    expect(text).toContain("project.godot");
    expect(text).toContain("[gd_resource]");
  });

  it("returns isError=true when gateway is unreachable", async () => {
    const { generateProject } = await import("../src/gateway-client.js");
    const { ToolExecutionError } = await import("../src/types.js");
    vi.mocked(generateProject).mockRejectedValue(
      new ToolExecutionError("gateway_unreachable", "ECONNREFUSED"),
    );

    const { client } = await buildClientServer();
    const result = await client.callTool({
      name: "generate_godot_project",
      arguments: { prompt: "test" },
    });

    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
    expect(text).toContain("gateway_unreachable");
  });

  it("passes target_platforms through to gateway", async () => {
    const { generateProject } = await import("../src/gateway-client.js");
    vi.mocked(generateProject).mockResolvedValue({ files: [] });

    const { client } = await buildClientServer();
    await client.callTool({
      name: "generate_godot_project",
      arguments: { prompt: "game", target_platforms: ["windows", "web"] },
    });

    expect(vi.mocked(generateProject)).toHaveBeenCalledWith(
      expect.objectContaining({
        engine: "godot",
        target_platforms: ["windows", "web"],
      }),
    );
  });
});

// ---- generate_unity_project --------------------------------------------------

describe("generate_unity_project", () => {
  it("calls generateProject with engine=unity", async () => {
    const { generateProject } = await import("../src/gateway-client.js");
    vi.mocked(generateProject).mockResolvedValue({ files: [] });

    const { client } = await buildClientServer();
    await client.callTool({
      name: "generate_unity_project",
      arguments: { prompt: "unity game" },
    });

    expect(vi.mocked(generateProject)).toHaveBeenCalledWith(
      expect.objectContaining({ engine: "unity" }),
    );
  });
});

// ---- generate_unreal_project -------------------------------------------------

describe("generate_unreal_project", () => {
  it("calls generateProject with engine=unreal", async () => {
    const { generateProject } = await import("../src/gateway-client.js");
    vi.mocked(generateProject).mockResolvedValue({ files: [] });

    const { client } = await buildClientServer();
    await client.callTool({
      name: "generate_unreal_project",
      arguments: { prompt: "unreal game" },
    });

    expect(vi.mocked(generateProject)).toHaveBeenCalledWith(
      expect.objectContaining({ engine: "unreal" }),
    );
  });
});

// ---- list_engines ------------------------------------------------------------

describe("list_engines", () => {
  it("returns engines JSON on success", async () => {
    const { listEngines } = await import("../src/gateway-client.js");
    vi.mocked(listEngines).mockResolvedValue({
      engines: [
        { name: "godot", version: "4.3" },
        { name: "unity", version: "2023.2" },
      ],
    });

    const { client } = await buildClientServer();
    const result = await client.callTool({ name: "list_engines", arguments: {} });

    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
    const parsed = JSON.parse(text) as { engines: Array<{ name: string }> };
    expect(parsed.engines).toHaveLength(2);
  });

  it("returns isError=true on auth_failed", async () => {
    const { listEngines } = await import("../src/gateway-client.js");
    const { ToolExecutionError } = await import("../src/types.js");
    vi.mocked(listEngines).mockRejectedValue(
      new ToolExecutionError("auth_failed", "401 Unauthorized", 401),
    );

    const { client } = await buildClientServer();
    const result = await client.callTool({ name: "list_engines", arguments: {} });

    expect(result.isError).toBe(true);
  });
});

// ---- get_composition_manifest ------------------------------------------------

describe("get_composition_manifest", () => {
  it("returns manifest JSON on success", async () => {
    const { getCompositionManifest } = await import("../src/gateway-client.js");
    vi.mocked(getCompositionManifest).mockResolvedValue({
      manifest: {
        project_id: "proj-42",
        vendor_id: "vendor-x",
        universe_id: "universe-1",
        parent_chain: ["root", "sub"],
      },
    });

    const { client } = await buildClientServer();
    const result = await client.callTool({
      name: "get_composition_manifest",
      arguments: { project_id: "proj-42" },
    });

    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
    const parsed = JSON.parse(text) as { vendor_id: string };
    expect(parsed.vendor_id).toBe("vendor-x");
  });

  it("falls back to stub manifest when gateway is unreachable", async () => {
    const { getCompositionManifest } = await import("../src/gateway-client.js");
    const { ToolExecutionError } = await import("../src/types.js");
    vi.mocked(getCompositionManifest).mockRejectedValue(
      new ToolExecutionError("gateway_unreachable", "ECONNREFUSED"),
    );

    const { client } = await buildClientServer();
    const result = await client.callTool({
      name: "get_composition_manifest",
      arguments: { project_id: "proj-stub" },
    });

    // Stub manifest — not an error
    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
    const parsed = JSON.parse(text) as { project_id: string; vendor_id: string };
    expect(parsed.project_id).toBe("proj-stub");
    expect(parsed.vendor_id).toBe("novaeden-mvp");
  });

  it("falls back to stub manifest on 404", async () => {
    const { getCompositionManifest } = await import("../src/gateway-client.js");
    const { ToolExecutionError } = await import("../src/types.js");
    vi.mocked(getCompositionManifest).mockRejectedValue(
      new ToolExecutionError("upstream_error", "Not Found", 404),
    );

    const { client } = await buildClientServer();
    const result = await client.callTool({
      name: "get_composition_manifest",
      arguments: { project_id: "unknown-proj" },
    });

    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
    const parsed = JSON.parse(text) as { vendor_id: string };
    expect(parsed.vendor_id).toBe("novaeden-mvp");
  });
});
