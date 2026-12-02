import { ChevronRight, Clapperboard, Plus, Sparkles } from "lucide-react"
import { useMemo } from "react"
import { Tag } from "@/components/badges"
import { StatusIcon } from "@/components/icons"
import { EmptyState } from "@/components/states"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { byStatus, KIND_LABELS, PIECE_COLUMNS, STATUS_ICON, STATUS_TITLES } from "@/lib/pieces"
import { ago } from "@/lib/time"
import type { Piece, PieceStatus } from "../../shared/project"
import { AiMark } from "./AppSidebar"
import { PieceCard, type PieceLook } from "./PieceCard"

const MAX_DONE = 40

interface ViewProps {
  pieces: Piece[]
  look: (p: Piece) => PieceLook | null
  onOpen: (p: Piece) => void // its sheet
  onCanvas: (p: Piece) => void // straight to it on the canvas
  onNew: () => void
  onPlan: () => void // plan pieces from a brief
  onCanvasTab: () => void
  onMakeAll?: () => void // make every planned piece (the AI, when it's set up)
}

// BoardView: a project's pieces as jove's board: Planned, Making, In
// review, Done. Empty columns (other than Planned) fold into a slim strip,
// so the ones with work get the room.
export function BoardView({ pieces, look, onOpen, onCanvas, onNew, onPlan, onCanvasTab, onMakeAll }: ViewProps) {
  const columns = useMemo(() => byStatus(pieces), [pieces])
  if (pieces.length === 0) return <NoPieces onPlan={onPlan} onNew={onNew} onCanvasTab={onCanvasTab} />
  return (
    <div data-pieces-board className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3">
      {PIECE_COLUMNS.map((status) => {
        const list = columns[status]
        if (list.length === 0 && status !== "planned") {
          return (
            <section key={status} data-column={status} title={`${STATUS_TITLES[status]}: nothing here`} className="flex w-10 shrink-0 flex-col items-center gap-2 rounded-lg bg-muted/50 px-0 py-3">
              <StatusIcon status={STATUS_ICON[status]} />
              <span className="text-[13px] font-medium text-muted-foreground [writing-mode:vertical-rl]">{STATUS_TITLES[status]}</span>
              <span className="text-[13px] text-muted-foreground tabular-nums">0</span>
            </section>
          )
        }
        const shown = status === "done" ? list.slice(0, MAX_DONE) : list
        return (
          <section key={status} data-column={status} className="flex min-h-0 min-w-[248px] flex-1 flex-col rounded-xl bg-muted/60">
            <header className="flex h-10 shrink-0 items-center gap-2 px-3">
              <StatusIcon status={STATUS_ICON[status]} />
              <span className="text-[13px] font-medium">{STATUS_TITLES[status]}</span>
              <span className="rounded-full bg-background px-1.5 text-[11px] leading-[18px] font-medium text-muted-foreground tabular-nums shadow-xs">{list.length}</span>
              {status === "planned" && (
                <span className="ml-auto flex items-center gap-0.5">
                  {onMakeAll && list.length > 0 && (
                    <Button variant="ghost" size="sm" data-make-all className="h-6 gap-1 px-1.5 text-xs text-muted-foreground" onClick={onMakeAll} title="jove makes every planned piece, one after another">
                      <Sparkles className="size-3" /> Make all
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" className="size-6 text-muted-foreground" onClick={onNew} aria-label="New piece" data-column-new>
                    <Plus />
                  </Button>
                </span>
              )}
            </header>
            <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto px-1.5 pb-1.5">
              {shown.map((p) => (
                <PieceCard key={p.id} piece={p} look={look(p)} onOpen={() => onOpen(p)} onCanvas={p.board ? () => onCanvas(p) : undefined} />
              ))}
              {status === "planned" && list.length === 0 && (
                <button type="button" onClick={onNew} className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground hover:border-foreground/20 hover:text-foreground">
                  Plan what to make next
                </button>
              )}
              {list.length > shown.length && <p className="px-2 py-1 text-xs text-muted-foreground">+{list.length - shown.length} older in List view</p>}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function NoPieces({ onPlan, onNew, onCanvasTab }: { onPlan: () => void; onNew: () => void; onCanvasTab: () => void }) {
  return (
    <div data-pieces-board className="p-6">
      <EmptyState
        icon={Clapperboard}
        title="No pieces yet"
        action={
          <>
            <Button onClick={onPlan} data-plan-pieces>
              <Sparkles /> Plan from a brief
            </Button>
            <Button variant="outline" onClick={onNew}>
              Add a piece
            </Button>
            <Button variant="ghost" onClick={onCanvasTab}>
              Open the Canvas
            </Button>
          </>
        }
      >
        A piece is something you're making from this project: the main video, a Short, a thumbnail. Say what you're making and jove plans the pieces; each is made when you say Make. Anything you put on the Canvas is a piece too.
      </EmptyState>
    </div>
  )
}

// What needs the creator first.
const ORDER: PieceStatus[] = ["review", "making", "planned", "done"]

// ListView: the pieces as jove's list, grouped by state, what needs the
// creator first.
export function ListView({ pieces, onOpen, onNew, onPlan, onCanvasTab }: Pick<ViewProps, "pieces" | "onOpen" | "onNew" | "onPlan" | "onCanvasTab">) {
  const groups = useMemo(() => byStatus(pieces), [pieces])
  if (pieces.length === 0) return <NoPieces onPlan={onPlan} onNew={onNew} onCanvasTab={onCanvasTab} />
  return (
    <div data-pieces-list className="min-h-0 flex-1 overflow-y-auto pb-10">
      {ORDER.filter((s) => groups[s].length > 0).map((s) => (
        <Collapsible key={s} defaultOpen className="group/list">
          <CollapsibleTrigger className="flex h-9 w-full items-center gap-2 border-b bg-muted/40 px-4 text-left text-[13px] hover:bg-muted/70">
            <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/list:rotate-90" />
            <StatusIcon status={STATUS_ICON[s]} />
            <span className="font-medium">{STATUS_TITLES[s]}</span>
            <span className="text-muted-foreground tabular-nums">{groups[s].length}</span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            {groups[s].map((p) => (
              <button key={p.id} type="button" data-piece-row={p.id} onClick={() => onOpen(p)} className="flex h-10 w-full items-center gap-3 border-b px-4 text-left text-[13px] outline-none hover:bg-accent/50 focus-visible:bg-accent">
                <span className="w-10 shrink-0 text-muted-foreground tabular-nums">#{p.number}</span>
                <StatusIcon status={STATUS_ICON[p.status]} />
                <span className="min-w-0 flex-1 truncate font-medium">{p.title}</span>
                <span className="hidden shrink-0 md:flex">
                  <Tag>{KIND_LABELS[p.kind].toLowerCase()}</Tag>
                </span>
                <span className="hidden shrink-0 items-center gap-1.5 text-xs text-muted-foreground lg:flex">
                  {p.by === "ai" ? (
                    <>
                      <AiMark /> jove
                    </>
                  ) : (
                    "by hand"
                  )}
                </span>
                <span className="w-16 shrink-0 text-right text-xs text-muted-foreground">{ago(p.updatedAt)}</span>
              </button>
            ))}
          </CollapsibleContent>
        </Collapsible>
      ))}
    </div>
  )
}
