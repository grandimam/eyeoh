// Export, with the real ffmpeg. The test recording is a second of red, a
// second of green and a second of blue over a tone, so what plays when in the
// result says which parts were kept.
import { execFileSync, spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { Audio } from "../shared/project"
import { exportArgs, exportVideo, type ExportOptions, type ExportProgress } from "./exporter"
import { integratedLoudness } from "./parse"
import { probe } from "./probe"

const hasFFmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
})()

const audio: Audio = { denoise: false, loudnessLufs: null, crossfadeMs: 20, volume: 100, music: null }
const output = { width: 320, height: 240, fps: 30 }

// colorAt is the colour of the first frame at or after seconds: its average,
// or the pixel at x, y.
function colorAt(file: string, seconds: number, x?: number, y?: number): [number, number, number] {
  const vf = x === undefined ? "scale=1:1" : `format=rgb24,crop=1:1:${x}:${y}`
  const out = execFileSync("ffmpeg", ["-v", "error", "-ss", String(seconds), "-i", file, "-frames:v", "1", "-vf", vf, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
  return [out[0]!, out[1]!, out[2]!]
}

// ffmpegLog runs ffmpeg for what it reports on stderr.
const ffmpegLog = (args: string[]) => spawnSync("ffmpeg", ["-v", "info", "-nostats", ...args, "-f", "null", "-"], { encoding: "utf8" }).stderr

const named = ([r, g, b]: [number, number, number]) => (r > 180 && g < 90 && b < 90 ? "red" : r < 90 && g > 100 && b < 90 ? "green" : r < 90 && g < 90 && b > 180 ? "blue" : r > 180 && g > 180 && b < 90 ? "yellow" : r < 30 && g < 30 && b < 30 ? "black" : `rgb(${r},${g},${b})`)

describe.skipIf(!hasFFmpeg)("exportVideo", () => {
  let dir: string
  let rgb: string
  let square: string
  const opts = (o: Partial<ExportOptions>): ExportOptions => ({
    sources: { rgb: { file: rgb, hasAudio: true }, sq: { file: square, hasAudio: false } },
    clips: [],
    output,
    audio,
    dest: path.join(dir, `out-${Math.random().toString(36).slice(2)}.mp4`),
    ...o,
  })

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-export-"))
    rgb = path.join(dir, "rgb.mp4")
    square = path.join(dir, "square.mp4")
    const color = (c: string) => ["-f", "lavfi", "-i", `color=c=${c}:size=320x240:rate=30:duration=1`]
    execFileSync("ffmpeg", [
      "-v", "error", ...color("red"), ...color("green"), ...color("blue"),
      "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
      "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]",
      "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", rgb,
    ])
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=yellow:size=200x200:rate=25:duration=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", square])
  }, 60_000)

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  it("keeps only the clips, in order, at whole frames", async () => {
    const progress: ExportProgress[] = []
    const o = opts({ clips: [{ source: "rgb", inMs: 0, outMs: 1000 }, { source: "rgb", inMs: 2000, outMs: 3000 }] })
    const r = await exportVideo(o, (p) => progress.push(p))
    expect(r).toMatchObject({ file: o.dest, durationMs: 2000 })
    expect(r.sizeBytes).toBe(fs.statSync(o.dest).size)
    expect(fs.existsSync(`${o.dest}.part`)).toBe(false)
    const p = await probe(o.dest)
    expect(p).toMatchObject({ width: 320, height: 240, fps: 30, videoCodec: "h264", hasAudio: true })
    expect(Math.abs(p.durationMs - 2000)).toBeLessThan(60)
    expect(named(colorAt(o.dest, 0.5))).toBe("red")
    expect(named(colorAt(o.dest, 0.95))).toBe("red") // the last frame of the first clip, at 0.967
    expect(named(colorAt(o.dest, 1))).toBe("blue") // the first of the second
    expect(named(colorAt(o.dest, 1.5))).toBe("blue")
    expect(progress.at(-1)).toEqual({ overall: 1 })
  })

  it("blends clips at a cut, centred on it, keeping the cut's length", async () => {
    // Red to blue, crossfaded over 400 ms: from 0.6 s to 1.0 s, half each.
    const o = opts({ clips: [{ source: "rgb", inMs: 0, outMs: 800 }, { source: "rgb", inMs: 2200, outMs: 3000, transition: { kind: "crossfade", durationMs: 400 } }] })
    expect((await exportVideo(o)).durationMs).toBe(1600)
    const streams = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "csv=p=0", o.dest], { encoding: "utf8" })
    for (const line of streams.trim().split("\n")) expect(Math.abs(Number(line.split(",")[1]) - 1.6), line).toBeLessThan(0.05)
    expect(named(colorAt(o.dest, 0.4))).toBe("red")
    const [r, , b] = colorAt(o.dest, 0.8) // halfway: half of each
    expect(Math.abs(r - b)).toBeLessThan(40)
    expect(r).toBeGreaterThan(80)
    expect(named(colorAt(o.dest, 1.2))).toBe("blue")
  })

  it("wipes as xfade does, and mixes blends with plain cuts", async () => {
    const wipe = opts({ clips: [{ source: "rgb", inMs: 0, outMs: 800 }, { source: "rgb", inMs: 2200, outMs: 3000, transition: { kind: "wipe-left", durationMs: 400 } }] })
    await exportVideo(wipe)
    // Halfway through a wipe left: the outgoing clip on the left, the incoming on the right.
    expect([named(colorAt(wipe.dest, 0.8, 40, 120)), named(colorAt(wipe.dest, 0.8, 280, 120))]).toEqual(["red", "blue"])
    const mixed = opts({
      clips: [
        { source: "rgb", inMs: 0, outMs: 800 },
        { source: "rgb", inMs: 2200, outMs: 2800, transition: { kind: "crossfade", durationMs: 300 } },
        { source: "rgb", inMs: 1200, outMs: 1800 }, // a plain cut
        { source: "rgb", inMs: 100, outMs: 700, transition: { kind: "wipe-right", durationMs: 300 } },
      ],
    })
    expect((await exportVideo(mixed)).durationMs).toBe(2600)
    expect([0.3, 1.1, 1.65, 2.3].map((t) => named(colorAt(mixed.dest, t)))).toEqual(["red", "blue", "green", "red"])
    expect(named(colorAt(mixed.dest, 1.36))).toBe("blue") // the plain cut at 1.4 s: just before it
    expect(named(colorAt(mixed.dest, 1.4))).toBe("green")
  })

  it("keeps sound and picture together over many short clips", async () => {
    const clips = Array.from({ length: 20 }, (_, i) => ({ source: "rgb", inMs: i * 150, outMs: i * 150 + 100 }))
    const o = opts({ clips })
    expect((await exportVideo(o)).durationMs).toBe(2000)
    const streams = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "csv=p=0", o.dest], { encoding: "utf8" })
    for (const line of streams.trim().split("\n")) expect(Math.abs(Number(line.split(",")[1]) - 2), line).toBeLessThan(0.03)
  })

  it("plays a clip that goes back in its recording", async () => {
    const o = opts({ clips: [{ source: "rgb", inMs: 2000, outMs: 3000 }, { source: "rgb", inMs: 1000, outMs: 2000 }, { source: "rgb", inMs: 0, outMs: 500 }] })
    await exportVideo(o)
    expect(exportArgs(o).args.filter((a) => a === "-i")).toHaveLength(3)
    expect([0.5, 1.5, 2.25].map((t) => named(colorAt(o.dest, t)))).toEqual(["blue", "green", "red"])
  })

  it("fits a recording of another shape, with silence where it has no sound", async () => {
    const o = opts({ clips: [{ source: "rgb", inMs: 0, outMs: 1000 }, { source: "sq", inMs: 0, outMs: 1000 }] })
    await exportVideo(o)
    const p = await probe(o.dest)
    expect(p).toMatchObject({ width: 320, height: 240, hasAudio: true })
    expect(named(colorAt(o.dest, 1.5))).toBe("yellow")
    expect(named(colorAt(o.dest, 1.5, 4, 120))).toBe("black") // pillarboxed
    const level = (from: number) => Number(/max_volume: (-?[\d.]+) dB/.exec(ffmpegLog(["-ss", String(from), "-t", "0.8", "-i", o.dest, "-af", "volumedetect"]))?.[1])
    expect(level(0.1)).toBeGreaterThan(-30) // the tone, about −20 dB
    expect(level(1.1)).toBeLessThan(-60) // silence
  })

  it("has no audio track when no clip has sound", async () => {
    const o = opts({ clips: [{ source: "sq", inMs: 0, outMs: 1000 }] })
    await exportVideo(o)
    expect(await probe(o.dest)).toMatchObject({ width: 320, height: 240, hasAudio: false })
  })

  it("applies the board's loudness", async () => {
    const o = opts({ clips: [{ source: "rgb", inMs: 0, outMs: 3000 }], audio: { ...audio, loudnessLufs: -16 } })
    await exportVideo(o)
    const lufs = integratedLoudness(ffmpegLog(["-i", o.dest, "-af", "ebur128=framelog=quiet"]))
    expect(lufs).not.toBeNull()
    expect(Math.abs(lufs! + 16)).toBeLessThan(1.5)
  })

  it("fades from and to black, and lays music under the sound, ducked", async () => {
    const music = path.join(dir, "music.m4a")
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=1", "-c:a", "aac", music])
    const o = opts({ clips: [{ source: "rgb", inMs: 0, outMs: 3000 }], fade: { inMs: 600, outMs: 600 }, audio: { ...audio, volume: 80, music: { file: "music.m4a", volume: 30, duck: true } }, musicFile: music })
    const r = await exportVideo(o)
    expect(Math.abs(r.durationMs - 3000)).toBeLessThan(80)
    expect(named(colorAt(o.dest, 0))).toBe("black") // faded in from black
    expect(named(colorAt(o.dest, 1.5))).toBe("green")
    expect(named(colorAt(o.dest, 2.95))).toBe("black") // and out to it
    // Both tones are in the sound: the voice's 440 Hz and the music's 220.
    const log = ffmpegLog(["-i", o.dest, "-af", "atrim=1:2,highpass=f=380,astats=metadata=0", "-hide_banner"])
    const low = ffmpegLog(["-i", o.dest, "-af", "atrim=1:2,lowpass=f=260,astats=metadata=0", "-hide_banner"])
    const rms = (t: string) => Number(/RMS level dB:\s*(-?[\d.]+|-inf)/.exec(t)?.[1] ?? "-200")
    expect(rms(log)).toBeGreaterThan(-40)
    expect(rms(low)).toBeGreaterThan(-60)
  })

  it("lays a caption track over the bottom of the picture, for as long as each strip says", async () => {
    // A white strip from 0.5 s to 1.0 s, nothing before or after.
    const strip = path.join(dir, "strip.png")
    const blank = path.join(dir, "blank.png")
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:size=320x60", "-frames:v", "1", "-pix_fmt", "rgba", strip])
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black@0.0:size=320x60,format=rgba", "-frames:v", "1", blank])
    const list = path.join(dir, "list.ffconcat")
    fs.writeFileSync(list, ["ffconcat version 1.0", `file '${blank}'`, "duration 0.5", `file '${strip}'`, "duration 0.5", `file '${blank}'`, "duration 1.0", `file '${blank}'`, ""].join("\n"))
    const o = opts({ clips: [{ source: "rgb", inMs: 0, outMs: 2000 }], overlay: { list, height: 60 } })
    expect((await exportVideo(o)).durationMs).toBe(2000)
    expect(Math.abs((await probe(o.dest)).durationMs - 2000)).toBeLessThan(60)
    expect(named(colorAt(o.dest, 0.25, 160, 220))).toBe("red") // before the strip shows
    expect(colorAt(o.dest, 0.75, 160, 220).every((c) => c > 230)).toBe(true) // the white strip
    expect(named(colorAt(o.dest, 0.75, 160, 100))).toBe("red") // above it
    expect(named(colorAt(o.dest, 1.25, 160, 220))).toBe("green") // after it
  })

  it("shows each still for its time, whole-frame, under the captions", async () => {
    // A transparent frame with a white box in its top-left quarter, shown
    // from 0.5 s to 1.0 s.
    const still = path.join(dir, "still.png")
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black@0.0:size=320x240,format=rgba,drawbox=x=0:y=0:w=160:h=120:color=white@1:t=fill:replace=1", "-frames:v", "1", still])
    const o = opts({ clips: [{ source: "rgb", inMs: 0, outMs: 2000 }], stills: [{ file: still, atMs: 500, durationMs: 500 }] })
    await exportVideo(o)
    expect(named(colorAt(o.dest, 0.25, 60, 60))).toBe("red") // not yet
    expect(colorAt(o.dest, 0.75, 60, 60).every((c) => c > 230)).toBe(true) // the box
    expect(named(colorAt(o.dest, 0.75, 260, 200))).toBe("red") // clear around it
    expect(named(colorAt(o.dest, 1.25, 60, 60))).toBe("green") // gone
  })

  describe("framing, zooms and presets", () => {
    let halves: string // left half red, right half blue
    let dot: string // a white square in the middle of black
    beforeAll(() => {
      halves = path.join(dir, "halves.mp4")
      dot = path.join(dir, "dot.mp4")
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:size=160x180:rate=30:duration=2", "-f", "lavfi", "-i", "color=c=blue:size=160x180:rate=30:duration=2", "-filter_complex", "[0:v][1:v]hstack", "-c:v", "libx264", "-pix_fmt", "yuv420p", halves])
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:size=320x180:rate=30:duration=2,drawbox=x=140:y=70:w=40:h=40:color=white:t=fill", "-c:v", "libx264", "-pix_fmt", "yuv420p", dot])
    }, 30_000)
    const src = (file: string) => ({ s: { file, hasAudio: false, width: 320, height: 180 } })
    const tall = { width: 180, height: 320, fps: 30 }

    it("crops a 16:9 recording to 9:16 around the focus", async () => {
      const left = opts({ sources: src(halves), clips: [{ source: "s", inMs: 0, outMs: 1000 }], output: tall, camera: { framing: { mode: "fill", x: 0, y: 0.5 }, zooms: [] } })
      const right = opts({ ...left, dest: path.join(dir, "right.mp4"), camera: { framing: { mode: "fill", x: 1, y: 0.5 }, zooms: [] } })
      await exportVideo(left)
      await exportVideo(right)
      expect(await probe(left.dest)).toMatchObject({ width: 180, height: 320 })
      expect([named(colorAt(left.dest, 0.5, 10, 160)), named(colorAt(left.dest, 0.5, 170, 160))]).toEqual(["red", "red"])
      expect([named(colorAt(right.dest, 0.5, 10, 160)), named(colorAt(right.dest, 0.5, 170, 160))]).toEqual(["blue", "blue"])
    })

    it("follows a path across the recording: red at first, blue once it's moved", async () => {
      const o = opts({ sources: src(halves), dest: path.join(dir, "moving.mp4"), clips: [{ source: "s", inMs: 0, outMs: 2000 }], output: tall, camera: { framing: { mode: "fill", x: 0, y: 0.5, path: [{ atMs: 0, x: 0, y: 0.5 }, { atMs: 1200, x: 1, y: 0.5 }] }, zooms: [] } })
      await exportVideo(o)
      expect(named(colorAt(o.dest, 0.2, 90, 160))).toBe("red")
      expect(named(colorAt(o.dest, 1.6, 90, 160))).toBe("blue")
    })

    it("fits the whole recording into 9:16, with bars", async () => {
      const o = opts({ sources: src(halves), clips: [{ source: "s", inMs: 0, outMs: 1000 }], output: tall, camera: { framing: { mode: "fit", x: 0.5, y: 0.5 }, zooms: [] } })
      await exportVideo(o)
      expect(named(colorAt(o.dest, 0.5, 90, 20))).toBe("black") // a bar
      expect(named(colorAt(o.dest, 0.5, 30, 160))).toBe("red")
      expect(named(colorAt(o.dest, 0.5, 150, 160))).toBe("blue")
    })

    it("zooms in on a point, easing in and out", async () => {
      const zoom = { id: "z1", atMs: 500, durationMs: 1200, x: 0.5, y: 0.5, scale: 3 }
      const o = opts({ sources: src(dot), clips: [{ source: "s", inMs: 0, outMs: 2000 }], output: { width: 320, height: 180, fps: 30 }, camera: { framing: { mode: "fill", x: 0.5, y: 0.5 }, zooms: [zoom] } })
      await exportVideo(o)
      // The square spans x 140–180; three times closer it spans 100–220.
      expect(named(colorAt(o.dest, 0.2, 110, 90))).toBe("black")
      expect(colorAt(o.dest, 1.1, 110, 90).every((c) => c > 200)).toBe(true)
      expect(named(colorAt(o.dest, 1.9, 110, 90))).toBe("black")
      // Half way in, the square is between: about 1.6 times its size.
      expect(colorAt(o.dest, 0.5 + 0.4 / 2 + 0.034, 135, 90).every((c) => c > 150)).toBe(true)
    })

    it("scales to the preset's size at the very end", async () => {
      const o = opts({ clips: [{ source: "rgb", inMs: 0, outMs: 1000 }], encode: { width: 160, height: 120, crf: 27, audioKbps: 96 } })
      await exportVideo(o)
      expect(await probe(o.dest)).toMatchObject({ width: 160, height: 120 })
      expect(exportArgs(o).args.join(" ")).toContain("-crf 27")
    })
  })

  it("lays what's on top over the picture for its time, in its box, and mixes in a sound", async () => {
    // Over the rgb recording: the yellow square on the right half from 0.5 s
    // to 1.5 s, and a tone at 2 s (the recording's own sound is turned off).
    const tone = path.join(dir, "tone.wav")
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=1000:duration=1", tone])
    const r = await exportVideo(
      opts({
        clips: [{ source: "rgb", inMs: 0, outMs: 3000 }],
        audio: { ...audio, volume: 0 },
        overlays: [{ file: square, hasAudio: false, inMs: 0, atMs: 500, durationMs: 1000, box: { x: 0.5, y: 0, w: 0.5, h: 1 }, volume: 0 }],
        sounds: [{ file: tone, inMs: 0, atMs: 2000, durationMs: 500, volume: 100 }],
      }),
    )
    expect(named(colorAt(r.file, 1.0, 250, 120))).toBe("yellow") // on top, on the right
    expect(named(colorAt(r.file, 1.0, 60, 120))).toBe("green") // the recording, on the left
    expect(named(colorAt(r.file, 1.7, 250, 120))).toBe("green") // gone after its time: the recording again
    const loud = (from: number, to: number) => /max_volume: (-?[\d.]+) dB/.exec(ffmpegLog(["-ss", String(from), "-t", String(to - from), "-i", r.file, "-af", "volumedetect"]))?.[1]
    expect(Number(loud(0.2, 1.8))).toBeLessThan(-60) // silence before the sound
    expect(Number(loud(2.05, 2.45))).toBeGreaterThan(-30) // the sound (a test tone is −18 dB), at its moment
  })

  it("refuses a board with nothing left, and a clip without a source", () => {
    expect(() => exportArgs(opts({ clips: [] }))).toThrow(/nothing to export/)
    expect(() => exportArgs(opts({ clips: [{ source: "zz", inMs: 0, outMs: 10 }] }))).toThrow(/isn't in the project/)
  })

  it("leaves nothing behind when ffmpeg fails", async () => {
    const o = opts({ sources: { rgb: { file: path.join(dir, "missing.mp4"), hasAudio: true } }, clips: [{ source: "rgb", inMs: 0, outMs: 1000 }] })
    await expect(exportVideo(o)).rejects.toThrow(/ffmpeg failed/)
    expect(fs.existsSync(o.dest)).toBe(false)
    expect(fs.existsSync(`${o.dest}.part`)).toBe(false)
  })
})

describe("exportArgs", () => {
  const base: ExportOptions = { sources: { s: { file: "/a.mov", hasAudio: true } }, clips: [], output: { width: 1281, height: 721, fps: 30 }, audio, dest: "/out.mp4" }

  it("rounds each clip to whole frames and the frame to even sizes", () => {
    const r = exportArgs({ ...base, clips: [{ source: "s", inMs: 0, outMs: 1010 }, { source: "s", inMs: 2000, outMs: 2049 }] })
    expect(r.durationMs).toBe(1033) // 30 frames, then 1.47 frames rounded to 1
    const graph = r.args[r.args.indexOf("-filter_complex") + 1]!
    expect(graph).toContain("trim=start=0:end=1,")
    expect(graph).toContain("scale=1282:722")
    expect(r.args.filter((a) => a === "-i")).toHaveLength(1)
  })
})
