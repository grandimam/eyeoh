import { Clapperboard, Film, Hand, Image as ImageIcon, Loader2, MessageCircle, MousePointer, Sparkles, type LucideIcon, Moon, Sun } from "lucide-react"
import { StatusIcon } from "@/components/icons"
import { KIND_LABELS, STATUS_ICON, STATUS_TITLES } from "@/lib/pieces"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject, type ComponentProps, type ReactNode  } from "react"
import { createPortal } from "react-dom"
import { cameraAt, type CameraSetup } from "../shared/camera"
import { captionAt, captionLines, type CaptionLine } from "../shared/captions"
import type { Word } from "../shared/media-index"
import { boardDurationMs, freeSpot, type At, type Clip, type DesignBoard, type Layer, type Output, type Overlay, type Page, type Piece, type PieceKind, type Sound } from "../shared/project"
import { captionFontReady, drawCaption } from "./caption-draw"
import { DesignView } from "./DesignView"
import { HtmlFrame } from "./HtmlFrame"
import type { Theme } from "./theme"
import { strengthAt, type AppliedEffect } from "../shared/library"
import { previewFilter, previewFlip } from "../shared/css-filter"
import { PlayerControls, type Playback } from "./PlayerControls"
import { ASSET_MIME, type DraggedAsset } from "./drag"
import { aspectLabel, formatTimecode } from "./format"
import { Mark } from "./Mark"
import { CutPlayer } from "./player"
import { stem, type Board } from "./types"

interface CanvasProps {
  chromeInset?: boolean // the traffic lights are at the canvas's top left
  exportButton?: ReactNode // Export, for the selected board: the top bar's right end
  onHome?: () => void // back to all the projects
  theme: Theme
  onTheme: (theme: Theme) => void
  toolbarSlot?: HTMLElement | null // where the canvas's tools go: the page's tab row
  playback: Playback | null // the selected video's controls, drawn on it
  boards: Board[] // the ones on the page
  designs: DesignBoard[]
  pages: Page[]
  page: string | null
  onPage: (id: string) => void
  onPageAction: (what: "new" | "rename" | "remove" | "move", a?: string, b?: string) => void
  designExport: { id: string; at: number } | null
  selected: string | null
  onSelect: (id: string) => void
  onDeselect: () => void // a click on empty canvas
  onMoveBoard: (boardId: string, x: number, y: number) => Promise<void>
  tool: Tool
  onTool: (tool: Tool) => void
  onDropFiles?: (files: File[], at?: At) => void // from Finder: imported
  onDropAsset?: (asset: DraggedAsset, at: At) => void // from Files: a board of it, there
  options: Record<string, { index: number; total: number }> // designs that are one of a task's options
  fileUrls: Record<string, string> // the folder's files, by path
  recordingsBySource: Record<string, { proxy: string; words: Word[] }>
  onKeep: (id: string) => void
  onPlayer: (id: string, player: CutPlayer | null) => void
  onPoint?: (boardId: string, p: StagePoint) => void // Point and ask, on a video
  onPointDesign?: (designId: string, p: DesignPoint) => void // Point and ask, on a design: what's under the pointer
  onPlaybackError: (id: string) => void
  pieces?: CanvasPieces
}

// CanvasPieces: the project's pieces, as the canvas shows them: a board's
// state on its label, and the pieces with nothing made yet as empty frames
// where they'll be made.
export interface CanvasPieces {
  byBoard: Record<string, Piece> // by the board's id (a video's cut, a design's)
  planned: Piece[] // nothing made yet (or being made now)
  making: string | null // the piece jove is making now
  cantMake: string | null // why Make can't run now (jove busy, the AI not set up)
  onOpen: (p: Piece) => void // its sheet: its brief and state
  onMake: (p: Piece) => void
  onApprove: (p: Piece) => void // in review: done
}

// A planned piece's frame: the size of what it'll be.
const PLANNED_SIZE: Record<PieceKind, { width: number; height: number }> = {
  video: { width: 1920, height: 1080 },
  short: { width: 1080, height: 1920 },
  thumbnail: { width: 1280, height: 720 },
  design: { width: 1080, height: 1080 },
}

// The canvas: a page's boards, each where it was put, on a surface that pans
// and zooms, as in Figma. A click selects a whole board (drag it to move
// it).
export type Tool = "select" | "hand" | "point"

// DesignPoint: what was pointed at in a design (Point and ask): an element,
// by its path (child indexes from <body>) and its HTML, and what to call it;
// or the design as a whole.
export interface DesignPoint {
  element: { path: string; html: string } | null
  label: string
  client: { x: number; y: number }
}

// designPoint finds what's at a spot of a design's document (in its own
// pixels): the element there, how to reach it, and its words.
export function designPoint(doc: Document | null, x: number, y: number, client: { x: number; y: number }): DesignPoint {
  const hit = doc?.elementFromPoint(x, y) ?? null
  if (!doc || !hit || hit === doc.body || hit === doc.documentElement) return { element: null, label: "the design", client }
  const path: number[] = []
  for (let el: Element | null = hit; el && el !== doc.body; el = el.parentElement) {
    const parent: Element | null = el.parentElement
    if (!parent) break
    path.unshift([...parent.children].indexOf(el))
  }
  const words = (hit.textContent ?? "").trim().replace(/\s+/g, " ")
  const tag = hit.tagName.toLowerCase()
  const label = words ? `“${words.slice(0, 40)}${words.length > 40 ? "…" : ""}”` : tag === "img" ? "the picture" : "this shape"
  return { element: { path: path.join("."), html: hit.outerHTML.slice(0, 4000) }, label, client }
}

// A spot pointed at on a video's stage (Point and ask): on the output frame
// (a box, if dragged), the same spot on the recording when it's on the
// picture, what's drawn there, and where on screen.
export interface StagePoint {
  frame: { x: number; y: number; w?: number; h?: number }
  recording: { x: number; y: number } | null
  hit: { kind: "picture" | "layer" | "overlay" | "captions"; id?: string; text?: string; element?: string }
  client: { x: number; y: number }
}

// View: where the canvas's origin is on screen, and the zoom.
type View = { x: number; y: number; k: number }

// Item: a board as the canvas places it. id is what selects it (a video's
// board in the window, a design's id); boardId the project's, to move it.
interface Item {
  id: string
  boardId: string | null
  kind: "video" | "design"
  at: At
  width: number
  height: number
}
// Placed: anything with a place on the canvas (a board, a planned piece's frame).
type Placed = { at: At; width: number; height: number }

const MIN_ZOOM = 0.02
const MAX_ZOOM = 4
const zoomIn = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))

// The room the panels leave the boards, for fitting them: clear of the
// toolbar (and the layers beside it, with a design selected) on the left,
// and the ask bar below.

type WheelLike = { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; metaKey: boolean; clientX: number; clientY: number }

export function CanvasView({ chromeInset, exportButton, onHome, onPointDesign, theme, onTheme, playback, boards, designs, pages, page, onPage, onPageAction, designExport, selected, onSelect, onDeselect, onMoveBoard, tool, onTool, onDropFiles, onDropAsset, options, onKeep, fileUrls, recordingsBySource, onPlayer, onPlaybackError, onPoint, toolbarSlot, pieces }: CanvasProps) {
  const [dropping, setDropping] = useState(false)
  const [area, setArea] = useState({ width: 0, height: 0 })
  const viewport = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const ro = new ResizeObserver(() => setArea({ width: el.clientWidth, height: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // A view for each page, kept while the window is open.
  const [views, setViews] = useState<Record<string, View>>({})
  const pageKey = page ?? "-"
  const view = views[pageKey] ?? null
  const setView = useCallback((next: View | ((v: View) => View)) => setViews((vs) => ({ ...vs, [pageKey]: typeof next === "function" ? next(vs[pageKey] ?? { x: 0, y: 0, k: 1 }) : next })), [pageKey])
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null)
  const [panning, setPanning] = useState(false)

  const selectedVideo = boards.find((b) => b.id === selected && b.cut)?.cut ?? null
  const selectedDesign = designs.find((d) => d.id === selected) ?? null
  const movable = selectedVideo ? { id: selectedVideo.id, name: selectedVideo.name } : selectedDesign ? { id: selectedDesign.id, name: selectedDesign.name } : null

  // Every board, placed: where it was put, or (a video still importing, say)
  // the next free spot.
  const items = useMemo<Item[]>(() => {
    const all = [
      ...boards.map((b) => ({ id: b.id, boardId: b.cut?.id ?? null, kind: "video" as const, at: b.cut?.at, width: b.cut?.output.width || b.info?.width || 1920, height: b.cut?.output.height || b.info?.height || 1080 })),
      ...designs.map((d) => ({ id: d.id, boardId: d.id, kind: "design" as const, at: d.at, width: d.width, height: d.height })),
    ]
    const placed = all.flatMap((i) => (i.at ? [{ at: i.at, width: i.width, height: i.height }] : []))
    return all.map((i) => {
      if (i.at) return { ...i, at: i.at }
      const at = freeSpot(placed, i.width, i.height)
      placed.push({ at, width: i.width, height: i.height })
      return { ...i, at }
    })
  }, [boards, designs])
  // The planned pieces' frames, after the boards: where the boards jove
  // makes for them go.
  const planned = pieces?.planned
  const frames = useMemo(() => {
    const placed = items.map((i) => ({ at: i.at, width: i.width, height: i.height }))
    return (planned ?? []).map((p) => {
      const size = PLANNED_SIZE[p.kind]
      const at = freeSpot(placed, size.width, size.height)
      placed.push({ at, ...size })
      return { piece: p, at, ...size }
    })
  }, [items, planned])
  const everything = useMemo<Placed[]>(() => [...items, ...frames], [items, frames])
  const live = useRef({ items, view, selected, everything })
  live.current = { items, view, selected, everything }

  // (Below, room for the ask bar and its suggestions.)
  const inset = { left: 72, right: 32, top: 28, bottom: 36 }
  const room = { width: Math.max(80, area.width - inset.left - inset.right), height: Math.max(80, area.height - inset.top - inset.bottom) }

  // fitTo zooms and pans so boards fill the room, no closer than cap.
  const fitTo = useCallback(
    (list: Placed[], cap: number) => {
      if (list.length === 0 || area.width === 0) return
      const x0 = Math.min(...list.map((i) => i.at.x))
      const y0 = Math.min(...list.map((i) => i.at.y))
      const x1 = Math.max(...list.map((i) => i.at.x + i.width))
      const y1 = Math.max(...list.map((i) => i.at.y + i.height))
      const k = zoomIn(Math.min(room.width / (x1 - x0), room.height / (y1 - y0), cap))
      setView({ k, x: inset.left + (room.width - (x1 - x0) * k) / 2 - x0 * k, y: inset.top + (room.height - (y1 - y0) * k) / 2 - y0 * k })
    },
    [area.width, room.width, room.height, inset.left, inset.top, setView],
  )

  // A page seen for the first time fits its boards, before it's painted.
  useLayoutEffect(() => {
    if (!view && area.width > 0 && everything.length > 0) fitTo(everything, 1)
  }, [view, area.width, everything, fitTo])

  // Pieces just planned come into view: everything fitted, them with it.
  const framesSeen = useRef<Set<string> | null>(null)
  useEffect(() => {
    const before = framesSeen.current
    framesSeen.current = new Set(frames.map((f) => f.piece.id))
    if (before && view && frames.some((f) => !before.has(f.piece.id))) fitTo(live.current.everything, 1)
    // Only when a frame is new, not as the view changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames])

  // A board that becomes selected while mostly out of sight (one the AI just
  // made, say) comes into view: panned to if it fits, fitted if it doesn't.
  // One you can see, you clicked or dragged: the canvas stays put.
  const shown = useRef<string | null>(null)
  useEffect(() => {
    if (!selected) return void (shown.current = null)
    const it = items.find((i) => i.id === selected)
    if (!it || !view || shown.current === selected) return
    shown.current = selected
    const sx = view.x + it.at.x * view.k
    const sy = view.y + it.at.y * view.k
    const sw = it.width * view.k
    const sh = it.height * view.k
    const seen = (Math.max(0, Math.min(sx + sw, area.width) - Math.max(sx, 0)) * Math.max(0, Math.min(sy + sh, area.height) - Math.max(sy, 0))) / Math.max(1, sw * sh)
    if (seen >= 0.4) return
    if (sw <= room.width && sh <= room.height) setView({ k: view.k, x: inset.left + (room.width - sw) / 2 - it.at.x * view.k, y: inset.top + (room.height - sh) / 2 - it.at.y * view.k })
    else fitTo([it], 2)
  }, [selected, items, view, area, inset.left, inset.right, inset.top, inset.bottom, room.width, room.height, fitTo, setView])

  // zoomBy zooms by a factor around a point of the viewport (its centre if
  // none).
  const zoomBy = useCallback(
    (f: number, at?: { x: number; y: number }) => {
      const el = viewport.current
      if (!el) return
      const px = at?.x ?? el.clientWidth / 2
      const py = at?.y ?? el.clientHeight / 2
      setView((v) => {
        const k = zoomIn(v.k * f)
        return { k, x: px - (px - v.x) * (k / v.k), y: py - (py - v.y) * (k / v.k) }
      })
    },
    [setView],
  )

  // Two fingers pan; a pinch, or ⌘ and the wheel, zooms where the pointer is.
  const wheelBy = useCallback(
    (e: WheelLike) => {
      const el = viewport.current
      if (!el) return
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect()
        zoomBy(Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0025)), { x: e.clientX - r.left, y: e.clientY - r.top })
      } else {
        setView((v) => ({ ...v, x: v.x - e.deltaX * unit, y: v.y - e.deltaY * unit }))
      }
    },
    [zoomBy, setView],
  )
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      wheelBy(e)
    }
    el.addEventListener("wheel", wheel, { passive: false })
    return () => el.removeEventListener("wheel", wheel)
  }, [wheelBy])

  // Keys: ⇧1 fits everything, ⇧2 the selection, ⌘0 is 100%, ⌘+ and ⌘−
  // zoom; H and V pick the hand and select tools.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // (Not while the canvas is out of sight, on another tab.)
      if (!viewport.current || viewport.current.offsetParent === null) return
      const t = e.target instanceof HTMLElement ? e.target : null
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return
      const mod = e.metaKey || e.ctrlKey
      const { items: all, selected: sel, everything: whole } = live.current
      if (e.shiftKey && e.code === "Digit1") {
        e.preventDefault()
        fitTo(whole, 1)
      } else if (e.shiftKey && e.code === "Digit2") {
        e.preventDefault()
        const it = all.find((i) => i.id === sel)
        if (it) fitTo([it], 2)
      } else if (mod && (e.key === "=" || e.key === "+")) {
        e.preventDefault()
        zoomBy(1.25)
      } else if (mod && e.key === "-") {
        e.preventDefault()
        zoomBy(1 / 1.25)
      } else if (mod && e.key === "0") {
        e.preventDefault()
        const v = live.current.view
        if (v) zoomBy(1 / v.k)
      } else if (!mod && !e.altKey && e.key.toLowerCase() === "h") {
        onTool("hand")
      } else if (!mod && !e.altKey && e.key.toLowerCase() === "v") {
        onTool("select")
      } else if (!mod && !e.altKey && e.key.toLowerCase() === "c") {
        onTool("point")
      }
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [fitTo, zoomBy, onTool])

  // Pressing: on empty canvas (or anywhere with the hand) it pans, and a
  // click there lets go of the selection; on a board it moves the board once
  // dragged, and a click selects it.
  const swallowClick = useRef(false)
  const press = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return
    const v = live.current.view
    if (!v) return
    const target = e.target as HTMLElement
    const empty = target === e.currentTarget || target.dataset.world !== undefined
    const itemEl = target.closest<HTMLElement>("[data-item]")
    const it = itemEl ? live.current.items.find((i) => i.id === itemEl.dataset.item) : undefined
    const pan = e.button === 1 || tool === "hand" || empty
    if (!pan && (!it || !it.boardId || tool !== "select")) return
    const x0 = e.clientX
    const y0 = e.clientY
    let moved = false
    if (pan) setPanning(true)
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0
      const dy = ev.clientY - y0
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return
      moved = true
      if (pan) setView({ ...v, x: v.x + dx, y: v.y + dy })
      else setDrag({ id: it!.id, dx: dx / v.k, dy: dy / v.k })
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      setPanning(false)
      if (pan) {
        if (!moved && empty) onDeselect()
        return
      }
      if (!moved) return
      // The click a drag ends with isn't a click; one that never comes
      // mustn't eat the next.
      swallowClick.current = true
      setTimeout(() => (swallowClick.current = false), 0)
      if (it!.id !== live.current.selected) onSelect(it!.id)
      const to = { x: it!.at.x + (ev.clientX - x0) / v.k, y: it!.at.y + (ev.clientY - y0) / v.k }
      void onMoveBoard(it!.boardId!, to.x, to.y).finally(() => setDrag(null))
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  // Until a page has its view (the next layout effect fits it), boards are
  // drawn small at the corner rather than not at all: unmounting them would
  // restart their players.
  const shownView = view ?? { x: inset.left, y: inset.top, k: 0.2 }
  const k = shownView.k
  // The canvas's dots move and scale with it, as a sheet the boards sit on;
  // kept between 14 and 44 px apart, however far it's zoomed.
  let grid = 24 * (k > 0 && Number.isFinite(k) ? k : 1)
  while (grid < 14) grid *= 2
  while (grid > 44) grid /= 2
  return (
    <section
      aria-label="Canvas"
      style={{ backgroundImage: "radial-gradient(circle, var(--color-dot) 1px, transparent 1.4px)", backgroundSize: `${grid}px ${grid}px`, backgroundPosition: `${shownView.x}px ${shownView.y}px` }}
      className={`relative min-h-0 flex-1 overflow-hidden bg-canvas ${dropping ? "outline-2 -outline-offset-8 outline-sulfur outline-dashed" : ""}`}
      onDragOver={(e) => {
        const asset = e.dataTransfer.types.includes(ASSET_MIME)
        if (!(asset && onDropAsset) && !(onDropFiles && e.dataTransfer.types.includes("Files"))) return
        e.preventDefault()
        e.dataTransfer.dropEffect = "copy"
        setDropping(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
      }}
      onDrop={(e) => {
        setDropping(false)
        const r = viewport.current?.getBoundingClientRect()
        const v = view ?? { x: 0, y: 0, k: 1 }
        const at = r ? { x: (e.clientX - r.left - v.x) / v.k, y: (e.clientY - r.top - v.y) / v.k } : { x: 0, y: 0 }
        const raw = e.dataTransfer.getData(ASSET_MIME)
        if (raw && onDropAsset) {
          e.preventDefault()
          try {
            onDropAsset(JSON.parse(raw) as DraggedAsset, at)
          } catch {
            // not one of ours
          }
          return
        }
        if (!onDropFiles || e.dataTransfer.files.length === 0) return
        e.preventDefault()
        onDropFiles(Array.from(e.dataTransfer.files), at)
      }}
    >
      <div
        ref={viewport}
        data-canvas-viewport
        className={`absolute inset-0 overflow-hidden ${panning ? "cursor-grabbing" : tool === "hand" ? "cursor-grab" : ""}`}
        onPointerDown={press}
        onClickCapture={(e) => {
          if (!swallowClick.current) return
          swallowClick.current = false
          e.stopPropagation()
          e.preventDefault()
        }}
      >
        {everything.length === 0 ? (
          <Empty />
        ) : (
          (
            <div data-world className="absolute top-0 left-0" style={{ transform: `translate(${shownView.x}px, ${shownView.y}px)` }}>
              {items.map((it) => {
                const dx = drag?.id === it.id ? drag.dx : 0
                const dy = drag?.id === it.id ? drag.dy : 0
                const box = { left: (it.at.x + dx) * k, top: (it.at.y + dy) * k, width: it.width * k, height: it.height * k }
                if (it.kind === "video") {
                  const b = boards.find((x) => x.id === it.id)!
                  return (
                    <VideoBoard
                      key={it.id}
                      board={b}
                      box={box}
                      fileUrls={fileUrls}
                      recordings={recordingsBySource}
                      selected={b.id === selected}
                      playback={b.id === selected ? playback : null}
                      tool={tool}
                      onSelect={() => onSelect(b.id)}
                      onPlayer={(p) => onPlayer(b.id, p)}
                      onPlaybackError={() => onPlaybackError(b.id)}
                      onPoint={onPoint && b.cut ? (p) => onPoint(b.cut!.id, p) : undefined}
                      piece={b.cut && pieces?.byBoard[b.cut.id] ? <PieceTag piece={pieces.byBoard[b.cut.id]!} pieces={pieces} /> : null}
                    />
                  )
                }
                const d = designs.find((x) => x.id === it.id)!
                return (
                  <DesignBoardView
                    key={d.id}
                    design={d}
                    box={box}
                    selected={d.id === selected}
                    exporting={designExport?.id === d.id ? designExport.at : undefined}
                    onSelect={() => onSelect(d.id)}
                    onPoint={tool === "point" && onPointDesign ? (p) => onPointDesign(d.id, p) : undefined}
                    option={options[d.id]}
                    onKeep={() => onKeep(d.id)}
                    piece={pieces?.byBoard[d.id] ? <PieceTag piece={pieces.byBoard[d.id]!} pieces={pieces} /> : null}
                  />
                )
              })}
              {pieces &&
                frames.map((f) => (
                  <PlannedFrame key={f.piece.id} piece={f.piece} box={{ left: f.at.x * k, top: f.at.y * k, width: f.width * k, height: f.height * k }} pieces={pieces} />
                ))}
            </div>
          )
        )}
      </div>
      {/* The canvas's tools, in the page's tab row (as jove keeps a view's
          controls at the right of its tabs): the tools and the zoom. */}
      {toolbarSlot &&
        createPortal(
          <div data-topbar className="seg">
            <ToolRail theme={theme} zoom={everything.length > 0 ? { k, onIn: () => zoomBy(1.25), onOut: () => zoomBy(1 / 1.25), onFit: () => fitTo(everything, 1) } : undefined} tool={tool} onTool={onTool} />
          </div>,
          toolbarSlot,
        )}
    </section>
  )
}

const TOOLS: Array<[string, LucideIcon, Tool, string]> = [
  ["Select", MousePointer, "select", "Select (V): click a board, drag it to move it"],
  ["Hand", Hand, "hand", "Hand (H): drag to move around the canvas"],
  ["Point and ask", MessageCircle, "point", "Point and ask (C): click something in a video or a design (or drag a box on a video) and say what should change there"],
]

interface ToolRailProps {
  onHome?: () => void // back to all the projects
  pages?: ReactNode // the page picker, first
  zoom?: { k: number; onIn: () => void; onOut: () => void; onFit: () => void } // the canvas's zoom
  theme: Theme
  onTheme?: (theme: Theme) => void
  tool: Tool
  onTool: (tool: Tool) => void
}

// ToolRail: the canvas's controls, at the right of the tab row: the tools
// (select, the hand, Point and ask: nothing here edits a board; jove makes
// every change), the zoom and the theme.
function ToolRail({ onHome, pages, zoom, theme, onTheme, tool, onTool }: ToolRailProps) {
  return (
    <div role="toolbar" aria-label="Tools" aria-orientation="horizontal" className="group/rail relative flex min-w-0 items-center gap-0.5">
      {onHome && (
        <div className="mr-0.5 border-r border-boardline pr-0.5">
          <button type="button" data-home aria-label="All projects" title="All projects" onClick={onHome} className="group/home relative grid size-7 place-items-center rounded-md hover:bg-panel/70">
            <Mark size={18} />
            <span className="pointer-events-none absolute top-[calc(100%+8px)] left-0 z-30 rounded-md bg-fg px-2 py-1 text-[11px] whitespace-nowrap text-chrome opacity-0 group-hover/home:opacity-100">All projects</span>
          </button>
        </div>
      )}
      {pages && <div className="mr-0.5 border-r border-boardline pr-0.5">{pages}</div>}
      {TOOLS.map(([label, Icon, t, title]) => (
        <button
          key={label}
          type="button"
          aria-label={label}
          aria-pressed={tool === t}
          title={title}
          onClick={() => onTool(t)}
          className={`grid size-7 place-items-center rounded-md ${tool === t ? "bg-panel text-sulfur-ink elev-card" : "text-fg2 hover:bg-panel/70 hover:text-fg"}`}
        >
          <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ))}
      {zoom && (
        <div className="ml-0.5 flex items-center border-l border-boardline pl-0.5 text-[10.5px] text-fg2">
          <button type="button" aria-label="Zoom out" title="Zoom out (⌘−)" onClick={zoom.onOut} className="grid size-7 place-items-center rounded-md text-[14px] hover:bg-panel/70 hover:text-fg">
            −
          </button>
          <button type="button" data-canvas-zoom={zoom.k.toFixed(3)} title="Zoom to fit (⇧1)" onClick={zoom.onFit} className="t-tc h-7 min-w-10 rounded-md px-1 hover:bg-panel/70 hover:text-fg">
            {Math.round(zoom.k * 100)}%
          </button>
          <button type="button" aria-label="Zoom in" title="Zoom in (⌘+)" onClick={zoom.onIn} className="grid size-7 place-items-center rounded-md text-[14px] hover:bg-panel/70 hover:text-fg">
            +
          </button>
        </div>
      )}
      {onTheme && (
        <div className="ml-0.5 border-l border-line pl-0.5">
          <button type="button" data-theme-toggle aria-label={theme === "paper" ? "Dark theme" : "Light theme"} title={theme === "paper" ? "Dark theme" : "Light theme"} onClick={() => onTheme(theme === "paper" ? "io" : "paper")} className="grid size-7 place-items-center rounded-md text-fg2 hover:bg-panel/70 hover:text-fg">
            {theme === "paper" ? <Moon size={15} strokeWidth={1.75} aria-hidden="true" /> : <Sun size={15} strokeWidth={1.75} aria-hidden="true" />}
          </button>
        </div>
      )}
    </div>
  )
}



// Empty: a page with nothing on it yet: the same workspace, a clean area to
// work in. A line says how to start, and nothing else.
function Empty() {
  return (
    <div data-empty className="pointer-events-none grid h-full place-items-center pb-16">
      <div className="flex max-w-[360px] flex-col items-center gap-2.5 text-center">
        <span className="mb-1 grid size-12 place-items-center rounded-2xl bg-panel text-sulfur-ink elev-float">
          <Clapperboard size={20} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <p className="text-[14px] font-semibold tracking-[-0.01em] text-fg">Nothing on the canvas yet</p>
        <p className="text-[12px] leading-[1.55] text-fg3">Drop your recordings here, or put them on from Media. Tell jove what we're making on the right.</p>
      </div>
    </div>
  )
}

// Box: where a board is on screen, inside the canvas's world.
type Box = { left: number; top: number; width: number; height: number }

// PieceTag: a board's piece, at the end of its label: its state's icon (a
// click opens it, with its brief and what can be done now), and, while it's
// in review (the one state that waits for the creator), Approve and that in
// words, as room allows (on a board drawn very small, the icon alone).
function PieceTag({ piece, pieces }: { piece: Piece; pieces: CanvasPieces }) {
  const what = `#${piece.number} ${piece.title}: ${STATUS_TITLES[piece.status].toLowerCase()}`
  return (
    <span data-piece-tag={piece.status} className="ml-auto flex flex-none items-center gap-1.5 self-center">
      <button type="button" data-piece-open={piece.id} onPointerDown={(e) => e.stopPropagation()} onClick={() => pieces.onOpen(piece)} aria-label={what} title={`${what}. Open it: its brief and state`} className="flex items-center gap-1 rounded text-fg3 hover:text-fg">
        {pieces.making === piece.id ? <Loader2 className="size-3 animate-spin text-running" /> : <StatusIcon status={STATUS_ICON[piece.status]} className="size-3" />}
        {piece.status === "review" && <span className="hidden @min-[260px]:inline">In review</span>}
      </button>
      {piece.status === "review" && (
        <button type="button" data-piece-approve={piece.id} onPointerDown={(e) => e.stopPropagation()} onClick={() => pieces.onApprove(piece)} title="Approve it: it's done" className="hidden h-5 rounded btn-primary px-1.5 text-[10.5px] font-medium hover:brightness-110 @min-[200px]:block">
          Approve
        </button>
      )}
    </span>
  )
}

// PlannedFrame: a piece with nothing made yet, as an empty frame the size
// of what it'll be, where jove will make it: its title above, its brief and
// Make inside (or that jove is making it). The frame itself is canvas: a
// press there pans, as on empty canvas.
function PlannedFrame({ piece, box, pieces }: { piece: Piece; box: Box; pieces: CanvasPieces }) {
  const making = pieces.making === piece.id
  const roomy = box.width >= 170 && box.height >= 110
  return (
    <div data-planned={piece.id} className="pointer-events-none absolute" style={box}>
      <div data-label className="absolute bottom-[calc(100%+6px)] left-0 flex w-full min-w-[120px] items-center gap-1.5 text-[11px] whitespace-nowrap">
        <StatusIcon status={STATUS_ICON[making ? "making" : "planned"]} className="size-3" />
        <button type="button" data-piece-open={piece.id} onPointerDown={(e) => e.stopPropagation()} onClick={() => pieces.onOpen(piece)} title={`#${piece.number} ${piece.title}: its brief`} className="pointer-events-auto min-w-0 truncate font-medium text-fg hover:underline">
          {piece.title}
        </button>
        <span className="flex-none text-fg3">
          {KIND_LABELS[piece.kind].toLowerCase()} · {making ? "making" : "planned"}
        </span>
      </div>
      <div className={`grid size-full place-items-center rounded-[5px] border-[1.5px] border-dashed p-3 text-center ${making ? "border-running/60 bg-running/5" : "border-fg3/45 bg-panel/50"}`}>
        {making ? (
          <span className="flex items-center gap-1.5 text-[12px] text-fg2">
            <Loader2 className="size-3.5 animate-spin text-running" />
            {roomy && "jove is making it…"}
          </span>
        ) : (
          <div className="flex max-w-[300px] flex-col items-center gap-2.5">
            {roomy && piece.brief && <p className="line-clamp-3 text-[12px] leading-snug text-fg2">{piece.brief}</p>}
            <button type="button" data-piece-make={piece.id} disabled={!!pieces.cantMake} title={pieces.cantMake ?? "jove makes it from the brief, here"} onPointerDown={(e) => e.stopPropagation()} onClick={() => pieces.onMake(piece)} className="pointer-events-auto flex h-7 items-center gap-1.5 rounded-md btn-primary px-2.5 text-[12px] font-medium hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
              <Sparkles className="size-3.5" /> Make
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

interface BoardProps {
  board: Board
  box: Box
  fileUrls: Record<string, string> // the folder's files, by path, for music
  recordings: Record<string, { proxy: string; words: Word[] }> // every read recording, by source id
  selected: boolean
  playback: Playback | null // its controls, when it's selected
  tool: Tool
  onSelect: () => void
  onPlayer: (player: CutPlayer | null) => void
  onPlaybackError: () => void
  onPoint?: (p: StagePoint) => void
  piece?: ReactNode // its piece's state, at the label's end
}

function VideoBoard({ board, box, fileUrls, recordings, selected, playback, tool, onSelect, onPlayer, onPlaybackError, onPoint, piece }: BoardProps) {
  // The board takes its output's shape once it has one; the recording's
  // until then.
  const w = board.cut?.output.width || board.info?.width || 16
  const h = board.cut?.output.height || board.info?.height || 9
  const state = board.importing ? "running" : board.index ? "done" : board.importError ? "failed" : "none"
  const duration = board.cut ? boardDurationMs(board.cut) : board.info?.durationMs
  let meta = board.error && !board.info ? "can't read" : "reading…"
  if (duration !== undefined) meta = `${aspectLabel(w, h)} · ${formatTimecode(duration)[0]}`
  if (board.cut && board.info && duration! < board.info.durationMs - 50) meta += ` of ${formatTimecode(board.info.durationMs)[0]}`
  if (board.index) meta += ` · ${board.index.shots.length} ${board.index.shots.length === 1 ? "shot" : "shots"}`
  if (board.importing) meta = `importing · ${board.importing.step} · ${Math.round(board.importing.overall * 100)}%`
  if (board.exporting !== undefined) meta = `exporting · ${Math.round(board.exporting * 100)}%`
  if (board.importError) meta += " · not imported"
  const progress = board.importing ? { what: "Importing", at: board.importing.overall } : board.exporting !== undefined ? { what: "Exporting", at: board.exporting } : null
  const words = board.index?.transcript === "done" ? board.index.words : null
  // Every recording the cut plays: its working copy, and its words for the
  // captions (a cut of several takes has words from each).
  const used = useMemo(() => [...new Set((board.cut?.clips ?? []).map((c) => c.source))], [board.cut])
  const sources = useMemo(() => Object.fromEntries(used.flatMap((id) => (recordings[id]?.proxy ? [[id, recordings[id]!.proxy]] : id === board.sourceId && board.index ? [[id, board.index.proxy]] : []))), [used, recordings, board.sourceId, board.index])
  const captions = useMemo(() => {
    if (!board.cut?.captions.enabled) return null
    const lines = used.flatMap((id) => captionLines(id === board.sourceId && words ? words : (recordings[id]?.words ?? []), board.cut!.clips, id))
    return lines.length > 0 ? lines.sort((a, b) => a.startMs - b.startMs) : null
  }, [board.cut, used, words, recordings, board.sourceId])
  const cut = board.cut
  const camera = useMemo<CameraSetup | null>(
    () => (cut && board.info ? { framing: cut.framing, zooms: cut.zooms, source: { width: board.info.width, height: board.info.height }, output: { width: cut.output.width, height: cut.output.height } } : null),
    [cut, board.info],
  )
  return (
    <div data-item={board.id} data-board={cut?.id ?? ""} data-import={state} data-duration={duration} data-export={board.exporting !== undefined ? "running" : undefined} className="group/video absolute" style={box}>
      <div data-label className="@container absolute bottom-[calc(100%+6px)] left-0 flex w-full min-w-[120px] flex-col gap-1">
        <div className="flex min-w-0 items-baseline gap-2 text-[11px] whitespace-nowrap" title={meta}>
          {/* Narrow, the details go first, then the name truncates: the label stays over its board. */}
          <span className={`flex min-w-0 items-center gap-1 self-center font-medium ${selected ? "text-sulfur-ink" : "text-fg"}`}>
            <Film size={11} strokeWidth={2} aria-hidden="true" className={`flex-none ${selected ? "" : "text-fg3"}`} />
            <span className="truncate">{board.cut?.name ?? stem(board.video.name)}</span>
          </span>
          <span className={`min-w-0 shrink-[40] truncate ${board.importError ? "text-lava" : "text-fg3"}`}>{meta}</span>
          {piece}
        </div>
        {progress && (
          <div role="progressbar" aria-label={`${progress.what} ${board.video.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.at * 100)} className="h-[2px] overflow-hidden rounded-full bg-line">
            <div className="h-full bg-sulfur transition-[width] duration-300" style={{ width: `${progress.at * 100}%` }} />
          </div>
        )}
      </div>
      <button
        type="button"
        aria-label={`Select ${board.video.name}`}
        aria-pressed={selected}
        onClick={onSelect}
        style={{ width: box.width, height: box.height }}
        className={`relative overflow-hidden rounded-[5px] bg-black elev-board ${selected ? "outline-[1.5px] outline-offset-[3px] outline-sulfur outline-solid" : ""}`}
      >
        <Stage
          src={board.index?.proxy ?? board.video.url}
          clips={board.cut?.clips ?? null}
          captions={captions}
          captionLift={cut?.captions.lift}
          layers={board.cut?.layers ?? []}
          output={board.cut?.output ?? null}
          camera={camera}
          // A press on it selects it, and a drag moves it; with Point and
          // ask, a click or a box on its picture says what you mean.
          interaction={tool === "point" && onPoint && cut ? "point" : "none"}
          onPoint={onPoint}
          onPlayer={onPlayer}
          onPlaybackError={onPlaybackError}
          sources={used.length > 1 ? sources : undefined}
          effects={cut?.effects}
          onTop={cut && (cut.overlays.length > 0 || cut.sounds.length > 0) ? { overlays: cut.overlays, sounds: cut.sounds, proxies: Object.fromEntries(Object.entries(recordings).map(([id, r]) => [id, r.proxy])), files: fileUrls } : undefined}
          sound={cut ? { volume: cut.audio.volume, fade: cut.fade, ...(cut.audio.music && fileUrls[cut.audio.music.file] ? { music: { url: fileUrls[cut.audio.music.file]!, volume: cut.audio.music.volume } } : {}) } : undefined}
        />
        {board.cut?.clips.length === 0 && <span className="absolute inset-0 grid place-items-center text-[11px] text-fg3">everything is cut</span>}
        {board.error && <span className="absolute inset-x-3 bottom-3 rounded bg-chrome/90 px-2 py-1 text-left text-[11px] text-lava">{board.error}</span>}
      </button>
      {playback && board.index && <PlayerControls {...playback} index={board.index} compact={box.width < 120} />}
    </div>
  )
}

interface StageProps {
  src: string
  clips: Clip[] | null
  captions: CaptionLine[] | null
  captionLift?: number // where they sit (captions.lift)
  layers: Layer[]
  output: Output | null
  camera: CameraSetup | null
  // What pressing on the stage does: drag to move a fill's crop, click to
  // add a zoom there, or nothing (the board is just selected).
  // or point at something to ask jove about it.
  interaction: "none" | "point"
  onPoint?: (p: StagePoint) => void
  onPlayer: (p: CutPlayer | null) => void
  onPlaybackError: () => void
  sound?: { volume: number; fade: { inMs: number; outMs: number }; music?: { url: string; volume: number } }
  sources?: Record<string, string> // each recording the cut plays, by source id
  effects?: AppliedEffect[] // the library's looks and effects on it
  // What's on top and the sounds, with where their media is: recordings'
  // working copies by source id, the folder's files by path.
  onTop?: { overlays: Overlay[]; sounds: Sound[]; proxies: Record<string, string>; files: Record<string, string> }
}

// Stage plays a board's cut: two video elements of the same file, which the
// player switches between at each cut, with the captions drawn over them.
function Stage({ src, clips, captions, captionLift, layers, output, camera, interaction, onPoint, onPlayer, onPlaybackError, sound, sources, effects, onTop }: StageProps) {
  const fadeEl = useRef<HTMLDivElement | null>(null)
  const fxEls = useRef(new Map<string, HTMLDivElement>())
  const effectsRef = useRef(effects ?? [])
  effectsRef.current = effects ?? []
  const musicEl = useRef<HTMLAudioElement | null>(null)
  const soundRef = useRef(sound)
  soundRef.current = sound
  const a = useRef<HTMLVideoElement | null>(null)
  const b = useRef<HTMLVideoElement | null>(null)
  const player = useRef<CutPlayer | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const viewport = useRef<HTMLDivElement | null>(null)
  const lens = useRef<HTMLDivElement | null>(null)
  // The camera: what part of the recording the frame shows.
  const setup = useRef(camera)
  setup.current = camera
  const report = useRef(onPlayer)
  report.current = onPlayer

  useEffect(() => {
    const p = new CutPlayer(a.current!, b.current!)
    player.current = p
    report.current(p)
    return () => {
      p.dispose()
      player.current = null
      report.current(null)
    }
  }, [])

  useEffect(() => {
    player.current?.setClips(clips)
  }, [clips])

  // Every frame, put the camera's part of the recording in the frame: the
  // same rect export uses (shared/camera.ts).
  useEffect(() => {
    let frame = 0
    let last = ""
    const tick = () => {
      const c = setup.current
      const box = root.current
      if (c && box && viewport.current && lens.current) {
        const live = c
        const r = cameraAt(live, player.current?.state().boardMs ?? 0)
        const area = contentArea(live, box.clientWidth, box.clientHeight)
        const lw = area.w / r.w
        const lh = area.h / r.h
        const key = `${area.x},${area.y},${area.w},${area.h},${r.x},${r.y},${lw},${lh}`
        if (key !== last) {
          last = key
          Object.assign(viewport.current.style, { left: `${area.x}px`, top: `${area.y}px`, width: `${area.w}px`, height: `${area.h}px` })
          Object.assign(lens.current.style, { left: `${-r.x * lw}px`, top: `${-r.y * lh}px`, width: `${lw}px`, height: `${lh}px` })
        }
        // A clip of another shape than the recording (a picture, another
        // take) shows whole, with bars, as export fits it.
        for (const el of [a.current, b.current]) {
          if (!el || !el.videoWidth || !el.videoHeight) continue
          const fit = Math.abs(el.videoWidth / el.videoHeight - c.source.width / c.source.height) > 0.02 ? "contain" : "fill"
          if (el.style.objectFit !== fit) el.style.objectFit = fit
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  // Every frame, the fades (a black veil at the start and the end) and the
  // music, kept in step with the cut as it plays, pauses and seeks. (Its
  // ducking is export's.)
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const st = player.current?.state()
      const snd = soundRef.current
      if (st && snd) {
        // The library's effects at this moment: their CSS on the picture,
        // their overlays over it (a pulse's rising and falling).
        const fx = effectsRef.current
        const lensEl = lens.current
        if (lensEl) {
          const on = fx.filter((e) => e.css && strengthAt(e, st.boardMs, st.durationMs) > 0 && (e.shape !== "pulse" || strengthAt(e, st.boardMs, st.durationMs) > 0.5))
          // Each look as an sRGB filter built like export's chain, so the two match.
          const css = on.map((e) => previewFilter(e.css).filter).filter(Boolean).join(" ")
          if (lensEl.style.filter !== css) lensEl.style.filter = css
          // A flip (Mirror) is a transform of the picture, as export's hflip is.
          const flip = previewFlip(on.map((e) => e.ffmpeg))
          const turn = flip.x || flip.y ? `scale(${flip.x ? -1 : 1}, ${flip.y ? -1 : 1})` : ""
          const vp = viewport.current
          if (vp && vp.style.transform !== turn) vp.style.transform = turn
        }
        for (const e of fx) {
          const el = fxEls.current.get(e.id)
          if (el) el.style.opacity = String(strengthAt(e, st.boardMs, st.durationMs))
        }
        const f = fadeEl.current
        if (f) {
          const t = st.boardMs
          let o = 0
          if (snd.fade.inMs > 0 && t < snd.fade.inMs) o = 1 - t / snd.fade.inMs
          if (snd.fade.outMs > 0 && t > st.durationMs - snd.fade.outMs) o = Math.max(o, (t - (st.durationMs - snd.fade.outMs)) / snd.fade.outMs)
          f.style.opacity = String(Math.min(1, Math.max(0, o)))
        }
        const m = musicEl.current
        if (m && snd.music) {
          m.volume = Math.min(1, snd.music.volume / 100)
          const want = m.duration > 0 ? (st.boardMs / 1000) % m.duration : 0
          if (st.playing) {
            if (m.paused) {
              m.currentTime = want
              void m.play().catch(() => {})
            } else if (Math.abs(m.currentTime - want) > 0.35) m.currentTime = want
          } else if (!m.paused) m.pause()
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  // A cut of several recordings: where each is.
  useEffect(() => {
    if (sources) player.current?.setSources(sources)
  }, [sources])

  // The recording's volume, on both players (at most full: a browser can't
  // go louder; export can).
  useEffect(() => {
    const v = Math.min(1, (sound?.volume ?? 100) / 100)
    if (a.current) a.current.volume = v
    if (b.current) b.current.volume = v
  }, [sound?.volume])

  // where turns a point on the stage into a point of the recording, through
  // the camera as it is now.
  const where = (e: { clientX: number; clientY: number }): { x: number; y: number } | null => {
    const c = setup.current
    const box = root.current
    if (!c || !box) return null
    const b = box.getBoundingClientRect()
    const area = contentArea(c, b.width, b.height)
    const u = (e.clientX - b.left - area.x) / area.w
    const v = (e.clientY - b.top - area.y) / area.h
    if (u < 0 || u > 1 || v < 0 || v > 1) return null
    const r = cameraAt(c, player.current?.state().boardMs ?? 0)
    return { x: r.x + u * r.w, y: r.y + v * r.h }
  }

  // hitAt is what's drawn at a spot of the stage, topmost first: what's on
  // top, a layer's element (not just its empty frame), the captions, or the
  // picture itself.
  const hitAt = (cx: number, cy: number, fx: number, fy: number): StagePoint["hit"] => {
    const box = root.current
    if (!box) return { kind: "picture" }
    for (const v of [...box.querySelectorAll<HTMLVideoElement>("video[data-overlay]")].reverse()) {
      if (v.style.visibility === "hidden") continue
      const r = v.getBoundingClientRect()
      if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return { kind: "overlay", id: v.dataset.overlay! }
    }
    if (output) {
      for (const l of [...box.querySelectorAll<HTMLElement>("[data-layer]")].reverse()) {
        if (l.style.visibility === "hidden") continue
        const doc = l.querySelector("iframe")?.contentDocument
        const el = doc?.elementFromPoint(fx * output.width, fy * output.height)
        if (!doc || !el || el === doc.body || el === doc.documentElement) continue
        const r = el.getBoundingClientRect()
        const painted = el.tagName === "IMG" || el.tagName.toLowerCase() === "svg" || !/rgba\(0, 0, 0, 0\)|transparent/.test(doc.defaultView?.getComputedStyle(el).backgroundColor ?? "transparent")
        if (!painted && r.width * r.height > 0.8 * output.width * output.height) continue
        return { kind: "layer", id: l.dataset.layer!, text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60), element: el.outerHTML.slice(0, 1500) }
      }
    }
    const cap = box.querySelector<HTMLCanvasElement>("canvas[data-captions]")
    if (cap?.dataset.showing && fy > 0.66) return { kind: "captions", text: cap.dataset.showing.slice(0, 60) }
    return { kind: "picture" }
  }
  const pointing = useRef<{ x0: number; y0: number } | null>(null)

  const handlers =
    interaction === "none"
      ? {}
      : interaction === "point"
        ? {
            onPointerDown: (e: React.PointerEvent) => {
              // Pointing doesn't move the board.
              e.stopPropagation()
              try {
                e.currentTarget.setPointerCapture(e.pointerId)
              } catch {
                // a pointer the page doesn't know (a script's)
              }
              pointing.current = { x0: e.clientX, y0: e.clientY }
            },
            onPointerUp: (e: React.PointerEvent) => {
              const p = pointing.current
              const box = root.current
              pointing.current = null
              if (!p || !box || !onPoint) return
              const b = box.getBoundingClientRect()
              const fr = (cx: number, cy: number) => ({ x: Math.min(1, Math.max(0, (cx - b.left) / b.width)), y: Math.min(1, Math.max(0, (cy - b.top) / b.height)) })
              const a = fr(p.x0, p.y0)
              const z = fr(e.clientX, e.clientY)
              const dragged = Math.abs(e.clientX - p.x0) + Math.abs(e.clientY - p.y0) > 8
              const r3 = (n: number) => Math.round(n * 1000) / 1000
              const frame = dragged ? { x: r3(Math.min(a.x, z.x)), y: r3(Math.min(a.y, z.y)), w: r3(Math.abs(z.x - a.x)), h: r3(Math.abs(z.y - a.y)) } : { x: r3(z.x), y: r3(z.y) }
              // The middle of what was pointed at, on the recording too.
              const mx = dragged ? (p.x0 + e.clientX) / 2 : e.clientX
              const my = dragged ? (p.y0 + e.clientY) / 2 : e.clientY
              const m = fr(mx, my)
              const on = where({ clientX: mx, clientY: my })
              onPoint({ frame, recording: on ? { x: r3(on.x), y: r3(on.y) } : null, hit: hitAt(mx, my, m.x, m.y), client: { x: mx, y: my } })
            },
          }
        : {}

  return (
    <div ref={root} data-stage className={`absolute inset-0 ${interaction === "point" ? "cursor-crosshair" : ""}`} {...handlers}>
      <div ref={viewport} className="absolute inset-0 overflow-hidden">
        <div ref={lens} className="absolute inset-0">
          <video ref={a} src={src} preload="auto" playsInline onError={onPlaybackError} className={`absolute inset-0 size-full ${camera ? "object-fill" : "object-contain"}`} />
          <video ref={b} src={src} preload="auto" playsInline className={`absolute inset-0 size-full ${camera ? "object-fill" : "object-contain"}`} />
        </div>
      </div>
      {(effects ?? []).some((e) => previewFilter(e.css).id) && (
        <svg aria-hidden="true" width="0" height="0" className="absolute" dangerouslySetInnerHTML={{ __html: [...new Set((effects ?? []).map((e) => previewFilter(e.css).defs).filter(Boolean))].join("") }} />
      )}
      {(effects ?? [])
        .filter((e) => e.overlay)
        .map((e) => (
          <div
            key={e.id}
            data-effect-overlay={e.slug}
            ref={(el) => {
              if (el) fxEls.current.set(e.id, el)
              else fxEls.current.delete(e.id)
            }}
            className="pointer-events-none absolute inset-0"
            style={{ background: e.overlay, opacity: 0 }}
          />
        ))}
      {onTop && <OnTop {...onTop} player={player} />}
      {output && layers.length > 0 && <LayerFrames layers={layers} output={output} player={player} />}
      {captions && <CaptionCanvas lines={captions} lift={captionLift} player={player} />}
      <div ref={fadeEl} data-fade className="pointer-events-none absolute inset-0 bg-black" style={{ opacity: 0 }} />
      {sound?.music && <audio ref={musicEl} src={sound.music.url} preload="auto" />}
    </div>
  )
}

// OnTop plays what's on top of a cut (B-roll, pictures in picture) in its
// boxes, and its sounds, each from its moment, kept in step with the cut as
// it plays, pauses and seeks: as export lays them.
function OnTop({ overlays, sounds, proxies, files, player }: NonNullable<StageProps["onTop"]> & { player: RefObject<CutPlayer | null> }) {
  const els = useRef(new Map<string, HTMLMediaElement>())
  useEffect(() => {
    let frame = 0
    const follow = (el: HTMLMediaElement | undefined, atMs: number, durationMs: number, inMs: number, volume: number, st: { boardMs: number; playing: boolean }) => {
      if (!el) return
      const on = st.boardMs >= atMs && st.boardMs < atMs + durationMs
      if (el instanceof HTMLVideoElement) el.style.visibility = on ? "visible" : "hidden"
      const v = Math.min(1, volume / 100)
      if (el.volume !== v) el.volume = v
      el.muted = volume <= 0
      if (!on) {
        if (!el.paused) el.pause()
        return
      }
      const want = (inMs + st.boardMs - atMs) / 1000
      if (st.playing) {
        if (el.paused) {
          el.currentTime = want
          void el.play().catch(() => {})
        } else if (Math.abs(el.currentTime - want) > 0.3) el.currentTime = want
      } else {
        if (!el.paused) el.pause()
        if (Math.abs(el.currentTime - want) > 0.05 && el.readyState >= 1) el.currentTime = want
      }
    }
    const tick = () => {
      const st = player.current?.state()
      if (st) {
        for (const o of overlays) follow(els.current.get(o.id), o.atMs, o.durationMs, o.inMs, o.volume, st)
        for (const x of sounds) follow(els.current.get(x.id), x.atMs, x.durationMs, x.inMs, x.volume, st)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      for (const el of els.current.values()) el.pause()
    }
  }, [overlays, sounds, player])
  const keep = (id: string) => (el: HTMLMediaElement | null) => {
    if (el) els.current.set(id, el)
    else els.current.delete(id)
  }
  return (
    <>
      {overlays.map((o) =>
        proxies[o.source] ? (
          <video
            key={o.id}
            ref={keep(o.id)}
            data-overlay={o.id}
            src={proxies[o.source]}
            preload="auto"
            playsInline
            muted
            className="pointer-events-none absolute object-cover"
            style={{ left: `${o.box.x * 100}%`, top: `${o.box.y * 100}%`, width: `${o.box.w * 100}%`, height: `${o.box.h * 100}%`, visibility: "hidden" }}
          />
        ) : null,
      )}
      {sounds.map((x) => (files[x.file] ? <audio key={x.id} ref={keep(x.id)} data-sound={x.id} src={files[x.file]} preload="auto" /> : null))}
    </>
  )
}

// contentArea is where the picture goes on a stage of width × height: all
// of it for fill; for fit, the largest box of the recording's shape, centred.
function contentArea(c: CameraSetup, width: number, height: number): { x: number; y: number; w: number; h: number } {
  if (c.framing.mode === "fill") return { x: 0, y: 0, w: width, h: height }
  const src = c.source.width / c.source.height
  if (width / height > src) return { x: (width - height * src) / 2, y: 0, w: height * src, h: height }
  return { x: 0, y: (height - width / src) / 2, w: width, h: width / src }
}

// CaptionCanvas draws the caption showing at the player's moment, redrawing
// only when the line, the lit word or the size changes.
function CaptionCanvas({ lines, lift, player }: { lines: CaptionLine[]; lift?: number; player: RefObject<CutPlayer | null> }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    let frame = 0
    let last = ""
    const draw = () => {
      const c = ref.current
      const p = player.current
      if (c && p) {
        const w = Math.round(c.clientWidth * devicePixelRatio)
        const h = Math.round(c.clientHeight * devicePixelRatio)
        const at = captionAt(lines, p.state().boardMs)
        const key = `${w}×${h} ${at?.line} ${at?.word} ${lift}`
        if (key !== last && w > 0 && h > 0) {
          last = key
          if (c.width !== w) c.width = w
          if (c.height !== h) c.height = h
          const ctx = c.getContext("2d")!
          ctx.clearRect(0, 0, w, h)
          const line = at ? lines[at.line]! : null
          if (line && at) drawCaption(ctx, line, at.word, w, h, lift)
          c.dataset.showing = line ? line.words.map((x) => x.text).join(" ") : ""
        }
      }
      frame = requestAnimationFrame(draw)
    }
    void captionFontReady().then(() => {
      last = "" // draw again in the caption font
    })
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [lines, lift, player])
  return <canvas ref={ref} data-captions className="pointer-events-none absolute inset-0 size-full" />
}

// LayerFrames shows a board's layers over its video while each is on: laid
// out at the output's size, as export draws them, and scaled to the stage.
function LayerFrames({ layers, output, player }: { layers: Layer[]; output: Output; player: RefObject<CutPlayer | null> }) {
  const box = useRef<HTMLDivElement | null>(null)
  const frames = useRef(new Map<string, HTMLDivElement>())
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const p = player.current
      const el = box.current
      if (p && el) {
        const t = p.state().boardMs
        el.style.setProperty("--layer-scale", String(el.clientWidth / output.width))
        for (const l of layers) {
          const f = frames.current.get(l.id)
          const on = t >= l.atMs && t < l.atMs + l.durationMs
          if (f && f.dataset.on !== String(on)) {
            f.dataset.on = String(on)
            f.style.visibility = on ? "visible" : "hidden"
          }
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [layers, output, player])
  return (
    <div ref={box} className="pointer-events-none absolute inset-0 overflow-hidden">
      {layers.map((l) => (
        <div
          key={l.id}
          data-layer={l.id}
          ref={(el) => {
            if (el) frames.current.set(l.id, el)
            else frames.current.delete(l.id)
          }}
          className="absolute inset-0"
          style={{ visibility: "hidden" }}
        >
          <HtmlFrame html={l.html} css={l.css} width={output.width} height={output.height} transparent title={`Layer ${l.id}`} style={{ transform: "scale(var(--layer-scale, 0.25))" }} />
        </div>
      ))}
    </div>
  )
}

interface DesignBoardProps {
  design: DesignBoard
  box: Box
  selected: boolean
  exporting: number | undefined
  onSelect: () => void
  onPoint?: (p: DesignPoint) => void // Point and ask: on, a click names what's under it
  option?: { index: number; total: number } // one of a task's options
  onKeep: () => void
  piece?: ReactNode // its piece's state, at the label's end
}

// DesignBoardView is a design board on the canvas, drawn as export draws it,
// to look at: a press selects it and a drag moves it; jove makes every
// change to what's on it. With Point and ask, a click finds what's under
// the pointer in the design and says what it is.
function DesignBoardView({ design, box, selected, exporting, onSelect, onPoint, option, onKeep, piece }: DesignBoardProps) {
  return (
    <div data-item={design.id} data-design={design.id} data-export={exporting !== undefined ? "running" : undefined} className="absolute" style={box}>
      <div data-label className="@container absolute bottom-[calc(100%+6px)] left-0 flex w-full min-w-[120px] items-baseline gap-2 text-[11px] whitespace-nowrap">
        <ImageIcon size={11} strokeWidth={2} aria-hidden="true" className={`flex-none self-center ${selected ? "text-sulfur-ink" : "text-fg3"}`} />
        <span data-board-name title="Select it (drag to move it)" className={`-ml-1 min-w-0 cursor-default truncate font-medium ${selected ? "text-sulfur-ink" : "text-fg"}`}>
          {design.name}
        </span>
        <span className="flex-none text-fg3">{exporting !== undefined ? `exporting · ${Math.round(exporting * 100)}%` : `${design.width}×${design.height}`}</span>
        {option && (
          <span className="ml-auto flex flex-none items-center gap-1.5">
            <span className="text-fg3">
              option {option.index} of {option.total}
            </span>
            <button type="button" data-keep={design.id} onPointerDown={(e) => e.stopPropagation()} onClick={onKeep} title="Keep this one; the other options go (⌘Z brings them back)" className="h-5 rounded btn-primary px-1.5 text-[10.5px] font-medium hover:brightness-110">
              Keep
            </button>
          </span>
        )}
        {piece}
      </div>
      <div
        role="button"
        tabIndex={0}
        aria-label={`Select ${design.name}`}
        aria-pressed={selected}
        onClick={onSelect}
        onKeyDown={(e) => e.key === "Enter" && onSelect()}
        style={{ width: box.width, height: box.height }}
        className={`relative cursor-default overflow-hidden rounded-[2px] elev-board ${selected ? "outline-2 outline-offset-2 outline-sulfur outline-solid" : ""}`}
      >
        <DesignView design={design} scale={box.width / design.width} />
        {onPoint && (
          <div
            data-point-design
            className="absolute inset-0 cursor-crosshair"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              const r = e.currentTarget.getBoundingClientRect()
              const doc = e.currentTarget.parentElement?.querySelector("iframe")?.contentDocument
              const scale = box.width / design.width
              onPoint(designPoint(doc ?? null, (e.clientX - r.left) / scale, (e.clientY - r.top) / scale, { x: e.clientX, y: e.clientY }))
            }}
          />
        )}
      </div>
    </div>
  )
}

