// Checks (docs/checks.md): the rules a board is measured against before
// jove says it's done, each saying what's wrong and where, so jove can fix
// it and the review can show it. These are the ones worked out from the
// board, its target and the index; what text is where comes from measuring
// it (src/main/checks.ts).
import { cameraAt } from "./camera"
import { CAPTION_LIFT } from "./captions"
import { atBoardTime, clipStarts } from "./edit"
import type { Box, Lane } from "./lanes"
import type { Word } from "./media-index"
import { boardDurationMs, type DesignBoard, type VideoBoard } from "./project"
import { fits, type Target } from "./targets"

export interface Finding {
  check: string // "text-over-face"
  severity: "error" | "warning"
  board: string // its name
  at?: { fromMs: number; toMs: number } // in the cut
  box?: Box // where in the frame, as fractions
  message: string
  fix?: string
}

// TextBox: a piece of text on a layer or a design, where it is (fractions
// of the frame) and how big its type is (px, at the frame's own size).
export interface TextBox {
  text: string
  box: Box
  fontPx: number
}

const clock = (ms: number) => {
  const s = Math.max(0, ms) / 1000
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`
}
const pct = (n: number) => `${Math.round(n * 100)}%`

// checkShape: a board set for a target it isn't the shape of.
export function checkShape(b: VideoBoard | DesignBoard, t: Target): Finding[] {
  const size = b.kind === "video" ? b.output : b
  if (fits(t, size)) return []
  return [{ check: "shape", severity: "error", board: b.name, message: `it's for ${t.name}, which takes ${t.shapes.map((s) => `${s.width}×${s.height}`).join(" or ")}, but it's ${size.width}×${size.height}`, fix: b.kind === "video" ? "make a version in its shape (make_version), or set another target (set_target)" : "make it that size (set_design), or set another target (set_target)" }]
}

// checkLength: a video longer than its target takes.
export function checkLength(b: VideoBoard, t: Target): Finding[] {
  if (!t.duration) return []
  const ms = boardDurationMs(b)
  if (ms <= t.duration.maxMs) return []
  return [{ check: "length", severity: t.duration.tier === "hard" ? "error" : "warning", board: b.name, message: `it plays ${clock(ms)}; ${t.name}: ${t.duration.tier === "hard" ? "at most" : "best under"} ${clock(t.duration.maxMs)} (${t.duration.why})`, fix: `cut it to under ${clock(t.duration.maxMs)} (cut, keep_range), or make a stretch of it a Short (make_version with from_ms and to_ms)` }]
}

// checkLoudness: how loud a video plays against what its platform evens to.
export function checkLoudness(b: VideoBoard, t: Target, recordedLufs: number | null): Finding[] {
  if (t.loudnessLufs === undefined) return []
  const plays = b.audio.loudnessLufs ?? recordedLufs
  if (plays === null || Math.abs(plays - t.loudnessLufs) <= 2) return []
  const as = b.audio.loudnessLufs === null ? "as recorded, " : ""
  const message = plays > t.loudnessLufs ? `it plays at ${as}${plays.toFixed(1)} LUFS; ${t.name} turns it down to ${t.loudnessLufs}` : `it plays at ${as}${plays.toFixed(1)} LUFS, quieter than the ${t.loudnessLufs} ${t.name} plays at: it'll sound weak next to other videos`
  return [{ check: "loudness", severity: "warning", board: b.name, message, fix: `set its loudness to ${t.loudnessLufs} (set_audio)` }]
}

// checkCutsInWords: a cut that lands inside a word, which no one can hear
// as anything but a glitch.
export function checkCutsInWords(b: VideoBoard, wordsOf: (source: string) => Word[], max = 5): Finding[] {
  const out: Finding[] = []
  const starts = clipStarts(b.clips)
  const inside = (source: string, ms: number) => wordsOf(source).find((w) => w.startMs + 40 < ms && ms < w.endMs - 40)
  b.clips.forEach((c, i) => {
    for (const [edge, at] of [[c.inMs, starts[i]!], [c.outMs, starts[i + 1]!]] as const) {
      const w = inside(c.source, edge)
      if (w && out.length < max && !out.some((f) => f.at?.fromMs === at)) out.push({ check: "cut-in-word", severity: "warning", board: b.name, at: { fromMs: at, toMs: at }, message: `the cut at ${clock(at)} lands inside “${w.text}”`, fix: "move the cut to the pause before or after the word (cut, restore)" })
    }
  })
  return out
}

// checkDeadPicture: stretches the cut plays where the recording's picture is
// black (half a second or more), or frozen while a face is on screen (a
// second and a half or more: a camera that stuck, not a slide held on a
// screen recording), from the picture lane; not where something full frame
// covers them.
export function checkDeadPicture(b: VideoBoard, pictureOf: (source: string) => Lane | undefined, facesOf: (source: string) => Lane | undefined, max = 5): Finding[] {
  const out: Finding[] = []
  const starts = clipStarts(b.clips)
  const covered = (from: number, to: number) => b.overlays.some((o) => o.box.w >= 0.99 && o.box.h >= 0.99 && o.atMs <= from && o.atMs + o.durationMs >= to)
  b.clips.forEach((c, i) => {
    for (const it of pictureOf(c.source)?.items ?? []) {
      const s = Math.max(it.startMs, c.inMs)
      const e = Math.min(it.endMs, c.outMs)
      const black = it.label === "black"
      if (e - s < (black ? 500 : 1500) || out.length >= max) continue
      if (!black && !(facesOf(c.source)?.items ?? []).some((f) => f.startMs < e && f.endMs > s)) continue
      const from = starts[i]! + (s - c.inMs)
      const to = starts[i]! + (e - c.inMs)
      if (covered(from, to)) continue
      out.push({
        check: black ? "black-picture" : "frozen-picture",
        severity: "warning",
        board: b.name,
        at: { fromMs: from, toMs: to },
        message: black ? `the picture is black for ${((e - s) / 1000).toFixed(1)} s at ${clock(from)}` : `the picture freezes on a face for ${((e - s) / 1000).toFixed(1)} s at ${clock(from)}`,
        fix: black ? "cut it (cut_range), or cover it with B-roll (add_overlay)" : "cut it (cut_range), or cover it with B-roll or a zoom",
      })
    }
  })
  return out
}

// checkThumbnailRead: the thumbnail's words as Vision reads them, full size
// and at the size the feed shows it (SHOWN_WIDTH wide). Words it reads full
// size but not small are too small or too faint for the feed; big words it
// can't read even full size are lost in what's behind them.
export function checkThumbnailRead(d: DesignBoard, boxes: TextBox[], full: string[], shown: string[]): Finding[] {
  const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []
  const seen = (read: string[]) => new Set(read.flatMap(words))
  const fullSeen = seen(full)
  const shownSeen = seen(shown)
  const out: Finding[] = []
  for (const tb of boxes) {
    const ws = words(tb.text)
    if (ws.length === 0) continue
    const share = (set: Set<string>) => ws.filter((w) => set.has(w)).length / ws.length
    const label = tb.text.trim().replace(/\s+/g, " ").slice(0, 40)
    if (share(fullSeen) < 0.5) {
      if (tb.fontPx * (SHOWN_WIDTH / d.width) >= 12) out.push({ check: "thumbnail-unreadable", severity: "warning", board: d.name, box: tb.box, message: `“${label}” can't be read even full size: it's lost in what's behind it`, fix: "give it more contrast: a solid or darker backing, an outline or a shadow (set_design)" })
    } else if (share(shownSeen) < 0.75) {
      out.push({ check: "thumbnail-unreadable", severity: "warning", board: d.name, box: tb.box, message: `“${label}” can't be read at the size the feed shows it (${SHOWN_WIDTH} px wide)`, fix: "fewer, bigger words, with more contrast (set_design)" })
    }
  }
  return out
}

// checkCaptions: captions sitting in the part of the frame the platform covers.
export function checkCaptions(b: VideoBoard, t: Target): Finding[] {
  if (!b.captions.enabled) return []
  const lift = b.captions.lift ?? CAPTION_LIFT
  if (lift >= t.safeArea.bottom) return []
  const needs = Math.round((t.safeArea.bottom + 0.03) * 100) / 100
  return [{ check: "captions-covered", severity: "warning", board: b.name, message: `its captions sit in the bottom ${pct(t.safeArea.bottom)} that ${t.name} covers with its own caption and buttons`, fix: `lift them to ${needs} (set_captions with lift)` }]
}

// checkSafeArea: text reaching into the part of the frame the platform covers.
export function checkSafeArea(boardName: string, what: string, boxes: TextBox[], t: Target, at?: { fromMs: number; toMs: number }, fix = "move it in from the edge (update_layer)"): Finding[] {
  const sa = t.safeArea
  const out: Finding[] = []
  for (const tb of boxes) {
    const b = tb.box
    const edges = [
      b.y < sa.top - 0.002 ? `top ${pct(sa.top)}` : null,
      b.y + b.h > 1 - sa.bottom + 0.002 ? `bottom ${pct(sa.bottom)}` : null,
      b.x < sa.left - 0.002 ? `left ${pct(sa.left)}` : null,
      b.x + b.w > 1 - sa.right + 0.002 ? `right ${pct(sa.right)}` : null,
    ].filter((e): e is string => e !== null && !/ 0%$/.test(e))
    if (edges.length === 0) continue
    out.push({ check: "safe-area", severity: "warning", board: boardName, ...(at ? { at } : {}), box: b, message: `${what}'s “${tb.text.slice(0, 40)}” reaches into the ${edges.join(" and ")} that ${t.name} covers`, fix })
    if (out.length >= 3) break
  }
  return out
}

function overlap(a: Box, b: Box): number {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  return x * y
}

// facesOnScreen is where the faces are in a video board's frame at a moment
// of its cut, as fractions of the frame: the faces lane of the recording
// playing then, seen through the board's camera (a fill; a fit shows
// nothing to cover).
export function facesOnScreen(b: VideoBoard, facesOf: (source: string) => Lane | undefined, sizeOf: (source: string) => { width: number; height: number } | undefined, boardMs: number): Box[] {
  if (b.clips.length === 0 || b.framing.mode !== "fill") return []
  const at = atBoardTime(b.clips, boardMs)
  const source = b.clips[at.clip]!.source
  const lane = facesOf(source)
  const size = sizeOf(source)
  if (!lane || !size) return []
  const r = cameraAt({ framing: b.framing, zooms: b.zooms, source: size, output: b.output }, at.boardMs)
  return lane.items
    .filter((it) => it.box && it.startMs <= at.sourceMs && at.sourceMs < it.endMs)
    .map((it) => ({ x: (it.box!.x - r.x) / r.w, y: (it.box!.y - r.y) / r.h, w: it.box!.w / r.w, h: it.box!.h / r.h }))
    .filter((f) => f.x + f.w > 0 && f.x < 1 && f.y + f.h > 0 && f.y < 1)
}

// checkTextOverFaces: a layer's text over a face while it shows.
export function checkTextOverFaces(b: VideoBoard, layer: { name: string; atMs: number; durationMs: number; boxes: TextBox[] }, facesAt: (boardMs: number) => Box[]): Finding[] {
  const ends = layer.atMs + layer.durationMs
  const times = [layer.atMs + 100, layer.atMs + layer.durationMs / 2, ends - 100].filter((t) => t >= layer.atMs && t < ends)
  for (const t of times) {
    for (const face of facesAt(t)) {
      const hit = layer.boxes.find((tb) => overlap(tb.box, face) > 0.15 * face.w * face.h)
      if (hit) return [{ check: "text-over-face", severity: "warning", board: b.name, at: { fromMs: layer.atMs, toMs: ends }, box: hit.box, message: `${layer.name}'s “${hit.text.slice(0, 40)}” covers a face at ${clock(t)}`, fix: "move or shrink it (update_layer)" }]
    }
  }
  return []
}

// SHOWN_WIDTH is how wide YouTube shows a thumbnail at its smallest, beside
// a video (px); type smaller than READABLE px there can't be read.
export const SHOWN_WIDTH = 168
const READABLE = 9

// checkThumbnail: a thumbnail's type too small to read at the size YouTube
// shows it, or too many words to take in at a glance.
export function checkThumbnail(d: DesignBoard, boxes: TextBox[]): Finding[] {
  if (boxes.length === 0) return []
  const out: Finding[] = []
  const biggest = boxes.reduce((a, b) => (b.fontPx > a.fontPx ? b : a))
  const shown = (biggest.fontPx * SHOWN_WIDTH) / d.width
  if (shown < READABLE) out.push({ check: "thumbnail-legible", severity: "warning", board: d.name, box: biggest.box, message: `its biggest type (“${biggest.text.slice(0, 30)}”, ${Math.round(biggest.fontPx)} px) is ${shown.toFixed(1)} px where YouTube shows thumbnails ${SHOWN_WIDTH} px wide: too small to read`, fix: `make the headline at least ${Math.ceil((READABLE * d.width) / SHOWN_WIDTH)} px (set_design)` })
  const words = boxes.map((b) => b.text).join(" ").split(/\s+/).filter(Boolean).length
  if (words > 8) out.push({ check: "thumbnail-words", severity: "warning", board: d.name, message: `it has ${words} words; a thumbnail reads best with a few`, fix: "cut it to a short headline (set_design)" })
  return out
}

// describeFindings is the findings, a line each, for jove.
export function describeFindings(findings: Finding[]): string {
  return findings.map((f) => `${f.severity} (${f.check}) "${f.board}"${f.at ? ` at ${clock(f.at.fromMs)}` : ""}: ${f.message}${f.fix ? ` → ${f.fix}` : ""}`).join("\n")
}
