// `npm run smoke`: the app checks itself end to end and quits. It makes a
// one-second test video with ffmpeg and opens it the way the command line
// would. In the hidden window it then checks that window.eyeoh exists, the
// video shows up as a board on the canvas, plays and seeks over eyeoh-media:,
// and the worker's probe reaches the dock. With EYEOH_SCREENSHOT=<file.png>
// it also saves what the window shows.
import { app, type BrowserWindow } from "electron"
import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { binPath } from "../shared/bins"
import type { OpenedVideo } from "../shared/ipc"

const run = promisify(execFile)

interface SmokeOptions {
  win: BrowserWindow
  open: (file: string) => OpenedVideo
  binDir: string
}

interface PageResult {
  bridge: boolean
  board: boolean
  duration: number
  size: string
}

export async function runSmoke({ win, open, binDir }: SmokeOptions): Promise<void> {
  const timer = setTimeout(() => finish(["timed out after 60s"]), 60_000)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-smoke-"))
  try {
    win.setContentSize(1440, 900)
    const file = path.join(dir, "test.mp4")
    await run(binPath("ffmpeg", binDir), [
      "-v", "error",
      "-f", "lavfi", "-i", "testsrc=duration=1:size=320x240:rate=30",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", file,
    ])
    open(file)
    if (win.webContents.isLoading()) await new Promise<void>((resolve) => win.webContents.once("did-finish-load", () => resolve()))
    const page = (await win.webContents.executeJavaScript(PAGE_CHECK)) as PageResult
    const problems: string[] = []
    if (!page.bridge) problems.push("window.eyeoh is missing")
    if (!page.board) problems.push("the video didn't appear as a board")
    if (!(page.duration > 0.9 && page.duration < 1.2)) problems.push(`the board's video played with duration ${page.duration}`)
    if (!page.size.includes("320×240")) problems.push(`the dock didn't show the probe (it said "${page.size}")`)
    const shot = process.env.EYEOH_SCREENSHOT
    if (shot && problems.length === 0) {
      await new Promise((r) => setTimeout(r, 400))
      fs.writeFileSync(shot, (await win.webContents.capturePage()).toPNG())
    }
    clearTimeout(timer)
    finish(problems, page)
  } catch (err) {
    clearTimeout(timer)
    finish([err instanceof Error ? err.message : String(err)])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

function finish(problems: string[], page?: PageResult) {
  if (problems.length === 0) {
    console.log(`smoke: ok (a board played ${page?.duration.toFixed(2)}s over eyeoh-media:, the dock shows ${page?.size})`)
    app.exit(0)
  } else {
    console.error(`smoke: FAILED\n  ${problems.join("\n  ")}`)
    app.exit(1)
  }
}

// PAGE_CHECK runs in the window and waits for each step, as a person would.
const PAGE_CHECK = `(async () => {
  const until = async (fn, ms, what) => {
    for (let t = 0; t < ms; t += 100) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
    throw new Error(what + " within " + ms / 1000 + "s");
  };
  const bridge = typeof window.eyeoh === "object" && !!window.eyeoh.platform;
  const video = await until(() => document.querySelector("[data-board] video"), 10000, "no board appeared");
  const duration = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("the board's video didn't load and seek within 15s")), 15000);
    const seek = () => { video.currentTime = Math.min(0.5, video.duration / 2); };
    video.addEventListener("seeked", () => { clearTimeout(t); resolve(video.duration); }, { once: true });
    video.addEventListener("error", () => { clearTimeout(t); reject(new Error("the board's video failed to load (media error " + (video.error && video.error.code) + ")")); }, { once: true });
    if (video.readyState >= 1) seek(); else video.addEventListener("loadedmetadata", seek, { once: true });
  });
  const size = await until(() => { const el = document.querySelector('[data-probe="size"]'); return el && el.textContent.includes("×") ? el.textContent : ""; }, 10000, "the dock showed no probe");
  return { bridge, board: true, duration, size };
})()`
