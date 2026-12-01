import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parseProbe, parseRate, probe } from "./probe"

describe("parseProbe", () => {
  it("reads a screen recording's details", () => {
    expect(
      parseProbe({
        format: { duration: "61.500000", size: "48211334" },
        streams: [
          { codec_type: "video", codec_name: "h264", width: 2880, height: 1800, avg_frame_rate: "60/1", r_frame_rate: "60/1" },
          { codec_type: "audio", codec_name: "aac" },
        ],
      }),
    ).toEqual({ durationMs: 61500, width: 2880, height: 1800, fps: 60, videoCodec: "h264", hasAudio: true, sizeBytes: 48211334 })
  })

  it("falls back where ffprobe leaves things out", () => {
    const r = parseProbe({ streams: [{ codec_type: "video", duration: "2.0", avg_frame_rate: "0/0", r_frame_rate: "30000/1001" }] })
    expect(r).toMatchObject({ durationMs: 2000, fps: 29.97, videoCodec: "unknown", hasAudio: false, sizeBytes: 0 })
  })

  it("refuses files without video", () => {
    expect(() => parseProbe({ streams: [{ codec_type: "audio" }] })).toThrow("this file has no video")
  })
})

it("parseRate", () => {
  expect(parseRate("30/1")).toBe(30)
  expect(parseRate("24000/1001")).toBe(23.976)
  expect(parseRate("0/0")).toBe(0)
  expect(parseRate(undefined)).toBe(0)
})

const hasFFmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
})()

describe.skipIf(!hasFFmpeg)("probe, with the real ffprobe", () => {
  it("reads a video ffmpeg made", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-probe-"))
    try {
      const file = path.join(dir, "t.mp4")
      execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=duration=1:size=160x90:rate=25", "-pix_fmt", "yuv420p", file])
      const r = await probe(file)
      expect(r).toMatchObject({ width: 160, height: 90, fps: 25, hasAudio: false })
      expect(Math.abs(r.durationMs - 1000)).toBeLessThan(100)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("says what went wrong with a file it can't read", async () => {
    await expect(probe("/nonexistent/eyeoh.mp4")).rejects.toThrow(/ffprobe couldn't read this file/)
  })
})
