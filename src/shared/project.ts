// The project file: the edit, never the footage. The AI changes a project
// only through actions, and every change is checked against this schema
// before it's applied, so a bad action can't leave a broken project.
// See docs/design.md, "The project file".
import { z } from "zod"

// PROJECT_FORMAT says which version of this schema a file uses. Bump it when
// old files can't be read as they are, and migrate them on open.
export const PROJECT_FORMAT = 1

const ms = z.number().int().nonnegative()

export const Source = z.object({
  id: z.string().min(1),
  file: z.string().min(1), // relative to the project folder
  durationMs: ms,
})
export type Source = z.infer<typeof Source>

// A clip is a range of a source, in the source's own time. Clips play one
// after another.
export const Clip = z
  .object({
    source: z.string().min(1),
    inMs: ms,
    outMs: ms,
  })
  .refine((c) => c.outMs > c.inMs, { message: "a clip must end after it starts" })
export type Clip = z.infer<typeof Clip>

// A layer is drawn over the video for a while, in output time. It's HTML the
// AI may have written: the stage draws it without running scripts.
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

export const Captions = z.object({
  enabled: z.boolean(),
  style: z.string().min(1),
})

export const Audio = z.object({
  denoise: z.boolean(),
  loudnessLufs: z.number().min(-70).max(0).nullable(), // null: leave loudness as it is
  crossfadeMs: z.number().int().min(0).max(1000), // at every cut, so cuts don't pop
})

export const Project = z
  .object({
    format: z.literal(PROJECT_FORMAT),
    output: Output,
    sources: z.array(Source),
    clips: z.array(Clip),
    layers: z.array(Layer),
    captions: Captions,
    audio: Audio,
  })
  .superRefine((p, ctx) => {
    const sources = new Map(p.sources.map((s) => [s.id, s]))
    if (sources.size !== p.sources.length) ctx.addIssue({ code: "custom", path: ["sources"], message: "source ids must be unique" })
    p.clips.forEach((c, i) => {
      const s = sources.get(c.source)
      if (!s) ctx.addIssue({ code: "custom", path: ["clips", i, "source"], message: `there's no source "${c.source}"` })
      else if (c.outMs > s.durationMs) ctx.addIssue({ code: "custom", path: ["clips", i, "outMs"], message: `ends after its source does (${s.durationMs} ms)` })
    })
    const layers = new Set<string>()
    p.layers.forEach((l, i) => {
      if (layers.has(l.id)) ctx.addIssue({ code: "custom", path: ["layers", i, "id"], message: `layer id "${l.id}" is used twice` })
      layers.add(l.id)
    })
  })
export type Project = z.infer<typeof Project>

export function emptyProject(): Project {
  return {
    format: PROJECT_FORMAT,
    output: { width: 1920, height: 1080, fps: 30 },
    sources: [],
    clips: [],
    layers: [],
    captions: { enabled: false, style: "bold-bottom" },
    audio: { denoise: false, loudnessLufs: null, crossfadeMs: 20 },
  }
}

// outputDurationMs is how long the edit plays: its clips, back to back.
export function outputDurationMs(p: Project): number {
  return p.clips.reduce((sum, c) => sum + (c.outMs - c.inMs), 0)
}
