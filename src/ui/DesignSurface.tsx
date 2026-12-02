// DesignSurface: a design board on the canvas, drawn the way export draws it
// and, while its board is selected, edited by hand. The design is written
// once into an iframe sandboxed with scripts off (same origin, so eyeoh can
// reach its elements and it can load the bundled fonts); later changes patch
// that document in place, so nothing flashes.
//
// With the select tool: click an element to select it, drag to move it
// (snapping to the board's edges and centre and to other elements; hold Alt
// not to), drag a handle to resize it, double-click text to edit it, arrows
// nudge, ⌫ deletes. The text tool adds a text box where you click; the shape
// tool draws a rectangle. An image dropped on it is placed where it lands.
// Each finished edit saves the design's HTML as one change.
import { useEffect, useMemo, useRef, useState } from "react"
import { cleanProps, componentKind, componentMarkup, DEFAULT_BRAND, findComponents, newComponentId, updateComponent, type Brand, type Props } from "../shared/components"
import { cleanHtml, layerDocument, safeCss } from "../shared/layer-doc"
import type { DesignBoard } from "../shared/project"
import { byPath, isText, moveTo, offsetOf, pathOf, serialize, snap, type StyleProp } from "./design-dom"
import { CANVAS_FONTS } from "./HtmlFrame"

export type DesignTool = "select" | "text" | "shape"
export type Edge = "left" | "center" | "right" | "top" | "middle" | "bottom"

// DesignEditor is what the rest of the app can do to the design being
// edited: the dock and the keyboard use it.
export interface DesignEditor {
  styleOf(path: string): Record<StyleProp, string> | null
  setStyle(path: string, prop: StyleProp, value: string, label: string): void
  remove(path: string): void
  nudge(path: string, dx: number, dy: number): void
  align(path: string, edge: Edge): void
  reorder(path: string, toward: "front" | "back"): void
  duplicate(path: string): void
  outerHtml(path: string): string | null
  paste(html: string): void
  insertImage(url: string, width: number, height: number, at?: { x: number; y: number }): void
  backgroundOf(): string
  setBackground(color: string): void
  // Components: what one is, its fields changed, a new one added.
  componentOf(path: string): { id: string; kind: string; props: Props } | null
  updateComponent(path: string, props: Props): void
  insertComponent(kind: string): void
}

interface SurfaceProps {
  design: DesignBoard
  scale: number
  active: boolean // its board is selected: it can be edited
  // Not active, it tells the canvas what a press is on (see below), so an
  // element moves freely without going inside first, and the board moves
  // as a whole from its background.
  onPicker?: (pick: ((clientX: number, clientY: number) => string | null) | null) => void
  tool: DesignTool
  selected: string | null // the selected element's path
  onSelect: (path: string | null) => void
  onChange: (change: { html?: string; css?: string }, label: string) => void
  onEditor: (editor: DesignEditor | null) => void
  onToolDone: () => void
  onDropImage?: (file: File, at: { x: number; y: number }) => void
  // Scrolling and pinching over the open design, in the window's terms, for
  // the canvas to pan and zoom: the frame would keep them otherwise.
  onWheel?: (e: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; metaKey: boolean; clientX: number; clientY: number }) => void
  brand?: Brand // for components
}

const SNAP_PX = 6 // on screen
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const
type Handle = (typeof HANDLES)[number]

// pressedOn is what a press inside a design is on: in a component, the part
// under it (its headline, its picture), or the component as a whole;
// anywhere else, the element itself. Never the page.
function pressedOn(t: EventTarget | null, d: Document): HTMLElement | null {
  const n = t as HTMLElement | null
  const el = n && n !== d.body && n !== d.documentElement && n.nodeType === 1 ? n : null
  const comp = el?.closest("eyeoh-component") as HTMLElement | null
  if (!comp) return el
  const part = el!.closest("[data-part]") as HTMLElement | null
  return part && comp.contains(part) ? part : comp
}

// isBackdrop: something that covers (nearly) the whole design, such as a
// thumbnail component or a background: it isn't moved on its own.
function isBackdrop(el: HTMLElement, width: number, height: number): boolean {
  if (el.closest("[data-part]") === el) return false
  const r = el.getBoundingClientRect()
  return r.width >= width * 0.95 && r.height >= height * 0.95
}

// componentAt is the component an element is, or is a part of.
function componentAt(e: Element | null): HTMLElement | null {
  if (!e) return null
  return (e.tagName === "EYEOH-COMPONENT" ? e : e.closest("eyeoh-component")) as HTMLElement | null
}

export function DesignSurface({ design, scale, active, onPicker, tool, selected, onSelect, onChange, onEditor, onToolDone, onDropImage, onWheel, brand = DEFAULT_BRAND }: SurfaceProps) {
  // A press that picked an element while not active, to carry on as a drag.
  const pending = useRef<{ path: string; x: number; y: number } | null>(null)
  const frame = useRef<HTMLIFrameElement | null>(null)
  const [ready, setReady] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const [box, setBox] = useState<{ sel: DOMRect | null; hover: DOMRect | null }>({ sel: null, hover: null })
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] })
  // The design as the document has it now, as last written or saved by us.
  const shown = useRef({ html: design.html, css: design.css, width: design.width, height: design.height })
  const live = useRef({ onSelect, onChange, onDropImage, onToolDone, onWheel, selected, active, tool, scale, width: design.width, height: design.height, brand })
  live.current = { onSelect, onChange, onDropImage, onToolDone, onWheel, selected, active, tool, scale, width: design.width, height: design.height, brand }

  // The document is written once per board; changes are patched in below.
  const doc = useMemo(() => layerDocument(design.html, design.css, design.width, design.height, false, CANVAS_FONTS), [design.id])

  const body = () => frame.current?.contentDocument?.body ?? null
  const commit = (label: string) => {
    const b = body()
    if (!b) return
    const html = serialize(b)
    if (html === shown.current.html) return
    shown.current.html = html
    live.current.onChange({ html }, label)
  }
  const select = (el: Element | null) => {
    const b = body()
    live.current.onSelect(el && b ? pathOf(el, b) : null)
  }

  // Changes from elsewhere (the AI, undo, the board panel): patch the document.
  useEffect(() => {
    const d = frame.current?.contentDocument
    if (!ready || !d) return
    const s = shown.current
    if (design.html !== s.html) {
      d.body.innerHTML = cleanHtml(design.html)
      s.html = design.html
    }
    if (design.css !== s.css) {
      const style = d.querySelector("style[data-design-css]")
      if (style) style.textContent = safeCss(design.css)
      s.css = design.css
    }
    if (design.width !== s.width || design.height !== s.height) {
      const base = d.querySelector("style")
      if (base) base.textContent = base.textContent!.replace(/width:\d+px;height:\d+px/, `width:${design.width}px;height:${design.height}px`)
      s.width = design.width
      s.height = design.height
    }
  }, [ready, design.html, design.css, design.width, design.height])

  // place adds some markup to the design, selects it, and saves.
  const place = (b: HTMLElement, markup: string, label: string) => {
    const tmp = b.ownerDocument.createElement("div")
    tmp.innerHTML = cleanHtml(markup)
    const n = tmp.firstElementChild as HTMLElement | null
    if (!n) return
    b.appendChild(n)
    select(n)
    commit(label)
  }

  // The editor, for the dock and the keyboard.
  useEffect(() => {
    if (!ready || !active) return onEditor(null)
    const el = (path: string) => {
      const b = body()
      return b ? byPath(b, path) : null
    }
    const editor: DesignEditor = {
      styleOf: (path) => {
        const e = el(path)
        if (!e) return null
        const cs = e.ownerDocument.defaultView!.getComputedStyle(e)
        return { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, color: cs.color, backgroundColor: cs.backgroundColor, textAlign: cs.textAlign, letterSpacing: cs.letterSpacing, lineHeight: cs.lineHeight, opacity: cs.opacity, borderRadius: cs.borderRadius }
      },
      setStyle: (path, prop, value, label) => {
        const e = el(path)
        if (!e) return
        e.style[prop] = value
        commit(label)
      },
      remove: (path) => {
        // A component's part goes with the whole component.
        const e = el(path)
        ;(e && componentAt(e) ? componentAt(e) : e)?.remove()
        select(null)
        commit("delete an element")
      },
      nudge: (path, dx, dy) => {
        const e = el(path)
        if (!e) return
        const o = offsetOf(e)
        moveTo(e, o.x + dx, o.y + dy)
        commit("nudge")
      },
      align: (path, edge) => {
        const e = el(path)
        if (!e) return
        const r = e.getBoundingClientRect()
        const { width: W, height: H } = live.current
        const o = offsetOf(e)
        const dx = edge === "left" ? -r.left : edge === "center" ? W / 2 - (r.left + r.width / 2) : edge === "right" ? W - r.right : 0
        const dy = edge === "top" ? -r.top : edge === "middle" ? H / 2 - (r.top + r.height / 2) : edge === "bottom" ? H - r.bottom : 0
        moveTo(e, o.x + dx, o.y + dy)
        commit(`align ${edge}`)
      },
      reorder: (path, toward) => {
        const e = el(path)
        const parent = e?.parentElement
        if (!e || !parent) return
        // Later in the document draws on top.
        if (toward === "front" && e.nextElementSibling) parent.insertBefore(e.nextElementSibling, e)
        else if (toward === "back" && e.previousElementSibling) parent.insertBefore(e, e.previousElementSibling)
        else return
        select(e)
        commit(toward === "front" ? "bring forward" : "send back")
      },
      duplicate: (path) => {
        const e = el(path)
        if (!e) return
        const copy = e.cloneNode(true) as HTMLElement
        const o = offsetOf(e)
        moveTo(copy, o.x + 20, o.y + 20)
        e.after(copy)
        select(copy)
        commit("duplicate an element")
      },
      outerHtml: (path) => {
        const e = el(path)
        if (!e) return null
        const tmp = e.ownerDocument.createElement("div")
        tmp.appendChild(e.cloneNode(true))
        return serialize(tmp)
      },
      paste: (html) => {
        const b = body()
        if (!b) return
        const tmp = b.ownerDocument.createElement("div")
        tmp.innerHTML = cleanHtml(html)
        const pasted = tmp.firstElementChild as HTMLElement | null
        if (!pasted) return
        const o = offsetOf(pasted)
        moveTo(pasted, o.x + 20, o.y + 20)
        b.appendChild(pasted)
        select(pasted)
        commit("paste")
      },
      insertImage: (url, width, height, at) => {
        const b = body()
        if (!b) return
        // As big as fits in half the design, where it was dropped, or
        // centred: an image component, so its crop and look are fields.
        const { width: W, height: H, brand: br } = live.current
        const k = Math.min(1, (W * 0.5) / width, (H * 0.5) / height)
        const w = Math.round(width * k)
        const h = Math.round(height * k)
        const kind = componentKind("image")!
        const markup = componentMarkup(kind, newComponentId(b.innerHTML), cleanProps(kind, { src: url, fit: "contain" }, br), br, { width: W, height: H }, { x: (at?.x ?? W / 2) - w / 2, y: (at?.y ?? H / 2) - h / 2, width: w, height: h })
        place(b, markup, "add an image")
      },
      componentOf: (path) => {
        const e = componentAt(el(path))
        if (!e) return null
        const [found] = findComponents(e.outerHTML)
        return found ? { id: found.id, kind: found.kind, props: found.props } : null
      },
      updateComponent: (path, props) => {
        const picked = el(path)
        const e = componentAt(picked)
        const b = body()
        if (!e || !b) return
        const part = picked !== e ? picked?.getAttribute("data-part") : null
        const id = e.getAttribute("data-id") ?? ""
        const { width: W, height: H, brand: br } = live.current
        const next = updateComponent(e.outerHTML, id, props, br, { width: W, height: H })
        const tmp = b.ownerDocument.createElement("div")
        tmp.innerHTML = cleanHtml(next)
        const n = tmp.firstElementChild as HTMLElement | null
        if (!n) return
        e.replaceWith(n)
        // The part that was picked stays picked, if it's still there.
        select((part && (n.querySelector(`[data-part="${part}"]`) as HTMLElement | null)) || n)
        commit("change a component")
      },
      insertComponent: (kind) => {
        const b = body()
        const k = componentKind(kind)
        if (!b || !k) return
        const { width: W, height: H, brand: br } = live.current
        place(b, componentMarkup(k, newComponentId(b.innerHTML), cleanProps(k, {}, br), br, { width: W, height: H }, k.place(W, H)), `add ${k.label.toLowerCase()}`)
      },
      // The board's background: the element that covers the whole board,
      // if there is one (designs often have one), else the page.
      backgroundOf: () => {
        const b = body()
        if (!b) return ""
        const cover = backdrop(b, live.current.width, live.current.height)
        return getComputedStyle(cover ?? b).backgroundColor
      },
      setBackground: (color) => {
        const b = body()
        if (!b) return
        const cover = backdrop(b, live.current.width, live.current.height)
        if (cover) {
          cover.style.background = color
          commit("change the background")
        } else {
          const css = `${shown.current.css.replace(/\n?\/\* eyeoh background \*\/[^\n]*/g, "")}\n/* eyeoh background */ html,body{background:${color}}`
          shown.current.css = css
          const style = b.ownerDocument.querySelector("style[data-design-css]")
          if (style) style.textContent = safeCss(css)
          live.current.onChange({ css }, "change the background")
        }
      },
    }
    onEditor(editor)
    return () => onEditor(null)
  }, [ready, active])

  // Not active, the canvas asks what a press is on: an element that moves
  // on its own (picked, and the press carries on as its drag), or null: the
  // page, or a backdrop (something covering the whole design, such as a
  // thumbnail's picture), and the press moves the board as a whole.
  useEffect(() => {
    if (!onPicker) return
    onPicker((clientX, clientY) => {
      const f = frame.current
      const d = f?.contentDocument
      if (!f || !d || live.current.active) return null
      const r = f.getBoundingClientRect()
      const k = live.current.scale || 1
      const x = (clientX - r.left) / k
      const y = (clientY - r.top) / k
      const el = pressedOn(d.elementFromPoint(x, y), d)
      if (!el || isBackdrop(el, live.current.width, live.current.height)) return null
      const path = pathOf(el, d.body)
      if (!path) return null
      pending.current = { path, x, y }
      return path
    })
    return () => onPicker(null)
  }, [onPicker])

  // Pointer, keyboard and drop handling inside the design.
  useEffect(() => {
    const d = frame.current?.contentDocument
    if (!ready || !d || !active) return
    // What a press is on: a component's part, or the component, or the element.
    const target = (e: Event): HTMLElement | null => pressedOn(e.target, d)
    let drag: { el: HTMLElement; x0: number; y0: number; from: { x: number; y: number }; rect: DOMRect; others: DOMRect[]; moved: boolean } | null = null
    let shape: { el: HTMLElement; x0: number; y0: number } | null = null
    const editing = () => d.querySelector("[data-eyeoh-editing]") as HTMLElement | null
    const startEditing = (el: HTMLElement) => {
      el.setAttribute("contenteditable", "true")
      el.setAttribute("data-eyeoh-editing", "")
      el.setAttribute("spellcheck", "false")
      el.focus()
      const range = d.createRange()
      range.selectNodeContents(el)
      d.getSelection()?.removeAllRanges()
      d.getSelection()?.addRange(range)
    }
    const stopEditing = (save: boolean) => {
      const el = editing()
      if (!el) return
      el.removeAttribute("contenteditable")
      el.removeAttribute("data-eyeoh-editing")
      el.removeAttribute("spellcheck")
      // A text box left empty goes away.
      if (!(el.textContent ?? "").trim() && el.children.length === 0) {
        el.remove()
        live.current.onSelect(null)
      }
      if (save) commit("edit text")
    }
    const onDown = (e: PointerEvent) => {
      const el = target(e)
      if (editing() && el && el.closest("[data-eyeoh-editing]")) return // placing the caret
      stopEditing(true)
      const { tool: t, width: W, height: H } = live.current
      if (t === "text") {
        // A text box where the click was, in the colour of what's under it.
        e.preventDefault()
        const under = d.elementFromPoint(e.clientX, e.clientY) ?? d.body
        const color = getComputedStyle(under).color || "#121212"
        const size = Math.max(16, Math.round(Math.min(W, H) / 12))
        const p = d.createElement("p")
        p.textContent = "Text"
        p.setAttribute("style", `position:absolute;left:${Math.round(e.clientX)}px;top:${Math.round(e.clientY - size * 0.6)}px;margin:0;font:600 ${size}px "Inter",sans-serif;color:${color};white-space:pre-wrap`)
        d.body.appendChild(p)
        select(p)
        startEditing(p)
        live.current.onToolDone()
        return
      }
      if (t === "shape") {
        e.preventDefault()
        const div = d.createElement("div")
        div.setAttribute("style", `position:absolute;left:${Math.round(e.clientX)}px;top:${Math.round(e.clientY)}px;width:0;height:0;background:#f2b33d`)
        d.body.appendChild(div)
        shape = { el: div, x0: e.clientX, y0: e.clientY }
        return
      }
      if (!el) return select(null)
      select(el)
      // A backdrop (it covers the whole design) is picked for its fields,
      // never dragged off the board.
      if (isBackdrop(el, live.current.width, live.current.height)) return
      // What a move can snap to: the other elements, outside this one.
      const others = Array.from(d.body.querySelectorAll("*"))
        .filter((o) => o !== el && !o.contains(el) && !el.contains(o))
        .slice(0, 200)
        .map((o) => o.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
      drag = { el, x0: e.clientX, y0: e.clientY, from: offsetOf(el), rect: el.getBoundingClientRect(), others, moved: false }
      e.preventDefault()
    }
    const onMove = (e: PointerEvent) => {
      if (shape) {
        const x = Math.min(shape.x0, e.clientX)
        const y = Math.min(shape.y0, e.clientY)
        Object.assign(shape.el.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, width: `${Math.round(Math.abs(e.clientX - shape.x0))}px`, height: `${Math.round(Math.abs(e.clientY - shape.y0))}px` })
        return
      }
      if (!drag) {
        const el = target(e)
        setHover(el ? pathOf(el, d.body) : null)
        return
      }
      let dx = e.clientX - drag.x0
      let dy = e.clientY - drag.y0
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true
      if (!drag.moved) return
      const snapped = e.altKey ? { dx, dy, x: [], y: [] } : snap(drag.rect, dx, dy, drag.others, live.current.width, live.current.height, SNAP_PX / live.current.scale)
      dx = snapped.dx
      dy = snapped.dy
      setGuides({ x: snapped.x, y: snapped.y })
      moveTo(drag.el, drag.from.x + dx, drag.from.y + dy)
    }
    const onUp = () => {
      if (shape) {
        const s = shape
        shape = null
        // A click, not a drag: a shape of a good size, centred there.
        if (s.el.offsetWidth < 8 || s.el.offsetHeight < 8) {
          const w = Math.round(live.current.width / 5)
          const h = Math.round(live.current.height / 5)
          Object.assign(s.el.style, { left: `${Math.round(s.x0 - w / 2)}px`, top: `${Math.round(s.y0 - h / 2)}px`, width: `${w}px`, height: `${h}px` })
        }
        select(s.el)
        commit("add a shape")
        live.current.onToolDone()
        return
      }
      if (drag?.moved) commit("move")
      drag = null
      setGuides({ x: [], y: [] })
    }
    const onDouble = (e: MouseEvent) => {
      const el = target(e)
      if (el && el.tagName !== "EYEOH-COMPONENT" && isText(el) && live.current.tool === "select") startEditing(el)
    }
    const onKey = (e: KeyboardEvent) => {
      if (editing()) {
        if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
          e.preventDefault()
          stopEditing(true)
        }
        return
      }
      // The app's own shortcuts (undo, redo, duplicate, copy, paste, delete,
      // nudge, escape) work the same with the design focused: hand them on.
      const mod = e.metaKey || e.ctrlKey
      if ((mod && ["z", "y", "d", "c", "v"].includes(e.key.toLowerCase())) || ["Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Escape"].includes(e.key)) {
        e.preventDefault()
        window.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey }))
      }
    }
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault()
    }
    const onDrop = (e: DragEvent) => {
      const file = e.dataTransfer?.files[0]
      if (!file || !live.current.onDropImage) return
      e.preventDefault()
      live.current.onDropImage(file, { x: e.clientX, y: e.clientY })
    }
    const onLeave = () => setHover(null)
    const listeners: Array<[string, (e: never) => void]> = [
      ["pointerdown", onDown],
      ["pointermove", onMove],
      ["pointerup", onUp],
      ["dblclick", onDouble],
      ["keydown", onKey],
      ["dragover", onDragOver],
      ["drop", onDrop],
      ["pointerleave", onLeave],
    ]
    for (const [type, fn] of listeners) d.addEventListener(type, fn as EventListener)
    const onWheelIn = (e: WheelEvent) => {
      const f = frame.current
      if (!f || !live.current.onWheel) return
      e.preventDefault()
      const r = f.getBoundingClientRect()
      const k = live.current.scale
      live.current.onWheel({ deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, metaKey: e.metaKey, clientX: r.left + e.clientX * k, clientY: r.top + e.clientY * k })
    }
    d.addEventListener("wheel", onWheelIn, { passive: false })
    // An element picked a moment ago, its board not yet active: the same
    // press carries on, as a drag of it.
    const p = pending.current
    pending.current = null
    if (p) {
      const el = byPath(d.body, p.path)
      if (el) onDown({ target: el, clientX: p.x, clientY: p.y, button: 0, preventDefault: () => {} } as unknown as PointerEvent)
    }
    return () => {
      stopEditing(true)
      d.removeEventListener("wheel", onWheelIn)
      for (const [type, fn] of listeners) d.removeEventListener(type, fn as EventListener)
      setHover(null)
    }
  }, [ready, active])

  // The design's cursor follows the tool.
  useEffect(() => {
    const d = frame.current?.contentDocument
    if (!ready || !d) return
    d.documentElement.style.cursor = active && tool === "text" ? "text" : active && tool === "shape" ? "crosshair" : ""
  }, [ready, active, tool])

  // The outlines follow their elements every frame while the board is
  // selected: moving, editing and the AI all change where they are.
  useEffect(() => {
    if (!ready || !active) {
      setBox({ sel: null, hover: null })
      return
    }
    let frameId = 0
    let last = ""
    const tick = () => {
      const b = body()
      const sel = b && selected ? (byPath(b, selected)?.getBoundingClientRect() ?? null) : null
      const hov = b && hover && hover !== selected ? (byPath(b, hover)?.getBoundingClientRect() ?? null) : null
      const key = JSON.stringify([sel, hov])
      if (key !== last) {
        last = key
        setBox({ sel, hover: hov })
      }
      frameId = requestAnimationFrame(tick)
    }
    frameId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frameId)
  }, [ready, active, selected, hover])

  // Resizing from a handle, in the app's own document (the handles sit over
  // the design): width and height in design pixels, and for the top and
  // left handles a move, so the opposite edge stays put. Corners keep an
  // image's shape, or anything's with shift.
  const resize = (handle: Handle) => (e: React.PointerEvent) => {
    const b = body()
    const el = b && selected ? byPath(b, selected) : null
    if (!el) return
    e.preventDefault()
    e.stopPropagation()
    const target = e.currentTarget as HTMLElement
    try {
      target.setPointerCapture(e.pointerId)
    } catch {
      // not a pointer the browser knows: the moves come to the handle anyway
    }
    const r = el.getBoundingClientRect()
    const from = offsetOf(el)
    const x0 = e.clientX
    const y0 = e.clientY
    const keepShape = el.tagName === "IMG"
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - x0) / scale
      const dy = (ev.clientY - y0) / scale
      let w = r.width + (handle.includes("e") ? dx : handle.includes("w") ? -dx : 0)
      let h = r.height + (handle.includes("s") ? dy : handle.includes("n") ? -dy : 0)
      if (handle.length === 2 && (keepShape || ev.shiftKey)) h = (w * r.height) / r.width
      w = Math.max(8, w)
      h = Math.max(8, h)
      el.style.width = `${Math.round(w)}px`
      if (handle !== "e" && handle !== "w") el.style.height = `${Math.round(h)}px`
      moveTo(el, from.x + (handle.includes("w") ? r.width - w : 0), from.y + (handle.includes("n") ? r.height - h : 0))
    }
    const up = () => {
      target.removeEventListener("pointermove", move)
      target.removeEventListener("pointerup", up)
      commit("resize")
    }
    target.addEventListener("pointermove", move)
    target.addEventListener("pointerup", up)
  }

  const at = (r: DOMRect) => ({ left: r.left * scale, top: r.top * scale, width: r.width * scale, height: r.height * scale })
  const handlePos: Record<Handle, [number, number, string]> = { nw: [0, 0, "nwse-resize"], n: [0.5, 0, "ns-resize"], ne: [1, 0, "nesw-resize"], e: [1, 0.5, "ew-resize"], se: [1, 1, "nwse-resize"], s: [0.5, 1, "ns-resize"], sw: [0, 1, "nesw-resize"], w: [0, 0.5, "ew-resize"] }

  return (
    <>
      <iframe
        ref={frame}
        title={design.name}
        sandbox="allow-same-origin"
        srcDoc={doc}
        onLoad={() => setReady(true)}
        tabIndex={active ? 0 : -1}
        className={`absolute top-0 left-0 origin-top-left border-0 ${active ? "" : "pointer-events-none"}`}
        style={{ width: design.width, height: design.height, transform: `scale(${scale})`, colorScheme: "normal" }}
      />
      {box.hover && <div data-outline="hover" className="pointer-events-none absolute outline-1 outline-sulfur/60 outline-dashed" style={at(box.hover)} />}
      {guides.x.map((x) => (
        <div key={`x${x}`} data-guide="x" className="pointer-events-none absolute top-0 bottom-0 w-px bg-sulfur" style={{ left: x * scale }} />
      ))}
      {guides.y.map((y) => (
        <div key={`y${y}`} data-guide="y" className="pointer-events-none absolute right-0 left-0 h-px bg-sulfur" style={{ top: y * scale }} />
      ))}
      {box.sel && (
        <div data-outline="sel" className="pointer-events-none absolute outline-[1.5px] outline-sulfur outline-solid" style={at(box.sel)}>
          {tool === "select" &&
            HANDLES.map((h) => (
              <div
                key={h}
                data-handle={h}
                onPointerDown={resize(h)}
                className="pointer-events-auto absolute size-[9px] -translate-x-1/2 -translate-y-1/2 rounded-[2px] border-[1.5px] border-sulfur bg-white"
                style={{ left: `${handlePos[h][0] * 100}%`, top: `${handlePos[h][1] * 100}%`, cursor: handlePos[h][2] }}
              />
            ))}
        </div>
      )}
    </>
  )
}

// backdrop is the element that covers the whole board, if one does: where a
// design keeps its background.
function backdrop(body: HTMLElement, width: number, height: number): HTMLElement | null {
  for (const el of Array.from(body.children)) {
    const r = el.getBoundingClientRect()
    if (r.left <= 1 && r.top <= 1 && r.width >= width - 2 && r.height >= height - 2) return el as HTMLElement
  }
  return null
}
