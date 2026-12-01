// The main process's side of the worker: starts it on first use, matches
// answers and progress to calls, and fails pending calls if it stops. A
// worker that stops starts again on the next call.
import { utilityProcess, type UtilityProcess } from "electron"
import type { ImportProgress } from "../shared/media-index"
import type { JobName, Jobs, WorkerResponse } from "../worker/protocol"

interface Pending {
  resolve: (result: unknown) => void
  reject: (err: Error) => void
  progress?: (p: ImportProgress) => void
}

export class WorkerClient {
  private proc: UtilityProcess | undefined
  private nextId = 1
  private readonly pending = new Map<number, Pending>()

  constructor(
    private readonly script: string,
    private readonly env: Record<string, string>,
  ) {}

  call<K extends JobName>(job: K, args: Jobs[K]["args"], progress?: (p: ImportProgress) => void): Promise<Jobs[K]["result"]> {
    const proc = this.start()
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (r: unknown) => void, reject, progress })
      proc.postMessage({ id, job, args })
    })
  }

  stop() {
    this.proc?.kill()
  }

  private start(): UtilityProcess {
    if (this.proc) return this.proc
    const proc = utilityProcess.fork(this.script, [], {
      serviceName: "eyeoh worker",
      env: { ...process.env, ...this.env } as Record<string, string>,
    })
    proc.on("message", (res: WorkerResponse) => {
      const p = this.pending.get(res.id)
      if (!p) return
      if ("progress" in res) {
        p.progress?.(res.progress)
        return
      }
      this.pending.delete(res.id)
      if (res.ok) p.resolve(res.result)
      else p.reject(new Error(res.error))
    })
    proc.on("exit", (code) => {
      if (this.proc === proc) this.proc = undefined
      for (const p of this.pending.values()) p.reject(new Error(`the worker stopped (exit code ${code})`))
      this.pending.clear()
    })
    this.proc = proc
    return proc
  }
}
