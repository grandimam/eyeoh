import { AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical, ArrowDownToLine, ArrowUpToLine, Code, Copy, Trash2 } from "lucide-react"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { DESIGN_FONTS } from "../shared/fonts"
import { DESIGN_SIZES, type DesignBoard } from "../shared/project"
import { byPath, firstFamily, label, parseBody, toHex, type StyleProp } from "./design-dom"
import type { DesignEditor, Edge } from "./DesignSurface"

interface Props {
  design: DesignBoard
  selected: string | null // the selected element's path
  editor: DesignEditor | null
  onBoardChange: (change: { name?: string; width?: number; height?: number }, label: string) => void
}

export const INSPECTOR_WIDTH = 264

// DesignInspector: a design's properties, floating at the right edge of the
// canvas while the design is selected. With an element selected: its text,
// fill, alignment and order. Without: the board's name, size, background
// and the HTML and CSS it's made of. Every change saves at once, one step
// to undo.
export function DesignInspector({ design, selected, editor, onBoardChange }: Props) {
  const el = useMemo(() => (selected ? byPath(parseBody(design.html), selected) : null), [design.html, selected])
  return (
    <aside data-inspector aria-label="Inspector" className="absolute top-4 right-4 bottom-24 z-20 flex flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[0_8px_30px_rgb(0_0_0/0.10)]" style={{ width: INSPECTOR_WIDTH }}>
      <div className="flex flex-none flex-col gap-0.5 border-b border-line px-4 py-3">
        <div className="truncate text-[13.5px] font-semibold">{el ? label(el) : design.name}</div>
        <div className="font-mono text-[11px] text-fg3">{el ? el.tagName.toLowerCase() : `${design.width}×${design.height} · design`}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {selected && editor && el ? <Element key={`${selected}:${design.html.length}`} path={selected} editor={editor} /> : <BoardSettings key={`${design.id}:${design.width}×${design.height}:${design.name}`} design={design} editor={editor} onChange={onBoardChange} />}
      </div>
    </aside>
  )
}

const WEIGHTS = ["300", "400", "500", "600", "700", "800", "900"]
const name = "font-mono text-[11px] text-fg3"
const input = "h-7 w-full min-w-0 rounded-md border border-line bg-panel px-2 text-[12.5px] text-fg outline-none focus:border-sulfur"

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 border-b border-line px-4 py-3.5 last:border-b-0">
      <h3 className={name}>{title}</h3>
      {children}
    </section>
  )
}

function Field({ label: text, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${wide ? "col-span-2" : ""}`}>
      <span className="text-[11px] text-fg3">{text}</span>
      {children}
    </label>
  )
}

const enter = (e: React.KeyboardEvent) => e.key === "Enter" && (e.target as HTMLInputElement).blur()

function Element({ path, editor }: { path: string; editor: DesignEditor }) {
  const [style, setStyle] = useState(() => editor.styleOf(path))
  useEffect(() => setStyle(editor.styleOf(path)), [editor, path])
  if (!style) return <p className="p-4 font-mono text-[11px] text-fg3">that element is gone</p>
  const set = (prop: StyleProp, value: string, label: string) => {
    editor.setStyle(path, prop, value, label)
    setStyle(editor.styleOf(path))
  }
  const family = firstFamily(style.fontFamily)
  const px = (v: string) => Math.round(parseFloat(v) || 0)
  const aligned = (a: string) => style.textAlign === a || (a === "left" && style.textAlign === "start")
  const lineHeight = style.lineHeight === "normal" ? 1.2 : Math.round((parseFloat(style.lineHeight) / (parseFloat(style.fontSize) || 1)) * 100) / 100
  const icon = "grid h-7 flex-1 place-items-center rounded text-fg2 hover:bg-panel hover:text-fg"
  const action = "flex h-7 items-center justify-center gap-1.5 rounded-md border border-line px-2 text-[12px] text-fg2 hover:text-fg"
  return (
    <div data-properties>
      <Section title="text">
        <Field label="font" wide>
          <select aria-label="Font" value={DESIGN_FONTS.some((f) => f.family === family) ? family : ""} onChange={(e) => e.target.value && set("fontFamily", `"${e.target.value}", sans-serif`, "change the font")} className={input}>
            <option value="">{family || "inherited"}</option>
            {DESIGN_FONTS.map((f) => (
              <option key={f.family} value={f.family}>
                {f.family}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="size">
            <input aria-label="Font size" type="number" min={4} max={2000} defaultValue={px(style.fontSize)} onBlur={(e) => set("fontSize", `${e.target.value}px`, "change the size")} onKeyDown={enter} className={input} />
          </Field>
          <Field label="weight">
            <select aria-label="Weight" value={WEIGHTS.includes(style.fontWeight) ? style.fontWeight : "400"} onChange={(e) => set("fontWeight", e.target.value, "change the weight")} className={input}>
              {WEIGHTS.map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
          </Field>
          <Field label="line height">
            <input aria-label="Line height" type="number" step={0.05} min={0.5} max={4} defaultValue={lineHeight} onBlur={(e) => set("lineHeight", e.target.value, "change the line height")} onKeyDown={enter} className={input} />
          </Field>
          <Field label="letter spacing">
            <input aria-label="Letter spacing" type="number" step={0.5} defaultValue={style.letterSpacing === "normal" ? 0 : parseFloat(style.letterSpacing)} onBlur={(e) => set("letterSpacing", `${e.target.value}px`, "change the spacing")} onKeyDown={enter} className={input} />
          </Field>
        </div>
        <div className="flex items-end gap-2">
          <Field label="colour">
            <input aria-label="Colour" type="color" value={toHex(style.color) || "#000000"} onChange={(e) => set("color", e.target.value, "change the colour")} className={`${input} w-12 p-0.5`} />
          </Field>
          <div role="group" aria-label="Align" className="ml-auto flex h-7 w-[108px] rounded-md bg-raised p-0.5">
            {(
              [
                ["left", AlignLeft],
                ["center", AlignCenter],
                ["right", AlignRight],
              ] as const
            ).map(([a, Icon]) => (
              <button key={a} type="button" aria-label={`Align ${a}`} aria-pressed={aligned(a)} onClick={() => set("textAlign", a, "align the text")} className={`grid flex-1 place-items-center rounded ${aligned(a) ? "bg-panel text-fg" : "text-fg3 hover:text-fg2"}`}>
                <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </Section>
      <Section title="fill">
        <div className="grid grid-cols-2 gap-2">
          <Field label="fill">
            <div className="flex gap-1">
              <input aria-label="Fill" type="color" value={toHex(style.backgroundColor) || "#ffffff"} onChange={(e) => set("backgroundColor", e.target.value, "change the fill")} className={`${input} p-0.5`} />
              <button type="button" title="No fill" onClick={() => set("backgroundColor", "transparent", "remove the fill")} className="h-7 flex-none rounded-md border border-line px-1.5 font-mono text-[10.5px] text-fg3 hover:text-fg">
                none
              </button>
            </div>
          </Field>
          <Field label="corner radius">
            <input aria-label="Corner radius" type="number" min={0} max={2000} defaultValue={px(style.borderRadius)} onBlur={(e) => set("borderRadius", `${e.target.value}px`, "change the radius")} onKeyDown={enter} className={input} />
          </Field>
          <Field label="opacity" wide>
            <input aria-label="Opacity" type="range" min={0} max={1} step={0.05} defaultValue={Number(style.opacity)} onPointerUp={(e) => set("opacity", (e.target as HTMLInputElement).value, "change the opacity")} onKeyUp={(e) => set("opacity", (e.target as HTMLInputElement).value, "change the opacity")} className="h-7 accent-[var(--color-sulfur)]" />
          </Field>
        </div>
      </Section>
      <Section title="align to the board">
        <div role="group" aria-label="Align to the board" className="flex h-8 gap-0.5 rounded-md bg-raised p-0.5">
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
              <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ))}
        </div>
      </Section>
      <Section title="arrange">
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={() => editor.reorder(path, "front")} className={action}>
            <ArrowUpToLine size={13} strokeWidth={1.75} aria-hidden="true" />
            Forward
          </button>
          <button type="button" onClick={() => editor.reorder(path, "back")} className={action}>
            <ArrowDownToLine size={13} strokeWidth={1.75} aria-hidden="true" />
            Back
          </button>
          <button type="button" onClick={() => editor.duplicate(path)} className={action}>
            <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
            Duplicate
          </button>
          <button type="button" onClick={() => editor.remove(path)} className={`${action} hover:border-lava hover:text-lava`}>
            <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
            Delete
          </button>
        </div>
      </Section>
    </div>
  )
}

// BoardSettings: the design board itself, when no element is selected.
function BoardSettings({ design, editor, onChange }: { design: DesignBoard; editor: DesignEditor | null; onChange: (change: { name?: string; width?: number; height?: number }, label: string) => void }) {
  const [code, setCode] = useState(false)
  const [bg, setBg] = useState(() => toHex(editor?.backgroundOf() ?? "") || "#ffffff")
  useEffect(() => setBg(toHex(editor?.backgroundOf() ?? "") || "#ffffff"), [editor, design.html, design.css])
  const size = (w: number, h: number) => (w !== design.width || h !== design.height) && onChange({ width: w, height: h }, `resize the board to ${w}×${h}`)
  return (
    <div data-board-panel>
      <Section title="board">
        <Field label="name" wide>
          <input aria-label="Board name" defaultValue={design.name} onBlur={(e) => e.target.value.trim() && e.target.value !== design.name && onChange({ name: e.target.value }, "rename")} onKeyDown={enter} className={input} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="width">
            <input aria-label="Board width" type="number" min={16} max={8192} defaultValue={design.width} onBlur={(e) => size(Math.round(Number(e.target.value)), design.height)} onKeyDown={enter} className={input} />
          </Field>
          <Field label="height">
            <input aria-label="Board height" type="number" min={16} max={8192} defaultValue={design.height} onBlur={(e) => size(design.width, Math.round(Number(e.target.value)))} onKeyDown={enter} className={input} />
          </Field>
        </div>
        <Field label="size" wide>
          <select aria-label="Board size" value="" onChange={(e) => e.target.value && size(DESIGN_SIZES[e.target.value as keyof typeof DESIGN_SIZES].width, DESIGN_SIZES[e.target.value as keyof typeof DESIGN_SIZES].height)} className={input}>
            <option value="">{design.width}×{design.height}</option>
            {Object.entries(DESIGN_SIZES).map(([k, v]) => (
              <option key={k} value={k}>
                {v.name} · {v.width}×{v.height}
              </option>
            ))}
          </select>
        </Field>
        <Field label="background">
          <input
            aria-label="Background"
            type="color"
            value={bg}
            disabled={!editor}
            onChange={(e) => {
              setBg(e.target.value)
              editor?.setBackground(e.target.value)
            }}
            className={`${input} w-12 p-0.5`}
          />
        </Field>
      </Section>
      <Section title="made of">
        <button type="button" aria-expanded={code} onClick={() => setCode((c) => !c)} className="flex h-7 w-fit items-center gap-1.5 rounded-md border border-line px-2 text-[12px] text-fg2 hover:text-fg">
          <Code size={13} strokeWidth={1.75} aria-hidden="true" />
          {code ? "Hide the code" : "HTML and CSS"}
        </button>
        {code &&
          (
            [
              ["html", design.html],
              ["css", design.css],
            ] as const
          ).map(([label, text]) => (
            <div key={label} className="flex flex-col gap-1">
              <span className="text-[11px] text-fg3">{label}</span>
              <pre className="max-h-[220px] overflow-auto rounded-md bg-raised p-2 font-mono text-[11px] leading-[1.5] break-words whitespace-pre-wrap text-fg2">{text || " "}</pre>
            </div>
          ))}
      </Section>
      <p className="px-4 pb-4 font-mono text-[11px] leading-[1.6] text-fg3">
        double-click text to edit
        <br />
        alt: drag without snapping
        <br />
        ⌘D duplicate · ⌫ delete
      </p>
    </div>
  )
}
