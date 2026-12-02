import { Pause, Play, SkipBack, SkipForward } from "lucide-react"
import type { VideoIndex } from "../shared/media-index"
import { formatTimecode } from "./format"
import { indexAt } from "./script"
import type { Clock } from "./types"

export interface Playback {
  clock: Clock
  onToggle: () => void
  onSeek: (boardMs: number) => void
  onSeekSource: (sourceMs: number) => void
}

interface Props extends Playback {
  index: VideoIndex | undefined
  compact: boolean // a small board: play and the time only
}

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()

// PlayerControls: the selected video's player bar, attached under it, to
// watch it: the shots either side, play, the time and how far along. Nothing
// here changes the video (jove does that, when asked).
export function PlayerControls({ clock, onToggle, onSeek, onSeekSource, index, compact }: Props) {
  const [time, tenths] = formatTimecode(clock.ms)
  const shot = index ? indexAt(index.shots, clock.sourceMs) : -1
  const icon = "grid size-7 flex-none place-items-center rounded-md text-fg2 hover:bg-raised hover:text-fg disabled:opacity-35 disabled:hover:bg-transparent"
  const along = clock.durationMs > 0 ? Math.min(1, clock.ms / clock.durationMs) : 0
  const scrub = (e: { clientX: number; currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect()
    if (r.width > 0 && clock.durationMs > 0) onSeek(Math.round((Math.min(Math.max(e.clientX - r.left, 0), r.width) / r.width) * clock.durationMs))
  }
  return (
    <div
      data-player-controls
      onPointerDown={stop}
      onMouseDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      // At least wide enough for every control: under a small board it
      // reaches past its right edge rather than lose them.
      className="absolute top-[calc(100%+8px)] left-0 z-10 flex h-9 w-full min-w-[300px] items-center gap-0.5 rounded-xl bg-panel px-1 elev-float"
    >
      {!compact && (
        <button type="button" aria-label="Previous shot" disabled={!index || shot <= 0} onClick={() => index && shot > 0 && onSeekSource(index.shots[shot - 1]!.startMs)} className={icon}>
          <SkipBack size={13} strokeWidth={1.9} aria-hidden="true" />
        </button>
      )}
      <button type="button" aria-label={clock.playing ? "Pause" : "Play"} onClick={onToggle} className="grid size-7 flex-none place-items-center rounded-full bg-fg text-chrome hover:brightness-95">
        {clock.playing ? <Pause size={11} fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Play size={11} fill="currentColor" strokeWidth={0} aria-hidden="true" className="ml-px" />}
      </button>
      {!compact && (
        <button type="button" aria-label="Next shot" disabled={!index || shot < 0 || shot >= index.shots.length - 1} onClick={() => index && shot >= 0 && shot < index.shots.length - 1 && onSeekSource(index.shots[shot + 1]!.startMs)} className={icon}>
          <SkipForward size={13} strokeWidth={1.9} aria-hidden="true" />
        </button>
      )}
      <span aria-label={`At ${time}${tenths}`} className="t-tc flex-none px-2 text-[11px] whitespace-nowrap text-fg">
        {time}
        <span className="text-fg3">{tenths}</span>
        <span className="text-fg3"> / {clock.durationMs > 0 ? formatTimecode(clock.durationMs)[0] : "…"}</span>
      </span>
      {/* How far along: click to go there. */}
      <div
        role="presentation"
        data-progress
        onPointerDown={(e) => {
          e.stopPropagation()
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            // a pointer the page doesn't know (a script's)
          }
          scrub(e)
        }}
        onPointerMove={(e) => e.buttons === 1 && scrub(e)}
        className="group/progress relative mx-1.5 flex h-full min-w-6 flex-1 cursor-pointer items-center"
      >
        <span className="h-[3px] w-full overflow-hidden rounded-full bg-line">
          <span className="block h-full bg-sulfur" style={{ width: `${along * 100}%` }} />
        </span>
        <span className="absolute size-2.5 -translate-x-1/2 rounded-full bg-sulfur opacity-0 group-hover/progress:opacity-100" style={{ left: `${along * 100}%` }} />
      </div>
    </div>
  )
}
