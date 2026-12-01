import { describe, expect, it } from "vitest"
import { applyEdit } from "./edit"
import { firstPass, inEffect, untouched, TARGET_LUFS } from "./first-pass"
import type { VideoIndex } from "./media-index"
import { videoBoardFor } from "./project"

const index = (over: Partial<VideoIndex> = {}): VideoIndex => ({
  sourceId: "s1",
  durationMs: 20_000,
  proxy: "",
  transcript: "done",
  words: [
    { text: "So", startMs: 1200, endMs: 1400 },
    { text: "um,", startMs: 1500, endMs: 1800 },
    { text: "this", startMs: 1900, endMs: 2100 },
    { text: "works.", startMs: 2200, endMs: 2600 },
    { text: "Uhh", startMs: 9000, endMs: 9300 },
    { text: "umbrella", startMs: 9400, endMs: 9900 },
  ],
  shots: [],
  silences: [
    { startMs: 0, endMs: 1200 }, // at the start: all but a breath before the first word
    { startMs: 2600, endMs: 9000 }, // between words: keeps a breath each side
    { startMs: 9900, endMs: 10_400 }, // short: stays
    { startMs: 18_000, endMs: 20_000 }, // at the end: all but a breath after the last word
  ],
  loudnessLufs: -19.4,
  ...over,
})
const source = { id: "s1", file: "/x.mp4", durationMs: 20_000, width: 1920, height: 1080, fps: 30, hasAudio: true }
const board = () => videoBoardFor("b1", "talk", source)
const apply = (b: ReturnType<typeof board>, edits: Parameters<typeof applyEdit>[1][]) => edits.reduce((x, e) => applyEdit(x, e, () => 20_000), b)

describe("the first pass", () => {
  it("tightens long pauses, cuts fillers, turns captions on and evens the loudness", () => {
    const items = firstPass(index(), "s1")
    expect(items.map((i) => i.id)).toEqual(["pauses", "fillers", "captions", "loudness"])
    const pauses = items[0]!
    expect(pauses.ranges).toEqual([
      { inMs: 0, outMs: 1050 },
      { inMs: 2750, outMs: 8850 },
      { inMs: 18_150, outMs: 20_000 },
    ])
    expect(pauses.label).toBe("Tightened 3 pauses")
    expect(pauses.detail).toBe("9 s shorter")
    // "um," and "Uhh" are fillers; "umbrella" isn't.
    expect(items[1]!.label).toBe("Cut 2 filler words")
    expect(items[3]!.detail).toBe(`−19 → −${-TARGET_LUFS} LUFS`)
  })

  it("is read off the board, so taking an item back (or undo) shows", () => {
    const items = firstPass(index(), "s1")
    let b = apply(board(), items.flatMap((i) => i.edits))
    expect(items.every((i) => inEffect(i, b, "s1"))).toBe(true)
    expect(untouched(b, index())).toBe(false)
    b = apply(b, items[0]!.undo) // the pauses back
    expect(inEffect(items[0]!, b, "s1")).toBe(false)
    expect(inEffect(items[1]!, b, "s1")).toBe(true)
    b = apply(b, items[2]!.undo)
    expect(b.captions.enabled).toBe(false)
    expect(inEffect(items[2]!, b, "s1")).toBe(false)
  })

  it("does only what it can: no transcript, no fillers or captions; loudness near the target stays", () => {
    const items = firstPass(index({ transcript: "unavailable", words: [], loudnessLufs: -14.4 }), "s1")
    expect(items.map((i) => i.id)).toEqual(["pauses"])
    expect(firstPass(index({ silences: [], transcript: "no-audio", words: [], loudnessLufs: null }), "s1")).toEqual([])
  })

  it("is only for a board as it was imported", () => {
    expect(untouched(board(), index())).toBe(true)
    expect(untouched({ ...board(), captions: { enabled: true, style: "current-word" } }, index())).toBe(false)
  })
})
