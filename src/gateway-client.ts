/**
 * Thin fetch wrapper for the NovaEden FastAPI gateway.
 *
 * All requests are authenticated via Bearer token (NOVAEDEN_API_TOKEN).
 * Errors are surfaced as ToolExecutionError so tool handlers can map them
 * cleanly to MCP content blocks.
 */

import {
  type CompositionManifest,
  type EngineInfo,
  type GeneratedFile,
  ToolExecutionError,
} from "./types.js";

// ---------- Config ------------------------------------------------------------

const DEFAULT_GATEWAY_URL = "http://localhost:8000";

function getGatewayUrl(): string {
  return (process.env["AGENT_GATEWAY_URL"] ?? DEFAULT_GATEWAY_URL).replace(
    /\/$/,
    "",
  );
}

// Error text reaches the MCP client: drop credentials and query from the URL.
function displayUrl(url: string): string {
  try {
    const u = new URL(url);
    u.username = "";
    u.password = "";
    u.search = "";
    return u.toString();
  } catch {
    return "the configured AGENT_GATEWAY_URL";
  }
}

function getApiToken(): string | undefined {
  return process.env["NOVAEDEN_API_TOKEN"];
}

// ---------- HTTP helpers ------------------------------------------------------

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const token = getApiToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

async function request<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  const url = `${getGatewayUrl()}${path}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: buildHeaders(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    // Network-level failure (ECONNREFUSED, DNS, etc.)
    const msg = err instanceof Error ? err.message : String(err);
    throw new ToolExecutionError(
      "gateway_unreachable",
      `Cannot reach NovaEden gateway at ${displayUrl(url)}: ${msg}`,
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new ToolExecutionError(
      "auth_failed",
      `Gateway returned ${response.status}. Check NOVAEDEN_API_TOKEN.`,
      response.status,
    );
  }

  if (!response.ok) {
    let detail = "";
    try {
      const text = await response.text();
      detail = text.slice(0, 512);
    } catch {
      // ignore
    }
    throw new ToolExecutionError(
      "upstream_error",
      `Gateway error ${response.status}: ${detail}`,
      response.status,
    );
  }

  return (await response.json()) as T;
}

// ---------- Public API --------------------------------------------------------

export interface GatewayGenerateRequest {
  prompt: string;
  engine: "godot" | "unity" | "unreal";
  target_platforms?: string[];
}

export interface GatewayGenerateResponse {
  files: GeneratedFile[];
}

export async function generateProject(
  req: GatewayGenerateRequest,
): Promise<GatewayGenerateResponse> {
  // The NovaEden API answers { generated_files: { path: content } }; a list of
  // { path, content } under `files` is accepted too.
  const raw = await request<{
    files?: GeneratedFile[];
    generated_files?: Record<string, string>;
  }>("POST", "/v1/generate", req);
  const files =
    raw.files ??
    Object.entries(raw.generated_files ?? {}).map(([path, content]) => ({
      path,
      content,
    }));
  return { files };
}

export interface GatewayListEnginesResponse {
  engines: EngineInfo[];
}

export async function listEngines(): Promise<GatewayListEnginesResponse> {
  return request<GatewayListEnginesResponse>("GET", "/v1/engines");
}

export async function getCompositionManifest(
  projectId: string,
): Promise<{ manifest: CompositionManifest }> {
  return request<{ manifest: CompositionManifest }>(
    "GET",
    `/v1/manifests/${encodeURIComponent(projectId)}`,
  );
}
