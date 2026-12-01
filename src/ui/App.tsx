// The app: the chat on the left, the canvas of boards on the right, and the
// dock for whichever board is selected. See docs/design.md, "The interface".
import { useCallback, useEffect, useRef, useState } from "react"
import type { ImportedVideo, OpenedVideo } from "../shared/ipc"
import type { VideoIndex } from "../shared/media-index"
import { CanvasView } from "./CanvasView"
import { Chat } from "./Chat"
import { Dock } from "./Dock"
import { formatTimecode } from "./format"
import { TopBar } from "./TopBar"
import { stem, type Board, type Clock, type LogEntry } from "./types"

export function App() {
  const bridge = window.eyeoh
  const [boards, setBoards] = useState<Board[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [log, setLog] = useState<LogEntry[]>([])
  const [clock, setClock] = useState<Clock>({ ms: 0, playing: false })
  const [project, setProject] = useState<ImportedVideo["project"] | null>(null)
  const videos = useRef(new Map<string, HTMLVideoElement>())
  const known = useRef(new Set<string>())
  const nextLogId = useRef(1)

  const note = useCallback((entry: Omit<LogEntry, "id">) => {
    setLog((l) => [...l, { ...entry, id: nextLogId.current++ }])
  }, [])

  const update = useCallback((id: string, change: Partial<Board>) => {
    setBoards((bs) => bs.map((b) => (b.id === id ? { ...b, ...change } : b)))
  }, [])

  // bringIn imports a probed video into the project: working copy,
  // transcript, shots, silences, loudness.
  const bringIn = useCallback(
    async (id: string, video: OpenedVideo) => {
      if (!bridge) return
      update(id, { importing: { step: "proxy", overall: 0 } })
      try {
        const r = await bridge.importVideo(video.path)
        setProject(r.project)
        update(id, { index: r.index, importing: undefined, error: undefined, importError: undefined })
        note({ who: "eyeoh", text: `Imported ${video.name}.`, detail: summary(r.index) })
        if (r.index.transcript === "unavailable") note({ who: "eyeoh", text: "No transcript for it yet.", detail: r.index.transcriptNote })
      } catch (e) {
        const message = cleanError(e)
        update(id, { importing: undefined, importError: message })
        note({ who: "eyeoh", text: `Couldn't import ${video.name}.`, detail: message, problem: true })
      }
    },
    [bridge, note, update],
  )

  // add puts a video on the canvas, selects it, reads its details and
  // imports it. A file that's already there is only selected.
  const add = useCallback(
    async (video: OpenedVideo) => {
      const id = video.path
      setSelected(id)
      if (known.current.has(id)) return
      known.current.add(id)
      setBoards((bs) => [...bs, { id, video }])
      if (!bridge) return
      try {
        const info = await bridge.probe(video.path)
        update(id, { info })
        note({
          who: "eyeoh",
          text: `Opened ${video.name}.`,
          detail: `${formatTimecode(info.durationMs)[0]} · ${info.width}×${info.height} · ${info.videoCodec}${info.hasAudio ? "" : " · no audio"}`,
        })
      } catch (e) {
        const message = cleanError(e)
        update(id, { error: message })
        note({ who: "eyeoh", text: `Couldn't read ${video.name}.`, detail: message, problem: true })
        return
      }
      void bringIn(id, video)
    },
    [bridge, note, update, bringIn],
  )

  const open = useCallback(async () => {
    const video = await bridge?.openVideo()
    if (video) void add(video)
  }, [bridge, add])

  // Videos the main process opened on its own: the command line, Open With,
  // the self-check. add ignores repeats, so a double run is harmless.
  useEffect(() => {
    if (!bridge) return
    void bridge.takeOpened().then((vs) => vs.forEach((v) => void add(v)))
    return bridge.onVideoOpened((v) => void add(v))
  }, [bridge, add])

  // Import progress, for boards still importing.
  useEffect(() => {
    if (!bridge) return
    return bridge.onImportProgress(({ path, progress }) => setBoards((bs) => bs.map((b) => (b.id === path && !b.index ? { ...b, importing: progress } : b))))
  }, [bridge])

  // The clock follows the selected board's video, a tenth of a second at a time.
  useEffect(() => {
    if (!selected) return
    let frame = 0
    let last = ""
    const tick = () => {
      const v = videos.current.get(selected)
      if (v) {
        const ms = Math.round(v.currentTime * 1000)
        const playing = !v.paused && !v.ended
        const key = `${Math.floor(ms / 100)}${playing}`
        if (key !== last) {
          last = key
          setClock({ ms, playing })
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [selected])

  const pauseAll = () => videos.current.forEach((v) => v.pause())

  const select = useCallback(
    (id: string) => {
      if (id !== selected) pauseAll()
      setSelected(id)
    },
    [selected],
  )

  const toggle = useCallback(() => {
    const v = selected ? videos.current.get(selected) : undefined
    if (!v) return
    if (v.paused || v.ended) {
      pauseAll()
      void v.play().catch(() => {})
    } else {
      v.pause()
    }
  }, [selected])

  const seek = useCallback(
    (ms: number) => {
      const v = selected ? videos.current.get(selected) : undefined
      if (v) v.currentTime = ms / 1000
    },
    [selected],
  )

  // Space plays and pauses, except while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [toggle])

  const registerVideo = useCallback((id: string, el: HTMLVideoElement | null) => {
    if (el) videos.current.set(id, el)
    else videos.current.delete(id)
  }, [])

  // A file the player can't open (ProRes, say) plays once its working copy is ready.
  const playbackError = useCallback(
    (id: string) => setBoards((bs) => bs.map((b) => (b.id === id && !b.index ? { ...b, error: "can't play this format; the working copy will" } : b))),
    [],
  )

  const sel = boards.find((b) => b.id === selected) ?? null
  const onOpen = bridge ? () => void open() : undefined
  return (
    <div className="flex h-full flex-col">
      <TopBar title={project?.name ?? (sel ? stem(sel.video.name) : "eyeoh")} place={project ? `saved · ${project.displayDir}` : "not saved yet"} onOpen={onOpen} />
      <div className="flex min-h-0 flex-1">
        <Chat log={log} selection={sel ? `${stem(sel.video.name)} @ ${formatTimecode(clock.ms)[0]}` : null} />
        <main className="flex min-w-0 flex-1 flex-col">
          <CanvasView boards={boards} selected={selected} onSelect={select} onOpen={onOpen} onVideo={registerVideo} onPlaybackError={playbackError} />
          {sel && <Dock board={sel} clock={clock} onToggle={toggle} onSeek={seek} />}
        </main>
      </div>
    </div>
  )
}

// summary is an import's result in a line: "4 shots · 212 words · −16 LUFS".
function summary(index: VideoIndex): string {
  const parts = [`${index.shots.length} ${index.shots.length === 1 ? "shot" : "shots"}`]
  if (index.transcript === "done") parts.push(`${index.words.length} ${index.words.length === 1 ? "word" : "words"}`)
  if (index.transcript === "no-audio") parts.push("no audio")
  if (index.loudnessLufs !== null) parts.push(`${index.loudnessLufs.toFixed(0).replace("-", "−")} LUFS`)
  return parts.join(" · ")
}

// cleanError drops Electron's "Error invoking remote method …" wrapper.
function cleanError(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
}
