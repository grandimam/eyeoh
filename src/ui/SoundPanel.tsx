import { Volume2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { VideoBoard } from "../shared/project"

export interface SoundChange {
  volume?: number
  music?: { file: string; volume: number; duck: boolean } | null
  fadeIn?: number
  fadeOut?: number
}

interface Props {
  cut: VideoBoard
  audioFiles: string[] // the folder's audio files, for music
  onChange: (change: SoundChange) => void
  onVideo?: boolean // in the controls drawn over a video
}

const FADES = [0, 500, 1000, 2000, 3000]

// SoundButton: the video's sound and fades, a button in its dock that opens
// a small panel: the recording's volume, music from the folder under it (its
// level, ducked or not), and fades from and to black. The AI sets the same
// with set_audio and set_fades.
export function SoundButton({ cut, audioFiles, onChange, onVideo }: Props) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof MouseEvent && root.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    window.addEventListener("keydown", close)
    window.addEventListener("mousedown", close)
    return () => {
      window.removeEventListener("keydown", close)
      window.removeEventListener("mousedown", close)
    }
  }, [open])
  const music = cut.audio.music
  const on = cut.audio.volume !== 100 || !!music || cut.fade.inMs > 0 || cut.fade.outMs > 0
  const row = "grid grid-cols-[64px_1fr] items-center gap-2"
  const name = "text-[11px] text-fg2"
  const field = "h-6 w-full min-w-0 rounded-[5px] bg-raised px-1.5 text-[11.5px] text-fg outline-none"
  return (
    <div ref={root} className="relative">
      <button type="button" aria-label="Sound" aria-expanded={open} title="Volume, music and fades" onClick={() => setOpen((o) => !o)} className={onVideo ? `grid size-7 place-items-center rounded-md ${on || open ? "bg-white/15 text-sulfur" : "text-white/80 hover:bg-white/10 hover:text-white"}` : `grid size-[30px] place-items-center rounded-md ${on || open ? "bg-sulfur-soft text-sulfur-ink" : "text-fg2 hover:text-fg"}`}>
        <Volume2 size={onVideo ? 14 : 16} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {open && (
        <div data-sound className={`absolute bottom-[calc(100%+8px)] ${onVideo ? "right-0 text-left" : "left-0"} z-30 flex w-[272px] flex-col gap-2.5 rounded-xl border border-line bg-panel p-3 shadow-[0_8px_30px_rgb(0_0_0/0.12)]`}>
          <div className="t-label">Sound</div>
          <label className={row}>
            <span className={name}>Volume</span>
            <span className="flex items-center gap-2">
              <input aria-label="Volume" type="range" min={0} max={200} step={5} defaultValue={cut.audio.volume} onPointerUp={(e) => onChange({ volume: Number((e.target as HTMLInputElement).value) })} onKeyUp={(e) => onChange({ volume: Number((e.target as HTMLInputElement).value) })} className="h-6 min-w-0 flex-1 accent-[var(--color-sulfur)]" />
              <span className="w-10 text-right text-[11px] text-fg2">{cut.audio.volume}%</span>
            </span>
          </label>
          <label className={row}>
            <span className={name}>Music</span>
            <select aria-label="Music" value={music?.file ?? ""} onChange={(e) => onChange({ music: e.target.value ? { file: e.target.value, volume: music?.volume ?? 25, duck: music?.duck ?? true } : null })} className={field}>
              <option value="">None</option>
              {audioFiles.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          {audioFiles.length === 0 && <p className="-mt-1 pl-[72px] text-[10.5px] text-fg3">Put a music file in the project folder to use it here.</p>}
          {music && (
            <>
              <label className={row}>
                <span className={name}>Its level</span>
                <span className="flex items-center gap-2">
                  <input aria-label="Music level" type="range" min={0} max={100} step={5} defaultValue={music.volume} onPointerUp={(e) => onChange({ music: { ...music, volume: Number((e.target as HTMLInputElement).value) } })} onKeyUp={(e) => onChange({ music: { ...music, volume: Number((e.target as HTMLInputElement).value) } })} className="h-6 min-w-0 flex-1 accent-[var(--color-sulfur)]" />
                  <span className="w-10 text-right text-[11px] text-fg2">{music.volume}%</span>
                </span>
              </label>
              <label className="flex items-center gap-2 pl-[72px] text-[11.5px] text-fg2">
                <input aria-label="Duck under speech" type="checkbox" checked={music.duck} onChange={(e) => onChange({ music: { ...music, duck: e.target.checked } })} className="accent-[var(--color-sulfur)]" />
                Dip it while someone speaks
              </label>
            </>
          )}
          <div className="t-label mt-1">Fades</div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["In", "fadeIn", cut.fade.inMs],
                ["Out", "fadeOut", cut.fade.outMs],
              ] as const
            ).map(([label, key, v]) => (
              <label key={key} className="flex items-center gap-2">
                <span className={name}>{label}</span>
                <select aria-label={`Fade ${label.toLowerCase()}`} value={FADES.includes(v) ? v : v} onChange={(e) => onChange({ [key]: Number(e.target.value) })} className={field}>
                  {[...new Set([...FADES, v])].sort((x, y) => x - y).map((ms) => (
                    <option key={ms} value={ms}>
                      {ms === 0 ? "None" : `${ms / 1000} s`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
