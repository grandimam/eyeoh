import { Frame, Hand, MessageCircle, MousePointer, Type, type LucideIcon } from "lucide-react"
import { useEffect, useRef } from "react"
import { boardDurationMs, type Clip } from "../shared/project"
import { aspectLabel, formatTimecode } from "./format"
import { Mark } from "./Mark"
import { CutPlayer } from "./player"
import { stem, type Board } from "./types"

interface CanvasProps {
  boards: Board[]
  selected: string | null
  onSelect: (id: string) => void
  onOpen?: () => void
  onPlayer: (id: string, player: CutPlayer | null) => void
  onPlaybackError: (id: string) => void
}

// The canvas: every board in the project, side by side. Pan, zoom and the
// other tools come later; for now boards flow left to right.
export function CanvasView({ boards, selected, onSelect, onOpen, onPlayer, onPlaybackError }: CanvasProps) {
  return (
    <section aria-label="Canvas" className="relative min-h-0 flex-1 overflow-hidden bg-canvas">
      <div className="absolute inset-0 overflow-auto">
        {boards.length === 0 ? (
          <Empty onOpen={onOpen} />
        ) : (
          <div className="flex flex-wrap items-start gap-x-10 gap-y-12 py-[30px] pr-10 pl-[84px]">
            {boards.map((b) => (
              <VideoBoard key={b.id} board={b} selected={b.id === selected} onSelect={() => onSelect(b.id)} onPlayer={(p) => onPlayer(b.id, p)} onPlaybackError={() => onPlaybackError(b.id)} />
            ))}
          </div>
        )}
      </div>
      <ToolRail />
      <div className="absolute right-3.5 bottom-3 font-mono text-[11px] text-fg3">100%</div>
    </section>
  )
}

const TOOLS: Array<[string, LucideIcon]> = [
  ["Select", MousePointer],
  ["Hand", Hand],
  ["New board", Frame],
  ["Text", Type],
  ["Comment", MessageCircle],
]

function ToolRail() {
  return (
    <div role="toolbar" aria-label="Tools" aria-orientation="vertical" className="absolute top-3.5 left-3.5 flex flex-col gap-0.5 rounded-lg border border-line bg-panel p-[3px]">
      {TOOLS.map(([label, Icon], i) =>
        i === 0 ? (
          <button key={label} type="button" aria-label={label} aria-pressed="true" className="grid size-8 place-items-center rounded-md bg-sulfur-soft text-sulfur">
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <button key={label} type="button" aria-label={label} disabled title={`${label} comes with the canvas tools`} className="grid size-8 place-items-center rounded-md text-fg2 disabled:cursor-not-allowed disabled:opacity-45">
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ),
      )}
    </div>
  )
}

function Empty({ onOpen }: { onOpen?: () => void }) {
  return (
    <div className="grid h-full place-items-center">
      <div className="flex flex-col items-center gap-5">
        <Mark size={56} />
        {onOpen ? (
          <button type="button" onClick={onOpen} className="h-9 rounded-md bg-sulfur px-4 text-[13px] font-semibold text-panel hover:brightness-110">
            Open a recording
          </button>
        ) : (
          <p className="text-fg2">Open eyeoh in its own window to begin.</p>
        )}
        <span className="font-mono text-[11px] text-fg3">mov · mp4 · m4v · webm · mkv</span>
      </div>
    </div>
  )
}

interface BoardProps {
  board: Board
  selected: boolean
  onSelect: () => void
  onPlayer: (player: CutPlayer | null) => void
  onPlaybackError: () => void
}

function VideoBoard({ board, selected, onSelect, onPlayer, onPlaybackError }: BoardProps) {
  const w = board.info?.width || 16
  const h = board.info?.height || 9
  const size = h > w ? { height: 300, aspectRatio: `${w} / ${h}` } : { width: 480, aspectRatio: `${w} / ${h}` }
  const state = board.importing ? "running" : board.index ? "done" : board.importError ? "failed" : "none"
  const duration = board.cut ? boardDurationMs(board.cut) : board.info?.durationMs
  let meta = board.error && !board.info ? "can't read" : "reading…"
  if (duration !== undefined) meta = `${aspectLabel(w, h)} · ${formatTimecode(duration)[0]}`
  if (board.cut && board.info && duration! < board.info.durationMs - 50) meta += ` of ${formatTimecode(board.info.durationMs)[0]}`
  if (board.index) meta += ` · ${board.index.shots.length} ${board.index.shots.length === 1 ? "shot" : "shots"}`
  if (board.importing) meta = `importing · ${board.importing.step} · ${Math.round(board.importing.overall * 100)}%`
  if (board.exporting !== undefined) meta = `exporting · ${Math.round(board.exporting * 100)}%`
  if (board.importError) meta += " · not imported"
  const progress = board.importing ? { what: "Importing", at: board.importing.overall } : board.exporting !== undefined ? { what: "Exporting", at: board.exporting } : null
  return (
    <div data-board data-import={state} data-duration={duration} data-export={board.exporting !== undefined ? "running" : undefined} className="flex flex-col gap-2" style={{ width: size.width }}>
      <div className="flex items-baseline gap-2.5 font-mono text-[11px] whitespace-nowrap">
        <span className={selected ? "text-sulfur" : "text-fg2"}>{board.cut?.name ?? stem(board.video.name)}</span>
        <span className={board.importError ? "text-lava" : "text-fg3"}>{meta}</span>
      </div>
      {progress && (
        <div role="progressbar" aria-label={`${progress.what} ${board.video.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.at * 100)} className="-mt-1 h-[2px] overflow-hidden rounded-full bg-line">
          <div className="h-full bg-sulfur transition-[width] duration-300" style={{ width: `${progress.at * 100}%` }} />
        </div>
      )}
      <button
        type="button"
        aria-label={`Select ${board.video.name}`}
        aria-pressed={selected}
        onClick={onSelect}
        style={size}
        className={`relative overflow-hidden rounded-[3px] bg-black ${selected ? "outline-[1.5px] outline-offset-[3px] outline-sulfur outline-solid" : "ring-1 ring-boardline"}`}
      >
        <Stage src={board.index?.proxy ?? board.video.url} clips={board.cut?.clips ?? null} onPlayer={onPlayer} onPlaybackError={onPlaybackError} />
        {board.cut?.clips.length === 0 && <span className="absolute inset-0 grid place-items-center font-mono text-[11px] text-fg3">everything is cut</span>}
        {board.error && <span className="absolute inset-x-3 bottom-3 rounded bg-chrome/90 px-2 py-1 text-left font-mono text-[11px] text-lava">{board.error}</span>}
      </button>
    </div>
  )
}

// Stage plays a board's cut: two video elements of the same file, which the
// player switches between at each cut.
function Stage({ src, clips, onPlayer, onPlaybackError }: { src: string; clips: Clip[] | null; onPlayer: (p: CutPlayer | null) => void; onPlaybackError: () => void }) {
  const a = useRef<HTMLVideoElement | null>(null)
  const b = useRef<HTMLVideoElement | null>(null)
  const player = useRef<CutPlayer | null>(null)
  const report = useRef(onPlayer)
  report.current = onPlayer

  useEffect(() => {
    const p = new CutPlayer(a.current!, b.current!)
    player.current = p
    report.current(p)
    return () => {
      p.dispose()
      player.current = null
      report.current(null)
    }
  }, [])

  useEffect(() => {
    player.current?.setClips(clips)
  }, [clips])

  return (
    <>
      <video ref={a} src={src} preload="auto" playsInline onError={onPlaybackError} className="absolute inset-0 size-full object-contain" />
      <video ref={b} src={src} preload="auto" playsInline className="absolute inset-0 size-full object-contain" />
    </>
  )
}
