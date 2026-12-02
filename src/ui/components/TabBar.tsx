import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

// TabBar is the strip of views under a page header, as jove's (Board ·
// List · …). Anything passed as children sits at its right end.
export function TabBar<T extends string>({ tabs, value, onChange, children }: { tabs: Array<{ value: T; label: string; attrs?: Record<string, string> }>; value: T; onChange: (v: T) => void; children?: ReactNode }) {
  return (
    <div data-tabs className="h-10 shrink-0 border-b">
      <div className="flex h-full items-center gap-1 px-3">
        {tabs.map((t) => (
          <button
            key={t.value}
            type="button"
            data-view={t.value}
            {...t.attrs}
            aria-pressed={value === t.value}
            onClick={() => onChange(t.value)}
            className={cn("rounded-md px-2.5 py-1 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground", value === t.value && "bg-accent font-medium text-foreground")}
          >
            {t.label}
          </button>
        ))}
        {children && <div className="ml-auto flex min-w-0 items-center gap-2">{children}</div>}
      </div>
    </div>
  )
}
