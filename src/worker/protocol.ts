// Messages between the main process and the worker. Each job has its
// arguments and its result; import, the AI loop and export join here later.
import type { ProbeResult } from "../shared/ipc"

export interface Jobs {
  probe: { args: { file: string }; result: ProbeResult }
}

export type JobName = keyof Jobs

export type WorkerRequest = { [K in JobName]: { id: number; job: K; args: Jobs[K]["args"] } }[JobName]

export type WorkerResponse = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string }
