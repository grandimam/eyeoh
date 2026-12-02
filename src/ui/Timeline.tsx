import { AudioLines, ChevronLeft, ChevronRight, Film, Layers, Music, Scissors, Sparkles, Trash2, X, ZoomIn } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type React from "react"
import { clipStarts } from "../shared/edit"
import type { VideoIndex } from "../shared/media-index"
import type { VideoBoard } from "../shared/project"
import { formatTimecode } from "./format"
import type { Clock } from "./types"

interface Props {
  cut: VideoBoard
  clock: Clock
  indexes: Record<string, VideoIndex> // each recording the cut plays, by source id
  names: Record<string, string> // and their names
  onSeek: (boardMs: number) => void
  onRemoveZoom: (id: string) => void
  onRemoveEffect?: (id: string) => void
  // A registry tool on this board (split_clip, trim_clip, move_clip,
  // delete_clip): the same ones the agent uses.
  onTool?: (name: string, args: Record<string, unknown>) => void
  layers?: ReactNode // the layer chips, laid out in time
}

const PEAKS_PER_SECOND = 50 // as the worker reads them
const peaksCache = new Map<string, Promise<Uint8Array | null>>()

// peaksOf fetches a recording's waveform once.
function peaksOf(sourceId: string): Promise<Uint8Array | null> {
  let p = peaksCache.get(sourceId)
  if (!p) {
    p = (window.eyeoh?.peaks(sourceId) ?? Promise.resolve(""))
      .then((b64) => (b64 ? Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) : null))
      .catch(() => {
        peaksCache.delete(sourceId)
        return null
      })
    peaksCache.set(sourceId, p)
  }
  return p
}

const STEPS = [500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000]

// Timeline: the cut as a video editor's tracks, in the cut's time: its clips
// with their shots' frames, the sound of what plays (and music under it),
// the layers and zooms over it, and a playhead to click or drag.
export function Timeline({ cut, clock, indexes, names, onSeek, onRemoveZoom, onRemoveEffect, onTool, layers }: Props) {
  const area = useRef<HTMLDivElement | null>(null)
  const wave = useRef<HTMLCanvasElement | null>(null)
  const [width, setWidth] = useState(0)
  const [peaks, setPeaks] = useState<Record<string, Uint8Array | null>>({})
  const starts = useMemo(() => clipStarts(cut.clips), [cut.clips])
  const total = Math.max(1, starts[starts.length - 1] ?? 0)
  const sources = useMemo(() => [...new Set(cut.clips.map((c) => c.source))], [cut.clips])
  const several = sources.length > 1
  const x = (ms: number) => `${(Math.min(Math.max(ms, 0), total) / total) * 100}%`

  useEffect(() => {
    const el = area.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    let live = true
    for (const s of sources) if (!(s in peaks)) void peaksOf(s).then((p) => live && setPeaks((m) => ({ ...m, [s]: p })))
    return () => {
      live = false
    }
  }, [sources, peaks])

  // The waveform of what plays, clip by clip.
  useEffect(() => {
    const c = wave.current
    if (!c || width === 0) return
    const dpr = window.devicePixelRatio || 1
    const h = c.clientHeight
    c.width = Math.round(width * dpr)
    c.height = Math.round(h * dpr)
    const g = c.getContext("2d")
    if (!g) return
    g.scale(dpr, dpr)
    g.clearRect(0, 0, width, h)
    g.fillStyle = getComputedStyle(c).color
    const gain = Math.min(2, cut.audio.volume / 100)
    cut.clips.forEach((clip, i) => {
      const p = peaks[clip.source]
      if (!p) return
      const x0 = (starts[i]! / total) * width
      const x1 = ((starts[i]! + clip.outMs - clip.inMs) / total) * width
      for (let px = Math.floor(x0); px < x1; px++) {
        // The loudest peak under this pixel.
        const from = clip.inMs + ((px - x0) / (x1 - x0)) * (clip.outMs - clip.inMs)
        const to = clip.inMs + ((px + 1 - x0) / (x1 - x0)) * (clip.outMs - clip.inMs)
        let max = 0
        for (let k = Math.floor((from / 1000) * PEAKS_PER_SECOND); k <= Math.floor((to / 1000) * PEAKS_PER_SECOND) && k < p.length; k++) max = Math.max(max, p[k]!)
        const bar = Math.max(1, (Math.min(255, max * gain) / 255) * (h - 2))
        g.fillRect(px, (h - bar) / 2, 1, bar)
      }
    })
  }, [peaks, cut.clips, cut.audio.volume, starts, total, width])

  // Click or drag on the tracks to move the playhead.
  const seekAt = (clientX: number) => {
    const r = area.current?.getBoundingClientRect()
    if (!r || r.width === 0) return
    onSeek(Math.round((Math.min(Math.max(clientX - r.left, 0), r.width) / r.width) * total))
  }
  const dragging = useRef(false)

  // A clip picked by hand, and an edge being dragged to trim it.
  const [picked, setPicked] = useState<number | null>(null)
  const [trim, setTrim] = useState<{ i: number; edge: "in" | "out"; delta: number } | null>(null)
  useEffect(() => setPicked((p) => (p !== null && p < cut.clips.length ? p : null)), [cut.clips.length])
  const msPerPx = width > 0 ? total / width : 0
  const startTrim = (e: React.PointerEvent, i: number, edge: "in" | "out") => {
    if (!onTool) return
    e.stopPropagation()
    e.preventDefault()
    const x0 = e.clientX
    let delta = 0
    const move = (ev: PointerEvent) => {
      delta = Math.round((ev.clientX - x0) * msPerPx)
      setTrim({ i, edge, delta })
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      setTrim(null)
      if (Math.abs(delta) < 20) return
      const c = cut.clips[i]!
      onTool("trim_clip", edge === "in" ? { clip: i + 1, in_ms: Math.max(0, c.inMs + delta) } : { clip: i + 1, out_ms: Math.max(0, c.outMs + delta) })
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }
  const tool = (name: string, args: Record<string, unknown>) => onTool?.(name, args)

  const step = STEPS.find((s) => (s / total) * width >= 64) ?? STEPS[STEPS.length - 1]!
  const ticks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step)
  const label = "grid w-7 flex-none place-items-center text-fg3"
  const music = cut.audio.music
  const fadeIn = cut.fade.inMs > 0 ? cut.fade.inMs : 0
  const fadeOut = cut.fade.outMs > 0 ? cut.fade.outMs : 0

  return (
    <div data-timeline className="flex flex-none flex-col gap-1 select-none">
      {onTool && (
        <div data-clip-tools className="flex h-6 items-center gap-1 pl-7 text-[11px] text-fg2">
          <button type="button" data-split onClick={() => tool("split_clip", { at_ms: Math.round(clock.ms) })} title="Split the clip at the playhead (S, with the timeline focused)" className="flex h-6 items-center gap-1 rounded-md px-2 hover:bg-raised hover:text-fg">
            <Scissors size={12} strokeWidth={1.75} aria-hidden="true" />
            Split
          </button>
          {picked !== null && (
            <>
              <span className="mx-1 text-fg3">
                clip {picked + 1} of {cut.clips.length}
              </span>
              <button type="button" aria-label="Move the clip left" disabled={picked === 0} onClick={() => (tool("move_clip", { clip: picked + 1, to: picked }), setPicked(picked - 1))} className="grid size-6 place-items-center rounded-md hover:bg-raised hover:text-fg disabled:opacity-35">
                <ChevronLeft size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button type="button" aria-label="Move the clip right" disabled={picked === cut.clips.length - 1} onClick={() => (tool("move_clip", { clip: picked + 1, to: picked + 2 }), setPicked(picked + 1))} className="grid size-6 place-items-center rounded-md hover:bg-raised hover:text-fg disabled:opacity-35">
                <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button type="button" data-delete-clip disabled={cut.clips.length === 1} onClick={() => (tool("delete_clip", { clip: picked + 1 }), setPicked(null))} className="flex h-6 items-center gap-1 rounded-md px-2 hover:bg-raised hover:text-lava disabled:opacity-35">
                <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
                Delete
              </button>
              <span className="ml-1 text-fg3">drag its edges to trim</span>
            </>
          )}
        </div>
      )}
      <div className="flex">
        <span className={label} />
        <div
          ref={area}
          role="slider"
          aria-label="Timeline"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={Math.round(clock.ms)}
          aria-valuetext={formatTimecode(clock.ms).join("")}
          tabIndex={0}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button, [data-layer-editor], input")) return
            dragging.current = true
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // a pointer the page doesn't know (a script's)
            }
            seekAt(e.clientX)
          }}
          onPointerMove={(e) => dragging.current && seekAt(e.clientX)}
          onPointerUp={() => (dragging.current = false)}
          onKeyDown={(e) => {
            if (onTool && e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey) {
              e.preventDefault()
              e.stopPropagation()
              tool("split_clip", { at_ms: Math.round(clock.ms) })
              return
            }
            if (onTool && picked !== null && (e.key === "Backspace" || e.key === "Delete")) {
              e.preventDefault()
              e.stopPropagation()
              tool("delete_clip", { clip: picked + 1 })
              return
            }
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault()
              onSeek(Math.min(Math.max(clock.ms + (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 5000 : 1000), 0), total))
            }
          }}
          className="relative h-4 flex-1 cursor-text outline-none"
        >
          {ticks.map((t) => (
            <span key={t} className="t-tc absolute top-0 h-full border-l border-line pl-1 text-[9.5px] leading-4 text-fg3" style={{ left: x(t) }}>
              {step < 1000 ? formatTimecode(t).join("") : formatTimecode(t)[0]}
            </span>
          ))}
          <Playhead at={x(clock.ms)} tall />
        </div>
      </div>

      {/* The video: each clip, with the frames of its shots. */}
      <div className="flex">
        <span className={label} title="Video">
          <Film size={12} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className="relative h-10 flex-1" onPointerDown={(e) => seekAt(e.clientX)}>
          {cut.clips.map((c, i) => {
            const shots = indexes[c.source]?.shots ?? []
            const len = c.outMs - c.inMs
            // While an edge is dragged, the clip as it would be.
            const t = trim?.i === i ? trim : null
            const left = starts[i]! + (t?.edge === "in" ? t.delta : 0)
            const shown = len + (t ? (t.edge === "in" ? -t.delta : t.delta) : 0)
            return (
              <div
                key={`${i}-${c.inMs}`}
                data-clip={i}
                data-picked={picked === i ? "" : undefined}
                onPointerDown={() => onTool && setPicked(i)}
                className={`absolute inset-y-0 overflow-hidden rounded-[3px] bg-raised ${picked === i ? "z-[5] ring-2 ring-sulfur" : "ring-1 ring-black/25 ring-inset"}`}
                style={{ left: x(left), width: `calc(${x(Math.max(0, shown))} - 1px)` }}
              >
                <div className="flex h-full">
                  {shots
                    .map((s, si) => ({ s, si, from: Math.max(s.startMs, c.inMs), to: Math.min(s.endMs, c.outMs) }))
                    .filter((o) => o.to > o.from)
                    .map((o) => (
                      <div key={o.si} data-shot={`${c.source}:${o.si}`} className="h-full flex-none overflow-hidden border-r border-black/30" style={{ width: `${((o.to - o.from) / len) * 100}%` }}>
                        <img src={o.s.frame} alt="" draggable={false} className="h-full w-full object-cover opacity-90" />
                      </div>
                    ))}
                </div>
                {several && <span className="absolute top-0.5 left-1 max-w-[90%] truncate rounded-[3px] bg-black/55 px-1 text-[9.5px] text-white">{names[c.source] ?? "recording"}</span>}
                {picked === i && onTool && (
                  <>
                    <span data-trim="in" onPointerDown={(e) => startTrim(e, i, "in")} title="Drag to trim its start" className="absolute inset-y-0 left-0 w-2 cursor-ew-resize bg-sulfur/80" />
                    <span data-trim="out" onPointerDown={(e) => startTrim(e, i, "out")} title="Drag to trim its end" className="absolute inset-y-0 right-0 w-2 cursor-ew-resize bg-sulfur/80" />
                  </>
                )}
              </div>
            )
          })}
          {fadeIn > 0 && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-black/70 to-transparent" style={{ width: x(fadeIn) }} />}
          {fadeOut > 0 && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l from-black/70 to-transparent" style={{ width: x(fadeOut) }} />}
          <Playhead at={x(clock.ms)} />
        </div>
      </div>

      {/* The sound of what plays, and music under it. */}
      <div className="flex">
        <span className={label} title="Audio">
          <AudioLines size={12} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div data-audio-track className="relative h-8 flex-1 rounded-[3px] bg-raised/60" onPointerDown={(e) => seekAt(e.clientX)}>
          <canvas ref={wave} aria-hidden="true" className="absolute inset-0 size-full text-fg3" />
          <Playhead at={x(clock.ms)} />
        </div>
      </div>
      {music && (
        <div className="flex">
          <span className={label} title="Music">
            <Music size={11} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="relative h-4 flex-1" onPointerDown={(e) => seekAt(e.clientX)}>
            <div data-music-track className="absolute inset-0 flex items-center truncate rounded-[3px] bg-sulfur-soft px-1.5 text-[9.5px] text-sulfur-ink">
              {music.file.split("/").pop()} · {music.volume}%{music.duck ? " · dips under speech" : ""}
            </div>
            <Playhead at={x(clock.ms)} />
          </div>
        </div>
      )}

      {/* The library's looks, effects and transitions on it. */}
      {cut.effects.length > 0 && (
        <div className="flex">
          <span className={label} title="Effects">
            <Sparkles size={11} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div role="list" aria-label="Effects" className="relative h-6 flex-1">
            {cut.effects.map((e) => (
              <div role="listitem" key={e.id} data-applied-effect={e.slug} className={`absolute inset-y-0 flex items-center overflow-hidden rounded-[4px] text-[10.5px] ${e.kind === "look" ? "bg-sulfur-soft text-sulfur-ink" : "bg-raised text-fg2"}`} style={{ left: x(e.fromMs), width: `max(calc(${x((e.toMs ?? total) - e.fromMs)} - 1px), 48px)` }}>
                <button type="button" onClick={() => onSeek(e.fromMs)} className="h-full min-w-0 flex-1 truncate pl-1.5 text-left hover:text-fg" title={`${e.name} (${e.kind}): play from it`}>
                  {e.name}
                </button>
                {onRemoveEffect && (
                  <button type="button" aria-label={`Remove ${e.name}`} onClick={() => onRemoveEffect(e.id)} className="grid h-full flex-none place-items-center px-1 opacity-60 hover:text-lava hover:opacity-100">
                    <X size={11} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* What's drawn over it, and zooms. */}
      {layers && (
        <div className="flex">
          <span className={label} title="Layers">
            <Layers size={11} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="relative min-h-6 flex-1">{layers}</div>
        </div>
      )}
      {cut.zooms.length > 0 && (
        <div className="flex">
          <span className={label} title="Zooms">
            <ZoomIn size={11} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div role="list" aria-label="Zooms" className="relative h-6 flex-1">
            {cut.zooms.map((z) => (
              <div role="listitem" key={z.id} data-zoom={z.id} className="group/zoom absolute inset-y-0 flex items-center overflow-hidden rounded-[4px] bg-raised text-[10.5px] text-fg2" style={{ left: x(z.atMs), width: `max(${x(z.durationMs)}, 64px)` }}>
                <button type="button" onClick={() => onSeek(z.atMs)} className="h-full min-w-0 flex-1 truncate pl-1.5 text-left hover:text-fg" title={`Zoom ${z.scale}× at ${formatTimecode(z.atMs)[0]}: play from it`}>
                  {z.scale}× zoom
                </button>
                <button type="button" aria-label={`Remove the zoom at ${formatTimecode(z.atMs)[0]}`} onClick={() => onRemoveZoom(z.id)} className="grid h-full flex-none place-items-center px-1 text-fg3 hover:text-lava">
                  <X size={11} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Playhead({ at, tall }: { at: string; tall?: boolean }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-10 w-[1.5px] -translate-x-1/2 bg-sulfur" style={{ left: at }}>
      {tall && <span className="absolute -top-px left-1/2 size-2 -translate-x-1/2 rotate-45 bg-sulfur" />}
    </span>
  )
}
