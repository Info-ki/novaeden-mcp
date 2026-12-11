/**
 * Tests for the Streamable HTTP transport (src/http.ts).
 *
 * Requests go through node:http so the Host header can be set freely.
 */

import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import {
  MAX_BODY_BYTES,
  checkHttpOptions,
  createHttpServer,
} from "../src/http.js";

const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "test", version: "0" },
  },
});

const MCP_HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
};

let server: Server | undefined;

afterEach(async () => {
  const s = server;
  server = undefined;
  if (s) await new Promise<void>((resolve) => s.close(() => resolve()));
});

async function start(authToken?: string): Promise<number> {
  const s = createHttpServer({ host: "127.0.0.1", port: 0, authToken });
  server = s;
  await new Promise<void>((resolve) => s.listen(0, "127.0.0.1", resolve));
  return (s.address() as AddressInfo).port;
}

function send(
  port: number,
  method: string,
  path: string,
  body?: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port, method, path, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf-8"),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

describe("http transport", () => {
  it("answers malformed JSON with 400 and keeps serving", async () => {
    const port = await start();

    const res = await send(port, "POST", "/mcp", "{broken", MCP_HEADERS);

    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error.code).toBe(-32700);
    expect((await send(port, "GET", "/health")).status).toBe(200);
  });

  it("rejects a body over the size limit with 413", async () => {
    const port = await start();

    const res = await send(
      port,
      "POST",
      "/mcp",
      "x".repeat(MAX_BODY_BYTES + 1),
      MCP_HEADERS,
    );

    expect(res.status).toBe(413);
    expect((await send(port, "GET", "/health")).status).toBe(200);
  });

  it("rejects a non-loopback Host header with 403 (DNS rebinding)", async () => {
    const port = await start();

    const res = await send(port, "POST", "/mcp", INITIALIZE, {
      ...MCP_HEADERS,
      Host: `attacker.example:${port}`,
    });

    expect(res.status).toBe(403);
  });

  it("serves initialize without a token when none is configured", async () => {
    const port = await start();

    const res = await send(port, "POST", "/mcp", INITIALIZE, MCP_HEADERS);

    expect(res.status).toBe(200);
  });

  it("requires the bearer token when MCP_HTTP_AUTH_TOKEN is set", async () => {
    const port = await start("secret-123");

    const missing = await send(port, "POST", "/mcp", INITIALIZE, MCP_HEADERS);
    const wrong = await send(port, "POST", "/mcp", INITIALIZE, {
      ...MCP_HEADERS,
      Authorization: "Bearer nope",
    });
    const right = await send(port, "POST", "/mcp", INITIALIZE, {
      ...MCP_HEADERS,
      Authorization: "Bearer secret-123",
    });

    expect(missing.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(right.status).toBe(200);
  });
});

describe("checkHttpOptions", () => {
  it("refuses a non-loopback address without a token", () => {
    expect(checkHttpOptions({ host: "0.0.0.0", port: 3000 })).toMatch(
      /MCP_HTTP_AUTH_TOKEN/,
    );
  });

  it("accepts a non-loopback address with a token", () => {
    expect(
      checkHttpOptions({ host: "0.0.0.0", port: 3000, authToken: "t" }),
    ).toBeUndefined();
  });

  it("accepts loopback without a token", () => {
    expect(checkHttpOptions({ host: "127.0.0.1", port: 3000 })).toBeUndefined();
  });
});
