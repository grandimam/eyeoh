import type { PlanItem, Production } from "../shared/ipc"
import type { OpenedVideo, ProbeResult } from "../shared/ipc"
import type { ImportProgress, VideoIndex } from "../shared/media-index"
import type { VideoBoard } from "../shared/project"

// A board on the canvas. For now every board is a video someone opened; design
// boards come with layers (milestone 4).
export interface Board {
  id: string // the video's path
  video: OpenedVideo
  info?: ProbeResult
  error?: string // can't read or play it
  importing?: ImportProgress
  index?: VideoIndex // once imported; proxy and frames are eyeoh-media: URLs
  importError?: string
  sourceId?: string // once imported
  cut?: VideoBoard // once imported: the board in the project, with its clips
  exporting?: number // 0 to 1 while it exports
  still?: boolean // a picture jovio made into a video, for a clip or on top: not one of the folder's recordings
}

// One line in the chat's log: something someone, or jovio, did.
export interface LogEntry {
  id: number
  who: "you" | "eyeoh"
  text: string
  detail?: string
  problem?: boolean
  file?: string // an export, which the entry offers to show
  plan?: PlanItem[] // the agent's plan, as it left it
  steps?: string[] // what the agent did, in order
  task?: string // its checkpoints: go back to any step
  production?: Production // a brief, its plan, and what's made of it
}

// Clock is where the selected board is.
export interface Clock {
  ms: number // in the cut
  sourceMs: number // in the recording
  playing: boolean
  durationMs: number // of the cut
}

// Words selected in the script, by their index in the transcript. anchor is
// where the selection started; focus where it ends, before or after.
export interface WordSelection {
  anchor: number
  focus: number
}

export function selectedRange(s: WordSelection): [number, number] {
  return s.anchor <= s.focus ? [s.anchor, s.focus] : [s.focus, s.anchor]
}

// stem drops a file name's extension: "demo.mov" → "demo".
export function stem(name: string): string {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? name.slice(0, dot) : name
}
