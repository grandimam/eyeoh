import { describe, expect, it } from "vitest"
import { designBoardFor, videoBoardFor, type Source } from "./project"
import { describeTarget, fits, targetFor, TARGETS } from "./targets"

const source: Source = { id: "s", file: "/tmp/a.mov", durationMs: 60_000, width: 1920, height: 1080, fps: 30, hasAudio: true }

describe("targets", () => {
  it("knows where a board is going from its shape, unless it says", () => {
    const wide = videoBoardFor("b1", "cut", source)
    expect(targetFor(wide)?.id).toBe("youtube")
    const tall = { ...wide, output: { ...wide.output, width: 1080, height: 1920 } }
    expect(targetFor(tall)?.id).toBe("youtube-shorts")
    expect(targetFor({ ...tall, target: "tiktok" as const })?.id).toBe("tiktok")
    const square = { ...wide, output: { ...wide.output, width: 1080, height: 1080 } }
    expect(targetFor(square)).toBeNull()
    expect(targetFor(designBoardFor("d1", "thumbnail", 1280, 720))?.id).toBe("thumbnail")
    expect(targetFor(designBoardFor("d2", "post", 1080, 1080))).toBeNull()
  })

  it("says what fits, and tells jove the rules", () => {
    expect(fits(TARGETS["youtube-shorts"], { width: 720, height: 1280 })).toBe(true)
    expect(fits(TARGETS["youtube-shorts"], { width: 500, height: 500 })).toBe(true)
    expect(fits(TARGETS["youtube-shorts"], { width: 1920, height: 1080 })).toBe(false)
    const shorts = describeTarget(TARGETS["youtube-shorts"])
    expect(shorts).toContain("at most 180 s")
    expect(shorts).toContain("keep text and faces clear of the top 12%, bottom 22%")
    expect(describeTarget(TARGETS["instagram-reels"])).toContain("best under 180 s")
    expect(describeTarget(TARGETS.thumbnail)).toContain("under 2 MB")
  })

  it("says when each was checked, and where from", () => {
    for (const t of Object.values(TARGETS)) {
      expect(t.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(t.sources.length).toBeGreaterThan(0)
    }
  })
})
