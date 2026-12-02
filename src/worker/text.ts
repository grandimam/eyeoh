// The text lane (docs/media-index.md): a reader (an adapter in analyzers/:
// Apple's Vision, today) reads the text on screen a frame a second;
// joinText joins the same words in the same place, frame after frame, into
// one stretch ("Ship faster" at the top, 0:03–0:09).
import type { Box, LaneItem } from "../shared/lanes"

export const TEXT_VERSION = 1
export const TEXT_PER_SECOND = 1

export interface TextSample {
  ms: number
  texts: Array<Box & { t: string; c: number }>
}

const SURE = 0.4
const SAME_PLACE = 0.05 // its centre moved less than this: the same text, still there

const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
const near = (a: Box, b: Box) => Math.hypot(centre(a).x - centre(b).x, centre(a).y - centre(b).y) < SAME_PLACE
const norm = (s: string) => s.trim().replace(/\s+/g, " ")
const r3 = (n: number) => Math.round(n * 1000) / 1000

// joinText turns what was read, sample by sample (stepMs apart), into the
// text lane's items.
export function joinText(samples: TextSample[], stepMs: number, durationMs: number): LaneItem[] {
  const open: Array<{ text: string; box: Box; startMs: number; lastMs: number; sure: number[] }> = []
  const done: LaneItem[] = []
  const close = (o: (typeof open)[number]) => done.push({ startMs: o.startMs, endMs: Math.min(durationMs, o.lastMs + stepMs), label: o.text, box: { x: r3(o.box.x), y: r3(o.box.y), w: r3(o.box.w), h: r3(o.box.h) }, value: r3(o.sure.reduce((a, b) => a + b, 0) / o.sure.length) })
  for (const s of [...samples].sort((a, b) => a.ms - b.ms)) {
    const seen = s.texts.filter((t) => t.c >= SURE && norm(t.t).length >= 2)
    const kept = new Set<(typeof open)[number]>()
    for (const t of seen) {
      const text = norm(t.t)
      const o = open.find((x) => !kept.has(x) && x.text === text && near(x.box, t) && s.ms - x.lastMs <= stepMs * 1.5)
      if (o) {
        o.lastMs = s.ms
        o.sure.push(t.c)
        kept.add(o)
      } else {
        const fresh = { text, box: t, startMs: s.ms, lastMs: s.ms, sure: [t.c] }
        open.push(fresh)
        kept.add(fresh)
      }
    }
    // What wasn't read again has gone from the screen.
    for (let i = open.length - 1; i >= 0; i--) if (!kept.has(open[i]!)) close(open.splice(i, 1)[0]!)
  }
  for (const o of open) close(o)
  return done.sort((a, b) => a.startMs - b.startMs || a.box!.y - b.box!.y)
}
