// The worker: a separate Node process (Electron's utilityProcess) for work
// that would freeze the window if the main process did it. It answers one
// message per job, and sends progress for long ones; see protocol.ts.
import { exportVideo } from "./exporter"
import { frame } from "./frame"
import { importVideo } from "./importer"
import { peaks } from "./peaks"
import { lengthMs, probe } from "./probe"
import type { Jobs, WorkerRequest, WorkerResponse } from "./protocol"
import { still } from "./still"

type Handler<K extends keyof Jobs> = (args: Jobs[K]["args"], progress: (p: Jobs[K]["progress"]) => void) => Promise<Jobs[K]["result"]>

const handlers: { [K in keyof Jobs]: Handler<K> } = {
  probe: (a) => probe(a.file),
  import: (a, progress) => importVideo(a, progress),
  export: (a, progress) => exportVideo(a, progress),
  frame: (a) => frame(a),
  peaks: (a) => peaks(a),
  still: (a) => still(a),
  length: (a) => lengthMs(a.file),
}

process.parentPort.on("message", (e) => {
  const req = e.data as WorkerRequest
  void handle(req).then((res) => process.parentPort.postMessage(res))
})

async function handle(req: WorkerRequest): Promise<WorkerResponse> {
  try {
    const handler = handlers[req.job] as Handler<typeof req.job> | undefined
    if (!handler) throw new Error(`the worker has no job "${String(req.job)}"`)
    const progress = (p: unknown) => process.parentPort.postMessage({ id: req.id, progress: p } satisfies WorkerResponse)
    return { id: req.id, ok: true, result: await handler(req.args as never, progress as never) }
  } catch (err) {
    return { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
