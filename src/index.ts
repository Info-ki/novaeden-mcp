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
 *   http   — Streamable HTTP (MCP spec §4.2) for hosted deployments; see
 *            src/http.ts for the endpoints and the safety defaults.
 *
 * Usage:
 *   node dist/index.js                          # stdio (default)
 *   node dist/index.js --transport=stdio        # explicit stdio
 *   node dist/index.js --transport=http         # HTTP on 127.0.0.1:PORT (default 3000)
 *   node dist/index.js --transport=http --host=0.0.0.0 --port=8080   # needs MCP_HTTP_AUTH_TOKEN
 */

import { createServer } from "./server.js";
import { SERVER_NAME, SERVER_VERSION } from "./server.js";

// ---------- CLI arg parsing (no external deps) --------------------------------

function parseArgs(argv: string[]): {
  transport: "stdio" | "http";
  host: string;
  port: number;
} {
  let transport: "stdio" | "http" = "stdio";
  let host = process.env["HOST"] || "127.0.0.1";
  let port = Number(process.env["PORT"] ?? 3000);

  for (const arg of argv.slice(2)) {
    if (arg.startsWith("--transport=")) {
      const val = arg.slice("--transport=".length);
      if (val !== "stdio" && val !== "http") {
        process.stderr.write(`[${SERVER_NAME}] unknown transport "${val}". Use stdio or http.\n`);
        process.exit(1);
      }
      transport = val;
    } else if (arg.startsWith("--host=")) {
      host = arg.slice("--host=".length);
    } else if (arg.startsWith("--port=")) {
      port = parseInt(arg.slice("--port=".length), 10);
      if (isNaN(port)) {
        process.stderr.write(`[${SERVER_NAME}] invalid port.\n`);
        process.exit(1);
      }
    }
  }

  return { transport, host, port };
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
// Stateless Streamable HTTP: one McpServer per request (see src/http.ts).

async function bootHttp(host: string, port: number): Promise<void> {
  // Lazy import: keeps HTTP code out of the stdio path entirely.
  const { checkHttpOptions, createHttpServer } = await import("./http.js");

  const opts = {
    host,
    port,
    authToken: process.env["MCP_HTTP_AUTH_TOKEN"] || undefined,
  };
  const problem = checkHttpOptions(opts);
  if (problem) {
    process.stderr.write(`[${SERVER_NAME}] ${problem}\n`);
    process.exit(1);
  }

  const httpServer = createHttpServer(opts);
  httpServer.listen(port, host, () => {
    process.stderr.write(
      `[${SERVER_NAME}@${SERVER_VERSION}] HTTP transport listening on ${host}:${port}` +
      `${opts.authToken ? " (bearer auth on)" : ""}. ` +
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

// ---------- Main --------------------------------------------------------------

async function main(): Promise<void> {
  const { transport, host, port } = parseArgs(process.argv);

  if (transport === "http") {
    await bootHttp(host, port);
  } else {
    await bootStdio();
  }
}

main().catch((err) => {
  process.stderr.write(`[${SERVER_NAME}] fatal: ${err?.stack ?? err}\n`);
  process.exit(1);
});
