import { AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical, ArrowDownToLine, ArrowUpToLine, Ban, Copy, MoveHorizontal, MoveVertical, Trash2 } from "lucide-react"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { DESIGN_FONTS } from "../shared/fonts"
import { DESIGN_SIZES, type DesignBoard } from "../shared/project"
import { byPath, firstFamily, kindOf, KIND_NAMES, label, parseBody, toHex, type StyleProp } from "./design-dom"
import { componentKind, type Props as ComponentProps } from "../shared/components"
import type { DesignEditor, Edge } from "./DesignSurface"

interface Props {
  design: DesignBoard
  selected: string | null // the selected element's path
  editor: DesignEditor | null
  onBoardChange: (change: { name?: string; width?: number; height?: number }, label: string) => void
  images: Array<{ path: string; url: string }> // the folder's pictures, for a component's image fields
}

export const INSPECTOR_WIDTH = 264

// DesignInspector: a design's properties, floating at the right edge of the
// canvas while the design is selected. With an element selected: its text,
// fill, alignment and order. Without: the board's name, size and
// background. Every change saves at once, one step to undo.
export function DesignInspector({ design, selected, editor, onBoardChange, images }: Props) {
  const el = useMemo(() => (selected ? byPath(parseBody(design.html), selected) : null), [design.html, selected])
  return (
    <aside data-inspector aria-label="Inspector" className="absolute top-4 right-4 bottom-24 z-20 flex flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[0_8px_30px_rgb(0_0_0/0.10)]" style={{ width: INSPECTOR_WIDTH }}>
      <div className="flex flex-none flex-col border-b border-line px-3 py-2.5">
        <div className="truncate text-[12px] font-medium">{el ? label(el) : design.name}</div>
        <div className="text-[11px] text-fg3">{el ? KIND_NAMES[kindOf(el)] : `${design.width}×${design.height} · design`}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {selected && editor && el ? <Element key={`${selected}:${design.html.length}`} path={selected} editor={editor} images={images} /> : <BoardSettings key={`${design.id}:${design.width}×${design.height}:${design.name}`} design={design} editor={editor} onChange={onBoardChange} />}
      </div>
    </aside>
  )
}

const WEIGHTS = ["300", "400", "500", "600", "700", "800", "900"]
const WEIGHT_NAMES: Record<string, string> = { "300": "Light", "400": "Regular", "500": "Medium", "600": "Semibold", "700": "Bold", "800": "Extra bold", "900": "Black" }

// Swatch: a colour as a filled field, its chip and its hex; the chip opens
// the system's picker.
function Swatch({ label: name, value, empty, onChange }: { label: string; value: string; empty?: boolean; onChange: (v: string) => void }) {
  return (
    <span className="flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-[5px] bg-raised pr-1.5 pl-1">
      <input aria-label={name} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="size-4 flex-none cursor-default appearance-none rounded-[3px] border-0 bg-transparent p-0 ring-1 ring-line [&::-webkit-color-swatch]:rounded-[3px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0" />
      <span className={`truncate text-[11.5px] ${empty ? "text-fg3" : "text-fg uppercase"}`}>{empty ? "None" : value.replace("#", "")}</span>
    </span>
  )
}
// Controls: compact and filled, as in a pro tool's inspector, not bordered
// web fields. A select draws its own small chevron.
const input = "h-6 w-full min-w-0 rounded-[5px] bg-raised px-1.5 text-[11.5px] text-fg outline-none ring-sulfur focus:ring-1"
const select = `${input} appearance-none bg-[length:10px] bg-[right_6px_center] bg-no-repeat pr-5 [background-image:var(--chevron)]`

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 border-b border-line px-3 pt-2.5 pb-3 last:border-b-0">
      <h3 className="t-label mb-0.5">{title}</h3>
      {children}
    </section>
  )
}

// Field: a row, its name on the left and its control (or two) on the right.
function Field({ label: text, children }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className="grid min-w-0 grid-cols-[68px_1fr] items-center gap-2">
      <span className="truncate text-[11px] text-fg2">{text}</span>
      <span className="flex min-w-0 items-center gap-1">{children}</span>
    </label>
  )
}

// Pre: a small prefix inside a field, as Figma's W and H.
function Pre({ children, title }: { children: ReactNode; title: string }) {
  return (
    <span title={title} className="pointer-events-none absolute top-0 left-1.5 flex h-6 items-center text-[10px] text-fg3">
      {children}
    </span>
  )
}

const enter = (e: React.KeyboardEvent) => e.key === "Enter" && (e.target as HTMLInputElement).blur()

function Element({ path, editor, images }: { path: string; editor: DesignEditor; images: Array<{ path: string; url: string }> }) {
  const comp = editor.componentOf(path)
  const [style, setStyle] = useState(() => editor.styleOf(path))
  useEffect(() => setStyle(editor.styleOf(path)), [editor, path])
  if (!style) return <p className="p-4 text-[11px] text-fg3">that element is gone</p>
  const set = (prop: StyleProp, value: string, label: string) => {
    editor.setStyle(path, prop, value, label)
    setStyle(editor.styleOf(path))
  }
  const family = firstFamily(style.fontFamily)
  const px = (v: string) => Math.round(parseFloat(v) || 0)
  const aligned = (a: string) => style.textAlign === a || (a === "left" && style.textAlign === "start")
  const lineHeight = style.lineHeight === "normal" ? 1.2 : Math.round((parseFloat(style.lineHeight) / (parseFloat(style.fontSize) || 1)) * 100) / 100
  const icon = "grid h-full flex-1 place-items-center rounded-[3px] text-fg2 hover:bg-panel hover:text-fg"
  const action = "flex h-6 items-center justify-center gap-1.5 rounded-[5px] bg-raised px-2 text-[11.5px] text-fg2 hover:text-fg"
  return (
    <div data-properties>
      {comp ? (
        <ComponentFields path={path} editor={editor} comp={comp} images={images} />
      ) : (
        <>
      <Section title="Text">
        <Field label="Font">
          <select aria-label="Font" value={DESIGN_FONTS.some((f) => f.family === family) ? family : ""} onChange={(e) => e.target.value && set("fontFamily", `"${e.target.value}", sans-serif`, "change the font")} className={select}>
            <option value="">{family || "inherited"}</option>
            {DESIGN_FONTS.map((f) => (
              <option key={f.family} value={f.family}>
                {f.family}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Size">
          <input aria-label="Font size" type="number" min={4} max={2000} defaultValue={px(style.fontSize)} onBlur={(e) => set("fontSize", `${e.target.value}px`, "change the size")} onKeyDown={enter} className={`${input} !w-[64px] flex-none`} />
          <select aria-label="Weight" value={WEIGHTS.includes(style.fontWeight) ? style.fontWeight : "400"} onChange={(e) => set("fontWeight", e.target.value, "change the weight")} className={select}>
            {WEIGHTS.map((w) => (
              <option key={w} value={w}>
                {WEIGHT_NAMES[w]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Spacing">
          <span className="relative min-w-0 flex-1">
            <Pre title="Line height">
              <MoveVertical size={11} strokeWidth={1.75} aria-hidden="true" />
            </Pre>
            <input aria-label="Line height" title="Line height" type="number" step={0.05} min={0.5} max={4} defaultValue={lineHeight} onBlur={(e) => set("lineHeight", e.target.value, "change the line height")} onKeyDown={enter} className={`${input} pl-5`} />
          </span>
          <span className="relative min-w-0 flex-1">
            <Pre title="Letter spacing">
              <MoveHorizontal size={11} strokeWidth={1.75} aria-hidden="true" />
            </Pre>
            <input aria-label="Letter spacing" title="Letter spacing" type="number" step={0.5} defaultValue={style.letterSpacing === "normal" ? 0 : parseFloat(style.letterSpacing)} onBlur={(e) => set("letterSpacing", `${e.target.value}px`, "change the spacing")} onKeyDown={enter} className={`${input} pl-5`} />
          </span>
        </Field>
        <Field label="Colour">
          <Swatch label="Colour" value={toHex(style.color) || "#000000"} onChange={(v) => set("color", v, "change the colour")} />
          <span role="group" aria-label="Align" className="flex h-6 w-[78px] flex-none rounded-[5px] bg-raised p-0.5">
            {(
              [
                ["left", AlignLeft],
                ["center", AlignCenter],
                ["right", AlignRight],
              ] as const
            ).map(([a, Icon]) => (
              <button key={a} type="button" aria-label={`Align ${a}`} title={`Align ${a}`} aria-pressed={aligned(a)} onClick={() => set("textAlign", a, "align the text")} className={`grid flex-1 place-items-center rounded-[3px] ${aligned(a) ? "bg-panel text-fg" : "text-fg3 hover:text-fg2"}`}>
                <Icon size={12} strokeWidth={1.75} aria-hidden="true" />
              </button>
            ))}
          </span>
        </Field>
      </Section>
      <Section title="Fill">
        <Field label="Fill">
          <Swatch label="Fill" value={toHex(style.backgroundColor) || "#ffffff"} empty={!toHex(style.backgroundColor) || style.backgroundColor === "rgba(0, 0, 0, 0)"} onChange={(v) => set("backgroundColor", v, "change the fill")} />
          <button type="button" aria-label="No fill" title="No fill" onClick={() => set("backgroundColor", "transparent", "remove the fill")} className="grid size-6 flex-none place-items-center rounded-[5px] bg-raised text-fg3 hover:text-fg">
            <Ban size={12} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </Field>
        <Field label="Radius">
          <input aria-label="Corner radius" title="Corner radius" type="number" min={0} max={2000} defaultValue={px(style.borderRadius)} onBlur={(e) => set("borderRadius", `${e.target.value}px`, "change the radius")} onKeyDown={enter} className={`${input} !w-[64px] flex-none`} />
        </Field>
        <Field label="Opacity">
          <input aria-label="Opacity" type="range" min={0} max={1} step={0.05} defaultValue={Number(style.opacity)} onPointerUp={(e) => set("opacity", (e.target as HTMLInputElement).value, "change the opacity")} onKeyUp={(e) => set("opacity", (e.target as HTMLInputElement).value, "change the opacity")} className="h-6 min-w-0 flex-1 accent-[var(--color-sulfur)]" />
          <span className="w-9 flex-none text-right text-[11px] text-fg2">{Math.round(Number(style.opacity) * 100)}%</span>
        </Field>
      </Section>
        </>
      )}
      <Section title="Align to the board">
        <div role="group" aria-label="Align to the board" className="flex h-7 gap-0.5 rounded-[5px] bg-raised p-0.5">
          {(
            [
              ["left", AlignStartVertical],
              ["center", AlignCenterVertical],
              ["right", AlignEndVertical],
              ["top", AlignStartHorizontal],
              ["middle", AlignCenterHorizontal],
              ["bottom", AlignEndHorizontal],
            ] as Array<[Edge, typeof AlignLeft]>
          ).map(([edge, Icon]) => (
            <button key={edge} type="button" aria-label={`Align to the board's ${edge}`} title={`To the board's ${edge}`} onClick={() => editor.align(path, edge)} className={icon}>
              <Icon size={13} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ))}
        </div>
      </Section>
      <Section title="Arrange">
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={() => editor.reorder(path, "front")} className={action}>
            <ArrowUpToLine size={12} strokeWidth={1.75} aria-hidden="true" />
            Forward
          </button>
          <button type="button" onClick={() => editor.reorder(path, "back")} className={action}>
            <ArrowDownToLine size={12} strokeWidth={1.75} aria-hidden="true" />
            Back
          </button>
          <button type="button" onClick={() => editor.duplicate(path)} className={action}>
            <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
            Duplicate
          </button>
          <button type="button" onClick={() => editor.remove(path)} className={`${action} hover:text-lava`}>
            <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
            Delete
          </button>
        </div>
      </Section>
    </div>
  )
}

// BoardSettings: the design board itself, when no element is selected.
function BoardSettings({ design, editor, onChange }: { design: DesignBoard; editor: DesignEditor | null; onChange: (change: { name?: string; width?: number; height?: number }, label: string) => void }) {
  const [bg, setBg] = useState(() => toHex(editor?.backgroundOf() ?? "") || "#ffffff")
  useEffect(() => setBg(toHex(editor?.backgroundOf() ?? "") || "#ffffff"), [editor, design.html, design.css])
  const size = (w: number, h: number) => (w !== design.width || h !== design.height) && onChange({ width: w, height: h }, `resize the board to ${w}×${h}`)
  return (
    <div data-board-panel>
      <Section title="Board">
        <Field label="Name">
          <input aria-label="Board name" defaultValue={design.name} onBlur={(e) => e.target.value.trim() && e.target.value !== design.name && onChange({ name: e.target.value }, "rename")} onKeyDown={enter} className={input} />
        </Field>
        <Field label="Size">
          <span className="relative min-w-0 flex-1">
            <Pre title="Width">W</Pre>
            <input aria-label="Board width" type="number" min={16} max={8192} defaultValue={design.width} onBlur={(e) => size(Math.round(Number(e.target.value)), design.height)} onKeyDown={enter} className={`${input} pl-5`} />
          </span>
          <span className="relative min-w-0 flex-1">
            <Pre title="Height">H</Pre>
            <input aria-label="Board height" type="number" min={16} max={8192} defaultValue={design.height} onBlur={(e) => size(design.width, Math.round(Number(e.target.value)))} onKeyDown={enter} className={`${input} pl-5`} />
          </span>
        </Field>
        <Field label="Preset">
          <select aria-label="Board size" value="" onChange={(e) => e.target.value && size(DESIGN_SIZES[e.target.value as keyof typeof DESIGN_SIZES].width, DESIGN_SIZES[e.target.value as keyof typeof DESIGN_SIZES].height)} className={select}>
            <option value="">{Object.values(DESIGN_SIZES).find((v) => v.width === design.width && v.height === design.height)?.name ?? "Custom"}</option>
            {Object.entries(DESIGN_SIZES).map(([k, v]) => (
              <option key={k} value={k}>
                {v.name} · {v.width}×{v.height}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Background">
          <Swatch
            label="Background"
            value={bg}
            onChange={(v) => {
              setBg(v)
              editor?.setBackground(v)
            }}
          />
        </Field>
      </Section>
      <p className="px-3 pt-1 pb-3 text-[11px] leading-[1.6] text-fg3">
        double-click text to edit
        <br />
        alt: drag without snapping
        <br />
        ⌘D duplicate · ⌫ delete
      </p>
    </div>
  )
}

// ComponentFields: a component's fields, to change by hand what the AI fills
// in: text, colours, numbers, choices, and pictures from the folder. Each
// change re-renders it where it is, one step to undo.
function ComponentFields({ path, editor, comp, images }: { path: string; editor: DesignEditor; comp: { id: string; kind: string; props: ComponentProps }; images: Array<{ path: string; url: string }> }) {
  const k = componentKind(comp.kind)
  if (!k) return <p className="p-4 text-[11px] text-fg3">an unknown component</p>
  const set = (key: string, value: string | number) => editor.updateComponent(path, { [key]: value })
  return (
    <Section title={k.label}>
      {k.fields.map((f) => {
        const v = comp.props[f.key]
        return (
          <Field key={f.key} label={f.label}>
            {f.type === "text" || f.type === "longtext" ? (
              <input aria-label={f.label} data-field={f.key} defaultValue={String(v ?? "")} onBlur={(e) => e.target.value !== String(v ?? "") && set(f.key, e.target.value)} onKeyDown={enter} className={input} />
            ) : f.type === "color" ? (
              <Swatch label={f.label} value={String(v || "#000000")} onChange={(x) => set(f.key, x)} />
            ) : f.type === "number" ? (
              <input aria-label={f.label} data-field={f.key} type="number" min={f.min} max={f.max} step={f.step ?? 1} defaultValue={Number(v ?? 0)} onBlur={(e) => Number(e.target.value) !== Number(v) && set(f.key, Number(e.target.value))} onKeyDown={enter} className={`${input} !w-[72px] flex-none`} />
            ) : f.type === "choice" ? (
              <select aria-label={f.label} data-field={f.key} value={String(v ?? f.choices?.[0] ?? "")} onChange={(e) => set(f.key, e.target.value)} className={select}>
                {(f.choices ?? []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            ) : (
              <select aria-label={f.label} data-field={f.key} value={String(v ?? "")} onChange={(e) => set(f.key, e.target.value)} className={select}>
                <option value="">None</option>
                {v && !images.some((i) => i.url === v) && <option value={String(v)}>(current)</option>}
                {images.map((i) => (
                  <option key={i.url} value={i.url}>
                    {i.path}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )
      })}
    </Section>
  )
}
