// The preview and export, compared (docs/runtime.md, "The comparison"): a
// test frame through a look as the stage draws it (on a canvas in a hidden
// window, so the numbers are the filter's, not a display's) and through its
// export chain, and how far apart they come out: the mean difference of
// each colour, out of 255. The self-check runs it on the built-in looks;
// a plugin's look that brings its own chain must pass it before jove can
// use it (main's checkPluginLooks).
import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { previewFilter, previewFlip } from "../shared/css-filter"
import { filteredPixels } from "./render"

const W = 320
const H = 180

// LOOK_DRIFT_MAX is how far a plugin's look may drift and still be used: a
// little, as ffmpeg's eq and CSS's saturate differ; not a different picture.
export const LOOK_DRIFT_MAX = 8

let frame: Promise<{ file: string; png: string }> | null = null

// testFrame is a colourful still to compare on, made once.
function testFrame(ffmpeg: string): Promise<{ file: string; png: string }> {
  frame ??= (async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jove-compare-"))
    const file = path.join(dir, "frame.png")
    await ffmpegRun(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=size=${W}x${H}:duration=1`, "-frames:v", "1", file])
    return { file, png: fs.readFileSync(file).toString("base64") }
  })()
  frame.catch(() => (frame = null))
  return frame
}

function ffmpegRun(bin: string, args: string[], raw = false): Promise<Buffer> {
  return new Promise((resolve, reject) => execFile(bin, args, { encoding: "buffer", maxBuffer: 1 << 24 }, (err, out) => (err ? reject(err) : resolve(raw ? out : Buffer.alloc(0)))))
}

// lookDrift is how far apart a look's preview and export come out on the
// test frame, out of 255.
export async function lookDrift(ffmpeg: string, look: { css: string; ffmpeg: string }): Promise<number> {
  const f = await testFrame(ffmpeg)
  const exported = await ffmpegRun(ffmpeg, ["-v", "error", "-i", f.file, "-vf", `${look.ffmpeg},format=rgba`, "-f", "rawvideo", "-pix_fmt", "rgba", "-"], true)
  const pf = previewFilter(look.css)
  const shown = await filteredPixels(f.png, W, H, pf.defs, pf.filter, previewFlip([look.ffmpeg]))
  let sum = 0
  let count = 0
  for (let i = 0; i < Math.min(shown.length, exported.length); i += 4) for (let c = 0; c < 3; c++, count++) sum += Math.abs(shown[i + c]! - exported[i + c]!)
  return count ? sum / count : Infinity
}
