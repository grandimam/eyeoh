// The project file: the edit, never the footage. A project holds sources
// (recordings, referenced by path and never copied or changed) and boards
// (each one a cut with its own timeline). The AI changes a project only
// through actions, and every change is checked against this schema before
// it's applied, so a bad action can't leave a broken project.
// See docs/design.md, "The project file".
import { z } from "zod"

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
})
export type Source = z.infer<typeof Source>

// A clip is a range of a source, in the source's own time. A board's clips
// play one after another.
export const Clip = z
  .object({
    source: z.string().min(1),
    inMs: ms,
    outMs: ms,
  })
  .refine((c) => c.outMs > c.inMs, { message: "a clip must end after it starts" })
export type Clip = z.infer<typeof Clip>

// A layer is drawn over a board's video for a while, in output time. It's
// HTML the AI may have written: the stage draws it without running scripts.
export const Layer = z.object({
  id: z.string().min(1),
  atMs: ms,
  durationMs: z.number().int().positive(),
  html: z.string(),
  css: z.string(),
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
})

export const Audio = z.object({
  denoise: z.boolean(),
  loudnessLufs: z.number().min(-70).max(0).nullable(), // null: leave loudness as it is
  crossfadeMs: z.number().int().min(0).max(1000), // at every cut, so cuts don't pop
})
export type Audio = z.infer<typeof Audio>

// A video board: one cut of the project, like the 16:9 launch cut or a 9:16
// teaser. Design boards (thumbnails, end cards) join with milestone 4.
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
  })
  .superRefine((b, ctx) => {
    const seen = new Set<string>()
    b.layers.forEach((l, i) => {
      if (seen.has(l.id)) ctx.addIssue({ code: "custom", path: ["layers", i, "id"], message: `layer id "${l.id}" is used twice` })
      seen.add(l.id)
    })
  })
export type VideoBoard = z.infer<typeof VideoBoard>

export const Project = z
  .object({
    format: z.literal(PROJECT_FORMAT),
    name: z.string().min(1),
    sources: z.array(Source),
    boards: z.array(VideoBoard),
  })
  .superRefine((p, ctx) => {
    const sources = new Map(p.sources.map((s) => [s.id, s]))
    if (sources.size !== p.sources.length) ctx.addIssue({ code: "custom", path: ["sources"], message: "source ids must be unique" })
    if (new Set(p.boards.map((b) => b.id)).size !== p.boards.length) ctx.addIssue({ code: "custom", path: ["boards"], message: "board ids must be unique" })
    p.boards.forEach((b, bi) =>
      b.clips.forEach((c, ci) => {
        const s = sources.get(c.source)
        const at = ["boards", bi, "clips", ci]
        if (!s) ctx.addIssue({ code: "custom", path: [...at, "source"], message: `there's no source "${c.source}"` })
        else if (c.outMs > s.durationMs) ctx.addIssue({ code: "custom", path: [...at, "outMs"], message: `ends after its source does (${s.durationMs} ms)` })
      }),
    )
  })
export type Project = z.infer<typeof Project>

export function emptyProject(name: string): Project {
  return { format: PROJECT_FORMAT, name, sources: [], boards: [] }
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
    audio: { denoise: false, loudnessLufs: null, crossfadeMs: 20 },
  }
}

// boardDurationMs is how long a board plays: its clips, back to back.
export function boardDurationMs(b: VideoBoard): number {
  return b.clips.reduce((sum, c) => sum + (c.outMs - c.inMs), 0)
}
