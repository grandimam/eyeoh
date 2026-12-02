import { cn } from "@/lib/utils"

// Tag is jove's label pill: a dot and a word.
export function Tag({ children, className }: { children: string; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[11px] text-muted-foreground", className)}>
      <span className="size-1.5 rounded-full bg-muted-foreground/60" />
      {children}
    </span>
  )
}
