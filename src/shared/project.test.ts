import { describe, expect, it } from "vitest"
import { boardDurationMs, designBoardFor, DESIGN_SIZES, emptyProject, Project, videoBoardFor, type Source } from "./project"

// The example in docs/design.md, so the doc and the schema can't drift apart.
const example = {
  format: 2,
  name: "jove launch",
  sources: [{ id: "a1b2c3", file: "/Users/you/Movies/demo.mov", durationMs: 151000, width: 2880, height: 1800, fps: 60, hasAudio: true }],
  boards: [
    {
      id: "b1",
      kind: "video",
      name: "launch cut",
      output: { width: 1920, height: 1080, fps: 30 },
      clips: [
        { source: "a1b2c3", inMs: 4200, outMs: 18750 },
        { source: "a1b2c3", inMs: 21000, outMs: 64300 },
      ],
      layers: [{ id: "title", atMs: 0, durationMs: 2500, html: "<h1>jove</h1>", css: "h1 { font-size: 96px }" }],
      captions: { enabled: true, style: "current-word" },
      audio: { denoise: true, loudnessLufs: -14, crossfadeMs: 20 },
    },
    { id: "d1", kind: "design", name: "thumbnail", width: 1280, height: 720, html: "<h1>jove</h1>", css: "h1 { font: 700 140px 'Helvetica Neue' }" },
  ],
}

function problems(p: unknown): string[] {
  const r = Project.safeParse(p)
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`)
}

describe("Project", () => {
  it("accepts the design doc's example and an empty project", () => {
    expect(problems(example)).toEqual([])
    expect(problems(emptyProject("untitled"))).toEqual([])
  })

  it("refuses a clip that ends before it starts", () => {
    const p = structuredClone(example)
    p.boards[0]!.clips[0] = { source: "a1b2c3", inMs: 5000, outMs: 5000 }
    expect(problems(p)).toEqual(["boards.0.clips.0: a clip must end after it starts"])
  })

  it("refuses clips from missing sources, or past their source's end", () => {
    const p = structuredClone(example)
    p.boards[0]!.clips.push({ source: "zzz", inMs: 0, outMs: 10 }, { source: "a1b2c3", inMs: 150000, outMs: 160000 })
    expect(problems(p)).toEqual(['boards.0.clips.2.source: there\'s no source "zzz"', "boards.0.clips.3.outMs: ends after its source does (151000 ms)"])
  })

  it("refuses duplicate ids, and files from another format", () => {
    const p = structuredClone(example)
    p.sources.push({ ...p.sources[0]! })
    p.boards.push(structuredClone(p.boards[0]!))
    p.boards[0]!.layers.push({ ...p.boards[0]!.layers[0]! })
    expect(problems(p)).toEqual([
      'boards.0.layers.1.id: layer id "title" is used twice',
      "sources: source ids must be unique",
      "boards: board ids must be unique",
    ])
    expect(problems({ ...example, format: 1 })).toHaveLength(1)
  })
})

describe("videoBoardFor", () => {
  const source: Source = { id: "s1", file: "/tmp/a.mov", durationMs: 61500, width: 2879, height: 1799, fps: 59.94, hasAudio: true }

  it("plays the whole source, at its own size and an even frame size", () => {
    const b = videoBoardFor("b1", "a", source)
    expect(b.clips).toEqual([{ source: "s1", inMs: 0, outMs: 61500 }])
    expect(b.output).toEqual({ width: 2880, height: 1800, fps: 60 })
    expect(boardDurationMs(b)).toBe(61500)
    expect(problems({ ...emptyProject("p"), sources: [source], boards: [b] })).toEqual([])
  })

  it("has no clips for a source with no length", () => {
    expect(videoBoardFor("b1", "a", { ...source, durationMs: 0 }).clips).toEqual([])
  })
})

describe("design boards", () => {
  it("live beside video boards, and every standard size starts valid", () => {
    const p = structuredClone(example) as unknown as { boards: unknown[] }
    for (const [i, s] of Object.values(DESIGN_SIZES).entries()) p.boards.push(designBoardFor(`size${i}`, s.name, s.width, s.height))
    expect(problems(p)).toEqual([])
  })

  it("refuse sizes outside 16–8192 px", () => {
    const p = structuredClone(example) as unknown as { boards: unknown[] }
    p.boards.push({ ...designBoardFor("big", "x", 1280, 720), width: 9000 })
    expect(problems(p)).toHaveLength(1)
  })
})
