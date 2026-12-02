// still makes a picture into a video, so it can be a clip in a video or go
// on top of one, and play, cut and export like any recording: the picture,
// held for STILL_SECONDS. Fitted to a frame (for a clip in a video of
// another shape), it sits whole over a blurred copy of itself filling the
// rest; otherwise it keeps its own shape. Transparent parts go black.
import fs from "node:fs"
import path from "node:path"
import { BIN_DIR_ENV, binPath } from "../shared/bins"
import { run } from "./run"

export const STILL_SECONDS = 30
const STILL_FPS = 10 // a still needs few; export brings it to the board's

export interface StillOptions {
  image: string
  dest: string // an .mp4; made once
  fit?: { width: number; height: number }
  binDir?: string
}

export async function still(o: StillOptions): Promise<string> {
  if (fs.existsSync(o.dest)) return o.dest
  const ffmpeg = binPath("ffmpeg", o.binDir ?? process.env[BIN_DIR_ENV])
  const flat = "[0:v]format=rgba,split[pa][pb];[pa]drawbox=c=black@1:t=fill[pk];[pk][pb]overlay=format=auto"
  let graph: string
  if (o.fit) {
    const w = even(o.fit.width)
    const h = even(o.fit.height)
    graph = `${flat},split[a][b];[a]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},boxblur=40:2,eq=brightness=-0.1[bg];[b]scale=${w}:${h}:force_original_aspect_ratio=decrease:flags=lanczos[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[v]`
  } else {
    graph = `${flat},scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:flags=lanczos,scale='max(2,trunc(iw/2)*2)':'max(2,trunc(ih/2)*2)',setsar=1,format=yuv420p[v]`
  }
  fs.mkdirSync(path.dirname(o.dest), { recursive: true })
  const tmp = `${o.dest}.part`
  try {
    await run(ffmpeg, ["-y", "-v", "error", "-loop", "1", "-framerate", String(STILL_FPS), "-t", String(STILL_SECONDS), "-i", o.image, "-filter_complex", graph, "-map", "[v]", "-r", String(STILL_FPS), "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-crf", "14", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-f", "mp4", tmp])
    fs.renameSync(tmp, o.dest)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
  return o.dest
}

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2)
}
