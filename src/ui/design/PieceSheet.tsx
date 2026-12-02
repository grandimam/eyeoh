import { Check, Clapperboard, Loader2, MessageSquare, RotateCcw, Sparkles, Trash2 } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { StatusIcon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { KIND_LABELS, PIECE_COLUMNS, STATUS_ICON, STATUS_TITLES } from "@/lib/pieces"
import { ago } from "@/lib/time"
import type { Piece, PieceStatus } from "../../shared/project"
import { AiMark } from "./AppSidebar"
import { Preview, type PieceLook } from "./PieceCard"

interface Props {
  piece: Piece | null
  look: PieceLook | null
  project: string
  canMake: boolean // the AI is set up and free
  making: boolean // the AI is making this one now
  onClose: () => void
  onMake: (p: Piece) => void
  onStatus: (p: Piece, s: PieceStatus) => void
  onBrief: (p: Piece, brief: string) => void
  onCanvas: (p: Piece) => void
  onChanges: (p: Piece) => void // ask jove for changes: to it on the canvas, with the chat
  onRemove: (p: Piece) => void // a planned one, taken off
}

// PieceSheet: a piece opened, as jove's task sheet: where it is and what
// it is, a look at it, its brief, and what can be done with it now: Make
// (planned), Approve or ask for changes (in review), reopen (done).
export function PieceSheet({ piece, look, project, canMake, making, onClose, onMake, onStatus, onBrief, onCanvas, onChanges, onRemove }: Props) {
  const [brief, setBrief] = useState(piece?.brief ?? "")
  useEffect(() => setBrief(piece?.brief ?? ""), [piece?.id, piece?.brief])
  return (
    <Sheet open={!!piece} onOpenChange={(open) => !open && onClose()}>
      <SheetContent data-piece-sheet className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        {piece && (
          <>
            <SheetHeader className="gap-3 border-b pr-12">
              <div className="flex items-center gap-2">
                <SheetDescription className="text-xs tabular-nums">
                  {project}#{piece.number}
                </SheetDescription>
                <div className="ml-auto flex gap-1.5">
                  {piece.board && (
                    <Button variant="outline" size="sm" className="h-7" data-piece-canvas onClick={() => onCanvas(piece)}>
                      <Clapperboard /> Open in Canvas
                    </Button>
                  )}
                  {!piece.board && (
                    <Button variant="ghost" size="sm" className="h-7 text-muted-foreground hover:text-destructive" onClick={() => onRemove(piece)}>
                      <Trash2 /> Remove
                    </Button>
                  )}
                </div>
              </div>
              <SheetTitle className="text-lg leading-snug font-semibold">{piece.title}</SheetTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Select value={piece.status} onValueChange={(s) => onStatus(piece, s as PieceStatus)}>
                  <SelectTrigger size="sm" data-piece-status-select className="h-6 gap-1.5 rounded-md border px-2 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PIECE_COLUMNS.filter((s) => (piece.board ? s !== "planned" : s === "planned" || s === "done")).map((s) => (
                      <SelectItem key={s} value={s}>
                        <StatusIcon status={STATUS_ICON[s]} /> {STATUS_TITLES[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Property>{KIND_LABELS[piece.kind]}</Property>
                <Property>
                  {piece.by === "ai" ? (
                    <>
                      <AiMark /> made by jove
                    </>
                  ) : (
                    "made by hand"
                  )}
                </Property>
                <Property>updated {ago(piece.updatedAt)}</Property>
              </div>
            </SheetHeader>

            <div className="grid gap-6 p-4">
              {look && (look.frame || look.design) && <Preview look={look} className="rounded-lg border" />}

              {/* What to do with it now. */}
              <section className="grid gap-2">
                {piece.status === "planned" && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-3">
                    <p className="min-w-0 flex-1 text-[13px] text-muted-foreground">Nothing's made yet. jove makes it from the brief when you say so.</p>
                    <Button size="sm" data-piece-make disabled={!canMake} onClick={() => onMake(piece)}>
                      <Sparkles /> Make
                    </Button>
                  </div>
                )}
                {piece.status === "making" && (
                  <div className="flex items-center gap-2 rounded-lg border border-running/40 bg-running/5 p-3 text-[13px]">
                    {making ? <Loader2 className="size-4 animate-spin text-running" /> : <StatusIcon status="running" />}
                    <p className="min-w-0 flex-1 text-muted-foreground">{making ? "jove is making it…" : piece.by === "hand" ? "You're making it: change it on the Canvas, then mark it done." : "Being made."}</p>
                    {!making && (
                      <Button size="sm" variant="outline" onClick={() => onStatus(piece, piece.by === "hand" ? "done" : "review")}>
                        <Check /> {piece.by === "hand" ? "Mark done" : "Ready for review"}
                      </Button>
                    )}
                  </div>
                )}
                {piece.status === "review" && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-review/40 bg-review/5 p-3">
                    <p className="min-w-0 flex-1 text-[13px] text-muted-foreground">Made. Have a look: approve it, or say what to change.</p>
                    <Button size="sm" variant="outline" data-piece-changes onClick={() => onChanges(piece)}>
                      <MessageSquare /> Ask for changes
                    </Button>
                    <Button size="sm" data-piece-approve onClick={() => onStatus(piece, "done")}>
                      <Check /> Approve
                    </Button>
                  </div>
                )}
                {piece.status === "done" && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-3">
                    <StatusIcon status="done" />
                    <p className="min-w-0 flex-1 text-[13px] text-muted-foreground">Approved. Export it from the Canvas.</p>
                    {piece.board && (
                      <Button size="sm" variant="ghost" onClick={() => onStatus(piece, "review")}>
                        <RotateCcw /> Reopen
                      </Button>
                    )}
                  </div>
                )}
              </section>

              <section className="grid gap-2">
                <h3 className="text-[13px] font-medium">Brief</h3>
                <Textarea
                  data-piece-brief
                  rows={4}
                  placeholder="What it should be: the moment, the length, the feel."
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                  onBlur={() => brief !== (piece.brief ?? "") && onBrief(piece, brief)}
                />
                {piece.request && <p className="text-xs text-muted-foreground">jove's plan: {piece.request}</p>}
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}

function Property({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-xs text-muted-foreground">{children}</span>
}
