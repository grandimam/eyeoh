// Draws what goes over the video for export, in a hidden window running the
// same drawing code as the stage (src/ui/render.ts), so the export matches
// what played in eyeoh. The result is a caption track: transparent PNG strips
// and an ffconcat list saying how long each shows, which ffmpeg lays over the
// bottom of the video.
import { BrowserWindow } from "electron"
import fs from "node:fs"
import path from "node:path"
import { captionStates, type CaptionLine } from "../shared/captions"

const STRIP = 0.3 // of the height: as src/ui/caption-draw.ts
const BATCH = 60 // states drawn per round trip to the window

export interface CaptionTrack {
  list: string // the ffconcat file
  height: number // of each strip, laid at the bottom of the frame
}

// renderCaptionTrack draws a board's caption lines into dir, which it fills
// with PNGs and list.ffconcat. totalMs is the board's length.
export async function renderCaptionTrack(pageURL: string, lines: CaptionLine[], width: number, height: number, totalMs: number, dir: string): Promise<CaptionTrack> {
  const strip = Math.min(height, Math.round((height * STRIP) / 2) * 2)
  // What shows when: each state of each line, and nothing in between.
  const shown = captionStates(lines)
  const segments: Array<{ state: number | null; ms: number }> = []
  let at = 0
  for (const [i, s] of shown.entries()) {
    if (s.startMs >= totalMs) break
    if (s.startMs > at) segments.push({ state: null, ms: s.startMs - at })
    const end = Math.min(s.endMs, totalMs)
    segments.push({ state: i, ms: end - Math.max(at, s.startMs) })
    at = end
  }
  if (at < totalMs) segments.push({ state: null, ms: totalMs - at })

  const win = new BrowserWindow({ show: false, width: 320, height: 240, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } })
  try {
    win.webContents.on("will-navigate", (e) => e.preventDefault())
    await win.loadURL(pageURL)
    const files: string[] = []
    const draw = async (states: Array<{ line: number; lit: number } | null>) => {
      const urls = (await win.webContents.executeJavaScript(`window.renderCaptions(${JSON.stringify({ width, height, strip, lines, states })})`)) as string[]
      for (const url of urls) {
        const file = path.join(dir, `c${String(files.length).padStart(5, "0")}.png`)
        fs.writeFileSync(file, Buffer.from(url.slice(url.indexOf(",") + 1), "base64"))
        files.push(file)
      }
    }
    await draw([null]) // files[0]: nothing showing
    for (let i = 0; i < shown.length; i += BATCH) await draw(shown.slice(i, i + BATCH).map((s) => ({ line: s.line, lit: s.lit })))

    const entries = segments.filter((s) => s.ms > 0).map((s) => ({ file: files[s.state === null ? 0 : s.state + 1]!, seconds: s.ms / 1000 }))
    const out = ["ffconcat version 1.0"]
    for (const e of entries) out.push(`file '${e.file.replace(/'/g, "'\\''")}'`, `duration ${e.seconds.toFixed(6)}`)
    // The last file again: ffmpeg only honours a duration followed by a file.
    if (entries.length > 0) out.push(`file '${entries[entries.length - 1]!.file.replace(/'/g, "'\\''")}'`)
    const list = path.join(dir, "list.ffconcat")
    fs.writeFileSync(list, out.join("\n") + "\n")
    return { list, height: strip }
  } finally {
    win.destroy()
  }
}
