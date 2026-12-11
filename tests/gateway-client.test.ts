/**
 * Tests for gateway-client.ts
 *
 * Strategy: mock global fetch so no real HTTP calls are made.
 * We test:
 *   - successful responses are parsed and returned
 *   - network failures throw ToolExecutionError(gateway_unreachable)
 *   - 401 throws ToolExecutionError(auth_failed)
 *   - non-ok statuses throw ToolExecutionError(upstream_error)
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToolExecutionError } from "../src/types.js";

// ---- helpers -----------------------------------------------------------------

function makeFetchMock(
  status: number,
  body: unknown,
  ok = status >= 200 && status < 300,
) {
  return vi.fn().mockResolvedValue({
    ok,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
}

// ---- tests -------------------------------------------------------------------

describe("gatewayClient.generateProject", () => {
  beforeEach(() => {
    process.env["AGENT_GATEWAY_URL"] = "http://test-gateway:9999";
    delete process.env["NOVAEDEN_API_TOKEN"];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns files on 200", async () => {
    const payload = { files: [{ path: "main.gd", content: "extends Node" }] };
    vi.stubGlobal("fetch", makeFetchMock(200, payload));

    const { generateProject } = await import("../src/gateway-client.js");
    const result = await generateProject({
      prompt: "make a platformer",
      engine: "godot",
    });

    expect(result.files).toHaveLength(1);
    expect(result.files[0]?.path).toBe("main.gd");
  });

  it("maps the API's generated_files map to files on 200", async () => {
    // Shape returned by the NovaEden API's POST /v1/generate.
    const payload = {
      generated_files: {
        "project.godot": "[gd_resource]",
        "scripts/player.gd": "extends CharacterBody2D",
      },
      decision_log: [],
      confidence: 0.9,
    };
    vi.stubGlobal("fetch", makeFetchMock(200, payload));

    const { generateProject } = await import("../src/gateway-client.js");
    const result = await generateProject({
      prompt: "make a platformer",
      engine: "godot",
    });

    expect(result.files).toEqual([
      { path: "project.godot", content: "[gd_resource]" },
      { path: "scripts/player.gd", content: "extends CharacterBody2D" },
    ]);
  });

  it("throws gateway_unreachable on network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
    );

    const { generateProject } = await import("../src/gateway-client.js");

    await expect(
      generateProject({ prompt: "test", engine: "godot" }),
    ).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof ToolExecutionError && e.code === "gateway_unreachable",
    );
  });

  it("hides credentials and query from the gateway URL in errors", async () => {
    process.env["AGENT_GATEWAY_URL"] = "http://user:pass@test-gateway:9999/?key=abc";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
    );

    const { generateProject } = await import("../src/gateway-client.js");

    const err = await generateProject({ prompt: "test", engine: "godot" }).catch(
      (e: unknown) => e as ToolExecutionError,
    );
    expect(err.code).toBe("gateway_unreachable");
    expect(err.message).toContain("http://test-gateway:9999/");
    expect(err.message).not.toMatch(/user|pass|key=abc/);
  });

  it("throws auth_failed on 401", async () => {
    vi.stubGlobal("fetch", makeFetchMock(401, { detail: "unauthorized" }, false));

    const { generateProject } = await import("../src/gateway-client.js");

    await expect(
      generateProject({ prompt: "test", engine: "unity" }),
    ).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof ToolExecutionError && e.code === "auth_failed",
    );
  });

  it("throws upstream_error on 500", async () => {
    vi.stubGlobal("fetch", makeFetchMock(500, { detail: "internal server error" }, false));

    const { generateProject } = await import("../src/gateway-client.js");

    await expect(
      generateProject({ prompt: "test", engine: "unreal" }),
    ).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof ToolExecutionError && e.code === "upstream_error",
    );
  });

  it("sends Authorization header when token is set", async () => {
    process.env["NOVAEDEN_API_TOKEN"] = "tok-abc123";
    const mockFetch = makeFetchMock(200, { files: [] });
    vi.stubGlobal("fetch", mockFetch);

    const { generateProject } = await import("../src/gateway-client.js");
    await generateProject({ prompt: "test", engine: "godot" });

    const callArgs = mockFetch.mock.calls[0] as [string, RequestInit];
    const headers = callArgs[1].headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer tok-abc123");
  });
});

describe("gatewayClient.listEngines", () => {
  beforeEach(() => {
    process.env["AGENT_GATEWAY_URL"] = "http://test-gateway:9999";
  });
  afterEach(() => vi.restoreAllMocks());

  it("returns engines on 200", async () => {
    const payload = { engines: [{ name: "godot", version: "4.3" }] };
    vi.stubGlobal("fetch", makeFetchMock(200, payload));

    const { listEngines } = await import("../src/gateway-client.js");
    const result = await listEngines();

    expect(result.engines).toHaveLength(1);
    expect(result.engines[0]?.name).toBe("godot");
  });
});

describe("gatewayClient.getCompositionManifest", () => {
  beforeEach(() => {
    process.env["AGENT_GATEWAY_URL"] = "http://test-gateway:9999";
  });
  afterEach(() => vi.restoreAllMocks());

  it("returns manifest on 200", async () => {
    const payload = {
      manifest: {
        project_id: "proj-1",
        vendor_id: "v-1",
        universe_id: "u-1",
        parent_chain: ["root"],
      },
    };
    vi.stubGlobal("fetch", makeFetchMock(200, payload));

    const { getCompositionManifest } = await import("../src/gateway-client.js");
    const result = await getCompositionManifest("proj-1");

    expect(result.manifest.vendor_id).toBe("v-1");
    expect(result.manifest.parent_chain).toEqual(["root"]);
  });
});
