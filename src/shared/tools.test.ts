import { describe, expect, it } from "vitest"
import { videoBoardFor, type Source, type VideoBoard } from "./project"
import { BOARD_TOOLS, runBoardTool } from "./tools"

const source: Source = { id: "s", file: "/tmp/a.mov", durationMs: 10_000, width: 1920, height: 1080, fps: 30, hasAudio: true }
const env = { sourceMs: () => 10_000 }
const board = (): VideoBoard => ({ ...videoBoardFor("b1", "talk", source), clips: [{ source: "s", inMs: 0, outMs: 4000 }, { source: "s", inMs: 6000, outMs: 9000 }] })
const clips = (b: unknown) => (b as VideoBoard).clips.map((c) => [c.inMs, c.outMs])

describe("the tool registry", () => {
  it("splits the clip at a moment of the cut, removing nothing", () => {
    expect(clips(runBoardTool("split_clip", board(), { at_ms: 5000 }, env).board)).toEqual([[0, 4000], [6000, 7000], [7000, 9000]])
    expect(() => runBoardTool("split_clip", board(), { at_ms: 4020 }, env)).toThrow(/too close/)
    expect(() => runBoardTool("split_clip", board(), { at_ms: 99_000 }, env)).toThrow(/past the end/)
  })

  it("deletes, trims and moves clips by their number", () => {
    expect(clips(runBoardTool("delete_clip", board(), { clip: 1 }, env).board)).toEqual([[6000, 9000]])
    expect(clips(runBoardTool("trim_clip", board(), { clip: 2, in_ms: 5000, out_ms: 99_999 }, env).board)).toEqual([[0, 4000], [5000, 10_000]])
    expect(() => runBoardTool("trim_clip", board(), { clip: 1, out_ms: 50 }, env)).toThrow(/50 ms long/)
    expect(clips(runBoardTool("move_clip", board(), { clip: 2, to: 1 }, env).board)).toEqual([[6000, 9000], [0, 4000]])
    expect(() => runBoardTool("delete_clip", board(), { clip: 3 }, env)).toThrow(/no clip 3/)
  })

  it("puts a transition on the incoming clip, shortened to fit, or takes it off", () => {
    const r = runBoardTool("set_transition", board(), { clip: 2, kind: "crossfade", duration_ms: 800 }, env)
    expect((r.board as VideoBoard).clips[1]!.transition).toEqual({ kind: "crossfade", durationMs: 800 })
    expect(r.action).toBe("put a crossfade into clip 2")
    expect(r.note).toBeUndefined()
    // Clips of 4 and 3 seconds: at most 1.5 s.
    expect(runBoardTool("set_transition", board(), { clip: 2, kind: "wipe-left", duration_ms: 3000 }, env).note).toBe("It lasts 1500 ms, shortened to fit the clips.")
    const off = runBoardTool("set_transition", r.board, { clip: 2, kind: "none" }, env).board as VideoBoard
    expect(off.clips[1]).toEqual({ source: "s", inMs: 6000, outMs: 9000 })
    expect(() => runBoardTool("set_transition", board(), { clip: 1, kind: "crossfade" }, env)).toThrow(/comes in from nothing/)
    expect(() => runBoardTool("set_transition", board(), { clip: 2, kind: "spin" }, env)).toThrow(/set_transition: kind/)
  })

  it("checks its input, and says what it did", () => {
    expect(() => runBoardTool("trim_clip", board(), { clip: "two" }, env)).toThrow(/trim_clip: clip/)
    expect(() => runBoardTool("nope", board(), {}, env)).toThrow(/no tool "nope"/)
    expect(runBoardTool("move_clip", board(), { clip: 1, to: 2 }, env).action).toBe("moved clip 1 to 2")
    expect(BOARD_TOOLS.every((t) => t.description && t.required.every((r) => r in t.properties))).toBe(true)
  })
})
