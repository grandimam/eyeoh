// The library: looks, effects and transitions, each a small file, as Claude
// Code's skills are. A creator (or the agent) adds one by writing a file; no
// code changes, and every project can use it. Each says how it previews in
// the window (CSS) and how it exports (an ffmpeg filter), so what plays is
// what's exported.
//
// A file is Markdown with frontmatter:
//
//   ---
//   name: Teal & orange
//   kind: look                 (look | effect | transition)
//   description: Warm skin, cool shadows.
//   css: contrast(1.08) saturate(1.2) hue-rotate(-6deg)
//   overlay: radial-gradient(transparent 60%, rgba(0,0,0,.5))   (optional)
//   ffmpeg: eq=contrast=1.08:saturation=1.2,hue=h=-6
//   shape: steady              (steady | pulse: rises to the middle, falls)
//   duration: 600              (ms; effects and transitions)
//   ---
//   When to use it, for the agent.
//
// In ffmpeg, {from}, {to}, {mid} and {half} are the seconds it starts, ends,
// peaks and lasts half of, in the cut's time (for a pulse's expression).
// Built-ins ship with jove; the creator's own live in the library folder
// (every project) and a project's in .jovio/effects/.

export type EffectKind = "look" | "effect" | "transition"

export interface EffectDef {
  slug: string // its file's name: how boards refer to it
  name: string
  kind: EffectKind
  description: string
  css: string // CSS filter functions, for the preview; may be ""
  overlay: string // a CSS background drawn over the picture, for the preview; may be ""
  ffmpeg: string // the export's filter chain
  shape: "steady" | "pulse"
  durationMs: number // how long it lasts when put at the playhead or on a cut
  notes: string // the file's body: when to use it
  origin: "built-in" | "plugin" | "library" | "project"
}

// An effect on a board: the definition as it was applied (so the project
// exports the same anywhere), and when, in the cut's time.
export interface AppliedEffect {
  id: string
  slug: string
  name: string
  kind: EffectKind
  css: string
  overlay: string
  ffmpeg: string
  shape: "steady" | "pulse"
  fromMs: number
  toMs: number | null // null: to the end (a look on the whole video)
}

// What the export may run: filters that change pixels and read nothing else.
const FILTERS = new Set([
  "eq", "colorbalance", "colorchannelmixer", "hue", "curves", "vignette", "noise", "gblur", "boxblur", "negate", "hflip", "vflip", "unsharp",
  "colortemperature", "vibrance", "lutyuv", "lutrgb", "chromashift", "rgbashift", "edgedetect", "pixelize", "drawbox", "colorize", "exposure", "lenscorrection",
])
const CSS_FN = /^(blur|brightness|contrast|grayscale|hue-rotate|invert|saturate|sepia)\(\s*-?\d*\.?\d+(px|deg|%)?\s*\)$/

// checkCss keeps CSS filter functions with plain numbers, nothing else.
export function checkCss(css: string): string {
  const parts = css.trim().split(/\s+(?![^(]*\))/).filter(Boolean)
  for (const p of parts) if (!CSS_FN.test(p)) throw new Error(`"${p}" isn't a CSS filter jove previews (blur, brightness, contrast, grayscale, hue-rotate, invert, saturate, sepia)`)
  return parts.join(" ")
}

// checkOverlay keeps a CSS background that loads nothing: colours and gradients.
export function checkOverlay(bg: string): string {
  const b = bg.trim()
  if (!b) return ""
  if (/url\(|[;{}<>\\]|expression|@import/i.test(b) || b.length > 400) throw new Error("an overlay is colours and gradients only")
  if (!/^(linear-gradient|radial-gradient|repeating-linear-gradient|repeating-radial-gradient|rgba?|hsla?|#)/i.test(b)) throw new Error("an overlay is a colour or a gradient")
  return b
}

// splitChain splits a filter chain on commas outside quotes.
export function splitChain(chain: string): string[] {
  const out: string[] = []
  let cur = ""
  let q: string | null = null
  for (const ch of chain) {
    if (q) {
      if (ch === q) q = null
    } else if (ch === "'" || ch === '"') q = ch
    else if (ch === ",") {
      out.push(cur.trim())
      cur = ""
      continue
    }
    cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

// checkFfmpeg keeps a chain of allowed filters, with no files, graph labels
// or commands in it.
export function checkFfmpeg(chain: string): string {
  const c = chain.trim()
  if (!c) throw new Error("it needs an ffmpeg filter to export")
  if (/[;[\]`\n\r]|\b(movie|amovie|sendcmd|zmq|file|filename|psfile)\b/i.test(c)) throw new Error("the ffmpeg filter can't name files, labels or commands")
  for (const f of splitChain(c)) {
    const name = /^([a-z0-9_]+)/i.exec(f)?.[1] ?? ""
    if (!FILTERS.has(name)) throw new Error(`"${name || f}" isn't a filter jove exports with (${[...FILTERS].join(", ")})`)
  }
  return c
}

// effectFrom checks a definition, from a file or from the agent.
export function effectFrom(slug: string, a: { name?: unknown; kind?: unknown; description?: unknown; css?: unknown; overlay?: unknown; ffmpeg?: unknown; shape?: unknown; duration?: unknown; notes?: unknown }, origin: EffectDef["origin"]): EffectDef {
  const s = effectSlug(slug)
  if (!s) throw new Error("an effect needs a name of letters, numbers and dashes")
  const kind = String(a.kind ?? "look") as EffectKind
  if (!["look", "effect", "transition"].includes(kind)) throw new Error(`"${String(a.kind)}" isn't a kind: look, effect or transition`)
  const css = checkCss(String(a.css ?? ""))
  const overlay = checkOverlay(String(a.overlay ?? ""))
  if (!css && !overlay) throw new Error("it needs css or an overlay to preview")
  const duration = Number(a.duration ?? (kind === "transition" ? 600 : 2000))
  return {
    slug: s,
    name: String(a.name ?? s).slice(0, 60),
    kind,
    description: String(a.description ?? "").slice(0, 200),
    css,
    overlay,
    ffmpeg: checkFfmpeg(String(a.ffmpeg ?? "")),
    shape: a.shape === "pulse" ? "pulse" : "steady",
    durationMs: Math.min(60_000, Math.max(100, Number.isFinite(duration) ? Math.round(duration) : 2000)),
    notes: String(a.notes ?? "").slice(0, 2000),
    origin,
  }
}

export function effectSlug(name: string): string {
  return name.toLowerCase().replace(/\.md$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
}

// parseEffectFile reads a library file.
export function parseEffectFile(slug: string, text: string, origin: EffectDef["origin"]): EffectDef {
  const m = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(text)
  if (!m) throw new Error("it needs frontmatter between --- lines")
  const fields: Record<string, string> = {}
  for (const line of m[1]!.split("\n")) {
    const kv = /^([a-z]+)\s*:\s*(.*)$/i.exec(line.trim())
    if (kv) fields[kv[1]!.toLowerCase()] = kv[2]!.trim()
  }
  return effectFrom(slug, { ...fields, notes: m[2]!.trim() }, origin)
}

// effectFile is a definition written as its file.
export function effectFile(d: Omit<EffectDef, "slug" | "origin">): string {
  const lines = [`name: ${d.name}`, `kind: ${d.kind}`, `description: ${d.description}`, `css: ${d.css}`]
  if (d.overlay) lines.push(`overlay: ${d.overlay}`)
  lines.push(`ffmpeg: ${d.ffmpeg}`, `shape: ${d.shape}`, `duration: ${d.durationMs}`)
  return `---\n${lines.join("\n")}\n---\n${d.notes ? `${d.notes}\n` : ""}`
}

const B = (slug: string, a: Parameters<typeof effectFrom>[1]) => effectFrom(slug, a, "built-in")

export const BUILT_IN_EFFECTS: EffectDef[] = [
  // Looks: the whole video, or part of it.
  B("warm", { name: "Warm", kind: "look", description: "Golden, friendly skin tones", css: "sepia(0.18) saturate(1.15) hue-rotate(-6deg)", ffmpeg: "colortemperature=temperature=5000,eq=saturation=1.12" }),
  B("cool", { name: "Cool", kind: "look", description: "Crisp, clean blue tint", css: "saturate(0.95) hue-rotate(12deg) brightness(1.02)", ffmpeg: "colortemperature=temperature=8000" }),
  B("teal-orange", { name: "Teal & orange", kind: "look", description: "Warm skin, cool shadows: the cinematic look", css: "contrast(1.1) saturate(1.25) sepia(0.1) hue-rotate(-8deg)", ffmpeg: "eq=contrast=1.1:saturation=1.25,colorbalance=rs=-0.06:bs=0.08:rh=0.08:bh=-0.06" }),
  B("punchy", { name: "Punchy", kind: "look", description: "More contrast and colour, for thumbnails-in-motion energy", css: "contrast(1.18) saturate(1.35)", ffmpeg: "eq=contrast=1.18:saturation=1.35" }),
  B("faded", { name: "Faded film", kind: "look", description: "Soft, lifted blacks and muted colour", css: "contrast(0.88) saturate(0.8) brightness(1.06) sepia(0.12)", ffmpeg: "eq=contrast=0.88:saturation=0.8:brightness=0.03,curves=preset=lighter" }),
  B("noir", { name: "Noir", kind: "look", description: "Black and white with bite", css: "grayscale(1) contrast(1.25)", ffmpeg: "hue=s=0,eq=contrast=1.25" }),
  B("vintage", { name: "Vintage", kind: "look", description: "Old print: warm, soft, vignetted", css: "sepia(0.45) contrast(0.95) saturate(0.85)", overlay: "radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.45))", ffmpeg: "curves=preset=vintage,vignette=PI/5" }),
  B("vignette", { name: "Vignette", kind: "look", description: "Darker edges that pull the eye to the middle", css: "brightness(1)", overlay: "radial-gradient(ellipse at center, transparent 50%, rgba(0,0,0,0.55))", ffmpeg: "vignette=PI/4" }),
  // Effects: a moment of the video, from the playhead.
  B("blur", { name: "Blur", kind: "effect", description: "Soft focus: hide something, or ease into a scene", css: "blur(8px)", ffmpeg: "gblur=sigma=12", duration: 2000 }),
  B("black-white", { name: "Black & white", kind: "effect", description: "Drain the colour for a moment: a flashback, a pause", css: "grayscale(1)", ffmpeg: "hue=s=0", duration: 3000 }),
  B("invert", { name: "Invert", kind: "effect", description: "Negative colours: a jolt", css: "invert(1)", ffmpeg: "negate", duration: 500 }),
  B("grain", { name: "Film grain", kind: "effect", description: "Texture, as on film", css: "contrast(1.05)", overlay: "repeating-radial-gradient(circle at 30% 40%, rgba(255,255,255,0.05) 0 1px, transparent 1px 3px)", ffmpeg: "noise=alls=18:allf=t+u", duration: 4000 }),
  B("glow", { name: "Glow", kind: "effect", description: "Dreamy, bright and soft", css: "brightness(1.15) saturate(1.2) blur(1px)", ffmpeg: "eq=brightness=0.06:saturation=1.2,gblur=sigma=1.5", duration: 2000 }),
  B("mirror", { name: "Mirror", kind: "effect", description: "Flip the picture left to right", css: "brightness(1)", ffmpeg: "hflip", duration: 2000 }),
  // Transitions: on a cut, over its middle.
  B("dip-black", { name: "Dip to black", kind: "transition", description: "Out to black and back: a change of scene", css: "brightness(1)", overlay: "#000", shape: "pulse", ffmpeg: "eq=brightness='-clip(1-abs(t-{mid})/{half},0,1)':contrast='1-clip(1-abs(t-{mid})/{half},0,1)':saturation='1-clip(1-abs(t-{mid})/{half},0,1)':eval=frame", duration: 700 }),
  B("dip-white", { name: "Dip to white", kind: "transition", description: "Out to white and back: bright, upbeat", css: "brightness(1)", overlay: "#fff", shape: "pulse", ffmpeg: "eq=brightness='clip(1-abs(t-{mid})/{half},0,1)':contrast='1-clip(1-abs(t-{mid})/{half},0,1)':saturation='1-clip(1-abs(t-{mid})/{half},0,1)':eval=frame", duration: 600 }),
  B("flash", { name: "Flash", kind: "transition", description: "A quick white flash on the cut: punchy", css: "brightness(1)", overlay: "#fff", shape: "pulse", ffmpeg: "eq=brightness='0.8*clip(1-abs(t-{mid})/{half},0,1)':contrast='1-0.8*clip(1-abs(t-{mid})/{half},0,1)':eval=frame", duration: 250 }),
]

// strengthAt is how strongly an applied effect shows at a moment of the cut
// (0 to 1): steady while it lasts, a pulse peaking in its middle.
export function strengthAt(e: Pick<AppliedEffect, "fromMs" | "toMs" | "shape">, ms: number, totalMs: number): number {
  const to = e.toMs ?? totalMs
  if (ms < e.fromMs || ms > to) return 0
  if (e.shape !== "pulse") return 1
  const half = (to - e.fromMs) / 2
  return half > 0 ? Math.max(0, 1 - Math.abs(ms - (e.fromMs + half)) / half) : 0
}

// exportChain is an applied effect's filter chain for export: its times put
// in, each filter on only while it lasts.
export function exportChain(e: Pick<AppliedEffect, "ffmpeg" | "fromMs" | "toMs">, totalMs: number): string {
  const from = e.fromMs / 1000
  const to = (e.toMs ?? totalMs) / 1000
  const n = (x: number) => x.toFixed(3)
  const chain = checkFfmpeg(e.ffmpeg).replace(/\{from\}/g, n(from)).replace(/\{to\}/g, n(to)).replace(/\{mid\}/g, n((from + to) / 2)).replace(/\{half\}/g, n(Math.max(0.001, (to - from) / 2)))
  if (e.toMs === null && e.fromMs === 0) return chain // the whole video
  return splitChain(chain)
    .map((f) => `${f}${f.includes("=") ? ":" : "="}enable='between(t,${n(from)},${n(to)})'`)
    .join(",")
}

// placeEffect puts a definition on a board's cut: a look over all of it (or
// the range asked for), an effect from the playhead for its length, a
// transition centred on the cut nearest the playhead. It returns the board's
// effects with it added.
export function placeEffect(effects: AppliedEffect[], clips: Array<{ inMs: number; outMs: number }>, def: EffectDef, atMs: number, range?: { fromMs: number; toMs: number }): { effects: AppliedEffect[]; added: AppliedEffect } {
  let total = 0
  const cuts: number[] = []
  for (const c of clips) {
    if (total > 0) cuts.push(total)
    total += c.outMs - c.inMs
  }
  if (total <= 0) throw new Error("the video has nothing left to play")
  const clamp = (x: number) => Math.round(Math.min(Math.max(x, 0), total))
  let fromMs: number
  let toMs: number | null
  if (range) {
    fromMs = clamp(Math.min(range.fromMs, range.toMs))
    toMs = clamp(Math.max(range.fromMs, range.toMs))
    if (toMs - fromMs < 50) throw new Error("that range is too short")
  } else if (def.kind === "look") {
    fromMs = 0
    toMs = null
  } else if (def.kind === "transition") {
    if (cuts.length === 0) throw new Error("a transition goes on a cut, and this video has none: cut something first, or use an effect")
    const cut = cuts.reduce((a, b) => (Math.abs(b - atMs) < Math.abs(a - atMs) ? b : a))
    fromMs = clamp(cut - def.durationMs / 2)
    toMs = clamp(cut + def.durationMs / 2)
  } else {
    fromMs = clamp(atMs)
    toMs = clamp(atMs + def.durationMs)
    if (toMs - fromMs < 50) fromMs = clamp(total - def.durationMs)
  }
  // A look on the whole video replaces the look that was there.
  const kept = def.kind === "look" && toMs === null ? effects.filter((e) => !(e.kind === "look" && e.toMs === null)) : effects
  let n = 1
  while (effects.some((e) => e.id === `fx${n}`)) n++
  const added: AppliedEffect = { id: `fx${n}`, slug: def.slug, name: def.name, kind: def.kind, css: def.css, overlay: def.overlay, ffmpeg: def.ffmpeg, shape: def.shape, fromMs, toMs }
  return { effects: [...kept, added], added }
}
