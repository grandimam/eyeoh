// The AI: Claude edits boards through a fixed set of actions, never the
// pixels and never shell commands. One request runs a small tool loop: the
// model reads what it's given (the recording's index, the board), calls
// actions, and each action changes a draft, which the canvas shows at once.
// When the model is done, its drafts become one change to undo. It works on
// the selected board: a video board (cuts, captions, sound, title and end
// cards) or a design board (a still made of HTML and CSS); from either it can
// make new design boards. See docs/design.md, "The AI's actions".
//
// The model is reached through OpenRouter, which speaks Anthropic's Messages
// API, so this uses Anthropic's SDK pointed at OpenRouter.
import Anthropic from "@anthropic-ai/sdk"
import { z } from "zod"
import { applyEdit, wordsRange, type Edit } from "../shared/edit"
import { DESIGN_FONTS } from "../shared/fonts"
import type { Range, TranscriptStatus, Word } from "../shared/media-index"
import { ASPECTS, boardDurationMs, DESIGN_SIZES, pageOf, versionOf, type Board, type DesignBoard, type Layer, type Page, type Source, type VideoBoard } from "../shared/project"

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

export interface Index {
  transcript: TranscriptStatus
  transcriptNote?: string
  words: Word[]
  shots: Range[]
  silences: Range[]
  loudnessLufs: number | null
}

// A recording and what eyeoh knows about it.
export interface Recording {
  source: Source
  index: Index
}

// What the AI is asked to work on, and what it knows.
export interface BoardContext {
  board: Board | null // the selected board; null: nothing is, so make new ones
  recording: Recording | null // the recording a video board plays, or the project's first, for a design
  selection: { first: number; last: number } | null // words selected in the script
  playheadMs: number | null // where the recording is
  element?: { path: string; html: string } | null // selected in a design
  takenIds: string[] // board ids in the project, so new boards get new ones
  takenNames: string[]
  pages: Page[] // the project's pages
  page: string | null // the page on the canvas, where new boards go
}

export interface AskHooks {
  step: (text: string) => void // what it's doing, for the chat
  draft: (boards: Board[]) => void // the boards it's changing or made, as they are now
  lookAt: (sourceMs: number) => Promise<string> // a JPEG of that moment, base64
  grabFrame: (sourceMs: number) => Promise<{ url: string; data: string }> // saved full size: its URL, and a preview, base64
  signal: AbortSignal
}

export interface AskResult {
  boards: Board[] // every board it changed or made, as drafts
  pages: Page[] | null // the project's pages, if it added one
  reply: string // what the model said it did
  actions: string[] // what it did, in short: "cut 9 pauses"
  costUsd: number | null // what OpenRouter charged, when it says
}

export class Assistant {
  // Each chat is its own conversation, as in Claude: what was said, and which
  // recordings it has been told about, so "now tighten it more" works.
  private readonly histories = new Map<string, Anthropic.MessageParam[]>()
  private readonly told = new Map<string, Set<string>>()

  constructor(
    private readonly call: ModelCaller,
    private readonly model: string,
  ) {}

  forget(chat: string) {
    this.histories.delete(chat)
    this.told.delete(chat)
  }

  // ask runs a request in a chat: chat names the conversation it belongs to.
  async ask(request: string, ctx: BoardContext, hooks: AskHooks, chat = ctx.board?.id ?? "canvas"): Promise<AskResult> {
    const target = ctx.board
    const history = this.histories.get(chat) ?? []
    const told = new Set(this.told.get(chat))
    const content: Anthropic.ContentBlockParam[] = []
    // The recording's index, the first time this chat is about it.
    if (ctx.recording && !told.has(ctx.recording.source.id)) {
      content.push({ type: "text", text: describeRecording(ctx.recording), cache_control: { type: "ephemeral" } })
      told.add(ctx.recording.source.id)
    }
    const about = target ? describe(target, ctx.recording?.source ?? null) : "Nothing is selected on the canvas: make what's asked for as new design boards."
    content.push({ type: "text", text: `${about}\n${describeFocus(ctx)}\n\nThe request: ${request}` })
    const messages: Anthropic.MessageParam[] = [...history, { role: "user", content }]

    const drafts = new Map<string, Board>(target ? [[target.id, target]] : [])
    const state: ToolState = { ctx, drafts, target: target?.id ?? "", hooks, taken: { ids: new Set(ctx.takenIds), names: new Set(ctx.takenNames) }, pages: [...ctx.pages] }
    const tools = toolsFor(target, ctx.recording !== null)
    const actions: string[] = []
    let cost: number | null = null
    let reply = ""
    for (let round = 0; ; round++) {
      if (round >= MAX_ROUNDS) throw new Error(`the AI took more than ${MAX_ROUNDS} steps; try a smaller request`)
      hooks.step(round === 0 ? (ctx.recording && target?.kind === "video" ? "reading the recording" : target ? "reading the board" : "thinking") : "thinking")
      const res = await this.call({ model: this.model, max_tokens: MAX_TOKENS, system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }], tools, messages }, hooks.signal)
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
          const r = await runTool(use.name, use.input, state)
          if (r.changed) hooks.draft(changedDrafts(drafts, ctx.board))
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
    this.histories.set(chat, messages)
    this.told.set(chat, told)
    const pagesChanged = JSON.stringify(state.pages) !== JSON.stringify(ctx.pages)
    return { boards: changedDrafts(drafts, ctx.board), pages: pagesChanged ? state.pages : null, reply: reply || "Done.", actions, costUsd: cost }
  }
}

// changedDrafts lists the drafts that differ from how they started: the
// target if it changed, and every board made.
function changedDrafts(drafts: Map<string, Board>, original: Board | null): Board[] {
  return [...drafts.values()].filter((b) => !original || b.id !== original.id || b !== original)
}

const SYSTEM = `You edit inside eyeoh, a desktop editor for video and design. You change the person's boards with the tools; you never touch pixels or files. The person watches each change as you make it, and can undo everything you did for one request in a single step.

A video board is a cut of a recording: clips, ranges of the recording that play back to back, plus captions, sound settings and layers (title cards, end cards) drawn over the video. A design board is a still image, such as a thumbnail or a post, made of HTML and CSS at its own size.

Video boards:
- Clip ranges are milliseconds of the recording; words are referred to by their index in the transcript, and words outside the clips are already cut. Layer times are milliseconds of the cut, from its start.
- Use cut_words for speech: it cuts whole words plus a natural part of the pauses around them. Use cut for ranges without words: long pauses, dead air at the start or end, a shot.
- Put every range of one kind in a single call.
- Pauses: unless asked otherwise, shorten pauses longer than about 700 ms and keep about 250 ms of each, so the speech still breathes. Never cut into a word.
- Filler words: um, uh, er, ah, hmm, and "like", "you know", "so" or "I mean" only when they're filler. Repeated words and false starts go only when asked for a tighter cut.
- A layer covers the whole output frame (its size is given) with a transparent background: place what you draw yourself, in pixels. A title card usually lasts 2 to 3 seconds at the start; an end card the last 3 to 5 seconds, often over a dimmed frame.
- Versions in other shapes (make_version): a 9:16 version of a screen recording usually fills the frame around where the action is (focus as fractions of the recording, from the top left), or fits the whole recording with bars when everything on screen matters. Layers stay with the board they were made for.
- Zoom on click: in screen recordings, when the speaker clicks, types or points at something ("click here", "this button"), zoom 1.8 to 2.5 times on it for 1.5 to 3 seconds. Find where it is with look_at; give the point as fractions of the recording's width and height, and times in the cut's time. Don't zoom more than every few seconds.

HTML and CSS, for layers and designs:
- Scripts never run and nothing loads from the internet: no external fonts, images or links. For a picture from the recording, call grab_frame and use the URL it returns in an <img> or a CSS url().
- Fonts: these are bundled and look the same everywhere; use them by name in font-family: ${DESIGN_FONTS.map((f) => `"${f.family}" (${f.use}; weights ${f.weights.replace(" ", "–")})`).join(", ")}. The Mac's own fonts work too.
- Design with care: one clear message, a strong hierarchy, generous margins, few colours, type large enough to read at a glance. Thumbnails need big, short titles and a face or a striking frame.
- The person edits designs by hand too: they move elements (the CSS translate property), retype text and change styles inline. Keep their changes unless asked otherwise, and keep the structure simple, so hand edits are easy: absolutely positioned or flex blocks, one element per piece of text.
- Asked for options, variants or a few directions, make three design boards (create_design) that differ in idea, not just colour: a different layout, type and focus each. Name them for their idea.
- The project has pages, like Figma's: new boards go on the page the person is looking at, unless they ask for another; create_design takes a page name, and makes the page if it's new.
- "This" in a design means the element selected in it, when there is one.

Always:
- "This", "here" and "these words" mean the words selected in the script, or the moment at the playhead.
- Use look_at only when the picture matters to the request; it's slow.
- If a request is unclear, or would remove most of the recording, ask instead of guessing.
- Don't undo what the person did by hand unless asked.

When you're done, answer in one or two short sentences saying what you changed, in plain words: no lists, no markdown, no times unless they help. If you changed nothing, say why.`

const range = z.object({ from_ms: z.number().int().nonnegative(), to_ms: z.number().int().nonnegative() })
const span = z.object({ first: z.number().int().nonnegative(), last: z.number().int().nonnegative() })
const markup = z.string().max(100_000)
const sizeName = z.enum(Object.keys(DESIGN_SIZES) as [keyof typeof DESIGN_SIZES, ...Array<keyof typeof DESIGN_SIZES>])
const px = z.number().int().min(16).max(8192)
const inputs = {
  cut: z.object({ ranges: z.array(range).min(1) }),
  restore: z.object({ ranges: z.array(range).min(1) }),
  cut_words: z.object({ spans: z.array(span).min(1) }),
  restore_words: z.object({ spans: z.array(span).min(1) }),
  keep_only: z.object({ ranges: z.array(range).min(1) }),
  set_captions: z.object({ on: z.boolean() }),
  set_audio: z.object({ denoise: z.boolean().optional(), loudness_lufs: z.number().min(-70).max(0).nullable().optional() }),
  look_at: z.object({ at_ms: z.number().int().nonnegative() }),
  grab_frame: z.object({ at_ms: z.number().int().nonnegative() }),
  add_layer: z.object({ at_ms: z.number().int().nonnegative(), duration_ms: z.number().int().positive(), html: markup, css: markup }),
  update_layer: z.object({ id: z.string(), at_ms: z.number().int().nonnegative().optional(), duration_ms: z.number().int().positive().optional(), html: markup.optional(), css: markup.optional() }),
  remove_layer: z.object({ id: z.string() }),
  create_design: z.object({ name: z.string().min(1).max(60), size: sizeName.optional(), width: px.optional(), height: px.optional(), html: markup, css: markup, page: z.string().min(1).max(60).optional() }),
  make_version: z.object({ aspect: z.enum(Object.keys(ASPECTS) as [keyof typeof ASPECTS, ...Array<keyof typeof ASPECTS>]), mode: z.enum(["fill", "fit"]).optional(), focus_x: z.number().min(0).max(1).optional(), focus_y: z.number().min(0).max(1).optional() }),
  set_framing: z.object({ mode: z.enum(["fill", "fit"]).optional(), focus_x: z.number().min(0).max(1).optional(), focus_y: z.number().min(0).max(1).optional() }),
  add_zoom: z.object({ at_ms: z.number().int().nonnegative(), duration_ms: z.number().int().min(300), x: z.number().min(0).max(1), y: z.number().min(0).max(1), scale: z.number().min(1.1).max(4) }),
  remove_zoom: z.object({ id: z.string() }),
  set_design: z.object({ name: z.string().min(1).max(60).optional(), width: px.optional(), height: px.optional(), html: markup.optional(), css: markup.optional() }),
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false })
const rangesSchema = { type: "array", minItems: 1, items: obj({ from_ms: { type: "integer" }, to_ms: { type: "integer" } }, ["from_ms", "to_ms"]) }
const spansSchema = { type: "array", minItems: 1, items: obj({ first: { type: "integer", description: "index of the first word" }, last: { type: "integer", description: "index of the last word, inclusive" } }, ["first", "last"]) }
const html = { type: "string", description: "the markup inside <body>" }
const css = { type: "string", description: "the stylesheet" }

const TOOL_DEFS: Record<keyof typeof inputs, Anthropic.Tool> = {
  cut_words: { name: "cut_words", description: "Video: cut spans of words from the board, with a natural part of the pauses around them. Each span is the indexes of its first and last word, inclusive.", input_schema: obj({ spans: spansSchema }, ["spans"]) },
  cut: { name: "cut", description: "Video: cut ranges of the recording from the board, in milliseconds of the recording: pauses, dead air, a shot.", input_schema: obj({ ranges: rangesSchema }, ["ranges"]) },
  restore_words: { name: "restore_words", description: "Video: bring back spans of words that were cut.", input_schema: obj({ spans: spansSchema }, ["spans"]) },
  restore: { name: "restore", description: "Video: bring back ranges of the recording that were cut, in milliseconds of the recording.", input_schema: obj({ ranges: rangesSchema }, ["ranges"]) },
  keep_only: { name: "keep_only", description: "Video: make the board play only these ranges of the recording, in recording order; everything else is cut. For short versions and highlights.", input_schema: obj({ ranges: rangesSchema }, ["ranges"]) },
  set_captions: { name: "set_captions", description: "Video: turn the board's captions on or off. Captions show the words that are left, a line at a time, with the word being said lit.", input_schema: obj({ on: { type: "boolean" } }, ["on"]) },
  set_audio: { name: "set_audio", description: "Video: change what export does to the sound: denoise removes steady background noise; loudness_lufs evens out the level to a target (-14 for social video, -16 for podcasts, null to leave it as recorded). Fields left out stay as they are.", input_schema: obj({ denoise: { type: "boolean" }, loudness_lufs: { type: ["number", "null"] } }) },
  look_at: { name: "look_at", description: "See one frame of the recording, at a time in milliseconds of the recording.", input_schema: obj({ at_ms: { type: "integer" } }, ["at_ms"]) },
  grab_frame: { name: "grab_frame", description: "Save a full-size frame of the recording, at a time in milliseconds of the recording, to use in a layer or a design. Returns its URL, for an <img src> or a CSS url(), and shows it to you.", input_schema: obj({ at_ms: { type: "integer" } }, ["at_ms"]) },
  add_layer: { name: "add_layer", description: "Video: draw HTML and CSS over the video for a while, such as a title card or an end card. at_ms and duration_ms are in the cut's time. The layer covers the whole output frame with a transparent background.", input_schema: obj({ at_ms: { type: "integer" }, duration_ms: { type: "integer" }, html, css }, ["at_ms", "duration_ms", "html", "css"]) },
  update_layer: { name: "update_layer", description: "Video: change a layer by its id. Fields left out stay as they are.", input_schema: obj({ id: { type: "string" }, at_ms: { type: "integer" }, duration_ms: { type: "integer" }, html, css }, ["id"]) },
  remove_layer: { name: "remove_layer", description: "Video: remove a layer by its id.", input_schema: obj({ id: { type: "string" } }, ["id"]) },
  create_design: { name: "create_design", description: "Make a new design board: a still image of HTML and CSS. size picks a standard size (thumbnail 1280×720, post 1080×1080, story 1080×1920, card 1920×1080), or give width and height in pixels. page puts it on the page of that name, made if it's new; without it, the board goes on the page the person is looking at.", input_schema: obj({ name: { type: "string" }, size: { type: "string", enum: Object.keys(DESIGN_SIZES) }, width: { type: "integer" }, height: { type: "integer" }, html, css, page: { type: "string", description: "a page name" } }, ["name", "html", "css"]) },
  set_design: { name: "set_design", description: "Design: change the selected design board's HTML, CSS, size or name. Fields left out stay as they are; HTML and CSS replace the whole of each.", input_schema: obj({ name: { type: "string" }, width: { type: "integer" }, height: { type: "integer" }, html, css }) },
  make_version: { name: "make_version", description: "Video: make another version of this board in a new shape (9:16 for Reels, Shorts and TikTok; 1:1; 4:5; 16:9), with the same cut, captions and sound. mode fill crops the recording to fill the frame around (focus_x, focus_y), fractions of the recording from the top left; fit shows all of it with bars.", input_schema: obj({ aspect: { type: "string", enum: Object.keys(ASPECTS) }, mode: { type: "string", enum: ["fill", "fit"] }, focus_x: { type: "number" }, focus_y: { type: "number" } }, ["aspect"]) },
  set_framing: { name: "set_framing", description: "Video: change how the recording fills this board's frame: mode fill or fit, and the focus of a fill, as fractions of the recording from the top left. Fields left out stay as they are.", input_schema: obj({ mode: { type: "string", enum: ["fill", "fit"] }, focus_x: { type: "number" }, focus_y: { type: "number" } }) },
  add_zoom: { name: "add_zoom", description: "Video: zoom in on a point of the recording for a while, easing in and out: zoom on click. at_ms and duration_ms are in the cut's time; x and y are fractions of the recording's width and height from the top left; scale is how far in, 1.1 to 4.", input_schema: obj({ at_ms: { type: "integer" }, duration_ms: { type: "integer" }, x: { type: "number" }, y: { type: "number" }, scale: { type: "number" } }, ["at_ms", "duration_ms", "x", "y", "scale"]) },
  remove_zoom: { name: "remove_zoom", description: "Video: remove a zoom by its id.", input_schema: obj({ id: { type: "string" } }, ["id"]) },
}

// toolsFor lists the actions that make sense for a board, or with nothing
// selected, the ones that make new boards.
function toolsFor(board: Board | null, hasRecording: boolean): Anthropic.Tool[] {
  if (!board) return (["create_design", ...(hasRecording ? (["look_at", "grab_frame"] as const) : [])] as Array<keyof typeof inputs>).map((n) => TOOL_DEFS[n])
  const video: Array<keyof typeof inputs> = ["cut_words", "cut", "restore_words", "restore", "keep_only", "set_captions", "set_audio", "add_layer", "update_layer", "remove_layer", "add_zoom", "remove_zoom", "set_framing", "make_version", "look_at", "grab_frame", "create_design"]
  const design: Array<keyof typeof inputs> = ["set_design", "create_design", ...(hasRecording ? (["look_at", "grab_frame"] as const) : [])]
  return (board.kind === "video" ? video : design).map((n) => TOOL_DEFS[n])
}

interface ToolState {
  ctx: BoardContext
  drafts: Map<string, Board>
  target: string
  hooks: AskHooks
  taken: { ids: Set<string>; names: Set<string> }
  pages: Page[] // as the request leaves them: create_design can add one
}

interface ToolResult {
  changed?: boolean
  action?: string
  content: string | Anthropic.ToolResultBlockParam["content"]
}

async function runTool(name: string, raw: unknown, st: ToolState): Promise<ToolResult> {
  const target = st.drafts.get(st.target)
  const rec = st.ctx.recording
  const needVideo = (): VideoBoard => {
    if (!target) throw new Error(`${name} works on a video board, and none is selected`)
    if (target.kind !== "video") throw new Error(`${name} works on video boards; the selected board is a design`)
    return target
  }
  const needRecording = (): Recording => {
    if (!rec) throw new Error("there's no recording in this project")
    return rec
  }
  const put = (b: Board, action: string, note?: string): ToolResult => {
    const before = st.drafts.get(b.id)
    if (before && JSON.stringify(before) === JSON.stringify(b)) return { content: "That changed nothing." }
    st.drafts.set(b.id, b)
    return { changed: true, action, content: `Done.${note ? ` ${note}` : ""} ${describe(b, rec?.source ?? null)}` }
  }

  switch (name) {
    case "cut":
    case "restore": {
      const board = needVideo()
      const { source } = needRecording()
      const { ranges } = parse(inputs[name], raw)
      let next: VideoBoard = board
      for (const r of ranges) {
        if (r.to_ms <= r.from_ms) throw new Error(`the range ${r.from_ms}–${r.to_ms} ends before it starts`)
        next = edit(next, { kind: name, source: source.id, inMs: r.from_ms, outMs: Math.min(r.to_ms, source.durationMs) }, source)
      }
      return put(next, `${name === "cut" ? "cut" : "restored"} ${count(ranges.length, "range")}`)
    }
    case "cut_words":
    case "restore_words": {
      const board = needVideo()
      const { source, index } = needRecording()
      const { spans } = parse(inputs[name], raw)
      const kind = name === "cut_words" ? "cut" : "restore"
      let next: VideoBoard = board
      for (const s of spans) {
        if (s.last < s.first || s.last >= index.words.length) throw new Error(`there's no span of words ${s.first}–${s.last}; the transcript has words 0–${index.words.length - 1}`)
        next = edit(next, { kind, source: source.id, ...wordsRange(index.words, s.first, s.last, source.durationMs) }, source)
      }
      const n = spans.reduce((sum, s) => sum + s.last - s.first + 1, 0)
      return put(next, `${kind === "cut" ? "cut" : "restored"} ${count(n, "word")}`)
    }
    case "keep_only": {
      const board = needVideo()
      const { source } = needRecording()
      const { ranges } = parse(inputs.keep_only, raw)
      return put(edit(board, { kind: "keep_only", source: source.id, ranges: ranges.map((r) => ({ inMs: r.from_ms, outMs: r.to_ms })) }, source), `kept ${count(ranges.length, "part")}`)
    }
    case "set_captions": {
      const { on } = parse(inputs.set_captions, raw)
      return put(edit(needVideo(), { kind: "captions", enabled: on }, null), on ? "turned captions on" : "turned captions off")
    }
    case "set_audio": {
      const a = parse(inputs.set_audio, raw)
      return put(edit(needVideo(), { kind: "audio", ...(a.denoise !== undefined ? { denoise: a.denoise } : {}), ...(a.loudness_lufs !== undefined ? { loudnessLufs: a.loudness_lufs } : {}) }, null), "changed the sound")
    }
    case "add_layer": {
      const board = needVideo()
      const a = parse(inputs.add_layer, raw)
      const ids = new Set(board.layers.map((l) => l.id))
      let n = board.layers.length + 1
      while (ids.has(`l${n}`)) n++
      const layer: Layer = { id: `l${n}`, atMs: a.at_ms, durationMs: a.duration_ms, html: a.html, css: a.css }
      return put({ ...board, layers: [...board.layers, layer] }, "added a layer", `Its id is ${layer.id}.`)
    }
    case "update_layer": {
      const board = needVideo()
      const a = parse(inputs.update_layer, raw)
      const old = board.layers.find((l) => l.id === a.id)
      if (!old) throw new Error(`there's no layer "${a.id}"; the board has ${board.layers.map((l) => l.id).join(", ") || "none"}`)
      const layer: Layer = { ...old, ...(a.at_ms !== undefined ? { atMs: a.at_ms } : {}), ...(a.duration_ms !== undefined ? { durationMs: a.duration_ms } : {}), ...(a.html !== undefined ? { html: a.html } : {}), ...(a.css !== undefined ? { css: a.css } : {}) }
      return put({ ...board, layers: board.layers.map((l) => (l.id === a.id ? layer : l)) }, "changed a layer")
    }
    case "remove_layer": {
      const board = needVideo()
      const { id } = parse(inputs.remove_layer, raw)
      if (!board.layers.some((l) => l.id === id)) throw new Error(`there's no layer "${id}"`)
      return put({ ...board, layers: board.layers.filter((l) => l.id !== id) }, "removed a layer")
    }
    case "create_design": {
      const a = parse(inputs.create_design, raw)
      const std = a.size ? DESIGN_SIZES[a.size] : DESIGN_SIZES.thumbnail
      const width = a.width ?? std.width
      const height = a.height ?? std.height
      let n = 1
      while (st.taken.ids.has(`d${n}`) || st.drafts.has(`d${n}`)) n++
      let boardName = a.name
      for (let k = 2; st.taken.names.has(boardName) || [...st.drafts.values()].some((b) => b.name === boardName); k++) boardName = `${a.name} ${k}`
      // On the page asked for (made if it's new), else the one on the canvas.
      let page = st.ctx.page ?? st.pages[0]?.id
      if (a.page) {
        const found = st.pages.find((p) => p.name.toLowerCase() === a.page!.trim().toLowerCase())
        if (found) page = found.id
        else {
          let k = 1
          while (st.pages.some((p) => p.id === `p${k}`)) k++
          st.pages.push({ id: `p${k}`, name: a.page.trim() })
          page = `p${k}`
        }
      }
      const design: DesignBoard = { id: `d${n}`, kind: "design", name: boardName, width, height, html: a.html, css: a.css, ...(page ? { page } : {}) }
      const where = st.pages.find((p) => p.id === page)?.name
      return put(design, `made ${boardName}`, where ? `It's on the page "${where}".` : undefined)
    }
    case "make_version": {
      const board = needVideo()
      const a = parse(inputs.make_version, raw)
      let n = 1
      while (st.taken.ids.has(`b${n}`) || st.drafts.has(`b${n}`)) n++
      let name = `${board.name} ${a.aspect}`
      for (let k = 2; st.taken.names.has(name) || [...st.drafts.values()].some((b) => b.name === name); k++) name = `${board.name} ${a.aspect} ${k}`
      const v = versionOf(board, `b${n}`, name, a.aspect)
      const page = pageOf(st.pages, board)
      return put({ ...v, ...(page ? { page } : {}), framing: { mode: a.mode ?? "fill", x: a.focus_x ?? 0.5, y: a.focus_y ?? 0.5 } }, `made ${name}`)
    }
    case "set_framing": {
      const a = parse(inputs.set_framing, raw)
      return put(edit(needVideo(), { kind: "framing", ...(a.mode ? { mode: a.mode } : {}), ...(a.focus_x !== undefined ? { x: a.focus_x } : {}), ...(a.focus_y !== undefined ? { y: a.focus_y } : {}) }, null), "changed the framing")
    }
    case "add_zoom": {
      const a = parse(inputs.add_zoom, raw)
      const next = edit(needVideo(), { kind: "add_zoom", atMs: a.at_ms, durationMs: a.duration_ms, x: a.x, y: a.y, scale: a.scale }, null)
      const added = next.zooms.find((z) => !needVideo().zooms.some((o) => o.id === z.id))
      return put(next, "added a zoom", added ? `Its id is ${added.id}.` : undefined)
    }
    case "remove_zoom": {
      const { id } = parse(inputs.remove_zoom, raw)
      return put(edit(needVideo(), { kind: "remove_zoom", id }, null), "removed a zoom")
    }
    case "set_design": {
      if (!target || target.kind !== "design") throw new Error("set_design works on the selected design board, and none is selected")
      const a = parse(inputs.set_design, raw)
      return put({ ...target, ...(a.name ? { name: a.name } : {}), ...(a.width ? { width: a.width } : {}), ...(a.height ? { height: a.height } : {}), ...(a.html !== undefined ? { html: a.html } : {}), ...(a.css !== undefined ? { css: a.css } : {}) }, `changed ${target.name}`)
    }
    case "look_at":
    case "grab_frame": {
      const { source } = needRecording()
      const { at_ms } = parse(inputs[name], raw)
      if (at_ms > source.durationMs) throw new Error(`the recording is only ${source.durationMs} ms long`)
      if (name === "look_at") {
        st.hooks.step(`looking at ${(at_ms / 1000).toFixed(1)} s`)
        const data = await st.hooks.lookAt(at_ms)
        return { content: [image(data), { type: "text", text: `The recording at ${at_ms} ms.` }] }
      }
      st.hooks.step(`saving the frame at ${(at_ms / 1000).toFixed(1)} s`)
      const frame = await st.hooks.grabFrame(at_ms)
      return { content: [image(frame.data), { type: "text", text: `Saved the frame at ${at_ms} ms, ${source.width}×${source.height}. Its URL: ${frame.url}` }] }
    }
    default:
      throw new Error(`there's no action "${name}"`)
  }
}

function edit(board: VideoBoard, e: Edit, source: Source | null): VideoBoard {
  return applyEdit(board, e, () => source?.durationMs ?? 0)
}

function image(data: string): Anthropic.ImageBlockParam {
  return { type: "image", source: { type: "base64", media_type: "image/jpeg", data } }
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
export function describeRecording({ source: s, index }: Recording): string {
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

// describe is a board as it is now, sent with every request and after every
// change.
export function describe(b: Board, s: Source | null): string {
  return b.kind === "video" ? describeBoard(b, s) : describeDesign(b)
}

export function describeBoard(b: VideoBoard, s: Source | null): string {
  const clips = b.clips.map((c) => `${c.inMs}–${c.outMs}`).join(", ")
  const audio = `denoise ${b.audio.denoise ? "on" : "off"}, loudness ${b.audio.loudnessLufs === null ? "as recorded" : `${b.audio.loudnessLufs} LUFS`}`
  const of = s ? ` of the ${secs(s.durationMs)} recording` : ""
  const layers = b.layers.length === 0 ? "No layers." : `Layers (ms of the cut): ${b.layers.map((l) => `${l.id} ${l.atMs}–${l.atMs + l.durationMs} "${textOf(l.html).slice(0, 60)}"`).join("; ")}.`
  const framing = `Framing: ${b.framing.mode}${b.framing.mode === "fill" ? `, focus (${b.framing.x.toFixed(2)}, ${b.framing.y.toFixed(2)})` : ""}.`
  const zooms = b.zooms.length === 0 ? "No zooms." : `Zooms (ms of the cut): ${b.zooms.map((z) => `${z.id} ${z.atMs}–${z.atMs + z.durationMs} at (${z.x.toFixed(2)}, ${z.y.toFixed(2)}) ×${z.scale}`).join("; ")}.`
  return `The video board "${b.name}" (${b.output.width}×${b.output.height}) plays ${secs(boardDurationMs(b))}${of} as ${count(b.clips.length, "clip")}${clips ? ` (ms of the recording): ${clips}` : ""}. Captions ${b.captions.enabled ? "on" : "off"}. Audio: ${audio}. ${framing} ${zooms} ${layers}`
}

export function describeDesign(b: DesignBoard): string {
  return `The design board "${b.name}" is ${b.width}×${b.height} px.\nIts HTML:\n${b.html}\nIts CSS:\n${b.css}`
}

function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
}

function describeFocus(ctx: BoardContext): string {
  const parts: string[] = []
  if (ctx.selection && ctx.recording) {
    const { first, last } = ctx.selection
    const text = ctx.recording.index.words.slice(first, last + 1).map((w) => w.text).join(" ")
    parts.push(`Selected in the script: words ${first}–${last} ("${text.length > 200 ? `${text.slice(0, 200)}…` : text}").`)
  }
  if (ctx.playheadMs !== null && ctx.board?.kind === "video") parts.push(`The playhead is at ${ctx.playheadMs} ms of the recording.`)
  if (ctx.pages.length > 0) parts.push(`Pages: ${ctx.pages.map((p) => `"${p.name}"${p.id === ctx.page ? " (on the canvas now)" : ""}`).join(", ")}.`)
  if (ctx.element && ctx.board?.kind === "design") parts.push(`Selected in the design: the element at path ${ctx.element.path} (child indexes from <body>): ${ctx.element.html.length > 800 ? `${ctx.element.html.slice(0, 800)}…` : ctx.element.html}`)
  return parts.join(" ")
}
