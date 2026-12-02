import { Check, FolderOpen } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import type { Engine, Settings } from "../shared/ipc"

interface Props {
  load: () => Promise<Settings>
  onModel: (id: string) => Promise<Settings>
  onEngine: (e: Engine) => Promise<Settings>
  onClaudeModel: (m: string) => Promise<Settings>
  onKey: (key: string) => Promise<string | null> // a problem, or null when it's kept
  onProjectsDir: () => Promise<Settings>
  onShowProjectsDir: () => void
  onEditServices: () => void
  theme: "io" | "paper"
  onTheme: (t: "io" | "paper") => void
}

// SettingsPage: what the creator decides about jove itself, as jove keeps
// its settings: the AI (which model, the OpenRouter key), where new projects
// go, how it looks, and the services it can use.
// Claude Code's models, by the aliases it takes ("" is its own default).
const CLAUDE_MODELS = [
  { id: "", label: "Claude Code's default", about: "Whatever your Claude Code uses, as set there." },
  { id: "opus", label: "Opus", about: "The most capable: best for planning and making a whole production." },
  { id: "sonnet", label: "Sonnet", about: "Fast and able: good for most edits." },
  { id: "haiku", label: "Haiku", about: "The quickest, for small changes." },
]

export function SettingsPage({ load, onModel, onEngine, onClaudeModel, onKey, onProjectsDir, onShowProjectsDir, onEditServices, theme, onTheme }: Props) {
  const [s, setS] = useState<Settings | null>(null)
  const [other, setOther] = useState("")
  const [key, setKey] = useState("")
  const [keyNote, setKeyNote] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    void load().then(setS, () => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const run = (p: Promise<Settings>) => {
    setProblem(null)
    void p.then(setS, (e: unknown) => setProblem(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e)))
  }
  if (!s) return <div className="h-full bg-canvas" />
  const custom = !s.models.some((m) => m.id === s.model)
  return (
    <div data-settings className="h-full overflow-y-auto bg-canvas">
      <div className="mx-auto flex w-[min(720px,calc(100%-64px))] flex-col gap-8 py-10">
        <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-fg">Settings</h1>
        {problem && <p className="rounded-md bg-lava/10 px-3 py-2 text-[12px] text-lava">{problem}</p>}

        <Section title="AI" note="Who does jove's work. Either way it works with jove design's tools only, on the open project, and each task undoes in one step.">
          <div data-engines className="flex flex-col gap-1 p-2">
            {(
              [
                { id: "claude-code", label: "Claude Code", about: s.claude.path ? `Your own Claude Code, signed in with your Claude account, as jove's runners use it. Found at ${s.claude.path}.` : "Your own Claude Code, signed in with your Claude account. It isn't installed on this Mac yet: get it at claude.com/claude-code." },
                { id: "openrouter", label: "OpenRouter", about: "A model through your own OpenRouter key, paid as you go." },
              ] as const
            ).map((x) => (
              <button key={x.id} type="button" data-engine={x.id} aria-pressed={s.engine === x.id} onClick={() => run(onEngine(x.id))} className={`flex items-start gap-3 rounded-lg px-3 py-2.5 text-left ${s.engine === x.id ? "bg-sulfur-soft" : "hover:bg-raised"}`}>
                <span className={`mt-0.5 grid size-4 flex-none place-items-center rounded-full ring-1 ${s.engine === x.id ? "bg-sulfur ring-sulfur" : "ring-boardline"}`}>{s.engine === x.id && <Check size={10} strokeWidth={3} className="text-white" aria-hidden="true" />}</span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[13px] font-medium text-fg">{x.label}</span>
                  <span className="text-[12px] leading-[1.45] text-fg3">{x.about}</span>
                </span>
              </button>
            ))}
          </div>
        </Section>

        {s.engine === "claude-code" ? (
        <Section title="Claude Code's model">
          <div className="flex flex-col gap-1 p-2">
            {CLAUDE_MODELS.map((m) => (
              <button key={m.id || "default"} type="button" data-claude-model={m.id || "default"} aria-pressed={s.claude.model === m.id} onClick={() => run(onClaudeModel(m.id))} className={`flex items-start gap-3 rounded-lg px-3 py-2.5 text-left ${s.claude.model === m.id ? "bg-sulfur-soft" : "hover:bg-raised"}`}>
                <span className={`mt-0.5 grid size-4 flex-none place-items-center rounded-full ring-1 ${s.claude.model === m.id ? "bg-sulfur ring-sulfur" : "ring-boardline"}`}>{s.claude.model === m.id && <Check size={10} strokeWidth={3} className="text-white" aria-hidden="true" />}</span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[13px] font-medium text-fg">{m.label}</span>
                  <span className="text-[12px] leading-[1.45] text-fg3">{m.about}</span>
                </span>
              </button>
            ))}
          </div>
        </Section>
        ) : (
        <Section title="OpenRouter" note="A model through your own OpenRouter key.">
          <div className="flex flex-col gap-1 p-2">
            {s.models.map((m) => (
              <button key={m.id} type="button" data-model={m.id} aria-pressed={s.model === m.id} onClick={() => run(onModel(m.id))} className={`flex items-start gap-3 rounded-lg px-3 py-2.5 text-left ${s.model === m.id ? "bg-sulfur-soft" : "hover:bg-raised"}`}>
                <span className={`mt-0.5 grid size-4 flex-none place-items-center rounded-full ring-1 ${s.model === m.id ? "bg-sulfur ring-sulfur" : "ring-boardline"}`}>{s.model === m.id && <Check size={10} strokeWidth={3} className="text-white" aria-hidden="true" />}</span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[13px] font-medium text-fg">{m.label}</span>
                  <span className="text-[12px] leading-[1.45] text-fg3">{m.about}</span>
                </span>
              </button>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (other.trim()) run(onModel(other.trim()))
              }}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 ${custom ? "bg-sulfur-soft" : ""}`}
            >
              <span className="text-[12.5px] text-fg2">Another model</span>
              <input data-model-other value={other} onChange={(e) => setOther(e.target.value)} placeholder={custom ? s.model : "an OpenRouter id, like openai/gpt-5"} className="h-8 min-w-0 flex-1 rounded-md bg-raised px-2.5 text-[12px] text-fg outline-none placeholder:text-fg3" />
              <button type="submit" disabled={!other.trim()} className="h-8 rounded-md px-3 text-[12px] text-fg2 hover:bg-raised hover:text-fg disabled:opacity-40">
                Use
              </button>
            </form>
          </div>
          <Row label="OpenRouter key" detail={s.keyFromEnv ? "From the environment (.env), while developing" : s.keySet ? "Kept, encrypted, on this Mac" : "Not set: the AI can't work without it"}>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!key.trim()) return
                void onKey(key.trim()).then((p) => {
                  setKeyNote(p ?? "Saved.")
                  if (!p) {
                    setKey("")
                    void load().then(setS)
                  }
                })
              }}
              className="flex items-center gap-1.5"
            >
              <input aria-label="OpenRouter key" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder={s.keySet ? "Replace it: sk-or-…" : "sk-or-…"} className="h-8 w-[200px] rounded-md bg-raised px-2.5 text-[12px] text-fg outline-none placeholder:text-fg3" />
              <button type="submit" disabled={!key.trim()} className="h-8 rounded-md btn-primary px-3 text-[12px] font-medium hover:brightness-110 disabled:opacity-50">
                Save
              </button>
            </form>
          </Row>
          {keyNote && <p className={`px-4 pb-3 text-[11.5px] ${keyNote === "Saved." ? "text-fg3" : "text-lava"}`}>{keyNote}</p>}
        </Section>
        )}

        <Section title="Projects">
          <Row label="New projects go in" detail={s.projectsDir}>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={onShowProjectsDir} className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] text-fg2 hover:bg-raised hover:text-fg">
                <FolderOpen size={13} strokeWidth={1.75} aria-hidden="true" />
                Show
              </button>
              <button type="button" data-projects-dir onClick={() => run(onProjectsDir())} className="h-8 rounded-md border border-line px-3 text-[12px] text-fg hover:bg-raised">
                Change…
              </button>
            </div>
          </Row>
        </Section>

        <Section title="Appearance">
          <Row label="Theme">
            <div role="group" aria-label="Theme" className="flex rounded-md bg-raised p-0.5 text-[12px]">
              {(["paper", "io"] as const).map((t) => (
                <button key={t} type="button" aria-pressed={theme === t} onClick={() => onTheme(t)} className={`h-7 rounded px-3 ${theme === t ? "bg-panel text-fg shadow-[0_1px_2px_rgb(0_0_0/0.08)]" : "text-fg3 hover:text-fg2"}`}>
                  {t === "paper" ? "Light" : "Dark"}
                </button>
              ))}
            </div>
          </Row>
        </Section>

        <Section title="Services" note="Services (MCP servers) give jove more it can do: stock footage, voiceovers, music, generated pictures.">
          <Row label={s.services.count === 1 ? "1 connected" : `${s.services.count} connected`} detail={s.services.config}>
            <button type="button" onClick={onEditServices} className="h-8 rounded-md border border-line px-3 text-[12px] text-fg hover:bg-raised">
              Edit
            </button>
          </Row>
        </Section>
      </div>
    </div>
  )
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-[13px] font-medium text-fg">{title}</h2>
        {note && <p className="text-[12px] text-fg3">{note}</p>}
      </div>
      <div className="flex flex-col divide-y divide-line rounded-xl bg-panel elev-card">{children}</div>
    </section>
  )
}

function Row({ label, detail, children }: { label: string; detail?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[13px] text-fg">{label}</span>
        {detail && <span className="truncate text-[12px] text-fg3">{detail}</span>}
      </div>
      {children}
    </div>
  )
}
