// Transitions between clips (docs/program.md, "Transitions"): a clip says
// how it comes in from the one before (Clip.transition), and this works out
// where each blend falls and what it looks like at a moment, the same for
// the stage and for export. A blend is centred on the cut: the outgoing
// clip plays on past its end for half of it, and the incoming one starts
// before its start for the other half, so the cut keeps its length and
// everything timed on the board (titles, captions, looks) stays put. Export
// draws them with ffmpeg's xfade; the stage with the two video elements it
// already swaps at a cut, drawn as xfade draws them (measured: the picture
// at 20%, 50% and 70% of each).
import { clipStarts } from "./edit"
import type { Clip, TransitionKind } from "./project"

export interface TransitionInfo {
  label: string
  xfade: string // ffmpeg's name for it
  about: string // for jove
}

export const TRANSITIONS: Record<TransitionKind, TransitionInfo> = {
  crossfade: { label: "Crossfade", xfade: "fade", about: "the next clip fades in over the last: the usual soft cut" },
  "wipe-left": { label: "Wipe left", xfade: "wipeleft", about: "the next clip is uncovered by an edge moving from the right to the left" },
  "wipe-right": { label: "Wipe right", xfade: "wiperight", about: "the next clip is uncovered by an edge moving from the left to the right" },
  "slide-left": { label: "Slide left", xfade: "slideleft", about: "the next clip pushes the last out to the left" },
  "slide-right": { label: "Slide right", xfade: "slideright", about: "the next clip pushes the last out to the right" },
}

// A blend at a cut: clip index (the incoming clip), where the cut is in the
// board's time, and how far before and after it the blend reaches.
export interface Blend {
  index: number
  kind: TransitionKind
  cutMs: number
  beforeMs: number // the incoming clip starts this long before its inMs
  afterMs: number // the outgoing clip plays on this long past its outMs
}

// blends lists the board's transitions where they fall, each shortened so
// it fits: at most half of either clip, so two blends never overlap, and
// the incoming clip's lead never before its recording's start.
export function blends(clips: Clip[]): Blend[] {
  const starts = clipStarts(clips)
  const out: Blend[] = []
  for (let i = 1; i < clips.length; i++) {
    const t = clips[i]!.transition
    if (!t) continue
    const prev = clips[i - 1]!
    const c = clips[i]!
    const room = Math.min(prev.outMs - prev.inMs, c.outMs - c.inMs) / 2
    const d = Math.min(t.durationMs, room)
    let beforeMs = Math.floor(d / 2)
    beforeMs = Math.min(beforeMs, c.inMs)
    const afterMs = Math.round(d - beforeMs)
    if (beforeMs + afterMs < 40) continue // too short to see: a cut
    out.push({ index: i, kind: t.kind, cutMs: starts[i]!, beforeMs, afterMs })
  }
  return out
}

// blendAt is the blend playing at a moment of the board, and how far
// through it is (0 to 1), or null between blends.
export function blendAt(list: Blend[], boardMs: number): { blend: Blend; t: number } | null {
  for (const b of list) {
    const from = b.cutMs - b.beforeMs
    const to = b.cutMs + b.afterMs
    if (boardMs >= from && boardMs < to) return { blend: b, t: (boardMs - from) / (to - from) }
  }
  return null
}

export interface BlendStyle {
  opacity: number
  clipPath: string
  transform: string
}

// blendStyles is how the stage draws a blend t of the way through: the
// outgoing and incoming pictures' styles, the incoming one on top. They're
// xfade's, measured (src/shared/transitions.test.ts): a crossfade mixes
// the two in proportion; a wipe uncovers the incoming picture from one
// side; a slide moves both by the same amount.
export function blendStyles(kind: TransitionKind, t: number): { out: BlendStyle; in: BlendStyle } {
  const k = Math.min(1, Math.max(0, t))
  const pct = (v: number) => `${Number((v * 100).toFixed(3))}%`
  const none: BlendStyle = { opacity: 1, clipPath: "", transform: "" }
  switch (kind) {
    case "crossfade":
      return { out: none, in: { ...none, opacity: k } }
    case "wipe-left":
      return { out: none, in: { ...none, clipPath: `inset(0 0 0 ${pct(1 - k)})` } }
    case "wipe-right":
      return { out: none, in: { ...none, clipPath: `inset(0 ${pct(1 - k)} 0 0)` } }
    case "slide-left":
      return { out: { ...none, transform: `translateX(${pct(-k)})` }, in: { ...none, transform: `translateX(${pct(1 - k)})` } }
    case "slide-right":
      return { out: { ...none, transform: `translateX(${pct(k)})` }, in: { ...none, transform: `translateX(${pct(k - 1)})` } }
  }
}
