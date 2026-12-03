import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { emptyProject, Project, type VideoBoard } from "../shared/project"
import { folderName, NOTES_TEMPLATE, notesEmpty, ProjectStore, sourceId } from "./projects"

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

  const read = (dir: string) => Project.parse(JSON.parse(fs.readFileSync(path.join(dir, ".jovio", "project.json"), "utf8")))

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
    expect(fs.existsSync(path.join(store.dir!, ".jovio", "media"))).toBe(true)
    expect(fs.readdirSync(store.dir!).filter((f) => f.endsWith(".part"))).toEqual([])
  })

  it("pins a recording's words into the recipe once, by what's in them, kept across reopening", () => {
    const store = new ProjectStore(root)
    const r = store.addVideo(path.join(videos, "launch demo.mov"), info)
    expect(store.pinnedWords(r.sourceId)).toBeNull()
    const words = [{ text: "So", startMs: 100, endMs: 300 }, { text: "pricing", startMs: 400, endMs: 900 }]
    expect(store.pinWords(r.sourceId, words)).toBe(true)
    const pinned = read(store.dir!).sources[0]!.words!
    expect(pinned).toMatchObject({ count: 2 })
    expect(JSON.parse(fs.readFileSync(path.join(store.dir!, ".jovio", "words", `${pinned.hash}.json`), "utf8")).words).toEqual(words)
    // A newer transcript doesn't replace them: the video renders as approved.
    expect(store.pinWords(r.sourceId, [{ text: "Sew", startMs: 100, endMs: 300 }])).toBe(false)
    expect(store.pinnedWords(r.sourceId)).toEqual(words)
    const again = new ProjectStore(root)
    again.open(store.dir!)
    expect(again.pinnedWords(r.sourceId)).toEqual(words)
    // Its file gone: not pinned, so they're copied again.
    fs.rmSync(path.join(store.dir!, ".jovio", "words"), { recursive: true })
    const third = new ProjectStore(root)
    third.open(store.dir!)
    expect(third.pinnedWords(r.sourceId)).toBeNull()
    expect(third.pinWords(r.sourceId, words)).toBe(true)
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

  it("keeps a piece for every board: by hand, it's being made; a board that goes takes its piece", () => {
    const store = new ProjectStore(root)
    store.addDesign("thumbnail")
    const a = store.addVideo(path.join(videos, "launch demo.mov"), info)
    const pieces = read(store.dir!).pieces
    expect(pieces.map((x) => [x.number, x.title, x.kind, x.status, x.by, x.board])).toEqual([
      [1, "thumbnail", "thumbnail", "making", "hand", "d1"],
      [2, "launch demo", "video", "making", "hand", a.boardId],
    ])
    // Renamed, a piece made by hand is called what its board is.
    const d1 = store.board("d1")
    store.apply([{ id: "d1", after: { ...d1, name: "cover" } }], "rename")
    expect(store.pieces.find((x) => x.board === "d1")!.title).toBe("cover")
    // Removed, its piece goes; numbers aren't reused.
    store.apply([{ id: "d1", after: null }], "remove")
    expect(store.pieces.map((x) => x.number)).toEqual([2])
    store.addDesign("post")
    expect(store.pieces.map((x) => [x.number, x.kind])).toEqual([[2, "video"], [3, "design"]])
  })

  it("plans pieces from a brief; Make gives a planned one the board the AI makes, in review when it's done", () => {
    const store = new ProjectStore(root)
    store.addVideo(path.join(videos, "launch demo.mov"), info)
    const planned = store.addPieces([{ title: "60s Short", kind: "short", brief: "the best minute", request: "a vertical cut" }, { title: "Thumbnail", kind: "thumbnail" }])
    const short = planned.find((x) => x.title === "60s Short")!
    expect(short).toMatchObject({ status: "planned", by: "ai", brief: "the best minute", request: "a vertical cut" })
    expect(short.board).toBeUndefined()
    expect(() => store.updatePiece(short.id, { status: "review" })).toThrow(/Make it first/)

    // The AI makes it: the first board it makes is the piece's; another is a piece of its own.
    store.beginRun(short.id)
    expect(store.pieces.find((x) => x.id === short.id)!.status).toBe("making")
    store.addDesign("story")
    store.addDesign("post")
    store.endRun()
    const made = store.pieces.find((x) => x.id === short.id)!
    expect(made).toMatchObject({ status: "review", board: "d1" })
    expect(store.pieces.find((x) => x.board === "d2")).toMatchObject({ status: "review", by: "ai" })
    // Approved, it's done; the creator can move it back.
    expect(store.updatePiece(made.id, { status: "done" }).find((x) => x.id === made.id)!.status).toBe("done")
    // Asked to change it, it's being made again, then in review.
    store.beginRun(undefined, ["d1"])
    expect(store.pieces.find((x) => x.id === made.id)!.status).toBe("making")
    store.endRun(["d1"])
    expect(store.pieces.find((x) => x.id === made.id)!.status).toBe("review")
    // Its board undone away, a piece planned from a brief is planned again.
    store.apply([{ id: "d1", after: null }], "remove")
    expect(store.pieces.find((x) => x.id === made.id)).toMatchObject({ status: "planned", board: undefined })

    // A run that made nothing leaves its piece planned.
    const thumb = store.pieces.find((x) => x.title === "Thumbnail")!
    store.beginRun(thumb.id)
    store.endRun()
    expect(store.pieces.find((x) => x.id === thumb.id)!.status).toBe("planned")
    // A planned piece can be taken off; one on the canvas goes with its board.
    expect(store.removePiece(thumb.id).some((x) => x.id === thumb.id)).toBe(false)
    expect(() => store.removePiece(store.pieces.find((x) => x.board === "d2")!.id)).toThrow(/delete its board/)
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

  it("gives each recording a page, and puts designs on the page asked for", () => {
    const store = new ProjectStore(root)
    const a = store.addVideo(path.join(videos, "launch demo.mov"), info)
    const b = store.addVideo(path.join(videos, "teaser.mp4"), info)
    expect(store.pages).toEqual([{ id: "p1", name: "launch demo" }, { id: "p2", name: "teaser" }])
    expect(store.board(a.boardId).page).toBe("p1")
    expect(store.board(b.boardId).page).toBe("p2")
    expect(store.addDesign("thumbnail", "p2").boards[0]!.page).toBe("p2")
    expect(store.addDesign("post", "nope").boards[0]!.page).toBe("p1") // the first, for a page that isn't there
    expect(store.addVersion(b.boardId, "9:16").boards[0]!.page).toBe("p2") // beside its original
  })

  it("starts a design-first project with a page", () => {
    const store = new ProjectStore(root)
    const r = store.addDesign("thumbnail")
    expect(r.pages).toEqual([{ id: "p1", name: "Page 1" }])
    expect(r.boards[0]!.page).toBe("p1")
  })

  it("adds, renames and removes pages, moving boards off a removed one, all undoable", () => {
    const store = new ProjectStore(root)
    const a = store.addVideo(path.join(videos, "launch demo.mov"), info)
    expect(store.addPage().pages.map((p) => p.name)).toEqual(["launch demo", "Page 2"])
    expect(store.addPage("Thumbnails").pages.map((p) => p.id)).toEqual(["p1", "p2", "p3"])
    const d = store.addDesign("thumbnail", "p3").boards[0]!
    expect(store.renamePage("p3", "  Thumbs  ").pages.find((p) => p.id === "p3")!.name).toBe("Thumbs")
    expect(store.moveBoard(a.boardId, "p2").boards[0]!.page).toBe("p2")
    // Remove Thumbs: its design moves to the page before it.
    const r = store.removePage("p3")
    expect(r.pages.map((p) => p.id)).toEqual(["p1", "p2"])
    expect(store.board(d.id).page).toBe("p2")
    expect(() => store.removePage("nope")).toThrow(/no such page/)
    // Undo brings the page back, and the design onto it.
    store.undo()
    expect(store.pages.map((p) => p.name)).toEqual(["launch demo", "Page 2", "Thumbs"])
    expect(store.board(d.id).page).toBe("p3")
    store.undo() // the move
    store.undo() // the rename
    expect(store.pages.find((p) => p.id === "p3")!.name).toBe("Thumbnails")
    expect(read(store.dir!).pages).toEqual(store.pages)
  })

  it("keeps at least one page", () => {
    const store = new ProjectStore(root)
    store.addVideo(path.join(videos, "launch demo.mov"), info)
    expect(() => store.removePage("p1")).toThrow(/at least one page/)
  })

  it("places boards on the canvas clear of each other, and moves them as steps to undo", () => {
    const store = new ProjectStore(root)
    const a = store.addDesign("thumbnail").boards[0]! // 1280×720
    const b = store.addDesign("post").boards[0]! // 1080×1080
    expect(a.at).toEqual({ x: 0, y: 0 })
    expect(b.at).toEqual({ x: 1280 + 160, y: 0 }) // right of the first, with a gap
    // A copy starts beside what it copies, past anything in the way.
    const copy = store.duplicate(a.id).boards[0]!
    expect(copy.at).toEqual({ x: 1440 + 1080 + 160, y: 0 })
    // Moving is one step; undo puts it back.
    const moved = store.place([{ id: b.id, x: 100.4, y: 2000.6 }])
    expect(moved.boards[0]!.at).toEqual({ x: 100, y: 2001 })
    expect(read(store.dir!).boards.find((x) => x.id === b.id)!.at).toEqual({ x: 100, y: 2001 })
    store.undo()
    expect(store.board(b.id).at).toEqual({ x: 1440, y: 0 })
    // An edit keeps a board where it is; a board moved to another page gets
    // a spot there.
    const edited = store.commit(a.id, { ...a, name: "renamed", at: undefined }, "rename")
    expect(edited.boards[0]!.at).toEqual({ x: 0, y: 0 })
    const page = store.addPage("Other").pages.at(-1)!
    expect(store.moveBoard(b.id, page.id).boards[0]!.at).toEqual({ x: 0, y: 0 })
    // A dropped image lands where it was dropped.
    const dropped = store.addDesignBoard({ name: "photo", width: 200, height: 100, html: "", css: "" }, page.id, { x: 5000, y: 300 }).boards[0]!
    expect(dropped.at).toEqual({ x: 5000, y: 300 })
  })

  it("keeps notes (hidden, jove's own) and an assets folder in the project", () => {
    const store = new ProjectStore(root)
    store.addDesign("thumbnail")
    expect(store.readNotes()).toBe(NOTES_TEMPLATE)
    expect(notesEmpty(store.readNotes())).toBe(true)
    store.remember("The audience is  beginners.")
    store.remember("Captions always on.")
    const notes = store.readNotes()
    expect(notes.endsWith("## Notes\n- The audience is beginners.\n- Captions always on.\n")).toBe(true)
    expect(notesEmpty(notes)).toBe(false)
    // The folder's files: everything but what's hidden, a few folders
    // down; nothing outside it, nothing in .jovio.
    const dir = store.dir!
    fs.mkdirSync(path.join(dir, "thumbs"))
    fs.writeFileSync(path.join(dir, "logo.png"), "png")
    fs.writeFileSync(path.join(dir, "thumbs", "ep1.jpg"), "jpg")
    fs.writeFileSync(path.join(dir, ".DS_Store"), "")
    expect(store.listFiles().map((f) => f.path)).toEqual(["logo.png", "thumbs/ep1.jpg"]) // the notes are jove's own, hidden
    expect(store.filePath("@thumbs/ep1.jpg")).toBe(path.join(dir, "thumbs", "ep1.jpg"))
    expect(() => store.filePath("../elsewhere.png")).toThrow(/isn't in the project folder/)
    expect(() => store.filePath(".jovio/project.json")).toThrow(/isn't in the project folder/)
    expect(() => store.filePath("nope.png")).toThrow(/there's no/)
    // A file from outside is copied in, under its own name or a numbered one.
    const outside = path.join(videos, "logo.png")
    fs.writeFileSync(outside, "other png")
    expect(store.copyIn(outside)).toBe("logo 2.png")
    expect(store.copyIn(path.join(dir, "logo.png"))).toBe("logo.png")
  })

  it("won't open a project saved by a newer jove design, and leaves its file alone", () => {
    const dir = path.join(root, "from the future")
    fs.mkdirSync(path.join(dir, ".jovio"), { recursive: true })
    const future = JSON.stringify({ ...emptyProject("from the future"), format: 99, somethingNew: true })
    fs.writeFileSync(path.join(dir, ".jovio", "project.json"), future)
    expect(() => new ProjectStore(root).open(dir)).toThrow(/newer jove design/)
    expect(fs.readFileSync(path.join(dir, ".jovio", "project.json"), "utf8")).toBe(future)
  })

  it("opens a folder as the project, and reopens it as it was saved", () => {
    const folder = path.join(root, "episode 12")
    fs.mkdirSync(folder, { recursive: true })
    fs.copyFileSync(path.join(videos, "teaser.mp4"), path.join(folder, "teaser.mp4"))
    const store = new ProjectStore(root)
    store.open(folder)
    expect(store.project!.name).toBe("episode 12")
    expect(fs.existsSync(path.join(folder, ".jovio", "notes.md"))).toBe(true)
    expect(fs.existsSync(path.join(folder, "EYEOH.md"))).toBe(false)
    const { sourceId: id } = store.addSource(path.join(folder, "teaser.mp4"), info)
    const made = store.addVideoBoard(id).boards[0]!
    // Saved by its path in the folder, so the folder can move.
    expect(read(folder).sources[0]!.file).toBe("teaser.mp4")
    const moved = path.join(root, "moved")
    fs.renameSync(folder, moved)
    const again = new ProjectStore(root)
    again.open(moved)
    expect(again.project!.sources[0]!.file).toBe(path.join(moved, "teaser.mp4"))
    expect(again.board(made.id).name).toBe("teaser")
  })

  it("keeps chats and each chat's conversation in the project", () => {
    const folder = path.join(root, "episode 13")
    fs.mkdirSync(folder, { recursive: true })
    const store = new ProjectStore(root)
    store.open(folder)
    expect(store.readChats()).toEqual([])
    store.writeChats([{ id: "c1", title: "Tidy it", log: [], updatedAt: 1 }])
    store.writeChat("c1", { messages: [], told: [] })
    const again = new ProjectStore(root)
    again.open(folder)
    expect(again.readChats()).toEqual([{ id: "c1", title: "Tidy it", log: [], updatedAt: 1 }])
    expect(again.readChat("c1")).toEqual({ messages: [], told: [] })
    expect(again.readChat("nope")).toBeNull()
    expect(() => again.writeChat("../escape", {})).toThrow(/isn't a chat/)
    again.removeChat("c1")
    expect(again.readChat("c1")).toBeNull()
  })

    it("brings a project from before the rename: its folder, the paths in its files, its notes", () => {
    const folder = path.join(root, "old one")
    fs.mkdirSync(path.join(folder, ".eyeoh"), { recursive: true })
    const file = path.join(folder, ".eyeoh", "media", "frames", "a.jpg")
    fs.writeFileSync(path.join(folder, ".eyeoh", "project.json"), JSON.stringify(emptyProject("old one")) + "\n")
    fs.writeFileSync(path.join(folder, ".eyeoh", "chats.json"), JSON.stringify([{ url: `eyeoh-media://file/${encodeURIComponent(file)}` }]))
    fs.writeFileSync(path.join(folder, "EYEOH.md"), "# EYEOH.md\n\nBeginners.\n")
    const store = new ProjectStore(root)
    store.open(folder)
    expect(fs.existsSync(path.join(folder, ".eyeoh"))).toBe(false)
    expect(fs.readFileSync(path.join(folder, ".jovio", "notes.md"), "utf8")).toContain("Beginners.")
    expect(fs.existsSync(path.join(folder, "EYEOH.md"))).toBe(false)
    expect(fs.readFileSync(path.join(folder, ".jovio", "chats.json"), "utf8")).toContain(encodeURIComponent(path.join(folder, ".jovio", "media", "frames", "a.jpg")))
  })

  it("brings a project from when jove was io: .io becomes .jovio, with the paths saved in it", () => {
    const folder = path.join(root, "io one")
    fs.mkdirSync(path.join(folder, ".io", "media", "stills"), { recursive: true })
    const p = { ...emptyProject("io one"), sources: [{ id: "s1", file: ".io/media/stills/abc.mp4", durationMs: 30_000, width: 640, height: 360, fps: 10, hasAudio: false, still: path.join(folder, "pic.png") }] }
    fs.writeFileSync(path.join(folder, ".io", "media", "stills", "abc.mp4"), "")
    fs.writeFileSync(path.join(folder, ".io", "project.json"), JSON.stringify(p) + "\n")
    fs.writeFileSync(path.join(folder, ".io", "chats.json"), JSON.stringify([{ url: `eyeoh-media://file/${encodeURIComponent(path.join(folder, ".io", "media", "x.jpg"))}` }]))
    const store = new ProjectStore(root)
    store.open(folder)
    expect(fs.existsSync(path.join(folder, ".io"))).toBe(false)
    expect(store.project!.sources[0]!.file).toBe(path.join(folder, ".jovio", "media", "stills", "abc.mp4"))
    expect(fs.readFileSync(path.join(folder, ".jovio", "chats.json"), "utf8")).toContain(encodeURIComponent(path.join(folder, ".jovio", "media", "x.jpg")))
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
    expect(store.proxyPath(id)).toBe(path.join(store.dir!, ".jovio", "media", `${id}.mp4`))
    expect(store.indexDir(id)).toBe(path.join(store.dir!, ".jovio", "index", id))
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
