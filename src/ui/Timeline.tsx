import { AudioLines, ChevronLeft, ChevronRight, Film, Layers, Loader2, Music, PictureInPicture2, Ratio, Scissors, Sparkles, Trash2, Volume2, VolumeX, X, ZoomIn } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type React from "react"
import { clipStarts } from "../shared/edit"
import type { PointedAt } from "../shared/ipc"
import type { VideoIndex } from "../shared/media-index"
import { ASPECTS, type Aspect, type VideoBoard } from "../shared/project"
import type { Place } from "../shared/tools"
import { ASSET_MIME, type DraggedAsset } from "./drag"
import { formatTimecode } from "./format"
import type { Clock } from "./types"

// A stretch of the cut, in its time.
export interface Span {
  fromMs: number
  toMs: number
}

// How something goes into a video: in sequence (a clip), on top, or as a
// sound.
export type AddHow = "clip" | "top" | "sound"

// What can go in, from the project: refs are what onAdd is given (a
// recording's source id; a file's path in the folder; "board:<id>" for
// another video; "design:<id>" for a design).
export interface TimelineMedia {
  recordings: Array<{ ref: string; name: string; frame?: string; durationMs: number }>
  pictures: Array<{ ref: string; name: string; url: string }>
  sounds: Array<{ ref: string; name: string }>
  videos: Array<{ ref: string; name: string }>
  designs: Array<{ ref: string; name: string }>
}

// Making a new video from this one: a shape (a stretch of it, or all of
// it), or asking jovio to.
export type Transform = { kind: "shape"; aspect: Aspect; range?: Span } | { kind: "ask"; request: string }

// What a right-click is on, and which of the menu's lists it shows.
type MenuTarget = { kind: "clip"; i: number } | { kind: "top"; id: string } | { kind: "sound"; id: string } | { kind: "range" } | { kind: "lane" }
type MenuView = "main" | "add-clip" | "add-top" | "add-sound" | "transform"

interface Props {
  cut: VideoBoard
  clock: Clock
  indexes: Record<string, VideoIndex> // each recording the cut plays, by source id
  names: Record<string, string> // and their names
  onSeek: (boardMs: number) => void
  onRemoveZoom: (id: string) => void
  onRemoveEffect?: (id: string) => void
  // A registry tool on this board (split_clip, trim_clip, move_clip,
  // delete_clip, cut_range, update_overlay…): the same ones the agent uses.
  onTool?: (name: string, args: Record<string, unknown>) => void
  layers?: ReactNode // the layer chips, laid out in time
  // A stretch picked on the ruler, kept by the window.
  range?: Span | null
  onRange?: (r: Span | null) => void
  media?: TimelineMedia
  onAdd?: (how: AddHow, ref: string, atMs: number, durationMs?: number) => Promise<void>
  onTransform?: (t: Transform) => void
  // Point and ask: something on the timeline to ask jovio about, and where on
  // screen to ask. In point mode (the tool), a click on a clip, something
  // on top or a sound asks about it.
  onPoint?: (p: PointedAt, at: { x: number; y: number }) => void
  pointMode?: boolean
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

// The filmstrip's frames: how wide each one is, in px.
const TILE = 58

// Film's sprocket holes, along each edge of a clip: light through the
// holes in the dark base.
const SPROCKETS: React.CSSProperties = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Crect x='3.5' y='2' width='5' height='4' rx='1.2' fill='%23efe6d6' fill-opacity='.82'/%3E%3C/svg%3E")`,
  backgroundRepeat: "repeat-x",
  backgroundSize: "12px 8px",
}

// The waveform's bars: their width and the space between them, in px.
const BAR = 2
const BAR_STEP = 3.5

const STEPS = [500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000]

// Timeline: the cut as a video editor's tracks, in the cut's time: its clips
// as filmstrips of their shots' frames, the sound of what plays as a
// waveform (and music under it), the layers and zooms over it, and a
// playhead to click or drag. What has played is lit; what's ahead is muted.
export function Timeline({ cut, clock, indexes, names, onSeek, onRemoveZoom, onRemoveEffect, onTool, layers, range: rangeProp, onRange, media, onAdd, onTransform, onPoint, pointMode }: Props) {
  const area = useRef<HTMLDivElement | null>(null)
  const wave = useRef<HTMLCanvasElement | null>(null)
  const lit = useRef<HTMLCanvasElement | null>(null)
  const [width, setWidth] = useState(0)
  const [peaks, setPeaks] = useState<Record<string, Uint8Array | null>>({})
  // The waveform takes the theme's colours, so it's redrawn when it changes.
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? "")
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

  useEffect(() => {
    const root = document.documentElement
    const mo = new MutationObserver(() => setTheme(root.dataset.theme ?? ""))
    mo.observe(root, { attributes: true, attributeFilter: ["data-theme"] })
    return () => mo.disconnect()
  }, [])

  // The waveform of what plays, clip by clip: rounded bars, mirrored, each
  // the loudest moment under it. It's drawn twice, quiet and lit; the lit
  // one shows up to the playhead.
  useEffect(() => {
    const quiet = wave.current
    const hot = lit.current
    if (!quiet || !hot || width === 0) return
    const dpr = window.devicePixelRatio || 1
    const h = quiet.clientHeight
    const gain = Math.min(2, cut.audio.volume / 100)
    const n = Math.floor(width / BAR_STEP)
    const heights: Array<number | null> = []
    for (let b = 0; b < n; b++) {
      const t0 = ((b * BAR_STEP) / width) * total
      const t1 = (((b + 1) * BAR_STEP) / width) * total
      let max: number | null = null
      cut.clips.forEach((clip, i) => {
        const s = starts[i]!
        const e = s + clip.outMs - clip.inMs
        const p = peaks[clip.source]
        if (!p || e <= t0 || s >= t1) return
        const from = clip.inMs + Math.max(t0, s) - s
        const to = clip.inMs + Math.min(t1, e) - s
        for (let k = Math.floor((from / 1000) * PEAKS_PER_SECOND); k <= Math.floor((to / 1000) * PEAKS_PER_SECOND) && k < p.length; k++) max = Math.max(max ?? 0, p[k]!)
      })
      heights.push(max === null ? null : Math.max(2, (Math.min(255, max * gain) / 255) * (h - 4)))
    }
    const css = getComputedStyle(document.documentElement)
    const sulfur = css.getPropertyValue("--color-sulfur").trim() || "#6e79e0"
    const lava = css.getPropertyValue("--color-sulfur-ink").trim() || "#9aa2f0"
    for (const c of [quiet, hot]) {
      c.width = Math.round(width * dpr)
      c.height = Math.round(h * dpr)
      const g = c.getContext("2d")
      if (!g) continue
      g.scale(dpr, dpr)
      g.clearRect(0, 0, width, h)
      if (c === hot) {
        // The accent at the middle, lighter at the tips: a glow.
        const flame = g.createLinearGradient(0, 0, 0, h)
        flame.addColorStop(0, lava)
        flame.addColorStop(0.5, sulfur)
        flame.addColorStop(1, lava)
        g.fillStyle = flame
      } else {
        g.fillStyle = getComputedStyle(c).color
        g.globalAlpha = 0.5
      }
      g.beginPath()
      heights.forEach((bh, b) => bh !== null && g.roundRect(b * BAR_STEP, (h - bh) / 2, BAR, bh, BAR / 2))
      g.fill()
    }
  }, [peaks, cut.clips, cut.audio.volume, starts, total, width, theme])

  // Click or drag on the tracks to move the playhead.
  const seekAt = (clientX: number) => {
    const r = area.current?.getBoundingClientRect()
    if (!r || r.width === 0) return
    onSeek(Math.round((Math.min(Math.max(clientX - r.left, 0), r.width) / r.width) * total))
  }
  // scrub moves the playhead with the pointer, from a press until it's let
  // go: the playhead grabbed anywhere, or a drag along a track.
  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    seekAt(e.clientX)
    const move = (ev: PointerEvent) => seekAt(ev.clientX)
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }
  const grab = (e: React.PointerEvent) => {
    e.stopPropagation()
    scrub(e)
  }
  const msAt = (clientX: number) => {
    const r = area.current?.getBoundingClientRect()
    if (!r || r.width === 0) return 0
    return Math.round((Math.min(Math.max(clientX - r.left, 0), r.width) / r.width) * total)
  }
  const picking = useRef<{ x0: number; from: number; on: boolean } | null>(null)
  // The stretch: the window's, or this timeline's own without one.
  const [ownRange, setOwnRange] = useState<Span | null>(null)
  const range = rangeProp !== undefined ? rangeProp : ownRange
  const setRange = (r: Span | null) => (onRange ? onRange(r) : setOwnRange(r))
  // Something on top or a sound picked by hand, and one being dragged.
  const [pickedTop, setPickedTop] = useState<string | null>(null)
  const [pickedSound, setPickedSound] = useState<string | null>(null)
  useEffect(() => setPickedTop((p) => (p && cut.overlays.some((o) => o.id === p) ? p : null)), [cut.overlays])
  useEffect(() => setPickedSound((p) => (p && cut.sounds.some((x) => x.id === p) ? p : null)), [cut.sounds])
  // Something being put in, and where a drag would drop it.
  const [adding, setAdding] = useState<{ lane: AddHow; ms: number; name: string } | null>(null)
  const [drop, setDrop] = useState<{ lane: AddHow; ms: number } | null>(null)
  const add = (how: AddHow, ref: string, atMs: number, name: string, durationMs?: number) => {
    if (!onAdd) return
    setAdding({ lane: how, ms: atMs, name })
    void onAdd(how, ref, atMs, durationMs).finally(() => setAdding(null))
  }
  // A drop from Media: a recording or a picture in sequence or on top, a
  // sound as a sound.
  const dropProps = (lane: AddHow) =>
    onAdd
      ? {
          onDragOver: (e: React.DragEvent) => {
            if (!e.dataTransfer.types.includes(ASSET_MIME)) return
            e.preventDefault()
            e.dataTransfer.dropEffect = "copy"
            setDrop({ lane, ms: msAt(e.clientX) })
          },
          onDragLeave: () => setDrop(null),
          onDrop: (e: React.DragEvent) => {
            setDrop(null)
            const raw = e.dataTransfer.getData(ASSET_MIME)
            if (!raw) return
            e.preventDefault()
            let asset: DraggedAsset
            try {
              asset = JSON.parse(raw) as DraggedAsset
            } catch {
              return
            }
            const ref = asset.kind === "recording" ? asset.sourceId : asset.path
            const name = asset.path.split("/").pop() ?? asset.path
            const sound = /\.(mp3|wav|m4a|aac|aiff?|flac|ogg|opus)$/i.test(asset.path)
            if (lane === "sound" ? !sound : sound) return
            add(lane, ref, msAt(e.clientX), name)
          },
        }
      : {}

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
  // What each thing is, to point at it.
  const span = (fromMs: number, toMs: number) => `${formatTimecode(fromMs)[0]}–${formatTimecode(toMs)[0]}`
  const pointClip = (i: number): PointedAt => ({ kind: "clip", clip: i + 1, atMs: starts[i]!, toMs: starts[i + 1]!, label: `clip ${i + 1}, ${span(starts[i]!, starts[i + 1]!)}` })
  const pointTop = (o: VideoBoard["overlays"][number]): PointedAt => ({ kind: "overlay", id: o.id, atMs: o.atMs, toMs: o.atMs + o.durationMs, label: `${names[o.source] ?? "what's on top"}, on top ${span(o.atMs, o.atMs + o.durationMs)}` })
  const pointSound = (x2: VideoBoard["sounds"][number]): PointedAt => ({ kind: "sound", id: x2.id, atMs: x2.atMs, toMs: x2.atMs + x2.durationMs, label: `the sound ${x2.file.split("/").pop()}, ${span(x2.atMs, x2.atMs + x2.durationMs)}` })
  const pickOnly = (what: "clip" | "top" | "sound", id: number | string | null) => {
    setPicked(what === "clip" ? (id as number | null) : null)
    setPickedTop(what === "top" ? (id as string | null) : null)
    setPickedSound(what === "sound" ? (id as string | null) : null)
  }

  // The right-click menu: where, the moment under it, what's there, and
  // which list it shows.
  const [menu, setMenu] = useState<{ x: number; y: number; ms: number; target: MenuTarget; view: MenuView } | null>(null)
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    if (!dragging) return
    const off = () => setDragging(false)
    window.addEventListener("dragend", off)
    window.addEventListener("drop", off)
    return () => {
      window.removeEventListener("dragend", off)
      window.removeEventListener("drop", off)
    }
  }, [dragging])
  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && (e.target as HTMLElement | null)?.closest?.("[data-timeline-menu]")) return
      setMenu(null)
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    window.addEventListener("wheel", close, { passive: true })
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
      window.removeEventListener("wheel", close)
    }
  }, [menu])
  const openMenu = (e: React.MouseEvent) => {
    if (!onTool) return
    e.preventDefault()
    const el = e.target as HTMLElement
    const ms = msAt(e.clientX)
    const clipEl = el.closest<HTMLElement>("[data-clip]")
    const topEl = el.closest<HTMLElement>("[data-overlay-chip]")
    const soundEl = el.closest<HTMLElement>("[data-sound-chip]")
    let target: MenuTarget
    if (topEl) target = { kind: "top", id: topEl.dataset.overlayChip! }
    else if (soundEl) target = { kind: "sound", id: soundEl.dataset.soundChip! }
    else if (range && ms >= range.fromMs && ms <= range.toMs) target = { kind: "range" }
    else if (clipEl) target = { kind: "clip", i: Number(clipEl.dataset.clip) }
    else target = { kind: "lane" }
    if (target.kind === "clip") pickOnly("clip", target.i)
    if (target.kind === "top") pickOnly("top", target.id)
    if (target.kind === "sound") pickOnly("sound", target.id)
    setMenu({ x: e.clientX, y: e.clientY, ms, target, view: "main" })
  }
  const clipAt = (ms: number) => {
    for (let i = 0; i < cut.clips.length; i++) if (ms >= starts[i]! && ms < starts[i + 1]!) return i
    return null
  }

  // renderMenu: what can be done where the creator right-clicked, and the
  // lists of what can go in there and of new videos to make.
  const renderMenu = (m: NonNullable<typeof menu>) => {
    const close = () => setMenu(null)
    const go = (f: () => void) => () => (close(), f())
    const view = (v: MenuView) => () => setMenu({ ...m, view: v })
    const item = "flex h-7 w-full items-center gap-2 rounded-md px-2.5 text-left text-[12px] text-fg hover:bg-raised disabled:opacity-40 disabled:hover:bg-transparent"
    const hint = "ml-auto pl-3 text-[10.5px] text-fg3"
    const at = formatTimecode(m.ms)[0]
    const under = clipAt(m.ms)
    const heading = (text: string) => <div className="t-label truncate px-2.5 pt-1.5 pb-1">{text}</div>
    const putIn = (
      <>
        <hr className="my-1 border-line" />
        {media && onAdd && (
          <>
            <button type="button" data-menu-add="clip" onClick={view("add-clip")} className={item}>
              <Film size={12} strokeWidth={1.75} aria-hidden="true" />
              Add here…
            </button>
            <button type="button" data-menu-add="top" onClick={view("add-top")} className={item}>
              <PictureInPicture2 size={12} strokeWidth={1.75} aria-hidden="true" />
              Put on top here…
            </button>
            <button type="button" data-menu-add="sound" onClick={view("add-sound")} className={item}>
              <Volume2 size={12} strokeWidth={1.75} aria-hidden="true" />
              Add a sound here…
            </button>
          </>
        )}
        {onTransform && (
          <button type="button" data-menu-transform onClick={view("transform")} className={item}>
            <Ratio size={12} strokeWidth={1.75} aria-hidden="true" />
            Make a new video from it…
          </button>
        )}
      </>
    )
    let body: ReactNode
    if (m.view === "add-clip" || m.view === "add-top" || m.view === "add-sound") {
      const how: AddHow = m.view === "add-clip" ? "clip" : m.view === "add-top" ? "top" : "sound"
      body = (
        <>
          <button type="button" onClick={view("main")} className="flex h-7 w-full items-center gap-1 rounded-md px-1.5 text-left text-[11px] text-fg3 hover:bg-raised">
            <ChevronLeft size={12} strokeWidth={1.75} aria-hidden="true" />
            {how === "clip" ? "Add" : how === "top" ? "Put on top" : "Add a sound"} at {at}
          </button>
          {media && <AddList how={how} media={media} onPick={(ref, name) => (close(), add(how, ref, m.ms, name))} />}
        </>
      )
    } else if (m.view === "transform" && onTransform) {
      body = (
        <>
          <button type="button" onClick={view("main")} className="flex h-7 w-full items-center gap-1 rounded-md px-1.5 text-left text-[11px] text-fg3 hover:bg-raised">
            <ChevronLeft size={12} strokeWidth={1.75} aria-hidden="true" />
            A new video, beside this one
          </button>
          <TransformList cut={cut} range={range} onTransform={(t) => (close(), onTransform(t))} />
        </>
      )
    } else if (m.target.kind === "range" && range) {
      body = (
        <>
          {heading(`The stretch ${span(range.fromMs, range.toMs)} · ${((range.toMs - range.fromMs) / 1000).toFixed(1)} s`)}
          <button type="button" data-range-cut onClick={go(() => (tool("cut_range", { from_ms: range.fromMs, to_ms: range.toMs }), setRange(null)))} className={item}>
            <Scissors size={12} strokeWidth={1.75} aria-hidden="true" />
            Cut it
          </button>
          <button type="button" data-range-keep onClick={go(() => (tool("keep_range", { from_ms: range.fromMs, to_ms: range.toMs }), setRange(null)))} className={item}>
            <Scissors size={12} strokeWidth={1.75} aria-hidden="true" className="opacity-0" />
            Keep only this
          </button>
          {onTransform && (
            <button type="button" data-range-short onClick={go(() => onTransform({ kind: "shape", aspect: "9:16", range }))} className={item}>
              <Ratio size={12} strokeWidth={1.75} aria-hidden="true" />
              Make a Short of it
            </button>
          )}
          <button type="button" onClick={go(() => setRange(null))} className={item}>
            <X size={12} strokeWidth={1.75} aria-hidden="true" />
            Clear the stretch
            <span className={hint}>Esc</span>
          </button>
        </>
      )
    } else if (m.target.kind === "top") {
      const id = m.target.id
      const o = cut.overlays.find((x2) => x2.id === id)
      if (!o) return null
      const place = placeNamed(o.box)
      body = (
        <>
          {heading(`${names[o.source] ?? "On top"} · ${span(o.atMs, o.atMs + o.durationMs)}`)}
          {TOP_PLACES.map(([p, text]) => (
            <button key={p} type="button" data-place={p} onClick={go(() => tool("update_overlay", { id, place: p }))} className={item}>
              <span className={`size-1.5 rounded-full ${place === p ? "bg-sulfur" : "bg-transparent"}`} />
              {text}
            </button>
          ))}
          <button type="button" onClick={go(() => tool("update_overlay", { id, volume: o.volume > 0 ? 0 : 100 }))} className={item}>
            {o.volume > 0 ? <VolumeX size={12} strokeWidth={1.75} aria-hidden="true" /> : <Volume2 size={12} strokeWidth={1.75} aria-hidden="true" />}
            {o.volume > 0 ? "Turn its sound off" : "Turn its sound on"}
          </button>
          <button type="button" data-remove-top onClick={go(() => (tool("remove_overlay", { id }), setPickedTop(null)))} className={`${item} hover:text-lava`}>
            <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
            Remove
          </button>
        </>
      )
    } else if (m.target.kind === "sound") {
      const id = m.target.id
      const snd = cut.sounds.find((x2) => x2.id === id)
      if (!snd) return null
      body = (
        <>
          {heading(`${snd.file.split("/").pop()} · ${snd.volume}%`)}
          <button type="button" disabled={snd.volume >= 200} onClick={go(() => tool("update_sound", { id, volume: Math.min(200, snd.volume + 25) }))} className={item}>
            <Volume2 size={12} strokeWidth={1.75} aria-hidden="true" />
            Louder
          </button>
          <button type="button" disabled={snd.volume <= 0} onClick={go(() => tool("update_sound", { id, volume: Math.max(0, snd.volume - 25) }))} className={item}>
            <VolumeX size={12} strokeWidth={1.75} aria-hidden="true" />
            Quieter
          </button>
          <button type="button" data-remove-sound onClick={go(() => (tool("remove_sound", { id }), setPickedSound(null)))} className={`${item} hover:text-lava`}>
            <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
            Remove
          </button>
        </>
      )
    } else {
      const i = m.target.kind === "clip" ? m.target.i : under
      body = (
        <>
          {heading(i !== null ? `Clip ${i + 1} of ${cut.clips.length} · at ${at}` : `At ${at}`)}
          {i !== null && (
            <>
              <button type="button" data-split onClick={go(() => tool("split_clip", { at_ms: m.ms }))} className={item}>
                <Scissors size={12} strokeWidth={1.75} aria-hidden="true" />
                Split here
                <span className={hint}>S</span>
              </button>
              <button type="button" data-delete-clip disabled={cut.clips.length === 1} onClick={go(() => (tool("delete_clip", { clip: i + 1 }), setPicked(null)))} className={`${item} hover:text-lava`}>
                <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
                Delete the clip
                <span className={hint}>⌫</span>
              </button>
              <button type="button" disabled={i === 0} onClick={go(() => (tool("move_clip", { clip: i + 1, to: i }), setPicked(i - 1)))} className={item}>
                <ChevronLeft size={12} strokeWidth={1.75} aria-hidden="true" />
                Move it earlier
              </button>
              <button type="button" disabled={i === cut.clips.length - 1} onClick={go(() => (tool("move_clip", { clip: i + 1, to: i + 2 }), setPicked(i + 1)))} className={item}>
                <ChevronRight size={12} strokeWidth={1.75} aria-hidden="true" />
                Move it later
              </button>
            </>
          )}
          {putIn}
        </>
      )
    }
    // It opens upward from the click (the timeline is at the bottom).
    const left = Math.max(8, Math.min(m.x, window.innerWidth - 260))
    return (
      <div role="menu" aria-label="Timeline" data-timeline-menu data-menu-view={m.view} onContextMenu={(e) => e.preventDefault()} className="fixed z-50 flex w-[250px] flex-col overflow-y-auto rounded-lg border border-line bg-panel p-1 shadow-[0_10px_30px_rgb(0_0_0/0.22)]" style={{ left, bottom: window.innerHeight - m.y + 4, maxHeight: m.y - 12 }}>
        {body}
      </div>
    )
  }

  const step = STEPS.find((s) => (s / total) * width >= 64) ?? STEPS[STEPS.length - 1]!
  const ticks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step)
  const label = "grid w-7 flex-none place-items-center text-fg3"
  const music = cut.audio.music
  const fadeIn = cut.fade.inMs > 0 ? cut.fade.inMs : 0
  const fadeOut = cut.fade.outMs > 0 ? cut.fade.outMs : 0

  return (
    <div
      data-timeline
      className="flex flex-none flex-col gap-1 select-none"
      onDragEnter={(e) => onAdd && e.dataTransfer.types.includes(ASSET_MIME) && setDragging(true)}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
      onDrop={() => setDragging(false)}
    >
      <div data-lanes className="relative flex flex-col gap-1" onContextMenu={openMenu}>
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
            picking.current = { x0: e.clientX, from: msAt(e.clientX), on: false }
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // a pointer the page doesn't know (a script's)
            }
            seekAt(e.clientX)
          }}
          onPointerMove={(e) => {
            const p = picking.current
            if (!p) return
            if (!p.on && Math.abs(e.clientX - p.x0) > 4) p.on = true
            if (p.on) {
              const to = msAt(e.clientX)
              setRange({ fromMs: Math.min(p.from, to), toMs: Math.max(p.from, to) })
            }
          }}
          onPointerUp={() => (picking.current = null)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && range) {
              e.preventDefault()
              e.stopPropagation()
              setRange(null)
              return
            }
            // I and O mark where a stretch starts and ends, at the playhead.
            if ((e.key === "i" || e.key === "o") && !e.metaKey && !e.ctrlKey) {
              e.preventDefault()
              const at = Math.round(clock.ms)
              const r = e.key === "i" ? { fromMs: at, toMs: Math.max(at + 500, range?.toMs ?? total) } : { fromMs: Math.min(range?.fromMs ?? 0, at - 500), toMs: at }
              setRange({ fromMs: Math.max(0, r.fromMs), toMs: Math.min(total, r.toMs) })
              return
            }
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
          title="Click to move the playhead; drag to pick a stretch (I and O mark it at the playhead)"
          className="relative h-4 flex-1 cursor-text outline-none"
        >
          {ticks.map((t) => (
            <span key={t} className="t-tc absolute top-0 h-full border-l border-line pl-1 text-[9.5px] leading-4 text-fg3" style={{ left: x(t) }}>
              {step < 1000 ? formatTimecode(t).join("") : formatTimecode(t)[0]}
            </span>
          ))}
          <Playhead at={x(clock.ms)} tall onGrab={grab} />
        </div>
      </div>

      {/* The video: each clip as a filmstrip, its shots' frames repeated
          across it. */}
      <div className="flex">
        <span className={label} title="Video">
          <Film size={12} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div data-video-lane className="relative h-12 flex-1 overflow-hidden rounded-[5px]" onPointerDown={scrub} {...dropProps("clip")}>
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
                onPointerDown={(e) => {
                  if (!onTool) return
                  pickOnly("clip", i)
                  if (pointMode && onPoint) {
                    e.stopPropagation()
                    onPoint(pointClip(i), { x: e.clientX, y: e.clientY })
                  }
                }}
                className={`absolute inset-y-0 overflow-hidden rounded-[4px] bg-[#111214] ${picked === i ? "z-[5] ring-2 ring-sulfur" : ""}`}
                style={{ left: x(left), width: `calc(${x(Math.max(0, shown))} - 2px)` }}
              >
                {/* Film: sprocket holes along both edges, the frames between. */}
                <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[8px]" style={SPROCKETS} />
                <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[8px]" style={SPROCKETS} />
                <div className="absolute inset-x-0 top-[8px] bottom-[8px] flex">
                  {shots
                    .map((s, si) => ({ s, si, from: Math.max(s.startMs, c.inMs), to: Math.min(s.endMs, c.outMs) }))
                    .filter((o) => o.to > o.from)
                    .map((o) => (
                      <div key={o.si} data-shot={`${c.source}:${o.si}`} className="flex h-full flex-none overflow-hidden" style={{ width: `${((o.to - o.from) / len) * 100}%` }}>
                        {Array.from({ length: Math.max(1, Math.ceil((((o.to - o.from) / total) * width) / TILE)) }, (_, k) => (
                          <img key={k} src={o.s.frame} alt="" draggable={false} className="h-full flex-none rounded-[2px] border-x-[1.5px] border-[#111214] object-cover" style={{ width: TILE }} />
                        ))}
                      </div>
                    ))}
                </div>
                {/* A fine edge, as film catches the light. */}
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[4px] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]" />
                {several && <span className="pointer-events-none absolute bottom-1 left-1.5 max-w-[calc(100%-12px)] truncate rounded-full bg-black/45 px-1.5 text-[9.5px] leading-[15px] font-medium text-white/95 backdrop-blur-sm">{names[c.source] ?? "recording"}</span>}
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
          {/* What's ahead of the playhead, muted, as on the waveform. */}
          <div aria-hidden="true" data-ahead className="pointer-events-none absolute inset-y-0 right-0 z-[4]" style={{ left: x(clock.ms), backdropFilter: theme === "paper" ? "grayscale(1) contrast(0.8) brightness(1.06)" : "grayscale(1) brightness(0.5)" }} />
          {drop?.lane === "clip" && <DropMark at={x(drop.ms)} />}
          {adding?.lane === "clip" && <Pending at={x(adding.ms)} name={adding.name} />}
          <Playhead at={x(clock.ms)} glow onGrab={grab} />
        </div>
      </div>

      {/* What's on top: B-roll, pictures in picture, split screens. */}
      {onTool && (cut.overlays.length > 0 || dragging || adding?.lane === "top") && (
        <div className="flex">
          <span className={label} title="On top: B-roll and pictures">
            <PictureInPicture2 size={11} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div data-top-lane className="relative h-6 flex-1 rounded-[5px] bg-raised/30" onPointerDown={(e) => e.target === e.currentTarget && scrub(e)} {...dropProps("top")}>
            {cut.overlays.length === 0 && dragging && drop?.lane !== "top" && <span className="pointer-events-none absolute inset-0 flex items-center truncate pl-2 text-[10px] text-fg3">Drop here to put it on top</span>}
            {cut.overlays.map((o) => (
              <TimedChip
                key={o.id}
                kind="top"
                id={o.id}
                atMs={o.atMs}
                durationMs={o.durationMs}
                total={total}
                width={width}
                picked={pickedTop === o.id}
                label={names[o.source] ?? "on top"}
                thumb={indexes[o.source]?.shots[0]?.frame}
                onPick={(at) => (pickOnly("top", o.id), onSeek(o.atMs), pointMode && onPoint?.(pointTop(o), at))}
                onMove={(at) => tool("update_overlay", { id: o.id, at_ms: at })}
                onResize={(d) => tool("update_overlay", { id: o.id, duration_ms: d })}
              />
            ))}
            {drop?.lane === "top" && <DropMark at={x(drop.ms)} />}
            {adding?.lane === "top" && <Pending at={x(adding.ms)} name={adding.name} />}
            <Playhead at={x(clock.ms)} onGrab={grab} />
          </div>
        </div>
      )}

      {/* The sound of what plays, and music under it. */}
      <div className="flex">
        <span className={label} title="Audio">
          <AudioLines size={12} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div data-audio-track className="relative h-8 flex-1 cursor-ew-resize rounded-[6px] bg-raised/40" onPointerDown={scrub}>
          <canvas ref={wave} aria-hidden="true" className="absolute inset-0 size-full text-fg3" />
          <canvas ref={lit} aria-hidden="true" data-lit className="absolute inset-0 size-full [filter:drop-shadow(0_0_3px_color-mix(in_srgb,var(--color-sulfur)_55%,transparent))]" style={{ clipPath: `inset(0 ${100 - (Math.min(Math.max(clock.ms, 0), total) / total) * 100}% 0 0)` }} />
          <Playhead at={x(clock.ms)} onGrab={grab} />
        </div>
      </div>
      {/* Sounds at their moments: voiceovers, sound effects. */}
      {onTool && (cut.sounds.length > 0 || dragging || adding?.lane === "sound") && (
        <div className="flex">
          <span className={label} title="Sounds: voiceovers and sound effects">
            <Volume2 size={11} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div data-sound-lane className="relative h-5 flex-1 rounded-[5px] bg-raised/30" onPointerDown={(e) => e.target === e.currentTarget && scrub(e)} {...dropProps("sound")}>
            {cut.sounds.length === 0 && dragging && drop?.lane !== "sound" && <span className="pointer-events-none absolute inset-0 flex items-center truncate pl-2 text-[10px] text-fg3">Drop a sound here</span>}
            {cut.sounds.map((x2) => (
              <TimedChip
                key={x2.id}
                kind="sound"
                id={x2.id}
                atMs={x2.atMs}
                durationMs={x2.durationMs}
                total={total}
                width={width}
                picked={pickedSound === x2.id}
                label={`${x2.file.split("/").pop()}${x2.volume !== 100 ? ` · ${x2.volume}%` : ""}`}
                onPick={(at) => (pickOnly("sound", x2.id), onSeek(x2.atMs), pointMode && onPoint?.(pointSound(x2), at))}
                onMove={(at) => tool("update_sound", { id: x2.id, at_ms: at })}
                onResize={(d) => tool("update_sound", { id: x2.id, duration_ms: d })}
              />
            ))}
            {drop?.lane === "sound" && <DropMark at={x(drop.ms)} />}
            {adding?.lane === "sound" && <Pending at={x(adding.ms)} name={adding.name} />}
            <Playhead at={x(clock.ms)} onGrab={grab} />
          </div>
        </div>
      )}
      {music && (
        <div className="flex">
          <span className={label} title="Music">
            <Music size={11} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="relative h-4 flex-1" onPointerDown={scrub}>
            <div data-music-track className="absolute inset-0 flex items-center truncate rounded-[5px] bg-[linear-gradient(90deg,color-mix(in_srgb,var(--color-sulfur)_26%,transparent),color-mix(in_srgb,var(--color-lava)_18%,transparent))] px-1.5 text-[9.5px] text-sulfur-ink shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-sulfur)_22%,transparent)]">
              {music.file.split("/").pop()} · {music.volume}%{music.duck ? " · dips under speech" : ""}
            </div>
            <Playhead at={x(clock.ms)} onGrab={grab} />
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
              <div role="listitem" key={e.id} data-applied-effect={e.slug} className={`absolute inset-y-0 flex items-center overflow-hidden rounded-[4px] text-[10.5px] ${e.kind === "look" ? "bg-[color-mix(in_srgb,var(--color-sulfur)_18%,var(--color-panel))] text-fg shadow-[inset_2px_0_0_var(--color-sulfur)]" : "bg-[color-mix(in_srgb,var(--color-violet)_18%,var(--color-panel))] text-fg shadow-[inset_2px_0_0_var(--color-violet)]"}`} style={{ left: x(e.fromMs), width: `max(calc(${x((e.toMs ?? total) - e.fromMs)} - 1px), 48px)` }}>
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
              <div role="listitem" key={z.id} data-zoom={z.id} className="group/zoom absolute inset-y-0 flex items-center overflow-hidden rounded-[4px] bg-[color-mix(in_srgb,var(--color-teal)_18%,var(--color-panel))] text-[10.5px] text-fg shadow-[inset_2px_0_0_var(--color-teal)]" style={{ left: x(z.atMs), width: `max(${x(z.durationMs)}, 64px)` }}>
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
      {menu && onTool && renderMenu(menu)}
      {range && total > 0 && <div aria-hidden="true" data-range className="pointer-events-none absolute inset-y-0 z-[8] rounded-[4px] bg-sulfur/10 ring-1 ring-sulfur/70 ring-inset" style={{ left: `calc(1.75rem + (100% - 1.75rem) * ${Math.max(0, range.fromMs) / total})`, width: `calc((100% - 1.75rem) * ${Math.max(0, Math.min(total, range.toMs) - range.fromMs) / total})` }} />}
      </div>
    </div>
  )
}

// Playhead: where the cut is, through every track. Grabbed (its knob on the
// ruler, or its line anywhere), it drags.
function Playhead({ at, tall, glow, onGrab }: { at: string; tall?: boolean; glow?: boolean; onGrab?: (e: React.PointerEvent) => void }) {
  return (
    <span aria-hidden="true" data-playhead className={`pointer-events-none absolute inset-y-0 z-10 w-[1.5px] -translate-x-1/2 bg-sulfur ${glow ? "w-[2px] shadow-[0_0_10px_2px_color-mix(in_srgb,var(--color-sulfur)_70%,transparent)]" : ""}`} style={{ left: at }}>
      {onGrab && <span data-playhead-grab onPointerDown={onGrab} title="Drag to move the playhead" className="pointer-events-auto absolute inset-y-0 left-1/2 w-3 -translate-x-1/2 cursor-ew-resize" />}
      {tall && <span data-playhead-knob onPointerDown={onGrab} className={`absolute -top-[2px] left-1/2 size-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-sulfur shadow-[0_0_0_2px_var(--color-panel)] ${onGrab ? "pointer-events-auto cursor-grab active:cursor-grabbing" : ""}`} />}
    </span>
  )
}

// EmptyTimeline: the timeline with no video picked, so the editor never
// looks empty: the ruler, a blank strip of film, a flat line of sound. A
// recording dropped on it from Media goes on the canvas, picked.
export function EmptyTimeline({ onDropAsset }: { onDropAsset?: (a: DraggedAsset) => void }) {
  const [over, setOver] = useState(false)
  const label = "grid w-7 flex-none place-items-center text-fg3"
  return (
    <div
      data-empty-timeline
      className="flex flex-none flex-col gap-1 select-none"
      onDragOver={(e) => {
        if (!onDropAsset || !e.dataTransfer.types.includes(ASSET_MIME)) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false)
        const raw = e.dataTransfer.getData(ASSET_MIME)
        if (!raw || !onDropAsset) return
        e.preventDefault()
        try {
          onDropAsset(JSON.parse(raw) as DraggedAsset)
        } catch {
          // not one of ours
        }
      }}
    >
      <div className="flex">
        <span className={label} />
        <div className="relative h-4 flex-1">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
            <span key={i} className="t-tc absolute top-0 h-full border-l border-line pl-1 text-[9.5px] leading-4 text-fg3/70" style={{ left: `${i * 10}%` }}>
              {formatTimecode(i * 5000)[0]}
            </span>
          ))}
        </div>
      </div>
      <div className="flex">
        <span className={label}>
          <Film size={12} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className={`relative h-12 flex-1 overflow-hidden rounded-[5px] bg-[#111214]/80 ${over ? "ring-2 ring-sulfur" : ""}`}>
          <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[8px] opacity-40" style={SPROCKETS} />
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[8px] opacity-40" style={SPROCKETS} />
          <span className="absolute inset-0 grid place-items-center text-[11px] text-white/55">Pick a video on the canvas, or drop a recording here from Media</span>
        </div>
      </div>
      <div className="flex">
        <span className={label}>
          <AudioLines size={12} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className="relative h-8 flex-1 rounded-[6px] bg-raised/40">
          <span aria-hidden="true" className="absolute inset-x-2 top-1/2 h-px -translate-y-1/2 border-t border-dotted border-fg3/50" />
        </div>
      </div>
    </div>
  )
}

// Pending: something being put in, where it goes, until it's in.
function Pending({ at, name }: { at: string; name: string }) {
  return (
    <span data-adding className="pointer-events-none absolute inset-y-0 z-20 flex items-center" style={{ left: at }}>
      <span className="h-full w-[3px] -translate-x-1/2 animate-pulse rounded-full bg-sulfur" />
      <span className="ml-1 flex items-center gap-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[9.5px] whitespace-nowrap text-white">
        <Loader2 size={10} strokeWidth={2} aria-hidden="true" className="animate-spin" />
        {name}
      </span>
    </span>
  )
}

function DropMark({ at }: { at: string }) {
  return <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-20 w-[3px] -translate-x-1/2 rounded-full bg-sulfur shadow-[0_0_8px_var(--color-sulfur)]" style={{ left: at }} />
}

// The places offered for something on top, by hand.
const TOP_PLACES: Array<[Place, string]> = [
  ["full", "Full"],
  ["bottom-right", "Corner"],
  ["left", "Left"],
  ["right", "Right"],
]

// placeNamed is which of those a box is, roughly (a corner keeps its
// recording's shape, so it's told by where it is).
function placeNamed(b: { x: number; y: number; w: number; h: number }): Place | null {
  if (b.w === 1 && b.h === 1) return "full"
  if (b.x === 0 && b.w === 0.5 && b.h === 1) return "left"
  if (b.x === 0.5 && b.w === 0.5 && b.h === 1) return "right"
  if (b.w < 0.5 && b.x + b.w > 0.9 && b.y + b.h > 0.9) return "bottom-right"
  return null
}

// TimedChip: something on top or a sound, laid out in time: a click picks
// it, a drag moves it, and picked, its right edge changes how long it is.
function TimedChip({ kind, id, atMs, durationMs, total, width, picked, label, thumb, onPick, onMove, onResize }: { kind: "top" | "sound"; id: string; atMs: number; durationMs: number; total: number; width: number; picked: boolean; label: string; thumb?: string; onPick: (at: { x: number; y: number }) => void; onMove: (atMs: number) => void; onResize: (durationMs: number) => void }) {
  const [drag, setDrag] = useState<{ dx: number; edge: "move" | "end" } | null>(null)
  const msPerPx = width > 0 ? total / width : 0
  const start = (e: React.PointerEvent, edge: "move" | "end") => {
    e.stopPropagation()
    e.preventDefault()
    const x0 = e.clientX
    let dx = 0
    const move = (ev: PointerEvent) => {
      dx = ev.clientX - x0
      setDrag({ dx, edge })
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      setDrag(null)
      if (Math.abs(dx) < 3) return onPick({ x: ev.clientX, y: ev.clientY })
      const d = Math.round(dx * msPerPx)
      if (edge === "move") onMove(Math.max(0, Math.min(total - 100, atMs + d)))
      else onResize(Math.max(100, durationMs + d))
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }
  const shift = drag ? Math.round(drag.dx * msPerPx) : 0
  const at = drag?.edge === "move" ? Math.max(0, atMs + shift) : atMs
  const dur = drag?.edge === "end" ? Math.max(100, durationMs + shift) : durationMs
  const pct = (ms: number) => `${(Math.min(Math.max(ms, 0), total) / Math.max(1, total)) * 100}%`
  const tone = kind === "top" ? "bg-[color-mix(in_srgb,var(--color-sulfur)_24%,var(--color-raised))] text-fg" : "bg-[color-mix(in_srgb,var(--color-lava)_22%,var(--color-raised))] text-fg"
  return (
    <div
      {...(kind === "top" ? { "data-overlay-chip": id } : { "data-sound-chip": id })}
      data-picked={picked ? "" : undefined}
      onPointerDown={(e) => start(e, "move")}
      title={`${label}: ${formatTimecode(atMs)[0]}–${formatTimecode(atMs + durationMs)[0]}. Click to pick, drag to move.`}
      className={`absolute inset-y-0.5 flex cursor-grab items-center overflow-hidden rounded-[4px] text-[10px] leading-none shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)] active:cursor-grabbing ${tone} ${picked ? "z-[5] ring-2 ring-sulfur" : ""}`}
      style={{ left: pct(at), width: `max(calc(${pct(dur)} - 1px), 18px)` }}
    >
      {thumb && <img src={thumb} alt="" draggable={false} className="h-full w-7 flex-none object-cover" />}
      <span className="min-w-0 truncate px-1.5">{label}</span>
      {picked && <span data-resize onPointerDown={(e) => start(e, "end")} title="Drag to change how long" className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-sulfur/80" />}
    </div>
  )
}

type MenuItem = { ref: string; name: string; frame?: string; url?: string; durationMs?: number }

// AddList: what can go in, a click to put it in: in sequence, on top, or
// as a sound.
function AddList({ how, media, onPick }: { how: AddHow; media: TimelineMedia; onPick: (ref: string, name: string) => void }) {
  const sections: Array<[string, MenuItem[]]> =
    how === "sound"
      ? [["Sounds", media.sounds]]
      : how === "top"
        ? [
            ["Recordings", media.recordings],
            ["Pictures", media.pictures],
          ]
        : [
            ["Recordings", media.recordings],
            ["Pictures", media.pictures],
            ["Videos", media.videos],
            ["Designs", media.designs],
          ]
  const Icon = how === "sound" ? Volume2 : how === "top" ? PictureInPicture2 : Film
  if (sections.every(([, items]) => items.length === 0)) return <p className="px-2.5 py-3 text-[11.5px] leading-[1.5] text-fg3">{how === "sound" ? "No sounds in the project yet. Add some in Media, or ask jovio to make one." : "Nothing to put in yet. Add files in Media, or ask jovio to make something."}</p>
  return (
    <div data-add={how}>
      {sections.map(([heading, items]) =>
        items.length === 0 ? null : (
          <div key={heading}>
            <div className="t-label px-2.5 pt-2 pb-1">{heading}</div>
            {items.map((it) => (
              <button key={it.ref} type="button" role="menuitem" data-add-item={it.ref} onClick={() => onPick(it.ref, it.name)} className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-fg hover:bg-raised">
                <span className="grid h-6 w-9 flex-none place-items-center overflow-hidden rounded-[3px] bg-raised ring-1 ring-line">
                  {it.frame || it.url ? <img src={it.frame ?? it.url} alt="" draggable={false} className="size-full object-cover" /> : <Icon size={12} strokeWidth={1.75} aria-hidden="true" className="text-fg3" />}
                </span>
                <span className="min-w-0 flex-1 truncate">{it.name}</span>
                {it.durationMs !== undefined && <span className="t-tc flex-none text-[10.5px] text-fg3">{formatTimecode(it.durationMs)[0]}</span>}
              </button>
            ))}
          </div>
        ),
      )}
    </div>
  )
}

const SHAPE_LABELS: Record<Aspect, string> = { "9:16": "Vertical, for Shorts", "1:1": "Square, for feeds", "4:5": "Portrait, for Instagram", "16:9": "Wide, for YouTube" }

// TransformList: a new video from this one, beside it, never changing it:
// a stretch as a Short or a clip, the whole in another shape, or something
// jovio works out (the best moment, a teaser, a shorter cut).
function TransformList({ cut, range, onTransform }: { cut: VideoBoard; range: Span | null; onTransform: (t: Transform) => void }) {
  const aspects = Object.keys(ASPECTS) as Aspect[]
  const own = aspects.find((a) => Math.abs(ASPECTS[a].width / ASPECTS[a].height - cut.output.width / cut.output.height) < 0.01)
  const item = "flex h-7 w-full items-center justify-between rounded-md px-2.5 text-left text-[12px] text-fg hover:bg-raised"
  return (
    <div data-transform>
      {range ? (
        <>
          <div className="t-label px-2.5 pt-2 pb-1">The stretch, {((range.toMs - range.fromMs) / 1000).toFixed(1)} s</div>
          <button type="button" role="menuitem" data-transform-short onClick={() => onTransform({ kind: "shape", aspect: "9:16", range })} className={item}>
            A Short of it, with captions
            <span className="text-[11px] text-fg3">9:16</span>
          </button>
          {own && own !== "9:16" && (
            <button type="button" role="menuitem" data-transform-clip onClick={() => onTransform({ kind: "shape", aspect: own, range })} className={item}>
              A clip of it
              <span className="text-[11px] text-fg3">{own}</span>
            </button>
          )}
        </>
      ) : (
        <p className="px-2.5 pt-1 pb-1 text-[11px] leading-[1.45] text-fg3">Drag on the ruler to make a Short of a stretch.</p>
      )}
      <div className="t-label px-2.5 pt-2.5 pb-1">All of it, in another shape</div>
      {aspects
        .filter((a) => a !== own)
        .map((a) => (
          <button key={a} type="button" role="menuitem" data-transform-aspect={a} onClick={() => onTransform({ kind: "shape", aspect: a })} className={item}>
            {SHAPE_LABELS[a]}
            <span className="text-[11px] text-fg3">{a}</span>
          </button>
        ))}
      <div className="t-label flex items-center gap-1 px-2.5 pt-2.5 pb-1">
        <Sparkles size={10} strokeWidth={2} aria-hidden="true" />
        With jovio
      </div>
      <button type="button" role="menuitem" data-transform-ask="best" onClick={() => onTransform({ kind: "ask", request: `Find the strongest 20 to 60 seconds of "${cut.name}" that stand on their own, with a hook in the first seconds, and make them a vertical Short beside it (make_version with from_ms and to_ms). Don't change "${cut.name}".` })} className={item}>
        Find the best Short in it
      </button>
      <button type="button" role="menuitem" data-transform-ask="teaser" onClick={() => onTransform({ kind: "ask", request: `Make a 15-second vertical teaser of "${cut.name}" as a new video beside it: its most intriguing moments, in order, captions on, ending on a question. Make it with make_version, then cut that new board down. Don't change "${cut.name}".` })} className={item}>
        A 15-second teaser
      </button>
      <button type="button" role="menuitem" data-transform-ask="shorter" onClick={() => onTransform({ kind: "ask", request: `Make a 60-second version of "${cut.name}" as a new video beside it, keeping what carries the story: make_version in its own shape, then cut that new board down. Don't change "${cut.name}".` })} className={item}>
        Cut it to 60 seconds
      </button>
    </div>
  )
}
