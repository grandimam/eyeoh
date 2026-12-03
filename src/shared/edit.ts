// Edits to a board, and how a board's timeline maps to its sources. Pure, so
// the main process applies them, the UI previews them, and the AI (milestone
// 3) will call the same actions. See docs/design.md, "The AI's actions".
import { z } from "zod"
import type { Range, Word } from "./media-index"
import type { Clip, VideoBoard, Zoom } from "./project"

// A piece shorter than this left between two cuts is dropped: it would only
// flash on screen.
export const MIN_CLIP_MS = 50

// How far a cut reaches into the pause on each side of the words it removes,
// at most. The rest of the pause stays, so the speech keeps its rhythm.
export const WORD_PAD_MS = 200

const ms = z.number().int().nonnegative()

// An edit someone, or the AI, makes to a board. Ranges are of one source, in
// the source's own time.
export const Edit = z.discriminatedUnion("kind", [
  // cut removes the range wherever the board plays it.
  z.object({ kind: z.literal("cut"), source: z.string().min(1), inMs: ms, outMs: ms }),
  // restore puts a cut range back.
  z.object({ kind: z.literal("restore"), source: z.string().min(1), inMs: ms, outMs: ms }),
  // keep_only makes the board play just these ranges, in recording order.
  z.object({ kind: z.literal("keep_only"), source: z.string().min(1), ranges: z.array(z.object({ inMs: ms, outMs: ms })).min(1) }),
  // captions turns the board's captions on or off.
  z.object({ kind: z.literal("captions"), enabled: z.boolean() }),
  // audio changes what export does to the sound; a field left out stays.
  z.object({ kind: z.literal("audio"), denoise: z.boolean().optional(), loudnessLufs: z.number().min(-70).max(0).nullable().optional(), volume: z.number().min(0).max(400).optional(), music: z.object({ file: z.string().min(1), volume: z.number().min(0).max(200), duck: z.boolean() }).nullable().optional() }),
  // fade sets the fades from and to black at the start and the end.
  z.object({ kind: z.literal("fade"), inMs: z.number().int().min(0).max(10_000).optional(), outMs: z.number().int().min(0).max(10_000).optional() }),
  // framing changes how the recording fills a frame of another shape.
  z.object({ kind: z.literal("framing"), mode: z.enum(["fill", "fit"]).optional(), x: z.number().min(0).max(1).optional(), y: z.number().min(0).max(1).optional() }),
  // add_zoom moves in on a point for a while, in the board's time.
  z.object({ kind: z.literal("add_zoom"), atMs: ms, durationMs: z.number().int().min(300), x: z.number().min(0).max(1), y: z.number().min(0).max(1), scale: z.number().min(1.1).max(4) }),
  z.object({ kind: z.literal("remove_zoom"), id: z.string().min(1) }),
])
export type Edit = z.infer<typeof Edit>

// applyEdit returns the board with the edit made. An edit that changes
// nothing returns the same board. durationOf says how long a source is.
export function applyEdit(board: VideoBoard, edit: Edit, durationOf: (source: string) => number): VideoBoard {
  switch (edit.kind) {
    case "cut":
      if (edit.outMs <= edit.inMs) throw new Error("the range must end after it starts")
      return cut(board, edit.source, edit.inMs, edit.outMs)
    case "restore":
      if (edit.outMs <= edit.inMs) throw new Error("the range must end after it starts")
      return restore(board, edit.source, edit.inMs, Math.min(edit.outMs, durationOf(edit.source)))
    case "keep_only":
      return keepOnly(board, edit.source, edit.ranges, durationOf(edit.source))
    case "captions":
      return board.captions.enabled === edit.enabled ? board : { ...board, captions: { ...board.captions, enabled: edit.enabled } }
    case "audio": {
      const audio = { ...board.audio }
      if (edit.denoise !== undefined) audio.denoise = edit.denoise
      if (edit.loudnessLufs !== undefined) audio.loudnessLufs = edit.loudnessLufs
      if (edit.volume !== undefined) audio.volume = edit.volume
      if (edit.music !== undefined) audio.music = edit.music
      return JSON.stringify(audio) === JSON.stringify(board.audio) ? board : { ...board, audio }
    }
    case "fade": {
      const fade = { inMs: edit.inMs ?? board.fade.inMs, outMs: edit.outMs ?? board.fade.outMs }
      return fade.inMs === board.fade.inMs && fade.outMs === board.fade.outMs ? board : { ...board, fade }
    }
    case "framing": {
      const framing = { mode: edit.mode ?? board.framing.mode, x: edit.x ?? board.framing.x, y: edit.y ?? board.framing.y }
      const same = framing.mode === board.framing.mode && framing.x === board.framing.x && framing.y === board.framing.y
      return same ? board : { ...board, framing }
    }
    case "add_zoom": {
      const ids = new Set(board.zooms.map((z) => z.id))
      let n = board.zooms.length + 1
      while (ids.has(`z${n}`)) n++
      const zoom: Zoom = { id: `z${n}`, atMs: edit.atMs, durationMs: edit.durationMs, x: edit.x, y: edit.y, scale: edit.scale }
      return { ...board, zooms: [...board.zooms, zoom].sort((a, b) => a.atMs - b.atMs) }
    }
    case "remove_zoom": {
      if (!board.zooms.some((z) => z.id === edit.id)) throw new Error(`there's no zoom "${edit.id}"`)
      return { ...board, zooms: board.zooms.filter((z) => z.id !== edit.id) }
    }
  }
}

// keepOnly makes a board play only the given ranges of a source, merged and
// in recording order, clamped to the recording.
export function keepOnly(board: VideoBoard, source: string, ranges: Array<{ inMs: number; outMs: number }>, durationMs: number): VideoBoard {
  const clamped = ranges.map((r) => ({ startMs: Math.max(0, r.inMs), endMs: Math.min(durationMs, r.outMs) })).filter((r) => r.endMs - r.startMs >= MIN_CLIP_MS)
  if (clamped.length === 0) throw new Error("none of those ranges are in the recording")
  const clips = union(clamped).map((r) => ({ source, inMs: r.startMs, outMs: r.endMs }))
  const same = clips.length === board.clips.length && clips.every((c, i) => c.source === board.clips[i]!.source && c.inMs === board.clips[i]!.inMs && c.outMs === board.clips[i]!.outMs)
  return same ? board : { ...board, clips }
}

// cut removes [inMs, outMs) of a source from every clip that plays it,
// splitting clips where needed.
export function cut(board: VideoBoard, source: string, inMs: number, outMs: number): VideoBoard {
  let changed = false
  const clips: Clip[] = []
  for (const c of board.clips) {
    if (c.source !== source || c.outMs <= inMs || c.inMs >= outMs) {
      clips.push(c)
      continue
    }
    changed = true
    // A clip cut in two: its transition stays with its first piece.
    const head = c.inMs < inMs && inMs - c.inMs >= MIN_CLIP_MS
    if (head) clips.push({ ...c, outMs: inMs })
    if (c.outMs > outMs && c.outMs - outMs >= MIN_CLIP_MS) clips.push(head ? plain({ ...c, inMs: outMs }) : { ...c, inMs: outMs })
  }
  return changed ? { ...board, clips } : board
}

// restore puts [inMs, outMs) of a source back. It works on boards that play
// one source in recording order, which is every board until clips can move;
// anything else is undone instead.
export function restore(board: VideoBoard, source: string, inMs: number, outMs: number): VideoBoard {
  if (!inRecordingOrder(board, source)) throw new Error("this board's clips aren't in recording order, so a cut can only be undone")
  const ranges = board.clips.map((c) => ({ startMs: c.inMs, endMs: c.outMs }))
  const merged = union([...ranges, { startMs: inMs, endMs: outMs }])
  // A clip that still starts where one did keeps its transition.
  const clips = merged.map((r): Clip => {
    const t = board.clips.find((c) => c.inMs === r.startMs)?.transition
    return t ? { source, inMs: r.startMs, outMs: r.endMs, transition: t } : { source, inMs: r.startMs, outMs: r.endMs }
  })
  const same = clips.length === board.clips.length && clips.every((c, i) => c.inMs === board.clips[i]!.inMs && c.outMs === board.clips[i]!.outMs && c.transition === board.clips[i]!.transition)
  return same ? board : { ...board, clips }
}

function inRecordingOrder(board: VideoBoard, source: string): boolean {
  return board.clips.every((c, i) => c.source === source && (i === 0 || c.inMs >= board.clips[i - 1]!.outMs))
}

// union merges ranges that overlap or touch, in order.
export function union(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a.startMs - b.startMs)
  const out: Range[] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && r.startMs <= last.endMs) last.endMs = Math.max(last.endMs, r.endMs)
    else out.push({ ...r })
  }
  return out
}

// wordsRange is the part of a recording to cut, or restore, for words
// first..last of its transcript: the words, and up to WORD_PAD_MS of the
// pause on either side, never more than half of it, so the neighbouring words
// stay whole.
export function wordsRange(words: Word[], first: number, last: number, durationMs: number): { inMs: number; outMs: number } {
  const a = words[first]
  const b = words[last]
  if (!a || !b || last < first) throw new Error("no such words")
  const before = first > 0 ? words[first - 1]!.endMs : 0
  const after = last + 1 < words.length ? words[last + 1]!.startMs : durationMs
  const lead = Math.min(WORD_PAD_MS, Math.max(0, a.startMs - before) / 2)
  const tail = Math.min(WORD_PAD_MS, Math.max(0, after - b.endMs) / 2)
  return { inMs: Math.max(0, Math.round(a.startMs - lead)), outMs: Math.min(durationMs, Math.round(b.endMs + tail)) }
}

// A place on a board's timeline: which clip, and where in its source.
export interface Position {
  clip: number // index into the board's clips; clips.length at the very end
  boardMs: number
  sourceMs: number
}

// clipStarts is where each clip starts on the board, plus where the last ends.
export function clipStarts(clips: Clip[]): number[] {
  const starts = [0]
  for (const c of clips) starts.push(starts[starts.length - 1]! + (c.outMs - c.inMs))
  return starts
}

// atBoardTime finds what plays at boardMs. Past the end it's the end.
export function atBoardTime(clips: Clip[], boardMs: number): Position {
  const starts = clipStarts(clips)
  const total = starts[starts.length - 1]!
  const t = Math.min(Math.max(0, boardMs), total)
  for (let i = 0; i < clips.length; i++) {
    if (t < starts[i + 1]! || i === clips.length - 1) {
      const c = clips[i]!
      return { clip: i, boardMs: t, sourceMs: c.inMs + Math.min(t - starts[i]!, c.outMs - c.inMs) }
    }
  }
  return { clip: 0, boardMs: 0, sourceMs: 0 }
}

// atSourceTime finds where a moment of a source plays on the board: there,
// if it isn't cut; else the next moment that plays; else the end.
export function atSourceTime(clips: Clip[], source: string, sourceMs: number): Position {
  const starts = clipStarts(clips)
  let next: Position | null = null
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i]!
    if (c.source !== source) continue
    if (sourceMs >= c.inMs && sourceMs < c.outMs) return { clip: i, boardMs: starts[i]! + (sourceMs - c.inMs), sourceMs }
    if (c.inMs >= sourceMs && (!next || c.inMs < next.sourceMs)) next = { clip: i, boardMs: starts[i]!, sourceMs: c.inMs }
  }
  if (next) return next
  const last = clips[clips.length - 1]
  return { clip: Math.max(0, clips.length - 1), boardMs: starts[starts.length - 1]!, sourceMs: last ? last.outMs : 0 }
}

// plays says whether a moment of a source is on the board.
export function plays(clips: Clip[], source: string, sourceMs: number): boolean {
  return clips.some((c) => c.source === source && sourceMs >= c.inMs && sourceMs < c.outMs)
}

// plain is a clip without a transition: the second piece of one cut in two,
// which starts where nothing was cut.
export function plain(c: Clip): Clip {
  const { transition: _, ...rest } = c
  return rest
}
