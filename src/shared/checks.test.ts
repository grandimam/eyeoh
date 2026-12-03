import { describe, expect, it } from "vitest"
import { checkCaptions, checkCutsInWords, checkDeadPicture, checkLength, checkLoudness, checkSafeArea, checkShape, checkTextOverFaces, checkThumbnail, checkThumbnailRead, describeFindings, facesOnScreen } from "./checks"
import type { Lane } from "./lanes"
import { designBoardFor, versionOf, videoBoardFor, type Source, type VideoBoard } from "./project"
import { TARGETS } from "./targets"

const source: Source = { id: "s", file: "/tmp/a.mov", durationMs: 300_000, width: 1920, height: 1080, fps: 30, hasAudio: true }
const wide = (over: Partial<VideoBoard> = {}): VideoBoard => ({ ...videoBoardFor("b1", "cut", source), ...over })
const tall = (over: Partial<VideoBoard> = {}): VideoBoard => ({ ...versionOf(wide(), "b2", "short", "9:16"), ...over })

describe("checks", () => {
  it("knows a board in the wrong shape for its target, and one too long", () => {
    expect(checkShape(wide(), TARGETS["youtube-shorts"])[0]).toMatchObject({ check: "shape", severity: "error" })
    expect(checkShape(tall(), TARGETS["youtube-shorts"])).toEqual([])
    const long = tall({ clips: [{ source: "s", inMs: 0, outMs: 200_000 }] })
    expect(checkLength(long, TARGETS["youtube-shorts"])[0]).toMatchObject({ check: "length", severity: "error", message: expect.stringContaining("it plays 3:20.0") })
    expect(checkLength(long, TARGETS["instagram-reels"])[0]!.severity).toBe("warning") // soft
    expect(checkLength(tall({ clips: [{ source: "s", inMs: 0, outMs: 60_000 }] }), TARGETS["youtube-shorts"])).toEqual([])
  })

  it("compares how loud it plays with what the platform evens to", () => {
    expect(checkLoudness(wide(), TARGETS.youtube, -19.2)[0]).toMatchObject({ check: "loudness", message: expect.stringContaining("quieter than the -14"), fix: "set its loudness to -14 (set_audio)" })
    expect(checkLoudness(wide(), TARGETS.youtube, -9)[0]!.message).toContain("turns it down to -14")
    expect(checkLoudness(wide({ audio: { ...wide().audio, loudnessLufs: -14 } }), TARGETS.youtube, -19.2)).toEqual([])
    expect(checkLoudness(wide(), TARGETS.youtube, null)).toEqual([])
  })

  it("finds a cut inside a word", () => {
    const words = [{ text: "pricing", startMs: 1000, endMs: 1600 }, { text: "is", startMs: 1700, endMs: 1800 }]
    const b = wide({ clips: [{ source: "s", inMs: 0, outMs: 1300 }, { source: "s", inMs: 1650, outMs: 5000 }] })
    const found = checkCutsInWords(b, () => words)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ check: "cut-in-word", at: { fromMs: 1300 }, message: "the cut at 0:01.3 lands inside “pricing”" })
  })

  it("finds captions in the part of the frame the platform covers", () => {
    const low = { ...tall(), captions: { enabled: true, style: "current-word" } }
    expect(checkCaptions(low, TARGETS["youtube-shorts"])[0]).toMatchObject({ check: "captions-covered", fix: "lift them to 0.25 (set_captions with lift)" })
    expect(checkCaptions({ ...low, captions: { ...low.captions, lift: 0.25 } }, TARGETS["youtube-shorts"])).toEqual([])
    expect(checkCaptions(wide({ captions: { enabled: true, style: "current-word" } }), TARGETS.youtube)).toEqual([])
  })

  it("finds text reaching into what the platform covers", () => {
    const boxes = [{ text: "Subscribe for more", fontPx: 60, box: { x: 0.1, y: 0.82, w: 0.6, h: 0.05 } }]
    expect(checkSafeArea("short", "the layer l1", boxes, TARGETS["youtube-shorts"])[0]).toMatchObject({ check: "safe-area", message: "the layer l1's “Subscribe for more” reaches into the bottom 22% that YouTube Shorts covers" })
    expect(checkSafeArea("short", "the layer l1", [{ ...boxes[0]!, box: { x: 0.1, y: 0.4, w: 0.6, h: 0.05 } }], TARGETS["youtube-shorts"])).toEqual([])
  })

  it("sees faces through the board's camera, and text over them", () => {
    const faces: Lane = { format: 1, lane: "faces", version: 1, kind: "fact", items: [{ startMs: 0, endMs: 10_000, ref: "face1", box: { x: 0.45, y: 0.2, w: 0.1, h: 0.2 } }] }
    const b = { ...wide({ clips: [{ source: "s", inMs: 0, outMs: 10_000 }] }), layers: [] }
    const on = facesOnScreen(b, () => faces, () => source, 1000)
    expect(on).toHaveLength(1)
    expect(on[0]!.x).toBeCloseTo(0.45)
    // In a centred 9:16 crop, the face is in the middle of a narrower frame.
    const v = tall({ clips: [{ source: "s", inMs: 0, outMs: 10_000 }] })
    const inTall = facesOnScreen(v, () => faces, () => source, 1000)[0]!
    expect(inTall.x + inTall.w / 2).toBeCloseTo(0.5, 1)
    const over = checkTextOverFaces(b, { name: "the layer l1", atMs: 0, durationMs: 3000, boxes: [{ text: "Hello", fontPx: 80, box: { x: 0.4, y: 0.25, w: 0.3, h: 0.1 } }] }, (ms) => facesOnScreen(b, () => faces, () => source, ms))
    expect(over[0]).toMatchObject({ check: "text-over-face", message: expect.stringContaining("covers a face") })
    const clear = checkTextOverFaces(b, { name: "the layer l1", atMs: 0, durationMs: 3000, boxes: [{ text: "Hello", fontPx: 80, box: { x: 0.05, y: 0.8, w: 0.3, h: 0.1 } }] }, (ms) => facesOnScreen(b, () => faces, () => source, ms))
    expect(clear).toEqual([])
  })

  it("finds a thumbnail's type too small to read, or too many words", () => {
    const d = designBoardFor("d1", "thumbnail", 1280, 720)
    expect(checkThumbnail(d, [{ text: "Tiny", fontPx: 40, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 } }])[0]).toMatchObject({ check: "thumbnail-legible", fix: "make the headline at least 69 px (set_design)" })
    expect(checkThumbnail(d, [{ text: "Ship faster", fontPx: 140, box: { x: 0.1, y: 0.1, w: 0.6, h: 0.2 } }])).toEqual([])
    expect(checkThumbnail(d, [{ text: "one two three four five six seven eight nine", fontPx: 140, box: { x: 0, y: 0, w: 1, h: 0.2 } }])[0]!.check).toBe("thumbnail-words")
  })

  it("says the findings a line each, for jove", () => {
    const text = describeFindings(checkLength(tall({ clips: [{ source: "s", inMs: 0, outMs: 200_000 }] }), TARGETS["youtube-shorts"]))
    expect(text).toMatch(/^error \(length\) "short": it plays 3:20\.0; YouTube Shorts: at most 3:00\.0 .* → cut it to under 3:00\.0/)
  })
})

describe("the picture and the thumbnail, as they're seen", () => {
  const picture: Lane = { format: 1, lane: "picture", version: 1, kind: "fact", items: [
    { startMs: 10_000, endMs: 11_200, label: "black" },
    { startMs: 20_000, endMs: 20_300, label: "black" }, // too short to matter
    { startMs: 30_000, endMs: 33_000, label: "frozen" },
    { startMs: 50_000, endMs: 53_000, label: "frozen" }, // nobody on screen: a held slide
  ] }
  const faces: Lane = { format: 1, lane: "faces", version: 1, kind: "fact", items: [{ startMs: 25_000, endMs: 40_000, ref: "face1", box: { x: 0.4, y: 0.2, w: 0.2, h: 0.3 } }] }

  it("finds black stretches the cut plays, and a frozen face, in the cut's time", () => {
    const b = wide({ clips: [{ source: "s", inMs: 5000, outMs: 60_000 }] })
    const found = checkDeadPicture(b, () => picture, () => faces)
    expect(found.map((f) => [f.check, f.at])).toEqual([
      ["black-picture", { fromMs: 5000, toMs: 6200 }],
      ["frozen-picture", { fromMs: 25_000, toMs: 28_000 }],
    ])
    expect(found[0]!.message).toBe("the picture is black for 1.2 s at 0:05.0")
    // Cut out, or covered full frame: nothing.
    expect(checkDeadPicture(wide({ clips: [{ source: "s", inMs: 12_000, outMs: 29_000 }] }), () => picture, () => faces)).toEqual([])
    const covered = wide({ clips: [{ source: "s", inMs: 5000, outMs: 29_000 }], overlays: [{ id: "o1", source: "s", inMs: 0, atMs: 4800, durationMs: 1600, box: { x: 0, y: 0, w: 1, h: 1 }, volume: 0 }] })
    expect(checkDeadPicture(covered, () => picture, () => faces)).toEqual([])
  })

  it("says which words of a thumbnail can't be read full size, or at the feed's size", () => {
    const d = designBoardFor("d1", "thumb", 1280, 720)
    const boxes = [
      { text: "Ship faster", fontPx: 150, box: { x: 0.1, y: 0.3, w: 0.8, h: 0.2 } },
      { text: "a tiny footnote nobody reads", fontPx: 22, box: { x: 0.1, y: 0.8, w: 0.4, h: 0.04 } },
      { text: "Ghost", fontPx: 120, box: { x: 0.1, y: 0.05, w: 0.4, h: 0.15 } },
    ]
    const found = checkThumbnailRead(d, boxes, ["Ship faster", "a tiny footnote nobody reads"], ["Ship faster", "a tiny boomote nobody ready"])
    expect(found.map((f) => f.message)).toEqual(["“a tiny footnote nobody reads” can't be read at the size the feed shows it (168 px wide)", "“Ghost” can't be read even full size: it's lost in what's behind it"])
    expect(checkThumbnailRead(d, boxes.slice(0, 1), ["SHIP FASTER"], ["Ship Faster!"])).toEqual([])
  })
})
