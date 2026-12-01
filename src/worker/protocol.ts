// Messages between the main process and the worker. Each job has its
// arguments and its result; a long job also sends progress along the way.
import type { ProbeResult } from "../shared/ipc"
import type { ImportProgress, VideoIndex } from "../shared/media-index"
import type { ImportOptions } from "./importer"

export interface Jobs {
  probe: { args: { file: string }; result: ProbeResult }
  import: { args: ImportOptions; result: VideoIndex }
}

export type JobName = keyof Jobs

export type WorkerRequest = { [K in JobName]: { id: number; job: K; args: Jobs[K]["args"] } }[JobName]

export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string }
  | { id: number; progress: ImportProgress }
