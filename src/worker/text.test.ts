import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { visionText } from "./analyzers/text-vision"
import { joinText, type TextSample } from "./text"

const seen = (t: string, y = 0.05, c = 0.95) => ({ t, x: 0.1, y, w: 0.4, h: 0.08, c })

describe("joinText", () => {
  it("joins the same words in the same place into one stretch, ending when they go", () => {
    const samples: TextSample[] = [
      { ms: 0, texts: [seen("Ship  faster"), seen("by jove", 0.8)] },
      { ms: 1000, texts: [seen("Ship faster")] },
      { ms: 2000, texts: [seen("Ship faster")] },
      { ms: 3000, texts: [] },
    ]
    expect(joinText(samples, 1000, 4000)).toEqual([
      { startMs: 0, endMs: 3000, label: "Ship faster", box: { x: 0.1, y: 0.05, w: 0.4, h: 0.08 }, value: 0.95 },
      { startMs: 0, endMs: 1000, label: "by jove", box: { x: 0.1, y: 0.8, w: 0.4, h: 0.08 }, value: 0.95 },
    ])
  })

  it("leaves out what Vision isn't sure of, and single letters", () => {
    expect(joinText([{ ms: 0, texts: [seen("maybe", 0.05, 0.2), seen("x")] }], 1000, 2000)).toEqual([])
  })
})

// A video with text for 3 s, then blank, made with Quick Look; read by the real helper.
const helper = path.resolve(__dirname, "..", "..", "resources", "bin", process.arch, "jove-text")
const canRead = process.platform === "darwin" && fs.existsSync(helper)
describe.skipIf(!canRead)("the text lane, through Apple's Vision", () => {
  it("reads the words on screen while they're there", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jove-text-"))
    try {
      fs.writeFileSync(path.join(dir, "t.rtf"), "{\\rtf1\\ansi{\\fonttbl\\f0 Helvetica-Bold;}\\f0\\fs144 Ship faster\\par}")
      execFileSync("qlmanage", ["-t", "-s", "800", "-o", dir, path.join(dir, "t.rtf")], { stdio: "ignore" })
      const video = path.join(dir, "v.mp4")
      execFileSync("ffmpeg", ["-v", "error", "-loop", "1", "-i", path.join(dir, "t.rtf.png"), "-f", "lavfi", "-i", "color=c=white:s=800x800:d=2", "-filter_complex", "[0:v]trim=0:3,setpts=PTS-STARTPTS[a];[1:v]trim=0:2,setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1,format=yuv420p", "-r", "30", "-c:v", "libx264", video])
      const items = await visionText.run({ video, durationMs: 5000, lanes: {}, bin: () => helper, progress: () => {} })
      expect(items).toEqual([expect.objectContaining({ startMs: 0, endMs: 3000, label: "Ship faster" })])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
