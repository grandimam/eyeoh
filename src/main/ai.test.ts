// The AI's tool loop, with a scripted model in place of the real one.
import type Anthropic from "@anthropic-ai/sdk"
import { describe, expect, it } from "vitest"
import { designBoardFor, videoBoardFor, type Board, type DesignBoard, type Source, type VideoBoard } from "../shared/project"
import { Assistant, describeBoard, describeLibrary, describeRecording, searchFootage, type AskHooks, type BoardContext, type ModelCaller, type PlanItem, type SavedConversation } from "./ai"

const source: Source = { id: "s", file: "/tmp/demo.mov", durationMs: 6000, width: 1920, height: 1080, fps: 30, hasAudio: true }
const words = [
  { text: "So", startMs: 100, endMs: 300 },
  { text: "um", startMs: 400, endMs: 600 },
  { text: "this", startMs: 700, endMs: 900 },
  { text: "is", startMs: 950, endMs: 1050 },
  { text: "jovio.", startMs: 1100, endMs: 1600 },
]
const index = { transcript: "done" as const, words, shots: [{ startMs: 0, endMs: 6000 }], silences: [{ startMs: 1700, endMs: 6000 }], loudnessLufs: -19.2 }
const ctx = (over: Partial<BoardContext> = {}): BoardContext => ({
  board: videoBoardFor("b1", "demo", source),
  recording: { source, index },
  selection: null,
  playheadMs: null,
  takenIds: ["b1"],
  takenNames: ["demo"],
  pages: [{ id: "p1", name: "demo" }],
  page: "p1",
  ...over,
})

type Reply = { content: Array<Record<string, unknown>>; stop: Anthropic.Message["stop_reason"]; cost?: number }

// scripted answers each request with the next reply, and keeps the requests.
function scripted(replies: Reply[]) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = []
  const call: ModelCaller = async (params) => {
    requests.push(structuredClone(params))
    const r = replies.shift()
    if (!r) throw new Error("the script ran out")
    return { id: "m", type: "message", role: "assistant", model: "x", content: r.content, stop_reason: r.stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5, ...(r.cost !== undefined ? { cost: r.cost } : {}) } } as unknown as Anthropic.Message
  }
  return { call, requests }
}

const tool = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input })
const text = (t: string) => ({ type: "text", text: t })

function hooks(over: Partial<AskHooks> = {}) {
  const steps: string[] = []
  const drafts: unknown[] = []
  const h: AskHooks = { step: (s) => steps.push(s), draft: (b) => drafts.push(b), lookAt: async () => "SlBFRw==", grabFrame: async (ms) => ({ url: `eyeoh-media://file/frame-${ms}.jpg`, data: "SlBFRw==" }), signal: new AbortController().signal, ...over }
  return { h, steps, drafts }
}

const ranges = (b: Board) => (b.kind === "video" ? b.clips.map((c) => [c.inMs, c.outMs]) : [])
const video = (r: { boards: Board[] }) => r.boards.find((b): b is VideoBoard => b.kind === "video")!

describe("Assistant", () => {
  it("runs the model's actions on a draft and answers with what it said", async () => {
    const { call, requests } = scripted([
      { content: [text("Cutting the filler and the long pause."), tool("t1", "cut_words", { spans: [{ first: 1, last: 1 }] }), tool("t2", "cut", { ranges: [{ from_ms: 1850, to_ms: 6000 }] })], stop: "tool_use", cost: 0.01 },
      { content: [tool("t3", "set_captions", { on: true })], stop: "tool_use", cost: 0.004 },
      { content: [text("I cut the “um” and the dead air at the end, and turned captions on.")], stop: "end_turn", cost: 0.002 },
    ])
    const { h, steps, drafts } = hooks()
    const r = await new Assistant(call, "anthropic/claude-opus-5.5").ask("tighten it and add captions", ctx(), h)
    expect(ranges(video(r))).toEqual([[0, 350], [650, 1850]])
    expect(video(r).captions.enabled).toBe(true)
    expect(r.reply).toBe("I cut the “um” and the dead air at the end, and turned captions on.")
    expect(r.actions).toEqual(["cut 1 word", "cut 1 range", "turned captions on"])
    expect(r.costUsd).toBeCloseTo(0.016)
    expect(drafts).toHaveLength(3)
    expect(steps).toContain("cut 1 word")

    // What the model was sent: the index once, cached; the tools; the results.
    expect(requests).toHaveLength(3)
    expect(requests[0]!.model).toBe("anthropic/claude-opus-5.5")
    const first = requests[0]!.messages[0]!.content as Anthropic.TextBlockParam[]
    expect(first[0]!.text).toContain("1 400–600 um")
    expect(first[0]!.cache_control).toEqual({ type: "ephemeral" })
    expect(first.at(-1)!.text).toContain("The task: tighten it and add captions")
    const results = requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[]
    expect(results.map((x) => x.tool_use_id)).toEqual(["t1", "t2"])
    expect(String(results[1]!.content)).toContain("plays 1.55 s")
  })

  it("sends a bad action back to the model as an error, and carries on", async () => {
    const { call, requests } = scripted([
      { content: [tool("t1", "cut_words", { spans: [{ first: 3, last: 99 }] }), tool("t2", "cut", { ranges: [{ from_ms: "soon" }] }), tool("t3", "explode", {})], stop: "tool_use" },
      { content: [text("I couldn't find those words.")], stop: "end_turn" },
    ])
    const { h } = hooks()
    const r = await new Assistant(call, "m").ask("cut it", ctx(), h)
    expect(r.boards).toEqual([])
    expect(r.costUsd).toBeNull()
    const results = requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[]
    expect(results.every((x) => x.is_error)).toBe(true)
    expect(String(results[0]!.content)).toMatch(/no span of words 3–99/)
    expect(String(results[1]!.content)).toMatch(/bad input/)
    expect(String(results[2]!.content)).toMatch(/no action "explode"/)
  })

  it("shows the model a frame when it asks", async () => {
    const { call, requests } = scripted([
      { content: [tool("t1", "look_at", { at_ms: 1200 })], stop: "tool_use" },
      { content: [text("It's a title slide.")], stop: "end_turn" },
    ])
    const asked: number[] = []
    const { h } = hooks({ lookAt: async (ms) => (asked.push(ms), "SlBFRw==") })
    await new Assistant(call, "m").ask("what's on screen?", ctx(), h)
    expect(asked).toEqual([1200])
    const result = (requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[])[0]!
    expect((result.content as Array<{ type: string }>).map((b) => b.type)).toEqual(["image", "text"])
  })

  it("keeps a chat with the project, without its pictures, and carries it on in a new session", async () => {
    const { call, requests } = scripted([
      { content: [tool("t1", "look_at", { at_ms: 1200 })], stop: "tool_use" },
      { content: [text("A title slide.")], stop: "end_turn" },
      { content: [text("Still a title slide.")], stop: "end_turn" },
    ])
    let kept: SavedConversation | null = null
    await new Assistant(call, "m").ask("what's on screen?", ctx(), hooks({ saveChat: (c) => (kept = c) }).h, "c1")
    expect(kept).not.toBeNull()
    expect(JSON.stringify(kept)).not.toContain('"type":"image"')
    expect(JSON.stringify(kept)).toContain("not kept")
    expect(kept!.told).toEqual(["s"])
    // jove reopened: a new assistant, the same chat.
    await new Assistant(call, "m").ask("and now?", ctx(), hooks({ loadChat: () => JSON.parse(JSON.stringify(kept)) }).h, "c1")
    const msgs = requests[2]!.messages
    expect(msgs).toHaveLength(5)
    expect(JSON.stringify(msgs[0])).toContain("what's on screen?")
    expect((msgs[0]!.content as unknown[]).length).toBe(3) // the recording, the notes, the task
    expect((msgs[4]!.content as unknown[]).length).toBe(2) // the recording isn't described again
    // A conversation that doesn't read as one is ignored.
    const { call: call2, requests: req2 } = scripted([{ content: [text("Hi.")], stop: "end_turn" }])
    await new Assistant(call2, "m").ask("hi", ctx(), hooks({ loadChat: () => ({ messages: [{ role: "assistant", content: "x" }], told: [] }) as unknown as SavedConversation }).h, "c2")
    expect(req2[0]!.messages).toHaveLength(1)
  })

  it("remembers the conversation about a board, without sending the index again", async () => {
    const { call, requests } = scripted([
      { content: [text("Done.")], stop: "end_turn" },
      { content: [text("Done again.")], stop: "end_turn" },
    ])
    const a = new Assistant(call, "m")
    await a.ask("first", ctx(), hooks().h)
    await a.ask("second", ctx({ selection: { first: 2, last: 4 }, playheadMs: 900 }), hooks().h)
    const second = requests[1]!.messages
    expect(second).toHaveLength(3)
    const latest = second[2]!.content as Anthropic.TextBlockParam[]
    expect(latest).toHaveLength(2) // the notes, and the task; not the index again
    expect(latest[1]!.text).toContain('Selected in the script: words 2–4 ("this is jovio.")')
    expect(latest[1]!.text).toContain("The playhead is at 900 ms")
    a.forget("b1")
  })

  it("stops when asked, and forgets that request", async () => {
    const stop = new AbortController()
    const { call, requests } = scripted([
      { content: [tool("t1", "cut", { ranges: [{ from_ms: 0, to_ms: 100 }] }), tool("t2", "set_captions", { on: true })], stop: "tool_use" },
      { content: [text("ok")], stop: "end_turn" },
    ])
    const a = new Assistant(call, "m")
    // Stopped right after the first action: the second never runs.
    const { h, steps } = hooks({ signal: stop.signal, draft: () => stop.abort() })
    await expect(a.ask("go", ctx(), h)).rejects.toThrow()
    expect(steps).not.toContain("turned captions on")
    // The next request starts the conversation afresh, with the index.
    await a.ask("again", ctx(), hooks().h)
    expect((requests[1]!.messages[0]!.content as Anthropic.TextBlockParam[])[0]!.text).toContain('The recording "demo":')
    expect(requests[1]!.messages).toHaveLength(1)
  })

  it("refuses to loop forever, and passes on a refusal", async () => {
    const forever = scripted(Array.from({ length: 60 }, (_, i) => ({ content: [tool(`t${i}`, "set_captions", { on: i % 2 === 0 })], stop: "tool_use" as const })))
    await expect(new Assistant(forever.call, "m").ask("go", ctx(), hooks().h)).rejects.toThrow(/more than 50 steps/)
    const refused = scripted([{ content: [], stop: "refusal" }])
    await expect(new Assistant(refused.call, "m").ask("go", ctx(), hooks().h)).rejects.toThrow(/declined/)
  })
})

describe("layers and designs", () => {
  it("adds a title card to a video, then changes and removes layers by id", async () => {
    const { call } = scripted([
      { content: [tool("t1", "add_layer", { at_ms: 0, duration_ms: 2500, html: "<h1>jove</h1>", css: "h1{color:#fff}" }), tool("t2", "add_layer", { at_ms: 4000, duration_ms: 2000, html: "<p>end</p>", css: "" })], stop: "tool_use" },
      { content: [tool("t3", "update_layer", { id: "l1", duration_ms: 3000 }), tool("t4", "remove_layer", { id: "l2" }), tool("t5", "remove_layer", { id: "l9" })], stop: "tool_use" },
      { content: [text("Added a title card.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("add a title", ctx(), hooks().h)
    expect(video(r).layers).toEqual([{ id: "l1", atMs: 0, durationMs: 3000, html: "<h1>jove</h1>", css: "h1{color:#fff}" }])
    expect(r.actions).toEqual(["added a layer", "added a layer", "changed a layer", "removed a layer"])
  })

  it("spells a misheard name as it should be in the captions, leaving the transcript as heard", async () => {
    const { call, requests } = scripted([
      { content: [tool("t1", "fix_caption_words", { find: "jovio", replace: "Jove" }), tool("t2", "fix_caption_words", { find: "nobody", replace: "x" })], stop: "tool_use" },
      { content: [text("Fixed the name.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("it's Jove, not jovio", ctx(), hooks().h)
    expect(video(r).captions.fixes).toEqual([{ source: "s", word: 4, text: "Jove." }])
    expect(r.actions).toEqual(['spelled "jovio" as "Jove" in the captions (1 place)'])
    expect(JSON.stringify(requests[1]!.messages)).toContain("isn't said in that recording's words")
    expect(describeBoard(video(r), source)).toContain('1 word spelled as fixed (word 4 "Jove.")')
    expect(words[4]!.text).toBe("jovio.") // the transcript keeps what was heard
  })

  it("is told which plugin looks aren't offered, and why", () => {
    const line = describeLibrary([], [{ slug: "liar", plugin: "Retro", drift: 140.5 }])
    expect(line).toContain("liar from Retro (141 of 255 apart)")
    expect(describeLibrary([])).toBe("")
  })

  it("makes a thumbnail from a frame of the recording, as a new design board", async () => {
    const { call, requests } = scripted([
      { content: [tool("t1", "grab_frame", { at_ms: 1200 })], stop: "tool_use" },
      { content: [tool("t2", "create_design", { name: "demo", size: "thumbnail", html: '<img src="eyeoh-media://file/frame-1200.jpg">', css: "img{width:100%}" })], stop: "tool_use" },
      { content: [text("Made a thumbnail.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("make a thumbnail", ctx(), hooks().h)
    // "demo" is taken by the video board, so the design gets "demo 2"; its id is new.
    expect(r.boards).toEqual([{ id: "d1", kind: "design", name: "demo 2", width: 1280, height: 720, html: '<img src="eyeoh-media://file/frame-1200.jpg">', css: "img{width:100%}", page: "p1" }])
    const grabbed = (requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[])[0]!
    expect(JSON.stringify(grabbed.content)).toContain("Its URL: eyeoh-media://file/frame-1200.jpg")
  })

  it("edits the selected design board, and says when an action doesn't fit it", async () => {
    const design: DesignBoard = designBoardFor("d1", "thumbnail", 1280, 720)
    const { call, requests } = scripted([
      { content: [tool("t1", "set_design", { css: "main{background:#f2b33d}" }), tool("t2", "cut", { ranges: [{ from_ms: 0, to_ms: 100 }] })], stop: "tool_use" },
      { content: [text("Made the background yellow.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("yellow background", ctx({ board: design }), hooks().h)
    expect(r.boards).toEqual([{ ...design, css: "main{background:#f2b33d}" }])
    expect(requests[0]!.tools!.map((t) => (t as Anthropic.Tool).name)).toEqual(expect.arrayContaining(["set_design", "create_design", "cut", "plan", "ask_creator"]))
    const first = requests[0]!.messages[0]!.content as Anthropic.TextBlockParam[]
    expect(first.at(-1)!.text).toContain('The design board "thumbnail" is 1280×720 px.')
    const results = requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[]
    expect(String(results[1]!.content)).toMatch(/no action "cut"|works on video boards/)
  })
})

describe("versions and zooms", () => {
  it("makes a 9:16 version filling around a focus, and zooms on a click", async () => {
    const { call } = scripted([
      { content: [tool("t1", "add_zoom", { at_ms: 1000, duration_ms: 2000, x: 0.7, y: 0.3, scale: 2 }), tool("t2", "make_version", { aspect: "9:16", focus_x: 0.7 })], stop: "tool_use" },
      { content: [tool("t3", "set_framing", { mode: "fit" }), tool("t4", "remove_zoom", { id: "z9" })], stop: "tool_use" },
      { content: [text("Zoomed on the click and made a vertical version.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("vertical, and zoom on the click", ctx(), hooks().h)
    const original = r.boards.find((b) => b.id === "b1") as VideoBoard
    const vertical = r.boards.find((b) => b.id === "b2") as VideoBoard
    expect(original.zooms).toEqual([{ id: "z1", atMs: 1000, durationMs: 2000, x: 0.7, y: 0.3, scale: 2 }])
    expect(original.framing).toEqual({ mode: "fit", x: 0.5, y: 0.5 }) // set_framing works on the selected board
    expect(vertical).toMatchObject({ name: "demo 9:16", output: { width: 1080, height: 1920 }, framing: { mode: "fill", x: 0.7, y: 0.5 }, layers: [] })
    expect(vertical.zooms).toHaveLength(1) // made after the zoom, so it has it
    expect(r.actions).toEqual(["added a zoom", "made demo 9:16", "changed the framing"])
  })
})

describe("the index's lanes", () => {
  const faces = { format: 1 as const, lane: "faces", version: 1, kind: "fact" as const, items: [{ startMs: 0, endMs: 6000, ref: "face1", box: { x: 0.15, y: 0.2, w: 0.2, h: 0.3 }, value: 0.97 }] }
  const withFaces = () => ctx({ recording: { source, index: { ...index, lanes: [faces] } } })

  it("reads a stretch lane by lane, and keeps the main face in a vertical version", async () => {
    const { call, requests } = scripted([
      { content: [tool("t1", "read_index", { from_ms: 1000, to_ms: 2000 }), tool("t2", "make_version", { aspect: "9:16" })], stop: "tool_use" },
      { content: [text("Made it, with you in frame.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("a vertical version", withFaces(), hooks().h)
    const read = String((requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[])[0]!.content)
    expect(read).toContain("faces (fact): 1 item")
    expect(read).toContain("0–6000 face1 at (0.15, 0.20) size 0.20×0.30")
    expect(read).toContain("pauses (fact): 1 item")
    const vertical = r.boards.find((b) => b.id === "b2") as VideoBoard
    // The face's centre, (0.25, 0.35), written into the board: not the frame's centre.
    expect(vertical.framing).toEqual({ mode: "fill", x: 0.25, y: 0.35 })
    expect(r.actions).toEqual(["made demo 9:16, the main face kept in frame (focus 0.25, 0.35)"])
  })

  it("follows a face that moves, in a vertical version, and holds it with set_framing", async () => {
    const moving = { ...faces, items: [{ startMs: 0, endMs: 3000, ref: "face1", box: { x: 0.1, y: 0.2, w: 0.2, h: 0.3 } }, { startMs: 3000, endMs: 6000, ref: "face1", box: { x: 0.6, y: 0.2, w: 0.2, h: 0.3 } }] }
    const { call } = scripted([
      { content: [tool("t1", "make_version", { aspect: "9:16" })], stop: "tool_use" },
      { content: [tool("t2", "set_framing", { board: "demo 9:16", follow_face: false })], stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
    ])
    const steps: string[] = []
    const r = await new Assistant(call, "m").ask("vertical, following me", ctx({ recording: { source, index: { ...index, lanes: [moving] } } }), hooks({ step: (s) => steps.push(s) }).h)
    expect(steps).toContain("made demo 9:16, following the main face (1 move)")
    const vertical = r.boards.find((b) => b.id === "b2") as VideoBoard
    // Held still at the end: the path's gone, its first focus kept.
    expect(vertical.framing).toEqual({ mode: "fill", x: 0.2, y: 0.35 })
  })

  it("tells jove about a recording's faces the first time, and a focus given still wins", async () => {
    expect(describeRecording({ source, index: { ...index, lanes: [faces] } })).toContain("Faces (the faces lane: read_index has where each is at each moment): face1 in 100% of it, mostly at (0.25, 0.35).")
    const { call } = scripted([
      { content: [tool("t1", "make_version", { aspect: "9:16", focus_x: 0.8 })], stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("vertical, on the right", withFaces(), hooks().h)
    expect((r.boards.find((b) => b.id === "b2") as VideoBoard).framing).toEqual({ mode: "fill", x: 0.8, y: 0.5 })
  })
})

describe("targets", () => {
  it("tells jove where a board is going, and lets it say", async () => {
    expect(describeBoard(videoBoardFor("b1", "demo", source), source)).toContain("Target (from its shape): YouTube (1920×1080)")
    const { call } = scripted([
      { content: [tool("t1", "make_version", { aspect: "9:16" }), tool("t2", "set_target", { board: "demo 9:16", target: "tiktok" })], stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("a vertical one for TikTok", ctx(), hooks().h)
    const vertical = r.boards.find((b) => b.id === "b2") as VideoBoard
    expect(vertical.target).toBe("tiktok")
    expect(r.actions).toEqual(["made demo 9:16", "set demo 9:16 for TikTok"])
  })
})

describe("searching and saving lanes", () => {
  it("finds a phrase in what's said and what's on screen, and saves its own sections", async () => {
    const text = { format: 1 as const, lane: "text", version: 1, kind: "fact" as const, items: [{ startMs: 2000, endMs: 5000, label: "jovio pricing", box: { x: 0.1, y: 0.1, w: 0.5, h: 0.1 } }] }
    const saved: Array<[string, unknown]> = []
    const { call, requests } = scripted([
      { content: [tool("t1", "search_index", { query: "jovio" }), tool("t2", "save_lane", { lane: "sections", items: [{ start_ms: 0, end_ms: 1600, label: "Hello" }, { start_ms: 1600, end_ms: 6000, label: "Pricing" }] }), tool("t3", "save_lane", { lane: "faces", items: [] })], stop: "tool_use" },
      { content: [tool("t4", "read_index", { from_ms: 0, to_ms: 6000, lanes: ["sections"] })], stop: "tool_use" },
      { content: [{ type: "text", text: "Saved its sections." }], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("find jovio, and mark the sections", ctx({ recording: { source, index: { ...index, lanes: [text] } } }), hooks({ saveLane: (sid, lane) => saved.push([sid, lane]) }).h)
    const results = requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[]
    const found = String(results[0]!.content)
    expect(found).toContain("words: ") // what's said: "jovio."
    expect(found).toContain('"demo" text: 2000–5000 jovio pricing')
    expect(String(results[1]!.content)).toContain('Saved 2 items as the "sections" lane')
    expect(String(results[2]!.content)).toMatch(/"faces" is a measured lane/)
    expect(saved).toEqual([["s", expect.objectContaining({ lane: "sections", kind: "judgement", made: expect.objectContaining({ by: "jove" }), items: [{ startMs: 0, endMs: 1600, label: "Hello" }, { startMs: 1600, endMs: 6000, label: "Pricing" }] })]])
    // Read back in the same task.
    expect(String((requests[2]!.messages[4]!.content as Anthropic.ToolResultBlockParam[])[0]!.content)).toContain("sections (judgement): 2 items")
    expect(r.actions).toEqual(["saved the sections of demo"])
  })
})

describe("checks", () => {
  it("sends what the checks find back to jove when it's done, until there are no errors", async () => {
    const { call, requests } = scripted([
      { content: [tool("t1", "set_captions", { on: true })], stop: "tool_use" },
      { content: [text("Captions are on.")], stop: "end_turn" },
      { content: [tool("t2", "set_audio", { loudness_lufs: -14 })], stop: "tool_use" },
      { content: [text("Captions on, and as loud as YouTube plays.")], stop: "end_turn" },
    ])
    let checked = 0
    const check = async (b: Board) => {
      checked++
      if (b.kind !== "video") return []
      return b.audio.loudnessLufs === -14
        ? [{ check: "captions-covered", severity: "warning" as const, board: b.name, message: "a small thing" }]
        : [{ check: "loudness", severity: "error" as const, board: b.name, message: "it plays at -19.2 LUFS", fix: "set its loudness to -14 (set_audio)" }]
    }
    const r = await new Assistant(call, "m").ask("captions", ctx(), hooks({ check }).h)
    // The error went back to it, in the conversation; then it fixed it.
    const fed = requests[2]!.messages.at(-1)!.content as Anthropic.TextBlockParam[]
    expect(fed[0]!.text).toContain('error (loudness) "demo": it plays at -19.2 LUFS → set its loudness to -14 (set_audio)')
    expect(video(r).audio.loudnessLufs).toBe(-14)
    expect(r.reply).toBe("Captions on, and as loud as YouTube plays.")
    // A warning is left for the creator, not sent back.
    expect(r.checks).toEqual([expect.objectContaining({ severity: "warning", message: "a small thing" })])
    expect(checked).toBe(2)
  })

  it("stops sending them back after its rounds, and checks a board when asked", async () => {
    const { call } = scripted([
      { content: [tool("t1", "run_checks", {}), tool("t2", "set_captions", { on: true })], stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
      { content: [text("Still done.")], stop: "end_turn" },
      { content: [text("I can't fix that.")], stop: "end_turn" },
    ])
    const always = async (b: Board) => [{ check: "length", severity: "error" as const, board: b.name, message: "too long" }]
    const { h, steps } = hooks({ check: always })
    const r = await new Assistant(call, "m").ask("check it", ctx(), h)
    expect(steps).toContain("checking demo")
    expect(r.reply).toBe("I can't fix that.")
    expect(r.checks).toEqual([expect.objectContaining({ severity: "error", message: "too long" })])
  })
})

describe("chats and pages", () => {
  it("puts a picture from the folder on top, a sound at a moment, and makes a Short of a stretch", async () => {
    const pic: Source = { id: "p", file: "/tmp/.jovio/media/stills/abc.mp4", durationMs: 30_000, width: 640, height: 360, fps: 10, hasAudio: false, still: "/tmp/sunrise.png" }
    const asked: Array<[string, unknown]> = []
    const { call } = scripted([
      { content: [tool("t1", "add_overlay", { recording: "@sunrise.png", at_ms: 500, duration_ms: 2000, place: "bottom-right" }), tool("t2", "add_sound", { file: "whoosh.wav", at_ms: 400 })], stop: "tool_use" },
      { content: [tool("t3", "make_version", { aspect: "9:16", from_ms: 1000, to_ms: 3000 })], stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
    ])
    const { h, steps } = hooks({
      sourceFor: async (which, fit) => {
        asked.push([which, fit])
        return { source: pic, index: { ...index, transcript: "no-audio" as const, words: [] } }
      },
      soundMs: async () => 900,
    })
    const r = await new Assistant(call, "m").ask("Put the sunrise in the corner, a whoosh, and a Short of the middle", ctx(), h)
    const b = r.boards.find((x): x is VideoBoard => x.kind === "video" && x.id === "b1")!
    expect(asked).toEqual([["@sunrise.png", undefined]]) // on top, a picture keeps its own shape
    expect(b.overlays).toEqual([expect.objectContaining({ source: "p", atMs: 500, durationMs: 2000, volume: 0 })])
    expect(b.overlays[0]!.box.x).toBeGreaterThan(0.5)
    expect(b.sounds).toEqual([{ id: "s1", file: "whoosh.wav", inMs: 0, atMs: 400, durationMs: 900, volume: 100 }])
    const short = r.boards.find((x): x is VideoBoard => x.kind === "video" && x.id !== "b1")!
    expect(short).toMatchObject({ name: "demo Short", output: { width: 1080, height: 1920 }, captions: { enabled: true } })
    expect(ranges(short)).toEqual([[1000, 3000]])
    expect(steps).toContain("getting sunrise.png ready")
    expect(describeBoard(b, source, { p: "sunrise" })).toMatch(/On top \(ms of the cut\): o1 "sunrise" 500–2500/)
  })

  it("plans a production from a brief with its one tool, making nothing", async () => {
    const plan = { note: "A tight main cut, one Short, and three thumbnails.", items: [{ kind: "main", title: "Main cut", detail: "Cut the pauses and the um, captions on.", request: "Make a board from demo with new_video_board, cut word 1 and the pause at the end, captions on." }, { kind: "short", title: "Short: this is jove", detail: "The line that sums it up, vertical.", request: "make_version 9:16 of Main cut, 700–1600 ms." }] }
    const { call, requests } = scripted([{ content: [tool("t1", "propose_plan", plan)], stop: "tool_use" }])
    const r = await new Assistant(call, "m").propose("This week's video, one Short", ctx({ recordings: [{ source, index }], notes: "# The channel\nBeginners." }), new AbortController().signal)
    expect(r.items.map((i) => i.title)).toEqual(["Main cut", "Short: this is jove"])
    expect(r.note).toMatch(/tight main cut/)
    const req = requests[0]!
    expect(req.tool_choice).toBeUndefined() // some models refuse a forced tool
    const nudged = scripted([{ content: [text("Here's my thinking.")], stop: "end_turn" }, { content: [tool("t1", "propose_plan", plan)], stop: "tool_use" }])
    expect((await new Assistant(nudged.call, "m").propose("x", ctx({ recordings: [{ source, index }] }), new AbortController().signal)).items).toHaveLength(2)
    expect(nudged.requests[1]!.messages.at(-1)!.content).toMatch(/calling propose_plan/)
    expect(req.tools!.map((t) => t.name)).toEqual(["propose_plan"])
    const said = (req.messages[0]!.content as Array<{ type: string; text?: string }>).map((b) => b.text ?? "").join("\n")
    expect(said).toMatch(/The brief: This week's video, one Short/)
    expect(said).toMatch(/2 1100–1600|4 1100–1600 jovio\./) // the transcript, to plan from
    const bad = scripted([{ content: [tool("t1", "propose_plan", { note: "x", items: [] })], stop: "tool_use" }, { content: [tool("t2", "propose_plan", { note: "x", items: [] })], stop: "tool_use" }])
    await expect(new Assistant(bad.call, "m").propose("x", ctx(), new AbortController().signal)).rejects.toThrow(/didn't make sense/)
  })

  it("tells the model what the creator pointed at, and shows it the spot", async () => {
    const { call, requests } = scripted([{ content: [text("Zoomed in there.")], stop: "end_turn" }])
    const point = { kind: "picture" as const, atMs: 1200, frame: { x: 0.7, y: 0.3 }, recording: { sourceId: "s", ms: 1200, x: 0.7, y: 0.3 }, label: "here in the picture at 00:01" }
    await new Assistant(call, "m").ask("zoom in here", ctx({ point, pointFrame: "UE9JTlQ=" }), hooks().h)
    const first = requests[0]!.messages.at(-1)!.content as Array<{ type: string; text?: string; source?: { data: string } }>
    expect(first.some((b) => b.type === "image" && b.source?.data === "UE9JTlQ=")).toBe(true)
    const said = first.filter((b) => b.type === "text").map((b) => b.text).join("\n")
    expect(said).toMatch(/The creator pointed at here in the picture at 00:01 on "demo": the picture, at \(0\.70, 0\.30\) of the recording, 1200 ms into it/)
    expect(said).toMatch(/"This", "here" and "it" in the task mean that/)
  })

  it("keeps each chat's conversation apart, and tells each about the recording once", async () => {
    const { call, requests } = scripted([
      { content: [text("one")], stop: "end_turn" },
      { content: [text("two")], stop: "end_turn" },
      { content: [text("three")], stop: "end_turn" },
    ])
    const a = new Assistant(call, "m")
    await a.ask("first, in chat A", ctx(), hooks().h, "A")
    await a.ask("first, in chat B", ctx(), hooks().h, "B")
    await a.ask("second, in chat A", ctx(), hooks().h, "A")
    // Chat B starts afresh, with the recording; chat A's second request has
    // its first in it, and no second copy of the recording.
    expect(requests[1]!.messages).toHaveLength(1)
    expect((requests[1]!.messages[0]!.content as Anthropic.TextBlockParam[])[0]!.text).toContain('The recording "demo":')
    expect(requests[2]!.messages).toHaveLength(3)
    expect((requests[2]!.messages[2]!.content as Anthropic.TextBlockParam[]).map((b) => b.text).join(" ")).not.toContain('The recording "demo":')
  })

  it("puts designs on a page by name, making it if it's new", async () => {
    const { call } = scripted([
      { content: [tool("t1", "create_design", { name: "A", html: "<p>a</p>", css: "", page: "Thumbnails" }), tool("t2", "create_design", { name: "B", html: "<p>b</p>", css: "", page: "thumbnails" }), tool("t3", "create_design", { name: "C", html: "<p>c</p>", css: "" })], stop: "tool_use" },
      { content: [text("Made three.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("three thumbnails on a new page", ctx(), hooks().h, "A")
    expect(r.pages).toEqual([{ id: "p1", name: "demo" }, { id: "p2", name: "Thumbnails" }])
    expect(r.boards.map((b) => [b.name, b.page])).toEqual([["A", "p2"], ["B", "p2"], ["C", "p1"]])
  })
})

describe("with nothing selected", () => {
  it("makes new designs, and asks which board for an action on one", async () => {
    const { call, requests } = scripted([
      { content: [tool("t1", "create_design", { name: "poster", size: "story", html: "<h1>Launch</h1>", css: "" }), tool("t2", "cut", { ranges: [{ from_ms: 0, to_ms: 100 }] })], stop: "tool_use" },
      { content: [text("Made a poster.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("make a launch poster", ctx({ board: null }), hooks().h, "A")
    expect(r.boards).toEqual([{ id: "d1", kind: "design", name: "poster", width: 1080, height: 1920, html: "<h1>Launch</h1>", css: "", page: "p1" }])
    expect((requests[0]!.messages[0]!.content as Anthropic.TextBlockParam[]).at(-1)!.text).toContain("Nothing is selected on the canvas")
    const results = requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[]
    expect(String(results[1]!.content)).toMatch(/nothing is selected: say which board/)
  })
})

describe("the agent", () => {
  it("works across the project: reads the notes, plans, edits another board by name, checks a design, remembers", async () => {
    const thumb: DesignBoard = designBoardFor("d1", "thumbnail", 1280, 720)
    const talk = videoBoardFor("b1", "demo", source)
    const { call, requests } = scripted([
      {
        content: [
          tool("t1", "plan", { items: [{ text: "Tighten the demo", status: "doing" }, { text: "Check the thumbnail", status: "pending" }] }),
          tool("t2", "cut_words", { board: "demo", spans: [{ first: 1, last: 1 }] }),
          tool("t3", "look_at_board", { board: "thumbnail" }),
          tool("t4", "remember", { note: "the audience is beginners" }),
        ],
        stop: "tool_use",
      },
      { content: [tool("t5", "plan", { items: [{ text: "Tighten the demo", status: "done" }, { text: "Check the thumbnail", status: "done" }] })], stop: "tool_use" },
      { content: [text("I cut the “um” from the demo and checked the thumbnail.")], stop: "end_turn" },
    ])
    const plans: PlanItem[][] = []
    const noted: string[] = []
    const rendered: string[] = []
    const r = await new Assistant(call, "m").ask(
      "tighten the demo and check the thumbnail",
      ctx({ board: thumb, boards: [talk, thumb], recordings: [{ source, index }], sourceOf: { b1: "s" }, notes: "# EYEOH.md\n## The audience\nBeginners learning to code.", assets: [{ path: "logo.png", kind: "image", bytes: 2048 }] }),
      hooks({ plan: (p) => plans.push(p), remember: (n) => noted.push(n), render: async (d) => (rendered.push(d.name), "SlBFRw==") }).h,
    )
    // It's told the notes and the project, every board and asset in it.
    const first = (requests[0]!.messages[0]!.content as Anthropic.TextBlockParam[]).map((b) => b.text).join("\n")
    expect(first).toContain("Beginners learning to code.")
    expect(first).toContain('- "demo" (video')
    expect(first).toMatch(/- "thumbnail" \(design, 1280×720\) on the page "demo", selected/)
    expect(first).toContain("- logo.png (image)")
    // The design was selected; it cut the video by name.
    expect(ranges(video(r))).toEqual([[0, 350], [650, 6000]]) // the word, and half the pause each side
    expect(rendered).toEqual(["thumbnail"])
    expect(noted).toEqual(["the audience is beginners"])
    expect(plans.at(-1)!.every((p) => p.status === "done")).toBe(true)
    expect(r.plan).toEqual(plans.at(-1))
    expect(r.actions).toContain("noted: the audience is beginners")
  })

  it("asks the creator, and waits for the answer", async () => {
    const { call, requests } = scripted([
      { content: [tool("t1", "ask_creator", { question: "Cut the long pause at the end?", options: ["Yes", "Keep it"] })], stop: "tool_use" },
      { content: [text("Kept it.")], stop: "end_turn" },
    ])
    const asked: Array<[string, string[]]> = []
    await new Assistant(call, "m").ask("tidy it", ctx(), hooks({ askCreator: async (q, o) => (asked.push([q, o]), "Keep it") }).h)
    expect(asked).toEqual([["Cut the long pause at the end?", ["Yes", "Keep it"]]])
    const result = (requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[])[0]!
    expect(result.content).toBe("The creator answered: Keep it")
  })

  it("finds where something is said, as said or close", () => {
    const rec = { source, index: { ...index, words: [...words, { text: "It", startMs: 2000, endMs: 2100 }, { text: "really", startMs: 2100, endMs: 2300 }, { text: "helps", startMs: 2300, endMs: 2500 }, { text: "beginners.", startMs: 2500, endMs: 2900 }] } }
    expect(searchFootage([rec], "this is")).toEqual(['"demo" words 2–3 (700–1050 ms): …So um [this] [is] jovio. It really helps beginners.…'])
    expect(searchFootage([rec], "helps a beginner")[0]).toContain("words 7–8")
    expect(searchFootage([rec], "nothing here")).toEqual([])
  })
})

describe("components", () => {
  it("are put on designs and videos, changed by their fields, and use the brand", async () => {
    const thumb: DesignBoard = designBoardFor("d1", "thumbnail", 1280, 720)
    const talk = videoBoardFor("b1", "demo", source)
    const { call } = scripted([
      {
        content: [
          tool("t1", "set_brand", { accent: "#ff5a1f", heading_font: "Fraunces" }),
          tool("t2", "add_component", { board: "thumbnail", kind: "thumbnail", props: { headline: "Ship faster", darken: 40 } }),
          tool("t3", "add_component", { board: "demo", kind: "lower-third", props: { name: "Ada", role: "Founder" } }),
        ],
        stop: "tool_use",
      },
      { content: [tool("t4", "update_component", { board: "thumbnail", id: "c1", props: { headline: "Ship it", side: "right" } }), tool("t5", "add_component", { board: "thumbnail", kind: "sparkles" })], stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
    ])
    const sections: string[] = []
    const r = await new Assistant(call, "m").ask("brand it and make a thumbnail", ctx({ board: thumb, boards: [talk, thumb], recordings: [{ source, index }], sourceOf: { b1: "s" } }), hooks({ setBrand: (sec) => sections.push(sec) }).h)
    expect(sections[0]).toContain("- Heading font: Fraunces")
    expect(sections[0]).toContain("#ff5a1f (background, text, accent)")
    const design = r.boards.find((b): b is DesignBoard => b.kind === "design")!
    expect(design.html).toContain('data-component="thumbnail"')
    expect(design.html).toContain("Ship it")
    expect(design.html).not.toContain("Ship faster")
    expect(design.html).toContain("'Fraunces'") // the brand it set, in what it made after
    const v = video(r)
    expect(v.layers).toHaveLength(1)
    expect(v.layers[0]).toMatchObject({ atMs: 1000, durationMs: 4000 })
    expect(v.layers[0]!.html).toContain("Founder")
  })
})

describe("a project's own components", () => {
  it("are saved by the agent, then reused instead of written again", async () => {
    const thumb: DesignBoard = designBoardFor("d1", "thumbnail", 1280, 720)
    const { call } = scripted([
      { content: [tool("t1", "save_component", { name: "quote card", label: "Quote card", about: "a big pull quote", template: '<div style="font-family:{{brand.heading}}">“{{quote}}”</div>', fields: [{ key: "quote", label: "Quote", type: "text", default: "…" }] })], stop: "tool_use" },
      { content: [tool("t2", "add_component", { board: "thumbnail", kind: "quote-card", props: { quote: "Ship it" } })], stop: "tool_use" },
      { content: [text("Saved and used it.")], stop: "end_turn" },
    ])
    const saved: unknown[] = []
    const { registerComponents } = await import("../shared/components")
    const r = await new Assistant(call, "m").ask("make a quote card I can reuse", ctx({ board: thumb, boards: [thumb] }), hooks({ saveComponent: (c) => (saved.push(c), registerComponents([c])) }).h)
    expect(saved).toHaveLength(1)
    const design = r.boards.find((b): b is DesignBoard => b.kind === "design")!
    expect(design.html).toContain('data-component="quote-card"')
    expect(design.html).toContain("“Ship it”")
    registerComponents([])
  })
})

describe("checkpoints", () => {
  it("keeps the boards as they were after each action", async () => {
    const { call } = scripted([
      { content: [tool("t1", "cut", { ranges: [{ from_ms: 0, to_ms: 1000 }] }), tool("t2", "set_captions", { on: true })], stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("tidy", ctx(), hooks().h)
    expect(r.checkpoints).toHaveLength(r.actions.length)
    expect(r.checkpoints).toHaveLength(2)
    const [first, second] = r.checkpoints.map((c) => c.boards[0] as VideoBoard)
    expect(first!.captions.enabled).toBe(false) // after the cut, before the captions
    expect(second!.captions.enabled).toBe(true)
    expect(ranges(first!)).toEqual(ranges(second!))
  })
})

describe("tools", () => {
  it("uses the registry's clip tools and a connected service's, in one task", async () => {
    const extra = [{ name: "mcp__stock__search", description: "[stock] Find stock footage", input_schema: { type: "object" as const, properties: { query: { type: "string" } } } }]
    const { call, requests } = scripted([
      { content: [tool("t1", "split_clip", { at_ms: 1000 }), tool("t2", "mcp__stock__search", { query: "city at night" })], stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
    ])
    const called: unknown[] = []
    const r = await new Assistant(call, "m").ask("split it and find b-roll", ctx({ extraTools: extra }), hooks({ callExtra: async (name, input) => (called.push([name, input]), { content: [{ type: "text", text: "Saved as @stock/city.mp4" }], action: "stock: search" }) }).h)
    expect(video(r).clips.length).toBe(2)
    expect(called).toEqual([["mcp__stock__search", { query: "city at night" }]])
    expect(r.actions).toEqual(["split clip 1", "stock: search"])
    expect(requests[0]!.tools!.map((t) => t.name)).toEqual(expect.arrayContaining(["split_clip", "trim_clip", "move_clip", "delete_clip", "mcp__stock__search"]))
  })
})

describe("the library", () => {
  it("applies a look from the library, and adds one it hasn't got to the creator's library", async () => {
    const { BUILT_IN_EFFECTS } = await import("../shared/library")
    const { call, requests } = scripted([
      { content: [tool("t1", "apply_effect", { effect: "Noir" }), tool("t2", "save_effect", { name: "VHS", kind: "look", description: "Old tape", css: "saturate(1.4) contrast(1.1) blur(0.5px)", ffmpeg: "eq=saturation=1.4:contrast=1.1,noise=alls=12:allf=t" })], stop: "tool_use" },
      { content: [tool("t3", "apply_effect", { effect: "vhs" })], stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
    ])
    const saved: string[] = []
    const r = await new Assistant(call, "m").ask("make it look like an old tape", ctx({ effects: BUILT_IN_EFFECTS }), hooks({ saveEffect: (d) => saved.push(d.slug) }).h)
    expect(saved).toEqual(["vhs"])
    expect(video(r).effects.map((e) => [e.slug, e.toMs])).toEqual([["vhs", null]]) // a look replaces the look
    expect(JSON.stringify(requests[0]!.messages[0])).toContain("noir (Black and white with bite)")
  })
})

describe("several recordings", () => {
  it("arranges a cut from ranges of two takes, and names each clip's recording", async () => {
    const take2: Source = { ...source, id: "s2", file: "/tmp/take 2.mov" }
    const talk = videoBoardFor("b1", "demo", source)
    const { call, requests } = scripted([
      { content: [tool("t1", "arrange", { board: "demo", clips: [{ recording: "demo", from_ms: 0, to_ms: 1500 }, { recording: "take 2", from_ms: 2000, to_ms: 4000 }] }), tool("t2", "cut_words", { board: "demo", recording: "take 2", spans: [{ first: 0, last: 0 }] })], stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
    ])
    const r = await new Assistant(call, "m").ask("best takes", ctx({ boards: [talk], recordings: [{ source, index }, { source: take2, index }], sourceOf: { b1: "s" } }), hooks().h)
    const v = video(r)
    expect(v.clips.map((c) => [c.source, c.inMs, c.outMs])).toEqual([["s", 0, 1500], ["s2", 2000, 4000]])
    const results = requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[]
    expect(String(results[0]!.content)).toContain('"take 2" 2000–4000')
  })
})

describe("what the AI is told", () => {
  it("describes the recording, and says why there's no transcript", () => {
    const d = describeRecording({ source, index })
    expect(d).toContain('The recording "demo": 6.00 s (6000 ms), 1920×1080, 30 fps, loudness -19.2 LUFS.')
    expect(d).toContain("Pauses of half a second or more (start–end ms): 1700–6000")
    expect(d).toContain("4 1100–1600 jovio.")
    expect(describeRecording({ source, index: { transcript: "no-audio", words: [], shots: [], silences: [], loudnessLufs: null } })).toContain("No transcript: the recording has no sound.")
  })

  it("describes the board", () => {
    const b = { ...videoBoardFor("b1", "demo", source), clips: [{ source: "s", inMs: 0, outMs: 1000 }, { source: "s", inMs: 2000, outMs: 3000 }] }
    expect(describeBoard(b, source)).toBe('The video board "demo" (1920×1080) plays 2.00 s of the 6.00 s recording as 2 clips (ms of the recording): 0–1000, 2000–3000. Captions off. Audio: denoise off, loudness as recorded, volume 100%, no music. Framing: fill, focus (0.50, 0.50). No zooms. No layers. Target (from its shape): YouTube (1920×1080); loudness -14 LUFS; keep text and faces clear of the top 6%, bottom 6%, left 3% and right 3%, which the platform covers.')
  })
})
