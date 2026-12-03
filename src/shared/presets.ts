// Export presets: how big and how good the file is. Everything is drawn at
// the board's own size and scaled at the very end, so captions and cards
// keep their places in every preset.
export const EXPORT_PRESETS = {
  full: { label: "Full size", shortSide: Infinity, crf: 19, audioKbps: 192 },
  "1080p": { label: "1080p", shortSide: 1080, crf: 20, audioKbps: 192 },
  "720p": { label: "720p", shortSide: 720, crf: 21, audioKbps: 160 },
  small: { label: "Small file", shortSide: 720, crf: 27, audioKbps: 96 },
} as const
export type ExportPreset = keyof typeof EXPORT_PRESETS

// Design exports: PNG at the design's size or twice it, or JPEG.
export const DESIGN_EXPORTS = {
  png: { label: "PNG", ratio: 1, format: "png" },
  png2x: { label: "PNG @2x", ratio: 2, format: "png" },
  jpeg: { label: "JPEG", ratio: 1, format: "jpeg" },
} as const
export type DesignExport = keyof typeof DESIGN_EXPORTS

export interface Encode {
  width: number
  height: number
  crf: number // x264's quality: lower is better and bigger
  audioKbps: number
}

// encodeFor is the file's size and quality for a board's output in a preset:
// the short side at most the preset's, never larger than the board, even.
export function encodeFor(output: { width: number; height: number }, preset: ExportPreset): Encode {
  const p = EXPORT_PRESETS[preset]
  const short = Math.min(output.width, output.height)
  const k = Math.min(1, p.shortSide / short)
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  return { width: even(output.width * k), height: even(output.height * k), crf: p.crf, audioKbps: p.audioKbps }
}

// fitPicture is the file for a picture: a PNG (or a JPEG if asked), and if
// that's over the target's limit (a YouTube thumbnail: 2 MB), a JPEG at the
// best quality that fits (or the smallest tried). jpegAt encodes at a quality.
export function fitPicture<B extends Uint8Array>(png: B, asJpeg: boolean, limit: number | undefined, jpegAt: (quality: number) => B): { bytes: B; jpeg: boolean; quality?: number } {
  const first = asJpeg ? jpegAt(92) : png
  if (!limit || first.length <= limit) return { bytes: first, jpeg: asJpeg, ...(asJpeg ? { quality: 92 } : {}) }
  let out = { bytes: first, jpeg: true, quality: 92 }
  for (const q of [92, 85, 78, 70, 62, 55]) {
    out = { bytes: jpegAt(q), jpeg: true, quality: q }
    if (out.bytes.length <= limit) break
  }
  return out
}
