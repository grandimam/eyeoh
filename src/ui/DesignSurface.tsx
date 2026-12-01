// DesignSurface: a design board on the canvas, drawn the way export draws it
// and, while its board is selected, edited by hand. The design is written
// once into an iframe sandboxed with scripts off (same origin, so eyeoh can
// reach its elements and it can load the bundled fonts); later changes patch
// that document in place, so nothing flashes. Click an element to select it,
// drag to move it, double-click text to edit it, arrows nudge, ⌫ deletes,
// and an image dropped on it is placed where it lands. Each finished edit
// saves the design's HTML as one change.
import { useEffect, useMemo, useRef, useState } from "react"
import { cleanHtml, layerDocument, safeCss } from "../shared/layer-doc"
import type { DesignBoard } from "../shared/project"
import { byPath, isText, moveTo, offsetOf, pathOf, serialize, type StyleProp } from "./design-dom"
import { CANVAS_FONTS } from "./HtmlFrame"

// DesignEditor is what the rest of the app can do to the design being
// edited: the properties panel and the keyboard use it.
export interface DesignEditor {
  styleOf(path: string): Record<StyleProp, string> | null
  setStyle(path: string, prop: StyleProp, value: string, label: string): void
  remove(path: string): void
  nudge(path: string, dx: number, dy: number): void
  insertImage(url: string, width: number, height: number, at?: { x: number; y: number }): void
}

interface Props {
  design: DesignBoard
  scale: number
  active: boolean // its board is selected: it can be edited
  selected: string | null // the selected element's path
  onSelect: (path: string | null) => void
  onChange: (html: string, label: string) => void
  onEditor: (editor: DesignEditor | null) => void
  onDropImage?: (file: File, at: { x: number; y: number }) => void
}

export function DesignSurface({ design, scale, active, selected, onSelect, onChange, onEditor, onDropImage }: Props) {
  const frame = useRef<HTMLIFrameElement | null>(null)
  const [ready, setReady] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const [box, setBox] = useState<{ sel: DOMRect | null; hover: DOMRect | null }>({ sel: null, hover: null })
  // The HTML the document has now, as last written or saved by us.
  const shown = useRef({ html: design.html, css: design.css, width: design.width, height: design.height })
  const props = useRef({ onSelect, onChange, onDropImage, selected, active })
  props.current = { onSelect, onChange, onDropImage, selected, active }

  // The document is written once per board; changes are patched in below.
  const doc = useMemo(() => layerDocument(design.html, design.css, design.width, design.height, false, CANVAS_FONTS), [design.id])

  const body = () => frame.current?.contentDocument?.body ?? null
  const commit = (label: string) => {
    const b = body()
    if (!b) return
    const html = serialize(b)
    if (html === shown.current.html) return
    shown.current.html = html
    props.current.onChange(html, label)
  }

  // Changes from elsewhere (the AI, undo): patch the document.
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

  // The editor, for the properties panel and the keyboard.
  useEffect(() => {
    if (!ready || !active) return onEditor(null)
    const editor: DesignEditor = {
      styleOf: (path) => {
        const b = body()
        const el = b && byPath(b, path)
        if (!el) return null
        const cs = el.ownerDocument.defaultView!.getComputedStyle(el)
        return { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, color: cs.color, backgroundColor: cs.backgroundColor, textAlign: cs.textAlign, letterSpacing: cs.letterSpacing, lineHeight: cs.lineHeight, opacity: cs.opacity }
      },
      setStyle: (path, prop, value, label) => {
        const b = body()
        const el = b && byPath(b, path)
        if (!el) return
        el.style[prop] = value
        commit(label)
      },
      remove: (path) => {
        const b = body()
        const el = b && byPath(b, path)
        if (!el) return
        el.remove()
        props.current.onSelect(null)
        commit("delete an element")
      },
      nudge: (path, dx, dy) => {
        const b = body()
        const el = b && byPath(b, path)
        if (!el) return
        const o = offsetOf(el)
        moveTo(el, o.x + dx, o.y + dy)
        commit("nudge")
      },
      insertImage: (url, width, height, at) => {
        const b = body()
        if (!b) return
        // As big as fits in half the design, where it was dropped, or centred.
        const k = Math.min(1, (design.width * 0.5) / width, (design.height * 0.5) / height)
        const w = Math.round(width * k)
        const h = Math.round(height * k)
        const img = b.ownerDocument.createElement("img")
        img.setAttribute("src", url)
        img.setAttribute("alt", "")
        img.setAttribute("style", `position:absolute;left:${Math.round((at?.x ?? design.width / 2) - w / 2)}px;top:${Math.round((at?.y ?? design.height / 2) - h / 2)}px;width:${w}px;height:${h}px;object-fit:contain`)
        b.appendChild(img)
        commit("add an image")
        props.current.onSelect(pathOf(img, b))
      },
    }
    onEditor(editor)
    return () => onEditor(null)
  }, [ready, active, design.width, design.height])

  // Pointer, keyboard and drop handling inside the design.
  useEffect(() => {
    const d = frame.current?.contentDocument
    if (!ready || !d || !active) return
    const target = (e: Event): HTMLElement | null => {
      const t = e.target as HTMLElement | null
      return t && t !== d.body && t !== d.documentElement && t.nodeType === 1 ? t : null
    }
    let drag: { el: HTMLElement; x0: number; y0: number; from: { x: number; y: number }; moved: boolean } | null = null
    const editing = () => d.querySelector("[data-eyeoh-editing]") as HTMLElement | null
    const stopEditing = (save: boolean) => {
      const el = editing()
      if (!el) return
      el.removeAttribute("contenteditable")
      el.removeAttribute("data-eyeoh-editing")
      el.removeAttribute("spellcheck")
      if (save) commit("edit text")
    }
    const onDown = (e: PointerEvent) => {
      const el = target(e)
      if (editing() && el && el.closest("[data-eyeoh-editing]")) return // placing the caret
      stopEditing(true)
      if (!el) return props.current.onSelect(null)
      props.current.onSelect(pathOf(el, d.body))
      drag = { el, x0: e.clientX, y0: e.clientY, from: offsetOf(el), moved: false }
      e.preventDefault()
    }
    const onMove = (e: PointerEvent) => {
      if (!drag) {
        const el = target(e)
        setHover(el ? pathOf(el, d.body) : null)
        return
      }
      const dx = e.clientX - drag.x0
      const dy = e.clientY - drag.y0
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true
      if (drag.moved) moveTo(drag.el, drag.from.x + dx, drag.from.y + dy)
    }
    const onUp = () => {
      if (drag?.moved) commit("move")
      drag = null
    }
    const onDouble = (e: MouseEvent) => {
      const el = target(e)
      if (!el || !isText(el)) return
      el.setAttribute("contenteditable", "true")
      el.setAttribute("data-eyeoh-editing", "")
      el.setAttribute("spellcheck", "false")
      el.focus()
      const range = d.createRange()
      range.selectNodeContents(el)
      d.getSelection()?.removeAllRanges()
      d.getSelection()?.addRange(range)
    }
    const onKey = (e: KeyboardEvent) => {
      if (editing()) {
        if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
          e.preventDefault()
          stopEditing(true)
        }
        return
      }
      const path = props.current.selected
      const el = path ? byPath(d.body, path) : null
      if ((e.metaKey || e.ctrlKey) && ["z", "y", "d"].includes(e.key.toLowerCase())) {
        // Undo, redo and duplicate are the app's: hand them to the window.
        e.preventDefault()
        window.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }))
        return
      }
      if (!el) return
      const step = e.shiftKey ? 10 : 1
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
      if (arrows[e.key]) {
        e.preventDefault()
        const o = offsetOf(el)
        moveTo(el, o.x + arrows[e.key]![0], o.y + arrows[e.key]![1])
        commit("nudge")
      } else if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault()
        el.remove()
        props.current.onSelect(null)
        commit("delete an element")
      } else if (e.key === "Escape") {
        props.current.onSelect(null)
      }
    }
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault()
    }
    const onDrop = (e: DragEvent) => {
      const file = e.dataTransfer?.files[0]
      if (!file || !props.current.onDropImage) return
      e.preventDefault()
      props.current.onDropImage(file, { x: e.clientX, y: e.clientY })
    }
    const onLeave = () => setHover(null)
    d.addEventListener("pointerdown", onDown)
    d.addEventListener("pointermove", onMove)
    d.addEventListener("pointerup", onUp)
    d.addEventListener("dblclick", onDouble)
    d.addEventListener("keydown", onKey)
    d.addEventListener("dragover", onDragOver)
    d.addEventListener("drop", onDrop)
    d.addEventListener("pointerleave", onLeave)
    return () => {
      stopEditing(true)
      d.removeEventListener("pointerdown", onDown)
      d.removeEventListener("pointermove", onMove)
      d.removeEventListener("pointerup", onUp)
      d.removeEventListener("dblclick", onDouble)
      d.removeEventListener("keydown", onKey)
      d.removeEventListener("dragover", onDragOver)
      d.removeEventListener("drop", onDrop)
      d.removeEventListener("pointerleave", onLeave)
      setHover(null)
    }
  }, [ready, active])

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

  const outline = (r: DOMRect, kind: "sel" | "hover") => (
    <div
      data-outline={kind}
      className={`pointer-events-none absolute ${kind === "sel" ? "outline-[1.5px] outline-sulfur outline-solid" : "outline-1 outline-sulfur/60 outline-dashed"}`}
      style={{ left: r.left * scale, top: r.top * scale, width: r.width * scale, height: r.height * scale }}
    />
  )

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
      {box.hover && outline(box.hover, "hover")}
      {box.sel && outline(box.sel, "sel")}
    </>
  )
}
