// frame grabs one frame of a video as a JPEG, for the AI's look_at.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { BIN_DIR_ENV, binPath } from "../shared/bins"
import { run } from "./run"

export interface FrameOptions {
  file: string
  atMs: number
  width: number // the frame is scaled down to this width
  binDir?: string
}

// frame returns the JPEG, base64.
export async function frame(o: FrameOptions): Promise<string> {
  const ffmpeg = binPath("ffmpeg", o.binDir ?? process.env[BIN_DIR_ENV])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-frame-"))
  const out = path.join(dir, "frame.jpg")
  try {
    await run(ffmpeg, ["-y", "-v", "error", "-ss", (o.atMs / 1000).toFixed(3), "-i", o.file, "-frames:v", "1", "-vf", `scale=${o.width}:-2`, "-q:v", "4", out])
    if (!fs.existsSync(out)) throw new Error(`there's no frame at ${o.atMs} ms`)
    return fs.readFileSync(out).toString("base64")
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
