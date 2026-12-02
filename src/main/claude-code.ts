// Claude Code as jove's engine: the creator's own Claude Code, with their own
// login (which jove design never reads), does the thinking; jove design's
// tools are its only tools, served from this process over MCP on loopback.
// It's how jove's runners use an agent, for live work: Claude Code runs the
// loop, each tool call edits the open project's drafts, and the creator sees
// every change as it's made (and undoes the whole task in one step).
//
// Claude Code runs restricted: none of its own tools (no shell, no files, no
// web), none of the creator's settings files or hooks, no MCP servers but
// jove design's, and anything that would need permission refused.
import { spawn } from "node:child_process"
import { randomBytes, randomUUID } from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import readline from "node:readline"
import type Anthropic from "@anthropic-ai/sdk"
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js"

// The MCP server's name: Claude Code calls its tools mcp__jove__<tool>.
export const SERVER = "jove"

// What a tool gives back, as MCP has it: text, and pictures (base64).
export type ToolContent = Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }>
export type CallTool = (name: string, input: unknown) => Promise<{ content: ToolContent; isError?: boolean }>

// toolContent is a tool's result (as the Messages API has it) for MCP.
export function toolContent(c: Anthropic.ToolResultBlockParam["content"]): ToolContent {
  if (c === undefined) return [{ type: "text", text: "Done." }]
  if (typeof c === "string") return [{ type: "text", text: c }]
  return c.map((b) =>
    b.type === "image" && b.source.type === "base64" ? { type: "image" as const, data: b.source.data, mimeType: b.source.media_type } : { type: "text" as const, text: b.type === "text" ? b.text : `[${b.type}]` },
  )
}

// serveTools serves tools over MCP (streamable HTTP, stateless) on loopback,
// to whoever holds the token: one Claude Code run.
export async function serveTools(tools: Anthropic.Tool[], call: CallTool): Promise<{ url: string; token: string; close: () => Promise<void> }> {
  const token = randomBytes(24).toString("hex")
  const server = http.createServer((req, res) => {
    void (async () => {
      if (req.headers.authorization !== `Bearer ${token}`) {
        res.writeHead(401).end()
        return
      }
      if (req.method !== "POST" || !req.url?.startsWith("/mcp")) {
        res.writeHead(405, { allow: "POST" }).end()
        return
      }
      const chunks: Buffer[] = []
      for await (const ch of req) chunks.push(ch as Buffer)
      let body: unknown
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "null")
      } catch {
        res.writeHead(400).end()
        return
      }
      // Stateless: a server and a transport for each request.
      const mcp = new Server({ name: "jove-design", version: "1.0.0" }, { capabilities: { tools: {} } })
      mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: tools.map((t) => ({ name: t.name, description: t.description ?? "", inputSchema: t.input_schema as { type: "object"; [k: string]: unknown } })),
      }))
      mcp.setRequestHandler(CallToolRequestSchema, async (r) => {
        try {
          return await call(r.params.name, r.params.arguments ?? {})
        } catch (e) {
          return { content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }], isError: true }
        }
      })
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
      res.on("close", () => {
        void transport.close()
        void mcp.close()
      })
      await mcp.connect(transport)
      await transport.handleRequest(req, res, body)
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => resolve())
  })
  const port = (server.address() as { port: number }).port
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    token,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

export interface ClaudeRun {
  system: string
  content: Anthropic.ContentBlockParam[] // the creator's message: text, and pictures
  tools: Anthropic.Tool[]
  call: CallTool
  cwd: string // where its sessions are kept (the project's folder)
  signal: AbortSignal
  model?: string // an alias (opus, sonnet) or a model's name; none is Claude Code's own default
  resume?: string // a session to carry on, for a chat
  persist?: boolean // keep the session, to resume (a chat's; a plan's isn't)
  onStep?: (step: string) => void // what it's doing, as it does it
}

export interface ClaudeOutcome {
  reply: string
  session: string | null
  costUsd: number | null
}

// runClaude runs one task through Claude Code (`bin`: the command, and any
// arguments before its own) with jove design's tools, and gives back what it
// said at the end.
export async function runClaude(run: ClaudeRun, bin: string[], env: NodeJS.ProcessEnv = process.env): Promise<ClaudeOutcome> {
  run.signal.throwIfAborted()
  const served = await serveTools(run.tools, run.call)
  try {
    const config = JSON.stringify({ mcpServers: { [SERVER]: { type: "http", url: served.url, headers: { Authorization: `Bearer ${served.token}` } } } })
    const args = [
      ...bin.slice(1),
      "--print",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      "--restricted",
      "--tools",
      "",
      "--strict-mcp-config",
      "--mcp-config",
      config,
      "--allowedTools",
      `mcp__${SERVER}`,
      "--permission-mode",
      "dontAsk",
      "--permission-prompts",
      "none",
      "--system-prompt",
      run.system,
      ...(run.model ? ["--model", run.model] : []),
      ...(run.resume ? ["--resume", run.resume] : run.persist === false ? ["--no-session-persistence"] : ["--session-id", randomUUID()]),
    ]
    // A tool that waits for the creator (ask_creator) may take a while.
    const child = spawn(bin[0]!, args, { cwd: run.cwd, env: { ...env, MCP_TOOL_TIMEOUT: "1800000", MCP_TIMEOUT: "30000" }, stdio: ["pipe", "pipe", "pipe"] })
    const stop = () => child.kill("SIGTERM")
    run.signal.addEventListener("abort", stop, { once: true })
    let stderr = ""
    child.stderr.on("data", (d: Buffer) => (stderr = (stderr + d.toString("utf8")).slice(-4000)))
    const spawned = new Promise<void>((resolve, reject) => {
      child.once("spawn", () => resolve())
      child.once("error", (e) => reject((e as NodeJS.ErrnoException).code === "ENOENT" ? new Error("Claude Code isn't installed on this Mac (claude.com/claude-code)") : e))
    })
    await spawned
    child.stdin.end(JSON.stringify({ type: "user", message: { role: "user", content: run.content } }) + "\n")
    let session: string | null = run.resume ?? null
    let result: { text: string; error: boolean; cost: number | null } | null = null
    const lines = readline.createInterface({ input: child.stdout })
    lines.on("line", (line) => {
      let ev: Record<string, unknown>
      try {
        ev = JSON.parse(line) as Record<string, unknown>
      } catch {
        return
      }
      if (typeof ev.session_id === "string") session = ev.session_id
      if (ev.type === "assistant") {
        const content = ((ev.message as { content?: unknown[] } | undefined)?.content ?? []) as Array<{ type?: string; name?: string }>
        if (content.some((b) => b.type === "thinking" || b.type === "text")) run.onStep?.("thinking")
      } else if (ev.type === "result") {
        const text = typeof ev.result === "string" ? ev.result : ""
        const error = ev.is_error === true || (typeof ev.subtype === "string" && ev.subtype !== "success")
        result = { text: error && !text ? String(ev.subtype ?? "it stopped") : text, error, cost: typeof ev.total_cost_usd === "number" ? ev.total_cost_usd : null }
      }
    })
    const code = await new Promise<number | null>((resolve) => child.once("close", (c) => resolve(c)))
    run.signal.removeEventListener("abort", stop)
    run.signal.throwIfAborted()
    const done = result as { text: string; error: boolean; cost: number | null } | null
    if (!done) throw new Error(claudeTrouble(stderr) ?? `Claude Code stopped (${code ?? "killed"}) without an answer${stderr.trim() ? `: ${stderr.trim().split("\n").at(-1)}` : ""}`)
    if (done.error) throw new Error(claudeTrouble(done.text) ?? `Claude Code: ${done.text}`)
    return { reply: done.text.trim(), session, costUsd: done.cost }
  } finally {
    await served.close()
  }
}

// claudeTrouble says plainly what's wrong, for the common cases.
export function claudeTrouble(text: string): string | null {
  if (/not logged in|please run \/login|invalid api key|authentication|oauth token/i.test(text)) return "Claude Code isn't signed in: run `claude` in a terminal once and sign in"
  if (/no conversation found|session .* not found/i.test(text)) return "the earlier conversation is gone"
  if (/usage limit|rate limit|limit reached/i.test(text)) return `Claude Code: ${text.trim().split("\n")[0]}`
  return null
}

// findClaude finds the claude command: CLAUDE_BIN, then the PATH, then where
// Claude Code installs itself (an app started from the Finder doesn't get
// the shell's PATH).
export function findClaude(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.CLAUDE_BIN && fs.existsSync(env.CLAUDE_BIN)) return env.CLAUDE_BIN
  const home = os.homedir()
  const dirs = [...(env.PATH ?? "").split(path.delimiter).filter(Boolean), path.join(home, ".local", "bin"), path.join(home, ".claude", "local"), "/opt/homebrew/bin", "/usr/local/bin"]
  for (const d of dirs) {
    const f = path.join(d, "claude")
    try {
      fs.accessSync(f, fs.constants.X_OK)
      return f
    } catch {
      // not here
    }
  }
  return null
}
