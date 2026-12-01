// Projects live in folders: project.json (the edit), media/ (working copies)
// and index/ (what eyeoh knows about each recording). A session starts a
// project the first time a video is imported, named after it.
// Pure Node, so it's tested without Electron.
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import type { ProbeResult } from "../shared/ipc"
import { emptyProject, Project, videoBoardFor, type Source } from "../shared/project"

export class ProjectStore {
  private current: { dir: string; project: Project } | null = null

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
