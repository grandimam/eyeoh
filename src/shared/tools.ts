// The tool registry: io's capabilities as tools, each a name, what it does
// (for the agent), its input (checked) and what it does to a board. The
// agent is given them as tools; the window's buttons call the same ones
// (main's runBoardTool), so anything the creator can do by hand, the agent
// can do, and the other way round. Tools from MCP servers join them in the
// agent's list (main/mcp.ts); a capability io doesn't build is a server.

import { z } from "zod"
import { applyEdit } from "./edit"
import type { Board, Clip, VideoBoard } from "./project"

export interface ToolEnv {
  sourceMs: (sourceId: string) => number // a recording's length
}

export interface ToolOutcome {
  board: Board
  action: string // what it did, in short, for the chat and undo
  note?: string // what the agent should know about the result
}

export interface BoardTool<A = Record<string, unknown>> {
  name: string
  description: string // for the agent: what it does and when
  on: "video" | "design" | "any"
  input: z.ZodType<A>
  // The input's JSON schema (the board it acts on is added: the agent names
  // it, the window passes it).
  properties: Record<string, unknown>
  required: string[]
  run: (board: Board, args: A, env: ToolEnv) => ToolOutcome
}

const clipNo = z.number().int().min(1).max(10_000)
const ms = z.number().int().nonnegative()

// clipAt is the clip playing at a moment of the cut, and where in it.
function clipAt(clips: Clip[], atMs: number): { i: number; offset: number } | null {
  let t = 0
  for (const [i, c] of clips.entries()) {
    const len = c.outMs - c.inMs
    if (atMs >= t && atMs < t + len) return { i, offset: atMs - t }
    t += len
  }
  return null
}

const video = (b: Board, name: string): VideoBoard => {
  if (b.kind !== "video") throw new Error(`${name} works on video boards; "${b.name}" is a design`)
  return b
}
const nth = (b: VideoBoard, n: number): Clip => {
  const c = b.clips[n - 1]
  if (!c) throw new Error(`"${b.name}" has ${b.clips.length} clip${b.clips.length === 1 ? "" : "s"}; there's no clip ${n}`)
  return c
}
const MIN_CLIP = 100 // ms: shorter isn't a clip anyone can see

const splitClip: BoardTool<{ at_ms: number }> = {
  name: "split_clip",
  description: "Video: split the clip playing at a moment of the cut (at_ms, ms of the cut, from its start) into two, so each part can be trimmed, moved or deleted. Nothing is removed.",
  on: "video",
  input: z.object({ at_ms: ms }),
  properties: { at_ms: { type: "integer", description: "ms of the cut" } },
  required: ["at_ms"],
  run: (board, a) => {
    const b = video(board, "split_clip")
    const at = clipAt(b.clips, a.at_ms)
    if (!at) throw new Error(`${a.at_ms} ms is past the end of "${b.name}"`)
    const c = b.clips[at.i]!
    const cut = c.inMs + Math.round(at.offset)
    if (cut - c.inMs < MIN_CLIP || c.outMs - cut < MIN_CLIP) throw new Error("that's too close to the clip's edge to split")
    const clips = [...b.clips.slice(0, at.i), { ...c, outMs: cut }, { ...c, inMs: cut }, ...b.clips.slice(at.i + 1)]
    return { board: { ...b, clips }, action: `split clip ${at.i + 1}`, note: `Clip ${at.i + 1} is now clips ${at.i + 1} and ${at.i + 2}.` }
  },
}

const deleteClip: BoardTool<{ clip: number }> = {
  name: "delete_clip",
  description: "Video: take a clip out of the cut (clip, its number from 1 in the board's clip list). The rest close up.",
  on: "video",
  input: z.object({ clip: clipNo }),
  properties: { clip: { type: "integer", description: "the clip's number, from 1" } },
  required: ["clip"],
  run: (board, a) => {
    const b = video(board, "delete_clip")
    nth(b, a.clip)
    if (b.clips.length === 1) throw new Error("that's the only clip; the video would be empty")
    return { board: { ...b, clips: b.clips.filter((_, i) => i !== a.clip - 1) }, action: `deleted clip ${a.clip}` }
  },
}

const trimClip: BoardTool<{ clip: number; in_ms?: number; out_ms?: number }> = {
  name: "trim_clip",
  description: "Video: move a clip's start or end within its recording (in_ms, out_ms: ms of the recording), to show more or less of it. Leave out the edge that stays.",
  on: "video",
  input: z.object({ clip: clipNo, in_ms: ms.optional(), out_ms: ms.optional() }),
  properties: { clip: { type: "integer", description: "the clip's number, from 1" }, in_ms: { type: "integer", description: "its new start, ms of the recording" }, out_ms: { type: "integer", description: "its new end, ms of the recording" } },
  required: ["clip"],
  run: (board, a, env) => {
    const b = video(board, "trim_clip")
    const c = nth(b, a.clip)
    if (a.in_ms === undefined && a.out_ms === undefined) throw new Error("say where it starts (in_ms) or ends (out_ms)")
    const max = env.sourceMs(c.source)
    const inMs = Math.min(Math.max(0, a.in_ms ?? c.inMs), max)
    const outMs = Math.min(Math.max(0, a.out_ms ?? c.outMs), max)
    if (outMs - inMs < MIN_CLIP) throw new Error(`that leaves clip ${a.clip} ${Math.max(0, outMs - inMs)} ms long`)
    const clips = b.clips.map((x, i) => (i === a.clip - 1 ? { ...x, inMs, outMs } : x))
    return { board: { ...b, clips }, action: `trimmed clip ${a.clip}` }
  },
}

const moveClip: BoardTool<{ clip: number; to: number }> = {
  name: "move_clip",
  description: "Video: move a clip to another place in the cut (to: the number it takes, from 1), to reorder the video.",
  on: "video",
  input: z.object({ clip: clipNo, to: clipNo }),
  properties: { clip: { type: "integer", description: "the clip's number, from 1" }, to: { type: "integer", description: "where it goes, from 1" } },
  required: ["clip", "to"],
  run: (board, a) => {
    const b = video(board, "move_clip")
    const c = nth(b, a.clip)
    const to = Math.min(Math.max(1, a.to), b.clips.length)
    if (to === a.clip) throw new Error(`clip ${a.clip} is already there`)
    const rest = b.clips.filter((_, i) => i !== a.clip - 1)
    const clips = [...rest.slice(0, to - 1), c, ...rest.slice(to - 1)]
    return { board: { ...b, clips }, action: `moved clip ${a.clip} to ${to}` }
  },
}

const addZoom: BoardTool<{ at_ms: number; duration_ms: number; x: number; y: number; scale: number }> = {
  name: "add_zoom",
  description: "Video: zoom in on a point of the recording for a while, easing in and out: zoom on click. at_ms and duration_ms are in the cut's time; x and y are fractions of the recording's width and height from the top left; scale is how far in, 1.1 to 4.",
  on: "video",
  input: z.object({ at_ms: ms, duration_ms: z.number().int().min(300), x: z.number().min(0).max(1), y: z.number().min(0).max(1), scale: z.number().min(1.1).max(4) }),
  properties: { at_ms: { type: "integer" }, duration_ms: { type: "integer" }, x: { type: "number" }, y: { type: "number" }, scale: { type: "number" } },
  required: ["at_ms", "duration_ms", "x", "y", "scale"],
  run: (board, a, env) => {
    const b = video(board, "add_zoom")
    const next = applyEdit(b, { kind: "add_zoom", atMs: a.at_ms, durationMs: a.duration_ms, x: a.x, y: a.y, scale: a.scale }, env.sourceMs)
    const added = next.zooms.find((z) => !b.zooms.some((o) => o.id === z.id))
    return { board: next, action: "added a zoom", ...(added ? { note: `Its id is ${added.id}.` } : {}) }
  },
}

const removeZoom: BoardTool<{ id: string }> = {
  name: "remove_zoom",
  description: "Video: remove a zoom by its id.",
  on: "video",
  input: z.object({ id: z.string().min(1) }),
  properties: { id: { type: "string" } },
  required: ["id"],
  run: (board, a, env) => ({ board: applyEdit(video(board, "remove_zoom"), { kind: "remove_zoom", id: a.id }, env.sourceMs), action: "removed a zoom" }),
}

export const BOARD_TOOLS: Array<BoardTool<never>> = [splitClip, deleteClip, trimClip, moveClip, addZoom, removeZoom] as unknown as Array<BoardTool<never>>

export function boardTool(name: string): BoardTool<Record<string, unknown>> | undefined {
  return BOARD_TOOLS.find((t) => t.name === name) as BoardTool<Record<string, unknown>> | undefined
}

// runBoardTool checks a tool's input and runs it on a board.
export function runBoardTool(name: string, board: Board, raw: unknown, env: ToolEnv): ToolOutcome {
  const t = boardTool(name)
  if (!t) throw new Error(`there's no tool "${name}"`)
  const parsed = t.input.safeParse(raw)
  if (!parsed.success) throw new Error(`${name}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`)
  if (t.on !== "any" && board.kind !== t.on) throw new Error(`${name} works on ${t.on} boards; "${board.name}" is a ${board.kind}`)
  return t.run(board, parsed.data, env)
}
