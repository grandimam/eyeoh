import { describe, expect, it } from "vitest"
import { indexAt, paragraphs } from "./script"

const w = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs })

describe("paragraphs", () => {
  const words = [w("This", 0, 300), w("is", 300, 450), w("jove.", 450, 900), w("You", 2600, 2800), w("write", 2800, 3100), w("tasks.", 3100, 3600), w("Each", 6100, 6400)]

  it("breaks at each shot and after long pauses", () => {
    const ps = paragraphs(words, [{ startMs: 0, endMs: 6000 }, { startMs: 6000, endMs: 9000 }])
    expect(ps.map((p) => [p.startMs, p.shot, p.words.map((x) => x.text).join(" ")])).toEqual([
      [0, 0, "This is jove."],
      [2600, 0, "You write tasks."],
      [6100, 1, "Each"],
    ])
    expect(ps[1]!.words.map((x) => x.i)).toEqual([3, 4, 5])
  })

  it("keeps short pauses inside a paragraph", () => {
    expect(paragraphs(words.slice(0, 3), [], 1200)).toHaveLength(1)
    expect(paragraphs(words.slice(0, 6), [], 2000)).toHaveLength(1)
  })

  it("is empty without words", () => {
    expect(paragraphs([], [{ startMs: 0, endMs: 1000 }])).toEqual([])
  })
})

it("indexAt finds the range playing at a time", () => {
  const rs = [{ startMs: 0, endMs: 300 }, { startMs: 300, endMs: 900 }, { startMs: 2600, endMs: 2800 }]
  expect(indexAt(rs, 0)).toBe(0)
  expect(indexAt(rs, 299)).toBe(0)
  expect(indexAt(rs, 300)).toBe(1)
  expect(indexAt(rs, 1500)).toBe(-1)
  expect(indexAt(rs, 2799)).toBe(2)
  expect(indexAt(rs, 2800)).toBe(-1)
  expect(indexAt([], 10)).toBe(-1)
})
