import { useLayoutEffect, useRef, useState } from "react"
import { Tag } from "@/components/badges"
import { StatusIcon } from "@/components/icons"
import { cn } from "@/lib/utils"
import { KIND_LABELS, STATUS_ICON } from "@/lib/pieces"
import type { DesignBoard, Piece } from "../../shared/project"
import { HtmlFrame } from "../HtmlFrame"
import { AiMark } from "./AppSidebar"

// PieceLook is what a piece looks like, once there's something to see: its
// video's frame and length, or its design.
export interface PieceLook {
  frame?: string
  durationMs?: number
  design?: DesignBoard
  tall?: boolean // a Short: taller than wide
}

// PieceCard: a piece on the board, as jove's task card: its number, who's
// making it, its state and title, a look at it, and its kind and length as
// jove's label pills. A click opens it; a double-click opens it on the
// canvas.
export function PieceCard({ piece, look, onOpen, onCanvas }: { piece: Piece; look: PieceLook | null; onOpen: () => void; onCanvas?: () => void }) {
  return (
    <button
      type="button"
      data-piece={piece.id}
      data-piece-status={piece.status}
      onClick={onOpen}
      onDoubleClick={onCanvas}
      className={cn(
        "group block w-full rounded-lg border bg-card px-3 py-2.5 text-left shadow-xs outline-none transition-[border-color,box-shadow,transform] duration-150",
        "hover:-translate-y-px hover:border-foreground/15 hover:shadow-sm focus-visible:ring-2 focus-visible:ring-ring/50",
        // The piece being made now stands out from the rest of its column.
        piece.status === "making" && piece.by === "ai" && "border-running/45 ring-3 ring-running/10",
      )}
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="tabular-nums">#{piece.number}</span>
        <span className="ml-auto flex min-w-0 items-center gap-1.5">
          {piece.status === "making" && (piece.by === "ai" ? <><span className="truncate">jove</span><AiMark /></> : <span className="truncate">by hand</span>)}
        </span>
      </div>
      <div className="mt-1.5 flex items-start gap-2">
        <StatusIcon status={STATUS_ICON[piece.status]} className="mt-[2px]" />
        <p className="min-w-0 text-[13px] leading-snug font-medium break-words">{piece.title}</p>
      </div>
      {look && (look.frame || look.design) && <Preview look={look} compact className="mt-2.5" />}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Tag>{KIND_LABELS[piece.kind].toLowerCase()}</Tag>
        {look?.durationMs ? <Tag>{length(look.durationMs)}</Tag> : null}
        {look?.design ? <Tag>{`${look.design.width}×${look.design.height}`}</Tag> : null}
        {piece.status === "planned" && piece.brief && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{piece.brief}</span>}
      </div>
    </button>
  )
}

// Preview: a look at a piece: its frame, or its design drawn small, fitted
// in its box (16:9 in a sheet; a short strip on a card, so cards stay
// cards however wide the column). A Short sits in the middle, on black.
export function Preview({ look, className, compact }: { look: PieceLook; className?: string; compact?: boolean }) {
  const box = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setSize({ w: r.width, h: r.height })
    const ro = new ResizeObserver(([e]) => e && setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const { w, h } = size
  const d = look.design
  const k = d && w > 0 && h > 0 ? Math.min(w / d.width, h / d.height) : 0
  return (
    <div ref={box} className={cn("relative w-full overflow-hidden rounded-md bg-muted", compact ? "h-28" : "aspect-video", look.tall && "bg-black", className)}>
      {look.frame && <img src={look.frame} alt="" draggable={false} className={cn("absolute inset-0 size-full", look.tall ? "object-contain" : "object-cover")} />}
      {d && k > 0 && (
        <div className="absolute" style={{ width: d.width * k, height: d.height * k, left: (w - d.width * k) / 2, top: (h - d.height * k) / 2 }}>
          <HtmlFrame html={d.html} css={d.css} width={d.width} height={d.height} transparent={false} title={d.name} style={{ transform: `scale(${k})` }} />
        </div>
      )}
    </div>
  )
}

function length(ms: number): string {
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}
