// The importer, end to end, with the real ffmpeg (and whisper.cpp, when it's
// installed and has a model). The test video: 5 seconds, two different
// scenes (a cut at 2.5 s), and a spoken sentence followed by silence.
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { importVideo } from "./importer"
import { probe } from "./probe"
import type { ImportProgress, VideoIndex } from "../shared/media-index"

const has = (cmd: string, args: string[]) => {
  try {
    execFileSync(cmd, args, { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}
const hasFFmpeg = has("ffmpeg", ["-version"])
const canSpeak = process.platform === "darwin" && has("say", ["-v", "?"])
const model = process.env.EYEOH_WHISPER_MODEL || path.join(os.homedir(), "Library", "Application Support", "eyeoh", "models", "ggml-base.en.bin")
const canTranscribe = canSpeak && has("whisper-cli", ["--help"]) && fs.existsSync(model)
// The faces helper, when scripts/native.mjs has built it (macOS).
const helperDir = path.resolve(__dirname, "..", "..", "resources", "bin", process.arch)
const hasFacesHelper = fs.existsSync(path.join(helperDir, "jove-faces"))

describe.skipIf(!hasFFmpeg)("importVideo", () => {
  let dir: string
  let source: string
  let index: VideoIndex
  const progress: ImportProgress[] = []
  const opts = () => ({
    source,
    sourceId: "test",
    durationMs: 5000,
    fps: 30,
    hasAudio: true,
    proxyPath: path.join(dir, "media", "test.mp4"),
    indexDir: path.join(dir, "index", "test"),
    modelPath: model,
  })

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-import-"))
    source = path.join(dir, "source.mp4")
    let audio: string[]
    if (canSpeak) {
      execFileSync("say", ["-o", path.join(dir, "speech.aiff"), "You write tasks on a shared board."])
      audio = ["-i", path.join(dir, "speech.aiff")]
    } else {
      audio = ["-f", "lavfi", "-i", "sine=frequency=440:duration=2"]
    }
    execFileSync("ffmpeg", [
      "-v", "error",
      "-f", "lavfi", "-i", "testsrc=duration=2.5:size=640x360:rate=30",
      "-f", "lavfi", "-i", "smptebars=duration=2.5:size=640x360:rate=30",
      ...audio,
      "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v];[2:a]apad,atrim=0:5[a]",
      "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", source,
    ])
    index = await importVideo(opts(), (p) => progress.push(p))
  }, 120_000)

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  it("makes a working copy that plays at a constant 30 fps", async () => {
    expect(fs.existsSync(index.proxy)).toBe(true)
    const p = await probe(index.proxy)
    expect(p).toMatchObject({ width: 640, height: 360, fps: 30, videoCodec: "h264", hasAudio: true })
    expect(Math.abs(p.durationMs - 5000)).toBeLessThan(150)
  })

  it("finds the cut between the two scenes, with a frame for each shot", () => {
    expect(index.shots.length).toBe(2)
    expect(Math.abs(index.shots[1]!.startMs - 2500)).toBeLessThan(150)
    for (const s of index.shots) expect(fs.statSync(s.frame).size).toBeGreaterThan(1000)
  })

  it("measures loudness, and finds the silence after the sentence", () => {
    expect(index.loudnessLufs).toBeTypeOf("number")
    if (canSpeak) expect(index.silences.some((s) => s.endMs === 5000 && s.startMs > 1500 && s.startMs < 4000)).toBe(true)
  })

  it.skipIf(!canTranscribe)("transcribes the sentence, word by word", () => {
    expect(index.transcript).toBe("done")
    const words = index.words.map((w) => w.text.toLowerCase().replace(/[^a-z]/g, ""))
    expect(words).toEqual(expect.arrayContaining(["write", "tasks", "shared", "board"]))
    for (const w of index.words) expect(w.endMs).toBeGreaterThanOrEqual(w.startMs)
    expect(index.words.at(-1)!.endMs).toBeLessThan(4000)
  })

  it("reports progress through every step, ending at 1", () => {
    const steps = new Set(progress.map((p) => p.step))
    for (const s of ["proxy", "audio", "transcript", "shots", "frames", "analysis", "lanes"]) expect(steps).toContain(s)
    const overall = progress.map((p) => p.overall)
    expect(overall.every((v, i) => i === 0 || v >= overall[i - 1]! - 1e-9)).toBe(true)
    expect(overall.at(-1)).toBe(1)
  })

  it("does nothing again when run twice, and cleans up the temporary audio", async () => {
    const proxyTime = fs.statSync(index.proxy).mtimeMs
    const started = Date.now()
    const again = await importVideo(opts())
    expect(Date.now() - started).toBeLessThan(2000)
    expect(fs.statSync(again.proxy).mtimeMs).toBe(proxyTime)
    expect(again.shots.map((s) => s.startMs)).toEqual(index.shots.map((s) => s.startMs))
    expect(again.words).toEqual(index.words)
    if (index.transcript === "done") expect(fs.existsSync(path.join(dir, "index", "test", "audio.wav"))).toBe(false)
  })

  it.skipIf(!hasFacesHelper)("fills the faces lane with Apple's Vision (none in test patterns), and keeps it", async () => {
    const r = await importVideo({ ...opts(), binDir: helperDir })
    const faces = r.lanes?.find((l) => l.lane === "faces")
    expect(faces).toMatchObject({ lane: "faces", kind: "fact", made: { by: "faces/vision" }, items: [] })
    const file = path.join(dir, "index", "test", "faces.json")
    const made = fs.statSync(file).mtimeMs
    await importVideo({ ...opts(), binDir: helperDir })
    expect(fs.statSync(file).mtimeMs).toBe(made)
  })

  it("handles a recording with no audio: a silent working copy, no transcript", async () => {
    const silent = path.join(dir, "silent.mp4")
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=25", "-c:v", "libx264", "-pix_fmt", "yuv420p", silent])
    const r = await importVideo({ ...opts(), source: silent, sourceId: "silent", durationMs: 2000, fps: 25, hasAudio: false, proxyPath: path.join(dir, "media", "silent.mp4"), indexDir: path.join(dir, "index", "silent") })
    expect(r).toMatchObject({ transcript: "no-audio", words: [], silences: [], loudnessLufs: null })
    expect(r.shots).toHaveLength(1)
    const p = await probe(r.proxy)
    expect(p).toMatchObject({ width: 320, height: 240, fps: 25, hasAudio: false })
  })

  it("turns a format the player can't open (ProRes) into a working copy that it can", async () => {
    const prores = path.join(dir, "prores.mov")
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=duration=1:size=1920x1080:rate=30", "-c:v", "prores_ks", "-profile:v", "0", prores])
    expect((await probe(prores)).videoCodec).toBe("prores")
    const r = await importVideo({ ...opts(), source: prores, sourceId: "prores", durationMs: 1000, hasAudio: false, proxyPath: path.join(dir, "media", "prores.mp4"), indexDir: path.join(dir, "index", "prores") })
    const p = await probe(r.proxy)
    expect(p).toMatchObject({ videoCodec: "h264", width: 1280, height: 720 })
  })

  it("fails clearly when the recording can't be read", async () => {
    const broken = path.join(dir, "broken.mp4")
    fs.writeFileSync(broken, "not a video")
    await expect(importVideo({ ...opts(), source: broken, sourceId: "broken", proxyPath: path.join(dir, "media", "broken.mp4"), indexDir: path.join(dir, "index", "broken") })).rejects.toThrow(/ffmpeg failed/)
    expect(fs.existsSync(path.join(dir, "media", "broken.mp4"))).toBe(false)
  })

  it("says why there's no transcript without a model, and doesn't cache that", async () => {
    const indexDir = path.join(dir, "index", "nomodel")
    const r = await importVideo({ ...opts(), sourceId: "nomodel", indexDir, modelPath: path.join(dir, "missing.bin") })
    expect(r.transcript).toBe("unavailable")
    expect(r.transcriptNote).toContain("npm run fetch-model")
    expect(fs.existsSync(path.join(indexDir, "transcript.json"))).toBe(false)
  })
})
