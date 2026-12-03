// Running the checks on a board (docs/checks.md): its target's rules, the
// index's words and faces, and the text measured where it's drawn. The
// rules themselves are in src/shared/checks.ts.
import { checkCaptions, checkCutsInWords, checkDeadPicture, checkLength, checkLoudness, checkSafeArea, checkShape, checkTextOverFaces, checkThumbnail, checkThumbnailRead, facesOnScreen, SHOWN_WIDTH, type Finding, type TextBox } from "../shared/checks"
import type { Lane } from "../shared/lanes"
import { layerDocument } from "../shared/layer-doc"
import type { Word } from "../shared/media-index"
import type { Board } from "../shared/project"
import { targetFor } from "../shared/targets"
import type { MeasuredText } from "./render"

export interface CheckEnv {
  words: (source: string) => Word[]
  faces: (source: string) => Lane | undefined
  picture?: (source: string) => Lane | undefined // black and frozen stretches
  recordedLufs: (source: string) => number | null
  size: (source: string) => { width: number; height: number } | undefined
  measure: (doc: string, width: number, height: number) => Promise<MeasuredText[]>
  fonts: (html: string, css: string) => string // the fonts a document uses, inlined
  // A design drawn width pixels wide, and the text Vision reads in it: only
  // where Vision is (macOS), so the check that uses it is skipped elsewhere.
  readDesign?: (doc: string, width: number, height: number, drawnWidth: number) => Promise<string[]>
}

const asBoxes = (found: MeasuredText[], width: number, height: number): TextBox[] =>
  found.map((t) => ({ text: t.text, fontPx: t.fontPx, box: { x: t.x / width, y: t.y / height, w: t.w / width, h: t.h / height } }))

// checkBoard is every finding on a board.
export async function checkBoard(b: Board, env: CheckEnv): Promise<Finding[]> {
  const t = targetFor(b)
  const out: Finding[] = []
  if (b.kind === "design") {
    if (!t) return out
    out.push(...checkShape(b, t))
    const boxes = asBoxes(await env.measure(layerDocument(b.html, b.css, b.width, b.height, false, env.fonts(b.html, b.css)), b.width, b.height), b.width, b.height)
    out.push(...checkSafeArea(b.name, "the design", boxes, t, undefined, "move it in from the edge (set_design)"))
    if (t.id === "thumbnail") {
      out.push(...checkThumbnail(b, boxes))
      if (env.readDesign) {
        const doc = layerDocument(b.html, b.css, b.width, b.height, false, env.fonts(b.html, b.css))
        try {
          const [full, shown] = await Promise.all([env.readDesign(doc, b.width, b.height, b.width), env.readDesign(doc, b.width, b.height, SHOWN_WIDTH)])
          out.push(...checkThumbnailRead(b, boxes, full, shown))
        } catch {
          // Vision couldn't look: the other checks stand
        }
      }
    }
    return out
  }
  out.push(...checkCutsInWords(b, env.words))
  if (env.picture) out.push(...checkDeadPicture(b, env.picture, env.faces))
  if (!t) return out
  out.push(...checkShape(b, t), ...checkLength(b, t), ...checkLoudness(b, t, b.clips[0] ? env.recordedLufs(b.clips[0].source) : null), ...checkCaptions(b, t))
  const { width, height } = b.output
  for (const l of b.layers) {
    const boxes = asBoxes(await env.measure(layerDocument(l.html, l.css, width, height, true, env.fonts(l.html, l.css)), width, height), width, height)
    const at = { fromMs: l.atMs, toMs: l.atMs + l.durationMs }
    out.push(...checkSafeArea(b.name, `the layer ${l.id}`, boxes, t, at))
    out.push(...checkTextOverFaces(b, { name: `the layer ${l.id}`, atMs: l.atMs, durationMs: l.durationMs, boxes }, (ms) => facesOnScreen(b, env.faces, env.size, ms)))
  }
  return out
}
