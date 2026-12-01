// formatDuration shows milliseconds as m:ss, or h:mm:ss past an hour.
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, "0")
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`
}

// formatTimecode shows milliseconds as mm:ss.t (hh:mm:ss.t past an hour),
// split so the tenths can be drawn quieter: ["00:31", ".4"].
export function formatTimecode(ms: number): [string, string] {
  const tenths = Math.max(0, Math.floor(ms / 100))
  const total = Math.floor(tenths / 10)
  const h = Math.floor(total / 3600)
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0")
  const s = String(total % 60).padStart(2, "0")
  return [h > 0 ? `${String(h).padStart(2, "0")}:${m}:${s}` : `${m}:${s}`, `.${tenths % 10}`]
}

// aspectLabel names a frame's shape: "16:9", "9:16", "4:3", or "1.85:1".
export function aspectLabel(width: number, height: number): string {
  if (width <= 0 || height <= 0) return ""
  const known: Array<[number, string]> = [[16 / 9, "16:9"], [9 / 16, "9:16"], [4 / 3, "4:3"], [3 / 4, "3:4"], [1, "1:1"], [21 / 9, "21:9"], [16 / 10, "16:10"]]
  const r = width / height
  const hit = known.find(([k]) => Math.abs(k - r) < 0.02)
  return hit ? hit[1] : `${r.toFixed(2)}:1`
}

// formatBytes shows a size in the largest unit that keeps it at 1 or more.
export function formatBytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"]
  let v = n
  let i = 0
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000
    i++
  }
  return `${i === 0 ? v : v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`
}

// formatDelta shows a change in length: "−00:01.2", "+00:00.4".
export function formatDelta(ms: number): string {
  return `${ms < 0 ? "−" : "+"}${formatTimecode(Math.abs(ms)).join("")}`
}
