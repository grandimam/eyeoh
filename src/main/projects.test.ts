import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Project, type VideoBoard } from "../shared/project"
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

  it("saves each edit, and undoes and redoes them across boards", () => {
    const store = new ProjectStore(root)
    const a = store.addVideo(path.join(videos, "launch demo.mov"), info)
    const b = store.addVideo(path.join(videos, "teaser.mp4"), info)
    const clips = (boardId: string) => (read(store.dir!).boards.find((x) => x.id === boardId) as VideoBoard).clips.map((c) => [c.inMs, c.outMs])

    const first = store.edit(a.boardId, { kind: "cut", source: a.sourceId, inMs: 1000, outMs: 2000 }, "cut “um”")
    expect(first).toMatchObject({ label: "cut “um”", changed: true, canUndo: true, canRedo: false })
    expect((first.boards[0] as VideoBoard).clips.map((c) => [c.inMs, c.outMs])).toEqual([[0, 1000], [2000, 5000]])
    expect(clips(a.boardId)).toEqual([[0, 1000], [2000, 5000]])
    store.edit(b.boardId, { kind: "cut", source: b.sourceId, inMs: 0, outMs: 500 }, "cut the start")
    expect(clips(b.boardId)).toEqual([[500, 5000]])

    expect(store.undo()).toMatchObject({ label: "cut the start", canUndo: true, canRedo: true })
    expect(clips(b.boardId)).toEqual([[0, 5000]])
    expect(store.undo()).toMatchObject({ label: "cut “um”", canUndo: false })
    expect(clips(a.boardId)).toEqual([[0, 5000]])
    expect(store.undo()).toBeNull()
    expect(store.redo()).toMatchObject({ label: "cut “um”", canRedo: true })
    expect(clips(a.boardId)).toEqual([[0, 1000], [2000, 5000]])

    // A new edit drops what was undone.
    store.edit(a.boardId, { kind: "restore", source: a.sourceId, inMs: 1000, outMs: 2000 }, "restore “um”")
    expect(clips(a.boardId)).toEqual([[0, 5000]])
    expect(store.redo()).toBeNull()
  })

  it("doesn't keep edits that change nothing, and refuses bad ones", () => {
    const store = new ProjectStore(root)
    const a = store.addVideo(path.join(videos, "launch demo.mov"), info)
    expect(store.edit(a.boardId, { kind: "restore", source: a.sourceId, inMs: 0, outMs: 1000 }, "x")).toMatchObject({ changed: false, canUndo: false })
    expect(() => store.edit("nope", { kind: "cut", source: a.sourceId, inMs: 0, outMs: 1000 }, "x")).toThrow(/no board/)
    expect(() => store.edit(a.boardId, { kind: "cut", source: "nope", inMs: 0, outMs: 1000 }, "x")).toThrow(/no source/)
    expect(() => store.edit(a.boardId, { kind: "cut", source: a.sourceId, inMs: 900, outMs: 100 }, "x")).toThrow(/end after/)
    expect(store.undo()).toBeNull()
  })

  it("commits many changes as one step to undo, and ignores a copy that changed nothing", () => {
    const store = new ProjectStore(root)
    const a = store.addVideo(path.join(videos, "launch demo.mov"), info)
    const before = store.videoBoard(a.boardId)
    const draft = { ...before, clips: [{ source: a.sourceId, inMs: 500, outMs: 1500 }, { source: a.sourceId, inMs: 3000, outMs: 4000 }], captions: { ...before.captions, enabled: true } }
    expect(store.commit(a.boardId, structuredClone(before), "nothing")).toMatchObject({ changed: false, canUndo: false })
    expect(store.commit(a.boardId, draft, "cut 2 pauses, turned captions on")).toMatchObject({ changed: true, canUndo: true })
    expect((read(store.dir!).boards[0] as VideoBoard).captions.enabled).toBe(true)
    expect(store.undo()).toMatchObject({ label: "cut 2 pauses, turned captions on", boards: [before], removed: [] })
    expect(() => store.commit(a.boardId, { ...draft, id: "other" }, "x")).toThrow(/can't change its id/)
  })

  it("adds and removes design boards, with undo, and changes several boards as one step", () => {
    const store = new ProjectStore(root)
    const added = store.addDesign("thumbnail")
    expect(store.dir).toBe(path.join(root, "untitled")) // a design can start the project
    expect(added.boards).toEqual([expect.objectContaining({ id: "d1", kind: "design", name: "thumbnail", width: 1280, height: 720 })])
    expect(store.addDesign("thumbnail").boards[0]).toMatchObject({ id: "d2", name: "thumbnail 2" })
    const a = store.addVideo(path.join(videos, "launch demo.mov"), info)
    expect(store.dir).toBe(path.join(root, "untitled")) // the video joins it
    expect(() => store.edit("d1", { kind: "captions", enabled: true }, "x")).toThrow(/isn't a video board/)

    // One change: a cut, a design changed, a design removed.
    const video = store.videoBoard(a.boardId)
    const d1 = store.board("d1")
    const r = store.apply(
      [
        { id: a.boardId, after: { ...video, captions: { ...video.captions, enabled: true } } },
        { id: "d1", after: { ...d1, name: "cover" } },
        { id: "d2", after: null },
      ],
      "the AI's edit",
    )
    expect(r.removed).toEqual(["d2"])
    expect(read(store.dir!).boards.map((b) => b.name)).toEqual(["cover", "launch demo"])
    const undone = store.undo()!
    expect(undone.boards.map((b) => b.id).sort()).toEqual([a.boardId, "d1", "d2"].sort())
    expect(read(store.dir!).boards.map((b) => b.name).sort()).toEqual(["launch demo", "thumbnail", "thumbnail 2"])
    expect(store.redo()!.removed).toEqual(["d2"])
    expect(() => store.apply([{ id: "d1", after: { ...d1, id: "zz" } }], "x")).toThrow(/can't change its id/)
  })

  it("adds versions of a video board in other shapes, as changes to undo", () => {
    const store = new ProjectStore(root)
    const a = store.addVideo(path.join(videos, "launch demo.mov"), info)
    store.edit(a.boardId, { kind: "cut", source: a.sourceId, inMs: 1000, outMs: 2000 }, "cut")
    const r = store.addVersion(a.boardId, "9:16")
    expect(r.label).toBe("new 9:16 version")
    const v = r.boards[0] as VideoBoard
    expect(v).toMatchObject({ id: "b2", name: "launch demo 9:16", output: { width: 1080, height: 1920 }, framing: { mode: "fill", x: 0.5, y: 0.5 } })
    expect(v.clips).toEqual(store.videoBoard(a.boardId).clips) // the same cut
    expect(store.addVersion(a.boardId, "9:16").boards[0]!.name).toBe("launch demo 9:16 2")
    store.undo()
    store.undo()
    expect(read(store.dir!).boards.map((b) => b.id)).toEqual([a.boardId])
  })

  it("names exports after the board and never overwrites one", () => {
    const store = new ProjectStore(root)
    store.addVideo(path.join(videos, "launch demo.mov"), info)
    const first = store.exportPath("launch demo")
    expect(first).toBe(path.join(store.dir!, "exports", "launch demo.mp4"))
    fs.writeFileSync(first, "x")
    expect(store.exportPath("launch demo")).toBe(path.join(store.dir!, "exports", "launch demo 2.mp4"))
    expect(path.basename(store.exportPath("a/b"))).toBe("a-b.mp4")
    expect(path.basename(store.exportPath("cover", "png"))).toBe("cover.png")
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
