// Draws what goes over the video for export, in a hidden window running the
// same drawing code as the stage (src/ui/render.ts), so the export matches
// what played in jovio. The result is a caption track: transparent PNG strips
// and an ffconcat list saying how long each shows, which ffmpeg lays over the
// bottom of the video.
import { BrowserWindow, nativeImage, screen } from "electron"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { CAPTION_LIFT, captionStrip, captionStates, type CaptionLine } from "../shared/captions"

const BATCH = 60 // states drawn per round trip to the window

export interface CaptionTrack {
  list: string // the ffconcat file
  height: number // of each strip, laid at the bottom of the frame
}

// renderCaptionTrack draws a board's caption lines into dir, which it fills
// with PNGs and list.ffconcat. totalMs is the board's length.
export async function renderCaptionTrack(pageURL: string, lines: CaptionLine[], width: number, height: number, totalMs: number, dir: string, lift: number = CAPTION_LIFT): Promise<CaptionTrack> {
  const strip = Math.min(height, Math.round((height * captionStrip(lift)) / 2) * 2)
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
      const urls = (await win.webContents.executeJavaScript(`window.renderCaptions(${JSON.stringify({ width, height, strip, lift, lines, states })})`)) as string[]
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

// renderHtml draws a whole HTML document (from layerDocument) at exactly
// width × height pixels and returns it as a PNG, transparent where the page
// is. The window has JavaScript off and can't navigate or open windows, so
// HTML the AI wrote can only be drawn.
export async function renderHtml(doc: string, width: number, height: number, ratio = 1): Promise<Buffer> {
  // The window is sized in points; the page is zoomed so one CSS pixel is
  // ratio pixels of the capture on any display.
  const display = screen.getPrimaryDisplay().scaleFactor || 1
  const scale = display / ratio
  const win = new BrowserWindow({
    show: false,
    width: Math.ceil(width / scale),
    height: Math.ceil(height / scale),
    useContentSize: true,
    frame: false,
    transparent: true,
    hasShadow: false,
    backgroundColor: "#00000000",
    enableLargerThanScreen: true,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, backgroundThrottling: false, images: true },
  })
  const painted = new Promise<void>((resolve) => win.once("ready-to-show", () => resolve()))
  try {
    win.webContents.on("will-navigate", (e) => e.preventDefault())
    win.webContents.on("will-redirect", (e) => e.preventDefault())
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
    // From a file, not a data: URL, which Chromium caps at about 2 MB (a
    // design with several inlined fonts gets close).
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-render-"))
    const page = path.join(dir, "design.html")
    fs.writeFileSync(page, doc)
    try {
      await win.loadFile(page)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    win.webContents.setZoomFactor(1 / scale)
    await Promise.race([painted, wait(2000)])
    // A hidden window sometimes has no frame to give yet (Chromium says
    // "UnknownVizError"): wait a little longer each time and try again.
    let img: Electron.NativeImage | null = null
    for (let attempt = 1; !img; attempt++) {
      await wait(100 * attempt)
      try {
        const got = await win.webContents.capturePage(undefined, { stayHidden: true })
        if (!got.isEmpty()) img = got
      } catch (e) {
        if (attempt >= 6) throw e
      }
      if (!img && attempt >= 6) throw new Error("couldn't draw it; try again")
    }
    const size = img.getSize()
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)]
    const out = size.width === w && size.height === h ? img : nativeImage.createFromBuffer(img.resize({ width: w, height: h, quality: "best" }).toPNG())
    return toSrgb(out)
  } finally {
    win.destroy()
  }
}

// toSrgb re-saves a capture as plain sRGB. A capture comes in the display's
// colour space (Display P3 on most Macs) with a profile attached: viewers
// that read the profile show it right, but ffmpeg, which lays layers over
// the video, ignores it, and #f2b33d would come out #e8b655. Decoding the
// PNG gives sRGB pixels; saving those again gives an sRGB file, alpha kept.
export function toSrgb(img: Electron.NativeImage): Buffer {
  const decoded = nativeImage.createFromBuffer(img.toPNG())
  const { width, height } = decoded.getSize()
  return nativeImage.createFromBitmap(decoded.toBitmap(), { width, height }).toPNG()
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

// MeasuredText: a piece of text in a document, its box in CSS pixels and its
// type's size.
export interface MeasuredText {
  text: string
  x: number
  y: number
  w: number
  h: number
  fontPx: number
}

// What a page's text is and where, measured in jove's own world: the page
// itself can run nothing (its policy allows no scripts, and cleanHtml takes
// them out).
const MEASURE = `(async () => {
  await document.fonts.ready;
  const out = [];
  const walk = (el) => {
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const b = range.getBoundingClientRect();
      if (b.width > 0 && b.height > 0) out.push({ text: n.textContent.trim().replace(/\\s+/g, " ").slice(0, 120), x: b.left, y: b.top, w: b.width, h: b.height, fontPx: parseFloat(getComputedStyle(el).fontSize) || 0 });
    }
    for (const c of el.children) walk(c);
  };
  walk(document.body);
  return out;
})()`

// measureHtml says where the text is in a document (from layerDocument) laid
// out at width × height: each run of text, its box in CSS pixels, and its
// type's size. For checks: text in the part of the frame a platform covers,
// text over faces, a thumbnail's type too small to read.
export async function measureHtml(doc: string, width: number, height: number): Promise<MeasuredText[]> {
  const win = new BrowserWindow({
    show: false,
    width: 400,
    height: 300,
    webPreferences: { javascript: true, sandbox: true, contextIsolation: true, backgroundThrottling: false, images: true },
  })
  try {
    win.webContents.on("will-navigate", (e) => e.preventDefault())
    win.webContents.on("will-redirect", (e) => e.preventDefault())
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-measure-"))
    const page = path.join(dir, "page.html")
    fs.writeFileSync(page, doc)
    try {
      await win.loadFile(page)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    const found = (await win.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code: MEASURE }])) as MeasuredText[]
    return (Array.isArray(found) ? found : []).filter((t) => t.x < width && t.y < height && t.x + t.w > 0 && t.y + t.h > 0)
  } finally {
    win.destroy()
  }
}

// filteredPixels draws a picture (a PNG, base64) through a filter as the
// stage does, on a canvas in a hidden window, and gives back its pixels
// (RGBA, base64): the filter's own numbers, with no display's colour
// management between them and the test that compares them with export's.
export async function filteredPixels(png: string, width: number, height: number, defs: string, filter: string, flip: { x: boolean; y: boolean } = { x: false, y: false }): Promise<Buffer> {
  const win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { javascript: true, sandbox: true, contextIsolation: true, backgroundThrottling: false } })
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-pixels-"))
    const page = path.join(dir, "page.html")
    fs.writeFileSync(page, `<!doctype html><html><body>${defs ? `<svg width="0" height="0" style="position:absolute">${defs}</svg>` : ""}</body></html>`)
    try {
      await win.loadFile(page)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    const code = `(async () => {
      const img = new Image();
      img.src = "data:image/png;base64,${png}";
      await img.decode();
      const c = document.createElement("canvas");
      c.width = ${width}; c.height = ${height};
      const ctx = c.getContext("2d", { colorSpace: "srgb" });
      ctx.filter = ${JSON.stringify(filter || "none")};
      ctx.translate(${flip.x ? width : 0}, ${flip.y ? height : 0});
      ctx.scale(${flip.x ? -1 : 1}, ${flip.y ? -1 : 1});
      ctx.drawImage(img, 0, 0, ${width}, ${height});
      const d = ctx.getImageData(0, 0, ${width}, ${height}).data;
      let s = ""; for (let i = 0; i < d.length; i += 8192) s += String.fromCharCode(...d.subarray(i, i + 8192));
      return btoa(s);
    })()`
    const b64 = (await win.webContents.executeJavaScriptInIsolatedWorld(1002, [{ code }])) as string
    return Buffer.from(b64, "base64")
  } finally {
    win.destroy()
  }
}
