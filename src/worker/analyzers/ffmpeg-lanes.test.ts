// The lanes ffmpeg fills, from its real output: a test video whose second
// half is still bars (frozen), with a tone, then silence.
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { loudnessFfmpeg, loudnessLines, pictureFfmpeg, pictureLines } from "./ffmpeg-lanes"

const hasFFmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
})()

describe("reading ffmpeg's logs", () => {
  it("reads black and frozen stretches, frozen to the end too", () => {
    const log = "[Parsed_blackdetect_0 @ 0x1] black_start:0 black_end:0.8 black_duration:0.8\n[Parsed_freezedetect_1 @ 0x1] lavfi.freezedetect.freeze_start: 2.5\n"
    expect(pictureLines(log, 5000)).toEqual([
      { startMs: 0, endMs: 800, label: "black" },
      { startMs: 2500, endMs: 5000, label: "frozen" },
    ])
  })

  it("averages each second's momentary loudness, leaving out silence", () => {
    const log = ["t: 0.1 TARGET:-23 LUFS M: -20.0 S:-120.7", "t: 0.6 TARGET:-23 LUFS M: -20.0 S:-120.7", "t: 1.2 TARGET:-23 LUFS M:   nan S: -30.0", "t: 2.4 TARGET:-23 LUFS M: -30.0 S: -25"].join("\n")
    expect(loudnessLines(log, 5000)).toEqual([
      { startMs: 0, endMs: 1000, value: -20 },
      { startMs: 2000, endMs: 3000, value: -30 },
    ])
  })
})

describe.skipIf(!hasFFmpeg)("the ffmpeg analyzers", () => {
  let dir: string
  let video: string
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "jove-ffmpeg-lanes-"))
    video = path.join(dir, "v.mp4")
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=duration=2.5:size=320x180:rate=30", "-f", "lavfi", "-i", "smptebars=duration=2.5:size=320x180:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v];[2:a]apad,atrim=0:5[a]", "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", video])
  }, 60_000)
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
  const input = () => ({ video, durationMs: 5000, lanes: {}, bin: (t: string) => t, progress: () => {} })

  it("finds the still bars frozen", async () => {
    const items = await pictureFfmpeg.run(input())
    const frozen = items.find((i) => i.label === "frozen")
    expect(frozen).toBeDefined()
    expect(Math.abs(frozen!.startMs - 2500)).toBeLessThan(200)
  })

  it("measures the tone, and leaves the silence out", async () => {
    const items = await loudnessFfmpeg.run(input())
    expect(items.length).toBeGreaterThanOrEqual(2)
    expect(items[0]!.startMs).toBe(0)
    expect(items.every((i) => i.startMs < 3000)).toBe(true) // the tone is 2 s
  })
})
