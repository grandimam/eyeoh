import { Pause, Play, SkipBack, SkipForward } from "lucide-react"
import { formatBytes, formatTimecode } from "./format"
import type { Board, Clock } from "./types"

// The dock: the selected board's clock and transport on the left, its details
// on the right. The transcript goes on the right once importing lands.
export function Dock({ board, clock, onToggle }: { board: Board; clock: Clock; onToggle: () => void }) {
  const [time, tenths] = formatTimecode(clock.ms)
  const info = board.info
  return (
    <section aria-label={board.video.name} className="flex h-[262px] flex-none border-t border-line bg-panel">
      <div className="flex w-[200px] flex-none flex-col gap-1 border-r border-line p-[18px]">
        <div aria-label={`At ${time}${tenths}`} className="font-mono text-[30px] leading-[1.1] font-medium tracking-[-0.03em] tabular-nums">
          {time}
          <span className="text-fg3">{tenths}</span>
        </div>
        <div className="font-mono text-[11px] text-fg3">of {info ? formatTimecode(info.durationMs).join("") : "…"}</div>
        <div className="mt-3.5 flex items-center gap-1.5">
          <button type="button" aria-label="Previous shot" disabled className="grid size-[30px] place-items-center rounded-md text-fg2 disabled:opacity-40">
            <SkipBack size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button type="button" aria-label={clock.playing ? "Pause" : "Play"} onClick={onToggle} className="grid size-[38px] place-items-center rounded-full bg-fg text-chrome hover:brightness-95">
            {clock.playing ? <Pause size={14} fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Play size={14} fill="currentColor" strokeWidth={0} aria-hidden="true" className="ml-0.5" />}
          </button>
          <button type="button" aria-label="Next shot" disabled className="grid size-[30px] place-items-center rounded-md text-fg2 disabled:opacity-40">
            <SkipForward size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <div className="mt-auto font-mono text-[11px] text-fg3">space plays and pauses</div>
      </div>
      <div className="min-w-0 flex-1 overflow-y-auto px-[22px] pt-4 pb-4">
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
        <p className="mt-6 font-mono text-[11px] text-fg3">transcript · not imported yet</p>
      </div>
    </section>
  )
}
