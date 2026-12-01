import { ChevronDown, ChevronRight, Layers } from "lucide-react"
import { useMemo } from "react"
import type { DesignBoard } from "../shared/project"
import { parseBody, tree } from "./design-dom"

interface Props {
  design: DesignBoard
  selected: string | null
  open: boolean
  onOpen: (open: boolean) => void
  onSelect: (path: string) => void
}

export const LAYERS_WIDTH = 232

// LayersPanel: the selected design's elements, outermost first, under the
// page pill at the top left of the canvas (beside the tools), as Figma keeps
// layers under its pages. It folds to its title.
export function LayersPanel({ design, selected, open, onOpen, onSelect }: Props) {
  const items = useMemo(() => tree(parseBody(design.html)), [design.html])
  return (
    <div data-layers className="absolute top-[58px] left-[60px] z-20 flex max-h-[calc(100%-160px)] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[0_8px_30px_rgb(0_0_0/0.10)]" style={{ width: LAYERS_WIDTH }}>
      <button type="button" aria-expanded={open} onClick={() => onOpen(!open)} className="flex h-9 flex-none items-center gap-2 px-3 text-left text-[12.5px] text-fg hover:bg-raised">
        <Layers size={14} strokeWidth={1.75} aria-hidden="true" className="text-fg2" />
        <span className="font-medium">Layers</span>
        <span className="font-mono text-[11px] text-fg3">{items.length}</span>
        {open ? <ChevronDown size={13} strokeWidth={2} aria-hidden="true" className="ml-auto text-fg3" /> : <ChevronRight size={13} strokeWidth={2} aria-hidden="true" className="ml-auto text-fg3" />}
      </button>
      {open && (
        <div role="tree" aria-label="Layers" className="flex min-h-0 flex-col overflow-y-auto border-t border-line py-1.5">
          {items.map((it) => (
            <button
              key={it.path}
              type="button"
              role="treeitem"
              aria-selected={it.path === selected}
              data-layer-path={it.path}
              onClick={() => onSelect(it.path)}
              className={`flex h-7 flex-none items-center gap-2 truncate pr-3 text-left text-[12.5px] ${it.path === selected ? "bg-sulfur-soft text-sulfur-ink" : "text-fg2 hover:bg-raised hover:text-fg"}`}
              style={{ paddingLeft: 12 + it.depth * 14 }}
            >
              <span className="font-mono text-[10.5px] text-fg3">{it.tag}</span>
              <span className="truncate">{it.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
