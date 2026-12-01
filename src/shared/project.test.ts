import { describe, expect, it } from "vitest"
import { emptyProject, outputDurationMs, Project } from "./project"

// The example in docs/design.md, so the doc and the schema can't drift apart.
const example = {
  format: 1,
  output: { width: 1920, height: 1080, fps: 30 },
  sources: [{ id: "s1", file: "demo.mov", durationMs: 612000 }],
  clips: [
    { source: "s1", inMs: 4200, outMs: 18750 },
    { source: "s1", inMs: 21000, outMs: 64300 },
  ],
  layers: [{ id: "title", atMs: 0, durationMs: 2500, html: "<h1>jove</h1>", css: "h1 { font-size: 96px }" }],
  captions: { enabled: true, style: "bold-bottom" },
  audio: { denoise: true, loudnessLufs: -14, crossfadeMs: 20 },
}

function problems(p: unknown): string[] {
  const r = Project.safeParse(p)
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`)
}

describe("Project", () => {
  it("accepts the design doc's example and an empty project", () => {
    expect(problems(example)).toEqual([])
    expect(problems(emptyProject())).toEqual([])
  })

  it("refuses a clip that ends before it starts", () => {
    const p = structuredClone(example)
    p.clips[0] = { source: "s1", inMs: 5000, outMs: 5000 }
    expect(problems(p)).toEqual(["clips.0: a clip must end after it starts"])
  })

  it("refuses clips from missing sources, or past their source's end", () => {
    const p = structuredClone(example)
    p.clips.push({ source: "s2", inMs: 0, outMs: 10 }, { source: "s1", inMs: 600000, outMs: 700000 })
    expect(problems(p)).toEqual(['clips.2.source: there\'s no source "s2"', "clips.3.outMs: ends after its source does (612000 ms)"])
  })

  it("refuses duplicate ids and files from a newer eyeoh", () => {
    const p = structuredClone(example)
    p.sources.push({ id: "s1", file: "other.mov", durationMs: 612000 })
    p.layers.push({ ...p.layers[0]! })
    expect(problems(p)).toEqual(["sources: source ids must be unique", 'layers.1.id: layer id "title" is used twice'])
    expect(problems({ ...example, format: 2 })).toHaveLength(1)
  })
})

it("outputDurationMs adds up the clips", () => {
  expect(outputDurationMs(Project.parse(example))).toBe(14550 + 43300)
  expect(outputDurationMs(emptyProject())).toBe(0)
})
