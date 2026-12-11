/**
 * Shared domain types for the NovaEden MCP Server.
 */

// ---------- Gateway API shapes ------------------------------------------------

export interface GeneratedFile {
  path: string;
  content: string;
}

export interface GenerateProjectResponse {
  files: GeneratedFile[];
}

export interface EngineInfo {
  name: string;
  version: string;
}

export interface ListEnginesResponse {
  engines: EngineInfo[];
}

export interface CompositionManifest {
  project_id: string;
  vendor_id: string;
  universe_id: string;
  parent_chain: string[];
}

export interface GetManifestResponse {
  manifest: CompositionManifest;
}

// ---------- Error codes -------------------------------------------------------

export type ToolErrorCode =
  | "gateway_unreachable"
  | "auth_failed"
  | "invalid_args"
  | "upstream_error"
  | "not_found";

export class ToolExecutionError extends Error {
  readonly code: ToolErrorCode;
  readonly statusCode?: number;

  constructor(code: ToolErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "ToolExecutionError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

// ---------- Transport --------------------------------------------------------

export type TransportMode = "stdio" | "http";
