import { Blocks, Captions, Film, Layers, Music, PictureInPicture2, Volume2, X, type LucideIcon } from "lucide-react"
import { componentKind, findComponents } from "../shared/components"
import { boardDurationMs, type VideoBoard } from "../shared/project"
import { formatTimecode } from "./format"
import { LAYERS_WIDTH } from "./LayersPanel"

// Something on a video that can be taken off: a layer (a title, a lower
// third, a card), something on top, or a sound.
export type VideoLayerRef = { kind: "layer" | "overlay" | "sound"; id: string }

interface Row {
  key: string
  icon: LucideIcon
  label: string
  atMs?: number
  toMs?: number
  ref?: VideoLayerRef
}

// layerName is what a layer is called: its component and its words.
export function layerName(html: string): string {
  const c = findComponents(html)[0]
  const k = c ? componentKind(c.kind) : undefined
  const words = c ? ["title", "name", "headline", "heading", "label"].map((f) => c.props[f]).find((v) => typeof v === "string" && v) : undefined
  if (k) return `${k.label}${words ? `: ${String(words).slice(0, 28)}` : ""}`
  const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
  return text ? text.slice(0, 32) : "Layer"
}

// VideoLayersPanel: what's on the selected video, front to back as it's
// drawn and exported: the captions, the layers (titles, lower thirds,
// cards; the newest in front), what's on top (B-roll, pictures), the video
// itself, then its sounds and music. A click plays from it; × takes it off.
export function VideoLayersPanel({ cut, names, atMs, onSeek, onRemove, onClose }: { cut: VideoBoard; names: Record<string, string>; atMs: number; onSeek: (ms: number) => void; onRemove: (ref: VideoLayerRef) => void; onClose: () => void }) {
  const total = boardDurationMs(cut)
  const recordings = [...new Set(cut.clips.map((c) => c.source))].map((id) => names[id] ?? "recording")
  const rows: Row[] = [
    ...(cut.captions.enabled ? [{ key: "captions", icon: Captions, label: "Captions" }] : []),
    ...[...cut.layers].reverse().map((l) => ({ key: l.id, icon: Blocks, label: layerName(l.html), atMs: l.atMs, toMs: l.atMs + l.durationMs, ref: { kind: "layer" as const, id: l.id } })),
    ...[...cut.overlays].reverse().map((o) => ({ key: o.id, icon: PictureInPicture2, label: names[o.source] ?? "On top", atMs: o.atMs, toMs: o.atMs + o.durationMs, ref: { kind: "overlay" as const, id: o.id } })),
    { key: "video", icon: Film, label: recordings.length > 1 ? `${recordings.length} recordings` : (recordings[0] ?? "Video"), atMs: 0, toMs: total },
    ...cut.sounds.map((x) => ({ key: x.id, icon: Volume2, label: x.file.split("/").pop() ?? x.file, atMs: x.atMs, toMs: x.atMs + x.durationMs, ref: { kind: "sound" as const, id: x.id } })),
    ...(cut.audio.music ? [{ key: "music", icon: Music, label: cut.audio.music.file.split("/").pop() ?? "Music", atMs: 0, toMs: total }] : []),
  ]
  const span = (a: number, b: number) => `${formatTimecode(a)[0]}–${formatTimecode(b)[0]}`
  return (
    <div data-layers data-video-layers className="absolute top-[calc(100%+8px)] left-0 z-30 flex max-h-[min(560px,calc(100vh-220px))] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[0_8px_30px_rgb(0_0_0/0.10)]" style={{ width: LAYERS_WIDTH + 40 }}>
      <div className="flex h-9 flex-none items-center gap-2 pr-1.5 pl-3 text-[12px] text-fg">
        <Layers size={14} strokeWidth={1.75} aria-hidden="true" className="text-fg2" />
        <span className="font-medium">Layers</span>
        <span className="text-[11px] text-fg3">{rows.length}</span>
        <button type="button" aria-label="Close the layers" onClick={onClose} className="ml-auto grid size-6 place-items-center rounded-md text-fg3 hover:bg-raised hover:text-fg">
          <X size={12} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <div role="list" aria-label="Layers" className="flex min-h-0 flex-col overflow-y-auto border-t border-line py-1.5">
        {rows.map((r) => {
          const on = r.atMs !== undefined && r.toMs !== undefined && atMs >= r.atMs && atMs < r.toMs
          return (
            <div key={r.key} role="listitem" data-video-layer={r.key} className={`group flex h-7 flex-none items-center gap-2 pr-1.5 pl-3 text-[12px] ${on ? "text-fg" : "text-fg2"} hover:bg-raised`}>
              <button type="button" onClick={() => r.atMs !== undefined && onSeek(r.atMs)} title={r.atMs !== undefined ? `${r.label}: play from ${formatTimecode(r.atMs)[0]}` : r.label} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                <r.icon size={12} strokeWidth={1.75} aria-hidden="true" className={`flex-none ${on ? "text-sulfur-ink" : "text-fg3"}`} />
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                {r.atMs !== undefined && r.toMs !== undefined && r.key !== "video" && r.key !== "music" && <span className="t-tc flex-none text-[10.5px] text-fg3">{span(r.atMs, r.toMs)}</span>}
              </button>
              {r.ref && (
                <button type="button" aria-label={`Remove ${r.label}`} data-remove-video-layer={r.key} onClick={() => onRemove(r.ref!)} className="grid size-5 flex-none place-items-center rounded text-fg3 opacity-0 group-hover:opacity-100 hover:text-lava focus:opacity-100">
                  <X size={11} strokeWidth={2} aria-hidden="true" />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
