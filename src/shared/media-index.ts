// What jove knows about a recording once it's imported: the index. The
// worker builds it into a project folder's index/<source id>/, and the main
// process hands it to the UI with eyeoh-media: URLs in place of paths.
// See docs/design.md, "How the AI sees a video", and docs/media-index.md.
import type { Lane } from "./lanes"

export interface Word {
  text: string
  startMs: number
  endMs: number
}

export interface Range {
  startMs: number
  endMs: number
}

export interface Shot extends Range {
  frame: string // a JPEG of the shot: a path in the worker, a URL in the UI
}

// The transcript's state: done, no audio to transcribe, or not possible here
// (no whisper-cli, no model, or it failed; note says which).
export type TranscriptStatus = "done" | "no-audio" | "unavailable"

export interface VideoIndex {
  sourceId: string
  durationMs: number
  proxy: string // the working copy: a path in the worker, a URL in the UI
  transcript: TranscriptStatus
  transcriptNote?: string
  words: Word[]
  shots: Shot[]
  silences: Range[]
  loudnessLufs: number | null
  lanes?: Lane[] // the lanes analyzers made (faces, …): docs/media-index.md
}

// Import steps, in the order they run, for progress.
export const IMPORT_STEPS = ["proxy", "audio", "transcript", "shots", "frames", "analysis", "lanes"] as const
export type ImportStep = (typeof IMPORT_STEPS)[number]

export interface ImportProgress {
  step: ImportStep
  overall: number // 0 to 1, for the whole import
}
