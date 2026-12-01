// The app: the chat on the left, the canvas of boards on the right, and the
// dock for whichever board is selected. See docs/design.md, "The interface".
import { useCallback, useEffect, useRef, useState } from "react"
import { plays, wordsRange } from "../shared/edit"
import type { AiStatus, EditResult, OpenedVideo } from "../shared/ipc"
import type { VideoIndex } from "../shared/media-index"
import { boardDurationMs, type VideoBoard } from "../shared/project"
import { CanvasView } from "./CanvasView"
import { Chat } from "./Chat"
import { Dock } from "./Dock"
import { formatBytes, formatDelta, formatTimecode } from "./format"
import type { CutPlayer } from "./player"
import { quote } from "./script"
import { applyTheme, savedTheme, type Theme } from "./theme"
import { TopBar, type ExportState } from "./TopBar"
import { selectedRange, stem, type Board, type Clock, type LogEntry, type WordSelection } from "./types"

export function App() {
  const bridge = window.eyeoh
  const [boards, setBoards] = useState<Board[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [selection, setSelection] = useState<WordSelection | null>(null)
  const [log, setLog] = useState<LogEntry[]>([])
  const [clock, setClock] = useState<Clock>({ ms: 0, sourceMs: 0, playing: false, durationMs: 0 })
  const [project, setProject] = useState<{ name: string; displayDir: string } | null>(null)
  const [ai, setAi] = useState<AiStatus | null>(null)
  const [theme, setTheme] = useState<Theme>(savedTheme)
  const [working, setWorking] = useState<{ boardId: string; step: string } | null>(null)
  const players = useRef(new Map<string, CutPlayer>())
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
        update(id, { index: r.index, sourceId: r.sourceId, cut: r.board, importing: undefined, error: undefined, importError: undefined })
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

  useEffect(() => {
    void bridge?.aiStatus().then(setAi, () => {})
  }, [bridge])

  // The AI's progress: what it's doing, and the board as it changes it.
  useEffect(() => {
    if (!bridge) return
    return bridge.onAiProgress(({ boardId, step, board }) => {
      if (step) setWorking((w) => (w && w.boardId === boardId ? { ...w, step } : w))
      if (board) setBoards((bs) => bs.map((b) => (b.cut?.id === boardId ? { ...b, cut: board } : b)))
    })
  }, [bridge])

  // Import and export progress.
  useEffect(() => {
    if (!bridge) return
    const stopImport = bridge.onImportProgress(({ path, progress }) => setBoards((bs) => bs.map((b) => (b.id === path && !b.index ? { ...b, importing: progress } : b))))
    const stopExport = bridge.onExportProgress(({ boardId, overall }) => setBoards((bs) => bs.map((b) => (b.cut?.id === boardId && b.exporting !== undefined ? { ...b, exporting: overall } : b))))
    return () => {
      stopImport()
      stopExport()
    }
  }, [bridge])

  // The clock follows the selected board's player.
  useEffect(() => {
    if (!selected) return
    let frame = 0
    let last = ""
    const tick = () => {
      const s = players.current.get(selected)?.state()
      if (s) {
        // A tenth of a second at a time while playing; exactly while paused,
        // when only a seek moves it.
        const key = s.playing ? `${Math.floor(s.boardMs / 100)} ${Math.floor(s.sourceMs / 100)} ${s.durationMs}` : `${s.boardMs} ${s.sourceMs} ${s.durationMs}`
        if (key !== last) {
          last = key
          setClock({ ms: s.boardMs, sourceMs: s.sourceMs, playing: s.playing, durationMs: s.durationMs })
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [selected])

  const pauseAll = () => players.current.forEach((p) => p.pause())

  const select = useCallback(
    (id: string) => {
      if (id !== selected) {
        pauseAll()
        setSelection(null)
      }
      setSelected(id)
    },
    [selected],
  )

  const toggle = useCallback(() => {
    const p = selected ? players.current.get(selected) : undefined
    if (!p) return
    if (p.state().playing) p.pause()
    else {
      pauseAll()
      p.play()
    }
  }, [selected])

  const seek = useCallback((ms: number) => (selected ? players.current.get(selected)?.seek(ms) : undefined), [selected])
  const seekSource = useCallback((ms: number) => (selected ? players.current.get(selected)?.seekSource(ms) : undefined), [selected])

  const sel = boards.find((b) => b.id === selected) ?? null

  // applied shows an edit, an undo or a redo on the board it changed.
  const applied = useCallback((r: EditResult) => {
    setBoards((bs) => bs.map((b) => (b.cut?.id === r.board.id ? { ...b, cut: r.board } : b)))
  }, [])

  // editWords cuts the selected words, or restores them.
  const editWords = useCallback(
    async (kind: "cut" | "restore") => {
      if (!bridge || !sel?.cut || !sel.index || !sel.sourceId || !selection || working) return
      const [from, to] = selectedRange(selection)
      const words = sel.index.words
      const { inMs, outMs } = wordsRange(words, from, to, sel.index.durationMs)
      const said = quote(words.slice(from, to + 1))
      const before = boardDurationMs(sel.cut)
      try {
        const r = await bridge.edit(sel.cut.id, { kind, source: sel.sourceId, inMs, outMs }, `${kind} “${said}”`)
        setSelection(null)
        if (!r.changed) return
        applied(r)
        const after = boardDurationMs(r.board)
        note({ who: "you", text: `${kind === "cut" ? "Cut" : "Restored"} “${said}”.`, detail: `${formatDelta(after - before)} · now ${formatTimecode(after).join("")}` })
      } catch (e) {
        note({ who: "eyeoh", text: `Couldn't ${kind} that.`, detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, selection, working, applied, note],
  )

  const setCaptions = useCallback(
    async (enabled: boolean) => {
      if (!bridge || !sel?.cut || working) return
      try {
        const r = await bridge.edit(sel.cut.id, { kind: "captions", enabled }, enabled ? "captions on" : "captions off")
        if (!r.changed) return
        applied(r)
        note({ who: "you", text: enabled ? "Turned captions on." : "Turned captions off." })
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't change the captions.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, working, applied, note],
  )

  // ask sends a request to the AI about the selected board, with the
  // selected words and the playhead. The board changes as the AI works; if
  // it fails or is stopped, the board goes back to how it was.
  const ask = useCallback(
    async (request: string) => {
      if (!bridge || !sel?.cut || working) return
      const before = sel.cut
      const range = selection ? selectedRange(selection) : null
      note({ who: "you", text: request })
      setWorking({ boardId: before.id, step: "reading the recording" })
      try {
        const r = await bridge.ask(before.id, request, { selection: range ? { first: range[0], last: range[1] } : null, playheadMs: clock.sourceMs })
        applied(r.result)
        setSelection(null)
        note({ who: "eyeoh", text: r.reply, detail: changes(before, r.result.board, r.costUsd) })
      } catch (e) {
        setBoards((bs) => bs.map((b) => (b.cut?.id === before.id ? { ...b, cut: before } : b)))
        const message = cleanError(e)
        note(message === "stopped" ? { who: "eyeoh", text: "Stopped. Nothing changed." } : { who: "eyeoh", text: "That didn't work.", detail: message, problem: true })
      } finally {
        setWorking(null)
      }
    },
    [bridge, sel, working, selection, clock.sourceMs, applied, note],
  )

  const stop = useCallback(() => {
    if (working) void bridge?.stopAsking(working.boardId)
  }, [bridge, working])

  const history = useCallback(
    async (which: "undo" | "redo") => {
      if (!bridge || working) return
      try {
        const r = await (which === "undo" ? bridge.undo() : bridge.redo())
        if (!r) return
        applied(r)
        setSelection(null)
        note({ who: "you", text: `${which === "undo" ? "Undid" : "Redid"} ${r.label}.`, detail: `now ${formatTimecode(boardDurationMs(r.board)).join("")}` })
      } catch (e) {
        note({ who: "eyeoh", text: `Couldn't ${which}.`, detail: cleanError(e), problem: true })
      }
    },
    [bridge, working, applied, note],
  )

  const exportBoard = useCallback(async () => {
    if (!bridge || !sel?.cut || sel.exporting !== undefined) return
    const { id, cut } = sel
    update(id, { exporting: 0 })
    try {
      const r = await bridge.exportBoard(cut.id)
      note({ who: "eyeoh", text: `Exported ${r.name}.`, detail: `${formatTimecode(r.durationMs).join("")} · ${cut.output.width}×${cut.output.height} · ${formatBytes(r.sizeBytes)}`, file: r.file })
    } catch (e) {
      note({ who: "eyeoh", text: `Couldn't export ${cut.name}.`, detail: cleanError(e), problem: true })
    } finally {
      update(id, { exporting: undefined })
    }
  }, [bridge, sel, update, note])

  // The keyboard, except while typing: space plays and pauses, ⌫ cuts or
  // restores the selected words, ⌘Z undoes, ⇧⌘Z redoes, esc lets go.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      if (e.code === "Space" && !mod) {
        e.preventDefault()
        if (!e.repeat) toggle()
      } else if (mod && (key === "z" || key === "y")) {
        e.preventDefault()
        void history(key === "y" || e.shiftKey ? "redo" : "undo")
      } else if ((e.key === "Backspace" || e.key === "Delete") && selection && sel?.cut && sel.index) {
        e.preventDefault()
        const [from, to] = selectedRange(selection)
        const clips = sel.cut.clips
        const anyKept = sel.index.words.slice(from, to + 1).some((w) => plays(clips, sel.sourceId ?? "", (w.startMs + w.endMs) / 2))
        void editWords(anyKept ? "cut" : "restore")
      } else if (e.key === "Escape") {
        setSelection(null)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [toggle, history, editWords, selection, sel])

  const registerPlayer = useCallback((id: string, p: CutPlayer | null) => {
    if (p) players.current.set(id, p)
    else players.current.delete(id)
  }, [])

  // A file the player can't open (ProRes, say) plays once its working copy is ready.
  const playbackError = useCallback(
    (id: string) => setBoards((bs) => bs.map((b) => (b.id === id && !b.index ? { ...b, error: "can't play this format; the working copy will" } : b))),
    [],
  )

  const onOpen = bridge ? () => void open() : undefined
  let exportState: ExportState = { why: "open a recording first" }
  if (sel && !sel.cut) exportState = { why: sel.importError || sel.error ? "this recording didn't import" : "still importing" }
  else if (sel?.cut && sel.cut.clips.length === 0) exportState = { why: "every part is cut" }
  else if (sel?.cut && sel.exporting !== undefined) exportState = { progress: sel.exporting }
  else if (sel?.cut && working?.boardId === sel.cut.id) exportState = { why: "the AI is working" }
  else if (sel?.cut) exportState = { ready: true }
  return (
    <div className="flex h-full flex-col">
      <TopBar
        title={project?.name ?? (sel ? stem(sel.video.name) : "eyeoh")}
        place={project ? `saved · ${project.displayDir}` : "not saved yet"}
        onOpen={onOpen}
        exportState={exportState}
        onExport={() => void exportBoard()}
        theme={theme}
        onTheme={(t) => {
          applyTheme(t)
          setTheme(t)
        }}
      />
      <div className="flex min-h-0 flex-1">
        <Chat
          log={log}
          selection={chip(sel, selection, clock.ms)}
          canAsk={!!ai?.ready && !!sel?.cut && !working}
          footer={!ai ? "" : !ai.ready ? (ai.why ?? "the AI isn't set up") : `${ai.model.replace(/^anthropic\//, "")} · OpenRouter`}
          working={working?.step ?? null}
          onAsk={(r) => void ask(r)}
          onStop={stop}
          onShowFile={bridge ? (f) => void bridge.showFile(f).catch(() => {}) : undefined}
        />
        <main className="flex min-w-0 flex-1 flex-col">
          <CanvasView boards={boards} selected={selected} onSelect={select} onOpen={onOpen} onPlayer={registerPlayer} onPlaybackError={playbackError} />
          {sel && (
            <Dock
              board={sel}
              clock={clock}
              selection={selection}
              undoKey={bridge?.platform === "darwin" ? "⌘Z" : "ctrl+Z"}
              onSelect={setSelection}
              onEdit={(kind) => void editWords(kind)}
              onCaptions={(on) => void setCaptions(on)}
              onToggle={toggle}
              onSeek={seek}
              onSeekSource={seekSource}
            />
          )}
        </main>
      </div>
    </div>
  )
}

// chip says what travels with a request: the selected words, or the board
// and the playhead.
function chip(sel: Board | null, selection: WordSelection | null, ms: number): string | null {
  if (!sel) return null
  if (selection && sel.index) {
    const [from, to] = selectedRange(selection)
    return `“${quote(sel.index.words.slice(from, to + 1), 6)}”`
  }
  return `${stem(sel.video.name)} @ ${formatTimecode(ms)[0]}`
}

// changes says what a request changed, in short: "−00:12.4 · +cc · $0.04".
function changes(before: VideoBoard, after: VideoBoard, costUsd: number | null): string {
  const parts: string[] = []
  const delta = boardDurationMs(after) - boardDurationMs(before)
  if (Math.abs(delta) >= 50) parts.push(formatDelta(delta))
  if (after.captions.enabled !== before.captions.enabled) parts.push(after.captions.enabled ? "+cc captions" : "−cc captions")
  if (after.audio.denoise !== before.audio.denoise) parts.push(after.audio.denoise ? "+denoise" : "−denoise")
  if (after.audio.loudnessLufs !== before.audio.loudnessLufs) parts.push(after.audio.loudnessLufs === null ? "loudness as recorded" : `${after.audio.loudnessLufs} LUFS`.replace("-", "−"))
  if (parts.length === 0) parts.push("no change")
  if (costUsd !== null) parts.push(costUsd < 0.01 ? "<$0.01" : `$${costUsd.toFixed(2)}`)
  return parts.join(" · ")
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
