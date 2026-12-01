import { Pause, Play, SkipBack, SkipForward } from "lucide-react"
import { useEffect, useMemo, useRef } from "react"
import type { VideoIndex } from "../shared/media-index"
import { formatBytes, formatTimecode } from "./format"
import { indexAt, paragraphs } from "./script"
import type { Board, Clock } from "./types"

interface DockProps {
  board: Board
  clock: Clock
  onToggle: () => void
  onSeek: (ms: number) => void
}

// The dock: the selected board's clock and transport on the left; on the
// right its shots and script once it's imported, its details until then.
export function Dock({ board, clock, onToggle, onSeek }: DockProps) {
  const [time, tenths] = formatTimecode(clock.ms)
  const info = board.info
  const index = board.index
  const shot = index ? indexAt(index.shots, clock.ms) : -1
  return (
    <section aria-label={board.video.name} className="flex h-[262px] flex-none border-t border-line bg-panel">
      <div className="flex w-[200px] flex-none flex-col gap-1 border-r border-line p-[18px]">
        <div aria-label={`At ${time}${tenths}`} className="font-mono text-[30px] leading-[1.1] font-medium tracking-[-0.03em] tabular-nums">
          {time}
          <span className="text-fg3">{tenths}</span>
        </div>
        <div className="font-mono text-[11px] text-fg3">of {info ? formatTimecode(info.durationMs).join("") : "…"}</div>
        <div className="mt-3.5 flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Previous shot"
            disabled={!index || shot <= 0}
            onClick={() => index && shot > 0 && onSeek(index.shots[shot - 1]!.startMs)}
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
            onClick={() => index && shot >= 0 && shot < index.shots.length - 1 && onSeek(index.shots[shot + 1]!.startMs)}
            className="grid size-[30px] place-items-center rounded-md text-fg2 hover:text-fg disabled:opacity-40"
          >
            <SkipForward size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <div className="mt-auto font-mono text-[11px] text-fg3">space plays and pauses</div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 px-[22px] pt-4 pb-3">
        {index ? (
          <>
            <div className="truncate font-mono text-[11px] text-fg3" title={board.video.path}>
              {info && `${info.width}×${info.height} · ${info.fps} fps · ${info.videoCodec} · `}
              {index.loudnessLufs !== null && `${index.loudnessLufs.toFixed(0).replace("-", "−")} LUFS · `}
              {info && `${formatBytes(info.sizeBytes)} · `}
              {board.video.path}
            </div>
            <Filmstrip index={index} current={shot} onSeek={onSeek} />
            <Script index={index} ms={clock.ms} playing={clock.playing} onSeek={onSeek} />
          </>
        ) : (
          <Details board={board} />
        )}
      </div>
    </section>
  )
}

function Filmstrip({ index, current, onSeek }: { index: VideoIndex; current: number; onSeek: (ms: number) => void }) {
  return (
    <div role="list" aria-label="Shots" className="flex flex-none gap-1 overflow-x-auto pb-0.5">
      {index.shots.map((s, i) => (
        <div role="listitem" key={s.startMs}>
          <button
            type="button"
            data-shot
            aria-label={`Shot ${i + 1}, at ${formatTimecode(s.startMs)[0]}`}
            aria-current={i === current ? "true" : undefined}
            onClick={() => onSeek(s.startMs)}
            className={`block overflow-hidden rounded-[3px] ${i === current ? "outline-[1.5px] outline-offset-1 outline-sulfur outline-solid" : "opacity-80 hover:opacity-100"}`}
          >
            <img src={s.frame} alt="" className="block h-10 w-auto" />
          </button>
        </div>
      ))}
    </div>
  )
}

function Script({ index, ms, playing, onSeek }: { index: VideoIndex; ms: number; playing: boolean; onSeek: (ms: number) => void }) {
  const ps = useMemo(() => paragraphs(index.words, index.shots), [index])
  const word = indexAt(index.words, ms)
  const currentPara = ps.findIndex((p) => p.words.some((w) => w.i === word))
  const currentRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (playing) currentRef.current?.scrollIntoView({ block: "nearest" })
  }, [currentPara, playing])

  if (index.transcript !== "done" || ps.length === 0) {
    const why = index.transcript === "no-audio" ? "no audio, so no transcript" : index.transcript === "done" ? "no speech found" : (index.transcriptNote ?? "no transcript")
    return (
      <p data-transcript={index.transcript} className="font-mono text-[11px] text-fg3">
        transcript · {why}
      </p>
    )
  }
  return (
    <div data-transcript="done" className="min-h-0 flex-1 overflow-y-auto">
      <div className="grid max-w-[820px] grid-cols-[48px_1fr] gap-x-3.5 gap-y-1.5 text-[15px] leading-[1.7]">
        {ps.map((p, pi) => (
          <div key={p.startMs} ref={pi === currentPara ? currentRef : undefined} className="contents">
            <button type="button" onClick={() => onSeek(p.startMs)} aria-label={`Play from ${formatTimecode(p.startMs)[0]}`} className={`self-start pt-1 text-left font-mono text-[11px] ${pi === currentPara ? "text-sulfur" : "text-fg3 hover:text-fg2"}`}>
              {formatTimecode(p.startMs)[0]}
            </button>
            <p className={pi === currentPara ? "text-fg" : "text-fg2"}>
              {p.words.map((w, k) => (
                <span key={w.i}>
                  {k > 0 && " "}
                  <span className={w.i === word ? "shadow-[inset_0_-2px_0_var(--color-sulfur)]" : undefined}>{w.text}</span>
                </span>
              ))}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

function Details({ board }: { board: Board }) {
  const info = board.info
  return (
    <>
      <dl className="grid max-w-[680px] grid-cols-[110px_1fr] gap-x-4 gap-y-1.5 font-mono text-[12px]">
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
      <p className={`mt-3 font-mono text-[11px] ${board.importError ? "text-lava" : "text-fg3"}`}>
        {board.importing ? `importing · ${board.importing.step} · ${Math.round(board.importing.overall * 100)}%` : board.importError ? `not imported · ${board.importError}` : "transcript · not imported yet"}
      </p>
    </>
  )
}
