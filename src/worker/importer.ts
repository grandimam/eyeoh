// The importer turns a recording into something jove can edit and the AI can
// read: a working copy (proxy), the transcript with word timings, shots with
// a frame each, silences and loudness. Each step writes its output once it
// succeeds, so an import that's run again only does what's missing.
// See docs/design.md, "How the AI sees a video".
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { BIN_DIR_ENV, binPath } from "../shared/bins"
import type { AnalyzerChoices } from "../shared/lanes"
import { IMPORT_STEPS, type ImportProgress, type ImportStep, type Range, type Shot, type TranscriptStatus, type VideoIndex, type Word } from "../shared/media-index"
import { chosen, runAnalyzers } from "./analyzers"
import { integratedLoudness, progressMs, sceneCuts, shotsFromCuts, silences, whisperProgress, whisperWords } from "./parse"
import { run, ToolMissing } from "./run"
import { fitWords } from "./words"

export interface ImportOptions {
  source: string
  sourceId: string
  durationMs: number
  fps: number
  hasAudio: boolean
  proxyPath: string // where the working copy goes
  indexDir: string // where the rest goes
  modelPath?: string // whisper.cpp model; without one, no transcript
  binDir?: string // bundled tools; defaults to EYEOH_BIN_DIR
  analyzers?: AnalyzerChoices // which analyzer fills each lane (~/.jovio/analyzers.json)
}

const WEIGHTS: Record<ImportStep, number> = { proxy: 0.45, audio: 0.03, transcript: 0.3, shots: 0.1, frames: 0.05, analysis: 0.04, lanes: 0.03 }
const MAX_SHOTS = 300
const FORMAT = 1 // of the JSON files in the index

export async function importVideo(o: ImportOptions, onProgress: (p: ImportProgress) => void = () => {}): Promise<VideoIndex> {
  const bin = (tool: string) => binPath(tool, o.binDir ?? process.env[BIN_DIR_ENV])
  const ffmpeg = bin("ffmpeg")
  const report = (step: ImportStep, fraction: number) => {
    let overall = 0
    for (const s of IMPORT_STEPS) {
      if (s === step) break
      overall += WEIGHTS[s]
    }
    overall += WEIGHTS[step] * Math.min(1, Math.max(0, fraction))
    onProgress({ step, overall: Math.min(1, overall) })
  }
  const withProgress = (step: ImportStep, totalMs: number) => (line: string) => {
    const ms = progressMs(line)
    if (ms !== null && totalMs > 0) report(step, ms / totalMs)
  }
  fs.mkdirSync(o.indexDir, { recursive: true })
  fs.mkdirSync(path.dirname(o.proxyPath), { recursive: true })
  const file = (name: string) => path.join(o.indexDir, name)

  // 1. The working copy: at most 720p, a constant frame rate, a keyframe
  //    every second so seeking is quick, H.264 and AAC so it always plays.
  report("proxy", 0)
  if (!fs.existsSync(o.proxyPath)) {
    const fps = Math.min(60, Math.max(1, Math.round(o.fps || 30)))
    const tmp = `${o.proxyPath}.part`
    await run(
      ffmpeg,
      ["-y", "-v", "error", "-nostats", "-progress", "pipe:1", "-i", o.source, "-map", "0:v:0", "-map", "0:a:0?",
        "-vf", "scale=-2:'min(720,ih)':flags=bicubic,format=yuv420p", "-r", String(fps), "-fps_mode", "cfr",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-g", String(fps), "-keyint_min", String(fps), "-sc_threshold", "0",
        "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-movflags", "+faststart", "-f", "mp4", tmp],
      { onStdoutLine: withProgress("proxy", o.durationMs) },
    )
    fs.renameSync(tmp, o.proxyPath)
  }

  // 2. 16 kHz mono audio, what whisper.cpp reads; silences and loudness use
  //    it too. Kept only while a step still needs it.
  const wav = file("audio.wav")
  const needAudio = o.hasAudio && (!fs.existsSync(file("transcript.json")) || !fs.existsSync(file("analysis.json")))
  report("audio", 0)
  if (needAudio && !fs.existsSync(wav)) {
    const tmp = `${wav}.part`
    await run(ffmpeg, ["-y", "-v", "error", "-i", o.source, "-map", "0:a:0", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", "-f", "wav", tmp])
    fs.renameSync(tmp, wav)
  }

  // 3. The transcript, a word at a time.
  report("transcript", 0)
  const transcript = await transcribe(o, wav, file, bin("whisper-cli"), (f) => report("transcript", f))

  // 4. Shots, from scene changes in the working copy.
  report("shots", 0)
  let ranges: Range[]
  const shotsFile = file("shots.json")
  const cached = readJSON<{ shots: Array<Range & { frame: string }> }>(shotsFile)
  if (cached) {
    ranges = cached.shots
  } else {
    try {
      const { stderr } = await run(
        ffmpeg,
        ["-v", "info", "-nostats", "-progress", "pipe:1", "-i", o.proxyPath, "-an", "-vf", "select='gt(scene,0.3)',showinfo", "-f", "null", "-"],
        { onStdoutLine: withProgress("shots", o.durationMs) },
      )
      ranges = shotsFromCuts(sceneCuts(stderr), o.durationMs).slice(0, MAX_SHOTS)
    } catch {
      ranges = [{ startMs: 0, endMs: o.durationMs }]
    }
  }

  // 5. A frame from each shot: half a second in, or its middle if shorter.
  report("frames", 0)
  const framesDir = file("frames")
  fs.mkdirSync(framesDir, { recursive: true })
  const shots: Shot[] = []
  for (const [i, r] of ranges.entries()) {
    const name = `shot-${String(i + 1).padStart(3, "0")}.jpg`
    const frame = path.join(framesDir, name)
    if (!fs.existsSync(frame)) {
      const t = r.startMs + Math.min(500, (r.endMs - r.startMs) / 2)
      try {
        await run(ffmpeg, ["-y", "-v", "error", "-ss", (t / 1000).toFixed(3), "-i", o.proxyPath, "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "5", frame])
      } catch {
        // A shot without a frame still counts; the UI shows a blank.
      }
    }
    shots.push({ startMs: r.startMs, endMs: r.endMs, frame })
    report("frames", (i + 1) / ranges.length)
  }
  if (!cached) writeJSON(shotsFile, { format: FORMAT, shots: shots.map((s) => ({ startMs: s.startMs, endMs: s.endMs, frame: path.basename(s.frame) })) })

  // 6. Silences and loudness.
  report("analysis", 0)
  let analysis = readJSON<{ silences: Range[]; loudnessLufs: number | null }>(file("analysis.json"))
  if (!analysis) {
    analysis = { silences: [], loudnessLufs: null }
    if (o.hasAudio && fs.existsSync(wav)) {
      try {
        const { stderr } = await run(ffmpeg, ["-v", "info", "-nostats", "-i", wav, "-af", "silencedetect=noise=-35dB:d=0.5,ebur128=framelog=quiet", "-f", "null", "-"])
        analysis = { silences: silences(stderr, o.durationMs), loudnessLufs: integratedLoudness(stderr) }
        writeJSON(file("analysis.json"), { format: FORMAT, ...analysis })
      } catch {
        // Leave it empty; the next import tries again.
      }
    } else if (!o.hasAudio) {
      writeJSON(file("analysis.json"), { format: FORMAT, ...analysis })
    }
  }

  if (fs.existsSync(file("transcript.json")) && fs.existsSync(file("analysis.json"))) fs.rmSync(wav, { force: true })
  report("analysis", 1)

  // 7. The lanes analyzers fill (faces, …), each by the adapter chosen for
  //    it, made once and kept (docs/media-index.md, "Analyzers").
  report("lanes", 0)
  const lanes = await runAnalyzers(chosen(o.analyzers, undefined, { bin }), { video: o.proxyPath, durationMs: o.durationMs, bin }, o.indexDir, (f) => report("lanes", f))
  report("lanes", 1)
  return {
    sourceId: o.sourceId,
    durationMs: o.durationMs,
    proxy: o.proxyPath,
    transcript: transcript.status,
    ...(transcript.note ? { transcriptNote: transcript.note } : {}),
    // whisper's raw timings stay in transcript.json; the pauses fix them
    // each time, so a better fit reaches transcripts made before it.
    words: fitWords(transcript.words, analysis.silences),
    shots,
    silences: analysis.silences,
    loudnessLufs: analysis.loudnessLufs,
    lanes,
  }
}

interface Transcript {
  status: TranscriptStatus
  note?: string
  words: Word[]
}

async function transcribe(o: ImportOptions, wav: string, file: (n: string) => string, whisper: string, progress: (f: number) => void): Promise<Transcript> {
  const saved = readJSON<Transcript>(file("transcript.json"))
  if (saved) return saved
  if (!o.hasAudio) {
    const t: Transcript = { status: "no-audio", words: [] }
    writeJSON(file("transcript.json"), { format: FORMAT, ...t })
    return t
  }
  if (!o.modelPath || !fs.existsSync(o.modelPath)) {
    return { status: "unavailable", note: "no speech model yet: run npm run fetch-model", words: [] }
  }
  const threads = String(Math.min(8, Math.max(2, os.cpus().length - 2)))
  const out = file("whisper")
  try {
    await run(whisper, ["-m", o.modelPath, "-f", wav, "-l", "en", "-ml", "1", "-sow", "-oj", "-of", out, "-np", "-pp", "-t", threads], {
      onStderrLine: (line) => {
        const f = whisperProgress(line)
        if (f !== null) progress(f)
      },
    })
  } catch (e) {
    const note = e instanceof ToolMissing ? "whisper-cli isn't installed (brew install whisper-cpp)" : `whisper-cli failed: ${e instanceof Error ? e.message : String(e)}`
    return { status: "unavailable", note, words: [] }
  }
  const words = whisperWords(readJSON(`${out}.json`) ?? {})
  fs.rmSync(`${out}.json`, { force: true })
  const t: Transcript = { status: "done", words }
  writeJSON(file("transcript.json"), { format: FORMAT, ...t })
  return t
}

function readJSON<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T
  } catch {
    return null
  }
}

// writeJSON writes whole or not at all: to a temporary file, then renamed.
function writeJSON(file: string, data: unknown) {
  const tmp = `${file}.part`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n")
  fs.renameSync(tmp, file)
}
