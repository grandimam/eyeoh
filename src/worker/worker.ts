// The worker: a separate Node process (Electron's utilityProcess) for work
// that would freeze the window if the main process did it. It answers one
// message per job; see protocol.ts.
import { probe } from "./probe"
import type { Jobs, WorkerRequest, WorkerResponse } from "./protocol"

const handlers: { [K in keyof Jobs]: (args: Jobs[K]["args"]) => Promise<Jobs[K]["result"]> } = {
  probe: (a) => probe(a.file),
}

process.parentPort.on("message", (e) => {
  const req = e.data as WorkerRequest
  void handle(req).then((res) => process.parentPort.postMessage(res))
})

async function handle(req: WorkerRequest): Promise<WorkerResponse> {
  try {
    const handler = handlers[req.job]
    if (!handler) throw new Error(`the worker has no job "${String(req.job)}"`)
    return { id: req.id, ok: true, result: await handler(req.args) }
  } catch (err) {
    return { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
