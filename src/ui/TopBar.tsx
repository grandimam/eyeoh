import { ChevronDown, FileText, FolderOpen, FolderTree, Moon, Sun } from "lucide-react"
import { useEffect, useState } from "react"
import { Mark } from "./Mark"
import type { Theme } from "./theme"

// What Export can do for the selected board: export it, show how far along
// an export is, or say why it can't.
export type ExportState = { ready: true; presets?: Array<{ id: string; label: string; detail: string }> } | { progress: number } | { why: string }

interface TopBarProps {
  title: string
  place: string
  onOpen?: () => void
  onNotes?: () => void // EYEOH.md, in the person's editor
  onFiles?: () => void // the Files drawer, open or closed
  filesOpen?: boolean
  exportState: ExportState
  onExport: (preset?: string) => void
  theme: Theme
  onTheme: (theme: Theme) => void
}

// The top bar: the mark and the project on the left, actions on the right.
// It's also the window's drag strip (no title bar on macOS).
export function TopBar({ title, place, onOpen, onNotes, onFiles, filesOpen, exportState, onExport, theme, onTheme }: TopBarProps) {
  const running = "progress" in exportState
  const presets = "ready" in exportState ? exportState.presets : undefined
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && (e.target as Element | null)?.closest("[data-export-menu]")) return
      setMenu(false)
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
    }
  }, [menu])
  return (
    <header className="drag flex h-11 flex-none items-center gap-3 border-b border-line pr-3.5 pl-[84px]">
      <Mark size={18} />
      <span className="text-[13px] font-medium">{title}</span>
      <span className="truncate text-[11px] text-fg3">{place}</span>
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
        {onNotes && (
          <button type="button" onClick={onNotes} title="What eyeoh knows about the channel: EYEOH.md, read before every task" className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] text-fg2 hover:bg-raised hover:text-fg">
            <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
            EYEOH.md
          </button>
        )}
        {onFiles && (
          <button type="button" onClick={onFiles} aria-pressed={!!filesOpen} title="The project folder's files (⌘B)" className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] hover:bg-raised hover:text-fg ${filesOpen ? "bg-raised text-fg" : "text-fg2"}`}>
            <FolderTree size={14} strokeWidth={1.75} aria-hidden="true" />
            Files
          </button>
        )}
        {onOpen && (
          <button type="button" onClick={onOpen} title="Open a project folder" className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] text-fg2 hover:bg-raised hover:text-fg">
            <FolderOpen size={14} strokeWidth={1.75} aria-hidden="true" />
            Open
          </button>
        )}
        <div data-export-menu className="relative">
          <button
            type="button"
            onClick={() => (presets ? setMenu((m) => !m) : onExport())}
            disabled={!("ready" in exportState)}
            aria-haspopup={presets ? "menu" : undefined}
            aria-expanded={presets ? menu : undefined}
            title={"why" in exportState ? `Export: ${exportState.why}` : "Export the selected board"}
            className={`flex h-7 min-w-[72px] items-center justify-center gap-1 rounded-md px-3 text-[12px] font-medium tabular-nums ${running ? "bg-sulfur-soft text-sulfur-ink" : "bg-primary text-on-primary hover:brightness-110 disabled:cursor-not-allowed disabled:bg-raised disabled:text-fg3 disabled:hover:brightness-100"}`}
          >
            {running ? `Exporting ${Math.round(exportState.progress * 100)}%` : "Export"}
            {presets && !running && <ChevronDown size={13} strokeWidth={2} aria-hidden="true" className="-mr-1" />}
          </button>
          {menu && presets && (
            <div role="menu" aria-label="Export" className="absolute top-[calc(100%+6px)] right-0 z-20 flex w-[210px] flex-col rounded-lg border border-line bg-panel p-1">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="menuitem"
                  data-preset={p.id}
                  onClick={() => {
                    setMenu(false)
                    onExport(p.id)
                  }}
                  className="flex h-7 items-center justify-between rounded-md px-2.5 text-left text-[12px] text-fg hover:bg-raised"
                >
                  {p.label}
                  <span className="text-[11px] text-fg3">{p.detail}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
