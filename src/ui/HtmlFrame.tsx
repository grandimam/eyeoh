import { useMemo, type CSSProperties } from "react"
import { DESIGN_FONTS, fontFaces } from "../shared/fonts"
import { layerDocument } from "../shared/layer-doc"

// The bundled design fonts, loaded from the app as a design needs them.
export const CANVAS_FONTS = fontFaces(DESIGN_FONTS, (f) => `/fonts/${f.file}`)

interface HtmlFrameProps {
  html: string
  css: string
  width: number // the size it's laid out at, as export draws it
  height: number
  transparent: boolean // a layer over video, rather than a design
  title: string
  style?: CSSProperties // to scale it
}

// HtmlFrame shows a layer the way export draws it: laid out at its own size,
// in an iframe sandboxed with scripts off and no navigation, so HTML the AI
// wrote can only be looked at. Same origin, so it can load the bundled fonts.
export function HtmlFrame({ html, css, width, height, transparent, title, style }: HtmlFrameProps) {
  const doc = useMemo(() => layerDocument(html, css, width, height, transparent, CANVAS_FONTS), [html, css, width, height, transparent])
  return <iframe title={title} sandbox="allow-same-origin" srcDoc={doc} tabIndex={-1} className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-transparent" style={{ width, height, colorScheme: "normal", ...style }} />
}
