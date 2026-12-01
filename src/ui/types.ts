import type { OpenedVideo, ProbeResult } from "../shared/ipc"
import type { ImportProgress, VideoIndex } from "../shared/media-index"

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
}

// One line in the chat's log: something someone, or eyeoh, did.
export interface LogEntry {
  id: number
  who: "you" | "eyeoh"
  text: string
  detail?: string
  problem?: boolean
}

// Clock is where the selected board's video is.
export interface Clock {
  ms: number
  playing: boolean
}

// stem drops a file name's extension: "demo.mov" → "demo".
export function stem(name: string): string {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? name.slice(0, dot) : name
}
