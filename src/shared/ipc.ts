// What the UI can ask of the rest of the app, through window.eyeoh. The
// preload can't import this file (it runs sandboxed), so it repeats the
// channel names; a test checks they match.
import type { ImportProgress, VideoIndex } from "./media-index"

export const IPC = {
  // Import a video into the session's project: the working copy, transcript,
  // shots, silences and loudness. Progress arrives on importProgress.
  importVideo: "eyeoh:video:import",
  importProgress: "eyeoh:import:progress",
  openVideo: "eyeoh:video:open",
  probe: "eyeoh:video:probe",
  // Videos opened some other way than the dialog (the command line, the
  // self-check) before the UI was listening; taking them clears the queue.
  takeOpened: "eyeoh:video:take-opened",
  // main → UI: a video opened that way once the UI is listening.
  videoOpened: "eyeoh:video:opened",
} as const

// OpenedVideo is a file the person picked. url plays it: an eyeoh-media: URL,
// which serves only files opened this way.
export interface OpenedVideo {
  path: string
  name: string
  url: string
}

// ProbeResult is what ffprobe says about a video.
export interface ProbeResult {
  durationMs: number
  width: number
  height: number
  fps: number
  videoCodec: string
  hasAudio: boolean
  sizeBytes: number
}

// ImportedVideo is a video once it's in the project. index's proxy and shot
// frames are eyeoh-media: URLs.
export interface ImportedVideo {
  project: { name: string; dir: string; displayDir: string }
  boardId: string
  index: VideoIndex
}

export interface ImportProgressEvent {
  path: string
  progress: ImportProgress
}

// EyeohBridge is window.eyeoh. It exists only on eyeoh's own pages.
export interface EyeohBridge {
  version: string
  platform: string
  // openVideo shows the open dialog; null when the person cancels.
  openVideo(): Promise<OpenedVideo | null>
  // probe reads a video's details. Only files from openVideo.
  probe(path: string): Promise<ProbeResult>
  // importVideo brings an opened video into the project.
  importVideo(path: string): Promise<ImportedVideo>
  // onImportProgress calls listener as imports go; returns a function that
  // stops listening.
  onImportProgress(listener: (e: ImportProgressEvent) => void): () => void
  // takeOpened returns the videos the main process opened on its own before
  // the UI asked, and from then on sends them to onVideoOpened listeners.
  takeOpened(): Promise<OpenedVideo[]>
  // onVideoOpened calls listener for each video the main process opens on
  // its own. It returns a function that stops listening.
  onVideoOpened(listener: (video: OpenedVideo) => void): () => void
}
