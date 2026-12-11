/**
 * Streamable HTTP transport for hosted deployments.
 *
 *   POST /mcp    — MCP Streamable HTTP, stateless: one McpServer per request.
 *   GET  /health — liveness probe.
 *
 * Every tool call spends the server's NovaEden API token, so the defaults are
 * closed: the server binds to 127.0.0.1, on loopback it only accepts loopback
 * Host headers (DNS rebinding), MCP_HTTP_AUTH_TOKEN makes /mcp require
 * `Authorization: Bearer <token>`, and listening on any other address without
 * that token is refused.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import http from "node:http";

import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { SERVER_NAME, SERVER_VERSION, createServer } from "./server.js";

export const MAX_BODY_BYTES = 4 * 1024 * 1024;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const LOOPBACK_HOST_HEADERS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export interface HttpOptions {
  host: string;
  port: number;
  authToken?: string;
}

/** Returns why the options are unsafe, or undefined when they are fine. */
export function checkHttpOptions(opts: HttpOptions): string | undefined {
  if (!LOOPBACK_HOSTS.has(opts.host) && !opts.authToken) {
    return (
      `refusing to listen on ${opts.host} without MCP_HTTP_AUTH_TOKEN: ` +
      "anyone who reaches the port could use this server's NovaEden API token."
    );
  }
  return undefined;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly rpcCode: number,
    message: string,
  ) {
    super(message);
  }
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function isAuthorized(req: http.IncomingMessage, token: string): boolean {
  const header = req.headers.authorization ?? "";
  const given = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  return timingSafeEqual(sha256(given), sha256(token));
}

function hostName(req: http.IncomingMessage): string {
  return (req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      if (tooLarge) return; // keep draining, stop buffering
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        reject(new HttpError(413, -32600, "Request body too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) return;
      const raw = Buffer.concat(chunks).toString("utf-8");
      if (!raw.trim()) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, -32700, "Parse error"));
      }
    });
    req.on("error", reject);
  });
}

function sendError(res: http.ServerResponse, err: HttpError): void {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (err.status === 401) headers["WWW-Authenticate"] = "Bearer";
  if (err.status === 413) headers["Connection"] = "close";
  res.writeHead(err.status, headers);
  res.end(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: err.rpcCode, message: err.message },
      id: null,
    }),
  );
}

export function createHttpServer(opts: HttpOptions): http.Server {
  const loopback = LOOPBACK_HOSTS.has(opts.host);

  return http.createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, server: SERVER_NAME, version: SERVER_VERSION }));
        return;
      }

      if (req.url !== "/mcp" && req.url !== "/mcp/") {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not Found. Use POST /mcp for MCP or GET /health for liveness.\n");
        return;
      }

      if (loopback && !LOOPBACK_HOST_HEADERS.has(hostName(req))) {
        throw new HttpError(403, -32000, "Invalid Host header");
      }
      if (opts.authToken && !isAuthorized(req, opts.authToken)) {
        throw new HttpError(401, -32001, "Unauthorized");
      }

      const body = req.method === "POST" ? await readJsonBody(req) : undefined;

      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      const server = createServer();
      transport.onclose = () => {
        server.close().catch(() => {/* ignore */});
      };
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      const known = err instanceof HttpError;
      if (!known) {
        process.stderr.write(
          `[${SERVER_NAME}] request failed: ${err instanceof Error ? err.stack : String(err)}\n`,
        );
      }
      if (res.headersSent) {
        res.end();
        return;
      }
      sendError(res, known ? err : new HttpError(500, -32603, "Internal error"));
    }
  });
}
