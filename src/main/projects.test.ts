import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Project } from "../shared/project"
import { folderName, ProjectStore, sourceId } from "./projects"

const info = { durationMs: 5000, width: 640, height: 360, fps: 30, videoCodec: "h264", hasAudio: true, sizeBytes: 1000 }

describe("ProjectStore", () => {
  let root: string
  let videos: string

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-projects-"))
    videos = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-videos-"))
    for (const name of ["launch demo.mov", "teaser.mp4"]) fs.writeFileSync(path.join(videos, name), name)
  })
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(videos, { recursive: true, force: true })
  })

  const read = (dir: string) => Project.parse(JSON.parse(fs.readFileSync(path.join(dir, "project.json"), "utf8")))

  it("starts a project named after the first video, with a board that plays it", () => {
    const store = new ProjectStore(root)
    const r = store.addVideo(path.join(videos, "launch demo.mov"), info)
    expect(r.created).toBe(true)
    expect(store.dir).toBe(path.join(root, "launch demo"))
    const p = read(store.dir!)
    expect(p.name).toBe("launch demo")
    expect(p.sources).toEqual([{ id: r.sourceId, file: path.join(videos, "launch demo.mov"), durationMs: 5000, width: 640, height: 360, fps: 30, hasAudio: true }])
    expect(p.boards).toHaveLength(1)
    expect(p.boards[0]).toMatchObject({ id: r.boardId, name: "launch demo", clips: [{ source: r.sourceId, inMs: 0, outMs: 5000 }] })
    expect(fs.existsSync(path.join(store.dir!, "media"))).toBe(true)
    expect(fs.readdirSync(store.dir!).filter((f) => f.endsWith(".part"))).toEqual([])
  })

  it("adds more videos as more boards, and doesn't add one twice", () => {
    const store = new ProjectStore(root)
    const a = store.addVideo(path.join(videos, "launch demo.mov"), info)
    const b = store.addVideo(path.join(videos, "teaser.mp4"), { ...info, width: 1080, height: 1920 })
    const again = store.addVideo(path.join(videos, "launch demo.mov"), info)
    expect(again).toEqual({ ...a, created: false })
    const p = read(store.dir!)
    expect(p.boards.map((x) => [x.id, x.name])).toEqual([[a.boardId, "launch demo"], [b.boardId, "teaser"]])
    expect(p.boards[1]!.output).toMatchObject({ width: 1080, height: 1920 })
  })

  it("never reuses a folder that's already there", () => {
    fs.mkdirSync(path.join(root, "launch demo"))
    const store = new ProjectStore(root)
    store.addVideo(path.join(videos, "launch demo.mov"), info)
    expect(store.dir).toBe(path.join(root, "launch demo 2"))
  })

  it("puts working copies and indexes inside the project", () => {
    const store = new ProjectStore(root)
    const { sourceId: id } = store.addVideo(path.join(videos, "teaser.mp4"), info)
    expect(store.proxyPath(id)).toBe(path.join(store.dir!, "media", `${id}.mp4`))
    expect(store.indexDir(id)).toBe(path.join(store.dir!, "index", id))
    expect(() => new ProjectStore(root).proxyPath(id)).toThrow("no project is open")
  })
})

it("sourceId is stable for a file and changes when the file does", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-id-"))
  try {
    const f = path.join(dir, "a.mov")
    fs.writeFileSync(f, "one")
    const first = sourceId(f)
    expect(sourceId(f)).toBe(first)
    expect(first).toMatch(/^[0-9a-f]{12}$/)
    fs.writeFileSync(f, "a longer recording")
    expect(sourceId(f)).not.toBe(first)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

it("folderName makes names safe for folders", () => {
  expect(folderName("launch demo")).toBe("launch demo")
  expect(folderName("a/b:c*d?")).toBe("a-b-c-d-")
  expect(folderName("..hidden")).toBe("hidden")
  expect(folderName("   ")).toBe("untitled")
  expect(folderName("x".repeat(100))).toHaveLength(60)
})
