// Builds jove design's native helpers, on macOS, into resources/bin/<arch>/,
// where the bundled tools live (resources/bin/README.md): jove-faces and
// jove-text, from native/ (Apple's Vision framework; docs/media-index.md).
//
//   node scripts/native.mjs          this Mac's architecture, if it changed
//   node scripts/native.mjs --all    arm64 and x64, for a release
//
// Elsewhere it does nothing: the import goes on without the faces lane.
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
if (process.platform !== "darwin") process.exit(0)

const helpers = [
  { name: "jove-faces", sources: ["native/faces/main.swift"] },
  { name: "jove-text", sources: ["native/text/main.swift"] },
]
const targets = { arm64: "arm64-apple-macos13", x64: "x86_64-apple-macos13" }
const arches = process.argv.includes("--all") ? Object.keys(targets) : [process.arch]

for (const arch of arches) {
  const target = targets[arch]
  if (!target) continue
  const dir = path.join(root, "resources", "bin", arch)
  fs.mkdirSync(dir, { recursive: true })
  for (const h of helpers) {
    const out = path.join(dir, h.name)
    const sources = h.sources.map((s) => path.join(root, s))
    const newest = Math.max(...sources.map((s) => fs.statSync(s).mtimeMs))
    if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= newest) continue
    const r = spawnSync("xcrun", ["swiftc", "-O", "-suppress-warnings", "-target", target, "-o", out, ...sources], { stdio: "inherit" })
    if (r.status !== 0) {
      // Without Xcode's command-line tools there's no helper; jove design still works.
      console.warn(`native: couldn't build ${h.name} for ${arch} (xcode-select --install gives the compiler); going on without it`)
      continue
    }
    console.log(`native: built ${path.relative(root, out)}`)
  }
}
