import { FolderSearch, X } from "lucide-react"
import { useEffect } from "react"
import type { LogEntry } from "./types"

interface Props {
  toasts: LogEntry[]
  onDismiss: (id: number) => void
  onShowFile?: (file: string) => void
  right?: number // room to leave on the right, for the inspector
}

const SHOWN_MS = 6000
const PROBLEM_MS = 12_000

// Toasts: what happened, briefly, in the corner of the canvas (an import, an
// export with Show in Finder, an undo, a problem), fading on their own.
export function Toasts({ toasts, onDismiss, onShowFile, right = 16 }: Props) {
  return (
    <div data-toasts aria-live="polite" className="pointer-events-none absolute bottom-4 z-30 flex w-[300px] flex-col justify-end gap-2" style={{ right }}>
      {toasts.slice(-4).map((t) => (
        <Toast key={t.id} toast={t} onDismiss={() => onDismiss(t.id)} onShowFile={onShowFile} />
      ))}
    </div>
  )
}

function Toast({ toast, onDismiss, onShowFile }: { toast: LogEntry; onDismiss: () => void; onShowFile?: (file: string) => void }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, toast.problem ? PROBLEM_MS : toast.file ? PROBLEM_MS : SHOWN_MS)
    return () => clearTimeout(t)
  }, []) // once, when it appears
  return (
    <div data-toast={toast.id} role={toast.problem ? "alert" : "status"} className="pointer-events-auto relative rounded-lg border border-line bg-panel px-3.5 py-2.5 pr-9 shadow-[0_8px_30px_rgb(0_0_0/0.12)]">
      <p className={`text-[12px] ${toast.problem ? "text-lava" : "text-fg"}`}>{toast.text}</p>
      {toast.detail && <div data-detail className="mt-0.5 text-[11px] text-fg3">{toast.detail}</div>}
      {toast.file && onShowFile && (
        <button type="button" onClick={() => onShowFile(toast.file!)} className="mt-1.5 flex h-6 items-center gap-1.5 rounded-md bg-raised px-2 text-[12px] text-fg2 hover:text-fg">
          <FolderSearch size={13} strokeWidth={1.75} aria-hidden="true" />
          {window.eyeoh?.platform === "darwin" ? "Show in Finder" : "Show in folder"}
        </button>
      )}
      <button type="button" aria-label="Dismiss" onClick={onDismiss} className="absolute top-2 right-2 grid size-5 place-items-center rounded text-fg3 hover:text-fg">
        <X size={12} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  )
}
