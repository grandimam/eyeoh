// The project file: the edit, never the footage. A project holds sources
// (recordings, referenced by path and never copied or changed) and boards
// (each one a cut with its own timeline). The AI changes a project only
// through actions, and every change is checked against this schema before
// it's applied, so a bad action can't leave a broken project.
// See docs/design.md, "The project file".
import { z } from "zod"
import { CAPTION_LIFT } from "./captions"
import { TARGET_IDS, targetFor, type TargetId } from "./targets"

// PROJECT_FORMAT says which version of this schema a file uses. Bump it when
// old files can't be read as they are, and migrate them on open.
export const PROJECT_FORMAT = 2

const ms = z.number().int().nonnegative()

export const Source = z.object({
  id: z.string().min(1),
  file: z.string().min(1), // the recording's absolute path
  durationMs: ms,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().positive(),
  hasAudio: z.boolean(),
  // A picture made into a video so it can be a clip or go on top: the
  // picture's path (the video is jove's own, in .jovio/media/stills).
  still: z.string().optional(),
  // Its words, pinned: the transcript copied out of the index when it was
  // made, kept in .jovio/words/<hash>.json, named by what's in it. Captions
  // and jove read these, so a better transcriber later doesn't change a
  // video already approved, as a lockfile pins a package (docs/program.md).
  words: z.object({ hash: z.string().regex(/^[0-9a-f]{16}$/), count: z.number().int().nonnegative(), at: z.string() }).optional(),
})
export type Source = z.infer<typeof Source>

// A clip is a range of a source, in the source's own time. A board's clips
// play one after another.
// How a clip comes in from the one before it: a transition that blends the
// two (docs/program.md, "Transitions"), centred on the cut, the outgoing
// clip playing on past its end and the incoming one starting before its
// start for half of it each, so the cut's length doesn't change.
export const TRANSITION_KINDS = ["crossfade", "wipe-left", "wipe-right", "slide-left", "slide-right"] as const
export type TransitionKind = (typeof TRANSITION_KINDS)[number]
export const Transition = z.object({ kind: z.enum(TRANSITION_KINDS), durationMs: z.number().int().min(100).max(3000) })
export type Transition = z.infer<typeof Transition>

export const Clip = z
  .object({
    source: z.string().min(1),
    inMs: ms,
    outMs: ms,
    transition: Transition.optional(), // from the clip before; none on the first
  })
  .refine((c) => c.outMs > c.inMs, { message: "a clip must end after it starts" })
export type Clip = z.infer<typeof Clip>

// A layer is drawn over a board's video for a while, in output time: a title
// card, an end card. It's HTML and CSS the AI may have written, laid out on
// the whole output frame with a transparent background; nothing draws it
// with scripts on (see layer-doc.ts).
export const Layer = z.object({
  id: z.string().min(1),
  atMs: ms,
  durationMs: z.number().int().positive(),
  html: z.string().max(200_000),
  css: z.string().max(200_000),
})
export type Layer = z.infer<typeof Layer>

export const Output = z.object({
  width: z.number().int().positive().max(7680),
  height: z.number().int().positive().max(7680),
  fps: z.number().positive().max(240),
})
export type Output = z.infer<typeof Output>

export const Captions = z.object({
  enabled: z.boolean(),
  style: z.string().min(1),
  lift: z.number().min(0).max(0.6).optional(), // the captions' bottom above the frame's, a fraction of the height (0.07 unless said)
  // Words the transcript got wrong (a name), as this board's captions spell
  // them: by recording and the word's index in its words. The index keeps
  // what was heard; "" leaves the word out.
  fixes: z.array(z.object({ source: z.string().min(1), word: z.number().int().nonnegative(), text: z.string().max(80) })).max(2000).optional(),
})

// Music: a track from the project folder under the voice, looped to the
// cut's length; ducked, it dips while someone speaks.
export const Music = z.object({
  file: z.string().min(1), // its path in the project folder
  volume: z.number().min(0).max(200).default(25), // per cent
  duck: z.boolean().default(true),
})
export type Music = z.infer<typeof Music>

export const Audio = z.object({
  denoise: z.boolean(),
  loudnessLufs: z.number().min(-70).max(0).nullable(), // null: leave loudness as it is
  crossfadeMs: z.number().int().min(0).max(1000), // at every cut, so cuts don't pop
  volume: z.number().min(0).max(400).default(100), // the recording's sound, per cent
  music: Music.nullable().default(null),
})
export type Audio = z.infer<typeof Audio>

// Framing: how the recording fills a frame of another shape. fill crops it,
// centred on (x, y), fractions of the recording's width and height; fit shows
// all of it, with bars. A board the same shape as its recording shows it
// whole either way.
export const Framing = z.object({
  mode: z.enum(["fill", "fit"]),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  // A fill that moves: where it centres, at moments of the cut, reached by
  // easing over a moment before each (camera.ts); a face followed, say.
  path: z.array(z.object({ atMs: z.number().int().min(0), x: z.number().min(0).max(1), y: z.number().min(0).max(1) })).max(60).optional(),
})
export type Framing = z.infer<typeof Framing>

// A zoom moves in on a point of the recording for a while, in output time,
// easing in and out: zoom on click, for screen recordings. (x, y) is the
// point, as fractions of the recording; scale is how far in.
export const Zoom = z.object({
  id: z.string().min(1),
  atMs: ms,
  durationMs: z.number().int().min(300),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  scale: z.number().min(1.1).max(4),
})
export type Zoom = z.infer<typeof Zoom>

// A box on the output frame, as fractions of its width and height from the
// top left: where something on top goes.
export const Box = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.05).max(1),
  h: z.number().min(0.05).max(1),
})
export type Box = z.infer<typeof Box>

// An overlay: a recording (or a picture made into one) on top of the video
// for a while, in output time: B-roll over the whole frame, a picture in
// picture in a corner, one side of a split screen. It plays from inMs of its
// recording, filling its box (cropped to it); its sound is off unless it has
// a volume.
export const Overlay = z.object({
  id: z.string().min(1).max(40),
  source: z.string().min(1),
  inMs: ms,
  atMs: ms,
  durationMs: z.number().int().min(100),
  box: Box,
  volume: z.number().min(0).max(200).default(0), // per cent
})
export type Overlay = z.infer<typeof Overlay>

// A sound: an audio file from the project folder played at a moment, in
// output time, from inMs of the file: a voiceover, a sound effect, a sting.
// Music that runs under the whole video is audio.music instead.
export const Sound = z.object({
  id: z.string().min(1).max(40),
  file: z.string().min(1), // its path in the project folder
  inMs: ms.default(0),
  atMs: ms,
  durationMs: z.number().int().min(100),
  volume: z.number().min(0).max(200).default(100), // per cent
})
export type Sound = z.infer<typeof Sound>

// A page: one canvas of boards in the project, like Figma's pages. A board
// names the page it's on; a board on no page (or a page that's gone) shows
// on the first.
export const Page = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(60),
})
export type Page = z.infer<typeof Page>

// At: where a board sits on its page's canvas, its top left corner, in
// canvas units (a design's pixels at 100%).
export const At = z.object({ x: z.number(), y: z.number() })
export type At = z.infer<typeof At>

// A video board: one cut of the project, like the 16:9 launch cut or a 9:16
// teaser.
// An effect from the library on a video board, as it was applied (see
// library.ts), and when, in the cut's time (toMs null: to the end).
export const AppliedEffect = z.object({
  id: z.string().min(1).max(40),
  slug: z.string().min(1).max(40),
  name: z.string().max(60),
  kind: z.enum(["look", "effect", "transition"]),
  css: z.string().max(400),
  overlay: z.string().max(400),
  ffmpeg: z.string().max(1000),
  shape: z.enum(["steady", "pulse"]),
  fromMs: ms,
  toMs: ms.nullable(),
})

export const VideoBoard = z
  .object({
    id: z.string().min(1),
    kind: z.literal("video"),
    name: z.string().min(1),
    output: Output,
    clips: z.array(Clip),
    layers: z.array(Layer),
    captions: Captions,
    audio: Audio,
    framing: Framing.default({ mode: "fill", x: 0.5, y: 0.5 }),
    zooms: z.array(Zoom).default([]),
    effects: z.array(AppliedEffect).max(200).default([]),
    overlays: z.array(Overlay).max(200).default([]),
    sounds: z.array(Sound).max(200).default([]),
    // From and to black, picture and sound, at the start and the end.
    fade: z.object({ inMs: z.number().int().min(0).max(10_000), outMs: z.number().int().min(0).max(10_000) }).default({ inMs: 0, outMs: 0 }),
    page: z.string().optional(),
    at: At.optional(),
    target: z.enum(TARGET_IDS as [TargetId, ...TargetId[]]).optional(), // where it's going (targets.ts); else its shape says
  })
  .superRefine((b, ctx) => {
    for (const [what, items] of [["layer", b.layers], ["zoom", b.zooms], ["overlay", b.overlays], ["sound", b.sounds]] as const) {
      const seen = new Set<string>()
      items.forEach((l, i) => {
        if (seen.has(l.id)) ctx.addIssue({ code: "custom", path: [`${what}s`, i, "id"], message: `${what} id "${l.id}" is used twice` })
        seen.add(l.id)
      })
    }
  })
export type VideoBoard = z.infer<typeof VideoBoard>

// A design board: a still image made of HTML and CSS, such as a thumbnail,
// a post or an end card, laid out at its own size in pixels.
export const DesignBoard = z.object({
  id: z.string().min(1),
  kind: z.literal("design"),
  name: z.string().min(1),
  width: z.number().int().min(16).max(8192),
  height: z.number().int().min(16).max(8192),
  html: z.string().max(200_000),
  css: z.string().max(200_000),
  page: z.string().optional(),
  at: At.optional(),
  target: z.enum(TARGET_IDS as [TargetId, ...TargetId[]]).optional(), // where it's going (targets.ts); else its shape says
})
export type DesignBoard = z.infer<typeof DesignBoard>

export const Board = z.discriminatedUnion("kind", [VideoBoard, DesignBoard])
export type Board = z.infer<typeof Board>

// A piece: one thing made from a project (the main video, a Short, a
// thumbnail, a design), as jove's task: planned (a brief, nothing made yet),
// making, in review (made, waiting for the creator), done (approved). One
// with a board is on the canvas; a planned one has none yet. The AI makes a
// planned piece only when asked (Make).
export const PIECE_STATUSES = ["planned", "making", "review", "done"] as const
export const PieceStatus = z.enum(PIECE_STATUSES)
export type PieceStatus = z.infer<typeof PieceStatus>
export const PIECE_KINDS = ["video", "short", "thumbnail", "design"] as const
export const PieceKind = z.enum(PIECE_KINDS)
export type PieceKind = z.infer<typeof PieceKind>
export const Piece = z.object({
  id: z.string().min(1),
  number: z.number().int().positive(),
  title: z.string().min(1).max(200),
  kind: PieceKind,
  status: PieceStatus,
  brief: z.string().max(4000).optional(), // what the creator wants, in their words
  request: z.string().max(4000).optional(), // what the AI will do to make it
  board: z.string().optional(), // its board on the canvas
  by: z.enum(["ai", "hand"]).default("hand"), // who makes it
  createdAt: z.number(),
  updatedAt: z.number(),
})
export type Piece = z.infer<typeof Piece>

// pieceKindOf: what a board is, as a piece: a tall video is a Short, a
// thumbnail-sized design a thumbnail.
export function pieceKindOf(b: Board): PieceKind {
  if (b.kind === "video") return b.output.height > b.output.width ? "short" : "video"
  return b.width === DESIGN_SIZES.thumbnail.width && b.height === DESIGN_SIZES.thumbnail.height ? "thumbnail" : "design"
}

export const Project = z
  .object({
    format: z.literal(PROJECT_FORMAT),
    name: z.string().min(1),
    sources: z.array(Source),
    boards: z.array(Board),
    pages: z.array(Page).default([]),
    pieces: z.array(Piece).default([]),
    nextPiece: z.number().int().positive().default(1), // numbers are never reused
  })
  .superRefine((p, ctx) => {
    if (new Set(p.pieces.map((x) => x.id)).size !== p.pieces.length) ctx.addIssue({ code: "custom", path: ["pieces"], message: "piece ids must be unique" })
    const sources = new Map(p.sources.map((s) => [s.id, s]))
    if (sources.size !== p.sources.length) ctx.addIssue({ code: "custom", path: ["sources"], message: "source ids must be unique" })
    if (new Set(p.boards.map((b) => b.id)).size !== p.boards.length) ctx.addIssue({ code: "custom", path: ["boards"], message: "board ids must be unique" })
    if (new Set(p.pages.map((pg) => pg.id)).size !== p.pages.length) ctx.addIssue({ code: "custom", path: ["pages"], message: "page ids must be unique" })
    p.boards.forEach((b, bi) =>
      (b.kind === "video" ? b.clips : []).forEach((c, ci) => {
        const s = sources.get(c.source)
        const at = ["boards", bi, "clips", ci]
        if (!s) ctx.addIssue({ code: "custom", path: [...at, "source"], message: `there's no source "${c.source}"` })
        else if (c.outMs > s.durationMs) ctx.addIssue({ code: "custom", path: [...at, "outMs"], message: `ends after its source does (${s.durationMs} ms)` })
      }),
    )
    p.boards.forEach((b, bi) =>
      (b.kind === "video" ? b.overlays : []).forEach((o, oi) => {
        if (!sources.has(o.source)) ctx.addIssue({ code: "custom", path: ["boards", bi, "overlays", oi, "source"], message: `there's no source "${o.source}"` })
      }),
    )
  })
export type Project = z.infer<typeof Project>

export function emptyProject(name: string): Project {
  return { format: PROJECT_FORMAT, name, sources: [], boards: [], pages: [], pieces: [], nextPiece: 1 }
}

// boardSize is how much canvas a board takes: a design its pixels, a video
// its output's.
export function boardSize(b: Board): { width: number; height: number } {
  return b.kind === "design" ? { width: b.width, height: b.height } : { width: b.output.width, height: b.output.height }
}

// BOARD_GAP is the room left between boards placed for you.
export const BOARD_GAP = 160

// freeSpot is where a board of a size can go among others without
// overlapping: from start (or right of them all, level with the topmost),
// moving right past anything in the way.
export function freeSpot(others: Array<{ at: At; width: number; height: number }>, width: number, height: number, start?: At): At {
  let x = start?.x ?? (others.length ? Math.max(...others.map((o) => o.at.x + o.width)) + BOARD_GAP : 0)
  const y = start?.y ?? (others.length ? Math.min(...others.map((o) => o.at.y)) : 0)
  for (let i = 0; i < 500; i++) {
    const hit = others.find((o) => x < o.at.x + o.width + BOARD_GAP && x + width + BOARD_GAP > o.at.x && y < o.at.y + o.height + BOARD_GAP && y + height + BOARD_GAP > o.at.y)
    if (!hit) break
    x = hit.at.x + hit.width + BOARD_GAP
  }
  return { x: Math.round(x), y: Math.round(y) }
}

// pageOf is the page a board shows on: its own, if that page is there, else
// the first.
export function pageOf(pages: Page[], board: { page?: string }): string | null {
  return board.page && pages.some((p) => p.id === board.page) ? board.page : (pages[0]?.id ?? null)
}

// videoBoardFor makes a board that plays a whole source as it was recorded.
export function videoBoardFor(id: string, name: string, s: Source): VideoBoard {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  return {
    id,
    kind: "video",
    name,
    output: { width: even(s.width), height: even(s.height), fps: Math.min(60, Math.max(1, Math.round(s.fps || 30))) },
    clips: s.durationMs > 0 ? [{ source: s.id, inMs: 0, outMs: s.durationMs }] : [],
    layers: [],
    captions: { enabled: false, style: "current-word" },
    audio: { denoise: false, loudnessLufs: null, crossfadeMs: 20, volume: 100, music: null },
    framing: { mode: "fill", x: 0.5, y: 0.5 },
    zooms: [],
    effects: [],
    overlays: [],
    sounds: [],
    fade: { inMs: 0, outMs: 0 },
  }
}

// The shapes a video board can be, with the size of each: the long side is
// 1920 px. "source" keeps the recording's own shape.
export const ASPECTS = {
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
} as const
export type Aspect = keyof typeof ASPECTS

// versionOf makes another version of a board in a new shape: the same cut,
// captions and sound, filling the frame from the middle. Layers stay behind:
// they're laid out for the old shape.
export function versionOf(b: VideoBoard, id: string, name: string, aspect: Aspect): VideoBoard {
  const size = ASPECTS[aspect]
  const { target: _, ...rest } = b
  return captionsClear({ ...rest, id, name, output: { ...b.output, width: size.width, height: size.height }, layers: [], zooms: b.zooms.map((z) => ({ ...z })), framing: { mode: "fill", x: 0.5, y: 0.5 }, captions: { enabled: b.captions.enabled, style: b.captions.style, ...(b.captions.fixes?.length ? { fixes: b.captions.fixes } : {}) } })
}

// boardDurationMs is how long a board plays: its clips, back to back.
export function boardDurationMs(b: VideoBoard): number {
  return b.clips.reduce((sum, c) => sum + (c.outMs - c.inMs), 0)
}

// Sizes for new design boards.
export const DESIGN_SIZES = {
  thumbnail: { name: "thumbnail", width: 1280, height: 720 },
  post: { name: "post", width: 1080, height: 1080 },
  story: { name: "story", width: 1080, height: 1920 },
  card: { name: "end card", width: 1920, height: 1080 },
} as const
export type DesignSize = keyof typeof DESIGN_SIZES

// designBoardFor makes a design board with a title to start from.
export function designBoardFor(id: string, name: string, width: number, height: number): DesignBoard {
  const unit = Math.round(Math.min(width, height) / 10)
  return {
    id,
    kind: "design",
    name,
    width,
    height,
    html: `<main><h1>Your title</h1><p>A line about it</p></main>`,
    // Big enough to read where a feed shows it small (a thumbnail 168 px
    // wide), and clear of the bottom fifth, where players put the length.
    css: [
      `main { width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; padding: ${unit}px ${unit}px ${Math.round(height * 0.2)}px; background: #121212; color: #fff; font-family: "Helvetica Neue", sans-serif; }`,
      `h1 { margin: 0; font-size: ${Math.round(unit * 1.6)}px; line-height: 1; letter-spacing: -0.02em; }`,
      `p { margin: ${Math.round(unit * 0.3)}px 0 0; font-size: ${unit}px; font-weight: 700; color: #f2b33d; }`,
    ].join("\n"),
  }
}

// captionsClear lifts a board's captions above the part of the frame its
// target covers (a vertical feed's buttons and caption), written into the
// board; captions already higher stay where they are.
export function captionsClear(b: VideoBoard): VideoBoard {
  const t = targetFor(b)
  if (!t) return b
  const needs = Math.round((t.safeArea.bottom + 0.03) * 100) / 100
  const now = b.captions.lift ?? CAPTION_LIFT
  return t.safeArea.bottom > CAPTION_LIFT && now < needs ? { ...b, captions: { ...b.captions, lift: needs } } : b
}
