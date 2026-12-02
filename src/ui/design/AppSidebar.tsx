import { ChevronDown, ChevronsUpDown, FolderOpen, Home, Moon, Plus, Settings as SettingsIcon, Sparkles, Sun, Trash2, X } from "lucide-react"
import { useEffect, useState } from "react"
import { Avatar, ChannelMark } from "@/components/icons"
import { DesignWordmark, Logo } from "@/components/Logo"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"
import { cn } from "@/lib/utils"
import type { Channel, RecentProject } from "../../shared/ipc"

export type Screen = { kind: "home" } | { kind: "channel"; id: string } | { kind: "project" } | { kind: "settings" }

interface Props {
  screen: Screen
  channels: Channel[]
  recent: RecentProject[]
  current: string | null // the open project's folder
  onHome: () => void
  onChannel: (id: string) => void
  onOpen: (dir: string) => void
  onNewVideo: (channel: string) => void
  onNewChannel: () => void
  onSettings: () => void
  ai: { ready: boolean; label: string; making: number | null } | null // the AI: its model, and the piece it's making
  onAi: () => void
  user: string
  theme: "io" | "paper"
  onTheme: (t: "io" | "paper") => void
  // A project's menu (right-click): its folder, another channel, off the
  // list, or deleted (one jove design made).
  onShowProject?: (dir: string) => void
  onMoveProject?: (dir: string, channel: string) => void
  onForget?: (dir: string) => void
  onDelete?: (p: RecentProject) => void
}

// AppSidebar: jove's sidebar, for creative work: Home; each channel (jove's
// group), its row its Overview, its projects under it with jove's #, and +
// for a new video in it; New channel; the AI where jove has its runners; and
// at the foot, who's at this Mac, with Settings and the theme.
export function AppSidebar(props: Props) {
  const { screen, channels, recent, current, onHome, onChannel, onOpen, onNewVideo, onNewChannel, ai, onAi, user, theme, onTheme, onSettings } = props
  const [menu, setMenu] = useState<{ p: RecentProject; x: number; y: number } | null>(null)
  const projectsOf = (id: string) => recent.filter((p) => (p.channel ?? channels[0]?.id) === id)
  return (
    <Sidebar collapsible="icon" variant="inset" data-app-sidebar>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={onHome} className="h-9 font-semibold" tooltip="jove design">
              <span className="flex size-6 shrink-0 items-center justify-center">
                <Logo small className="size-6" />
              </span>
              <DesignWordmark className="text-sm" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton data-sidebar-home isActive={screen.kind === "home"} onClick={onHome} tooltip="Home">
                <Home /> <span>Home</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>

        <div className="flex flex-col gap-1">
          {channels.map((c, i) => (
            <Collapsible key={c.id} defaultOpen className="group/collapsible">
              <SidebarGroup className="py-1">
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton data-channel={c.id} isActive={screen.kind === "channel" && screen.id === c.id} onClick={() => onChannel(c.id)} tooltip={c.name} className="font-medium text-sidebar-accent-foreground group-has-data-[sidebar=menu-action]/menu-item:pr-14">
                      <ChannelMark name={c.name} className="size-4 rounded-[4px] text-[10px]" />
                      <span>{c.name}</span>
                    </SidebarMenuButton>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuAction title="Show or hide projects" className="right-7 text-muted-foreground">
                        <ChevronDown className="transition-transform group-data-[state=closed]/collapsible:-rotate-90" />
                        <span className="sr-only">Show or hide {c.name}'s projects</span>
                      </SidebarMenuAction>
                    </CollapsibleTrigger>
                    <SidebarMenuAction title="New video" {...(i === 0 ? { "data-new-video": "" } : {})} onClick={() => onNewVideo(c.id)} className="text-muted-foreground">
                      <Plus /> <span className="sr-only">New video in {c.name}</span>
                    </SidebarMenuAction>
                  </SidebarMenuItem>
                </SidebarMenu>
                <CollapsibleContent>
                  <SidebarMenu>
                    {projectsOf(c.id).map((p) => (
                      <SidebarMenuItem key={p.dir}>
                        <SidebarMenuButton
                          data-sidebar-project={p.dir}
                          aria-current={p.dir === current ? "page" : undefined}
                          tooltip={p.name}
                          isActive={p.dir === current && screen.kind === "project"}
                          onClick={() => onOpen(p.dir)}
                          onContextMenu={(e) => {
                            e.preventDefault()
                            setMenu({ p, x: e.clientX, y: e.clientY })
                          }}
                          className="group/project pl-6"
                        >
                          <span aria-hidden className="w-4 shrink-0 text-center text-[15px] font-medium text-muted-foreground/80 group-data-[active=true]/project:text-sidebar-accent-foreground/60">
                            #
                          </span>
                          <span>{p.name}</span>
                        </SidebarMenuButton>
                        {(p.pieces?.review ?? 0) > 0 && <SidebarMenuBadge className="font-normal text-review">{p.pieces!.review}</SidebarMenuBadge>}
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </CollapsibleContent>
              </SidebarGroup>
            </Collapsible>
          ))}
          <SidebarGroup className="py-1">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton data-new-channel onClick={onNewChannel} className="text-muted-foreground" tooltip="New channel">
                  <Plus /> <span>New channel</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        </div>

        {/* The AI, where jove shows your runners: which model, and what it's making. */}
        <SidebarGroup className="mt-auto">
          <SidebarGroupLabel>Your AI</SidebarGroupLabel>
          <SidebarMenu>
            {ai && (
              <SidebarMenuItem>
                <SidebarMenuButton data-sidebar-ai onClick={onAi} tooltip={ai.ready ? `The AI: ${ai.label}` : `Set up the AI: ${ai.label}`} className={cn(ai.ready && ai.making === null && "cursor-default")}>
                  <span className="relative flex size-4 items-center justify-center">
                    <span className={cn("size-2 rounded-full", !ai.ready ? "bg-muted-foreground/50" : ai.making !== null ? "animate-pulse bg-running" : "bg-review")} />
                  </span>
                  <span className={cn(!ai.ready && "text-muted-foreground")}>{ai.ready ? ai.label : "Set up the AI"}</span>
                </SidebarMenuButton>
                <SidebarMenuBadge className="font-normal text-muted-foreground">{!ai.ready ? "" : ai.making !== null ? `#${ai.making}` : "ready"}</SidebarMenuBadge>
              </SidebarMenuItem>
            )}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton data-user-menu size="lg" className="data-[state=open]:bg-sidebar-accent">
                  <Avatar name={user} className="size-7 text-xs" />
                  <div className="grid flex-1 text-left leading-tight">
                    <span className="truncate text-[13px] font-medium">{user}</span>
                    <span className="truncate text-xs text-muted-foreground">This Mac</span>
                  </div>
                  <ChevronsUpDown className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">jove design, on this Mac</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem data-sidebar-settings onClick={onSettings}>
                  <SettingsIcon /> Settings
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem data-theme-light onClick={() => onTheme("paper")}>
                  <Sun /> Light {theme === "paper" && <span className="ml-auto text-xs text-muted-foreground">on</span>}
                </DropdownMenuItem>
                <DropdownMenuItem data-theme-dark onClick={() => onTheme("io")}>
                  <Moon /> Dark {theme === "io" && <span className="ml-auto text-xs text-muted-foreground">on</span>}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
      {menu && <ProjectMenu {...props} menu={menu} onClose={() => setMenu(null)} />}
    </Sidebar>
  )
}

// ProjectMenu: a project's menu, on right-click, in jove's menu style.
function ProjectMenu({ menu, onClose, channels, onShowProject, onMoveProject, onForget, onDelete }: Props & { menu: { p: RecentProject; x: number; y: number }; onClose: () => void }) {
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && (e.target as Element | null)?.closest?.("[data-project-menu]")) return
      onClose()
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    window.addEventListener("blur", close)
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
      window.removeEventListener("blur", close)
    }
  }, [onClose])
  const item = "relative flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[13px] outline-hidden select-none hover:bg-accent hover:text-accent-foreground [&_svg]:size-4 [&_svg]:text-muted-foreground"
  const others = channels.filter((c) => c.id !== (menu.p.channel ?? channels[0]?.id))
  return (
    <div role="menu" data-project-menu aria-label={menu.p.name} className="fixed z-50 min-w-[12rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md" style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.min(menu.y, window.innerHeight - 200) }}>
      {onShowProject && (
        <button type="button" role="menuitem" onClick={() => (onClose(), onShowProject(menu.p.dir))} className={item}>
          <FolderOpen /> Show in Finder
        </button>
      )}
      {onMoveProject &&
        others.map((c) => (
          <button key={c.id} type="button" role="menuitem" onClick={() => (onClose(), onMoveProject(menu.p.dir, c.id))} className={item}>
            <ChannelMark name={c.name} className="size-4 rounded-[4px] text-[9px]" /> Move to {c.name}
          </button>
        ))}
      {onForget && (
        <button type="button" role="menuitem" onClick={() => (onClose(), onForget(menu.p.dir))} className={item}>
          <X /> Remove from list
        </button>
      )}
      {onDelete && menu.p.deletable && (
        <>
          <div className="-mx-1 my-1 h-px bg-border" />
          <button type="button" role="menuitem" data-delete-project-item onClick={() => (onClose(), onDelete(menu.p))} className={cn(item, "text-destructive hover:text-destructive [&_svg]:!text-destructive")}>
            <Trash2 /> Delete project…
          </button>
        </>
      )}
    </div>
  )
}

// AiMark: the AI as it appears on a piece, where jove shows a runner.
export function AiMark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground", className)}>
      <Sparkles className="size-2.5" />
    </span>
  )
}
