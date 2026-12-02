import { ArrowRight, Check, ChevronRight, Clapperboard, Plus, Sparkles, Upload } from "lucide-react"
import { useState, type ReactNode } from "react"
import { ChannelMark, StatusIcon } from "@/components/icons"
import { Orbits, Reveal } from "@/components/motion"
import { Crumb, PageHeader } from "@/components/PageHeader"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { KIND_LABELS } from "@/lib/pieces"
import type { Channel, RecentProject } from "../../shared/ipc"

interface Props {
  user: string
  channels: Channel[]
  recent: RecentProject[]
  aiReady: boolean
  onNewVideo: () => void
  onOpen: (dir: string) => void
  onChannel: (id: string) => void
  onSettings: () => void
  onDrop: (paths: string[]) => void // recordings dropped on the page: a project for them
}

// HomePage: jove's Home, for creative work: the date and a welcome, then a
// setup checklist until there's a project; once there is, what's waiting
// for you (pieces in review, anywhere) and a card per channel with its
// pieces at a glance. Recordings dropped here get a project of their own.
export function HomePage({ user, channels, recent, aiReady, onNewVideo, onOpen, onChannel, onSettings, onDrop }: Props) {
  const [dropping, setDropping] = useState(false)
  const reviewing = recent.flatMap((p) => (p.reviewing ?? []).map((x) => ({ ...x, project: p })))
  const pathOf = (f: File) => window.eyeoh?.pathForFile(f) ?? ""
  return (
    <div
      data-home
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        setDropping(false)
        const files = [...e.dataTransfer.files]
        if (files.length === 0) return
        e.preventDefault()
        onDrop(files.map(pathOf))
      }}
    >
      <PageHeader
        actions={
          <Button size="sm" className="h-7" data-home-new onClick={onNewVideo}>
            <Plus /> New video
          </Button>
        }
      >
        <Crumb>Home</Crumb>
      </PageHeader>

      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="relative mx-auto grid w-full max-w-4xl gap-10 px-6 pt-12 pb-10">
          <Orbits className="top-[-210px] right-[-200px] hidden size-[560px] md:block" />
          <header className="relative">
            <Reveal>
              <p className="text-[13px] font-medium text-primary">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
            </Reveal>
            <Reveal delay={60}>
              <h1 className="mt-2 text-[clamp(1.75rem,3.2vw,2.4rem)] leading-[1.08] font-semibold tracking-[-0.035em]">
                {recent.length > 0 ? "Welcome back" : "Welcome"}
                <span className="text-muted-foreground">, {user}</span>
              </h1>
            </Reveal>
            <Reveal delay={120}>
              <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-pretty text-muted-foreground">Bring your recordings and say what you're making. jove plans the pieces and makes them; you change anything.</p>
            </Reveal>
          </header>

          <div className="relative grid gap-8">
            {recent.length === 0 ? (
              <Reveal delay={180}>
                <GetStarted
                  steps={[
                    { done: aiReady, icon: Sparkles, title: "Set up the AI", detail: "Your OpenRouter key, kept on this Mac.", action: { label: "Open Settings", onClick: onSettings } },
                    { done: false, icon: Clapperboard, title: "Start a video", detail: "A project for one video and everything made from it.", action: { label: "New video", onClick: onNewVideo }, always: true },
                    { done: false, icon: Upload, title: "Bring your recordings", detail: "Drop them anywhere here: they get a project of their own.", action: { label: "New video", onClick: onNewVideo } },
                  ]}
                />
              </Reveal>
            ) : (
              <>
                {reviewing.length > 0 && (
                  <section className="grid gap-3" data-home-review>
                    <h2 className="text-[13px] font-semibold">
                      Waiting for you <span className="font-normal text-muted-foreground">· in review</span>
                    </h2>
                    <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
                      {reviewing.slice(0, 8).map((x) => (
                        <button key={`${x.project.dir}#${x.number}`} type="button" onClick={() => onOpen(x.project.dir)} className="flex h-10 w-full items-center gap-3 border-b px-4 text-left text-[13px] last:border-b-0 hover:bg-accent/50">
                          <StatusIcon status="review" />
                          <span className="w-10 shrink-0 text-muted-foreground tabular-nums">#{x.number}</span>
                          <span className="min-w-0 flex-1 truncate font-medium">{x.title}</span>
                          <span className="hidden text-xs text-muted-foreground sm:inline">{KIND_LABELS[x.kind]}</span>
                          <span className="max-w-[30%] truncate text-xs text-muted-foreground"># {x.project.name}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                <section className="grid gap-3">
                  <h2 className="text-[13px] font-semibold">Your channels</h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {channels.map((c, i) => {
                      const mine = recent.filter((p) => (p.channel ?? channels[0]?.id) === c.id)
                      const sum = (k: "planned" | "making" | "review" | "done") => mine.reduce((t, p) => t + (p.pieces?.[k] ?? 0), 0)
                      return (
                        <Reveal key={c.id} delay={180 + i * 60}>
                          <button type="button" data-channel-card={c.id} onClick={() => onChannel(c.id)} className="group/card flex w-full flex-col rounded-xl border bg-card p-4 text-left shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-foreground/15 hover:shadow-md">
                            <div className="flex items-center gap-2.5">
                              <ChannelMark name={c.name} className="size-7 rounded-md text-xs" />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[13px] font-medium">{c.name}</div>
                                <div className="truncate text-xs text-muted-foreground">{mine.length === 1 ? "1 project" : `${mine.length} projects`}</div>
                              </div>
                              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover/card:translate-x-0.5" />
                            </div>
                            <dl className="mt-4 grid grid-cols-3 gap-2">
                              <Stat label="Done" value={sum("done")} />
                              <Stat label="In review" value={sum("review")} />
                              <Stat label="Making" value={sum("making")} live={sum("making") > 0} />
                            </dl>
                            <div className="mt-4 flex items-center gap-2 border-t pt-3 text-xs text-muted-foreground">
                              <span className="truncate">{mine.length > 0 ? mine.slice(0, 3).map((p) => `# ${p.name}`).join("  ") : "No projects yet"}</span>
                            </div>
                          </button>
                        </Reveal>
                      )
                    })}
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      </div>
      {dropping && (
        <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-primary/5">
          <span className="rounded-lg bg-card px-4 py-2 text-[13px] shadow-md">Drop recordings for a new video</span>
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, live }: { label: string; value: ReactNode; live?: boolean }) {
  return (
    <div className="min-w-0">
      <dd className="flex items-center gap-1.5 text-xl font-semibold tracking-[-0.02em] tabular-nums">
        {value}
        {live && <span className="size-1.5 animate-pulse rounded-full bg-running" />}
      </dd>
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
    </div>
  )
}

interface SetupStep {
  done: boolean
  icon: typeof Sparkles
  title: string
  detail: string
  action: { label: string; onClick: () => void }
  always?: boolean
}

// GetStarted is jove's setup checklist: progress at the top, and the next
// step standing out with the one button that matters.
function GetStarted({ steps }: { steps: SetupStep[] }) {
  const done = steps.filter((s) => s.done).length
  const next = steps.findIndex((s) => !s.done)
  return (
    <section data-start className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex items-center gap-4 border-b px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold">Get started</h2>
          <p className="text-xs text-muted-foreground">Three steps to your first piece made.</p>
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {done} of {steps.length}
        </span>
        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
      </div>
      <ol className="divide-y">
        {steps.map((s, i) => {
          const state = s.done ? "done" : i === next ? "next" : "later"
          const Icon = state === "done" ? Check : s.icon
          return (
            <li key={s.title} className={cn("relative flex items-center gap-4 px-5 py-4", state === "next" && "bg-primary/[0.035]")}>
              {state === "next" && <span className="absolute inset-y-0 left-0 w-0.5 bg-primary" />}
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", state === "done" && "bg-done/12 text-done", state === "next" && "bg-primary text-primary-foreground shadow-sm shadow-primary/30", state === "later" && "bg-muted text-muted-foreground")}>
                <Icon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className={cn("text-[13px] font-medium", state === "done" && "text-muted-foreground line-through", state === "later" && "text-muted-foreground")}>
                  <span className="mr-1.5 text-muted-foreground tabular-nums">{i + 1}.</span>
                  {s.title}
                </div>
                <div className="text-xs text-muted-foreground">{s.detail}</div>
              </div>
              {(state === "next" || (state === "later" && s.always)) && (
                <Button size="sm" variant={state === "next" ? "default" : "ghost"} onClick={s.action.onClick}>
                  {s.action.label}
                  {state === "next" && <ArrowRight />}
                </Button>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
