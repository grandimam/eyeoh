// The script: a board's transcript arranged for reading and editing, a
// paragraph per shot and per long pause.
import type { Range, Word } from "../shared/media-index"

export interface Paragraph {
  startMs: number
  shot: number // index into the shots
  words: Array<Word & { i: number }> // i: the word's index in the transcript
}

// paragraphs starts a new paragraph at each shot and after any pause longer
// than gapMs.
export function paragraphs(words: Word[], shots: Range[], gapMs = 1200): Paragraph[] {
  const out: Paragraph[] = []
  let shot = 0
  words.forEach((w, i) => {
    let newShot = false
    while (shot + 1 < shots.length && w.startMs >= shots[shot + 1]!.startMs) {
      shot++
      newShot = true
    }
    const prev = words[i - 1]
    if (out.length === 0 || newShot || (prev && w.startMs - prev.endMs > gapMs)) out.push({ startMs: w.startMs, shot, words: [] })
    out[out.length - 1]!.words.push({ ...w, i })
  })
  return out
}

// indexAt returns the index of the range playing at ms (start inclusive, end
// exclusive), or -1. ranges must be sorted and not overlap.
export function indexAt(ranges: Range[], ms: number): number {
  let lo = 0
  let hi = ranges.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const r = ranges[mid]!
    if (ms < r.startMs) hi = mid - 1
    else if (ms >= r.endMs) lo = mid + 1
    else return mid
  }
  return -1
}

// quote shows words for the log: all of them, or the first few and "…".
export function quote(words: Word[], max = 8): string {
  const text = words.slice(0, max).map((w) => w.text).join(" ")
  return words.length > max ? `${text} …` : text
}
