import { ArrowUp, ChevronDown, FolderSearch, SquarePen, Square, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { LogEntry } from "./types"

// A chat: one conversation with the AI, and what happened while it was open.
export interface ChatSession {
  id: string
  title: string
  log: LogEntry[]
  updatedAt: number
}

interface ChatProps {
  chats: ChatSession[]
  chat: string // the open one
  onChat: (id: string) => void
  onNewChat: () => void
  onRemoveChat: (id: string) => void
  log: LogEntry[]
  selection: string | null // what's selected, which travels with a request
  canAsk: boolean
  footer: string // the model, or why it can't be asked
  working: string | null // what the AI is doing, while it works
  onAsk: (request: string) => void
  onStop: () => void
  onShowFile?: (file: string) => void
}

// The chat: separate conversations, as in Claude, each a log of what you
// asked, what the AI changed and what happened meanwhile, and the box to ask
// for the next change.
export function Chat({ chats, chat, onChat, onNewChat, onRemoveChat, log, selection, canAsk, footer, working, onAsk, onStop, onShowFile }: ChatProps) {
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
      <ChatMenu chats={chats} chat={chat} working={!!working} onChat={onChat} onNewChat={onNewChat} onRemoveChat={onRemoveChat} />
      <div role="log" className="flex flex-1 flex-col gap-6 overflow-y-auto px-[22px] py-6">
        {log.length === 0 ? <p className="text-fg3">{canAsk ? "A new chat. Ask for a change, or edit by hand." : "Open a recording to start."}</p> : log.map((e) => <Entry key={e.id} {...e} onShowFile={onShowFile} />)}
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

// ChatMenu: the open chat's title, a menu of the others, newest first, and
// a button for a new one.
function ChatMenu({ chats, chat, working, onChat, onNewChat, onRemoveChat }: { chats: ChatSession[]; chat: string; working: boolean; onChat: (id: string) => void; onNewChat: () => void; onRemoveChat: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && root.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
    }
  }, [open])
  const current = chats.find((c) => c.id === chat)
  const sorted = [...chats].sort((a, b) => b.updatedAt - a.updatedAt)
  const time = (t: number) => {
    const d = new Date(t)
    return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" })
  }
  return (
    <div ref={root} data-chats className="relative flex h-11 flex-none items-center gap-1 border-b border-line px-3">
      <button type="button" aria-label="Chats" aria-haspopup="menu" aria-expanded={open} disabled={working} onClick={() => setOpen((o) => !o)} className="flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-[13px] text-fg hover:bg-raised disabled:opacity-60">
        <span data-current-chat className="truncate font-medium">
          {current?.title ?? "New chat"}
        </span>
        <ChevronDown size={13} strokeWidth={2} aria-hidden="true" className="flex-none text-fg3" />
      </button>
      <button type="button" aria-label="New chat" title="New chat" disabled={working} onClick={onNewChat} className="ml-auto grid size-7 flex-none place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg disabled:opacity-40">
        <SquarePen size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" aria-label="Chats" className="absolute top-[calc(100%+4px)] left-2 z-30 flex max-h-[420px] w-[300px] flex-col overflow-y-auto rounded-lg border border-line bg-panel p-1">
          {sorted.map((c) => (
            <div key={c.id} role="menuitem" tabIndex={0} data-chat={c.id} onClick={() => (onChat(c.id), setOpen(false))} onKeyDown={(e) => e.key === "Enter" && (onChat(c.id), setOpen(false))} className={`group flex h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] hover:bg-raised ${c.id === chat ? "bg-raised text-fg" : "text-fg2"}`}>
              <span className="truncate">{c.title}</span>
              <span className="ml-auto flex-none font-mono text-[11px] text-fg3 group-hover:hidden">{time(c.updatedAt)}</span>
              <button type="button" aria-label={`Delete ${c.title}`} onClick={(e) => (e.stopPropagation(), onRemoveChat(c.id))} className="ml-auto hidden size-6 flex-none place-items-center rounded text-fg3 group-hover:grid hover:text-lava">
                <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
