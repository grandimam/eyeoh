import { FolderOpen } from "lucide-react"
import { Mark } from "./Mark"

// What Export can do for the selected board: export it, show how far along
// an export is, or say why it can't.
export type ExportState = { ready: true } | { progress: number } | { why: string }

interface TopBarProps {
  title: string
  place: string
  onOpen?: () => void
  exportState: ExportState
  onExport: () => void
}

// The top bar: the mark and the project on the left, actions on the right.
// It's also the window's drag strip (no title bar on macOS).
export function TopBar({ title, place, onOpen, exportState, onExport }: TopBarProps) {
  const running = "progress" in exportState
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
        <button
          type="button"
          onClick={onExport}
          disabled={!("ready" in exportState)}
          title={"why" in exportState ? `Export: ${exportState.why}` : "Export the selected board to a video file"}
          className={`h-7 min-w-[72px] rounded-md px-3 text-[12.5px] font-semibold tabular-nums ${running ? "bg-sulfur-soft text-sulfur" : "bg-sulfur text-panel hover:brightness-110 disabled:cursor-not-allowed disabled:bg-raised disabled:text-fg3 disabled:hover:brightness-100"}`}
        >
          {running ? `Exporting ${Math.round(exportState.progress * 100)}%` : "Export"}
        </button>
      </div>
    </header>
  )
}
