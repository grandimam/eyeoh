// peaks reads a recording's sound as a waveform for the timeline: the
// loudest moment of every 20 ms, 0 to 255 on a square-root scale (so quiet
// speech still shows), cached beside its index.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { BIN_DIR_ENV, binPath } from "../shared/bins"
import { run } from "./run"

export const PEAKS_PER_SECOND = 50
const RATE = 4000 // samples a second read from the file: plenty for a waveform

export interface PeaksOptions {
  file: string // the working copy
  cache: string // where the peaks are kept
  binDir?: string
}

// peaks returns them base64, or "" when the recording has no sound.
export async function peaks(o: PeaksOptions): Promise<string> {
  if (fs.existsSync(o.cache)) return fs.readFileSync(o.cache).toString("base64")
  const ffmpeg = binPath("ffmpeg", o.binDir ?? process.env[BIN_DIR_ENV])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-peaks-"))
  const raw = path.join(dir, "audio.raw")
  try {
    try {
      await run(ffmpeg, ["-y", "-v", "error", "-i", o.file, "-vn", "-map", "0:a:0", "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-c:a", "pcm_s16le", raw])
    } catch {
      return "" // no sound
    }
    const data = peaksOf(fs.readFileSync(raw))
    fs.mkdirSync(path.dirname(o.cache), { recursive: true })
    fs.writeFileSync(o.cache, data)
    return Buffer.from(data).toString("base64")
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

// peaksOf turns 16-bit samples at RATE into a peak every 20 ms.
export function peaksOf(pcm: Buffer): Uint8Array {
  const per = RATE / PEAKS_PER_SECOND
  const samples = Math.floor(pcm.length / 2)
  const out = new Uint8Array(Math.ceil(samples / per))
  for (let i = 0; i < out.length; i++) {
    let max = 0
    const end = Math.min(samples, (i + 1) * per)
    for (let s = i * per; s < end; s++) max = Math.max(max, Math.abs(pcm.readInt16LE(s * 2)))
    out[i] = Math.round(Math.sqrt(Math.min(1, max / 32768)) * 255)
  }
  return out
}
