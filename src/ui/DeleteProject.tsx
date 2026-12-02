import { Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { RecentProject } from "../shared/ipc"

// DeleteProject: asks before a project jovio made goes to the Trash, with
// what goes with it. Enter deletes, Esc keeps it.
export function DeleteProject({ project, onDelete, onCancel }: { project: RecentProject; onDelete: () => Promise<void>; onCancel: () => void }) {
  const [busy, setBusy] = useState(false)
  const confirm = useRef<HTMLButtonElement | null>(null)
  useEffect(() => confirm.current?.focus(), [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener("keydown", key, true)
    return () => window.removeEventListener("keydown", key, true)
  }, [busy, onCancel])
  const what = [project.videos ? (project.videos === 1 ? "1 video" : `${project.videos} videos`) : "", project.designs ? (project.designs === 1 ? "1 design" : `${project.designs} designs`) : "", project.exports?.length ? (project.exports.length === 1 ? "1 export" : `${project.exports.length} exports`) : ""].filter(Boolean)
  return (
    <div data-delete-project className="fixed inset-0 z-[80] grid place-items-center bg-black/35 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="delete-title" className="flex w-[400px] flex-col gap-4 rounded-2xl bg-panel p-5 elev-float">
        <div className="flex items-start gap-3">
          <span className="grid size-9 flex-none place-items-center rounded-xl bg-lava/12 text-lava">
            <Trash2 size={16} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id="delete-title" className="truncate text-[14px] font-semibold text-fg">
              Delete “{project.name}”?
            </h2>
            <p className="text-[12.5px] leading-[1.55] text-fg2">
              Its folder goes to the Trash with everything in it{what.length > 0 ? ` (${what.join(", ")})` : ""}. You can put it back from the Trash.
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onCancel} className="h-8 rounded-lg px-3 text-[12.5px] text-fg2 hover:bg-raised hover:text-fg disabled:opacity-50">
            Keep it
          </button>
          <button
            ref={confirm}
            type="button"
            data-delete-confirm
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void onDelete().finally(() => setBusy(false))
            }}
            className="h-8 rounded-lg bg-lava px-3 text-[12.5px] font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_1px_2px_rgb(0_0_0/0.2)] hover:brightness-110 disabled:opacity-60"
          >
            {busy ? "Deleting…" : "Move to Trash"}
          </button>
        </div>
      </div>
    </div>
  )
}
