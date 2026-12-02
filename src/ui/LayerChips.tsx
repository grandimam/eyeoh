import { Layers, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { componentKind, findComponents } from "../shared/components"
import type { LayerOp } from "../shared/ipc"
import type { VideoBoard } from "../shared/project"
import { ComponentForm } from "./ComponentForm"
import { formatTimecode } from "./format"

interface Props {
  cut: VideoBoard
  images: Array<{ path: string; url: string }>
  onSeek: (boardMs: number) => void
  onLayer: (op: LayerOp) => void
  durationMs?: number // laid out in time, as a timeline track
}

// LayerChips: what's drawn over a video (title cards, lower thirds, end
// screens…), a chip each in its dock. A click plays from it and opens it:
// its fields (a component's), when it shows and for how long, or remove it.
export function LayerChips({ cut, images, onSeek, onLayer, durationMs }: Props) {
  const [open, setOpen] = useState<string | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && root.current?.contains(e.target as Node)) return
      setOpen(null)
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
    }
  }, [open])
  if (cut.layers.length === 0) return null
  const layer = cut.layers.find((l) => l.id === open)
  const comp = layer ? findComponents(layer.html)[0] : undefined
  const name = (html: string) => {
    const c = findComponents(html)[0]
    const k = c ? componentKind(c.kind) : undefined
    const words = c ? ["title", "name", "headline", "heading", "label"].map((f) => c.props[f]).find((v) => typeof v === "string" && v) : undefined
    return `${k?.label ?? "layer"}${words ? `: ${String(words).slice(0, 20)}` : ""}`
  }
  const sec = (ms: number) => Math.round(ms / 100) / 10
  return (
    <div ref={root} role="list" aria-label="Layers" className={durationMs ? "relative h-6 text-[10.5px]" : "relative flex flex-none flex-wrap gap-1.5 text-[11px]"}>
      {cut.layers.map((l) => (
        <button
          key={l.id}
          type="button"
          role="listitem"
          data-layer={l.id}
          aria-expanded={open === l.id}
          title={`${name(l.html)} · ${formatTimecode(l.atMs)[0]}`}
          style={durationMs ? { left: `${(Math.min(l.atMs, durationMs) / durationMs) * 100}%`, width: `max(${(Math.min(l.durationMs, durationMs - Math.min(l.atMs, durationMs)) / durationMs) * 100}%, 28px)` } : undefined}
          onClick={() => {
            onSeek(l.atMs)
            setOpen((o) => (o === l.id ? null : l.id))
          }}
          className={`flex h-6 items-center gap-1.5 overflow-hidden whitespace-nowrap ${durationMs ? "absolute inset-y-0 rounded-[4px] px-1.5" : "rounded-md px-2"} ${open === l.id ? "bg-sulfur-soft text-sulfur-ink" : "bg-raised text-fg2 hover:text-fg"}`}
        >
          <Layers size={11} strokeWidth={1.75} aria-hidden="true" className="flex-none" />
          <span className="truncate">{durationMs ? name(l.html) : `${name(l.html)} · ${formatTimecode(l.atMs)[0]}`}</span>
        </button>
      ))}
      {layer && (
        <div data-layer-editor={layer.id} className="absolute bottom-[calc(100%+8px)] left-0 z-30 flex w-[300px] flex-col gap-2.5 rounded-xl border border-line bg-panel p-3 shadow-[0_8px_30px_rgb(0_0_0/0.12)]">
          <div className="flex items-center">
            <span className="t-label">{name(layer.html)}</span>
            <button type="button" aria-label="Close" onClick={() => setOpen(null)} className="ml-auto grid size-5 place-items-center rounded text-fg3 hover:text-fg">
              <X size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          {comp && <ComponentForm key={layer.html.length} kind={comp.kind} props={comp.props} images={images} onChange={(key, value) => onLayer({ op: "props", layerId: layer.id, props: { [key]: value } })} />}
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["From (s)", "atMs", layer.atMs],
                ["For (s)", "durationMs", layer.durationMs],
              ] as const
            ).map(([label, key, v]) => (
              <label key={key} className="flex items-center gap-2">
                <span className="text-[11px] text-fg2">{label}</span>
                <input
                  aria-label={label}
                  data-time={key}
                  type="number"
                  step={0.1}
                  min={key === "durationMs" ? 0.2 : 0}
                  defaultValue={sec(v)}
                  onBlur={(e) => {
                    const ms = Math.round(Number(e.target.value) * 1000)
                    if (ms !== v) onLayer({ op: "time", layerId: layer.id, atMs: key === "atMs" ? ms : layer.atMs, durationMs: key === "durationMs" ? ms : layer.durationMs })
                  }}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  className="h-6 w-full min-w-0 rounded-[5px] bg-raised px-1.5 text-[11.5px] text-fg outline-none"
                />
              </label>
            ))}
          </div>
          <button type="button" data-remove-layer onClick={() => (onLayer({ op: "remove", layerId: layer.id }), setOpen(null))} className="h-6 w-fit rounded-[5px] bg-raised px-2 text-[11.5px] text-fg2 hover:text-lava">
            Remove
          </button>
        </div>
      )}
    </div>
  )
}
