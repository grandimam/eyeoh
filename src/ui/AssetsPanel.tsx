import { FileText, FolderOpen, Image as ImageIcon, Music, Plus, Type, Video, File as FileIcon, type LucideIcon } from "lucide-react"
import type { AssetEntry } from "../shared/ipc"
import { formatTimecode } from "./format"
import type { Board } from "./types"

// What's dragged from the panel onto the canvas: a recording, or a file in
// the assets folder.
export type DraggedAsset = { kind: "recording"; sourceId: string } | { kind: "file"; path: string }
export const ASSET_MIME = "application/x-eyeoh-asset"

interface Props {
  recordings: Board[] // imported (or importing) recordings, without boards
  assets: AssetEntry[] // the assets folder
  onImport?: () => void
  onShowFolder?: () => void
  onUse: (asset: DraggedAsset) => void // a double-click: put it on the canvas
}

export const ASSETS_WIDTH = 248

const GROUPS: Array<{ kind: AssetEntry["kind"]; title: string; icon: LucideIcon }> = [
  { kind: "image", title: "Images", icon: ImageIcon },
  { kind: "video", title: "Clips", icon: Video },
  { kind: "audio", title: "Audio", icon: Music },
  { kind: "font", title: "Fonts", icon: Type },
  { kind: "text", title: "Notes", icon: FileText },
  { kind: "other", title: "Other", icon: FileIcon },
]

// AssetsPanel: everything the project has to make videos with, at the left
// of the canvas: the recordings eyeoh has imported (and is importing), and
// what's in the assets folder, any kind. Drag one onto the canvas to make a
// board of it, or double-click; the agent sees them all.
export function AssetsPanel({ recordings, assets, onImport, onShowFolder, onUse }: Props) {
  const drag = (asset: DraggedAsset) => (e: React.DragEvent) => {
    e.dataTransfer.setData(ASSET_MIME, JSON.stringify(asset))
    e.dataTransfer.effectAllowed = "copy"
  }
  const empty = recordings.length === 0 && assets.length === 0
  return (
    <aside data-assets aria-label="Assets" className="flex min-h-0 flex-none flex-col border-r border-line bg-panel" style={{ width: ASSETS_WIDTH }}>
      <div className="flex h-10 flex-none items-center gap-1 border-b border-line pr-1.5 pl-3">
        <span className="text-[12px] font-medium">Assets</span>
        {!empty && <span className="text-[11px] text-fg3">{recordings.length + assets.length}</span>}
        {onShowFolder && (
          <button type="button" aria-label="Show the assets folder" title="Show the assets folder in Finder" onClick={onShowFolder} className="ml-auto grid size-7 place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg">
            <FolderOpen size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
        {onImport && (
          <button type="button" aria-label="Import" title="Import files: recordings, images, music, fonts, notes" onClick={onImport} className={`grid size-7 place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg ${onShowFolder ? "" : "ml-auto"}`}>
            <Plus size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-2">
        {empty ? (
          <div className="flex flex-col items-start gap-3 px-3 py-2">
            <p className="text-[12px] leading-[1.5] text-fg3">Import what the video is made of: recordings, images, music, fonts, notes. Anything.</p>
            {onImport && (
              <button type="button" onClick={onImport} className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 text-[12px] font-medium text-on-primary hover:brightness-110">
                <Plus size={13} strokeWidth={2} aria-hidden="true" />
                Import files
              </button>
            )}
            <p className="text-[11px] text-fg3">or drop them anywhere in the window</p>
          </div>
        ) : (
          <>
            {recordings.length > 0 && (
              <section className="mb-2">
                <h3 className="t-label px-3 pt-1 pb-1.5">Recordings</h3>
                {recordings.map((r) => {
                  const ready = !!r.index && !!r.sourceId
                  const frame = r.index?.shots[0]?.frame
                  const state = r.importError ? "failed" : ready ? "done" : "running"
                  const detail = r.importError
                    ? "couldn't import"
                    : r.importing
                      ? `importing · ${r.importing.step} · ${Math.round(r.importing.overall * 100)}%`
                      : ready
                        ? `${formatTimecode(r.index!.durationMs)[0]} · ${r.index!.transcript === "done" ? `${r.index!.words.length} words` : "no transcript"}`
                        : "reading…"
                  return (
                    <div
                      key={r.id}
                      role="button"
                      tabIndex={0}
                      data-asset-recording={r.video.name}
                      data-import={state}
                      draggable={ready}
                      onDragStart={ready ? drag({ kind: "recording", sourceId: r.sourceId! }) : undefined}
                      onDoubleClick={() => ready && onUse({ kind: "recording", sourceId: r.sourceId! })}
                      onKeyDown={(e) => e.key === "Enter" && ready && onUse({ kind: "recording", sourceId: r.sourceId! })}
                      title={ready ? "Drag onto the canvas, or double-click, to make a video board of it" : undefined}
                      className={`mx-1.5 flex items-center gap-2.5 rounded-md px-1.5 py-1.5 ${ready ? "cursor-grab hover:bg-raised" : ""}`}
                    >
                      <span className="relative grid h-9 w-14 flex-none place-items-center overflow-hidden rounded-[3px] bg-raised">
                        {frame ? <img src={frame} alt="" className="size-full object-cover" /> : <Video size={14} strokeWidth={1.75} aria-hidden="true" className="text-fg3" />}
                        {r.importing && (
                          <span className="absolute inset-x-0 bottom-0 h-[2px] bg-line">
                            <span className="block h-full bg-sulfur" style={{ width: `${r.importing.overall * 100}%` }} />
                          </span>
                        )}
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[12px] text-fg">{r.video.name.replace(/\.[^.]+$/, "")}</span>
                        <span className={`truncate text-[11px] ${r.importError ? "text-lava" : "text-fg3"}`}>{detail}</span>
                      </span>
                    </div>
                  )
                })}
              </section>
            )}
            {GROUPS.map(({ kind, title, icon: Icon }) => {
              const items = assets.filter((a) => a.kind === kind)
              if (items.length === 0) return null
              return (
                <section key={kind} className="mb-2">
                  <h3 className="t-label px-3 pt-1 pb-1.5">{title}</h3>
                  {items.map((a) => (
                    <div
                      key={a.path}
                      role="button"
                      tabIndex={0}
                      data-asset={a.path}
                      draggable
                      onDragStart={drag({ kind: "file", path: a.path })}
                      onDoubleClick={() => onUse({ kind: "file", path: a.path })}
                      onKeyDown={(e) => e.key === "Enter" && onUse({ kind: "file", path: a.path })}
                      title={kind === "image" ? "Drag onto the canvas, or double-click, to make a design of it" : "eyeoh can use this; ask it to"}
                      className="mx-1.5 flex cursor-grab items-center gap-2.5 rounded-md px-1.5 py-1 hover:bg-raised"
                    >
                      <span className="grid size-8 flex-none place-items-center overflow-hidden rounded-[3px] bg-raised">
                        {a.url ? <img src={a.url} alt="" className="size-full object-cover" /> : <Icon size={14} strokeWidth={1.75} aria-hidden="true" className="text-fg3" />}
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[12px] text-fg">{a.path.split("/").pop()}</span>
                        <span className="truncate text-[11px] text-fg3">
                          {a.path.includes("/") ? `${a.path.slice(0, a.path.lastIndexOf("/"))} · ` : ""}
                          {size(a.bytes)}
                        </span>
                      </span>
                    </div>
                  ))}
                </section>
              )
            })}
          </>
        )}
      </div>
    </aside>
  )
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
