import { describe, expect, it } from "vitest"
import { designBoardFor, videoBoardFor, type Board, type Page, type Source } from "../shared/project"
import { checkpointsOf, position, rewind, stateAt } from "./checkpoints"

const source: Source = { id: "s", file: "/tmp/demo.mov", durationMs: 6000, width: 1920, height: 1080, fps: 30, hasAudio: true }
const pages: Page[] = [{ id: "p1", name: "Page 1" }]

describe("checkpoints", () => {
  // A task in three steps: cut the video, make a thumbnail, cut again.
  const talk = { ...videoBoardFor("b1", "talk", source), at: { x: 0, y: 0 } }
  const cut1 = { ...talk, clips: [{ source: "s", inMs: 0, outMs: 4000 }] }
  const thumb = designBoardFor("d1", "thumbnail", 1280, 720)
  const cut2 = { ...talk, clips: [{ source: "s", inMs: 0, outMs: 2000 }] }
  const cp = checkpointsOf("t1", "tidy it and make a thumbnail", ["cut 1", "made thumbnail", "cut 2"], [talk], pages, [
    { boards: [cut1], pages },
    { boards: [cut1, thumb], pages },
    { boards: [cut2, thumb], pages },
  ])
  const now: Board[] = [{ ...cut2, at: { x: 50, y: 60 } }, { ...thumb, at: { x: 2000, y: 0 } }] // moved on the canvas since: that doesn't count

  it("know where the project is, and the state at each step", () => {
    expect(stateAt(cp, -1).boards).toEqual({ b1: JSON.parse(JSON.stringify(talk)), d1: null })
    expect(position(cp, now, pages)).toBe(2)
    expect(position(cp, [talk], pages)).toBe(-1)
  })

  it("go back to a step, keeping where boards are, and remove what was made after it", () => {
    const r = rewind(cp, 0, now, pages)
    expect(r.pages).toBeUndefined() // the task didn't change pages
    const b1 = r.changes.find((c) => c.id === "b1")!.after!
    expect(b1.kind === "video" && b1.clips).toEqual([{ source: "s", inMs: 0, outMs: 4000 }])
    expect(b1.at).toEqual({ x: 50, y: 60 })
    expect(r.changes.find((c) => c.id === "d1")!.after).toBeNull()
    // Back to before the task, and forward again from there.
    expect(rewind(cp, -1, now, pages).changes.find((c) => c.id === "b1")!.after).toMatchObject({ clips: talk.clips })
    const there: Board[] = [{ ...cut1, at: { x: 50, y: 60 } }]
    expect(rewind(cp, 1, there, pages).changes.find((c) => c.id === "d1")!.after).toMatchObject({ id: "d1", name: "thumbnail" })
  })

  it("refuse when a board changed since, by hand or another task", () => {
    const edited: Board[] = [{ ...cut2, name: "renamed" }, thumb]
    expect(() => rewind(cp, 0, edited, pages)).toThrow(/"renamed" changed since/)
    expect(() => rewind(cp, 7, now, pages)).toThrow(/isn't in the task/)
  })
})
