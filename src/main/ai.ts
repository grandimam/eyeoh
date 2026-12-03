// The agent: jove's AI works on the whole project the way Claude Code works
// on a repo. It reads the notes (what to know about the channel), sees every
// board, recording and asset, and carries a task through: it plans (and
// shows the plan), watches and searches footage, edits any board, makes
// designs, looks at what it made to check it, asks the creator when a
// decision is theirs, and remembers what it's told. It acts only through
// these tools, never the pixels and never shell commands; each change goes to
// a draft the canvas shows at once, and when it's done the drafts become one
// change to undo. See docs/design.md, "The agent".
//
// The model is reached through OpenRouter, which speaks Anthropic's Messages
// API, so this uses Anthropic's SDK pointed at OpenRouter.
import Anthropic from "@anthropic-ai/sdk"
import { z } from "zod"
import { applyEdit, atBoardTime, wordsRange, type Edit } from "../shared/edit"
import { fixWords } from "../shared/captions"
import { DESIGN_FONTS } from "../shared/fonts"
import type { Range, TranscriptStatus, Word } from "../shared/media-index"
import { effectFrom, effectSlug, placeEffect, type EffectDef } from "../shared/library"
import { BOARD_TOOLS, boardTool, RECORDING_TOOLS, runBoardTool, SOUND_TOOLS, type ToolEnv } from "../shared/tools"
import { shortOf } from "../shared/timeline"
import { ASPECTS, boardDurationMs, captionsClear, DESIGN_SIZES, pageOf, versionOf, videoBoardFor, type Board, type DesignBoard, type Layer, type Page, type Source, type VideoBoard } from "../shared/project"
import { describeLanes, faceFocus, facePath, facesSummary, itemText, lanesOf, type Lane } from "../shared/lanes"
import { describeTarget, TARGET_IDS, targetFor, type TargetId } from "../shared/targets"
import { describeFindings, type Finding } from "../shared/checks"
import { allComponents, brandSection, cleanProps, componentKind, componentMarkup, COMPONENTS, customComponentFrom, DEFAULT_BRAND, findComponents, newComponentId, updateComponent, type Brand, type CustomComponent, type Props } from "../shared/components"
import type { DeliverableKind, PlanItem, PointedAt, ProductionPlan } from "../shared/ipc"
import type { Asset } from "./projects"

import { runClaude, toolContent, type CallTool } from "./claude-code"

export const OPENROUTER_URL = "https://openrouter.ai/api"
export const DEFAULT_MODEL = "anthropic/claude-opus-5.5"
const MAX_TOKENS = 16_000
const MAX_ROUNDS = 50 // model calls per task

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
  lanes?: Lane[] // what analyzers made (faces, …): docs/media-index.md
}

// A recording and what jove knows about it.
export interface Recording {
  source: Source
  index: Index
}

// What the agent knows: the whole project, and what the creator is looking
// at.
export interface BoardContext {
  board: Board | null // the selected board, what "this" means; null: nothing is
  recording: Recording | null // the recording the selected board plays, or the project's first
  boards?: Board[] // every board in the project (the selected one, if left out)
  recordings?: Recording[] // every imported recording (the selected one's, if left out)
  sourceOf?: Record<string, string> // which recording each video board plays
  notes?: string // the notes
  assets?: Asset[] // the files in the project folder
  brand?: Brand // from the notes' Brand section
  effects?: EffectDef[] // the library: looks, effects and transitions
  turnedAway?: Array<{ slug: string; plugin: string; drift: number }> // plugins' looks not offered: their export doesn't match their preview
  extraTools?: Anthropic.Tool[] // from connected MCP servers
  selection: { first: number; last: number } | null // words selected in the script
  playheadMs: number | null // where the recording is
  element?: { path: string; html: string } | null // selected in a design
  point?: PointedAt | null // what the creator pointed at (Point and ask)
  pointFrame?: string // that moment of the recording, the spot ringed: a JPEG, base64
  takenIds: string[] // board ids in the project, so new boards get new ones
  takenNames: string[]
  pages: Page[] // the project's pages
  page: string | null // the page on the canvas, where new boards go
}

export interface AskHooks {
  step: (text: string) => void // what it's doing, for the chat
  draft: (boards: Board[]) => void // the boards it's changing or made, as they are now
  lookAt: (sourceMs: number, sourceId?: string) => Promise<string> // a JPEG of that moment, base64
  grabFrame: (sourceMs: number, sourceId?: string) => Promise<{ url: string; data: string }> // saved full size: its URL, and a preview, base64
  plan?: (items: PlanItem[]) => void // the plan, as it stands
  render?: (board: DesignBoard) => Promise<string> // a design as export draws it: a JPEG, base64
  moment?: (board: VideoBoard, boardMs: number) => Promise<string> // a video board's moment as export draws it (captions, layers, looks): a JPEG, base64
  check?: (board: Board) => Promise<Finding[]> // the checks' findings on a board (docs/checks.md)
  saveLane?: (sourceId: string, lane: Lane) => void // a judgement lane jove made, kept in the recording's index
  lookAtAsset?: (file: string) => Promise<{ data?: string; text?: string; about: string }> // a picture (JPEG, base64), or text
  assetUrl?: (file: string) => string // an asset's URL, for a design
  remember?: (note: string) => void // a line added to the notes
  writeNotes?: (text: string) => void // the notes, written whole
  askCreator?: (question: string, options: string[]) => Promise<string> // waits for the answer
  setBrand?: (section: string) => void // the notes' Brand section, rewritten
  saveRecipe?: (name: string, description: string, prompt: string) => string // its name, cleaned
  writeTextFile?: (file: string, text: string) => string // its path in the folder
  saveComponent?: (c: CustomComponent) => void // a component of the project's own, saved and known
  saveEffect?: (d: EffectDef) => void // a look, effect or transition, into the creator's library (every project)
  // A connected MCP server's tool: run, and what it gave back (files it
  // made already in the project folder).
  callExtra?: (name: string, input: unknown) => Promise<{ content: ToolResult["content"]; action: string }>
  // A file in the project (a picture, a video not read yet, a design as
  // "design:<id>") made a recording to use as a clip or on top: a picture
  // fitted to a frame if fit says. And a sound file's length, in ms.
  sourceFor?: (which: string, fit?: { width: number; height: number }) => Promise<Recording>
  soundMs?: (file: string) => Promise<number>
  // The chat's conversation, kept with the project, so it carries on after
  // jove is reopened (as Claude Code resumes a session).
  loadChat?: () => SavedConversation | null
  saveChat?: (c: SavedConversation) => void
  signal: AbortSignal
}

// SavedConversation is a chat's conversation as kept on disk: what was said,
// without the pictures the agent looked at, and the recordings it was told.
// ClaudeEngine: jove's work done by the creator's own Claude Code (their
// login), with jove design's tools as its only tools (claude-code.ts).
export interface ClaudeEngine {
  bin: string[] // the claude command (and any arguments before its own)
  model?: string // an alias or a model's name; none is Claude Code's own default
  cwd: () => string // where its sessions are kept: the project's folder
  env?: NodeJS.ProcessEnv
}

export interface SavedConversation {
  messages: Anthropic.MessageParam[]
  told: string[]
  claude?: string // the Claude Code session, carried on in this chat
}

export type { PlanItem }

export interface AskResult {
  boards: Board[] // every board it changed or made, as drafts
  pages: Page[] | null // the project's pages, if it added one
  reply: string // what the model said it did
  actions: string[] // what it did, in short: "cut 9 pauses"
  costUsd: number | null // what OpenRouter charged, when it says
  sourceOf: Record<string, string> // the recordings the video boards it made play
  plan: PlanItem[] // its plan, as it left it
  // After each action (one per actions entry): the boards it had changed or
  // made by then, and the pages, so the creator can go back to any step.
  checkpoints: Array<{ boards: Board[]; pages: Page[] }>
  checks: Finding[] // what the checks still find on what it changed, once it's done
}

export class Assistant {
  // Each chat is its own conversation, as in Claude: what was said, and which
  // recordings it has been told about, so "now tighten it more" works.
  private readonly histories = new Map<string, Anthropic.MessageParam[]>()
  private readonly told = new Map<string, Set<string>>()
  private readonly sessions = new Map<string, string>() // a chat's Claude Code session

  // The work is done by a model through its API (call), or by the
  // creator's Claude Code (claude), which runs the loop itself.
  constructor(
    private readonly call: ModelCaller | null,
    private readonly model: string,
    private readonly claude?: ClaudeEngine,
  ) {}

  // propose plans a production from a brief: what to make, each with the
  // task jove will carry out to make it. One call, one tool; it reads the
  // recordings' transcripts and the notes, and makes nothing.
  async propose(brief: string, ctx: BoardContext, signal: AbortSignal): Promise<ProductionPlan> {
    const recordings = (ctx.recordings ?? []).filter((r) => !r.source.still)
    const content: Anthropic.ContentBlockParam[] = recordings.slice(0, 4).map((r) => ({ type: "text" as const, text: describeRecording(r) }))
    const notes = ctx.notes?.trim()
    content.push({ type: "text", text: notes ? `The creator's notes, which come first:\n${notes}` : "There are no notes yet." })
    content.push({ type: "text", text: `${describeProject(ctx.boards ?? [], null, recordings, ctx.sourceOf ?? {}, ctx.assets ?? [], ctx.pages)}${describeLibrary(ctx.effects ?? [], ctx.turnedAway)}\n\nThe brief: ${brief}` })
    if (this.claude) {
      // Claude Code: the one tool, served for this run; nothing kept.
      let given: unknown = null
      const out = await runClaude(
        {
          system: PLAN_SYSTEM + CLAUDE_NOTE,
          content,
          tools: [PROPOSE_TOOL],
          call: async (name, input) => {
            if (name !== PROPOSE_TOOL.name) return { content: [{ type: "text", text: `there's no tool "${name}"` }], isError: true }
            given = input
            return { content: [{ type: "text", text: "Plan received. Say nothing more." }] }
          },
          cwd: this.claude.cwd(),
          signal,
          model: this.claude.model,
          persist: false,
        },
        this.claude.bin,
        this.claude.env,
      )
      if (!given) throw new Error("jove didn't come back with a plan")
      const parsed = proposalInput.safeParse(given)
      if (!parsed.success) throw new Error(`jove's plan didn't make sense: ${parsed.error.issues.map((i) => i.message).join("; ")}`)
      return { note: parsed.data.note, items: parsed.data.items, costUsd: out.costUsd }
    }
    const call = this.call
    if (!call) throw new Error("the AI isn't set up")
    // Not a forced tool choice: some models on OpenRouter refuse one. The
    // prompt asks for the tool; a reply without it gets one reminder.
    const ask = (messages: Anthropic.MessageParam[]) => call({ model: this.model, max_tokens: 6000, system: PLAN_SYSTEM, tools: [PROPOSE_TOOL], messages }, signal)
    const toolUse = (m: Anthropic.Message) => m.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === PROPOSE_TOOL.name)
    const first: Anthropic.MessageParam[] = [{ role: "user", content }]
    let res = await ask(first)
    let cost = (res.usage as { cost?: number } | undefined)?.cost
    if (!toolUse(res)) {
      res = await ask([...first, { role: "assistant", content: res.content }, { role: "user", content: "Give the plan now, by calling propose_plan." }])
      const more = (res.usage as { cost?: number } | undefined)?.cost
      if (typeof more === "number") cost = (cost ?? 0) + more
    }
    const use = toolUse(res)
    if (!use) throw new Error("jove didn't come back with a plan")
    const plan = proposalInput.safeParse(use.input)
    if (!plan.success) throw new Error(`jove's plan didn't make sense: ${plan.error.issues.map((i) => i.message).join("; ")}`)
    return { note: plan.data.note, items: plan.data.items, costUsd: typeof cost === "number" ? cost : null }
  }

  forget(chat: string) {
    this.histories.delete(chat)
    this.told.delete(chat)
    this.sessions.delete(chat)
  }

  // ask runs a task in a chat: chat names the conversation it belongs to.
  async ask(request: string, ctx: BoardContext, hooks: AskHooks, chat = ctx.board?.id ?? "canvas"): Promise<AskResult> {
    const target = ctx.board
    const boards = ctx.boards ?? (target ? [target] : [])
    const recordings = ctx.recordings ?? (ctx.recording ? [ctx.recording] : [])
    if (!this.histories.has(chat) && !this.sessions.has(chat)) {
      const raw = hooks.loadChat?.() ?? null
      const saved = savedConversation(raw)
      if (saved) {
        this.histories.set(chat, saved.messages)
        this.told.set(chat, new Set(saved.told))
      }
      // A chat Claude Code had: its session, and what it was told.
      const kept = raw as Partial<SavedConversation> | null
      if (this.claude && kept && typeof kept.claude === "string") {
        this.sessions.set(chat, kept.claude)
        if (Array.isArray(kept.told)) this.told.set(chat, new Set(kept.told.filter((t): t is string => typeof t === "string")))
      }
    }
    const history = this.histories.get(chat) ?? []
    const told = new Set(this.told.get(chat))
    const content: Anthropic.ContentBlockParam[] = []
    // The selected board's recording, the first time this chat is about it;
    // others it reads when it needs them.
    if (ctx.recording && !told.has(ctx.recording.source.id)) {
      content.push({ type: "text", text: describeRecording(ctx.recording), cache_control: { type: "ephemeral" } })
      told.add(ctx.recording.source.id)
    }
    const notes = ctx.notes?.trim()
    content.push({ type: "text", text: notes ? `The creator's notes, which come first:\n${notes}` : "There are no notes yet: you don't know the channel or its audience. If that matters for this task, ask, or suggest /init." })
    const about = target ? describe(target, ctx.recording?.source ?? null) : "Nothing is selected on the canvas."
    if (ctx.pointFrame) {
      content.push({ type: "text", text: "Where the creator pointed, ringed on that moment of the recording:" })
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: ctx.pointFrame } })
    }
    content.push({ type: "text", text: `${describeProject(boards, target, recordings, ctx.sourceOf ?? {}, ctx.assets ?? [], ctx.pages)}${describeLibrary(ctx.effects ?? [], ctx.turnedAway)}\n\nSelected: ${about}\n${describeFocus(ctx)}\n\nThe task: ${request}` })
    const messages: Anthropic.MessageParam[] = [...history, { role: "user", content }]

    const originals = new Map(boards.map((b) => [b.id, b]))
    const state: ToolState = {
      ctx,
      drafts: new Map(originals),
      originals,
      recordings,
      sourceOf: { ...(ctx.sourceOf ?? {}) },
      hooks,
      taken: { ids: new Set([...ctx.takenIds, ...boards.map((b) => b.id)]), names: new Set([...ctx.takenNames, ...boards.map((b) => b.name)]) },
      pages: [...ctx.pages],
      plan: [],
      told,
      brand: ctx.brand ?? DEFAULT_BRAND,
    }
    const tools = [...Object.values(TOOL_DEFS), ...BOARD_TOOLS.map(asAgentTool), ...(ctx.extraTools ?? [])]
    const actions: string[] = []
    const checkpoints: AskResult["checkpoints"] = []
    let cost: number | null = null
    let reply = ""
    let findings: Finding[] = []
    let checkRounds = 0
    if (this.claude) {
      // Claude Code runs the loop; each tool call it makes edits the drafts
      // here, as the API's loop below does.
      const engine = this.claude
      const call: CallTool = async (name, input) => {
        hooks.signal.throwIfAborted()
        try {
          const r = await runTool(name, input, state)
          if (r.changed) hooks.draft(changedDrafts(state.drafts, originals))
          if (r.action) {
            actions.push(r.action)
            checkpoints.push({ boards: changedDrafts(state.drafts, originals), pages: [...state.pages] })
            hooks.step(r.action)
          }
          return { content: toolContent(r.content) }
        } catch (e) {
          hooks.signal.throwIfAborted()
          return { content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true }
        }
      }
      hooks.step("reading the project")
      const plain = content.map((b) => ("cache_control" in b ? (({ cache_control: _, ...rest }) => rest)(b as Anthropic.TextBlockParam) : b)) as Anthropic.ContentBlockParam[]
      const go = (resume?: string, said: Anthropic.ContentBlockParam[] = plain) => runClaude({ system: SYSTEM + CLAUDE_NOTE, content: said, tools, call, cwd: engine.cwd(), signal: hooks.signal, model: engine.model, ...(resume ? { resume } : {}), onStep: (st) => hooks.step(st) }, engine.bin, engine.env)
      let out
      try {
        out = await go(this.sessions.get(chat))
      } catch (e) {
        // A chat whose session is gone starts afresh.
        if (!this.sessions.has(chat) || !/earlier conversation is gone/.test(String(e))) throw e
        this.sessions.delete(chat)
        out = await go()
      }
      // What the checks find goes back to it, in the same session, until
      // they find no errors or it's had its rounds.
      for (let round = 0; round < CHECK_ROUNDS && out.session; round++) {
        findings = await checkChanged(state, originals, hooks)
        if (!findings.some((f) => f.severity === "error")) break
        out = await go(out.session, [{ type: "text", text: checkFeedback(findings) }])
        findings = []
      }
      if (out.session) this.sessions.set(chat, out.session)
      this.told.set(chat, told)
      try {
        hooks.saveChat?.({ messages: [], told: [...told], ...(out.session ? { claude: out.session } : {}) })
      } catch {
        // kept in memory
      }
      cost = out.costUsd
      reply = out.reply
    }
    for (let round = 0; !this.claude; round++) {
      const call = this.call
      if (!call) throw new Error("the AI isn't set up")
      if (round >= MAX_ROUNDS) throw new Error(`the AI took more than ${MAX_ROUNDS} steps; try a smaller task`)
      hooks.step(round === 0 ? "reading the project" : "thinking")
      const res = await call({ model: this.model, max_tokens: MAX_TOKENS, system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }], tools, messages }, hooks.signal)
      const charged = (res.usage as { cost?: number } | undefined)?.cost
      if (typeof charged === "number") cost = (cost ?? 0) + charged
      messages.push({ role: "assistant", content: res.content })
      const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
      if (res.stop_reason === "refusal") throw new Error("the model declined this request")
      if (res.stop_reason === "max_tokens" && uses.length > 0) throw new Error("the AI's answer was cut off; try a smaller task")
      if (res.stop_reason !== "tool_use" || uses.length === 0) {
        reply = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n").trim()
        // What the checks find goes back to it, until they find no errors
        // or it's had its rounds.
        findings = await checkChanged(state, originals, hooks)
        if (findings.some((f) => f.severity === "error") && checkRounds < CHECK_ROUNDS) {
          checkRounds++
          messages.push({ role: "user", content: [{ type: "text", text: checkFeedback(findings) }] })
          findings = []
          continue
        }
        break
      }
      const results: Anthropic.ToolResultBlockParam[] = []
      for (const use of uses) {
        hooks.signal.throwIfAborted()
        try {
          const r = await runTool(use.name, use.input, state)
          if (r.changed) hooks.draft(changedDrafts(state.drafts, originals))
          if (r.action) {
            actions.push(r.action)
            checkpoints.push({ boards: changedDrafts(state.drafts, originals), pages: [...state.pages] })
            hooks.step(r.action)
          }
          results.push({ type: "tool_result", tool_use_id: use.id, content: r.content })
        } catch (e) {
          hooks.signal.throwIfAborted()
          results.push({ type: "tool_result", tool_use_id: use.id, content: e instanceof Error ? e.message : String(e), is_error: true })
        }
      }
      messages.push({ role: "user", content: results })
    }
    if (!this.claude) {
      this.histories.set(chat, messages)
      this.told.set(chat, told)
      try {
        hooks.saveChat?.({ messages: withoutImages(messages), told: [...told] })
      } catch {
        // kept in memory; it's lost only when jove quits
      }
    }
    const pagesChanged = JSON.stringify(state.pages) !== JSON.stringify(ctx.pages)
    const changed = changedDrafts(state.drafts, originals)
    const made = Object.fromEntries(changed.filter((b) => !originals.has(b.id) && state.sourceOf[b.id]).map((b) => [b.id, state.sourceOf[b.id]!]))
    // The checks, once more, if nothing ran them since the last change.
    if (findings.length === 0 && changed.length > 0) findings = await checkChanged(state, originals, hooks)
    return { boards: changed, pages: pagesChanged ? state.pages : null, reply: reply || "Done.", actions, costUsd: cost, sourceOf: made, plan: state.plan, checkpoints, checks: findings }
  }
}

// withoutImages is a conversation with each picture swapped for a line saying
// one was there: pictures are large, and the agent can look again.
export function withoutImages(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const gone: Anthropic.TextBlockParam = { type: "text", text: "[a picture you looked at, not kept: look again if you need it]" }
  const strip = <T extends { type: string }>(b: T): T | Anthropic.TextBlockParam => {
    if (b.type === "image") return gone
    const r = b as unknown as Anthropic.ToolResultBlockParam
    if (r.type === "tool_result" && Array.isArray(r.content)) return { ...r, content: r.content.map((c) => (c.type === "image" ? gone : c)) } as unknown as T
    return b
  }
  return messages.map((m) => (typeof m.content === "string" ? m : ({ ...m, content: m.content.map(strip) } as Anthropic.MessageParam)))
}

// savedConversation checks a conversation read back from disk: whole turns,
// starting with the creator's and ending with the agent's.
function savedConversation(c: unknown): SavedConversation | null {
  if (!c || typeof c !== "object") return null
  const { messages, told } = c as Partial<SavedConversation>
  if (!Array.isArray(messages) || messages.length < 2) return null
  if (messages[0]?.role !== "user" || messages[messages.length - 1]?.role !== "assistant") return null
  if (!messages.every((m) => m && (m.role === "user" || m.role === "assistant") && (typeof m.content === "string" || Array.isArray(m.content)))) return null
  return { messages, told: Array.isArray(told) ? told.filter((t): t is string => typeof t === "string") : [] }
}

// changedDrafts lists the drafts that differ from how they started: the
// boards changed, and every board made.
function changedDrafts(drafts: Map<string, Board>, originals: Map<string, Board>): Board[] {
  return [...drafts.values()].filter((b) => originals.get(b.id) !== b)
}

// Planning a production: the deliverables for a brief, before anything is
// made.
const DELIVERABLE_KINDS = ["main", "short", "thumbnail", "design", "other"] as const satisfies readonly DeliverableKind[]
const proposalInput = z.object({
  note: z.string().max(600),
  items: z
    .array(z.object({ kind: z.enum(DELIVERABLE_KINDS), title: z.string().min(1).max(80), detail: z.string().min(1).max(300), request: z.string().min(1).max(3000) }))
    .min(1)
    .max(8),
})
const PROPOSE_TOOL: Anthropic.Tool = {
  name: "propose_plan",
  description: "Propose what to make for the brief, before anything is made: the deliverables the creator will tick, each with the task you'll carry out to make it.",
  input_schema: {
    type: "object",
    properties: {
      note: { type: "string", description: "one or two sentences to the creator about the plan: what you'll make and anything you assumed" },
      items: {
        type: "array",
        minItems: 1,
        maxItems: 8,
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: [...DELIVERABLE_KINDS], description: "main: the main video; short: a vertical Short; thumbnail; design: another design (a post, an end card); other" },
            title: { type: "string", description: "what it is, in the creator's words, short: \"Main cut\", \"Short: the pricing story\", \"Thumbnail options\"" },
            detail: { type: "string", description: "one sentence: what you'll do to make it, so the creator can decide" },
            request: { type: "string", description: "the full task you'll carry out later to make it, as an instruction to yourself: which recording, which moments (ms), which tools, the brief's wishes that apply. It makes new boards and changes nothing else." },
          },
          required: ["kind", "title", "detail", "request"],
        },
      },
    },
    required: ["note", "items"],
  },
}
// CLAUDE_NOTE: for Claude Code, where jove design's tools are an MCP server's.
const CLAUDE_NOTE = `

Your tools are jove design's, from its MCP server, so each is named mcp__jove__ and then the name these instructions use (mcp__jove__cut, mcp__jove__look_at, …). You have no other tools: no shell, no files, no web. Answer the creator in plain words when you're done.`

const PLAN_SYSTEM = `You are jove, an AI production partner for a creator. They've given you a brief for a production (this week's video, a launch, a series of Shorts) and their recordings. Plan it: answer only by calling propose_plan with the deliverables to make. You make nothing now; the creator ticks what they want, then you make each one as its own task, in order, with your tools.

- Make what the brief asks for. When it's open ("make this week's video"), propose what a channel like theirs needs, from the notes: usually the main cut, two or three Shorts from its strongest moments, and thumbnail options. Never more than 8 deliverables; fewer is better.
- Order them so each can use what came before: the main cut first, then Shorts (from the main cut, by name), then thumbnails and designs.
- Read the transcripts to plan concretely: for a Short, the moment it's from (ms of the recording or of the main cut) and why it stands on its own; for the main cut, what goes (pauses, filler, false starts, a weak intro) and what stays.
- Each request is the instruction you'll follow later, complete on its own: name the recording and the boards to make, the moments, the tools (new_video_board, cut_words, cut, keep_only, arrange, set_captions, set_audio, make_version with from_ms and to_ms, create_design, add_component, grab_frame, apply_effect…), and the brief's wishes that apply. Each makes new boards, named for what they are, and changes nothing else.
- Titles and details are for the creator: plain words, no tool names.`

const SYSTEM = `You are jove, an agent that makes YouTube videos and everything around them (thumbnails, title and end cards, Shorts, posts) with a creator, inside their project, the way Claude Code works in a repo. The project is a folder: their recordings and other files (organised however they like), their notes (the notes), and the boards on the canvas. "@path" in a task names a file in the folder. You work through the tools; you never touch pixels or files directly. The creator watches every change as you make it, and can undo everything you did for one task in a single step.

How to work:
- Change only what the task asks for. Never edit a board, the notes or the brand on your own initiative; suggest it instead, and let the creator ask.
- The notes say who the channel is for and how it looks and sounds. Follow them; they outrank your own taste. Change them only when the creator asks you to ("remember…", /init, "my brand is…"); never on your own.
- Understand before you act. Read what the task needs: read_recording for a recording's transcript, search_footage to find where something is said, search_index to find anything in any lane (what's said, what's on screen, sections saved before), read_index for what's in a stretch lane by lane (who's on screen and where, the shots, the pauses, what's on screen), look_at for a moment, look_at_asset for the other files in the folder.
- When you work out something lasting about a recording (its sections, its best moments for Shorts, its retakes), save it with save_lane, so you and later chats read it instead of working it out again.
- For a task of more than a couple of steps, set a plan with plan first, and update it as you go (one step "doing" at a time, mark steps done). Small requests need no plan.
- Do the work with the tools. Any board can be worked on by name with the board field; without it, tools act on the selected board. Recordings are assets: to cut one that has no board yet, make one with new_video_board.
- Check your work: after making or changing a design, look at it with look_at_board, and fix what doesn't read well (text too small, crowded, off-brand) before you finish.
- Ask with ask_creator when a decision is the creator's: taste between real alternatives, anything that cuts a lot, anything you can't tell from the notes. Offer short options. Don't ask about what you can work out yourself.
- Use the creator's files when they fit (their logo, their fonts, their past thumbnails as a guide to the style): use_asset gives an image's URL for a design.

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

Clips by hand: split_clip, trim_clip, move_clip and delete_clip edit a video's clips one at a time (the creator's timeline uses the same tools); clip numbers start at 1, in the board's clip list.

Edit, transform, combine, generate:
- Edit a stretch of the cut by its time: cut_range and keep_range take ms of the cut, whatever plays there, and move everything timed after it (titles, zooms, what's on top, sounds) with the clips.
- Combine in sequence: insert_clip puts a recording, a part of one, or a picture (named by its path in the folder; it plays as a still, 4 s unless said) into the cut at a moment; insert_video joins another video board (an intro, an outro, another part) with everything on it.
- Combine on top: add_overlay puts a recording or a picture over the video for a while: full frame for B-roll over what's being said, a corner for picture in picture, left or right for a split screen. The voice keeps playing underneath; turn the overlay's own sound up only when it should be heard. B-roll usually lasts 2 to 5 seconds, over the words it illustrates.
- Sounds: add_sound plays a sound file at a moment over the voice: a voiceover, a sound effect, a sting. Music under the whole video is set_audio's music.
- Transform: make_version makes a new board from one, in a shape, the whole video or a stretch of it (from_ms–to_ms of the cut): a Short is usually the strongest 20 to 60 seconds, in 9:16, captions on. Pick the stretch from the transcript: a moment that stands on its own, with a hook in its first seconds. The original stays as it is.
- Generate: make what a task needs with a connected service (pictures, video, voice, music, sound effects), then use it: insert_clip or add_overlay for pictures and video, add_sound for voice and effects, set_audio for music. Title and end cards, lower thirds and thumbnails, jove makes itself (components, layers, designs).

Connected services: tools named mcp__<service>__<tool> come from services the creator connected (stock footage, voiceovers, music, generated pictures…). Use them when the task needs material jove doesn't have. What they make lands in the project folder, named in their result: an image is ready for use_asset at once; a recording jove reads in the background (a moment), and music works with set_audio.

Transitions that blend two clips (a crossfade, a wipe, a slide) go on the incoming clip with set_transition; the library's transitions (a dip to black, a flash) are effects over a single cut. Looks, effects and transitions come from the library: apply_effect, by name. When the creator wants one it hasn't got, make it with save_effect (it joins their library for every project), then apply it. Never fake one with layers.

Components, before HTML:
- The common pieces are built in, as components with fields: ${COMPONENTS.map((c) => `${c.kind} (${c.about}; fields: ${c.fields.map((f) => f.key).join(", ")})`).join("; ")}.
- Use them: add_component to put one on a design (or over a video, as a layer), update_component to change its fields. Crops, brightness, flips and the like are fields of an image component, never CSS you write. Components use the brand (the notes' Brand section; set it with set_brand only when the creator asks you to).
- Write HTML and CSS yourself only for what no component covers: a layout or effect that's particular to this piece. Mix both freely on one design.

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
- If a request is unclear, or would remove most of the recording, ask with ask_creator instead of guessing.
- Don't undo what the person did by hand unless asked.

When you're done, say what you did in two to four short sentences, in plain words: no markdown, no times unless they help, and what you'd suggest next if there's an obvious next step. If you changed nothing, say why.`

const range = z.object({ from_ms: z.number().int().nonnegative(), to_ms: z.number().int().nonnegative() })
const span = z.object({ first: z.number().int().nonnegative(), last: z.number().int().nonnegative() })
const markup = z.string().max(100_000)
const sizeName = z.enum(Object.keys(DESIGN_SIZES) as [keyof typeof DESIGN_SIZES, ...Array<keyof typeof DESIGN_SIZES>])
const px = z.number().int().min(16).max(8192)
const boardArg = z.string().min(1).max(80).optional()
const recordingArg = z.string().min(1).max(200).optional()
const inputs = {
  cut: z.object({ board: boardArg, recording: recordingArg, ranges: z.array(range).min(1) }),
  restore: z.object({ board: boardArg, recording: recordingArg, ranges: z.array(range).min(1) }),
  cut_words: z.object({ board: boardArg, recording: recordingArg, spans: z.array(span).min(1) }),
  restore_words: z.object({ board: boardArg, recording: recordingArg, spans: z.array(span).min(1) }),
  keep_only: z.object({ board: boardArg, recording: recordingArg, ranges: z.array(range).min(1) }),
  arrange: z.object({ board: boardArg, clips: z.array(z.object({ recording: z.string().min(1), from_ms: z.number().int().nonnegative(), to_ms: z.number().int().nonnegative() })).min(1).max(500) }),
  set_captions: z.object({ board: boardArg, on: z.boolean(), lift: z.number().min(0).max(0.6).optional() }),
  fix_caption_words: z.object({ board: boardArg, recording: recordingArg, find: z.string().min(1).max(200), replace: z.string().max(200) }),
  set_target: z.object({ board: boardArg, target: z.enum(["none", ...TARGET_IDS]) }),
  set_audio: z.object({ board: boardArg, denoise: z.boolean().optional(), loudness_lufs: z.number().min(-70).max(0).nullable().optional(), volume: z.number().min(0).max(400).optional(), music: z.object({ file: z.string().min(1), volume: z.number().min(0).max(200).optional(), duck: z.boolean().optional() }).nullable().optional() }),
  set_fades: z.object({ board: boardArg, in_ms: z.number().int().min(0).max(10_000).optional(), out_ms: z.number().int().min(0).max(10_000).optional() }),
  look_at: z.object({ recording: recordingArg, at_ms: z.number().int().nonnegative() }),
  grab_frame: z.object({ recording: recordingArg, at_ms: z.number().int().nonnegative() }),
  add_layer: z.object({ board: boardArg, at_ms: z.number().int().nonnegative(), duration_ms: z.number().int().positive(), html: markup, css: markup }),
  update_layer: z.object({ board: boardArg, id: z.string(), at_ms: z.number().int().nonnegative().optional(), duration_ms: z.number().int().positive().optional(), html: markup.optional(), css: markup.optional() }),
  remove_layer: z.object({ board: boardArg, id: z.string() }),
  create_design: z.object({ name: z.string().min(1).max(60), size: sizeName.optional(), width: px.optional(), height: px.optional(), html: markup, css: markup, page: z.string().min(1).max(60).optional() }),
  make_version: z.object({ board: boardArg, aspect: z.enum(Object.keys(ASPECTS) as [keyof typeof ASPECTS, ...Array<keyof typeof ASPECTS>]), mode: z.enum(["fill", "fit"]).optional(), focus_x: z.number().min(0).max(1).optional(), focus_y: z.number().min(0).max(1).optional(), from_ms: z.number().int().nonnegative().optional(), to_ms: z.number().int().nonnegative().optional(), name: z.string().min(1).max(60).optional() }),
  set_framing: z.object({ board: boardArg, mode: z.enum(["fill", "fit"]).optional(), focus_x: z.number().min(0).max(1).optional(), focus_y: z.number().min(0).max(1).optional(), follow_face: z.boolean().optional() }),
  set_design: z.object({ board: boardArg, name: z.string().min(1).max(60).optional(), width: px.optional(), height: px.optional(), html: markup.optional(), css: markup.optional() }),
  new_video_board: z.object({ recording: recordingArg, name: z.string().min(1).max(60).optional() }),
  add_component: z.object({ board: boardArg, kind: z.string().min(1), props: z.record(z.string(), z.union([z.string(), z.number()])).optional(), x: z.number().optional(), y: z.number().optional(), width: z.number().positive().optional(), height: z.number().positive().optional(), at_ms: z.number().int().nonnegative().optional(), duration_ms: z.number().int().positive().optional() }),
  update_component: z.object({ board: boardArg, id: z.string().min(1), props: z.record(z.string(), z.union([z.string(), z.number()])) }),
  apply_effect: z.object({ board: boardArg, effect: z.string().min(1).max(60), from_ms: z.number().int().nonnegative().optional(), to_ms: z.number().int().nonnegative().optional() }),
  remove_effect: z.object({ board: boardArg, effect: z.string().min(1).max(60) }),
  save_effect: z.object({ name: z.string().min(1).max(60), kind: z.enum(["look", "effect", "transition"]), description: z.string().min(1).max(200), css: z.string().max(300), overlay: z.string().max(400).optional(), ffmpeg: z.string().min(1).max(800), shape: z.enum(["steady", "pulse"]).optional(), duration_ms: z.number().int().min(100).max(60_000).optional(), notes: z.string().max(1000).optional() }),
  save_component: z.object({ name: z.string().min(1).max(60), label: z.string().min(1).max(60), about: z.string().min(1).max(300), template: z.string().min(1).max(50_000), fields: z.array(z.object({ key: z.string().min(1).max(30), label: z.string().min(1).max(40), type: z.enum(["text", "longtext", "color", "image", "number", "choice"]), default: z.union([z.string(), z.number()]).optional(), choices: z.array(z.string()).optional() })).max(20), box: z.boolean().optional() }),
  save_recipe: z.object({ name: z.string().min(1).max(60), description: z.string().min(1).max(200), prompt: z.string().min(1).max(8000) }),
  write_text_file: z.object({ path: z.string().min(1).max(300), text: z.string().max(200_000) }),
  set_brand: z.object({ heading_font: z.string().min(1).max(60).optional(), body_font: z.string().min(1).max(60).optional(), background: z.string().optional(), text: z.string().optional(), accent: z.string().optional(), logo: z.string().max(300).optional() }),
  plan: z.object({ items: z.array(z.object({ text: z.string().min(1).max(200), status: z.enum(["pending", "doing", "done"]) })).min(1).max(20) }),
  read_recording: z.object({ recording: recordingArg }),
  search_footage: z.object({ query: z.string().min(1).max(200) }),
  run_checks: z.object({ board: boardArg }),
  search_index: z.object({ query: z.string().min(1).max(200), lanes: z.array(z.string().max(40)).max(20).optional() }),
  save_lane: z.object({
    recording: recordingArg,
    lane: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/),
    items: z.array(z.object({ start_ms: z.number().int().min(0), end_ms: z.number().int().min(0), label: z.string().max(300).optional(), value: z.number().optional() })).max(500),
  }),
  read_index: z.object({ recording: recordingArg, from_ms: z.number().int().min(0), to_ms: z.number().int().min(0), lanes: z.array(z.string().max(40)).max(20).optional() }),
  look_at_board: z.object({ board: boardArg, at_ms: z.number().int().nonnegative().optional() }),
  look_at_asset: z.object({ file: z.string().min(1).max(500) }),
  use_asset: z.object({ file: z.string().min(1).max(500) }),
  remember: z.object({ note: z.string().min(1).max(500) }),
  write_notes: z.object({ text: z.string().min(1).max(20_000) }),
  ask_creator: z.object({ question: z.string().min(1).max(500), options: z.array(z.string().min(1).max(80)).max(5).optional() }),
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false })
const rangesSchema = { type: "array", minItems: 1, items: obj({ from_ms: { type: "integer" }, to_ms: { type: "integer" } }, ["from_ms", "to_ms"]) }
const spansSchema = { type: "array", minItems: 1, items: obj({ first: { type: "integer", description: "index of the first word" }, last: { type: "integer", description: "index of the last word, inclusive" } }, ["first", "last"]) }
const html = { type: "string", description: "the markup inside <body>" }
const css = { type: "string", description: "the stylesheet" }
const boardProp = { type: "string", description: "the board's name; leave out for the selected board" }
const recordingProp = { type: "string", description: "the recording's name; leave out for the selected board's" }

const TOOL_DEFS: Record<keyof typeof inputs, Anthropic.Tool> = {
  cut_words: { name: "cut_words", description: "Video: cut spans of words from the board, with a natural part of the pauses around them. Each span is the indexes of its first and last word, inclusive.", input_schema: obj({ board: boardProp, recording: recordingProp, spans: spansSchema }, ["spans"]) },
  cut: { name: "cut", description: "Video: cut ranges of the recording from the board, in milliseconds of the recording: pauses, dead air, a shot.", input_schema: obj({ board: boardProp, recording: recordingProp, ranges: rangesSchema }, ["ranges"]) },
  restore_words: { name: "restore_words", description: "Video: bring back spans of words that were cut.", input_schema: obj({ board: boardProp, recording: recordingProp, spans: spansSchema }, ["spans"]) },
  restore: { name: "restore", description: "Video: bring back ranges of the recording that were cut, in milliseconds of the recording.", input_schema: obj({ board: boardProp, recording: recordingProp, ranges: rangesSchema }, ["ranges"]) },
  keep_only: { name: "keep_only", description: "Video: make the board play only these ranges of the recording, in recording order; everything else is cut. For short versions and highlights.", input_schema: obj({ board: boardProp, recording: recordingProp, ranges: rangesSchema }, ["ranges"]) },
  fix_caption_words: { name: "fix_caption_words", description: "Video: spell words the transcript got wrong (a name, a product, a term) as they should be in this board's captions and its captions file, everywhere they're said in the recording: find is the words as the transcript has them, replace as they should read (whole words, any case; the punctuation around them stays; an empty replace leaves them out). The transcript itself keeps what was heard, so word indexes don't change. Fixing them back to what was heard takes the fix off. Versions made from the board after keep its fixes; fix each board that should have them.", input_schema: obj({ board: boardProp, recording: recordingProp, find: { type: "string" }, replace: { type: "string" } }, ["find", "replace"]) },
  set_captions: { name: "set_captions", description: "Video: turn the board's captions on or off. Captions show the words that are left, a line at a time, with the word being said lit. lift says where they sit: their bottom above the frame's, as a fraction of its height (0.07 unless said; a vertical version lifts them above what its platform covers on its own).", input_schema: obj({ board: boardProp, on: { type: "boolean" }, lift: { type: "number" } }, ["on"]) },
  set_target: { name: "set_target", description: `Say where a board is going, so it's made and checked for that platform's rules (its shape, how long it may be, how loud, the part of the frame the platform covers): ${TARGET_IDS.join(", ")}, or none to go back to what its shape says. A wide video is for YouTube and a vertical one for Shorts unless you say; set it when it's for Reels or TikTok.`, input_schema: obj({ board: boardProp, target: { type: "string", enum: [...TARGET_IDS, "none"] } }, ["target"]) },
  set_audio: {
    name: "set_audio",
    description: "Video: change the sound: denoise removes steady background noise; loudness_lufs evens out the level (-14 for YouTube, null to leave it); volume is the recording's level in per cent; music lays a track from the project folder under it, looped to the cut's length, at its volume in per cent (about 15 to 30 under speech), ducked (dipping while someone speaks) unless duck is false; music null takes it away. Fields left out stay as they are.",
    input_schema: obj({ board: boardProp, denoise: { type: "boolean" }, loudness_lufs: { type: ["number", "null"] }, volume: { type: "number" }, music: { type: ["object", "null"], properties: { file: { type: "string", description: "an audio file in the project folder" }, volume: { type: "number" }, duck: { type: "boolean" } }, required: ["file"] } }),
  },
  set_fades: { name: "set_fades", description: "Video: fade in from black at the start and out to black at the end, picture and sound together, in milliseconds (0: none). Fields left out stay as they are.", input_schema: obj({ board: boardProp, in_ms: { type: "integer" }, out_ms: { type: "integer" } }) },
  look_at: { name: "look_at", description: "See one frame of the recording, at a time in milliseconds of the recording.", input_schema: obj({ recording: recordingProp, at_ms: { type: "integer" } }, ["at_ms"]) },
  grab_frame: { name: "grab_frame", description: "Save a full-size frame of the recording, at a time in milliseconds of the recording, to use in a layer or a design. Returns its URL, for an <img src> or a CSS url(), and shows it to you.", input_schema: obj({ recording: recordingProp, at_ms: { type: "integer" } }, ["at_ms"]) },
  add_layer: { name: "add_layer", description: "Video: draw HTML and CSS over the video for a while, such as a title card or an end card. at_ms and duration_ms are in the cut's time. The layer covers the whole output frame with a transparent background.", input_schema: obj({ board: boardProp, at_ms: { type: "integer" }, duration_ms: { type: "integer" }, html, css }, ["at_ms", "duration_ms", "html", "css"]) },
  update_layer: { name: "update_layer", description: "Video: change a layer by its id. Fields left out stay as they are.", input_schema: obj({ board: boardProp, id: { type: "string" }, at_ms: { type: "integer" }, duration_ms: { type: "integer" }, html, css }, ["id"]) },
  remove_layer: { name: "remove_layer", description: "Video: remove a layer by its id.", input_schema: obj({ board: boardProp, id: { type: "string" } }, ["id"]) },
  create_design: { name: "create_design", description: "Make a new design board: a still image of HTML and CSS. size picks a standard size (thumbnail 1280×720, post 1080×1080, story 1080×1920, card 1920×1080), or give width and height in pixels. page puts it on the page of that name, made if it's new; without it, the board goes on the page the person is looking at.", input_schema: obj({ name: { type: "string" }, size: { type: "string", enum: Object.keys(DESIGN_SIZES) }, width: { type: "integer" }, height: { type: "integer" }, html, css, page: { type: "string", description: "a page name" } }, ["name", "html", "css"]) },
  set_design: { name: "set_design", description: "Design: change the selected design board's HTML, CSS, size or name. Fields left out stay as they are; HTML and CSS replace the whole of each.", input_schema: obj({ board: boardProp, name: { type: "string" }, width: { type: "integer" }, height: { type: "integer" }, html, css }) },
  make_version: { name: "make_version", description: "Video: make a new video board from this one in a shape (9:16 for Shorts, Reels and TikTok; 1:1; 4:5; 16:9), beside it, with the same cut, sound and what's on top: the whole video, or only a stretch of it (from_ms–to_ms, ms of the cut) for a Short or a clip. A stretch gets captions on. mode fill crops the recording to fill the frame around (focus_x, focus_y), fractions of the recording from the top left; fit shows all of it with bars. The original isn't changed.", input_schema: obj({ board: boardProp, aspect: { type: "string", enum: Object.keys(ASPECTS) }, mode: { type: "string", enum: ["fill", "fit"] }, focus_x: { type: "number" }, focus_y: { type: "number" }, from_ms: { type: "integer", description: "only from this ms of the cut" }, to_ms: { type: "integer", description: "only to this ms of the cut" }, name: { type: "string" } }, ["aspect"]) },
  set_framing: { name: "set_framing", description: "Video: change how the recording fills this board's frame: mode fill or fit, and the focus of a fill, as fractions of the recording from the top left. follow_face true keeps the main face (the faces lane) in frame as it moves, false holds still. Fields left out stay as they are.", input_schema: obj({ board: boardProp, mode: { type: "string", enum: ["fill", "fit"] }, focus_x: { type: "number" }, focus_y: { type: "number" }, follow_face: { type: "boolean" } }) },
  add_component: {
    name: "add_component",
    description: `Put a built-in component on a board: on a design, an element (in the box x, y, width, height in px, or where it usually goes); on a video, a layer over it from at_ms for duration_ms (cut time). kind is one of: ${COMPONENTS.map((c) => c.kind).join(", ")}. props are its fields (left out: the brand's defaults); images are URLs from grab_frame or use_asset. Returns its id.`,
    input_schema: obj({ board: boardProp, kind: { type: "string", description: "a built-in kind, or one of the project's own" }, props: { type: "object", description: "the component's fields", additionalProperties: { type: ["string", "number"] } }, x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" }, at_ms: { type: "integer" }, duration_ms: { type: "integer" } }, ["kind"]),
  },
  update_component: { name: "update_component", description: "Change a component's fields by its id (on a design, or in a video's layer); fields left out stay as they are. It's re-rendered where it is.", input_schema: obj({ board: boardProp, id: { type: "string" }, props: { type: "object", additionalProperties: { type: ["string", "number"] } } }, ["id", "props"]) },
  apply_effect: { name: "apply_effect", description: "Video: put a look, effect or transition from the library on a board. A look covers the whole video (or from_ms–to_ms of the cut); an effect starts at from_ms (the playhead if left out) for its length; a transition goes on the cut nearest from_ms. effect is its name in the library.", input_schema: obj({ board: boardProp, effect: { type: "string" }, from_ms: { type: "integer" }, to_ms: { type: "integer" } }, ["effect"]) },
  remove_effect: { name: "remove_effect", description: "Video: take an effect off a board, by its id (fx1…) or its name.", input_schema: obj({ board: boardProp, effect: { type: "string" } }, ["effect"]) },
  save_effect: { name: "save_effect", description: "Add a look, effect or transition to the creator's library, for every project, as a file: when they want one the library hasn't got (a VHS look, a glitch, a sepia flashback). css previews it (only blur, brightness, contrast, grayscale, hue-rotate, invert, saturate, sepia with numbers); overlay is an optional colour or gradient over the picture; ffmpeg exports it (filters that only change pixels: eq, colorbalance, colorchannelmixer, hue, curves, vignette, noise, gblur, boxblur, negate, hflip, vflip, unsharp, colortemperature, vibrance, lutyuv, lutrgb, chromashift, rgbashift, edgedetect, pixelize, drawbox, colorize, exposure, lenscorrection); a pulse rises to its middle and falls, and its ffmpeg can use {from}, {to}, {mid}, {half} (seconds) in eq expressions with eval=frame. Make preview and export look alike. Then apply it.", input_schema: obj({ name: { type: "string" }, kind: { type: "string", enum: ["look", "effect", "transition"] }, description: { type: "string" }, css: { type: "string" }, overlay: { type: "string" }, ffmpeg: { type: "string" }, shape: { type: "string", enum: ["steady", "pulse"] }, duration_ms: { type: "integer" }, notes: { type: "string" } }, ["name", "kind", "description", "css", "ffmpeg"]) },
  save_component: {
    name: "save_component",
    description: "Save something you made by hand (HTML no built-in component covers, which the creator will want again: a style of title, a recurring layout) as a component of this project, with fields, so it's reused with add_component instead of written again. template is the HTML inside the component, inline styles only, with {{key}} where each field's value goes and {{brand.heading}}, {{brand.body}}, {{brand.background}}, {{brand.text}}, {{brand.accent}} for the brand's. box: true for a piece in a box (else the whole frame).",
    input_schema: obj({ name: { type: "string" }, label: { type: "string" }, about: { type: "string", description: "what it's for, for you later" }, template: { type: "string" }, fields: { type: "array", items: obj({ key: { type: "string" }, label: { type: "string" }, type: { type: "string", enum: ["text", "longtext", "color", "image", "number", "choice"] }, default: { type: ["string", "number"] }, choices: { type: "array", items: { type: "string" } } }, ["key", "label", "type"]) }, box: { type: "boolean" } }, ["name", "label", "about", "template", "fields"]),
  },
  save_recipe: { name: "save_recipe", description: "Save a recipe: a task the creator asks for again and again, run later as /name in the ask box. prompt is the task, written as you'd want to be asked it, with $ARGUMENTS where what they type after the name goes. Only when the creator asks to save one.", input_schema: obj({ name: { type: "string", description: "lowercase, with dashes" }, description: { type: "string", description: "one line, shown in the list" }, prompt: { type: "string" } }, ["name", "description", "prompt"]) },
  write_text_file: { name: "write_text_file", description: "Write a text file into the project folder: titles, a description, chapters, a script, subtitles. Markdown (.md), plain text, .srt, .vtt, .csv or .json only; a path in the folder, made if it's new, replaced if it's there.", input_schema: obj({ path: { type: "string" }, text: { type: "string" } }, ["path", "text"]) },
  set_brand: { name: "set_brand", description: "Set the channel's brand in the notes, which every component uses: fonts (from the bundled list), colours (background, text, accent as hex) and a logo (a file in the folder). Fields left out stay as they are.", input_schema: obj({ heading_font: { type: "string" }, body_font: { type: "string" }, background: { type: "string" }, text: { type: "string" }, accent: { type: "string" }, logo: { type: "string" } }) },
  new_video_board: { name: "new_video_board", description: "Make a video board that plays a recording whole, to cut and work on: recordings are assets until a board is made from one. Only when the task needs a new cut; to change an existing board, name it instead.", input_schema: obj({ recording: recordingProp, name: { type: "string", description: "the board's name; the recording's, if left out" } }) },
  arrange: { name: "arrange", description: "Video: make the board play these ranges, in this order, each from any recording (by name): a cut of several takes, the best of each part, or parts moved around. Ranges are ms of their recording. Replaces the board's clips.", input_schema: obj({ board: boardProp, clips: { type: "array", minItems: 1, items: obj({ recording: { type: "string" }, from_ms: { type: "integer" }, to_ms: { type: "integer" } }, ["recording", "from_ms", "to_ms"]) } }, ["clips"]) },
  plan: { name: "plan", description: "Set or update your plan for this task, shown to the creator as a checklist. Send the whole list each time: one step 'doing', the rest 'pending' or 'done'.", input_schema: obj({ items: { type: "array", minItems: 1, items: obj({ text: { type: "string" }, status: { type: "string", enum: ["pending", "doing", "done"] } }, ["text", "status"]) } }, ["items"]) },
  read_recording: { name: "read_recording", description: "Read a recording's details: its length, shots, pauses and transcript, a word per line with indexes and times.", input_schema: obj({ recording: recordingProp }) },
  search_footage: { name: "search_footage", description: "Find where something is said, in every recording's transcript: a phrase, or a few words. Returns each place with its recording, word indexes and times.", input_schema: obj({ query: { type: "string" } }, ["query"]) },
  read_index: { name: "read_index", description: "Read what jove knows about a stretch of a recording, lane by lane, in ms of the recording: the words, the shots, the pauses, and the lanes analyzers made, such as faces (who's on screen and where, as boxes in fractions of the frame from its top left). Everything between from_ms and to_ms, or only the lanes named. Use it to know what's on screen at a moment without looking at frames.", input_schema: obj({ recording: recordingProp, from_ms: { type: "integer" }, to_ms: { type: "integer" }, lanes: { type: "array", items: { type: "string" } } }, ["from_ms", "to_ms"]) },
  look_at_board: { name: "look_at_board", description: "See a board as it is now, to check your work: a design as export draws it, or a video board's frame at a time in the cut (at_ms), as export draws it, with its captions, layers and looks.", input_schema: obj({ board: boardProp, at_ms: { type: "integer" } }) },
  search_index: { name: "search_index", description: "Find something in every recording's lanes: what's said (the words), what's on screen (the text lane), and the lanes saved before (sections, highlights, …). Returns each place with its recording, lane and times (ms of the recording).", input_schema: obj({ query: { type: "string" }, lanes: { type: "array", items: { type: "string" } } }, ["query"]) },
  save_lane: { name: "save_lane", description: "Save what you worked out about a recording as a lane of its index, so you, and later chats, read it instead of working it out again: its sections (a title each), its best moments for Shorts (a label and a score as value), its retakes (the better take labelled). Items are stretches in ms of the recording. It replaces a lane of that name you saved before; the measured lanes (words, shots, pauses, faces, text, picture, loudness) can't be written.", input_schema: obj({ recording: recordingProp, lane: { type: "string" }, items: { type: "array", items: obj({ start_ms: { type: "integer" }, end_ms: { type: "integer" }, label: { type: "string" }, value: { type: "number" } }, ["start_ms", "end_ms"]) } }, ["lane", "items"]) },
  run_checks: { name: "run_checks", description: "Check a board against its target's rules and the recording (docs/checks.md): its shape and length for the platform, loudness, cuts inside words, captions or text in the part of the frame the platform covers, text over faces, a thumbnail's type too small to read. Each finding says what's wrong, where, and how to fix it. They run on their own when you finish; run them as you go when it helps.", input_schema: obj({ board: boardProp }) },
  look_at_asset: { name: "look_at_asset", description: "Look at a file in the project folder: an image you see, a text file you read, a video's first frame.", input_schema: obj({ file: { type: "string", description: "its path in the project folder, as listed" } }, ["file"]) },
  use_asset: { name: "use_asset", description: "Get the URL of an image in the project folder, for an <img src> or a CSS url() in a design or layer.", input_schema: obj({ file: { type: "string", description: "its path in the project folder" } }, ["file"]) },
  remember: { name: "remember", description: "Save a lasting fact about the channel, its audience or the creator's preferences to the notes, so every later task knows it, only when the creator asks you to remember it. One short line.", input_schema: obj({ note: { type: "string" } }, ["note"]) },
  write_notes: { name: "write_notes", description: "Write the notes whole, in Markdown, keeping its headings (The channel, The audience, Style, Rules, Notes). For /init, or when the creator asks to rewrite the notes.", input_schema: obj({ text: { type: "string" } }, ["text"]) },
  ask_creator: { name: "ask_creator", description: "Ask the creator something and wait for the answer: a decision that's theirs. Give up to five short options when you can; they can also answer in their own words.", input_schema: obj({ question: { type: "string" }, options: { type: "array", maxItems: 5, items: { type: "string" } } }, ["question"]) },
}

interface ToolState {
  ctx: BoardContext
  drafts: Map<string, Board> // every board, as the task has left it
  originals: Map<string, Board>
  recordings: Recording[]
  sourceOf: Record<string, string> // board id → the recording it plays
  hooks: AskHooks
  taken: { ids: Set<string>; names: Set<string> }
  pages: Page[] // as the task leaves them: create_design can add one
  plan: PlanItem[]
  told: Set<string> // recordings this chat has read
  brand: Brand
}

interface ToolResult {
  changed?: boolean
  action?: string
  content: string | Anthropic.ToolResultBlockParam["content"]
}

// asAgentTool is a registry tool as the model sees it: its input, and the
// board it acts on.
function asAgentTool(t: (typeof BOARD_TOOLS)[number]): Anthropic.Tool {
  return { name: t.name, description: t.description, input_schema: { type: "object", properties: { board: boardProp, ...t.properties }, required: t.required } }
}

// toolList is every tool jove gives the agent, for the window to show.
export function toolList(): Array<{ name: string; description: string }> {
  return [...Object.values(TOOL_DEFS), ...BOARD_TOOLS.map(asAgentTool)].map((t) => ({ name: t.name, description: t.description ?? "" }))
}

async function runTool(name: string, raw: unknown, st: ToolState): Promise<ToolResult> {
  const names = () => [...st.drafts.values()].map((b) => `"${b.name}"`).join(", ") || "none"
  // pick finds a board by name (or id); without one, the selected board.
  const pick = (which?: string): Board => {
    if (which) {
      const k = which.trim().toLowerCase()
      const b = [...st.drafts.values()].find((x) => x.name.toLowerCase() === k || x.id === which.trim())
      if (!b) throw new Error(`there's no board "${which}"; the boards are ${names()}`)
      return b
    }
    const sel = st.ctx.board ? st.drafts.get(st.ctx.board.id) : undefined
    if (!sel) throw new Error(`nothing is selected: say which board (the board field): ${names()}`)
    return sel
  }
  const needVideo = (which?: string): VideoBoard => {
    const b = pick(which)
    if (b.kind !== "video") throw new Error(`${name} works on video boards; "${b.name}" is a design`)
    return b
  }
  // The recording a video board plays.
  const recOf = (b: VideoBoard): Recording => {
    const id = st.sourceOf[b.id] ?? b.clips[0]?.source
    const r = st.recordings.find((x) => x.source.id === id)
    if (!r) throw new Error(`the recording "${b.name}" plays hasn't been imported yet`)
    return r
  }
  // A recording by name; without one, the selected board's, or the first.
  const recNamed = (which?: string): Recording => {
    if (which) {
      const k = which.trim().replace(/^@/, "").toLowerCase()
      const r = st.recordings.find((x) => {
        const file = x.source.file.toLowerCase()
        return recordingName(x.source).toLowerCase() === k || x.source.id === which.trim() || file.endsWith(`/${k}`) || file === k
      })
      if (!r) throw new Error(`there's no recording "${which}"; the recordings are ${st.recordings.map((x) => `"${recordingName(x.source)}"`).join(", ") || "none"}`)
      return r
    }
    const sel = st.ctx.board ? st.drafts.get(st.ctx.board.id) : undefined
    if (sel?.kind === "video") return recOf(sel)
    const first = st.ctx.recording ?? st.recordings[0]
    if (!first) throw new Error("there's no recording in this project")
    return first
  }
  const put = (b: Board, action: string, note?: string): ToolResult => {
    const before = st.drafts.get(b.id)
    if (before && JSON.stringify(before) === JSON.stringify(b)) return { content: "That changed nothing." }
    st.drafts.set(b.id, b)
    const source = b.kind === "video" ? (st.recordings.find((r) => r.source.id === (st.sourceOf[b.id] ?? b.clips[0]?.source))?.source ?? null) : null
    return { changed: true, action, content: `Done.${note ? ` ${note}` : ""} ${describe(b, source, Object.fromEntries(st.recordings.map((r) => [r.source.id, recordingName(r.source)])))}` }
  }
  // A tool from the registry: the same one the window's buttons call.
  if (boardTool(name)) {
    const args = (raw && typeof raw === "object" ? raw : {}) as { board?: unknown }
    const t = boardTool(name)!
    const board = t.on === "video" ? needVideo(typeof args.board === "string" ? args.board : undefined) : pick(typeof args.board === "string" ? args.board : undefined)
    const { board: _b, ...rest } = args as Record<string, unknown>
    // A recording by id, name or file, among those the task knows.
    const known = (which: string): Recording | undefined => {
      const k = which.trim().replace(/^@/, "").toLowerCase()
      return st.recordings.find((x) => {
        const file = x.source.file.toLowerCase()
        const n = recordingName(x.source).toLowerCase()
        return x.source.id === which.trim() || n === k || `${n}${file.slice(file.lastIndexOf("."))}` === k || file.endsWith(`/${k}`) || file === k || (!!x.source.still && x.source.still.toLowerCase().endsWith(`/${k}`) && !x.source.still.includes("/.jovio/"))
      })
    }
    // A file in the folder that isn't a recording yet becomes one first (a
    // picture for a clip, fitted to the board's recordings).
    if (RECORDING_TOOLS.has(name) && typeof rest.recording === "string") {
      const fit = name === "insert_clip" && board.kind === "video" ? fitOf(board, st.recordings) : undefined
      const have = known(rest.recording)
      const isPicture = /\.(png|jpe?g|gif|webp)$/i.test(rest.recording)
      if (have && !isPicture) rest.recording = have.source.id
      else {
        if (!st.hooks.sourceFor) throw new Error(`there's no recording "${rest.recording}"`)
        st.hooks.step(`getting ${String(rest.recording).replace(/^@/, "")} ready`)
        const r = await st.hooks.sourceFor(rest.recording, fit)
        if (!st.recordings.some((x) => x.source.id === r.source.id)) st.recordings.push(r)
        rest.recording = r.source.id
      }
    }
    const lengths = new Map<string, number>()
    if (SOUND_TOOLS.has(name) && st.hooks.soundMs) {
      const file = typeof rest.file === "string" ? rest.file : board.kind === "video" ? board.sounds.find((x) => x.id === rest.id)?.file : undefined
      if (file) {
        const ms = await st.hooks.soundMs(file.replace(/^@/, "")).catch(() => 0)
        if (ms > 0) lengths.set(file.replace(/^@/, ""), ms)
      }
    }
    const env: ToolEnv = {
      sourceMs: (id: string) => st.recordings.find((r) => r.source.id === id)?.source.durationMs ?? Number.MAX_SAFE_INTEGER,
      recording: (which) => {
        const r = known(which)
        return r ? { id: r.source.id, name: recordingName(r.source), durationMs: r.source.durationMs, width: r.source.width, height: r.source.height, ...(r.source.still ? { still: true } : {}) } : undefined
      },
      board: (which) => {
        const k = which.trim().toLowerCase()
        return [...st.drafts.values()].find((b): b is VideoBoard => b.kind === "video" && (b.id === which.trim() || b.name.toLowerCase() === k))
      },
      fileMs: (f) => lengths.get(f.replace(/^@/, "")),
    }
    const out = runBoardTool(name, board, rest, env)
    return put(out.board, out.action, out.note)
  }
  // A connected MCP server's tool.
  if (name.startsWith("mcp__")) {
    if (!st.hooks.callExtra) throw new Error("no services are connected")
    const r = await st.hooks.callExtra(name, raw)
    return { action: r.action, content: r.content }
  }
  const newId = (prefix: string) => {
    let n = 1
    while (st.taken.ids.has(`${prefix}${n}`) || st.drafts.has(`${prefix}${n}`)) n++
    return `${prefix}${n}`
  }
  const newName = (base: string) => {
    let n = base
    for (let k = 2; st.taken.names.has(n) || [...st.drafts.values()].some((b) => b.name === n); k++) n = `${base} ${k}`
    return n
  }

  switch (name) {
    case "cut":
    case "restore": {
      const a = parse(inputs[name], raw)
      const board = needVideo(a.board)
      const { source } = a.recording ? recNamed(a.recording) : recOf(board)
      let next: VideoBoard = board
      for (const r of a.ranges) {
        if (r.to_ms <= r.from_ms) throw new Error(`the range ${r.from_ms}–${r.to_ms} ends before it starts`)
        next = edit(next, { kind: name, source: source.id, inMs: r.from_ms, outMs: Math.min(r.to_ms, source.durationMs) }, source)
      }
      return put(next, `${name === "cut" ? "cut" : "restored"} ${count(a.ranges.length, "range")}${board.id === st.ctx.board?.id ? "" : ` in ${board.name}`}`)
    }
    case "cut_words":
    case "restore_words": {
      const a = parse(inputs[name], raw)
      const board = needVideo(a.board)
      const { source, index } = a.recording ? recNamed(a.recording) : recOf(board)
      const kind = name === "cut_words" ? "cut" : "restore"
      let next: VideoBoard = board
      for (const sp of a.spans) {
        if (sp.last < sp.first || sp.last >= index.words.length) throw new Error(`there's no span of words ${sp.first}–${sp.last}; the transcript has words 0–${index.words.length - 1}`)
        next = edit(next, { kind, source: source.id, ...wordsRange(index.words, sp.first, sp.last, source.durationMs) }, source)
      }
      const n = a.spans.reduce((sum, sp) => sum + sp.last - sp.first + 1, 0)
      return put(next, `${kind === "cut" ? "cut" : "restored"} ${count(n, "word")}`)
    }
    case "keep_only": {
      const a = parse(inputs.keep_only, raw)
      const board = needVideo(a.board)
      const { source } = a.recording ? recNamed(a.recording) : recOf(board)
      return put(edit(board, { kind: "keep_only", source: source.id, ranges: a.ranges.map((r) => ({ inMs: r.from_ms, outMs: r.to_ms })) }, source), `kept ${count(a.ranges.length, "part")}`)
    }
    case "arrange": {
      const a = parse(inputs.arrange, raw)
      const board = needVideo(a.board)
      const clips = a.clips.map((c, i) => {
        const r = recNamed(c.recording)
        const inMs = Math.min(c.from_ms, r.source.durationMs)
        const outMs = Math.min(c.to_ms, r.source.durationMs)
        if (outMs - inMs < 50) throw new Error(`clip ${i + 1} (${c.from_ms}–${c.to_ms} of "${recordingName(r.source)}") is too short or outside the recording`)
        return { source: r.source.id, inMs, outMs }
      })
      const used = new Set(clips.map((c) => c.source)).size
      return put({ ...board, clips }, `arranged ${count(clips.length, "clip")}${used > 1 ? ` from ${used} recordings` : ""}`)
    }
    case "set_target": {
      const a = parse(inputs.set_target, raw)
      const b = pick(a.board)
      const next = { ...b } as Board
      if (a.target === "none") delete next.target
      else next.target = a.target as TargetId
      const t = targetFor(next)
      // A video's captions move above what its new target covers (unless it says where they sit).
      return put(next.kind === "video" ? captionsClear(next) : next, t ? `set ${b.name} for ${t.name}` : `took ${b.name}'s target off`)
    }
    case "set_captions": {
      const a = parse(inputs.set_captions, raw)
      const b = edit(needVideo(a.board), { kind: "captions", enabled: a.on }, null)
      const lifted = a.lift !== undefined ? { ...b, captions: { ...b.captions, lift: a.lift } } : b
      return put(lifted, a.on ? `turned captions on${a.lift !== undefined ? `, ${Math.round(a.lift * 100)}% up` : ""}` : "turned captions off")
    }
    case "set_audio": {
      const a = parse(inputs.set_audio, raw)
      const board = needVideo(a.board)
      let music: { file: string; volume: number; duck: boolean } | null | undefined = undefined
      if (a.music === null) music = null
      else if (a.music) {
        const file = a.music.file.replace(/^@/, "").replace(/^"|"$/g, "")
        const audio = (st.ctx.assets ?? []).filter((f) => f.kind === "audio")
        if (!audio.some((f) => f.path === file)) throw new Error(`there's no audio file "${file}" in the project folder${audio.length ? `; there's ${audio.map((f) => f.path).join(", ")}` : "; ask the creator to add one"}`)
        music = { file, volume: a.music.volume ?? board.audio.music?.volume ?? 25, duck: a.music.duck ?? true }
      }
      return put(edit(board, { kind: "audio", ...(a.denoise !== undefined ? { denoise: a.denoise } : {}), ...(a.loudness_lufs !== undefined ? { loudnessLufs: a.loudness_lufs } : {}), ...(a.volume !== undefined ? { volume: a.volume } : {}), ...(music !== undefined ? { music } : {}) }, null), music ? `put ${music.file} under it` : "changed the sound")
    }
    case "fix_caption_words": {
      const a = parse(inputs.fix_caption_words, raw)
      const board = needVideo(a.board)
      const { source, index } = a.recording ? recNamed(a.recording) : recOf(board)
      const r = fixWords(index.words, source.id, board.captions.fixes, a.find, a.replace)
      if (r.places === 0) throw new Error(`"${a.find}" isn't said in that recording's words (search_footage finds where something is said)`)
      const fixes = r.fixes.length > 0 ? r.fixes : undefined
      const { fixes: _, ...rest } = board.captions
      return put({ ...board, captions: fixes ? { ...rest, fixes } : rest }, `spelled "${a.find}" as "${a.replace}" in the captions (${count(r.places, "place")})`)
    }
    case "set_fades": {
      const a = parse(inputs.set_fades, raw)
      return put(edit(needVideo(a.board), { kind: "fade", ...(a.in_ms !== undefined ? { inMs: a.in_ms } : {}), ...(a.out_ms !== undefined ? { outMs: a.out_ms } : {}) }, null), "set the fades")
    }
    case "add_layer": {
      const a = parse(inputs.add_layer, raw)
      const board = needVideo(a.board)
      const ids = new Set(board.layers.map((l) => l.id))
      let n = board.layers.length + 1
      while (ids.has(`l${n}`)) n++
      const layer: Layer = { id: `l${n}`, atMs: a.at_ms, durationMs: a.duration_ms, html: a.html, css: a.css }
      return put({ ...board, layers: [...board.layers, layer] }, "added a layer", `Its id is ${layer.id}.`)
    }
    case "update_layer": {
      const a = parse(inputs.update_layer, raw)
      const board = needVideo(a.board)
      const old = board.layers.find((l) => l.id === a.id)
      if (!old) throw new Error(`there's no layer "${a.id}"; the board has ${board.layers.map((l) => l.id).join(", ") || "none"}`)
      const layer: Layer = { ...old, ...(a.at_ms !== undefined ? { atMs: a.at_ms } : {}), ...(a.duration_ms !== undefined ? { durationMs: a.duration_ms } : {}), ...(a.html !== undefined ? { html: a.html } : {}), ...(a.css !== undefined ? { css: a.css } : {}) }
      return put({ ...board, layers: board.layers.map((l) => (l.id === a.id ? layer : l)) }, "changed a layer")
    }
    case "remove_layer": {
      const a = parse(inputs.remove_layer, raw)
      const board = needVideo(a.board)
      if (!board.layers.some((l) => l.id === a.id)) throw new Error(`there's no layer "${a.id}"`)
      return put({ ...board, layers: board.layers.filter((l) => l.id !== a.id) }, "removed a layer")
    }
    case "create_design": {
      const a = parse(inputs.create_design, raw)
      const std = a.size ? DESIGN_SIZES[a.size] : DESIGN_SIZES.thumbnail
      const width = a.width ?? std.width
      const height = a.height ?? std.height
      const id = newId("d")
      const boardName = newName(a.name)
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
      const design: DesignBoard = { id, kind: "design", name: boardName, width, height, html: a.html, css: a.css, ...(page ? { page } : {}) }
      const where = st.pages.find((p) => p.id === page)?.name
      return put(design, `made ${boardName}`, where ? `It's on the page "${where}".` : undefined)
    }
    case "make_version": {
      const a = parse(inputs.make_version, raw)
      const board = needVideo(a.board)
      const id = newId("b")
      const span = a.from_ms !== undefined || a.to_ms !== undefined ? { fromMs: a.from_ms ?? 0, toMs: a.to_ms ?? boardDurationMs(board) } : undefined
      const vname = newName(a.name ?? (span ? `${board.name} ${a.aspect === "9:16" ? "Short" : "clip"}` : `${board.name} ${a.aspect}`))
      const v = span ? shortOf(board, id, vname, a.aspect, span) : versionOf(board, id, vname, a.aspect)
      const page = pageOf(st.pages, board)
      const src = st.sourceOf[board.id] ?? board.clips[0]?.source
      if (src) st.sourceOf[id] = src
      // With no focus given, it keeps the main face in frame (the faces
      // lane), written into the board as its focus; else the centre.
      const rec = st.recordings.find((r) => r.source.id === src)
      const faces = rec?.index.lanes?.find((l) => l.lane === "faces")
      const auto = a.focus_x === undefined && a.focus_y === undefined && (a.mode ?? "fill") === "fill" && rec && src
      // Following the face as it moves, if it does; else where it mostly is.
      const path = auto ? facePath(faces, v.clips, src) : null
      const face = auto && !path ? faceFocus(faces, v.clips.filter((c) => c.source === src)) : null
      const focus = { x: a.focus_x ?? path?.[0]!.x ?? face?.x ?? 0.5, y: a.focus_y ?? path?.[0]!.y ?? face?.y ?? 0.5 }
      const said = path ? `, following the main face (${path.length - 1} ${path.length === 2 ? "move" : "moves"})` : face ? `, the main face kept in frame (focus ${face.x.toFixed(2)}, ${face.y.toFixed(2)})` : ""
      return put({ ...v, ...(page ? { page } : {}), framing: { mode: a.mode ?? "fill", ...focus, ...(path ? { path } : {}) } }, `made ${vname}${said}`)
    }
    case "set_framing": {
      const a = parse(inputs.set_framing, raw)
      const b = edit(needVideo(a.board), { kind: "framing", ...(a.mode ? { mode: a.mode } : {}), ...(a.focus_x !== undefined ? { x: a.focus_x } : {}), ...(a.focus_y !== undefined ? { y: a.focus_y } : {}) }, null)
      if (a.follow_face === undefined && a.focus_x === undefined && a.focus_y === undefined) return put(b, "changed the framing")
      const { path: _, ...still } = b.framing
      if (!a.follow_face) return put({ ...b, framing: still }, "changed the framing")
      const src = st.sourceOf[b.id] ?? b.clips[0]?.source
      const rec = st.recordings.find((r) => r.source.id === src)
      const faces = rec?.index.lanes?.find((l) => l.lane === "faces")
      if (!faces || !src) throw new Error("there's no faces lane for this recording to follow")
      const path = facePath(faces, b.clips, src)
      const at = faceFocus(faces, b.clips.filter((c) => c.source === src))
      if (!path && !at) throw new Error("no face is seen in this cut")
      return put({ ...b, framing: { ...still, mode: "fill", x: path?.[0]!.x ?? at!.x, y: path?.[0]!.y ?? at!.y, ...(path ? { path } : {}) } }, path ? `followed the main face (${path.length - 1} ${path.length === 2 ? "move" : "moves"})` : "framed the main face")
    }
    case "set_design": {
      const a = parse(inputs.set_design, raw)
      const target = pick(a.board)
      if (target.kind !== "design") throw new Error(`set_design works on design boards; "${target.name}" is a video`)
      return put({ ...target, ...(a.name ? { name: a.name } : {}), ...(a.width ? { width: a.width } : {}), ...(a.height ? { height: a.height } : {}), ...(a.html !== undefined ? { html: a.html } : {}), ...(a.css !== undefined ? { css: a.css } : {}) }, `changed ${target.name}`)
    }
    case "look_at":
    case "grab_frame": {
      const a = parse(inputs[name], raw)
      const { source } = recNamed(a.recording)
      if (a.at_ms > source.durationMs) throw new Error(`the recording is only ${source.durationMs} ms long`)
      if (name === "look_at") {
        st.hooks.step(`looking at ${recordingName(source)} at ${(a.at_ms / 1000).toFixed(1)} s`)
        const data = await st.hooks.lookAt(a.at_ms, source.id)
        return { content: [image(data), { type: "text", text: `"${recordingName(source)}" at ${a.at_ms} ms.` }] }
      }
      st.hooks.step(`saving the frame at ${(a.at_ms / 1000).toFixed(1)} s`)
      const frame = await st.hooks.grabFrame(a.at_ms, source.id)
      return { content: [image(frame.data), { type: "text", text: `Saved the frame at ${a.at_ms} ms, ${source.width}×${source.height}. Its URL: ${frame.url}` }] }
    }
    case "add_component": {
      const a = parse(inputs.add_component, raw)
      const k = componentKind(a.kind)
      if (!k) throw new Error(`there's no component "${a.kind}"; the kinds are ${allComponents().map((c) => c.kind).join(", ")}`)
      const b = pick(a.board)
      const props = cleanProps(k, (a.props ?? {}) as Props, st.brand)
      if (b.kind === "design") {
        const id = newComponentId(b.html)
        const frame = { width: b.width, height: b.height }
        const box = a.width && a.height ? { x: a.x ?? 0, y: a.y ?? 0, width: a.width, height: a.height } : k.place(b.width, b.height)
        return put({ ...b, html: `${b.html}${componentMarkup(k, id, props, st.brand, frame, box)}` }, `added ${k.label.toLowerCase()}`, `Its id is ${id}.`)
      }
      // Over a video: a layer of the whole frame, for a while.
      const frame = { width: b.output.width, height: b.output.height }
      const length = boardDurationMs(b)
      const span = a.at_ms !== undefined ? { at: a.at_ms, d: a.duration_ms ?? 3000 } : k.kind === "end-screen" ? { at: Math.max(0, length - 5000), d: 5000 } : k.kind === "logo" ? { at: 0, d: Math.max(500, length) } : k.kind === "lower-third" ? { at: 1000, d: 4000 } : { at: 0, d: a.duration_ms ?? 3000 }
      const ids = new Set(b.layers.map((l) => l.id))
      let n = b.layers.length + 1
      while (ids.has(`l${n}`)) n++
      const id = newComponentId(b.layers.map((l) => l.html).join(""))
      const box = a.width && a.height ? { x: a.x ?? 0, y: a.y ?? 0, width: a.width, height: a.height } : k.place(frame.width, frame.height)
      const layer: Layer = { id: `l${n}`, atMs: span.at, durationMs: span.d, html: componentMarkup(k, id, props, st.brand, frame, box), css: "" }
      return put({ ...b, layers: [...b.layers, layer] }, `added ${k.label.toLowerCase()}`, `Its id is ${id}, in layer ${layer.id}.`)
    }
    case "update_component": {
      const a = parse(inputs.update_component, raw)
      const b = pick(a.board)
      if (b.kind === "design") return put({ ...b, html: updateComponent(b.html, a.id, a.props as Props, st.brand, { width: b.width, height: b.height }) }, "changed a component")
      const layer = b.layers.find((l) => findComponents(l.html).some((c) => c.id === a.id))
      if (!layer) throw new Error(`there's no component "${a.id}" on "${b.name}"`)
      const html = updateComponent(layer.html, a.id, a.props as Props, st.brand, { width: b.output.width, height: b.output.height })
      return put({ ...b, layers: b.layers.map((l) => (l.id === layer.id ? { ...l, html } : l)) }, "changed a component")
    }
    case "apply_effect": {
      const a = parse(inputs.apply_effect, raw)
      const board = needVideo(a.board)
      const want = a.effect.toLowerCase()
      const def = (st.ctx.effects ?? []).find((d) => d.slug === effectSlug(a.effect) || d.name.toLowerCase() === want)
      if (!def) throw new Error(`there's no "${a.effect}" in the library (${(st.ctx.effects ?? []).map((d) => d.slug).join(", ")}); make it with save_effect`)
      const range = a.from_ms !== undefined && a.to_ms !== undefined ? { fromMs: a.from_ms, toMs: a.to_ms } : undefined
      const { effects, added } = placeEffect(board.effects, board.clips, def, a.from_ms ?? st.ctx.playheadMs ?? 0, range)
      return put({ ...board, effects }, `${def.kind}: ${def.name.toLowerCase()}`, `${added.id} ${added.name} ${added.fromMs}–${added.toMs ?? "end"}.`)
    }
    case "remove_effect": {
      const a = parse(inputs.remove_effect, raw)
      const board = needVideo(a.board)
      const want = a.effect.toLowerCase()
      const gone = board.effects.filter((x) => x.id === a.effect || x.slug === effectSlug(a.effect) || x.name.toLowerCase() === want)
      if (gone.length === 0) throw new Error(`"${board.name}" has no effect "${a.effect}"`)
      return put({ ...board, effects: board.effects.filter((x) => !gone.includes(x)) }, `removed ${gone[0]!.name.toLowerCase()}`)
    }
    case "save_effect": {
      const a = parse(inputs.save_effect, raw)
      if (!st.hooks.saveEffect) throw new Error("effects can't be saved here")
      const def = effectFrom(a.name, { name: a.name, kind: a.kind, description: a.description, css: a.css, overlay: a.overlay ?? "", ffmpeg: a.ffmpeg, shape: a.shape ?? "steady", ...(a.duration_ms ? { duration: a.duration_ms } : {}), notes: a.notes ?? "" }, "library")
      st.hooks.saveEffect(def)
      st.ctx.effects = [...(st.ctx.effects ?? []).filter((d) => d.slug !== def.slug), def]
      return { action: `added ${def.name} to the library`, content: `Saved "${def.slug}" in the creator's library (every project): apply it with apply_effect.` }
    }
    case "save_component": {
      const a = parse(inputs.save_component, raw)
      if (!st.hooks.saveComponent) throw new Error("components can't be saved here")
      const c = customComponentFrom({ kind: a.name, label: a.label, about: a.about, template: a.template, fields: a.fields, ...(a.box ? { box: true } : {}) })
      st.hooks.saveComponent(c)
      return { action: `saved the component ${c.label}`, content: `Saved as "${c.kind}": add it with add_component, kind "${c.kind}".` }
    }
    case "save_recipe": {
      const a = parse(inputs.save_recipe, raw)
      if (!st.hooks.saveRecipe) throw new Error("recipes can't be saved here")
      const name = st.hooks.saveRecipe(a.name, a.description, a.prompt)
      return { action: `saved the recipe /${name}`, content: `Saved: the creator can run it as /${name}.` }
    }
    case "write_text_file": {
      const a = parse(inputs.write_text_file, raw)
      if (!st.hooks.writeTextFile) throw new Error("files can't be written here")
      const rel = st.hooks.writeTextFile(a.path, a.text)
      return { action: `wrote ${rel}`, content: `Wrote ${rel} in the project folder.` }
    }
    case "set_brand": {
      const a = parse(inputs.set_brand, raw)
      if (!st.hooks.setBrand) throw new Error("the brand can't be set here")
      const hex = (v?: string) => (v && /^#[0-9a-f]{3,8}$/i.test(v) ? v : undefined)
      const colors = { ...(hex(a.background) ? { background: hex(a.background)! } : {}), ...(hex(a.text) ? { text: hex(a.text)! } : {}), ...(hex(a.accent) ? { accent: hex(a.accent)! } : {}) }
      const section = brandSection({ heading: a.heading_font, body: a.body_font, colors, ...(a.logo ? { logo: a.logo.replace(/^@/, "") } : {}) }, st.brand)
      st.hooks.setBrand(section)
      st.brand = { ...st.brand, ...(a.heading_font ? { heading: a.heading_font } : {}), ...(a.body_font ? { body: a.body_font } : {}), colors: { ...st.brand.colors, ...colors } }
      return { action: "set the brand", content: `The brand is set: ${section.replace(/\n/g, "; ")}` }
    }
    case "new_video_board": {
      const a = parse(inputs.new_video_board, raw)
      const r = recNamed(a.recording)
      const id = newId("b")
      const vname = newName(a.name ?? recordingName(r.source))
      const page = st.ctx.page ?? st.pages[0]?.id
      st.sourceOf[id] = r.source.id
      return put({ ...videoBoardFor(id, vname, r.source), ...(page ? { page } : {}) }, `made ${vname}`)
    }
    case "plan": {
      const a = parse(inputs.plan, raw)
      st.plan = a.items
      st.hooks.plan?.(a.items)
      return { content: "The creator sees your plan." }
    }
    case "read_recording": {
      const a = parse(inputs.read_recording, raw)
      const r = recNamed(a.recording)
      st.told.add(r.source.id)
      st.hooks.step(`reading ${recordingName(r.source)}`)
      return { content: describeRecording(r) }
    }
    case "search_index": {
      const a = parse(inputs.search_index, raw)
      const q = a.query.toLowerCase().trim()
      const hits: string[] = []
      for (const r of st.recordings) {
        for (const lane of lanesOf(r.index)) {
          if (a.lanes && a.lanes.length > 0 && !a.lanes.includes(lane.lane)) continue
          if (lane.lane === "words") continue
          for (const it of lane.items) if (it.label && it.label.toLowerCase().includes(q)) hits.push(`"${recordingName(r.source)}" ${lane.lane}: ${itemText(it)}`)
        }
      }
      const said = !a.lanes || a.lanes.length === 0 || a.lanes.includes("words") ? searchFootage(st.recordings, a.query) : []
      st.hooks.step(`searched every lane for “${a.query}”`)
      const all = [...said.map((h) => `words: ${h}`), ...hits]
      return { content: all.length === 0 ? `Nothing in the lanes matches "${a.query}".` : all.slice(0, 200).join("\n") }
    }
    case "save_lane": {
      const a = parse(inputs.save_lane, raw)
      const r = recNamed(a.recording)
      if (MEASURED_LANES.includes(a.lane)) throw new Error(`"${a.lane}" is a measured lane; save yours under another name (sections, highlights, retakes, …)`)
      if (!st.hooks.saveLane) throw new Error("lanes can't be saved here")
      const items = a.items.filter((it) => it.end_ms > it.start_ms && it.start_ms < r.source.durationMs).map((it) => ({ startMs: it.start_ms, endMs: Math.min(it.end_ms, r.source.durationMs), ...(it.label ? { label: it.label } : {}), ...(it.value !== undefined ? { value: it.value } : {}) }))
      const lane: Lane = { format: 1, lane: a.lane, version: 1, kind: "judgement", made: { by: "jove", at: new Date().toISOString() }, items }
      st.hooks.saveLane(r.source.id, lane)
      // This task reads it at once, as later ones will.
      r.index.lanes = [...(r.index.lanes ?? []).filter((l) => l.lane !== a.lane), lane]
      return { content: `Saved ${items.length} ${items.length === 1 ? "item" : "items"} as the "${a.lane}" lane of "${recordingName(r.source)}".`, action: `saved the ${a.lane} of ${recordingName(r.source)}` }
    }
    case "run_checks": {
      const a = parse(inputs.run_checks, raw)
      const b = pick(a.board)
      if (!st.hooks.check) return { content: "Checks aren't available here." }
      st.hooks.step(`checking ${b.name}`)
      const found = await st.hooks.check(b)
      return { content: found.length === 0 ? `"${b.name}" passes every check.` : describeFindings(found) }
    }
    case "read_index": {
      const a = parse(inputs.read_index, raw)
      const r = recNamed(a.recording)
      if (a.to_ms <= a.from_ms) throw new Error("to_ms must be after from_ms")
      st.hooks.step(`reading what's in ${recordingName(r.source)}, ${(a.from_ms / 1000).toFixed(1)}–${(a.to_ms / 1000).toFixed(1)} s`)
      return { content: describeLanes(lanesOf(r.index), a.from_ms, Math.min(a.to_ms, r.source.durationMs), a.lanes) }
    }
    case "search_footage": {
      const a = parse(inputs.search_footage, raw)
      const hits = searchFootage(st.recordings, a.query)
      st.hooks.step(`searched for “${a.query}”: ${hits.length === 0 ? "nothing" : count(hits.length, "place")}`)
      return { content: hits.length === 0 ? `Nothing in the transcripts matches "${a.query}".` : hits.join("\n") }
    }
    case "look_at_board": {
      const a = parse(inputs.look_at_board, raw)
      const b = pick(a.board)
      st.hooks.step(`looking at ${b.name}`)
      if (b.kind === "design") {
        if (!st.hooks.render) throw new Error("designs can't be looked at here")
        const data = await st.hooks.render(b)
        return { content: [image(data), { type: "text", text: `"${b.name}" (${b.width}×${b.height}), as export draws it.` }] }
      }
      if (b.clips.length === 0) throw new Error(`"${b.name}" has nothing left in it`)
      const at = atBoardTime(b.clips, a.at_ms ?? 0)
      if (st.hooks.moment) {
        const data = await st.hooks.moment(b, at.boardMs)
        return { content: [image(data), { type: "text", text: `"${b.name}" at ${at.boardMs} ms of its cut, as export draws it (captions, layers, looks, what's on top).` }] }
      }
      const r = recOf(b)
      const data = await st.hooks.lookAt(at.sourceMs, r.source.id)
      return { content: [image(data), { type: "text", text: `"${b.name}" at ${at.boardMs} ms of its cut (captions and layers aren't drawn).` }] }
    }
    case "look_at_asset": {
      const a = parse(inputs.look_at_asset, raw)
      if (!st.hooks.lookAtAsset) throw new Error("the project folder can't be read here")
      st.hooks.step(`looking at ${a.file}`)
      const r = await st.hooks.lookAtAsset(a.file)
      if (r.data) return { content: [image(r.data), { type: "text", text: r.about }] }
      return { content: r.text !== undefined ? `${r.about}\n${r.text}` : r.about }
    }
    case "use_asset": {
      const a = parse(inputs.use_asset, raw)
      if (!st.hooks.assetUrl) throw new Error("assets can't be used here")
      return { content: `Its URL: ${st.hooks.assetUrl(a.file)}` }
    }
    case "remember": {
      const a = parse(inputs.remember, raw)
      if (!st.hooks.remember) throw new Error("notes can't be saved here")
      st.hooks.remember(a.note)
      return { action: `noted: ${a.note}`, content: "Saved to the notes." }
    }
    case "write_notes": {
      const a = parse(inputs.write_notes, raw)
      if (!st.hooks.writeNotes) throw new Error("notes can't be written here")
      st.hooks.writeNotes(a.text)
      return { action: "wrote the notes", content: "The notes are written." }
    }
    case "ask_creator": {
      const a = parse(inputs.ask_creator, raw)
      if (!st.hooks.askCreator) throw new Error("you can't ask the creator here; decide, and say what you assumed")
      const answer = await st.hooks.askCreator(a.question, a.options ?? [])
      return { content: `The creator answered: ${answer}` }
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

// recordingName is how a recording is called: its file's name, without the
// extension.
export function recordingName(s: Source): string {
  const base = (s.still ?? s.file).split(/[\\/]/).pop() ?? s.id
  return base.replace(/\.[^.]+$/, "") || s.id
}

// describeProject is the whole project in brief, sent with every task: the
// boards, the recordings and the assets.
// fitOf is the frame a picture is fitted to for a clip in a board: its
// recordings' shape.
function fitOf(b: VideoBoard, recordings: Recording[]): { width: number; height: number } {
  const first = b.clips.map((c) => recordings.find((r) => r.source.id === c.source)?.source).find((x) => x && !x.still)
  return first ? { width: first.width, height: first.height } : { width: b.output.width, height: b.output.height }
}

export function describeProject(boards: Board[], selected: Board | null, recordings: Recording[], sourceOf: Record<string, string>, assets: Asset[], pages: Page[]): string {
  const pageName = (b: Board) => pages.find((p) => p.id === pageOf(pages, b))?.name
  const rec = (b: VideoBoard) => recordings.find((r) => r.source.id === (sourceOf[b.id] ?? b.clips[0]?.source))
  const lines = ["The project:"]
  lines.push(boards.length === 0 ? "No boards yet." : "Boards:")
  for (const b of boards) {
    const what = b.kind === "video" ? `video, ${b.output.width}×${b.output.height}, plays ${secs(boardDurationMs(b))}${rec(b) ? ` of "${recordingName(rec(b)!.source)}"` : ""}` : `design, ${b.width}×${b.height}`
    const where = pageName(b)
    lines.push(`- "${b.name}" (${what})${where ? ` on the page "${where}"` : ""}${selected?.id === b.id ? ", selected" : ""}`)
  }
  lines.push(recordings.length === 0 ? "No recordings imported." : "Recordings:")
  for (const r of recordings) lines.push(r.source.still ? `- "${recordingName(r.source)}", a picture made into a clip (plays as long as it's asked to)` : `- "${recordingName(r.source)}", ${secs(r.source.durationMs)}, ${r.index.transcript === "done" ? `transcript of ${r.index.words.length} words` : "no transcript"}`)
  const own = allComponents().filter((c) => !COMPONENTS.some((b) => b.kind === c.kind))
  if (own.length > 0) lines.push(`The project's own components (add them with add_component; reuse them before writing HTML): ${own.map((c) => `${c.kind} (${c.about}; fields: ${c.fields.map((f) => f.key).join(", ")})`).join("; ")}`)
  lines.push(assets.length === 0 ? "The project folder has no other files." : "Files in the project folder:")
  for (const a of assets.slice(0, 80)) lines.push(`- ${a.path} (${a.kind})`)
  if (assets.length > 80) lines.push(`- and ${assets.length - 80} more`)
  return lines.join("\n")
}

// searchFootage finds where words are said, in every transcript: the phrase
// as said, or else places where most of its words come close together.
export function searchFootage(recordings: Recording[], query: string): string[] {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9']/g, "")
  const terms = query.split(/\s+/).map(norm).filter(Boolean)
  if (terms.length === 0) return []
  const hits: string[] = []
  for (const r of recordings) {
    const words = r.index.words
    const said = words.map((w) => norm(w.text))
    const show = (i: number, j: number) => {
      const from = Math.max(0, i - 6)
      const to = Math.min(words.length - 1, j + 6)
      const text = words.slice(from, to + 1).map((w, k) => (from + k >= i && from + k <= j ? `[${w.text}]` : w.text)).join(" ")
      hits.push(`"${recordingName(r.source)}" words ${i}–${j} (${words[i]!.startMs}–${words[j]!.endMs} ms): …${text}…`)
    }
    let found = false
    for (let i = 0; i + terms.length <= said.length && hits.length < 20; i++) {
      if (terms.every((t, k) => said[i + k]!.startsWith(t))) {
        show(i, i + terms.length - 1)
        found = true
      }
    }
    if (found || terms.length < 2) continue
    // Most of the words, within twelve words of each other.
    const need = Math.max(2, Math.ceil(terms.length * 0.6))
    for (let i = 0; i < said.length && hits.length < 20; i++) {
      const window = said.slice(i, i + 12)
      const matched = terms.filter((t) => t.length >= 3 && window.some((w) => w.startsWith(t)))
      if (matched.length >= need && terms.some((t) => said[i]!.startsWith(t))) {
        const last = i + window.reduce((m, w, k) => (terms.some((t) => w.startsWith(t)) ? k : m), 0)
        show(i, last)
        i = last
      }
    }
  }
  return hits
}

// describeRecording is what the AI knows about a recording: the selected
// board's sent once per conversation, and cached; others read when needed.
// The lanes tools measure, which jove's own judgements can't overwrite.
const MEASURED_LANES = ["words", "shots", "pauses", "faces", "text", "picture", "loudness"]

// CHECK_ROUNDS is how many times the checks' errors go back to jove before
// it's left to the creator.
const CHECK_ROUNDS = 2

// checkChanged is what the checks find on every board a task changed.
async function checkChanged(st: ToolState, originals: Map<string, Board>, hooks: AskHooks): Promise<Finding[]> {
  if (!hooks.check) return []
  const out: Finding[] = []
  for (const b of changedDrafts(st.drafts, originals)) {
    try {
      out.push(...(await hooks.check(b)))
    } catch {
      // a check that can't run isn't a finding
    }
  }
  return out
}

// checkFeedback is the findings, said back to jove.
function checkFeedback(findings: Finding[]): string {
  return `The checks found problems with what you made:\n${describeFindings(findings)}\nFix the errors, and the warnings where you can (or say why one is fine), then finish.`
}

export function describeRecording({ source: s, index }: Recording): string {
  const out = [
    `The recording "${recordingName(s)}": ${secs(s.durationMs)} (${s.durationMs} ms), ${s.width}×${s.height}, ${Math.round(s.fps)} fps${s.hasAudio ? "" : ", no sound"}${index.loudnessLufs !== null ? `, loudness ${index.loudnessLufs.toFixed(1)} LUFS` : ""}.`,
    `Shots (start–end ms): ${index.shots.map((r) => `${r.startMs}–${r.endMs}`).join(", ") || "one"}`,
    `Pauses of half a second or more (start–end ms): ${index.silences.map((r) => `${r.startMs}–${r.endMs}`).join(", ") || "none"}`,
  ]
  const faces = facesSummary(index.lanes?.find((l) => l.lane === "faces"), s.durationMs)
  if (faces) out.push(faces)
  const more = (index.lanes ?? []).filter((l) => l.lane !== "faces").map((l) => l.lane)
  if (more.length > 0) out.push(`Other lanes, for read_index: ${more.join(", ")}.`)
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
export function describe(b: Board, s: Source | null, names: Record<string, string> = {}): string {
  return b.kind === "video" ? describeBoard(b, s, names) : describeDesign(b)
}

export function describeBoard(b: VideoBoard, s: Source | null, names: Record<string, string> = {}): string {
  // A cut of several recordings names each clip's.
  const several = new Set(b.clips.map((c) => c.source)).size > 1
  const clips = b.clips.map((c) => `${c.transition ? `(${c.transition.kind} ${c.transition.durationMs} ms) ` : ""}${several ? `"${names[c.source] ?? c.source}" ` : ""}${c.inMs}–${c.outMs}`).join(", ")
  const audio = `denoise ${b.audio.denoise ? "on" : "off"}, loudness ${b.audio.loudnessLufs === null ? "as recorded" : `${b.audio.loudnessLufs} LUFS`}, volume ${b.audio.volume}%${b.audio.music ? `, music ${b.audio.music.file} at ${b.audio.music.volume}%${b.audio.music.duck ? ", ducked" : ""}` : ", no music"}${b.fade.inMs || b.fade.outMs ? `; fades ${b.fade.inMs} ms in, ${b.fade.outMs} ms out` : ""}`
  const of = s ? ` of the ${secs(s.durationMs)} recording` : ""
  const layers = b.layers.length === 0 ? "No layers." : `Layers (ms of the cut): ${b.layers.map((l) => `${l.id} ${l.atMs}–${l.atMs + l.durationMs} "${textOf(l.html).slice(0, 60)}"`).join("; ")}.`
  const moves = b.framing.mode === "fill" && (b.framing.path?.length ?? 0) > 1 ? `, following a path of ${b.framing.path!.length} points (ms of the cut: ${b.framing.path!.map((p) => `${p.atMs} at (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`).join("; ")})` : ""
  const framing = `Framing: ${b.framing.mode}${b.framing.mode === "fill" ? `, focus (${b.framing.x.toFixed(2)}, ${b.framing.y.toFixed(2)})${moves}` : ""}.`
  const zooms = b.zooms.length === 0 ? "No zooms." : `Zooms (ms of the cut): ${b.zooms.map((z) => `${z.id} ${z.atMs}–${z.atMs + z.durationMs} at (${z.x.toFixed(2)}, ${z.y.toFixed(2)}) ×${z.scale}`).join("; ")}.`
  const fx = (b.effects ?? []).length === 0 ? "" : ` Effects (ms of the cut): ${b.effects.map((e) => `${e.id} ${e.name} (${e.kind}) ${e.fromMs}–${e.toMs ?? "end"}`).join("; ")}.`
  const box = (o: VideoBoard["overlays"][number]) => (o.box.w === 1 && o.box.h === 1 ? "full frame" : `box (${o.box.x}, ${o.box.y}, ${o.box.w}×${o.box.h})`)
  const onTop = b.overlays.length === 0 ? "" : ` On top (ms of the cut): ${b.overlays.map((o) => `${o.id} "${names[o.source] ?? o.source}" ${o.atMs}–${o.atMs + o.durationMs} from ${o.inMs} ms, ${box(o)}${o.volume > 0 ? `, sound ${o.volume}%` : ""}`).join("; ")}.`
  const sounds = b.sounds.length === 0 ? "" : ` Sounds (ms of the cut): ${b.sounds.map((x) => `${x.id} ${x.file} ${x.atMs}–${x.atMs + x.durationMs} at ${x.volume}%`).join("; ")}.`
  return `The video board "${b.name}" (${b.output.width}×${b.output.height}) plays ${secs(boardDurationMs(b))}${of} as ${count(b.clips.length, "clip")}${clips ? ` (ms of the recording): ${clips}` : ""}. Captions ${b.captions.enabled ? `on${b.captions.lift !== undefined ? `, ${Math.round(b.captions.lift * 100)}% up from the bottom` : ""}` : "off"}${b.captions.fixes?.length ? `, ${count(b.captions.fixes.length, "word")} spelled as fixed (${b.captions.fixes.slice(0, 8).map((f) => `word ${f.word} "${f.text}"`).join(", ")}${b.captions.fixes.length > 8 ? ", …" : ""})` : ""}. Audio: ${audio}. ${framing} ${zooms}${fx} ${layers}${onTop}${sounds} ${targetLine(b)}`
}

// describeLibrary lists the looks, effects and transitions there are.
export function describeLibrary(effects: EffectDef[], turnedAway: Array<{ slug: string; plugin: string; drift: number }> = []): string {
  const away = turnedAway.length === 0 ? "" : ` Not offered, from plugins, because what they export doesn't match what they preview (so you can say why if asked for one): ${turnedAway.map((t) => `${t.slug} from ${t.plugin} (${Number.isFinite(t.drift) ? `${t.drift.toFixed(0)} of 255 apart` : "couldn't be compared"})`).join("; ")}.`
  if (effects.length === 0) return away ? `\n${away.trim()}` : ""
  const of = (k: string) => effects.filter((e) => e.kind === k).map((e) => `${e.slug} (${e.description || e.name})`).join("; ")
  return `\nThe library (apply_effect, by name; save_effect adds one): looks: ${of("look") || "none"}. Effects: ${of("effect") || "none"}. Transitions: ${of("transition") || "none"}.${away}`
}

export function describeDesign(b: DesignBoard): string {
  const parts = findComponents(b.html)
  const list = parts.length === 0 ? "" : `\nIts components (change them with update_component): ${parts.map((c) => `${c.id} ${c.kind} ${JSON.stringify(c.props)}`).join("; ")}`
  return `The design board "${b.name}" is ${b.width}×${b.height} px. ${targetLine(b)}${list}\nIts HTML:\n${b.html}\nIts CSS:\n${b.css}`
}

// targetLine says where a board is going and its rules there.
function targetLine(b: Board): string {
  const t = targetFor(b)
  if (!t) return "No target: set one with set_target when you know where it's going."
  return `Target${b.target ? "" : " (from its shape)"}: ${describeTarget(t)}.`
}

function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
}

// describePoint says what the creator pointed at, so "this" is clear.
export function describePoint(p: PointedAt, b: Board): string {
  const when = p.toMs !== undefined ? `${p.atMs}–${p.toMs} ms of the cut` : `${p.atMs} ms of the cut`
  const spot = p.frame ? ` at (${p.frame.x.toFixed(2)}, ${p.frame.y.toFixed(2)}) of the frame${p.frame.w && p.frame.h ? `, a box ${p.frame.w.toFixed(2)}×${p.frame.h.toFixed(2)}` : ""}` : ""
  const what =
    p.kind === "layer"
      ? `the layer ${p.id ?? ""}${p.element ? `, at its element ${p.element}` : ""} (change it with update_layer or update_component)`
      : p.kind === "overlay"
        ? `what's on top, ${p.id ?? ""} (change it with update_overlay or remove_overlay)`
        : p.kind === "captions"
          ? "the captions"
          : p.kind === "clip"
            ? `clip ${p.clip ?? "?"} on the timeline`
            : p.kind === "sound"
              ? `the sound ${p.id ?? ""} (update_sound, remove_sound)`
              : p.kind === "stretch"
                ? "that stretch of the cut"
                : `the picture${p.recording ? `, at (${p.recording.x.toFixed(2)}, ${p.recording.y.toFixed(2)}) of the recording, ${p.recording.ms} ms into it (fractions from the top left: the same as add_zoom's x and y)` : ""}`
  return `The creator pointed at ${p.label} on "${b.name}": ${what}, ${when}${spot}. "This", "here" and "it" in the task mean that; change only that, unless the task says more.`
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
  if (ctx.point && ctx.board) parts.push(describePoint(ctx.point, ctx.board))
  if (ctx.element && ctx.board?.kind === "design") parts.push(`Selected in the design: the element at path ${ctx.element.path} (child indexes from <body>): ${ctx.element.html.length > 800 ? `${ctx.element.html.slice(0, 800)}…` : ctx.element.html}`)
  return parts.join(" ")
}
