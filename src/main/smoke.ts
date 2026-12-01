// `npm run smoke`: the app checks itself end to end and quits. It makes a
// five-second test video with two scenes and a spoken sentence (macOS's
// `say`; a tone elsewhere), opens it the way the command line would, and in
// the hidden window checks that the video shows up as a board, imports (a
// working copy, two shots with frames, the transcript when whisper.cpp is
// set up), plays from the working copy, and that the project was saved.
// With EYEOH_SCREENSHOT=<file.png> it also saves what the window shows.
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
  modelPath: string
}

interface PageResult {
  board: boolean
  imported: boolean
  proxy: boolean
  duration: number
  shots: number
  frames: number
  details: string
  transcript: string
  text: string
  litWord: string
}

export async function runSmoke({ win, open, binDir, modelPath }: SmokeOptions): Promise<void> {
  const timer = setTimeout(() => finish(["timed out after 120s"]), 120_000)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-smoke-"))
  try {
    win.setContentSize(1440, 900)
    const projects = path.join(dir, "projects")
    process.env.EYEOH_PROJECTS_DIR = projects
    const speaks = process.platform === "darwin" && (await ok("say", ["-v", "?"]))
    const transcribes = speaks && fs.existsSync(modelPath) && (await ok(binPath("whisper-cli", binDir), ["--help"]))
    const file = path.join(dir, "smoke test.mp4")
    await makeVideo(binPath("ffmpeg", binDir), dir, file, speaks)
    open(file)
    if (win.webContents.isLoading()) await new Promise<void>((resolve) => win.webContents.once("did-finish-load", () => resolve()))
    const page = (await win.webContents.executeJavaScript(pageCheck())) as PageResult

    const problems: string[] = []
    if (!page.board) problems.push("the video didn't appear as a board")
    if (!page.imported) problems.push("the import didn't finish")
    if (!page.proxy) problems.push("the board doesn't play the working copy")
    if (!(page.duration > 4.8 && page.duration < 5.2)) problems.push(`the working copy played with duration ${page.duration}`)
    if (page.shots !== 2) problems.push(`expected 2 shots in the dock, got ${page.shots}`)
    if (page.frames !== page.shots) problems.push(`${page.shots - page.frames} shot frames didn't load`)
    if (!page.details.includes("640×360")) problems.push(`the dock's details say "${page.details}"`)
    if (transcribes) {
      if (page.transcript !== "done") problems.push(`the transcript is "${page.transcript}"`)
      for (const w of ["write", "tasks", "board"]) if (!page.text.toLowerCase().includes(w)) problems.push(`the transcript lacks "${w}": "${page.text}"`)
      if (!page.litWord) problems.push("no word lit up after seeking to a paragraph")
    } else if (page.transcript === "done") {
      problems.push("a transcript appeared without whisper.cpp set up")
    }
    const saved = savedProject(projects)
    if (!saved) problems.push("no project.json was saved")
    else if (saved.boards !== 1 || saved.sources !== 1) problems.push(`project.json has ${saved.boards} boards and ${saved.sources} sources`)
    if (saved && !fs.existsSync(path.join(saved.dir, "media")) ) problems.push("the project has no media folder")

    const shot = process.env.EYEOH_SCREENSHOT
    if (shot && problems.length === 0) {
      await new Promise((r) => setTimeout(r, 400))
      fs.writeFileSync(shot, (await win.webContents.capturePage()).toPNG())
    }
    clearTimeout(timer)
    finish(problems, page, transcribes)
  } catch (err) {
    clearTimeout(timer)
    finish([err instanceof Error ? err.message : String(err)])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

async function ok(cmd: string, args: string[]): Promise<boolean> {
  try {
    await run(cmd, args)
    return true
  } catch {
    return false
  }
}

// makeVideo: 2.5 s of one scene, 2.5 s of another, and a sentence (or a tone)
// followed by silence.
async function makeVideo(ffmpeg: string, dir: string, out: string, speaks: boolean) {
  let audio: string[]
  if (speaks) {
    const speech = path.join(dir, "speech.aiff")
    await run("say", ["-o", speech, "You write tasks on a shared board."])
    audio = ["-i", speech]
  } else {
    audio = ["-f", "lavfi", "-i", "sine=frequency=440:duration=2"]
  }
  await run(ffmpeg, [
    "-v", "error",
    "-f", "lavfi", "-i", "testsrc=duration=2.5:size=640x360:rate=30",
    "-f", "lavfi", "-i", "smptebars=duration=2.5:size=640x360:rate=30",
    ...audio,
    "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v];[2:a]apad,atrim=0:5[a]",
    "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", out,
  ])
}

function savedProject(root: string): { dir: string; boards: number; sources: number } | null {
  try {
    for (const name of fs.readdirSync(root)) {
      const file = path.join(root, name, "project.json")
      if (!fs.existsSync(file)) continue
      const p = JSON.parse(fs.readFileSync(file, "utf8")) as { boards: unknown[]; sources: unknown[] }
      return { dir: path.join(root, name), boards: p.boards.length, sources: p.sources.length }
    }
  } catch {
    // fall through
  }
  return null
}

function finish(problems: string[], page?: PageResult, transcribes?: boolean) {
  if (problems.length === 0) {
    const t = transcribes ? `transcript "${page?.text}"` : "no transcript (whisper.cpp isn't set up)"
    console.log(`smoke: ok (imported; ${page?.shots} shots; played ${page?.duration.toFixed(2)}s of the working copy; ${t})`)
    app.exit(0)
  } else {
    console.error(`smoke: FAILED\n  ${problems.join("\n  ")}`)
    app.exit(1)
  }
}

// pageCheck runs in the window and waits for each step, as a person would.
function pageCheck(): string {
  return `(async () => {
    const until = async (fn, ms, what) => {
      for (let t = 0; t < ms; t += 100) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
      throw new Error(what + " within " + ms / 1000 + "s");
    };
    const board = await until(() => document.querySelector("[data-board]"), 10000, "no board appeared");
    await until(() => board.dataset.import === "done" || board.dataset.import === "failed", 90000, "the import didn't finish");
    const imported = board.dataset.import === "done";
    const video = board.querySelector("video");
    const proxy = video.getAttribute("src").includes("%2Fmedia%2F");
    const duration = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("the working copy didn't load and seek within 15s")), 15000);
      const seek = () => { video.currentTime = 1; };
      video.addEventListener("seeked", () => { clearTimeout(t); resolve(video.duration); }, { once: true });
      video.addEventListener("error", () => { clearTimeout(t); reject(new Error("the working copy failed to load (media error " + (video.error && video.error.code) + ")")); }, { once: true });
      if (video.readyState >= 1 && video.currentSrc.includes("%2Fmedia%2F")) seek(); else video.addEventListener("loadedmetadata", seek, { once: true });
    });
    const shotButtons = [...document.querySelectorAll("[data-shot]")];
    await until(() => shotButtons.every((b) => b.querySelector("img").complete), 10000, "the shot frames didn't load");
    const frames = shotButtons.filter((b) => b.querySelector("img").naturalWidth > 0).length;
    const details = document.querySelector("section[aria-label='smoke test.mp4']")?.textContent ?? "";
    const tEl = await until(() => document.querySelector("[data-transcript]"), 5000, "the dock showed no transcript state");
    const transcript = tEl.dataset.transcript;
    let text = "", litWord = "";
    if (transcript === "done") {
      text = [...tEl.querySelectorAll("p")].map((p) => p.textContent).join(" ").trim();
      tEl.querySelector("button").click();
      await new Promise((r) => setTimeout(r, 120));
      video.currentTime = video.currentTime + 0.05;
      litWord = await until(() => { const s = [...tEl.querySelectorAll("span")].find((x) => x.className.includes("inset")); return s ? s.textContent : ""; }, 3000, "no word lit up");
    }
    return { board: true, imported, proxy, duration, shots: shotButtons.length, frames, details, transcript, text, litWord };
  })()`
}
