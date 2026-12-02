import { FileText, Folder, FolderOpen, Image as ImageIcon, Music, Type, Video, File as FileIcon, type LucideIcon } from "lucide-react"
import type { AssetEntry } from "../shared/ipc"
import { formatTimecode } from "./format"
import type { DraggedAsset } from "./FilesDrawer"
import { ASSET_MIME } from "./FilesDrawer"
import type { Board } from "./types"

interface Props {
  name: string
  displayDir: string
  dir: string
  files: AssetEntry[]
  recordings: Board[] // the folder's videos, as io reads them
  onUse: (asset: DraggedAsset) => void // put it on the canvas
  onShowFolder?: () => void
  onHome?: () => void // back to all the projects
}

const ICONS: Record<AssetEntry["kind"], LucideIcon> = { image: ImageIcon, video: Video, audio: Music, font: Type, text: FileText, other: FileIcon }
const MAX_CARDS = 12

// ProjectHome: an open project with nothing on its canvas yet. It shows
// what's in the folder, recordings and pictures first, and a click puts one
// on the canvas; or the creator asks io below.
export function ProjectHome({ name, displayDir, dir, files, recordings, onUse, onShowFolder, onHome }: Props) {
  const recordingOf = (rel: string) => recordings.find((r) => r.video.path === `${dir}/${rel}`)
  const media = files.filter((f) => f.kind === "video" || f.kind === "image")
  const other = files.filter((f) => f.kind !== "video" && f.kind !== "image")
  const shown = media.slice(0, MAX_CARDS)
  return (
    <div data-project-home className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full w-[min(760px,calc(100%-160px))] flex-col justify-center gap-6 pt-16 pb-36">
        <div className="flex items-end gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            {onHome && (
              <button type="button" data-home-link onClick={onHome} className="-ml-1 mb-1 w-fit rounded px-1 text-[12px] text-fg3 hover:bg-raised hover:text-fg2">
                ‹ All projects
              </button>
            )}
            <h1 data-project-name className="truncate text-[22px] font-semibold tracking-[-0.02em] text-fg">
              {name}
            </h1>
            <p className="flex items-center gap-1.5 truncate text-[11.5px] text-fg3">
              <Folder size={12} strokeWidth={1.75} aria-hidden="true" className="flex-none" />
              {displayDir} · {files.length === 0 ? "empty" : files.length === 1 ? "1 file" : `${files.length} files`}
            </p>
          </div>
          {onShowFolder && (
            <button type="button" onClick={onShowFolder} className="ml-auto flex h-7 flex-none items-center gap-1.5 rounded-md px-2.5 text-[12px] text-fg2 hover:bg-raised hover:text-fg">
              <FolderOpen size={13} strokeWidth={1.75} aria-hidden="true" />
              Show in Finder
            </button>
          )}
        </div>

        {files.length === 0 ? (
          <div className="grid place-items-center rounded-xl border border-dashed border-line px-6 py-14 text-center">
            <p className="text-[13px] text-fg">The folder is empty</p>
            <p className="mt-1.5 max-w-[360px] text-[12px] leading-[1.55] text-fg2">Drop recordings, pictures or music on the window, or put them in the folder with Finder. Or ask io below to make something from scratch.</p>
          </div>
        ) : (
          <>
            {shown.length > 0 && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
                {shown.map((f) => {
                  const rec = f.kind === "video" ? recordingOf(f.path) : undefined
                  const asset: DraggedAsset | null = f.kind === "image" ? { kind: "file", path: f.path } : rec?.sourceId && rec.index ? { kind: "recording", sourceId: rec.sourceId, path: f.path } : null
                  const picture = f.kind === "image" ? f.url : rec?.index?.shots[0]?.frame
                  const detail = f.kind === "image" ? "picture" : rec?.importError ? "couldn't read it" : rec?.index ? formatTimecode(rec.index.durationMs)[0] : rec?.importing ? `reading · ${Math.round(rec.importing.overall * 100)}%` : "reading…"
                  const Icon = ICONS[f.kind]
                  return (
                    <button
                      key={f.path}
                      type="button"
                      data-home-file={f.path}
                      disabled={!asset}
                      onClick={() => asset && onUse(asset)}
                      draggable={!!asset}
                      onDragStart={(e) => {
                        if (!asset) return
                        e.dataTransfer.setData(ASSET_MIME, JSON.stringify(asset))
                        e.dataTransfer.setData("text/plain", `@${f.path}`)
                        e.dataTransfer.effectAllowed = "copy"
                      }}
                      title={asset ? "Put it on the canvas" : "io is reading it"}
                      className="group flex flex-col overflow-hidden rounded-lg border border-line bg-panel text-left enabled:hover:border-fg3 disabled:cursor-progress"
                    >
                      <span className="grid aspect-video w-full place-items-center overflow-hidden bg-raised">
                        {picture ? <img src={picture} alt="" className="size-full object-cover transition-transform group-enabled:group-hover:scale-[1.03]" /> : <Icon size={20} strokeWidth={1.5} aria-hidden="true" className="text-fg3" />}
                      </span>
                      <span className="flex flex-col gap-0.5 px-2.5 py-2">
                        <span className="truncate text-[12px] text-fg">{f.path.split("/").pop()}</span>
                        <span className={`truncate text-[10.5px] ${rec?.importError ? "text-lava" : "text-fg3"}`}>{detail}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
            {(other.length > 0 || media.length > shown.length) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {other.slice(0, 10).map((f) => {
                  const Icon = ICONS[f.kind]
                  return (
                    <span key={f.path} data-home-other={f.path} title={`Mention it in a task with @${f.path}`} className="flex h-7 max-w-[220px] items-center gap-1.5 rounded-md border border-line px-2 text-[11.5px] text-fg2">
                      <Icon size={12} strokeWidth={1.75} aria-hidden="true" className="flex-none text-fg3" />
                      <span className="truncate">{f.path.split("/").pop()}</span>
                    </span>
                  )
                })}
                {other.length + media.length - shown.length - Math.min(other.length, 10) > 0 && <span className="text-[11.5px] text-fg3">and {other.length + media.length - shown.length - Math.min(other.length, 10)} more in Files (⌘B)</span>}
              </div>
            )}
            <p className="text-[12px] text-fg3">Click a recording or picture to put it on the canvas, or ask io below.</p>
          </>
        )}
      </div>
    </div>
  )
}
