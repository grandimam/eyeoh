// What goes with an exported video to its platform (docs/targets.md,
// "Extras"): a captions file of the words that are left, for the
// platform's own captions, and chapters for a YouTube description, from the
// sections jove saved (the sections lane). Both in the cut's time.
import type { CaptionLine } from "./captions"
import { clipStarts } from "./edit"
import type { LaneItem } from "./lanes"
import type { Clip } from "./project"

// srtFor is caption lines as a SubRip file.
export function srtFor(lines: CaptionLine[]): string {
  const at = (ms: number) => {
    const t = Math.max(0, Math.round(ms))
    const h = Math.floor(t / 3_600_000)
    const m = Math.floor(t / 60_000) % 60
    const s = Math.floor(t / 1000) % 60
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(t % 1000).padStart(3, "0")}`
  }
  return lines
    .filter((l) => l.words.length > 0 && l.endMs > l.startMs)
    .map((l, i) => `${i + 1}\n${at(l.startMs)} --> ${at(l.endMs)}\n${l.words.map((w) => w.text).join(" ")}\n`)
    .join("\n")
}

// YouTube's rules for chapters: the first at 0:00, at least three, each at
// least ten seconds long.
export const CHAPTER_MIN_MS = 10_000
export const CHAPTERS_MIN = 3

export interface Chapter {
  atMs: number // in the cut's time
  title: string
}

// chaptersFor is the cut's chapters from its recordings' sections: each
// section where it first plays in the cut, the first moved to 0:00, one too
// short folded into the one before. The reason instead when there can't be
// any (YouTube shows none with fewer than three).
export function chaptersFor(clips: Clip[], sections: (source: string) => LaneItem[]): { chapters: Chapter[] } | { none: string } {
  const starts = clipStarts(clips)
  const total = starts[starts.length - 1] ?? 0
  const found: Chapter[] = []
  clips.forEach((c, i) => {
    for (const s of sections(c.source)) {
      const title = (s.label ?? "").trim()
      if (!title || s.endMs <= c.inMs || s.startMs >= c.outMs) continue
      const atMs = starts[i]! + Math.max(0, s.startMs - c.inMs)
      if (found.some((f) => f.title === title)) continue
      found.push({ atMs, title })
    }
  })
  found.sort((a, b) => a.atMs - b.atMs)
  if (found.length === 0) return { none: "no sections saved for what this video plays" }
  found[0]!.atMs = 0
  const kept: Chapter[] = []
  for (const ch of found) {
    const prev = kept[kept.length - 1]
    if (prev && ch.atMs - prev.atMs < CHAPTER_MIN_MS) continue // too soon after the last: part of it
    kept.push(ch)
  }
  // The last must be long enough too.
  while (kept.length > 1 && total - kept[kept.length - 1]!.atMs < CHAPTER_MIN_MS) kept.pop()
  if (kept.length < CHAPTERS_MIN) return { none: `only ${kept.length} section${kept.length === 1 ? "" : "s"} of ten seconds or more in the cut; YouTube needs ${CHAPTERS_MIN}` }
  return { chapters: kept }
}

// chaptersText is chapters as they go in a YouTube description.
export function chaptersText(chapters: Chapter[]): string {
  const at = (ms: number) => {
    const t = Math.floor(ms / 1000)
    const h = Math.floor(t / 3600)
    const m = Math.floor(t / 60) % 60
    const s = t % 60
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`
  }
  return chapters.map((c) => `${at(c.atMs)} ${c.title}`).join("\n") + "\n"
}
