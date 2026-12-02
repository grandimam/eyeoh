import { BarChart3, Clapperboard, Clock, Columns3, Film, FolderOpen, Image as ImageIcon, List, MoreHorizontal, Plus, Search, Trash2, Upload, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import type { RecentProject } from "../shared/ipc"
import { hueOf } from "./hue"

interface Props {
  recent: RecentProject[]
  onNewVideo?: () => void // a new, empty project, open
  // Recordings dropped on the page: a project made for them (a folder alone
  // opens as one).
  onStart?: (paths: string[], brief: string) => void
  onChoose?: () => Promise<string[]>
  onOpenRecent?: (dir: string) => void
  onShowProject?: (dir: string) => void
  onForget?: (dir: string) => void
  onDelete?: (p: RecentProject) => void // one jovio made: asked, then to the Trash
  onDropFolder?: (dir: string) => void
  home?: string // where jovio makes projects
  onShowHome?: () => void
}

type View = "board" | "list" | "overview"

// Where a project is: nothing made yet, being made, or exported.
type Stage = "new" | "progress" | "exported"
const STAGES: Array<{ stage: Stage; label: string; color: string }> = [
  { stage: "new", label: "New", color: "var(--color-fg3)" },
  { stage: "progress", label: "In progress", color: "var(--color-amber)" },
  { stage: "exported", label: "Exported", color: "var(--color-sulfur)" },
]
const stageOf = (p: RecentProject): Stage => ((p.exports?.length ?? 0) > 0 ? "exported" : (p.videos ?? 0) + (p.designs ?? 0) > 0 ? "progress" : "new")

// ProjectsPage: no project open: the projects, as jove shows a project's
// tasks: a Board (by where each is: new, in progress, exported), a List
// (what's in each, in a table) and an Overview (the numbers: videos,
// footage, exports, and exports by day). They keep their order. New video
// makes one; recordings dropped on the page make one for them, and a
// folder dropped alone opens as one.
export function ProjectsPage({ recent, onNewVideo, onStart, onOpenRecent, onShowProject, onForget, onDelete, onDropFolder, home, onShowHome }: Props) {
  const [query, setQuery] = useState("")
  const [view, setView] = useState<View>(() => (localStorage.getItem("jovio.projects-view") as View | null) ?? "board")
  useEffect(() => localStorage.setItem("jovio.projects-view", view), [view])
  const [dropping, setDropping] = useState(false)
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return recent.filter((p) => !q || p.name.toLowerCase().includes(q) || p.displayDir.toLowerCase().includes(q))
  }, [recent, query])

  if (!onOpenRecent) {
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
      className="relative flex h-full min-h-0 flex-col bg-chrome"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        setDropping(false)
        const dropped = [...e.dataTransfer.files]
        if (dropped.length === 0) return
        e.preventDefault()
        // A folder (no extension, no type) alone opens as the project;
        // recordings get a project of their own.
        const folder = dropped.length === 1 && !dropped[0]!.type && !/\.[a-z0-9]{2,5}$/i.test(dropped[0]!.name)
        if (folder && onDropFolder) return onDropFolder(pathOf(dropped[0]!))
        onStart?.(dropped.map(pathOf), "")
      }}
    >
      {/* The views, as jove's tabs, with a search and New video at their right. */}
      <div data-projects-tabs className="flex h-12 flex-none items-center gap-1 border-b border-line px-4">
        <div className="seg">
        {([
          ["board", "Board", Columns3],
          ["list", "List", List],
          ["overview", "Overview", BarChart3],
        ] as const).map(([v, label, Icon]) => (
          <button key={v} type="button" data-projects-view={v} aria-pressed={view === v} onClick={() => setView(v)} className={`flex h-[26px] items-center gap-1.5 rounded-[7px] px-3 text-[12.5px] transition-colors ${view === v ? "bg-panel font-medium text-fg elev-card" : "text-fg3 hover:text-fg"}`}>
            <Icon size={13} strokeWidth={1.75} aria-hidden="true" />
            {label}
          </button>
        ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {recent.length >= 4 && view !== "overview" && (
            <label className="flex h-8 w-56 items-center gap-2 rounded-lg bg-raised px-2.5 text-fg3 focus-within:bg-panel focus-within:ring-2 focus-within:ring-sulfur/40">
              <Search size={12} strokeWidth={1.75} aria-hidden="true" className="flex-none" />
              <input aria-label="Find a project" placeholder="Find a project" value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-[12px] text-fg outline-none placeholder:text-fg3" />
              {query && (
                <button type="button" aria-label="Clear" onClick={() => setQuery("")} className="text-fg3 hover:text-fg">
                  <X size={11} strokeWidth={2} aria-hidden="true" />
                </button>
              )}
            </label>
          )}
          {onNewVideo && (
            <button type="button" data-projects-new onClick={onNewVideo} className="flex h-8 items-center gap-1.5 rounded-lg btn-primary px-3 text-[12px] font-medium hover:brightness-110">
              <Plus size={13} strokeWidth={2} aria-hidden="true" />
              New video
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-canvas">
        {recent.length === 0 ? (
          <div data-start className="grid h-full place-items-center p-8">
            <div className="flex max-w-[420px] flex-col items-center gap-3 text-center">
              <span className="mb-1 grid size-14 place-items-center rounded-2xl bg-panel text-sulfur-ink elev-float">
                <Upload size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-fg">Make your first video</h1>
              <p className="text-[12.5px] leading-[1.6] text-fg3">Start with New video, or drop your recordings anywhere here: jovio makes a project for them.</p>
            </div>
          </div>
        ) : view === "board" ? (
          <BoardView projects={shown} onOpen={onOpenRecent} onShow={onShowProject} onForget={onForget} onDelete={onDelete} />
        ) : view === "list" ? (
          <ListView projects={shown} onOpen={onOpenRecent} />
        ) : (
          <OverviewView projects={recent} />
        )}
      </div>

      <p data-projects-home className="flex-none border-t border-line px-4 py-2 text-[11.5px] text-fg3">
        New projects go in{" "}
        {home && onShowHome ? (
          <button type="button" onClick={onShowHome} className="text-fg2 underline decoration-fg3/40 underline-offset-2 hover:text-fg">
            {home}
          </button>
        ) : (
          <span className="text-fg2">{home}</span>
        )}
        . Drop recordings here for a new one, or a folder to open it.
      </p>
      {dropping && (
        <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-2xl border-2 border-dashed border-sulfur bg-sulfur-soft/40">
          <span className="rounded-lg bg-panel px-4 py-2 text-[13px] text-fg shadow">Drop recordings for a new video, or a folder to open it</span>
        </div>
      )}
    </div>
  )
}

// BoardView: the projects in columns by where they are, as jove's board.
function BoardView({ projects, onOpen, onShow, onForget, onDelete }: { projects: RecentProject[]; onOpen: (dir: string) => void; onShow?: (dir: string) => void; onForget?: (dir: string) => void; onDelete?: (p: RecentProject) => void }) {
  return (
    <div data-projects-board className="grid min-h-full grid-cols-3 gap-4 bg-canvas p-4">
      {STAGES.map((st) => {
        const items = projects.filter((p) => stageOf(p) === st.stage)
        return (
          <section key={st.stage} data-stage={st.stage} className="flex min-w-0 flex-col gap-3 rounded-2xl bg-fg/[0.025] p-2.5 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-fg)_6%,transparent)]">
            <div className="flex items-center gap-2 px-1.5 pt-1">
              <span className="size-2 rounded-full" style={{ background: st.color, boxShadow: `0 0 0 3px color-mix(in srgb, ${st.color} 22%, transparent)` }} />
              <span className="text-[13px] font-semibold text-fg">{st.label}</span>
              <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-panel px-1.5 text-[11px] font-medium text-fg2 elev-card">{items.length}</span>
            </div>
            {items.map((p) => (
              <Card key={p.dir} p={p} onOpen={() => onOpen(p.dir)} onShow={onShow ? () => onShow(p.dir) : undefined} onForget={onForget ? () => onForget(p.dir) : undefined} onDelete={onDelete && p.deletable ? () => onDelete(p) : undefined} />
            ))}
            {items.length === 0 && <p className="mx-1 rounded-xl border border-dashed border-boardline py-8 text-center text-[11.5px] text-fg3">Nothing here</p>}
          </section>
        )
      })}
    </div>
  )
}

// ListView: the projects in a table: what's in each, in their order.
function ListView({ projects, onOpen }: { projects: RecentProject[]; onOpen: (dir: string) => void }) {
  const th = "px-3 py-2 text-left text-[11.5px] font-medium text-fg3"
  const td = "px-3 py-2.5 text-[12.5px] text-fg2 tabular-nums"
  return (
    <div data-projects-list className="min-h-full bg-canvas p-4">
      <table className="w-full overflow-hidden rounded-xl bg-panel elev-card">
        <thead className="border-b border-line bg-fg/[0.025]">
          <tr>
            <th className={th}>Project</th>
            <th className={th}>Stage</th>
            <th className={th}>Videos</th>
            <th className={th}>Designs</th>
            <th className={th}>Footage</th>
            <th className={th}>Exports</th>
            <th className={th}>Opened</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {projects.map((p) => {
            const st = STAGES.find((x) => x.stage === stageOf(p))!
            return (
              <tr key={p.dir} data-project-row={p.dir} onClick={() => onOpen(p.dir)} className="cursor-default hover:bg-raised/60">
                <td className="px-3 py-2">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="relative block h-8 w-14 flex-none overflow-hidden rounded-md bg-raised shadow-[0_0_0_1px_rgb(0_0_0/0.06)]">{p.cover ? <img src={p.cover} alt="" className="size-full object-cover" /> : <Placeholder name={p.name} />}</span>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[13px] font-medium text-fg">{p.name}</span>
                      <span className="truncate text-[11px] text-fg3">{p.displayDir}</span>
                    </span>
                  </span>
                </td>
                <td className={td}>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: st.color }} />
                    {st.label}
                  </span>
                </td>
                <td className={td}>{p.videos ?? 0}</td>
                <td className={td}>{p.designs ?? 0}</td>
                <td className={td}>{p.footageMs ? minutes(p.footageMs) : "—"}</td>
                <td className={td}>{p.exports?.length ?? 0}</td>
                <td className={td}>{p.openedAt ? ago(p.openedAt) : "—"}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// OverviewView: the numbers, as jove's activity: what's been made, how much
// footage, how often things were exported, by day, and by project.
function OverviewView({ projects }: { projects: RecentProject[] }) {
  const sum = (f: (p: RecentProject) => number) => projects.reduce((t, p) => t + f(p), 0)
  const exportsAll = projects.flatMap((p) => p.exports ?? [])
  const day = 86_400_000
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const days = Array.from({ length: 30 }, (_, i) => today.getTime() - (29 - i) * day)
  const perDay = days.map((d) => exportsAll.filter((t) => t >= d && t < d + day).length)
  const most = Math.max(1, ...perDay)
  const week = exportsAll.filter((t) => t >= today.getTime() - 6 * day).length
  const stats = [
    { label: "Projects", icon: Clapperboard, color: "var(--color-sulfur)", value: String(projects.length), note: `${projects.filter((p) => stageOf(p) === "exported").length} exported` },
    { label: "Videos", icon: Film, color: "var(--color-violet)", value: String(sum((p) => p.videos ?? 0)), note: `${sum((p) => p.designs ?? 0)} designs` },
    { label: "Footage", icon: Clock, color: "var(--color-teal)", value: minutes(sum((p) => p.footageMs ?? 0)), note: `${sum((p) => p.recordings ?? 0)} recordings` },
    { label: "Exports", icon: Upload, color: "var(--color-amber)", value: String(exportsAll.length), note: `${week} this week` },
  ]
  const byProject = projects.map((p) => ({ p, n: p.exports?.length ?? 0 }))
  const top = Math.max(1, ...byProject.map((x) => x.n))
  return (
    <div data-projects-overview className="flex min-h-full flex-col gap-4 bg-canvas p-5">
      <div className="grid grid-cols-4 gap-4">
        {stats.map((s) => (
          <div key={s.label} data-stat={s.label} className="relative flex flex-col gap-1 overflow-hidden rounded-xl bg-panel px-5 py-4 elev-card">
            <span aria-hidden="true" className="pointer-events-none absolute -top-10 -right-10 size-28 rounded-full opacity-[0.14] blur-2xl" style={{ background: s.color }} />
            <span className="flex items-center gap-2 text-[12px] font-medium text-fg2">
              <span className="grid size-6 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${s.color} 16%, transparent)`, color: s.color }}>
                <s.icon size={13} strokeWidth={2} aria-hidden="true" />
              </span>
              {s.label}
            </span>
            <span className="mt-1.5 text-[26px] font-semibold tracking-[-0.03em] text-fg tabular-nums">{s.value}</span>
            <span className="text-[11.5px] text-fg3">{s.note}</span>
          </div>
        ))}
      </div>
      <section className="flex flex-col rounded-xl bg-panel elev-card">
        <h2 className="border-b border-line px-5 py-3 text-[13px] font-medium text-fg">Exports per day</h2>
        <div className="flex h-44 items-end gap-1 px-5 pt-4 pb-2">
          {perDay.map((n, i) => (
            <div key={days[i]} title={`${new Date(days[i]!).toLocaleDateString(undefined, { month: "short", day: "numeric" })}: ${n}`} className="flex h-full flex-1 items-end">
              <div className={`w-full rounded-t-[4px] ${n > 0 ? "bg-[linear-gradient(180deg,var(--color-sulfur-ink),var(--color-sulfur))] shadow-[0_-2px_10px_-2px_color-mix(in_srgb,var(--color-sulfur)_50%,transparent)]" : "bg-line"}`} style={{ height: n > 0 ? `${(n / most) * 100}%` : "3px" }} />
            </div>
          ))}
        </div>
        <div className="flex justify-between px-5 pb-3 text-[11px] text-fg3">
          <span>{new Date(days[0]!).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
          <span>today</span>
        </div>
      </section>
      <section className="flex flex-col rounded-xl bg-panel elev-card">
        <h2 className="border-b border-line px-5 py-3 text-[13px] font-medium text-fg">By project</h2>
        <div className="divide-y divide-line">
          {byProject.map(({ p, n }) => (
            <div key={p.dir} className="flex items-center gap-4 px-5 py-2.5 text-[12.5px]">
              <span className="flex w-48 flex-none items-center gap-2 truncate text-fg">
                <span aria-hidden="true" className="size-2.5 flex-none rounded-[3px]" style={{ background: `hsl(${hueOf(p.name)} 65% 55%)` }} />
                <span className="truncate">{p.name}</span>
              </span>
              <span className="w-20 flex-none text-fg3">{p.videos ?? 0} videos</span>
              <span className="w-24 flex-none text-fg3">{p.footageMs ? minutes(p.footageMs) : "no footage"}</span>
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
                  <span className="block h-full rounded-full bg-[linear-gradient(90deg,var(--color-sulfur),var(--color-sulfur-ink))]" style={{ width: `${(n / top) * 100}%` }} />
                </span>
                <span className="w-16 flex-none text-right text-fg2 tabular-nums">{n} exports</span>
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function Card({ p, onOpen, onShow, onForget, onDelete }: { p: RecentProject; onOpen: () => void; onShow?: () => void; onForget?: () => void; onDelete?: () => void }) {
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
    <div ref={root} data-recent={p.dir} className="group relative flex flex-col overflow-hidden rounded-xl bg-panel elev-card transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:elev-float">
      <button type="button" onClick={onOpen} title={p.displayDir} className="flex flex-col text-left">
        <span className="relative block aspect-video w-full overflow-hidden bg-raised">
          {p.cover ? <img src={p.cover} alt="" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" /> : <Placeholder name={p.name} />}
          {(p.footageMs ?? 0) > 0 && <span className="absolute right-2 bottom-2 rounded bg-black/60 px-1.5 py-px text-[10px] text-white tabular-nums">{minutes(p.footageMs!)}</span>}
        </span>
        <span className="flex flex-col gap-0.5 px-3 pt-2.5 pb-3">
          <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-fg">{p.name}</span>
          <span className="truncate text-[11px] text-fg3">{summary(p)}</span>
        </span>
      </button>
      {(onShow || onForget || onDelete) && (
        <button type="button" aria-label={`More for ${p.name}`} aria-expanded={menu} onClick={() => setMenu((m) => !m)} className={`absolute top-2 right-2 grid size-7 place-items-center rounded-md bg-black/55 text-white backdrop-blur ${menu ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}>
          <MoreHorizontal size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
      {menu && (
        <div role="menu" className="absolute top-10 right-2 z-10 flex w-[180px] flex-col rounded-lg bg-panel p-1 elev-float">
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
          {onDelete && (
            <>
              <div className="mx-2 my-1 h-px bg-line" />
              <button type="button" role="menuitem" data-delete-project-item onClick={() => (setMenu(false), onDelete())} className="flex h-8 items-center gap-2 rounded-md px-2 text-left text-[12px] text-fg2 hover:bg-raised hover:text-lava">
                <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
                Delete project…
              </button>
            </>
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
  const h = hueOf(name)
  return (
    <span className="absolute inset-0 grid place-items-center" style={{ background: `radial-gradient(120% 90% at 20% 0%, hsl(${h} 70% 62%), transparent 60%), linear-gradient(135deg, hsl(${h} 55% 42%), hsl(${(h + 40) % 360} 55% 22%))` }}>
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
