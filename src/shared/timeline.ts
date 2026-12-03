// Edits in a board's own time, as a timeline makes them: take out a stretch,
// keep only a stretch, put clips in at a moment. Everything timed on the
// board (layers, zooms, effects, what's on top, sounds) moves with the clips,
// so a title stays over the words it was over. Pure: the window and the
// agent use the same ones (see tools.ts).
import { clipStarts, MIN_CLIP_MS, plain } from "./edit"
import { ASPECTS, versionOf, type Aspect, type Clip, type VideoBoard, captionsClear } from "./project"

// A timed thing, as these edits see it: where it starts and how long it is.
interface Span {
  atMs: number
  durationMs: number
}

// The shortest a timed thing can be and still be kept.
const MIN_TIMED_MS = 100

// cutClips takes [fromMs, toMs) of the board's time out of its clips,
// splitting the clips at its edges.
export function cutClips(clips: Clip[], fromMs: number, toMs: number): Clip[] {
  const starts = clipStarts(clips)
  const out: Clip[] = []
  clips.forEach((c, i) => {
    const s = starts[i]!
    const e = starts[i + 1]!
    if (e <= fromMs || s >= toMs) return void out.push(c)
    const head = s < fromMs && fromMs - s >= MIN_CLIP_MS
    if (head) out.push({ ...c, outMs: c.inMs + (fromMs - s) })
    if (e > toMs && e - toMs >= MIN_CLIP_MS) out.push(head ? plain({ ...c, inMs: c.inMs + (toMs - s) }) : { ...c, inMs: c.inMs + (toMs - s) })
  })
  return out
}

// splitAt cuts the clip playing at atMs in two there and says where clips
// put in at that moment go. A moment this close to a clip's edge is the edge.
export function splitAt(clips: Clip[], atMs: number): { clips: Clip[]; index: number } {
  const starts = clipStarts(clips)
  const total = starts[starts.length - 1]!
  if (atMs <= MIN_CLIP_MS) return { clips, index: 0 }
  if (atMs >= total - MIN_CLIP_MS) return { clips, index: clips.length }
  for (let i = 0; i < clips.length; i++) {
    const s = starts[i]!
    const e = starts[i + 1]!
    if (atMs < s || atMs >= e) continue
    if (atMs - s < MIN_CLIP_MS) return { clips, index: i }
    if (e - atMs < MIN_CLIP_MS) return { clips, index: i + 1 }
    const c = clips[i]!
    const cut = c.inMs + (atMs - s)
    return { clips: [...clips.slice(0, i), { ...c, outMs: cut }, plain({ ...c, inMs: cut }), ...clips.slice(i + 1)], index: i + 1 }
  }
  return { clips, index: clips.length }
}

// minus is a span with [fromMs, toMs) taken out and what was after it
// closed up: null when nothing worth keeping is left. head is how much was
// taken off its start (for something that plays media, where it now starts).
function minus<T extends Span>(t: T, fromMs: number, toMs: number, min = MIN_TIMED_MS): (T & { head: number }) | null {
  const gap = toMs - fromMs
  const a = t.atMs
  const b = t.atMs + t.durationMs
  if (b <= fromMs) return { ...t, head: 0 }
  if (a >= toMs) return { ...t, atMs: a - gap, head: 0 }
  const start = Math.min(a, fromMs)
  const end = b <= toMs ? fromMs : b - gap
  if (end - start < min) return null
  return { ...t, atMs: start, durationMs: end - start, head: a >= fromMs ? toMs - a : 0 }
}

// removeSpan takes [fromMs, toMs) of the board's time out: its clips, and
// what's timed in it.
export function removeSpan(board: VideoBoard, fromMs: number, toMs: number): VideoBoard {
  const from = Math.max(0, Math.round(fromMs))
  const to = Math.round(toMs)
  if (to - from < MIN_CLIP_MS) throw new Error("that stretch is too short to take out")
  const clips = cutClips(board.clips, from, to)
  if (clips.length === 0) throw new Error("that would take out the whole video")
  const keep = <T extends Span>(items: T[], min?: number): T[] =>
    items.flatMap((x) => {
      const r = minus(x, from, to, min)
      if (!r) return []
      const { head: _h, ...rest } = r
      return [rest as unknown as T]
    })
  const media = <T extends Span & { inMs: number }>(items: T[]): T[] =>
    items.flatMap((x) => {
      const r = minus(x, from, to)
      if (!r) return []
      const { head, ...rest } = r
      return [{ ...(rest as unknown as T), inMs: x.inMs + head }]
    })
  const effects = board.effects.flatMap((e) => {
    if (e.toMs === null) {
      const start = e.fromMs >= to ? e.fromMs - (to - from) : Math.min(e.fromMs, from)
      return [{ ...e, fromMs: start }]
    }
    const r = minus({ atMs: e.fromMs, durationMs: Math.max(1, e.toMs - e.fromMs) }, from, to, 1)
    return r ? [{ ...e, fromMs: r.atMs, toMs: r.atMs + r.durationMs }] : []
  })
  const gap = to - from
  const path = board.framing.path?.flatMap((p) => (p.atMs < from ? [p] : p.atMs >= to ? [{ ...p, atMs: p.atMs - gap }] : []))
  const framing = path ? { ...board.framing, path } : board.framing
  return { ...board, clips, framing, layers: keep(board.layers), zooms: keep(board.zooms, 300), effects, overlays: media(board.overlays), sounds: media(board.sounds) }
}

// keepSpan keeps only [fromMs, toMs) of the board's time.
export function keepSpan(board: VideoBoard, fromMs: number, toMs: number): VideoBoard {
  const total = clipStarts(board.clips)[board.clips.length] ?? 0
  const from = Math.max(0, Math.round(fromMs))
  const to = Math.min(total, Math.round(toMs))
  if (to - from < MIN_CLIP_MS) throw new Error("that stretch is too short to keep")
  let b = board
  if (to < total - MIN_CLIP_MS) b = removeSpan(b, to, total)
  if (from > MIN_CLIP_MS) b = removeSpan(b, 0, from)
  return b
}

// What comes with clips put into a board: another board's timed things, in
// that board's time (its layers, zooms, effects, what's on top and sounds).
export type Timed = Pick<VideoBoard, "layers" | "zooms" | "effects" | "overlays" | "sounds">

// insertAt puts clips into the board at atMs (a clip playing there is split),
// moves what's timed after that moment along by their length, and adds what
// came with them, at that moment, with ids of their own.
export function insertAt(board: VideoBoard, atMs: number, clips: Clip[], timed?: Timed): VideoBoard {
  const added = clips.reduce((n, c) => n + (c.outMs - c.inMs), 0)
  if (clips.length === 0 || added <= 0) throw new Error("there's nothing to put in")
  const split = splitAt(board.clips, Math.max(0, atMs))
  const at = clipStarts(split.clips)[split.index]!
  const later = <T extends Span>(x: T): T => (x.atMs >= at ? { ...x, atMs: x.atMs + added } : x)
  const next: VideoBoard = {
    ...board,
    clips: [...split.clips.slice(0, split.index), ...clips, ...split.clips.slice(split.index)],
    framing: board.framing.path ? { ...board.framing, path: board.framing.path.map((p) => (p.atMs >= at ? { ...p, atMs: p.atMs + added } : p)) } : board.framing,
    layers: board.layers.map(later),
    zooms: board.zooms.map(later),
    effects: board.effects.map((e) => (e.fromMs >= at ? { ...e, fromMs: e.fromMs + added, toMs: e.toMs === null ? null : e.toMs + added } : e)),
    overlays: board.overlays.map(later),
    sounds: board.sounds.map(later),
  }
  if (!timed) return next
  const fresh = (prefix: string, taken: Array<{ id: string }>) => {
    const ids = new Set(taken.map((x) => x.id))
    return () => {
      let n = ids.size + 1
      while (ids.has(`${prefix}${n}`)) n++
      ids.add(`${prefix}${n}`)
      return `${prefix}${n}`
    }
  }
  const layerId = fresh("l", next.layers)
  const zoomId = fresh("z", next.zooms)
  const effectId = fresh("e", next.effects)
  const overlayId = fresh("o", next.overlays)
  const soundId = fresh("s", next.sounds)
  const end = at + added
  const inside = <T extends Span>(x: T) => x.atMs < added
  return {
    ...next,
    layers: [...next.layers, ...timed.layers.filter(inside).map((l) => ({ ...l, id: layerId(), atMs: l.atMs + at, durationMs: Math.min(l.durationMs, end - (l.atMs + at)) }))].sort((a, b) => a.atMs - b.atMs),
    zooms: [...next.zooms, ...timed.zooms.filter(inside).map((z) => ({ ...z, id: zoomId(), atMs: z.atMs + at }))].sort((a, b) => a.atMs - b.atMs),
    effects: [...next.effects, ...timed.effects.filter((e) => e.kind !== "look" && e.fromMs < added).map((e) => ({ ...e, id: effectId(), fromMs: e.fromMs + at, toMs: e.toMs === null ? end : Math.min(end, e.toMs + at) }))],
    overlays: [...next.overlays, ...timed.overlays.filter(inside).map((o) => ({ ...o, id: overlayId(), atMs: o.atMs + at, durationMs: Math.min(o.durationMs, end - (o.atMs + at)) })).filter((o) => o.durationMs >= MIN_TIMED_MS)],
    sounds: [...next.sounds, ...timed.sounds.filter(inside).map((s) => ({ ...s, id: soundId(), atMs: s.atMs + at }))],
  }
}

// shortOf makes a new board from a stretch of one: the same cut, sound and
// what's on top, only that stretch (all of it without one), in a shape,
// with captions on: a Short, a Reel, a square post, or a clip of it. In
// another shape, layers stay behind, as with versionOf (they're laid out
// for the old one).
export function shortOf(board: VideoBoard, id: string, name: string, aspect: Aspect, range?: { fromMs: number; toMs: number }): VideoBoard {
  const shaped = sameShape(board, aspect) ? { ...board, id, name } : versionOf(board, id, name, aspect)
  const cut = range ? keepSpan(shaped, range.fromMs, range.toMs) : shaped
  return captionsClear({ ...cut, captions: { ...cut.captions, enabled: true } })
}

// sameShape: the board is already that shape.
export function sameShape(board: VideoBoard, aspect: Aspect): boolean {
  const a = ASPECTS[aspect]
  return Math.abs(a.width / a.height - board.output.width / board.output.height) < 0.01
}
