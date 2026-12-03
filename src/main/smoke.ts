// `npm run smoke`: the app checks itself end to end and quits. It makes a
// five-second test video with two scenes and a spoken sentence (macOS's
// `say`; a tone elsewhere) and opens it the way the command line would. Then,
// in the hidden window, as a person would (jove makes every change: nothing
// in the window edits by hand, so where a check needs something changed,
// hooks change it as jove's own tools do):
//
//   1. the video shows up as a board and imports: a working copy, two shots
//      with frames, and the transcript when whisper.cpp is set up;
//   2. with a transcript: jove cuts three words; play across the cut and
//      check the cut part never plays, then undo and redo;
//   3. with a transcript: jove turns captions on; the stage draws them;
//   4. with EYEOH_SMOKE_AI=1 and an OpenRouter key, ask the AI to cut a word
//      (a real request, about a cent);
//   5. export, and check the file is as long as the cut, with the captions
//      burned in;
//   6. a thumbnail design board, exported as a PNG and at 2×, duplicated,
//      removed, and both undone;
//   7. with EYEOH_SMOKE_AI=1: ask the AI for a title card and a thumbnail,
//      export both, and check the title shows in the video.
//
// With EYEOH_SCREENSHOT=<file.png> it also saves what the window shows.
import { app, type BrowserWindow } from "electron"
import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { binPath } from "../shared/bins"
import type { OpenedVideo } from "../shared/ipc"
import { boardDurationMs, Project, type Aspect, type DesignBoard, type DesignSize, type VideoBoard } from "../shared/project"
import { ffmpegForCss } from "../shared/css-filter"
import { SHOWN_WIDTH } from "../shared/checks"
import { lookDrift } from "./compare"
import { layerDocument } from "../shared/layer-doc"
import { BUILT_IN_EFFECTS } from "../shared/library"
import { renderHtml } from "./render"

const run = promisify(execFile)

interface SmokeOptions {
  win: BrowserWindow
  open: (file: string) => void // opens the file's folder as the project
  binDir: string
  modelPath: string
  // Change the project as jove's tools would, standing in for the AI here
  // (nothing in the window edits by hand). Each is one step to undo.
  hooks: {
    place: (board: string, kind: string, atMs?: number) => void // a component or an effect
    cut: (board: string, said: string[]) => { inMs: number; outMs: number } // words, as cut_words does
    edit: (board: string, edit: unknown, label: string) => void // captions, music, a fade
    tool: (board: string, name: string, args: Record<string, unknown>) => Promise<string> // a registry tool
    design: (size: DesignSize) => string // a design board, as jove starts one: its id
    short: (board: string, aspect: Aspect, range?: { fromMs: number; toMs: number }) => string // a video in another shape, with captions: its id
    check: (board: string) => Promise<Array<{ check: string; severity: string; message: string }>> // what the checks find
    moment: (board: string, atMs: number) => Promise<string> // a moment as export draws it: a JPEG, base64
    read: (board: string, width: number) => Promise<string[] | null> // a design's words as Vision reads them, drawn that wide
  }
}

interface ImportResult {
  pass: { untouched: boolean }
  board: boolean
  imported: boolean
  proxy: boolean
  duration: number
  details: string
}

const CUT_WORDS = ["tasks", "on", "a"]

export async function runSmoke({ win, open, binDir, modelPath, hooks }: SmokeOptions): Promise<void> {
  // With the real AI, its tasks take minutes.
  const limit = process.env.EYEOH_SMOKE_AI ? 600 : 180
  const timer = setTimeout(() => finish([`timed out after ${limit}s`]), limit * 1000)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-smoke-"))
  const problems: string[] = []
  const done: string[] = []
  // page runs a script in the window. Its errors come back with their
  // message, which executeJavaScript would otherwise lose.
  const page = async <T>(script: string): Promise<T> => {
    const r = (await win.webContents.executeJavaScript(`(async () => { try { return { ok: await (async () => { ${HELPERS}\n${script} })() }; } catch (e) { return { error: String(e && e.message || e) }; } })()`)) as { ok?: T; error?: string }
    if (r.error !== undefined) throw new Error(r.error)
    return r.ok as T
  }
  // What the page says went wrong, for when a step dies with it.
  win.webContents.on("render-process-gone", (_e, d) => console.error("smoke: the page went away:", d.reason, d.exitCode))
  win.webContents.on("console-message", (e) => {
    if (e.level === "error") console.error("smoke: page error:", e.message.slice(0, 400))
  })
  try {
    win.setContentSize(1440, 900)
    const projects = path.join(dir, "projects")
    process.env.EYEOH_PROJECTS_DIR = projects
    // The creator's library, with a look of their own in it.
    // A plugin of the creator's: a look and a recipe, for every project.
    process.env.EYEOH_PLUGINS_DIR = path.join(dir, "plugins")
    fs.mkdirSync(path.join(process.env.EYEOH_PLUGINS_DIR, "retro", "effects"), { recursive: true })
    fs.mkdirSync(path.join(process.env.EYEOH_PLUGINS_DIR, "retro", "recipes"), { recursive: true })
    fs.writeFileSync(path.join(process.env.EYEOH_PLUGINS_DIR, "retro", "plugin.json"), JSON.stringify({ name: "Retro", version: "1.0.0", description: "Looks from the 80s" }))
    fs.writeFileSync(path.join(process.env.EYEOH_PLUGINS_DIR, "retro", "effects", "neon.md"), "---\nname: Neon\nkind: look\ndescription: Glowing colour\ncss: saturate(1.6)\nffmpeg: eq=saturation=1.6\n---\nFor nights.\n")
    // A look whose export isn't what its preview shows: never offered to jove.
    fs.writeFileSync(path.join(process.env.EYEOH_PLUGINS_DIR, "retro", "effects", "liar.md"), "---\nname: Liar\nkind: look\ndescription: Says grey, renders inverted\ncss: grayscale(1)\nffmpeg: negate\n---\n")
    fs.writeFileSync(path.join(process.env.EYEOH_PLUGINS_DIR, "retro", "recipes", "promo.md"), "description: A 15-second promo\n\nMake a 15-second promo of $ARGUMENTS.\n")
    process.env.EYEOH_LIBRARY_DIR = path.join(dir, "library")
    fs.mkdirSync(process.env.EYEOH_LIBRARY_DIR, { recursive: true })
    fs.writeFileSync(path.join(process.env.EYEOH_LIBRARY_DIR, "sunset.md"), "---\nname: Sunset\nkind: look\ndescription: Warm evening light\ncss: sepia(0.3) saturate(1.3) hue-rotate(-12deg)\nffmpeg: colortemperature=temperature=4500,eq=saturation=1.3\n---\nFor golden-hour talking heads.\n")
    const speaks = process.platform === "darwin" && (await ok("say", ["-v", "?"]))
    const transcribes = speaks && fs.existsSync(modelPath) && (await ok(binPath("whisper-cli", binDir), ["--help"]))
    const file = path.join(dir, "smoke test.mp4")
    await makeVideo(binPath("ffmpeg", binDir), dir, file, speaks)
    // A chat the project kept from before, which History should offer.
    fs.mkdirSync(path.join(dir, ".jovio"), { recursive: true })
    fs.writeFileSync(path.join(dir, ".jovio", "chats.json"), JSON.stringify([{ id: "cearlier", title: "An earlier chat", log: [{ id: 1, who: "you", text: "Tidy it" }, { id: 2, who: "eyeoh", text: "Tidied." }], updatedAt: 1 }]))
    open(file)
    if (win.webContents.isLoading()) await new Promise<void>((resolve) => win.webContents.once("did-finish-load", () => resolve()))

    // 1. Import.
    // The project is the folder the video is in: jove reads the recording
    // on its own, with nothing on the canvas; Files (⌘B) shows it, and a
    // double-click makes a board.
    const flow = await page<{ name: string; emptyCanvas: boolean; state: string; project: string; home: boolean; brief: boolean }>(FOLDER_CHECK)
    if (flow.project !== path.basename(dir)) problems.push(`the ask bar names the project "${flow.project}", not the folder "${path.basename(dir)}"`)
    else if (flow.state !== "done") problems.push(`reading the recording ended "${flow.state}"`)
    else if (!flow.emptyCanvas) problems.push("reading the folder put something on the canvas; it should only be in Files")
    else if (!flow.home) problems.push("the project didn't open on an empty canvas")
    else if (!flow.brief) problems.push("jove's box doesn't ask what we're making in an empty project")
    else done.push(`opened the folder as the project ("${flow.project}" in the header) on an empty canvas, jove's box asking what we're making; jove read ${flow.name} on its own, and it went on the canvas from Media`)

    // The chat kept from before is in History, and a new one is open.
    const kept = await page<string>(CHATS_CHECK)
    if (kept !== "ok") problems.push(kept)
    else done.push("the project's earlier chat was in History, with a new chat open")

    const imp = await page<ImportResult>(IMPORT_CHECK)
    if (!imp.board) problems.push("the video didn't appear as a board")
    if (!imp.imported) problems.push("the import didn't finish")
    if (!imp.proxy) problems.push("the board doesn't play the working copy")
    if (!(imp.duration > 4.8 && imp.duration < 5.2)) problems.push(`the working copy played with duration ${imp.duration}`)
    let saved = savedProject(dir)
    // The shots and the transcript, as jove keeps them (there's no dock to
    // show them: jove reads them).
    const indexed = readIndex(dir, saved?.project.sources[0]?.id)
    if (indexed.shots !== 2) problems.push(`expected 2 shots in the index, got ${indexed.shots}`)
    if (indexed.frames !== indexed.shots) problems.push(`${indexed.shots - indexed.frames} shot frames weren't made`)
    if (!imp.details.includes("16:9") || !imp.details.includes("2 shots")) problems.push(`the board's label says "${imp.details}"`)
    if (transcribes) {
      if (indexed.transcript !== "done") problems.push(`the transcript is "${indexed.transcript}"`)
      for (const w of ["write", "tasks", "board"]) if (!indexed.text.toLowerCase().includes(w)) problems.push(`the transcript lacks "${w}": "${indexed.text}"`)
      // Its words copied into the recipe, where captions and jove read them.
      const pin = saved?.project.sources[0]?.words
      const pinned = pin ? (JSON.parse(fs.readFileSync(path.join(dir, ".jovio", "words", `${pin.hash}.json`), "utf8")) as { words: Array<{ text: string }> }).words : null
      if (!pinned) problems.push("the recording's words weren't pinned into the recipe (.jovio/words)")
      else if (pinned.map((w) => w.text).join(" ").trim() !== indexed.text) problems.push(`the pinned words say "${pinned.map((w) => w.text).join(" ")}", the transcript "${indexed.text}"`)
    } else if (indexed.transcript === "done") {
      problems.push("a transcript appeared without whisper.cpp set up")
    }
    if (!saved) problems.push("no project.json was saved")
    else if (saved.project.boards.length !== 1 || saved.project.sources.length !== 1) problems.push(`project.json has ${saved.project.boards.length} boards and ${saved.project.sources.length} sources`)
    if (!imp.pass.untouched) problems.push("jove edited the new recording on its own; it should play as recorded until asked")
    // The project folder: the notes at the top, jove's own files in .jovio;
    // no header: Files and Export are in the ask bar, the notes and the theme
    // in its project menu, and the window moves by the Pages pill.
    if (!fs.existsSync(path.join(dir, ".jovio", "notes.md")) || !fs.existsSync(path.join(dir, ".jovio", "index"))) problems.push("the project folder has no notes in .jovio, or no index")
    if (fs.existsSync(path.join(dir, "EYEOH.md"))) problems.push("the notes are among the creator's files; they're jove's own, in .jovio")
    const chrome = await page<string>(CHROME_CHECK)
    if (chrome !== "ok") problems.push(chrome)
    if (problems.length === 0) done.push(`imported (${indexed.shots} shots${transcribes ? `, "${indexed.text}", its words pinned into the recipe` : ", no transcript: whisper.cpp isn't set up"}); it plays as recorded until asked (jove doesn't tidy on its own)`)

    // 2. jove cuts three words (as its cut_words does); play across the
    // cut, then undo and redo.
    if (transcribes && problems.length === 0) {
      const before = boardDurationMs(videoOf(saved)!)
      let range: { inMs: number; outMs: number } | null = null
      try {
        range = hooks.cut("smoke test", CUT_WORDS)
      } catch (e) {
        problems.push(`cutting "${CUT_WORDS.join(" ")}": ${e instanceof Error ? e.message : String(e)}`)
      }
      if (range) {
        const cut = await page<{ duration: number }>(SHOWN_CHECK(before))
        saved = savedProject(dir)
        const clips = videoOf(saved)?.clips ?? []
        if (clips.length !== 2) problems.push(`project.json has ${clips.length} clips after one cut`)
        else if (Math.abs(boardDurationMs(videoOf(saved)!) - cut.duration) > 1) problems.push(`the board says ${cut.duration} ms, project.json ${boardDurationMs(videoOf(saved)!)} ms`)
        if (!(cut.duration > 3000 && cut.duration < 4800)) problems.push(`the cut is ${cut.duration} ms long`)
        if (clips.length === 2) {
          const a = clips[0]!
          const b = clips[1]!
          const play = await page<{ samples: number[]; played: boolean }>(PLAY_CHECK)
          const inside = play.samples.filter((ms) => ms > a.outMs + 60 && ms < b.inMs - 60)
          if (!play.played) problems.push("the board didn't play")
          else if (inside.length > 0) problems.push(`played ${inside.length} moments of the cut part (${a.outMs}–${b.inMs} ms): ${inside.slice(0, 5).join(", ")}`)
          else if (!play.samples.some((ms) => ms >= b.inMs)) problems.push(`playing never got past the cut (${a.outMs}–${b.inMs} ms); last at ${play.samples.at(-1)} ms`)
          else done.push(`jove cut "${CUT_WORDS.join(" ")}" (${a.outMs}–${b.inMs} ms); the window showed it and played across it`)
        }
        const history = await page<{ undone: number; redone: number; log: string }>(UNDO_CHECK)
        if (Math.abs(history.undone - 5000) > 50) problems.push(`undo left the board ${history.undone} ms long`)
        if (history.redone !== cut.duration) problems.push(`redo left the board ${history.redone} ms long, not ${cut.duration}`)
        if (/Undid|Redid/.test(history.log)) problems.push(`undo and redo still pop up notes: "${history.log}"`)
        if (problems.length === 0) done.push("undid and redid it")
      }
    }

    // A crossfade at the cut, as jove's set_transition puts one: a moment at
    // the cut, rendered as export draws it, is the two clips blended (and
    // after it, the same as without); the stage, paused there, draws the
    // incoming clip half faded in over the outgoing one. Taken off after.
    if (transcribes && problems.length === 0) {
      const ffmpeg = binPath("ffmpeg", binDir)
      const clips = videoOf(savedProject(dir))?.clips ?? []
      const cutMs = clips.length === 2 ? clips[0]!.outMs - clips[0]!.inMs : 0
      const total = clips.reduce((n, c) => n + c.outMs - c.inMs, 0)
      const shot = async (name: string, atMs: number) => {
        const f = path.join(dir, `${name}.jpg`)
        fs.writeFileSync(f, Buffer.from(await hooks.moment("smoke test", atMs), "base64"))
        return f
      }
      const plainAt = await shot("cut-plain", cutMs)
      const plainLater = await shot("cut-plain-later", Math.min(total - 100, cutMs + 1200))
      const said = await hooks.tool("smoke test", "set_transition", { clip: 2, kind: "crossfade", duration_ms: 800 })
      await new Promise((r) => setTimeout(r, 400))
      const blendAt = await shot("cut-blend", cutMs)
      const blendLater = await shot("cut-blend-later", Math.min(total - 100, cutMs + 1200))
      const size = pngSizeOf(blendAt)
      const whole = `${size.width}:${size.height}:0:0`
      const atCut = await frameDiff(ffmpeg, plainAt, blendAt, 0, whole)
      const after = await frameDiff(ffmpeg, plainLater, blendLater, 0, whole)
      const stage = await page<{ opacities: number[]; error?: string }>(TRANSITION_CHECK(cutMs / total))
      const shown = stage.opacities.slice().sort((x, y) => x - y)
      if (!(atCut > 1.5 && atCut > after * 3)) problems.push(`the crossfade doesn't show in a moment at the cut (differs from a plain cut by ${atCut.toFixed(2)} there, ${after.toFixed(2)} after it) (${said})`)
      else if (stage.error) problems.push(`the stage at the crossfade: ${stage.error}`)
      else if (!(shown[1]! > 0.95 && shown[0]! > 0.3 && shown[0]! < 0.7)) problems.push(`the stage paused at the crossfade's middle draws its two clips at opacities ${stage.opacities.join(", ")}`)
      else done.push(`jove's crossfade at the cut (${cutMs} ms) blends the clips in a moment rendered as export draws it (${atCut.toFixed(1)} from a plain cut, ${after.toFixed(1)} after it), and the stage draws it the same way, paused there (the incoming clip at ${shown[0]!.toFixed(2)})`)
      await hooks.tool("smoke test", "set_transition", { clip: 2, kind: "none" })
      await new Promise((r) => setTimeout(r, 300))
    }

    // 3. jove turns captions on; the stage draws them.
    let captions = false
    if (transcribes && problems.length === 0) {
      hooks.edit("smoke test", { kind: "captions", enabled: true }, "captions on")
      const cc = await page<{ showing: string }>(CAPTIONS_CHECK)
      saved = savedProject(dir)
      if (!videoOf(saved)?.captions.enabled) problems.push("project.json doesn't have captions on")
      if (!/write/i.test(cc.showing)) problems.push(`the stage's captions show "${cc.showing}"`)
      if (problems.length === 0) {
        captions = true
        done.push(`jove turned captions on; the stage shows "${cc.showing}"`)
      }
    }

    // 4. The AI, when asked to try it: a real request.
    if (transcribes && problems.length === 0 && process.env.EYEOH_SMOKE_AI === "1" && process.env.OPENROUTER_API_KEY) {
      const before = videoOf(savedProject(dir))!
      const ai = await page<{ reply: string; detail: string; duration: number }>(AI_CHECK)
      const after = videoOf(savedProject(dir))!
      if (boardDurationMs(after) >= boardDurationMs(before)) problems.push(`the AI's cut didn't shorten the board (${boardDurationMs(before)} → ${boardDurationMs(after)} ms; it said "${ai.reply}")`)
      if (!/\$/.test(ai.detail)) problems.push(`the log doesn't show what the request cost: "${ai.detail}"`)
      if (problems.length === 0) done.push(`asked the AI to cut "shared": "${ai.reply}" (${ai.detail})`)
    }

    // 5. Export.
    if (problems.length === 0) {
      saved = savedProject(dir)
      const expected = saved ? boardDurationMs(videoOf(saved)!) : 0
      const exp = await page<{ entry: string }>(EXPORT_CHECK)
      const exports = saved ? path.join(saved.dir, "exports") : ""
      const files = exports && fs.existsSync(exports) ? fs.readdirSync(exports) : []
      if (!exp.entry.startsWith("Exported")) problems.push(`exporting said "${exp.entry}"`)
      // The video, and for YouTube a captions file of the words that are
      // left beside it (when there's a transcript).
      else if (files.filter((f) => f.endsWith(".mp4")).length !== 1 || files.some((f) => !/\.(mp4|srt)$/.test(f)) || (transcribes && !files.some((f) => f.endsWith(".srt")))) problems.push(`the exports folder has ${JSON.stringify(files)}`)
      else {
        const out = path.join(exports, files.find((f) => f.endsWith(".mp4"))!)
        const srt = fs.existsSync(out.replace(/\.mp4$/, ".srt")) ? fs.readFileSync(out.replace(/\.mp4$/, ".srt"), "utf8") : ""
        if (transcribes && !/^1\n00:00:\d\d,\d{3} --> 00:00:\d\d,\d{3}\n/.test(srt)) problems.push(`the captions file beside the export isn't SubRip: "${srt.slice(0, 80)}"`)
        else if (transcribes && CUT_WORDS.some((w) => new RegExp(`\\b${w}\\b`, "i").test(srt))) problems.push(`the captions file still has words jove cut: "${srt}"`)
        else if (transcribes && !/board/i.test(srt)) problems.push(`the captions file lacks what's said: "${srt}"`)
        const { stdout } = await run(binPath("ffprobe", binDir), ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", out])
        const info = JSON.parse(stdout) as { streams: Array<{ codec_type: string; width?: number; height?: number }>; format: { duration: string } }
        const ms = Math.round(Number(info.format.duration) * 1000)
        const video = info.streams.find((s) => s.codec_type === "video")
        if (Math.abs(ms - expected) > 120) problems.push(`the export is ${ms} ms long, the cut ${expected} ms`)
        if (!video || video.width !== 640 || video.height !== 360) problems.push(`the export is ${video?.width}×${video?.height}`)
        if (!info.streams.some((s) => s.codec_type === "audio")) problems.push("the export has no sound")
        let burned = ""
        if (captions) {
          // The captions strip should differ from the recording; the top of
          // the frame shouldn't, beyond re-encoding.
          const ffmpeg = binPath("ffmpeg", binDir)
          let strip = 0
          let top = 0
          for (const t of [0.3, 0.6, 0.9]) {
            strip = Math.max(strip, await frameDiff(ffmpeg, out, file, t, "640:100:0:255"))
            top = Math.max(top, await frameDiff(ffmpeg, out, file, t, "640:100:0:0"))
          }
          if (!(strip > 8 && strip > top * 3)) problems.push(`the captions don't show in the export (bottom differs by ${strip.toFixed(1)}, top by ${top.toFixed(1)})`)
          burned = ", captions burned in"
        }
        if (problems.length === 0) done.push(`exported ${path.basename(out)} (${(ms / 1000).toFixed(2)} s${burned})${srt ? `, with a captions file for YouTube of the words that are left (${srt.split("\n").filter((l) => /^\d+$/.test(l)).length} lines)` : ""}`)
      }
    }

    // 6. A thumbnail, as jove starts one: on the canvas, exported as a PNG
    // and at 2×, duplicated (⌘D) and undone, removed (⌫) and undone.
    if (problems.length === 0) {
      const id = hooks.design("thumbnail")
      let visionRead = ""
      const d = await page<{ srcdoc: string; entry: string; twice: string; copies: number; afterUndo: number; removed: boolean; back: boolean }>(DESIGN_CHECK(id))
      saved = savedProject(dir)
      const png = saved ? path.join(saved.dir, "exports", "thumbnail.png") : ""
      if (!d.srcdoc.includes("Your title")) problems.push("the new design board doesn't show its starting title")
      if (!d.entry.startsWith("Exported thumbnail.png")) problems.push(`exporting the design said "${d.entry}"`)
      else if (!fs.existsSync(png)) problems.push("there's no thumbnail.png in the exports folder")
      else {
        const size = pngSize(png)
        if (size.width !== 1280 || size.height !== 720) problems.push(`thumbnail.png is ${size.width}×${size.height}`)
        const ffmpeg = binPath("ffmpeg", binDir)
        const corner = await pixel(ffmpeg, png, 10, 10)
        const title = await brightest(ffmpeg, png, "640:150:60:450")
        if (corner.some((c) => c > 40)) problems.push(`thumbnail.png's background is rgb(${corner.join(",")}), not the dark start`)
        if (title < 200) problems.push(`thumbnail.png has no white title (brightest ${title})`)
      }
      if (!d.twice.startsWith("Exported")) problems.push(`exporting at 2× said "${d.twice}"`)
      else {
        const png2 = path.join(saved!.dir, "exports", /^Exported (.+?\.png)\./.exec(d.twice)?.[1] ?? "?")
        const size = fs.existsSync(png2) ? pngSize(png2) : { width: 0, height: 0 }
        if (size.width !== 2560 || size.height !== 1440) problems.push(`the 2× PNG is ${size.width}×${size.height}`)
      }
      if (d.copies !== 1 || d.afterUndo !== 0) problems.push(`⌘D then ⌘Z left ${d.copies} then ${d.afterUndo} copies`)
      // Its title read back by Vision, full size and at the feed's size, so
      // the check that does it has something to go on; and it finds nothing
      // wrong with a big white title on dark.
      const full = await hooks.read(id, 1280)
      if (full !== null) {
        const shown = await hooks.read(id, SHOWN_WIDTH)
        const has = (read: string[] | null) => (read ?? []).join(" ").toLowerCase().includes("your title")
        const found = await hooks.check(id)
        if (!has(full) || !has(shown)) problems.push(`Vision didn't read the thumbnail's title: full size ${JSON.stringify(full)}, at ${SHOWN_WIDTH} px ${JSON.stringify(shown)}`)
        else if (found.some((f) => f.check === "thumbnail-unreadable" && f.message.includes("Your title"))) problems.push(`the checks call its title unreadable: ${found.map((f) => f.message).join("; ")}`)
        else {
          const small = found.filter((f) => f.check === "thumbnail-unreadable").map((f) => /“([^”]+)”/.exec(f.message)?.[1]).filter(Boolean)
          visionRead = ` (Vision reads its title full size and ${SHOWN_WIDTH} px wide${small.length ? `; the checks say ${small.map((x) => `“${x}”`).join(", ")} can't be read at that size` : ""})`
        }
      }
      if (!d.removed) problems.push("⌫ didn't remove the design board")
      if (!d.back) problems.push("⌘Z didn't bring the design board back")
      if (problems.length === 0) done.push(`jove's thumbnail showed on the canvas${visionRead}; exported it as a 1280×720 PNG and at 2× (2560×1440), duplicated it and undid that, removed it and undid that`)
    }

    // 7. The AI makes a title card and a thumbnail: real requests.
    if (transcribes && problems.length === 0 && process.env.EYEOH_SMOKE_AI === "1" && process.env.OPENROUTER_API_KEY) {
      const ai = await page<{ reply: string; detail: string; video: string; design: string; designEntry: string }>(AI_DESIGN_CHECK)
      saved = savedProject(dir)
      const v = videoOf(saved)
      const designs = saved?.project.boards.filter((b) => b.kind === "design") ?? []
      if (!v || v.layers.length === 0) problems.push(`the AI added no layer (it said "${ai.reply}")`)
      if (designs.length < 2) problems.push(`the AI made no design board (it said "${ai.reply}")`)
      if (!ai.video.startsWith("Exported")) problems.push(`exporting the video with its title said "${ai.video}"`)
      if (!ai.designEntry.startsWith("Exported")) problems.push(`exporting the AI's design said "${ai.designEntry}"`)
      if (problems.length === 0 && saved && v) {
        // The title card shows in the export: the frame differs from the
        // recording during it.
        const files = fs.readdirSync(path.join(saved.dir, "exports")).filter((f) => f.endsWith(".mp4")).sort()
        const out = path.join(saved.dir, "exports", files[files.length - 1]!)
        const l = v.layers[0]!
        const at = (l.atMs + Math.min(l.durationMs, 1500) / 2) / 1000
        const diff = await frameDiff(binPath("ffmpeg", binDir), out, file, at, "640:360:0:0")
        if (diff < 6) problems.push(`the title card doesn't show in the export at ${at.toFixed(2)} s (differs by ${diff.toFixed(1)})`)
        else done.push(`asked for a title card and a thumbnail: "${ai.reply}" (${ai.detail}); exported both, and the title shows`)
        // Separate chats: a new one is empty, the first keeps its requests.
        const c = await page<{ fresh: boolean; old: boolean; count: number }>(AI_CHATS_CHECK)
        if (!c.fresh) problems.push("a new chat didn't start empty")
        if (!c.old) problems.push("switching back didn't show the first chat's requests")
        if (c.count !== 1) problems.push(`after deleting the new chat there are ${c.count} chats`)
        if (problems.length === 0) done.push("started a new chat, switched back to the first, deleted the new one")
        // With nothing selected, a request makes something new.
        const n = await page<{ made: string; selected: boolean }>(AI_NOTHING_CHECK)
        if (!n.made) problems.push("asking with nothing selected made nothing")
        else if (!n.selected) problems.push("what the AI made with nothing selected wasn't selected")
        else done.push(`with nothing selected, asked for a post: made "${n.made}"`)
        // The agent: told something lasting, it notes it in the notes; asked to
        // ask, it waits for the answer and does what it says.
        // (A picture of the agent waiting on its question, while it shows.)
        const shooting = process.env.EYEOH_SCREENSHOT
        if (shooting) {
          await page<boolean>("window.__eyeohShot = true; return true;")
          void (async () => {
            for (let i = 0; i < 600; i++) {
              await new Promise((r) => setTimeout(r, 200))
              if (await win.webContents.executeJavaScript("!!window.__eyeohAsked")) {
                await new Promise((r) => setTimeout(r, 500))
                fs.writeFileSync(shooting.replace(/\.png$/, "-question.png"), (await win.webContents.capturePage()).toPNG())
                return
              }
            }
          })()
        }
        const ag = await page<{ question: string; options: string[]; captions: boolean }>(AI_AGENT_CHECK)
        const notes = fs.readFileSync(path.join(savedProject(dir)!.dir, "the notes"), "utf8")
        if (!/beginner/i.test(notes)) problems.push(`told to remember the audience, the agent didn't note it in the notes:\n${notes.slice(-300)}`)
        else if (!ag.question || !ag.options.includes("Yes")) problems.push(`the agent didn't ask with options (asked "${ag.question}", options ${ag.options.join(", ")})`)
        else if (!ag.captions) problems.push("answered Yes, the agent didn't turn the captions on")
        else done.push(`the agent noted the audience in the notes, asked "${ag.question}", waited, and acted on the answer`)
        // Checkpoints: back to before that task (captions off), then forward
        // to its captions step (on again).
        const captionsNow = () => savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === "smoke test")?.captions.enabled
        if (ag.captions) {
          const back = await page<string>(REWIND_CHECK("before"))
          const offAgain = captionsNow()
          const fwd = back.startsWith("Went back") ? await page<string>(REWIND_CHECK("captions")) : ""
          if (!back.startsWith("Went back") || offAgain !== false) problems.push(`going back to before the task: "${back}", captions ${offAgain}`)
          else if (!fwd.startsWith("Went back") || captionsNow() !== true) problems.push(`going forward to the captions step: "${fwd}", captions ${captionsNow()}`)
          else done.push("went back to before the agent's task (captions off), then to its captions step (on again)")
        }
        // The chat, and the agent's side of it, kept with the project.
        const chatsNow = fs.readFileSync(path.join(dir, ".jovio", "chats.json"), "utf8")
        const convos = fs.existsSync(path.join(dir, ".jovio", "chats")) ? fs.readdirSync(path.join(dir, ".jovio", "chats")) : []
        if (!/beginner/i.test(chatsNow) || !chatsNow.includes("cearlier")) problems.push(`the chats weren't kept with the project: ${chatsNow.slice(0, 300)}`)
        else if (convos.length === 0) problems.push("the agent's conversation wasn't kept with the project")
        else done.push(`the chats were kept in .jovio/chats.json, and the agent's conversation in .jovio/chats/ (${convos.length})`)
        // Two takes into one cut: a second recording in the folder, read on
        // its own; the agent arranges a board from both; export plays both.
        fs.copyFileSync(file, path.join(dir, "take 2.mp4"))
        const tk = await page<{ ready: boolean; made: string }>(AI_TAKES_CHECK)
        const takes = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === tk.made)
        const usedTakes = new Set(takes?.clips.map((c) => c.source)).size
        if (!tk.ready) problems.push("the second take in the folder wasn't read")
        else if (!takes || usedTakes < 2) problems.push(`the agent's two-takes board plays ${usedTakes} recording(s): ${JSON.stringify(takes?.clips)}`)
        else {
          const out = await page<string>(`const b = document.querySelector("[data-board='${takes.id}']"); b.querySelector("[aria-label^=Select]").click(); await sleep(200); return await exportSelected("full");`)
          if (!/^Exported/.test(out)) problems.push(`exporting the two-takes board: ${out}`)
          else done.push(`a second take, read on its own; the agent arranged "${tk.made}" from both (${takes.clips.length} clips), and it exported: ${out}`)
        }
        // The library: asked for a look it hasn't got, the agent makes it (a
        // file in the creator's library) and puts it on the video.
        const vhs = await page<string>(AI_LIBRARY_CHECK)
        const vhsFile = path.join(process.env.EYEOH_LIBRARY_DIR!, "vhs.md")
        const onBoard = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === "smoke test")?.effects ?? []
        if (vhs !== "ok") problems.push(vhs)
        else if (!fs.existsSync(vhsFile)) problems.push(`asked for a VHS look, the agent didn't add one to the library (it has: ${fs.readdirSync(process.env.EYEOH_LIBRARY_DIR!).join(", ")})`)
        else if (!onBoard.some((e) => e.slug === "vhs")) problems.push(`the agent made the VHS look but the video has: ${JSON.stringify(onBoard.map((e) => e.slug))}`)
        else done.push(`asked for a VHS look, the agent wrote it into the library (vhs.md) and put it on the video`)
        // /thumbnail: three options side by side; keep one, the others go,
        // and undo brings them back.
        const op = await page<{ options: number; keptLeft: number; back: number }>(AI_OPTIONS_CHECK)
        if (op.options < 2) problems.push(`/thumbnail made ${op.options} option(s), not three to choose from`)
        else if (op.keptLeft !== 1) problems.push(`keeping one option left ${op.keptLeft} of them`)
        else if (op.back !== op.options) problems.push(`undoing the keep brought back ${op.back} of ${op.options} options`)
        else done.push(`/thumbnail made ${op.options} options; kept one, the rest went, and ⌘Z brought them back`)
        // A recipe: /package writes titles, a description and chapters.
        await page<boolean>(AI_PACKAGE_CHECK)
        const pkg = path.join(dir, "package.md")
        const text = fs.existsSync(pkg) ? fs.readFileSync(pkg, "utf8") : ""
        if (!/0:00/.test(text)) problems.push(`/package didn't write package.md with chapters: ${text.slice(0, 200)}`)
        else done.push(`/package wrote package.md (${text.split("\n").length} lines, chapters from 0:00)`)
      }
    }

    // 8. A zoom and a 9:16 version, as jove makes them: both show in their
    // exports.
    let verticalId: string | null = null
    if (problems.length === 0) {
      const selectVideo = `key("Escape"); await sleep(80); document.querySelector("[data-board] [aria-label='Select smoke test.mp4']").click(); await sleep(200);`
      const before = await page<string>(`${selectVideo} return await exportSelected("full");`)
      // A zoom from the start, three quarters across and a quarter down.
      await hooks.tool("smoke test", "add_zoom", { at_ms: 10, duration_ms: 1500, x: 0.75, y: 0.25, scale: 2 })
      await page<boolean>(`await sleep(600); return true;`)
      const after = await page<string>(`${selectVideo} return await exportSelected("full");`)
      const id = hooks.short("smoke test", "9:16")
      verticalId = id
      const m = await page<{ tall: boolean | string; version: string }>(VERSION_CHECK(id))
      saved = savedProject(dir)
      const videos = saved?.project.boards.filter((b): b is VideoBoard => b.kind === "video") ?? []
      const original = videos.find((b) => b.name === "smoke test")
      const vertical = videos.find((b) => b.id === id)
      const exports = saved ? path.join(saved.dir, "exports") : ""
      const fileOf = (entry: string) => path.join(exports, /^Exported (.+?\.mp4)\./.exec(entry)?.[1] ?? "?")
      for (const [what, entry] of [["before the zoom", before], ["after the zoom", after], ["the 9:16 version", m.version]] as const) if (!entry.startsWith("Exported")) problems.push(`exporting ${what} said "${entry}"`)
      const zoom = original?.zooms[0]
      if (!zoom) problems.push("add_zoom added no zoom")
      if (!vertical || vertical.output.height <= vertical.output.width) problems.push("no 9:16 version appeared in project.json")
      if (m.tall !== true) problems.push(`the 9:16 board isn't drawn tall: ${m.tall}`)
      if (problems.length === 0 && zoom) {
        const ffmpeg = binPath("ffmpeg", binDir)
        const a = fileOf(before)
        const b = fileOf(after)
        const during = (zoom.atMs + zoom.durationMs / 2) / 1000
        const settled = (zoom.atMs + zoom.durationMs + 600) / 1000
        const zoomed = await frameDiff(ffmpeg, a, b, during, "640:360:0:0")
        const later = await frameDiff(ffmpeg, a, b, settled, "640:250:0:0")
        if (!(zoomed > 12 && later < 4)) problems.push(`the zoom doesn't show in the export as it should (differs by ${zoomed.toFixed(1)} during it, ${later.toFixed(1)} after)`)
        const v = fileOf(m.version)
        const size = await new Promise<string>((resolve) => execFile(binPath("ffprobe", binDir), ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", v], (_e, out) => resolve(String(out).trim())))
        if (size !== "720,1280") problems.push(`the 9:16 version exported at 720p is ${size}`)

        if (problems.length === 0) done.push(`jove's zoom (${zoom.scale}× at ${zoom.atMs} ms) shows in the export; its 9:16 version is drawn tall and exported at 720p (720×1280)`)
      }
    }

    // Checks: a lower third jove places on the 9:16 version reaches into the
    // bottom Shorts covers, which its captions were lifted clear of; a moment
    // of it, rendered as export draws it, shows the layer where it's drawn
    // and nothing else changed. Undone after.
    if (problems.length === 0 && verticalId) {
      const ffmpeg = binPath("ffmpeg", binDir)
      const shot = async (name: string) => {
        const f = path.join(dir, `${name}.jpg`)
        fs.writeFileSync(f, Buffer.from(await hooks.moment(verticalId!, 1000), "base64"))
        return f
      }
      const before = await shot("moment-before")
      const tallBoard = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.id === verticalId)
      hooks.place(verticalId, "lower-third", 0)
      await new Promise((r) => setTimeout(r, 600))
      const found = await hooks.check(verticalId)
      const after = await shot("moment-after")
      const size = pngSizeOf(after)
      const strip = (fromTop: number, fraction: number) => `${size.width}:${Math.round(size.height * fraction)}:0:${Math.round(size.height * fromTop)}`
      if (process.env.EYEOH_SCREENSHOT) for (const f of [before, after]) fs.copyFileSync(f, process.env.EYEOH_SCREENSHOT.replace(/\.png$/, `-${path.basename(f)}`))
      const layerDiff = await frameDiff(ffmpeg, before, after, 0, strip(0.78, 0.12))
      const topDiff = await frameDiff(ffmpeg, before, after, 0, strip(0, 0.4))
      await page<boolean>(`key("z", { metaKey: true }); await sleep(400); return true;`)
      const kinds = found.map((f) => f.check)
      if (!kinds.includes("safe-area")) problems.push(`the checks didn't find the lower third in the bottom Shorts covers: ${JSON.stringify(found)}`)
      else if (kinds.includes("captions-covered")) problems.push(`the 9:16 version's captions weren't lifted clear (lift ${tallBoard?.captions.lift}): ${JSON.stringify(found)}`)
      else if (!(layerDiff > 8 && topDiff < 3)) problems.push(`the moment rendered as export draws it doesn't show the layer where it's drawn (differs by ${layerDiff.toFixed(1)} there, ${topDiff.toFixed(1)} above)`)
      else done.push(`checks: a lower third on the 9:16 version was found reaching into the bottom 22% Shorts covers (${found.length} finding${found.length === 1 ? "" : "s"}: ${kinds.join(", ")}); its captions sit lifted at ${tallBoard?.captions.lift}; a moment rendered as export draws it (${size.width}×${size.height}) shows the layer, nothing else changed`)
    }

    // The canvas: a board moves where it's dragged, as one step to undo; two
    // fingers pan, a pinch zooms; nothing goes inside a board.
    if (problems.length === 0) {
      const c = await page<{ id: string; moved: number; undone: number; panned: number; zoomed: boolean; inside: boolean; designChips: string[]; atBottom: boolean; freeChips: string[]; canAsk: boolean; pill: boolean; chooser: boolean }>(CANVAS_CHECK)
      if (Math.abs(c.moved - 120) > 2) problems.push(`dragging a board by its name moved it ${c.moved} px, not 120`)
      else if (Math.abs(c.undone) > 2) problems.push(`undoing the move left the board ${c.undone} px off`)
      else if (Math.abs(c.panned + 50) > 2) problems.push(`two fingers panned the canvas ${c.panned} px, not −50`)
      else if (!c.zoomed) problems.push("a pinch didn't zoom the canvas")
      else if (c.inside) problems.push("a double-click went inside the design, to edit it by hand")
      else if (c.designChips.length > 0 || c.freeChips.length > 0 || c.pill) problems.push(`jove's panel isn't clean: suggestions (${[...c.designChips, ...c.freeChips].join(", ")})${c.pill ? " and a selection pill" : ""}`)
      else if (!c.atBottom) problems.push("jove's panel moved")
      else if (!c.chooser) problems.push("the sidebar doesn't list the projects (this one current) with New video")
      else done.push("dragged a board by its name (and undid it), panned with two fingers, pinched to zoom; a double-click doesn't go inside a design; jove's panel stayed clean and put, and the sidebar lists the projects")
    }

    // Components: one jove places shows on the design at once, patched into
    // what's drawn (the same frame, nothing reloaded); undone, it goes.
    if (problems.length === 0) {
      const first = savedProject(dir)?.project.boards.find((b): b is DesignBoard => b.kind === "design")
      const frame0 = first ? await page<boolean>(`window.__frame = document.querySelector("[data-design='${first.id}'] iframe"); return !!window.__frame;`) : false
      if (first) hooks.place(first.id, "thumbnail")
      const k = first ? await page<string>(COMPONENT_CHECK(first.id)) : "there's no design to place it on"
      if (!frame0) problems.push("the design has no frame to draw it in")
      else if (k !== "ok") problems.push(k)
      else done.push("a thumbnail component jove placed on a design showed at once, in the same frame, and went again with ⌘Z")
    }

    // Layers over a video: one jove places shows on the stage; undone, it goes.
    if (problems.length === 0) {
      const vb = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === "smoke test")
      const before = vb?.layers.length ?? 0
      if (vb) hooks.place(vb.id, "lower-third", 0)
      const lc = await page<string>(LAYER_CHECK)
      const added = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === "smoke test")?.layers.length ?? -1
      await page<boolean>(`key("z", { metaKey: true }); await sleep(400); return true;`)
      const back = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === "smoke test")?.layers.length ?? -1
      if (lc !== "ok") problems.push(lc)
      else if (added !== before + 1) problems.push(`the lower third saved as ${added} layers, not ${before + 1}`)
      else if (back !== before) problems.push(`undoing left ${back} layers, not ${before}`)
      else done.push("a lower third jove placed over the video showed on the stage, and ⌘Z took it off")
    }

    // The key: without one, the ask box asks for it, and refuses nonsense.
    if (problems.length === 0) {
      const kc = await page<{ ready: boolean; form: boolean; problem: string }>(KEY_CHECK)
      if (kc.ready && kc.form) problems.push("the key form shows though the AI is set up")
      else if (!kc.ready && !kc.form) problems.push("without a key, the ask box doesn't ask for one")
      else if (!kc.ready && !/look like an OpenRouter key/.test(kc.problem)) problems.push(`a nonsense key got "${kc.problem}"`)
      else done.push(kc.ready ? "the AI is set up, so no key form" : "without a key, the ask box asked for one and refused nonsense")
    }

    // Recipes: / lists them, Tab completes one, and a project's own recipe
    // file is one of them.
    if (problems.length === 0) {
      fs.mkdirSync(path.join(dir, ".jovio", "recipes"), { recursive: true })
      fs.writeFileSync(path.join(dir, ".jovio", "recipes", "intro.md"), "description: Add the weekly intro\n\nAdd my intro to $ARGUMENTS.\n")
      const rc = await page<{ listed: string[]; completed: string; own: boolean }>(RECIPES_CHECK)
      if (!["init", "tidy", "thumbnail", "shorts", "package", "promo"].every((n) => rc.listed.includes(n))) problems.push(`typing / listed ${rc.listed.join(", ")} (promo is the plugin's)`)
      else if (rc.completed !== "/thumbnail ") problems.push(`Tab after /thu left "${rc.completed}"`)
      else if (!rc.own) problems.push("the project's own recipe (.jovio/recipes/intro.md) isn't one of them")
      else done.push(`typed / for the recipes (${rc.listed.length}, the plugin's /promo among them), completed /thumbnail with Tab, and found the project's own /intro`)
    }

    // 11. Pages and chats.
    if (problems.length === 0) {
      const pc = await page<{ first: string; emptyPage: boolean; moved: boolean; renamed: string; back: boolean; undone: boolean; freshChat: boolean; oldLog: boolean; chatsAfterDelete: number }>(PAGES_CHECK)
      saved = savedProject(dir)
      if (pc.first !== "Page 1") problems.push(`the first board's page is "${pc.first}", not "Page 1"`)
      if (!pc.emptyPage) problems.push("a new page wasn't empty, with a way to start")
      if (!pc.moved) problems.push("moving the thumbnail to the new page didn't move it")
      if (pc.renamed !== "Covers") problems.push(`renaming the page left it "${pc.renamed}"`)
      if (!pc.back) problems.push("removing the page didn't bring the thumbnail back to the first page")
      if (!pc.undone) problems.push("⌘Z didn't bring the removed page back with its design")
      if (!saved?.project.pages.some((p) => p.name === "Covers")) problems.push(`project.json's pages are ${JSON.stringify(saved?.project.pages)}`)
      if (!pc.freshChat) problems.push("jove's panel isn't on the right with its chat, or a chat picked from the history didn't show")
      if (!pc.oldLog) problems.push("esc in the box hid jove's panel's chat")
      if (pc.chatsAfterDelete !== 1) problems.push(`the chat history lists ${pc.chatsAfterDelete} chats, not 1`)
      if (problems.length === 0) done.push("made, switched, renamed and removed a page, moved a design onto it, undid; jove's panel keeps its chat, and a chat from its history shows")
    }

    // The library: the creator's own look in it; a look and a transition
    // jove puts on the video, exported; undone, they go.
    if (problems.length === 0) {
      const vb = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === "smoke test")
      if (vb) {
        hooks.place(vb.id, "effect:noir", 0)
        hooks.place(vb.id, "effect:dip-black", 1500)
      }
      const lib = await page<string>(LIBRARY_CHECK)
      const fxNow = () => savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === "smoke test")?.effects ?? []
      const on = fxNow()
      if (lib !== "ok") problems.push(lib)
      else if (!on.some((e) => e.slug === "noir") || !on.some((e) => e.slug === "dip-black")) problems.push(`the effects weren't saved on the board: ${JSON.stringify(on.map((e) => e.slug))}`)
      else {
        const out = await page<string>(`key("Escape"); await sleep(80); document.querySelector("[data-board] [aria-label='Select smoke test.mp4']")?.click(); await sleep(200); return await exportSelected("full");`)
        await page<boolean>(`key("z", { metaKey: true }); await sleep(300); key("z", { metaKey: true }); await sleep(300); return true;`)
        if (!/^Exported/.test(out)) problems.push(`exporting with the library's effects: ${out}`)
        else if (fxNow().length !== 0) problems.push(`undoing left the effects ${JSON.stringify(fxNow().map((e) => e.slug))}`)
        else done.push(`effects: the creator's own look and a plugin's are in the library jove knows (a plugin look whose export doesn't match its preview isn't); noir and dip to black, put on as jove does, exported (${out.replace(/^Exported /, "")}); undone, they went`)
      }
    }

    // The preview and export, side by side (docs/runtime.md): a test frame
    // through each look as the stage draws it (on a canvas, so the numbers
    // are the filter's, not a display's) and through its export chain. A
    // look made from its CSS must come out the same; one with a chain
    // written for it is measured, so drift shows.
    if (problems.length === 0) {
      const ffmpeg = binPath("ffmpeg", binDir)
      const measured: Array<{ slug: string; diff: number; made: boolean }> = []
      for (const e of BUILT_IN_EFFECTS.filter((x) => x.shape === "steady" && !x.overlay)) measured.push({ slug: e.slug, diff: await lookDrift(ffmpeg, e), made: ffmpegForCss(e.css) === e.ffmpeg })
      const off = measured.filter((m) => m.made && m.diff > 6)
      const drift = measured.filter((m) => !m.made && m.diff > 6).map((m) => `${m.slug} ${m.diff.toFixed(1)}`)
      if (off.length > 0) problems.push(`the preview and export disagree for looks made from their CSS: ${off.map((m) => `${m.slug} ${m.diff.toFixed(1)}`).join(", ")}`)
      else done.push(`the preview and export agree for every look made from its CSS (${measured.filter((m) => m.made).map((m) => `${m.slug} ${m.diff.toFixed(1)}`).join(", ")}); with chains of their own, ${drift.length ? `still drifting: ${drift.join(", ")}` : "all within 6"}`)
    }

    // Combine and transform, as jove's tools do: a picture into the video as
    // a clip and on top, a sound, a stretch cut, another made a Short beside
    // it; it exports; undone, it's as it was.
    if (problems.length === 0) {
      const ffmpeg = binPath("ffmpeg", binDir)
      await run(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=#f2b33d:size=200x100", "-frames:v", "1", path.join(dir, "logo.png")])
      await run(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=2", "-c:a", "aac", path.join(dir, "music.m4a")])
      let combined = "ok"
      try {
        const total = boardDurationMs(savedProject(dir)!.project.boards.find((x): x is VideoBoard => x.kind === "video" && x.name === "smoke test")!)
        await hooks.tool("smoke test", "insert_clip", { recording: "logo.png", at_ms: Math.round(total / 2) })
        await hooks.tool("smoke test", "add_overlay", { recording: "logo.png", at_ms: Math.round(total * 0.3), place: "full", duration_ms: 1000 })
        await hooks.tool("smoke test", "add_sound", { file: "music.m4a", at_ms: Math.round(total * 0.3) })
        const now = boardDurationMs(savedProject(dir)!.project.boards.find((x): x is VideoBoard => x.kind === "video" && x.name === "smoke test")!)
        await hooks.tool("smoke test", "cut_range", { from_ms: Math.round(now * 0.7), to_ms: Math.round(now * 0.85) })
        hooks.short("smoke test", "9:16", { fromMs: Math.round(now * 0.1), toMs: Math.round(now * 0.5) })
        combined = await page<string>(COMBINE_CHECK)
      } catch (e) {
        combined = `combining as jove does: ${e instanceof Error ? e.message : String(e)}`
      }
      const saved = savedProject(dir)?.project
      const b = saved?.boards.find((x): x is VideoBoard => x.kind === "video" && x.name === "smoke test")
      const short = saved?.boards.find((x): x is VideoBoard => x.kind === "video" && /^smoke test Short/.test(x.name))
      const still = saved?.sources.find((x) => x.still)
      if (combined !== "ok") problems.push(combined)
      else if (!b || !still || !b.clips.some((c) => c.source === still.id)) problems.push(`the picture isn't a clip in the saved board: ${JSON.stringify(b?.clips)}`)
      else if (b.overlays.length !== 1 || b.sounds.length !== 1) problems.push(`the board was saved with ${b.overlays.length} things on top and ${b.sounds.length} sounds, not 1 and 1`)
      else if (!short || short.output.width !== 1080 || short.output.height !== 1920 || !short.captions.enabled) problems.push(`the Short wasn't saved as a 9:16 board with captions: ${JSON.stringify(short?.output)}`)
      else {
        const out = await page<string>(`key("Escape"); await sleep(80); document.querySelector("[data-board] [aria-label='Select smoke test.mp4']")?.click(); await sleep(200); return await exportSelected("full");`)
        for (let i = 0; i < 5; i++) await page(`key("z", { metaKey: true }); await sleep(300); return true;`)
        const after = savedProject(dir)?.project
        const back = after?.boards.find((x): x is VideoBoard => x.kind === "video" && x.name === "smoke test")
        if (!/^Exported/.test(out)) problems.push(`exporting with a picture clip, something on top and a sound: ${out}`)
        else if (!back || back.overlays.length !== 0 || back.sounds.length !== 0 || back.clips.some((c) => c.source === still.id) || after?.boards.some((x) => /^smoke test Short/.test(x.name))) problems.push(`undoing the five steps left ${back?.overlays.length} on top, ${back?.sounds.length} sounds, ${back?.clips.length} clips`)
        else done.push(`combined and transformed as jove does: logo.png went in as a clip and on top, music.m4a as a sound, a stretch was cut and another made a 9:16 Short with captions; the window showed them, it exported (${out.replace(/^Exported /, "")}) and five undos put it back`)
      }
    }

    // Point and ask: with the tool (C), a click on the video opens a box
    // there about the picture.
    if (problems.length === 0) {
      const pointed = await page<string>(POINT_CHECK)
      if (pointed.startsWith("ok")) done.push(pointed.slice(3))
      else problems.push(pointed)
    }

    // 12. Opening an image makes a design board of it, at its size: the way a
    // drop on the canvas goes (a script can't drop a real file).
    if (problems.length === 0) {
      const image = path.join(dir, "photo.png")
      await run(binPath("ffmpeg", binDir), ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=#2b6cb0:size=200x100", "-frames:v", "1", image])
      const before = savedProject(dir)?.project.boards.length ?? 0
      const r = await page<{ name: string; width: number; height: number }>(`const r = await window.eyeoh.openPath(${JSON.stringify(image)}); const b = r.design.boards[0]; return { name: b.name, width: b.width, height: b.height };`)
      saved = savedProject(dir)
      const board = saved?.project.boards.find((b): b is DesignBoard => b.kind === "design" && b.name === r.name)
      if ((saved?.project.boards.length ?? 0) !== before + 1 || !board) problems.push("opening an image didn't add a design board")
      else if (board.width !== 200 || board.height !== 100 || !board.html.includes("eyeoh-media://")) problems.push(`the image's board is ${board.width}×${board.height}: ${board.html.slice(0, 120)}`)
      else done.push("opened an image as a 200×100 design board")
    }

    // Point and ask on a design: with the tool (C), a click on the
    // thumbnail's title names it, and the box opens about it.
    if (problems.length === 0) {
      const pointed = await page<string>(DESIGN_POINT_CHECK)
      if (pointed.startsWith("ok:")) done.push(`pointed at a design: the box was about ${pointed.slice(3)}`)
      else problems.push(pointed)
    }

    // All projects: the projects page (this one a card on it, with no
    // toolbar or ask bar), then back into the project from its card.
    if (problems.length === 0) {
      // The pieces, on the canvas: each board's state, a sheet, a planned frame.
      let pp = await page<string>(PIECES_CHECK)
      if (pp === "ok" && process.env.EYEOH_SCREENSHOT) fs.writeFileSync(process.env.EYEOH_SCREENSHOT.replace(/\.png$/, "-pieces.png"), (await win.webContents.capturePage()).toPNG())
      if (pp === "ok") pp = await page<string>(PROJECTS_PAGE_CHECK)
      if (pp !== "ok") problems.push(pp)
      else {
        if (process.env.EYEOH_SCREENSHOT) fs.writeFileSync(process.env.EYEOH_SCREENSHOT.replace(/\.png$/, "-projects.png"), (await win.webContents.capturePage()).toPNG())
        const back = await page<string>(`document.querySelector("[data-projects-list] [data-project-row]").click(); await until(() => document.querySelector("[data-tabs] [data-view=canvas][aria-pressed=true]") && document.querySelector("[data-board]")?.offsetParent && document.querySelector("[data-askbar]"), 8000, "the project didn't open on its canvas from its row"); await sleep(600); return "ok";`)
        if (back !== "ok") problems.push(back)
        else done.push("every board's label showed its piece; a piece opened in its sheet, was marked done and reopened, and was approved from its board's label; N made a planned piece as a frame on the canvas with Make (and its sheet took it off); there's no Board or List; Insights and Settings showed; the channel's Overview listed the project (exports counted), Home had the channel's card; the project opened again on its canvas from its row")
      }
    }

    const shot = process.env.EYEOH_SCREENSHOT
    if (shot && problems.length === 0) {
      await new Promise((r) => setTimeout(r, 400))
      fs.writeFileSync(shot, (await win.webContents.capturePage()).toPNG())
      await page(`document.querySelector("[data-board] [aria-label='Select smoke test.mp4']")?.click(); await sleep(200); if (!document.querySelector("[data-media-panel]")) key("b", { metaKey: true }); await sleep(600); return true;`)
      fs.writeFileSync(shot.replace(/\.png$/, "-media.png"), (await win.webContents.capturePage()).toPNG())
      await page(`if (document.querySelector("[data-media-panel]")) key("b", { metaKey: true }); await sleep(200); return true;`)
      // And the two views: a design selected, and a video selected, playing
      // part way in; then the same two in the other theme.
      const views = [
        ["design", `const d = [...document.querySelectorAll("[data-design] [role=button]")].find((b) => b.getAttribute("aria-pressed") !== "true"); if (d) d.click(); await sleep(600); return true;`],
        ["video", `const v = document.querySelector("[data-board] [aria-label^=Select]"); if (v) v.click(); await sleep(500); const pv = document.querySelector("[data-board] video[data-active]"); if (pv) pv.currentTime = Math.min(1.4, pv.duration / 2); const h = document.querySelector("button[aria-label='Chat history']"); if (h && !document.querySelector("[data-entry=eyeoh]")) { h.click(); await sleep(150); document.querySelector("[data-chat=cearlier]")?.click(); } await sleep(500); return true;`],
      ] as const
      for (const theme of ["", "-other"]) {
        if (theme) await page(`await userMenu(); document.querySelector(document.documentElement.classList.contains("dark") ? "[data-theme-light]" : "[data-theme-dark]").click(); await sleep(400); return true;`)
        for (const [name, script] of views) {
          await page(script)
          fs.writeFileSync(shot.replace(/\.png$/, `-${name}${theme}.png`), (await win.webContents.capturePage()).toPNG())
        }
      }
    }
    // Starting in one step: from the projects page, recordings and a brief
    // make a project of their own, named for the brief, with them in it.
    if (problems.length === 0) {
      const started = await page<string>(`
        document.querySelector("[data-page-header] [data-crumb-projects]").click();
        await until(() => document.querySelector("[data-welcome]"), 5000, "the projects page didn't show");
        await window.eyeoh.start([${JSON.stringify(file)}], "My launch video");
        await until(() => (document.querySelector("[data-page-header] [data-crumb-project]")?.textContent ?? "") === "My launch video", 8000, "starting didn't open a project named for the brief");
        // New video: a new project, there and then, in the sidebar.
        document.querySelector("[data-sidebar] [data-new-video]").click();
        await until(() => (document.querySelector("[data-page-header] [data-crumb-project]")?.textContent ?? "") === "New video", 8000, "New video didn't open a new project");
        const item = await until(() => [...document.querySelectorAll("[data-sidebar] [data-sidebar-project]")].find((b) => b.getAttribute("aria-current") === "page" && /New video/.test(b.textContent)), 3000, "").catch(() => null);
        if (!item) return "the new project isn't in the sidebar, current";
        if (!document.querySelector("[data-empty]")) return "the new project didn't open on an empty canvas";
        // Settings: the model, where projects go.
        (await userMenu()).click();
        const settings = await until(() => document.querySelector("[data-settings]"), 3000, "").catch(() => null);
        if (!settings) return "Settings didn't open";
        const sonnet = await until(() => settings.querySelector("[data-model='anthropic/claude-sonnet-5.5']"), 2000, "").catch(() => null);
        if (!sonnet || !settings.querySelector("[data-projects-dir]")) return "Settings doesn't offer the model and where projects go";
        sonnet.click();
        await until(async () => (await window.eyeoh.aiStatus()).model === "anthropic/claude-sonnet-5.5", 3000, "picking Sonnet in Settings didn't change the model");
        [...document.querySelectorAll("[data-sidebar-project]")].find((b) => b.getAttribute("aria-current") === "page").click();
        await until(() => document.querySelector("[data-page]:not(.hidden)"), 3000, "the project didn't show again from the sidebar");
        // Deleting: a project jove made, from its menu in the sidebar
        // (right-click), asked first; a folder opened as a project has no
        // Delete, only Remove from list.
        const rightClick = (el) => el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 60, clientY: 200 }));
        const rows = () => [...document.querySelectorAll("[data-sidebar] [data-sidebar-project]")];
        const theirs = rows().find((b) => !/New video|My launch video/.test(b.textContent));
        if (!theirs) return "the folder opened as a project isn't in the sidebar";
        rightClick(theirs);
        const m = await until(() => document.querySelector("[data-project-menu]"), 2000, "right-clicking a project in the sidebar didn't show its menu");
        if (m.querySelector("[data-delete-project-item]")) return "a folder opened as a project offers Delete; only projects jove made should";
        key("Escape"); await sleep(100);
        rightClick(rows().find((b) => b.getAttribute("aria-current") === "page" && /New video/.test(b.textContent)));
        (await until(() => document.querySelector("[data-project-menu] [data-delete-project-item]"), 2000, "the new project's menu has no Delete")).click();
        (await until(() => document.querySelector("[data-delete-project] [data-delete-confirm]"), 2000, "Delete didn't ask first")).click();
        await until(() => !rows().some((b) => /New video/.test(b.textContent)), 5000, "the deleted project is still in the sidebar");
        await until(() => document.querySelector("[data-home]"), 5000, "deleting the open project didn't go back Home");
        return "ok";
      `)
      const made = path.join(projects, "My launch video")
      if (started !== "ok") problems.push(started)
      else if (!fs.existsSync(path.join(made, "smoke test.mp4")) || !fs.existsSync(path.join(made, ".jovio", "project.json"))) problems.push(`starting didn't make the project with the recording in it (${made})`)
      else if (fs.existsSync(path.join(projects, "New video"))) problems.push("deleting the new project left its folder")
      else done.push("started in one step from the projects page (the recording and a brief made My launch video, with it in it); New video made a new project, current in the sidebar, on an empty canvas; Settings changed the model to Sonnet; the new project was deleted from its sidebar menu, asked first, its folder gone (the folder opened as a project offered no Delete)")
    }

    clearTimeout(timer)
    finish(problems, done)
  } catch (err) {
    clearTimeout(timer)
    finish([...problems, err instanceof Error ? err.message : String(err)], done)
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

// frameDiff is how different two videos look at the same moment within a
// crop (w:h:x:y): the mean difference per colour channel, 0 to 255.
async function frameDiff(ffmpeg: string, a: string, b: string, seconds: number, crop: string): Promise<number> {
  const grab = async (file: string) => {
    const { stdout } = await new Promise<{ stdout: Buffer }>((resolve, reject) =>
      // (No -ss for the start: before a still picture it skips its only frame.)
      execFile(ffmpeg, ["-v", "error", ...(seconds > 0 ? ["-ss", String(seconds)] : []), "-i", file, "-frames:v", "1", "-vf", `crop=${crop}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 1 << 24 }, (err, out) => (err ? reject(err) : resolve({ stdout: out }))),
    )
    return stdout
  }
  const [x, y] = await Promise.all([grab(a), grab(b)])
  let sum = 0
  const n = Math.min(x.length, y.length)
  if (n === 0) throw new Error(`comparing ${path.basename(a)} with ${path.basename(b)}: no pixels at ${seconds} s in ${crop}`)
  for (let i = 0; i < n; i++) sum += Math.abs(x[i]! - y[i]!)
  return sum / n
}

// pngSize reads a PNG's size from its header.
// pngSizeOf: a JPEG's or a PNG's size, read by ffprobe's way of reading it: its header.
function pngSizeOf(file: string): { width: number; height: number } {
  const b = fs.readFileSync(file)
  if (b[0] === 0x89) return pngSize(file)
  // JPEG: the first start-of-frame marker holds the size.
  for (let i = 2; i < b.length - 9; ) {
    if (b[i] !== 0xff) break
    const marker = b[i + 1]!
    const len = b.readUInt16BE(i + 2)
    if (marker >= 0xc0 && marker <= 0xc3) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) }
    i += 2 + len
  }
  return { width: 0, height: 0 }
}

function pngSize(file: string): { width: number; height: number } {
  const b = fs.readFileSync(file)
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
}

async function grab(ffmpeg: string, file: string, vf: string): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    execFile(ffmpeg, ["-v", "error", "-i", file, "-frames:v", "1", "-vf", vf, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 1 << 26 }, (err, out) => (err ? reject(err) : resolve(out))),
  )
}

async function pixel(ffmpeg: string, file: string, x: number, y: number): Promise<number[]> {
  return [...(await grab(ffmpeg, file, `crop=1:1:${x}:${y}`))]
}

// brightest is the brightest channel value in a crop (w:h:x:y).
async function brightest(ffmpeg: string, file: string, crop: string): Promise<number> {
  const b = await grab(ffmpeg, file, `crop=${crop}`)
  let max = 0
  for (let i = 0; i + 2 < b.length; i += 3) max = Math.max(max, Math.min(b[i]!, b[i + 1]!, b[i + 2]!))
  return max
}

function videoOf(saved: { project: Project } | null | undefined): VideoBoard | undefined {
  return saved?.project.boards.find((b): b is VideoBoard => b.kind === "video")
}

// savedProject reads the project saved in a folder: .jovio/project.json.
// readIndex: what jove read of a recording: its shots (and their frames)
// and its transcript.
function readIndex(dir: string, sourceId: string | undefined): { shots: number; frames: number; transcript: string; text: string } {
  const at = sourceId ? path.join(dir, ".jovio", "index", sourceId) : ""
  const json = <T>(f: string): T | null => {
    try {
      return JSON.parse(fs.readFileSync(path.join(at, f), "utf8")) as T
    } catch {
      return null
    }
  }
  const shots = json<{ shots: Array<{ frame?: string }> }>("shots.json")?.shots ?? []
  const frames = fs.existsSync(path.join(at, "frames")) ? fs.readdirSync(path.join(at, "frames")).filter((f) => f.endsWith(".jpg")).length : 0
  const t = json<{ status: string; words: Array<{ text: string }> }>("transcript.json")
  return { shots: shots.length, frames, transcript: t?.status ?? "none", text: (t?.words ?? []).map((w) => w.text).join(" ").trim() }
}

function savedProject(dir: string): { dir: string; project: Project } | null {
  try {
    const file = path.join(dir, ".jovio", "project.json")
    if (fs.existsSync(file)) return { dir, project: Project.parse(JSON.parse(fs.readFileSync(file, "utf8"))) }
  } catch {
    // fall through
  }
  return null
}

function finish(problems: string[], done: string[] = []) {
  if (problems.length === 0) {
    console.log(`smoke: ok\n  ${done.join("\n  ")}`)
    app.exit(0)
  } else {
    console.error(`smoke: FAILED\n  ${problems.join("\n  ")}${done.length ? `\n  (before that: ${done.join("; ")})` : ""}`)
    app.exit(1)
  }
}

// The page scripts. Each runs in the window and waits for each step.
const HELPERS = `
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms, what) => {
    for (let t = 0; t < ms; t += 50) { const v = await fn(); if (v) return v; await sleep(50); }
    throw new Error(what + " within " + ms / 1000 + "s");
  };
  const key = (k, mods = {}) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: k === " " ? "Space" : "", bubbles: true, ...mods }));
  // The sidebar's user menu (Settings, the theme): Radix opens it on a pointer press.
  const userMenu = async () => { document.querySelector("[data-user-menu]").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" })); return await until(() => document.querySelector("[data-sidebar-settings]"), 2000, "the user menu didn't open"); };
  const typeInto = (el, v) => { Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); };
  // exportSelected clicks Export (and a preset, if it offers them) and waits
  // for the chat to say how it went.
  // The toasts so far, to tell a new one.
  const seenToasts = () => new Set([...document.querySelectorAll("[data-toast]")].map((t) => t.dataset.toast));
  const newToast = (seen, re, ms, what) => until(() => [...document.querySelectorAll("[data-toast]")].find((t) => !seen.has(t.dataset.toast) && re.test(t.querySelector("p").textContent)), ms, what);
  const exportSelected = async (preset = "full") => {
    const seen = seenToasts();
    const button = document.querySelector("[data-page-header] [data-export]");
    if (!button || button.disabled) return "Export is off: " + (button && button.title);
    button.click();
    await sleep(50);
    // The preset asked for, or the menu's first (designs offer PNG, not "full").
    const item = document.querySelector("[role=menu][aria-label=Export] [data-preset='" + preset + "']") || document.querySelector("[role=menu][aria-label=Export] [data-preset]");
    if (item) item.click();
    const found = await newToast(seen, /^(Exported|Couldn't export)/, 120000, "the export didn't finish");
    const detail = found.querySelector("[data-detail]");
    return found.querySelector("p").textContent + (detail ? " (" + detail.textContent + ")" : "");
  };
  const board = () => document.querySelector("[data-board]");
  const duration = () => Number(board().dataset.duration);
`

// Going back to a step of the agent's last task with steps: before it, or
// the step about captions. It answers with what the chat said.
const REWIND_CHECK = (which: "before" | "captions") => `
  if (!document.querySelector("[data-thread]")) {
    document.querySelector("button[aria-label='Chat history']").click();
    (await until(() => document.querySelector("[role=menu][aria-label=Chats] [data-chat].bg-raised"), 2000, "no open chat in History")).click();
    await until(() => document.querySelector("[data-thread]"), 2000, "the chat didn't open");
  }
  const said = () => [...document.querySelectorAll("[data-thread] [data-entry=eyeoh]")];
  const task = said().filter((e) => e.querySelector("[data-rewind]")).at(-1);
  if (!task) return "no task with steps to go back to";
  const buttons = [...task.querySelectorAll("[data-rewind]")];
  const target = ${which === "before" ? `buttons.find((b) => b.dataset.rewind === "-1")` : `buttons.find((b) => /caption/i.test(b.parentElement.textContent))`};
  if (!target) return "no such step in: " + buttons.map((b) => b.parentElement.textContent).join(" | ");
  const n = said().length;
  const seen = seenToasts();
  target.click();
  const ok = await until(() => said().length > n, 5000, "").catch(() => null);
  if (!ok) { const t = await newToast(seen, /./, 2000, "").catch(() => null); return "nothing said" + (t ? ": " + t.textContent : ""); }
  await sleep(300);
  return said().at(-1).querySelector("p").textContent;
`

// jove's pieces, on the canvas: each board's state on its label, a piece's
// sheet, and New piece (N) as a planned frame where it'll be made, to Make.
// There's no Board or List.
// Point and ask on a design: C, a click on the opened picture's board, the
// box about what's there.
const DESIGN_POINT_CHECK = `
  key("Escape"); await sleep(80);
  const pill = () => document.querySelector("button[aria-label=Pages]");
  const open = async () => { if (!document.querySelector("[role=menu][aria-label=Pages]")) pill().click(); return await until(() => document.querySelector("[role=menu][aria-label=Pages]"), 2000, "the pages menu didn't open"); };
  const covers = [...(await open()).querySelectorAll("[data-page]")].find((p) => /Covers/.test(p.textContent));
  if (!covers) return "there's no Covers page with the thumbnail";
  covers.click();
  const card = await until(() => [...document.querySelectorAll("[data-design]")].find((d) => d.querySelector("[data-board-name]")?.textContent === "thumbnail"), 3000, "").catch(() => null);
  if (!card) return "the thumbnail isn't on the Covers page (designs: " + [...document.querySelectorAll("[data-design] [data-board-name]")].map((n) => n.textContent).join(", ") + ")";
  await sleep(300);
  key("c"); await sleep(150);
  const over = await until(() => card.querySelector("[data-point-design]"), 2000, "").catch(() => null);
  if (!over) return "with Point and ask, the design has nothing to click";
  // Its starting title, at the left, low down.
  const frame = card.querySelector("iframe");
  const title = [...frame.contentDocument.body.querySelectorAll("*")].find((el) => el.children.length === 0 && /Your title/.test(el.textContent));
  if (!title) return "the thumbnail has no title to point at";
  const tb = title.getBoundingClientRect(), r = over.getBoundingClientRect(), k = r.width / frame.contentDocument.documentElement.clientWidth;
  over.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + (tb.left + tb.width / 2) * k, clientY: r.top + (tb.top + tb.height / 2) * k }));
  const box = await until(() => document.querySelector("[data-point-ask]"), 2000, "").catch(() => null);
  if (!box) return "pointing at the design didn't open a box";
  const label = box.querySelector("[data-point-label]").textContent;
  box.querySelector("[data-point-input]").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(100);
  key("v");
  (await open()).querySelector("[data-page=p1]").click();
  await until(() => document.querySelector("[data-board]"), 3000, "couldn't go back to the first page");
  await sleep(200);
  return /Your title/.test(label) && /thumbnail/.test(label) ? "ok:" + label : "the box didn't say what was pointed at: " + label;
`

const PIECES_CHECK = `
  key("Escape"); await sleep(80);
  if (document.querySelector("[data-tabs] [data-view=board], [data-tabs] [data-view=list]")) return "the project still has a Board or List tab";
  document.querySelector("[data-tabs] [data-view=canvas]").click();
  const tag = await until(() => document.querySelector("[data-board] [data-piece-tag]"), 3000, "").catch(() => null);
  if (!tag) return "the video board's label doesn't show its piece";
  const shown = document.querySelectorAll("[data-item]").length, tagged = document.querySelectorAll("[data-item] [data-piece-tag]").length;
  if (tagged !== shown) return tagged + " of the page's " + shown + " boards show their piece";
  if (tag.dataset.pieceTag !== "making") return "the video, put on by hand, is " + tag.dataset.pieceTag + ", not making";
  tag.querySelector("[data-piece-open]").click();
  const sheet = await until(() => document.querySelector("[data-piece-sheet]"), 2000, "").catch(() => null);
  if (!sheet) return "a board's piece didn't open in its sheet";
  // Done by hand, then reopened: in review, as one jove made would be.
  const markDone = [...sheet.querySelectorAll("button")].find((b) => /Mark done/.test(b.textContent));
  if (!markDone) return "the piece made by hand has no Mark done";
  markDone.click();
  const reopen = await until(() => [...document.querySelectorAll("[data-piece-sheet] button")].find((b) => /Reopen/.test(b.textContent)), 2000, "").catch(() => null);
  if (!reopen) return "Mark done didn't make the piece done";
  reopen.click();
  if (!(await until(() => document.querySelector("[data-piece-sheet] [data-piece-approve]"), 2000, "").catch(() => null))) return "Reopen didn't put the piece in review";
  // Closed with its ×, as jove's sheet closes (Escape reaches it from the keyboard, not from here).
  [...document.querySelector("[data-piece-sheet]").querySelectorAll("button")].find((b) => /Close/.test(b.textContent))?.click();
  if (!(await until(() => !document.querySelector("[data-piece-sheet]"), 2000, "").catch(() => false))) return "the piece's sheet didn't close";
  if (!(await until(() => document.querySelector("[data-board] [data-piece-tag=review] [data-piece-approve]"), 2000, "").catch(() => null))) return "the board in review has no Approve on its label";
  await sleep(200);
  // New piece (N): one by hand, planned: an empty frame on the canvas.
  key("n");
  const dialog = await until(() => document.querySelector("[data-new-piece]"), 2000, "").catch(() => null);
  if (!dialog) return "N didn't open New piece";
  typeInto(dialog.querySelector("[data-piece-title]"), "Pricing Short");
  await sleep(100);
  dialog.querySelector("[data-piece-submit]").click();
  const frame = await until(() => [...document.querySelectorAll("[data-planned]")].find((f) => /Pricing Short/.test(f.textContent)), 3000, "").catch(() => null);
  if (!frame) return "the new piece isn't a planned frame on the canvas";
  if (!frame.querySelector("[data-piece-make]")) return "the planned frame has no Make";
  await sleep(400);
  const fr = frame.getBoundingClientRect(), vr = document.querySelector("[data-canvas-viewport]").getBoundingClientRect();
  if (fr.right < vr.left || fr.left > vr.right || fr.bottom < vr.top || fr.top > vr.bottom) return "the planned frame isn't in view";
  if (document.querySelector("[aria-label='Point and ask'][aria-pressed=true]")) return "N also picked a canvas tool";
  return "ok";
`

// Then the board in review approved from its label; the planned piece
// taken off from its sheet; the Insights and
// Settings tabs; the channel's Overview; Home.
const PROJECTS_PAGE_CHECK = `
  document.querySelector("[data-board] [data-piece-tag=review] [data-piece-approve]").click();
  if (!(await until(() => document.querySelector("[data-board] [data-piece-tag=done]"), 2000, "").catch(() => null))) return "Approve on the board's label didn't make it done";
  [...document.querySelectorAll("[data-planned]")].find((f) => /Pricing Short/.test(f.textContent))?.querySelector("[data-piece-open]")?.click();
  const sheet = await until(() => document.querySelector("[data-piece-sheet]"), 2000, "").catch(() => null);
  if (!sheet) return "the planned frame didn't open its sheet";
  [...sheet.querySelectorAll("button")].find((b) => /Remove/.test(b.textContent))?.click();
  if (!(await until(() => ![...document.querySelectorAll("[data-planned]")].some((f) => /Pricing Short/.test(f.textContent)), 3000, "").catch(() => false))) return "removing the planned piece left its frame";
  document.querySelector("[data-tabs] [data-view=insights]").click();
  if (!(await until(() => document.querySelector("[data-project-insights] [data-stat=Done]"), 2000, "").catch(() => null))) return "Insights has no numbers";
  document.querySelector("[data-tabs] [data-view=settings]").click();
  if (!(await until(() => document.querySelector("[data-project-settings]"), 2000, "").catch(() => null))) return "the project has no Settings";
  // The channel's Overview: its projects, with their pieces, and exports counted.
  document.querySelector("[data-page-header] [data-crumb-projects]").click();
  const overview = await until(() => document.querySelector("[data-channel-page]"), 3000, "").catch(() => null);
  if (!overview) return "the channel in the header didn't show its Overview";
  if (!(await until(() => document.querySelector("[data-projects-list] [data-project-row]"), 2000, "").catch(() => null))) return "the channel's Overview lists no project";
  const exportsShown = document.querySelector("[data-projects-overview] [data-stat=Exports]")?.textContent ?? "";
  if (!/[1-9]/.test(exportsShown)) return "the Overview counts no exports: " + exportsShown;
  if (!document.querySelector("[data-projects-new]")) return "the Overview has no New video";
  if (document.querySelector("[role=toolbar][aria-label=Tools]:not(.hidden *)")?.offsetParent) return "the Overview shows the canvas's tools";
  // Home: a card for the channel.
  document.querySelector("[data-sidebar-home]").click();
  if (!(await until(() => document.querySelector("[data-home] [data-channel-card]"), 2000, "").catch(() => null))) return "Home has no card for the channel";
  document.querySelector("[data-channel]").click();
  await until(() => document.querySelector("[data-channel-page]"), 2000, "").catch(() => null);
  return "ok";
`

// Point and ask, without asking (that needs the AI): the box opens where
// the creator points, naming what's there, and Esc puts it away.
const POINT_CHECK = `
  key("Escape"); await sleep(80); key("Escape"); await sleep(80);
  const sel = document.querySelector("[data-board] [aria-label='Select smoke test.mp4']");
  if (!sel) return "no video to point at";
  sel.click(); await sleep(250);
  key("c"); await sleep(150);
  const tool = document.querySelector("[role=toolbar] button[aria-label='Point and ask']");
  if (!tool || tool.getAttribute("aria-pressed") !== "true") return "C didn't pick Point and ask";
  const stage = sel.querySelector("[data-stage]");
  const r = stage.getBoundingClientRect();
  const at = { clientX: r.left + r.width * 0.3, clientY: r.top + r.height * 0.3 };
  stage.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 9, ...at }));
  stage.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 9, ...at }));
  const box = await until(() => document.querySelector("[data-point-ask]"), 2000, "").catch(() => null);
  if (!box) return "pointing at the video didn't open a box there";
  const label = box.querySelector("[data-point-label]").textContent;
  if (!/picture/.test(label)) return "the box didn't say it's about the picture: " + label;
  if (document.activeElement !== box.querySelector("[data-point-input]")) return "the box isn't ready to type in";
  box.querySelector("[data-point-input]").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !document.querySelector("[data-point-ask]"), 2000, "Esc didn't put the box away");
  return "ok:pointed and asked: with the tool (C) a click on the video opened a box there (" + label + "), ready to type";
`

// What jove combined shows in the window: the picture on top on the stage,
// and the Short beside the video.
const COMBINE_CHECK = `
  key("Escape"); await sleep(80);
  if (!(await until(() => document.querySelector("[data-board] video[data-overlay]"), 8000, "").catch(() => null))) return "the stage doesn't show what's on top";
  if (!(await until(() => [...document.querySelectorAll("[data-board] [data-label]")].some((l) => /Short/.test(l.textContent)), 8000, "").catch(() => null))) return "the Short isn't on the canvas";
  return "ok";
`

// The library jove knows: the creator's own look is in it, and there's
// nothing in the window to pick effects from by hand.
const LIBRARY_CHECK = `
  if (document.querySelector("[role=toolbar][aria-label=Library]")) return "the effects library is still in the window";
  const lib = await window.eyeoh.effects();
  if (!lib.some((e) => e.slug === "sunset" && e.origin === "library")) return "the creator's own look isn't in the library jove knows (" + lib.map((e) => e.slug).join(", ") + ")";
  if (!lib.some((e) => e.slug === "neon" && e.origin === "plugin")) return "the plugin's look isn't in the library jove knows (" + lib.map((e) => e.slug).join(", ") + ")";
  if (lib.some((e) => e.slug === "liar")) return "a plugin look whose export doesn't match its preview is in the library jove knows";
  await sleep(600);
  return "ok";
`

// jove's shell: the sidebar (a new video, the projects, the theme), the
// page's header (where you are, Export with a board selected; it moves the
// window), the views (Canvas, Media) with the canvas's tools at their
// right, and jove's panel on the right.
const CHROME_CHECK = `
  if (!document.querySelector("[data-app-sidebar] [data-sidebar-home]")) return "the sidebar has no Home";
  if (!document.querySelector("[data-app-sidebar] [data-channel]")) return "the sidebar has no channel";
  if (!document.querySelector("[data-app-sidebar] [data-new-video]")) return "the sidebar has no New video (a channel's +)";
  if (!document.querySelector("[data-app-sidebar] [data-sidebar-project][aria-current=page]")) return "the sidebar doesn't show the open project";
  if (!document.querySelector("[data-app-sidebar] [data-sidebar-ai]")) return "the sidebar doesn't show the AI (where jove shows runners)";
  if (!document.querySelector("[data-app-sidebar] [data-user-menu]")) return "the sidebar has no user menu (Settings, the theme)";
  if (!document.querySelector("[data-page-header][data-slot=page-header]")) return "nothing moves the window (no page header)";
  if (!document.querySelector("[data-page-header] [data-crumb-project]")) return "the header doesn't say which project this is";
  if (!document.querySelector("[data-page-header] [data-new-piece-button]")) return "the header has no New piece";
  if (!document.querySelector("[data-page-header] button[aria-label=Pages]")) return "the pages aren't in the header";
  if (!document.querySelector("[data-page-header] [data-export]")) return "the header has no Export, with a board selected";
  const tabs = [...document.querySelectorAll("[data-tabs] [data-view]")].map((t) => t.dataset.view).join(",");
  if (tabs !== "canvas,media,insights,settings") return "the project's tabs are " + tabs;
  if (!document.querySelector("[data-page-header] [data-new-piece-menu]")) return "New piece has no menu (Plan from a brief, Make all)";
  if (!document.querySelector("[data-tabs] [role=toolbar][aria-label=Tools] [data-canvas-zoom]")) return "the canvas's tools aren't beside the tabs";
  if (!document.querySelector("[data-ask-panel] [data-askbar][data-docked]")) return "jove's panel isn't on the right";
  return "ok";
`

// The project's earlier chat, in the Chats menu; the open one is new.
const CHATS_CHECK = `
  const button = document.querySelector("button[aria-label='Chat history']");
  if (!button) return "there's no chat history button";
  button.click();
  const item = await until(() => document.querySelector("[role=menu][aria-label=Chats] [data-chat=cearlier]"), 3000, "").catch(() => null);
  const text = item ? item.textContent : "";
  const open = document.querySelector("[role=menu][aria-label=Chats] .bg-raised");
  button.click(); // closed again, the selection kept
  await sleep(50);
  if (!item) return "the project's earlier chat isn't in History";
  if (!/An earlier chat/.test(text)) return "the earlier chat is in History as " + JSON.stringify(text);
  if (open && open.dataset.chat === "cearlier") return "the earlier chat opened instead of a new one";
  return "ok";
`

const FOLDER_CHECK = `
  const project = (await until(() => document.querySelector("[data-page-header] [data-crumb-project]"), 10000, "the header doesn't name the project")).textContent.trim();
  // An empty project opens on the canvas (nothing under it: there's no
  // timeline to edit by hand), and jove's box asks what we're making.
  await until(() => document.querySelector("[data-empty]"), 5000, "").catch(() => null);
  const home = !!document.querySelector("[data-empty]") && !document.querySelector("[data-timeline], [data-empty-timeline], [data-inspector]") && !document.querySelector("[data-project-home]");
  const brief = (document.querySelector("#ask")?.getAttribute("placeholder") ?? "") === "What are we making?";
  if (!document.querySelector("[data-media-panel]")) key("b", { metaKey: true });
  const file = await until(() => document.querySelector("[data-media-item='smoke test.mp4']"), 10000, "the recording isn't in Media");
  const emptyCanvas = !document.querySelector("[data-board]") && !document.querySelector("[data-design]");
  const state = await until(() => { const f = document.querySelector("[data-media-item='smoke test.mp4']"); return f && (f.dataset.read === "done" || f.dataset.read === "failed") ? f.dataset.read : null; }, 90000, "reading the recording didn't finish");
  const stillEmpty = emptyCanvas && !document.querySelector("[data-board]");
  if (state === "done") {
    document.querySelector("[data-media-item='smoke test.mp4']").click();
    await until(() => document.querySelector("[data-board]"), 5000, "double-clicking the recording didn't put a board on the canvas");
  }
  if (document.querySelector("[data-media-panel]")) key("b", { metaKey: true }); // Media closed again
  await sleep(100);
  return { name: file.dataset.mediaItem, emptyCanvas: stillEmpty, state, project, home, brief };
`

const IMPORT_CHECK = `
  const b = await until(board, 10000, "no board appeared");
  await until(() => b.dataset.import === "done" || b.dataset.import === "failed", 90000, "the import didn't finish");
  // jove doesn't edit a new recording on its own: it plays as recorded (the
  // creator asks for /tidy when they want it).
  await sleep(1500);
  const pass = { untouched: !document.querySelector("[data-first-pass]") && Number(b.dataset.duration) >= 4900 };
  const imported = b.dataset.import === "done";
  const video = b.querySelector("video[data-active]");
  const proxy = video.getAttribute("src").includes("%2Fmedia%2F");
  const dur = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("the working copy didn't load and seek within 15s")), 15000);
    const seek = () => { video.currentTime = 1; };
    video.addEventListener("seeked", () => { clearTimeout(t); resolve(video.duration); }, { once: true });
    video.addEventListener("error", () => { clearTimeout(t); reject(new Error("the working copy failed to load (media error " + (video.error && video.error.code) + ")")); }, { once: true });
    if (video.readyState >= 1 && video.currentSrc.includes("%2Fmedia%2F")) seek(); else video.addEventListener("loadedmetadata", seek, { once: true });
  });
  const details = b.querySelector("[data-label]")?.textContent ?? "";
  return { pass, board: true, imported, proxy, duration: dur, details };
`

// The window shows a cut jove made: the board shorter than it was.
const SHOWN_CHECK = (before: number) => `
  await until(() => board() && duration() > 0 && duration() < ${before} - 100, 5000, "the window didn't show jove's cut");
  await sleep(200);
  return { duration: duration() };
`

// From the start (the player bar's left end), press space, and note where
// the recording is on every frame until playing has gone past the cut.
const PLAY_CHECK = `
  key("Escape"); await sleep(80);
  board().querySelector("button[aria-label^='Select']").click();
  const bar = await until(() => document.querySelector("[data-player-controls] [data-progress]"), 3000, "the video has no player bar");
  const r = bar.getBoundingClientRect();
  bar.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 3, button: 0, clientX: r.left, clientY: r.top + r.height / 2 }));
  await sleep(200);
  const samples = [];
  let played = false;
  key(" ");
  const started = performance.now();
  while (performance.now() - started < 2500) {
    const v = board().querySelector("video[data-active]");
    if (v && !v.paused) { played = true; samples.push(Math.round(v.currentTime * 1000)); }
    await new Promise((r) => requestAnimationFrame(r));
  }
  key(" ");
  return { samples, played };
`

// The stage paused at a moment of the video (a fraction of the way in):
// how its two video elements are drawn.
const TRANSITION_CHECK = (fraction: number) => `
  key("Escape"); await sleep(80);
  board().querySelector("button[aria-label^='Select']").click();
  const bar = await until(() => document.querySelector("[data-player-controls] [data-progress]"), 3000, "the video has no player bar");
  const r = bar.getBoundingClientRect();
  const x = r.left + r.width * ${fraction};
  bar.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 4, button: 0, clientX: x, clientY: r.top + r.height / 2 }));
  bar.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 4, button: 0, clientX: x, clientY: r.top + r.height / 2 }));
  await sleep(700);
  const vids = [...board().querySelectorAll("video")].filter((v) => !v.hasAttribute("data-overlay")).slice(0, 2);
  if (vids.length < 2) return { opacities: [], error: "the stage hasn't two video elements" };
  return { opacities: vids.map((v) => Number(v.style.opacity || "1")) };
`

const UNDO_CHECK = `
  const cutTo = duration();
  key("z", { metaKey: true });
  await until(() => duration() > cutTo + 100, 5000, "⌘Z didn't undo the cut");
  const undone = duration();
  key("z", { metaKey: true, shiftKey: true });
  await until(() => duration() === cutTo, 5000, "⇧⌘Z didn't redo the cut");
  await sleep(200);
  const log = document.querySelector("[data-toasts]")?.textContent ?? "";
  return { undone, redone: duration(), log };
`

// jove turned captions on: the stage draws them, here a little way in.
const CAPTIONS_CHECK = `
  const canvas = await until(() => board().querySelector("canvas[data-captions]"), 5000, "the stage has no captions");
  board().querySelector("button[aria-label^='Select']").click();
  const bar = await until(() => document.querySelector("[data-player-controls] [data-progress]"), 3000, "the video has no player bar");
  const r = bar.getBoundingClientRect();
  bar.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 4, button: 0, clientX: r.left + r.width * 0.15, clientY: r.top + r.height / 2 }));
  const showing = await until(() => canvas.dataset.showing, 3000, "the stage drew no caption");
  return { showing };
`

// Ask the AI to cut a word, the way a person would: type, then send.
const AI_CHECK = `
  const box = document.querySelector("#ask");
  await until(() => !box.disabled, 5000, "the chat box stayed off");
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  set.call(box, "Cut the word “shared”.");
  box.dispatchEvent(new Event("input", { bubbles: true }));
  const before = document.querySelectorAll("[data-entry=eyeoh]").length;
  await sleep(50);
  document.querySelector("button[aria-label=Send]").click();
  await until(() => document.querySelector("[data-working]"), 3000, "the chat didn't show the AI working");
  await until(() => !document.querySelector("[data-working]"), 90000, "the AI didn't answer");
  const entries = [...document.querySelectorAll("[data-entry=eyeoh]")];
  if (entries.length <= before) throw new Error("the AI's answer isn't in the log");
  const last = entries[entries.length - 1];
  const reply = last.querySelector("p").textContent;
  const detail = last.querySelector("[data-detail]")?.textContent ?? "";
  return { reply, detail, duration: duration() };
`

// jove's thumbnail on the canvas: export it (PNG, then at 2×), duplicate it
// and undo, remove it and undo.
const DESIGN_CHECK = (id: string) => `
  key("Escape"); await sleep(80);
  const sel = "[data-design='${id}']";
  const design = await until(() => document.querySelector(sel), 5000, "the thumbnail didn't show on the canvas");
  design.querySelector("[role=button]").click(); await sleep(150);
  const frame = design.querySelector("iframe");
  const srcdoc = frame ? frame.getAttribute("srcdoc") : "";
  const entry = await exportSelected("png");
  const twice = await exportSelected("png2x");
  const count = () => document.querySelectorAll("[data-design]").length;
  const n = count();
  document.querySelector(sel + " [role=button]").click(); await sleep(100);
  key("d", { metaKey: true });
  await until(() => count() === n + 1, 5000, "").catch(() => null);
  const copies = count() - n;
  key("z", { metaKey: true });
  await until(() => count() === n, 5000, "").catch(() => null);
  const afterUndo = count() - n;
  await sleep(200);
  (await until(() => document.querySelector(sel + " [role=button]"), 3000, "the thumbnail went")).click(); await sleep(100);
  key("Backspace");
  const removed = !!(await until(() => !document.querySelector(sel) && "gone", 5000, "").catch(() => null));
  key("z", { metaKey: true });
  const back = !!(await until(() => document.querySelector(sel), 5000, "").catch(() => null));
  return { srcdoc, entry, twice, copies, afterUndo, removed, back };
`

// Select the video, ask for a title card and a thumbnail, export both.
const AI_DESIGN_CHECK = `
  board().querySelector("button[aria-label^='Select']").click();
  await sleep(100);
  const box = document.querySelector("#ask");
  await until(() => !box.disabled, 5000, "the chat box stayed off");
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  set.call(box, "Add a title card that says “jove” in big white letters for the first two seconds, and make a new thumbnail design board for this video with a frame from it and a short title.");
  box.dispatchEvent(new Event("input", { bubbles: true }));
  const before = document.querySelectorAll("[data-entry=eyeoh]").length;
  await sleep(50);
  document.querySelector("button[aria-label=Send]").click();
  await until(() => document.querySelector("[data-working]"), 3000, "the chat didn't show the AI working");
  await until(() => !document.querySelector("[data-working]"), 180000, "the AI didn't answer");
  const entries = [...document.querySelectorAll("[data-entry=eyeoh]")];
  const last = entries[entries.length - 1];
  const reply = last.querySelector("p").textContent;
  const detail = last.querySelector("[data-detail]")?.textContent ?? "";
  const video = await exportSelected();
  const designs = [...document.querySelectorAll("[data-design]")];
  let designEntry = "no design board";
  if (designs.length > 1) {
    designs[designs.length - 1].querySelector("[role=button]").click();
    await sleep(100);
    designEntry = await exportSelected();
  }
  return { reply, detail, video, design: String(designs.length), designEntry };
`

// jove's 9:16 version: drawn tall on the canvas, exported at 720p.
const VERSION_CHECK = (id: string) => `
  key("Escape"); await sleep(80);
  const vertical = await until(() => document.querySelector("[data-board='${id}']"), 5000, "the 9:16 version didn't show on the canvas");
  await sleep(300);
  const box = vertical.querySelector("[data-stage]");
  const tall = box.clientHeight > box.clientWidth * 1.5 ? true : box.clientWidth + "×" + box.clientHeight;
  vertical.querySelector("button[aria-label^='Select']").click(); await sleep(200);
  const version = await exportSelected("720p");
  return { tall, version };
`

// Pages from the pill at the top left; chats from the chat panel's menu.
const PAGES_CHECK = `
  const pill = () => document.querySelector("button[aria-label=Pages]");
  const pageName = () => document.querySelector("[data-current-page]").textContent;
  const open = async () => { if (!document.querySelector("[role=menu][aria-label=Pages]")) pill().click(); return await until(() => document.querySelector("[role=menu][aria-label=Pages]"), 2000, "the pages menu didn't open"); };
  const first = pageName();
  // A new page, which is empty; then back.
  (await open()).querySelector("button[role=menuitem]:not([data-move-to])").click();
  await until(() => pageName() !== first, 3000, "New page didn't switch pages");
  await sleep(200);
  // An empty page says how to start, with no design sizes or New board on
  // it (jove makes boards).
  const emptyPage = !document.querySelector("[data-board]") && !document.querySelector("[data-design]") && !!document.querySelector("[data-empty]") && !document.querySelector("[data-project-home]") && !document.querySelector("[data-empty] [data-new-design]") && !document.querySelector("button[aria-label='New board']");
  (await open()).querySelector("[data-page=p1]").click();
  await until(() => pageName() === first, 3000, "couldn't switch back");
  await sleep(200);
  // Move the thumbnail to the new page.
  const cover = [...document.querySelectorAll("[data-design]")].find((d) => d.querySelector("[data-board-name]").textContent === "thumbnail");
  cover.querySelector("[role=button]").click();
  await sleep(150);
  const target = (await open()).querySelector("[data-move-to]");
  const to = target.dataset.moveTo;
  target.click();
  await sleep(300);
  const goneHere = ![...document.querySelectorAll("[data-design]")].some((d) => d.querySelector("[data-board-name]").textContent === "thumbnail");
  (await open()).querySelector("[data-page=" + to + "]").click();
  await sleep(300);
  const moved = goneHere && [...document.querySelectorAll("[data-design]")].some((d) => d.querySelector("[data-board-name]").textContent === "thumbnail");
  // Rename it.
  const menu = await open();
  menu.querySelector("[data-page=" + to + "] button[aria-label^=Rename]").click();
  const input = await until(() => document.querySelector("input[aria-label='Page name']"), 2000, "no rename box");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Covers");
  input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await sleep(300);
  const renamed = pageName();
  // Remove it: the cover goes back to the first page. Then undo.
  (await open()).querySelector("[data-page=" + to + "] button[aria-label^=Remove]").click();
  await until(() => pageName() === first, 3000, "removing the page didn't go back to the first");
  await sleep(300);
  const back = [...document.querySelectorAll("[data-design]")].some((d) => d.querySelector("[data-board-name]").textContent === "thumbnail");
  key("Escape"); key("z", { metaKey: true });
  await sleep(400);
  const pagesNow = [...(await open()).querySelectorAll("[data-page]")].map((x) => x.textContent);
  const undone = pagesNow.some((t) => t.includes("Covers"));
  key("Escape");
  // jove's panel: the chat always shows in it; a chat picked from the
  // history takes its place, and esc in the box leaves the panel as it is.
  const anyDesign = document.querySelector("[data-design] [role=button]");
  if (anyDesign) { anyDesign.click(); await sleep(150); }
  const box = document.querySelector("#ask");
  const docked = !!document.querySelector("[data-ask-panel] [data-askbar][data-docked]") && !!document.querySelector("[data-ask-panel] [data-thread]");
  document.querySelector("button[aria-label='Chat history']").click();
  const chatsMenu = await until(() => document.querySelector("[role=menu][aria-label=Chats]"), 2000, "no chats menu");
  // (Leaving out the chat the project kept from before.)
  const chatsAfterDelete = chatsMenu.querySelectorAll("[data-chat]:not([data-chat=cearlier])").length;
  const pick = chatsMenu.querySelector("[data-chat]:not([data-chat=cearlier])");
  const title = pick.querySelector("span").textContent;
  pick.click();
  const picked = !!(await until(() => (document.querySelector("[data-current-chat]")?.textContent ?? "") === title, 2000, "").catch(() => null));
  box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(150);
  const stays = !!document.querySelector("[data-ask-panel] [data-thread]");
  const freshChat = docked && picked, oldLog = stays;
  return { first, emptyPage, moved, renamed, back, undone, freshChat, oldLog, chatsAfterDelete };
`

// With requests made: a new chat is empty, the first keeps them.
const AI_CHATS_CHECK = `
  const box = document.querySelector("#ask");
  box.focus(); box.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); await sleep(150);
  const titleBefore = document.querySelector("[data-current-chat]").textContent;
  document.querySelector("button[aria-label='New chat']").click(); await sleep(150);
  const fresh = document.querySelector("[data-current-chat]").textContent === "New chat" && document.querySelectorAll("[data-thread] [data-entry]").length === 0;
  document.querySelector("button[aria-label='Chat history']").click();
  (await until(() => [...document.querySelectorAll("[role=menu][aria-label=Chats] [data-chat]")].find((x) => x.textContent.startsWith(titleBefore.slice(0, 12))), 2000, "the first chat isn't listed")).click();
  await sleep(150);
  const old = document.querySelectorAll("[data-thread] [data-entry=you]").length >= 1;
  document.querySelector("button[aria-label='Chat history']").click();
  (await until(() => [...document.querySelectorAll("[role=menu][aria-label=Chats] [data-chat]")].find((x) => x.textContent.startsWith("New chat")), 2000, "the new chat isn't listed")).querySelector("button[aria-label^=Delete]").click();
  await sleep(150);
  const count = document.querySelectorAll("[role=menu][aria-label=Chats] [data-chat]:not([data-chat=cearlier])").length;
  key("Escape");
  return { fresh, old, count };
`

const CANVAS_CHECK = `
  key("Escape"); key("Escape"); await sleep(150);
  // ⇧1 fits the page, so the boards are in sight.
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "!", code: "Digit1", shiftKey: true, bubbles: true }));
  await sleep(150);
  const card = document.querySelector("[data-design]");
  const vw = document.querySelector("[data-canvas-viewport]").getBoundingClientRect();
  const cr = card.getBoundingClientRect();
  if (cr.left < vw.left || cr.right > vw.right || cr.top < vw.top || cr.bottom > vw.bottom) throw new Error("⇧1 didn't fit the page: a board is at " + JSON.stringify(cr) + " in " + JSON.stringify(vw));
  const id = card.dataset.design;
  const x = () => card.getBoundingClientRect().left;
  // Drag it by its name, 120 px right.
  const label = card.querySelector("[data-label]");
  const r = label.getBoundingClientRect();
  const at = (type, dx, dy) => (type === "pointerdown" ? label : window).dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: r.left + 5 + dx, clientY: r.top + 5 + dy }));
  const x0 = x();
  at("pointerdown", 0, 0); at("pointermove", 40, 10); at("pointermove", 120, 30); at("pointerup", 120, 30);
  await until(() => Math.abs(x() - x0 - 120) < 2 && !document.querySelector("[data-saving]"), 3000, "dragging the board didn't move it");
  await sleep(300);
  const moved = x() - x0;
  key("z", { metaKey: true });
  await until(() => Math.abs(x() - x0) < 2, 3000, "undo didn't put the board back");
  const undone = x() - x0;
  // Two fingers: 50 px to the right moves everything left.
  const vp = document.querySelector("[data-canvas-viewport]");
  const before = x();
  vp.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 50, deltaY: 0, clientX: 400, clientY: 300 }));
  await sleep(100);
  const panned = x() - before;
  const zoom0 = document.querySelector("[data-canvas-zoom]").dataset.canvasZoom;
  vp.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -20, ctrlKey: true, clientX: 400, clientY: 300 }));
  await sleep(100);
  const zoomed = document.querySelector("[data-canvas-zoom]").dataset.canvasZoom !== zoom0;
  card.querySelector("[role=button]").click();
  card.querySelector("[role=button]").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  await sleep(200);
  const inside = card.hasAttribute("data-inside") || !!document.querySelector("[data-inside-note], [data-inspector]");
  // jove's panel stays at the right, offering what it could do with what's
  // selected.
  await sleep(150);
  const bar = document.querySelector("[data-ask-panel]");
  const fixed = () => Math.round(bar.getBoundingClientRect().right);
  const bottom0 = fixed();
  const chips = () => [...document.querySelectorAll("[data-suggestion]")].map((b) => b.dataset.suggestion);
  const designChips = chips();
  const pill = !!document.querySelector("[data-askbar] .bg-sulfur-soft");
  const canAsk = !document.querySelector("#ask").disabled;
  key("Escape"); await sleep(150);
  const atBottom = fixed() === bottom0;
  const freeChips = chips();
  // The sidebar lists the projects, this one current, and a new video.
  const chooser = !!document.querySelector("[data-sidebar] [data-sidebar-project][aria-current=page]") && !!document.querySelector("[data-sidebar] [data-new-video]");
  return { id, moved, undone, panned, zoomed, inside, designChips, atBottom, freeChips, canAsk, pill, chooser };
`

// The agent remembers, and asks: with the video selected, tell it the
// audience, then have it ask about captions and answer Yes.
const AI_AGENT_CHECK = `
  key("Escape"); key("Escape"); key("Escape"); await sleep(150);
  board().querySelector("[aria-label^=Select]").click(); await sleep(200);
  const send = async (text) => {
    const box = document.querySelector("#ask");
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    set.call(box, text); box.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(50);
    document.querySelector("button[aria-label=Send]").click();
    await until(() => document.querySelector("[data-working]") || document.querySelector("[data-question]"), 5000, "the AI didn't start");
  };
  await send("Remember this about my channel: my audience is beginner programmers.");
  await until(() => !document.querySelector("[data-run]"), 120000, "the AI didn't answer");
  await sleep(300);
  // Captions off first, so turning them on is the agent's doing.
  const capButton = document.querySelector("button[aria-label=Captions], button[aria-label*=aption]");
  if (capButton && capButton.getAttribute("aria-pressed") === "true") { capButton.click(); await sleep(400); }
  await send("Before changing anything, ask me whether to turn the captions on, with the options Yes and No, and then do what I answer.");
  const q = await until(() => document.querySelector("[data-question]"), 120000, "the agent didn't ask");
  window.__eyeohAsked = true; // (for a picture of the question)
  await sleep(window.__eyeohShot ? 1500 : 0);
  const question = q.querySelector("p").textContent;
  const options = [...q.querySelectorAll("[data-option]")].map((b) => b.dataset.option);
  q.querySelector("[data-option='Yes']")?.click();
  await until(() => !document.querySelector("[data-run]"), 120000, "the AI didn't finish after the answer");
  await sleep(400);
  const captions = !!document.querySelector("button[aria-pressed=true][aria-label*=aption]");
  return { question, options, captions };
`

// Ask for a look the library hasn't got.
const AI_LIBRARY_CHECK = `
  key("Escape"); key("Escape"); await sleep(150);
  document.querySelector("[data-board] [aria-label='Select smoke test.mp4']")?.click(); await sleep(200);
  const box = document.querySelector("#ask");
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  set.call(box, "Make a look called VHS for my library (washed-out colour, a little blur and grain, like an old tape) and put it on this video."); box.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(80);
  document.querySelector("button[aria-label=Send]").click();
  await until(() => document.querySelector("[data-working]"), 5000, "the AI didn't start");
  await until(() => !document.querySelector("[data-run]"), 150000, "the AI didn't answer");
  await sleep(400);
  return "ok";
`

// A board from two takes: wait for the second to be read, then ask.
const AI_TAKES_CHECK = `
  key("Escape"); key("Escape"); key("Escape"); await sleep(150);
  if (!document.querySelector("[data-media-panel]")) key("b", { metaKey: true });
  const ready = !!(await until(() => { const f = document.querySelector("[data-media-item='take 2.mp4']"); return f && f.dataset.read === "done"; }, 90000, "").catch(() => null));
  key("b", { metaKey: true });
  if (!ready) return { ready, made: "" };
  const before = new Set([...document.querySelectorAll("[data-board]")].map((b) => b.dataset.board));
  const box = document.querySelector("#ask");
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  set.call(box, "Make a new video board called 'two takes' that plays the first 1.5 seconds of 'smoke test' and then the first 1.5 seconds of 'take 2'."); box.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(80);
  document.querySelector("button[aria-label=Send]").click();
  await until(() => document.querySelector("[data-working]"), 5000, "the AI didn't start");
  await until(() => !document.querySelector("[data-run]"), 150000, "the AI didn't answer");
  await sleep(400);
  const made = [...document.querySelectorAll("[data-board]")].find((b) => !before.has(b.dataset.board));
  return { ready, made: made ? made.querySelector("[data-label] span").textContent : "" };
`

// The /thumbnail recipe, with the video selected: options, and Keep.
const AI_OPTIONS_CHECK = `
  key("Escape"); key("Escape"); key("Escape"); await sleep(150);
  board().querySelector("[aria-label^=Select]").click(); await sleep(200);
  const before = new Set([...document.querySelectorAll("[data-design]")].map((d) => d.dataset.design));
  const box = document.querySelector("#ask");
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  set.call(box, "/thumbnail"); box.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(80);
  document.querySelector("button[aria-label=Send]").click();
  await until(() => document.querySelector("[data-working]"), 5000, "the AI didn't start");
  await until(() => !document.querySelector("[data-run]"), 240000, "the AI didn't answer");
  await sleep(500);
  const made = [...document.querySelectorAll("[data-design]")].filter((d) => !before.has(d.dataset.design)).map((d) => d.dataset.design);
  const keeps = made.filter((id) => document.querySelector("[data-keep='" + id + "']"));
  if (keeps.length < 2) return { options: keeps.length, keptLeft: 0, back: 0 };
  document.querySelector("[data-keep='" + keeps[1] + "']").click();
  await until(() => keeps.filter((id) => document.querySelector("[data-design='" + id + "']")).length === 1, 4000, "keeping one didn't remove the others");
  const keptLeft = keeps.filter((id) => document.querySelector("[data-design='" + id + "']")).length;
  key("z", { metaKey: true });
  await until(() => keeps.every((id) => document.querySelector("[data-design='" + id + "']")), 4000, "undo didn't bring the options back");
  const back = keeps.filter((id) => document.querySelector("[data-design='" + id + "']")).length;
  return { options: keeps.length, keptLeft, back };
`

// The /package recipe, with the video selected.
const AI_PACKAGE_CHECK = `
  key("Escape"); key("Escape"); key("Escape"); await sleep(150);
  board().querySelector("[aria-label^=Select]").click(); await sleep(200);
  const box = document.querySelector("#ask");
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  set.call(box, "/package"); box.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(80);
  document.querySelector("button[aria-label=Send]").click();
  await until(() => document.querySelector("[data-working]"), 5000, "the AI didn't start");
  await until(() => !document.querySelector("[data-run]"), 150000, "the AI didn't answer");
  await sleep(300);
  return true;
`

// A layer jove placed over the video: on the stage.
const LAYER_CHECK = `
  const shown = await until(() => board().querySelector("[data-layer]"), 5000, "").catch(() => null);
  return shown ? "ok" : "the lower third jove placed doesn't show on the stage";
`

const KEY_CHECK = `
  const ready = !!(await window.eyeoh.aiStatus()).ready;
  // Without a key, the folded bar offers to connect the AI; that opens the form.
  if (!ready && !document.querySelector("[data-key-form]")) { document.querySelector("[data-sidebar-ai]")?.click(); await sleep(200); }
  const form = document.querySelector("[data-key-form]");
  if (ready || !form) return { ready, form: !!form, problem: "" };
  const input = form.querySelector("input[aria-label='OpenRouter key']");
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  set.call(input, "nonsense"); input.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(50);
  form.querySelector("button[type=submit]").click();
  const problem = (await until(() => form.querySelector(".text-lava"), 3000, "no problem shown").catch(() => null))?.textContent ?? "";
  return { ready, form: true, problem };
`

const RECIPES_CHECK = `
  const box = document.querySelector("#ask");
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  const type = async (t) => { set.call(box, t); box.dispatchEvent(new Event("input", { bubbles: true })); await sleep(80); };
  await type("/");
  const listed = [...document.querySelectorAll("[role=listbox][aria-label=Recipes] [data-recipe]")].map((b) => b.dataset.recipe);
  await type("/thu");
  box.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  await sleep(80);
  const completed = box.value;
  const own = (await window.eyeoh.recipes()).some((r) => r.name === "intro" && r.prompt.includes("$ARGUMENTS"));
  await type("");
  return { listed, completed, own };
`

// A component jove placed on a design: drawn at once, in the same frame
// (patched in, not drawn again); ⌘Z takes it off.
const COMPONENT_CHECK = (id: string) => `
  const frame = () => document.querySelector("[data-design='${id}'] iframe");
  const comp = await until(() => frame()?.contentDocument?.querySelector("[data-component=thumbnail]"), 4000, "").catch(() => null);
  if (!comp) return "the thumbnail jove placed doesn't show on the design";
  if (frame() !== window.__frame) return "the design's frame was drawn again, not patched";
  key("Escape"); await sleep(80);
  key("z", { metaKey: true });
  const gone = await until(() => !frame()?.contentDocument?.querySelector("[data-component=thumbnail]"), 4000, "").catch(() => null);
  return gone ? "ok" : "⌘Z didn't take the thumbnail off the design";
`

// Nothing selected: ask for something new.
const AI_NOTHING_CHECK = `
  // Let go of everything: a click on empty canvas.
  const vp = document.querySelector("[data-canvas-viewport]");
  vp.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 6, clientY: 6 }));
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, clientX: 6, clientY: 6 }));
  await sleep(150);
  const before = new Set([...document.querySelectorAll("[data-design]")].map((d) => d.dataset.design));
  const box = document.querySelector("#ask");
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  set.call(box, "Make a square post that says 'Ship faster' in big bold type.");
  box.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(50);
  document.querySelector("button[aria-label=Send]").click();
  await until(() => document.querySelector("[data-working]"), 3000, "the AI didn't start");
  await until(() => !document.querySelector("[data-working]"), 120000, "the AI didn't answer");
  await sleep(300);
  const made = [...document.querySelectorAll("[data-design]")].find((d) => !before.has(d.dataset.design));
  return { made: made ? made.querySelector("span").textContent : "", selected: !!(made && made.querySelector("[aria-pressed=true]")) };
`

const EXPORT_CHECK = `
  const exporting = exportSelected("full");
  await until(() => board().dataset.export === "running", 3000, "the board didn't show the export");
  const entry = await exporting;
  return { entry };
`
