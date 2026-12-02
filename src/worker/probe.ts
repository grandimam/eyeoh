// probe reads a video's details with ffprobe.
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { BIN_DIR_ENV, binPath } from "../shared/bins"
import type { ProbeResult } from "../shared/ipc"

const run = promisify(execFile)

// The parts of ffprobe's JSON that jovio reads.
export interface FFprobeOutput {
  format?: { duration?: string; size?: string }
  streams?: Array<{
    codec_type?: string
    codec_name?: string
    width?: number
    height?: number
    duration?: string
    avg_frame_rate?: string
    r_frame_rate?: string
  }>
}

export async function probe(file: string): Promise<ProbeResult> {
  const ffprobe = binPath("ffprobe", process.env[BIN_DIR_ENV])
  let stdout: string
  try {
    ;({ stdout } = await run(ffprobe, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file], { maxBuffer: 16 << 20 }))
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string }
    if (e.code === "ENOENT") throw new Error("jovio couldn't find ffprobe. Install ffmpeg (brew install ffmpeg) or put ffprobe in resources/bin.")
    throw new Error(`ffprobe couldn't read this file: ${(e.stderr || e.message).trim()}`)
  }
  return parseProbe(JSON.parse(stdout) as FFprobeOutput)
}

// lengthMs is how long any media file plays (a sound too), in ms: 0 when
// ffprobe can't say.
export async function lengthMs(file: string): Promise<number> {
  const ffprobe = binPath("ffprobe", process.env[BIN_DIR_ENV])
  try {
    const { stdout } = await run(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file])
    const s = Number(stdout.trim())
    return Number.isFinite(s) && s > 0 ? Math.round(s * 1000) : 0
  } catch {
    return 0
  }
}

export function parseProbe(out: FFprobeOutput): ProbeResult {
  const streams = out.streams ?? []
  const video = streams.find((s) => s.codec_type === "video")
  if (!video) throw new Error("this file has no video")
  const seconds = Number(out.format?.duration ?? video.duration ?? 0)
  return {
    durationMs: Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0,
    width: video.width ?? 0,
    height: video.height ?? 0,
    fps: parseRate(video.avg_frame_rate) || parseRate(video.r_frame_rate),
    videoCodec: video.codec_name ?? "unknown",
    hasAudio: streams.some((s) => s.codec_type === "audio"),
    sizeBytes: Number(out.format?.size ?? 0) || 0,
  }
}

// parseRate turns ffprobe's "30000/1001" into 29.97; 0 when unknown.
export function parseRate(rate: string | undefined): number {
  if (!rate) return 0
  const [n, d = "1"] = rate.split("/")
  const fps = Number(n) / Number(d)
  return Number.isFinite(fps) && fps > 0 ? Math.round(fps * 1000) / 1000 : 0
}
