import { describe, expect, it } from "vitest"
import { joinFaces, type FaceSample } from "./faces"

const STEP = 333
const face = (x: number, y = 0.2, c = 0.95) => ({ x, y, w: 0.2, h: 0.3, c })
// samples: what was seen at each step, from 0.
const samples = (frames: Array<Array<ReturnType<typeof face>>>): FaceSample[] => frames.map((faces, i) => ({ ms: i * STEP, faces }))

describe("joinFaces", () => {
  it("follows one face that stays put as one stretch", () => {
    const items = joinFaces(samples(Array.from({ length: 9 }, () => [face(0.4)])), STEP, 3000)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ startMs: 0, endMs: 2997, ref: "face1", box: { x: 0.4, y: 0.2, w: 0.2, h: 0.3 } })
  })

  it("starts a new stretch when the face moves, keeping who it is", () => {
    const frames = [...Array.from({ length: 4 }, (_, i) => [face(0.4 + i * 0.01)]), ...Array.from({ length: 4 }, (_, i) => [face(0.5 + i * 0.01)])]
    const items = joinFaces(samples(frames), STEP, 3000)
    expect(items.map((it) => it.ref)).toEqual(["face1", "face1"])
    expect(items[1]!.startMs).toBe(4 * STEP)
    expect(items[0]!.endMs).toBe(4 * STEP)
  })

  it("tells two faces apart", () => {
    const items = joinFaces(samples(Array.from({ length: 6 }, () => [face(0.1), face(0.7)])), STEP, 2000)
    expect(new Set(items.map((it) => it.ref))).toEqual(new Set(["face1", "face2"]))
  })

  it("drops what's seen only for a moment, and what Vision isn't sure of or is tiny", () => {
    const frames = [[face(0.4)], [], [], [], [face(0.4, 0.2, 0.3)], [{ x: 0.1, y: 0.1, w: 0.01, h: 0.01, c: 0.99 }]]
    expect(joinFaces(samples(frames), STEP, 2000)).toEqual([])
  })

  it("knows a face back after a moment away, near where it was", () => {
    const frames = [...Array.from({ length: 4 }, () => [face(0.4)]), [], [], [], [], ...Array.from({ length: 4 }, () => [face(0.42)])]
    const items = joinFaces(samples(frames), STEP, 5000)
    expect(items.map((it) => it.ref)).toEqual(["face1", "face1"])
  })
})
