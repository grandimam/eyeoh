import { describe, expect, it } from "vitest"
import { applyEdit, atBoardTime, atSourceTime, cut, Edit, keepOnly, plays, restore, union, wordsRange } from "./edit"
import { boardDurationMs, videoBoardFor, type Clip, type Source } from "./project"

const source: Source = { id: "s", file: "/tmp/a.mov", durationMs: 10_000, width: 1920, height: 1080, fps: 30, hasAudio: true }
const whole = videoBoardFor("b1", "a", source)
const ranges = (clips: Clip[]) => clips.map((c) => [c.inMs, c.outMs])

describe("cut", () => {
  it("splits a clip around the range", () => {
    const b = cut(whole, "s", 2000, 3000)
    expect(ranges(b.clips)).toEqual([[0, 2000], [3000, 10_000]])
    expect(boardDurationMs(b)).toBe(9000)
  })

  it("trims the ends, removes whole clips, and leaves other sources alone", () => {
    let b = { ...whole, clips: [{ source: "s", inMs: 0, outMs: 2000 }, { source: "t", inMs: 0, outMs: 5000 }, { source: "s", inMs: 4000, outMs: 6000 }] }
    b = cut(b, "s", 1500, 4500)
    expect(b.clips).toEqual([{ source: "s", inMs: 0, outMs: 1500 }, { source: "t", inMs: 0, outMs: 5000 }, { source: "s", inMs: 4500, outMs: 6000 }])
    expect(cut(b, "s", 0, 10_000).clips).toEqual([{ source: "t", inMs: 0, outMs: 5000 }])
  })

  it("drops slivers too short to see", () => {
    const b = cut(cut(whole, "s", 1000, 2000), "s", 2030, 3000)
    expect(ranges(b.clips)).toEqual([[0, 1000], [3000, 10_000]])
  })

  it("returns the same board when there's nothing to cut", () => {
    const b = cut(whole, "s", 2000, 3000)
    expect(cut(b, "s", 2100, 2900)).toBe(b)
    expect(cut(b, "other", 0, 1000)).toBe(b)
  })
})

describe("restore", () => {
  it("puts a cut back, merging with its neighbours", () => {
    const b = cut(cut(whole, "s", 2000, 3000), "s", 5000, 6000)
    expect(ranges(restore(b, "s", 2000, 3000).clips)).toEqual([[0, 5000], [6000, 10_000]])
    expect(ranges(restore(b, "s", 2200, 2400).clips)).toEqual([[0, 2000], [2200, 2400], [3000, 5000], [6000, 10_000]])
    expect(restore(b, "s", 0, 10_000).clips).toEqual(whole.clips)
  })

  it("brings back a board that was cut to nothing", () => {
    const empty = cut(whole, "s", 0, 10_000)
    expect(empty.clips).toEqual([])
    expect(ranges(restore(empty, "s", 1000, 2000).clips)).toEqual([[1000, 2000]])
  })

  it("refuses boards whose clips aren't in recording order", () => {
    const moved = { ...whole, clips: [{ source: "s", inMs: 5000, outMs: 6000 }, { source: "s", inMs: 0, outMs: 1000 }] }
    expect(() => restore(moved, "s", 2000, 3000)).toThrow(/recording order/)
  })
})

describe("keepOnly, captions and audio", () => {
  it("keeps only the given ranges, merged, in order, within the recording", () => {
    const b = keepOnly(whole, "s", [{ inMs: 6000, outMs: 12_000 }, { inMs: 1000, outMs: 2000 }, { inMs: 1500, outMs: 2500 }], 10_000)
    expect(ranges(b.clips)).toEqual([[1000, 2500], [6000, 10_000]])
    expect(() => keepOnly(whole, "s", [{ inMs: 11_000, outMs: 12_000 }], 10_000)).toThrow(/none of those ranges/)
    expect(keepOnly(whole, "s", [{ inMs: 0, outMs: 10_000 }], 10_000)).toBe(whole)
  })

  it("turns captions on and off, and changes only the audio settings given", () => {
    const on = applyEdit(whole, { kind: "captions", enabled: true }, () => 10_000)
    expect(on.captions).toEqual({ enabled: true, style: "current-word" })
    expect(applyEdit(on, { kind: "captions", enabled: true }, () => 10_000)).toBe(on)
    const loud = applyEdit(whole, { kind: "audio", loudnessLufs: -14 }, () => 10_000)
    expect(loud.audio).toEqual({ denoise: false, loudnessLufs: -14, crossfadeMs: 20, volume: 100, music: null })
    expect(applyEdit(loud, { kind: "audio", denoise: true }, () => 10_000).audio).toEqual({ denoise: true, loudnessLufs: -14, crossfadeMs: 20, volume: 100, music: null })
    expect(applyEdit(loud, { kind: "audio", loudnessLufs: -14 }, () => 10_000)).toBe(loud)
    expect(Edit.safeParse({ kind: "audio", loudnessLufs: 3 }).success).toBe(false)
  })

  it("sets the volume, the music and the fades", () => {
    const music = { file: "music/bed.mp3", volume: 20, duck: true }
    const b = applyEdit(applyEdit(whole, { kind: "audio", volume: 140, music }, () => 10_000), { kind: "fade", inMs: 500, outMs: 1500 }, () => 10_000)
    expect(b.audio).toMatchObject({ volume: 140, music })
    expect(b.fade).toEqual({ inMs: 500, outMs: 1500 })
    expect(applyEdit(b, { kind: "fade", inMs: 500 }, () => 10_000)).toBe(b)
    expect(applyEdit(b, { kind: "audio", music: null }, () => 10_000).audio.music).toBeNull()
  })
})

describe("framing and zooms", () => {
  it("changes only the framing given", () => {
    const b = applyEdit(whole, { kind: "framing", x: 0.2 }, () => 10_000)
    expect(b.framing).toEqual({ mode: "fill", x: 0.2, y: 0.5 })
    expect(applyEdit(b, { kind: "framing", mode: "fit" }, () => 10_000).framing).toEqual({ mode: "fit", x: 0.2, y: 0.5 })
    expect(applyEdit(b, { kind: "framing", x: 0.2 }, () => 10_000)).toBe(b)
  })

  it("adds zooms in time order with new ids, and removes them by id", () => {
    let b = applyEdit(whole, { kind: "add_zoom", atMs: 3000, durationMs: 1500, x: 0.5, y: 0.5, scale: 2 }, () => 10_000)
    b = applyEdit(b, { kind: "add_zoom", atMs: 1000, durationMs: 1500, x: 0.2, y: 0.2, scale: 1.5 }, () => 10_000)
    expect(b.zooms.map((z) => [z.id, z.atMs])).toEqual([["z2", 1000], ["z1", 3000]])
    b = applyEdit(b, { kind: "remove_zoom", id: "z1" }, () => 10_000)
    expect(b.zooms.map((z) => z.id)).toEqual(["z2"])
    expect(() => applyEdit(b, { kind: "remove_zoom", id: "z9" }, () => 10_000)).toThrow(/no zoom/)
    expect(Edit.safeParse({ kind: "add_zoom", atMs: 0, durationMs: 100, x: 0.5, y: 0.5, scale: 2 }).success).toBe(false) // too short
    expect(Edit.safeParse({ kind: "add_zoom", atMs: 0, durationMs: 1000, x: 0.5, y: 0.5, scale: 9 }).success).toBe(false) // too far
  })
})

describe("applyEdit", () => {
  it("checks the range and clamps a restore to the recording", () => {
    expect(() => applyEdit(whole, { kind: "cut", source: "s", inMs: 3000, outMs: 3000 }, () => 10_000)).toThrow(/end after it starts/)
    const b = cut(whole, "s", 9000, 10_000)
    expect(ranges(applyEdit(b, { kind: "restore", source: "s", inMs: 8000, outMs: 99_000 }, () => 10_000).clips)).toEqual([[0, 10_000]])
  })

  it("Edit refuses anything but cut and restore with whole milliseconds", () => {
    expect(Edit.safeParse({ kind: "cut", source: "s", inMs: 1, outMs: 2 }).success).toBe(true)
    expect(Edit.safeParse({ kind: "cut", source: "s", inMs: 1.5, outMs: 2 }).success).toBe(false)
    expect(Edit.safeParse({ kind: "delete", source: "s", inMs: 1, outMs: 2 }).success).toBe(false)
  })
})

it("union merges ranges that overlap or touch", () => {
  expect(union([{ startMs: 5, endMs: 8 }, { startMs: 0, endMs: 2 }, { startMs: 2, endMs: 3 }, { startMs: 6, endMs: 10 }])).toEqual([
    { startMs: 0, endMs: 3 },
    { startMs: 5, endMs: 10 },
  ])
})

describe("wordsRange", () => {
  const words = [
    { text: "You", startMs: 100, endMs: 300 },
    { text: "write", startMs: 400, endMs: 700 },
    { text: "tasks", startMs: 700, endMs: 1100 },
    { text: "here.", startMs: 2100, endMs: 2500 },
  ]

  it("takes half of each pause, at most WORD_PAD_MS", () => {
    expect(wordsRange(words, 1, 1, 3000)).toEqual({ inMs: 350, outMs: 700 }) // 100 ms pause before, none after
    expect(wordsRange(words, 2, 2, 3000)).toEqual({ inMs: 700, outMs: 1300 }) // a long pause after: 200 ms of it
  })

  it("reaches into the start and end of the recording", () => {
    expect(wordsRange(words, 0, 0, 3000)).toEqual({ inMs: 50, outMs: 350 })
    expect(wordsRange(words, 3, 3, 2600)).toEqual({ inMs: 1900, outMs: 2550 })
  })

  it("refuses words that aren't there", () => {
    expect(() => wordsRange(words, 2, 1, 3000)).toThrow()
    expect(() => wordsRange(words, 0, 9, 3000)).toThrow()
  })
})

describe("timeline", () => {
  const clips = [
    { source: "s", inMs: 1000, outMs: 2000 },
    { source: "s", inMs: 5000, outMs: 7000 },
  ]

  it("atBoardTime finds the clip and the moment in its source", () => {
    expect(atBoardTime(clips, 0)).toEqual({ clip: 0, boardMs: 0, sourceMs: 1000 })
    expect(atBoardTime(clips, 999)).toEqual({ clip: 0, boardMs: 999, sourceMs: 1999 })
    expect(atBoardTime(clips, 1000)).toEqual({ clip: 1, boardMs: 1000, sourceMs: 5000 })
    expect(atBoardTime(clips, 99_000)).toEqual({ clip: 1, boardMs: 3000, sourceMs: 7000 })
    expect(atBoardTime([], 500)).toEqual({ clip: 0, boardMs: 0, sourceMs: 0 })
  })

  it("atSourceTime finds where a moment plays, or the next one that does", () => {
    expect(atSourceTime(clips, "s", 1500)).toEqual({ clip: 0, boardMs: 500, sourceMs: 1500 })
    expect(atSourceTime(clips, "s", 3000)).toEqual({ clip: 1, boardMs: 1000, sourceMs: 5000 })
    expect(atSourceTime(clips, "s", 0)).toEqual({ clip: 0, boardMs: 0, sourceMs: 1000 })
    expect(atSourceTime(clips, "s", 8000)).toEqual({ clip: 1, boardMs: 3000, sourceMs: 7000 })
  })

  it("plays says whether a moment survived the cuts", () => {
    expect(plays(clips, "s", 1000)).toBe(true)
    expect(plays(clips, "s", 2000)).toBe(false)
    expect(plays(clips, "t", 1500)).toBe(false)
  })
})
