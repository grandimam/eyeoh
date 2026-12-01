import { FolderOpen } from "lucide-react"
import { Mark } from "./Mark"

// The top bar: the mark and the project on the left, actions on the right.
// It's also the window's drag strip (no title bar on macOS).
export function TopBar({ title, place, onOpen }: { title: string; place: string; onOpen?: () => void }) {
  return (
    <header className="drag flex h-11 flex-none items-center gap-3 border-b border-line pr-3.5 pl-[84px]">
      <Mark size={18} />
      <span className="font-semibold">{title}</span>
      <span className="truncate font-mono text-[11px] text-fg3">{place}</span>
      <div className="no-drag ml-auto flex items-center gap-1.5">
        {onOpen && (
          <button type="button" onClick={onOpen} className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] text-fg2 hover:bg-raised hover:text-fg">
            <FolderOpen size={14} strokeWidth={1.75} aria-hidden="true" />
            Open
          </button>
        )}
        <button type="button" disabled title="Export comes with milestone 2" className="h-7 rounded-md bg-sulfur px-3 text-[12.5px] font-semibold text-panel disabled:cursor-not-allowed disabled:bg-raised disabled:text-fg3">
          Export
        </button>
      </div>
    </header>
  )
}
