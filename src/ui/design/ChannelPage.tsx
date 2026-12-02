import { FolderOpen, MoreHorizontal, Pencil, Plus, Trash2, X } from "lucide-react"
import { useState } from "react"
import { ChannelMark } from "@/components/icons"
import { Crumb, PageHeader } from "@/components/PageHeader"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ago } from "@/lib/time"
import type { Channel, RecentProject } from "../../shared/ipc"
import { MadeChart, minutes, Panel, RangePicker, Tiles } from "./insights"

interface Props {
  channel: Channel
  channels: Channel[]
  projects: RecentProject[] // the channel's
  onNewVideo: () => void
  onOpen: (dir: string) => void
  onRename: (name: string) => Promise<void>
  onShowProject: (dir: string) => void
  onMoveProject: (dir: string, channel: string) => void
  onForget: (dir: string) => void
  onDelete: (p: RecentProject) => void
  onDrop: (paths: string[]) => void
}

// ChannelPage: a channel's Overview, as jove's group overview: its
// activity (what's made and waiting, exports and approvals per day) and its
// projects, each with its pieces by state. Recordings dropped here get a
// project of their own in this channel.
export function ChannelPage({ channel, channels, projects, onNewVideo, onOpen, onRename, onShowProject, onMoveProject, onForget, onDelete, onDrop }: Props) {
  const [days, setDays] = useState(30)
  const [renaming, setRenaming] = useState<string | null>(null)
  const since = Date.now() - days * 86_400_000
  const sum = (k: "planned" | "making" | "review" | "done") => projects.reduce((t, p) => t + (p.pieces?.[k] ?? 0), 0)
  const exports = projects.flatMap((p) => p.exports ?? [])
  const done = projects.flatMap((p) => p.doneAt ?? [])
  const pathOf = (f: File) => window.eyeoh?.pathForFile(f) ?? ""
  return (
    <div
      data-welcome
      data-channel-page={channel.id}
      className="flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        const files = [...e.dataTransfer.files]
        if (files.length === 0) return
        e.preventDefault()
        onDrop(files.map(pathOf))
      }}
    >
      <PageHeader
        actions={
          <Button size="sm" className="h-7" data-projects-new onClick={onNewVideo}>
            <Plus /> New video
          </Button>
        }
      >
        <ChannelMark name={channel.name} className="size-5 rounded-[5px]" />
        {renaming !== null ? (
          <form
            className="flex items-center gap-1"
            onSubmit={async (e) => {
              e.preventDefault()
              if (renaming.trim()) await onRename(renaming.trim())
              setRenaming(null)
            }}
          >
            <Input autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} onBlur={() => setRenaming(null)} onKeyDown={(e) => e.key === "Escape" && setRenaming(null)} className="h-7 w-56 text-[13px]" />
          </form>
        ) : (
          <>
            <Crumb>{channel.name}</Crumb>
            <span className="text-muted-foreground">Channel</span>
            <Button variant="ghost" size="icon" className="size-6 text-muted-foreground" aria-label="Rename the channel" onClick={() => setRenaming(channel.name)}>
              <Pencil className="size-3" />
            </Button>
          </>
        )}
      </PageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div data-projects-overview className="mx-auto grid w-full max-w-6xl gap-5 p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight">Activity</h2>
            <RangePicker days={days} onDays={setDays} />
          </div>
          <Tiles
            tiles={[
              { label: "Done", value: sum("done"), detail: `${done.filter((t) => t >= since).length} approved in ${days}d` },
              { label: "In review", value: sum("review"), detail: "waiting for you" },
              { label: "Making", value: sum("making"), detail: `${sum("planned")} planned` },
              { label: "Exports", value: exports.filter((t) => t >= since).length, detail: `${exports.length} in all` },
              { label: "Footage", value: minutes(projects.reduce((t, p) => t + (p.footageMs ?? 0), 0)), detail: projects.length === 1 ? "1 project" : `${projects.length} projects` },
            ]}
          />
          <MadeChart exports={exports} done={done} days={days} />
          <Panel title="Projects">
            {projects.length === 0 ? (
              <p className="px-4 py-8 text-center text-[13px] text-muted-foreground">No projects in {channel.name} yet. Start one with New video, or drop recordings here.</p>
            ) : (
              <Table data-projects-list>
                <TableHeader>
                  <TableRow className="text-xs">
                    <TableHead className="pl-4">Project</TableHead>
                    <TableHead className="text-right">Planned</TableHead>
                    <TableHead className="text-right">Making</TableHead>
                    <TableHead className="text-right">In review</TableHead>
                    <TableHead className="text-right">Done</TableHead>
                    <TableHead className="text-right">Exports</TableHead>
                    <TableHead className="text-right">Footage</TableHead>
                    <TableHead className="text-right">Opened</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projects.map((p) => (
                    <TableRow key={p.dir} data-project-row={p.dir} data-recent={p.dir} className="cursor-default" onClick={() => onOpen(p.dir)}>
                      <TableCell className="pl-4">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className="relative block h-8 w-14 flex-none overflow-hidden rounded-md bg-muted">{p.cover && <img src={p.cover} alt="" className="size-full object-cover" />}</span>
                          <span className="flex min-w-0 flex-col">
                            <span className="truncate font-medium">
                              <span className="mr-1 text-muted-foreground">#</span>
                              {p.name}
                            </span>
                            <span className="truncate text-xs text-muted-foreground">{p.displayDir}</span>
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{p.pieces?.planned ?? 0}</TableCell>
                      <TableCell className="text-right tabular-nums">{p.pieces?.making ?? 0}</TableCell>
                      <TableCell className="text-right tabular-nums text-review">{p.pieces?.review || ""}</TableCell>
                      <TableCell className="text-right tabular-nums">{p.pieces?.done ?? 0}</TableCell>
                      <TableCell className="text-right tabular-nums">{p.exports?.length ?? 0}</TableCell>
                      <TableCell className="text-right tabular-nums">{p.footageMs ? minutes(p.footageMs) : "—"}</TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground">{p.openedAt ? ago(p.openedAt) : "—"}</TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label={`More for ${p.name}`}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="min-w-48">
                            <DropdownMenuItem onClick={() => onShowProject(p.dir)}>
                              <FolderOpen /> Show in Finder
                            </DropdownMenuItem>
                            {channels
                              .filter((c) => c.id !== channel.id)
                              .map((c) => (
                                <DropdownMenuItem key={c.id} onClick={() => onMoveProject(p.dir, c.id)}>
                                  <ChannelMark name={c.name} className="size-4 rounded-[4px] text-[9px]" /> Move to {c.name}
                                </DropdownMenuItem>
                              ))}
                            <DropdownMenuItem onClick={() => onForget(p.dir)}>
                              <X /> Remove from list
                            </DropdownMenuItem>
                            {p.deletable && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" data-delete-project-item onClick={() => onDelete(p)}>
                                  <Trash2 /> Delete project…
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Panel>
        </div>
      </div>
    </div>
  )
}
