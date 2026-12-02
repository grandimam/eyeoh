// The faces lane (docs/media-index.md, "Faces"): a detector (an adapter in
// analyzers/: Apple's Vision, today) finds the faces in a few frames a
// second of the working copy; joinFaces follows each face from frame to
// frame and joins what it saw into stretches ("face1 at the centre,
// 0:00–0:28"), a new one whenever the face moves more than a little. Any
// detector that gives samples in this shape gets the same lane.
import type { Box, LaneItem } from "../shared/lanes"

// FACES_VERSION is the faces lane's: raise it when finding or joining
// changes, and every recording's lane is made again.
export const FACES_VERSION = 1
export const FACES_PER_SECOND = 3

export interface FaceSample {
  ms: number
  faces: Array<Box & { c: number }> // c: how sure Vision is, 0 to 1
}

const SURE = 0.5 // less sure than this isn't a face
const SMALLEST = 0.0015 // of the frame's area: smaller is noise
const SAME_IOU = 0.2 // overlapping this much, frame to frame, it's the same face
const SAME_NEAR = 0.08 // or its centre moved less than this
const MOVED = 0.06 // its centre moved this far from where a stretch began: a new stretch
const BACK_WITHIN = 3000 // ms: a face gone this briefly, back near where it was, is the same face
const BACK_NEAR = 0.15
const SHORTEST = 500 // ms a face must be seen, all told, to count

interface Track {
  ref: string
  last: Box
  lastMs: number
  done: boolean
  stretches: Array<{ startMs: number; endMs: number; boxes: Box[]; sure: number[]; anchor: Box }>
}

const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
const dist = (a: Box, b: Box) => Math.hypot(centre(a).x - centre(b).x, centre(a).y - centre(b).y)
function iou(a: Box, b: Box): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  const inter = ix * iy
  return inter / Math.max(1e-9, a.w * a.h + b.w * b.h - inter)
}
const r3 = (n: number) => Math.round(n * 1000) / 1000

// joinFaces turns what Vision saw, sample by sample (stepMs apart), into
// the faces lane's items.
export function joinFaces(samples: FaceSample[], stepMs: number, durationMs: number): LaneItem[] {
  const gap = Math.max(2 * stepMs, 1000) // unseen longer than this, a face has gone
  const tracks: Track[] = []
  let n = 0
  const sorted = [...samples].sort((a, b) => a.ms - b.ms)
  for (const s of sorted) {
    const faces = s.faces.filter((f) => f.c >= SURE && f.w * f.h >= SMALLEST)
    for (const t of tracks) if (!t.done && s.ms - t.lastMs > gap) t.done = true
    const live = tracks.filter((t) => !t.done)
    // Pair each face with the face it was a moment ago, best matches first.
    const pairs: Array<{ t: Track; f: (typeof faces)[number]; score: number }> = []
    for (const t of live) for (const f of faces) {
      const o = iou(t.last, f)
      if (o >= SAME_IOU || dist(t.last, f) < SAME_NEAR) pairs.push({ t, f, score: o - dist(t.last, f) })
    }
    pairs.sort((a, b) => b.score - a.score)
    const usedT = new Set<Track>()
    const usedF = new Set<object>()
    for (const p of pairs) {
      if (usedT.has(p.t) || usedF.has(p.f)) continue
      usedT.add(p.t)
      usedF.add(p.f)
      const st = p.t.stretches.at(-1)!
      if (dist(st.anchor, p.f) > MOVED) {
        st.endMs = s.ms
        p.t.stretches.push({ startMs: s.ms, endMs: s.ms + stepMs, boxes: [p.f], sure: [p.f.c], anchor: p.f })
      } else {
        st.endMs = s.ms + stepMs
        st.boxes.push(p.f)
        st.sure.push(p.f.c)
      }
      p.t.last = p.f
      p.t.lastMs = s.ms
    }
    for (const f of faces) {
      if (usedF.has(f)) continue
      // Someone back after a moment away, near where they were, is them.
      const back = tracks.filter((t) => t.done && s.ms - t.lastMs <= BACK_WITHIN && dist(t.last, f) < BACK_NEAR && !usedT.has(t)).sort((a, b) => dist(a.last, f) - dist(b.last, f))[0]
      const stretch = { startMs: s.ms, endMs: s.ms + stepMs, boxes: [f], sure: [f.c], anchor: f }
      if (back) {
        back.done = false
        back.last = f
        back.lastMs = s.ms
        back.stretches.push(stretch)
        usedT.add(back)
      } else {
        tracks.push({ ref: `face${++n}`, last: f, lastMs: s.ms, done: false, stretches: [stretch] })
      }
    }
  }
  const items: LaneItem[] = []
  // Faces seen too briefly were noise; the rest are numbered in the order they first show.
  const kept = tracks.filter((t) => t.stretches.reduce((sum, st) => sum + (st.endMs - st.startMs), 0) >= SHORTEST)
  const names = new Map(kept.map((t, i) => [t.ref, `face${i + 1}`]))
  for (const t of kept) {
    for (const st of t.stretches) {
      const avg = (pick: (b: Box) => number) => st.boxes.reduce((sum, b) => sum + pick(b), 0) / st.boxes.length
      items.push({
        startMs: Math.max(0, st.startMs),
        endMs: Math.min(durationMs, st.endMs),
        ref: names.get(t.ref)!,
        box: { x: r3(avg((b) => b.x)), y: r3(avg((b) => b.y)), w: r3(avg((b) => b.w)), h: r3(avg((b) => b.h)) },
        value: r3(st.sure.reduce((a, b) => a + b, 0) / st.sure.length),
      })
    }
  }
  return items.filter((it) => it.endMs > it.startMs).sort((a, b) => a.startMs - b.startMs || (a.ref ?? "").localeCompare(b.ref ?? ""))
}
