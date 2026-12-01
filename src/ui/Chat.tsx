import { ArrowUp } from "lucide-react"
import type { LogEntry } from "./types"

// The chat: a log of what happened to the project, and the box to ask for the
// next change. The AI isn't connected yet (milestone 3), so the box is off.
export function Chat({ log, selection }: { log: LogEntry[]; selection: string | null }) {
  return (
    <aside aria-label="Chat" className="flex w-[340px] flex-none flex-col border-r border-line bg-panel">
      <div role="log" className="flex flex-1 flex-col gap-6 overflow-y-auto px-[22px] py-6">
        {log.length === 0 ? <Entry who="eyeoh" text="Open a recording to start." /> : log.map((e) => <Entry key={e.id} {...e} />)}
      </div>
      <div className="flex flex-none flex-col gap-2.5 border-t border-line px-[18px] pt-3.5 pb-4">
        {selection && <span className="self-start rounded bg-sulfur-soft px-1.5 py-0.5 font-mono text-[11px] text-sulfur">{selection}</span>}
        <label htmlFor="ask" className="sr-only">
          Ask eyeoh for a change
        </label>
        <textarea id="ask" rows={2} disabled placeholder="Ask for a change" className="resize-none bg-transparent text-[14px] text-fg outline-none placeholder:text-fg3 disabled:cursor-not-allowed" />
        <div className="flex items-center font-mono text-[11px] text-fg3">
          ai not connected yet
          <button type="button" disabled aria-label="Send" className="ml-auto grid size-7 place-items-center rounded-md bg-raised text-fg disabled:cursor-not-allowed disabled:opacity-40">
            <ArrowUp size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  )
}

function Entry({ who, text, detail, problem }: Omit<LogEntry, "id">) {
  return (
    <div>
      <div className="font-mono text-[11px] text-fg3">{who}</div>
      <p className={`mt-1 ${who === "you" ? "text-fg2" : problem ? "text-lava" : "text-fg"}`}>{text}</p>
      {detail && <div className="mt-1.5 font-mono text-[11.5px] text-fg3">{detail}</div>}
    </div>
  )
}
