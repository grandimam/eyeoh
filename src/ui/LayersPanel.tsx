import { Blocks, Group, Image, Layers, Square, Type, X, type LucideIcon } from "lucide-react"
import { useMemo } from "react"
import type { DesignBoard } from "../shared/project"
import { parseBody, tree, type LayerKind } from "./design-dom"

const ICONS: Record<LayerKind, LucideIcon> = { text: Type, image: Image, shape: Square, group: Group, component: Blocks }

interface Props {
  design: DesignBoard
  selected: string | null
  onClose: () => void
  onSelect: (path: string) => void
}

export const LAYERS_WIDTH = 232

// LayersPanel: the selected design's elements, outermost first, opening from
// the toolbar's Layers button at its side, as Figma keeps layers by its tools.
export function LayersPanel({ design, selected, onClose, onSelect }: Props) {
  const items = useMemo(() => tree(parseBody(design.html)), [design.html])
  return (
    <div data-layers className="absolute top-0 left-[calc(100%+8px)] z-20 flex max-h-[min(560px,calc(100vh-220px))] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[0_8px_30px_rgb(0_0_0/0.10)] group-data-[flip]/rail:right-[calc(100%+8px)] group-data-[flip]/rail:left-auto" style={{ width: LAYERS_WIDTH }}>
      <div className="flex h-9 flex-none items-center gap-2 pr-1.5 pl-3 text-[12px] text-fg">
        <Layers size={14} strokeWidth={1.75} aria-hidden="true" className="text-fg2" />
        <span className="font-medium">Layers</span>
        <span className="text-[11px] text-fg3">{items.length}</span>
        <button type="button" aria-label="Close the layers" onClick={onClose} className="ml-auto grid size-6 place-items-center rounded-md text-fg3 hover:bg-raised hover:text-fg">
          <X size={12} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <div role="tree" aria-label="Layers" className="flex min-h-0 flex-col overflow-y-auto border-t border-line py-1.5">
          {items.map((it) => (
            <button
              key={it.path}
              type="button"
              role="treeitem"
              aria-selected={it.path === selected}
              data-layer-path={it.path}
              onClick={() => onSelect(it.path)}
              className={`flex h-7 flex-none items-center gap-2 truncate pr-3 text-left text-[12px] ${it.path === selected ? "bg-sulfur-soft text-sulfur-ink" : "text-fg2 hover:bg-raised hover:text-fg"}`}
              style={{ paddingLeft: 12 + it.depth * 14 }}
            >
              {(() => {
                const Icon = ICONS[it.kind]
                return <Icon size={12} strokeWidth={1.75} aria-hidden="true" className="flex-none text-fg3" />
              })()}
              <span className="truncate">{it.label}</span>
            </button>
          ))}
      </div>
    </div>
  )
}
