import { Clapperboard, FolderOpen, MessageSquare, Plus, Sparkles } from "lucide-react"
import type { RecentProject } from "../shared/ipc"
import { Mark } from "./Mark"

interface Props {
  recent: RecentProject[]
  onOpen?: () => void
  onNewProject?: () => void
  onOpenRecent?: (dir: string) => void
}

// ProjectsPage: no project open. The projects worked on before, as cards
// with a picture of each and what's in it, and a way to start another. A
// project is a folder, as a repo is for Claude Code.
export function ProjectsPage({ recent, onOpen, onNewProject, onOpenRecent }: Props) {
  if (!onOpen) {
    return (
      <div className="grid h-full place-items-center">
        <p className="text-fg2">Open eyeoh in its own window to begin.</p>
      </div>
    )
  }
  return (
    <div data-welcome className="h-full overflow-y-auto">
      <div className="mx-auto flex w-[min(1040px,calc(100%-96px))] flex-col gap-8 pt-20 pb-16">
        <header className="flex items-center gap-3">
          <Mark size={26} />
          <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-fg">Projects</h1>
          <div className="ml-auto flex items-center gap-2">
            {onOpenRecent && recent.length > 0 && <span className="mr-2 text-[11.5px] text-fg3">{recent.length === 1 ? "1 project" : `${recent.length} projects`}</span>}
            <button type="button" onClick={onOpen} className="flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-[12px] text-fg2 hover:bg-raised hover:text-fg">
              <FolderOpen size={13} strokeWidth={1.75} aria-hidden="true" />
              Open a folder
            </button>
            {onNewProject && (
              <button type="button" onClick={onNewProject} className="flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[12px] font-medium text-on-primary hover:brightness-110">
                <Plus size={13} strokeWidth={2} aria-hidden="true" />
                New project
              </button>
            )}
          </div>
        </header>

        {recent.length > 0 && onOpenRecent ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-4">
            {onNewProject && (
              <button type="button" onClick={onNewProject} className="group flex flex-col overflow-hidden rounded-xl border border-dashed border-line text-left hover:border-fg3">
                <span className="grid aspect-video w-full place-items-center text-fg3 group-hover:text-fg2">
                  <span className="flex flex-col items-center gap-2">
                    <Plus size={22} strokeWidth={1.5} aria-hidden="true" />
                    <span className="text-[12px]">New project</span>
                  </span>
                </span>
                <span className="px-3 pb-3 text-[11px] text-fg3">A new folder, ready for recordings</span>
              </button>
            )}
            {recent.map((p) => (
              <button key={p.dir} type="button" data-recent={p.dir} onClick={() => onOpenRecent(p.dir)} title={p.displayDir} className="group flex flex-col overflow-hidden rounded-xl border border-line bg-panel text-left shadow-[0_1px_2px_rgb(0_0_0/0.04)] hover:border-fg3">
                <span className="relative block aspect-video w-full overflow-hidden bg-raised">
                  {p.cover ? <img src={p.cover} alt="" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" /> : <Placeholder name={p.name} />}
                </span>
                <span className="flex flex-col gap-0.5 px-3 pt-2.5 pb-3">
                  <span className="truncate text-[13px] font-medium text-fg">{p.name}</span>
                  <span className="truncate text-[11px] text-fg3">{summary(p)}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { icon: FolderOpen, title: "A project is a folder", text: "Your recordings, pictures, music and notes, organised however you like. Open one you have, or start a new one." },
              { icon: Sparkles, title: "eyeoh reads it", text: "It transcribes and watches every recording on its own, and keeps what it learns about your channel in EYEOH.md." },
              { icon: MessageSquare, title: "Ask for what you want", text: "“Cut the pauses”, “make three thumbnails”, “a Short from the best part”: it does the work, and you touch it up." },
            ].map((s) => (
              <div key={s.title} className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4">
                <s.icon size={16} strokeWidth={1.75} aria-hidden="true" className="text-sulfur-ink" />
                <span className="text-[13px] font-medium text-fg">{s.title}</span>
                <span className="text-[12px] leading-[1.55] text-fg2">{s.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// Placeholder: a project with no picture yet, drawn from its name.
function Placeholder({ name }: { name: string }) {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return (
    <span className="grid size-full place-items-center" style={{ background: `linear-gradient(135deg, hsl(${h} 45% 32%), hsl(${(h + 40) % 360} 50% 18%))` }}>
      <span className="flex flex-col items-center gap-1.5 text-white/80">
        <Clapperboard size={20} strokeWidth={1.5} aria-hidden="true" />
        <span className="text-[22px] font-semibold tracking-[-0.02em] text-white/90">{name.slice(0, 1).toUpperCase()}</span>
      </span>
    </span>
  )
}

// summary says what's in a project and when it was last opened.
function summary(p: RecentProject): string {
  const parts: string[] = []
  if (p.videos) parts.push(p.videos === 1 ? "1 video" : `${p.videos} videos`)
  if (p.designs) parts.push(p.designs === 1 ? "1 design" : `${p.designs} designs`)
  if (parts.length === 0) parts.push(p.recordings ? (p.recordings === 1 ? "1 recording" : `${p.recordings} recordings`) : "empty")
  if (p.openedAt) parts.push(ago(p.openedAt))
  return parts.join(" · ")
}

function ago(at: number): string {
  const days = Math.floor((Date.now() - at) / 86_400_000)
  if (days <= 0) return "today"
  if (days === 1) return "yesterday"
  if (days < 7) return `${days} days ago`
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}
