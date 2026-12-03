// jove's main process: the window, the eyeoh: and eyeoh-media: protocols,
// file dialogs, and the worker that does heavy work. The UI reaches all of it
// only through window.eyeoh (preload.ts), and every call is checked here.
import { app, BrowserWindow, dialog, ipcMain, nativeImage, net, protocol, safeStorage, shell, type IpcMainInvokeEvent, type OpenDialogOptions } from "electron"
import Anthropic from "@anthropic-ai/sdk"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { BIN_DIR_ENV, binPath } from "../shared/bins"
import { boardCaptionLines } from "../shared/captions"
import { blends } from "../shared/transitions"
import { chaptersFor, chaptersText, srtFor } from "../shared/extras"
import { findTool } from "../worker/analyzers/tools"
import { execFile } from "node:child_process"
import { targetFor } from "../shared/targets"
import { ffmpegForCss } from "../shared/css-filter"
import { lookDrift, LOOK_DRIFT_MAX } from "./compare"
import { atBoardTime, Edit, wordsRange } from "../shared/edit"
import type { AnalyzerChoices } from "../shared/lanes"
import { cleanProps, componentKind, componentMarkup, DEFAULT_BRAND, findComponents, newComponentId, parseBrand, registerComponents, updateComponent } from "../shared/components"
import { BUILT_IN_RECIPES } from "../shared/recipes"
import { IPC, type Channel, type Engine, type RecentProject, type AiStatus, type AskResult, type AssetEntry, type EditResult, type Exported, type ImportedImage, type ImportedVideo, type LayerOp, type OpenedVideo, type OpenResult, type ProbeResult, type ProjectInfo, type ProjectState, type RecordingState, type ToolsOverview, type PointedAt, type ProductionPlan, type Settings } from "../shared/ipc"
import { fontFaces, fontsUsed } from "../shared/fonts"
import { layerDocument } from "../shared/layer-doc"
import { createHash } from "node:crypto"
import { cleanHtml } from "../shared/layer-doc"
import { DESIGN_EXPORTS, encodeFor, EXPORT_PRESETS, type DesignExport, type Encode, type ExportPreset, fitPicture } from "../shared/presets"
import { ASPECTS, boardDurationMs, DESIGN_SIZES, PIECE_KINDS, PIECE_STATUSES, type Aspect, type Board, type DesignSize, type Page, type Piece, type PieceKind, type PieceStatus, type Source, type VideoBoard } from "../shared/project"
import type { VideoIndex } from "../shared/media-index"
import { checkpointsOf, rewind, type TaskCheckpoints } from "./checkpoints"
import { McpHub } from "./mcp"
import { RECORDING_TOOLS, runBoardTool, SOUND_TOOLS, type ToolEnv } from "../shared/tools"
import { BUILT_IN_EFFECTS, effectFile, exportChain, placeEffect, type EffectDef } from "../shared/library"
import { Assistant, DEFAULT_MODEL, openRouter, toolList, type Recording, type SavedConversation } from "./ai"
import { findClaude } from "./claude-code"
import { VIDEO_EXTENSIONS, projectFolderIn, videoFilesIn } from "./args"
import { Access, MEDIA_SCHEME, mediaURL, serveMedia } from "./media"
import { EYEOH_DIR, folderName, NOTES_TEMPLATE, notesEmpty, ProjectStore, readEffectDir } from "./projects"
import { checkBoard, type CheckEnv } from "./checks"
import { findPlugins, pluginAnalyzers, pluginComponents, pluginEffects, pluginRecipes, type Plugin } from "./plugins"
import type { Finding } from "../shared/checks"
import { keepSpan } from "../shared/timeline"
import { measureHtml, renderCaptionTrack, renderHtml } from "./render"
import type { ExportResult } from "../worker/exporter"
import { runSmoke } from "./smoke"
import { APP_ORIGIN, APP_SCHEME, CSP, originOf, uiFile } from "./ui-files"
import { WorkerClient } from "./worker-client"

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
])

// While developing, `npm run dev` serves the UI from Vite and says where.
const devURL = process.env.EYEOH_DEV_URL
const uiOrigin = (devURL && originOf(devURL)) || APP_ORIGIN
const smoke = !!process.env.EYEOH_SMOKE
const UI_ROOT = path.join(__dirname, "..", "..", "ui") // dist/app/main -> dist/ui

// Its own data (recent projects, the key, the speech model) stays where it was when jove was
// called eyeoh.
// (and as jovio: its settings, its key, its recent projects stay too).
{
  const before = ["eyeoh", "jovio"].map((n) => path.join(app.getPath("appData"), n)).find((d) => fs.existsSync(d))
  if (before) app.setPath("userData", before)
}

// The self-check keeps its own app data, so it runs alongside an open jove
// (jove is one copy at a time per app data folder) and leaves the real one
// alone. It still uses the real speech model.
if (smoke) {
  process.env.EYEOH_WHISPER_MODEL ??= path.join(app.getPath("userData"), "models", "ggml-base.en.bin")
  app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-smoke-data-")))
  // Its services: the tests' demo server (one that makes pictures from a
  // prompt among its tools), never the creator's own.
  const demo = path.join(__dirname, "..", "..", "..", "src", "main", "fixtures", "mcp-demo.mjs")
  if (!process.env.EYEOH_MCP_CONFIG) {
    const config = path.join(app.getPath("userData"), "mcp.json")
    fs.writeFileSync(config, JSON.stringify({ mcpServers: fs.existsSync(demo) ? { demo: { command: process.execPath, args: [demo], env: { ELECTRON_RUN_AS_NODE: "1" } } } : {} }))
    process.env.EYEOH_MCP_CONFIG = config
  }
}

// While developing, secrets such as OPENROUTER_API_KEY can sit in the
// repository's .env (ignored by git). A packaged app only reads its
// environment, for now.
if (!app.isPackaged) {
  try {
    process.loadEnvFile(path.join(__dirname, "..", "..", "..", ".env"))
  } catch {
    // no .env: fine
  }
}
// A key from the environment comes first, and Settings says so.
const keyFromEnv = !!process.env.OPENROUTER_API_KEY

// Files the person opened this session: the only ones the worker reads.
// eyeoh-media: serves those, and what jove made in the project folder.
const granted = new Set<string>()
const access = new Access()
// Files jove exported this session: the only ones showFile shows.
const exported = new Set<string>()

let win: BrowserWindow | undefined
let worker: WorkerClient | undefined
let projects: ProjectStore | undefined

// What jove knows about each imported recording (paths, not URLs), and
// which recording each board was made from.
const indexes = new Map<string, VideoIndex>()

// indexOf is a recording's index as jove, the stage, the checks and export
// read it: its words the ones pinned in the recipe (docs/program.md), the
// rest as the analyzers made it. The index's own words only until they're
// pinned.
function indexOf(id: string): VideoIndex | undefined {
  const index = indexes.get(id)
  if (!index) return undefined
  const words = projects?.pinnedWords(id)
  return words ? { ...index, words } : index
}
const boardSources = new Map<string, string>()

// The AI, once there's a key; and the requests running, by board.
let assistant: Assistant | undefined
const asking = new Map<string, AbortController>()
// The agent's questions, waiting on the creator's answers.
const questions = new Map<string, (answer: string) => void>()
let questionCount = 0
// What the creator decided in Settings, kept in jove's own folder: the
// model, where projects go.
interface Saved {
  model?: string
  projectsDir?: string
  engine?: Engine // who does the work; unset: Claude Code if it's installed
  claudeModel?: string // Claude Code's model ("" or unset: its own default)
}
const settingsFile = () => path.join(app.getPath("userData"), "settings.json")
function readSettings(): Saved {
  try {
    const s = JSON.parse(fs.readFileSync(settingsFile(), "utf8")) as Saved
    return s && typeof s === "object" ? s : {}
  } catch {
    return {}
  }
}
function writeSettings(patch: Saved) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
  fs.writeFileSync(settingsFile(), JSON.stringify({ ...readSettings(), ...patch }, null, 2))
}
// The models Settings offers (any OpenRouter id works too).
const MODELS = [
  { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5", about: "The most capable: best for planning a whole production. Slower, and costs the most." },
  { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", about: "Fast and very capable: good for everyday edits." },
  { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", about: "The quickest and cheapest: for simple changes." },
]
const model = () => process.env.EYEOH_MODEL || readSettings().model || DEFAULT_MODEL

// engineNow is who does the work: what Settings says, else Claude Code if
// it's installed (the smoke test keeps to OpenRouter's path, which it fakes).
function engineNow(): Engine {
  const saved = readSettings().engine
  if (saved === "claude-code" || saved === "openrouter") return saved
  return !smoke && findClaude() ? "claude-code" : "openrouter"
}
function claudeModel(): string {
  return readSettings().claudeModel ?? ""
}

function aiStatus(): AiStatus {
  if (engineNow() === "claude-code") {
    const label = `Claude Code${claudeModel() ? ` · ${claudeModel()}` : ""}`
    if (!findClaude()) return { ready: false, model: label, engine: "claude-code", why: "Claude Code isn't installed on this Mac" }
    return { ready: true, model: label, engine: "claude-code" }
  }
  if (!process.env.OPENROUTER_API_KEY) loadSavedKey()
  if (!process.env.OPENROUTER_API_KEY) return { ready: false, model: model(), engine: "openrouter", why: "add your OpenRouter key to use the AI" }
  return { ready: true, model: model(), engine: "openrouter" }
}

// makeAssistant: the AI, on the engine Settings chose. Claude Code keeps its
// sessions with the project (its folder is where it runs).
function makeAssistant(): Assistant {
  const bin = engineNow() === "claude-code" ? findClaude() : null
  if (bin) return new Assistant(null, "", { bin: [bin], ...(claudeModel() ? { model: claudeModel() } : {}), cwd: () => projects?.dir ?? os.homedir() })
  return new Assistant(openRouter(process.env.OPENROUTER_API_KEY!), model())
}

// The OpenRouter key the person entered in jove, kept encrypted by the
// system (the Keychain on a Mac) in jove's own folder. A key in the
// environment (.env while developing) comes first.
function keyFile(): string {
  return path.join(app.getPath("userData"), "openrouter.key")
}

function loadSavedKey() {
  try {
    if (!safeStorage.isEncryptionAvailable() || !fs.existsSync(keyFile())) return
    const key = safeStorage.decryptString(fs.readFileSync(keyFile()))
    if (key.trim()) process.env.OPENROUTER_API_KEY = key.trim()
  } catch {
    // unreadable: as if there were none
  }
}

function saveKey(key: string) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("this system can't keep the key safely")
  fs.mkdirSync(path.dirname(keyFile()), { recursive: true })
  fs.writeFileSync(keyFile(), safeStorage.encryptString(key))
  process.env.OPENROUTER_API_KEY = key
  assistant = undefined // the next request uses the new key
}

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp"]

// copyImage copies an image into the project's media, named by its contents,
// so eyeoh-media: serves it and moving the original breaks nothing.
function copyImage(file: string): ImportedImage {
  const ext = path.extname(file).slice(1).toLowerCase()
  if (!IMAGE_EXTENSIONS.includes(ext)) throw new Error("jove can place PNG, JPEG, GIF and WebP images")
  const st = fs.statSync(file)
  if (!st.isFile() || st.size > 50 << 20) throw new Error("that image is too big (50 MB at most)")
  const data = fs.readFileSync(file)
  const dest = path.join(projects!.mediaDir, "images", `${createHash("sha1").update(data).digest("hex").slice(0, 12)}.${ext === "jpeg" ? "jpg" : ext}`)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  if (!fs.existsSync(dest)) fs.writeFileSync(dest, data)
  const size = nativeImage.createFromPath(dest).getSize()
  return { url: mediaURL(dest), width: size.width || 800, height: size.height || 600 }
}

// openAny opens a video or an image: a video is granted, for the UI to
// import; an image becomes a design board at its own size (at most 4096 px
// on the long side), on the given page.
// brandOf is the brand in some notes, its logo a URL for designs.
function brandOf(notes: string) {
  return parseBrand(notes, (file) => {
    try {
      return mediaURL(projects!.filePath(file))
    } catch {
      return undefined
    }
  })
}

// smallJpeg is a picture for the AI to look at: at most 1024 px on its long
// side, as a JPEG, base64.
function smallJpeg(img: Electron.NativeImage): string {
  const { width, height } = img.getSize()
  const k = Math.min(1, 1024 / Math.max(width || 1, height || 1))
  return (k < 1 ? img.resize({ width: Math.round(width * k), quality: "good" }) : img).toJPEG(82).toString("base64")
}

// placeForSmoke puts a component on a board, as jove would (the creator
// never places them by hand: making things is the AI's): on a design, into
// it where the component goes; on a video, over it from a moment, as a
// layer. The window hears of it as of any change from outside. Only the
// self-check uses it, standing in for the AI, which needs a key and credit.
function placeForSmoke(boardName: string, kind: string, atMs = 0): void {
  const s = projects
  if (!s?.project) throw new Error("no project is open")
  const b = s.project.boards.find((x) => x.name === boardName || x.id === boardName)
  if (b?.kind === "video" && kind.startsWith("effect:")) {
    const def = allEffects().find((d) => d.slug === kind.slice("effect:".length))
    if (!def) throw new Error(`there's no effect ${kind}`)
    s.commit(b.id, { ...b, effects: placeEffect(b.effects, b.clips, def, atMs).effects }, `${def.kind}: ${def.name.toLowerCase()}`)
    return void toUI(IPC.projectChanged)
  }
  const k = componentKind(kind)
  if (!b || !k) throw new Error(`can't place ${kind} on ${boardName}`)
  const brand = brandOf(s.readNotes())
  if (b.kind === "design") {
    const frame = { width: b.width, height: b.height }
    const html = componentMarkup(k, newComponentId(b.html), cleanProps(k, {}, brand), brand, frame, k.place(frame.width, frame.height))
    s.commit(b.id, { ...b, html: `${b.html}${html}` }, `add ${k.label.toLowerCase()}`)
  } else {
    const frame = { width: b.output.width, height: b.output.height }
    const total = boardDurationMs(b)
    const ids = new Set(b.layers.map((l) => l.id))
    let n = b.layers.length + 1
    while (ids.has(`l${n}`)) n++
    const at = Math.max(0, Math.min(Math.round(atMs), Math.max(0, total - 500)))
    const durationMs = Math.max(500, Math.min(4000, total - at))
    const html = componentMarkup(k, newComponentId(b.layers.map((l) => l.html).join("")), cleanProps(k, {}, brand), brand, frame, k.place(frame.width, frame.height))
    s.commit(b.id, { ...b, layers: [...b.layers, { id: `l${n}`, atMs: at, durationMs, html, css: "" }] }, `add ${k.label.toLowerCase()}`)
  }
  toUI(IPC.projectChanged)
}

// renderVideo renders a video board to dest, as export does: the clips
// from the original recordings, the camera, what's on top, the looks, the
// layers and captions drawn by jove's own Chromium, and the sound.
async function renderVideo(board: VideoBoard, dest: string, encode: Encode, progress: (overall: number) => void, quiet = false): Promise<ExportResult> {
  if (!projects?.project) throw new Error("no project is open")
  const sources = Object.fromEntries(projects.project.sources.map((s) => [s.id, { file: s.file, hasAudio: s.hasAudio, width: s.width, height: s.height }]))
  const missing = board.clips.map((c) => sources[c.source]!.file).find((f) => !fs.existsSync(f))
  if (missing) throw new Error(`the recording isn't there any more: ${tildify(missing)}`)
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-export-"))
  const { width, height } = board.output
  const total = boardDurationMs(board)
  try {
    // Layers and captions are drawn by jove, the way the stage draws them.
    const stills = []
    for (const l of board.layers) {
      if (l.atMs >= total) continue
      const file = path.join(scratch, `layer-${stills.length}.png`)
      fs.writeFileSync(file, await renderHtml(layerDocument(l.html, l.css, width, height, true, inlineFonts(l.html, l.css)), width, height))
      stills.push({ file, atMs: l.atMs, durationMs: Math.min(l.durationMs, total - l.atMs) })
    }
    let overlay
    if (board.captions.enabled) {
      const lines = boardCaptionLines(board.clips, board.captions.fixes, (id) => indexOf(id)?.words ?? [])
      if (lines.length > 0) overlay = await renderCaptionTrack(renderPage(), lines, width, height, total, scratch, board.captions.lift)
    }
    // The music and the sounds: files in the folder (gone, and export says so).
    const musicFile = !quiet && board.audio.music ? projects.filePath(board.audio.music.file) : undefined
    const sounds = quiet ? [] : board.sounds.filter((x) => x.atMs < total).map((x) => ({ file: projects!.filePath(x.file), inMs: x.inMs, atMs: x.atMs, durationMs: Math.min(x.durationMs, total - x.atMs), volume: x.volume }))
    // What's on top: recordings in the project.
    const onTop = board.overlays
      .filter((o) => o.atMs < total && sources[o.source])
      .map((o) => ({ file: sources[o.source]!.file, hasAudio: sources[o.source]!.hasAudio, inMs: o.inMs, atMs: o.atMs, durationMs: Math.min(o.durationMs, total - o.atMs), box: o.box, volume: o.volume }))
    const gone = onTop.find((o) => !fs.existsSync(o.file))
    if (gone) throw new Error(`what's on top isn't there any more: ${tildify(gone.file)}`)
    progress(0.02)
    return await worker!.call(
      "export",
      {
        sources,
        clips: board.clips,
        output: board.output,
        audio: quiet ? { ...board.audio, denoise: false, loudnessLufs: null, music: null } : board.audio,
        dest,
        stills,
        camera: { framing: board.framing, zooms: board.zooms },
        fade: board.fade,
        effects: board.effects.map((fx) => exportChain(fx, total)),
        ...(musicFile ? { musicFile } : {}),
        encode,
        ...(overlay ? { overlay } : {}),
        overlays: onTop,
        sounds,
      },
      ({ overall }) => progress(0.02 + overall * 0.98),
    )
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true })
  }
}

// renderMoment is a moment of a video board as export draws it (its
// captions, layers, looks and what's on top), width pixels wide, as a JPEG
// (base64): the board cut down to that moment and rendered by export's own
// pipeline, then that frame taken. What jove looks at and checks measure.
async function renderMoment(board: VideoBoard, atMs: number, width = 768): Promise<string> {
  const total = boardDurationMs(board)
  if (total <= 0) throw new Error(`"${board.name}" has nothing left in it`)
  const span = Math.min(total, 400)
  let from = Math.max(0, Math.min(Math.round(atMs), total - span))
  let to = Math.min(total, from + span)
  // In a transition: wide enough that the clips either side keep the room
  // it needs (blends shortens one to half of either clip), so it's drawn as
  // the whole video draws it.
  for (const b of blends(board.clips)) {
    const d = board.clips[b.index]!.transition!.durationMs
    if (to <= b.cutMs - b.beforeMs || from >= b.cutMs + b.afterMs) continue
    from = Math.max(0, Math.min(from, b.cutMs - 2 * d))
    to = Math.min(total, Math.max(to, b.cutMs + 2 * d))
  }
  let piece = from <= 0 && to >= total ? board : keepSpan(board, from, to)
  // A fade belongs to the whole video's start and end, not the moment's.
  piece = { ...piece, fade: { inMs: from === 0 ? board.fade.inMs : 0, outMs: to >= total ? board.fade.outMs : 0 } }
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  const w = Math.min(width, board.output.width)
  const encode: Encode = { width: even(w), height: even((w * board.output.height) / board.output.width), crf: 26, audioKbps: 64 }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-moment-"))
  try {
    const dest = path.join(dir, "moment.mp4")
    await renderVideo(piece, dest, encode, () => {}, true)
    return await worker!.call("frame", { file: dest, atMs: Math.max(0, Math.min(Math.round(atMs) - from, to - from - 34)), width: encode.width })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

// readDesign draws a design drawnWidth pixels wide and reads its text with
// Vision (jove-text, native/text): what checks compare with what it says.
async function readDesign(doc: string, width: number, height: number, drawnWidth: number): Promise<string[]> {
  // Drawn full size and scaled down, as the feed scales the picture it's
  // given (and a page can't be zoomed out that far).
  const drawn = await renderHtml(doc, width, height)
  const png = drawnWidth >= width ? drawn : nativeImage.createFromBuffer(drawn).resize({ width: Math.round(drawnWidth), quality: "best" }).toPNG()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jove-read-"))
  try {
    const file = path.join(dir, "design.png")
    fs.writeFileSync(file, png)
    const out = await new Promise<string>((resolve, reject) => execFile(path.join(binDir(), "jove-text"), [file], { maxBuffer: 1 << 22 }, (err, stdout) => (err ? reject(err) : resolve(String(stdout)))))
    const found = JSON.parse(out) as { samples?: Array<{ texts?: Array<{ t?: string }> }> }
    return (found.samples?.[0]?.texts ?? []).map((x) => String(x.t ?? ""))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

// writeExtras writes what goes with an exported video to its target
// (src/shared/extras.ts) beside it: "<name>.srt" with the words that are
// left, "<name> chapters.txt" from the sections jove saved. Their names.
function writeExtras(board: VideoBoard, file: string): string[] {
  const want = targetFor(board)?.extras ?? []
  const stem = file.replace(/\.[^.]+$/, "")
  const out: string[] = []
  if (want.includes("captions")) {
    const lines = boardCaptionLines(board.clips, board.captions.fixes, (id) => indexOf(id)?.words ?? [])
    if (lines.length > 0) {
      fs.writeFileSync(`${stem}.srt`, srtFor(lines))
      out.push(path.basename(`${stem}.srt`))
    }
  }
  if (want.includes("chapters")) {
    const r = chaptersFor(board.clips, (id) => (indexOf(id)?.lanes ?? []).find((l) => l.lane === "sections")?.items ?? [])
    if ("chapters" in r) {
      fs.writeFileSync(`${stem} chapters.txt`, chaptersText(r.chapters))
      out.push(path.basename(`${stem} chapters.txt`))
    }
  }
  return out
}

// checkEnv is what checks read: the index, and text measured where it's drawn.
function checkEnv(): CheckEnv {
  const lanesOf = (id: string) => indexOf(id)?.lanes ?? []
  return {
    words: (id) => indexOf(id)?.words ?? [],
    faces: (id) => lanesOf(id).find((l) => l.lane === "faces"),
    picture: (id) => lanesOf(id).find((l) => l.lane === "picture"),
    ...(findTool(path.join(binDir(), "jove-text")) ? { readDesign } : {}),
    recordedLufs: (id) => indexOf(id)?.loudnessLufs ?? null,
    size: (id) => {
      const s = projects?.project?.sources.find((x) => x.id === id)
      return s ? { width: s.width, height: s.height } : undefined
    },
    measure: (doc, w, h) => measureHtml(doc, w, h),
    fonts: (html, css) => inlineFonts(html, css),
  }
}

// smokeHooks change the project as jove would when asked (nothing in the
// window edits by hand: jove makes every change), each as one step to undo,
// and tell the window. Only the self-check uses them, standing in for the
// AI, which needs a login or a key, and credit.
const smokeHooks = {
  place: placeForSmoke,
  // cut: the words said, cut from a video, as jove's cut_words does.
  cut(boardName: string, said: string[]): { inMs: number; outMs: number } {
    const s = store()
    const b = s.project!.boards.find((x) => x.kind === "video" && (x.name === boardName || x.id === boardName))
    if (b?.kind !== "video") throw new Error(`there's no video ${boardName}`)
    const source = boardSources.get(b.id) ?? b.clips[0]?.source
    const index = source ? indexOf(source) : undefined
    if (!source || !index) throw new Error("its recording isn't read")
    const bare = (t: string) => t.toLowerCase().replace(/[^a-z]/g, "")
    const first = index.words.findIndex((_, i) => said.every((w, k) => index.words[i + k] && bare(index.words[i + k]!.text) === bare(w)))
    if (first < 0) throw new Error(`"${said.join(" ")}" isn't in the transcript`)
    const range = wordsRange(index.words, first, first + said.length - 1, index.durationMs)
    s.edit(b.id, { kind: "cut", source, ...range }, `cut “${said.join(" ")}”`)
    toUI(IPC.projectChanged)
    return range
  },
  // edit: one of the edits jove's tools make (captions, music, a fade).
  edit(boardName: string, edit: unknown, label: string): void {
    const s = store()
    const b = s.project!.boards.find((x) => x.name === boardName || x.id === boardName)
    if (!b) throw new Error(`there's no board ${boardName}`)
    s.edit(b.id, Edit.parse(edit), label)
    toUI(IPC.projectChanged)
  },
  // tool: one of jove's registry tools on a board.
  async tool(boardName: string, name: string, args: Record<string, unknown>): Promise<string> {
    const s = store()
    const b = s.project!.boards.find((x) => x.name === boardName || x.id === boardName)
    if (!b) throw new Error(`there's no board ${boardName}`)
    const ready = await prepareTool(name, s.board(b.id), args)
    const out = runBoardTool(name, s.board(b.id), ready, toolEnv())
    s.apply([{ id: b.id, after: out.board }], out.action)
    toUI(IPC.projectChanged)
    return out.action
  },
  // check: what the checks find on a board, as jove is told when it's done.
  async check(boardName: string): Promise<Finding[]> {
    const s = store()
    const b = s.project!.boards.find((x) => x.name === boardName || x.id === boardName)
    if (!b) throw new Error(`there's no board ${boardName}`)
    return checkBoard(b, checkEnv())
  },
  // moment: a moment of a video board as export draws it, as jove sees it.
  async moment(boardName: string, atMs: number): Promise<string> {
    const s = store()
    const b = s.project!.boards.find((x) => x.kind === "video" && (x.name === boardName || x.id === boardName))
    if (b?.kind !== "video") throw new Error(`there's no video ${boardName}`)
    return renderMoment(b, atMs)
  },
  // read: a design's words as Vision reads them, drawn width pixels wide
  // (null where there's no Vision).
  async read(boardName: string, width: number): Promise<string[] | null> {
    const b = store().project!.boards.find((x) => x.kind === "design" && (x.name === boardName || x.id === boardName))
    if (b?.kind !== "design") throw new Error(`there's no design ${boardName}`)
    if (!findTool(path.join(binDir(), "jove-text"))) return null
    return readDesign(layerDocument(b.html, b.css, b.width, b.height, false, inlineFonts(b.html, b.css)), b.width, b.height, width)
  },
  // design: a design board of a standard size, as jove starts one.
  design(size: DesignSize): string {
    const r = store().addDesign(size)
    toUI(IPC.projectChanged)
    return r.boards[0]!.id
  },
  // short: a video in another shape (of a stretch, or all of it), with
  // captions on, beside it, as jove's shortOf makes one.
  short(boardName: string, aspect: Aspect, range?: { fromMs: number; toMs: number }): string {
    const s = store()
    const b = s.project!.boards.find((x) => x.kind === "video" && (x.name === boardName || x.id === boardName))
    if (!b) throw new Error(`there's no video ${boardName}`)
    const r = s.addShort(b.id, aspect, range)
    const from = boardSources.get(b.id)
    for (const x of r.boards) if (from) boardSources.set(x.id, from)
    toUI(IPC.projectChanged)
    return r.boards[0]!.id
  },
}

// pointFrom is what the creator pointed at, as the window sent it, checked.
function pointFrom(raw: unknown): PointedAt | null {
  if (!raw || typeof raw !== "object") return null
  const p = raw as Record<string, unknown>
  const kinds = ["picture", "layer", "overlay", "captions", "clip", "sound", "stretch"]
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined)
  const frac = (v: unknown) => (num(v) !== undefined ? Math.min(1, Math.max(0, num(v)!)) : undefined)
  if (typeof p.kind !== "string" || !kinds.includes(p.kind) || num(p.atMs) === undefined) return null
  const f = p.frame as Record<string, unknown> | undefined
  const r = p.recording as Record<string, unknown> | undefined
  const frame = f && frac(f.x) !== undefined && frac(f.y) !== undefined ? { x: frac(f.x)!, y: frac(f.y)!, ...(frac(f.w) ? { w: frac(f.w)! } : {}), ...(frac(f.h) ? { h: frac(f.h)! } : {}) } : undefined
  const recording = r && typeof r.sourceId === "string" && num(r.ms) !== undefined && frac(r.x) !== undefined && frac(r.y) !== undefined ? { sourceId: r.sourceId, ms: Math.max(0, Math.round(num(r.ms)!)), x: frac(r.x)!, y: frac(r.y)! } : undefined
  return {
    kind: p.kind as PointedAt["kind"],
    atMs: Math.max(0, Math.round(num(p.atMs)!)),
    ...(num(p.toMs) !== undefined ? { toMs: Math.max(0, Math.round(num(p.toMs)!)) } : {}),
    ...(frame ? { frame } : {}),
    ...(recording ? { recording } : {}),
    ...(typeof p.id === "string" ? { id: p.id.slice(0, 40) } : {}),
    ...(num(p.clip) !== undefined ? { clip: Math.round(num(p.clip)!) } : {}),
    ...(typeof p.element === "string" ? { element: p.element.slice(0, 1500) } : {}),
    label: typeof p.label === "string" ? p.label.slice(0, 120) : String(p.kind),
  }
}

// markedFrame is a moment of a recording with a ring where the creator
// pointed, so the AI sees what they mean: a JPEG, base64.
async function markedFrame(sourceId: string, ms: number, x: number, y: number): Promise<string> {
  const jpeg = await worker!.call("frame", { file: projects!.proxyPath(sourceId), atMs: ms, width: 768 })
  const { width, height } = nativeImage.createFromBuffer(Buffer.from(jpeg, "base64")).getSize()
  if (!width || !height) return jpeg
  const r = Math.round(Math.max(width, height) * 0.045)
  const doc = `<!doctype html><html><body style="margin:0;width:${width}px;height:${height}px;position:relative;overflow:hidden"><img src="data:image/jpeg;base64,${jpeg}" style="position:absolute;inset:0;width:100%;height:100%"><svg width="${width}" height="${height}" style="position:absolute;inset:0"><circle cx="${Math.round(x * width)}" cy="${Math.round(y * height)}" r="${r}" fill="none" stroke="#000" stroke-opacity="0.55" stroke-width="7"/><circle cx="${Math.round(x * width)}" cy="${Math.round(y * height)}" r="${r}" fill="none" stroke="#f2b33d" stroke-width="4"/><circle cx="${Math.round(x * width)}" cy="${Math.round(y * height)}" r="4" fill="#f2b33d"/></svg></body></html>`
  return smallJpeg(nativeImage.createFromBuffer(await renderHtml(doc, width, height)))
}

// lookAtAsset shows the AI a file from the assets folder: an image as a
// picture, text as text, a video by its first second; anything else, what
// it is.
async function lookAtAsset(file: string): Promise<{ data?: string; text?: string; about: string }> {
  const full = projects!.filePath(file)
  const ext = path.extname(full).slice(1).toLowerCase()
  const bytes = fs.statSync(full).size
  if (["png", "jpg", "jpeg", "gif", "webp", "heic"].includes(ext)) {
    const img = nativeImage.createFromPath(full)
    if (img.isEmpty()) return { about: `${file}: an image jove can't read (${ext})` }
    const { width, height } = img.getSize()
    return { data: smallJpeg(img), about: `${file}, ${width}×${height}. To use it in a design: use_asset.` }
  }
  if (["md", "txt", "csv", "json", "srt", "vtt"].includes(ext)) {
    const text = fs.readFileSync(full, "utf8")
    return { text: text.length > 20_000 ? `${text.slice(0, 20_000)}\n…` : text, about: `${file}, ${bytes} bytes:` }
  }
  if (VIDEO_EXTENSIONS.includes(ext)) {
    const data = await worker!.call("frame", { file: full, atMs: 1000, width: 768 })
    return { data, about: `${file}: a video, ${bytes} bytes; its frame at one second. To edit it, open it in jovio.` }
  }
  return { about: `${file}: a ${ext || "file"} of ${bytes} bytes, which jove can't show you.` }
}

// The open project: a folder, watched, its recordings read in the background
// one at a time, so a video dropped into it in Finder becomes a recording.
let watcher: fs.FSWatcher | null = null
let scanTimer: ReturnType<typeof setTimeout> | null = null
const readQueue: string[] = []
const reading = new Set<string>()
const failed = new Map<string, string>()
const probes = new Map<string, ProbeResult>()
let pumping = false

function toUI(channel: string, payload?: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

function openProject(dir: string) {
  const s = store()
  s.open(dir)
  access.allowDir(s.dir!)
  indexes.clear()
  boardSources.clear()
  reading.clear()
  readQueue.length = 0
  failed.clear()
  for (const b of s.project!.boards) if (b.kind === "video" && b.clips[0]) boardSources.set(b.id, b.clips[0].source)
  registerComponents([...pluginComponents(plugins()), ...s.listComponents()])
  void checkPluginLooks() // the project's own plugins too
  rememberRecent(s.dir!, s.project!.name)
  watcher?.close()
  try {
    watcher = fs.watch(s.dir!, { recursive: true }, (_ev, name) => {
      if (name && (String(name).startsWith(EYEOH_DIR) || path.basename(String(name)).startsWith("."))) return
      scheduleScan()
    })
  } catch {
    watcher = null
  }
  toUI(IPC.projectChanged)
  scheduleScan(0)
}

function scheduleScan(ms = 400) {
  if (scanTimer) clearTimeout(scanTimer)
  scanTimer = setTimeout(scan, ms)
}

// scan lists the folder for the window, and queues every video in it (but
// not exports) that isn't read yet.
function scan() {
  const s = projects
  if (!s?.dir || !s.project) return
  toUI(IPC.filesChanged)
  const files = s
    .listFiles()
    .filter((f) => f.kind === "video" && !f.path.startsWith("exports/"))
    .map((f) => path.join(s.dir!, f.path))
  for (const src of s.project.sources) if (fs.existsSync(src.file) && !files.includes(src.file)) files.push(src.file)
  for (const file of files) {
    if (reading.has(file) || failed.has(file)) continue
    if ([...indexes.keys()].some((id) => s.project!.sources.find((x) => x.id === id)?.file === file)) continue
    reading.add(file)
    readQueue.push(file)
  }
  void pump()
}

async function pump() {
  if (pumping) return
  pumping = true
  try {
    while (readQueue.length > 0) {
      const file = readQueue.shift()!
      const dir = projects?.dir
      try {
        await readRecording(file, dir!)
      } catch (err) {
        if (projects?.dir === dir) {
          failed.set(file, err instanceof Error ? err.message : String(err))
          toUI(IPC.recordingFailed, { path: file, error: failed.get(file) })
        }
      } finally {
        reading.delete(file)
      }
    }
  } finally {
    pumping = false
  }
}

// readRecording reads a video in the folder: its details, then its working
// copy, transcript, shots and pauses (cached in .jovio/index, so reopening
// a project is quick).
async function readRecording(file: string, dir: string, still?: string) {
  const info = await worker!.call("probe", { file })
  if (projects?.dir !== dir) return
  const { sourceId } = projects.addSource(file, info, still)
  probes.set(sourceId, info)
  access.allowFile(file)
  const index = await worker!.call(
    "import",
    { source: file, sourceId, durationMs: info.durationMs, fps: info.fps, hasAudio: info.hasAudio, proxyPath: projects.proxyPath(sourceId), indexDir: projects.indexDir(sourceId), modelPath: modelPath(), analyzers: analyzerChoices() },
    (progress) => toUI(IPC.importProgress, { path: file, progress }),
  )
  if (projects?.dir !== dir) return
  indexes.set(sourceId, index)
  // Its words into the recipe, once: captions and jove read them from there.
  if (index.transcript === "done") projects.pinWords(sourceId, index.words)
  toUI(IPC.recordingReady, recordingState(projects.source(sourceId)))
}

function recordingState(src: Source): RecordingState {
  const s = projects!
  const index = indexOf(src.id)
  return {
    path: src.file,
    rel: s.inside(src.file) ? path.relative(s.dir!, src.file).split(path.sep).join("/") : src.file,
    name: sourceName(src),
    url: mediaURL(src.file),
    sourceId: src.id,
    ...(src.still ? { still: true } : {}),
    info: probes.get(src.id),
    ...(index ? { index: { ...index, proxy: mediaURL(index.proxy), shots: index.shots.map((sh) => ({ ...sh, frame: mediaURL(sh.frame) })) } } : {}),
    ...(failed.has(src.file) ? { error: failed.get(src.file) } : {}),
  }
}

// sourceName is what a recording is called: a picture made into a video,
// by the picture's name (or the design's).
const sourceName = (x: Source) => path.basename(x.still ?? x.file)

// findRecording is a recording in the project by its id, its file (in the
// folder, or where it is) or its name.
function findRecording(which: string): Source | undefined {
  const s = projects
  if (!s?.project) return undefined
  const k = which.trim().replace(/^@/, "")
  const abs = s.dir ? path.resolve(s.dir, k) : k
  const byFile = s.project.sources.find((x) => x.id === k || x.file === abs || x.file === k)
  if (byFile) return byFile
  const name = k.toLowerCase()
  return s.project.sources.find((x) => !x.still && (sourceName(x).toLowerCase() === name || path.parse(sourceName(x)).name.toLowerCase() === name)) ?? s.project.sources.find((x) => sourceName(x).toLowerCase() === name)
}

// A recording being read right now, by file, so asking twice waits once.
const readingNow = new Map<string, Promise<void>>()
function readNow(file: string, dir: string, still?: string): Promise<void> {
  let p = readingNow.get(file)
  if (!p) {
    p = readRecording(file, dir, still).finally(() => readingNow.delete(file))
    readingNow.set(file, p)
  }
  return p
}

// sourceFor makes something in the project usable as a clip or on top, and
// says which recording it is: a recording (by id or name), a video in the
// folder (read now if it isn't yet), a picture in the folder (made into a
// still video, fitted to a frame if fit says), or a design board
// ("design:<id>", drawn, then made into one).
async function sourceFor(which: string, fit?: { width: number; height: number }): Promise<string> {
  const s = projects
  if (!s?.project || !s.dir || !worker) throw new Error("no project is open")
  const dir = s.dir
  const k = which.trim().replace(/^@/, "")
  const byId = s.project.sources.find((x) => x.id === k)
  if (byId && indexes.has(byId.id)) return byId.id
  let picture: string
  let label: string
  if (k.startsWith("design:")) {
    const d = s.board(k.slice("design:".length))
    if (d.kind !== "design") throw new Error(`"${d.name}" isn't a design`)
    const png = await renderHtml(layerDocument(d.html, d.css, d.width, d.height, false, inlineFonts(d.html, d.css)), d.width, d.height)
    picture = path.join(dir, EYEOH_DIR, "media", "stills", `${createHash("sha1").update(png).digest("hex").slice(0, 16)}.png`)
    fs.mkdirSync(path.dirname(picture), { recursive: true })
    if (!fs.existsSync(picture)) fs.writeFileSync(picture, png)
    label = d.name
  } else {
    let file: string | null = null
    try {
      file = path.isAbsolute(k) ? k : s.filePath(k)
    } catch {
      file = null
    }
    if (!file || !fs.existsSync(file)) {
      const known = findRecording(k)
      if (known) {
        if (!indexes.has(known.id)) await readNow(known.file, dir, known.still)
        return known.id
      }
      throw new Error(`there's no recording or file "${which}" in the project`)
    }
    const ext = path.extname(file).slice(1).toLowerCase()
    if (VIDEO_EXTENSIONS.includes(ext)) {
      const known = s.project.sources.find((x) => x.file === path.resolve(file!))
      if (known && indexes.has(known.id)) return known.id
      await readNow(file, dir)
      const read = projects?.project?.sources.find((x) => x.file === path.resolve(file!))
      if (!read || !indexes.has(read.id)) throw new Error(`jove couldn't read ${path.basename(file)}${failed.get(file) ? `: ${failed.get(file)}` : ""}`)
      return read.id
    }
    if (!IMAGE_EXTENSIONS.includes(ext)) throw new Error(`${path.basename(file)} isn't a video or a picture`)
    picture = file
    label = file
  }
  const key = createHash("sha1").update(`${picture}:${fs.statSync(picture).mtimeMs}:${fit ? `${Math.round(fit.width)}x${Math.round(fit.height)}` : ""}`).digest("hex").slice(0, 16)
  const dest = path.join(dir, EYEOH_DIR, "media", "stills", `${key}.mp4`)
  const made = () => projects?.project?.sources.find((x) => x.file === dest)
  if (made() && indexes.has(made()!.id)) return made()!.id
  await worker.call("still", { image: picture, dest, ...(fit ? { fit } : {}) })
  if (projects?.dir !== dir) throw new Error("the project closed")
  await readNow(dest, dir, label)
  const m = made()
  if (!m || !indexes.has(m.id)) throw new Error(`jove couldn't make ${path.basename(label)} into a clip`)
  return m.id
}

// fitFor is the frame a picture is made to fill for a clip in a board: its
// recordings' shape (the camera then frames it like the rest).
function fitFor(b: VideoBoard): { width: number; height: number } {
  const first = b.clips.map((c) => projects?.project?.sources.find((x) => x.id === c.source)).find((x) => x && !x.still)
  return first ? { width: first.width, height: first.height } : { width: b.output.width, height: b.output.height }
}

// How long each sound file in the folder plays, as read.
const soundLengths = new Map<string, number>()
async function knowSound(file: string): Promise<void> {
  const rel = file.replace(/^@/, "")
  if (soundLengths.has(rel) || !projects || !worker) return
  const ms = await worker.call("length", { file: projects.filePath(rel) })
  if (ms > 0) soundLengths.set(rel, ms)
}

// toolEnv is what the registry's tools find things by.
function toolEnv(): ToolEnv {
  const s = projects!
  return {
    sourceMs: (id) => s.source(id).durationMs,
    recording: (w) => {
      const x = findRecording(w)
      return x ? { id: x.id, name: sourceName(x), durationMs: x.durationMs, width: x.width, height: x.height, ...(x.still ? { still: true } : {}) } : undefined
    },
    board: (w) => s.project!.boards.find((b): b is VideoBoard => b.kind === "video" && (b.id === w || b.name.toLowerCase() === w.trim().toLowerCase())),
    fileMs: (f) => soundLengths.get(f.replace(/^@/, "")),
  }
}

// prepareTool gets ready what a registry tool names before it runs: a file
// made a recording (a picture for a clip fitted to the board), a sound's
// length read.
async function prepareTool(name: string, board: Board, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const a = { ...args }
  if (RECORDING_TOOLS.has(name) && typeof a.recording === "string") a.recording = await sourceFor(a.recording, name === "insert_clip" && board.kind === "video" ? fitFor(board) : undefined)
  if (SOUND_TOOLS.has(name)) {
    const file = typeof a.file === "string" ? a.file : board.kind === "video" ? board.sounds.find((x) => x.id === a.id)?.file : undefined
    if (file) await knowSound(file)
  }
  return a
}

// projectState is the open project, for the window: its boards, pages,
// pieces, recordings (read, being read, or failed) and files.
function projectState(): ProjectState {
  const s = projects
  if (!s?.project || !s.dir) return { project: null, boards: [], pages: [], pieces: [], recordings: [], files: [], recent: recentProjects(), brand: DEFAULT_BRAND, home: tildify(projectsHome()) }
  const known = s.project.sources.map((src) => recordingState(src))
  const waiting = [...reading, ...failed.keys()]
    .filter((f) => !known.some((r) => r.path === f))
    .map((f): RecordingState => ({ path: f, rel: s.inside(f) ? path.relative(s.dir!, f).split(path.sep).join("/") : f, name: path.basename(f), url: mediaURL(f), ...(failed.has(f) ? { error: failed.get(f) } : {}) }))
  return { project: projectInfo(), boards: s.project.boards, pages: s.pages, pieces: s.pieces, recordings: [...known, ...waiting], files: s.listFiles().map(assetEntry), recent: recentProjects(), brand: brandOf(s.readNotes()), home: tildify(projectsHome()) }
}

// Channels, kept in jove design's own folder: each a name and its projects'
// folders. There's always one; a project in none is in the first.
function channelsFile(): string {
  return path.join(app.getPath("userData"), "channels.json")
}
function readChannels(): Channel[] {
  try {
    const list = (JSON.parse(fs.readFileSync(channelsFile(), "utf8")) as Channel[]).filter((c) => c && typeof c.id === "string" && typeof c.name === "string" && Array.isArray(c.projects))
    if (list.length > 0) return list
  } catch {
    // none yet
  }
  return [{ id: "ch1", name: "My channel", projects: [] }]
}
function writeChannels(list: Channel[]) {
  fs.mkdirSync(path.dirname(channelsFile()), { recursive: true })
  fs.writeFileSync(channelsFile(), JSON.stringify(list, null, 2))
}
// putInChannel puts a project in a channel (the one asked for, else the one
// it's in, else the first), and in no other.
function putInChannel(dir: string, channel?: string): Channel[] {
  const list = readChannels()
  const target = list.find((c) => c.id === channel) ?? list.find((c) => c.projects.includes(dir)) ?? list[0]!
  for (const c of list) c.projects = c.projects.filter((d) => d !== dir)
  target.projects.push(dir)
  writeChannels(list)
  return list
}

// Recent projects, newest first, kept in jove's own folder.
function recentFile(): string {
  return path.join(app.getPath("userData"), "recent.json")
}

// The creator's library: looks, effects and transitions for every project,
// a file each, as skills are for Claude Code.
// homeDir is jove's folder in the creator's home (the library, services):
// ~/.jovio, moved in from ~/.io once, from when jove was io.
function homeDir(): string {
  const dir = path.join(os.homedir(), ".jovio")
  const before = path.join(os.homedir(), ".io")
  if (!fs.existsSync(dir) && fs.existsSync(before)) {
    try {
      fs.renameSync(before, dir)
    } catch {
      // left where it was
    }
  }
  return dir
}

function libraryDir(): string {
  if (process.env.EYEOH_LIBRARY_DIR) return process.env.EYEOH_LIBRARY_DIR
  const dir = path.join(homeDir(), "effects")
  // From when jove was eyeoh.
  const before = path.join(os.homedir(), ".eyeoh", "effects")
  if (!fs.existsSync(dir) && fs.existsSync(before)) {
    try {
      fs.mkdirSync(path.dirname(dir), { recursive: true })
      fs.renameSync(before, dir)
    } catch {
      // left where it was
    }
  }
  return dir
}

// allEffects is the library as jove sees it: its own, then the plugins',
// then the creator's, then the project's (a later one replaces an earlier
// of the same name).
function allEffects(): EffectDef[] {
  const bySlug = new Map<string, EffectDef>()
  const fromPlugins = pluginEffects(plugins()).filter((d) => lookPassed(d))
  for (const d of [...BUILT_IN_EFFECTS, ...fromPlugins, ...readEffectDir(libraryDir(), "library"), ...(projects?.dir ? projects.listEffects() : [])]) bySlug.set(d.slug, d)
  return [...bySlug.values()]
}

// A plugin's look is usable once its preview and export agree (docs/
// plugins.md): one that brings its own export chain is compared on a test
// frame (src/main/compare.ts), once per version of it; one whose chain is
// made from its CSS agrees by construction. One with an overlay or a pulse
// can't be compared yet, and is used as it is. Until it's been compared,
// jove doesn't see it.
const lookChecks = new Map<string, { drift: number; ok: boolean } | "checking">()
const lookKey = (d: EffectDef) => JSON.stringify([d.css, d.ffmpeg, d.overlay, d.shape])
function lookPassed(d: EffectDef): boolean {
  if (d.overlay || d.shape !== "steady" || ffmpegForCss(d.css) === d.ffmpeg) return true
  const c = lookChecks.get(lookKey(d))
  return c !== undefined && c !== "checking" && c.ok
}
// turnedAwayLooks is the plugins' looks jove isn't offered, compared and
// found apart, for jove to say why if it's asked for one.
function turnedAwayLooks(): Array<{ slug: string; plugin: string; drift: number }> {
  return plugins().flatMap((p) =>
    pluginEffects([p]).flatMap((d) => {
      const c = lookChecks.get(lookKey(d))
      return c && c !== "checking" && !c.ok ? [{ slug: d.slug, plugin: p.name, drift: c.drift }] : []
    }),
  )
}

async function checkPluginLooks(): Promise<void> {
  const ffmpeg = binPath("ffmpeg", binDir())
  for (const d of pluginEffects(plugins())) {
    if (d.overlay || d.shape !== "steady" || ffmpegForCss(d.css) === d.ffmpeg || lookChecks.has(lookKey(d))) continue
    lookChecks.set(lookKey(d), "checking")
    let drift = Infinity
    try {
      drift = await lookDrift(ffmpeg, d)
    } catch (e) {
      console.warn(`jove couldn't compare the plugin look ${d.slug}: ${e instanceof Error ? e.message : String(e)}`)
    }
    const ok = drift <= LOOK_DRIFT_MAX
    lookChecks.set(lookKey(d), { drift, ok })
    if (!ok) console.warn(`the plugin look ${d.slug} isn't used: its preview and export differ by ${drift.toFixed(1)} of 255 (at most ${LOOK_DRIFT_MAX})`)
  }
}

// plugins is every plugin there is (docs/plugins.md): the creator's, for
// every project (~/.jovio/plugins), then the open project's own.
function plugins(): Plugin[] {
  return findPlugins([
    { dir: process.env.EYEOH_PLUGINS_DIR || path.join(homeDir(), "plugins"), scope: "library" },
    ...(projects?.dir ? [{ dir: path.join(projects.dir, ".jovio", "plugins"), scope: "project" as const }] : []),
  ])
}

const LIBRARY_README = `# Your jove library

Looks, effects and transitions for every project: one Markdown file each.
Add a file here (or ask eyeoh: "make a VHS look") and it shows in the
library panel, ready for any video. A project can keep its own in
.jovio/effects/.

    ---
    name: Sunset
    kind: look                 # look | effect | transition
    description: Warm, orange evening light
    css: sepia(0.3) saturate(1.3) hue-rotate(-12deg)
    overlay: linear-gradient(rgba(255,120,0,.12), transparent)   # optional
    ffmpeg: colortemperature=temperature=4500,eq=saturation=1.3
    shape: steady              # steady | pulse (rises to the middle, falls)
    duration: 2000             # ms, for effects and transitions
    ---
    When jove should reach for it.

css previews it in the window (blur, brightness, contrast, grayscale,
hue-rotate, invert, saturate, sepia); overlay is a colour or gradient drawn
over the picture; ffmpeg exports it (eq, colorbalance, curves, hue, vignette,
noise, gblur, colortemperature and other filters that only change pixels).
In ffmpeg, {from}, {to}, {mid} and {half} are its seconds in the cut, for a
pulse's expression.
`

// Which analyzer fills each lane of the index, for every project, in
// ~/.jovio/analyzers.json (docs/media-index.md, "Analyzers"); none named,
// each lane gets jove design's own.
function analyzerChoices(): AnalyzerChoices {
  // The plugins' lanes, then the creator's choices, which win.
  const fromPlugins = pluginAnalyzers(plugins())
  try {
    const raw = JSON.parse(fs.readFileSync(process.env.EYEOH_ANALYZERS_FILE || path.join(homeDir(), "analyzers.json"), "utf8")) as unknown
    return { ...fromPlugins, ...(raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as AnalyzerChoices) : {}) }
  } catch {
    return fromPlugins
  }
}

// Connected services (MCP servers), for every project, in ~/.jovio/mcp.json.
function servicesFile(): string {
  return process.env.EYEOH_MCP_CONFIG || path.join(homeDir(), "mcp.json")
}
const mcp = new McpHub(servicesFile)

const SERVICES_README = `# Services jove can use

jove connects to MCP servers, as Claude Code does: list them in mcp.json, and
their tools join jove's own (stock footage, voiceovers, music, generated
pictures, removing a background…). What they make lands in your project.

    {
      "mcpServers": {
        "name": { "command": "npx", "args": ["-y", "package-name"], "env": { "API_KEY": "…" } },
        "other": { "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer …" } }
      }
    }

A command runs on your Mac (with your files); only add servers you trust.
The library rail's Tools panel shows what's connected, and reconnects.
`

// callService runs a connected service's tool for the agent. Pictures,
// sound and files it gives back are saved in the project folder (in a
// folder named after the service), where jove reads them; the agent gets
// their paths, its text, and its pictures to look at.
async function callService(name: string, input: unknown): Promise<{ content: Anthropic.ToolResultBlockParam["content"]; action: string }> {
  const r = await mcp.call(name, input)
  const s = projects
  if (!s?.dir) throw new Error("no project is open")
  const dir = path.join(s.dir, r.server.replace(/[^\w .-]+/g, "_"))
  const save = (base: string, data: Buffer): string => {
    fs.mkdirSync(dir, { recursive: true })
    const ext = path.extname(base)
    const stem = path.basename(base, ext).replace(/[^\w .-]+/g, "_").slice(0, 60) || "file"
    let file = path.join(dir, `${stem}${ext}`)
    for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${stem} ${n}${ext}`)
    fs.writeFileSync(file, data)
    return path.relative(s.dir!, file).split(path.sep).join("/")
  }
  const extOf = (mime: string | undefined, fallback: string) => ({ "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "audio/mpeg": ".mp3", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/mp4": ".m4a", "video/mp4": ".mp4", "video/quicktime": ".mov" } as Record<string, string>)[mime ?? ""] ?? fallback
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")
  const out: Array<Anthropic.TextBlockParam | Anthropic.ImageBlockParam> = []
  for (const b of r.content) {
    if (b.type === "text") out.push({ type: "text", text: b.text.slice(0, 20_000) })
    else if (b.type === "image") {
      const rel = save(`${r.tool} ${stamp}${extOf(b.mimeType, ".png")}`, Buffer.from(b.data, "base64"))
      out.push({ type: "text", text: `Saved as @${rel} in the project.` })
      if (["image/png", "image/jpeg", "image/webp", "image/gif"].includes(b.mimeType)) out.push({ type: "image", source: { type: "base64", media_type: b.mimeType as "image/png", data: b.data } })
    } else if (b.type === "audio") {
      const rel = save(`${r.tool} ${stamp}${extOf(b.mimeType, ".mp3")}`, Buffer.from(b.data, "base64"))
      out.push({ type: "text", text: `Saved as @${rel} in the project.` })
    } else if (b.type === "resource_link" || b.type === "resource") {
      const uri = b.type === "resource" ? b.resource.uri : b.uri
      const mime = b.type === "resource" ? b.resource.mimeType : b.mimeType
      const named = (b.type === "resource_link" && b.name) || decodeURIComponent(uri.split(/[/?#]/).filter(Boolean).pop() ?? "file")
      const withExt = path.extname(named) ? named : `${named}${extOf(mime, "")}`
      try {
        if (b.type === "resource" && typeof b.resource.text === "string") out.push({ type: "text", text: b.resource.text.slice(0, 20_000) })
        else if (b.type === "resource" && typeof b.resource.blob === "string") out.push({ type: "text", text: `Saved as @${save(withExt, Buffer.from(b.resource.blob, "base64"))} in the project.` })
        else if (uri.startsWith("file://")) {
          const src = decodeURIComponent(new URL(uri).pathname)
          out.push({ type: "text", text: `Saved as @${save(withExt, fs.readFileSync(src))} in the project.` })
        } else if (/^https?:\/\//.test(uri)) {
          const res = await net.fetch(uri)
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const size = Number(res.headers.get("content-length") ?? 0)
          if (size > 2_000_000_000) throw new Error("it's over 2 GB")
          out.push({ type: "text", text: `Saved as @${save(withExt, Buffer.from(await res.arrayBuffer()))} in the project.` })
        } else out.push({ type: "text", text: `(a resource jove can't fetch: ${uri})` })
      } catch (e) {
        out.push({ type: "text", text: `(couldn't bring ${uri} into the project: ${e instanceof Error ? e.message : String(e)})` })
      }
    }
  }
  if (out.length === 0) out.push({ type: "text", text: "Done (it gave back nothing)." })
  return { content: out, action: `${r.server}: ${r.tool.replace(/_/g, " ")}` }
}

function recentProjects(): RecentProject[] {
  try {
    const list = JSON.parse(fs.readFileSync(recentFile(), "utf8")) as Array<{ dir: string; name: string; openedAt?: number }>
    const channels = readChannels()
    const channelOf = (dir: string) => (channels.find((c) => c.projects.includes(dir)) ?? channels[0]!).id
    // (A project from before a rename still has .io or .eyeoh until it's opened.)
    return list.filter((p) => typeof p.dir === "string" && [EYEOH_DIR, ".io", ".eyeoh"].some((d) => fs.existsSync(path.join(p.dir, d)))).map((p) => ({ dir: p.dir, name: p.name, displayDir: tildify(p.dir), channel: channelOf(p.dir), ...(typeof p.openedAt === "number" ? { openedAt: p.openedAt } : {}), ...aboutProject(p.dir) }))
  } catch {
    return []
  }
}

// aboutProject is what the projects page shows of one: what's in it, and a
// picture of it (allowed to load, that file alone).
function aboutProject(dir: string): Pick<RecentProject, "cover" | "videos" | "designs" | "recordings" | "pictures" | "footageMs" | "exports" | "deletable"> {
  return { ...whatsIn(dir), ...(madeByJovio(dir) ? { deletable: true } : {}) }
}

function whatsIn(dir: string): Pick<RecentProject, "cover" | "videos" | "designs" | "recordings" | "pictures" | "footageMs" | "exports" | "pieces" | "reviewing" | "doneAt"> {
  try {
    // Its hidden folder: a project not opened since a rename keeps its old one.
    const hidden = [EYEOH_DIR, ".io", ".eyeoh"].map((d) => path.join(dir, d)).find((d) => fs.existsSync(d)) ?? path.join(dir, EYEOH_DIR)
    const p = JSON.parse(fs.readFileSync(path.join(hidden, "project.json"), "utf8")) as { boards?: Array<{ kind?: string }>; sources?: Array<{ id?: string; durationMs?: number }>; pieces?: Array<{ number: number; title: string; kind: PieceKind; status: PieceStatus; updatedAt?: number }> }
    // Its pieces by state (a project not opened since pieces came: each board is being made).
    const counts: Record<PieceStatus, number> = { planned: 0, making: 0, review: 0, done: 0 }
    if (Array.isArray(p.pieces)) for (const x of p.pieces) if (x && x.status in counts) counts[x.status]++
    if (!Array.isArray(p.pieces)) counts.making = (p.boards ?? []).length
    const reviewing = (p.pieces ?? []).filter((x) => x?.status === "review").slice(0, 6).map((x) => ({ number: x.number, title: String(x.title), kind: x.kind }))
    const boards = p.boards ?? []
    const sources = p.sources ?? []
    // Its pictures: each recording's first frame, then exported pictures.
    const frames = sources.map((s) => path.join(hidden, "index", String(s.id), "frames", "shot-001.jpg")).filter((f) => fs.existsSync(f))
    const exports = path.join(dir, "exports")
    const pics = fs.existsSync(exports) ? fs.readdirSync(exports).filter((f) => /\.(png|jpe?g)$/i.test(f)).slice(0, 4).map((f) => path.join(exports, f)) : []
    const all = [...frames, ...pics].slice(0, 5)
    for (const f of all) access.allowFile(f)
    const footageMs = sources.reduce((t, s) => t + (typeof s.durationMs === "number" ? s.durationMs : 0), 0)
    // Its exports, by when they were made: for the projects' board and overview.
    const made = fs.existsSync(exports)
      ? fs
          .readdirSync(exports)
          .filter((f) => /\.(mp4|mov|png|jpe?g)$/i.test(f))
          .map((f) => fs.statSync(path.join(exports, f)).mtimeMs)
          .sort((a, b) => b - a)
          .slice(0, 300)
      : []
    const doneAt = (p.pieces ?? []).filter((x) => x?.status === "done" && typeof x.updatedAt === "number").map((x) => x.updatedAt!)
    return { pieces: counts, reviewing, doneAt, videos: boards.filter((b) => b.kind === "video").length, designs: boards.filter((b) => b.kind === "design").length, recordings: sources.length, footageMs, exports: made, ...(all[0] ? { cover: mediaURL(all[0]) } : {}), pictures: all.slice(1).map(mediaURL) }
  } catch {
    return {}
  }
}

// rememberRecent keeps the projects in a fixed order: opening one updates
// when it was opened, where it is; a new one goes first. Past 12, the one
// opened longest ago goes.
function rememberRecent(dir: string, name: string) {
  const now = Date.now()
  const known = recentProjects().map(({ dir: d, name: n, openedAt }) => ({ dir: d, name: n, ...(openedAt ? { openedAt } : {}) }))
  let list = known.some((p) => p.dir === dir) ? known.map((p) => (p.dir === dir ? { dir, name, openedAt: now } : p)) : [{ dir, name, openedAt: now }, ...known]
  while (list.length > 12) {
    const oldest = list.reduce((a, b) => ((b.openedAt ?? 0) < (a.openedAt ?? 0) ? b : a))
    list = list.filter((p) => p !== oldest)
  }
  fs.mkdirSync(path.dirname(recentFile()), { recursive: true })
  fs.writeFileSync(recentFile(), JSON.stringify(list, null, 2))
}

// assetEntry is an asset as the panel shows it: an image with its URL.
function assetEntry(a: { path: string; kind: AssetEntry["kind"]; bytes: number }): AssetEntry {
  return a.kind === "image" || a.kind === "audio" ? { ...a, url: mediaURL(projects!.filePath(a.path)) } : a
}

function projectInfo(): ProjectInfo {
  const dir = projects!.dir!
  return { name: projects!.project!.name, dir, displayDir: tildify(dir) }
}

// centred turns a drop point into a board's top left corner.
function centred(at: { x: number; y: number } | undefined, width: number, height: number): { x: number; y: number } | undefined {
  return at ? { x: Math.round(at.x - width / 2), y: Math.round(at.y - height / 2) } : undefined
}

// point is a spot on the canvas, if v is one.
function point(v: unknown): { x: number; y: number } | undefined {
  if (!v || typeof v !== "object") return undefined
  const { x, y } = v as { x?: unknown; y?: unknown }
  return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 1e7 && Math.abs(y) < 1e7 ? { x, y } : undefined
}

function openAny(file: string, page?: string, at?: { x: number; y: number }): OpenResult {
  const ext = path.extname(file).slice(1).toLowerCase()
  if (VIDEO_EXTENSIONS.includes(ext)) return { video: grant(file) }
  if (!IMAGE_EXTENSIONS.includes(ext)) throw new Error("jove opens videos (mov, mp4, m4v, webm, mkv) and images (png, jpg, gif, webp)")
  const s = store()
  s.ensure(path.basename(file, path.extname(file)))
  access.allowDir(s.dir!)
  const img = copyImage(file)
  const k = Math.min(1, 4096 / Math.max(img.width, img.height))
  const width = Math.max(16, Math.round(img.width * k))
  const height = Math.max(16, Math.round(img.height * k))
  // No fill behind the picture: it's the board.
  const r = s.addDesignBoard({ name: path.basename(file, path.extname(file)) || "image", width, height, html: `<img src="${img.url}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`, css: "html, body { background: transparent; }" }, page, at ? { x: Math.round(at.x - width / 2), y: Math.round(at.y - height / 2) } : undefined)
  const dir = s.dir!
  return { design: { ...r, project: { name: s.project!.name, dir, displayDir: tildify(dir) } } }
}

// inlineFonts is @font-face rules, with the files inlined, for the bundled
// fonts a design names: export's hidden window has no origin to load them
// from. They're in the built UI, or in the repository while developing.
function inlineFonts(...texts: string[]): string {
  const dirs = [path.join(UI_ROOT, "fonts"), path.join(__dirname, "..", "..", "..", "src", "ui", "public", "fonts")]
  return fontFaces(fontsUsed(...texts), (f) => {
    const dir = dirs.find((d) => fs.existsSync(path.join(d, f.file)))
    return dir ? `data:font/woff2;base64,${fs.readFileSync(path.join(dir, f.file)).toString("base64")}` : ""
  })
}

// The hidden page export draws captions with.
const renderPage = () => (devURL ? new URL("render.html", devURL).toString() : `${APP_ORIGIN}/render.html`)

// Where New project makes them: ~/Movies/io (EYEOH_PROJECTS_DIR elsewhere).
// A project is any folder; ones made before the rename stay where they are,
// in ~/Movies/eyeoh (moving them would break the pictures their designs link).
function projectsHome(): string {
  // (Projects made while it was called jovio stay where they were.)
  const before = path.join(app.getPath("videos"), "jovio")
  return process.env.EYEOH_PROJECTS_DIR || readSettings().projectsDir || (fs.existsSync(before) ? before : path.join(app.getPath("videos"), "jove design"))
}

// freshFolder is a new folder in the projects home, named for a hint
// (numbered if it's taken).
function freshFolder(hint: string): string {
  const root = projectsHome()
  fs.mkdirSync(root, { recursive: true })
  const base = folderName(hint)
  let folder = base
  for (let n = 2; fs.existsSync(path.join(root, folder)); n++) folder = `${base} ${n}`
  const dir = path.join(root, folder)
  fs.mkdirSync(dir)
  // jove made it: it's jove's to delete (what came in was copied in).
  fs.mkdirSync(path.join(dir, EYEOH_DIR), { recursive: true })
  fs.writeFileSync(path.join(dir, EYEOH_DIR, MADE_MARK), new Date().toISOString() + "\n")
  return dir
}

// madeByJovio: a project jove made (New video, or recordings dropped on the
// projects page, copied in), so its folder can go to the Trash; or one in
// the projects folder from before the mark. A folder the creator opened as
// a project is theirs, and jove never deletes it.
const MADE_MARK = "made-by-jovio"
function madeByJovio(dir: string): boolean {
  if (fs.existsSync(path.join(dir, EYEOH_DIR, MADE_MARK))) return true
  return path.resolve(path.dirname(dir)) === path.resolve(projectsHome())
}

function store(): ProjectStore {
  projects ??= new ProjectStore(projectsHome())
  return projects
}

// The speech model `npm run fetch-model` downloads.
function modelPath(): string {
  return process.env.EYEOH_WHISPER_MODEL || path.join(app.getPath("userData"), "models", "ggml-base.en.bin")
}

function tildify(p: string): string {
  const home = os.homedir()
  return p === home || p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p
}

// binDir is where the bundled tools are: inside the app once packaged, else
// resources/bin/<arch> in the repository.
function binDir(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, "bin")
  return path.resolve(__dirname, "..", "..", "..", "resources", "bin", process.arch)
}

function grant(file: string): OpenedVideo {
  const p = path.resolve(file)
  granted.add(p)
  access.allowFile(p)
  return { path: p, name: path.basename(p), url: mediaURL(p) }
}

function openedFile(file: unknown): string {
  if (typeof file !== "string") throw new Error("this needs a file path")
  const p = path.resolve(file)
  if (!granted.has(p)) throw new Error("jove can only read files you opened")
  return p
}

// checkSender refuses calls from anything but jove's own UI, such as a page
// the window was somehow sent to.
function checkSender(e: IpcMainInvokeEvent) {
  const url = e.senderFrame?.url
  if (!url || originOf(url) !== uiOrigin) throw new Error("eyeoh: this page can't use the app")
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  void app.whenReady().then(start)
}

function start() {
  protocol.handle(APP_SCHEME, async (req) => {
    const file = uiFile(req.url, UI_ROOT)
    if (!file) return new Response("not found", { status: 404 })
    const res = await net.fetch(pathToFileURL(file).toString())
    if (!file.endsWith(".html")) return res
    const headers = new Headers(res.headers)
    headers.set("content-security-policy", CSP)
    return new Response(res.body, { status: res.status, headers })
  })
  protocol.handle(MEDIA_SCHEME, (req) => serveMedia(req.url, req.headers.get("range"), access))

  worker = new WorkerClient(path.join(__dirname, "..", "worker", "worker.js"), { [BIN_DIR_ENV]: binDir() })
  void checkPluginLooks() // the creator's plugins: compared before jove can use their looks

  // A file dropped on the canvas: the person chose it as much as from the
  // dialog.
  ipcMain.handle(IPC.openPath, (e, file: unknown, page: unknown, at: unknown): OpenResult => {
    checkSender(e)
    if (typeof file !== "string" || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error("there's no such file")
    return openAny(file, typeof page === "string" ? page : undefined, point(at))
  })

  ipcMain.handle(IPC.placeBoards, (e, moves: unknown): EditResult => {
    checkSender(e)
    if (!Array.isArray(moves) || moves.length === 0 || moves.length > 500) throw new Error("this needs boards to move")
    const clean = moves.map((m) => {
      const p = point(m)
      if (!p || typeof (m as { id?: unknown }).id !== "string") throw new Error("a move needs a board and a spot")
      return { id: (m as { id: string }).id, ...p }
    })
    return store().place(clean)
  })

  ipcMain.handle(IPC.openRecent, (e, dir: unknown) => {
    checkSender(e)
    if (typeof dir !== "string" || !recentProjects().some((p) => p.dir === dir)) throw new Error("that isn't a recent project")
    openProject(dir)
  })

  // Back to the projects page: the project closed, its watch and reading stopped.
  ipcMain.handle(IPC.closeProject, (e) => {
    checkSender(e)
    if (asking.size > 0) throw new Error("the AI is working; wait, or stop it")
    watcher?.close()
    watcher = null
    reading.clear()
    readQueue.length = 0
    projects?.close()
    toUI(IPC.projectChanged)
  })

  ipcMain.handle(IPC.showProject, async (e, dir: unknown) => {
    checkSender(e)
    if (typeof dir !== "string" || !recentProjects().some((p) => p.dir === dir)) throw new Error("that isn't a recent project")
    await shell.openPath(dir)
  })

  // Off the projects page; the folder and everything in it stay.
  ipcMain.handle(IPC.forgetRecent, (e, dir: unknown): RecentProject[] => {
    checkSender(e)
    if (typeof dir !== "string") throw new Error("that isn't a recent project")
    const list = recentProjects().filter((p) => p.dir !== dir).map(({ dir: d, name, openedAt }) => ({ dir: d, name, ...(openedAt ? { openedAt } : {}) }))
    fs.writeFileSync(recentFile(), JSON.stringify(list, null, 2))
    return recentProjects()
  })

  // Pieces: planned from a brief or added by hand, moved between columns,
  // renamed, a planned one taken off. (The AI makes one through ask, with
  // the piece in its context.)
  ipcMain.handle(IPC.addPieces, (e, items: unknown, by: unknown): Piece[] => {
    checkSender(e)
    if (!projects?.project) throw new Error("open a project first")
    if (!Array.isArray(items) || items.length === 0 || items.length > 20) throw new Error("that isn't a list of pieces")
    const kinds = new Set<string>(PIECE_KINDS)
    const list = items.map((it) => {
      const x = (it ?? {}) as Record<string, unknown>
      if (typeof x.title !== "string" || !x.title.trim()) throw new Error("a piece needs a title")
      return { title: x.title, kind: (typeof x.kind === "string" && kinds.has(x.kind) ? x.kind : "video") as PieceKind, ...(typeof x.brief === "string" ? { brief: x.brief } : {}), ...(typeof x.request === "string" ? { request: x.request } : {}) }
    })
    return projects.addPieces(list, by === "hand" ? "hand" : "ai")
  })
  ipcMain.handle(IPC.updatePiece, (e, id: unknown, patch: unknown): Piece[] => {
    checkSender(e)
    if (!projects?.project || typeof id !== "string") throw new Error("open a project first")
    const x = (patch ?? {}) as Record<string, unknown>
    const statuses = new Set<string>(PIECE_STATUSES)
    const kinds = new Set<string>(PIECE_KINDS)
    return projects.updatePiece(id, {
      ...(typeof x.status === "string" && statuses.has(x.status) ? { status: x.status as PieceStatus } : {}),
      ...(typeof x.title === "string" ? { title: x.title } : {}),
      ...(typeof x.brief === "string" ? { brief: x.brief } : {}),
      ...(typeof x.kind === "string" && kinds.has(x.kind) ? { kind: x.kind as PieceKind } : {}),
    })
  })
  ipcMain.handle(IPC.removePiece, (e, id: unknown): Piece[] => {
    checkSender(e)
    if (!projects?.project || typeof id !== "string") throw new Error("open a project first")
    return projects.removePiece(id)
  })

  // A project jove made, deleted: closed if it's open, its folder to the
  // Trash (it can be put back from there), and off the list.
  ipcMain.handle(IPC.deleteProject, async (e, dir: unknown): Promise<RecentProject[]> => {
    checkSender(e)
    if (typeof dir !== "string" || !recentProjects().some((p) => p.dir === dir)) throw new Error("that isn't a recent project")
    if (!madeByJovio(dir)) throw new Error("this folder is yours, not one jove made, so it stays; Remove from list takes it off")
    const open = projects?.dir === path.resolve(dir)
    if (open) {
      if (asking.size > 0) throw new Error("the AI is working; wait, or stop it")
      watcher?.close()
      watcher = null
      reading.clear()
      readQueue.length = 0
      projects?.close()
    }
    // (The smoke test's projects are its own temporary ones: removed, not
    // left in the Trash.)
    if (process.env.EYEOH_SMOKE) fs.rmSync(dir, { recursive: true, force: true })
    else await shell.trashItem(dir)
    const list = recentProjects().filter((p) => p.dir !== dir).map(({ dir: d, name, openedAt }) => ({ dir: d, name, ...(openedAt ? { openedAt } : {}) }))
    fs.writeFileSync(recentFile(), JSON.stringify(list, null, 2))
    writeChannels(readChannels().map((c) => ({ ...c, projects: c.projects.filter((d) => d !== dir) })))
    if (open) toUI(IPC.projectChanged)
    return recentProjects()
  })

  ipcMain.handle(IPC.showProjectsHome, async (e) => {
    checkSender(e)
    fs.mkdirSync(projectsHome(), { recursive: true })
    await shell.openPath(projectsHome())
  })

  // Starting in one step, from the projects page: a folder dropped alone
  // opens as the project; recordings (and pictures, music) get a project
  // of their own in the projects home, named for the brief, and come into
  // it (cloned, so it's instant and takes no space on a Mac's disk).
  ipcMain.handle(IPC.start, (e, paths: unknown, name: unknown, channel: unknown) => {
    checkSender(e)
    if (asking.size > 0) throw new Error("the AI is working; wait, or stop it")
    const list = (Array.isArray(paths) ? paths : []).filter((p): p is string => typeof p === "string" && fs.existsSync(p))
    if (list.length === 0) throw new Error("drop your recordings first")
    const folders = list.filter((p) => fs.statSync(p).isDirectory())
    const files = list.filter((p) => fs.statSync(p).isFile())
    if (files.length === 0 && folders.length === 1) return openProject(folders[0]!)
    if (files.length === 0) throw new Error("drop recordings, or one folder")
    watcher?.close()
    watcher = null
    reading.clear()
    readQueue.length = 0
    projects?.close()
    const hint = typeof name === "string" && name.trim() ? name.trim() : path.basename(files[0]!, path.extname(files[0]!))
    const dir = freshFolder(hint)
    putInChannel(dir, typeof channel === "string" ? channel : undefined)
    openProject(dir)
    for (const f of files) projects!.copyIn(f)
    scheduleScan(0)
  })

  // New video: a new, empty project in the projects home, open; its home
  // asks what we're making, and takes the recordings.
  ipcMain.handle(IPC.newVideo, (e, channel: unknown) => {
    checkSender(e)
    if (asking.size > 0) throw new Error("the AI is working; wait, or stop it")
    watcher?.close()
    watcher = null
    reading.clear()
    readQueue.length = 0
    projects?.close()
    const dir = freshFolder("New video")
    putInChannel(dir, typeof channel === "string" ? channel : undefined)
    openProject(dir)
  })

  // Channels: a list in jove design's own folder; every project is in one.
  ipcMain.handle(IPC.channels, (e): Channel[] => {
    checkSender(e)
    return readChannels()
  })
  ipcMain.handle(IPC.newChannel, (e, name: unknown): Channel[] => {
    checkSender(e)
    if (typeof name !== "string" || !name.trim()) throw new Error("a channel needs a name")
    const list = readChannels()
    list.push({ id: `ch${Date.now().toString(36)}`, name: name.trim().slice(0, 80), projects: [] })
    writeChannels(list)
    return list
  })
  ipcMain.handle(IPC.renameChannel, (e, id: unknown, name: unknown): Channel[] => {
    checkSender(e)
    if (typeof name !== "string" || !name.trim()) throw new Error("a channel needs a name")
    const list = readChannels()
    const c = list.find((x) => x.id === id)
    if (!c) throw new Error("there's no such channel")
    c.name = name.trim().slice(0, 80)
    writeChannels(list)
    return list
  })
  ipcMain.handle(IPC.moveProject, (e, dir: unknown, channel: unknown): Channel[] => {
    checkSender(e)
    if (typeof dir !== "string" || !recentProjects().some((p) => p.dir === dir)) throw new Error("that isn't a recent project")
    if (typeof channel !== "string" || !readChannels().some((c) => c.id === channel)) throw new Error("there's no such channel")
    return putInChannel(dir, channel)
  })

  // Settings.
  const settingsNow = async (): Promise<Settings> => {
    await mcp.refresh().catch(() => {})
    return {
      model: model(),
      models: MODELS,
      keySet: !!process.env.OPENROUTER_API_KEY || (loadSavedKey(), !!process.env.OPENROUTER_API_KEY),
      keyFromEnv,
      projectsDir: tildify(projectsHome()),
      services: { config: tildify(servicesFile()), count: mcp.status().filter((x) => x.state === "connected").length },
      engine: engineNow(),
      claude: { path: findClaude() ? tildify(findClaude()!) : null, model: claudeModel() },
      user: (() => {
        try {
          return os.userInfo().username || "you"
        } catch {
          return "you"
        }
      })(),
    }
  }
  ipcMain.handle(IPC.settings, (e) => {
    checkSender(e)
    return settingsNow()
  })
  ipcMain.handle(IPC.setModel, (e, id: unknown) => {
    checkSender(e)
    if (typeof id !== "string" || !/^[\w.:/-]{3,100}$/.test(id.trim())) throw new Error("that isn't a model id OpenRouter knows (like anthropic/claude-sonnet-5.5)")
    writeSettings({ model: id.trim() })
    assistant = undefined // the next request uses it
    return settingsNow()
  })
  ipcMain.handle(IPC.setEngine, (e, engine: unknown) => {
    checkSender(e)
    if (engine !== "claude-code" && engine !== "openrouter") throw new Error("that isn't an engine")
    if (asking.size > 0) throw new Error("the AI is working; wait, or stop it")
    writeSettings({ engine })
    assistant = undefined // the next request uses it
    return settingsNow()
  })
  ipcMain.handle(IPC.setClaudeModel, (e, m: unknown) => {
    checkSender(e)
    if (typeof m !== "string" || (m.trim() && !/^[\w.:-]{2,80}$/.test(m.trim()))) throw new Error("that isn't a model Claude Code knows (like opus or sonnet)")
    writeSettings({ claudeModel: m.trim() })
    assistant = undefined
    return settingsNow()
  })
  ipcMain.handle(IPC.chooseProjectsDir, async (e) => {
    checkSender(e)
    const options: OpenDialogOptions = { title: "Where new projects go", buttonLabel: "Choose", defaultPath: projectsHome(), properties: ["openDirectory", "createDirectory"] }
    const r = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (!r.canceled && r.filePaths[0]) writeSettings({ projectsDir: r.filePaths[0] })
    return settingsNow()
  })

  ipcMain.handle(IPC.projectState, (e): ProjectState => {
    checkSender(e)
    return projectState()
  })

  // A file dropped on the window: copied into the folder, where the watch
  // finds it (and a recording gets read).
  ipcMain.handle(IPC.copyIn, (e, file: unknown): string => {
    checkSender(e)
    if (typeof file !== "string" || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error("there's no such file")
    const fresh = !projects?.project
    const rel = store().copyIn(file)
    if (fresh) openProject(projects!.dir!)
    else scheduleScan(50)
    return rel
  })

  ipcMain.handle(IPC.recipes, (e) => {
    checkSender(e)
    const own = projects?.dir ? projects.listRecipes() : []
    const theirs = pluginRecipes(plugins()).filter((r) => !own.some((o) => o.name === r.name))
    return [...BUILT_IN_RECIPES.filter((r) => !own.some((o) => o.name === r.name) && !theirs.some((t) => t.name === r.name)), ...theirs, ...own]
  })

  ipcMain.handle(IPC.listFiles, (e): AssetEntry[] => {
    checkSender(e)
    return projects?.dir ? projects.listFiles().map(assetEntry) : []
  })

  ipcMain.handle(IPC.boardFromRecording, (e, sourceId: unknown, page: unknown, at: unknown) => {
    checkSender(e)
    if (typeof sourceId !== "string") throw new Error("this needs a recording")
    const s = store()
    const r = s.addVideoBoard(sourceId, typeof page === "string" ? page : undefined, centred(point(at), s.source(sourceId).width, s.source(sourceId).height))
    for (const b of r.boards) boardSources.set(b.id, sourceId)
    return { ...r, project: projectInfo() }
  })

  // An image in the folder, as a design board at its own size (at most
  // 4096 px on the long side), with no fill behind it.
  ipcMain.handle(IPC.boardFromAsset, (e, file: unknown, page: unknown, at: unknown) => {
    checkSender(e)
    if (typeof file !== "string") throw new Error("this needs an asset")
    const s = store()
    const full = s.filePath(file)
    const img = nativeImage.createFromPath(full)
    if (img.isEmpty()) throw new Error("only images can become boards; ask jove to use the others")
    const size = img.getSize()
    const k = Math.min(1, 4096 / Math.max(size.width, size.height))
    const width = Math.max(16, Math.round(size.width * k))
    const height = Math.max(16, Math.round(size.height * k))
    const name = path.basename(file, path.extname(file)) || "image"
    const r = s.addDesignBoard({ name, width, height, html: `<img src="${mediaURL(full)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`, css: "html, body { background: transparent; }" }, typeof page === "string" ? page : undefined, centred(point(at), width, height))
    return { ...r, project: projectInfo() }
  })

  ipcMain.handle(IPC.undo, (e): EditResult | null => {
    checkSender(e)
    return projects ? projects.undo() : null
  })

  ipcMain.handle(IPC.redo, (e): EditResult | null => {
    checkSender(e)
    return projects ? projects.redo() : null
  })

  ipcMain.handle(IPC.exportBoard, async (e, boardId: unknown, presetArg: unknown): Promise<Exported> => {
    checkSender(e)
    if (typeof boardId !== "string" || !projects) throw new Error("there's no such board")
    const preset: ExportPreset = typeof presetArg === "string" && presetArg in EXPORT_PRESETS ? (presetArg as ExportPreset) : "full"
    const still: DesignExport = typeof presetArg === "string" && presetArg in DESIGN_EXPORTS ? (presetArg as DesignExport) : "png"
    if (asking.has(boardId)) throw new Error("the AI is still working on this board")
    const any = projects.board(boardId)
    const sender = e.sender
    const progress = (overall: number) => {
      if (!sender.isDestroyed()) sender.send(IPC.exportProgress, { boardId, overall })
    }

    // A design board is a PNG (at its size or twice it) or a JPEG.
    if (any.kind === "design") {
      const how = DESIGN_EXPORTS[still]
      progress(0.1)
      const png = await renderHtml(layerDocument(any.html, any.css, any.width, any.height, false, inlineFonts(any.html, any.css)), any.width, any.height, how.ratio)
      // Its target's file rules (a YouTube thumbnail: at most 2 MB): a
      // picture over them goes as a JPEG at the best quality that fits.
      const limit = still !== "png2x" ? targetFor(any)?.maxBytes : undefined
      const { bytes, jpeg } = fitPicture(png, how.format === "jpeg", limit, (q) => nativeImage.createFromBuffer(png).toJPEG(q))
      const dest = projects.exportPath(still === "png2x" ? `${any.name}@2x` : any.name, jpeg ? "jpg" : "png")
      fs.writeFileSync(dest, bytes)
      progress(1)
      exported.add(dest)
      return { file: dest, name: path.basename(dest), displayPath: tildify(dest), kind: "image", width: any.width * how.ratio, height: any.height * how.ratio, durationMs: 0, sizeBytes: fs.statSync(dest).size }
    }

    const board = any
    const dest = projects.exportPath(preset === "full" ? board.name : `${board.name} ${preset}`)
    const encode = encodeFor(board.output, preset)
    const r = await renderVideo(board, dest, encode, progress)
    exported.add(r.file)
    const extras = writeExtras(board, r.file)
    return { file: r.file, name: path.basename(r.file), displayPath: tildify(r.file), kind: "video", width: encode.width, height: encode.height, durationMs: r.durationMs, sizeBytes: r.sizeBytes, ...(extras.length ? { extras } : {}) }
  })

  ipcMain.handle(IPC.newPage, (e, name: unknown): EditResult => {
    checkSender(e)
    const r = store().addPage(typeof name === "string" ? name : undefined)
    access.allowDir(projects!.dir!)
    return r
  })

  ipcMain.handle(IPC.renamePage, (e, pageId: unknown, name: unknown): EditResult => {
    checkSender(e)
    if (typeof pageId !== "string" || typeof name !== "string" || !projects) throw new Error("there's no such page")
    return projects.renamePage(pageId, name)
  })

  ipcMain.handle(IPC.removePage, (e, pageId: unknown): EditResult => {
    checkSender(e)
    if (typeof pageId !== "string" || !projects) throw new Error("there's no such page")
    return projects.removePage(pageId)
  })

  ipcMain.handle(IPC.moveBoard, (e, boardId: unknown, pageId: unknown): EditResult => {
    checkSender(e)
    if (typeof boardId !== "string" || typeof pageId !== "string" || !projects) throw new Error("there's no such board")
    if (asking.has(boardId)) throw new Error("the AI is working on this board")
    return projects.moveBoard(boardId, pageId)
  })

  ipcMain.handle(IPC.duplicateBoard, (e, boardId: unknown): EditResult => {
    checkSender(e)
    if (typeof boardId !== "string" || !projects) throw new Error("there's no such board")
    const r = projects.duplicate(boardId)
    const from = boardSources.get(boardId)
    for (const b of r.boards) if (from && b.kind === "video") boardSources.set(b.id, from)
    return r
  })

  ipcMain.handle(IPC.removeBoard, (e, boardId: unknown): EditResult => {
    checkSender(e)
    if (typeof boardId !== "string" || !projects) throw new Error("there's no such board")
    // Any board can go: a recording is a file in the folder, still there.
    const board = projects.board(boardId)
    if (asking.size > 0) throw new Error("the AI is working; wait, or stop it")
    return projects.apply([{ id: boardId, after: null }], `remove ${board.name}`)
  })

  // The library: looks, effects and transitions, from jove, the creator's
  // library folder and the project.
  ipcMain.handle(IPC.effects, (e): EffectDef[] => {
    checkSender(e)
    return allEffects()
  })

  // Files picked in the media panel, copied into the folder (the watch then
  // reads recordings).
  ipcMain.handle(IPC.addFiles, async (e): Promise<string[]> => {
    checkSender(e)
    if (!projects?.dir) throw new Error("no project is open")
    const options: OpenDialogOptions = { title: "Add files to the project", buttonLabel: "Add", properties: ["openFile", "multiSelections"] }
    const r = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (r.canceled) return []
    return r.filePaths.filter((f) => fs.statSync(f).isFile()).map((f) => projects!.copyIn(f))
  })

  ipcMain.handle(IPC.editServices, async (e) => {
    checkSender(e)
    const file = servicesFile()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify({ mcpServers: {} }, null, 2) + "\n")
    const readme = path.join(path.dirname(file), "README-services.md")
    if (!fs.existsSync(readme)) fs.writeFileSync(readme, SERVICES_README)
    await shell.openPath(file)
  })

  // Keep one of a task's options: the others go, as one step.
  ipcMain.handle(IPC.keepOption, (e, keep: unknown, drop: unknown): EditResult => {
    checkSender(e)
    if (typeof keep !== "string" || !Array.isArray(drop) || !projects) throw new Error("this needs the option to keep")
    if (asking.size > 0) throw new Error("the AI is working; wait, or stop it")
    const kept = projects.board(keep)
    const gone = drop.filter((id): id is string => typeof id === "string" && id !== keep && !!projects!.project!.boards.some((b) => b.id === id))
    return projects.apply(gone.map((id) => ({ id, after: null })), `keep ${kept.name}`)
  })

  ipcMain.handle(IPC.aiStatus, (e): AiStatus => {
    checkSender(e)
    return aiStatus()
  })

  // Planning a production from a brief: what to make, nothing made yet.
  ipcMain.handle(IPC.planProduction, async (e, brief: unknown, context: unknown): Promise<ProductionPlan> => {
    checkSender(e)
    const status = aiStatus()
    if (!status.ready) throw new Error(`the AI isn't set up: ${status.why}`)
    if (typeof brief !== "string" || !brief.trim()) throw new Error("say what we're making")
    if (!projects?.project) throw new Error("open a project first")
    if (asking.size > 0) throw new Error("the AI is already working on something; wait, or stop it")
    const recordings: Recording[] = projects.project.sources.filter((s) => indexes.has(s.id) && !s.still).map((s) => ({ source: s, index: indexOf(s.id)! }))
    if (recordings.length === 0) throw new Error(reading.size > 0 ? "jove is still reading the recordings; plan once they're read" : "add your recordings to the project first")
    const pageArg = (context as { page?: unknown } | null)?.page
    const page = typeof pageArg === "string" && projects.pages.some((p) => p.id === pageArg) ? pageArg : (projects.pages[0]?.id ?? null)
    assistant ??= makeAssistant()
    const controller = new AbortController()
    asking.set("plan", controller)
    try {
      const project = projects.project
      return await assistant.propose(
        brief.trim().slice(0, 4000),
        {
          board: null,
          recording: recordings[0] ?? null,
          boards: project.boards,
          recordings,
          sourceOf: Object.fromEntries(boardSources),
          notes: projects.readNotes(),
          assets: projects.listFiles(),
          brand: brandOf(projects.readNotes()),
          effects: allEffects(),
          turnedAway: turnedAwayLooks(),
          selection: null,
          playheadMs: null,
          takenIds: project.boards.map((b) => b.id),
          takenNames: project.boards.map((b) => b.name),
          pages: project.pages,
          page,
        },
        controller.signal,
      )
    } catch (err) {
      throw new Error(aiError(err, controller.signal.aborted))
    } finally {
      asking.delete("plan")
    }
  })

  ipcMain.handle(IPC.ask, async (e, boardId: unknown, request: unknown, context: unknown): Promise<AskResult> => {
    checkSender(e)
    const status = aiStatus()
    if (!status.ready) throw new Error(`the AI isn't set up: ${status.why}`)
    if (typeof boardId !== "string" || typeof request !== "string" || !request.trim()) throw new Error("this needs a request")
    // With nothing selected (no board id), the AI makes new boards; a project
    // starts for them if there isn't one.
    if (!boardId) access.allowDir(store().ensure("untitled"))
    if (!projects?.project) throw new Error("open something first")
    // One task at a time: the agent works on the whole project.
    if (asking.size > 0) throw new Error("the AI is already working on something; wait, or stop it")
    access.allowDir(projects.dir!)
    const board = boardId ? projects.board(boardId) : null
    // Every recording that's imported; the one a video board plays, or the
    // project's first, is the one "this" means.
    const recordings: Recording[] = projects.project.sources.filter((s) => indexes.has(s.id)).map((s) => ({ source: s, index: indexOf(s.id)! }))
    const sourceId = board?.kind === "video" ? boardSources.get(boardId) : recordings[0]?.source.id
    const index = sourceId ? indexOf(sourceId) : undefined
    if (board?.kind === "video" && (!sourceId || !index)) throw new Error("this recording hasn't been imported yet")
    const recording: Recording | null = sourceId && index ? { source: projects.source(sourceId), index } : null
    const ctx = (context ?? {}) as { selection?: { first?: unknown; last?: unknown } | null; playheadMs?: unknown }
    const first = Number(ctx.selection?.first)
    const last = Number(ctx.selection?.last)
    const selection = recording && Number.isInteger(first) && Number.isInteger(last) && first >= 0 && last >= first && last < recording.index.words.length ? { first, last } : null
    const playheadMs = typeof ctx.playheadMs === "number" && Number.isFinite(ctx.playheadMs) ? Math.max(0, Math.round(ctx.playheadMs)) : null
    const el = (ctx as { element?: { path?: unknown; html?: unknown } | null }).element
    const element = el && typeof el.path === "string" && typeof el.html === "string" ? { path: el.path.slice(0, 100), html: el.html.slice(0, 4000) } : null
    const point = pointFrom((ctx as { point?: unknown }).point)
    // Where the creator pointed, on the recording's frame, marked.
    const pointFrame = point?.recording && indexes.has(point.recording.sourceId) ? await markedFrame(point.recording.sourceId, point.recording.ms, point.recording.x, point.recording.y).catch(() => undefined) : undefined
    const chat = typeof (ctx as { chat?: unknown }).chat === "string" ? String((ctx as { chat: string }).chat).slice(0, 80) : boardId
    const pageArg = (ctx as { page?: unknown }).page
    const page = typeof pageArg === "string" && projects.pages.some((p) => p.id === pageArg) ? pageArg : (projects.pages[0]?.id ?? null)

    assistant ??= makeAssistant()
    // The connected services, as they are now (the config may have changed).
    await mcp.refresh().catch(() => {})
    const extraTools = mcp.tools().map((t) => ({ name: t.agentName, description: `[${t.server}] ${t.description}`.slice(0, 1024), input_schema: t.inputSchema as Anthropic.Tool.InputSchema }))
    const controller = new AbortController()
    asking.set(boardId, controller)
    const sender = e.sender
    const send = (ev: { step?: string; boards?: unknown; plan?: unknown; question?: unknown }) => {
      if (!sender.isDestroyed()) sender.send(IPC.aiProgress, { boardId, ...ev })
    }
    // The piece it makes (a planned one, from Make), or the board it changes,
    // whose piece goes back to making until it's done.
    const pieceArg = (ctx as { piece?: unknown }).piece
    const claim = typeof pieceArg === "string" && projects.pieces.some((x) => x.id === pieceArg && !x.board) ? pieceArg : undefined
    projects.beginRun(claim, boardId ? [boardId] : [])
    const project = projects.project
    // The project as it was, for the task's checkpoints.
    const before = JSON.parse(JSON.stringify({ boards: project.boards, pages: project.pages })) as { boards: Board[]; pages: Page[] }
    try {
      const r = await assistant.ask(
        request.slice(0, 4000),
        {
          board,
          recording,
          boards: project.boards,
          recordings,
          sourceOf: Object.fromEntries(boardSources),
          notes: projects.readNotes(),
          assets: projects.listFiles(),
          brand: brandOf(projects.readNotes()),
          effects: allEffects(),
          turnedAway: turnedAwayLooks(),
          extraTools,
          selection,
          playheadMs,
          element,
          point,
          ...(pointFrame ? { pointFrame } : {}),
          takenIds: project.boards.map((b) => b.id),
          takenNames: project.boards.map((b) => b.name),
          pages: project.pages,
          page,
        },
        {
          step: (step) => send({ step }),
          draft: (boards) => send({ boards }),
          plan: (plan) => send({ plan }),
          lookAt: (atMs, sid) => worker!.call("frame", { file: projects!.proxyPath(sid ?? recording!.source.id), atMs, width: 768 }),
          moment: (b, atMs) => renderMoment(b, atMs),
          check: (b) => checkBoard(b, checkEnv()),
          saveLane: (sid, lane) => {
            // A judgement lane, beside the measured ones; the next import gives it back.
            const file = path.join(projects!.indexDir(sid), `${lane.lane}.json`)
            fs.mkdirSync(path.dirname(file), { recursive: true })
            fs.writeFileSync(file, JSON.stringify(lane))
            const idx = indexOf(sid)
            if (idx) idx.lanes = [...(idx.lanes ?? []).filter((l) => l.lane !== lane.lane), lane]
          },
          render: async (d) => {
            const png = await renderHtml(layerDocument(d.html, d.css, d.width, d.height, false, inlineFonts(d.html, d.css)), d.width, d.height)
            return smallJpeg(nativeImage.createFromBuffer(png))
          },
          lookAtAsset: (file) => lookAtAsset(file),
          assetUrl: (file) => mediaURL(projects!.filePath(file)),
          remember: (note) => projects!.remember(note),
          writeNotes: (text) => projects!.writeNotes(text),
          setBrand: (section) => projects!.setBrand(section),
          saveRecipe: (name, description, prompt) => projects!.saveRecipe(name, description, prompt),
          saveComponent: (c) => {
            projects!.saveComponent(c)
            registerComponents([...pluginComponents(plugins()), ...projects!.listComponents()])
          },
          writeTextFile: (file, text) => projects!.writeTextFile(file, text),
          callExtra: (name, input) => callService(name, input),
          sourceFor: async (which, fit) => {
            const id = await sourceFor(which, fit)
            const src = projects!.source(id)
            return { source: src, index: indexOf(id)! }
          },
          soundMs: async (file) => {
            await knowSound(file)
            return soundLengths.get(file.replace(/^@/, "")) ?? 0
          },
          saveEffect: (d) => {
            fs.mkdirSync(libraryDir(), { recursive: true })
            fs.writeFileSync(path.join(libraryDir(), `${d.slug}.md`), effectFile(d))
          },
          loadChat: () => projects!.readChat(chat) as SavedConversation | null,
          saveChat: (c) => projects!.writeChat(chat, c),
          askCreator: (question, options) =>
            new Promise<string>((resolve, reject) => {
              const id = `q${++questionCount}`
              questions.set(id, (answer) => {
                questions.delete(id)
                send({ question: null })
                resolve(answer)
              })
              controller.signal.addEventListener(
                "abort",
                () => {
                  if (!questions.delete(id)) return
                  send({ question: null })
                  reject(new Error("stopped"))
                },
                { once: true },
              )
              send({ question: { id, text: question, options } })
            }),
          grabFrame: async (atMs, sid) => {
            // Full size from the recording itself, into the project, where the
            // canvas and export can load it.
            const src = sid ? projects!.source(sid) : recording!.source
            const data = await worker!.call("frame", { file: src.file, atMs, width: Math.min(1920, src.width - (src.width % 2)) })
            const file = path.join(projects!.mediaDir, "frames", `${src.id}-${atMs}.jpg`)
            fs.mkdirSync(path.dirname(file), { recursive: true })
            fs.writeFileSync(file, Buffer.from(data, "base64"))
            return { url: mediaURL(file), data }
          },
          signal: controller.signal,
        },
        chat,
      )
      // Someone may have edited a board it changed by hand meanwhile; don't
      // undo that. (Moving it on the canvas doesn't count, and stays.)
      const unplaced = (b: Board) => JSON.stringify({ ...b, at: undefined })
      for (const b of r.boards) {
        const before = project.boards.find((x) => x.id === b.id)
        const now = projects.project?.boards.find((x) => x.id === b.id)
        if (before && (!now || unplaced(now) !== unplaced(before))) throw new Error(`"${before.name}" changed while the AI worked, so its edit wasn't applied; ask again`)
      }
      const where = (id: string) => projects!.project!.boards.find((x) => x.id === id)?.at
      const result = projects.apply(r.boards.map((b) => ({ id: b.id, after: { ...b, at: where(b.id) ?? b.at } })), r.actions.length > 0 ? r.actions.join(", ") : "the AI's edit", r.pages ?? undefined)
      // A version the AI made plays the same recording.
      for (const [id, src] of Object.entries(r.sourceOf)) boardSources.set(id, src)
      for (const b of result.boards) if (b.kind === "video" && !boardSources.has(b.id) && recording) boardSources.set(b.id, recording.source.id)
      // Its checkpoints, to go back to any step.
      let task: string | null = null
      if (result.boards.length > 0 && r.checkpoints.length > 0) {
        task = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
        try {
          projects.writeCheckpoints(task, checkpointsOf(task, request.slice(0, 200), r.actions, before.boards, before.pages, r.checkpoints))
        } catch {
          task = null // undo still takes back the whole task
        }
      }
      // What it made or changed is in review.
      projects.endRun(result.boards.map((b) => b.id))
      return { result: { ...result, pieces: projects.pieces }, reply: r.reply, actions: r.actions, costUsd: r.costUsd, plan: r.plan, task, checks: r.checks }
    } catch (err) {
      throw new Error(aiError(err, controller.signal.aborted))
    } finally {
      projects?.endRun()
      asking.delete(boardId)
    }
  })

  ipcMain.handle(IPC.forgetChat, (e, chat: unknown) => {
    checkSender(e)
    if (typeof chat === "string") {
      assistant?.forget(chat)
      projects?.removeChat(chat)
    }
  })

  ipcMain.handle(IPC.rewindTask, (e, task: unknown, step: unknown): EditResult => {
    checkSender(e)
    if (typeof task !== "string" || typeof step !== "number" || !projects?.project) throw new Error("this needs a task and a step")
    if (asking.size > 0) throw new Error("the AI is working; wait, or stop it")
    const cp = projects.readCheckpoints(task) as TaskCheckpoints | null
    if (!cp || !Array.isArray(cp.after) || !cp.before) throw new Error("this task's steps weren't kept")
    const { changes, pages } = rewind(cp, step, projects.project.boards, projects.project.pages)
    const label = step < 0 ? `back to before "${cp.request.length > 40 ? `${cp.request.slice(0, 40)}…` : cp.request}"` : `back to after ${cp.steps[step] ?? `step ${step + 1}`}`
    return projects.apply(changes, label, pages)
  })

  ipcMain.handle(IPC.chats, (e) => {
    checkSender(e)
    const dir = projects?.dir
    if (!dir) throw new Error("no project is open")
    return { dir, chats: projects!.readChats() }
  })

  // The window's chats, for the project it says: a write meant for the
  // project that was open before is dropped.
  ipcMain.handle(IPC.saveChats, (e, dir: unknown, list: unknown) => {
    checkSender(e)
    if (!projects?.dir || dir !== projects.dir || !Array.isArray(list)) return
    const kept = list.slice(-200)
    if (JSON.stringify(kept).length > 8_000_000) throw new Error("the chats are too large to keep")
    projects.writeChats(kept)
  })

  ipcMain.handle(IPC.stopAsking, (e, boardId: unknown) => {
    checkSender(e)
    if (typeof boardId === "string") asking.get(boardId)?.abort()
  })

  // The OpenRouter key, entered in eyeoh: checked with OpenRouter, then kept.
  ipcMain.handle(IPC.setApiKey, async (e, key: unknown): Promise<AiStatus> => {
    checkSender(e)
    if (typeof key !== "string" || !/^sk-or-[A-Za-z0-9_-]{20,}$/.test(key.trim())) throw new Error("that doesn't look like an OpenRouter key (sk-or-…)")
    const res = await net.fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${key.trim()}` } })
    if (res.status === 401 || res.status === 403) throw new Error("OpenRouter didn't accept that key")
    if (!res.ok) throw new Error(`OpenRouter couldn't check the key (${res.status})`)
    saveKey(key.trim())
    return aiStatus()
  })

  ipcMain.handle(IPC.answerAgent, (e, id: unknown, answer: unknown) => {
    checkSender(e)
    if (typeof id === "string" && typeof answer === "string") questions.get(id)?.(answer.slice(0, 2000))
  })

  ipcMain.handle(IPC.openAssets, async (e) => {
    checkSender(e)
    store().ensure("untitled")
    const err = await shell.openPath(projects!.dir!)
    if (err) throw new Error(err)
  })

  ipcMain.handle(IPC.showFile, (e, file: unknown) => {
    checkSender(e)
    if (typeof file !== "string" || !exported.has(file)) throw new Error("jove can only show files it exported")
    shell.showItemInFolder(file)
  })

  if (smoke && process.platform === "darwin") app.dock?.hide()
  // While developing, jove runs inside Electron's own app, which puts
  // Electron's icon in the Dock: show jove's. A packaged app has its own.
  else if (process.platform === "darwin" && !app.isPackaged) app.dock?.setIcon(path.join(__dirname, "..", "..", "..", "resources", "icon.png"))
  createWindow()
  if (smoke) {
    // The self-check plays its spoken test recording: silently, so a run
    // doesn't talk out loud on the creator's Mac.
    win!.webContents.setAudioMuted(true)
    void runSmoke({ win: win!, open: (file) => openProject(path.dirname(file)), binDir: binDir(), modelPath: modelPath(), hooks: smokeHooks })
  }
  else {
    // The folder it's started on (or the folder of a file it's given), as
    // `claude` works where it's started; else the last project.
    const dir = projectFolderIn(process.argv.slice(1), app.getAppPath()) ?? recentProjects()[0]?.dir
    if (dir) openProject(dir)
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}

function createWindow() {
  win = new BrowserWindow({
    // On macOS, no title bar: the traffic lights sit at the top left, in the
    // canvas's Pages pill (or the Files drawer), which leave room for them.
    ...(process.platform === "darwin" ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 18, y: 18 } } : {}),
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 520,
    title: "eyeoh",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: !smoke,
      additionalArguments: [`--eyeoh-origin=${uiOrigin}`],
    },
  })
  const w = win
  if (!smoke) w.once("ready-to-show", () => w.show())
  // The window only ever shows jove's UI. Web links open in the browser.
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: "deny" }
  })
  w.webContents.on("will-navigate", (e, url) => {
    if (originOf(url) === uiOrigin) return
    e.preventDefault()
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
  })
  void w.loadURL(devURL ?? `${APP_ORIGIN}/index.html`)
}

// `jove demo.mov` while jove is open: the running copy opens the file.
app.on("second-instance", (_e, argv) => {
  const dir = projectFolderIn(argv.slice(1), app.getAppPath())
  if (dir && dir !== projects?.dir) openProject(dir)
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
})

// macOS: a video dropped on the Dock icon or opened with "Open With".
app.on("open-file", (e, file) => {
  e.preventDefault()
  const dir = projectFolderIn([file], app.getAppPath())
  if (dir && dir !== projects?.dir) app.isReady() ? openProject(dir) : app.once("ready", () => openProject(dir))
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit()
})

app.on("will-quit", () => {
  worker?.stop()
  void mcp.close()
})

// aiError says what went wrong with a request in words a person can act on.
function aiError(err: unknown, stopped: boolean): string {
  if (stopped || err instanceof Anthropic.APIUserAbortError) return "stopped"
  if (err instanceof Anthropic.AuthenticationError) return "OpenRouter didn't accept the key; add it again"
  if (err instanceof Anthropic.RateLimitError) return "OpenRouter is limiting requests; try again in a moment"
  if (err instanceof Anthropic.APIConnectionError) return "couldn't reach OpenRouter; check the connection"
  if (err instanceof Anthropic.APIError) return err.status === 402 ? "the OpenRouter account is out of credits" : `OpenRouter said ${err.status ?? "no"}: ${err.message}`
  return err instanceof Error ? err.message : String(err)
}
