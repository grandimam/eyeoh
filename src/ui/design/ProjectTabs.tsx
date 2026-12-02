import { FolderOpen, Trash2, X } from "lucide-react"
import { useState } from "react"
import { ChannelMark, StatusIcon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { KIND_LABELS, PIECE_COLUMNS, STATUS_ICON, STATUS_TITLES } from "@/lib/pieces"
import { formatMS } from "@/lib/time"
import type { Channel, RecentProject } from "../../shared/ipc"
import { PIECE_KINDS, type Piece } from "../../shared/project"
import { MadeChart, minutes, Panel, RangePicker, Tiles } from "./insights"

// InsightsTab: a project's numbers, as jove's insights: its pieces by
// state, how long review takes, exports and approvals per day, and its
// pieces by kind.
export function InsightsTab({ pieces, about }: { pieces: Piece[]; about: RecentProject | undefined }) {
  const [days, setDays] = useState(30)
  const since = Date.now() - days * 86_400_000
  const count = (s: Piece["status"]) => pieces.filter((p) => p.status === s).length
  const done = pieces.filter((p) => p.status === "done")
  const exports = about?.exports ?? []
  const byAi = pieces.filter((p) => p.by === "ai").length
  // From made to approved: an approved piece's last change less when it began.
  const turn = done.map((p) => p.updatedAt - p.createdAt).filter((t) => t > 0)
  const avg = turn.length > 0 ? turn.reduce((a, b) => a + b, 0) / turn.length : 0
  return (
    <div data-project-insights className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid w-full max-w-6xl gap-5 p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">Activity</h2>
          <RangePicker days={days} onDays={setDays} />
        </div>
        <Tiles
          tiles={[
            { label: "Done", value: count("done"), detail: `${done.filter((p) => p.updatedAt >= since).length} approved in ${days}d` },
            { label: "In review", value: count("review"), detail: "waiting for you" },
            { label: "Making", value: count("making"), detail: `${count("planned")} planned` },
            { label: "Start to done", value: avg ? formatMS(avg) : "—", detail: "on average" },
            { label: "Exports", value: exports.filter((t) => t >= since).length, detail: `${minutes(about?.footageMs ?? 0)} of footage` },
          ]}
        />
        <MadeChart exports={exports} done={done.map((p) => p.updatedAt)} days={days} />
        <Panel title="By kind">
          <Table>
            <TableHeader>
              <TableRow className="text-xs">
                <TableHead className="pl-4">Kind</TableHead>
                {PIECE_COLUMNS.map((s) => (
                  <TableHead key={s} className="text-right">
                    <span className="inline-flex items-center gap-1.5">
                      <StatusIcon status={STATUS_ICON[s]} className="size-3" /> {STATUS_TITLES[s]}
                    </span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {PIECE_KINDS.map((k) => (
                <TableRow key={k}>
                  <TableCell className="pl-4 font-medium">{KIND_LABELS[k]}</TableCell>
                  {PIECE_COLUMNS.map((s) => (
                    <TableCell key={s} className="text-right tabular-nums">
                      {pieces.filter((p) => p.kind === k && p.status === s).length || <span className="text-muted-foreground">0</span>}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
            {byAi} of {pieces.length} made by jove, the rest by hand.
          </p>
        </Panel>
      </div>
    </div>
  )
}

// SettingsTab: a project's settings, as jove's project settings: where it
// is, its channel, and the danger zone.
export function SettingsTab({ about, channels, onShow, onMove, onForget, onDelete }: { about: RecentProject | undefined; channels: Channel[]; onShow: () => void; onMove: (channel: string) => void; onForget: () => void; onDelete: () => void }) {
  if (!about) return null
  return (
    <div data-project-settings className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid w-full max-w-3xl gap-6 p-6">
        <Section title="Project">
          <Row label="Folder" detail={about.displayDir}>
            <Button variant="outline" size="sm" onClick={onShow}>
              <FolderOpen /> Show in Finder
            </Button>
          </Row>
          <Row label="Channel" detail="Where it's listed, with its overview.">
            <Select value={about.channel ?? channels[0]?.id} onValueChange={onMove}>
              <SelectTrigger size="sm" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {channels.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    <ChannelMark name={c.name} className="size-4 rounded-[4px] text-[9px]" /> {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
        </Section>
        <Section title="Danger zone">
          <Row label="Remove from list" detail="Off the sidebar and Home; the folder and everything in it stay.">
            <Button variant="outline" size="sm" onClick={onForget}>
              <X /> Remove
            </Button>
          </Row>
          {about.deletable && (
            <Row label="Delete project" detail="Its folder goes to the Trash, with everything in it.">
              <Button variant="destructive" size="sm" data-project-delete onClick={onDelete}>
                <Trash2 /> Delete…
              </Button>
            </Row>
          )}
        </Section>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2">
      <h2 className="text-[13px] font-semibold">{title}</h2>
      <div className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">{children}</div>
    </section>
  )
}

function Row({ label, detail, children }: { label: string; detail?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium">{label}</div>
        {detail && <div className="truncate text-xs text-muted-foreground">{detail}</div>}
      </div>
      {children}
    </div>
  )
}
