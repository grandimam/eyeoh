import { Check, ChevronDown, Files, Pencil, Plus, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { Page } from "../shared/project"

interface Props {
  pages: Page[]
  page: string | null // the page on the canvas
  selected: { id: string; name: string } | null // a board on it, to move
  onPage: (id: string) => void
  onNew: () => void
  onRename: (id: string, name: string) => void
  onRemove: (id: string) => void
  onMove: (boardId: string, pageId: string) => void
  chromeInset?: boolean // the traffic lights sit at its left
}

// PagePicker: the project's pages, at the top left of the canvas, as in
// Figma. The pill shows the page you're on; its menu switches pages, makes,
// renames and removes them, and moves the selected board to another. With
// no title bar, the pill also moves the window; on macOS it sits right of
// the traffic lights while they show.
export function PagePicker({ pages, page, selected, onPage, onNew, onRename, onRemove, onMove, chromeInset }: Props) {
  const [open, setOpen] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const current = pages.find((p) => p.id === page) ?? pages[0]

  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && root.current?.contains(e.target as Node)) return
      setOpen(false)
      setRenaming(null)
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
    }
  }, [open])

  if (!current) return null
  const row = "group flex h-7 items-center gap-2 rounded-md px-2 text-left text-[12px]"
  return (
    <div ref={root} data-pages className={`absolute top-1.5 z-20 ${chromeInset ? "left-[84px]" : "left-1.5"}`}>
      <div data-window-bar className="drag flex h-9 w-fit items-center rounded-xl border border-line bg-panel p-1">
      <button type="button" aria-label="Pages" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="no-drag flex h-7 max-w-[220px] items-center gap-1.5 rounded-lg px-2 text-[12px] text-fg hover:bg-raised">
        <Files size={14} strokeWidth={1.75} aria-hidden="true" className="flex-none text-fg2" />
        <span data-current-page className="truncate font-medium">
          {current.name}
        </span>
        <ChevronDown size={13} strokeWidth={2} aria-hidden="true" className="flex-none text-fg3" />
      </button>
      </div>
      {open && (
        <div role="menu" aria-label="Pages" className="mt-1.5 flex w-[240px] flex-col rounded-lg border border-line bg-panel p-1">
          <div className="t-label px-2 pt-1.5 pb-1">Pages</div>
          {pages.map((p) =>
            renaming === p.id ? (
              <input
                key={p.id}
                aria-label="Page name"
                autoFocus
                defaultValue={p.name}
                onFocus={(e) => e.target.select()}
                onBlur={(e) => {
                  onRename(p.id, e.target.value)
                  setRenaming(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur()
                  if (e.key === "Escape") setRenaming(null)
                  e.stopPropagation()
                }}
                className="h-7 rounded-md border border-sulfur bg-panel px-2 text-[12px] text-fg outline-none"
              />
            ) : (
              <div key={p.id} role="menuitem" data-page={p.id} tabIndex={0} onClick={() => (onPage(p.id), setOpen(false))} onDoubleClick={() => setRenaming(p.id)} onKeyDown={(e) => e.key === "Enter" && (onPage(p.id), setOpen(false))} className={`${row} cursor-pointer ${p.id === current.id ? "text-fg" : "text-fg2"} hover:bg-raised`}>
                <Check size={13} strokeWidth={2} aria-hidden="true" className={`flex-none ${p.id === current.id ? "text-sulfur-ink" : "invisible"}`} />
                <span className="truncate">{p.name}</span>
                <span className="ml-auto flex flex-none gap-0.5 opacity-0 group-hover:opacity-100">
                  <button type="button" aria-label={`Rename ${p.name}`} onClick={(e) => (e.stopPropagation(), setRenaming(p.id))} className="grid size-6 place-items-center rounded text-fg3 hover:text-fg">
                    <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  {pages.length > 1 && (
                    <button type="button" aria-label={`Remove ${p.name}`} title="Remove the page; its boards move to the page before it" onClick={(e) => (e.stopPropagation(), onRemove(p.id))} className="grid size-6 place-items-center rounded text-fg3 hover:text-lava">
                      <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  )}
                </span>
              </div>
            ),
          )}
          <button type="button" role="menuitem" onClick={() => (onNew(), setOpen(false))} className={`${row} text-fg2 hover:bg-raised hover:text-fg`}>
            <Plus size={13} strokeWidth={2} aria-hidden="true" />
            New page
          </button>
          {selected && pages.length > 1 && (
            <>
              <div className="t-label mt-1 truncate border-t border-line px-2 pt-2.5 pb-1">Move {selected.name} to</div>
              {pages
                .filter((p) => p.id !== current.id)
                .map((p) => (
                  <button key={p.id} type="button" role="menuitem" data-move-to={p.id} onClick={() => (onMove(selected.id, p.id), setOpen(false))} className={`${row} text-fg2 hover:bg-raised hover:text-fg`}>
                    <span className="w-[13px]" />
                    <span className="truncate">{p.name}</span>
                  </button>
                ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
