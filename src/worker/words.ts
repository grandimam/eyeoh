// fitWords fixes whisper's word timings where they run over a pause.
// whisper.cpp times words from its own guesses, back to back, and stretches a
// sentence across the pause after it: "show you eye oh. [1.9 s of silence] It
// edits…" comes out with "eye oh" lasting through the silence. The pauses
// themselves come from the audio level (ffmpeg's silencedetect), which is
// reliable, so they win: each run of words that spills into a pause is
// squeezed, in proportion, into the speech before it, and anything still
// overlapping a pause is clipped. Without this a pause can't be cut without
// seeming to cut a word, and captions show words during silence.
import type { Range, Word } from "../shared/media-index"

// A word that starts this close to a pause's end belongs after the pause.
const SNAP_MS = 200

export function fitWords(words: Word[], pauses: Range[]): Word[] {
  const out = words.map((w) => ({ ...w }))
  const sorted = [...pauses].sort((a, b) => a.startMs - b.startMs)
  let next = 0 // the first word not yet placed before a pause
  let speechFrom = 0 // where speech can start: the end of the last pause
  for (const p of sorted) {
    // The run before this pause: words that start before it ends, plus a
    // sentence's last word that whisper put just after it ("transcript.").
    let end = next
    while (end < out.length && out[end]!.startMs < p.endMs - SNAP_MS) end++
    while (end < out.length && out[end]!.startMs < p.endMs + SNAP_MS && /[.?!]["”’)]*$/.test(out[end]!.text) && end > next) end++
    if (end > next) {
      const from = Math.max(out[next]!.startMs, speechFrom)
      const to = Math.max(...out.slice(next, end).map((w) => w.endMs))
      if (to > p.startMs && p.startMs > from) {
        const origin = out[next]!.startMs
        const scale = (p.startMs - from) / Math.max(1, to - origin)
        for (let i = next; i < end; i++) {
          const w = out[i]!
          const s = from + (Math.max(w.startMs, origin) - origin) * scale
          const e = from + (Math.max(w.endMs, origin) - origin) * scale
          w.startMs = Math.round(s)
          w.endMs = Math.max(w.startMs, Math.round(e))
        }
      }
    }
    next = end
    speechFrom = p.endMs
  }

  // Whatever still overlaps a pause is clipped to its edge.
  for (const w of out) {
    for (const p of sorted) {
      if (w.endMs <= p.startMs || w.startMs >= p.endMs) continue
      if (w.startMs < p.startMs) w.endMs = p.startMs
      else {
        w.startMs = Math.max(w.startMs, p.endMs)
        w.endMs = Math.max(w.endMs, w.startMs)
      }
    }
  }
  return out
}
