// Analyzers are adapters: the runner keeps each lane, and makes it again
// only when the analyzer filling it, or its version, changes; the choices
// swap the part without touching anything else, including for a program of
// the creator's own.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { LaneItem } from "../../shared/lanes"
import { checkItems, chosen, runAnalyzers, type Analyzer } from "./index"

const fake = (id: string, version = 1, items: LaneItem[] = [{ startMs: 0, endMs: 1000, ref: "face1" }], available = true) => {
  const calls: string[] = []
  const a: Analyzer = { id, lane: id.split("/")[0]!, version, kind: "fact", needs: ["video"], available: () => available, run: async () => (calls.push(id), items) }
  return { a, calls }
}
const input = { video: "/tmp/v.mp4", durationMs: 5000, bin: (t: string) => t }

describe("analyzers", () => {
  let dir: string
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "jove-lanes-"))))
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it("makes a lane once, keeps it, and makes it again for a new version or another analyzer", async () => {
    const v1 = fake("faces/vision")
    const lanes = await runAnalyzers([v1.a], input, dir)
    expect(lanes).toHaveLength(1)
    expect(lanes[0]).toMatchObject({ lane: "faces", version: 1, kind: "fact", made: { by: "faces/vision" }, items: [{ startMs: 0, endMs: 1000, ref: "face1" }] })
    expect(JSON.parse(fs.readFileSync(path.join(dir, "faces.json"), "utf8")).made.by).toBe("faces/vision")

    await runAnalyzers([v1.a], input, dir)
    expect(v1.calls).toHaveLength(1) // kept

    const v2 = fake("faces/vision", 2)
    await runAnalyzers([v2.a], input, dir)
    expect(v2.calls).toHaveLength(1) // a newer version

    const other = fake("faces/mediapipe", 1, [{ startMs: 0, endMs: 2000, ref: "face1" }])
    const swapped = await runAnalyzers([other.a], input, dir)
    expect(other.calls).toHaveLength(1) // another part, swapped in
    expect(swapped[0]!.made!.by).toBe("faces/mediapipe")
  })

  it("leaves the lane as it was when its analyzer can't run here, and goes on when one fails", async () => {
    await runAnalyzers([fake("faces/vision").a], input, dir)
    const missing = fake("faces/other", 1, [], false)
    const kept = await runAnalyzers([missing.a], input, dir)
    expect(missing.calls).toHaveLength(0)
    expect(kept[0]!.made!.by).toBe("faces/vision")
    const broken: Analyzer = { ...fake("sounds/x").a, run: async () => Promise.reject(new Error("boom")) }
    const after = await runAnalyzers([broken, fake("faces/vision").a], input, dir)
    expect(after.map((l) => l.lane)).toEqual(["faces"])
  })

  it("picks each lane's analyzer: the one named, the first that can run, none when off, or your own program", () => {
    const vision = fake("faces/vision").a
    const mp = fake("faces/mediapipe").a
    const builtIn = [vision, mp]
    expect(chosen({}, builtIn).map((a) => a.id)).toEqual(["faces/vision"])
    expect(chosen({ faces: "mediapipe" }, builtIn).map((a) => a.id)).toEqual(["faces/mediapipe"])
    expect(chosen({ faces: false }, builtIn)).toEqual([])
    const own = chosen({ faces: { command: "/usr/local/bin/my-faces", version: 3 } }, builtIn)
    expect(own.map((a) => [a.id, a.version])).toEqual([["faces/command:my-faces", 3]])
    const noVision = [fake("faces/vision", 1, [], false).a, mp]
    expect(chosen({}, noVision, { bin: (t) => t }).map((a) => a.id)).toEqual(["faces/mediapipe"])
  })

  it("runs a program of your own that writes the lane, by the lane protocol", async () => {
    const prog = path.join(dir, "my-faces")
    fs.writeFileSync(
      prog,
      `#!/usr/bin/env node
const a = process.argv.slice(2), v = (n) => a[a.indexOf(n) + 1];
process.stderr.write("progress 0.5\\n");
require("fs").writeFileSync(v("--out"), JSON.stringify({ items: [{ startMs: 0, endMs: Number(v("--duration")), ref: "face1", label: v("--lane") + " in " + require("path").basename(v("--video")), junk: 1 }] }));
`,
      { mode: 0o755 },
    )
    const steps: number[] = []
    const lanes = await runAnalyzers(chosen({ faces: { command: prog } }, []), input, dir, (f) => steps.push(f))
    expect(lanes[0]).toMatchObject({ lane: "faces", made: { by: "faces/command:my-faces" }, items: [{ startMs: 0, endMs: 5000, ref: "face1", label: "faces in v.mp4" }] })
    expect(lanes[0]!.items[0]).not.toHaveProperty("junk")
    expect(steps).toContain(0.5)
  })

  it("gives back the judgement lanes jove saved, with the analyzers' lanes", async () => {
    fs.writeFileSync(path.join(dir, "sections.json"), JSON.stringify({ format: 1, lane: "sections", version: 1, kind: "judgement", made: { by: "jove", at: "x" }, items: [{ startMs: 0, endMs: 900, label: "Intro" }] }))
    const lanes = await runAnalyzers([fake("faces/vision").a], input, dir)
    expect(lanes.map((l) => l.lane)).toEqual(["faces", "sections"])
  })

  it("keeps only items with a start and an end", () => {
    expect(checkItems([{ startMs: 0, endMs: 10 }, { startMs: 5, endMs: 2 }, { endMs: 3 }, { startMs: 1, endMs: 2, box: { x: 1 } }])).toEqual([
      { startMs: 0, endMs: 10 },
      { startMs: 1, endMs: 2 },
    ])
    expect(() => checkItems("nope")).toThrow(/no items/)
  })
})
