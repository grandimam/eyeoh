// jove's work through Claude Code, with a stand-in for the claude command:
// the tool server, the flags it's run with, the edits its tool calls make,
// a chat carried on, a plan, and what goes wrong said plainly.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { videoBoardFor, type Source, type VideoBoard } from "../shared/project"
import { Assistant, type AskHooks, type BoardContext, type SavedConversation } from "./ai"
import { findClaude, serveTools } from "./claude-code"

const FAKE = path.join(__dirname, "fixtures", "fake-claude.mjs")
const source: Source = { id: "s", file: "/tmp/demo.mov", durationMs: 6000, width: 1920, height: 1080, fps: 30, hasAudio: true }
const words = [
  { text: "So", startMs: 100, endMs: 300 },
  { text: "um", startMs: 400, endMs: 600 },
  { text: "this", startMs: 700, endMs: 900 },
]
const index = { transcript: "done" as const, words, shots: [{ startMs: 0, endMs: 6000 }], silences: [], loudnessLufs: -19.2 }
const ctx = (): BoardContext => ({ board: videoBoardFor("b1", "demo", source), recording: { source, index }, selection: null, playheadMs: null, takenIds: ["b1"], takenNames: ["demo"], pages: [{ id: "p1", name: "demo" }], page: "p1" })
const hooks = (over: Partial<AskHooks> = {}) => {
  const steps: string[] = []
  const drafts: unknown[] = []
  const h: AskHooks = { step: (s) => steps.push(s), draft: (b) => drafts.push(b), lookAt: async () => "SlBFRw==", signal: new AbortController().signal, ...over }
  return { h, steps, drafts }
}

describe("Claude Code as jove's engine", () => {
  let dir: string
  let argsFile: string
  let taskFile: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "jove-claude-"))
    argsFile = path.join(dir, "args.json")
    taskFile = path.join(dir, "task.json")
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))
  const engine = (script: unknown) => ({ bin: [process.execPath, FAKE], cwd: () => dir, env: { ...process.env, FAKE_CLAUDE: JSON.stringify(script), FAKE_CLAUDE_ARGS: argsFile, FAKE_CLAUDE_TASK: taskFile } })
  const args = () => JSON.parse(fs.readFileSync(argsFile, "utf8")) as string[]
  const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1]

  it("serves tools over MCP on loopback, only to the token's holder", async () => {
    const served = await serveTools([{ name: "hello", description: "says hello", input_schema: { type: "object", properties: { who: { type: "string" } } } }], async (name, input) => ({ content: [{ type: "text", text: `${name}: hi ${(input as { who: string }).who}` }] }))
    try {
      expect(served.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
      const denied = await fetch(served.url, { method: "POST", body: "{}", headers: { "content-type": "application/json" } })
      expect(denied.status).toBe(401)
      const client = new Client({ name: "t", version: "1" })
      await client.connect(new StreamableHTTPClientTransport(new URL(served.url), { requestInit: { headers: { Authorization: `Bearer ${served.token}` } } }))
      expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["hello"])
      const r = await client.callTool({ name: "hello", arguments: { who: "jove" } })
      expect(r.content).toEqual([{ type: "text", text: "hello: hi jove" }])
      await client.close()
    } finally {
      await served.close()
    }
  })

  it("runs a task: restricted, jove design's tools only; its tool calls edit the drafts live", async () => {
    let kept: SavedConversation | null = null
    const { h, steps, drafts } = hooks({ saveChat: (c) => (kept = c) })
    const a = new Assistant(null, "", engine({ calls: [{ name: "cut_words", input: { spans: [{ first: 1, last: 1 }] } }, { name: "set_captions", input: { on: true } }, { name: "explode", input: {} }], reply: "I cut the um and turned captions on." }))
    const r = await a.ask("tighten it, with captions", ctx(), h, "c1")
    const v = r.boards.find((b): b is VideoBoard => b.kind === "video")!
    expect(v.clips.map((c) => [c.inMs, c.outMs])).toEqual([[0, 350], [650, 6000]])
    expect(v.captions.enabled).toBe(true)
    expect(r.actions).toEqual(["cut 1 word", "turned captions on"])
    expect(r.reply).toBe("I cut the um and turned captions on.")
    expect(r.costUsd).toBeCloseTo(0.02)
    expect(drafts).toHaveLength(2) // each change shown as it's made
    expect(steps).toContain("turned captions on")
    expect(r.checkpoints).toHaveLength(2)
    // How Claude Code was run: none of its own tools, no settings or other servers, nothing that asks.
    const a1 = args()
    expect(a1).toEqual(expect.arrayContaining(["--print", "--restricted", "--strict-mcp-config", "--input-format", "stream-json", "--output-format", "stream-json"]))
    expect(after(a1, "--tools")).toBe("")
    expect(after(a1, "--allowedTools")).toBe("mcp__jove")
    expect(after(a1, "--permission-mode")).toBe("dontAsk")
    expect(after(a1, "--permission-prompts")).toBe("none")
    expect(after(a1, "--system-prompt")).toContain("mcp__jove__")
    expect(JSON.parse(after(a1, "--mcp-config")!).mcpServers.jove.type).toBe("http")
    // The task, as the API's loop sends it: the recording, the project, the request.
    const task = JSON.parse(fs.readFileSync(taskFile, "utf8")) as { message: { content: Array<{ type: string; text?: string; cache_control?: unknown }> } }
    expect(task.message.content[0]!.text).toContain("1 400–600 um")
    expect(task.message.content.at(-1)!.text).toContain("The task: tighten it, with captions")
    expect(task.message.content.some((b) => b.cache_control)).toBe(false)
    // The chat's session, kept to carry on.
    const session = after(a1, "--session-id")!
    expect(kept!.claude).toBe(session)

    // The same chat carries on in that session; a new Assistant reads it back.
    const again = new Assistant(null, "", engine({ calls: [], reply: "Still here." }))
    await again.ask("and now?", ctx(), hooks({ loadChat: () => JSON.parse(JSON.stringify(kept)) }).h, "c1")
    expect(after(args(), "--resume")).toBe(session)
    const second = JSON.parse(fs.readFileSync(taskFile, "utf8")) as { message: { content: Array<{ text?: string }> } }
    expect(second.message.content.some((b) => b.text?.includes("1 400–600 um"))).toBe(false) // already told
  })

  it("sends what the checks find back into its session when it's done", async () => {
    let n = 0
    const check = async () => (n++ === 0 ? [{ check: "loudness", severity: "error" as const, board: "demo", message: "too quiet", fix: "set its loudness to -14 (set_audio)" }] : [])
    const a = new Assistant(null, "", engine({ calls: [{ name: "set_captions", input: { on: true } }], reply: "Done." }))
    const r = await a.ask("captions", ctx(), hooks({ check }).h, "c3")
    const first = after(args(), "--resume")
    expect(first).toBeTruthy() // the second run carried on the first's session
    const task = JSON.parse(fs.readFileSync(taskFile, "utf8")) as { message: { content: Array<{ text?: string }> } }
    expect(task.message.content[0]!.text).toContain('error (loudness) "demo": too quiet → set its loudness to -14 (set_audio)')
    expect(r.checks).toEqual([])
  })

  it("starts the chat afresh when Claude Code has lost its session", async () => {
    const a = new Assistant(null, "", engine({ gone: true, calls: [], reply: "Fresh." }))
    const r = await a.ask("hi", ctx(), hooks({ loadChat: () => ({ messages: [], told: [], claude: "old-session" }) }).h, "c2")
    expect(r.reply).toBe("Fresh.")
    expect(args()).not.toContain("--resume")
  })

  it("plans a production with its one tool, keeping nothing", async () => {
    const plan = { note: "Two pieces.", items: [{ kind: "main", title: "The video", detail: "the full cut", request: "cut the pauses" }, { kind: "short", title: "A Short", detail: "the best minute", request: "a vertical cut" }] }
    const a = new Assistant(null, "", engine({ calls: [{ name: "propose_plan", input: plan }], reply: "" }))
    const r = await a.propose("this week's video and a Short", ctx(), new AbortController().signal)
    expect(r.items.map((i) => i.title)).toEqual(["The video", "A Short"])
    expect(r.costUsd).toBeCloseTo(0.02)
    expect(args()).toContain("--no-session-persistence")
  })

  it("says plainly when Claude Code isn't signed in, and stops when asked", async () => {
    await expect(new Assistant(null, "", engine({ fail: "Not logged in · Please run /login" })).ask("go", ctx(), hooks().h)).rejects.toThrow(/isn't signed in/)
    const stop = new AbortController()
    const run = new Assistant(null, "", engine({ hang: true })).ask("go", ctx(), hooks({ signal: stop.signal }).h)
    setTimeout(() => stop.abort(), 300)
    await expect(run).rejects.toThrow()
  })

  it("finds the claude command where Claude Code installs it", () => {
    const bin = path.join(dir, "bin")
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, "claude"), "#!/bin/sh\n", { mode: 0o755 })
    expect(findClaude({ PATH: bin })).toBe(path.join(bin, "claude"))
    expect(findClaude({ PATH: "", CLAUDE_BIN: path.join(bin, "claude") })).toBe(path.join(bin, "claude"))
  })
})
