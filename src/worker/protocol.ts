// Messages between the main process and the worker. Each job has its
// arguments, its result, and what it reports along the way (never, for a
// quick job).
import type { ProbeResult } from "../shared/ipc"
import type { ImportProgress, VideoIndex } from "../shared/media-index"
import type { ExportOptions, ExportProgress, ExportResult } from "./exporter"
import type { FrameOptions } from "./frame"
import type { ImportOptions } from "./importer"
import type { PeaksOptions } from "./peaks"
import type { StillOptions } from "./still"

export interface Jobs {
  probe: { args: { file: string }; result: ProbeResult; progress: never }
  import: { args: ImportOptions; result: VideoIndex; progress: ImportProgress }
  export: { args: ExportOptions; result: ExportResult; progress: ExportProgress }
  frame: { args: FrameOptions; result: string; progress: never }
  peaks: { args: PeaksOptions; result: string; progress: never }
  still: { args: StillOptions; result: string; progress: never }
  length: { args: { file: string }; result: number; progress: never }
}

export type JobName = keyof Jobs

export type WorkerRequest = { [K in JobName]: { id: number; job: K; args: Jobs[K]["args"] } }[JobName]

export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string }
  | { id: number; progress: unknown }
