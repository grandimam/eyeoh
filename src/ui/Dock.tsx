import { Captions, Pause, Play, SkipBack, SkipForward, X } from "lucide-react"
import { useEffect, useMemo, useRef, type MouseEvent as ReactMouseEvent } from "react"
import { clipStarts, plays } from "../shared/edit"
import type { VideoIndex, Word } from "../shared/media-index"
import type { Clip } from "../shared/project"
import type { FirstPassItem } from "../shared/first-pass"
import { FirstPassStrip } from "./FirstPass"
import { SoundButton, type SoundChange } from "./SoundPanel"
import { LayerChips } from "./LayerChips"
import type { LayerOp } from "../shared/ipc"
import { formatBytes, formatTimecode } from "./format"
import { indexAt, paragraphs } from "./script"
import { selectedRange, type Board, type Clock, type WordSelection } from "./types"

interface DockProps {
  board: Board
  clock: Clock
  selection: WordSelection | null
  undoKey: string // "⌘Z" or "ctrl+Z"
  onSelect: (s: WordSelection | null) => void
  onEdit: (kind: "cut" | "restore") => void
  onCaptions: (on: boolean) => void
  onFraming: (mode: "fill" | "fit") => void
  onRemoveZoom: (id: string) => void
  onToggle: () => void
  onSeek: (boardMs: number) => void
  onSeekSource: (sourceMs: number) => void
  onSound?: (change: SoundChange) => void // volume, music, fades
  onLayer?: (op: LayerOp) => void // what's drawn over it, by hand
  images: Array<{ path: string; url: string }>
  audioFiles: string[]
  // What eyeoh did to this recording on its own, until dismissed.
  pass?: { items: FirstPassItem[]; onToggle: (item: FirstPassItem) => void; onDismiss: () => void }
}

// The dock: the selected board's clock and transport on the left; on the
// right its shots and script once it's imported, its details until then.
export function Dock({ board, clock, selection, undoKey, onSelect, onEdit, onCaptions, onFraming, onRemoveZoom, onToggle, onSeek, onSeekSource, pass, onSound, audioFiles, onLayer, images }: DockProps) {
  const [time, tenths] = formatTimecode(clock.ms)
  const info = board.info
  const index = board.index
  const clips = board.cut?.clips ?? null
  const source = board.sourceId ?? ""
  const shot = index ? indexAt(index.shots, clock.sourceMs) : -1
  const total = clock.durationMs || info?.durationMs || 0
  const shortened = info && clips && clock.durationMs < info.durationMs - 50
  const words = index?.transcript === "done" ? index.words : []
  const cut = board.cut
  const reshaped = !!(cut && info && Math.abs(cut.output.width / cut.output.height - info.width / info.height) > 0.01)
  return (
    <section aria-label={board.video.name} className="flex h-[262px] flex-none border-t border-line bg-panel">
      <div className="flex w-[200px] flex-none flex-col gap-1 border-r border-line p-[18px]">
        <div aria-label={`At ${time}${tenths}`} className="t-tc text-[26px] leading-[1.1] font-light">
          {time}
          <span className="text-fg3">{tenths}</span>
        </div>
        <div className="t-tc text-[11px] text-fg3">
          of {total > 0 ? formatTimecode(total).join("") : "…"}
          {shortened && <span className="text-lava"> · was {formatTimecode(info.durationMs)[0]}</span>}
        </div>
        <div className="mt-3.5 flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Previous shot"
            disabled={!index || shot <= 0}
            onClick={() => index && shot > 0 && onSeekSource(index.shots[shot - 1]!.startMs)}
            className="grid size-[30px] place-items-center rounded-md text-fg2 hover:text-fg disabled:opacity-40"
          >
            <SkipBack size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button type="button" aria-label={clock.playing ? "Pause" : "Play"} onClick={onToggle} className="grid size-[38px] place-items-center rounded-full bg-fg text-chrome hover:brightness-95">
            {clock.playing ? <Pause size={14} fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Play size={14} fill="currentColor" strokeWidth={0} aria-hidden="true" className="ml-0.5" />}
          </button>
          <button
            type="button"
            aria-label="Next shot"
            disabled={!index || shot < 0 || shot >= index.shots.length - 1}
            onClick={() => index && shot >= 0 && shot < index.shots.length - 1 && onSeekSource(index.shots[shot + 1]!.startMs)}
            className="grid size-[30px] place-items-center rounded-md text-fg2 hover:text-fg disabled:opacity-40"
          >
            <SkipForward size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Captions"
            aria-pressed={!!board.cut?.captions.enabled}
            disabled={!board.cut || words.length === 0}
            title={words.length === 0 ? "Captions need a transcript" : board.cut?.captions.enabled ? "Turn captions off" : "Turn captions on"}
            onClick={() => board.cut && onCaptions(!board.cut.captions.enabled)}
            className={`ml-1.5 grid size-[30px] place-items-center rounded-md disabled:opacity-40 ${board.cut?.captions.enabled ? "bg-sulfur-soft text-sulfur-ink" : "text-fg2 hover:text-fg"}`}
          >
            <Captions size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
          {board.cut && onSound && <SoundButton cut={board.cut} audioFiles={audioFiles} onChange={onSound} />}
        </div>
        {reshaped && cut && (
          <div role="group" aria-label="Framing" className="mt-3 flex w-fit rounded-md bg-raised p-0.5 text-[11px]">
            {(["fill", "fit"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={cut.framing.mode === m} onClick={() => onFraming(m)} className={`h-5 rounded px-2 ${cut.framing.mode === m ? "bg-panel text-fg" : "text-fg3 hover:text-fg2"}`}>
                {m}
              </button>
            ))}
          </div>
        )}
        <div className="mt-auto flex flex-col gap-0.5 text-[11px] text-fg3">
          {reshaped && cut?.framing.mode === "fill" && <span>drag the video to move the crop</span>}
          <span>space plays and pauses</span>
          {words.length > 0 && <span>⌫ cuts · {undoKey} undoes</span>}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 px-[22px] pt-4 pb-3">
        {index ? (
          <>
            {pass && board.cut && <FirstPassStrip items={pass.items} cut={board.cut} source={source} onToggle={pass.onToggle} onDismiss={pass.onDismiss} />}
            {selection && words.length > 0 ? (
              <SelectionBar words={words} clips={clips} source={source} selection={selection} onEdit={onEdit} onClear={() => onSelect(null)} />
            ) : (
              <div className="truncate text-[11px] leading-5 text-fg3" title={board.video.path}>
                {info && `${info.width}×${info.height} · ${info.fps} fps · ${info.videoCodec} · `}
                {index.loudnessLufs !== null && `${index.loudnessLufs.toFixed(0).replace("-", "−")} LUFS · `}
                {info && `${formatBytes(info.sizeBytes)} · `}
                {board.video.path}
              </div>
            )}
            <Filmstrip index={index} clips={clips} source={source} current={shot} onSeekSource={onSeekSource} />
            {cut && cut.zooms.length > 0 && (
              <div role="list" aria-label="Zooms" className="flex flex-none flex-wrap gap-1.5 text-[11px]">
                {cut.zooms.map((z) => (
                  <div role="listitem" key={z.id} data-zoom={z.id} className="flex h-6 items-center rounded-md bg-raised text-fg2">
                    <button type="button" onClick={() => onSeek(z.atMs)} className="h-full pr-1 pl-2 hover:text-fg" title="Play from this zoom">
                      zoom {formatTimecode(z.atMs)[0]} · {z.scale}×
                    </button>
                    <button type="button" aria-label={`Remove the zoom at ${formatTimecode(z.atMs)[0]}`} onClick={() => onRemoveZoom(z.id)} className="grid h-full place-items-center pr-1.5 pl-0.5 text-fg3 hover:text-lava">
                      <X size={12} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {cut && onLayer && <LayerChips cut={cut} images={images} onSeek={onSeek} onLayer={onLayer} />}
            {cut && new Set(cut.clips.map((c) => c.source)).size > 1 && <p data-several className="text-[11px] text-fg3">This cut plays {new Set(cut.clips.map((c) => c.source)).size} recordings; the script below is {board.video.name}'s.</p>}
            <Script index={index} clips={clips} source={source} clock={clock} selection={selection} onSelect={onSelect} onSeek={onSeek} onSeekSource={onSeekSource} />
          </>
        ) : (
          <Details board={board} />
        )}
      </div>
    </section>
  )
}

interface SelectionBarProps {
  words: Word[]
  clips: Clip[] | null
  source: string
  selection: WordSelection
  onEdit: (kind: "cut" | "restore") => void
  onClear: () => void
}

// SelectionBar says what's selected and offers what ⌫ does to it: cut, or
// restore when every selected word is already cut.
function SelectionBar({ words, clips, source, selection, onEdit, onClear }: SelectionBarProps) {
  const [from, to] = selectedRange(selection)
  const picked = words.slice(from, to + 1)
  const cut = picked.filter((w) => clips && !plays(clips, source, mid(w))).length
  const kept = picked.length - cut
  const action = "flex h-5 items-center rounded px-1.5 text-[11px]"
  return (
    <div role="toolbar" aria-label="Selected words" data-selection={`${from}-${to}`} className="flex items-center gap-2 text-[11px] leading-5 text-fg2">
      <span>
        {picked.length} {picked.length === 1 ? "word" : "words"}
        {cut > 0 && kept > 0 && <span className="text-fg3"> · {cut} already cut</span>}
      </span>
      {kept > 0 ? (
        <button type="button" onClick={() => onEdit("cut")} className={`${action} bg-sulfur-soft text-sulfur-ink hover:brightness-125`}>
          cut ⌫
        </button>
      ) : (
        <button type="button" onClick={() => onEdit("restore")} className={`${action} bg-raised text-fg hover:brightness-125`}>
          restore ⌫
        </button>
      )}
      {kept > 0 && cut > 0 && (
        <button type="button" onClick={() => onEdit("restore")} className={`${action} text-fg2 hover:text-fg`}>
          restore
        </button>
      )}
      <button type="button" onClick={onClear} className={`${action} text-fg3 hover:text-fg2`}>
        esc
      </button>
    </div>
  )
}

function Filmstrip({ index, clips, source, current, onSeekSource }: { index: VideoIndex; clips: Clip[] | null; source: string; current: number; onSeekSource: (ms: number) => void }) {
  return (
    <div role="list" aria-label="Shots" className="flex flex-none gap-1 overflow-x-auto pb-0.5">
      {index.shots.map((s, i) => {
        const cut = clips !== null && !clips.some((c) => c.source === source && c.inMs < s.endMs && c.outMs > s.startMs)
        return (
          <div role="listitem" key={s.startMs}>
            <button
              type="button"
              data-shot
              data-cut={cut ? "" : undefined}
              aria-label={`Shot ${i + 1}, at ${formatTimecode(s.startMs)[0]}${cut ? ", cut" : ""}`}
              aria-current={i === current ? "true" : undefined}
              onClick={() => onSeekSource(s.startMs)}
              className={`block overflow-hidden rounded-[3px] ${i === current ? "outline-[1.5px] outline-offset-1 outline-sulfur outline-solid" : cut ? "opacity-30 grayscale" : "opacity-80 hover:opacity-100"}`}
            >
              <img src={s.frame} alt="" className="block h-10 w-auto" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

interface ScriptProps {
  index: VideoIndex
  clips: Clip[] | null
  source: string
  clock: Clock
  selection: WordSelection | null
  onSelect: (s: WordSelection | null) => void
  onSeek: (boardMs: number) => void
  onSeekSource: (sourceMs: number) => void
}

// The script is the timeline: the transcript, a paragraph per shot and long
// pause. Click a word to play from it; drag across words, shift-click or
// double-click to select them; ⌫ cuts what's selected. Cut words stay, struck
// through in lava, so they can be selected and restored.
function Script({ index, clips, source, clock, selection, onSelect, onSeek, onSeekSource }: ScriptProps) {
  const ps = useMemo(() => paragraphs(index.words, index.shots), [index])
  const kept = useMemo(() => index.words.map((w) => !clips || plays(clips, source, mid(w))), [index, clips, source])
  const starts = useMemo(() => clipStarts(clips ?? []), [clips])
  const word = indexAt(index.words, clock.sourceMs)
  const currentPara = ps.findIndex((p) => p.words.some((w) => w.i === word))
  const currentRef = useRef<HTMLDivElement | null>(null)
  const drag = useRef<{ anchor: number; moved: boolean } | null>(null)
  const range = selection ? selectedRange(selection) : null
  const isSelected = (i: number) => range !== null && i >= range[0] && i <= range[1]

  useEffect(() => {
    if (clock.playing) currentRef.current?.scrollIntoView({ block: "nearest" })
  }, [currentPara, clock.playing])

  // A press that didn't become a drag plays from the word.
  useEffect(() => {
    const up = () => {
      const d = drag.current
      drag.current = null
      if (d && !d.moved) {
        onSelect(null)
        onSeekSource(index.words[d.anchor]!.startMs)
      }
    }
    window.addEventListener("mouseup", up)
    return () => window.removeEventListener("mouseup", up)
  }, [index, onSelect, onSeekSource])

  if (index.transcript !== "done" || ps.length === 0) {
    const why = index.transcript === "no-audio" ? "no audio, so no transcript" : index.transcript === "done" ? "no speech found" : (index.transcriptNote ?? "no transcript")
    return (
      <p data-transcript={index.transcript} className="text-[11px] text-fg3">
        transcript · {why}
      </p>
    )
  }

  const wordAt = (t: EventTarget | null): number | null => {
    const el = t instanceof Element ? t.closest<HTMLElement>("[data-word]") : null
    return el ? Number(el.dataset.word) : null
  }
  const onMouseDown = (e: ReactMouseEvent) => {
    if (e.button !== 0) return
    const i = wordAt(e.target)
    if (i === null) return
    e.preventDefault()
    if (e.shiftKey) {
      onSelect({ anchor: selection?.anchor ?? (word >= 0 ? word : i), focus: i })
      return
    }
    drag.current = { anchor: i, moved: false }
  }
  const onMouseOver = (e: ReactMouseEvent) => {
    const d = drag.current
    const i = wordAt(e.target)
    if (!d || i === null) return
    if (i !== d.anchor) d.moved = true
    if (d.moved) onSelect({ anchor: d.anchor, focus: i })
  }
  const onDoubleClick = (e: ReactMouseEvent) => {
    const i = wordAt(e.target)
    if (i !== null) onSelect({ anchor: i, focus: i })
  }

  return (
    <div data-transcript="done" className="min-h-0 flex-1 overflow-y-auto select-none" onMouseDown={onMouseDown} onMouseOver={onMouseOver} onDoubleClick={onDoubleClick}>
      <div className="grid max-w-[820px] grid-cols-[48px_1fr] gap-x-3.5 gap-y-1.5 text-[14px] leading-[1.65]">
        {ps.map((p, pi) => {
          const first = p.words.find((w) => kept[w.i])
          const at = first ? boardTime(starts, clips, first) : null
          return (
            <div key={p.startMs} ref={pi === currentPara ? currentRef : undefined} className="contents">
              {at === null ? (
                <span className="t-label self-start pt-1.5 !text-lava">cut</span>
              ) : (
                <button type="button" onClick={() => onSeek(at)} aria-label={`Play from ${formatTimecode(at)[0]}`} className={`t-tc self-start pt-1 text-left text-[11px] ${pi === currentPara ? "text-sulfur-ink" : "text-fg3 hover:text-fg2"}`}>
                  {formatTimecode(at)[0]}
                </button>
              )}
              <p className={pi === currentPara ? "text-fg" : "text-fg2"}>
                {p.words.map((w, k) => {
                  const sel = isSelected(w.i)
                  return (
                    <span key={w.i}>
                      {k > 0 && <span className={sel && isSelected(w.i - 1) ? "bg-sulfur-soft" : undefined}> </span>}
                      <span
                        data-word={w.i}
                        data-cut={kept[w.i] ? undefined : ""}
                        className={[
                          "cursor-text rounded-[2px]",
                          kept[w.i] ? "" : "text-fg3 line-through decoration-lava decoration-[1.5px]",
                          sel ? "bg-sulfur-soft" : "",
                          w.i === word && kept[w.i] ? "shadow-[inset_0_-2px_0_var(--color-sulfur)]" : "",
                        ].join(" ")}
                      >
                        {w.text}
                      </span>
                    </span>
                  )
                })}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Details({ board }: { board: Board }) {
  const info = board.info
  return (
    <>
      <dl className="grid max-w-[680px] grid-cols-[110px_1fr] gap-x-4 gap-y-1.5 text-[12px]">
        <dt className="text-fg3">size</dt>
        <dd data-probe="size">{info ? `${info.width}×${info.height}` : "…"}</dd>
        <dt className="text-fg3">frame rate</dt>
        <dd>{info ? `${info.fps} fps` : "…"}</dd>
        <dt className="text-fg3">video</dt>
        <dd>{info ? info.videoCodec : "…"}</dd>
        <dt className="text-fg3">audio</dt>
        <dd>{info ? (info.hasAudio ? "yes" : "none") : "…"}</dd>
        <dt className="text-fg3">file</dt>
        <dd className="truncate" title={board.video.path}>
          {info ? `${formatBytes(info.sizeBytes)} · ` : ""}
          {board.video.path}
        </dd>
      </dl>
      <p className={`mt-3 text-[11px] ${board.importError ? "text-lava" : "text-fg3"}`}>
        {board.importing ? `importing · ${board.importing.step} · ${Math.round(board.importing.overall * 100)}%` : board.importError ? `not imported · ${board.importError}` : "transcript · not imported yet"}
      </p>
    </>
  )
}

// mid is the middle of a word: a word is cut if its middle is.
function mid(w: { startMs: number; endMs: number }): number {
  return (w.startMs + w.endMs) / 2
}

// boardTime is where a kept word starts in the cut.
function boardTime(starts: number[], clips: Clip[] | null, w: Word): number {
  if (!clips) return w.startMs
  const i = clips.findIndex((c) => mid(w) >= c.inMs && mid(w) < c.outMs)
  return i < 0 ? 0 : starts[i]! + Math.max(0, w.startMs - clips[i]!.inMs)
}
