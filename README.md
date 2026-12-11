# novaeden-mcp

> MCP server that exposes NovaEden game generation as tools for AI coding assistants (Claude Code, Cursor, Cline).

AI coding assistants connect to this server over the Model Context Protocol and commission game projects by calling its tools. The server is a thin client: every tool forwards the call to a **NovaEden API** (an HTTP gateway) and returns its answer.

Built on the official [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk) (MIT).

## Requirements

- Node.js 20 or newer.
- A running **NovaEden API** reachable over HTTP, plus a valid API token for it. The API is not part of this repository.

Without the API the server still starts and lists its tools, but:

- `generate_godot_project`, `generate_unity_project`, `generate_unreal_project` and `list_engines` return an error (`[gateway_unreachable] Cannot reach NovaEden gateway at ...`).
- `get_composition_manifest` returns a placeholder manifest (see below).

## Tools

| Tool | Description |
|------|-------------|
| `generate_godot_project` | Generate a Godot 4.x project from a prompt |
| `generate_unity_project` | Generate a Unity project from a prompt |
| `generate_unreal_project` | Generate an Unreal Engine project from a prompt |
| `list_engines` | List the engines the connected API supports, with their versions |
| `get_composition_manifest` | Return the composition manifest (vendor, universe, parent chain) for a project |

### `generate_*_project`

```ts
{
  prompt: string                 // required — natural-language description
  target_platforms?: string[]    // e.g. ["windows", "web"] — informational
}
```

Returns one text block with a summary, plus one text block per generated file.

### `get_composition_manifest`

```ts
{ project_id: string }
```

Returns:

```json
{
  "project_id": "...",
  "vendor_id": "...",
  "universe_id": "...",
  "parent_chain": ["..."]
}
```

When the API is unreachable or answers 404, the tool returns a placeholder instead: `vendor_id` `"novaeden-mvp"`, `universe_id` `"universe-0"` and an empty `parent_chain`. The current NovaEden API has no manifest endpoint, so today this tool always returns the placeholder.

## API contract

The server calls these endpoints on the API:

| Tool | Request | Expected answer |
|------|---------|-----------------|
| `generate_*_project` | `POST /v1/generate` with `{ prompt, engine, target_platforms }` (`engine` is `godot`, `unity` or `unreal`) | `{ "generated_files": { "<path>": "<content>" } }`; a `{ "files": [{ "path", "content" }] }` list is accepted too |
| `list_engines` | `GET /v1/engines` | any JSON; it is returned as is |
| `get_composition_manifest` | `GET /v1/manifests/<project_id>` | `{ "manifest": { project_id, vendor_id, universe_id, parent_chain } }` |

Every request carries `Authorization: Bearer <NOVAEDEN_API_TOKEN>` when the token is set. A 401 or 403 from the API is reported as `[auth_failed]`.

## Install and build

```bash
npm install
npm run build
```

This emits `dist/index.js`, the server entry point.

## Configuration

The server reads its settings from environment variables only; it does not load a `.env` file. Set them in your MCP client config (examples below) or in the shell that starts the server. `.env.example` lists them.

| Variable | Default | Purpose |
|---|---|---|
| `AGENT_GATEWAY_URL` | `http://localhost:8000` | Base URL of the NovaEden API |
| `NOVAEDEN_API_TOKEN` | _(unset)_ | Bearer token sent to the API. The NovaEden API rejects requests without a valid token |
| `HOST` | `127.0.0.1` | Listen address in HTTP mode (also `--host=`) |
| `PORT` | `3000` | Listen port in HTTP mode (also `--port=`) |
| `MCP_HTTP_AUTH_TOKEN` | _(unset)_ | HTTP mode: when set, `/mcp` requires `Authorization: Bearer <token>`. Required to listen on a non-loopback address |

### Claude Code

```bash
claude mcp add novaeden \
  -e AGENT_GATEWAY_URL=https://your-novaeden-api \
  -e NOVAEDEN_API_TOKEN=your-token \
  -- node /absolute/path/to/novaeden-mcp/dist/index.js
```

### Cursor (`~/.cursor/mcp.json`) and other clients

```json
{
  "mcpServers": {
    "novaeden": {
      "command": "node",
      "args": ["/absolute/path/to/novaeden-mcp/dist/index.js"],
      "env": {
        "AGENT_GATEWAY_URL": "https://your-novaeden-api",
        "NOVAEDEN_API_TOKEN": "your-token"
      }
    }
  }
}
```

For Cline, paste the same `mcpServers` block in its MCP server settings.

## Transports

| Mode | Use case | Command |
|------|----------|---------|
| `stdio` (default) | Local assistants that start the server as a subprocess | `node dist/index.js` |
| `http` | Hosted deployment — Streamable HTTP | `node dist/index.js --transport=http --port=3000` |

HTTP mode serves `POST /mcp` (MCP Streamable HTTP, stateless: one server instance per request) and `GET /health` (liveness). Point your MCP client to `http://your-host:3000/mcp`.

HTTP mode defaults are closed, because every call spends the server's API token:

- It listens on `127.0.0.1` unless `HOST` / `--host=` says otherwise.
- On loopback it only accepts loopback `Host` headers, which blocks DNS-rebinding requests from web pages.
- Listening on any other address requires `MCP_HTTP_AUTH_TOKEN`; without it the server refuses to start.
- Malformed JSON gets a `400` and bodies over 4 MB get a `413`; the server keeps running.

```bash
MCP_HTTP_AUTH_TOKEN=change-me node dist/index.js --transport=http --host=0.0.0.0 --port=3000
```

## Authentication

- **Toward the API:** the server sends `NOVAEDEN_API_TOKEN` as a Bearer token.
- **Toward its own callers:** in stdio mode none is needed: the server is a local subprocess of your assistant. In HTTP mode, set `MCP_HTTP_AUTH_TOKEN` and clients must send `Authorization: Bearer <token>`; without it, only loopback is allowed. Use HTTPS (for example, a reverse proxy) when the port leaves the machine.

## Test

```bash
npm test
```

Uses Vitest with mocked API calls; no network needed.

## Layout

```
src/
├── index.ts           stdio / http boot
├── http.ts            Streamable HTTP server and its safety checks
├── server.ts          McpServer and tool registration
├── gateway-client.ts  fetch wrapper for the NovaEden API
├── types.ts           shared types and error codes
└── tools/
    ├── generate.ts      godot / unity / unreal tools
    ├── list-engines.ts  list_engines
    └── manifest.ts      get_composition_manifest
tests/                 Vitest suites
```

## License

MIT — see [`LICENSE`](LICENSE).
