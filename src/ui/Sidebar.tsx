import { FolderOpen, Moon, PanelLeft, Plus, Settings as SettingsIcon, Sun, Trash2, X } from "lucide-react"
import { useEffect, useState } from "react"
import type { RecentProject } from "../shared/ipc"
import { squareStyle } from "./hue"
import { Mark } from "./Mark"

interface Props {
  collapsed: boolean
  chromeInset: boolean // room for the Mac's traffic lights
  recent: RecentProject[]
  current: string | null // the open project's folder
  onNewVideo: () => void // a new, empty project, open
  onOpen: (dir: string) => void
  ai: { ready: boolean; label: string } | null // the AI: its model, or why it isn't set up
  onAi?: () => void // to set it up
  theme: "io" | "paper"
  onTheme: () => void
  onSettings: () => void
  settingsOpen: boolean
  // A project's menu (right-click): its folder, off the list, or deleted
  // (one jovio made).
  onShowProject?: (dir: string) => void
  onForget?: (dir: string) => void
  onDelete?: (p: RecentProject) => void
}

// Sidebar: jovio's, as jove's: the mark, a new video, the projects, and in
// its footer the AI (as jove shows its runners) and the theme. Collapsed,
// it keeps the icons.
export function Sidebar({ collapsed, chromeInset, recent, current, onNewVideo, onOpen, ai, onAi, theme, onTheme, onSettings, settingsOpen, onShowProject, onForget, onDelete }: Props) {
  const [menu, setMenu] = useState<{ p: RecentProject; x: number; y: number } | null>(null)
  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && (e.target as Element | null)?.closest?.("[data-project-menu]")) return
      setMenu(null)
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    window.addEventListener("blur", close)
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
      window.removeEventListener("blur", close)
    }
  }, [menu])
  const item = "flex h-8 items-center gap-2 rounded-md px-2 text-left text-[12px] text-fg2 hover:bg-raised hover:text-fg"
  const row = (active: boolean) => `flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] transition-colors ${active ? "bg-panel font-medium text-fg elev-card" : "text-fg2 hover:bg-fg/[0.05] hover:text-fg"} ${collapsed ? "justify-center px-0" : ""}`
  return (
    <aside data-sidebar className="flex h-full flex-none flex-col bg-sidebar text-fg2" style={{ width: collapsed ? 52 : 236 }}>
      {/* Where the traffic lights are: it moves the window. */}
      <div className={`drag flex-none ${chromeInset ? "h-11" : "h-3"}`} />
      <div className={`flex flex-none flex-col gap-0.5 px-2 ${collapsed ? "items-center" : ""}`}>
        <button type="button" data-sidebar-home onClick={onNewVideo} title="jovio" className={`mb-2 flex h-9 items-center gap-2 rounded-md px-2 ${collapsed ? "justify-center px-0" : ""}`}>
          <span className="grid size-6 flex-none place-items-center">
            <Mark size={20} />
          </span>
          {!collapsed && <span className="text-[14px] font-semibold tracking-[-0.03em] text-fg">jovio</span>}
        </button>
        <button type="button" data-new-video onClick={onNewVideo} title="New video: a new project" className={`flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] font-medium text-fg hover:bg-fg/[0.05] ${collapsed ? "justify-center px-0" : ""}`}>
          <span className="grid size-[18px] flex-none place-items-center rounded-[5px] btn-primary">
            <Plus size={12} strokeWidth={2.6} aria-hidden="true" />
          </span>
          {!collapsed && <span>New video</span>}
        </button>
      </div>
      <nav aria-label="Projects" className="mt-4 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2">
        {!collapsed && recent.length > 0 && <div className="px-2 pb-1 text-[11.5px] font-medium text-fg3">Projects</div>}
        {recent.map((p) => (
          <button
            key={p.dir}
            type="button"
            data-sidebar-project={p.dir}
            aria-current={p.dir === current ? "page" : undefined}
            onClick={() => onOpen(p.dir)}
            onContextMenu={(e) => {
              if (!onShowProject && !onForget && !onDelete) return
              e.preventDefault()
              setMenu({ p, x: e.clientX, y: e.clientY })
            }}
            title={`${p.name}\n${p.displayDir}`}
            className={row(p.dir === current && !settingsOpen)}
          >
            <span aria-hidden="true" className="grid size-[18px] flex-none place-items-center rounded-[5px] text-[10px] font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_1px_2px_rgb(0_0_0/0.15)]" style={squareStyle(p.name)}>
              {p.name.trim().slice(0, 1).toUpperCase() || "#"}
            </span>
            {!collapsed && <span className="truncate">{p.name}</span>}
          </button>
        ))}
      </nav>
      {menu && (
        <div role="menu" data-project-menu aria-label={`${menu.p.name}`} className="fixed z-[70] flex w-[190px] flex-col rounded-xl bg-panel p-1 elev-float" style={{ left: Math.min(menu.x, window.innerWidth - 200), top: Math.min(menu.y, window.innerHeight - 130) }}>
          {onShowProject && (
            <button type="button" role="menuitem" onClick={() => (setMenu(null), onShowProject(menu.p.dir))} className={item}>
              <FolderOpen size={13} strokeWidth={1.75} aria-hidden="true" />
              Show in Finder
            </button>
          )}
          {onForget && (
            <button type="button" role="menuitem" onClick={() => (setMenu(null), onForget(menu.p.dir))} className={item}>
              <X size={13} strokeWidth={2} aria-hidden="true" />
              Remove from list
            </button>
          )}
          {onDelete && menu.p.deletable && (
            <>
              <div className="mx-2 my-1 h-px bg-line" />
              <button type="button" role="menuitem" data-delete-project-item onClick={() => (setMenu(null), onDelete(menu.p))} className={`${item} hover:!text-lava`}>
                <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
                Delete project…
              </button>
            </>
          )}
        </div>
      )}
      <div className={`flex flex-none flex-col gap-0.5 border-t border-line px-2 py-2 ${collapsed ? "items-center" : ""}`}>
        {ai && (
          <button type="button" data-sidebar-ai onClick={ai.ready ? undefined : onAi} title={ai.ready ? `The AI: ${ai.label}` : `The AI isn't set up: ${ai.label}`} className={`${row(false)} ${ai.ready ? "cursor-default hover:bg-transparent" : ""}`}>
            <span className={`size-2 flex-none rounded-full ${ai.ready ? "bg-green shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-green)_22%,transparent)]" : "bg-lava shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-lava)_22%,transparent)]"}`} />
            {!collapsed && <span className="truncate text-[12px]">{ai.ready ? ai.label : "Set up the AI"}</span>}
          </button>
        )}
        <button type="button" data-sidebar-settings aria-pressed={settingsOpen} onClick={onSettings} title="Settings: the model, the key, where projects go" className={row(settingsOpen)}>
          <SettingsIcon size={14} strokeWidth={1.75} aria-hidden="true" className="flex-none" />
          {!collapsed && <span className="text-[12px]">Settings</span>}
        </button>
        <button type="button" data-theme-toggle aria-label={theme === "paper" ? "Dark theme" : "Light theme"} title={theme === "paper" ? "Dark theme" : "Light theme"} onClick={onTheme} className={row(false)}>
          {theme === "paper" ? <Moon size={14} strokeWidth={1.75} aria-hidden="true" className="flex-none" /> : <Sun size={14} strokeWidth={1.75} aria-hidden="true" className="flex-none" />}
          {!collapsed && <span className="text-[12px]">{theme === "paper" ? "Dark" : "Light"}</span>}
        </button>
      </div>
    </aside>
  )
}

// SidebarToggle: the button that folds the sidebar to its icons, at the
// start of the page's header (as jove's).
export function SidebarToggle({ onToggle }: { onToggle: () => void }) {
  return (
    <button type="button" data-sidebar-toggle aria-label="Toggle the sidebar" title="Toggle the sidebar" onClick={onToggle} className="no-drag grid size-7 flex-none place-items-center rounded-md text-fg3 hover:bg-fg/[0.06] hover:text-fg">
      <PanelLeft size={15} strokeWidth={1.75} aria-hidden="true" />
    </button>
  )
}
