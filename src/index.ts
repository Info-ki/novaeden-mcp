#!/usr/bin/env node
/**
 * NovaEden MCP Server
 *
 * Entry point supporting two transport modes:
 *
 *   stdio  (default) — used by local AI coding assistants (Claude Code,
 *                      Cursor, Cline). The server is spawned as a subprocess;
 *                      stdin/stdout carry JSON-RPC frames.
 *
 *   http   — Streamable HTTP (MCP spec §4.2). Suitable for hosted/cloud
 *            deployments. Each POST /mcp request gets its own McpServer
 *            instance in stateless mode; sessions can be added by switching
 *            to stateful sessionIdGenerator mode.
 *
 * Usage:
 *   node dist/index.js                          # stdio (default)
 *   node dist/index.js --transport=stdio        # explicit stdio
 *   node dist/index.js --transport=http         # HTTP on PORT (default 3000)
 *   node dist/index.js --transport=http --port=8080
 */

import { createServer } from "./server.js";
import { SERVER_NAME, SERVER_VERSION } from "./server.js";

// ---------- CLI arg parsing (no external deps) --------------------------------

function parseArgs(argv: string[]): { transport: "stdio" | "http"; port: number } {
  let transport: "stdio" | "http" = "stdio";
  let port = Number(process.env["PORT"] ?? 3000);

  for (const arg of argv.slice(2)) {
    if (arg.startsWith("--transport=")) {
      const val = arg.slice("--transport=".length);
      if (val !== "stdio" && val !== "http") {
        process.stderr.write(`[${SERVER_NAME}] unknown transport "${val}". Use stdio or http.\n`);
        process.exit(1);
      }
      transport = val;
    } else if (arg.startsWith("--port=")) {
      port = parseInt(arg.slice("--port=".length), 10);
      if (isNaN(port)) {
        process.stderr.write(`[${SERVER_NAME}] invalid port.\n`);
        process.exit(1);
      }
    }
  }

  return { transport, port };
}

// ---------- stdio boot --------------------------------------------------------

async function bootStdio(): Promise<void> {
  // Lazy import: keeps HTTP deps out of stdio path entirely.
  const { StdioServerTransport } = await import(
    "@modelcontextprotocol/sdk/server/stdio.js"
  );

  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);

  process.stderr.write(
    `[${SERVER_NAME}@${SERVER_VERSION}] connected via stdio. ` +
    `gateway=${process.env["AGENT_GATEWAY_URL"] ?? "http://localhost:8000 (default)"}\n`,
  );
}

// ---------- HTTP+Streamable boot ----------------------------------------------
//
// Design decisions:
//   • Stateless mode (sessionIdGenerator: undefined) — easiest to scale
//     horizontally; each request is fully self-contained.
//   • One McpServer per request — the SDK's McpServer is not re-entrant
//     across concurrent HTTP requests in stateful mode. Stateless + fresh
//     instance per request is the safest pattern for MVP.
//   • POST /mcp only — the Streamable HTTP transport handles both the
//     regular JSON response and the SSE upgrade transparently.
//   • GET /health — liveness probe for container orchestration.

async function bootHttp(port: number): Promise<void> {
  const http = await import("node:http");
  const { StreamableHTTPServerTransport } = await import(
    "@modelcontextprotocol/sdk/server/streamableHttp.js"
  );

  const httpServer = http.createServer(async (req, res) => {
    // Liveness probe
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, server: SERVER_NAME, version: SERVER_VERSION }));
      return;
    }

    // MCP endpoint
    if (req.url === "/mcp" || req.url === "/mcp/") {
      // Stateless — no sessionIdGenerator → every request is independent.
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });

      const server = createServer();

      // Wire cleanup: when transport closes, close the server too.
      transport.onclose = () => {
        server.close().catch(() => {/* ignore */});
      };

      // Read body for POST (required by StreamableHTTPServerTransport)
      let body: unknown = undefined;
      if (req.method === "POST") {
        body = await readJsonBody(req);
      }

      await server.connect(transport);
      await transport.handleRequest(req, res, body);
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found. Use POST /mcp for MCP or GET /health for liveness.\n");
  });

  httpServer.listen(port, () => {
    process.stderr.write(
      `[${SERVER_NAME}@${SERVER_VERSION}] HTTP transport listening on port ${port}. ` +
      `gateway=${process.env["AGENT_GATEWAY_URL"] ?? "http://localhost:8000 (default)"}\n`,
    );
  });

  // Graceful shutdown
  const shutdown = () => {
    process.stderr.write(`[${SERVER_NAME}] shutting down HTTP server…\n`);
    httpServer.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

// ---------- Body reader -------------------------------------------------------

function readJsonBody(req: import("node:http").IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf-8");
      if (!raw.trim()) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

// ---------- Main --------------------------------------------------------------

async function main(): Promise<void> {
  const { transport, port } = parseArgs(process.argv);

  if (transport === "http") {
    await bootHttp(port);
  } else {
    await bootStdio();
  }
}

main().catch((err) => {
  process.stderr.write(`[${SERVER_NAME}] fatal: ${err?.stack ?? err}\n`);
  process.exit(1);
});
