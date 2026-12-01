// The first pass: what eyeoh does to a recording on its own once it's
// imported, before anyone asks. Only the obvious, and only what's free and
// sure: long pauses tightened, filler words cut, captions on, the loudness
// evened out. Each is an item that can be taken back on its own, and whether
// it's in effect is read off the board, so undo and redo keep it true.
import { plays, wordsRange, type Edit } from "./edit"
import type { VideoIndex } from "./media-index"
import type { VideoBoard } from "./project"

export const PAUSE_MS = 700 // pauses longer than this are tightened
export const PAUSE_KEEP_MS = 150 // of each side of a pause, kept: 300 ms in all
export const TARGET_LUFS = -14 // what YouTube and most platforms play at

// Words that are only hesitation. Whisper writes them as it hears them.
const FILLER = /^(u+m+|u+h+m*|e+r+m*|a+h+|h+m+|m+h*m+)$/i

export type FirstPassId = "pauses" | "fillers" | "captions" | "loudness"

export interface FirstPassItem {
  id: FirstPassId
  label: string // what eyeoh did: "Tightened 14 pauses"
  detail: string // by how much: "1:12 shorter"
  ranges: Array<{ inMs: number; outMs: number }> // what it cut, of the recording
  edits: Edit[] // to do it
  undo: Edit[] // to take it back
}

// firstPass works out what to do with a freshly imported recording.
export function firstPass(index: VideoIndex, source: string): FirstPassItem[] {
  const items: FirstPassItem[] = []
  const dur = index.durationMs
  const cuts = (ranges: FirstPassItem["ranges"]) => ({
    ranges,
    edits: ranges.map((r): Edit => ({ kind: "cut", source, ...r })),
    undo: ranges.map((r): Edit => ({ kind: "restore", source, ...r })),
  })

  // A pause keeps a breath beside each word it touches: at the very start or
  // end of the recording, only on its inner side.
  const pauses = index.silences
    .filter((s) => s.endMs - s.startMs > PAUSE_MS)
    .map((s) => ({ inMs: s.startMs <= 0 ? 0 : s.startMs + PAUSE_KEEP_MS, outMs: s.endMs >= dur - 1 ? dur : s.endMs - PAUSE_KEEP_MS }))
    .filter((r) => r.outMs - r.inMs >= 100)
  if (pauses.length > 0) {
    const ms = pauses.reduce((n, r) => n + r.outMs - r.inMs, 0)
    items.push({ id: "pauses", label: `Tightened ${pauses.length} ${pauses.length === 1 ? "pause" : "pauses"}`, detail: `${seconds(ms)} shorter`, ...cuts(pauses) })
  }

  if (index.transcript === "done") {
    const fillers = index.words.flatMap((w, i) => (FILLER.test(w.text.replace(/[^a-z]/gi, "")) ? [wordsRange(index.words, i, i, dur)] : []))
    if (fillers.length > 0) items.push({ id: "fillers", label: `Cut ${fillers.length} filler ${fillers.length === 1 ? "word" : "words"}`, detail: "um, uh and the like", ...cuts(fillers) })
    if (index.words.length > 0) items.push({ id: "captions", label: "Turned captions on", detail: "the word being said lights up", ranges: [], edits: [{ kind: "captions", enabled: true }], undo: [{ kind: "captions", enabled: false }] })
  }

  if (index.loudnessLufs !== null && Math.abs(index.loudnessLufs - TARGET_LUFS) >= 1) {
    items.push({
      id: "loudness",
      label: "Evened out the loudness",
      detail: `${minus(Math.round(index.loudnessLufs))} → ${minus(TARGET_LUFS)} LUFS`,
      ranges: [],
      edits: [{ kind: "audio", loudnessLufs: TARGET_LUFS }],
      undo: [{ kind: "audio", loudnessLufs: null }],
    })
  }
  return items
}

// inEffect says whether an item is still what the board does: its cuts all
// cut, its setting still set.
export function inEffect(item: FirstPassItem, board: VideoBoard, source: string): boolean {
  switch (item.id) {
    case "pauses":
    case "fillers":
      return item.ranges.every((r) => !plays(board.clips, source, (r.inMs + r.outMs) / 2))
    case "captions":
      return board.captions.enabled
    case "loudness":
      return board.audio.loudnessLufs === TARGET_LUFS
  }
}

// untouched says whether a board still plays its recording whole, as
// imported, with nothing set: the only board a first pass is for.
export function untouched(board: VideoBoard, index: VideoIndex): boolean {
  const c = board.clips
  return c.length === 1 && c[0]!.inMs === 0 && c[0]!.outMs >= index.durationMs - 1 && !board.captions.enabled && board.audio.loudnessLufs === null && board.layers.length === 0
}

const minus = (n: number) => String(n).replace("-", "−")

function seconds(ms: number): string {
  const s = Math.round(ms / 100) / 10
  if (s < 60) return `${s} s`
  return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`
}
