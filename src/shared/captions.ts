// Captions come from the transcript of what's left after the cuts, so
// cutting words takes them out of the captions too. Style "current-word": a
// line at a time, with the word being said lit. These are the lines; the
// stage and the export draw them with the same code (src/ui/caption-draw.ts),
// so the two match. See docs/design.md, "Captions".
import type { Word } from "./media-index"
import type { Clip } from "./project"

// Where captions sit: their bottom this far above the frame's (a fraction
// of the height), unless a board lifts them (captions.lift), say above the
// part of a vertical feed its buttons cover (targets.ts).
export const CAPTION_LIFT = 0.07

// captionStrip is how much of the bottom of the frame captions can reach,
// as a fraction of the height, at a lift: export draws only that strip.
export function captionStrip(lift: number = CAPTION_LIFT): number {
  return Math.min(1, Math.max(0.3, lift + 0.23))
}

export const LINE_MAX_CHARS = 32
export const LINE_MAX_MS = 3200
const PAUSE_MS = 700 // a pause this long starts a new line
const HOLD_MS = 300 // a line stays this long after its last word, pause allowing

export interface CaptionWord {
  text: string
  startMs: number // in the board's time
  endMs: number
}

export interface CaptionLine {
  startMs: number
  endMs: number
  words: CaptionWord[]
}

// captionLines lays out the words of a source that the board still plays.
export function captionLines(words: Word[], clips: Clip[], source: string): CaptionLine[] {
  // Where each kept word plays on the board, clamped to its clip.
  const timed: CaptionWord[] = []
  let at = 0
  const starts = clips.map((c) => {
    const s = at
    at += c.outMs - c.inMs
    return s
  })
  for (const w of words) {
    const mid = (w.startMs + w.endMs) / 2
    const i = clips.findIndex((c) => c.source === source && mid >= c.inMs && mid < c.outMs)
    if (i < 0) continue
    const c = clips[i]!
    const startMs = starts[i]! + Math.max(0, w.startMs - c.inMs)
    const endMs = starts[i]! + Math.min(c.outMs, w.endMs) - c.inMs
    timed.push({ text: w.text.trim(), startMs, endMs: Math.max(startMs + 1, endMs) })
  }

  const lines: CaptionLine[] = []
  let line: CaptionWord[] = []
  const flush = () => {
    if (line.length > 0) lines.push({ startMs: line[0]!.startMs, endMs: line[line.length - 1]!.endMs, words: line })
    line = []
  }
  for (const w of timed) {
    const prev = line[line.length - 1]
    if (prev) {
      const chars = line.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length
      const sentenceEnded = /[.?!]["”’)]*$/.test(prev.text)
      if (chars > LINE_MAX_CHARS || w.endMs - line[0]!.startMs > LINE_MAX_MS || w.startMs - prev.endMs > PAUSE_MS || sentenceEnded) flush()
    }
    if (w.text) line.push(w)
  }
  flush()
  // Each line holds a moment after its last word, never into the next line.
  lines.forEach((l, i) => {
    const next = lines[i + 1]
    l.endMs = next ? Math.min(next.startMs, l.endMs + HOLD_MS) : l.endMs + HOLD_MS
  })
  return lines
}

// captionAt finds the line showing at boardMs and the word lit in it (the
// last one started), or null between lines.
export function captionAt(lines: CaptionLine[], boardMs: number): { line: number; word: number } | null {
  let lo = 0
  let hi = lines.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const l = lines[mid]!
    if (boardMs < l.startMs) hi = mid - 1
    else if (boardMs >= l.endMs) lo = mid + 1
    else {
      let word = 0
      while (word + 1 < l.words.length && l.words[word + 1]!.startMs <= boardMs) word++
      return { line: mid, word }
    }
  }
  return null
}

// captionStates lists what the captions show, in order, as the board plays:
// each line once per word, with that word lit.
export function captionStates(lines: CaptionLine[]): Array<{ startMs: number; endMs: number; line: number; lit: number }> {
  const out: Array<{ startMs: number; endMs: number; line: number; lit: number }> = []
  lines.forEach((l, li) =>
    l.words.forEach((w, i) => {
      const startMs = i === 0 ? l.startMs : w.startMs
      const endMs = i + 1 < l.words.length ? l.words[i + 1]!.startMs : l.endMs
      if (endMs > startMs) out.push({ startMs, endMs, line: li, lit: i })
    }),
  )
  return out
}
