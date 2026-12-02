import { ChevronDown, ChevronRight, File as FileIcon, FileText, Folder, FolderOpen, Image as ImageIcon, Music, Type, Video, X, type LucideIcon } from "lucide-react"
import { useMemo, useState } from "react"
import type { AssetEntry } from "../shared/ipc"
import { formatTimecode } from "./format"
import type { Board } from "./types"

// What's dragged out of the drawer: a recording (once it's read), or any
// other file, by its path in the folder. On the canvas it becomes a board;
// in the ask box, an @mention.
export type DraggedAsset = { kind: "recording"; sourceId: string; path: string } | { kind: "file"; path: string }
export const ASSET_MIME = "application/x-eyeoh-asset"

interface Props {
  files: AssetEntry[] // the folder, as it is
  recordings: Board[] // its videos, as eyeoh reads them: by their path
  dir: string // the folder, to match recordings to files
  onUse: (asset: DraggedAsset) => void // a double-click: put it on the canvas
  onShowFolder?: () => void
  onClose: () => void
  chromeInset?: boolean // leave room at the top left for the traffic lights
}

export const FILES_WIDTH = 260

const ICONS: Record<AssetEntry["kind"], LucideIcon> = { image: ImageIcon, video: Video, audio: Music, font: Type, text: FileText, other: FileIcon }

interface Node {
  name: string
  path: string
  file?: AssetEntry
  children: Node[]
}

// FilesDrawer: the project folder as it is, folders and files, like an
// editor's sidebar; hidden until it's wanted (⌘B). Videos show how far
// eyeoh has read them. Drag a file onto the canvas to make a board of it,
// or into the ask box to mention it.
export function FilesDrawer({ files, recordings, dir, onUse, onShowFolder, onClose, chromeInset }: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const tree = useMemo(() => buildTree(files), [files])
  const recordingOf = (rel: string) => recordings.find((r) => r.video.path === `${dir}/${rel}`)
  const dragged = (f: AssetEntry): DraggedAsset | null => {
    if (f.kind !== "video") return { kind: "file", path: f.path }
    const r = recordingOf(f.path)
    return r?.sourceId && r.index ? { kind: "recording", sourceId: r.sourceId, path: f.path } : null
  }

  const row = (n: Node, depth: number) => {
    if (!n.file) {
      const expanded = open.has(n.path)
      return (
        <div key={n.path}>
          <button
            type="button"
            data-folder={n.path}
            onClick={() => setOpen((o) => (o.has(n.path) ? new Set([...o].filter((x) => x !== n.path)) : new Set([...o, n.path])))}
            className="flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[12px] text-fg2 hover:bg-raised hover:text-fg"
            style={{ paddingLeft: 8 + depth * 14 }}
          >
            {expanded ? <ChevronDown size={12} strokeWidth={2} aria-hidden="true" className="flex-none text-fg3" /> : <ChevronRight size={12} strokeWidth={2} aria-hidden="true" className="flex-none text-fg3" />}
            <Folder size={13} strokeWidth={1.75} aria-hidden="true" className="flex-none text-fg3" />
            <span className="truncate">{n.name}</span>
          </button>
          {expanded && n.children.map((c) => row(c, depth + 1))}
        </div>
      )
    }
    const f = n.file
    const Icon = ICONS[f.kind]
    const rec = f.kind === "video" ? recordingOf(f.path) : undefined
    const asset = dragged(f)
    const state = rec?.importError ? "failed" : rec?.index ? "done" : f.kind === "video" ? "running" : undefined
    const detail = f.kind !== "video" ? null : rec?.importError ? "couldn't read it" : rec?.index ? `${formatTimecode(rec.index.durationMs)[0]} · ${rec.index.transcript === "done" ? `${rec.index.words.length} words` : "no transcript"}` : rec?.importing ? `reading · ${Math.round(rec.importing.overall * 100)}%` : "reading…"
    return (
      <div
        key={n.path}
        role="button"
        tabIndex={0}
        data-file={f.path}
        data-read={state}
        draggable={!!asset}
        onDragStart={(e) => {
          if (!asset) return
          e.dataTransfer.setData(ASSET_MIME, JSON.stringify(asset))
          e.dataTransfer.setData("text/plain", `@${f.path}`)
          e.dataTransfer.effectAllowed = "copy"
        }}
        onDoubleClick={() => asset && (asset.kind === "recording" || f.kind === "image") && onUse(asset)}
        title={f.kind === "video" ? (asset ? "Drag onto the canvas (or double-click) to make a video board; into the ask box to mention it" : "eyeoh is reading it") : f.kind === "image" ? "Drag onto the canvas (or double-click) to make a design of it; into the ask box to mention it" : "Drag into the ask box to mention it"}
        className={`flex min-h-7 items-center gap-1.5 rounded-md py-1 pr-2 ${asset ? "cursor-grab hover:bg-raised" : ""}`}
        style={{ paddingLeft: 8 + depth * 14 + 18 }}
      >
        {f.url ? <img src={f.url} alt="" className="size-4 flex-none rounded-[2px] object-cover" /> : <Icon size={13} strokeWidth={1.75} aria-hidden="true" className="flex-none text-fg3" />}
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[12px] text-fg">{n.name}</span>
          {detail && <span className={`truncate text-[10.5px] ${rec?.importError ? "text-lava" : "text-fg3"}`}>{detail}</span>}
        </span>
      </div>
    )
  }

  return (
    <aside data-files aria-label="Files" className="flex min-h-0 flex-none flex-col border-r border-line bg-panel" style={{ width: FILES_WIDTH }}>
      <div className={`drag flex flex-none items-center gap-1 border-b border-line pr-1.5 ${chromeInset ? "h-12 pl-[80px]" : "h-10 pl-3"}`}>
        <span className="text-[12px] font-medium">Files</span>
        <span className="text-[11px] text-fg3">⌘B</span>
        {onShowFolder && (
          <button type="button" aria-label="Show the folder" title="Show the project folder in Finder" onClick={onShowFolder} className="no-drag ml-auto grid size-7 place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg">
            <FolderOpen size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
        <button type="button" aria-label="Close the files" title="Close (⌘B)" onClick={onClose} className={`no-drag grid size-7 place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg ${onShowFolder ? "" : "ml-auto"}`}>
          <X size={13} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
        {files.length === 0 ? <p className="px-2 py-1 text-[12px] leading-[1.5] text-fg3">The folder is empty. Put files in it with Finder, or drop them on the window.</p> : tree.map((n) => row(n, 0))}
      </div>
    </aside>
  )
}

// buildTree turns paths into folders and files, folders first, by name.
function buildTree(files: AssetEntry[]): Node[] {
  const root: Node = { name: "", path: "", children: [] }
  for (const f of files) {
    const parts = f.path.split("/")
    let at = root
    parts.forEach((part, i) => {
      const p = parts.slice(0, i + 1).join("/")
      if (i === parts.length - 1) {
        at.children.push({ name: part, path: p, file: f, children: [] })
        return
      }
      let next = at.children.find((c) => !c.file && c.name === part)
      if (!next) {
        next = { name: part, path: p, children: [] }
        at.children.push(next)
      }
      at = next
    })
  }
  const sort = (n: Node) => {
    n.children.sort((a, b) => (!a.file === !b.file ? a.name.localeCompare(b.name) : a.file ? 1 : -1))
    n.children.forEach(sort)
  }
  sort(root)
  return root.children
}
