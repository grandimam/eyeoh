import type { CSSProperties } from "react"
import { cn } from "@/lib/utils"

// jove's icons, as jove draws them: state circles, initials in a colour
// from a name, and a channel's tinted tile (jove's group mark).

function hashOf(s: string) {
  let hash = 0
  for (const ch of s) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return hash
}

// StatusIcon draws Linear-style state circles: empty while planned
// (queued), filling up as work moves forward, solid with a mark once it's
// done. A piece's states use jove's task states' names here.
export function StatusIcon({ status, className }: { status: string; className?: string }) {
  const base = cn("size-3.5 shrink-0", className)
  switch (status) {
    case "running":
      return (
        <svg viewBox="0 0 14 14" className={cn(base, "text-running")} aria-label="Making">
          <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7 7V3.5A3.5 3.5 0 0 1 7 10.5Z" fill="currentColor" />
        </svg>
      )
    case "review":
      return (
        <svg viewBox="0 0 14 14" className={cn(base, "text-review")} aria-label="In review">
          <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7 7V3.5A3.5 3.5 0 1 1 3.5 7Z" fill="currentColor" />
        </svg>
      )
    case "done":
      return (
        <svg viewBox="0 0 14 14" className={cn(base, "text-done")} aria-label="Done">
          <circle cx="7" cy="7" r="7" fill="currentColor" />
          <path d="M4.3 7.2 6.2 9l3.5-3.8" fill="none" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case "failed":
      return (
        <svg viewBox="0 0 14 14" className={cn(base, "text-failed")} aria-label="Failed">
          <circle cx="7" cy="7" r="7" fill="currentColor" />
          <path d="m4.8 4.8 4.4 4.4m0-4.4L4.8 9.2" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 14 14" className={cn(base, "text-queued")} aria-label="Planned">
          <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )
  }
}

const AVATAR_COLORS = ["bg-rose-500", "bg-orange-500", "bg-amber-500", "bg-lime-600", "bg-emerald-500", "bg-teal-500", "bg-sky-500", "bg-indigo-500", "bg-violet-500", "bg-fuchsia-500"]

// Avatar shows a name's initial in a colour derived from it.
export function Avatar({ name, className }: { name: string; className?: string }) {
  const person = name.split("/")[0] ?? name
  return (
    <span
      title={name}
      className={cn("inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white uppercase", AVATAR_COLORS[hashOf(person) % AVATAR_COLORS.length], className)}
    >
      {person[0]}
    </span>
  )
}

// The hues a channel's mark can take; its name picks one.
const GROUP_HUES = [262, 200, 152, 28, 340, 48, 290, 176]

// ChannelMark is a channel's initial on a tile tinted in its colour (jove's
// group mark).
export function ChannelMark({ name, className }: { name: string; className?: string }) {
  return (
    <span
      className={cn("group-mark flex size-5 shrink-0 items-center justify-center rounded-[5px] text-[10px] font-bold uppercase", className)}
      style={{ "--mark-hue": GROUP_HUES[hashOf(name) % GROUP_HUES.length] } as CSSProperties}
    >
      {name.trim()[0] ?? "#"}
    </span>
  )
}
