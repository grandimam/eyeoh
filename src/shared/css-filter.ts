// A look written once: a CSS filter (what the stage draws) turned into the
// ffmpeg chain that does the same to each pixel (what export renders), so
// the two can't drift (docs/runtime.md, "Effects as data"). The colour
// filters are matrices, as the Filter Effects spec defines them; export
// applies them with colorchannelmixer (several in a row multiplied into
// one) and the ones with an offset (contrast, invert) with lutrgb. A
// filter it can't do the same (blur, drop-shadow, url) gives null: that
// look keeps an ffmpeg chain written for it.

type Matrix = [number, number, number, number, number, number, number, number, number]

const IDENTITY: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1]

function mul(a: Matrix, b: Matrix): Matrix {
  // a after b
  const out = [] as unknown as Matrix
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!
  return out
}

function grayscale(a: number): Matrix {
  const k = 1 - Math.min(1, a)
  return [0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k, 0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k, 0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k]
}
function sepia(a: number): Matrix {
  const k = 1 - Math.min(1, a)
  return [0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k]
}
function saturate(s: number): Matrix {
  return [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]
}
function hueRotate(deg: number): Matrix {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ]
}

// cssFilterOps reads a CSS filter value into its functions, or null if one
// can't be read.
export function cssFilterOps(css: string): Array<{ fn: string; v: number }> | null {
  const ops: Array<{ fn: string; v: number }> = []
  const re = /([a-z-]+)\(\s*([^)]*)\)/g
  let rest = css.trim()
  if (!rest || rest === "none") return []
  for (const m of css.matchAll(re)) {
    const fn = m[1]!
    const raw = m[2]!.trim()
    let v: number
    if (fn === "hue-rotate") {
      const d = /^(-?[\d.]+)(deg|turn|rad)?$/.exec(raw)
      if (!d) return null
      v = Number(d[1]) * (d[2] === "turn" ? 360 : d[2] === "rad" ? 180 / Math.PI : 1)
    } else {
      const p = /^(-?[\d.]+)(%)?$/.exec(raw || "1")
      if (!p) return null
      v = Number(p[1]) / (p[2] ? 100 : 1)
    }
    if (!Number.isFinite(v)) return null
    ops.push({ fn, v })
    rest = rest.replace(m[0], "").trim()
  }
  return rest ? null : ops
}

const n = (v: number) => Number(v.toFixed(5)).toString()

// ffmpegForCss is a CSS filter as an ffmpeg chain that does the same to each
// pixel: null if it holds a filter that can't be done the same.
export function ffmpegForCss(css: string): string | null {
  const ops = cssFilterOps(css)
  if (!ops) return null
  const chain: string[] = []
  let m: Matrix = IDENTITY
  const flush = () => {
    if (m.every((v, i) => Math.abs(v - IDENTITY[i]!) < 1e-6)) return
    chain.push(`colorchannelmixer=rr=${n(m[0])}:rg=${n(m[1])}:rb=${n(m[2])}:gr=${n(m[3])}:gg=${n(m[4])}:gb=${n(m[5])}:br=${n(m[6])}:bg=${n(m[7])}:bb=${n(m[8])}`)
    m = IDENTITY
  }
  // lut: each channel as a·val + b (val 0–255), clipped.
  const lut = (a: number, b: number) => {
    flush()
    const e = `clip(val*${n(a)}+${n(b * 255)},0,255)`
    chain.push(`lutrgb=r='${e}':g='${e}':b='${e}'`)
  }
  for (const { fn, v } of ops) {
    if (fn === "grayscale") m = mul(grayscale(v), m)
    else if (fn === "sepia") m = mul(sepia(v), m)
    else if (fn === "saturate") m = mul(saturate(v), m)
    else if (fn === "hue-rotate") m = mul(hueRotate(v), m)
    else if (fn === "brightness") m = mul([v, 0, 0, 0, v, 0, 0, 0, v], m)
    else if (fn === "contrast") lut(v, 0.5 - 0.5 * v)
    else if (fn === "invert") lut(1 - 2 * Math.min(1, v), Math.min(1, v))
    else if (fn === "opacity") continue // video has no see-through
    else return null
  }
  flush()
  return chain.join(",") || "eq" // nothing to change: eq with its defaults
}

// previewFilter is how the stage draws a look so it matches export: an SVG
// filter in sRGB, built from the same matrices and offsets as the export's
// chain. (A CSS filter function is worked out in linear light by Chromium,
// which ffmpeg's chain isn't, so the two would differ.) defs is the filter
// to put in the page; filter is what goes in the CSS filter property. A
// look it can't build stays its own CSS.
export function previewFilter(css: string): { id: string | null; defs: string; filter: string } {
  const ops = cssFilterOps(css)
  if (!ops || ops.some((o) => !["grayscale", "sepia", "saturate", "hue-rotate", "brightness", "contrast", "invert", "opacity"].includes(o.fn))) return { id: null, defs: "", filter: css }
  const parts: string[] = []
  let m: Matrix = IDENTITY
  const flush = () => {
    if (m.every((v, i) => Math.abs(v - IDENTITY[i]!) < 1e-6)) return
    const row = (r: number) => `${n(m[r * 3]!)} ${n(m[r * 3 + 1]!)} ${n(m[r * 3 + 2]!)} 0 0`
    parts.push(`<feColorMatrix type="matrix" values="${row(0)} ${row(1)} ${row(2)} 0 0 0 1 0"/>`)
    m = IDENTITY
  }
  const lin = (a: number, b: number) => {
    flush()
    const f = (c: string) => `<feFunc${c} type="linear" slope="${n(a)}" intercept="${n(b)}"/>`
    parts.push(`<feComponentTransfer>${f("R")}${f("G")}${f("B")}</feComponentTransfer>`)
  }
  for (const { fn, v } of ops) {
    if (fn === "grayscale") m = mul(grayscale(v), m)
    else if (fn === "sepia") m = mul(sepia(v), m)
    else if (fn === "saturate") m = mul(saturate(v), m)
    else if (fn === "hue-rotate") m = mul(hueRotate(v), m)
    else if (fn === "brightness") m = mul([v, 0, 0, 0, v, 0, 0, 0, v], m)
    else if (fn === "contrast") lin(v, 0.5 - 0.5 * v)
    else if (fn === "invert") lin(1 - 2 * Math.min(1, v), Math.min(1, v))
  }
  flush()
  if (parts.length === 0) return { id: null, defs: "", filter: "" }
  let h = 0
  for (const ch of css) h = (h * 31 + ch.charCodeAt(0)) | 0
  const id = `jove-look-${(h >>> 0).toString(36)}`
  return { id, defs: `<filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">${parts.join("")}</filter>`, filter: `url(#${id})` }
}

// previewFlip is how the stage mirrors the picture for effects whose export
// flips it (hflip, vflip), which a CSS filter can't: a transform, while
// they're on. Several flips the same way cancel out.
export function previewFlip(chains: string[]): { x: boolean; y: boolean } {
  let x = false
  let y = false
  for (const c of chains) {
    if (/(^|,)\s*hflip\b/.test(c)) x = !x
    if (/(^|,)\s*vflip\b/.test(c)) y = !y
  }
  return { x, y }
}
