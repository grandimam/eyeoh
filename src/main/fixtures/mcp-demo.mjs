// A tiny MCP server for jovio's tests: an echo, a picture, a picture made from a
// prompt (as a generation service makes them), and a tool that fails.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
const server = new McpServer({ name: "demo", version: "1.0.0" })
server.registerTool("echo", { description: "Say it back", inputSchema: { text: z.string() } }, async ({ text }) => ({ content: [{ type: "text", text: `echo: ${text}` }] }))
server.registerTool("picture", { description: "A one-pixel picture", inputSchema: {} }, async () => ({ content: [{ type: "image", data: PNG, mimeType: "image/png" }] }))
const MADE = "iVBORw0KGgoAAAANSUhEUgAAACAAAAASCAIAAAC1qksFAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAIUlEQVR4nGPUyd7IQEvAQlPTRy0YtWDUglELRi0YtQAKALAKAY4lbFXAAAAAAElFTkSuQmCC"
server.registerTool("generate_image", { description: "Generate an image from a text prompt", inputSchema: { prompt: z.string() } }, async () => ({ content: [{ type: "image", data: MADE, mimeType: "image/png" }] }))
server.registerTool("fail", { description: "Always fails", inputSchema: {} }, async () => ({ isError: true, content: [{ type: "text", text: "out of stock footage" }] }))
await server.connect(new StdioServerTransport())
