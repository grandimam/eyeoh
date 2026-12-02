// `npm run smoke`: the app checks itself end to end and quits. It makes a
// five-second test video with two scenes and a spoken sentence (macOS's
// `say`; a tone elsewhere) and opens it the way the command line would. Then,
// in the hidden window, as a person would:
//
//   1. the video shows up as a board and imports: a working copy, two shots
//      with frames, and the transcript when whisper.cpp is set up;
//   2. with a transcript: drag across three words and press ⌫ to cut them,
//      play across the cut and check the cut part never plays, then undo
//      and redo;
//   3. with a transcript: turn captions on and check the stage draws them;
//   4. with EYEOH_SMOKE_AI=1 and an OpenRouter key, ask the AI to cut a word
//      (a real request, about a cent);
//   5. export, and check the file is as long as the cut, with the captions
//      burned in;
//   6. make a thumbnail design board, export it as a PNG and check it, then
//      remove it and undo that;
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
import { boardDurationMs, Project, type DesignBoard, type VideoBoard } from "../shared/project"

const run = promisify(execFile)

interface SmokeOptions {
  win: BrowserWindow
  open: (file: string) => void // opens the file's folder as the project
  binDir: string
  modelPath: string
  // Puts a component on a board as jove would (making things is the AI's;
  // the creator edits what's made), standing in for it here.
  place: (board: string, kind: string, atMs?: number) => void
}

interface ImportResult {
  pass: { untouched: boolean }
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

const CUT_WORDS = ["tasks", "on", "a"]

export async function runSmoke({ win, open, binDir, modelPath, place }: SmokeOptions): Promise<void> {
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
    else if (!flow.home) problems.push("the project didn't open on an empty canvas with the timeline under it")
    else if (!flow.brief) problems.push("jove's box doesn't ask what we're making in an empty project")
    else done.push(`opened the folder as the project ("${flow.project}" in the header) on an empty canvas with its timeline, jove's box asking what we're making; jove read ${flow.name} on its own, and it went on the canvas from Media`)

    // The chat kept from before is in History, and a new one is open.
    const kept = await page<string>(CHATS_CHECK)
    if (kept !== "ok") problems.push(kept)
    else done.push("the project's earlier chat was in History, with a new chat open")

    const imp = await page<ImportResult>(IMPORT_CHECK)
    if (!imp.board) problems.push("the video didn't appear as a board")
    if (!imp.imported) problems.push("the import didn't finish")
    if (!imp.proxy) problems.push("the board doesn't play the working copy")
    if (!(imp.duration > 4.8 && imp.duration < 5.2)) problems.push(`the working copy played with duration ${imp.duration}`)
    if (imp.shots !== 2) problems.push(`expected 2 shots in the dock, got ${imp.shots}`)
    if (imp.frames !== imp.shots) problems.push(`${imp.shots - imp.frames} shot frames didn't load`)
    if (!imp.details.includes("640×360")) problems.push(`the dock's details say "${imp.details}"`)
    if (transcribes) {
      if (imp.transcript !== "done") problems.push(`the transcript is "${imp.transcript}"`)
      for (const w of ["write", "tasks", "board"]) if (!imp.text.toLowerCase().includes(w)) problems.push(`the transcript lacks "${w}": "${imp.text}"`)
      if (!imp.litWord) problems.push("no word lit up after seeking to a paragraph")
    } else if (imp.transcript === "done") {
      problems.push("a transcript appeared without whisper.cpp set up")
    }
    let saved = savedProject(dir)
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
    if (problems.length === 0) done.push(`imported (${imp.shots} shots${transcribes ? `, "${imp.text}"` : ", no transcript: whisper.cpp isn't set up"}); it plays as recorded until asked (jove doesn't tidy on its own)`)

    // 2. Cut three words, play across the cut, undo and redo.
    if (transcribes && problems.length === 0) {
      const cut = await page<{ selection: string; duration: number; struck: string }>(CUT_CHECK)
      saved = savedProject(dir)
      const clips = videoOf(saved)?.clips ?? []
      if (cut.struck.toLowerCase().replace(/[^a-z ]/g, "") !== CUT_WORDS.join(" ")) problems.push(`struck through "${cut.struck}" after cutting ${CUT_WORDS.join(" ")}`)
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
        else done.push(`cut "${cut.struck}" (${a.outMs}–${b.inMs} ms) and played across it`)
      }
      const history = await page<{ undone: number; redone: number; log: string }>(UNDO_CHECK)
      if (Math.abs(history.undone - 5000) > 50) problems.push(`undo left the board ${history.undone} ms long`)
      if (history.redone !== cut.duration) problems.push(`redo left the board ${history.redone} ms long, not ${cut.duration}`)
      if (/Undid|Redid/.test(history.log)) problems.push(`undo and redo still pop up notes: "${history.log}"`)
      if (problems.length === 0) done.push("undid and redid it")
    }

    // 3. Captions.
    let captions = false
    if (transcribes && problems.length === 0) {
      const cc = await page<{ showing: string }>(CAPTIONS_CHECK)
      saved = savedProject(dir)
      if (!videoOf(saved)?.captions.enabled) problems.push("project.json doesn't have captions on")
      if (!/write/i.test(cc.showing)) problems.push(`the stage's captions show "${cc.showing}"`)
      if (problems.length === 0) {
        captions = true
        done.push(`turned captions on; the stage shows "${cc.showing}"`)
      }
    }

    // 4. The AI, when asked to try it: a real request.
    if (transcribes && problems.length === 0 && process.env.EYEOH_SMOKE_AI === "1" && process.env.OPENROUTER_API_KEY) {
      const before = videoOf(savedProject(dir))!
      const ai = await page<{ reply: string; detail: string; struck: string; duration: number }>(AI_CHECK)
      const after = videoOf(savedProject(dir))!
      if (!/shared/i.test(ai.struck)) problems.push(`after asking to cut "shared", the struck words are "${ai.struck}" (the AI said "${ai.reply}")`)
      if (boardDurationMs(after) >= boardDurationMs(before)) problems.push(`the AI's cut didn't shorten the board (${boardDurationMs(before)} → ${boardDurationMs(after)} ms)`)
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
      else if (files.length !== 1 || !files[0]!.endsWith(".mp4")) problems.push(`the exports folder has ${JSON.stringify(files)}`)
      else {
        const out = path.join(exports, files[0]!)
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
        if (problems.length === 0) done.push(`exported ${files[0]} (${(ms / 1000).toFixed(2)} s${burned})`)
      }
    }

    // 6. A design board, by hand.
    if (problems.length === 0) {
      const d = await page<{ srcdoc: string; entry: string; removed: boolean; back: boolean }>(DESIGN_CHECK)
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
      if (!d.removed) problems.push("⌫ didn't remove the design board")
      if (!d.back) problems.push("⌘Z didn't bring the design board back")
      if (problems.length === 0) done.push("made a thumbnail, exported it as a 1280×720 PNG, removed it and undid that")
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
        // Asked about a picked layer: pick a title, ask for it bigger.
        const g = await page<{ before: number; after: number; said: string; toast: string; picked: string }>(AI_CHIP_CHECK)
        if (!(g.after > g.before)) problems.push(`asking for a picked title bigger left it at ${g.after}px (was ${g.before}px); picked "${g.picked}"; jove said "${g.said}"; last note "${g.toast}"`)
        else done.push(`picked a title and asked for it bigger: ${g.before}px → ${g.after}px`)
      }
    }

    // 8. Zoom on click, and a 9:16 version.
    if (problems.length === 0) {
      const m = await page<{ before: string; after: string; zoom: string; version: string; drag: boolean; tall: boolean | string; movedWhole: boolean }>(VERSION_CHECK)
      saved = savedProject(dir)
      const videos = saved?.project.boards.filter((b): b is VideoBoard => b.kind === "video") ?? []
      const original = videos[0]
      const vertical = videos.find((b) => b.output.height > b.output.width)
      const exports = saved ? path.join(saved.dir, "exports") : ""
      const fileOf = (entry: string) => path.join(exports, /^Exported (.+?\.mp4)\./.exec(entry)?.[1] ?? "?")
      for (const [what, entry] of [["before the zoom", m.before], ["after the zoom", m.after], ["the 9:16 version", m.version]] as const) if (!entry.startsWith("Exported")) problems.push(`exporting ${what} said "${entry}"`)
      const zoom = original?.zooms[0]
      if (!zoom) problems.push("the zoom tool added no zoom")
      else if (Math.abs(zoom.x - 0.75) > 0.05 || Math.abs(zoom.y - 0.25) > 0.05) problems.push(`the zoom is at (${zoom.x}, ${zoom.y}), not where the click was (0.75, 0.25)`)
      if (!vertical) problems.push("no 9:16 version appeared in project.json")
      else if (vertical.framing.x >= 0.5) problems.push(`dragging the version didn't move its crop left of centre (x ${vertical.framing.x})`)
      if (m.tall !== true) problems.push(`the 9:16 board isn't drawn tall: ${m.tall}`)
      if (!m.movedWhole) problems.push("out of Crop, dragging the video's picture didn't move the whole video")
      if (problems.length === 0 && zoom) {
        const ffmpeg = binPath("ffmpeg", binDir)
        const a = fileOf(m.before)
        const b = fileOf(m.after)
        const during = (zoom.atMs + zoom.durationMs / 2) / 1000
        const after = (zoom.atMs + zoom.durationMs + 600) / 1000
        const zoomed = await frameDiff(ffmpeg, a, b, during, "640:360:0:0")
        const settled = await frameDiff(ffmpeg, a, b, after, "640:250:0:0")
        if (!(zoomed > 12 && settled < 4)) problems.push(`the zoom doesn't show in the export as it should (differs by ${zoomed.toFixed(1)} during it, ${settled.toFixed(1)} after)`)
        const v = fileOf(m.version)
        const size = await new Promise<string>((resolve) => execFile(binPath("ffprobe", binDir), ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", v], (_e, out) => resolve(String(out).trim())))
        if (size !== "720,1280") problems.push(`the 9:16 version exported at 720p is ${size}`)
        if (problems.length === 0) done.push(`zoomed on a click (${zoom.scale}× at ${zoom.atMs} ms, shows in the export), made a 9:16 version, dragged its crop, exported it at 720p (720×1280)`)
      }
    }

    // 9. Design by hand: select, move, retype, restyle, delete, export at 2×,
    // duplicate and undo, and place an image.
    if (problems.length === 0) {
      const image = path.join(dir, "logo.png")
      await run(binPath("ffmpeg", binDir), ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=#f2b33d:size=200x100", "-frames:v", "1", image])
      const d = await page<{ name: string; outline: boolean; layer: boolean; exported: string; copies: number; afterUndo: number; image: string }>(HAND_DESIGN_CHECK.replace("__IMAGE__", JSON.stringify(image)))
      saved = savedProject(dir)
      const design = saved?.project.boards.find((b) => b.kind === "design" && b.name === d.name)
      const html = design && design.kind === "design" ? design.html : ""
      if (!d.outline) problems.push("clicking the title didn't outline it")
      if (!d.layer) problems.push("the layers list didn't follow the selection")
      if (!/translate:\s*40px 20px/.test(html)) problems.push(`dragging the title didn't move it 40 by 20: ${html.slice(0, 200)}`)
      if (!html.includes("Hello jove")) problems.push(`retyping the title didn't save: ${html.slice(0, 200)}`)
      if (!html.includes("Fraunces")) problems.push(`choosing Fraunces didn't save: ${html.slice(0, 200)}`)
      if (html.includes("A line about it")) problems.push("deleting the subtitle from the layers list didn't save")
      if (html.includes("contenteditable") || html.includes("data-eyeoh")) problems.push("the editor's own marks were saved in the design")
      if (!html.includes("eyeoh-media://")) problems.push(`the placed image isn't in the design: ${d.image}`)
      if (d.copies !== 1 || d.afterUndo !== 0) problems.push(`⌘D then ⌘Z left ${d.copies} then ${d.afterUndo} copies`)
      if (!d.exported.startsWith("Exported")) problems.push(`exporting at 2× said "${d.exported}"`)
      else {
        const png = path.join(saved!.dir, "exports", /^Exported (.+?\.png)\./.exec(d.exported)?.[1] ?? "?")
        const size = fs.existsSync(png) ? pngSize(png) : { width: 0, height: 0 }
        if (size.width !== 2560 || size.height !== 1440) problems.push(`the 2× PNG is ${size.width}×${size.height}`)
        // The placed image is solid #f2b33d: the export keeps its colour (a
        // capture in the display's colour space would make it #e8b655).
        else {
          const c = await pixel(binPath("ffmpeg", binDir), png, 200, 160)
          if ([242, 179, 61].some((v, i) => Math.abs(v - c[i]!) > 4)) problems.push(`the export's colours shifted: #f2b33d came out rgb(${c.join(",")})`)
        }
      }
      if (problems.length === 0) done.push("designed by hand: selected, moved, retyped and restyled the title, deleted a layer, placed an image, exported at 2× (2560×1440), duplicated and undid")
    }

    // 10. Tools and layout: text and shape tools, resizing, snapping, aligning,
    // ordering, duplicating, copy and paste, and the board's own settings.
    if (problems.length === 0) {
      const snap = await page<{ snapped: number; guide: boolean }>(TOOLS_CHECK)
      await new Promise((r) => setTimeout(r, 400))
      const hello = savedProject(dir)?.project.boards.find((b): b is DesignBoard => b.kind === "design" && b.html.includes("Hello jove"))
      if (hello) place(hello.id, "callout")
      await new Promise((r) => setTimeout(r, 600))
      const t = { ...snap, ...(await page<{ right: number; shapeIndex: [number, number]; shapes: number; name: string; widthShown: string }>(TOOLS_BOX_CHECK)) }
      if (t.widthShown !== "1080") problems.push(`after picking the post size, the board panel shows width ${t.widthShown}`)
      saved = savedProject(dir)
      const design = saved?.project.boards.find((b): b is DesignBoard => b.kind === "design" && b.name === "cover")
      const html = design?.html ?? ""
      if (!design) problems.push(`renaming the board to "cover" didn't save (the board is "${t.name}")`)
      else {
        if (design.width !== 1080 || design.height !== 1080) problems.push(`picking the post size left the board ${design.width}×${design.height}`)
        if (!html.includes("New line")) problems.push("the text tool's text didn't save")
        if (!/data-component="callout"[^>]*style="[^"]*width:\s*356px/.test(html)) problems.push(`resizing the callout from its corner didn't make it 356 px wide: ${html.slice(-400)}`)
        if (!/#2b6cb0|rgb\(43, 108, 176\)/.test(html + design.css)) problems.push("the board's new background didn't save")
      }
      if (Math.abs(t.snapped - 640) > 0.6) problems.push(`dragging the text near the middle didn't snap its centre to 640 (it's at ${t.snapped})`)
      if (!t.guide) problems.push("no guide line showed while snapping")
      if (Math.abs(t.right - 1280) > 0.6) problems.push(`aligning the shape right left its edge at ${t.right}`)
      if (!(t.shapeIndex[1] < t.shapeIndex[0])) problems.push(`sending the shape back didn't move it back (${t.shapeIndex.join(" → ")})`)
      if (t.shapes !== 3) problems.push(`duplicating and pasting the callout made ${t.shapes}, not 3`)
      if (problems.length === 0) done.push("added text and a shape with the tools, resized it from a handle, snapped the text to the centre, aligned, reordered, duplicated, copied and pasted, renamed, recoloured and resized the board")
    }

    // The canvas: a board moves where it's dragged, as one step to undo; two
    // fingers pan, a pinch zooms, a double-click goes inside, esc comes out.
    if (problems.length === 0) {
      const c = await page<{ id: string; moved: number; undone: number; panned: number; zoomed: boolean; inside: boolean; out: boolean; designChips: string[]; atBottom: boolean; freeChips: string[]; canAsk: boolean; pill: boolean; chooser: boolean }>(CANVAS_CHECK)
      if (Math.abs(c.moved - 120) > 2) problems.push(`dragging a board by its name moved it ${c.moved} px, not 120`)
      else if (Math.abs(c.undone) > 2) problems.push(`undoing the move left the board ${c.undone} px off`)
      else if (Math.abs(c.panned + 50) > 2) problems.push(`two fingers panned the canvas ${c.panned} px, not −50`)
      else if (!c.zoomed) problems.push("a pinch didn't zoom the canvas")
      else if (!c.inside || !c.out) problems.push(`a double-click ${c.inside ? "" : "didn't go "}inside the design${c.out ? "" : ", and esc didn't come out"}`)
      else if (c.designChips.length > 0 || c.freeChips.length > 0 || c.pill) problems.push(`jove's panel isn't clean: suggestions (${[...c.designChips, ...c.freeChips].join(", ")})${c.pill ? " and a selection pill" : ""}`)
      else if (!c.atBottom) problems.push("jove's panel moved")
      else if (!c.chooser) problems.push("the sidebar doesn't list the projects (this one current) with New video")
      else done.push("dragged a board by its name (and undid it), panned with two fingers, pinched to zoom, went inside a design and out; jove's panel stayed clean and put, and the sidebar lists the projects")
    }

    // Components: jove places them; picked, their fields are in the
    // inspector, and changing one re-renders it.
    if (problems.length === 0) {
      const first = savedProject(dir)?.project.boards.find((b): b is DesignBoard => b.kind === "design")
      if (first) place(first.id, "thumbnail")
      await new Promise((r) => setTimeout(r, 600))
      const k = await page<{ inserted: boolean; fields: string[]; changed: boolean; layer: string }>(COMPONENT_CHECK)
      saved = savedProject(dir)
      const html = saved?.project.boards.filter((b): b is DesignBoard => b.kind === "design").map((b) => b.html).join("") ?? ""
      if (!k.inserted) problems.push("the thumbnail jove placed isn't on the design")
      else if (!k.fields.includes("headline")) problems.push(`the inspector doesn't show the thumbnail's fields (${k.fields.join(", ")})`)
      else if (!k.changed || !html.includes("Hand made")) problems.push("changing the thumbnail's headline in the inspector didn't re-render and save it")
      else if (!/^Thumbnail/.test(k.layer)) problems.push(`the layers list calls the component "${k.layer}"`)
      else done.push("a thumbnail component placed on a design (as jove does) was picked from the layers, and its headline changed in the inspector")
    }

    // Layers over a video: one jove placed, in the Layers panel; its name
    // and length changed by hand in the layer editor, removed, undone.
    if (problems.length === 0) {
      const vb = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video")
      const before = vb?.layers.length ?? 0
      if (vb) place(vb.id, "lower-third", 0)
      await new Promise((r) => setTimeout(r, 600))
      const lc = await page<{ chip: boolean; editor: boolean; panel?: string }>(LAYER_CHECK)
      const v = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video")
      const added = v?.layers.length === before + 1 ? v.layers[v.layers.length - 1] : undefined
      if (!lc.chip) problems.push("the lower third jove placed on the video has no chip on the timeline")
      else if (lc.panel !== "ok") problems.push(lc.panel ?? "the video's Layers panel wasn't checked")
      else if (!lc.editor) problems.push("clicking the layer chip didn't open its editor")
      else if (!added || !added.html.includes("Grace") || added.durationMs !== 2000) problems.push(`the lower third saved as ${JSON.stringify(added && { len: added.durationMs, grace: added.html.includes("Grace") })}`)
      else {
        const gone = await page<boolean>(`document.querySelector("[data-layer-editor] [data-remove-layer]").click(); await sleep(400); return document.querySelectorAll("[role=list][aria-label=Layers] [data-layer]").length === ${before};`)
        await page<boolean>(`for (let i = 0; i < 4; i++) { key("z", { metaKey: true }); await sleep(250); } return true;`)
        const back = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video")?.layers.length ?? -1
        if (!gone) problems.push("removing the layer didn't")
        else if (back !== before) problems.push(`undoing left ${back} layers, not ${before}`)
        else done.push("a lower third placed over the video (as jove does) showed in its Layers panel; renamed it and set its length in the layer editor, removed it, undid")
      }
    }

    // The key: without one, the ask box asks for it, and refuses nonsense.
    if (problems.length === 0) {
      const kc = await page<{ ready: boolean; form: boolean; problem: string }>(KEY_CHECK)
      if (kc.ready && kc.form) problems.push("the key form shows though the AI is set up")
      else if (!kc.ready && !kc.form) problems.push("without a key, the ask box doesn't ask for one")
      else if (!kc.ready && !/look like an OpenRouter key/.test(kc.problem)) problems.push(`a nonsense key got "${kc.problem}"`)
      else done.push(kc.ready ? "the AI is set up, so no key form" : "without a key, the ask box asked for one and refused nonsense")
    }

    // Sound: music from the folder and a fade, from the Sound panel, saved
    // (and undone, so what follows is as it was).
    if (problems.length === 0) {
      await run(binPath("ffmpeg", binDir), ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=2", "-c:a", "aac", path.join(dir, "music.m4a")])
      const sd = await page<{ panel: boolean }>(SOUND_CHECK)
      const afterSound = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video")
      const undone = await page<boolean>(`key("z", { metaKey: true }); await sleep(300); key("z", { metaKey: true }); await sleep(300); return true;`)
      const restored = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video")
      if (!sd.panel) problems.push("the Sound panel didn't open")
      else if (afterSound?.audio.music?.file !== "music.m4a" || afterSound.fade.inMs !== 1000) problems.push(`picking music and a fade saved ${JSON.stringify(afterSound?.audio.music)} and ${JSON.stringify(afterSound?.fade)}`)
      else if (!undone || restored?.audio.music || restored?.fade.inMs) problems.push("undo didn't take the music and the fade back")
      else done.push("put music.m4a under the video and faded it in from the Sound panel, and undid both")
    }

    // Recipes: / lists them, Tab completes one, and a project's own recipe
    // file is one of them.
    if (problems.length === 0) {
      fs.mkdirSync(path.join(dir, ".jovio", "recipes"), { recursive: true })
      fs.writeFileSync(path.join(dir, ".jovio", "recipes", "intro.md"), "description: Add the weekly intro\n\nAdd my intro to $ARGUMENTS.\n")
      const rc = await page<{ listed: string[]; completed: string; own: boolean }>(RECIPES_CHECK)
      if (!["init", "tidy", "thumbnail", "shorts", "package"].every((n) => rc.listed.includes(n))) problems.push(`typing / listed ${rc.listed.join(", ")}`)
      else if (rc.completed !== "/thumbnail ") problems.push(`Tab after /thu left "${rc.completed}"`)
      else if (!rc.own) problems.push("the project's own recipe (.jovio/recipes/intro.md) isn't one of them")
      else done.push(`typed / for the recipes (${rc.listed.length}), completed /thumbnail with Tab, and found the project's own /intro`)
    }

    // 11. Pages and chats.
    if (problems.length === 0) {
      const pc = await page<{ first: string; emptyPage: boolean; moved: boolean; renamed: string; back: boolean; undone: boolean; freshChat: boolean; oldLog: boolean; chatsAfterDelete: number }>(PAGES_CHECK)
      saved = savedProject(dir)
      if (pc.first !== "Page 1") problems.push(`the first board's page is "${pc.first}", not "Page 1"`)
      if (!pc.emptyPage) problems.push("a new page wasn't empty, with a way to start")
      if (!pc.moved) problems.push("moving the design to the new page didn't move it")
      if (pc.renamed !== "Covers") problems.push(`renaming the page left it "${pc.renamed}"`)
      if (!pc.back) problems.push("removing the page didn't bring its design back to the first page")
      if (!pc.undone) problems.push("⌘Z didn't bring the removed page back with its design")
      if (!saved?.project.pages.some((p) => p.name === "Covers")) problems.push(`project.json's pages are ${JSON.stringify(saved?.project.pages)}`)
      if (!pc.freshChat) problems.push("jove's panel isn't on the right with its chat, or a chat picked from the history didn't show")
      if (!pc.oldLog) problems.push("esc in the box hid jove's panel's chat")
      if (pc.chatsAfterDelete !== 1) problems.push(`the chat history lists ${pc.chatsAfterDelete} chats, not 1`)
      if (problems.length === 0) done.push("made, switched, renamed and removed a page, moved a design onto it, undid; jove's panel keeps its chat, and a chat from its history shows")
    }

    // The timeline's clip tools (the agent's split_clip and delete_clip):
    // split at the playhead, pick a clip, delete it, undo both.
    if (problems.length === 0) {
      const count = () => savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === "smoke test")?.clips.length ?? -1
      const before = count()
      const split = await page<string>(CLIP_TOOLS_CHECK("split"))
      const afterSplit = count()
      const del = split === "ok" ? await page<string>(CLIP_TOOLS_CHECK("delete")) : ""
      const afterDelete = count()
      await page(`key("z", { metaKey: true }); await sleep(250); key("z", { metaKey: true }); await sleep(250); return true;`)
      const undone = count()
      if (split !== "ok") problems.push(split)
      else if (afterSplit !== before + 1) problems.push(`Split on the timeline left ${afterSplit} clips (was ${before})`)
      else if (del !== "ok") problems.push(del)
      else if (afterDelete !== before) problems.push(`deleting the picked clip left ${afterDelete} clips (was ${afterSplit})`)
      else if (undone !== before) problems.push(`undoing the split and the delete left ${undone} clips (was ${before})`)
      else done.push(`on the timeline: split at the playhead (${before} → ${afterSplit} clips), picked a clip and deleted it, undid both; the same tools as the agent's`)
    }

    // The library: the creator's own look in it; a look and a transition
    // from it on the video, on the timeline, exported; one taken off.
    if (problems.length === 0) {
      const vb = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === "smoke test")
      if (vb) {
        place(vb.id, "effect:noir", 0)
        place(vb.id, "effect:dip-black", 1500)
      }
      await new Promise((r) => setTimeout(r, 600))
      const lib = await page<string>(LIBRARY_CHECK)
      const fxNow = savedProject(dir)?.project.boards.find((b): b is VideoBoard => b.kind === "video" && b.name === "smoke test")?.effects ?? []
      if (lib !== "ok") problems.push(lib)
      else if (!fxNow.some((e) => e.slug === "noir") || !fxNow.some((e) => e.slug === "dip-black")) problems.push(`the effects weren't saved on the board: ${JSON.stringify(fxNow.map((e) => e.slug))}`)
      else {
        const out = await page<string>(`document.querySelector("[data-board] [aria-label='Select smoke test.mp4']")?.click(); await sleep(200); return await exportSelected("full");`)
        const gone = await page<string>(`const x = document.querySelector("[data-applied-effect=noir] button[aria-label^=Remove]"); if (!x) return "no remove"; x.click(); await until(() => !document.querySelector("[data-applied-effect=noir]"), 3000, "removing the look didn't"); return "ok";`)
        if (!/^Exported/.test(out)) problems.push(`exporting with the library's effects: ${out}`)
        else if (gone !== "ok") problems.push(gone)
        else {
          done.push(`effects: the creator's own look is in the library jove knows; noir and dip to black, put on as jove does, showed on the timeline and exported (${out.replace(/^Exported /, "")}); the look came off from the timeline`)
        }
      }
    }

    // Edit, combine, transform: a picture into the video as a clip and on
    // top, a sound, a stretch picked on the ruler and cut, another made a
    // Short beside it; it exports; undone, it's as it was.
    if (problems.length === 0) {
      const combined = await page<string>(COMBINE_CHECK)
      const saved = savedProject(dir)?.project
      const b = saved?.boards.find((x): x is VideoBoard => x.kind === "video" && x.name === "smoke test")
      const short = saved?.boards.find((x): x is VideoBoard => x.kind === "video" && /^smoke test Short/.test(x.name))
      const still = saved?.sources.find((x) => x.still)
      if (combined !== "ok") problems.push(combined)
      else if (!b || !still || !b.clips.some((c) => c.source === still.id)) problems.push(`the picture isn't a clip in the saved board: ${JSON.stringify(b?.clips)}`)
      else if (b.overlays.length !== 1 || b.sounds.length !== 1) problems.push(`the board was saved with ${b.overlays.length} things on top and ${b.sounds.length} sounds, not 1 and 1`)
      else if (!short || short.output.width !== 1080 || short.output.height !== 1920 || !short.captions.enabled) problems.push(`the Short wasn't saved as a 9:16 board with captions: ${JSON.stringify(short?.output)}`)
      else {
        const out = await page<string>(`document.querySelector("[data-board] [aria-label='Select smoke test.mp4']")?.click(); await sleep(200); return await exportSelected("full");`)
        for (let i = 0; i < 5; i++) await page(`key("z", { metaKey: true }); await sleep(300); return true;`)
        const after = savedProject(dir)?.project
        const back = after?.boards.find((x): x is VideoBoard => x.kind === "video" && x.name === "smoke test")
        if (!/^Exported/.test(out)) problems.push(`exporting with a picture clip, something on top and a sound: ${out}`)
        else if (!back || back.overlays.length !== 0 || back.sounds.length !== 0 || back.clips.some((c) => c.source === still.id) || after?.boards.some((x) => /^smoke test Short/.test(x.name))) problems.push(`undoing the five steps left ${back?.overlays.length} on top, ${back?.sounds.length} sounds, ${back?.clips.length} clips`)
        else done.push(`combined and transformed by hand: logo.png went in as a clip and on top, music.m4a as a sound, a stretch picked on the ruler was cut and another made a 9:16 Short with captions; it exported (${out.replace(/^Exported /, "")}) and five undos put it back`)
      }
    }

    // Point and ask: with the tool (C), a click on the video opens a box
    // there about the picture; on the timeline, a picked clip offers Ask jovio.
    if (problems.length === 0) {
      const pointed = await page<string>(POINT_CHECK)
      if (pointed.startsWith("ok")) done.push(pointed.slice(3))
      else problems.push(pointed)
    }

    // Elements move freely: with nothing selected, a press on a design's text
    // picks it and drags it, not the board.
    if (problems.length === 0) {
      const fm = await page<string>(FREE_MOVE_CHECK)
      if (fm.startsWith("ok")) done.push(fm.slice(3))
      else problems.push(fm)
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
      // And the two working views: a design with an element picked, and a
      // video with its dock; then the same two in the other theme.
      const views = [
        ["design", `const d = [...document.querySelectorAll("[data-design] [role=button]")].find((b) => b.getAttribute("aria-pressed") !== "true"); if (d) d.click(); await sleep(400); const l = document.querySelectorAll("[data-layer-path]")[1]; if (l) l.click(); await sleep(500); return true;`],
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
        if (!document.querySelector("[data-empty]") || !document.querySelector("[data-empty-timeline]")) return "the new project didn't open on an empty canvas with its timeline";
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
      else done.push("started in one step from the projects page (the recording and a brief made My launch video, with it in it); New video made a new project, current in the sidebar, on an empty canvas with its timeline; Settings changed the model to Sonnet; the new project was deleted from its sidebar menu, asked first, its folder gone (the folder opened as a project offered no Delete)")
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
      execFile(ffmpeg, ["-v", "error", "-ss", String(seconds), "-i", file, "-frames:v", "1", "-vf", `crop=${crop}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 1 << 24 }, (err, out) => (err ? reject(err) : resolve({ stdout: out }))),
    )
    return stdout
  }
  const [x, y] = await Promise.all([grab(a), grab(b)])
  let sum = 0
  const n = Math.min(x.length, y.length)
  for (let i = 0; i < n; i++) sum += Math.abs(x[i]! - y[i]!)
  return n ? sum / n : 0
}

// pngSize reads a PNG's size from its header.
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
  // enter goes inside a design board, as a double-click does.
  const enter = async (card) => { card.querySelector("[role=button]").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); await until(() => card.hasAttribute("data-inside"), 2000, "a double-click didn't go inside the design"); await sleep(150); };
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
  const words = () => [...document.querySelectorAll("[data-word]")];
  const bare = (s) => s.toLowerCase().replace(/[^a-z]/g, "");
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

// The timeline's clip tools: Split at the playhead (put in the middle
// first), or pick the first clip and Delete it.
const CLIP_TOOLS_CHECK = (what: "split" | "delete") => `
  key("Escape"); await sleep(80); key("Escape"); await sleep(80);
  document.querySelector("[data-board] [aria-label='Select smoke test.mp4']")?.click(); await sleep(300);
  const tl = document.querySelector("[data-timeline]");
  if (!tl) return "the video has no timeline";
  const menuAt = async (f, laneSel = "[data-video-lane]") => {
    document.querySelector("[data-timeline-menu]") && window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await sleep(60);
    const lane = document.querySelector("[data-timeline] " + laneSel);
    const r = lane.getBoundingClientRect();
    const x = r.left + r.width * f, y = r.top + r.height / 2;
    const el = document.elementFromPoint(x, y) || lane;
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
    return await until(() => document.querySelector("[data-timeline-menu]"), 2000, "right-clicking the timeline didn't open its menu");
  };
  const clips = () => document.querySelectorAll("[data-timeline] [data-clip]").length;
  const told = () => [...document.querySelectorAll("[data-toast] p")].pop()?.textContent ?? "";
  const n = clips();
  const menu = await menuAt(${what === "split" ? "0.5" : "0.1"});
  const item = menu.querySelector(${JSON.stringify(what === "split" ? "[data-split]" : "[data-delete-clip]")});
  if (!item) return "the timeline's menu doesn't offer " + ${JSON.stringify(what === "split" ? "Split here" : "Delete the clip")} + " (" + menu.textContent + ")";
  item.click();
  await until(() => clips() === n + ${what === "split" ? 1 : -1}, 4000, ${JSON.stringify(what === "split" ? "Split here didn't add a clip" : "Delete didn't take the clip off")} + " on the timeline (" + told() + ")");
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
  const clip = document.querySelector("[data-timeline] [data-clip='0']");
  clip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 10, clientX: clip.getBoundingClientRect().left + 10, clientY: clip.getBoundingClientRect().top + 10 }));
  const box2 = await until(() => document.querySelector("[data-point-ask]"), 2000, "").catch(() => null);
  if (!box2 || !/clip 1/.test(box2.textContent)) return "pointing at a clip on the timeline didn't open a box about it";
  box2.querySelector("[data-point-input]").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(150);
  key("v"); await sleep(150);
  // The playhead drags: grabbed on the video track, it follows the pointer.
  const lane = document.querySelector("[data-timeline] [data-video-lane]");
  const grabber = lane.querySelector("[data-playhead-grab]");
  if (!grabber) return "the playhead can't be grabbed on the video track";
  const lr = lane.getBoundingClientRect();
  const g = grabber.getBoundingClientRect();
  grabber.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 11, button: 0, clientX: g.left + g.width / 2, clientY: lr.top + 10 }));
  window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 11, clientX: lr.left + lr.width * 0.6, clientY: lr.top + 10 }));
  window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 11, clientX: lr.left + lr.width * 0.6, clientY: lr.top + 10 }));
  await sleep(250);
  const ph = lane.querySelector("[data-playhead]").getBoundingClientRect();
  if (Math.abs(ph.left + ph.width / 2 - (lr.left + lr.width * 0.6)) > 8) return "dragging the playhead didn't move it (it's at " + Math.round(ph.left - lr.left) + " of " + Math.round(lr.width) + ")";
  return "ok:pointed and asked: with the tool (C) a click on the video opened a box there (" + label + "), ready to type, and a click on a clip one about clip 1; the playhead dragged along the video track";
`

// Combining and transforming by hand, on the timeline.
const COMBINE_CHECK = `
  key("Escape"); await sleep(80); key("Escape"); await sleep(80);
  const sel = document.querySelector("[data-board] [aria-label='Select smoke test.mp4']");
  if (!sel) return "no video board to combine into";
  sel.click(); await sleep(300);
  const tl = document.querySelector("[data-timeline]");
  if (!tl) return "the video has no timeline";
  const menuAt = async (f, laneSel = "[data-video-lane]") => {
    document.querySelector("[data-timeline-menu]") && window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await sleep(60);
    const lane = document.querySelector("[data-timeline] " + laneSel);
    const r = lane.getBoundingClientRect();
    const x = r.left + r.width * f, y = r.top + r.height / 2;
    const el = document.elementFromPoint(x, y) || lane;
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
    return await until(() => document.querySelector("[data-timeline-menu]"), 2000, "right-clicking the timeline didn't open its menu");
  };
  const clips = () => document.querySelectorAll("[data-timeline] [data-clip]").length;
  const told = () => [...document.querySelectorAll("[data-toast] p")].pop()?.textContent ?? "";
  const pickFrom = async (f, how, item) => {
    const menu = await menuAt(f);
    const open = menu.querySelector("[data-menu-add=" + how + "]");
    if (!open) return "the timeline's menu doesn't offer to add " + how;
    open.click();
    const it = await until(() => document.querySelector("[data-timeline-menu] [data-add=" + how + "] [data-add-item='" + item + "']"), 2000, "").catch(() => null);
    if (!it) return "adding " + how + " didn't offer " + item + " (" + [...document.querySelectorAll("[data-timeline-menu] [data-add-item]")].map((x) => x.dataset.addItem).join(", ") + ")";
    it.click();
    return "ok";
  };
  if (document.querySelector("[data-timeline] [data-top-lane]") || document.querySelector("[data-timeline] [data-sound-lane]")) return "the timeline shows empty rows for what's on top and sounds";
  const n = clips();
  let r = await pickFrom(0.5, "clip", "logo.png"); if (r !== "ok") return r;
  // In the middle of a clip, it splits it: one or two more clips.
  await until(() => clips() > n, 45000, "the picture didn't go in as a clip (" + told() + ")");
  r = await pickFrom(0.3, "top", "logo.png"); if (r !== "ok") return r;
  await until(() => document.querySelector("[data-timeline] [data-overlay-chip]"), 45000, "the picture didn't go on top (" + told() + ")");
  if (!(await until(() => document.querySelector("[data-board] video[data-overlay]"), 3000, "").catch(() => null))) return "the stage doesn't show what's on top";
  r = await pickFrom(0.3, "sound", "music.m4a"); if (r !== "ok") return r;
  await until(() => document.querySelector("[data-timeline] [data-sound-chip]"), 15000, "the sound didn't go in (" + told() + ")");
  const ruler = tl.querySelector("[role=slider][aria-label=Timeline]");
  const pick = (a, b) => {
    const rr = ruler.getBoundingClientRect();
    const at = (f) => rr.left + rr.width * f;
    const ev = (type, f) => ruler.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, clientX: at(f), clientY: rr.top + 4 }));
    ev("pointerdown", a); ev("pointermove", (a + b) / 2); ev("pointermove", b); ev("pointerup", b);
  };
  const boardEl = () => document.querySelector("[aria-label='Select smoke test.mp4']").closest("[data-board]");
  const d0 = Number(boardEl().dataset.duration);
  pick(0.7, 0.85);
  let menu = await menuAt(0.77);
  const cut = menu.querySelector("[data-range-cut]");
  if (!cut) return "right-clicking a picked stretch didn't offer Cut it (" + menu.textContent + ")";
  cut.click();
  await until(() => Number(boardEl().dataset.duration) < d0 - 300, 4000, "Cut it didn't take the stretch out (" + told() + ")");
  const boards = document.querySelectorAll("[data-board]").length;
  pick(0.1, 0.5);
  menu = await menuAt(0.3);
  const short = menu.querySelector("[data-range-short]");
  if (!short) return "a picked stretch's menu didn't offer Make a Short of it";
  short.click();
  await until(() => document.querySelectorAll("[data-board]").length === boards + 1, 5000, "Make a Short didn't make a board (" + told() + ")");
  return "ok";
`

// The library rail: looks (the creator's own among them), then a transition.
const LIBRARY_CHECK = `
  key("Escape"); await sleep(80); key("Escape"); await sleep(80);
  const sel = document.querySelector("[data-board] [aria-label='Select smoke test.mp4']");
  if (!sel) return "no video board with effects";
  sel.click(); await sleep(250);
  // No library to pick from by hand (jove puts them on); the creator's own
  // look is in the library it knows.
  if (document.querySelector("[role=toolbar][aria-label=Library]")) return "the effects library is still in the window";
  const lib = await window.eyeoh.effects();
  if (!lib.some((e) => e.slug === "sunset" && e.origin === "library")) return "the creator's own look isn't in the library jove knows (" + lib.map((e) => e.slug).join(", ") + ")";
  await until(() => document.querySelector("[data-applied-effect=noir]"), 4000, "the look jove put on didn't show on the timeline");
  await until(() => document.querySelector("[data-applied-effect=dip-black]"), 4000, "the transition jove put on didn't show on the timeline");
  return "ok";
`

// A design drags whole; inside it (a double-click), its text moves alone.
const FREE_MOVE_CHECK = `
  key("Escape"); await sleep(80); key("Escape"); await sleep(80); key("Escape"); await sleep(150);
  const card = [...document.querySelectorAll("[data-design]")].find((c) => { const d = c.querySelector("iframe")?.contentDocument; return d && [...d.body.querySelectorAll("h1, h2, p")].some((t) => !t.closest("eyeoh-component") && t.getBoundingClientRect().width > 0); });
  if (!card) return "ok: (no design with free text to drag)";
  card.querySelector("[role=button]").click(); await sleep(150);
  await enter(card);
  const frame = card.querySelector("iframe");
  const texts = [...frame.contentDocument.body.querySelectorAll("h1, h2, p")].filter((t) => !t.closest("eyeoh-component") && t.getBoundingClientRect().width > 0);
  const el = texts[0], other = texts[1];
  const r = el.getBoundingClientRect();
  const otherBefore = other ? other.getBoundingClientRect().left : 0;
  const at = (dx) => ({ bubbles: true, pointerId: 3, button: 0, buttons: 1, altKey: true, clientX: r.left + 5 + dx, clientY: r.top + 5 }); // alt: no snapping
  el.dispatchEvent(new PointerEvent("pointerdown", at(0)));
  el.dispatchEvent(new PointerEvent("pointermove", at(30)));
  el.dispatchEvent(new PointerEvent("pointermove", at(60)));
  el.dispatchEvent(new PointerEvent("pointerup", at(60)));
  await sleep(400);
  const now = [...frame.contentDocument.body.querySelectorAll("h1, h2, p")].find((t) => t.textContent === el.textContent);
  const moved = now ? Math.round(now.getBoundingClientRect().left - r.left) : 0;
  const otherNow = other ? [...frame.contentDocument.body.querySelectorAll("h1, h2, p")].find((t) => t.textContent === other.textContent) : null;
  if (Math.abs(moved - 60) > 3) return "inside the design, dragging the text moved it " + moved + " px, not 60";
  if (otherNow && Math.abs(otherNow.getBoundingClientRect().left - otherBefore) > 1) return "dragging the text moved the text beside it too";
  key("z", { metaKey: true }); await sleep(300);
  key("Escape"); await sleep(100); key("Escape"); await sleep(100);
  return "ok:inside a design, its text dragged 60 px on its own (the text beside it stayed)";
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
  // An empty project opens on the canvas, with the timeline under it, and
  // jove's box asks what we're making (the brief).
  await until(() => document.querySelector("[data-empty]") && document.querySelector("[data-empty-timeline]"), 5000, "").catch(() => null);
  const home = !!document.querySelector("[data-empty]") && !!document.querySelector("[data-empty-timeline]") && !document.querySelector("[data-project-home]");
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
  // The timeline's filmstrip: each shot's frame, repeated across it.
  const shotButtons = [...document.querySelectorAll("[data-shot]")];
  await until(() => shotButtons.every((s) => s.querySelector("img")?.complete), 10000, "the shot frames didn't load");
  const frames = new Set(shotButtons.filter((s) => s.querySelector("img").naturalWidth > 0).map((s) => s.dataset.shot)).size;
  const details = document.querySelector("section[aria-label='smoke test.mp4']")?.textContent ?? "";
  const tEl = await until(() => document.querySelector("[data-transcript]"), 5000, "the dock showed no transcript state");
  const transcript = tEl.dataset.transcript;
  let text = "", litWord = "";
  if (transcript === "done") {
    text = words().map((w) => w.textContent).join(" ").trim();
    tEl.querySelector("button[aria-label^='Play from']").click();
    await sleep(120);
    video.currentTime = video.currentTime + 0.05;
    litWord = await until(() => { const s = words().find((x) => x.className.includes("inset")); return s ? s.textContent : ""; }, 3000, "no word lit up (clock " + document.querySelector("[aria-label^='At ']")?.getAttribute("aria-label") + ", active video at " + board().querySelector("video[data-active]")?.currentTime + ", the first is " + (board().querySelector("video[data-active]") === video ? "" : "not ") + "active)");
  }
  return { pass, board: true, imported, proxy, duration: dur, shots: new Set(shotButtons.map((s) => s.dataset.shot)).size, frames, details, transcript, text, litWord };
`

// Drag from the first of the words to the last, then press ⌫.
const CUT_CHECK = `
  const want = ${JSON.stringify(CUT_WORDS)};
  const ws = words();
  const start = ws.findIndex((w, i) => want.every((x, k) => ws[i + k] && bare(ws[i + k].textContent) === x));
  if (start < 0) throw new Error("couldn't find " + want.join(" ") + " in the script");
  const first = ws[start], last = ws[start + want.length - 1];
  first.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  last.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  const bar = await until(() => document.querySelector("[data-selection]"), 3000, "dragging didn't select the words");
  const selection = bar.dataset.selection;
  const before = duration();
  key("Backspace");
  await until(() => duration() < before - 100, 5000, "⌫ didn't cut the words");
  await until(() => !document.querySelector("[data-selection]"), 3000, "the selection stayed after cutting");
  const struck = words().filter((w) => w.hasAttribute("data-cut")).map((w) => w.textContent).join(" ");
  return { selection, duration: duration(), struck };
`

// Click the second word to play from it, press space, and note where the
// recording is on every frame until playing has gone past the cut.
const PLAY_CHECK = `
  const ws = words();
  ws[1].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  await sleep(150);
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

// Turn captions on, play from the second word, and read what the stage drew.
const CAPTIONS_CHECK = `
  const button = document.querySelector("button[aria-label=Captions]");
  if (!button || button.disabled) throw new Error("the Captions button is " + (button ? "off" : "missing"));
  button.click();
  await until(() => button.getAttribute("aria-pressed") === "true", 5000, "captions didn't turn on");
  const canvas = await until(() => board().querySelector("canvas[data-captions]"), 3000, "the stage has no captions");
  const ws = words();
  ws[1].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  const showing = await until(() => canvas.dataset.showing, 3000, "the stage drew no caption at the second word");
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
  const struck = words().filter((w) => w.hasAttribute("data-cut")).map((w) => w.textContent).join(" ");
  return { reply, detail, struck, duration: duration() };
`

// Make a thumbnail from the tool rail, export it, remove it, undo.
const DESIGN_CHECK = `
  document.querySelector("button[aria-label='New board']").click();
  (await until(() => document.querySelector("[role=menu] [data-size=thumbnail]"), 3000, "the New board menu didn't open")).click();
  const design = await until(() => document.querySelector("[data-design]"), 5000, "no design board appeared");
  const frame = design.querySelector("iframe");
  const srcdoc = frame ? frame.getAttribute("srcdoc") : "";
  const entry = await exportSelected("png");
  const id = design.dataset.design;
  key("Backspace");
  const removed = !!(await until(() => !document.querySelector("[data-design='" + id + "']") && "gone", 5000, "⌫ didn't remove the design"));
  key("z", { metaKey: true });
  const back = !!(await until(() => document.querySelector("[data-design='" + id + "']"), 5000, "⌘Z didn't bring the design back"));
  return { srcdoc, entry, removed, back };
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

// Export the video, zoom on a click with the zoom tool, export again; make a
// 9:16 version, drag its crop, export it at 720p.
const VERSION_CHECK = `
  const original = document.querySelector("[data-board]");
  original.querySelector("button[aria-label^='Select']").click();
  await sleep(100);
  const before = await exportSelected("full");
  // A zoom from the start, three quarters across and a quarter down: through
  // the registry's add_zoom (the agent's tool), then undone and redone so the
  // window shows it as an edit of its own.
  const boardId = original.dataset.board;
  await window.eyeoh.runBoardTool(boardId, "add_zoom", { at_ms: 10, duration_ms: 1500, x: 0.75, y: 0.25, scale: 2 });
  key("z", { metaKey: true }); await sleep(300);
  key("z", { metaKey: true, shiftKey: true }); await sleep(300);
  const zoom = (await until(() => document.querySelector("[data-zoom]"), 5000, "add_zoom's zoom didn't show")).dataset.zoom;
  original.querySelector("button[aria-label^='Select']").click(); await sleep(100);
  const after = await exportSelected("full");

  const boardsBefore = new Set([...document.querySelectorAll("[data-board]")].map((b) => b.dataset.board));
  window.__boardsBefore = [...document.querySelectorAll("[data-board] [data-label] span:first-child")].map((x) => x.textContent).join(", ");
  document.querySelector("button[aria-label='New board']").click();
  (await until(() => document.querySelector("[role=menu] [data-aspect='9:16']"), 3000, "the menu has no 9:16 version")).click();
  const vertical = await until(() => [...document.querySelectorAll("[data-board]")].find((b) => b.dataset.board && !boardsBefore.has(b.dataset.board)), 5000, "no 9:16 board appeared");
  await sleep(200);
  const box = vertical.querySelector("[data-stage]");
  const tall = box.clientHeight > box.clientWidth * 1.5 ? true : box.clientWidth + "×" + box.clientHeight + " " + vertical.dataset.board + " " + vertical.querySelector("button[aria-label^='Select']").getAttribute("style");
  // Crop (under the video) goes inside: a drag moves the picture in its crop.
  const crop = await until(() => vertical.querySelector("[data-crop]"), 3000, "the 9:16 version's player has no Crop");
  crop.click(); await sleep(200);
  const vr = box.getBoundingClientRect();
  const at = (dx) => ({ bubbles: true, pointerId: 1, clientX: vr.left + vr.width / 2 + dx, clientY: vr.top + vr.height / 2 });
  box.dispatchEvent(new PointerEvent("pointerdown", at(0)));
  box.dispatchEvent(new PointerEvent("pointermove", at(30)));
  box.dispatchEvent(new PointerEvent("pointermove", at(60)));
  box.dispatchEvent(new PointerEvent("pointerup", at(60)));
  box.dispatchEvent(new MouseEvent("click", at(60)));
  await sleep(300);
  key("Escape"); await sleep(200);
  const version = await exportSelected("720p");
  // Out of Crop, a drag on the picture moves the whole video.
  const place = () => { const st = vertical.style; return parseFloat(st.left) / parseFloat(st.width); };
  const p0 = place();
  const vr2 = box.getBoundingClientRect();
  const at2 = (dx) => ({ bubbles: true, pointerId: 2, button: 0, clientX: vr2.left + vr2.width / 2 + dx, clientY: vr2.top + vr2.height / 2 });
  box.dispatchEvent(new PointerEvent("pointerdown", at2(0)));
  window.dispatchEvent(new PointerEvent("pointermove", at2(40)));
  window.dispatchEvent(new PointerEvent("pointermove", at2(80)));
  window.dispatchEvent(new PointerEvent("pointerup", at2(80)));
  await sleep(500);
  const movedWhole = Math.abs(place() - p0) > 0.05;
  key("z", { metaKey: true }); await sleep(300);
  return { before, after, zoom, version, drag: true, tall, movedWhole };
`

// Work on a new thumbnail by hand, in its frame, the way a person would.
const HAND_DESIGN_CHECK = `
  document.querySelector("button[aria-label='New board']").click();
  (await until(() => document.querySelector("[role=menu] [data-size=thumbnail]"), 3000, "the New board menu didn't open")).click();
  const before = new Set([...document.querySelectorAll("[data-design]")].map((d) => d.dataset.design));
  const card = await until(() => [...document.querySelectorAll("[data-design]")].find((d) => !before.has(d.dataset.design) || d.querySelector("[aria-pressed=true]")), 5000, "no new design board");
  const name = card.querySelector("span").textContent;
  const frame = card.querySelector("iframe");
  const doc = await until(() => frame.contentDocument && frame.contentDocument.querySelector("h1") && frame.contentDocument, 5000, "the design's frame didn't load");
  await enter(card);
  // pointer presses, moves or lets go at an offset from where the element
  // was when pressed, as a hand dragging it would.
  let origin = null;
  const pointer = (type, el, dx = 0, dy = 0) => { if (type === "pointerdown") { const r = el.getBoundingClientRect(); origin = { x: r.left + 10, y: r.top + 10 }; } el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: origin.x + dx, clientY: origin.y + dy, altKey: true })); }; // alt: exact moves, no snapping
  const saved = (text) => until(() => document.querySelector("[data-inspector]") && !document.querySelector("[data-saving]") && frame.contentDocument.body.innerHTML.includes(text) && true, 3000, "the change didn't show");
  // Select and move the title.
  let h1 = doc.querySelector("h1");
  pointer("pointerdown", h1); pointer("pointermove", h1, 20, 10); pointer("pointermove", h1, 40, 20); pointer("pointerup", h1, 40, 20);
  const outline = !!(await until(() => card.querySelector("[data-outline=sel]"), 3000, "no outline"));
  const layer = !!(await until(() => document.querySelector("[data-layer-path][aria-selected=true]"), 3000, "the layers list didn't follow"));
  await sleep(300);
  // Retype it.
  h1 = doc.querySelector("h1");
  h1.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  await until(() => h1.getAttribute("contenteditable") === "true", 2000, "double-clicking didn't start editing");
  h1.textContent = "Hello jove";
  h1.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await sleep(300);
  // Restyle it from the properties panel.
  const font = await until(() => document.querySelector("select[aria-label=Font]"), 3000, "no properties panel");
  const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
  setValue.call(font, "Fraunces");
  font.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(300);
  // Delete the subtitle from the layers list.
  const sub = [...document.querySelectorAll("[data-layer-path]")].find((b) => b.textContent.includes("A line about it"));
  if (sub) { sub.click(); await sleep(100); key("Backspace"); }
  await sleep(300);
  // Place an image, through the same path a drop takes.
  const img = await window.eyeoh.importImage(__IMAGE__);
  const imageResult = img.url + " " + img.width + "×" + img.height;
  // jove's editor puts it in; here, as a person can't drop a file from a script, put it in the frame the same way and save.
  const el = doc.createElement("img"); el.setAttribute("src", img.url); el.setAttribute("style", "position:absolute;left:40px;top:40px;width:200px;height:100px");
  doc.body.appendChild(el);
  pointer("pointerdown", el); pointer("pointermove", el, 3, 3); pointer("pointerup", el, 3, 3);
  await sleep(300);
  const exported = await exportSelected("png2x");
  // Duplicate, then undo.
  const count = () => [...document.querySelectorAll("[data-design]")].filter((d) => d.querySelector("span").textContent.startsWith(name + " copy")).length;
  // Let go of the element first: with one selected, ⌘D duplicates it instead.
  key("Escape");
  await sleep(100);
  key("d", { metaKey: true });
  await until(() => count() === 1, 3000, "⌘D didn't duplicate the design");
  const copies = count();
  key("z", { metaKey: true });
  await until(() => count() === 0, 3000, "⌘Z didn't take the copy back");
  return { name, outline, layer, exported, copies, afterUndo: count(), image: imageResult };
`

// The tools and layout controls, by hand, on the thumbnail from step 9.
const TOOLS_CHECK = `
  const card = [...document.querySelectorAll("[data-design]")].find((d) => /Hello jove/.test(d.querySelector("iframe").contentDocument.body.innerHTML));
  card.querySelector("[role=button]").click();
  await sleep(200);
  const frame = card.querySelector("iframe");
  const doc = frame.contentDocument;
  const at = (type, el, x, y, mods = {}) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x, clientY: y, ...mods }));
  const tool = async (name) => { document.querySelector("button[aria-label=" + name + "]").click(); await sleep(120); };
  // Text tool: click, type, Enter.
  await tool("Text");
  at("pointerdown", doc.body, 300, 200);
  const p = await until(() => doc.querySelector("[data-eyeoh-editing]"), 2000, "the text tool didn't start a text box");
  p.textContent = "New line";
  p.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await sleep(300);
  // Drag the text so its centre comes 2 px short of the middle: it snaps.
  const text = [...doc.querySelectorAll("p")].find((x) => x.textContent === "New line");
  const tr = text.getBoundingClientRect();
  const dx = 640 - 2 - (tr.left + tr.width / 2);
  at("pointerdown", text, tr.left + 5, tr.top + 5); at("pointermove", text, tr.left + 5 + dx / 2, tr.top + 5); at("pointermove", text, tr.left + 5 + dx, tr.top + 5);
  const guide = !!(await until(() => card.querySelector("[data-guide=x]"), 1000, "no guide").catch(() => null));
  at("pointerup", text, tr.left + 5 + dx, tr.top + 5);
  await sleep(300);
  const nr = text.getBoundingClientRect();
  const snapped = nr.left + nr.width / 2;
  return { snapped, guide };
`

// Then a box to work on, placed by jove between the two parts (so it
// doesn't give the text something else to snap to).
const TOOLS_BOX_CHECK = `
  const card = [...document.querySelectorAll("[data-design]")].find((d) => /Hello jove/.test(d.querySelector("iframe").contentDocument.body.innerHTML));
  card.querySelector("[role=button]").click();
  await sleep(200);
  const frame = card.querySelector("iframe");
  const doc = frame.contentDocument;
  const at = (type, el, x, y, mods = {}) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x, clientY: y, ...mods }));
  // A box to work on: the callout jove placed. Picked from the layers.
  const shapeEl = () => frame.contentDocument.querySelector("eyeoh-component[data-component=callout]");
  const shape = await until(shapeEl, 3000, "the placed callout isn't on the design");
  if (!document.querySelector("[data-layers]")) document.querySelector("[data-layers-button]").click();
  const row = await until(() => [...document.querySelectorAll("[data-layer-path]")].find((r) => /callout/i.test(r.textContent)), 2000, "the layers don't list the callout");
  row.click();
  await sleep(300);
  if (document.querySelector("[data-layers]")) document.querySelector("[data-layers-button]").click();
  // Resize it from its bottom-right handle: 100 design pixels wider.
  const handle = await until(() => card.querySelector("[data-handle=se]"), 2000, "no resize handles");
  const scale = card.querySelector("[role=button]").clientWidth / 1280;
  const hr = handle.getBoundingClientRect();
  const hx = hr.left + hr.width / 2, hy = hr.top + hr.height / 2;
  at("pointerdown", handle, hx, hy); at("pointermove", handle, hx + 100 * scale, hy); at("pointerup", handle, hx + 100 * scale, hy);
  await sleep(300);
  // Align the shape to the board's right, then send it back.
  at("pointerdown", shape, shape.getBoundingClientRect().left + 5, shape.getBoundingClientRect().top + 5); at("pointerup", shape, shape.getBoundingClientRect().left + 5, shape.getBoundingClientRect().top + 5);
  await sleep(150);
  [...document.querySelectorAll("button[aria-label^='Align to the board']")].find((b) => b.getAttribute("aria-label").endsWith("right")).click();
  await sleep(300);
  const right = shape.getBoundingClientRect().right;
  const index = () => Array.prototype.indexOf.call(doc.body.children, shapeEl());
  const before = index();
  [...document.querySelectorAll("[data-properties] button")].find((b) => b.textContent.trim() === "Back").click();
  await sleep(300);
  const after = index();
  // Duplicate with ⌘D, copy and paste with ⌘C and ⌘V.
  key("d", { metaKey: true }); await sleep(300);
  key("c", { metaKey: true }); key("v", { metaKey: true }); await sleep(300);
  const shapes = frame.contentDocument.querySelectorAll("eyeoh-component[data-component=callout]").length;
  // The board itself: let go of the element, rename, recolour, resize.
  key("Escape"); await sleep(200);
  const panel = await until(() => document.querySelector("[data-board-panel]"), 2000, "the board panel didn't show");
  const set = (el, value, proto = HTMLInputElement) => { Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, value); el.dispatchEvent(new Event(proto === HTMLSelectElement ? "change" : "input", { bubbles: true })); };
  const nameInput = panel.querySelector("input[aria-label='Board name']");
  set(nameInput, "cover"); nameInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); // React's onBlur
  await sleep(300);
  // The panel is drawn again after a rename: look it up afresh.
  const bg = await until(() => document.querySelector("[data-board-panel] input[aria-label=Background]"), 2000, "no background control");
  set(bg, "#2b6cb0");
  await sleep(300);
  set(document.querySelector("[data-board-panel] select[aria-label='Board size']"), "post", HTMLSelectElement);
  await sleep(400);
  const widthShown = document.querySelector("[data-board-panel] input[aria-label='Board width']").value;
  return { right, shapeIndex: [before, after], shapes, name: card.querySelector("span").textContent, widthShown };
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
  // An empty page says how to start, with no design sizes on it; a design
  // comes from the New board menu.
  const emptyPage = !document.querySelector("[data-board]") && !document.querySelector("[data-design]") && !!document.querySelector("[data-empty]") && !document.querySelector("[data-project-home]") && !document.querySelector("[data-empty] [data-new-design]");
  document.querySelector("button[aria-label='New board']").click();
  (await until(() => document.querySelector("[role=menu] [data-size=post]"), 3000, "the New board menu didn't open")).click();
  await until(() => document.querySelector("[data-design]"), 3000, "New board's Post didn't make a design");
  (await open()).querySelector("[data-page=p1]").click();
  await until(() => pageName() === first, 3000, "couldn't switch back");
  await sleep(200);
  // Move the cover design to the new page.
  const cover = [...document.querySelectorAll("[data-design]")].find((d) => d.querySelector("span").textContent === "cover");
  cover.querySelector("[role=button]").click();
  await sleep(150);
  const target = (await open()).querySelector("[data-move-to]");
  const to = target.dataset.moveTo;
  target.click();
  await sleep(300);
  const goneHere = ![...document.querySelectorAll("[data-design]")].some((d) => d.querySelector("span").textContent === "cover");
  (await open()).querySelector("[data-page=" + to + "]").click();
  await sleep(300);
  const moved = goneHere && [...document.querySelectorAll("[data-design]")].some((d) => d.querySelector("span").textContent === "cover");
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
  const back = [...document.querySelectorAll("[data-design]")].some((d) => d.querySelector("span").textContent === "cover");
  key("Escape"); key("z", { metaKey: true });
  await sleep(400);
  const pagesNow = [...(await open()).querySelectorAll("[data-page]")].map((x) => x.textContent);
  const undone = pagesNow.some((t) => t.includes("Covers")) && !document.querySelector("[data-inspector]"); // and the cover, gone back to its page, isn't still selected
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
  await enter(card);
  const inside = card.hasAttribute("data-inside");
  key("Escape"); await sleep(150);
  const out = !card.hasAttribute("data-inside") && !!card.querySelector("[aria-pressed=true]");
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
  return { id, moved, undone, panned, zoomed, inside, out, designChips, atBottom, freeChips, canAsk, pill, chooser };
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

// Inside a design, pick its title and ask for it bigger.
const AI_CHIP_CHECK = `
  key("Escape"); key("Escape"); key("Escape"); await sleep(150);
  const card = [...document.querySelectorAll("[data-design]")].find((d) => d.querySelector("iframe").contentDocument?.querySelector("h1"));
  if (!card) throw new Error("no design with a title to ask about");
  card.querySelector("[role=button]").click(); await sleep(150);
  await enter(card);
  const frame = card.querySelector("iframe");
  const size = () => parseFloat(frame.contentWindow.getComputedStyle(frame.contentDocument.querySelector("h1")).fontSize);
  const titleText = frame.contentDocument.querySelector("h1").textContent.replace(/\\s+/g, " ").trim().slice(0, 32);
  const layer = [...document.querySelectorAll("[data-layer-path]")].find((b) => b.textContent.trim() === titleText);
  if (!layer) throw new Error("the title isn't in the layers list");
  layer.click(); await sleep(200);
  const before = size();
  const box = document.querySelector("#ask");
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  set.call(box, "Make this text bigger and bolder."); box.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(50);
  document.querySelector("button[aria-label=Send]").click();
  await until(() => document.querySelector("[data-working]"), 3000, "the AI didn't start");
  await until(() => !document.querySelector("[data-working]"), 120000, "the AI didn't answer");
  await sleep(500);
  const lastEntry = [...document.querySelectorAll("[data-entry=eyeoh]")].pop();
  const said = (lastEntry?.querySelector("p")?.textContent ?? "") + " / " + (lastEntry?.querySelector("[data-detail]")?.textContent ?? "");
  const toast = [...document.querySelectorAll("[data-toast] p")].pop()?.textContent ?? "";
  return { before, after: size(), said: said.slice(0, 200), toast: toast.slice(0, 160), picked: document.querySelector("[data-layer-path][aria-selected=true]")?.textContent ?? "none" };
`

const LAYER_CHECK = `
  key("Escape"); key("Escape"); key("Escape"); await sleep(150);
  board().querySelector("[aria-label^=Select]").click(); await sleep(300);
  const chip = !!(await until(() => document.querySelector("[data-timeline] [role=list][aria-label=Layers] [data-layer]") && "yes", 4000, "").catch(() => null));
  if (!chip) return { chip, editor: false };
  // The Layers panel lists what's on the video.
  const lb = document.querySelector("[data-layers-button]");
  if (!document.querySelector("[data-video-layers]")) lb.click();
  const vpanel = await until(() => document.querySelector("[data-video-layers]"), 2000, "").catch(() => null);
  const panel = !vpanel ? "the Layers panel didn't open for the video" : /Lower third/.test(vpanel.textContent) ? "ok" : "the video's Layers panel doesn't list the lower third: " + vpanel.textContent.slice(0, 120);
  if (vpanel) lb.click();
  await sleep(100);
  const last = [...document.querySelectorAll("[role=list][aria-label=Layers] [data-layer]")].pop();
  last.click();
  const editor = !!(await until(() => document.querySelector("[data-layer-editor]"), 2000, "").catch(() => null));
  if (!editor) return { chip, editor, panel };
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  const name = document.querySelector("[data-layer-editor] [data-field=name]");
  set.call(name, "Grace"); name.dispatchEvent(new Event("input", { bubbles: true })); name.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await sleep(500);
  const len = await until(() => document.querySelector("[data-layer-editor] [data-time=durationMs]"), 2000, "no length field");
  set.call(len, "2"); len.dispatchEvent(new Event("input", { bubbles: true })); len.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await sleep(500);
  return { chip, editor, panel };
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

const SOUND_CHECK = `
  key("Escape"); key("Escape"); key("Escape"); await sleep(150);
  board().querySelector("[aria-label^=Select]").click(); await sleep(300);
  const soundButton = await until(() => document.querySelector("button[aria-label=Sound]"), 3000, "").catch(() => null);
  if (!soundButton) throw new Error("no Sound button under the video: " + (board().querySelector("[aria-label^=Select][aria-pressed=true]") ? "it's selected" : "it isn't selected") + ", the " + (document.querySelector("[data-view=canvas][aria-pressed=true]") ? "canvas" : "media") + " is showing, " + document.querySelectorAll("[data-board]").length + " boards");
  soundButton.click();
  const panel = !!(await until(() => document.querySelector("[data-sound]"), 2000, "").catch(() => null));
  const choose = async (label, value) => {
    const sel = await until(() => document.querySelector("[data-sound] select[aria-label='" + label + "']"), 3000, "no " + label + " control");
    await until(() => [...sel.options].some((o) => o.value === value), 5000, label + " doesn't offer " + value);
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
    set.call(sel, value); sel.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(400);
  };
  await choose("Music", "music.m4a");
  await choose("Fade in", "1000");
  key("Escape"); await sleep(100);
  return { panel };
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

const COMPONENT_CHECK = `
  key("Escape"); key("Escape"); key("Escape"); await sleep(150);
  const card = document.querySelector("[data-design]");
  card.querySelector("[role=button]").click(); await sleep(150);
  const frame = card.querySelector("iframe");
  const comp = await until(() => frame.contentDocument.querySelector("eyeoh-component[data-component=thumbnail]"), 3000, "no thumbnail component on the design");
  const inserted = !!comp;
  if (!document.querySelector("[data-layers]")) document.querySelector("[data-layers-button]").click();
  (await until(() => [...document.querySelectorAll("[data-layer-path]")].find((r) => /^Thumbnail/.test(r.textContent.trim())), 2000, "the layers don't list the thumbnail")).click();
  await sleep(200);
  await until(() => document.querySelector("[data-inspector] [data-field=headline]"), 3000, "the inspector didn't show the component's fields");
  const fields = [...document.querySelectorAll("[data-inspector] [data-field]")].map((f) => f.dataset.field);
  const headline = document.querySelector("[data-inspector] [data-field=headline]");
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  set.call(headline, "Hand made"); headline.dispatchEvent(new Event("input", { bubbles: true }));
  headline.dispatchEvent(new FocusEvent("blur", { bubbles: false })); headline.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  const changed = !!(await until(() => frame.contentDocument.body.innerHTML.includes("Hand made") && !document.querySelector("[data-saving]") && "yes", 3000, "").catch(() => null));
  await sleep(400);
  const layer = [...document.querySelectorAll("[data-layer-path][aria-selected=true]")].map((b) => b.textContent.trim())[0] ?? "";
  key("Escape"); key("Escape"); await sleep(100);
  return { inserted, fields, changed, layer };
`

// Nothing selected: ask for something new.
const AI_NOTHING_CHECK = `
  // Let go of everything: a click on empty canvas.
  const vp = document.querySelector("[data-canvas-viewport]");
  vp.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 6, clientY: 6 }));
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, clientX: 6, clientY: 6 }));
  await sleep(150);
  if (document.querySelector("[data-inspector], section[aria-label$='.mp4']")) throw new Error("clicking empty canvas didn't let go of the board");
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
