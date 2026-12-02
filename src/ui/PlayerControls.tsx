import { Captions, Pause, Play, SkipBack, SkipForward } from "lucide-react"
import type { VideoIndex } from "../shared/media-index"
import type { VideoBoard } from "../shared/project"
import { formatTimecode } from "./format"
import { indexAt } from "./script"
import { SoundButton, type SoundChange } from "./SoundPanel"
import type { Clock } from "./types"

export interface Playback {
  clock: Clock
  onToggle: () => void
  onSeekSource: (sourceMs: number) => void
  onCaptions: (on: boolean) => void
  onSound?: (change: SoundChange) => void
  audioFiles: string[]
}

interface Props extends Playback {
  cut: VideoBoard | undefined
  index: VideoIndex | undefined
  compact: boolean // a small board: play and the time only
}

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()

// PlayerControls: play, the shots either side, the time, captions and sound,
// on the selected video itself, as a player's are. They fade while it plays
// and come back when the pointer is over it.
export function PlayerControls({ clock, onToggle, onSeekSource, onCaptions, onSound, audioFiles, cut, index, compact }: Props) {
  const [time, tenths] = formatTimecode(clock.ms)
  const shot = index ? indexAt(index.shots, clock.sourceMs) : -1
  const words = index?.transcript === "done" ? index.words.length : 0
  const icon = "grid size-7 flex-none place-items-center rounded-md text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-35 disabled:hover:bg-transparent"
  return (
    <div
      data-player-controls
      onPointerDown={stop}
      onMouseDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      className={`absolute inset-x-0 bottom-0 z-10 flex justify-center p-2 transition-opacity duration-200 ${clock.playing ? "opacity-0 group-hover/video:opacity-100 focus-within:opacity-100" : "opacity-100"}`}
    >
      <div className="flex max-w-full items-center gap-0.5 rounded-[10px] bg-black/60 px-1 py-1 text-white shadow-[0_4px_16px_rgb(0_0_0/0.25)] backdrop-blur-md">
        {!compact && (
          <button type="button" aria-label="Previous shot" disabled={!index || shot <= 0} onClick={() => index && shot > 0 && onSeekSource(index.shots[shot - 1]!.startMs)} className={icon}>
            <SkipBack size={13} strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}
        <button type="button" aria-label={clock.playing ? "Pause" : "Play"} onClick={onToggle} className="grid size-7 flex-none place-items-center rounded-md bg-white text-black hover:bg-white/90">
          {clock.playing ? <Pause size={12} fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Play size={12} fill="currentColor" strokeWidth={0} aria-hidden="true" className="ml-px" />}
        </button>
        {!compact && (
          <button type="button" aria-label="Next shot" disabled={!index || shot < 0 || shot >= index.shots.length - 1} onClick={() => index && shot >= 0 && shot < index.shots.length - 1 && onSeekSource(index.shots[shot + 1]!.startMs)} className={icon}>
            <SkipForward size={13} strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}
        <span aria-label={`At ${time}${tenths}`} className="t-tc px-2 text-[11px] whitespace-nowrap text-white">
          {time}
          <span className="text-white/50">{tenths}</span>
          <span className="text-white/50"> / {clock.durationMs > 0 ? formatTimecode(clock.durationMs)[0] : "…"}</span>
        </span>
        {!compact && (
          <button
            type="button"
            aria-label="Captions"
            aria-pressed={!!cut?.captions.enabled}
            disabled={!cut || words === 0}
            title={words === 0 ? "Captions need a transcript" : cut?.captions.enabled ? "Turn captions off" : "Turn captions on"}
            onClick={() => cut && onCaptions(!cut.captions.enabled)}
            className={cut?.captions.enabled ? "grid size-7 flex-none place-items-center rounded-md bg-white/15 text-sulfur" : icon}
          >
            <Captions size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
        {!compact && cut && onSound && <SoundButton cut={cut} audioFiles={audioFiles} onChange={onSound} onVideo />}
      </div>
    </div>
  )
}
