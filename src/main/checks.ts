// Running the checks on a board (docs/checks.md): its target's rules, the
// index's words and faces, and the text measured where it's drawn. The
// rules themselves are in src/shared/checks.ts.
import { checkCaptions, checkCutsInWords, checkLength, checkLoudness, checkSafeArea, checkShape, checkTextOverFaces, checkThumbnail, facesOnScreen, type Finding, type TextBox } from "../shared/checks"
import type { Lane } from "../shared/lanes"
import { layerDocument } from "../shared/layer-doc"
import type { Word } from "../shared/media-index"
import type { Board } from "../shared/project"
import { targetFor } from "../shared/targets"
import type { MeasuredText } from "./render"

export interface CheckEnv {
  words: (source: string) => Word[]
  faces: (source: string) => Lane | undefined
  recordedLufs: (source: string) => number | null
  size: (source: string) => { width: number; height: number } | undefined
  measure: (doc: string, width: number, height: number) => Promise<MeasuredText[]>
  fonts: (html: string, css: string) => string // the fonts a document uses, inlined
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
    if (t.id === "thumbnail") out.push(...checkThumbnail(b, boxes))
    return out
  }
  out.push(...checkCutsInWords(b, env.words))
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
