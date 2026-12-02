import { ArrowRight, Clapperboard, Clock, Film, FolderOpen, Image as ImageIcon, MessageSquare, MoreHorizontal, Plus, Search, Sparkles, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import type { RecentProject } from "../shared/ipc"
import { Mark } from "./Mark"

interface Props {
  recent: RecentProject[]
  onOpen?: () => void
  onNewProject?: () => void
  onOpenRecent?: (dir: string) => void
  onShowProject?: (dir: string) => void
  onForget?: (dir: string) => void
  onDropFolder?: (dir: string) => void
  home?: string // where New project makes them
  onShowHome?: () => void
}

type Sort = "recent" | "name"

// ProjectsPage: no project open. The project worked on last, to carry on
// with; every other, as cards with their pictures and what's in them, to
// find, open, show in Finder or take off the list; and ways to start one
// (or drop a folder anywhere). A project is a folder, as a repo is for
// Claude Code.
export function ProjectsPage({ recent, onOpen, onNewProject, onOpenRecent, onShowProject, onForget, onDropFolder, home, onShowHome }: Props) {
  const [query, setQuery] = useState("")
  const [sort, setSort] = useState<Sort>("recent")
  const [dropping, setDropping] = useState(false)
  const [first, ...rest] = recent
  const others = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = (q ? recent : rest).filter((p) => !q || p.name.toLowerCase().includes(q) || p.displayDir.toLowerCase().includes(q))
    return [...list].sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : (b.openedAt ?? 0) - (a.openedAt ?? 0)))
  }, [recent, rest, query, sort])

  if (!onOpen) {
    return (
      <div className="grid h-full place-items-center">
        <p className="text-fg2">Open jovio in its own window to begin.</p>
      </div>
    )
  }
  const pathOf = (f: File) => window.eyeoh?.pathForFile(f) ?? ""
  return (
    <div
      data-welcome
      className="relative h-full overflow-y-auto"
      onDragOver={(e) => {
        if (!onDropFolder || !e.dataTransfer.types.includes("Files")) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        setDropping(false)
        const f = e.dataTransfer.files[0]
        if (!f || !onDropFolder) return
        e.preventDefault()
        const p = pathOf(f)
        if (p) onDropFolder(p)
      }}
    >
      <div className="mx-auto flex w-[min(1120px,calc(100%-96px))] flex-col gap-10 pt-16 pb-20">
        <header className="flex items-center gap-2.5">
          <Mark size={22} />
          <span className="text-[16px] font-semibold tracking-[-0.04em] text-fg">jovio</span>
          <div className="ml-auto flex items-center gap-2">
            {recent.length >= 4 && (
              <label className="flex h-8 w-56 items-center gap-2 rounded-md border border-line bg-panel px-2.5 text-fg3 focus-within:border-fg3">
                <Search size={13} strokeWidth={1.75} aria-hidden="true" className="flex-none" />
                <input aria-label="Find a project" placeholder="Find a project" value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-[12px] text-fg outline-none placeholder:text-fg3" />
                {query && (
                  <button type="button" aria-label="Clear" onClick={() => setQuery("")} className="text-fg3 hover:text-fg">
                    <X size={12} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}
              </label>
            )}
            {first && (
              <>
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
              </>
            )}
          </div>
        </header>

        {first && onOpenRecent ? (
          <>
            {!query && (
              <section className="flex flex-col gap-3">
                <h2 className="t-label">Continue</h2>
                <div data-featured={first.dir} className="grid overflow-hidden rounded-2xl border border-line bg-panel shadow-[0_1px_3px_rgb(0_0_0/0.05)] md:grid-cols-[1.35fr_1fr]">
                  <button type="button" onClick={() => onOpenRecent(first.dir)} className="group relative block aspect-video overflow-hidden bg-raised text-left md:aspect-auto md:min-h-[300px]">
                    {first.cover ? <img src={first.cover} alt="" className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-[1.02]" /> : <Placeholder name={first.name} large />}
                    {first.openedAt && <span className="absolute bottom-3 left-3 rounded-md bg-black/55 px-2 py-0.5 text-[11px] text-white backdrop-blur">opened {ago(first.openedAt)}</span>}
                  </button>
                  <div className="flex min-w-0 flex-col gap-4 p-6">
                    <div className="flex min-w-0 flex-col gap-1">
                      <h3 className="truncate text-[22px] font-semibold tracking-[-0.02em] text-fg">{first.name}</h3>
                      <p className="truncate text-[11.5px] text-fg3" title={first.displayDir}>
                        {first.displayDir}
                      </p>
                    </div>
                    <Stats p={first} />
                    {(first.pictures?.length ?? 0) > 0 && (
                      <div className="grid grid-cols-4 gap-1.5">
                        {first.pictures!.slice(0, 4).map((src) => (
                          <img key={src} src={src} alt="" className="aspect-video w-full rounded-md object-cover ring-1 ring-line" />
                        ))}
                      </div>
                    )}
                    <div className="mt-auto flex items-center gap-2">
                      <button type="button" onClick={() => onOpenRecent(first.dir)} className="flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-[12.5px] font-medium text-on-primary hover:brightness-110">
                        Open
                        <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
                      </button>
                      {onShowProject && (
                        <button type="button" onClick={() => onShowProject(first.dir)} className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[12px] text-fg2 hover:bg-raised hover:text-fg">
                          <FolderOpen size={13} strokeWidth={1.75} aria-hidden="true" />
                          Show in Finder
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {(query || others.length > 0) && (
            <section className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <h2 className="t-label">{query ? "Found" : "All projects"}</h2>
                <span className="text-[11px] text-fg3">{query ? others.length : recent.length}</span>
                <div role="group" aria-label="Sort" className="ml-auto flex rounded-md bg-raised p-0.5 text-[11px]">
                  {(["recent", "name"] as const).map((s) => (
                    <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)} className={`h-6 rounded px-2.5 ${sort === s ? "bg-panel text-fg shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-fg3 hover:text-fg2"}`}>
                      {s === "recent" ? "Recent" : "Name"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5">
                {others.map((p) => (
                  <Card key={p.dir} p={p} onOpen={() => onOpenRecent(p.dir)} onShow={onShowProject ? () => onShowProject(p.dir) : undefined} onForget={onForget ? () => onForget(p.dir) : undefined} />
                ))}
              </div>
              {query && others.length === 0 && <p className="py-8 text-center text-[12px] text-fg3">No project called “{query}”.</p>}
            </section>
            )}
            <Where home={home} onShowHome={onShowHome} drop={!!onDropFolder} />
          </>
        ) : (
          <section className="flex flex-col items-center gap-10 pt-10">
            <div className="flex max-w-[520px] flex-col items-center gap-3 text-center">
              <h1 className="text-[30px] leading-[1.15] font-semibold tracking-[-0.03em] text-fg">Make your next video</h1>
              <p className="text-[13px] leading-[1.6] text-fg2">A project is a folder of your recordings, pictures and music. jovio reads it, and does the work you ask for: the cut, captions, thumbnails, Shorts.</p>
              <div className="mt-2 flex gap-2">
                {onNewProject && (
                  <button type="button" onClick={onNewProject} className="flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-[12.5px] font-medium text-on-primary hover:brightness-110">
                    <Plus size={14} strokeWidth={2} aria-hidden="true" />
                    New project
                  </button>
                )}
                <button type="button" onClick={onOpen} className="flex h-9 items-center gap-1.5 rounded-lg border border-line px-4 text-[12.5px] text-fg2 hover:bg-raised hover:text-fg">
                  <FolderOpen size={14} strokeWidth={1.75} aria-hidden="true" />
                  Open a folder
                </button>
              </div>
              <Where home={home} onShowHome={onShowHome} drop={!!onDropFolder} />
            </div>
            <div className="grid w-full gap-4 md:grid-cols-3">
              {[
                { icon: FolderOpen, title: "A project is a folder", text: "Your recordings, pictures, music and notes, organised however you like. Open one you have, or start a new one." },
                { icon: Sparkles, title: "jovio reads it", text: "It transcribes and watches every recording on its own, and learns what your channel is about." },
                { icon: MessageSquare, title: "Ask for what you want", text: "“Cut the pauses”, “make three thumbnails”, “a Short from the best part”: it does the work, and you touch it up." },
              ].map((s) => (
                <div key={s.title} className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-5">
                  <s.icon size={16} strokeWidth={1.75} aria-hidden="true" className="text-sulfur-ink" />
                  <span className="text-[13px] font-medium text-fg">{s.title}</span>
                  <span className="text-[12px] leading-[1.55] text-fg2">{s.text}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
      {dropping && (
        <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-2xl border-2 border-dashed border-sulfur bg-sulfur-soft/40">
          <span className="rounded-lg bg-panel px-4 py-2 text-[13px] text-fg shadow">Drop to open the folder as a project</span>
        </div>
      )}
    </div>
  )
}

// Where says where projects live: any folder (each card's menu shows its
// own); New project makes them in the projects home.
function Where({ home, onShowHome, drop }: { home?: string; onShowHome?: () => void; drop: boolean }) {
  return (
    <p data-projects-home className="text-center text-[11.5px] leading-[1.6] text-fg3">
      A project is any folder{drop ? ": drop one here to open it" : ""}.
      {home && (
        <>
          {" "}New projects go in{" "}
          {onShowHome ? (
            <button type="button" onClick={onShowHome} className="text-fg2 underline decoration-fg3/40 underline-offset-2 hover:text-fg">
              {home}
            </button>
          ) : (
            <span className="text-fg2">{home}</span>
          )}
          .
        </>
      )}
    </p>
  )
}

// Card: a project on the page: its picture, name and what's in it; a menu
// shows its folder or takes it off the list.
function Card({ p, onOpen, onShow, onForget }: { p: RecentProject; onOpen: () => void; onShow?: () => void; onForget?: () => void }) {
  const [menu, setMenu] = useState(false)
  const root = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && root.current?.contains(e.target as Node)) return
      setMenu(false)
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
    }
  }, [menu])
  return (
    <div ref={root} data-recent={p.dir} className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[0_1px_2px_rgb(0_0_0/0.04)] hover:border-fg3">
      <button type="button" onClick={onOpen} title={p.displayDir} className="flex flex-col text-left">
        <span className="relative block aspect-video w-full overflow-hidden bg-raised">
          {p.cover ? <img src={p.cover} alt="" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" /> : <Placeholder name={p.name} />}
          {(p.footageMs ?? 0) > 0 && <span className="absolute right-2 bottom-2 rounded bg-black/60 px-1.5 py-px text-[10px] text-white tabular-nums">{minutes(p.footageMs!)}</span>}
        </span>
        <span className="flex flex-col gap-0.5 px-3 pt-2.5 pb-3">
          <span className="truncate text-[13px] font-medium text-fg">{p.name}</span>
          <span className="truncate text-[11px] text-fg3">{summary(p)}</span>
        </span>
      </button>
      {(onShow || onForget) && (
        <button type="button" aria-label={`More for ${p.name}`} aria-expanded={menu} onClick={() => setMenu((m) => !m)} className={`absolute top-2 right-2 grid size-7 place-items-center rounded-md bg-black/55 text-white backdrop-blur ${menu ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}>
          <MoreHorizontal size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
      {menu && (
        <div role="menu" className="absolute top-10 right-2 z-10 flex w-[180px] flex-col rounded-lg border border-line bg-panel p-1 shadow-[0_8px_30px_rgb(0_0_0/0.12)]">
          {onShow && (
            <button type="button" role="menuitem" onClick={() => (setMenu(false), onShow())} className="flex h-8 items-center gap-2 rounded-md px-2 text-left text-[12px] text-fg2 hover:bg-raised hover:text-fg">
              <FolderOpen size={13} strokeWidth={1.75} aria-hidden="true" />
              Show in Finder
            </button>
          )}
          {onForget && (
            <button type="button" role="menuitem" data-forget onClick={() => (setMenu(false), onForget())} className="flex h-8 items-center gap-2 rounded-md px-2 text-left text-[12px] text-fg2 hover:bg-raised hover:text-lava">
              <X size={13} strokeWidth={2} aria-hidden="true" />
              Remove from list
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// Stats: what's in a project, with icons.
function Stats({ p }: { p: RecentProject }) {
  const items = [
    p.videos ? { icon: Film, text: p.videos === 1 ? "1 video" : `${p.videos} videos` } : null,
    p.designs ? { icon: ImageIcon, text: p.designs === 1 ? "1 design" : `${p.designs} designs` } : null,
    p.footageMs ? { icon: Clock, text: `${minutes(p.footageMs)} of footage` } : null,
  ].filter((x): x is { icon: typeof Film; text: string } => !!x)
  if (items.length === 0) return <p className="text-[12px] text-fg3">Nothing in it yet</p>
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((it) => (
        <span key={it.text} className="flex h-7 items-center gap-1.5 rounded-md bg-raised px-2 text-[11.5px] text-fg2">
          <it.icon size={12} strokeWidth={1.75} aria-hidden="true" className="text-fg3" />
          {it.text}
        </span>
      ))}
    </div>
  )
}

// Placeholder: a project with no picture yet, drawn from its name.
function Placeholder({ name, large }: { name: string; large?: boolean }) {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return (
    <span className="absolute inset-0 grid place-items-center" style={{ background: `linear-gradient(135deg, hsl(${h} 45% 32%), hsl(${(h + 40) % 360} 50% 18%))` }}>
      <span className="flex flex-col items-center gap-1.5 text-white/80">
        <Clapperboard size={large ? 28 : 20} strokeWidth={1.5} aria-hidden="true" />
        <span className={`${large ? "text-[34px]" : "text-[22px]"} font-semibold tracking-[-0.02em] text-white/90`}>{name.slice(0, 1).toUpperCase()}</span>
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

function minutes(ms: number): string {
  const m = Math.round(ms / 60_000)
  if (m >= 60) return `${Math.floor(m / 60)} h ${m % 60} min`
  if (m >= 1) return `${m} min`
  return `${Math.max(1, Math.round(ms / 1000))} s`
}

function ago(at: number): string {
  const days = Math.floor((Date.now() - at) / 86_400_000)
  if (days <= 0) return "today"
  if (days === 1) return "yesterday"
  if (days < 7) return `${days} days ago`
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}
