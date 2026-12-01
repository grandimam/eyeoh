// Copies the fonts designs can use (src/shared/fonts.ts) into the UI's
// public folder, where the canvas loads them and export reads them. Run by
// `npm run build:ui` and `npm run dev`.
import fs from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const out = path.join(root, "src", "ui", "public", "fonts")
const files = {
  "inter.woff2": "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "instrument-sans.woff2": "@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2",
  "space-grotesk.woff2": "@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2",
  "bricolage-grotesque.woff2": "@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2",
  "archivo-black.woff2": "@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff2",
  "fraunces.woff2": "@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2",
  "playfair-display.woff2": "@fontsource-variable/playfair-display/files/playfair-display-latin-wght-normal.woff2",
  "jetbrains-mono.woff2": "@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
  "caveat.woff2": "@fontsource-variable/caveat/files/caveat-latin-wght-normal.woff2",
}
fs.mkdirSync(out, { recursive: true })
for (const [name, from] of Object.entries(files)) fs.copyFileSync(path.join(root, "node_modules", from), path.join(out, name))
console.log(`fonts: ${Object.keys(files).length} copied to src/ui/public/fonts`)
