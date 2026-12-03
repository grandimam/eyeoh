// Targets: where a piece is going, and the rules it has to meet there
// (docs/targets.md): its shape and size, how long it may be, how loud, what
// part of the frame the platform covers with its own buttons and captions,
// how big the file may be. Checks read them (docs/checks.md), jove is told
// a board's, and export follows them.
//
// Platforms change their rules. Each target says when it was last checked
// and where from; a rule the sources disagree on is a soft one (a warning,
// not a block), and the conservative figure is used.
import type { Board } from "./project"

export type TargetId = "youtube" | "youtube-shorts" | "instagram-reels" | "tiktok" | "thumbnail"
export const TARGET_IDS: TargetId[] = ["youtube", "youtube-shorts", "instagram-reels", "tiktok", "thumbnail"]

// Insets, as fractions of the frame, that a platform covers (its title,
// buttons, captions, progress bar): text and faces belong inside them.
export interface SafeArea {
  top: number
  bottom: number
  left: number
  right: number
}

export interface DurationRule {
  maxMs: number
  tier: "hard" | "soft" // hard: the platform won't take it (or won't call it what you meant); soft: fewer people see it
  why: string
}

export interface Target {
  id: TargetId
  name: string
  kind: "video" | "image"
  shapes: Array<{ width: number; height: number }> // the shapes it takes, by proportion; the first is what to make
  minWidth?: number
  duration?: DurationRule
  loudnessLufs?: number // what playback is evened to (−14 is widely measured; the platforms don't publish it): louder gets turned down, quieter sounds weak
  truePeakDb?: number
  safeArea: SafeArea
  maxBytes?: number
  formats?: string[]
  // What export writes beside the video for it (src/shared/extras.ts): a
  // captions file for the platform's own captions; chapters for the
  // description.
  extras?: Array<"captions" | "chapters">
  checked: string // when these were last checked
  sources: string[]
}

const NONE: SafeArea = { top: 0, bottom: 0, left: 0, right: 0 }
// Vertical feeds cover the top (the app's bar), the bottom (the caption,
// the account, the music) and the right (like, comment, share). Approximate,
// and kept generous.
const VERTICAL_FEED: SafeArea = { top: 0.12, bottom: 0.22, left: 0.06, right: 0.16 }

export const TARGETS: Record<TargetId, Target> = {
  youtube: {
    id: "youtube",
    name: "YouTube",
    kind: "video",
    shapes: [{ width: 1920, height: 1080 }],
    loudnessLufs: -14,
    truePeakDb: -1,
    // The player's title and controls show over the top and bottom only while
    // paused or hovered, so captions keep their usual place; text stays off
    // the very edges.
    safeArea: { top: 0.06, bottom: 0.06, left: 0.03, right: 0.03 },
    formats: ["mp4"],
    extras: ["captions", "chapters"],
    checked: "2026-12-03",
    sources: ["https://support.google.com/youtube/answer/1722171"],
  },
  "youtube-shorts": {
    id: "youtube-shorts",
    name: "YouTube Shorts",
    kind: "video",
    shapes: [{ width: 1080, height: 1920 }, { width: 1080, height: 1080 }],
    duration: { maxMs: 180_000, tier: "hard", why: "a Short is at most three minutes, and square or vertical" },
    loudnessLufs: -14,
    truePeakDb: -1,
    safeArea: VERTICAL_FEED,
    formats: ["mp4"],
    extras: ["captions"],
    checked: "2026-12-03",
    sources: ["https://support.google.com/youtube/answer/15424877"],
  },
  "instagram-reels": {
    id: "instagram-reels",
    name: "Instagram Reels",
    kind: "video",
    shapes: [{ width: 1080, height: 1920 }],
    // Longer uploads are taken (15 to 20 minutes, by account), but only
    // three minutes or less is shown to people who don't follow you.
    duration: { maxMs: 180_000, tier: "soft", why: "past three minutes a Reel isn't shown to people who don't follow you" },
    loudnessLufs: -14,
    truePeakDb: -1,
    safeArea: { top: 0.14, bottom: 0.25, left: 0.06, right: 0.16 },
    formats: ["mp4"],
    checked: "2026-12-03",
    sources: ["https://buffer.com/resources/instagram-reels-length", "https://metricool.com/instagram-reels-length/"],
  },
  tiktok: {
    id: "tiktok",
    name: "TikTok",
    kind: "video",
    shapes: [{ width: 1080, height: 1920 }],
    // Uploads up to 60 minutes in some places; 10 minutes everywhere.
    duration: { maxMs: 600_000, tier: "soft", why: "longer uploads aren't open everywhere; ten minutes is" },
    loudnessLufs: -14,
    truePeakDb: -1,
    safeArea: { top: 0.12, bottom: 0.25, left: 0.06, right: 0.16 },
    formats: ["mp4"],
    checked: "2026-12-03",
    sources: ["https://blitzcutai.com/blog/tiktok-video-length-limits-2026", "https://techcrunch.com/2024/05/16/tiktok-upload-60-minute-videos/"],
  },
  thumbnail: {
    id: "thumbnail",
    name: "YouTube thumbnail",
    kind: "image",
    shapes: [{ width: 1280, height: 720 }],
    minWidth: 640,
    // The bottom right carries the video's length.
    safeArea: { top: 0, bottom: 0.15, left: 0, right: 0.2 },
    // 2 MB is the long-standing limit (newer reports say 50 MB from a computer); the smaller one holds everywhere.
    maxBytes: 2 * 1024 * 1024,
    formats: ["jpeg", "png"],
    checked: "2026-12-03",
    sources: ["https://support.google.com/youtube/answer/72431"],
  },
}

const ratio = (s: { width: number; height: number }) => s.width / s.height
const same = (a: { width: number; height: number }, b: { width: number; height: number }) => Math.abs(ratio(a) - ratio(b)) < 0.01

// fits says whether a size is one of a target's shapes.
export function fits(target: Target, size: { width: number; height: number }): boolean {
  return target.shapes.some((s) => same(s, size))
}

// targetFor is where a board is going: the one it names, else what its
// shape and kind suggest (wide video for YouTube, vertical for Shorts, a
// 16:9 design for a thumbnail). Null when nothing fits.
export function targetFor(board: Board & { target?: TargetId }): Target | null {
  if (board.target && TARGETS[board.target]) return TARGETS[board.target]
  if (board.kind === "design") return same(board, TARGETS.thumbnail.shapes[0]!) ? TARGETS.thumbnail : null
  const size = board.output
  if (same(size, { width: 16, height: 9 })) return TARGETS.youtube
  if (same(size, { width: 9, height: 16 })) return TARGETS["youtube-shorts"]
  return null
}

// describeTarget is a target's rules, for jove.
export function describeTarget(t: Target): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`
  const parts = [`${t.name} (${t.shapes.map((s) => `${s.width}×${s.height}`).join(" or ")})`]
  if (t.duration) parts.push(`${t.duration.tier === "hard" ? "at most" : "best under"} ${Math.round(t.duration.maxMs / 1000)} s: ${t.duration.why}`)
  if (t.loudnessLufs !== undefined) parts.push(`loudness ${t.loudnessLufs} LUFS`)
  const sa = t.safeArea
  if (sa.top || sa.bottom || sa.left || sa.right) parts.push(`keep text and faces clear of the top ${pct(sa.top)}, bottom ${pct(sa.bottom)}, left ${pct(sa.left)} and right ${pct(sa.right)}, which the platform covers`)
  if (t.maxBytes) parts.push(`under ${(t.maxBytes / 1024 / 1024).toFixed(0)} MB`)
  return parts.join("; ")
}

export { NONE as NO_SAFE_AREA }
