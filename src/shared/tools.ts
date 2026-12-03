// The tool registry: jove's capabilities as tools, each a name, what it does
// (for the agent), its input (checked) and what it does to a board. The
// agent is given them as tools; the window's buttons call the same ones
// (main's runBoardTool), so anything the creator can do by hand, the agent
// can do, and the other way round. Tools from MCP servers join them in the
// agent's list (main/mcp.ts); a capability jove doesn't build is a server.

import { z } from "zod"
import { applyEdit, clipStarts, plain } from "./edit"
import { TRANSITION_KINDS, type Board, type Box, type Clip, type TransitionKind, type VideoBoard } from "./project"
import { blends, TRANSITIONS } from "./transitions"
import { insertAt, keepSpan, removeSpan } from "./timeline"

// A recording as the tools know it: by id, with its name, length and shape.
export interface ToolRecording {
  id: string
  name: string
  durationMs: number
  width: number
  height: number
  still?: boolean // a picture made into a video: it plays as long as it's asked to
}

export interface ToolEnv {
  sourceMs: (sourceId: string) => number // a recording's length
  // Finding what a tool names: a recording (by id, name or file), another
  // video board (by id or name), a sound file's length (by its path in the
  // project folder). The window passes ids; the agent, names.
  recording?: (which: string) => ToolRecording | undefined
  board?: (which: string) => VideoBoard | undefined
  fileMs?: (file: string) => number | undefined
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

// lengthOf is how long a board plays.
const lengthOf = (b: VideoBoard) => clipStarts(b.clips)[b.clips.length] ?? 0
const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`

const findRecording = (env: ToolEnv, which: string): ToolRecording => {
  const r = env.recording?.(which)
  if (!r) throw new Error(`there's no recording "${which}" (a picture or video in the folder works too)`)
  return r
}

const insertClip: BoardTool<{ recording: string; from_ms?: number; to_ms?: number; at_ms?: number }> = {
  name: "insert_clip",
  description:
    "Video: put a recording (or part of it: from_ms–to_ms of the recording) into the cut at a moment (at_ms, ms of the cut; the end if left out), one after another with what's there: another take, an intro, an outro, B-roll in sequence. A picture in the project folder works too (named by its path): it plays as a still, 4 s unless to_ms says. A clip playing at that moment is split; what's timed after it moves along.",
  on: "video",
  input: z.object({ recording: z.string().min(1), from_ms: ms.optional(), to_ms: ms.optional(), at_ms: ms.optional() }),
  properties: { recording: { type: "string", description: "a recording's name, or a picture or video file in the project folder" }, from_ms: { type: "integer", description: "from this ms of the recording (its start if left out)" }, to_ms: { type: "integer", description: "to this ms of the recording (its end if left out)" }, at_ms: { type: "integer", description: "where in the cut, ms (the end if left out)" } },
  required: ["recording"],
  run: (board, a, env) => {
    const b = video(board, "insert_clip")
    const r = findRecording(env, a.recording)
    const still = !!r.still
    const inMs = Math.min(a.from_ms ?? 0, r.durationMs)
    const outMs = Math.min(a.to_ms ?? (still ? inMs + 4000 : r.durationMs), r.durationMs)
    if (outMs - inMs < MIN_CLIP) throw new Error(`that's ${Math.max(0, outMs - inMs)} ms of "${r.name}"; too short to be a clip`)
    const at = a.at_ms ?? lengthOf(b)
    const next = insertAt(b, at, [{ source: r.id, inMs, outMs }])
    return { board: next, action: `put ${r.name} in at ${sec(Math.min(at, lengthOf(b)))}`, note: `It plays ${sec(outMs - inMs)}; the video is now ${sec(lengthOf(next))}.` }
  },
}

const insertVideo: BoardTool<{ video: string; at_ms?: number }> = {
  name: "insert_video",
  description: "Video: put another video board into this one at a moment (at_ms, ms of the cut; the end if left out), with everything on it (its cut, titles, zooms, what's on top, sounds): to join videos, add an intro or an outro made as its own board.",
  on: "video",
  input: z.object({ video: z.string().min(1), at_ms: ms.optional() }),
  properties: { video: { type: "string", description: "the other video board's name" }, at_ms: { type: "integer", description: "where in this cut, ms (the end if left out)" } },
  required: ["video"],
  run: (board, a, env) => {
    const b = video(board, "insert_video")
    const other = env.board?.(a.video)
    if (!other) throw new Error(`there's no video board "${a.video}"`)
    if (other.id === b.id) throw new Error("a video can't go into itself")
    if (other.clips.length === 0) throw new Error(`"${other.name}" has nothing in it`)
    const at = a.at_ms ?? lengthOf(b)
    const next = insertAt(b, at, other.clips, other)
    return { board: next, action: `put ${other.name} in at ${sec(Math.min(at, lengthOf(b)))}`, note: `The video is now ${sec(lengthOf(next))}.` }
  },
}

const cutRange: BoardTool<{ from_ms: number; to_ms: number }> = {
  name: "cut_range",
  description: "Video: take a stretch of the cut out (from_ms–to_ms, ms of the cut), whatever plays there; what's after closes up, and titles, zooms, what's on top and sounds move with it.",
  on: "video",
  input: z.object({ from_ms: ms, to_ms: ms }),
  properties: { from_ms: { type: "integer", description: "ms of the cut" }, to_ms: { type: "integer", description: "ms of the cut" } },
  required: ["from_ms", "to_ms"],
  run: (board, a) => {
    const b = video(board, "cut_range")
    if (a.to_ms <= a.from_ms) throw new Error("the stretch must end after it starts")
    const next = removeSpan(b, a.from_ms, Math.min(a.to_ms, lengthOf(b)))
    return { board: next, action: `cut ${sec(a.from_ms)}–${sec(Math.min(a.to_ms, lengthOf(b)))}`, note: `The video is now ${sec(lengthOf(next))}.` }
  },
}

const keepRange: BoardTool<{ from_ms: number; to_ms: number }> = {
  name: "keep_range",
  description: "Video: keep only a stretch of the cut (from_ms–to_ms, ms of the cut) and take out the rest, with what's timed in it.",
  on: "video",
  input: z.object({ from_ms: ms, to_ms: ms }),
  properties: { from_ms: { type: "integer", description: "ms of the cut" }, to_ms: { type: "integer", description: "ms of the cut" } },
  required: ["from_ms", "to_ms"],
  run: (board, a) => {
    const b = video(board, "keep_range")
    if (a.to_ms <= a.from_ms) throw new Error("the stretch must end after it starts")
    const next = keepSpan(b, a.from_ms, a.to_ms)
    return { board: next, action: `kept ${sec(a.from_ms)}–${sec(Math.min(a.to_ms, lengthOf(b)))}`, note: `The video is now ${sec(lengthOf(next))}.` }
  },
}

// Where something on top goes: the whole frame, a corner (picture in
// picture, its own shape), or half the frame (a split screen).
export const PLACES = ["full", "bottom-right", "bottom-left", "top-right", "top-left", "left", "right"] as const
export type Place = (typeof PLACES)[number]

// placeBox is a place on a board's frame, for something of a shape.
export function placeBox(place: Place, output: { width: number; height: number }, shape?: { width: number; height: number }): Box {
  if (place === "full") return { x: 0, y: 0, w: 1, h: 1 }
  if (place === "left") return { x: 0, y: 0, w: 0.5, h: 1 }
  if (place === "right") return { x: 0.5, y: 0, w: 0.5, h: 1 }
  const frame = output.width / output.height
  const w = frame >= 1 ? 0.3 : 0.44
  const ratio = shape && shape.width > 0 ? shape.height / shape.width : 9 / 16
  const h = Math.min(0.6, w * ratio * frame)
  const mx = 0.03
  const my = mx * frame
  const x = place.endsWith("right") ? 1 - w - mx : mx
  const y = place.startsWith("bottom") ? 1 - h - my : my
  const r = (n: number) => Math.round(n * 1000) / 1000
  return { x: r(Math.max(0, x)), y: r(Math.max(0, y)), w: r(w), h: r(h) }
}

// placeOf is which place a box is, if it's one.
export function placeOf(box: Box, output: { width: number; height: number }, shape?: { width: number; height: number }): Place | null {
  return PLACES.find((p) => JSON.stringify(placeBox(p, output, shape)) === JSON.stringify(box)) ?? null
}

const nextId = (prefix: string, taken: Array<{ id: string }>) => {
  const ids = new Set(taken.map((x) => x.id))
  let n = taken.length + 1
  while (ids.has(`${prefix}${n}`)) n++
  return `${prefix}${n}`
}

const placeProp = { type: "string", enum: [...PLACES], description: "full: over the whole frame (B-roll); a corner: picture in picture; left or right: half the frame, a split screen" }

const addOverlay: BoardTool<{ recording: string; at_ms: number; duration_ms?: number; from_ms?: number; place?: Place; volume?: number }> = {
  name: "add_overlay",
  description:
    "Video: put a recording, or a picture in the project folder (named by its path), on top of the video for a while (at_ms, ms of the cut, for duration_ms): B-roll over what's said, a picture in picture, a split screen. It plays from from_ms of the recording. Its sound is off unless volume (per cent) says. The main video keeps playing underneath.",
  on: "video",
  input: z.object({ recording: z.string().min(1), at_ms: ms, duration_ms: z.number().int().min(100).optional(), from_ms: ms.optional(), place: z.enum(PLACES).optional(), volume: z.number().min(0).max(200).optional() }),
  properties: { recording: { type: "string", description: "a recording's name, or a picture or video file in the project folder" }, at_ms: { type: "integer", description: "ms of the cut" }, duration_ms: { type: "integer", description: "how long it's on (to the end of the recording, or 4 s for a picture, if left out)" }, from_ms: { type: "integer", description: "where in the recording it starts" }, place: placeProp, volume: { type: "number", description: "its sound, per cent; 0 (off) if left out" } },
  required: ["recording", "at_ms"],
  run: (board, a, env) => {
    const b = video(board, "add_overlay")
    const r = findRecording(env, a.recording)
    const total = lengthOf(b)
    if (a.at_ms >= total) throw new Error(`${a.at_ms} ms is past the end of "${b.name}" (${total} ms)`)
    const inMs = Math.min(a.from_ms ?? 0, Math.max(0, r.durationMs - 100))
    const still = !!r.still
    const want = a.duration_ms ?? (still ? 4000 : r.durationMs - inMs)
    const durationMs = Math.round(Math.min(want, r.durationMs - inMs, total - a.at_ms))
    if (durationMs < 100) throw new Error("that leaves it on for less than a tenth of a second")
    const id = nextId("o", b.overlays)
    const box = placeBox(a.place ?? "full", b.output, r)
    const overlays = [...b.overlays, { id, source: r.id, inMs, atMs: a.at_ms, durationMs, box, volume: a.volume ?? 0 }].sort((x, y) => x.atMs - y.atMs)
    return { board: { ...b, overlays }, action: `put ${r.name} on top`, note: `Its id is ${id}; it's on ${sec(a.at_ms)}–${sec(a.at_ms + durationMs)}.` }
  },
}

const updateOverlay: BoardTool<{ id: string; at_ms?: number; duration_ms?: number; place?: Place; volume?: number }> = {
  name: "update_overlay",
  description: "Video: change something on top, by its id: when it's on (at_ms, duration_ms), where it goes (place) or its sound (volume, per cent).",
  on: "video",
  input: z.object({ id: z.string().min(1), at_ms: ms.optional(), duration_ms: z.number().int().min(100).optional(), place: z.enum(PLACES).optional(), volume: z.number().min(0).max(200).optional() }),
  properties: { id: { type: "string" }, at_ms: { type: "integer" }, duration_ms: { type: "integer" }, place: placeProp, volume: { type: "number" } },
  required: ["id"],
  run: (board, a, env) => {
    const b = video(board, "update_overlay")
    const o = b.overlays.find((x) => x.id === a.id)
    if (!o) throw new Error(`there's no overlay "${a.id}"`)
    const total = lengthOf(b)
    const r = env.recording?.(o.source)
    const atMs = Math.min(a.at_ms ?? o.atMs, Math.max(0, total - 100))
    const most = r ? r.durationMs - o.inMs : Number.MAX_SAFE_INTEGER
    const durationMs = Math.round(Math.max(100, Math.min(a.duration_ms ?? o.durationMs, most, total - atMs)))
    const box = a.place ? placeBox(a.place, b.output, r) : o.box
    const next = { ...o, atMs, durationMs, box, volume: a.volume ?? o.volume }
    return { board: { ...b, overlays: b.overlays.map((x) => (x.id === a.id ? next : x)).sort((x, y) => x.atMs - y.atMs) }, action: "changed what's on top" }
  },
}

const removeOverlay: BoardTool<{ id: string }> = {
  name: "remove_overlay",
  description: "Video: take something off the top, by its id.",
  on: "video",
  input: z.object({ id: z.string().min(1) }),
  properties: { id: { type: "string" } },
  required: ["id"],
  run: (board, a) => {
    const b = video(board, "remove_overlay")
    if (!b.overlays.some((o) => o.id === a.id)) throw new Error(`there's no overlay "${a.id}"`)
    return { board: { ...b, overlays: b.overlays.filter((o) => o.id !== a.id) }, action: "took it off the top" }
  },
}

const addSound: BoardTool<{ file: string; at_ms: number; duration_ms?: number; from_ms?: number; volume?: number }> = {
  name: "add_sound",
  description: "Video: play a sound file from the project folder at a moment of the cut (at_ms), over the voice: a voiceover, a sound effect, a sting. It plays from from_ms of the file for duration_ms (to its end, or the video's, if left out), at volume per cent (100 if left out). For music under the whole video, use set_audio's music instead.",
  on: "video",
  input: z.object({ file: z.string().min(1), at_ms: ms, duration_ms: z.number().int().min(100).optional(), from_ms: ms.optional(), volume: z.number().min(0).max(200).optional() }),
  properties: { file: { type: "string", description: "its path in the project folder" }, at_ms: { type: "integer", description: "ms of the cut" }, duration_ms: { type: "integer" }, from_ms: { type: "integer", description: "where in the file it starts" }, volume: { type: "number", description: "per cent" } },
  required: ["file", "at_ms"],
  run: (board, a, env) => {
    const b = video(board, "add_sound")
    const file = a.file.replace(/^@/, "")
    const len = env.fileMs?.(file)
    if (len === undefined) throw new Error(`jove can't read the sound "${file}"`)
    const total = lengthOf(b)
    if (a.at_ms >= total) throw new Error(`${a.at_ms} ms is past the end of "${b.name}" (${total} ms)`)
    const inMs = Math.min(a.from_ms ?? 0, Math.max(0, len - 100))
    const durationMs = Math.round(Math.min(a.duration_ms ?? len - inMs, len - inMs, total - a.at_ms))
    if (durationMs < 100) throw new Error("that leaves less than a tenth of a second of it")
    const id = nextId("s", b.sounds)
    const sounds = [...b.sounds, { id, file, inMs, atMs: a.at_ms, durationMs, volume: a.volume ?? 100 }].sort((x, y) => x.atMs - y.atMs)
    return { board: { ...b, sounds }, action: `added ${file.split("/").pop()}`, note: `Its id is ${id}; it plays ${sec(a.at_ms)}–${sec(a.at_ms + durationMs)}.` }
  },
}

const updateSound: BoardTool<{ id: string; at_ms?: number; duration_ms?: number; volume?: number }> = {
  name: "update_sound",
  description: "Video: change a sound, by its id: when it plays (at_ms), how long (duration_ms) or how loud (volume, per cent).",
  on: "video",
  input: z.object({ id: z.string().min(1), at_ms: ms.optional(), duration_ms: z.number().int().min(100).optional(), volume: z.number().min(0).max(200).optional() }),
  properties: { id: { type: "string" }, at_ms: { type: "integer" }, duration_ms: { type: "integer" }, volume: { type: "number" } },
  required: ["id"],
  run: (board, a, env) => {
    const b = video(board, "update_sound")
    const s = b.sounds.find((x) => x.id === a.id)
    if (!s) throw new Error(`there's no sound "${a.id}"`)
    const total = lengthOf(b)
    const len = env.fileMs?.(s.file)
    const atMs = Math.min(a.at_ms ?? s.atMs, Math.max(0, total - 100))
    const most = len !== undefined ? len - s.inMs : Number.MAX_SAFE_INTEGER
    const durationMs = Math.round(Math.max(100, Math.min(a.duration_ms ?? s.durationMs, most, total - atMs)))
    const next = { ...s, atMs, durationMs, volume: a.volume ?? s.volume }
    return { board: { ...b, sounds: b.sounds.map((x) => (x.id === a.id ? next : x)).sort((x, y) => x.atMs - y.atMs) }, action: "changed a sound" }
  },
}

const removeSound: BoardTool<{ id: string }> = {
  name: "remove_sound",
  description: "Video: take a sound out, by its id.",
  on: "video",
  input: z.object({ id: z.string().min(1) }),
  properties: { id: { type: "string" } },
  required: ["id"],
  run: (board, a) => {
    const b = video(board, "remove_sound")
    if (!b.sounds.some((x) => x.id === a.id)) throw new Error(`there's no sound "${a.id}"`)
    return { board: { ...b, sounds: b.sounds.filter((x) => x.id !== a.id) }, action: "took a sound out" }
  },
}

const setTransition: BoardTool<{ clip: number; kind: string; duration_ms?: number }> = {
  name: "set_transition",
  description: `Video: how a clip comes in from the one before it (clip: its number, from 2): ${TRANSITION_KINDS.map((k) => `${k} (${TRANSITIONS[k].about})`).join("; ")}; or none, a plain cut. The two clips blend for duration_ms (500 unless said), centred on the cut: the outgoing clip plays on past its end and the incoming one starts before its start, so the cut keeps its length. Shortened to half of either clip if they're short. Use them sparingly: most cuts are plain; a crossfade softens a jump in time or place.`,
  on: "video",
  input: z.object({ clip: clipNo, kind: z.enum([...TRANSITION_KINDS, "none"]), duration_ms: z.number().int().min(100).max(3000).optional() }),
  properties: { clip: { type: "integer", description: "the incoming clip's number, from 2" }, kind: { type: "string", enum: [...TRANSITION_KINDS, "none"] }, duration_ms: { type: "integer", description: "how long the blend lasts, 100–3000 ms" } },
  required: ["clip", "kind"],
  run: (board, a) => {
    const b = video(board, "set_transition")
    nth(b, a.clip)
    if (a.clip === 1) throw new Error("the first clip comes in from nothing: a transition goes on clip 2 or later (fade the start in with set_fades)")
    const clips = b.clips.map((c, i) => {
      if (i !== a.clip - 1) return c
      if (a.kind === "none") return plain(c)
      return { ...c, transition: { kind: a.kind as TransitionKind, durationMs: a.duration_ms ?? 500 } }
    })
    const next = { ...b, clips }
    if (a.kind === "none") return { board: next, action: `made the cut into clip ${a.clip} plain` }
    const fit = blends(clips).find((x) => x.index === a.clip - 1)
    const lasts = fit ? fit.beforeMs + fit.afterMs : 0
    const asked = a.duration_ms ?? 500
    return {
      board: next,
      action: `put a ${TRANSITIONS[a.kind as TransitionKind].label.toLowerCase()} into clip ${a.clip}`,
      note: !fit ? "The clips are too short for it to show: it plays as a plain cut." : lasts < asked - 1 ? `It lasts ${lasts} ms, shortened to fit the clips.` : undefined,
    }
  },
}

export const BOARD_TOOLS: Array<BoardTool<never>> = [setTransition, splitClip, deleteClip, trimClip, moveClip, addZoom, removeZoom, insertClip, insertVideo, cutRange, keepRange, addOverlay, updateOverlay, removeOverlay, addSound, updateSound, removeSound] as unknown as Array<BoardTool<never>>

// The tools that name a recording, which may be a file in the folder that
// isn't one yet: the caller makes it one first (a picture becomes a still).
export const RECORDING_TOOLS = new Set(["insert_clip", "add_overlay"])
// The tools that name a sound file, whose length the caller reads first.
export const SOUND_TOOLS = new Set(["add_sound", "update_sound"])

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
