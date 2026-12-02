import { File as FileIcon, FileText, FolderOpen, Image as ImageIcon, Music, Plus, Type, Video, X, type LucideIcon } from "lucide-react"
import { useMemo } from "react"
import type { AssetEntry } from "../shared/ipc"
import { ASSET_MIME, type DraggedAsset } from "./drag"
import { formatTimecode } from "./format"
import type { Board } from "./types"

export interface MediaProps {
  files: AssetEntry[] // the folder, as it is
  recordings: Board[] // its videos, as jovio reads them: by their path
  dir: string // the folder, to match recordings to files
  video: string | null // the selected video's name, for music
  onUse: (asset: DraggedAsset) => void // on the canvas
  onMusic: (path: string) => void // under the selected video
  onAdd: () => void // files into the folder
  onShowFolder: () => void
}

const ICONS: Record<AssetEntry["kind"], LucideIcon> = { image: ImageIcon, video: Video, audio: Music, font: Type, text: FileText, other: FileIcon }

// MediaPanel: the project's media, all together: the recordings (their
// first frame and length, or how far jovio is with reading them), the
// pictures, the music, as thumbnails to use. A click puts
// a recording or a picture on the canvas, or music under the selected video;
// anything drags onto the canvas, or into the ask box to mention it.
export function MediaPanel({ files: all, recordings, dir, video, onUse, onMusic, onAdd, onShowFolder, onClose, page }: MediaProps & { onClose?: () => void; page?: boolean }) {
  // jovio's own exports aren't media to make with (jovio doesn't read them).
  const files = useMemo(() => all.filter((f) => !f.path.startsWith("exports/")), [all])
  const recordingOf = (rel: string) => recordings.find((r) => r.video.path === `${dir}/${rel}`)
  return (
    <div role={page ? "region" : "dialog"} aria-label="Media" data-media-panel data-media-page={page ? "" : undefined} className={page ? "flex h-full min-h-0 flex-col bg-chrome" : "absolute top-[calc(100%+8px)] right-0 z-30 flex max-h-[min(640px,calc(100vh-200px))] w-[392px] flex-col overflow-hidden rounded-xl border border-line bg-panel elev-float"}>
      <div className={`flex flex-none items-center gap-1 border-b border-line pr-1.5 ${page ? "h-11 pl-4" : "h-10 pl-3"}`}>
        <span className="text-[12px] font-medium text-fg">Media</span>
        <span className="mr-auto pl-1 text-[11px] text-fg3">{files.length}</span>
        <button type="button" data-add-files onClick={onAdd} title="Copy files into the project" className="flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-fg2 hover:bg-raised hover:text-fg">
          <Plus size={12} strokeWidth={2} aria-hidden="true" />
          Add files
        </button>
        <button type="button" aria-label="Show in Finder" title="Show the project folder in Finder" onClick={onShowFolder} className="grid size-7 place-items-center rounded-md text-fg3 hover:bg-raised hover:text-fg">
          <FolderOpen size={13} strokeWidth={1.75} aria-hidden="true" />
        </button>
        {onClose && (
          <button type="button" aria-label="Close the media" onClick={onClose} className="grid size-7 place-items-center rounded-md text-fg3 hover:bg-raised hover:text-fg">
            <X size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className={`min-h-0 overflow-y-auto ${page ? "flex-1 p-4" : "p-3"}`}>
        {files.length === 0 ? (
          <p className="py-6 text-center text-[12px] leading-[1.55] text-fg3">The project has no media yet. Add files, or drop them on the window.</p>
        ) : (
          <div className={page ? "grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4" : "grid grid-cols-3 gap-2"}>
            {files.map((f) => {
              const rec = f.kind === "video" ? recordingOf(f.path) : undefined
              const asset: DraggedAsset | null = f.kind === "video" ? (rec?.sourceId && rec.index ? { kind: "recording", sourceId: rec.sourceId, path: f.path } : null) : { kind: "file", path: f.path }
              const state = f.kind !== "video" ? undefined : rec?.importError ? "failed" : rec?.index ? "done" : "running"
              const picture = f.kind === "image" ? f.url : rec?.index?.shots[0]?.frame
              const usable = (f.kind === "video" && !!asset) || f.kind === "image" || (f.kind === "audio" && !!video)
              const how = f.kind === "video" ? (asset ? "Put it on the canvas" : "jovio is reading it") : f.kind === "image" ? "Put it on the canvas" : f.kind === "audio" ? (video ? `Put it under “${video}” as music` : "Select a video to put it under as music") : `Mention it in a task with @${f.path}`
              const Icon = ICONS[f.kind]
              const name = f.path.split("/").pop() ?? f.path
              return (
                <button
                  key={f.path}
                  type="button"
                  data-media-item={f.path}
                  data-read={state}
                  title={`${f.path}\n${how}`}
                  disabled={!usable && f.kind !== "other" && f.kind !== "text" && f.kind !== "font"}
                  onClick={() => {
                    if (!usable) return
                    if (f.kind === "audio") onMusic(f.path)
                    else if (asset) onUse(asset)
                  }}
                  draggable={!!asset}
                  onDragStart={(e) => {
                    if (!asset) return
                    e.dataTransfer.setData(ASSET_MIME, JSON.stringify(asset))
                    e.dataTransfer.setData("text/plain", `@${f.path}`)
                    e.dataTransfer.effectAllowed = "copy"
                  }}
                  className="group flex min-w-0 flex-col text-left disabled:cursor-progress"
                >
                  <span className={`relative grid aspect-video w-full place-items-center overflow-hidden rounded-md bg-raised ring-1 ring-line ${usable ? "group-hover:ring-fg3" : ""}`}>
                    {picture ? <img src={picture} alt="" draggable={false} className="size-full object-cover" /> : <Icon size={18} strokeWidth={1.5} aria-hidden="true" className="text-fg3" />}
                    {f.kind === "video" && rec?.index && <span className="absolute right-1 bottom-1 rounded bg-black/60 px-1 text-[9.5px] text-white tabular-nums">{formatTimecode(rec.index.durationMs)[0]}</span>}
                    {f.kind === "video" && !rec?.index && !rec?.importError && <span className="absolute inset-x-1 bottom-1 truncate rounded bg-black/60 px-1 text-center text-[9.5px] text-white">reading{rec?.importing ? ` ${Math.round(rec.importing.overall * 100)}%` : "…"}</span>}
                    {rec?.importError && <span className="absolute inset-x-1 bottom-1 truncate rounded bg-lava/90 px-1 text-center text-[9.5px] text-white">couldn't read</span>}
                  </span>
                  <span className="truncate pt-1 text-[10.5px] text-fg2 group-hover:text-fg">{name}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
