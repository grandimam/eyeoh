// MCP: jove as a client of MCP servers, as Claude Code is. The creator lists
// servers in ~/.jovio/mcp.json, in the same shape as Claude Code's:
//
//   { "mcpServers": {
//       "stock": { "command": "npx", "args": ["-y", "some-stock-mcp"], "env": { "API_KEY": "…" } },
//       "voice": { "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer …" } }
//   } }
//
// jove connects to each when a task starts (again when the file changes),
// and their tools join jove's own in the agent's list, named
// mcp__<server>__<tool>. A capability jove doesn't build (stock footage, a
// voiceover, music, removing a background) is a server.

import fs from "node:fs"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

export interface ServerConfig {
  command?: string
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  url?: string
  headers?: Record<string, string>
}

export interface McpTool {
  server: string
  name: string
  agentName: string // as the agent knows it: mcp__server__tool
  description: string
  inputSchema: Record<string, unknown>
}

export interface ServerStatus {
  name: string
  state: "connected" | "failed"
  error?: string
  tools: Array<{ name: string; description: string }>
}

// A tool's result, as the server gave it (MCP content blocks).
export type McpContent = Array<
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | { type: "audio"; data: string; mimeType: string }
  | { type: "resource_link"; uri: string; name?: string; mimeType?: string }
  | { type: "resource"; resource: { uri: string; mimeType?: string; text?: string; blob?: string } }
>

const CONNECT_MS = 20_000
const CALL_MS = 180_000

// readConfig reads the servers from a config file ({} if there's none).
export function readConfig(file: string): Record<string, ServerConfig> {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { mcpServers?: Record<string, ServerConfig> }
    const servers = raw.mcpServers ?? {}
    return Object.fromEntries(Object.entries(servers).filter(([, c]) => c && (typeof c.command === "string" || typeof c.url === "string")))
  } catch {
    return {}
  }
}

const clean = (s: string) => s.replace(/[^a-zA-Z0-9_-]+/g, "_")

// agentName is a tool's name for the agent: unique, and in the characters
// (and length) a model's tool names allow.
export function agentName(server: string, tool: string): string {
  return `mcp__${clean(server)}__${clean(tool)}`.slice(0, 64)
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} took longer than ${Math.round(ms / 1000)} s`)), ms)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e: unknown) => (clearTimeout(t), reject(e instanceof Error ? e : new Error(String(e)))),
    )
  })
}

interface Connection {
  key: string // its config, to see when it changes
  client: Client | null
  status: ServerStatus
  tools: McpTool[]
}

export class McpHub {
  private readonly servers = new Map<string, Connection>()
  private seen = ""

  constructor(private readonly configFile: () => string) {}

  // refresh connects to the servers in the config, again for any whose
  // entry changed, and lets go of any taken out.
  async refresh(): Promise<void> {
    const config = readConfig(this.configFile())
    const now = JSON.stringify(config)
    if (now === this.seen && [...this.servers.values()].every((c) => c.status.state === "connected")) return
    this.seen = now
    for (const [name, c] of this.servers) {
      if (!config[name] || JSON.stringify(config[name]) !== c.key) {
        await c.client?.close().catch(() => {})
        this.servers.delete(name)
      }
    }
    await Promise.all(Object.entries(config).filter(([name]) => !this.servers.get(name) || this.servers.get(name)!.status.state === "failed").map(([name, cfg]) => this.connect(name, cfg)))
  }

  private async connect(name: string, cfg: ServerConfig): Promise<void> {
    const key = JSON.stringify(cfg)
    const client = new Client({ name: "jove-design", version: "1.0.0" })
    try {
      const transport = cfg.url
        ? new StreamableHTTPClientTransport(new URL(cfg.url), { requestInit: { headers: cfg.headers ?? {} } })
        : new StdioClientTransport({
            command: cfg.command!,
            args: cfg.args ?? [],
            // An app opened from Finder has a short PATH: add where npx,
            // node and uvx usually are.
            env: { ...getDefaultEnvironment(), PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? "/usr/bin:/bin"}`, ...(cfg.env ?? {}) },
            ...(cfg.cwd ? { cwd: cfg.cwd } : {}),
            stderr: "ignore",
          })
      await withTimeout(client.connect(transport), CONNECT_MS, `connecting to ${name}`)
      const listed = await withTimeout(client.listTools(), CONNECT_MS, `listing ${name}'s tools`)
      const tools = listed.tools.map((t) => ({ server: name, name: t.name, agentName: agentName(name, t.name), description: t.description ?? "", inputSchema: { type: "object", ...(t.inputSchema as Record<string, unknown>) } }))
      this.servers.set(name, { key, client, tools, status: { name, state: "connected", tools: tools.map((t) => ({ name: t.name, description: t.description })) } })
    } catch (e) {
      await client.close().catch(() => {})
      this.servers.set(name, { key, client: null, tools: [], status: { name, state: "failed", error: e instanceof Error ? e.message : String(e), tools: [] } })
    }
  }

  tools(): McpTool[] {
    return [...this.servers.values()].flatMap((c) => c.tools)
  }

  status(): ServerStatus[] {
    return [...this.servers.values()].map((c) => c.status)
  }

  // call runs a tool by its agent name, and gives back what it returned;
  // a tool's own error is thrown, with its words.
  async call(name: string, args: unknown): Promise<{ server: string; tool: string; content: McpContent }> {
    const t = this.tools().find((x) => x.agentName === name)
    if (!t) throw new Error(`there's no connected tool "${name}"`)
    const c = this.servers.get(t.server)
    if (!c?.client) throw new Error(`${t.server} isn't connected`)
    const res = await withTimeout(c.client.callTool({ name: t.name, arguments: (args && typeof args === "object" ? args : {}) as Record<string, unknown> }), CALL_MS, `${t.server}'s ${t.name}`)
    const content = (Array.isArray(res.content) ? res.content : []) as McpContent
    if (res.isError) throw new Error(content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n") || `${t.server}'s ${t.name} failed`)
    return { server: t.server, tool: t.name, content }
  }

  async close(): Promise<void> {
    await Promise.all([...this.servers.values()].map((c) => c.client?.close().catch(() => {})))
    this.servers.clear()
    this.seen = ""
  }
}
