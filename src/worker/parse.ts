// Parsers for what ffmpeg and whisper-cli print. Pure functions, so the
// importer's understanding of their output is tested without running them.
import type { Range, Word } from "../shared/media-index"

// progressMs reads one line of `ffmpeg -progress` output and returns how far
// it got in milliseconds, or null for other lines. ffmpeg's out_time_ms is in
// microseconds, despite its name, like out_time_us.
export function progressMs(line: string): number | null {
  const m = /^out_time_(?:us|ms)=(\d+)$/.exec(line.trim())
  if (m) return Math.round(Number(m[1]) / 1000)
  const t = /^out_time=(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(line.trim())
  if (t) return Math.round((Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3])) * 1000)
  return null
}

// sceneCuts reads showinfo's log after a scene-detecting select filter and
// returns the times of the frames it let through: the cuts, in milliseconds.
export function sceneCuts(log: string): number[] {
  const cuts: number[] = []
  for (const line of log.split("\n")) {
    if (!line.includes("showinfo")) continue
    const m = /pts_time:\s*(-?\d+(?:\.\d+)?)/.exec(line)
    if (m) cuts.push(Math.round(Number(m[1]) * 1000))
  }
  return cuts
}

// shotsFromCuts turns cut times into shots covering the whole recording.
// Cuts closer than minShotMs to the previous one, or to either end, are
// dropped, so a flicker doesn't make a shot.
export function shotsFromCuts(cuts: number[], durationMs: number, minShotMs = 1000): Range[] {
  const starts = [0]
  for (const c of [...cuts].sort((a, b) => a - b)) {
    if (c - starts[starts.length - 1]! >= minShotMs && durationMs - c >= minShotMs) starts.push(c)
  }
  return starts.map((startMs, i) => ({ startMs, endMs: starts[i + 1] ?? durationMs }))
}

// silences reads silencedetect's log. A silence still open at the end runs
// to durationMs.
export function silences(log: string, durationMs: number): Range[] {
  const out: Range[] = []
  let open: number | null = null
  for (const line of log.split("\n")) {
    const s = /silence_start:\s*(-?\d+(?:\.\d+)?)/.exec(line)
    if (s) {
      open = Math.max(0, Math.round(Number(s[1]) * 1000))
      continue
    }
    const e = /silence_end:\s*(\d+(?:\.\d+)?)/.exec(line)
    if (e && open !== null) {
      out.push({ startMs: open, endMs: Math.round(Number(e[1]) * 1000) })
      open = null
    }
  }
  if (open !== null && durationMs > open) out.push({ startMs: open, endMs: durationMs })
  return out
}

// integratedLoudness reads ebur128's summary: the "I:" line under
// "Integrated loudness". null if it isn't there (silence measures -70).
export function integratedLoudness(log: string): number | null {
  const at = log.lastIndexOf("Integrated loudness")
  if (at < 0) return null
  const m = /I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(log.slice(at))
  return m ? Number(m[1]) : null
}

// whisperProgress reads whisper-cli's --print-progress lines: 0 to 1, or null.
export function whisperProgress(line: string): number | null {
  const m = /progress\s*=\s*(\d+)%/.exec(line)
  return m ? Math.min(1, Number(m[1]) / 100) : null
}

interface WhisperJSON {
  transcription?: Array<{ offsets?: { from?: number; to?: number }; text?: string }>
}

// whisperWords reads whisper-cli's JSON, run with --max-len 1 and
// --split-on-word so each entry is a word. Empty entries and bracketed
// non-speech ("[BLANK_AUDIO]", "(music)") are dropped.
export function whisperWords(json: WhisperJSON): Word[] {
  const words: Word[] = []
  for (const e of json.transcription ?? []) {
    const text = (e.text ?? "").trim()
    if (!text || /^[[(].*[\])]$/.test(text)) continue
    const startMs = Math.max(0, Math.round(e.offsets?.from ?? 0))
    const endMs = Math.max(startMs, Math.round(e.offsets?.to ?? startMs))
    words.push({ text, startMs, endMs })
  }
  return words
}
