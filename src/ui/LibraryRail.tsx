import { Blend, FolderOpen, Images, Palette, Plug, Plus, Sparkles, X, type LucideIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { ToolsOverview } from "../shared/ipc"
import { MediaPanel, type MediaProps } from "./MediaPanel"
import type { EffectDef, EffectKind } from "../shared/library"

interface Props {
  effects: EffectDef[]
  frame: string | null // the selected video's picture at the playhead, to preview on
  video: string | null // the selected video's name; null: none selected
  onApply: (slug: string) => void
  onShowLibrary: () => void
  // What jovio can do: its tools and the connected services (MCP servers).
  tools?: { load: () => Promise<ToolsOverview>; edit: () => void; reconnect: () => Promise<ToolsOverview> }
  media?: MediaProps // the project's media
  toggleMedia?: number // changes when ⌘B asks for the media
}

const KINDS: Array<{ kind: EffectKind; label: string; icon: LucideIcon; how: string }> = [
  { kind: "look", label: "Looks", icon: Palette, how: "on the whole video" },
  { kind: "effect", label: "Effects", icon: Sparkles, how: "from the playhead" },
  { kind: "transition", label: "Transitions", icon: Blend, how: "on the nearest cut" },
]

// LibraryRail: the library (looks, effects, transitions) on the right of the
// top bar, as CapCut keeps its effects; the tools are on the left. Each is a
// file, added like a skill: in the library folder, or by asking jovio. A
// card previews it on the selected video's picture; a click puts it on.
export function LibraryRail({ effects, frame, video, onApply, onShowLibrary, tools, media, toggleMedia }: Props) {
  const [open, setOpen] = useState<EffectKind | "tools" | "media" | null>(null)
  useEffect(() => {
    if (toggleMedia) setOpen((o) => (o === "media" ? null : "media"))
  }, [toggleMedia])
  const [overview, setOverview] = useState<ToolsOverview | null>(null)
  const [busy, setBusy] = useState(false)
  // Loaded when the panel opens (tools is a new object each render: kept in
  // a ref so it doesn't load again and again).
  const toolsRef = useRef(tools)
  toolsRef.current = tools
  useEffect(() => {
    const t = toolsRef.current
    if (open !== "tools" || !t) return
    setBusy(true)
    void t.load().then(setOverview, () => {}).finally(() => setBusy(false))
  }, [open])
  const root = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && root.current?.contains(e.target as Node)) return
      setOpen(null)
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
    }
  }, [open])
  const kind = KINDS.find((k) => k.kind === open)
  const items = effects.filter((e) => e.kind === open)
  return (
    <div ref={root} role="toolbar" aria-label="Library" aria-orientation="horizontal" className="relative flex items-center gap-0.5">
      {media && (
        <div className="mr-0.5 border-r border-line pr-0.5">
          <button type="button" data-media-button aria-label="Media" aria-pressed={open === "media"} title="The project's media (⌘B)" onClick={() => setOpen((o) => (o === "media" ? null : "media"))} className={`flex h-8 items-center gap-1.5 rounded-md px-2 text-[12px] ${open === "media" ? "bg-raised text-fg" : "text-fg2 hover:bg-raised hover:text-fg"}`}>
            <Images size={15} strokeWidth={1.75} aria-hidden="true" />
            Media
          </button>
        </div>
      )}
      {KINDS.map((k) => (
        <button key={k.kind} type="button" data-library-kind={k.kind} aria-label={k.label} aria-pressed={open === k.kind} title={`${k.label}: ${effects.filter((e) => e.kind === k.kind).length}`} onClick={() => setOpen((o) => (o === k.kind ? null : k.kind))} className={`grid size-8 place-items-center rounded-md ${open === k.kind ? "bg-raised text-fg" : "text-fg2 hover:bg-raised hover:text-fg"}`}>
          <k.icon size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ))}
      {tools && (
        <div className="ml-0.5 border-l border-line pl-0.5">
          <button type="button" data-tools-button aria-label="Tools and services" aria-pressed={open === "tools"} title="What jovio can do: its tools and the services you've connected" onClick={() => setOpen((o) => (o === "tools" ? null : "tools"))} className={`grid size-8 place-items-center rounded-md ${open === "tools" ? "bg-raised text-fg" : "text-fg2 hover:bg-raised hover:text-fg"}`}>
            <Plug size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="ml-0.5 border-l border-line pl-0.5">
        <button type="button" aria-label="Your library folder" title="Your library: a file for each look, effect and transition, for every project" onClick={onShowLibrary} className="grid size-8 place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg">
          <FolderOpen size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      {open === "media" && media && <MediaPanel {...media} onClose={() => setOpen(null)} />}

      {open === "tools" && tools && (
        <div role="dialog" aria-label="Tools and services" data-tools-panel className="absolute top-[calc(100%+8px)] right-0 z-30 flex max-h-[min(620px,calc(100vh-220px))] w-[320px] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[0_8px_30px_rgb(0_0_0/0.10)]">
          <div className="flex h-10 flex-none items-center gap-2 border-b border-line pr-1.5 pl-3">
            <span className="text-[12px] font-medium text-fg">What jovio can do</span>
            <button type="button" aria-label="Close" onClick={() => setOpen(null)} className="ml-auto grid size-6 place-items-center rounded-md text-fg3 hover:bg-raised hover:text-fg">
              <X size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto">
            <section className="flex flex-col gap-2 border-b border-line p-3">
              <div className="flex items-center gap-2">
                <span className="t-label">Services</span>
                {overview && <span className="text-[11px] text-fg3">{overview.services.length}</span>}
                <button type="button" disabled={busy} onClick={() => (setBusy(true), void tools.reconnect().then(setOverview, () => {}).finally(() => setBusy(false)))} className="ml-auto text-[11px] text-fg3 hover:text-fg disabled:opacity-50">
                  {busy ? "Connecting…" : "Reconnect"}
                </button>
              </div>
              {overview && overview.services.length === 0 && <p className="text-[11.5px] leading-[1.5] text-fg3">None yet. A service (an MCP server: stock footage, voiceovers, music…) adds its tools to jovio's own.</p>}
              {overview?.services.map((sv) => (
                <div key={sv.name} data-service={sv.name} className="flex flex-col gap-1 rounded-lg bg-raised px-2.5 py-2">
                  <div className="flex items-center gap-2 text-[12px] text-fg">
                    <span className={`size-1.5 flex-none rounded-full ${sv.state === "connected" ? "bg-emerald-500" : "bg-lava"}`} />
                    <span className="truncate font-medium">{sv.name}</span>
                    <span className="ml-auto flex-none text-[10.5px] text-fg3">{sv.state === "connected" ? `${sv.tools.length} tool${sv.tools.length === 1 ? "" : "s"}` : "not connected"}</span>
                  </div>
                  {sv.error && <p className="text-[10.5px] leading-[1.45] text-lava">{sv.error}</p>}
                  {sv.tools.length > 0 && <p className="text-[10.5px] leading-[1.45] text-fg3">{sv.tools.map((t) => t.name).join(", ")}</p>}
                </div>
              ))}
              <button type="button" onClick={tools.edit} className="mt-0.5 flex h-7 w-fit items-center gap-1.5 rounded-md px-2 text-[11.5px] text-fg2 hover:bg-raised hover:text-fg">
                <Plus size={12} strokeWidth={2} aria-hidden="true" />
                Add a service
              </button>
              {overview && <p className="text-[10.5px] text-fg3">Listed in {overview.config}</p>}
            </section>
            <section className="flex flex-col gap-1.5 p-3">
              <div className="flex items-center gap-2">
                <span className="t-label">Built in</span>
                {overview && <span className="text-[11px] text-fg3">{overview.builtIn.length}</span>}
              </div>
              {overview?.builtIn.map((t) => (
                <div key={t.name} data-builtin-tool={t.name} className="flex flex-col gap-0.5">
                  <span className="text-[11.5px] text-fg">{t.name.replace(/_/g, " ")}</span>
                  <span className="line-clamp-2 text-[10.5px] leading-[1.4] text-fg3">{t.description}</span>
                </div>
              ))}
            </section>
          </div>
        </div>
      )}

      {kind && (
        <div role="dialog" aria-label={kind.label} data-library-panel={kind.kind} className="absolute top-[calc(100%+8px)] right-0 z-30 flex max-h-[min(620px,calc(100vh-220px))] w-[304px] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[0_8px_30px_rgb(0_0_0/0.10)]">
          <div className="flex h-10 flex-none items-center gap-2 border-b border-line pr-1.5 pl-3">
            <span className="text-[12px] font-medium text-fg">{kind.label}</span>
            <span className="text-[11px] text-fg3">{items.length}</span>
            <button type="button" aria-label={`Add to ${kind.label.toLowerCase()}`} title="Add your own: a file in your library folder" onClick={onShowLibrary} className="ml-auto grid size-6 place-items-center rounded-md text-fg3 hover:bg-raised hover:text-fg">
              <Plus size={13} strokeWidth={2} aria-hidden="true" />
            </button>
            <button type="button" aria-label="Close the library" onClick={() => setOpen(null)} className="grid size-6 place-items-center rounded-md text-fg3 hover:bg-raised hover:text-fg">
              <X size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          <p className="flex-none px-3 pt-2 text-[11px] leading-[1.45] text-fg3">{video ? `A click puts it on “${video}”, ${kind.how}.` : "Select a video to put one on."}</p>
          <div className="grid min-h-0 grid-cols-2 gap-2 overflow-y-auto p-3">
            {items.map((e) => (
              <button
                key={e.slug}
                type="button"
                data-effect={e.slug}
                disabled={!video}
                onClick={() => onApply(e.slug)}
                title={e.description}
                className="group flex flex-col overflow-hidden rounded-lg border border-line text-left enabled:hover:border-fg3 disabled:cursor-not-allowed"
              >
                <span className="relative block aspect-video w-full overflow-hidden bg-raised">
                  {frame ? <img src={frame} alt="" className="size-full object-cover" style={{ filter: e.css || undefined }} /> : <span className="block size-full bg-gradient-to-br from-[#5b6b8c] via-[#c98b5a] to-[#2d3a4f]" style={{ filter: e.css || undefined }} />}
                  {e.overlay && <span className="absolute inset-0" style={{ background: e.overlay, opacity: e.shape === "pulse" ? 0.6 : 1 }} />}
                  {e.origin !== "built-in" && <span className="absolute top-1 left-1 rounded-[3px] bg-black/60 px-1 text-[9px] text-white">{e.origin === "library" ? "yours" : "project"}</span>}
                </span>
                <span className="truncate px-2 pt-1.5 text-[11.5px] text-fg">{e.name}</span>
                <span className="truncate px-2 pb-1.5 text-[10px] text-fg3">{e.description || " "}</span>
              </button>
            ))}
          </div>
          <p className="flex-none border-t border-line px-3 py-2 text-[10.5px] leading-[1.45] text-fg3">Make your own: a file in your library folder, or ask jovio (“a VHS look”, “a glitch transition”). It's there for every project.</p>
        </div>
      )}
    </div>
  )
}
