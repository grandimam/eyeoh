import { describe, expect, it } from "vitest"
import { captionAt, captionLines, captionStates } from "./captions"

const w = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs })

describe("captionLines", () => {
  it("puts the words that are left on the board's timeline", () => {
    const words = [w("You", 100, 300), w("write", 400, 700), w("tasks", 800, 1100), w("here.", 1200, 1500)]
    // "write" is cut: the board plays 0–350 and 750–2000 of the recording.
    const clips = [{ source: "s", inMs: 0, outMs: 350 }, { source: "s", inMs: 750, outMs: 2000 }]
    const lines = captionLines(words, clips, "s")
    expect(lines).toHaveLength(1)
    expect(lines[0]!.words).toEqual([w("You", 100, 300), w("tasks", 400, 700), w("here.", 800, 1100)])
    expect(lines[0]!.startMs).toBe(100)
    expect(lines[0]!.endMs).toBe(1400) // held 300 ms after the last word
  })

  it("starts a new line after a sentence, a long pause, or too many letters", () => {
    const words = [w("One.", 0, 200), w("Two", 300, 500), w("three", 1500, 1700), ...Array.from({ length: 9 }, (_, i) => w("abcdef", 1800 + i * 200, 1950 + i * 200))]
    const lines = captionLines(words, [{ source: "s", inMs: 0, outMs: 10_000 }], "s")
    expect(lines.map((l) => l.words.map((x) => x.text).join(" "))).toEqual(["One.", "Two", "three abcdef abcdef abcdef", "abcdef abcdef abcdef abcdef", "abcdef abcdef"])
    expect(lines[0]!.endMs).toBe(300) // held, but never into the next line
  })

  it("ignores words of other recordings", () => {
    expect(captionLines([w("hi", 0, 100)], [{ source: "other", inMs: 0, outMs: 1000 }], "s")).toEqual([])
  })
})

describe("captionAt and captionStates", () => {
  const lines = captionLines([w("a", 0, 100), w("b", 200, 300), w("c.", 400, 500), w("d", 2000, 2200)], [{ source: "s", inMs: 0, outMs: 5000 }], "s")

  it("finds the line showing and the word being said", () => {
    expect(captionAt(lines, 0)).toEqual({ line: 0, word: 0 })
    expect(captionAt(lines, 250)).toEqual({ line: 0, word: 1 })
    expect(captionAt(lines, 700)).toEqual({ line: 0, word: 2 })
    expect(captionAt(lines, 1500)).toBeNull()
    expect(captionAt(lines, 2100)).toEqual({ line: 1, word: 0 })
  })

  it("lists each state once, in order, without gaps inside a line", () => {
    expect(captionStates(lines)).toEqual([
      { startMs: 0, endMs: 200, line: 0, lit: 0 },
      { startMs: 200, endMs: 400, line: 0, lit: 1 },
      { startMs: 400, endMs: 800, line: 0, lit: 2 },
      { startMs: 2000, endMs: 2500, line: 1, lit: 0 },
    ])
  })
})
