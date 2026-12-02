// A stand-in for Claude Code's `claude --print` in stream-json, for tests:
// it reads the task from stdin, connects to the MCP servers in --mcp-config
// as Claude Code does, makes the tool calls FAKE_CLAUDE says, and prints
// stream-json events ending in a result. Its arguments go to FAKE_CLAUDE_ARGS.
import fs from "node:fs"
import readline from "node:readline"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

const args = process.argv.slice(2)
const arg = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
if (process.env.FAKE_CLAUDE_ARGS) fs.writeFileSync(process.env.FAKE_CLAUDE_ARGS, JSON.stringify(args))
const script = JSON.parse(process.env.FAKE_CLAUDE ?? "{}")
const say = (ev) => process.stdout.write(JSON.stringify(ev) + "\n")
const session = arg("--resume") ?? arg("--session-id") ?? "s-none"

const lines = readline.createInterface({ input: process.stdin })
const first = await new Promise((resolve) => lines.once("line", resolve))
const task = JSON.parse(first)
if (process.env.FAKE_CLAUDE_TASK) fs.writeFileSync(process.env.FAKE_CLAUDE_TASK, JSON.stringify(task))

if (script.fail) {
  say({ type: "result", subtype: "success", is_error: true, result: script.fail, session_id: session })
  process.exit(1)
}
if (script.gone && arg("--resume")) {
  process.stderr.write(`No conversation found with session ID: ${arg("--resume")}\n`)
  process.exit(1)
}
say({ type: "system", subtype: "init", session_id: session, tools: [] })
if (script.hang) await new Promise(() => {})

const config = JSON.parse(arg("--mcp-config"))
const [name, server] = Object.entries(config.mcpServers)[0]
const client = new Client({ name: "fake-claude", version: "1" })
await client.connect(new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.headers } }))
const { tools } = await client.listTools()
say({ type: "assistant", session_id: session, message: { role: "assistant", content: [{ type: "text", text: `I have ${tools.length} tools from ${name}.` }] } })
for (const [i, c] of (script.calls ?? []).entries()) {
  say({ type: "assistant", session_id: session, message: { role: "assistant", content: [{ type: "tool_use", id: `t${i}`, name: `mcp__${name}__${c.name}`, input: c.input }] } })
  const r = await client.callTool({ name: c.name, arguments: c.input })
  say({ type: "user", session_id: session, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`, content: r.content, is_error: !!r.isError }] } })
}
await client.close()
say({ type: "result", subtype: "success", is_error: false, result: script.reply ?? "Done.", total_cost_usd: 0.02, session_id: session })
