import { ArrowUp, ChevronDown, History, Minus, Sparkles, Square, SquarePen, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { Suggestion } from "./suggestions"
import type { LogEntry } from "./types"

// A chat: one conversation with the AI, as in Claude.
export interface ChatSession {
  id: string
  title: string
  log: LogEntry[] // what was asked and answered
  updatedAt: number
}

// Anchor: where the bar sits for a selection, in the canvas's terms; up
// says whether the chat unfolds above it (it's low) or below (it's high).
export interface Anchor {
  left: number
  top: number
  width: number
  up: boolean
}

interface Props {
  chats: ChatSession[]
  chat: string // the open one
  onChat: (id: string) => void
  onNewChat: () => void
  onRemoveChat: (id: string) => void
  at: Anchor | null // at the selection; null: the bottom of the canvas
  selection: string | null // what travels with a request, shown at the bottom
  suggestions: Suggestion[]
  canAsk: boolean
  placeholder: string
  status: string // the model, or why it can't be asked
  working: string | null // what the AI is doing, while it works
  onAsk: (request: string) => void
  onStop: () => void
}

// AskBar: the AI. With something selected it sits right under it, offering
// what it could do with that thing, so you ask where you're looking; with
// nothing selected it waits at the bottom of the canvas. ⌘K or / focuses it.
// The open chat unfolds beside it while you ask and the AI works, and folds
// away on esc or a click elsewhere; the history icon lists the chats.
export function AskBar({ chats, chat, onChat, onNewChat, onRemoveChat, at, selection, suggestions, canAsk, placeholder, status, working, onAsk, onStop }: Props) {
  const [draft, setDraft] = useState("")
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const root = useRef<HTMLDivElement | null>(null)
  const box = useRef<HTMLTextAreaElement | null>(null)
  const end = useRef<HTMLDivElement | null>(null)
  const current = chats.find((c) => c.id === chat)
  const log = current?.log ?? []
  const up = at ? at.up : true

  // It unfolds while the AI works, and stays open to show the answer.
  useEffect(() => {
    if (working) setOpen(true)
  }, [working])

  useEffect(() => {
    // Braces: scrollIntoView returns a promise now.
    void end.current?.scrollIntoView({ block: "end" })
  }, [log.length, working, open])

  // Folds away on a click elsewhere, and focuses on ⌘K or /.
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (root.current?.contains(e.target as Node)) return
      setMenu(false)
      if (!working) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const typing = t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        box.current?.focus()
      } else if (e.key === "/" && !typing) {
        e.preventDefault()
        box.current?.focus()
      }
    }
    window.addEventListener("mousedown", down)
    window.addEventListener("keydown", key)
    return () => {
      window.removeEventListener("mousedown", down)
      window.removeEventListener("keydown", key)
    }
  }, [working])

  const ask = (text: string) => {
    if (!text.trim() || !canAsk || working) return
    onAsk(text.trim())
    setDraft("")
    if (box.current) box.current.style.height = ""
  }
  const time = (t: number) => {
    const d = new Date(t)
    return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" })
  }
  const card = "rounded-xl border border-line bg-panel shadow-[0_8px_30px_rgb(0_0_0/0.12)]"

  return (
    <div
      ref={root}
      data-askbar
      data-anchored={at ? "" : undefined}
      className={at ? "absolute z-30" : "absolute bottom-4 left-1/2 z-30 w-[min(600px,calc(100%-120px))] -translate-x-1/2"}
      style={at ? { left: at.left, top: at.top, width: at.width } : undefined}
    >
      {(menu || open) && (
        <div className={`absolute right-0 left-0 flex gap-2 ${up ? "bottom-[calc(100%+8px)] flex-col" : "top-[calc(100%+8px)] flex-col-reverse"}`}>
          {menu && (
            <div role="menu" aria-label="Chats" className={`flex max-h-[300px] flex-col overflow-y-auto p-1 ${card}`}>
              <button type="button" role="menuitem" onClick={() => (onNewChat(), setMenu(false), setOpen(true), box.current?.focus())} className="flex h-8 items-center gap-2 rounded-md px-2.5 text-left text-[12px] text-fg2 hover:bg-raised hover:text-fg">
                <SquarePen size={13} strokeWidth={1.75} aria-hidden="true" />
                New chat
              </button>
              {[...chats]
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .map((c) => (
                  <div key={c.id} role="menuitem" tabIndex={0} data-chat={c.id} onClick={() => (onChat(c.id), setMenu(false), setOpen(true))} onKeyDown={(e) => e.key === "Enter" && (onChat(c.id), setMenu(false), setOpen(true))} className={`group flex h-8 items-center gap-2 rounded-md px-2.5 text-[12px] hover:bg-raised ${c.id === chat ? "bg-raised text-fg" : "text-fg2"}`}>
                    <span className="truncate">{c.title}</span>
                    <span className="ml-auto flex-none text-[11px] text-fg3 group-hover:hidden">{time(c.updatedAt)}</span>
                    <button type="button" aria-label={`Delete ${c.title}`} onClick={(e) => (e.stopPropagation(), onRemoveChat(c.id))} className="ml-auto hidden size-6 flex-none place-items-center rounded text-fg3 group-hover:grid hover:text-lava">
                      <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                ))}
            </div>
          )}
          {open && (
            <div data-thread className={`flex max-h-[min(340px,42vh)] flex-col overflow-hidden ${card}`}>
              <div className="flex h-9 flex-none items-center gap-1 border-b border-line px-2">
                <button type="button" aria-label="Chats" aria-haspopup="menu" aria-expanded={menu} disabled={!!working} onClick={() => setMenu((m) => !m)} className="flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-[12px] text-fg hover:bg-raised disabled:opacity-60">
                  <span data-current-chat className="truncate font-medium">
                    {current?.title ?? "New chat"}
                  </span>
                  <ChevronDown size={12} strokeWidth={2} aria-hidden="true" className="flex-none text-fg3" />
                </button>
                <button type="button" aria-label="New chat" title="New chat" disabled={!!working} onClick={() => (onNewChat(), box.current?.focus())} className="ml-auto grid size-7 flex-none place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg disabled:opacity-40">
                  <SquarePen size={13} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button type="button" aria-label="Fold the chat away" title="Fold away (esc)" onClick={() => setOpen(false)} className="grid size-7 flex-none place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg">
                  <Minus size={13} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
              <div role="log" className="flex min-h-[56px] flex-col gap-3.5 overflow-y-auto px-3.5 py-3">
                {log.length === 0 && !working && <p className="text-[12px] text-fg3">{canAsk ? "Ask for a change to what's selected, or for something new." : status}</p>}
                {log.map((e) => (
                  <div key={e.id} data-entry={e.who} className={e.who === "you" ? "max-w-[85%] self-end rounded-lg bg-raised px-3 py-1.5" : ""}>
                    <p className={`text-[13px] whitespace-pre-wrap ${e.problem ? "text-lava" : "text-fg"}`}>{e.text}</p>
                    {e.detail && (
                      <div data-detail className="mt-1 text-[11px] text-fg3">
                        {e.detail}
                      </div>
                    )}
                  </div>
                ))}
                {working && (
                  <p data-working className="flex items-center gap-2 text-[12px] text-fg2">
                    <span className="size-1.5 animate-pulse rounded-full bg-sulfur" aria-hidden="true" />
                    {working}…
                  </p>
                )}
                <div ref={end} />
              </div>
            </div>
          )}
        </div>
      )}
      <div className={card}>
        <div className="flex items-end gap-1.5 p-1.5">
          <button type="button" aria-label="Chat history" title="Chats" disabled={!!working} onClick={() => setMenu((m) => !m)} className="grid size-8 flex-none place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg disabled:opacity-40">
            <History size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          {selection && !at && <span className="mb-1.5 max-w-[180px] flex-none truncate rounded bg-sulfur-soft px-1.5 py-0.5 text-[11px] text-sulfur-ink">{selection}</span>}
          <label htmlFor="ask" className="sr-only">
            Ask eyeoh
          </label>
          <textarea
            id="ask"
            ref={box}
            rows={1}
            value={draft}
            disabled={!canAsk}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setDraft(e.target.value)
              e.target.style.height = "auto"
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                ask(draft)
              } else if (e.key === "Escape") {
                setOpen(false)
                setMenu(false)
                box.current?.blur()
              }
            }}
            placeholder={canAsk ? placeholder : status}
            title={status}
            className="min-h-8 flex-1 resize-none bg-transparent py-1.5 text-[13px] text-fg outline-none placeholder:text-fg3 disabled:cursor-not-allowed"
          />
          {working ? (
            <button type="button" onClick={onStop} aria-label="Stop" className="grid size-8 flex-none place-items-center rounded-lg bg-raised text-fg hover:brightness-125">
              <Square size={10} fill="currentColor" strokeWidth={0} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" onClick={() => ask(draft)} disabled={!canAsk || !draft.trim()} aria-label="Send" title={status} className="grid size-8 flex-none place-items-center rounded-lg bg-primary text-on-primary hover:brightness-110 disabled:cursor-not-allowed disabled:bg-raised disabled:text-fg3">
              <ArrowUp size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>
        {suggestions.length > 0 && !working && canAsk && !draft.trim() && (
          <div role="group" aria-label="Suggestions" className="flex flex-wrap gap-1 px-2 pb-2">
            {suggestions.map((s) => (
              <button key={s.label} type="button" data-suggestion={s.label} title={s.request} onClick={() => ask(s.request)} className="flex h-6 items-center gap-1 rounded-full bg-raised px-2.5 text-[11.5px] text-fg2 hover:bg-sulfur-soft hover:text-sulfur-ink">
                <Sparkles size={11} strokeWidth={1.75} aria-hidden="true" className="text-sulfur-ink" />
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
