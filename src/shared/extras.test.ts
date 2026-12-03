import { describe, expect, it } from "vitest"
import { chaptersFor, chaptersText, srtFor } from "./extras"
import type { Clip } from "./project"

describe("what goes with an export", () => {
  it("writes the caption lines as a SubRip file", () => {
    const srt = srtFor([
      { startMs: 0, endMs: 1500, words: [{ text: "So", startMs: 0, endMs: 300 }, { text: "pricing.", startMs: 400, endMs: 900 }] },
      { startMs: 3_723_004, endMs: 3_725_000, words: [{ text: "Later", startMs: 3_723_004, endMs: 3_724_000 }] },
      { startMs: 5000, endMs: 5000, words: [] },
    ])
    expect(srt).toBe("1\n00:00:00,000 --> 00:00:01,500\nSo pricing.\n\n2\n01:02:03,004 --> 01:02:05,000\nLater\n")
  })

  it("makes chapters from the sections, where they play in the cut, by YouTube's rules", () => {
    // 0–30 s and 40–90 s of the recording: 80 s of cut.
    const clips: Clip[] = [{ source: "a", inMs: 0, outMs: 30_000 }, { source: "a", inMs: 40_000, outMs: 90_000 }]
    const sections = [
      { startMs: 2000, endMs: 20_000, label: "Intro" },
      { startMs: 20_000, endMs: 25_000, label: "Aside" }, // 20 s into the cut: a chapter
      { startMs: 25_000, endMs: 50_000, label: "Pricing" }, // starts 5 s after Aside: folded into it
      { startMs: 32_000, endMs: 38_000, label: "Cut" }, // not in the cut
      { startMs: 60_000, endMs: 90_000, label: "Demo" }, // at 30 + 20 = 50 s of the cut
    ]
    const r = chaptersFor(clips, () => sections)
    expect(r).toEqual({ chapters: [{ atMs: 0, title: "Intro" }, { atMs: 20_000, title: "Aside" }, { atMs: 50_000, title: "Demo" }] })
    expect(chaptersText((r as { chapters: [] }).chapters)).toBe("0:00 Intro\n0:20 Aside\n0:50 Demo\n")
  })

  it("says why there are none", () => {
    const clips: Clip[] = [{ source: "a", inMs: 0, outMs: 60_000 }]
    expect(chaptersFor(clips, () => [])).toEqual({ none: "no sections saved for what this video plays" })
    expect(chaptersFor(clips, () => [{ startMs: 0, endMs: 30_000, label: "A" }, { startMs: 30_000, endMs: 60_000, label: "B" }])).toEqual({ none: "only 2 sections of ten seconds or more in the cut; YouTube needs 3" })
  })
})
