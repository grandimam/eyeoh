// Components: the pieces YouTube videos use again and again (a thumbnail, a
// title card, a lower third, an end screen, a callout, a logo, an image with
// a crop), made once, so neither the creator nor the AI builds them from
// scratch. Each is a kind with fields; it renders to plain HTML with inline
// styles, inside an <eyeoh-component> element that carries its kind and its
// fields, so a design stays plain HTML for the canvas and for export, and a
// component can be found and re-rendered by its id, here or in the window,
// without a full HTML parser (the tag is never nested in itself).
// Only what no component covers is written as HTML by hand.

export interface Brand {
  heading: string // a font family
  body: string
  colors: { background: string; text: string; accent: string }
  logo?: string // a URL, for a logo component
}

export const DEFAULT_BRAND: Brand = { heading: "Archivo Black", body: "Inter", colors: { background: "#111111", text: "#ffffff", accent: "#f2b33d" } }

export type FieldType = "text" | "longtext" | "color" | "image" | "number" | "choice"

export interface Field {
  key: string
  label: string
  type: FieldType
  choices?: string[] // for a choice
  min?: number
  max?: number
  step?: number
}

export type Props = Record<string, string | number>

export interface ComponentKind {
  kind: string
  label: string
  about: string // for the AI: what it's for
  fields: Field[]
  defaults: (brand: Brand) => Props
  // Where it sits when it's added: the whole frame, or a box in it.
  place: (width: number, height: number) => { x: number; y: number; width: number; height: number }
  render: (p: Props, brand: Brand, size: { width: number; height: number }) => string
}

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
const font = (f: string) => `'${String(f).replace(/['"<>;]/g, "")}'`
const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d)
const color = (v: unknown, d: string) => (/^#[0-9a-f]{3,8}$|^rgba?\([\d\s.,%]+\)$/i.test(String(v)) ? String(v) : d)
const url = (v: unknown) => (/^(eyeoh-media:|data:image\/)/.test(String(v)) ? String(v).replace(/"/g, "%22") : "")
const full = () => ({ x: 0, y: 0, width: 0, height: 0 }) // 0: the whole frame

// The image's look: its crop (per cent off each side), fit and adjustments,
// as CSS on the <img>, so changing them is changing fields, not code.
function imageStyle(p: Props): string {
  const crop = ["crop_top", "crop_right", "crop_bottom", "crop_left"].map((k) => `${Math.min(45, Math.max(0, num(p[k], 0)))}%`)
  const filters = [`brightness(${num(p.brightness, 100)}%)`, `contrast(${num(p.contrast, 100)}%)`, `saturate(${num(p.saturation, 100)}%)`, num(p.blur, 0) > 0 ? `blur(${num(p.blur, 0)}px)` : ""].filter(Boolean).join(" ")
  const flip = p.flip === "horizontal" ? "scale:-1 1;" : p.flip === "vertical" ? "scale:1 -1;" : ""
  const rotate = num(p.rotate, 0) ? `rotate:${num(p.rotate, 0)}deg;` : ""
  return `position:absolute;inset:0;width:100%;height:100%;object-fit:${p.fit === "contain" ? "contain" : "cover"};object-view-box:inset(${crop.join(" ")});filter:${filters};${flip}${rotate}border-radius:${num(p.radius, 0)}px;${p.shadow === "yes" ? "box-shadow:0 18px 50px rgba(0,0,0,.45);" : ""}`
}

const IMAGE_FIELDS: Field[] = [
  { key: "src", label: "Image", type: "image" },
  { key: "fit", label: "Fit", type: "choice", choices: ["cover", "contain"] },
  { key: "crop_top", label: "Crop top", type: "number", min: 0, max: 45 },
  { key: "crop_right", label: "Crop right", type: "number", min: 0, max: 45 },
  { key: "crop_bottom", label: "Crop bottom", type: "number", min: 0, max: 45 },
  { key: "crop_left", label: "Crop left", type: "number", min: 0, max: 45 },
  { key: "brightness", label: "Brightness", type: "number", min: 0, max: 200, step: 5 },
  { key: "contrast", label: "Contrast", type: "number", min: 0, max: 200, step: 5 },
  { key: "saturation", label: "Saturation", type: "number", min: 0, max: 200, step: 5 },
  { key: "blur", label: "Blur", type: "number", min: 0, max: 40 },
  { key: "flip", label: "Flip", type: "choice", choices: ["none", "horizontal", "vertical"] },
  { key: "rotate", label: "Rotate", type: "choice", choices: ["0", "90", "180", "270"] },
  { key: "radius", label: "Corners", type: "number", min: 0, max: 400 },
  { key: "shadow", label: "Shadow", type: "choice", choices: ["no", "yes"] },
]
const IMAGE_DEFAULTS: Props = { src: "", fit: "cover", crop_top: 0, crop_right: 0, crop_bottom: 0, crop_left: 0, brightness: 100, contrast: 100, saturation: 100, blur: 0, flip: "none", rotate: "0", radius: 0, shadow: "no" }

export const COMPONENTS: ComponentKind[] = [
  {
    kind: "image",
    label: "Image",
    about: "a picture (a frame, a photo, a logo file) with its crop, fit and adjustments as fields: crop per cent off each side, brightness, contrast, saturation, blur, flip, rotate, corners, shadow",
    fields: IMAGE_FIELDS,
    defaults: () => ({ ...IMAGE_DEFAULTS }),
    place: (w, h) => ({ x: Math.round(w * 0.2), y: Math.round(h * 0.2), width: Math.round(w * 0.6), height: Math.round(h * 0.6) }),
    render: (p) => (url(p.src) ? `<img src="${url(p.src)}" alt="" style="${imageStyle(p)}">` : `<div style="position:absolute;inset:0;display:grid;place-items:center;background:#2a2a2a;color:#999;font:600 24px ${font("Inter")}">image</div>`),
  },
  {
    kind: "thumbnail",
    label: "Thumbnail",
    about: "a YouTube thumbnail filling the board: a picture (a face or a striking frame) darkened toward one side, a big headline of four words at most on that side, an optional small kicker above it in the accent colour",
    fields: [
      { key: "image", label: "Picture", type: "image" },
      { key: "headline", label: "Headline", type: "text" },
      { key: "kicker", label: "Kicker", type: "text" },
      { key: "side", label: "Text side", type: "choice", choices: ["left", "right"] },
      { key: "darken", label: "Darken", type: "number", min: 0, max: 90, step: 5 },
      { key: "accent", label: "Accent", type: "color" },
    ],
    defaults: (b) => ({ image: "", headline: "Big headline", kicker: "", side: "left", darken: 60, accent: b.colors.accent }),
    place: full,
    render: (p, b, { width, height }) => {
      const side = p.side === "right" ? "right" : "left"
      const dark = Math.min(0.95, Math.max(0, num(p.darken, 60) / 100))
      const size = Math.round(height * 0.17)
      return [
        url(p.image) ? `<img src="${url(p.image)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">` : `<div style="position:absolute;inset:0;background:${b.colors.background}"></div>`,
        `<div style="pointer-events:none;position:absolute;inset:0;background:linear-gradient(to ${side === "left" ? "right" : "left"},rgba(0,0,0,${dark}) 0%,rgba(0,0,0,${dark * 0.6}) 45%,rgba(0,0,0,0) 75%)"></div>`,
        `<div style="pointer-events:none;position:absolute;top:0;bottom:0;${side}:${Math.round(width * 0.05)}px;width:${Math.round(width * 0.5)}px;display:flex;flex-direction:column;justify-content:center;gap:${Math.round(height * 0.02)}px;text-align:${side}">`,
        p.kicker ? `<div data-part="kicker" style="pointer-events:auto;font:700 ${Math.round(size * 0.32)}px ${font(b.body)};color:${color(p.accent, b.colors.accent)};text-transform:uppercase;letter-spacing:.06em">${esc(p.kicker)}</div>` : "",
        `<div data-part="headline" style="pointer-events:auto;font:400 ${size}px/0.95 ${font(b.heading)};color:${b.colors.text};text-transform:uppercase;letter-spacing:-.01em;text-shadow:0 6px 24px rgba(0,0,0,.5)">${esc(p.headline)}</div>`,
        `</div>`,
      ].join("")
    },
  },
  {
    kind: "title-card",
    label: "Title card",
    about: "a title and a subtitle, centred, over the video (transparent) or a solid or pictured background: the opening card of a video",
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "subtitle", label: "Subtitle", type: "text" },
      { key: "background", label: "Background", type: "choice", choices: ["none", "color", "image"] },
      { key: "image", label: "Picture", type: "image" },
      { key: "color", label: "Colour", type: "color" },
    ],
    defaults: (b) => ({ title: "Title", subtitle: "", background: "none", image: "", color: b.colors.background }),
    place: full,
    render: (p, b, { height }) => {
      const bg = p.background === "color" ? `<div style="position:absolute;inset:0;background:${color(p.color, b.colors.background)}"></div>` : p.background === "image" && url(p.image) ? `<img src="${url(p.image)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:brightness(55%)">` : ""
      return `${bg}<div style="pointer-events:none;position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${Math.round(height * 0.02)}px;text-align:center;padding:0 8%"><div data-part="title" style="pointer-events:auto;font:400 ${Math.round(height * 0.11)}px/1 ${font(b.heading)};color:${b.colors.text};text-shadow:0 4px 30px rgba(0,0,0,.45)">${esc(p.title)}</div>${p.subtitle ? `<div data-part="subtitle" style="pointer-events:auto;font:500 ${Math.round(height * 0.035)}px ${font(b.body)};color:${b.colors.text};opacity:.85">${esc(p.subtitle)}</div>` : ""}</div>`
    },
  },
  {
    kind: "lower-third",
    label: "Lower third",
    about: "a name and a role in a bar at the bottom left, introducing a speaker",
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "role", label: "Role", type: "text" },
      { key: "accent", label: "Accent", type: "color" },
    ],
    defaults: (b) => ({ name: "Name", role: "Role", accent: b.colors.accent }),
    place: full,
    render: (p, b, { width, height }) =>
      `<div style="position:absolute;left:${Math.round(width * 0.05)}px;bottom:${Math.round(height * 0.1)}px;display:flex;align-items:stretch;gap:0;box-shadow:0 10px 40px rgba(0,0,0,.35)"><div style="width:${Math.max(6, Math.round(height * 0.008))}px;background:${color(p.accent, b.colors.accent)}"></div><div style="background:${b.colors.background};padding:${Math.round(height * 0.018)}px ${Math.round(height * 0.03)}px"><div style="font:700 ${Math.round(height * 0.04)}px ${font(b.body)};color:${b.colors.text}">${esc(p.name)}</div>${p.role ? `<div style="font:500 ${Math.round(height * 0.024)}px ${font(b.body)};color:${b.colors.text};opacity:.7;margin-top:2px">${esc(p.role)}</div>` : ""}</div></div>`,
  },
  {
    kind: "end-screen",
    label: "End screen",
    about: "the last seconds of a video: a heading, two slots where YouTube puts the next videos, and a round subscribe slot",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "image", label: "Background", type: "image" },
      { key: "accent", label: "Accent", type: "color" },
    ],
    defaults: (b) => ({ heading: "Watch next", image: "", accent: b.colors.accent }),
    place: full,
    render: (p, b, { width, height }) => {
      const slotW = Math.round(width * 0.34)
      const slotH = Math.round(slotW * 9 / 16)
      const top = Math.round(height * 0.3)
      const bg = url(p.image) ? `<img src="${url(p.image)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:brightness(35%) blur(6px)">` : `<div style="position:absolute;inset:0;background:${b.colors.background}"></div>`
      const slot = (x: number) => `<div style="position:absolute;left:${x}px;top:${top}px;width:${slotW}px;height:${slotH}px;border:3px dashed rgba(255,255,255,.35);border-radius:12px"></div>`
      return `${bg}<div data-part="heading" style="position:absolute;left:0;right:0;top:${Math.round(height * 0.12)}px;text-align:center;font:400 ${Math.round(height * 0.07)}px ${font(b.heading)};color:${b.colors.text}">${esc(p.heading)}</div>${slot(Math.round(width * 0.08))}${slot(Math.round(width * 0.58))}<div style="position:absolute;left:50%;top:${top + slotH + Math.round(height * 0.06)}px;width:${Math.round(height * 0.14)}px;height:${Math.round(height * 0.14)}px;margin-left:-${Math.round(height * 0.07)}px;border-radius:50%;border:4px solid ${color(p.accent, b.colors.accent)}"></div>`
    },
  },
  {
    kind: "callout",
    label: "Callout",
    about: "draws the eye to something: an arrow, a circle or a box, with an optional label, in the accent colour; its position and size are the component's box",
    fields: [
      { key: "shape", label: "Shape", type: "choice", choices: ["circle", "box", "arrow"] },
      { key: "label", label: "Label", type: "text" },
      { key: "accent", label: "Colour", type: "color" },
    ],
    defaults: (b) => ({ shape: "circle", label: "", accent: b.colors.accent }),
    place: (w, h) => ({ x: Math.round(w * 0.4), y: Math.round(h * 0.35), width: Math.round(w * 0.2), height: Math.round(h * 0.3) }),
    render: (p, b, { height }) => {
      const c = color(p.accent, b.colors.accent)
      const stroke = Math.max(4, Math.round(height * 0.008))
      const shape =
        p.shape === "arrow"
          ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible"><path d="M8 92 L80 20" stroke="${c}" stroke-width="${stroke}" vector-effect="non-scaling-stroke" fill="none" stroke-linecap="round"/><path d="M58 18 L84 16 L82 42" stroke="${c}" stroke-width="${stroke}" vector-effect="non-scaling-stroke" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`
          : `<div style="position:absolute;inset:0;border:${stroke}px solid ${c};border-radius:${p.shape === "box" ? "14px" : "50%"};box-shadow:0 0 0 ${Math.round(stroke / 2)}px rgba(0,0,0,.25)"></div>`
      return `${shape}${p.label ? `<div style="position:absolute;left:50%;top:100%;transform:translate(-50%,${Math.round(height * 0.015)}px);white-space:nowrap;background:${c};color:#111;font:700 ${Math.round(height * 0.03)}px ${font(b.body)};padding:4px 12px;border-radius:8px">${esc(p.label)}</div>` : ""}`
    },
  },
  {
    kind: "logo",
    label: "Logo",
    about: "the channel's logo in a corner, as a watermark",
    fields: [
      { key: "image", label: "Logo", type: "image" },
      { key: "corner", label: "Corner", type: "choice", choices: ["top-right", "top-left", "bottom-right", "bottom-left"] },
      { key: "size", label: "Size", type: "number", min: 4, max: 40 },
      { key: "opacity", label: "Opacity", type: "number", min: 10, max: 100, step: 5 },
    ],
    defaults: (b) => ({ image: b.logo ?? "", corner: "top-right", size: 10, opacity: 85 }),
    place: full,
    render: (p, _b, { width }) => {
      const [v, h] = String(p.corner || "top-right").split("-")
      const m = Math.round(width * 0.03)
      const w = Math.round((width * num(p.size, 10)) / 100)
      return url(p.image) ? `<img src="${url(p.image)}" alt="" style="position:absolute;${v === "bottom" ? "bottom" : "top"}:${m}px;${h === "left" ? "left" : "right"}:${m}px;width:${w}px;height:auto;opacity:${num(p.opacity, 85) / 100}">` : ""
    },
  },
]

// A project's own components: HTML the AI (or the creator) wrote once for
// something no built-in covers, saved with its fields so it's reused, never
// written again. Kept in .eyeoh/components/<kind>.json. The template is the
// HTML inside the component, with {{field}} where a field's value goes and
// {{brand.heading}}, {{brand.body}}, {{brand.background}}, {{brand.text}},
// {{brand.accent}} for the brand's.
export interface CustomComponent {
  kind: string
  label: string
  about: string
  fields: Field[]
  defaults: Props
  template: string
  box?: boolean // a box in the frame (else the whole frame)
}

let custom: ComponentKind[] = []

// registerComponents makes a project's own components known here.
export function registerComponents(list: CustomComponent[]) {
  custom = list.filter((c) => !COMPONENTS.some((b) => b.kind === c.kind)).map(customKind)
}

// allComponents: the built-ins, then the project's own.
export function allComponents(): ComponentKind[] {
  return [...COMPONENTS, ...custom]
}

export function componentKind(kind: string): ComponentKind | undefined {
  return allComponents().find((c) => c.kind === kind)
}

function customKind(c: CustomComponent): ComponentKind {
  return {
    kind: c.kind,
    label: c.label,
    about: c.about,
    fields: c.fields,
    defaults: () => ({ ...c.defaults }),
    place: c.box ? (w, h) => ({ x: Math.round(w * 0.25), y: Math.round(h * 0.25), width: Math.round(w * 0.5), height: Math.round(h * 0.5) }) : full,
    render: (p, b) => fillTemplate(c.template, c.fields, p, b),
  }
}

// fillTemplate puts fields' values and the brand into a template, each
// made safe for where it goes: text escaped, colours checked, pictures
// eyeoh's own only.
export function fillTemplate(template: string, fields: Field[], p: Props, b: Brand): string {
  const brand: Record<string, string> = { heading: font(b.heading), body: font(b.body), background: b.colors.background, text: b.colors.text, accent: b.colors.accent }
  return template
    .replace(/\{\{\s*brand\.(\w+)\s*\}\}/g, (_m, k: string) => brand[k] ?? "")
    .replace(/\{\{\s*([\w-]+)\s*\}\}/g, (_m, k: string) => {
      const f = fields.find((x) => x.key === k)
      const v = p[k]
      if (!f) return ""
      if (f.type === "image") return url(v)
      if (f.type === "color") return color(v, "#000000")
      if (f.type === "number") return String(num(v, 0))
      return esc(v)
    })
}

// customComponentFrom checks a component the AI or the creator saves.
export function customComponentFrom(raw: { kind: string; label: string; about: string; template: string; fields: Array<{ key: string; label: string; type: FieldType; default?: string | number; choices?: string[]; min?: number; max?: number }>; box?: boolean }): CustomComponent {
  const kind = raw.kind.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
  if (!kind) throw new Error("a component needs a name")
  if (COMPONENTS.some((c) => c.kind === kind)) throw new Error(`"${kind}" is a built-in component`)
  if (/<script|on\w+\s*=|javascript:/i.test(raw.template)) throw new Error("a component's HTML can't have scripts")
  const fields: Field[] = raw.fields.slice(0, 20).map((f) => ({ key: f.key.replace(/[^\w-]/g, "").slice(0, 30), label: f.label.slice(0, 40), type: f.type, ...(f.choices ? { choices: f.choices.slice(0, 12).map(String) } : {}), ...(f.min !== undefined ? { min: f.min } : {}), ...(f.max !== undefined ? { max: f.max } : {}) }))
  const defaults: Props = Object.fromEntries(raw.fields.map((f, i) => [fields[i]!.key, f.default ?? (f.type === "number" ? 0 : "")]))
  return { kind, label: raw.label.slice(0, 40) || kind, about: raw.about.slice(0, 300), fields, defaults, template: raw.template.slice(0, 50_000), ...(raw.box ? { box: true } : {}) }
}

// The props a kind takes, kept to its fields, with its defaults for the rest.
export function cleanProps(k: ComponentKind, props: Props, brand: Brand, base?: Props): Props {
  const out: Props = { ...k.defaults(brand), ...(base ?? {}) }
  for (const f of k.fields) {
    const v = props[f.key]
    if (v === undefined || v === null) continue
    if (f.type === "number") {
      const n = Number(v)
      if (Number.isFinite(n)) out[f.key] = Math.min(f.max ?? n, Math.max(f.min ?? n, n))
    } else if (f.type === "choice") {
      if (f.choices?.includes(String(v))) out[f.key] = String(v)
    } else if (f.type === "image") {
      // Only eyeoh's own pictures: nothing loads from the web.
      out[f.key] = url(v)
    } else out[f.key] = String(v).slice(0, 2000)
  }
  return out
}

const attr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const unattr = (v: string) => v.replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&quot;/g, '"').replace(/&amp;/g, "&")

// componentMarkup is a component as it sits in a design or a layer: its box
// (left, top, width, height in px; 0 width: the whole frame), its kind, id
// and fields, and what it renders to.
export function componentMarkup(k: ComponentKind, id: string, props: Props, brand: Brand, frame: { width: number; height: number }, box?: { x: number; y: number; width: number; height: number }): string {
  const b = box && box.width > 0 ? box : { x: 0, y: 0, width: frame.width, height: frame.height }
  const style = `display:block;position:absolute;left:${Math.round(b.x)}px;top:${Math.round(b.y)}px;width:${Math.round(b.width)}px;height:${Math.round(b.height)}px`
  const inner = k.render(props, brand, frame)
  return `<eyeoh-component data-component="${k.kind}" data-id="${attr(id)}" data-props="${attr(JSON.stringify(props))}" style="${style}">${inner}</eyeoh-component>`
}

export interface FoundComponent {
  id: string
  kind: string
  props: Props
  markup: string // the whole element, as it is in the html
  style: string // its own style: where it is
}

const PATTERN = /<eyeoh-component\b([^>]*)>[\s\S]*?<\/eyeoh-component>/g

// findComponents lists the components in some html.
export function findComponents(html: string): FoundComponent[] {
  const out: FoundComponent[] = []
  for (const m of html.matchAll(PATTERN)) {
    const attrs = m[1] ?? ""
    const get = (name: string) => unattr(new RegExp(`${name}="([^"]*)"`).exec(attrs)?.[1] ?? "")
    let props: Props = {}
    try {
      props = JSON.parse(get("data-props") || "{}") as Props
    } catch {
      // kept as none
    }
    out.push({ id: get("data-id"), kind: get("data-component"), props, markup: m[0], style: get("style") })
  }
  return out
}

// updateComponent re-renders a component in some html with new fields (or a
// new brand), keeping where it is: its own style, moves and all.
export function updateComponent(html: string, id: string, props: Props, brand: Brand, frame: { width: number; height: number }): string {
  const found = findComponents(html).find((c) => c.id === id)
  if (!found) throw new Error(`there's no component "${id}"`)
  const k = componentKind(found.kind)
  if (!k) throw new Error(`there's no kind of component "${found.kind}"`)
  const next = cleanProps(k, props, brand, found.props)
  const inner = keepPartMoves(found.markup, k.render(next, brand, frame))
  const markup = `<eyeoh-component data-component="${k.kind}" data-id="${attr(id)}" data-props="${attr(JSON.stringify(next))}" style="${attr(found.style)}">${inner}</eyeoh-component>`
  return html.replace(found.markup, () => markup)
}

// upgradeComponents redraws, with their own fields, components whose parts
// aren't the ones their kind draws now (saved before parts could move on
// their own, or with a part since dropped, such as a thumbnail's picture),
// so their headline can be picked and moved and nothing stays out of place. Where each sits stays. It returns the html as it was if none needed it.
export function upgradeComponents(html: string, brand: Brand, frame: { width: number; height: number }): string {
  let out = html
  const partsIn = (h: string) => new Set([...h.matchAll(/data-part="([a-z-]+)"/g)].map((m) => m[1]!))
  for (const c of findComponents(html)) {
    const k = componentKind(c.kind)
    if (!k) continue
    const want = partsIn(k.render(cleanProps(k, c.props, brand), brand, frame))
    const have = partsIn(c.markup)
    // Up to date: the parts it has are the parts it's drawn with now.
    if (have.size === want.size && [...have].every((p) => want.has(p))) continue
    if (want.size === 0 && have.size === 0) continue
    try {
      out = updateComponent(out, c.id, c.props, brand, frame)
    } catch {
      // left as it was
    }
  }
  return out
}

// keepPartMoves carries where the creator moved a component's parts (its
// headline, its picture: elements with data-part) into its markup drawn
// again with new fields.
export function keepPartMoves(before: string, inner: string): string {
  const moved = new Map<string, string>()
  for (const m of before.matchAll(/data-part="([a-z-]+)"[^>]*?style="([^"]*)"/g)) {
    const t = /(?:^|;)\s*translate:\s*([^;]+)/.exec(m[2]!)
    if (t) moved.set(m[1]!, t[1]!.trim())
  }
  if (moved.size === 0) return inner
  return inner.replace(/data-part="([a-z-]+)"([^>]*?)style="/g, (all, part: string, mid: string) => (moved.has(part) ? `data-part="${part}"${mid}style="translate: ${moved.get(part)}; ` : all))
}

// newComponentId is an id not used in some html.
export function newComponentId(html: string): string {
  const used = new Set(findComponents(html).map((c) => c.id))
  let n = 1
  while (used.has(`c${n}`)) n++
  return `c${n}`
}

// parseBrand reads the brand from EYEOH.md's "Brand" section: lines like
// "- Heading font: Archivo Black", "- Body font: Inter", "- Colours: #111111,
// #ffffff, #f2b33d" (background, text, accent) and "- Logo: logo.png".
// Anything left out keeps its default; logo is a file in the folder,
// turned into a URL by toUrl.
export function parseBrand(notes: string, toUrl: (file: string) => string | undefined = () => undefined): Brand {
  const section = /^##\s*Brand\s*$([\s\S]*?)(?=^##\s|$(?![\s\S]))/im.exec(notes)?.[1] ?? ""
  const line = (name: RegExp) => new RegExp(`^\\s*-\\s*${name.source}\\s*:\\s*(.+?)\\s*$`, "im").exec(section)?.[1]?.replace(/<!--.*?-->/g, "").trim()
  const heading = line(/heading\s+font/)
  const body = line(/body\s+font/)
  const colours = (line(/colou?rs?/) ?? "").match(/#[0-9a-f]{3,8}\b/gi) ?? []
  const logo = line(/logo/)
  return {
    heading: heading || DEFAULT_BRAND.heading,
    body: body || DEFAULT_BRAND.body,
    colors: { background: colours[0] ?? DEFAULT_BRAND.colors.background, text: colours[1] ?? DEFAULT_BRAND.colors.text, accent: colours[2] ?? DEFAULT_BRAND.colors.accent },
    ...(logo ? { logo: toUrl(logo.replace(/^@/, "")) } : {}),
  }
}

// brandSection is the "Brand" section of EYEOH.md, written from a brand.
export function brandSection(b: { heading?: string; body?: string; colors?: Partial<Brand["colors"]>; logo?: string }, current: Brand): string {
  const c = { ...current.colors, ...(b.colors ?? {}) }
  return ["## Brand", `- Heading font: ${b.heading ?? current.heading}`, `- Body font: ${b.body ?? current.body}`, `- Colours: ${c.background}, ${c.text}, ${c.accent} (background, text, accent)`, ...(b.logo ? [`- Logo: ${b.logo}`] : [])].join("\n")
}
