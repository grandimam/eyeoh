import { Check, Sparkles, X } from "lucide-react"
import { inEffect, type FirstPassItem } from "../shared/first-pass"
import type { VideoBoard } from "../shared/project"

interface Props {
  items: FirstPassItem[]
  cut: VideoBoard
  source: string
  onToggle: (item: FirstPassItem) => void
  onDismiss: () => void
}

// FirstPassStrip: what eyeoh did to a new recording on its own, at the top
// of its dock: each thing a switch, to take it back (or do it again).
// Whether each is on is read off the board, so undo shows here too. What it
// could do next, the ask bar offers.
export function FirstPassStrip({ items, cut, source, onToggle, onDismiss }: Props) {
  const chip = "flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11.5px]"
  return (
    <div data-first-pass className="flex flex-none items-start gap-1 rounded-lg border border-line py-1 pr-1 pl-2.5">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <Sparkles size={12} strokeWidth={1.75} aria-hidden="true" className="flex-none text-sulfur-ink" />
      <span className="mr-1 text-[11.5px] font-medium">eyeoh tidied this</span>
      {items.map((item) => {
        const on = inEffect(item, cut, source)
        return (
          <button key={item.id} type="button" role="switch" aria-checked={on} data-pass-item={item.id} onClick={() => onToggle(item)} title={on ? "Take this back" : "Do this again"} className={`${chip} ${on ? "bg-sulfur-soft text-fg hover:brightness-95" : "bg-raised text-fg3 hover:text-fg2"}`}>
            <span className={`grid size-3.5 flex-none place-items-center rounded-[3px] ${on ? "bg-sulfur text-white" : "ring-1 ring-boardline"}`}>{on && <Check size={10} strokeWidth={2.75} aria-hidden="true" />}</span>
            <span className={on ? "" : "line-through"}>{item.label}</span>
            <span className="text-fg3">{item.detail}</span>
          </button>
        )
      })}
      </div>
      <button type="button" aria-label="Done" title="Done" onClick={onDismiss} className="grid size-6 flex-none place-items-center rounded text-fg3 hover:bg-raised hover:text-fg">
        <X size={12} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  )
}
