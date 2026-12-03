import { describe, expect, it } from "vitest"
import { cut } from "./edit"
import { cutClips, splitAt } from "./timeline"
import { blendAt, blends, blendStyles } from "./transitions"
import type { Clip, VideoBoard } from "./project"

const clips: Clip[] = [
  { source: "s", inMs: 0, outMs: 4000 },
  { source: "s", inMs: 6000, outMs: 9000, transition: { kind: "crossfade", durationMs: 600 } },
  { source: "s", inMs: 100, outMs: 500, transition: { kind: "wipe-left", durationMs: 1000 } },
]

describe("transitions", () => {
  it("centres each blend on its cut, shortened to fit its clips and the recording's start", () => {
    expect(blends(clips)).toEqual([
      { index: 1, kind: "crossfade", cutMs: 4000, beforeMs: 300, afterMs: 300 },
      // A 400 ms clip: at most half of it (200), and only 100 ms of the recording before its start.
      { index: 2, kind: "wipe-left", cutMs: 7000, beforeMs: 100, afterMs: 100 },
    ])
    expect(blends([{ ...clips[1]! }])).toEqual([]) // the first clip comes in from nothing
  })

  it("says which blend plays at a moment, and how far through", () => {
    const list = blends(clips)
    expect(blendAt(list, 3699)).toBeNull()
    expect(blendAt(list, 3700)).toEqual({ blend: list[0], t: 0 })
    expect(blendAt(list, 4150)!.t).toBeCloseTo(0.75)
    expect(blendAt(list, 4300)).toBeNull()
  })

  it("draws each as xfade does, measured: what's showing at 20% across a 100-wide frame", () => {
    // The incoming picture's left edge at 20% of the way through, from its styles.
    expect(blendStyles("crossfade", 0.2).in.opacity).toBe(0.2)
    expect(blendStyles("wipe-left", 0.2).in.clipPath).toBe("inset(0 0 0 80%)") // xfade: incoming at x ≥ 80
    expect(blendStyles("wipe-right", 0.2).in.clipPath).toBe("inset(0 80% 0 0)") // incoming at x < 20
    expect(blendStyles("slide-left", 0.2)).toMatchObject({ out: { transform: "translateX(-20%)" }, in: { transform: "translateX(80%)" } })
    expect(blendStyles("slide-right", 0.2)).toMatchObject({ out: { transform: "translateX(20%)" }, in: { transform: "translateX(-80%)" } })
  })

  it("keeps a transition with the first piece of a clip that's cut in two", () => {
    const board = { clips } as VideoBoard
    const after = cut(board, "s", 7000, 8000).clips
    expect(after.map((c) => [c.inMs, c.transition?.kind ?? null])).toEqual([[0, null], [6000, "crossfade"], [8000, null], [100, "wipe-left"]])
    expect(splitAt(clips, 5000).clips.map((c) => c.transition?.kind ?? null)).toEqual([null, "crossfade", null, "wipe-left"])
    expect(cutClips(clips, 4500, 5000).map((c) => c.transition?.kind ?? null)).toEqual([null, "crossfade", null, "wipe-left"])
  })
})
