import { FolderOpen, Moon, Sun } from "lucide-react"
import { Mark } from "./Mark"
import type { Theme } from "./theme"

// What Export can do for the selected board: export it, show how far along
// an export is, or say why it can't.
export type ExportState = { ready: true } | { progress: number } | { why: string }

interface TopBarProps {
  title: string
  place: string
  onOpen?: () => void
  exportState: ExportState
  onExport: () => void
  theme: Theme
  onTheme: (theme: Theme) => void
}

// The top bar: the mark and the project on the left, actions on the right.
// It's also the window's drag strip (no title bar on macOS).
export function TopBar({ title, place, onOpen, exportState, onExport, theme, onTheme }: TopBarProps) {
  const running = "progress" in exportState
  return (
    <header className="drag flex h-11 flex-none items-center gap-3 border-b border-line pr-3.5 pl-[84px]">
      <Mark size={18} />
      <span className="font-semibold">{title}</span>
      <span className="truncate font-mono text-[11px] text-fg3">{place}</span>
      <div className="no-drag ml-auto flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onTheme(theme === "paper" ? "io" : "paper")}
          aria-label={theme === "paper" ? "Dark theme" : "Light theme"}
          title={theme === "paper" ? "Dark theme" : "Light theme"}
          className="grid size-7 place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg"
        >
          {theme === "paper" ? <Moon size={14} strokeWidth={1.75} aria-hidden="true" /> : <Sun size={14} strokeWidth={1.75} aria-hidden="true" />}
        </button>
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
          className={`h-7 min-w-[72px] rounded-md px-3 text-[12.5px] font-semibold tabular-nums ${running ? "bg-sulfur-soft text-sulfur-ink" : "bg-primary text-on-primary hover:brightness-110 disabled:cursor-not-allowed disabled:bg-raised disabled:text-fg3 disabled:hover:brightness-100"}`}
        >
          {running ? `Exporting ${Math.round(exportState.progress * 100)}%` : "Export"}
        </button>
      </div>
    </header>
  )
}
