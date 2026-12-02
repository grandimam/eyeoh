import { ArrowUp, Check, ChevronDown, CircleDot, Folder, History, KeyRound, Sparkles, LayoutGrid, Minus, Square, SquarePen, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { AgentQuestion, PlanItem, RecentProject } from "../shared/ipc"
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
  project: { name: string; path: string; dir: string } | null // the folder it works in, as an identifier
  recent: RecentProject[] // to switch to
  onOpenRecent?: (dir: string) => void
  onOpenFolder?: () => void
  onNewProject?: () => void
  onAllProjects?: () => void // back to the projects page
  onRewind?: (task: string, step: number, label: string) => void // back to after a step (-1: before the task)
  files: string[] // the folder's files, for @mentions
  recipes: Array<{ name: string; description: string }> // for /name
  canAsk: boolean
  placeholder: string
  status: string // the model, or why it can't be asked
  working: string | null // what the AI is doing, while it works
  run: { plan: PlanItem[]; steps: string[]; question: AgentQuestion | null } | null // the agent's task, as it goes
  onAsk: (request: string) => void
  onAnswer: (id: string, answer: string) => void // to a question the agent asked
  needsKey?: boolean // no OpenRouter key yet: the box asks for one
  onSetKey?: (key: string) => Promise<string | null> // a problem, or null when it's kept
  onStop: () => void
}

// AskBar: the AI, always in one place at the bottom of the canvas, and
// nothing but the box: the chats, the project it works in, what you type.
// It knows what's selected. ⌘K or / focuses it. The chat shows only when
// there's something to show: a request and its answer, or a chat picked
// from the history; not on a click in the box. The open chat unfolds above it while you ask and the
// AI works, and folds away on esc or a click elsewhere; the history icon
// lists the chats.
export function AskBar({ chats, chat, onChat, onNewChat, onRemoveChat, project, recent, onOpenRecent, onOpenFolder, onNewProject, onAllProjects, onRewind, files, recipes, canAsk, placeholder, status, working, run, onAsk, onAnswer, onStop, needsKey, onSetKey }: Props) {
  const [key, setKey] = useState("")
  const [keyProblem, setKeyProblem] = useState<string | null>(null)
  const [savingKey, setSavingKey] = useState(false)
  const [draft, setDraft] = useState("")
  const [open, setOpen] = useState(false)
  // Folded to a small pill when not in use, so it hides little of the
  // canvas; the key form opens only when asked for.
  const [active, setActive] = useState(false)
  const [keyOpen, setKeyOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const [projects, setProjects] = useState(false) // the project chooser
  // @mentions: the file names that match what's typed after an @.
  const [mention, setMention] = useState<{ query: string; at: number; pick: number } | null>(null)
  // /recipes: while the box holds only "/" and a name being typed.
  const [cmdPick, setCmdPick] = useState(0)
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
      setProjects(false)
      if (!working) setOpen(false)
      if (!working && !box.current?.value.trim()) {
        setActive(false)
        setKeyOpen(false)
      }
    }
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const typing = t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setActive(true)
        box.current?.focus()
      } else if (e.key === "/" && !typing) {
        e.preventDefault()
        setActive(true)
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
  const expanded = active || open || menu || projects || !!working || !!draft.trim() || !!question || keyOpen
  // Opened, the box takes the typing.
  useEffect(() => {
    if (active) box.current?.focus()
  }, [active])
  const matches = mention ? files.filter((f) => f.toLowerCase().includes(mention.query.toLowerCase())).slice(0, 8) : []
  const cmd = /^\/([a-z0-9-]*)$/i.exec(draft)
  const cmds = cmd ? recipes.filter((r) => r.name.startsWith(cmd[1]!.toLowerCase())) : []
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
    <div ref={root} data-askbar data-folded={expanded ? undefined : ""} className="pointer-events-none absolute bottom-4 left-1/2 z-30 w-[min(600px,calc(100%-120px))] -translate-x-1/2 [&>*]:pointer-events-auto">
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
            <div data-thread data-blaze={working ? "" : undefined} className={`flex flex-col ${working ? "blaze max-h-[min(520px,46vh)]" : "max-h-[min(380px,40vh)] overflow-hidden"} ${card}`}>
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
                {log.length === 0 && !working && <p className="text-[12px] text-fg3">Nothing in this chat yet.</p>}
                {log.map((e) => (
                  <div key={e.id} data-entry={e.who} className={e.who === "you" ? "max-w-[85%] self-end rounded-lg bg-raised px-3 py-1.5" : ""}>
                    <p className={`text-[13px] whitespace-pre-wrap ${e.problem ? "text-lava" : "text-fg"}`}>{e.text}</p>
                    {e.plan && <Plan items={e.plan} />}
                    {e.steps && (
                      <details className="mt-1.5 text-[11.5px] text-fg3">
                        <summary className="cursor-default select-none hover:text-fg2">{e.steps.length === 1 ? "1 action" : `${e.steps.length} actions`}</summary>
                        <ul className="mt-1 flex flex-col gap-0.5 pl-3">
                          {e.task && onRewind && (
                            <li className="group/step flex items-center gap-2">
                              <span className="text-fg3 italic">before this task</span>
                              <RewindButton step={-1} label="before this task" disabled={!!working} onClick={() => onRewind(e.task!, -1, "before this task")} />
                            </li>
                          )}
                          {e.steps.map((st, i) => (
                            <li key={i} className="group/step flex items-center gap-2">
                              <span>{st}</span>
                              {e.task && onRewind && <RewindButton step={i} label={st} disabled={!!working} onClick={() => onRewind(e.task!, i, st)} />}
                            </li>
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
      {projects && (
        <div role="menu" aria-label="Projects" className={`absolute bottom-[calc(100%+8px)] left-0 z-10 flex w-[300px] flex-col p-1 ${card}`}>
          {recent.map((p) => (
            <button
              key={p.dir}
              type="button"
              role="menuitem"
              data-project-item={p.dir}
              onClick={() => {
                setProjects(false)
                if (p.dir !== project?.dir) onOpenRecent?.(p.dir)
              }}
              className="flex h-9 items-center gap-2 rounded-md px-2 text-left hover:bg-raised"
            >
              <Check size={12} strokeWidth={2.25} aria-hidden="true" className={`flex-none ${p.dir === project?.dir ? "text-sulfur-ink" : "invisible"}`} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[12px] text-fg">{p.name}</span>
                <span className="truncate text-[10.5px] text-fg3">{p.displayDir}</span>
              </span>
            </button>
          ))}
          <div className={recent.length > 0 ? "mt-1 border-t border-line pt-1" : ""}>
            {onOpenFolder && (
              <button type="button" role="menuitem" onClick={() => (setProjects(false), onOpenFolder())} className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-fg2 hover:bg-raised hover:text-fg">
                <Folder size={13} strokeWidth={1.75} aria-hidden="true" />
                Open a folder…
              </button>
            )}
            {onNewProject && (
              <button type="button" role="menuitem" onClick={() => (setProjects(false), onNewProject())} className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-fg2 hover:bg-raised hover:text-fg">
                <SquarePen size={13} strokeWidth={1.75} aria-hidden="true" />
                New project…
              </button>
            )}
          </div>
          <div className="mt-1 border-t border-line pt-1">
            {onAllProjects && (
              <button type="button" role="menuitem" data-all-projects onClick={() => (setProjects(false), onAllProjects())} className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-fg2 hover:bg-raised hover:text-fg">
                <LayoutGrid size={13} strokeWidth={1.75} aria-hidden="true" />
                All projects
              </button>
            )}
          </div>
        </div>
      )}
      {cmds.length > 0 && (
        <div role="listbox" aria-label="Recipes" className={`absolute right-0 bottom-[calc(100%+8px)] left-0 z-10 flex max-h-[300px] flex-col overflow-y-auto p-1 ${card}`}>
          {cmds.map((r, i) => (
            <button
              key={r.name}
              type="button"
              role="option"
              aria-selected={i === cmdPick % cmds.length}
              data-recipe={r.name}
              onMouseDown={(e) => {
                e.preventDefault()
                setDraft(`/${r.name} `)
                box.current?.focus()
              }}
              className={`flex h-8 items-center gap-3 rounded-md px-2 text-left ${i === cmdPick % cmds.length ? "bg-raised" : ""}`}
            >
              <span className="flex-none text-[12px] text-fg">/{r.name}</span>
              <span className="truncate text-[11.5px] text-fg3">{r.description}</span>
            </button>
          ))}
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
      {needsKey && onSetKey && keyOpen && (
        <form
          data-key-form
          className={`mb-2 flex flex-col gap-2 p-3 ${card}`}
          onSubmit={(e) => {
            e.preventDefault()
            if (!key.trim() || savingKey) return
            setSavingKey(true)
            void onSetKey(key.trim()).then((problem) => {
              setSavingKey(false)
              setKeyProblem(problem)
              if (!problem) {
                setKey("")
                setKeyOpen(false)
              }
            })
          }}
        >
          <p className="text-[12px] text-fg">io's AI runs on your OpenRouter key: paste it once and it's kept, encrypted, on this Mac.</p>
          <div className="flex gap-1.5">
            <input aria-label="OpenRouter key" type="password" autoComplete="off" spellCheck={false} placeholder="sk-or-…" value={key} onChange={(e) => setKey(e.target.value)} className="h-8 min-w-0 flex-1 rounded-md bg-raised px-2.5 text-[12px] text-fg outline-none" />
            <button type="submit" disabled={!key.trim() || savingKey} className="h-8 rounded-md bg-primary px-3 text-[12px] font-medium text-on-primary hover:brightness-110 disabled:opacity-50">
              {savingKey ? "Checking…" : "Save"}
            </button>
          </div>
          {keyProblem ? <p className="text-[11.5px] text-lava">{keyProblem}</p> : <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer" className="w-fit text-[11.5px] text-fg3 underline decoration-fg3/40 hover:text-fg2">Get a key at openrouter.ai/keys</a>}
        </form>
      )}
      {/* Folded: a small pill that opens the bar (⌘K or / too). */}
      {!expanded && (
        <button
          type="button"
          data-ask-pill
          onClick={() => {
            if (needsKey) setKeyOpen(true)
            setActive(true)
          }}
          className="pointer-events-auto mx-auto flex h-9 max-w-full items-center gap-2 rounded-full border border-line bg-panel px-3.5 text-[12.5px] text-fg2 shadow-[0_4px_16px_rgb(0_0_0/0.10)] hover:text-fg"
        >
          {needsKey ? <KeyRound size={13} strokeWidth={1.9} aria-hidden="true" className="flex-none text-sulfur-ink" /> : <Sparkles size={13} strokeWidth={1.9} aria-hidden="true" className="flex-none text-fg3" />}
          <span className="truncate">{needsKey ? "Connect the AI to ask io" : canAsk ? placeholder : status || placeholder}</span>
          {!needsKey && <kbd className="flex-none font-sans text-[10.5px] text-fg3">⌘K</kbd>}
        </button>
      )}
      {/* While it works, the chat blazes: the open chat, or else the bar. */}
      <div data-blaze={working && !open ? "" : undefined} className={`${card} ${working && !open ? "blaze" : ""} ${expanded ? "" : "hidden"}`}>
        <div className="flex items-end gap-1.5 p-1.5">
          <button type="button" aria-label="Chat history" title="Chats" disabled={!!working} onClick={() => setMenu((m) => !m)} className="grid size-8 flex-none place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg disabled:opacity-40">
            <History size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          {project && (
            <button type="button" data-project aria-haspopup="menu" aria-expanded={projects} title={`${project.path} · click for another project`} onClick={() => (setProjects((p) => !p), setMenu(false))} className="mb-1 h-6 max-w-[160px] flex-none truncate rounded-md px-1.5 text-[11.5px] text-fg3 hover:bg-raised hover:text-fg2">
              {project.name}
            </button>
          )}
          <label htmlFor="ask" className="sr-only">
            Ask io
          </label>
          <textarea
            id="ask"
            ref={box}
            rows={1}
            value={draft}
            disabled={!canAsk && !question}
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
              if (cmds.length > 0 && !e.nativeEvent.isComposing) {
                const exact = cmds.find((r) => r.name === cmd![1]!.toLowerCase())
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault()
                  setCmdPick((p) => (p + (e.key === "ArrowDown" ? 1 : cmds.length - 1)) % cmds.length)
                  return
                }
                if (e.key === "Tab" || (e.key === "Enter" && !exact)) {
                  e.preventDefault()
                  setDraft(`/${cmds[cmdPick % cmds.length]!.name} `)
                  setCmdPick(0)
                  return
                }
              }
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
                if (!draft.trim()) setActive(false)
                box.current?.blur()
              }
            }}
            placeholder={question ? "Answer io…" : canAsk ? placeholder : status}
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
      </div>
    </div>
  )
}

// RewindButton: go back to a step of a task, as Claude Code's checkpoints.
// It shows when the step is hovered.
function RewindButton({ step, label, disabled, onClick }: { step: number; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" data-rewind={step} disabled={disabled} aria-label={step < 0 ? "Go back to before this task" : `Go back to after: ${label}`} onClick={onClick} className="invisible flex-none rounded px-1 text-[11px] text-fg3 group-hover/step:visible hover:text-fg hover:underline disabled:hidden">
      Back to here
    </button>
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
