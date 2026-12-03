// A project is a folder, as a repo is for Claude Code: the creator's files,
// organised however they like (recordings, logos, music, notes), the notes
// at the top (what jove should know about the channel, read before every
// task, as Claude Code reads CLAUDE.md), exports/ for what jove renders, and
// jove's own working files hidden in .jovio/, as git keeps .git: the edit
// (project.json), working copies (media/) and what jove knows about each
// recording (index/). Recordings inside the folder are saved by their path
// in it, so the folder can move.
// Pure Node, so it's tested without Electron.
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import type { CustomComponent } from "../shared/components"
import { parseEffectFile, type EffectDef } from "../shared/library"
import { recipeFile, recipeName, recipeText, type Recipe } from "../shared/recipes"
import { applyEdit, type Edit } from "../shared/edit"
import { shortOf } from "../shared/timeline"
import type { EditResult, ProbeResult } from "../shared/ipc"
import type { Word } from "../shared/media-index"
import { migrateProject } from "../shared/migrate"
import { BOARD_GAP, boardSize, designBoardFor, DESIGN_SIZES, emptyProject, freeSpot, pageOf, pieceKindOf, Project, PROJECT_FORMAT, versionOf, videoBoardFor, type Aspect, type At, type Board, type DesignBoard, type DesignSize, type Page, type Piece, type PieceKind, type PieceStatus, type Source, type VideoBoard } from "../shared/project"

// A change, kept for undo and redo: each board it touched, before and after.
// null means the board wasn't there (made, or removed, by the change).
interface Change {
  boards: Array<{ id: string; before: Board | null; after: Board | null }>
  pages?: { before: Page[]; after: Page[] }
  label: string
}

// BoardChange asks for a board to become after: added if it's new, removed
// if after is null.
// readEffectDir reads a folder of effect files; one that doesn't read is
// left out (and said why, once, in the console).
export function readEffectDir(dir: string, origin: EffectDef["origin"]): EffectDef[] {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".md") && f.toLowerCase() !== "readme.md")
      .sort()
      .flatMap((f) => {
        try {
          return [parseEffectFile(f.slice(0, -3), fs.readFileSync(path.join(dir, f), "utf8"), origin)]
        } catch (e) {
          console.warn(`eyeoh: ${path.join(dir, f)}: ${e instanceof Error ? e.message : String(e)}`)
          return []
        }
      })
  } catch {
    return []
  }
}

// migrateFolder brings a project from before the renames (eyeoh became io,
// then jove): its hidden folder, with the paths saved in its files
// (pictures in designs link to its media, recordings made from pictures live
// in it), and its notes, once a visible EYEOH.md, moved inside.
function migrateFolder(abs: string) {
  const now = path.join(abs, EYEOH_DIR)
  const old = [".io", ".eyeoh"].map((d) => path.join(abs, d)).find((d) => fs.existsSync(d))
  if (old && !fs.existsSync(now)) {
    fs.renameSync(old, now)
    for (const rel of fs.readdirSync(now, { recursive: true }) as string[]) {
      if (!rel.endsWith(".json")) continue
      const f = path.join(now, rel)
      try {
        const text = fs.readFileSync(f, "utf8")
        let next = text
        for (const was of [".io", ".eyeoh"]) next = next.split(`%2F${was}%2F`).join(`%2F${EYEOH_DIR}%2F`).split(`/${was}/`).join(`/${EYEOH_DIR}/`).split(`"${was}/`).join(`"${EYEOH_DIR}/`)
        if (next !== text) fs.writeFileSync(f, next)
      } catch {
        // not a file it can read
      }
    }
  }
  const oldNotes = path.join(abs, "EYEOH.md")
  const notes = path.join(abs, NOTES_FILE)
  if (fs.existsSync(oldNotes) && !fs.existsSync(notes)) {
    fs.mkdirSync(path.dirname(notes), { recursive: true })
    fs.renameSync(oldNotes, notes)
  }
}

const MAX_CHECKPOINTS = 40 // tasks whose steps are kept

export interface BoardChange {
  id: string
  after: Board | null
}

const MAX_UNDO = 200

export class ProjectStore {
  private current: { dir: string; project: Project } | null = null
  // While the AI works (one run, from a request to its answer): the piece
  // it's making (a planned one, which takes the first board it makes), and
  // the pieces it made or changed, to be in review when it's done.
  private run: { claim?: string; touched: Set<string> } | null = null
  private undone: Change[] = []
  private done: Change[] = []

  constructor(readonly root: string) {}

  get dir(): string | null {
    return this.current?.dir ?? null
  }

  get project(): Project | null {
    return this.current?.project ?? null
  }

  // ensure returns the open project's folder, making a new one (named
  // after nameHint, in the default place) if none is open.
  ensure(nameHint: string): string {
    if (this.current) return this.current.dir
    const base = folderName(nameHint)
    fs.mkdirSync(this.root, { recursive: true })
    let name = base
    for (let n = 2; fs.existsSync(path.join(this.root, name)); n++) name = `${base} ${n}`
    this.open(path.join(this.root, name))
    return this.current!.dir
  }

  // open opens a folder as the project: the one saved in it, or a new one
  // named after it. Undo starts afresh.
  open(dir: string): Project {
    const abs = path.resolve(dir)
    migrateFolder(abs)
    fs.mkdirSync(path.join(abs, EYEOH_DIR, "media"), { recursive: true })
    fs.mkdirSync(path.join(abs, EYEOH_DIR, "index"), { recursive: true })
    if (!fs.existsSync(path.join(abs, NOTES_FILE))) fs.writeFileSync(path.join(abs, NOTES_FILE), NOTES_TEMPLATE)
    const file = path.join(abs, EYEOH_DIR, "project.json")
    let project = emptyProject(path.basename(abs) || "untitled")
    if (fs.existsSync(file)) {
      // Saved by an older jove design: brought up to date, the file as it
      // was kept beside it (project.format-<n>.json). By a newer one: not
      // opened, so it isn't saved over (src/shared/migrate.ts).
      const { project: current, from } = migrateProject(JSON.parse(fs.readFileSync(file, "utf8")))
      const saved = Project.parse(current)
      if (from < PROJECT_FORMAT) fs.copyFileSync(file, path.join(abs, EYEOH_DIR, `project.format-${from}.json`))
      project = { ...saved, sources: saved.sources.map((s) => ({ ...s, file: path.isAbsolute(s.file) ? s.file : path.join(abs, s.file) })) }
    }
    this.current = { dir: abs, project }
    this.done = []
    this.undone = []
    this.save()
    return project
  }

  close() {
    this.current = null
    this.done = []
    this.undone = []
  }

  // The notes: the notes, what jove should know about the channel.
  get notesPath(): string {
    return path.join(this.need(), NOTES_FILE)
  }

  readNotes(): string {
    try {
      return fs.readFileSync(this.notesPath, "utf8")
    } catch {
      return ""
    }
  }

  writeNotes(text: string) {
    fs.writeFileSync(this.notesPath, text.endsWith("\n") ? text : `${text}\n`)
  }

  // remember adds a line to the notes, under "Notes".
  remember(note: string) {
    const text = this.readNotes() || NOTES_TEMPLATE
    const line = `- ${note.trim().replace(/\s+/g, " ")}`
    const at = text.search(/^## Notes[ \t]*$/m)
    if (at < 0) return this.writeNotes(`${text.trimEnd()}\n\n## Notes\n${line}\n`)
    // At the end of the Notes section, in the order they were told.
    const next = text.indexOf("\n## ", at + 1)
    const end = next < 0 ? text.length : next
    this.writeNotes(`${text.slice(0, end).trimEnd()}\n${line}\n${next < 0 ? "" : `\n${text.slice(next + 1)}`}`)
  }

  // setBrand writes the notes' Brand section, in place (or before Notes).
  setBrand(section: string) {
    const text = this.readNotes() || NOTES_TEMPLATE
    const at = text.search(/^## Brand[ \t]*$/m)
    if (at >= 0) {
      const next = text.indexOf("\n## ", at + 1)
      return this.writeNotes(`${text.slice(0, at)}${section}\n${next < 0 ? "" : `\n${text.slice(next + 1)}`}`)
    }
    const notes = text.search(/^## Notes[ \t]*$/m)
    this.writeNotes(notes >= 0 ? `${text.slice(0, notes)}${section}\n\n${text.slice(notes)}` : `${text.trimEnd()}\n\n${section}\n`)
  }

  // Chats, as Claude Code keeps sessions: the list the creator sees, in
  // .jovio/chats.json, and each chat's conversation with the agent, in
  // .jovio/chats/<id>.json.
  readChats(): unknown[] {
    try {
      const list: unknown = JSON.parse(fs.readFileSync(path.join(this.need(), EYEOH_DIR, "chats.json"), "utf8"))
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }

  writeChats(list: unknown[]) {
    const file = path.join(this.need(), EYEOH_DIR, "chats.json")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(list) + "\n")
  }

  private chatFile(id: string): string {
    if (!/^[a-z0-9_-]{1,80}$/i.test(id)) throw new Error(`"${id}" isn't a chat`)
    return path.join(this.need(), EYEOH_DIR, "chats", `${id}.json`)
  }

  readChat(id: string): unknown {
    try {
      return JSON.parse(fs.readFileSync(this.chatFile(id), "utf8"))
    } catch {
      return null
    }
  }

  writeChat(id: string, conversation: unknown) {
    const file = this.chatFile(id)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(conversation) + "\n")
  }

  removeChat(id: string) {
    try {
      fs.rmSync(this.chatFile(id), { force: true })
    } catch {
      // not a chat
    }
  }

  // Each task's checkpoints, in .jovio/checkpoints/<id>.json: the latest
  // ones (older tasks can still be undone, one whole task at a time).
  writeCheckpoints(id: string, checkpoints: unknown) {
    if (!/^[a-z0-9_-]{1,80}$/i.test(id)) throw new Error(`"${id}" isn't a task`)
    const dir = path.join(this.need(), EYEOH_DIR, "checkpoints")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(checkpoints) + "\n")
    const kept = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => ({ f, at: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.at - a.at)
    for (const { f } of kept.slice(MAX_CHECKPOINTS)) fs.rmSync(path.join(dir, f), { force: true })
  }

  readCheckpoints(id: string): unknown {
    if (!/^[a-z0-9_-]{1,80}$/i.test(id)) return null
    try {
      return JSON.parse(fs.readFileSync(path.join(this.need(), EYEOH_DIR, "checkpoints", `${id}.json`), "utf8"))
    } catch {
      return null
    }
  }

  // The project's own effects, in .jovio/effects/<slug>.md (the creator's
  // library, for every project, is read by main).
  listEffects(): EffectDef[] {
    return readEffectDir(path.join(this.need(), EYEOH_DIR, "effects"), "project")
  }

  // The project's own components, in .jovio/components/<kind>.json.
  listComponents(): CustomComponent[] {
    const dir = path.join(this.need(), EYEOH_DIR, "components")
    try {
      return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .flatMap((f) => {
          try {
            return [JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as CustomComponent]
          } catch {
            return []
          }
        })
    } catch {
      return []
    }
  }

  saveComponent(c: CustomComponent) {
    const dir = path.join(this.need(), EYEOH_DIR, "components")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${c.kind}.json`), JSON.stringify(c, null, 2) + "\n")
  }

  // The project's own recipes, in .jovio/recipes/<name>.md.
  listRecipes(): Recipe[] {
    const dir = path.join(this.need(), EYEOH_DIR, "recipes")
    try {
      return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".md"))
        .sort()
        .map((f) => recipeFile(f.slice(0, -3), fs.readFileSync(path.join(dir, f), "utf8")))
    } catch {
      return []
    }
  }

  saveRecipe(name: string, description: string, prompt: string): string {
    const clean = recipeName(name)
    if (!clean) throw new Error("a recipe needs a name of letters, numbers and dashes")
    const dir = path.join(this.need(), EYEOH_DIR, "recipes")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${clean}.md`), recipeText({ description, prompt }))
    return clean
  }

  // writeTextFile writes text (Markdown, plain text, subtitles, CSV, JSON)
  // to a file in the folder, never in .jovio, and returns its path there.
  writeTextFile(rel: string, text: string): string {
    const root = this.need()
    const clean = rel.replace(/^@/, "").replace(/^\/+/, "")
    const full = path.resolve(root, clean)
    if (!full.startsWith(root + path.sep) || full.startsWith(path.join(root, EYEOH_DIR) + path.sep)) throw new Error(`"${rel}" isn't in the project folder`)
    if (!/\.(md|txt|srt|vtt|csv|json)$/i.test(full)) throw new Error("jove writes text files only: .md, .txt, .srt, .vtt, .csv or .json")
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, text.endsWith("\n") ? text : `${text}\n`)
    return path.relative(root, full).split(path.sep).join("/")
  }

  // The folder's own files, as the creator sees them: everything but what's
  // hidden (.jovio, dotfiles), a few levels down.
  listFiles(): Asset[] {
    const root = this.need()
    const out: Asset[] = []
    const walk = (dir: string, depth: number) => {
      let entries: fs.Dirent[] = []
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (out.length >= 500 || e.name.startsWith(".")) continue
        const full = path.join(dir, e.name)
        if (e.isDirectory()) {
          if (depth < 3) walk(full, depth + 1)
        } else if (e.isFile()) {
          out.push({ path: path.relative(root, full).split(path.sep).join("/"), kind: assetKind(e.name), bytes: fs.statSync(full).size })
        }
      }
    }
    walk(root, 0)
    return out
  }

  // filePath is a file in the folder, by its path there, refusing anything
  // outside it or in jove's hidden files.
  filePath(rel: string): string {
    const root = this.need()
    const full = path.resolve(root, rel.replace(/^@/, ""))
    if (!full.startsWith(root + path.sep) || full.startsWith(path.join(root, EYEOH_DIR) + path.sep)) throw new Error(`"${rel}" isn't in the project folder`)
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new Error(`there's no "${rel}" in the project folder`)
    return full
  }

  // inside says whether a file is in the folder (not in .jovio).
  inside(file: string): boolean {
    const root = this.current?.dir
    const full = path.resolve(file)
    return !!root && full.startsWith(root + path.sep) && !full.startsWith(path.join(root, EYEOH_DIR) + path.sep)
  }

  get mediaDir(): string {
    return path.join(this.need(), EYEOH_DIR, "media")
  }

  // addVideo adds a recording as a source with a board that plays it whole.
  // A recording that's already in the project returns its first board.
  addVideo(file: string, info: ProbeResult): { sourceId: string; boardId: string; created: boolean } {
    const abs = path.resolve(file)
    const stem = path.basename(abs, path.extname(abs))
    this.ensure(stem)
    const p = this.current!.project
    const id = sourceId(abs)
    const existing = p.boards.find((b) => b.kind === "video" && b.clips.some((c) => c.source === id))
    if (p.sources.some((s) => s.id === id) && existing) return { sourceId: id, boardId: existing.id, created: false }
    const source: Source = {
      id,
      file: abs,
      durationMs: info.durationMs,
      width: info.width || 1920,
      height: info.height || 1080,
      fps: info.fps || 30,
      hasAudio: info.hasAudio,
    }
    let boardId = `b${p.boards.length + 1}`
    for (let n = p.boards.length + 2; p.boards.some((b) => b.id === boardId); n++) boardId = `b${n}`
    let name = stem || "video"
    for (let n = 2; p.boards.some((b) => b.name === name); n++) name = `${stem} ${n}`
    // The recording gets a page of its own, named after it.
    const page: Page = { id: this.newPageId(), name: this.newPageName(stem || "video") }
    const next: Project = {
      ...p,
      sources: p.sources.some((s) => s.id === id) ? p.sources : [...p.sources, source],
      boards: [...p.boards, { ...videoBoardFor(boardId, name, source), page: page.id, at: { x: 0, y: 0 } }],
      pages: [...p.pages, page],
    }
    this.current!.project = Project.parse(next)
    this.save()
    return { sourceId: id, boardId, created: true }
  }

  // addSource imports a recording into the project, without a board: it's
  // an asset to make boards from. Importing it again is harmless.
  // still: the picture it was made from, for a picture made into a video.
  addSource(file: string, info: ProbeResult, still?: string): { sourceId: string; created: boolean } {
    const abs = path.resolve(file)
    this.ensure(path.basename(abs, path.extname(abs)))
    const p = this.current!.project
    const id = sourceId(abs)
    if (p.sources.some((s) => s.id === id)) return { sourceId: id, created: false }
    const source: Source = { id, file: abs, durationMs: info.durationMs, width: info.width || 1920, height: info.height || 1080, fps: info.fps || 30, hasAudio: info.hasAudio, ...(still ? { still } : {}) }
    this.current!.project = Project.parse({ ...p, sources: [...p.sources, source] })
    this.save()
    return { sourceId: id, created: true }
  }

  // addVideoBoard makes a video board that plays a recording whole, on a
  // page (where it was dropped, if it was), as a change that can be undone.
  addVideoBoard(sourceId: string, pageId?: string, at?: At, name?: string): EditResult {
    const source = this.source(sourceId)
    const stem = path.basename(source.file, path.extname(source.file)) || "video"
    const page = this.pageFor(pageId)
    const board: VideoBoard = { ...videoBoardFor(this.newBoardId("b"), this.newBoardName(name ?? stem), source), page: page.id, ...(at ? { at } : {}) }
    return this.apply([{ id: board.id, after: board }], `new ${board.name}`, page.pages)
  }

  // copyIn copies a file into the folder, under its own name (numbered if
  // that's taken), and returns its path there; one already in it stays put.
  copyIn(file: string): string {
    const dir = this.ensure(path.basename(file, path.extname(file)))
    const rel = (f: string) => path.relative(dir, f).split(path.sep).join("/")
    if (this.inside(file)) return rel(path.resolve(file))
    const ext = path.extname(file)
    const base = path.basename(file, ext)
    let dest = path.join(dir, `${base}${ext}`)
    for (let n = 2; fs.existsSync(dest); n++) dest = path.join(dir, `${base} ${n}${ext}`)
    // A clone where the disk can (APFS): instant, and no extra space until
    // one of them changes.
    fs.copyFileSync(file, dest, fs.constants.COPYFILE_FICLONE)
    return rel(dest)
  }

  board(id: string): Board {
    const b = this.current?.project.boards.find((x) => x.id === id)
    if (!b) throw new Error(`there's no board "${id}"`)
    return b
  }

  videoBoard(id: string): VideoBoard {
    const b = this.board(id)
    if (b.kind !== "video") throw new Error(`"${b.name}" isn't a video board`)
    return b
  }

  source(id: string): Source {
    const s = this.current?.project.sources.find((x) => x.id === id)
    if (!s) throw new Error(`there's no source "${id}"`)
    return s
  }

  // pinWords copies a recording's words into the recipe (docs/program.md,
  // "What the index tells jove goes into the recipe as values"): a file
  // named by what's in it, and the source pointing at it. Once only: a
  // recording already pinned keeps its words, whatever the index says
  // later. Not a change to undo, as a lockfile being written isn't.
  pinWords(sourceId: string, words: Word[]): boolean {
    const p = this.current?.project
    const src = p?.sources.find((s) => s.id === sourceId)
    if (!p || !src || (src.words && this.readWords(src.words.hash))) return false
    const items = words.map((w) => ({ text: w.text, startMs: w.startMs, endMs: w.endMs }))
    const body = JSON.stringify({ format: 1, words: items })
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 16)
    const file = path.join(this.need(), EYEOH_DIR, "words", `${hash}.json`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (!fs.existsSync(file)) {
      fs.writeFileSync(`${file}.part`, body)
      fs.renameSync(`${file}.part`, file)
    }
    this.wordsCache.set(hash, items)
    this.current!.project = Project.parse({ ...p, sources: p.sources.map((s) => (s.id === sourceId ? { ...s, words: { hash, count: items.length, at: new Date().toISOString() } } : s)) })
    this.save()
    return true
  }

  // pinnedWords is a recording's words as the recipe has them, or null if
  // they haven't been pinned (or their file is gone).
  pinnedWords(sourceId: string): Word[] | null {
    const w = this.current?.project.sources.find((s) => s.id === sourceId)?.words
    return w ? this.readWords(w.hash) : null
  }

  private readonly wordsCache = new Map<string, Word[]>()
  private readWords(hash: string): Word[] | null {
    const cached = this.wordsCache.get(hash)
    if (cached) return cached
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(this.need(), EYEOH_DIR, "words", `${hash}.json`), "utf8")) as { words?: unknown }
      if (!Array.isArray(raw.words)) return null
      const words = raw.words.filter((w): w is Word => !!w && typeof w.text === "string" && Number.isFinite(w.startMs) && Number.isFinite(w.endMs))
      this.wordsCache.set(hash, words)
      return words
    } catch {
      return null
    }
  }

  // newBoardId is an id no board has: d1, d2… for designs.
  newBoardId(prefix: string): string {
    const taken = new Set(this.current?.project.boards.map((b) => b.id))
    let n = 1
    while (taken.has(`${prefix}${n}`)) n++
    return `${prefix}${n}`
  }

  // newBoardName is name, or "name 2", "name 3"… if a board has it.
  newBoardName(name: string): string {
    const taken = new Set(this.current?.project.boards.map((b) => b.name))
    let out = name
    for (let n = 2; taken.has(out); n++) out = `${name} ${n}`
    return out
  }

  get pages(): Page[] {
    return this.current?.project.pages ?? []
  }

  newPageId(): string {
    const taken = new Set(this.pages.map((p) => p.id))
    let n = 1
    while (taken.has(`p${n}`)) n++
    return `p${n}`
  }

  newPageName(name: string): string {
    const taken = new Set(this.pages.map((p) => p.name))
    let out = name
    for (let n = 2; taken.has(out); n++) out = `${name} ${n}`
    return out
  }

  // pageFor is the page a new board goes on: the one asked for, if it's
  // there, else the first, else a new "Page 1".
  private pageFor(pageId?: string): { id: string; pages?: Page[] } {
    if (pageId && this.pages.some((p) => p.id === pageId)) return { id: pageId }
    if (this.pages[0]) return { id: this.pages[0].id }
    const page = { id: this.newPageId(), name: "Page 1" }
    return { id: page.id, pages: [...this.pages, page] }
  }

  // addDesign adds a design board of one of the standard sizes to a page, as
  // a change that can be undone.
  addDesign(size: DesignSize, pageId?: string): EditResult {
    this.ensure("untitled")
    const s = DESIGN_SIZES[size]
    const page = this.pageFor(pageId)
    const board: DesignBoard = { ...designBoardFor(this.newBoardId("d"), this.newBoardName(s.name), s.width, s.height), page: page.id }
    return this.apply([{ id: board.id, after: board }], `new ${s.name}`, page.pages)
  }

  // addDesignBoard adds a design board made elsewhere (an opened image) to a
  // page, under a new id and name.
  // at, if given, is where it was dropped.
  addDesignBoard(d: Omit<DesignBoard, "id" | "kind" | "page" | "at">, pageId?: string, at?: At): EditResult {
    this.ensure(d.name)
    const page = this.pageFor(pageId)
    const board: DesignBoard = { ...d, id: this.newBoardId("d"), kind: "design", name: this.newBoardName(d.name), page: page.id, ...(at ? { at } : {}) }
    return this.apply([{ id: board.id, after: board }], `open ${d.name}`, page.pages)
  }

  addPage(name?: string): EditResult {
    this.ensure("untitled")
    const page = { id: this.newPageId(), name: this.newPageName(name?.trim() || `Page ${this.pages.length + 1}`) }
    return this.apply([], `new page ${page.name}`, [...this.pages, page])
  }

  renamePage(pageId: string, name: string): EditResult {
    const page = this.pages.find((p) => p.id === pageId)
    if (!page) throw new Error("there's no such page")
    const clean = name.trim().slice(0, 60)
    if (!clean || clean === page.name) return this.result([], "rename", false)
    return this.apply([], `rename ${page.name}`, this.pages.map((p) => (p.id === pageId ? { ...p, name: clean } : p)))
  }

  // removePage takes a page away; its boards move to the page before it (or
  // after, for the first), so nothing is lost.
  removePage(pageId: string): EditResult {
    const i = this.pages.findIndex((p) => p.id === pageId)
    if (i < 0) throw new Error("there's no such page")
    if (this.pages.length === 1) throw new Error("a project needs at least one page")
    const to = this.pages[i === 0 ? 1 : i - 1]!.id
    const boards = this.current!.project.boards.filter((b) => pageOf(this.pages, b) === pageId)
    return this.apply(
      boards.map((b) => ({ id: b.id, after: { ...b, page: to } })),
      `remove page ${this.pages[i]!.name}`,
      this.pages.filter((p) => p.id !== pageId),
    )
  }

  moveBoard(boardId: string, pageId: string): EditResult {
    const b = this.board(boardId)
    const page = this.pages.find((p) => p.id === pageId)
    if (!page) throw new Error("there's no such page")
    return this.apply([{ id: boardId, after: { ...b, page: pageId } }], `move ${b.name} to ${page.name}`)
  }

  // duplicate adds a copy of a board beside it: a variant to try something
  // on. Undoable.
  duplicate(boardId: string): EditResult {
    const b = this.board(boardId)
    const copy = { ...structuredClone(b), id: this.newBoardId(b.kind === "design" ? "d" : "b"), name: this.newBoardName(`${b.name} copy`), at: beside(b) }
    return this.apply([{ id: copy.id, after: copy }], `duplicate ${b.name}`)
  }

  // addVersion adds another version of a video board in a new shape, such as
  // a 9:16 cut of the 16:9 one, as a change that can be undone.
  addVersion(boardId: string, aspect: Aspect): EditResult {
    const b = this.videoBoard(boardId)
    const v = { ...versionOf(b, this.newBoardId("b"), this.newBoardName(`${b.name} ${aspect}`), aspect), page: pageOf(this.pages, b) ?? undefined, at: beside(b) }
    return this.apply([{ id: v.id, after: v }], `new ${aspect} version`)
  }

  // addShort makes a new video board from a stretch of one (all of it
  // without one), in a shape, with captions on: a Short, a square post, a
  // clip of it. Beside it, as a change that can be undone.
  addShort(boardId: string, aspect: Aspect, range?: { fromMs: number; toMs: number }, name?: string): EditResult {
    const b = this.videoBoard(boardId)
    const base = name ?? (range ? `${b.name} ${aspect === "9:16" ? "Short" : "clip"}` : `${b.name} ${aspect}`)
    const v = { ...shortOf(b, this.newBoardId("b"), this.newBoardName(base), aspect, range), page: pageOf(this.pages, b) ?? undefined, at: beside(b) }
    return this.apply([{ id: v.id, after: v }], range ? `new ${v.name}` : `new ${aspect} version`)
  }

  // edit makes an edit to a video board and saves the project. label says
  // what it was, for undo and the log. An edit that changes nothing isn't
  // kept.
  edit(boardId: string, edit: Edit, label: string): EditResult {
    const before = this.videoBoard(boardId)
    if ("source" in edit) this.source(edit.source) // refuses a recording that isn't in the project
    return this.apply([{ id: boardId, after: applyEdit(before, edit, (id) => this.source(id).durationMs) }], label)
  }

  // place moves boards on their canvas, as one change.
  place(moves: Array<{ id: string; x: number; y: number }>): EditResult {
    const changes = moves.map((m) => ({ id: m.id, after: { ...this.board(m.id), at: { x: Math.round(m.x), y: Math.round(m.y) } } }))
    return this.apply(changes, moves.length === 1 ? `move ${this.board(moves[0]!.id).name}` : `move ${moves.length} boards`)
  }

  // editMany makes several edits to a video board as one change: how the
  // first pass, or taking one of its items back, is one step to undo.
  editMany(boardId: string, edits: Edit[], label: string): EditResult {
    let after = this.videoBoard(boardId)
    for (const e of edits) {
      if ("source" in e) this.source(e.source)
      after = applyEdit(after, e, (id) => this.source(id).durationMs)
    }
    return this.apply([{ id: boardId, after }], label)
  }

  // commit replaces a board with a changed copy as one change.
  commit(boardId: string, after: Board, label: string): EditResult {
    return this.apply([{ id: boardId, after }], label)
  }

  // apply makes changes to several boards as one step to undo: how the AI's
  // edits from one request, which may cut a video and make a thumbnail,
  // become one change. Boards that come out the same aren't counted.
  // pages, if given, is the project's new list of pages, part of the same
  // change.
  apply(changes: BoardChange[], label: string, pages?: Page[]): EditResult {
    const p = this.current?.project
    if (!p) throw new Error("open a recording first")
    const touched: Change["boards"] = []
    changes = this.placed(changes, pages ?? p.pages)
    for (const c of changes) {
      if (c.after && c.after.id !== c.id) throw new Error("a board can't change its id")
      const before = p.boards.find((b) => b.id === c.id) ?? null
      if (JSON.stringify(before) === JSON.stringify(c.after)) continue
      touched.push({ id: c.id, before, after: c.after })
    }
    const pageChange = pages && JSON.stringify(pages) !== JSON.stringify(p.pages) ? { before: p.pages, after: pages } : undefined
    if (touched.length === 0 && !pageChange) return this.result([], label, false)
    this.set(touched.map((t) => ({ id: t.id, after: t.after })), pageChange?.after)
    this.done.push({ boards: touched, ...(pageChange ? { pages: pageChange } : {}), label })
    if (this.done.length > MAX_UNDO) this.done.shift()
    this.undone = []
    return this.result(touched, label, true)
  }

  // placed gives boards a spot on the canvas: a new board one clear of the
  // others on its page (from where it asked to be, if it did), a board that
  // moved page one there; any other keeps where it was unless it moved.
  private placed(changes: BoardChange[], pages: Page[]): BoardChange[] {
    const p = this.current!.project
    const changing = new Set(changes.map((c) => c.id))
    const settled: Board[] = p.boards.filter((b) => !changing.has(b.id))
    return changes.map((c) => {
      if (!c.after) return c
      const before = p.boards.find((b) => b.id === c.id)
      const page = pageOf(pages, c.after)
      const movedPage = before && pageOf(p.pages, before) !== page
      let at = c.after.at ?? before?.at
      if (!before || movedPage || !at) {
        const others = settled.filter((b) => b.at && pageOf(pages, b) === page).map((b) => ({ at: b.at!, ...boardSize(b) }))
        const { width, height } = boardSize(c.after)
        at = freeSpot(others, width, height, before && !movedPage ? undefined : !before ? c.after.at : undefined)
      }
      const after = { ...c.after, at }
      settled.push(after)
      return { id: c.id, after }
    })
  }

  // undo takes back the last change, on whichever boards it was; null when
  // there's nothing to undo.
  undo(): EditResult | null {
    const c = this.done.pop()
    if (!c) return null
    this.set(c.boards.map((b) => ({ id: b.id, after: b.before })), c.pages?.before)
    this.undone.push(c)
    return this.result(c.boards.map((b) => ({ ...b, after: b.before })), c.label, true)
  }

  redo(): EditResult | null {
    const c = this.undone.pop()
    if (!c) return null
    this.set(c.boards.map((b) => ({ id: b.id, after: b.after })), c.pages?.after)
    this.done.push(c)
    return this.result(c.boards, c.label, true)
  }

  // exportPath is a new file in the project's exports/ folder for a board:
  // "launch cut.mp4", then "launch cut 2.mp4", never overwriting one.
  exportPath(boardName: string, ext = "mp4"): string {
    const dir = path.join(this.need(), "exports")
    fs.mkdirSync(dir, { recursive: true })
    const base = folderName(boardName)
    let file = path.join(dir, `${base}.${ext}`)
    for (let n = 2; fs.existsSync(file) || fs.existsSync(`${file}.part`); n++) file = path.join(dir, `${base} ${n}.${ext}`)
    return file
  }

  // set puts boards in place, adds new ones at the end and removes those
  // whose after is null, then checks and saves the whole project.
  private set(changes: BoardChange[], pages?: Page[]) {
    const p0 = this.current!.project
    const p = pages ? { ...p0, pages } : p0
    let boards = [...p.boards]
    for (const c of changes) {
      const i = boards.findIndex((b) => b.id === c.id)
      if (c.after === null) boards = boards.filter((b) => b.id !== c.id)
      else if (i >= 0) boards[i] = c.after
      else boards.push(c.after)
    }
    this.current!.project = Project.parse({ ...p, boards })
    this.save()
  }

  private result(boards: Change["boards"], label: string, changed: boolean): EditResult {
    return {
      boards: boards.flatMap((b) => (b.after ? [b.after] : [])),
      removed: boards.filter((b) => !b.after).map((b) => b.id),
      pages: this.pages,
      pieces: this.pieces,
      label,
      changed,
      canUndo: this.done.length > 0,
      canRedo: this.undone.length > 0,
    }
  }

  proxyPath(id: string): string {
    return path.join(this.need(), EYEOH_DIR, "media", `${id}.mp4`)
  }

  indexDir(id: string): string {
    return path.join(this.need(), EYEOH_DIR, "index", id)
  }

  private need(): string {
    if (!this.current) throw new Error("no project is open")
    return this.current.dir
  }

  // save writes .jovio/project.json whole or not at all, with recordings in
  // the folder saved by their path in it.
  // syncPieces keeps the pieces in step with the boards: every board has
  // one (put on by hand, it's being made; made by the AI, it will be in
  // review), and a piece whose board has gone goes too, unless it was
  // planned from a brief, which goes back to planned.
  private syncPieces() {
    const p = this.current!.project
    const now = Date.now()
    const ids = new Set(p.boards.map((b) => b.id))
    let next = p.nextPiece
    const pieces: Piece[] = []
    for (const x of p.pieces) {
      if (!x.board || ids.has(x.board)) pieces.push(x)
      else if (x.brief) pieces.push({ ...x, board: undefined, status: "planned", updatedAt: now })
    }
    for (const b of p.boards) {
      const mine = pieces.find((x) => x.board === b.id)
      if (mine) {
        // A piece made by hand is called what its board is.
        if (mine.by === "hand" && !mine.brief && mine.title !== b.name) Object.assign(mine, { title: b.name.slice(0, 200), updatedAt: now })
        continue
      }
      const claimed = this.run?.claim ? pieces.find((x) => x.id === this.run!.claim && !x.board) : undefined
      if (claimed) {
        Object.assign(claimed, { board: b.id, status: "making" as const, updatedAt: now })
        this.run!.touched.add(claimed.id)
        continue
      }
      const piece: Piece = { id: `pc${now.toString(36)}${next}`, number: next++, title: b.name.slice(0, 200), kind: pieceKindOf(b), status: "making", board: b.id, by: this.run ? "ai" : "hand", createdAt: now, updatedAt: now }
      this.run?.touched.add(piece.id)
      pieces.push(piece)
    }
    p.pieces = pieces
    p.nextPiece = next
  }

  get pieces(): Piece[] {
    return this.current?.project.pieces ?? []
  }

  // A run of the AI starts: making a planned piece (claim), or changing the
  // boards it's asked about (changing, whose pieces go back to making).
  beginRun(claim?: string, changing: string[] = []) {
    this.need()
    this.run = { ...(claim ? { claim } : {}), touched: new Set() }
    const p = this.current!.project
    for (const x of p.pieces) {
      if (x.id === claim) Object.assign(x, { status: "making", updatedAt: Date.now() })
      else if (x.board && changing.includes(x.board) && (x.status === "review" || x.status === "done")) {
        Object.assign(x, { status: "making", updatedAt: Date.now() })
        this.run.touched.add(x.id)
      }
    }
    this.save()
  }

  // The run ends: what it made or changed is in review; a planned piece it
  // made nothing for is planned again.
  endRun(changed: string[] = []) {
    const run = this.run
    this.run = null
    if (!run || !this.current) return
    const now = Date.now()
    for (const x of this.current.project.pieces) {
      if (x.id === run.claim && !x.board) Object.assign(x, { status: "planned", updatedAt: now })
      else if (run.touched.has(x.id) || (x.board && changed.includes(x.board) && x.status === "making" && x.by === "ai")) Object.assign(x, { status: "review", updatedAt: now })
    }
    this.save()
  }

  // Pieces planned from a brief (by the AI, when asked) or added by hand.
  addPieces(items: Array<{ title: string; kind: PieceKind; brief?: string; request?: string }>, by: "ai" | "hand" = "ai"): Piece[] {
    const p = this.current!.project
    const now = Date.now()
    for (const it of items) {
      const n = p.nextPiece++
      p.pieces.push({ id: `pc${now.toString(36)}${n}`, number: n, title: it.title.trim().slice(0, 200) || "Untitled", kind: it.kind, status: "planned", by, createdAt: now, updatedAt: now, ...(it.brief?.trim() ? { brief: it.brief.trim().slice(0, 4000) } : {}), ...(it.request?.trim() ? { request: it.request.trim().slice(0, 4000) } : {}) })
    }
    this.save()
    return this.pieces
  }

  // A piece changed by the creator: moved to another column, renamed, its
  // brief rewritten.
  updatePiece(id: string, patch: { status?: PieceStatus; title?: string; brief?: string; kind?: PieceKind }): Piece[] {
    const x = this.current!.project.pieces.find((q) => q.id === id)
    if (!x) throw new Error("there's no such piece")
    if (patch.status === "making" || patch.status === "review") {
      if (!x.board) throw new Error("it isn't made yet: Make it first")
    }
    if (patch.status === "planned" && x.board) throw new Error("it's on the canvas already")
    Object.assign(x, {
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.title?.trim() ? { title: patch.title.trim().slice(0, 200) } : {}),
      ...(patch.brief !== undefined ? { brief: patch.brief.trim().slice(0, 4000) || undefined } : {}),
      ...(patch.kind ? { kind: patch.kind } : {}),
      updatedAt: Date.now(),
    })
    this.save()
    return this.pieces
  }

  // A planned piece, taken off (one with a board goes with its board).
  removePiece(id: string): Piece[] {
    const p = this.current!.project
    const x = p.pieces.find((q) => q.id === id)
    if (!x) throw new Error("there's no such piece")
    if (x.board) throw new Error("it's on the canvas: delete its board")
    p.pieces = p.pieces.filter((q) => q.id !== id)
    this.save()
    return this.pieces
  }

  private save() {
    this.syncPieces()
    const { dir, project } = this.current!
    const file = path.join(dir, EYEOH_DIR, "project.json")
    const portable = { ...project, sources: project.sources.map((s) => ({ ...s, file: this.inside(s.file) ? path.relative(dir, s.file).split(path.sep).join("/") : s.file })) }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(`${file}.part`, JSON.stringify(Project.parse(portable), null, 2) + "\n")
    fs.renameSync(`${file}.part`, file)
  }
}

export const EYEOH_DIR = ".jovio" // jove's own files in a project folder, hidden
// The notes (what jove knows about the channel): inside the hidden folder,
// internal to jove, never among the creator's files.
export const NOTES_FILE = path.join(EYEOH_DIR, "notes.md")

// What a new project's notes start as: headings to fill in, by hand or by
// /init.
export const NOTES_TEMPLATE = `# Notes

What jove should know about this channel. jove reads this before every
task, and adds to it when you tell it to remember something. Write it
yourself, or type /init and jove drafts it with you.

## The channel
<!-- What it's about, in a sentence or two. -->

## The audience
<!-- Who watches, what they want, what they already know. -->

## Style
<!-- How the videos sound and look: tone, pacing, fonts, colours, thumbnails. -->

## Rules
<!-- Always or never: "never cut the jokes", "captions always on". -->

## Brand
<!-- What every design uses. Fonts from jove's list; colours as background, text, accent. -->
- Heading font: Archivo Black
- Body font: Inter
- Colours: #111111, #ffffff, #f2b33d (background, text, accent)

## Notes
`

// notesEmpty says whether the notes say anything beyond the template.
export function notesEmpty(text: string): boolean {
  return text.replace(NOTES_TEMPLATE, "").replace(/<!--[\s\S]*?-->/g, "").replace(/^#.*$/gm, "").replace(/^What jove should know[\s\S]*?drafts it with you\.$/m, "").trim() === ""
}

// An asset: a file in the project's assets folder.
export interface Asset {
  path: string // inside assets/, with forward slashes
  kind: "image" | "video" | "audio" | "font" | "text" | "other"
  bytes: number
}

function assetKind(name: string): Asset["kind"] {
  const ext = path.extname(name).slice(1).toLowerCase()
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "heic"].includes(ext)) return "image"
  if (["mov", "mp4", "m4v", "webm", "mkv"].includes(ext)) return "video"
  if (["mp3", "wav", "m4a", "aac", "aif", "aiff", "flac", "ogg"].includes(ext)) return "audio"
  if (["ttf", "otf", "woff", "woff2"].includes(ext)) return "font"
  if (["md", "txt", "csv", "json", "srt", "vtt"].includes(ext)) return "text"
  return "other"
}

// beside is the spot just right of a board, where its copy or version starts
// looking for room.
function beside(b: Board): At | undefined {
  return b.at ? { x: b.at.x + boardSize(b).width + BOARD_GAP, y: b.at.y } : undefined
}

// sourceId names a recording by its path, size and modification time, so the
// same file gets the same id and a changed file a new one.
export function sourceId(file: string): string {
  const st = fs.statSync(file)
  return createHash("sha1").update(`${path.resolve(file)}|${st.size}|${Math.round(st.mtimeMs)}`).digest("hex").slice(0, 12)
}

// folderName makes a name safe for a folder on macOS, Linux and Windows.
export function folderName(hint: string): string {
  const name = hint
    .replace(/[/\\:*?"<>|\x00-\x1f]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[.\s-]+|[.\s]+$/g, "")
    .slice(0, 60)
    .trim()
  return name || "untitled"
}
