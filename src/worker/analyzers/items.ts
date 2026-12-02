import type { LaneItem } from "../../shared/lanes"

// checkItems is what an analyzer gave, checked: items with a start and an
// end in milliseconds, and only the fields a lane has.
export function checkItems(raw: unknown): LaneItem[] {
  if (!Array.isArray(raw)) throw new Error("an analyzer gave no items")
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v)
  return raw.flatMap((x): LaneItem[] => {
    const it = x as Record<string, unknown>
    if (!it || !num(it.startMs) || !num(it.endMs) || (it.endMs as number) < (it.startMs as number)) return []
    const b = it.box as Record<string, unknown> | undefined
    const box = b && num(b.x) && num(b.y) && num(b.w) && num(b.h) ? { x: b.x as number, y: b.y as number, w: b.w as number, h: b.h as number } : undefined
    return [
      {
        startMs: Math.round(it.startMs as number),
        endMs: Math.round(it.endMs as number),
        ...(typeof it.label === "string" ? { label: it.label.slice(0, 500) } : {}),
        ...(num(it.value) ? { value: it.value as number } : {}),
        ...(box ? { box } : {}),
        ...(typeof it.ref === "string" ? { ref: it.ref.slice(0, 60) } : {}),
      },
    ]
  })
}
