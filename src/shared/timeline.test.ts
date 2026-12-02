import { describe, expect, it } from "vitest"
import { videoBoardFor, type Source, type VideoBoard } from "./project"
import { insertAt, keepSpan, removeSpan, shortOf, splitAt } from "./timeline"
import { placeBox, placeOf, runBoardTool, type ToolEnv } from "./tools"

const talk: Source = { id: "s", file: "/tmp/a.mov", durationMs: 10_000, width: 1920, height: 1080, fps: 30, hasAudio: true }
const pic: Source = { id: "p", file: "/tmp/p.mp4", durationMs: 60_000, width: 800, height: 800, fps: 30, hasAudio: false, still: "/tmp/p.png" }
const board = (): VideoBoard => ({
  ...videoBoardFor("b1", "talk", talk),
  clips: [{ source: "s", inMs: 0, outMs: 4000 }, { source: "s", inMs: 6000, outMs: 9000 }],
  layers: [{ id: "l1", atMs: 5000, durationMs: 1000, html: "<h1>hi</h1>", css: "" }],
  zooms: [{ id: "z1", atMs: 500, durationMs: 1000, x: 0.5, y: 0.5, scale: 2 }],
  overlays: [{ id: "o1", source: "s", inMs: 0, atMs: 1000, durationMs: 2000, box: { x: 0, y: 0, w: 1, h: 1 }, volume: 0 }],
  sounds: [{ id: "s1", file: "whoosh.wav", inMs: 0, atMs: 3500, durationMs: 2000, volume: 100 }],
})
const clips = (b: VideoBoard) => b.clips.map((c) => [c.source, c.inMs, c.outMs])
const env: ToolEnv = {
  sourceMs: (id) => (id === "p" ? 60_000 : 10_000),
  recording: (w) => (w === "s" || w === "a.mov" ? { id: "s", name: "a.mov", durationMs: 10_000, width: 1920, height: 1080 } : w === "p" || w === "p.png" ? { id: "p", name: "p.png", durationMs: 60_000, width: 800, height: 800, still: true } : undefined),
  board: (w) => (w === "intro" ? { ...videoBoardFor("b2", "intro", talk), clips: [{ source: "s", inMs: 0, outMs: 1000 }], layers: [{ id: "l1", atMs: 0, durationMs: 800, html: "<h1>intro</h1>", css: "" }] } : undefined),
  fileMs: (f) => (f === "vo.m4a" ? 3000 : undefined),
}

describe("edits in the board's time", () => {
  it("splits at a moment, or uses a clip's edge when it's that close", () => {
    expect(splitAt(board().clips, 2000).index).toBe(1)
    expect(splitAt(board().clips, 2000).clips.map((c) => [c.inMs, c.outMs])).toEqual([[0, 2000], [2000, 4000], [6000, 9000]])
    expect(splitAt(board().clips, 4020).index).toBe(1)
    expect(splitAt(board().clips, 0).index).toBe(0)
    expect(splitAt(board().clips, 7000).index).toBe(2)
  })

  it("takes a stretch out, closing up what's timed after it", () => {
    const b = removeSpan(board(), 3000, 5000) // 1 s of clip 1, 1 s of clip 2
    expect(clips(b)).toEqual([["s", 0, 3000], ["s", 7000, 9000]])
    expect(b.layers[0]!.atMs).toBe(3000) // 5000 − 2000
    expect(b.sounds[0]).toMatchObject({ atMs: 3000, durationMs: 500, inMs: 1500 }) // 3500–5500: all but its last half second was cut
    expect(b.overlays[0]).toMatchObject({ atMs: 1000, durationMs: 2000 }) // before the stretch
    const c = removeSpan(board(), 500, 1500)
    expect(c.overlays[0]).toMatchObject({ atMs: 500, durationMs: 1500, inMs: 500 }) // its start was cut: it plays on from there
    expect(c.zooms).toHaveLength(0) // 500 ms left: too short for a zoom
    expect(() => removeSpan(board(), 0, 7000)).toThrow(/whole video/)
  })

  it("keeps only a stretch", () => {
    const b = keepSpan(board(), 1000, 6000)
    expect(clips(b)).toEqual([["s", 1000, 4000], ["s", 6000, 8000]])
    expect(b.overlays[0]).toMatchObject({ atMs: 0, durationMs: 2000 })
    expect(b.layers[0]!.atMs).toBe(4000)
  })

  it("puts clips in, moving what's after along, and brings another board's things with it", () => {
    const b = insertAt(board(), 2000, [{ source: "p", inMs: 0, outMs: 4000 }])
    expect(clips(b)).toEqual([["s", 0, 2000], ["p", 0, 4000], ["s", 2000, 4000], ["s", 6000, 9000]])
    expect(b.sounds[0]!.atMs).toBe(7500)
    expect(b.overlays[0]!.atMs).toBe(1000) // started before the moment: stays
    const intro = env.board!("intro")!
    const c = insertAt(board(), 0, intro.clips, intro)
    expect(c.layers.map((l) => [l.id, l.atMs])).toEqual([["l2", 0], ["l1", 6000]])
  })

  it("makes a Short from a stretch: the new shape, captions on", () => {
    const s = shortOf(board(), "b9", "talk Short", "9:16", { fromMs: 1000, toMs: 5000 })
    expect(s).toMatchObject({ id: "b9", name: "talk Short", output: { width: 1080, height: 1920 }, captions: { enabled: true }, layers: [] })
    expect(clips(s)).toEqual([["s", 1000, 4000], ["s", 6000, 7000]])
    expect(shortOf(board(), "b8", "clip", "16:9", { fromMs: 0, toMs: 6000 }).layers).toHaveLength(1) // same shape: layers come too
  })
})

describe("combining, on top and sounds, as tools", () => {
  it("puts a recording or a picture in at a moment", () => {
    const b = runBoardTool("insert_clip", board(), { recording: "p.png", at_ms: 4000 }, env).board as VideoBoard
    expect(clips(b)[1]).toEqual(["p", 0, 4000]) // a picture plays 4 s
    const end = runBoardTool("insert_clip", board(), { recording: "a.mov", from_ms: 0, to_ms: 2000 }, env).board as VideoBoard
    expect(clips(end).at(-1)).toEqual(["s", 0, 2000])
    expect(() => runBoardTool("insert_clip", board(), { recording: "nope" }, env)).toThrow(/no recording "nope"/)
  })

  it("joins another video board", () => {
    const b = runBoardTool("insert_video", board(), { video: "intro", at_ms: 0 }, env).board as VideoBoard
    expect(clips(b)[0]).toEqual(["s", 0, 1000])
    expect(() => runBoardTool("insert_video", board(), { video: "talk" }, env)).toThrow(/no video board/)
  })

  it("cuts and keeps a stretch of the cut", () => {
    expect(clips(runBoardTool("cut_range", board(), { from_ms: 0, to_ms: 4000 }, env).board as VideoBoard)).toEqual([["s", 6000, 9000]])
    expect(clips(runBoardTool("keep_range", board(), { from_ms: 4000, to_ms: 7000 }, env).board as VideoBoard)).toEqual([["s", 6000, 9000]])
  })

  it("puts things on top, in a place, and changes and removes them", () => {
    const b = runBoardTool("add_overlay", board(), { recording: "p.png", at_ms: 2000, place: "bottom-right" }, env).board as VideoBoard
    const o = b.overlays.find((x) => x.source === "p")!
    expect(o).toMatchObject({ id: "o2", atMs: 2000, durationMs: 4000, volume: 0 })
    expect(placeOf(o.box, b.output, { width: 800, height: 800 })).toBe("bottom-right")
    expect(o.box.h).toBeCloseTo(0.3 * (16 / 9), 2) // square, on a wide frame
    const moved = runBoardTool("update_overlay", b, { id: "o2", place: "full", at_ms: 6000 }, env).board as VideoBoard
    expect(moved.overlays.find((x) => x.id === "o2")).toMatchObject({ atMs: 6000, durationMs: 1000, box: { x: 0, y: 0, w: 1, h: 1 } }) // to the end of the video
    expect((runBoardTool("remove_overlay", b, { id: "o2" }, env).board as VideoBoard).overlays).toHaveLength(1)
    expect(() => runBoardTool("add_overlay", board(), { recording: "a.mov", at_ms: 99_000 }, env)).toThrow(/past the end/)
  })

  it("plays a sound at a moment", () => {
    const b = runBoardTool("add_sound", board(), { file: "@vo.m4a", at_ms: 6000 }, env).board as VideoBoard
    expect(b.sounds.find((s) => s.file === "vo.m4a")).toMatchObject({ id: "s2", atMs: 6000, durationMs: 1000, volume: 100 }) // the video ends at 7 s
    expect(() => runBoardTool("add_sound", board(), { file: "nope.wav", at_ms: 0 }, env)).toThrow(/can't read/)
    const louder = runBoardTool("update_sound", b, { id: "s1", volume: 150 }, env).board as VideoBoard
    expect(louder.sounds.find((s) => s.id === "s1")!.volume).toBe(150)
  })

  it("lays out places on a vertical frame too", () => {
    expect(placeBox("left", { width: 1080, height: 1920 })).toEqual({ x: 0, y: 0, w: 0.5, h: 1 })
    const pip = placeBox("top-left", { width: 1080, height: 1920 }, { width: 1920, height: 1080 })
    expect(pip.w).toBe(0.44)
    expect(pip.h).toBeLessThan(0.2)
  })

  it("moves a moving camera's keyframes with the clips", () => {
    const b = { ...board(), framing: { mode: "fill" as const, x: 0.2, y: 0.5, path: [{ atMs: 0, x: 0.2, y: 0.5 }, { atMs: 1500, x: 0.5, y: 0.5 }, { atMs: 4000, x: 0.8, y: 0.5 }] } }
    expect(removeSpan(b, 1000, 2000).framing.path).toEqual([{ atMs: 0, x: 0.2, y: 0.5 }, { atMs: 3000, x: 0.8, y: 0.5 }])
    expect(insertAt(b, 1000, [{ source: "s", inMs: 0, outMs: 500 }]).framing.path!.map((p) => p.atMs)).toEqual([0, 2000, 4500])
  })
})
