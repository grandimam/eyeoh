import { describe, expect, it } from "vitest"
import { describeLanes, faceFocus, facePath, facesSummary, lanesOf, within, type Lane } from "./lanes"

const faces: Lane = {
  format: 1,
  lane: "faces",
  version: 1,
  kind: "fact",
  items: [
    { startMs: 0, endMs: 4000, ref: "face1", box: { x: 0.6, y: 0.2, w: 0.2, h: 0.3 }, value: 0.98 },
    { startMs: 4000, endMs: 6000, ref: "face1", box: { x: 0.1, y: 0.2, w: 0.2, h: 0.3 }, value: 0.97 },
    { startMs: 5000, endMs: 5500, ref: "face2", box: { x: 0.5, y: 0.5, w: 0.1, h: 0.1 }, value: 0.8 },
  ],
}
const index = {
  words: [
    { text: "So", startMs: 100, endMs: 300 },
    { text: "pricing", startMs: 4200, endMs: 4800 },
  ],
  shots: [{ startMs: 0, endMs: 6000 }],
  silences: [{ startMs: 1700, endMs: 4100 }],
  lanes: [faces],
}

describe("lanes", () => {
  it("reads the index the import has always made into lanes, then the lane files", () => {
    const lanes = lanesOf(index)
    expect(lanes.map((l) => l.lane)).toEqual(["words", "shots", "pauses", "faces"])
    expect(lanes[0]!.items[1]).toEqual({ startMs: 4200, endMs: 4800, label: "pricing" })
    expect(lanes[1]!.items[0]!.label).toBe("shot 1")
  })

  it("finds what overlaps a stretch", () => {
    expect(within(faces, 4500, 5200).map((it) => it.ref)).toEqual(["face1", "face2"])
    expect(within(faces, 6000, 7000)).toEqual([])
  })

  it("says what every lane has in a stretch, or only the lanes asked for", () => {
    const all = describeLanes(lanesOf(index), 4000, 5000)
    expect(all).toContain("words (fact): 1 item")
    expect(all).toContain("4200–4800 pricing")
    expect(all).toContain("faces (fact): 1 item")
    expect(all).toContain("4000–6000 face1 at (0.10, 0.20) size 0.20×0.30")
    const only = describeLanes(lanesOf(index), 0, 6000, ["faces", "speakers"])
    expect(only).not.toContain("words (")
    expect(only).toContain("No lane called speakers")
  })

  it("keeps the main face in frame: the one seen longest, where it mostly is", () => {
    // face1 is at x 0.7 (centre) for 4 s, then at 0.2 for 2 s.
    expect(faceFocus(faces, [{ inMs: 0, outMs: 6000 }])).toEqual({ x: 0.7, y: 0.35 })
    // Only the end of the recording: there it's on the left.
    expect(faceFocus(faces, [{ inMs: 4500, outMs: 6000 }])).toEqual({ x: 0.2, y: 0.35 })
    expect(faceFocus(faces, [{ inMs: 7000, outMs: 9000 }])).toBeNull()
    expect(faceFocus(undefined, [{ inMs: 0, outMs: 6000 }])).toBeNull()
  })

  it("sums up a recording's faces for jove", () => {
    const line = facesSummary(faces, 6000)
    expect(line).toContain("face1 in 100% of it, mostly at (0.70, 0.35)")
    expect(line).toContain("face2 in 8% of it")
    expect(facesSummary({ ...faces, items: [] }, 6000)).toBe("Faces: none found.")
    expect(facesSummary(undefined, 6000)).toBe("")
  })

  it("follows a face that settles somewhere new, and holds still for small moves", () => {
    const moving: Lane = {
      format: 1, lane: "faces", version: 1, kind: "fact",
      items: [
        { startMs: 0, endMs: 3000, ref: "face1", box: { x: 0.1, y: 0.3, w: 0.2, h: 0.3 } },
        { startMs: 3000, endMs: 3400, ref: "face1", box: { x: 0.12, y: 0.3, w: 0.2, h: 0.3 } }, // a small move: held
        { startMs: 3400, endMs: 8000, ref: "face1", box: { x: 0.6, y: 0.3, w: 0.2, h: 0.3 } },
      ],
    }
    const path = facePath(moving, [{ source: "s", inMs: 0, outMs: 8000 }], "s")
    expect(path).toEqual([{ atMs: 0, x: 0.2, y: 0.45 }, { atMs: 3500, x: 0.7, y: 0.45 }])
    // Cut so the first second is gone: the path is in the cut's time.
    expect(facePath(moving, [{ source: "s", inMs: 1000, outMs: 8000 }], "s")![1]!.atMs).toBe(2500)
    // A face that stays put needs no path.
    expect(facePath(faces, [{ source: "s", inMs: 0, outMs: 3000 }], "s")).toBeNull()
  })
})
