// Lanes ffmpeg alone can fill (docs/media-index.md): no models, just its
// filters over the working copy.
//
//   picture/ffmpeg    stretches that are black, or frozen (blackdetect, freezedetect)
//   loudness/ffmpeg   how loud each second is (ebur128's momentary loudness)
import type { LaneItem } from "../../shared/lanes"
import { run } from "../run"
import { findTool } from "./tools"
import type { Analyzer } from "./index"

const progressOf = (durationMs: number, progress: (f: number) => void) => (line: string) => {
  const m = /^out_time_us=(\d+)/.exec(line)
  if (m && durationMs > 0) progress(Math.min(1, Number(m[1]) / 1000 / durationMs))
}

// pictureLines reads blackdetect's and freezedetect's log into items.
export function pictureLines(log: string, durationMs: number): LaneItem[] {
  const items: LaneItem[] = []
  for (const m of log.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)/g)) items.push({ startMs: Math.round(Number(m[1]) * 1000), endMs: Math.round(Number(m[2]) * 1000), label: "black" })
  let frozeAt: number | null = null
  for (const line of log.split("\n")) {
    const s = /freeze_start: ([\d.]+)/.exec(line)
    const e = /freeze_end: ([\d.]+)/.exec(line)
    if (s) frozeAt = Math.round(Number(s[1]) * 1000)
    if (e && frozeAt !== null) {
      items.push({ startMs: frozeAt, endMs: Math.round(Number(e[1]) * 1000), label: "frozen" })
      frozeAt = null
    }
  }
  // Frozen to the end: freezedetect never says it ended.
  if (frozeAt !== null && durationMs - frozeAt > 0) items.push({ startMs: frozeAt, endMs: durationMs, label: "frozen" })
  return items.sort((a, b) => a.startMs - b.startMs)
}

// loudnessLines reads ebur128's log (a line every 100 ms) into a second each:
// how loud it is, the momentary loudness (400 ms) through that second,
// averaged as power, in LUFS. Silent seconds are left out.
export function loudnessLines(log: string, durationMs: number): LaneItem[] {
  const bySecond = new Map<number, number[]>()
  for (const m of log.matchAll(/t:\s*([\d.]+)\s+.*?M:\s*(-?[\d.]+|nan|-inf)/g)) {
    const v = Number(m[2])
    if (!Number.isFinite(v) || v <= -70) continue
    const s = Math.max(0, Math.floor(Number(m[1]) - 0.0001))
    bySecond.set(s, [...(bySecond.get(s) ?? []), v])
  }
  return [...bySecond.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([s]) => s * 1000 < durationMs)
    .map(([s, vs]) => {
      const power = vs.reduce((sum, v) => sum + 10 ** (v / 10), 0) / vs.length
      return { startMs: s * 1000, endMs: Math.min(durationMs, (s + 1) * 1000), value: Math.round(10 * Math.log10(power) * 10) / 10 }
    })
}

export const pictureFfmpeg: Analyzer = {
  id: "picture/ffmpeg",
  lane: "picture",
  version: 1,
  kind: "fact",
  needs: ["video"],
  available: ({ bin }) => findTool(bin("ffmpeg")) !== null,
  async run({ video, durationMs, bin, progress }) {
    const r = await run(findTool(bin("ffmpeg"))!, ["-v", "info", "-nostats", "-progress", "pipe:1", "-i", video, "-an", "-vf", "blackdetect=d=0.3:pix_th=0.1,freezedetect=n=-60dB:d=1", "-f", "null", "-"], { onStdoutLine: progressOf(durationMs, progress) })
    return pictureLines(r.stderr, durationMs)
  },
}

export const loudnessFfmpeg: Analyzer = {
  id: "loudness/ffmpeg",
  lane: "loudness",
  version: 1,
  kind: "fact",
  needs: ["video"],
  available: ({ bin }) => findTool(bin("ffmpeg")) !== null,
  async run({ video, durationMs, bin, progress }) {
    const r = await run(findTool(bin("ffmpeg"))!, ["-v", "info", "-nostats", "-progress", "pipe:1", "-i", video, "-vn", "-af", "ebur128=framelog=info", "-f", "null", "-"], { onStdoutLine: progressOf(durationMs, progress) }).catch((e: unknown) => {
      // A recording with no sound has nothing to measure.
      if (/does not contain any stream|matches no streams/i.test(String(e))) return { stdout: "", stderr: "" }
      throw e
    })
    return loudnessLines(r.stderr, durationMs)
  },
}
