// Lanes: what the index knows about a recording, one kind of thing along
// its time (docs/media-index.md). A lane is a fact (measured by a tool, the
// same every time) or a judgement (the model's opinion). Its items each
// have a start and an end, in the recording's milliseconds, and whatever
// the lane measures: a label (a word, a sound), a value (a score, a level),
// a box (a place in the frame, as fractions from its top left), a ref
// (which face or speaker).
import type { VideoIndex } from "./media-index"

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface LaneItem {
  startMs: number
  endMs: number
  label?: string
  value?: number
  box?: Box
  ref?: string
}

export interface Lane {
  format: 1
  lane: string // "faces"
  version: number // of what made it: a newer one makes the lane again
  kind: "fact" | "judgement"
  made?: { by: string; at: string }
  items: LaneItem[]
}

// Which analyzer fills each lane, by lane name (~/.jovio/analyzers.json,
// docs/media-index.md, "Analyzers"): a built-in one by its name ("vision"),
// a program of your own (a command that writes the lane), or false for
// none. A lane not named gets the first built-in one that can run here.
export type AnalyzerSetting = string | false | { command: string; args?: string[]; version?: number; kind?: "fact" | "judgement"; needs?: string[] }
export type AnalyzerChoices = Record<string, AnalyzerSetting>

// lanesOf is every lane of a recording: the ones the import has always
// made (words, shots, pauses), read into lanes, then the lane files.
export function lanesOf(index: { words: VideoIndex["words"]; shots: Array<{ startMs: number; endMs: number }>; silences: VideoIndex["silences"]; lanes?: Lane[] }): Lane[] {
  const fact = (lane: string, items: LaneItem[]): Lane => ({ format: 1, lane, version: 1, kind: "fact", items })
  return [
    fact("words", index.words.map((w) => ({ startMs: w.startMs, endMs: w.endMs, label: w.text }))),
    fact("shots", index.shots.map((s, i) => ({ startMs: s.startMs, endMs: s.endMs, label: `shot ${i + 1}` }))),
    fact("pauses", index.silences.map((s) => ({ startMs: s.startMs, endMs: s.endMs }))),
    ...(index.lanes ?? []),
  ]
}

// within is a lane's items that overlap a stretch.
export function within(lane: Lane, fromMs: number, toMs: number): LaneItem[] {
  return lane.items.filter((it) => it.endMs > fromMs && it.startMs < toMs)
}

const r2 = (n: number) => n.toFixed(2)

// itemText is an item on a line: its times, then what it measures.
export function itemText(it: LaneItem): string {
  const parts = [`${it.startMs}–${it.endMs}`]
  if (it.ref) parts.push(it.ref)
  if (it.label !== undefined) parts.push(it.label)
  if (it.box) parts.push(`at (${r2(it.box.x)}, ${r2(it.box.y)}) size ${r2(it.box.w)}×${r2(it.box.h)}`)
  if (it.value !== undefined) parts.push(`value ${Math.round(it.value * 100) / 100}`)
  return parts.join(" ")
}

// describeLanes is what every lane has in a stretch, a line an item, for
// jove: "what's going on from 0:58 to 1:20?". Only the lanes named, if any;
// at most max items a lane.
export function describeLanes(lanes: Lane[], fromMs: number, toMs: number, only?: string[], max = 300): string {
  const out = [`Lanes from ${fromMs} to ${toMs} ms of the recording (each item: start–end ms, then what it is; boxes as fractions of the frame from its top left):`]
  for (const lane of lanes) {
    if (only && only.length > 0 && !only.includes(lane.lane)) continue
    const items = within(lane, fromMs, toMs)
    out.push(`${lane.lane} (${lane.kind}): ${items.length === 0 ? "nothing here" : `${items.length} ${items.length === 1 ? "item" : "items"}`}`)
    for (const it of items.slice(0, max)) out.push(`  ${itemText(it)}`)
    if (items.length > max) out.push(`  … and ${items.length - max} more: ask for a shorter stretch`)
  }
  const missing = (only ?? []).filter((n) => !lanes.some((l) => l.lane === n))
  if (missing.length > 0) out.push(`No lane called ${missing.join(", ")}. The lanes: ${lanes.map((l) => l.lane).join(", ")}.`)
  return out.join("\n")
}

// facesSummary is a line about a recording's faces, for jove's first look
// at it: how many, how much of it they're in, and where.
export function facesSummary(faces: Lane | undefined, durationMs: number): string {
  if (!faces) return ""
  if (faces.items.length === 0) return "Faces: none found."
  const byRef = new Map<string, number>()
  for (const it of faces.items) byRef.set(it.ref ?? "face", (byRef.get(it.ref ?? "face") ?? 0) + (it.endMs - it.startMs))
  const refs = [...byRef.entries()].sort((a, b) => b[1] - a[1])
  const share = (ms: number) => `${Math.round((Math.min(ms, durationMs) / Math.max(1, durationMs)) * 100)}%`
  const where = refs.slice(0, 4).map(([ref, ms]) => {
    const f = faceFocus(faces, [{ inMs: 0, outMs: durationMs }], ref)
    return `${ref} in ${share(ms)} of it${f ? `, mostly at (${r2(f.x)}, ${r2(f.y)})` : ""}`
  })
  return `Faces (the faces lane: read_index has where each is at each moment): ${where.join("; ")}${refs.length > 4 ? `; and ${refs.length - 4} more` : ""}.`
}

// faceFocus is where a crop should centre to keep the main face in frame,
// over stretches of a recording (a cut's clips, in the recording's time):
// the face seen longest in them (or the one named), at its middle place,
// weighted by how long it's there. Null with no faces in them.
export function faceFocus(faces: Lane | undefined, spans: Array<{ inMs: number; outMs: number }>, ref?: string): { x: number; y: number } | null {
  if (!faces) return null
  const overlap = (it: LaneItem) => spans.reduce((sum, s) => sum + Math.max(0, Math.min(it.endMs, s.outMs) - Math.max(it.startMs, s.inMs)), 0)
  const seen = faces.items.filter((it) => it.box && overlap(it) > 0)
  if (seen.length === 0) return null
  let main = ref
  if (!main) {
    const time = new Map<string, number>()
    for (const it of seen) time.set(it.ref ?? "face", (time.get(it.ref ?? "face") ?? 0) + overlap(it))
    main = [...time.entries()].sort((a, b) => b[1] - a[1])[0]![0]
  }
  const mine = seen.filter((it) => (it.ref ?? "face") === main)
  if (mine.length === 0) return null
  const middle = (pick: (b: Box) => number) => {
    const pts = mine.map((it) => ({ v: pick(it.box!), w: overlap(it) })).sort((a, b) => a.v - b.v)
    const half = pts.reduce((s, p) => s + p.w, 0) / 2
    let acc = 0
    for (const p of pts) {
      acc += p.w
      if (acc >= half) return p.v
    }
    return pts.at(-1)!.v
  }
  const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000
  return { x: round(middle((b) => b.x + b.w / 2)), y: round(middle((b) => b.y + b.h / 2)) }
}

// facePath is where a crop should centre, moment by moment, to keep the main
// face in frame as it moves through a cut (its clips of one recording, in
// order): keyframes in the cut's time, written into a board's framing
// (camera.ts eases between them). The camera stays put while the face
// moves less than a little, and moves once it's settled somewhere new, so
// it doesn't jitter. Null when one focus will do.
export function facePath(faces: Lane | undefined, clips: Array<{ source: string; inMs: number; outMs: number }>, source: string, opts: { step?: number; dead?: number; settle?: number; max?: number } = {}): Array<{ atMs: number; x: number; y: number }> | null {
  const step = opts.step ?? 250
  const dead = opts.dead ?? 0.05 // of the recording's width or height
  const settle = opts.settle ?? 800 // ms somewhere new before the camera follows
  const max = opts.max ?? 30
  if (!faces) return null
  const mine = clips.filter((c) => c.source === source)
  const main = faceFocus(faces, mine) ? mainFace(faces, mine) : null
  if (!main) return null
  // The main face's centre at each step of the cut, where it's seen.
  const seen: Array<{ atMs: number; x: number; y: number }> = []
  let start = 0
  for (const c of clips) {
    const len = c.outMs - c.inMs
    if (c.source === source) {
      for (let t = 0; t < len; t += step) {
        const it = faces.items.find((f) => f.box && (f.ref ?? "face") === main && f.startMs <= c.inMs + t && c.inMs + t < f.endMs)
        if (it) seen.push({ atMs: start + t, x: it.box!.x + it.box!.w / 2, y: it.box!.y + it.box!.h / 2 })
      }
    }
    start += len
  }
  if (seen.length === 0) return null
  const r3 = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000
  const path = [{ atMs: 0, x: r3(seen[0]!.x), y: r3(seen[0]!.y) }]
  let away: typeof seen = []
  for (const s of seen) {
    const at = path.at(-1)!
    if (Math.abs(s.x - at.x) <= dead && Math.abs(s.y - at.y) <= dead) {
      away = []
      continue
    }
    // Somewhere new: once it's stayed there (near where it first went) long enough, follow.
    if (away.length > 0 && (Math.abs(s.x - away[0]!.x) > dead || Math.abs(s.y - away[0]!.y) > dead)) away = []
    away.push(s)
    if (away.at(-1)!.atMs - away[0]!.atMs >= settle) {
      const avg = (pick: (p: (typeof seen)[number]) => number) => away.reduce((n, p) => n + pick(p), 0) / away.length
      path.push({ atMs: Math.max(at.atMs + 1, away[0]!.atMs), x: r3(avg((p) => p.x)), y: r3(avg((p) => p.y)) })
      away = []
      if (path.length >= max) break
    }
  }
  return path.length > 1 ? path : null
}

// mainFace is the face seen longest in some stretches of a recording.
function mainFace(faces: Lane, spans: Array<{ inMs: number; outMs: number }>): string | null {
  const time = new Map<string, number>()
  for (const it of faces.items) {
    if (!it.box) continue
    const ms = spans.reduce((sum, s) => sum + Math.max(0, Math.min(it.endMs, s.outMs) - Math.max(it.startMs, s.inMs)), 0)
    if (ms > 0) time.set(it.ref ?? "face", (time.get(it.ref ?? "face") ?? 0) + ms)
  }
  return [...time.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}
