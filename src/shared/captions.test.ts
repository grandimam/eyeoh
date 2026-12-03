import { describe, expect, it } from "vitest"
import { captionAt, captionLines, captionStates, fixWords, fixedWords } from "./captions"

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

describe("fixing what the transcript misheard", () => {
  const words = [
    { text: "Welcome", startMs: 0, endMs: 300 },
    { text: "to", startMs: 300, endMs: 400 },
    { text: "Joe", startMs: 400, endMs: 700 },
    { text: "design.", startMs: 700, endMs: 1100 },
    { text: "joe,", startMs: 1200, endMs: 1500 },
    { text: "Joe", startMs: 1600, endMs: 1800 },
    { text: "Smith", startMs: 1800, endMs: 2100 },
  ]
  it("spells a word as it should be everywhere it's said, keeping its punctuation", () => {
    const r = fixWords(words, "s", undefined, "Joe", "Jove")
    expect(r.places).toBe(3)
    expect(fixedWords(words, "s", r.fixes).map((w) => w.text)).toEqual(["Welcome", "to", "Jove", "design.", "Jove,", "Jove", "Smith"])
    expect(fixedWords(words, "other", r.fixes)).toBe(words) // another recording's words are its own
  })

  it("fixes several words at once, and puts one back as it was heard", () => {
    const r = fixWords(words, "s", undefined, "Joe Smith", "Jo Smyth")
    expect(r.places).toBe(1)
    expect(fixedWords(words, "s", r.fixes).slice(5).map((w) => w.text)).toEqual(["Jo", "Smyth"])
    const merged = fixWords(words, "s", undefined, "Joe Smith", "Josmith")
    expect(fixedWords(words, "s", merged.fixes).slice(5).map((w) => w.text)).toEqual(["Josmith", ""])
    const back = fixWords(words, "s", r.fixes, "Jo Smyth", "Joe Smith")
    expect(back.fixes).toEqual([])
    expect(fixWords(words, "s", undefined, "nobody", "x").places).toBe(0)
  })
})
