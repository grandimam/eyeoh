import { AlignCenter, AlignLeft, AlignRight, Trash2 } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { DESIGN_FONTS } from "../shared/fonts"
import type { DesignBoard } from "../shared/project"
import { firstFamily, parseBody, toHex, tree, type StyleProp } from "./design-dom"
import type { DesignEditor } from "./DesignSurface"

interface Props {
  design: DesignBoard
  selected: string | null // the selected element's path
  editor: DesignEditor | null
  onSelect: (path: string | null) => void
}

// The dock for a design board: its layers (the elements it's made of) and,
// for the selected one, its properties; or the HTML and CSS when nothing is
// selected. Changes save at once, each one step to undo.
export function DesignDock({ design, selected, editor, onSelect }: Props) {
  const items = useMemo(() => tree(parseBody(design.html)), [design.html])
  return (
    <section aria-label={design.name} data-design-dock className="flex h-[262px] flex-none border-t border-line bg-panel">
      <div className="flex w-[200px] flex-none flex-col gap-1 border-r border-line p-[18px]">
        <div className="truncate text-[15px] font-semibold">{design.name}</div>
        <div className="font-mono text-[11px] text-fg3">
          {design.width}×{design.height} · design
        </div>
        <div className="mt-auto flex flex-col gap-0.5 font-mono text-[11px] text-fg3">
          <span>double-click text to edit</span>
          <span>drop an image to place it</span>
          <span>⌘D duplicates · ⌫ deletes</span>
        </div>
      </div>
      <div role="tree" aria-label="Layers" className="flex w-[260px] flex-none flex-col overflow-y-auto border-r border-line py-3">
        <div className="px-4 pb-1.5 font-mono text-[11px] text-fg3">layers</div>
        {items.map((it) => (
          <button
            key={it.path}
            type="button"
            role="treeitem"
            aria-selected={it.path === selected}
            data-layer-path={it.path}
            onClick={() => onSelect(it.path)}
            className={`flex h-7 flex-none items-center gap-2 truncate pr-3 text-left text-[12.5px] ${it.path === selected ? "bg-sulfur-soft text-sulfur-ink" : "text-fg2 hover:bg-raised hover:text-fg"}`}
            style={{ paddingLeft: 16 + it.depth * 14 }}
          >
            <span className="font-mono text-[10.5px] text-fg3">{it.tag}</span>
            <span className="truncate">{it.label}</span>
          </button>
        ))}
      </div>
      <div className="min-w-0 flex-1">{selected && editor ? <Properties key={`${selected}:${design.html.length}`} path={selected} editor={editor} /> : <Code design={design} />}</div>
    </section>
  )
}

const WEIGHTS = ["300", "400", "500", "600", "700", "800", "900"]

function Properties({ path, editor }: { path: string; editor: DesignEditor }) {
  const [style, setStyle] = useState(() => editor.styleOf(path))
  // Read again after the design changes under it (the AI, undo).
  useEffect(() => setStyle(editor.styleOf(path)), [editor, path])
  if (!style) return <div className="p-[18px] font-mono text-[11px] text-fg3">that element is gone</div>
  const set = (prop: StyleProp, value: string, label: string) => {
    editor.setStyle(path, prop, value, label)
    setStyle(editor.styleOf(path))
  }
  const family = firstFamily(style.fontFamily)
  const px = (v: string) => Math.round(parseFloat(v) || 0)
  const field = "flex flex-col gap-1"
  const name = "font-mono text-[11px] text-fg3"
  const input = "h-7 rounded-md border border-line bg-panel px-2 text-[12.5px] text-fg outline-none focus:border-sulfur"
  const aligned = (a: string) => style.textAlign === a || (a === "left" && style.textAlign === "start")
  return (
    <div data-properties className="grid h-full grid-cols-[repeat(auto-fill,minmax(130px,1fr))] content-start gap-x-4 gap-y-3 overflow-y-auto px-[22px] pt-4 pb-3">
      <label className={`${field} col-span-2`}>
        <span className={name}>font</span>
        <select aria-label="Font" value={DESIGN_FONTS.some((f) => f.family === family) ? family : ""} onChange={(e) => e.target.value && set("fontFamily", `"${e.target.value}", sans-serif`, "change the font")} className={input}>
          <option value="">{family || "inherited"}</option>
          {DESIGN_FONTS.map((f) => (
            <option key={f.family} value={f.family}>
              {f.family}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        <span className={name}>size</span>
        <input aria-label="Font size" type="number" min={4} max={2000} defaultValue={px(style.fontSize)} onBlur={(e) => set("fontSize", `${e.target.value}px`, "change the size")} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className={input} />
      </label>
      <label className={field}>
        <span className={name}>weight</span>
        <select aria-label="Weight" value={WEIGHTS.includes(style.fontWeight) ? style.fontWeight : "400"} onChange={(e) => set("fontWeight", e.target.value, "change the weight")} className={input}>
          {WEIGHTS.map((w) => (
            <option key={w}>{w}</option>
          ))}
        </select>
      </label>
      <label className={field}>
        <span className={name}>colour</span>
        <input aria-label="Colour" type="color" value={toHex(style.color) || "#000000"} onChange={(e) => set("color", e.target.value, "change the colour")} className={`${input} p-0.5`} />
      </label>
      <div className={field}>
        <span className={name}>fill</span>
        <div className="flex gap-1">
          <input aria-label="Fill" type="color" value={toHex(style.backgroundColor) || "#ffffff"} onChange={(e) => set("backgroundColor", e.target.value, "change the fill")} className={`${input} w-full p-0.5`} />
          <button type="button" title="No fill" onClick={() => set("backgroundColor", "transparent", "remove the fill")} className="h-7 flex-none rounded-md border border-line px-1.5 font-mono text-[11px] text-fg3 hover:text-fg">
            none
          </button>
        </div>
      </div>
      <div className={field}>
        <span className={name}>align</span>
        <div role="group" aria-label="Align" className="flex h-7 w-fit rounded-md bg-raised p-0.5">
          {(
            [
              ["left", AlignLeft],
              ["center", AlignCenter],
              ["right", AlignRight],
            ] as const
          ).map(([a, Icon]) => (
            <button key={a} type="button" aria-label={`Align ${a}`} aria-pressed={aligned(a)} onClick={() => set("textAlign", a, "align the text")} className={`grid w-7 place-items-center rounded ${aligned(a) ? "bg-panel text-fg" : "text-fg3 hover:text-fg2"}`}>
              <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
      <label className={field}>
        <span className={name}>letter spacing</span>
        <input aria-label="Letter spacing" type="number" step={0.5} defaultValue={style.letterSpacing === "normal" ? 0 : parseFloat(style.letterSpacing)} onBlur={(e) => set("letterSpacing", `${e.target.value}px`, "change the spacing")} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className={input} />
      </label>
      <label className={field}>
        <span className={name}>opacity</span>
        <input aria-label="Opacity" type="range" min={0} max={1} step={0.05} defaultValue={Number(style.opacity)} onPointerUp={(e) => set("opacity", (e.target as HTMLInputElement).value, "change the opacity")} onKeyUp={(e) => set("opacity", (e.target as HTMLInputElement).value, "change the opacity")} className="h-7 accent-[var(--color-sulfur)]" />
      </label>
      <div className={field}>
        <span className={name}>element</span>
        <button type="button" onClick={() => editor.remove(path)} className="flex h-7 w-fit items-center gap-1.5 rounded-md border border-line px-2 text-[12.5px] text-fg2 hover:border-lava hover:text-lava">
          <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
          Delete
        </button>
      </div>
    </div>
  )
}

function Code({ design }: { design: DesignBoard }) {
  return (
    <div className="grid h-full min-w-0 grid-cols-2">
      {(
        [
          ["html", design.html],
          ["css", design.css],
        ] as const
      ).map(([label, text]) => (
        <div key={label} className="flex min-h-0 min-w-0 flex-col gap-2 border-r border-line px-[18px] pt-4 pb-3 last:border-r-0">
          <div className="font-mono text-[11px] text-fg3">{label}</div>
          <pre className="min-h-0 flex-1 overflow-auto font-mono text-[11.5px] leading-[1.55] break-words whitespace-pre-wrap text-fg2">{text || " "}</pre>
        </div>
      ))}
    </div>
  )
}
