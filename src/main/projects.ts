// Projects live in folders: project.json (the edit), media/ (working copies)
// and index/ (what eyeoh knows about each recording). A session starts a
// project the first time a video is imported, named after it.
// Pure Node, so it's tested without Electron.
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { applyEdit, type Edit } from "../shared/edit"
import type { EditResult, ProbeResult } from "../shared/ipc"
import { designBoardFor, DESIGN_SIZES, emptyProject, Project, versionOf, videoBoardFor, type Aspect, type Board, type DesignBoard, type DesignSize, type Source, type VideoBoard } from "../shared/project"

// A change, kept for undo and redo: each board it touched, before and after.
// null means the board wasn't there (made, or removed, by the change).
interface Change {
  boards: Array<{ id: string; before: Board | null; after: Board | null }>
  label: string
}

// BoardChange asks for a board to become after: added if it's new, removed
// if after is null.
export interface BoardChange {
  id: string
  after: Board | null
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
    const next: Project = {
      ...p,
      sources: p.sources.some((s) => s.id === id) ? p.sources : [...p.sources, source],
      boards: [...p.boards, videoBoardFor(boardId, name, source)],
    }
    this.current!.project = Project.parse(next)
    this.save()
    return { sourceId: id, boardId, created: true }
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

  // addDesign adds a design board of one of the standard sizes, as a change
  // that can be undone.
  addDesign(size: DesignSize, nameHint?: string): EditResult {
    this.ensure("untitled")
    const s = DESIGN_SIZES[size]
    const board: DesignBoard = designBoardFor(this.newBoardId("d"), this.newBoardName(nameHint || s.name), s.width, s.height)
    return this.apply([{ id: board.id, after: board }], `new ${s.name}`)
  }

  // duplicate adds a copy of a board beside it: a variant to try something
  // on. Undoable.
  duplicate(boardId: string): EditResult {
    const b = this.board(boardId)
    const copy = { ...structuredClone(b), id: this.newBoardId(b.kind === "design" ? "d" : "b"), name: this.newBoardName(`${b.name} copy`) }
    return this.apply([{ id: copy.id, after: copy }], `duplicate ${b.name}`)
  }

  // addVersion adds another version of a video board in a new shape, such as
  // a 9:16 cut of the 16:9 one, as a change that can be undone.
  addVersion(boardId: string, aspect: Aspect): EditResult {
    const b = this.videoBoard(boardId)
    const v = versionOf(b, this.newBoardId("b"), this.newBoardName(`${b.name} ${aspect}`), aspect)
    return this.apply([{ id: v.id, after: v }], `new ${aspect} version`)
  }

  // edit makes an edit to a video board and saves the project. label says
  // what it was, for undo and the log. An edit that changes nothing isn't
  // kept.
  edit(boardId: string, edit: Edit, label: string): EditResult {
    const before = this.videoBoard(boardId)
    if ("source" in edit) this.source(edit.source) // refuses a recording that isn't in the project
    return this.apply([{ id: boardId, after: applyEdit(before, edit, (id) => this.source(id).durationMs) }], label)
  }

  // commit replaces a board with a changed copy as one change.
  commit(boardId: string, after: Board, label: string): EditResult {
    return this.apply([{ id: boardId, after }], label)
  }

  // apply makes changes to several boards as one step to undo: how the AI's
  // edits from one request, which may cut a video and make a thumbnail,
  // become one change. Boards that come out the same aren't counted.
  apply(changes: BoardChange[], label: string): EditResult {
    const p = this.current?.project
    if (!p) throw new Error("open a recording first")
    const touched: Change["boards"] = []
    for (const c of changes) {
      if (c.after && c.after.id !== c.id) throw new Error("a board can't change its id")
      const before = p.boards.find((b) => b.id === c.id) ?? null
      if (JSON.stringify(before) === JSON.stringify(c.after)) continue
      touched.push({ id: c.id, before, after: c.after })
    }
    if (touched.length === 0) return this.result([], label, false)
    this.set(touched.map((t) => ({ id: t.id, after: t.after })))
    this.done.push({ boards: touched, label })
    if (this.done.length > MAX_UNDO) this.done.shift()
    this.undone = []
    return this.result(touched, label, true)
  }

  // undo takes back the last change, on whichever boards it was; null when
  // there's nothing to undo.
  undo(): EditResult | null {
    const c = this.done.pop()
    if (!c) return null
    this.set(c.boards.map((b) => ({ id: b.id, after: b.before })))
    this.undone.push(c)
    return this.result(c.boards.map((b) => ({ ...b, after: b.before })), c.label, true)
  }

  redo(): EditResult | null {
    const c = this.undone.pop()
    if (!c) return null
    this.set(c.boards.map((b) => ({ id: b.id, after: b.after })))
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
  private set(changes: BoardChange[]) {
    const p = this.current!.project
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
      label,
      changed,
      canUndo: this.done.length > 0,
      canRedo: this.undone.length > 0,
    }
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
