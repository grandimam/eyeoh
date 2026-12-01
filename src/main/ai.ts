// The AI: Claude edits a board through a fixed set of actions, never the
// pixels and never shell commands. One request runs a small tool loop: the
// model reads the recording's index (transcript, shots, silences), calls
// actions, and each action changes a draft of the board, which the stage
// shows at once. When the model is done, the draft becomes one change to
// undo. See docs/design.md, "What the AI does" and "The AI's actions".
//
// The model is reached through OpenRouter, which speaks Anthropic's Messages
// API, so this uses Anthropic's SDK pointed at OpenRouter.
import Anthropic from "@anthropic-ai/sdk"
import { z } from "zod"
import { applyEdit, wordsRange, type Edit } from "../shared/edit"
import type { Range, TranscriptStatus, Word } from "../shared/media-index"
import { boardDurationMs, type Source, type VideoBoard } from "../shared/project"

export const OPENROUTER_URL = "https://openrouter.ai/api"
export const DEFAULT_MODEL = "anthropic/claude-opus-5.5"
const MAX_TOKENS = 16_000
const MAX_ROUNDS = 16 // model calls per request

// ModelCaller sends one request and returns the model's whole reply.
export type ModelCaller = (params: Anthropic.MessageCreateParamsNonStreaming, signal: AbortSignal) => Promise<Anthropic.Message>

// openRouter calls the model through OpenRouter with the person's key. Not
// streamed: the replies are short (actions and a sentence), and OpenRouter
// puts what a request cost in the reply's usage, which a streamed reply
// loses.
export function openRouter(key: string): ModelCaller {
  const client = new Anthropic({ baseURL: OPENROUTER_URL, authToken: key, apiKey: null, maxRetries: 2 })
  return (params, signal) => client.messages.create(params, { signal })
}

// What the AI knows about the board it's asked to change.
export interface BoardContext {
  board: VideoBoard
  source: Source // the recording the board plays
  index: { transcript: TranscriptStatus; transcriptNote?: string; words: Word[]; shots: Range[]; silences: Range[]; loudnessLufs: number | null }
  selection: { first: number; last: number } | null // words selected in the script
  playheadMs: number | null // where the recording is
}

export interface AskHooks {
  step: (text: string) => void // what it's doing, for the chat
  draft: (board: VideoBoard) => void // the board as it changes
  lookAt: (sourceMs: number) => Promise<string> // a JPEG of that moment, base64
  signal: AbortSignal
}

export interface AskResult {
  board: VideoBoard // the draft: the board with every change made
  reply: string // what the model said it did
  actions: string[] // what it did, in short: "cut 9 pauses"
  costUsd: number | null // what OpenRouter charged, when it says
}

export class Assistant {
  // The conversation so far about each board, so "now tighten it more" works.
  private readonly histories = new Map<string, Anthropic.MessageParam[]>()

  constructor(
    private readonly call: ModelCaller,
    private readonly model: string,
  ) {}

  forget(boardId: string) {
    this.histories.delete(boardId)
  }

  async ask(request: string, ctx: BoardContext, hooks: AskHooks): Promise<AskResult> {
    const history = this.histories.get(ctx.board.id) ?? []
    const content: Anthropic.ContentBlockParam[] = []
    if (history.length === 0) content.push({ type: "text", text: describeRecording(ctx), cache_control: { type: "ephemeral" } })
    content.push({ type: "text", text: `${describeBoard(ctx.board, ctx.source)}\n${describeFocus(ctx)}\n\nThe request: ${request}` })
    const messages: Anthropic.MessageParam[] = [...history, { role: "user", content }]

    let draft = ctx.board
    const actions: string[] = []
    let cost: number | null = null
    let reply = ""
    for (let round = 0; ; round++) {
      if (round >= MAX_ROUNDS) throw new Error(`the AI took more than ${MAX_ROUNDS} steps; try a smaller request`)
      hooks.step(round === 0 ? "reading the recording" : "thinking")
      const res = await this.call({ model: this.model, max_tokens: MAX_TOKENS, system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }], tools: TOOLS, messages }, hooks.signal)
      const charged = (res.usage as { cost?: number } | undefined)?.cost
      if (typeof charged === "number") cost = (cost ?? 0) + charged
      messages.push({ role: "assistant", content: res.content })
      const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
      if (res.stop_reason === "refusal") throw new Error("the model declined this request")
      if (res.stop_reason === "max_tokens" && uses.length > 0) throw new Error("the AI's answer was cut off; try a smaller request")
      if (res.stop_reason !== "tool_use" || uses.length === 0) {
        reply = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n").trim()
        break
      }
      const results: Anthropic.ToolResultBlockParam[] = []
      for (const use of uses) {
        hooks.signal.throwIfAborted()
        try {
          const r = await runTool(use.name, use.input, draft, ctx, hooks)
          if (r.board && r.board !== draft) {
            draft = r.board
            hooks.draft(draft)
          }
          if (r.action) {
            actions.push(r.action)
            hooks.step(r.action)
          }
          results.push({ type: "tool_result", tool_use_id: use.id, content: r.content })
        } catch (e) {
          results.push({ type: "tool_result", tool_use_id: use.id, content: e instanceof Error ? e.message : String(e), is_error: true })
        }
      }
      messages.push({ role: "user", content: results })
    }
    this.histories.set(ctx.board.id, messages)
    return { board: draft, reply: reply || "Done.", actions, costUsd: cost }
  }
}

const SYSTEM = `You edit videos inside eyeoh, a desktop video editor. The person has opened a recording, and you change its board (the cut) with the tools. You never touch pixels: a board is a list of clips, ranges of the recording that play back to back, plus captions and audio settings. The person watches each change on the stage as you make it, and can undo everything you did for one request in a single step.

Times are milliseconds of the recording, not of the cut. Words are referred to by their index in the transcript. Words outside the board's clips are already cut.

How to work:
- Use cut_words for speech: it cuts whole words plus a natural part of the pauses around them. Use cut for ranges without words, such as long pauses, dead air at the start or end, or a shot.
- Put every range of one kind in a single call.
- Pauses: unless asked otherwise, shorten pauses longer than about 700 ms and keep about 250 ms of each, so the speech still breathes. Never cut into a word.
- Filler words: um, uh, er, ah, hmm, and "like", "you know", "so" or "I mean" only when they're filler. Repeated words and false starts go only when asked for a tighter cut.
- "This", "here" and "these words" mean the words selected in the script, or the moment at the playhead.
- Use look_at only when the picture matters to the request; it's slow.
- If a request is unclear, or would remove most of the recording, ask instead of guessing.
- Don't bring back what the person cut by hand unless asked.

When you're done, answer in one or two short sentences saying what you changed, in plain words: no lists, no markdown, no times unless they help. If you changed nothing, say why.`

const range = z.object({ from_ms: z.number().int().nonnegative(), to_ms: z.number().int().nonnegative() })
const span = z.object({ first: z.number().int().nonnegative(), last: z.number().int().nonnegative() })
const inputs = {
  cut: z.object({ ranges: z.array(range).min(1) }),
  restore: z.object({ ranges: z.array(range).min(1) }),
  cut_words: z.object({ spans: z.array(span).min(1) }),
  restore_words: z.object({ spans: z.array(span).min(1) }),
  keep_only: z.object({ ranges: z.array(range).min(1) }),
  set_captions: z.object({ on: z.boolean() }),
  set_audio: z.object({ denoise: z.boolean().optional(), loudness_lufs: z.number().min(-70).max(0).nullable().optional() }),
  look_at: z.object({ at_ms: z.number().int().nonnegative() }),
}

const rangesSchema = {
  type: "array",
  minItems: 1,
  items: { type: "object", properties: { from_ms: { type: "integer" }, to_ms: { type: "integer" } }, required: ["from_ms", "to_ms"], additionalProperties: false },
}
const spansSchema = {
  type: "array",
  minItems: 1,
  items: { type: "object", properties: { first: { type: "integer", description: "index of the first word" }, last: { type: "integer", description: "index of the last word, inclusive" } }, required: ["first", "last"], additionalProperties: false },
}

const TOOLS: Anthropic.Tool[] = [
  { name: "cut_words", description: "Cut spans of words from the board, with a natural part of the pauses around them. Each span is the indexes of its first and last word, inclusive.", input_schema: { type: "object", properties: { spans: spansSchema }, required: ["spans"], additionalProperties: false } },
  { name: "cut", description: "Cut ranges of the recording from the board, in milliseconds of the recording: pauses, dead air, a shot.", input_schema: { type: "object", properties: { ranges: rangesSchema }, required: ["ranges"], additionalProperties: false } },
  { name: "restore_words", description: "Bring back spans of words that were cut.", input_schema: { type: "object", properties: { spans: spansSchema }, required: ["spans"], additionalProperties: false } },
  { name: "restore", description: "Bring back ranges of the recording that were cut, in milliseconds of the recording.", input_schema: { type: "object", properties: { ranges: rangesSchema }, required: ["ranges"], additionalProperties: false } },
  { name: "keep_only", description: "Make the board play only these ranges of the recording, in recording order; everything else is cut. For short versions and highlights.", input_schema: { type: "object", properties: { ranges: rangesSchema }, required: ["ranges"], additionalProperties: false } },
  { name: "set_captions", description: "Turn the board's captions on or off. Captions show the words that are left, a line at a time, with the word being said lit.", input_schema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"], additionalProperties: false } },
  { name: "set_audio", description: "Change what export does to the sound: denoise removes steady background noise; loudness_lufs evens out the level to a target (-14 for social video, -16 for podcasts, null to leave it as recorded). Fields left out stay as they are.", input_schema: { type: "object", properties: { denoise: { type: "boolean" }, loudness_lufs: { type: ["number", "null"] } }, additionalProperties: false } },
  { name: "look_at", description: "See one frame of the recording, at a time in milliseconds of the recording.", input_schema: { type: "object", properties: { at_ms: { type: "integer" } }, required: ["at_ms"], additionalProperties: false } },
]

interface ToolResult {
  board?: VideoBoard
  action?: string
  content: string | Anthropic.ToolResultBlockParam["content"]
}

async function runTool(name: string, raw: unknown, board: VideoBoard, ctx: BoardContext, hooks: AskHooks): Promise<ToolResult> {
  const src = ctx.source
  const durationOf = () => src.durationMs
  const apply = (b: VideoBoard, edit: Edit) => applyEdit(b, edit, durationOf)
  const words = ctx.index.words
  const wordSpan = (s: { first: number; last: number }) => {
    if (s.last < s.first || s.last >= words.length) throw new Error(`there's no span of words ${s.first}–${s.last}; the transcript has words 0–${words.length - 1}`)
    return wordsRange(words, s.first, s.last, src.durationMs)
  }
  const done = (next: VideoBoard, action: string): ToolResult => ({
    board: next,
    action: next === board ? undefined : action,
    content: next === board ? "That changed nothing." : `Done. ${describeBoard(next, src)}`,
  })

  switch (name) {
    case "cut":
    case "restore": {
      const { ranges } = parse(inputs[name], raw)
      let next = board
      for (const r of ranges) {
        if (r.to_ms <= r.from_ms) throw new Error(`the range ${r.from_ms}–${r.to_ms} ends before it starts`)
        next = apply(next, { kind: name, source: src.id, inMs: r.from_ms, outMs: Math.min(r.to_ms, src.durationMs) })
      }
      return done(next, `${name === "cut" ? "cut" : "restored"} ${count(ranges.length, "range")}`)
    }
    case "cut_words":
    case "restore_words": {
      const { spans } = parse(inputs[name], raw)
      let next = board
      const kind = name === "cut_words" ? "cut" : "restore"
      for (const s of spans) next = apply(next, { kind, source: src.id, ...wordSpan(s) })
      const n = spans.reduce((sum, s) => sum + s.last - s.first + 1, 0)
      return done(next, `${kind === "cut" ? "cut" : "restored"} ${count(n, "word")}`)
    }
    case "keep_only": {
      const { ranges } = parse(inputs.keep_only, raw)
      return done(apply(board, { kind: "keep_only", source: src.id, ranges: ranges.map((r) => ({ inMs: r.from_ms, outMs: r.to_ms })) }), `kept ${count(ranges.length, "part")}`)
    }
    case "set_captions": {
      const { on } = parse(inputs.set_captions, raw)
      return done(apply(board, { kind: "captions", enabled: on }), on ? "turned captions on" : "turned captions off")
    }
    case "set_audio": {
      const a = parse(inputs.set_audio, raw)
      const next = apply(board, { kind: "audio", ...(a.denoise !== undefined ? { denoise: a.denoise } : {}), ...(a.loudness_lufs !== undefined ? { loudnessLufs: a.loudness_lufs } : {}) })
      return done(next, "changed the sound")
    }
    case "look_at": {
      const { at_ms } = parse(inputs.look_at, raw)
      if (at_ms > src.durationMs) throw new Error(`the recording is only ${src.durationMs} ms long`)
      hooks.step(`looking at ${(at_ms / 1000).toFixed(1)} s`)
      const data = await hooks.lookAt(at_ms)
      return {
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data } },
          { type: "text", text: `The recording at ${at_ms} ms.` },
        ],
      }
    }
    default:
      throw new Error(`there's no action "${name}"`)
  }
}

function parse<T extends z.ZodType>(schema: T, raw: unknown): z.infer<T> {
  const r = schema.safeParse(raw)
  if (!r.success) throw new Error(`bad input: ${r.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`)
  return r.data
}

function count(n: number, what: string): string {
  return `${n} ${what}${n === 1 ? "" : "s"}`
}

const secs = (ms: number) => `${(ms / 1000).toFixed(2)} s`

// describeRecording is what the AI knows about the recording: sent once per
// conversation, and cached.
export function describeRecording(ctx: BoardContext): string {
  const { source: s, index } = ctx
  const out = [
    `The recording: ${secs(s.durationMs)} (${s.durationMs} ms), ${s.width}×${s.height}, ${Math.round(s.fps)} fps${s.hasAudio ? "" : ", no sound"}${index.loudnessLufs !== null ? `, loudness ${index.loudnessLufs.toFixed(1)} LUFS` : ""}.`,
    `Shots (start–end ms): ${index.shots.map((r) => `${r.startMs}–${r.endMs}`).join(", ") || "one"}`,
    `Pauses of half a second or more (start–end ms): ${index.silences.map((r) => `${r.startMs}–${r.endMs}`).join(", ") || "none"}`,
  ]
  if (index.transcript === "done" && index.words.length > 0) {
    out.push("Transcript, a word per line as `index start–end word`, in ms of the recording:")
    index.words.forEach((w, i) => out.push(`${i} ${w.startMs}–${w.endMs} ${w.text}`))
  } else {
    out.push(index.transcript === "no-audio" ? "No transcript: the recording has no sound." : `No transcript${index.transcriptNote ? `: ${index.transcriptNote}` : ""}.`)
  }
  return out.join("\n")
}

// describeBoard is the board as it is now, sent with every request and after
// every change.
export function describeBoard(b: VideoBoard, s: Source): string {
  const clips = b.clips.map((c) => `${c.inMs}–${c.outMs}`).join(", ")
  const audio = `denoise ${b.audio.denoise ? "on" : "off"}, loudness ${b.audio.loudnessLufs === null ? "as recorded" : `${b.audio.loudnessLufs} LUFS`}`
  return `The board "${b.name}" plays ${secs(boardDurationMs(b))} of the ${secs(s.durationMs)} recording as ${count(b.clips.length, "clip")}${clips ? ` (ms of the recording): ${clips}` : ""}. Captions ${b.captions.enabled ? "on" : "off"}. Audio: ${audio}.`
}

function describeFocus(ctx: BoardContext): string {
  const parts: string[] = []
  if (ctx.selection) {
    const { first, last } = ctx.selection
    const text = ctx.index.words.slice(first, last + 1).map((w) => w.text).join(" ")
    parts.push(`Selected in the script: words ${first}–${last} ("${text.length > 200 ? `${text.slice(0, 200)}…` : text}").`)
  }
  if (ctx.playheadMs !== null) parts.push(`The playhead is at ${ctx.playheadMs} ms of the recording.`)
  return parts.join(" ")
}
