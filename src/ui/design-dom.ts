// Working on a design's elements: the document in a design board's frame on
// the canvas, or a parsed copy for the layers list. An element is named by
// its path: the indexes of the element children from <body> down ("0.2.1"),
// the same in both, since both come from the same cleaned HTML.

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
  tag: string
}

// tree lists a design's elements for the layers panel, outermost first.
export function tree(body: HTMLElement, maxDepth = 6): TreeItem[] {
  const out: TreeItem[] = []
  const walk = (el: Element, path: string, depth: number) => {
    out.push({ path, depth, tag: el.tagName.toLowerCase(), label: label(el) })
    if (depth < maxDepth) Array.from(el.children).forEach((c, i) => walk(c, `${path}.${i}`, depth + 1))
  }
  Array.from(body.children).forEach((c, i) => walk(c, String(i), 0))
  return out
}

// label names an element in a word or two: its text, or its picture, or its
// class.
export function label(el: Element): string {
  const tag = el.tagName.toLowerCase()
  if (tag === "img") return "image"
  const own = Array.from(el.childNodes)
    .filter((n) => n.nodeType === 3)
    .map((n) => n.textContent ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
  if (own) return `“${own.length > 28 ? `${own.slice(0, 28)}…` : own}”`
  const cls = el.getAttribute("class")?.trim().split(/\s+/)[0]
  return cls ? `.${cls}` : tag
}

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
export const STYLE_PROPS = ["fontFamily", "fontSize", "fontWeight", "color", "backgroundColor", "textAlign", "letterSpacing", "lineHeight", "opacity"] as const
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
