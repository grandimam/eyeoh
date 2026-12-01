import { useMemo, type CSSProperties } from "react"
import { layerDocument } from "../shared/layer-doc"

interface HtmlFrameProps {
  html: string
  css: string
  width: number // the size it's laid out at, as export draws it
  height: number
  transparent: boolean // a layer over video, rather than a design
  title: string
  style?: CSSProperties // to scale it
}

// HtmlFrame shows a layer or a design the way export draws it: laid out at
// its own size, in an iframe sandboxed with no permissions (no scripts, no
// same origin, no navigation), so HTML the AI wrote can only be looked at.
export function HtmlFrame({ html, css, width, height, transparent, title, style }: HtmlFrameProps) {
  const doc = useMemo(() => layerDocument(html, css, width, height, transparent), [html, css, width, height, transparent])
  return <iframe title={title} sandbox="" srcDoc={doc} tabIndex={-1} className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-transparent" style={{ width, height, colorScheme: "normal", ...style }} />
}
