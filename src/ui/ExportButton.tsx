import { ChevronDown, Upload } from "lucide-react"
import { useEffect, useRef, useState } from "react"

// What Export can do for the selected board: export it, show how far along
// an export is, or say why it can't.
export type ExportState = { ready: true; presets?: Array<{ id: string; label: string; detail: string }> } | { progress: number } | { why: string }

// ExportButton: Export in the ask bar, for the selected board. Its sizes
// open above it.
export function ExportButton({ state, onExport }: { state: ExportState; onExport: (preset?: string) => void }) {
  const running = "progress" in state
  const presets = "ready" in state ? state.presets : undefined
  const [menu, setMenu] = useState(false)
  const root = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && root.current?.contains(e.target as Node)) return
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
    <div ref={root} data-export-menu className="relative flex-none">
      <button
        type="button"
        data-export
        onClick={() => (presets ? setMenu((m) => !m) : onExport())}
        disabled={!("ready" in state)}
        aria-haspopup={presets ? "menu" : undefined}
        aria-expanded={presets ? menu : undefined}
        title={"why" in state ? `Export: ${state.why}` : "Export the selected board"}
        className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium tabular-nums ${running ? "bg-sulfur-soft text-sulfur-ink" : "text-fg2 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:text-fg3 disabled:hover:bg-transparent"}`}
      >
        {running ? (
          `Exporting ${Math.round(state.progress * 100)}%`
        ) : (
          <>
            <Upload size={13} strokeWidth={1.9} aria-hidden="true" />
            Export
            {presets && <ChevronDown size={12} strokeWidth={2} aria-hidden="true" className="-ml-0.5 text-fg3" />}
          </>
        )}
      </button>
      {menu && presets && (
        <div role="menu" aria-label="Export" className="absolute right-0 bottom-[calc(100%+12px)] z-20 flex w-[210px] flex-col rounded-xl border border-line bg-panel p-1 shadow-[0_8px_30px_rgb(0_0_0/0.12)]">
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
              className="flex h-8 items-center justify-between rounded-md px-2.5 text-left text-[12px] text-fg hover:bg-raised"
            >
              {p.label}
              <span className="text-[11px] text-fg3">{p.detail}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
