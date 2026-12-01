// What the ask box says it's about: what's selected.
import type { LayerKind } from "./design-dom"

export type SelectionKind = "none" | "video" | "words" | "design" | LayerKind

const THINGS: Record<SelectionKind, string> = { none: "", video: "this video", words: "these words", design: "this design", text: "this text", image: "this image", shape: "this shape", group: "this group", component: "this component" }

export function placeholderFor(kind: SelectionKind): string {
  return kind === "none" ? "Ask eyeoh to make something…" : `Ask about ${THINGS[kind]}…`
}
