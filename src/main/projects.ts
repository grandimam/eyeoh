// Projects live in folders: project.json (the edit), media/ (working copies)
// and index/ (what eyeoh knows about each recording). A session starts a
// project the first time a video is imported, named after it.
// Pure Node, so it's tested without Electron.
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { applyEdit, type Edit } from "../shared/edit"
import type { EditResult, ProbeResult } from "../shared/ipc"
import { emptyProject, Project, videoBoardFor, type Source, type VideoBoard } from "../shared/project"

// A change to one board, kept for undo and redo.
interface Change {
  boardId: string
  before: VideoBoard
  after: VideoBoard
  label: string
}

const MAX_UNDO = 200

export class ProjectStore {
  private current: { dir: string; project: Project } | null = null
  private undone: Change[] = []
  private done: Change[] = []

  constructor(private readonly root: string) {}

  get dir(): string | null {
    return this.current?.dir ?? null
  }

  get project(): Project | null {
    return this.current?.project ?? null
  }

  // ensure returns the session's project folder, creating one named after
  // nameHint if there isn't one yet.
  ensure(nameHint: string): string {
    if (this.current) return this.current.dir
    const base = folderName(nameHint)
    fs.mkdirSync(this.root, { recursive: true })
    let name = base
    for (let n = 2; fs.existsSync(path.join(this.root, name)); n++) name = `${base} ${n}`
    const dir = path.join(this.root, name)
    fs.mkdirSync(path.join(dir, "media"), { recursive: true })
    fs.mkdirSync(path.join(dir, "index"), { recursive: true })
    this.current = { dir, project: emptyProject(name) }
    this.save()
    return dir
  }

  // addVideo adds a recording as a source with a board that plays it whole.
  // A recording that's already in the project returns its first board.
  addVideo(file: string, info: ProbeResult): { sourceId: string; boardId: string; created: boolean } {
    const abs = path.resolve(file)
    const stem = path.basename(abs, path.extname(abs))
    this.ensure(stem)
    const p = this.current!.project
    const id = sourceId(abs)
    const existing = p.boards.find((b) => b.clips.some((c) => c.source === id))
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
    const next: Project = {
      ...p,
      sources: p.sources.some((s) => s.id === id) ? p.sources : [...p.sources, source],
      boards: [...p.boards, videoBoardFor(boardId, name, source)],
    }
    this.current!.project = Project.parse(next)
    this.save()
    return { sourceId: id, boardId, created: true }
  }

  board(id: string): VideoBoard {
    const b = this.current?.project.boards.find((x) => x.id === id)
    if (!b) throw new Error(`there's no board "${id}"`)
    return b
  }

  source(id: string): Source {
    const s = this.current?.project.sources.find((x) => x.id === id)
    if (!s) throw new Error(`there's no source "${id}"`)
    return s
  }

  // edit makes an edit to a board and saves the project. label says what it
  // was, for undo and the log. An edit that changes nothing isn't kept.
  edit(boardId: string, edit: Edit, label: string): EditResult {
    const before = this.board(boardId)
    if ("source" in edit) this.source(edit.source) // refuses a recording that isn't in the project
    return this.commit(boardId, applyEdit(before, edit, (id) => this.source(id).durationMs), label)
  }

  // commit replaces a board with a changed copy as one change: how the AI's
  // edits from one request become one step to undo.
  commit(boardId: string, after: VideoBoard, label: string): EditResult {
    const before = this.board(boardId)
    if (after === before || JSON.stringify(after) === JSON.stringify(before)) return this.result(before, label, false)
    if (after.id !== boardId) throw new Error("a board can't change its id")
    this.replace(boardId, after)
    this.done.push({ boardId, before, after, label })
    if (this.done.length > MAX_UNDO) this.done.shift()
    this.undone = []
    return this.result(after, label, true)
  }

  // undo takes back the last edit, on whichever board it was; null when
  // there's nothing to undo.
  undo(): EditResult | null {
    const c = this.done.pop()
    if (!c) return null
    this.replace(c.boardId, c.before)
    this.undone.push(c)
    return this.result(c.before, c.label, true)
  }

  redo(): EditResult | null {
    const c = this.undone.pop()
    if (!c) return null
    this.replace(c.boardId, c.after)
    this.done.push(c)
    return this.result(c.after, c.label, true)
  }

  // exportPath is a new file in the project's exports/ folder for a board:
  // "launch cut.mp4", then "launch cut 2.mp4", never overwriting one.
  exportPath(boardName: string): string {
    const dir = path.join(this.need(), "exports")
    fs.mkdirSync(dir, { recursive: true })
    const base = folderName(boardName)
    let file = path.join(dir, `${base}.mp4`)
    for (let n = 2; fs.existsSync(file) || fs.existsSync(`${file}.part`); n++) file = path.join(dir, `${base} ${n}.mp4`)
    return file
  }

  private replace(boardId: string, board: VideoBoard) {
    const p = this.current!.project
    this.current!.project = Project.parse({ ...p, boards: p.boards.map((b) => (b.id === boardId ? board : b)) })
    this.save()
  }

  private result(board: VideoBoard, label: string, changed: boolean): EditResult {
    return { board, label, changed, canUndo: this.done.length > 0, canRedo: this.undone.length > 0 }
  }

  proxyPath(id: string): string {
    return path.join(this.need(), "media", `${id}.mp4`)
  }

  indexDir(id: string): string {
    return path.join(this.need(), "index", id)
  }

  private need(): string {
    if (!this.current) throw new Error("no project is open")
    return this.current.dir
  }

  // save writes project.json whole or not at all.
  private save() {
    const { dir, project } = this.current!
    const file = path.join(dir, "project.json")
    fs.writeFileSync(`${file}.part`, JSON.stringify(Project.parse(project), null, 2) + "\n")
    fs.renameSync(`${file}.part`, file)
  }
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
