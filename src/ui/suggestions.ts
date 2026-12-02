// What the ask box says it's about: what's selected.
export type SelectionKind = "none" | "video" | "design"

const THINGS: Record<SelectionKind, string> = { none: "", video: "this video", design: "this design" }

export function placeholderFor(kind: SelectionKind): string {
  return kind === "none" ? "Ask jove to make something…" : `Ask about ${THINGS[kind]}…`
}
