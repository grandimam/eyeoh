import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { agentName, McpHub, readConfig } from "./mcp"

const fixture = path.join(__dirname, "fixtures", "mcp-demo.mjs")

describe("MCP services", () => {
  let hub: McpHub | null = null
  afterEach(async () => {
    await hub?.close()
    hub = null
  })

  it("connects to a server from the config, offers its tools, and runs them", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "io-mcp-"))
    const config = path.join(dir, "mcp.json")
    fs.writeFileSync(config, JSON.stringify({ mcpServers: { demo: { command: process.execPath, args: [fixture] }, broken: { command: path.join(dir, "nope") } } }))
    hub = new McpHub(() => config)
    await hub.refresh()
    const status = Object.fromEntries(hub.status().map((s) => [s.name, s]))
    expect(status.demo!.state).toBe("connected")
    expect(status.broken!.state).toBe("failed")
    expect(hub.tools().map((t) => t.agentName).sort()).toEqual(["mcp__demo__echo", "mcp__demo__fail", "mcp__demo__generate_image", "mcp__demo__picture"])
    expect(hub.tools().find((t) => t.name === "echo")!.inputSchema).toMatchObject({ type: "object", properties: { text: { type: "string" } } })
    expect((await hub.call("mcp__demo__echo", { text: "hi" })).content).toEqual([{ type: "text", text: "echo: hi" }])
    expect((await hub.call("mcp__demo__picture", {})).content[0]).toMatchObject({ type: "image", mimeType: "image/png" })
    await expect(hub.call("mcp__demo__fail", {})).rejects.toThrow(/out of stock footage/)
    await expect(hub.call("mcp__nope__x", {})).rejects.toThrow(/no connected tool/)
  }, 30_000)

  it("reads only usable servers, and names tools as a model allows", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "io-mcp-"))
    const config = path.join(dir, "mcp.json")
    fs.writeFileSync(config, JSON.stringify({ mcpServers: { a: { command: "x" }, b: { url: "https://example.com/mcp" }, c: { nothing: true } } }))
    expect(Object.keys(readConfig(config))).toEqual(["a", "b"])
    expect(readConfig(path.join(dir, "missing.json"))).toEqual({})
    expect(agentName("stock footage", "search.videos")).toBe("mcp__stock_footage__search_videos")
    expect(agentName("x".repeat(80), "y").length).toBe(64)
  })
})
