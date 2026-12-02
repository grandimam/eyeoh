import { ArrowUp, Loader2, MessageCircle } from "lucide-react"
import { useEffect, useRef, useState } from "react"

// PointAsk: Point and ask, as Claude Design has it for designs: a pin
// where the creator pointed (on a video's frame, or on its timeline) and a
// small box beside it to say what should change there. jovio gets what was
// pointed at with the request; while it works, the pin pulses.
export function PointAsk({ at, label, busy, onSend, onClose }: { at: { x: number; y: number }; label: string; busy: boolean; onSend: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState("")
  const input = useRef<HTMLInputElement | null>(null)
  const box = useRef<HTMLDivElement | null>(null)
  useEffect(() => input.current?.focus(), [])
  // A click elsewhere puts it away (not while jovio works on it).
  useEffect(() => {
    if (busy) return
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose()
    }
    window.addEventListener("mousedown", away, true)
    return () => window.removeEventListener("mousedown", away, true)
  }, [busy, onClose])
  const W = 300
  const left = Math.max(12, Math.min(at.x + 12, window.innerWidth - W - 12))
  const top = at.y + 96 > window.innerHeight ? at.y - 88 : at.y + 14
  return (
    <>
      <span aria-hidden="true" data-point-pin className="pointer-events-none fixed z-[60] size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-sulfur shadow-[0_0_0_3px_rgb(0_0_0/0.25)]" style={{ left: at.x, top: at.y }} />
      {busy && <span aria-hidden="true" className="pointer-events-none fixed z-[59] size-8 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full bg-sulfur/40" style={{ left: at.x, top: at.y }} />}
      <div ref={box} role="dialog" aria-label="Ask jovio about this" data-point-ask className="fixed z-[60] flex flex-col rounded-xl border border-line bg-panel p-1.5 shadow-[0_10px_30px_rgb(0_0_0/0.28)]" style={{ left, top, width: W }}>
        <div className="flex min-w-0 items-center gap-1.5 px-1.5 pt-0.5 pb-1.5 text-[11px] text-fg3">
          <MessageCircle size={11} strokeWidth={2} aria-hidden="true" className="flex-none text-sulfur-ink" />
          <span data-point-label className="truncate">{label}</span>
        </div>
        {busy ? (
          <div className="flex items-center gap-2 px-2 pb-1.5 text-[12px] text-fg2">
            <Loader2 size={12} strokeWidth={2} aria-hidden="true" className="animate-spin" />
            jovio is on it…
          </div>
        ) : (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault()
              if (text.trim()) onSend(text.trim())
            }}
          >
            <input
              ref={input}
              data-point-input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault()
                  onClose()
                }
              }}
              placeholder="What should change here?"
              aria-label="What should change here?"
              className="h-8 min-w-0 flex-1 rounded-lg bg-raised px-2.5 text-[12.5px] text-fg outline-none placeholder:text-fg3 focus:ring-1 focus:ring-sulfur"
            />
            <button type="submit" aria-label="Ask jovio" disabled={!text.trim()} className="grid size-8 flex-none place-items-center rounded-lg bg-primary text-on-primary hover:brightness-110 disabled:opacity-40">
              <ArrowUp size={14} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </form>
        )}
      </div>
    </>
  )
}
