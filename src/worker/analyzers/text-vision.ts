// The text lane through Apple's Vision framework: jove-text (native/text,
// built by scripts/native.mjs, macOS only) reads the text on screen a frame
// a second, and joinText joins it into stretches.
import { run } from "../run"
import { joinText, TEXT_PER_SECOND, TEXT_VERSION, type TextSample } from "../text"
import { findTool } from "./tools"
import type { Analyzer } from "./index"

export const visionText: Analyzer = {
  id: "text/vision",
  lane: "text",
  version: TEXT_VERSION,
  kind: "fact",
  needs: ["video"],
  available: ({ bin }) => findTool(bin("jove-text")) !== null,
  async run({ video, durationMs, bin, progress }) {
    const r = await run(findTool(bin("jove-text"))!, [video, String(TEXT_PER_SECOND)], {
      onStderrLine: (line) => {
        const m = /^progress ([\d.]+)/.exec(line)
        if (m) progress(Number(m[1]))
      },
    })
    const found = JSON.parse(r.stdout) as { samples: TextSample[] }
    return joinText(found.samples, Math.round(1000 / TEXT_PER_SECOND), durationMs)
  },
}
