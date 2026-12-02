import type { ReactNode } from "react"
import { componentKind, type Props } from "../shared/components"

interface FormProps {
  kind: string
  props: Props
  images: Array<{ path: string; url: string }> // the folder's pictures, for image fields
  onChange: (key: string, value: string | number) => void
}

const input = "h-6 w-full min-w-0 rounded-[5px] bg-raised px-1.5 text-[11.5px] text-fg outline-none ring-sulfur focus:ring-1"
const select = `${input} appearance-none bg-[length:10px] bg-[right_6px_center] bg-no-repeat pr-5 [background-image:var(--chevron)]`
const enter = (e: React.KeyboardEvent) => e.key === "Enter" && (e.target as HTMLInputElement).blur()

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 grid-cols-[68px_1fr] items-center gap-2">
      <span className="truncate text-[11px] text-fg2">{label}</span>
      <span className="flex min-w-0 items-center gap-1">{children}</span>
    </label>
  )
}

// ComponentForm: a component's fields, to change by hand what the AI fills
// in: text, colours, numbers, choices, and pictures from the folder. Used
// for a component on a design and for one over a video.
export function ComponentForm({ kind, props, images, onChange }: FormProps) {
  const k = componentKind(kind)
  if (!k) return <p className="text-[11px] text-fg3">an unknown component</p>
  return (
    <div data-component-form={kind} className="flex flex-col gap-1.5">
      {k.fields.map((f) => {
        const v = props[f.key]
        return (
          <Row key={f.key} label={f.label}>
            {f.type === "text" || f.type === "longtext" ? (
              <input aria-label={f.label} data-field={f.key} defaultValue={String(v ?? "")} onBlur={(e) => e.target.value !== String(v ?? "") && onChange(f.key, e.target.value)} onKeyDown={enter} className={input} />
            ) : f.type === "color" ? (
              <span className="flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-[5px] bg-raised pr-1.5 pl-1">
                <input aria-label={f.label} data-field={f.key} type="color" value={String(v || "#000000")} onChange={(e) => onChange(f.key, e.target.value)} className="size-4 flex-none cursor-default appearance-none rounded-[3px] border-0 bg-transparent p-0 ring-1 ring-line [&::-webkit-color-swatch]:rounded-[3px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0" />
                <span className="truncate text-[11.5px] text-fg uppercase">{String(v || "").replace("#", "")}</span>
              </span>
            ) : f.type === "number" ? (
              <input aria-label={f.label} data-field={f.key} type="number" min={f.min} max={f.max} step={f.step ?? 1} defaultValue={Number(v ?? 0)} onBlur={(e) => Number(e.target.value) !== Number(v) && onChange(f.key, Number(e.target.value))} onKeyDown={enter} className={`${input} !w-[72px] flex-none`} />
            ) : f.type === "choice" ? (
              <select aria-label={f.label} data-field={f.key} value={String(v ?? f.choices?.[0] ?? "")} onChange={(e) => onChange(f.key, e.target.value)} className={select}>
                {(f.choices ?? []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            ) : (
              <select aria-label={f.label} data-field={f.key} value={String(v ?? "")} onChange={(e) => onChange(f.key, e.target.value)} className={select}>
                <option value="">None</option>
                {v && !images.some((i) => i.url === v) && <option value={String(v)}>(current)</option>}
                {images.map((i) => (
                  <option key={i.url} value={i.url}>
                    {i.path}
                  </option>
                ))}
              </select>
            )}
          </Row>
        )
      })}
    </div>
  )
}
