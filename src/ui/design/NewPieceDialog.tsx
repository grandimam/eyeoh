import { Sparkles } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { KIND_LABELS } from "@/lib/pieces"
import { PIECE_KINDS, type PieceKind } from "../../shared/project"

// NewPieceDialog: jove's New task, for pieces. One piece, said by hand
// (planned, made when you say Make); or a brief, which jove plans into
// pieces (planned too: nothing's made until you say).
export function NewPieceDialog({ open, mode: initial, onOpenChange, project, canPlan, onAdd, onPlan }: { open: boolean; mode: "one" | "plan"; onOpenChange: (open: boolean) => void; project: string; canPlan: boolean; onAdd: (p: { title: string; kind: PieceKind; brief: string }) => Promise<void>; onPlan: (brief: string) => Promise<void> }) {
  const [mode, setMode] = useState(initial)
  const [title, setTitle] = useState("")
  const [kind, setKind] = useState<PieceKind>("video")
  const [brief, setBrief] = useState("")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (open) setMode(initial)
  }, [open, initial])

  function close(next: boolean) {
    if (!next) {
      setTitle("")
      setBrief("")
      setKind("video")
      setProblem(null)
    }
    onOpenChange(next)
  }
  const ready = mode === "one" ? !!title.trim() : !!brief.trim() && canPlan
  async function submit() {
    if (!ready || busy) return
    setBusy(true)
    setProblem(null)
    try {
      if (mode === "one") await onAdd({ title: title.trim(), kind, brief: brief.trim() })
      else await onPlan(brief.trim())
      close(false)
    } catch (e) {
      setProblem(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent data-new-piece className="sm:max-w-xl">
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              void submit()
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{mode === "one" ? "New piece" : "Plan pieces"}</DialogTitle>
            <DialogDescription>
              {mode === "one" ? `Planned for ${project}. jove makes it when you say Make.` : `Say what you're making from ${project}; jove plans the pieces. Nothing's made until you say.`}
            </DialogDescription>
          </DialogHeader>
          <div className="inline-flex w-fit rounded-md border p-0.5" role="radiogroup" aria-label="How">
            {(
              [
                ["one", "One piece"],
                ["plan", "Plan from a brief"],
              ] as const
            ).map(([m, label]) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} data-piece-mode={m} onClick={() => setMode(m)} className={cn("rounded px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground", mode === m && "bg-accent font-medium text-foreground")}>
                {label}
              </button>
            ))}
          </div>
          {mode === "one" ? (
            <>
              <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
                <div className="grid content-start gap-2">
                  <Label htmlFor="piece-title">Title</Label>
                  <Input id="piece-title" data-piece-title autoFocus maxLength={200} placeholder="60s Short: the pricing bit" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="grid content-start gap-2">
                  <Label>Kind</Label>
                  <Select value={kind} onValueChange={(v) => setKind(v as PieceKind)}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PIECE_KINDS.map((k) => (
                        <SelectItem key={k} value={k}>
                          {KIND_LABELS[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="piece-brief">Brief</Label>
                <Textarea id="piece-brief" rows={5} placeholder={"What should it be?\n\n- The moment it's from\n- How long, what shape\n- The feel"} value={brief} onChange={(e) => setBrief(e.target.value)} />
                <p className="text-xs text-muted-foreground">jove reads this when it makes it, so be specific.</p>
              </div>
            </>
          ) : (
            <div className="grid gap-2">
              <Label htmlFor="piece-plan">What are we making?</Label>
              <Textarea id="piece-plan" data-piece-plan autoFocus rows={7} placeholder={"A 10-minute video about my studio setup, two Shorts from the best moments, and a thumbnail with my face."} value={brief} onChange={(e) => setBrief(e.target.value)} />
              {!canPlan && <p className="text-xs text-destructive">jove can't plan right now: it's busy, or the AI isn't set up in Settings.</p>}
            </div>
          )}
          {problem && <p className="text-sm text-destructive">{problem}</p>}
          <DialogFooter className="items-center">
            <span className="mr-auto hidden text-xs text-muted-foreground sm:inline">⌘/Ctrl + Enter</span>
            <Button type="button" variant="ghost" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" data-piece-submit disabled={!ready || busy}>
              {mode === "plan" && <Sparkles />}
              {busy ? (mode === "one" ? "Adding…" : "Planning…") : mode === "one" ? "Add piece" : "Plan pieces"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// NewChannelDialog: jove's New group, for a channel.
export function NewChannelDialog({ open, onOpenChange, onCreate }: { open: boolean; onOpenChange: (open: boolean) => void; onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const close = (next: boolean) => {
    if (!next) {
      setName("")
      setProblem(null)
    }
    onOpenChange(next)
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent data-new-channel-dialog className="sm:max-w-md">
        <form
          className="grid gap-5"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!name.trim() || busy) return
            setBusy(true)
            try {
              await onCreate(name.trim())
              close(false)
            } catch (err) {
              setProblem(err instanceof Error ? err.message : String(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>New channel</DialogTitle>
            <DialogDescription>A channel keeps its projects together, with an overview of what's been made.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="channel-name">Name</Label>
            <Input id="channel-name" data-channel-name autoFocus maxLength={80} placeholder="My cooking channel" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          {problem && <p className="text-sm text-destructive">{problem}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || busy}>
              {busy ? "Creating…" : "Create channel"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
