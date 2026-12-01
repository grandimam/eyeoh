import { ArrowUp, Check, ChevronDown, CircleDot, Folder, History, Minus, Sparkles, Square, SquarePen, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { AgentQuestion, PlanItem } from "../shared/ipc"
import type { Suggestion } from "./suggestions"
import type { LogEntry } from "./types"

// A chat: one conversation with the AI, as in Claude.
export interface ChatSession {
  id: string
  title: string
  log: LogEntry[] // what was asked and answered
  updatedAt: number
}

interface Props {
  chats: ChatSession[]
  chat: string // the open one
  onChat: (id: string) => void
  onNewChat: () => void
  onRemoveChat: (id: string) => void
  project: { name: string; path: string } | null // the folder it works in, as an identifier
  files: string[] // the folder's files, for @mentions
  selection: string | null // what travels with a request, shown at the bottom
  suggestions: Suggestion[]
  canAsk: boolean
  placeholder: string
  status: string // the model, or why it can't be asked
  working: string | null // what the AI is doing, while it works
  run: { plan: PlanItem[]; steps: string[]; question: AgentQuestion | null } | null // the agent's task, as it goes
  onAsk: (request: string) => void
  onAnswer: (id: string, answer: string) => void // to a question the agent asked
  onStop: () => void
}

// AskBar: the AI, always in one place at the bottom of the canvas. It knows
// what's selected, and offers what it could do with that, one click each.
// ⌘K or / focuses it. The open chat unfolds above it while you ask and the
// AI works, and folds away on esc or a click elsewhere; the history icon
// lists the chats.
export function AskBar({ chats, chat, onChat, onNewChat, onRemoveChat, project, files, selection, suggestions, canAsk, placeholder, status, working, run, onAsk, onAnswer, onStop }: Props) {
  const [draft, setDraft] = useState("")
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  // @mentions: the file names that match what's typed after an @.
  const [mention, setMention] = useState<{ query: string; at: number; pick: number } | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const box = useRef<HTMLTextAreaElement | null>(null)
  const end = useRef<HTMLDivElement | null>(null)
  const current = chats.find((c) => c.id === chat)
  const log = current?.log ?? []

  // It unfolds while the AI works, and stays open to show the answer.
  useEffect(() => {
    if (working) setOpen(true)
  }, [working])

  // The newest at the bottom, in sight: an answer, a step, a question.
  useEffect(() => {
    // Braces: scrollIntoView returns a promise now.
    void end.current?.scrollIntoView({ block: "end" })
  }, [log.length, working, open, run?.steps.length, run?.plan, run?.question])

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

  const question = run?.question ?? null
  const matches = mention ? files.filter((f) => f.toLowerCase().includes(mention.query.toLowerCase())).slice(0, 8) : []
  // insert puts @path in place of what's being typed after the @ (quoted if
  // it has a space).
  const insert = (file: string) => {
    if (!mention) return
    const token = /\s/.test(file) ? `@"${file}" ` : `@${file} `
    const next = draft.slice(0, mention.at) + token + draft.slice(mention.at + 1 + mention.query.length)
    setDraft(next)
    setMention(null)
    requestAnimationFrame(() => {
      const caret = mention.at + token.length
      box.current?.focus()
      box.current?.setSelectionRange(caret, caret)
    })
  }
  const watchMention = (text: string, caret: number) => {
    const m = /(^|\s)@([^\s@"]*)$/.exec(text.slice(0, caret))
    setMention(m && files.length > 0 ? { query: m[2]!, at: caret - m[2]!.length - 1, pick: 0 } : null)
  }
  const ask = (text: string) => {
    if (!text.trim()) return
    // While the agent waits on a question, what's typed is the answer.
    if (question) {
      onAnswer(question.id, text.trim())
      setDraft("")
      return
    }
    if (!canAsk || working) return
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
    <div ref={root} data-askbar className="absolute bottom-4 left-1/2 z-30 w-[min(600px,calc(100%-120px))] -translate-x-1/2">
      {(menu || open) && (
        <div className="absolute right-0 bottom-[calc(100%+8px)] left-0 flex flex-col gap-2">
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
            <div data-thread className={`flex flex-col overflow-hidden ${working ? "max-h-[min(520px,46vh)]" : "max-h-[min(380px,40vh)]"} ${card}`}>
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
                    {e.plan && <Plan items={e.plan} />}
                    {e.steps && (
                      <details className="mt-1.5 text-[11.5px] text-fg3">
                        <summary className="cursor-default select-none hover:text-fg2">{e.steps.length === 1 ? "1 action" : `${e.steps.length} actions`}</summary>
                        <ul className="mt-1 flex flex-col gap-0.5 pl-3">
                          {e.steps.map((st, i) => (
                            <li key={i}>{st}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {e.detail && (
                      <div data-detail className="mt-1 text-[11px] text-fg3">
                        {e.detail}
                      </div>
                    )}
                  </div>
                ))}
                {working && (
                  <div data-run className="flex flex-col gap-2">
                    {run && run.plan.length > 0 && <Plan items={run.plan} live />}
                    {run && run.steps.length > 0 && (
                      <ul data-steps className="flex flex-col gap-0.5 text-[11.5px] text-fg3">
                        {run.steps.slice(-5).map((st, i, all) => (
                          <li key={`${run.steps.length - all.length + i}`} className={i === all.length - 1 ? "text-fg2" : ""}>
                            {st}
                          </li>
                        ))}
                      </ul>
                    )}
                    {question ? (
                      <div data-question className="flex flex-col gap-2 rounded-lg bg-sulfur-soft px-3 py-2.5">
                        <p className="text-[13px] text-fg">{question.text}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {question.options.map((o) => (
                            <button key={o} type="button" data-option={o} onClick={() => onAnswer(question.id, o)} className="h-7 rounded-md bg-panel px-2.5 text-[12px] text-fg ring-1 ring-line hover:ring-sulfur">
                              {o}
                            </button>
                          ))}
                          <span className="self-center text-[11px] text-fg3">or type an answer below</span>
                        </div>
                      </div>
                    ) : (
                      <p data-working className="flex items-center gap-2 text-[12px] text-fg2">
                        <span className="size-1.5 animate-pulse rounded-full bg-sulfur" aria-hidden="true" />
                        {working}…
                      </p>
                    )}
                  </div>
                )}
                <div ref={end} />
              </div>
            </div>
          )}
        </div>
      )}
      {mention && matches.length > 0 && (
        <div role="listbox" aria-label="Files" className={`absolute right-0 bottom-[calc(100%+8px)] left-0 z-10 flex max-h-[260px] flex-col overflow-y-auto p-1 ${card}`}>
          {matches.map((f, i) => (
            <button
              key={f}
              type="button"
              role="option"
              aria-selected={i === mention.pick}
              data-mention={f}
              onMouseDown={(e) => {
                e.preventDefault()
                insert(f)
              }}
              className={`flex h-7 items-center gap-2 rounded-md px-2 text-left text-[12px] ${i === mention.pick ? "bg-raised text-fg" : "text-fg2"}`}
            >
              <span className="text-fg3">@</span>
              <span className="truncate">{f}</span>
            </button>
          ))}
        </div>
      )}
      <div className={card}>
        <div className="flex items-end gap-1.5 p-1.5">
          <button type="button" aria-label="Chat history" title="Chats" disabled={!!working} onClick={() => setMenu((m) => !m)} className="grid size-8 flex-none place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg disabled:opacity-40">
            <History size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          {project && (
            <span data-project title={project.path} className="mb-1.5 flex max-w-[160px] flex-none items-center gap-1 truncate px-1 py-0.5 text-[11px] text-fg3">
              <Folder size={11} strokeWidth={1.75} aria-hidden="true" className="flex-none" />
              <span className="truncate">{project.name}</span>
            </span>
          )}
          {selection && <span className="mb-1.5 max-w-[180px] flex-none truncate rounded bg-sulfur-soft px-1.5 py-0.5 text-[11px] text-sulfur-ink">{selection}</span>}
          <label htmlFor="ask" className="sr-only">
            Ask eyeoh
          </label>
          <textarea
            id="ask"
            ref={box}
            rows={1}
            value={draft}
            disabled={!canAsk && !question}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setDraft(e.target.value)
              watchMention(e.target.value, e.target.selectionStart ?? e.target.value.length)
              e.target.style.height = "auto"
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`
            }}
            // A file dragged from the Files drawer: mentioned where it's dropped.
            onDragOver={(e) => e.dataTransfer.types.includes("text/plain") && e.preventDefault()}
            onDrop={(e) => {
              const text = e.dataTransfer.getData("text/plain")
              if (!text.startsWith("@")) return
              e.preventDefault()
              const file = text.slice(1)
              const token = /\s/.test(file) ? `@"${file}" ` : `@${file} `
              setDraft((d) => (d && !d.endsWith(" ") ? `${d} ${token}` : `${d}${token}`))
              box.current?.focus()
            }}
            onKeyDown={(e) => {
              if (mention && matches.length > 0) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault()
                  const n = matches.length
                  setMention({ ...mention, pick: (mention.pick + (e.key === "ArrowDown" ? 1 : n - 1)) % n })
                  return
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault()
                  insert(matches[mention.pick]!)
                  return
                }
                if (e.key === "Escape") {
                  e.preventDefault()
                  setMention(null)
                  return
                }
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                ask(draft)
              } else if (e.key === "Escape") {
                setOpen(false)
                setMenu(false)
                box.current?.blur()
              }
            }}
            placeholder={question ? "Answer eyeoh…" : canAsk ? placeholder : status}
            title={status}
            className="min-h-8 flex-1 resize-none bg-transparent py-1.5 text-[13px] text-fg outline-none placeholder:text-fg3 disabled:cursor-not-allowed"
          />
          {working && !(question && draft.trim()) ? (
            <button type="button" onClick={onStop} aria-label="Stop" className="grid size-8 flex-none place-items-center rounded-lg bg-raised text-fg hover:brightness-125">
              <Square size={10} fill="currentColor" strokeWidth={0} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" onClick={() => ask(draft)} disabled={(!canAsk && !question) || !draft.trim()} aria-label="Send" title={status} className="grid size-8 flex-none place-items-center rounded-lg bg-primary text-on-primary hover:brightness-110 disabled:cursor-not-allowed disabled:bg-raised disabled:text-fg3">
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

// Plan: the agent's checklist for a task, as it goes or as it left it.
function Plan({ items, live }: { items: PlanItem[]; live?: boolean }) {
  return (
    <ol data-plan className="mt-1.5 flex flex-col gap-1">
      {items.map((it, i) => (
        <li key={i} data-status={it.status} className={`flex items-start gap-2 text-[12px] ${it.status === "done" ? "text-fg3" : it.status === "doing" ? "text-fg" : "text-fg2"}`}>
          <span className={`mt-px grid size-3.5 flex-none place-items-center rounded-[3px] ${it.status === "done" ? "bg-sulfur text-white" : it.status === "doing" && live ? "text-sulfur-ink" : "ring-1 ring-boardline"}`}>
            {it.status === "done" ? <Check size={10} strokeWidth={2.75} aria-hidden="true" /> : it.status === "doing" && live ? <CircleDot size={12} strokeWidth={2} aria-hidden="true" className="animate-pulse" /> : null}
          </span>
          <span className={it.status === "done" ? "line-through decoration-fg3/40" : ""}>{it.text}</span>
        </li>
      ))}
    </ol>
  )
}
