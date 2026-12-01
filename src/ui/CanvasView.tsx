import { Frame, Hand, MessageCircle, MousePointer, Square, Type, ZoomIn, type LucideIcon } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type RefObject } from "react"
import { cameraAt, type CameraSetup } from "../shared/camera"
import { captionAt, captionLines, type CaptionLine } from "../shared/captions"
import { ASPECTS, boardDurationMs, DESIGN_SIZES, type Aspect, type Clip, type DesignBoard, type DesignSize, type Framing, type Layer, type Output, type Page } from "../shared/project"
import { captionFontReady, drawCaption } from "./caption-draw"
import { DesignSurface, type DesignEditor, type DesignTool } from "./DesignSurface"
import { HtmlFrame } from "./HtmlFrame"
import { PagePicker } from "./PagePicker"
import { INSPECTOR_WIDTH } from "./DesignInspector"
import { LAYERS_WIDTH } from "./LayersPanel"
import { aspectLabel, formatTimecode } from "./format"
import { Mark } from "./Mark"
import { CutPlayer } from "./player"
import { stem, type Board } from "./types"

interface CanvasProps {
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
  onOpen?: () => void
  onNewDesign?: (size: DesignSize) => void
  onNewVersion?: (aspect: Aspect) => void // of the selected video board
  tool: Tool
  onTool: (tool: Tool) => void
  onReframe: (boardId: string, x: number, y: number) => void
  onZoomAt: (boardId: string, x: number, y: number) => void
  designElement: string | null // the selected element of the selected design
  onDesignElement: (path: string | null) => void
  onDesignChange: (boardId: string, change: { html?: string; css?: string }, label: string) => void
  onDesignEditor: (editor: DesignEditor | null) => void
  onDropImage: (boardId: string, file: File, at: { x: number; y: number }) => void
  onDropFiles?: (files: File[]) => void // on the canvas, not on a design
  onPlayer: (id: string, player: CutPlayer | null) => void
  onPlaybackError: (id: string) => void
}

// The canvas: every board on the page, side by side. A selected design
// grows to fit the space the layers and the inspector leave it.
export type Tool = "select" | "zoom" | "text" | "shape"

export function CanvasView({ boards, designs, pages, page, onPage, onPageAction, designExport, selected, onSelect, onDeselect, onOpen, onNewDesign, onNewVersion, tool, onTool, onReframe, onZoomAt, designElement, onDesignElement, onDesignChange, onDesignEditor, onDropImage, onDropFiles, onPlayer, onPlaybackError }: CanvasProps) {
  const [dropping, setDropping] = useState(false)
  const [area, setArea] = useState({ width: 0, height: 0 })
  const scroller = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => setArea({ width: el.clientWidth, height: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const selectedVideo = boards.find((b) => b.id === selected && b.cut)?.cut ?? null
  const selectedDesign = designs.find((d) => d.id === selected) ?? null
  const movable = selectedVideo ? { id: selectedVideo.id, name: selectedVideo.name } : selectedDesign ? { id: selectedDesign.id, name: selectedDesign.name } : null
  // The room a selected design has: between the layers and the inspector,
  // below the page pill and above the ask bar.
  const pad = selectedDesign ? { left: DESIGN_LEFT, right: DESIGN_RIGHT } : { left: 84, right: 40 }
  const fit = selectedDesign && area.width > 0 ? fitScale(selectedDesign, area.width - pad.left - pad.right, area.height - 64 - 120 - 22) : null
  return (
    <section
      aria-label="Canvas"
      className={`relative min-h-0 flex-1 overflow-hidden bg-canvas ${dropping ? "outline-2 -outline-offset-8 outline-sulfur outline-dashed" : ""}`}
      onDragOver={(e) => {
        if (!onDropFiles || !e.dataTransfer.types.includes("Files")) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
      }}
      onDrop={(e) => {
        setDropping(false)
        if (!onDropFiles || e.dataTransfer.files.length === 0) return
        e.preventDefault()
        onDropFiles(Array.from(e.dataTransfer.files))
      }}
    >
      <div ref={scroller} data-canvas-scroll className="absolute inset-0 overflow-auto" onClick={(e) => (e.target === e.currentTarget || (e.target as HTMLElement).dataset.canvasFlow !== undefined) && onDeselect()}>
        {boards.length === 0 && designs.length === 0 ? (
          <Empty onOpen={onOpen} onNewDesign={onNewDesign} />
        ) : (
          <div data-canvas-flow className="flex min-h-full flex-wrap content-start items-start justify-center gap-x-10 gap-y-12 pt-[64px] pb-[120px]" style={{ paddingLeft: pad.left, paddingRight: pad.right }}>
            {boards.map((b) => (
              <VideoBoard
                key={b.id}
                board={b}
                selected={b.id === selected}
                tool={tool}
                onSelect={() => onSelect(b.id)}
                onReframe={(x, y) => b.cut && onReframe(b.cut.id, x, y)}
                onZoomAt={(x, y) => b.cut && onZoomAt(b.cut.id, x, y)}
                onPlayer={(p) => onPlayer(b.id, p)}
                onPlaybackError={() => onPlaybackError(b.id)}
              />
            ))}
            {designs.map((d) => (
              <DesignBoardView
                key={d.id}
                design={d}
                selected={d.id === selected}
                scale={d.id === selected ? fit : null}
                exporting={designExport?.id === d.id ? designExport.at : undefined}
                element={d.id === selected ? designElement : null}
                tool={tool === "text" || tool === "shape" ? tool : "select"}
                onToolDone={() => onTool("select")}
                onSelect={() => onSelect(d.id)}
                onElement={onDesignElement}
                onChange={(change, label) => onDesignChange(d.id, change, label)}
                onEditor={onDesignEditor}
                onDropImage={(file, at) => onDropImage(d.id, file, at)}
              />
            ))}
          </div>
        )}
      </div>
      {pages.length > 0 && (
        <PagePicker
          pages={pages}
          page={page}
          selected={movable}
          onPage={onPage}
          onNew={() => onPageAction("new")}
          onRename={(id, name) => onPageAction("rename", id, name)}
          onRemove={(id) => onPageAction("remove", id)}
          onMove={(boardId, pageId) => onPageAction("move", boardId, pageId)}
        />
      )}
      <ToolRail onNewDesign={onNewDesign} onNewVersion={onNewVersion} video={selectedVideo ? { name: selectedVideo.name, width: selectedVideo.output.width, height: selectedVideo.output.height } : null} tool={tool} onTool={onTool} />
      {fit !== null && (
        <div data-zoom className="absolute bottom-3 left-3.5 font-mono text-[11px] text-fg3">
          {Math.round(fit * 100)}%
        </div>
      )}
    </section>
  )
}

const TOOLS: Array<[string, LucideIcon]> = [
  ["Select", MousePointer],
  ["Zoom", ZoomIn],
  ["Hand", Hand],
  ["New board", Frame],
  ["Text", Type],
  ["Shape", Square],
  ["Comment", MessageCircle],
]

// The tools the rail's buttons pick, and what each says on hover.
const TOOL_OF: Record<string, Tool> = { Select: "select", Zoom: "zoom", Text: "text", Shape: "shape" }
const TOOL_TITLE: Record<string, string> = { Zoom: "Zoom: click the video where it should zoom in", Text: "Text: click a design to add text", Shape: "Shape: drag on a design to draw a rectangle" }

// SIZE_LABELS name the sizes in the New board menu.
const SIZE_LABELS: Record<DesignSize, string> = { thumbnail: "Thumbnail", post: "Post", story: "Story", card: "End card" }

interface ToolRailProps {
  onNewDesign?: (size: DesignSize) => void
  onNewVersion?: (aspect: Aspect) => void
  video: { name: string; width: number; height: number } | null // the selected video board
  tool: Tool
  onTool: (tool: Tool) => void
}

function ToolRail({ onNewDesign, onNewVersion, video, tool, onTool }: ToolRailProps) {
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && (e.target as Element | null)?.closest("[data-new-board]")) return
      setMenu(false)
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
    }
  }, [menu])
  return (
    <div role="toolbar" aria-label="Tools" aria-orientation="vertical" className="absolute top-[58px] left-3.5 z-10 flex flex-col gap-0.5 rounded-lg border border-line bg-panel p-[3px]">
      {TOOLS.map(([label, Icon], i) =>
        label === "New board" && onNewDesign ? (
          <div key={label} data-new-board className="relative">
            <button type="button" aria-label={label} aria-expanded={menu} aria-haspopup="menu" title={label} onClick={() => setMenu((m) => !m)} className={`grid size-8 place-items-center rounded-md ${menu ? "bg-raised text-fg" : "text-fg2 hover:bg-raised hover:text-fg"}`}>
              <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {menu && (
              <div role="menu" aria-label="New board" className="absolute top-0 left-[calc(100%+8px)] z-10 flex w-[190px] flex-col rounded-lg border border-line bg-panel p-1">
                {video && onNewVersion && (
                  <>
                    <div className="truncate px-2.5 pt-1.5 pb-1 font-mono text-[11px] text-fg3">versions of {video.name}</div>
                    {(Object.keys(ASPECTS) as Aspect[])
                      .filter((a) => Math.abs(ASPECTS[a].width / ASPECTS[a].height - video.width / video.height) > 0.01)
                      .map((a) => (
                        <button
                          key={a}
                          type="button"
                          role="menuitem"
                          data-aspect={a}
                          onClick={() => {
                            setMenu(false)
                            onNewVersion(a)
                          }}
                          className="flex h-8 items-center justify-between rounded-md px-2.5 text-left text-[13px] text-fg hover:bg-raised"
                        >
                          {a === "9:16" ? "Vertical" : a === "1:1" ? "Square" : a === "4:5" ? "Portrait" : "Wide"}
                          <span className="font-mono text-[11px] text-fg3">{a}</span>
                        </button>
                      ))}
                    <div className="px-2.5 pt-2 pb-1 font-mono text-[11px] text-fg3">designs</div>
                  </>
                )}
                {(Object.keys(DESIGN_SIZES) as DesignSize[]).map((size) => (
                  <button
                    key={size}
                    type="button"
                    role="menuitem"
                    data-size={size}
                    onClick={() => {
                      setMenu(false)
                      onNewDesign(size)
                    }}
                    className="flex h-8 items-center justify-between rounded-md px-2.5 text-left text-[13px] text-fg hover:bg-raised"
                  >
                    {SIZE_LABELS[size]}
                    <span className="font-mono text-[11px] text-fg3">
                      {DESIGN_SIZES[size].width}×{DESIGN_SIZES[size].height}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : TOOL_OF[label] ? (
          <button
            key={label}
            type="button"
            aria-label={label}
            aria-pressed={tool === TOOL_OF[label]}
            title={TOOL_TITLE[label] ?? label}
            onClick={() => onTool(TOOL_OF[label]!)}
            className={`grid size-8 place-items-center rounded-md ${tool === TOOL_OF[label] ? "bg-sulfur-soft text-sulfur-ink" : "text-fg2 hover:bg-raised hover:text-fg"}`}
          >
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : i === 0 ? (
          <button key={label} type="button" aria-label={label} aria-pressed="true" className="grid size-8 place-items-center rounded-md bg-sulfur-soft text-sulfur-ink">
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <button key={label} type="button" aria-label={label} disabled title={`${label} comes with the canvas tools`} className="grid size-8 place-items-center rounded-md text-fg2 disabled:cursor-not-allowed disabled:opacity-45">
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ),
      )}
    </div>
  )
}

// Empty: a page with nothing on it yet. Start with anything: a design of a
// standard size, a video or an image, a file dropped here, or a request.
function Empty({ onOpen, onNewDesign }: { onOpen?: () => void; onNewDesign?: (size: DesignSize) => void }) {
  if (!onOpen) {
    return (
      <div className="grid h-full place-items-center">
        <p className="text-fg2">Open eyeoh in its own window to begin.</p>
      </div>
    )
  }
  return (
    <div data-empty className="grid h-full place-items-center pb-16">
      <div className="flex flex-col items-center gap-7">
        <Mark size={48} />
        {onNewDesign && (
          <div role="group" aria-label="New design" className="flex items-end gap-3">
            {(Object.keys(DESIGN_SIZES) as DesignSize[]).map((size) => {
              const s = DESIGN_SIZES[size]
              const k = 64 / Math.max(s.width, s.height)
              return (
                <button key={size} type="button" data-new-design={size} onClick={() => onNewDesign(size)} className="group flex w-[104px] flex-col items-center gap-2 rounded-lg p-2.5 hover:bg-panel">
                  <span className="grid h-16 place-items-center">
                    <span className="block rounded-[3px] border border-boardline bg-panel group-hover:border-sulfur" style={{ width: Math.round(s.width * k), height: Math.round(s.height * k) }} />
                  </span>
                  <span className="text-[12.5px] text-fg">{SIZE_LABELS[size]}</span>
                  <span className="-mt-1.5 font-mono text-[10.5px] text-fg3">
                    {s.width}×{s.height}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <button type="button" onClick={onOpen} className="h-9 rounded-md bg-primary px-4 text-[13px] font-semibold text-on-primary hover:brightness-110">
          Open a video or image
        </button>
        <span className="font-mono text-[11px] text-fg3">or drop a file here · or ask eyeoh below</span>
      </div>
    </div>
  )
}

interface BoardProps {
  board: Board
  selected: boolean
  tool: Tool
  onSelect: () => void
  onReframe: (x: number, y: number) => void
  onZoomAt: (x: number, y: number) => void
  onPlayer: (player: CutPlayer | null) => void
  onPlaybackError: () => void
}

function VideoBoard({ board, selected, tool, onSelect, onReframe, onZoomAt, onPlayer, onPlaybackError }: BoardProps) {
  // The board takes its output's shape once it has one; the recording's
  // until then.
  const w = board.cut?.output.width || board.info?.width || 16
  const h = board.cut?.output.height || board.info?.height || 9
  // An explicit width and height: the column would stretch a frame sized by
  // aspect-ratio to the width of its label.
  const size = h > w ? { width: Math.round((300 * w) / h), height: 300 } : { width: 480, height: Math.round((480 * h) / w) }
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
  const captions = useMemo(() => (board.cut?.captions.enabled && words && board.sourceId ? captionLines(words, board.cut.clips, board.sourceId) : null), [board.cut, words, board.sourceId])
  const ref = useInView(selected)
  const cut = board.cut
  const camera = useMemo<CameraSetup | null>(
    () => (cut && board.info ? { framing: cut.framing, zooms: cut.zooms, source: { width: board.info.width, height: board.info.height }, output: { width: cut.output.width, height: cut.output.height } } : null),
    [cut, board.info],
  )
  return (
    <div ref={ref} data-board={cut?.id ?? ""} data-import={state} data-duration={duration} data-export={board.exporting !== undefined ? "running" : undefined} className="flex flex-col gap-2" style={{ width: size.width }}>
      <div className="flex items-baseline gap-2.5 font-mono text-[11px] whitespace-nowrap">
        <span className={selected ? "text-sulfur-ink" : "text-fg2"}>{board.cut?.name ?? stem(board.video.name)}</span>
        <span className={board.importError ? "text-lava" : "text-fg3"}>{meta}</span>
      </div>
      {progress && (
        <div role="progressbar" aria-label={`${progress.what} ${board.video.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.at * 100)} className="-mt-1 h-[2px] overflow-hidden rounded-full bg-line">
          <div className="h-full bg-sulfur transition-[width] duration-300" style={{ width: `${progress.at * 100}%` }} />
        </div>
      )}
      <button
        type="button"
        aria-label={`Select ${board.video.name}`}
        aria-pressed={selected}
        onClick={onSelect}
        style={size}
        className={`relative overflow-hidden rounded-[3px] bg-black ${selected ? "outline-[1.5px] outline-offset-[3px] outline-sulfur outline-solid" : "ring-1 ring-boardline"}`}
      >
        <Stage
          src={board.index?.proxy ?? board.video.url}
          clips={board.cut?.clips ?? null}
          captions={captions}
          layers={board.cut?.layers ?? []}
          output={board.cut?.output ?? null}
          camera={camera}
          interaction={!selected ? "none" : tool === "zoom" ? "zoom" : camera && camera.framing.mode === "fill" && Math.abs(camera.source.width / camera.source.height - camera.output.width / camera.output.height) > 0.01 ? "reframe" : "none"}
          onReframe={onReframe}
          onZoomAt={onZoomAt}
          onPlayer={onPlayer}
          onPlaybackError={onPlaybackError}
        />
        {board.cut?.clips.length === 0 && <span className="absolute inset-0 grid place-items-center font-mono text-[11px] text-fg3">everything is cut</span>}
        {board.error && <span className="absolute inset-x-3 bottom-3 rounded bg-chrome/90 px-2 py-1 text-left font-mono text-[11px] text-lava">{board.error}</span>}
      </button>
    </div>
  )
}

interface StageProps {
  src: string
  clips: Clip[] | null
  captions: CaptionLine[] | null
  layers: Layer[]
  output: Output | null
  camera: CameraSetup | null
  // What pressing on the stage does: drag to move a fill's crop, click to
  // add a zoom there, or nothing (the board is just selected).
  interaction: "none" | "reframe" | "zoom"
  onReframe: (x: number, y: number) => void
  onZoomAt: (x: number, y: number) => void
  onPlayer: (p: CutPlayer | null) => void
  onPlaybackError: () => void
}

// Stage plays a board's cut: two video elements of the same file, which the
// player switches between at each cut, with the captions drawn over them.
function Stage({ src, clips, captions, layers, output, camera, interaction, onReframe, onZoomAt, onPlayer, onPlaybackError }: StageProps) {
  const a = useRef<HTMLVideoElement | null>(null)
  const b = useRef<HTMLVideoElement | null>(null)
  const player = useRef<CutPlayer | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const viewport = useRef<HTMLDivElement | null>(null)
  const lens = useRef<HTMLDivElement | null>(null)
  // The camera, and while dragging a fill's crop, the framing being dragged.
  const setup = useRef(camera)
  setup.current = camera
  const dragging = useRef<{ x0: number; y0: number; from: Framing; framing: Framing; moved: boolean } | null>(null)
  const swallowClick = useRef(false)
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
        const live = dragging.current ? { ...c, framing: dragging.current.framing } : c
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
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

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

  const handlers =
    interaction === "none"
      ? {}
      : {
          onPointerDown: (e: React.PointerEvent) => {
            if (interaction !== "reframe" || !setup.current) return
            e.currentTarget.setPointerCapture(e.pointerId)
            dragging.current = { x0: e.clientX, y0: e.clientY, from: setup.current.framing, framing: setup.current.framing, moved: false }
          },
          onPointerMove: (e: React.PointerEvent) => {
            const d = dragging.current
            const c = setup.current
            const box = root.current
            if (!d || !c || !box) return
            const dx = e.clientX - d.x0
            const dy = e.clientY - d.y0
            if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true
            // Dragging the picture right moves the crop left.
            const r = cameraAt({ ...c, zooms: [] }, 0)
            const clamp = (v: number) => Math.min(1, Math.max(0, v))
            d.framing = { ...d.from, x: clamp(d.from.x - (dx / box.clientWidth) * r.w), y: clamp(d.from.y - (dy / box.clientHeight) * r.h) }
          },
          onPointerUp: () => {
            const d = dragging.current
            dragging.current = null
            if (d?.moved) {
              swallowClick.current = true
              onReframe(Number(d.framing.x.toFixed(3)), Number(d.framing.y.toFixed(3)))
            }
          },
          onClickCapture: (e: React.MouseEvent) => {
            if (swallowClick.current) {
              swallowClick.current = false
              e.stopPropagation()
              return
            }
            if (interaction === "zoom") {
              const p = where(e)
              if (p) onZoomAt(Number(p.x.toFixed(3)), Number(p.y.toFixed(3)))
            }
          },
        }

  return (
    <div ref={root} data-stage className={`absolute inset-0 ${interaction === "zoom" ? "cursor-zoom-in" : interaction === "reframe" ? "cursor-grab active:cursor-grabbing" : ""}`} {...handlers}>
      <div ref={viewport} className="absolute inset-0 overflow-hidden">
        <div ref={lens} className="absolute inset-0">
          <video ref={a} src={src} preload="auto" playsInline onError={onPlaybackError} className={`absolute inset-0 size-full ${camera ? "object-fill" : "object-contain"}`} />
          <video ref={b} src={src} preload="auto" playsInline className={`absolute inset-0 size-full ${camera ? "object-fill" : "object-contain"}`} />
        </div>
      </div>
      {output && layers.length > 0 && <LayerFrames layers={layers} output={output} player={player} />}
      {captions && <CaptionCanvas lines={captions} player={player} />}
    </div>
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
function CaptionCanvas({ lines, player }: { lines: CaptionLine[]; player: RefObject<CutPlayer | null> }) {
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
        const key = `${w}×${h} ${at?.line} ${at?.word}`
        if (key !== last && w > 0 && h > 0) {
          last = key
          if (c.width !== w) c.width = w
          if (c.height !== h) c.height = h
          const ctx = c.getContext("2d")!
          ctx.clearRect(0, 0, w, h)
          const line = at ? lines[at.line]! : null
          if (line && at) drawCaption(ctx, line, at.word, w, h)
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
  }, [lines, player])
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

// Where a selected design's room starts and ends: clear of the tools and
// layers on the left, and of the inspector on the right.
const DESIGN_LEFT = 60 + LAYERS_WIDTH + 28
const DESIGN_RIGHT = 16 + INSPECTOR_WIDTH + 28

// fitScale is the scale that fits a design in a box: never past 2× (a small
// design shouldn't blur), and never below a sliver.
function fitScale(d: DesignBoard, width: number, height: number): number {
  return Math.max(0.05, Math.min(2, width / d.width, height / d.height))
}

interface DesignBoardProps {
  design: DesignBoard
  selected: boolean
  scale: number | null // when selected: fitted to the canvas
  exporting: number | undefined
  element: string | null
  tool: DesignTool
  onToolDone: () => void
  onSelect: () => void
  onElement: (path: string | null) => void
  onChange: (change: { html?: string; css?: string }, label: string) => void
  onEditor: (editor: DesignEditor | null) => void
  onDropImage: (file: File, at: { x: number; y: number }) => void
}

// DesignBoardView is a design board on the canvas, drawn as export draws it,
// and edited by hand once it's selected.
function DesignBoardView({ design, selected, scale, exporting, element, tool, onToolDone, onSelect, onElement, onChange, onEditor, onDropImage }: DesignBoardProps) {
  // Fitted to the canvas when selected, for working on it; a thumbnail's
  // size otherwise.
  const width = scale !== null ? Math.round(design.width * scale) : design.width >= design.height ? 480 : Math.round((300 * design.width) / design.height)
  const height = Math.round((width * design.height) / design.width)
  const ref = useInView(selected)
  return (
    <div ref={ref} data-design={design.id} data-export={exporting !== undefined ? "running" : undefined} className="flex flex-col gap-2" style={{ width }}>
      <div className="flex items-baseline gap-2.5 font-mono text-[11px] whitespace-nowrap">
        <span className={selected ? "text-sulfur-ink" : "text-fg2"}>{design.name}</span>
        <span className="text-fg3">{exporting !== undefined ? `exporting · ${Math.round(exporting * 100)}%` : `design · ${design.width}×${design.height}`}</span>
      </div>
      <div
        role="button"
        tabIndex={selected ? -1 : 0}
        aria-label={`Select ${design.name}`}
        aria-pressed={selected}
        onClick={selected ? undefined : onSelect}
        onKeyDown={(e) => !selected && (e.key === "Enter" || e.key === " ") && onSelect()}
        style={{ width, height }}
        className={`relative rounded-[3px] bg-white ${selected ? "outline-[1.5px] outline-offset-[3px] outline-sulfur outline-solid" : "cursor-pointer overflow-hidden ring-1 ring-boardline"}`}
      >
        <div className={`absolute inset-0 rounded-[3px] ${selected ? "" : "overflow-hidden"}`}>
          <DesignSurface design={design} scale={width / design.width} active={selected} tool={tool} selected={element} onSelect={onElement} onChange={onChange} onEditor={onEditor} onToolDone={onToolDone} onDropImage={onDropImage} />
        </div>
      </div>
    </div>
  )
}

// useInView scrolls a board into view when it becomes selected, such as a
// design the AI just made below the fold.
function useInView(selected: boolean) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    // Centred: a selected design is fitted to the canvas's height, so
    // "nearest" would leave its bottom under the ask bar.
    if (selected) void ref.current?.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" })
  }, [selected])
  return ref
}
