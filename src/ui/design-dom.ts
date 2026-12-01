// Working on a design's elements: the document in a design board's frame on
// the canvas, or a parsed copy for the layers list. An element is named by
// its path: the indexes of the element children from <body> down ("0.2.1"),
// the same in both, since both come from the same cleaned HTML.
import { componentKind } from "../shared/components"

// Attributes the editor adds while you work, never saved.
const EDITOR_ATTRS = ["contenteditable", "spellcheck", "data-eyeoh-editing"]

// serialize is a design's HTML as the document now has it, without the
// editor's own marks.
export function serialize(body: HTMLElement): string {
  const copy = body.cloneNode(true) as HTMLElement
  for (const el of copy.querySelectorAll("*")) for (const a of EDITOR_ATTRS) el.removeAttribute(a)
  return copy.innerHTML.trim()
}

export function pathOf(el: Element, body: HTMLElement): string | null {
  const parts: number[] = []
  let node: Element | null = el
  while (node && node !== body) {
    const parent: Element | null = node.parentElement
    if (!parent) return null
    parts.unshift(Array.prototype.indexOf.call(parent.children, node))
    node = parent
  }
  return node === body && parts.length > 0 ? parts.join(".") : null
}

export function byPath(body: HTMLElement, path: string): HTMLElement | null {
  let node: Element | undefined = body
  for (const i of path.split(".").map(Number)) {
    node = node?.children[i]
    if (!node) return null
  }
  return node instanceof HTMLElement || (node && "style" in node) ? (node as HTMLElement) : null
}

export interface TreeItem {
  path: string
  depth: number
  label: string
  kind: LayerKind
}

// A layer is text, an image, a shape or a group of layers: what it is to
// the person working on it, not the markup it's made of.
export type LayerKind = "text" | "image" | "shape" | "group" | "component"

export function kindOf(el: Element): LayerKind {
  const tag = el.tagName.toLowerCase()
  if (tag === "eyeoh-component") return "component"
  if (tag === "img" || tag === "svg" || tag === "picture" || tag === "video" || tag === "canvas") return "image"
  if (isText(el)) return "text"
  return el.children.length === 0 ? "shape" : "group"
}

// tree lists a design's elements for the layers panel, outermost first.
export function tree(body: HTMLElement, maxDepth = 6): TreeItem[] {
  const out: TreeItem[] = []
  const walk = (el: Element, path: string, depth: number) => {
    out.push({ path, depth, kind: kindOf(el), label: label(el) })
    // A component is one piece: its insides aren't layers.
    if (depth < maxDepth && el.tagName !== "EYEOH-COMPONENT") Array.from(el.children).forEach((c, i) => walk(c, `${path}.${i}`, depth + 1))
  }
  Array.from(body.children).forEach((c, i) => walk(c, String(i), 0))
  return out
}

// label names a layer as a person would: a text layer by its words, the
// rest by what they are.
export function label(el: Element): string {
  const kind = kindOf(el)
  if (kind === "component") {
    const k = componentKind(el.getAttribute("data-component") ?? "")
    let props: Record<string, unknown> = {}
    try {
      props = JSON.parse(el.getAttribute("data-props") ?? "{}") as Record<string, unknown>
    } catch {
      // none
    }
    const words = ["headline", "title", "name", "label", "heading"].map((f) => props[f]).find((v) => typeof v === "string" && v.trim())
    return `${k?.label ?? "Component"}${words ? `: ${String(words).slice(0, 28)}` : ""}`
  }
  if (kind === "text") {
    const words = (el.textContent ?? "").replace(/\s+/g, " ").trim()
    return words.length > 32 ? `${words.slice(0, 32)}…` : words
  }
  return kind === "image" ? "Image" : kind === "shape" ? "Shape" : "Group"
}

export const KIND_NAMES: Record<LayerKind, string> = { text: "Text", image: "Image", shape: "Shape", group: "Group", component: "Component" }

// parseBody parses a design's HTML the way its frame does.
export function parseBody(html: string): HTMLElement {
  return new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, "text/html").body
}

// isText says whether double-clicking an element should edit its words: it
// has text of its own and no block children.
export function isText(el: Element): boolean {
  const blocks = Array.from(el.children).some((c) => !["B", "I", "EM", "STRONG", "SPAN", "BR", "SMALL", "MARK", "U", "SUP", "SUB"].includes(c.tagName))
  return !blocks && (el.textContent ?? "").trim().length > 0
}

// offsetOf reads an element's move, from its translate property.
export function offsetOf(el: HTMLElement): { x: number; y: number } {
  const [x = "0", y = "0"] = (el.style.translate || "").split(/\s+/)
  return { x: parseFloat(x) || 0, y: parseFloat(y) || 0 }
}

// moveTo moves an element by setting its translate property, which leaves
// the design's own layout and transforms alone.
export function moveTo(el: HTMLElement, x: number, y: number) {
  el.style.translate = x === 0 && y === 0 ? "" : `${Math.round(x)}px ${Math.round(y)}px`
}

// The style properties the properties panel shows and sets.
export const STYLE_PROPS = ["fontFamily", "fontSize", "fontWeight", "color", "backgroundColor", "textAlign", "letterSpacing", "lineHeight", "opacity", "borderRadius"] as const
export type StyleProp = (typeof STYLE_PROPS)[number]

// toHex turns a computed colour (rgb() or rgba()) into #rrggbb for a colour
// input, or "" if it's transparent.
export function toHex(color: string): string {
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(color)
  if (!m) return color.startsWith("#") ? color : ""
  if (m[4] !== undefined && Number(m[4]) === 0) return ""
  return `#${[m[1], m[2], m[3]].map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("")}`
}

// firstFamily is the first name in a font-family list, without quotes.
export function firstFamily(family: string): string {
  return (family.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "")
}

// snap moves a rect being dragged by (dx, dy) onto the nearest line within
// reach: the board's edges and centre, and the edges and centres of the
// other elements. It returns the move, and the lines it snapped to.
export function snap(rect: { left: number; top: number; width: number; height: number }, dx: number, dy: number, others: Array<{ left: number; top: number; width: number; height: number }>, width: number, height: number, reach: number) {
  const xs = [0, width / 2, width, ...others.flatMap((o) => [o.left, o.left + o.width / 2, o.left + o.width])]
  const ys = [0, height / 2, height, ...others.flatMap((o) => [o.top, o.top + o.height / 2, o.top + o.height])]
  const best = (edges: number[], lines: number[]) => {
    let pick: { by: number; line: number } | null = null
    for (const e of edges) for (const l of lines) if (Math.abs(l - e) <= reach && (!pick || Math.abs(l - e) < Math.abs(pick.by))) pick = { by: l - e, line: l }
    return pick
  }
  const left = rect.left + dx
  const top = rect.top + dy
  const sx = best([left, left + rect.width / 2, left + rect.width], xs)
  const sy = best([top, top + rect.height / 2, top + rect.height], ys)
  return { dx: dx + (sx?.by ?? 0), dy: dy + (sy?.by ?? 0), x: sx ? [sx.line] : [], y: sy ? [sy.line] : [] }
}
