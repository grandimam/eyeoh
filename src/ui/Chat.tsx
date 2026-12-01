import { ArrowUp, FolderSearch, Square } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { LogEntry } from "./types"

interface ChatProps {
  log: LogEntry[]
  selection: string | null // what's selected, which travels with a request
  canAsk: boolean
  footer: string // the model, or why it can't be asked
  working: string | null // what the AI is doing, while it works
  onAsk: (request: string) => void
  onStop: () => void
  onShowFile?: (file: string) => void
}

// The chat: a log of what happened to the project, yours and the AI's, and
// the box to ask for the next change.
export function Chat({ log, selection, canAsk, footer, working, onAsk, onStop, onShowFile }: ChatProps) {
  const [draft, setDraft] = useState("")
  const end = useRef<HTMLDivElement | null>(null)
  // Braces matter: scrollIntoView returns a promise now, and an effect must
  // return nothing or a cleanup function.
  useEffect(() => {
    void end.current?.scrollIntoView({ block: "end" })
  }, [log.length, working])

  const send = () => {
    const text = draft.trim()
    if (!text || !canAsk || working) return
    onAsk(text)
    setDraft("")
  }
  return (
    <aside aria-label="Chat" className="flex w-[340px] flex-none flex-col border-r border-line bg-panel">
      <div role="log" className="flex flex-1 flex-col gap-6 overflow-y-auto px-[22px] py-6">
        {log.length === 0 ? <Entry who="eyeoh" text="Open a recording to start." /> : log.map((e) => <Entry key={e.id} {...e} onShowFile={onShowFile} />)}
        {working && (
          <div data-working>
            <div className="font-mono text-[11px] text-fg3">eyeoh</div>
            <p className="mt-1 flex items-center gap-2 text-fg2">
              <span className="size-1.5 animate-pulse rounded-full bg-sulfur" aria-hidden="true" />
              {working}…
            </p>
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="flex flex-none flex-col gap-2.5 border-t border-line px-[18px] pt-3.5 pb-4">
        {selection && <span className="max-w-full self-start truncate rounded bg-sulfur-soft px-1.5 py-0.5 font-mono text-[11px] text-sulfur-ink">{selection}</span>}
        <label htmlFor="ask" className="sr-only">
          Ask eyeoh for a change
        </label>
        <textarea
          id="ask"
          rows={2}
          value={draft}
          disabled={!canAsk}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
          placeholder={canAsk ? "Ask for a change: cut the pauses, add captions…" : "Ask for a change"}
          className="resize-none bg-transparent text-[14px] text-fg outline-none placeholder:text-fg3 disabled:cursor-not-allowed"
        />
        <div className="flex items-center gap-2 font-mono text-[11px] text-fg3">
          <span className="truncate" title={footer}>
            {footer}
          </span>
          {working ? (
            <button type="button" onClick={onStop} aria-label="Stop" className="ml-auto grid size-7 flex-none place-items-center rounded-md bg-raised text-fg hover:brightness-125">
              <Square size={11} fill="currentColor" strokeWidth={0} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" onClick={send} disabled={!canAsk || !draft.trim()} aria-label="Send" className="ml-auto grid size-7 flex-none place-items-center rounded-md bg-primary text-on-primary hover:brightness-110 disabled:cursor-not-allowed disabled:bg-raised disabled:text-fg3">
              <ArrowUp size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}

function Entry({ who, text, detail, problem, file, onShowFile }: Omit<LogEntry, "id"> & { onShowFile?: (file: string) => void }) {
  return (
    <div data-entry={who}>
      <div className="font-mono text-[11px] text-fg3">{who}</div>
      <p className={`mt-1 whitespace-pre-wrap ${who === "you" ? "text-fg2" : problem ? "text-lava" : "text-fg"}`}>{text}</p>
      {detail && <div className="mt-1.5 font-mono text-[11.5px] text-fg3">{detail}</div>}
      {file && onShowFile && (
        <button type="button" onClick={() => onShowFile(file)} className="mt-2 flex h-6 items-center gap-1.5 rounded-md bg-raised px-2 text-[12px] text-fg2 hover:text-fg">
          <FolderSearch size={13} strokeWidth={1.75} aria-hidden="true" />
          {window.eyeoh?.platform === "darwin" ? "Show in Finder" : "Show in folder"}
        </button>
      )}
    </div>
  )
}
