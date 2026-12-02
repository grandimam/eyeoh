// The fonts designs can use, bundled with jovio (all SIL Open Font License,
// from Fontsource): the canvas loads them from the app, export inlines the
// ones a design uses, so a design looks the same in both. The AI is told
// this list. scripts/fonts.mjs copies the files into the UI.
export interface DesignFont {
  family: string
  file: string // in the UI's fonts/ folder
  weights: string // the weight axis, as @font-face writes it
  use: string // when to reach for it, for the AI and the font menu
}

export const DESIGN_FONTS: DesignFont[] = [
  { family: "Inter", file: "inter.woff2", weights: "100 900", use: "neutral sans, clean layouts and small text" },
  { family: "Instrument Sans", file: "instrument-sans.woff2", weights: "400 700", use: "warm sans, friendly headlines and text" },
  { family: "Space Grotesk", file: "space-grotesk.woff2", weights: "300 700", use: "geometric, technical sans" },
  { family: "Bricolage Grotesque", file: "bricolage-grotesque.woff2", weights: "200 800", use: "expressive display sans for big headlines" },
  { family: "Archivo Black", file: "archivo-black.woff2", weights: "400", use: "very heavy display sans for thumbnails" },
  { family: "Fraunces", file: "fraunces.woff2", weights: "100 900", use: "soft, characterful serif headlines" },
  { family: "Playfair Display", file: "playfair-display.woff2", weights: "400 900", use: "classic editorial serif" },
  { family: "JetBrains Mono", file: "jetbrains-mono.woff2", weights: "100 800", use: "monospace, code and data" },
  { family: "Caveat", file: "caveat.woff2", weights: "400 700", use: "handwriting, notes and annotations" },
]

// fontFaces writes @font-face rules for fonts, each loaded from src(font).
export function fontFaces(fonts: DesignFont[], src: (f: DesignFont) => string): string {
  return fonts.map((f) => `@font-face{font-family:"${f.family}";src:url("${src(f)}") format("woff2");font-weight:${f.weights};font-style:normal;font-display:block}`).join("")
}

// fontsUsed lists the bundled fonts a design names in its CSS or HTML.
export function fontsUsed(...texts: string[]): DesignFont[] {
  const all = texts.join("\n").toLowerCase()
  return DESIGN_FONTS.filter((f) => all.includes(f.family.toLowerCase()))
}
