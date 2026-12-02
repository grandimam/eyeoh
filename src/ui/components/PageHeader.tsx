import { ChevronRight } from "lucide-react"
import type { ReactNode } from "react"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"

// PageHeader is the bar at the top of a page, as jove's: the sidebar's
// toggle, where you are, and what you can do there. It moves the window.
export function PageHeader({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <header data-slot="page-header" data-page-header className="sticky top-0 z-20 h-12 shrink-0 border-b bg-background/95 backdrop-blur">
      <div className="flex h-full items-center gap-2 px-3">
        <SidebarTrigger data-sidebar-toggle className="-ml-1 size-7" />
        <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
        <nav aria-label="Where you are" className="flex min-w-0 flex-1 items-center gap-1 text-[13px]">
          {children}
        </nav>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </header>
  )
}

// Crumb is a step of where you are: a way back (with onClick), or the page
// itself.
export function Crumb({ onClick, children, ...rest }: { onClick?: () => void; children: ReactNode } & Record<`data-${string}`, string | boolean | undefined>) {
  if (!onClick)
    return (
      <span {...rest} className="flex min-w-0 items-center gap-2 truncate font-medium">
        {children}
      </span>
    )
  return (
    <>
      <button type="button" {...rest} onClick={onClick} className="flex min-w-0 items-center gap-2 truncate text-muted-foreground hover:text-foreground">
        {children}
      </button>
      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
    </>
  )
}
