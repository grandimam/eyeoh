// Export: renders a board to a video file with ffmpeg, from the original
// recordings at full quality, never from the working copies. Each clip is
// trimmed to whole frames of the output, scaled to fit it, and given a short
// fade in and out of its audio so cuts don't pop; then the clips play back to
// back, with the board's audio settings applied to the whole, and captions
// (drawn by eyeoh, see src/main/render.ts) laid over the picture.
// See docs/design.md, "Architecture".
import fs from "node:fs"
import { BIN_DIR_ENV, binPath } from "../shared/bins"
import type { Audio, Clip, Output } from "../shared/project"
import { progressMs } from "./parse"
import { run } from "./run"

export interface ExportSource {
  file: string
  hasAudio: boolean
}

export interface ExportOptions {
  sources: Record<string, ExportSource> // by source id
  clips: Clip[]
  output: Output
  audio: Audio
  // What goes over the video, drawn by eyeoh. Captions: an ffconcat list of
  // transparent PNG strips, laid over the bottom of the frame. Stills: whole
  // transparent frames (title and end cards), each shown for a while, in the
  // board's time. Captions go on top.
  overlay?: { list: string; height: number }
  stills?: Array<{ file: string; atMs: number; durationMs: number }>
  dest: string // an .mp4; written whole or not at all
  binDir?: string
}

export interface ExportProgress {
  overall: number // 0 to 1
}

export interface ExportResult {
  file: string
  durationMs: number
  sizeBytes: number
}

export async function exportVideo(o: ExportOptions, onProgress: (p: ExportProgress) => void = () => {}): Promise<ExportResult> {
  const ffmpeg = binPath("ffmpeg", o.binDir ?? process.env[BIN_DIR_ENV])
  const { args, durationMs } = exportArgs(o)
  const tmp = `${o.dest}.part`
  onProgress({ overall: 0 })
  try {
    await run(ffmpeg, [...args, tmp], {
      onStdoutLine: (line) => {
        const at = progressMs(line)
        if (at !== null && durationMs > 0) onProgress({ overall: Math.min(0.99, at / durationMs) })
      },
    })
    fs.renameSync(tmp, o.dest)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
  onProgress({ overall: 1 })
  return { file: o.dest, durationMs, sizeBytes: fs.statSync(o.dest).size }
}

// exportArgs builds ffmpeg's arguments, all but the output file, and says how
// long the result will be.
export function exportArgs(o: ExportOptions): { args: string[]; durationMs: number } {
  if (o.clips.length === 0) throw new Error("there's nothing to export: every part of this board is cut")
  const fps = o.output.fps
  const width = even(o.output.width)
  const height = even(o.output.height)
  const withAudio = o.clips.some((c) => o.sources[c.source]?.hasAudio)
  const fade = Math.max(0, o.audio.crossfadeMs) / 2 / 1000 // each side of a cut

  // One input per source, read from start to end. A clip that goes back in
  // its source gets an input of its own, so no input ever has to wait.
  const inputs: Array<{ file: string; endMs: number }> = []
  const filters: string[] = []
  const pads: string[] = []
  let totalFrames = 0
  o.clips.forEach((c, i) => {
    const s = o.sources[c.source]
    if (!s) throw new Error(`clip ${i + 1} plays a source that isn't in the project`)
    let k = inputs.findIndex((inp) => inp.file === s.file && inp.endMs <= c.inMs)
    if (k < 0) k = inputs.push({ file: s.file, endMs: 0 }) - 1
    inputs[k]!.endMs = c.outMs

    const frames = Math.max(1, Math.round(((c.outMs - c.inMs) * fps) / 1000))
    totalFrames += frames
    const len = frames / fps
    const start = c.inMs / 1000
    const end = start + len
    filters.push(
      `[${k}:v:0]trim=start=${sec(start)}:end=${sec(end)},setpts=PTS-STARTPTS,` +
        `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,` +
        `fps=${fps},tpad=stop_mode=clone:stop_duration=${sec(len)},trim=duration=${sec(len)},format=yuv420p[v${i}]`,
    )
    if (withAudio) {
      const f = Math.min(fade, len / 2)
      const fades = f > 0 ? `,afade=t=in:st=0:d=${sec(f)},afade=t=out:st=${sec(len - f)}:d=${sec(f)}` : ""
      if (s.hasAudio) {
        filters.push(`[${k}:a:0]atrim=start=${sec(start)}:end=${sec(end)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${sec(len)},atrim=duration=${sec(len)}${fades}[a${i}]`)
      } else {
        filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${sec(len)}[a${i}]`)
      }
      pads.push(`[v${i}][a${i}]`)
    } else {
      pads.push(`[v${i}]`)
    }
  })
  // After the clips: the stills, then the captions, each an input of its own.
  const stills = (o.stills ?? []).filter((s) => s.durationMs > 0)
  const layered = stills.length > 0 || !!o.overlay
  filters.push(`${pads.join("")}concat=n=${o.clips.length}:v=1:a=${withAudio ? 1 : 0}${layered ? "[v0]" : "[vout]"}${withAudio ? "[cat]" : ""}`)
  let next = inputs.length
  let v = "v0"
  stills.forEach((s, i) => {
    const from = sec(s.atMs / 1000)
    const to = sec((s.atMs + s.durationMs) / 1000)
    filters.push(`[${v}][${next++}:v]overlay=x=0:y=0:eof_action=repeat:format=yuv420:enable='between(t,${from},${to})'[s${i}]`)
    v = `s${i}`
  })
  if (o.overlay) {
    filters.push(`[${v}][${next++}:v]overlay=x=0:y=main_h-overlay_h:eof_action=repeat:format=yuv420[cc]`)
    v = "cc"
  }
  if (layered) filters.push(`[${v}]format=yuv420p[vout]`)
  if (withAudio) {
    const after: string[] = []
    if (o.audio.denoise) after.push("afftdn=nf=-25")
    if (o.audio.loudnessLufs !== null) after.push(`loudnorm=I=${o.audio.loudnessLufs}:TP=-1.5:LRA=11`, "aresample=48000")
    filters.push(`[cat]${after.length ? after.join(",") : "anull"}[aout]`)
  }

  const args = ["-y", "-v", "error", "-nostats", "-progress", "pipe:1"]
  for (const inp of inputs) args.push("-i", inp.file)
  for (const s of stills) args.push("-i", s.file)
  if (o.overlay) args.push("-f", "concat", "-safe", "0", "-i", o.overlay.list)
  args.push("-filter_complex", filters.join(";"), "-map", "[vout]")
  args.push("-c:v", "libx264", "-preset", "fast", "-crf", "19", "-pix_fmt", "yuv420p")
  if (withAudio) args.push("-map", "[aout]", "-c:a", "aac", "-b:a", "192k")
  args.push("-movflags", "+faststart", "-f", "mp4")
  return { args, durationMs: Math.round((totalFrames / fps) * 1000) }
}

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2)
}

function sec(s: number): string {
  return s.toFixed(6).replace(/\.?0+$/, "") || "0"
}
