// The camera: which part of the recording a video board shows at each
// moment, from its framing and its zooms. The stage moves the video with
// cameraAt every frame; export hands ffmpeg the same thing as expressions
// (cameraExpressions), so the two match.
import type { Framing, Zoom } from "./project"

// A rect of the recording, as fractions of its width and height, top left
// first. In fill mode it has the output's shape; in fit mode the recording's.
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface CameraSetup {
  framing: Framing
  zooms: Zoom[]
  source: { width: number; height: number }
  output: { width: number; height: number }
}

const RAMP_MS = 450 // to ease in, and out, at most

// baseRect is what the board shows when no zoom is on.
export function baseRect(c: CameraSetup, boardMs = 0): Rect {
  if (c.framing.mode === "fit") return { x: 0, y: 0, w: 1, h: 1 }
  const src = c.source.width / c.source.height
  const out = c.output.width / c.output.height
  const w = out < src ? out / src : 1
  const h = out < src ? 1 : src / out
  const f = focusAt(c.framing, boardMs)
  return around(f.x, f.y, w, h)
}

// MOVE_MS is how long a fill that moves takes to go from one focus of its
// path to the next: it eases over the moment before each.
export const MOVE_MS = 600

// moveMs is how long the move to path[i] takes: MOVE_MS, or the time since
// the one before if that's shorter.
function moveMs(path: NonNullable<Framing["path"]>, i: number): number {
  return Math.max(1, Math.min(MOVE_MS, path[i]!.atMs - path[i - 1]!.atMs))
}

// focusAt is where a fill centres at boardMs: its point, or along its path.
export function focusAt(f: Framing, boardMs: number): { x: number; y: number } {
  const path = f.path
  if (!path || path.length === 0) return { x: f.x, y: f.y }
  let p = path[0]!
  for (let i = 1; i < path.length; i++) {
    const q = path[i]!
    const start = q.atMs - moveMs(path, i)
    if (boardMs < start) break
    if (boardMs < q.atMs) {
      const k = ease((boardMs - start) / (q.atMs - start))
      return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }
    }
    p = q
  }
  return { x: p.x, y: p.y }
}

// zoomRect is what a zoom shows: the base, scale times closer, around its
// point, kept inside the recording.
export function zoomRect(c: CameraSetup, z: Zoom): Rect {
  const b = baseRect(c)
  return around(z.x, z.y, b.w / z.scale, b.h / z.scale)
}

function around(cx: number, cy: number, w: number, h: number): Rect {
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi))
}

// ease is smoothstep: slow at both ends.
export function ease(u: number): number {
  const t = clamp(u, 0, 1)
  return t * t * (3 - 2 * t)
}

// zoomAmount is how far a zoom is in at boardMs: 0 outside it, 1 at full,
// eased between.
export function zoomAmount(z: Zoom, boardMs: number): number {
  const end = z.atMs + z.durationMs
  if (boardMs < z.atMs || boardMs >= end) return 0
  const ramp = Math.min(RAMP_MS, z.durationMs / 3)
  if (boardMs < z.atMs + ramp) return ease((boardMs - z.atMs) / ramp)
  if (boardMs > end - ramp) return ease((end - boardMs) / ramp)
  return 1
}

// cameraAt is the rect shown at boardMs. Zooms that overlap: the later wins.
export function cameraAt(c: CameraSetup, boardMs: number): Rect {
  const base = baseRect(c, boardMs)
  const zooms = sorted(c.zooms)
  for (let i = zooms.length - 1; i >= 0; i--) {
    const z = zooms[i]!
    const k = zoomAmount(z, boardMs)
    if (k > 0) return mix(base, zoomRect(c, z), k)
  }
  return base
}

function sorted(zooms: Zoom[]): Zoom[] {
  return [...zooms].sort((a, b) => a.atMs - b.atMs)
}

function mix(a: Rect, b: Rect, k: number): Rect {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k }
}

// isWhole says whether the camera always shows the whole recording, at the
// output's shape: then export needn't move it.
export function isWhole(c: CameraSetup): boolean {
  const b = baseRect(c)
  const sameShape = Math.abs(c.source.width / c.source.height - c.output.width / c.output.height) < 0.01
  return c.zooms.length === 0 && (c.framing.mode === "fit" ? sameShape : b.w > 0.999 && b.h > 0.999) && !(c.framing.mode === "fill" && (c.framing.path?.length ?? 0) > 1 && (b.w < 0.999 || b.h < 0.999))
}

// cameraExpressions is the camera as ffmpeg expressions of the time t, in
// seconds, for the rect's left, top, width and height in pixels of a frame
// width × height: the same numbers as cameraAt.
export function cameraExpressions(c: CameraSetup, width: number, height: number, t: string): { x: string; y: string; w: string; h: string } {
  const base = baseRect(c)
  // The base's left and top: fixed, or following the path (the focus, eased
  // from keyframe to keyframe, the rect kept inside the recording).
  const path = c.framing.mode === "fill" ? (c.framing.path ?? []) : []
  const smooth = (u: string) => `(${u})*(${u})*(3-2*(${u}))`
  const moving = (pick: "x" | "y", size: number, frame: number): string => {
    let tail = num(path.at(-1)![pick])
    for (let i = path.length - 1; i >= 1; i--) {
      const p = path[i - 1]!
      const q = path[i]!
      const start = (q.atMs - moveMs(path, i)) / 1000
      const end = q.atMs / 1000
      tail = `if(lt(${t},${num(start)}),${num(p[pick])},if(lt(${t},${num(end)}),${num(p[pick])}+(${num(q[pick] - p[pick])})*${smooth(`(${t}-${num(start)})/${num(end - start)}`)},${tail}))`
    }
    return `clip((${tail})*${num(frame)}-${num((size * frame) / 2)},0,${num(Math.max(0, frame - size * frame))})`
  }
  const baseX = path.length > 1 ? moving("x", base.w, width) : num(base.x * width)
  const baseY = path.length > 1 ? moving("y", base.h, height) : num(base.y * height)
  const parts = { x: [baseX, (r: Rect) => r.x * width], y: [baseY, (r: Rect) => r.y * height], w: [num(base.w * width), (r: Rect) => r.w * width], h: [num(base.h * height), (r: Rect) => r.h * height] } as const
  const out = {} as { x: string; y: string; w: string; h: string }
  for (const key of ["x", "y", "w", "h"] as const) {
    const [b, of] = parts[key]
    let expr = b
    // Earliest first, each wrapping the next: the later zoom wins.
    for (const z of sorted(c.zooms)) {
      const a = z.atMs / 1000
      const d = (z.atMs + z.durationMs) / 1000
      const ramp = Math.min(RAMP_MS, z.durationMs / 3) / 1000
      const target = of(zoomRect(c, z))
      const k = `if(lt(${t},${num(a + ramp)}),${smooth(`(${t}-${num(a)})/${num(ramp)}`)},if(lt(${t},${num(d - ramp)}),1,${smooth(`(${num(d)}-${t})/${num(ramp)}`)}))`
      expr = `if(between(${t},${num(a)},${num(d)}),(${b})+(${num(target)}-(${b}))*(${k}),${expr})`
    }
    out[key] = expr
  }
  return out
}

function num(v: number): string {
  return Number(v.toFixed(4)).toString()
}
