import { useEffect, useMemo, useRef, useState } from "react"
import { cleanHtml, layerDocument, safeCss } from "../shared/layer-doc"
import type { DesignBoard } from "../shared/project"
import { CANVAS_FONTS } from "./HtmlFrame"

// DesignView: a design board on the canvas, drawn the way export draws it,
// to look at (jove makes every change; nothing here edits). The design is
// written once into an iframe sandboxed with scripts off (same origin, so it
// can load the bundled fonts); later changes (jove's, as it works, or an
// undo) patch that document in place, so nothing flashes. It takes no
// pointer: a press on it is a press on its board.
export function DesignView({ design, scale }: { design: DesignBoard; scale: number }) {
  const frame = useRef<HTMLIFrameElement | null>(null)
  const [ready, setReady] = useState(false)
  // The design as the document has it now.
  const shown = useRef({ html: design.html, css: design.css, width: design.width, height: design.height })

  // The document is written once per board; changes are patched in below.
  const doc = useMemo(() => layerDocument(design.html, design.css, design.width, design.height, false, CANVAS_FONTS), [design.id]) // eslint-disable-line react-hooks/exhaustive-deps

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

  return (
    <iframe
      ref={frame}
      title={design.name}
      sandbox="allow-same-origin"
      srcDoc={doc}
      onLoad={() => setReady(true)}
      tabIndex={-1}
      className="pointer-events-none absolute top-0 left-0 origin-top-left border-0"
      style={{ width: design.width, height: design.height, transform: `scale(${scale})`, colorScheme: "normal" }}
    />
  )
}
