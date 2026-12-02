// The faces lane through Apple's Vision framework: jove-faces (native/faces,
// built by scripts/native.mjs, macOS only) finds the faces in a few frames
// a second, and joinFaces follows them into stretches. Another adapter can
// fill the same lane (a MediaPipe one, say, elsewhere) by giving joinFaces
// what it saw, or items of its own.
import { FACES_PER_SECOND, FACES_VERSION, joinFaces, type FaceSample } from "../faces"
import { run } from "../run"
import { findTool } from "./tools"
import type { Analyzer } from "./index"

export const visionFaces: Analyzer = {
  id: "faces/vision",
  lane: "faces",
  version: FACES_VERSION,
  kind: "fact",
  needs: ["video"],
  available: ({ bin }) => findTool(bin("jove-faces")) !== null,
  async run({ video, durationMs, bin, progress }) {
    const r = await run(findTool(bin("jove-faces"))!, [video, String(FACES_PER_SECOND)], {
      onStderrLine: (line) => {
        const m = /^progress ([\d.]+)/.exec(line)
        if (m) progress(Number(m[1]))
      },
    })
    const found = JSON.parse(r.stdout) as { samples: FaceSample[] }
    return joinFaces(found.samples, Math.round(1000 / FACES_PER_SECOND), durationMs)
  },
}
