import type { DesignBoard } from "../shared/project"

// The dock for a design board: its name and size, and the HTML and CSS it's
// made of, which the AI writes and changes.
export function DesignDock({ design }: { design: DesignBoard }) {
  return (
    <section aria-label={design.name} data-design-dock className="flex h-[262px] flex-none border-t border-line bg-panel">
      <div className="flex w-[200px] flex-none flex-col gap-1 border-r border-line p-[18px]">
        <div className="truncate text-[15px] font-semibold">{design.name}</div>
        <div className="font-mono text-[11px] text-fg3">
          {design.width}×{design.height} · design
        </div>
        <div className="mt-auto font-mono text-[11px] text-fg3">⌫ removes it</div>
      </div>
      <div className="grid min-w-0 flex-1 grid-cols-2">
        <Code label="html" text={design.html} />
        <Code label="css" text={design.css} />
      </div>
    </section>
  )
}

function Code({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-2 border-r border-line px-[18px] pt-4 pb-3 last:border-r-0">
      <div className="font-mono text-[11px] text-fg3">{label}</div>
      <pre className="min-h-0 flex-1 overflow-auto font-mono text-[11.5px] leading-[1.55] break-words whitespace-pre-wrap text-fg2">{text || " "}</pre>
    </div>
  )
}
