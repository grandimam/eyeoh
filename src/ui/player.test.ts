// The player's turn-taking, with stand-ins for the two video elements and a
// hand-cranked animation frame, so time only moves when a test moves it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Clip } from "../shared/project"
import { CutPlayer } from "./player"

class FakeVideo extends EventTarget {
  currentTime = 0
  readyState = 1 // HAVE_METADATA
  paused = true
  duration = 10
  style = { opacity: "" }
  attrs = new Set<string>()
  seeks: number[] = []

  constructor() {
    super()
    let t = 0
    Object.defineProperty(this, "currentTime", {
      get: () => t,
      set: (v: number) => {
        t = v
        this.seeks.push(Math.round(v * 1000))
      },
    })
  }

  play() {
    this.paused = false
    return Promise.resolve()
  }
  pause() {
    this.paused = true
  }
  toggleAttribute(name: string, on: boolean) {
    if (on) this.attrs.add(name)
    else this.attrs.delete(name)
  }
  // advance plays on, as a playing element would.
  advance(ms: number) {
    if (!this.paused) this.currentTime = this.currentTime + ms / 1000
  }
}

let frames: Array<() => void> = []
beforeEach(() => {
  frames = []
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => frames.push(f))
  vi.stubGlobal("cancelAnimationFrame", () => {})
})
afterEach(() => vi.unstubAllGlobals())

// frame runs the next animation frame after the playing element moves on ms.
function frame(els: FakeVideo[], ms: number) {
  for (const el of els) el.advance(ms)
  const next = frames
  frames = []
  for (const f of next) f()
}

const clips: Clip[] = [
  { source: "s", inMs: 0, outMs: 1000 },
  { source: "s", inMs: 2000, outMs: 3000 },
  { source: "s", inMs: 5000, outMs: 6000 },
]

function setup(cs: Clip[] | null = clips) {
  const a = new FakeVideo()
  const b = new FakeVideo()
  const p = new CutPlayer(a as unknown as HTMLVideoElement, b as unknown as HTMLVideoElement)
  p.setClips(cs)
  const active = () => (a.attrs.has("data-active") ? a : b)
  const waiting = () => (a.attrs.has("data-active") ? b : a)
  return { a, b, p, active, waiting }
}

describe("CutPlayer", () => {
  it("plays a video straight through before it has a cut", () => {
    const { a, p } = setup(null)
    a.currentTime = 4.2
    expect(p.state()).toEqual({ boardMs: 4200, sourceMs: 4200, playing: false, durationMs: 10_000 })
  })

  it("keeps the next clip waiting in the other element", () => {
    const { a, b, p, waiting } = setup()
    expect(a.attrs.has("data-active")).toBe(true)
    expect(a.style.opacity).toBe("1")
    expect(b.style.opacity).toBe("0")
    expect(waiting().currentTime).toBe(2)
    p.seek(1500) // in the second clip
    expect(p.state()).toMatchObject({ boardMs: 1500, sourceMs: 2500, durationMs: 3000 })
    expect(waiting().currentTime).toBe(5)
  })

  it("switches elements at each cut, so the cut part never plays", () => {
    const { a, b, p, active } = setup()
    p.seek(900)
    p.play()
    expect(a.paused).toBe(false)
    frame([a, b], 50) // at 950: not yet
    expect(active()).toBe(a)
    frame([a, b], 30) // at 980: within a frame of the end
    expect(active()).toBe(b)
    expect(a.paused).toBe(true)
    expect(b.paused).toBe(false)
    expect(b.currentTime).toBe(2)
    expect(a.currentTime).toBe(5) // now waiting for the third clip
    expect(p.state()).toMatchObject({ boardMs: 1000, sourceMs: 2000, playing: true })
  })

  it("plays both clips through a transition, blended, then readies the next clip", () => {
    const cs: Clip[] = [clips[0]!, { ...clips[1]!, transition: { kind: "crossfade", durationMs: 400 } }, clips[2]!]
    const { a, b, p, active } = setup(cs)
    p.seek(700)
    p.play()
    frame([a, b], 50) // 750: before the blend, which starts at 800
    expect(b.paused).toBe(true)
    frame([a, b], 60) // 810: the next clip starts 190 ms before its start, faded in on top
    expect(b.paused).toBe(false)
    expect(Math.round(b.currentTime * 1000)).toBe(1810)
    expect(Number(b.style.opacity)).toBeCloseTo(0.025)
    frame([a, b], 100) // 910
    frame([a, b], 80) // 990: past the cut, the incoming clip is the active one
    expect(active()).toBe(b)
    expect(a.paused).toBe(false) // the outgoing clip plays on under it
    frame([a, b], 100) // 1090
    expect(Math.round(a.currentTime * 1000)).toBe(1090)
    expect(Number(b.style.opacity)).toBeCloseTo(0.725)
    frame([a, b], 120) // 1210: over
    expect(a.paused).toBe(true)
    expect(a.currentTime).toBe(5) // now waiting for the third clip
    expect([a.style.opacity, b.style.opacity]).toEqual(["0", "1"])
  })

  it("shows a transition's moment when paused there, both sides in step", () => {
    const cs: Clip[] = [clips[0]!, { ...clips[1]!, transition: { kind: "wipe-left", durationMs: 400 } }]
    const { b, p } = setup(cs)
    p.seek(900) // a quarter of the way through
    expect(b.currentTime).toBe(1.9)
    expect((b.style as Record<string, string>).clipPath).toBe("inset(0 0 0 75%)")
    p.seek(400) // away from it: as it was
    expect((b.style as Record<string, string>).clipPath).toBe("")
    expect(b.style.opacity).toBe("0")
  })

  it("stops at the end, and plays from the start again", () => {
    const { a, b, p, active } = setup()
    p.seek(2900)
    p.play()
    frame([a, b], 90)
    expect(p.state()).toMatchObject({ boardMs: 3000, playing: false })
    expect(a.paused && b.paused).toBe(true)
    p.play()
    expect(p.state()).toMatchObject({ boardMs: 0, sourceMs: 0, playing: true })
    expect(active().paused).toBe(false)
  })

  it("moves off a moment that was just cut, and stays on one that wasn't", () => {
    const { a, p } = setup([{ source: "s", inMs: 0, outMs: 10_000 }])
    p.seek(2500)
    a.seeks = []
    p.setClips(clips)
    expect(a.seeks).toEqual([]) // 2.5 s still plays: no seek, so no stutter while playing
    expect(p.state()).toMatchObject({ boardMs: 1500, sourceMs: 2500 })
    p.setClips([{ source: "s", inMs: 0, outMs: 1000 }, { source: "s", inMs: 4000, outMs: 6000 }])
    expect(p.state()).toMatchObject({ boardMs: 1000, sourceMs: 4000 })
  })

  it("seekSource goes to the next moment that plays", () => {
    const { p } = setup()
    p.seekSource(3500)
    expect(p.state()).toMatchObject({ boardMs: 2000, sourceMs: 5000 })
    p.seekSource(500)
    expect(p.state()).toMatchObject({ boardMs: 500, sourceMs: 500 })
  })

  it("holds its place while a file loads, and goes back to it once loaded", () => {
    const { a, p } = setup()
    p.seek(1500)
    a.readyState = 0
    a.currentTime = 0 // a new file starts from nothing
    expect(p.state().sourceMs).toBe(2500)
    a.readyState = 1
    a.dispatchEvent(new Event("loadedmetadata"))
    expect(a.currentTime).toBe(2.5)
  })

  it("does nothing with a board that's all cut", () => {
    const { p } = setup([])
    p.play()
    expect(p.state()).toEqual({ boardMs: 0, sourceMs: 0, playing: false, durationMs: 0 })
  })
})
