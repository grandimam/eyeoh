// Plugins (docs/plugins.md): a folder that adds to what jove design can do,
// for every project (~/.jovio/plugins/<name>/) or one (.jovio/plugins/<name>/
// in its folder), as Claude Code's plugins bundle skills, commands and
// servers. Each kind inside is read by the code that reads it elsewhere, so
// a plugin's look is a look like any other:
//
//   plugin.json     { "name", "version", "description", "analyzers": { "<lane>": { "command", "version", "kind", "needs" } } }
//   effects/*.md    looks, effects and transitions (src/shared/library.ts)
//   recipes/*.md    slash commands (src/shared/recipes.ts)
//   components/*.json  graphics with fields (src/shared/components.ts)
//
// What draws stays declarative (CSS, HTML without scripts, ffmpeg filters
// from the allowed set, all checked as the library's are); what runs code
// (an analyzer) runs in its own process, seeing only what it's handed.
import fs from "node:fs"
import path from "node:path"
import type { CustomComponent } from "../shared/components"
import type { AnalyzerChoices, AnalyzerSetting } from "../shared/lanes"
import type { EffectDef } from "../shared/library"
import { recipeFile, type Recipe } from "../shared/recipes"
import { readEffectDir } from "./projects"

export interface Plugin {
  name: string
  version: string
  description: string
  dir: string
  scope: "library" | "project"
  analyzers: AnalyzerChoices
}

// findPlugins is every plugin in these folders (each a folder of plugins),
// in order: a later one of the same name replaces an earlier.
export function findPlugins(where: Array<{ dir: string; scope: Plugin["scope"] }>): Plugin[] {
  const byName = new Map<string, Plugin>()
  for (const { dir, scope } of where) {
    let names: string[] = []
    try {
      names = fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isDirectory())
    } catch {
      continue
    }
    for (const n of names.sort()) {
      const root = path.join(dir, n)
      let m: Record<string, unknown> = {}
      try {
        m = JSON.parse(fs.readFileSync(path.join(root, "plugin.json"), "utf8")) as Record<string, unknown>
      } catch {
        continue // a folder without a manifest isn't a plugin
      }
      const name = typeof m.name === "string" && m.name.trim() ? m.name.trim().slice(0, 60) : n
      byName.set(name, { name, version: typeof m.version === "string" ? m.version.slice(0, 20) : "0", description: typeof m.description === "string" ? m.description.slice(0, 300) : "", dir: root, scope, analyzers: analyzersOf(root, m.analyzers) })
    }
  }
  return [...byName.values()]
}

// analyzersOf is a manifest's analyzers, their commands found in the plugin.
function analyzersOf(root: string, raw: unknown): AnalyzerChoices {
  if (!raw || typeof raw !== "object") return {}
  const out: AnalyzerChoices = {}
  for (const [lane, v] of Object.entries(raw as Record<string, unknown>)) {
    const a = v as Record<string, unknown>
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(lane) || !a || typeof a.command !== "string") continue
    // A plugin's command is its own: inside its folder.
    const command = path.resolve(root, a.command)
    if (!command.startsWith(root + path.sep)) continue
    const s: Extract<AnalyzerSetting, { command: string }> = { command }
    if (Array.isArray(a.args)) s.args = a.args.filter((x): x is string => typeof x === "string").slice(0, 20)
    if (typeof a.version === "number") s.version = a.version
    if (a.kind === "fact" || a.kind === "judgement") s.kind = a.kind
    if (Array.isArray(a.needs)) s.needs = a.needs.filter((x): x is string => typeof x === "string").slice(0, 10)
    out[lane] = s
  }
  return out
}

// pluginEffects is the looks, effects and transitions the plugins bring.
export function pluginEffects(plugins: Plugin[]): EffectDef[] {
  return plugins.flatMap((p) => readEffectDir(path.join(p.dir, "effects"), "plugin"))
}

// pluginRecipes is the recipes the plugins bring.
export function pluginRecipes(plugins: Plugin[]): Recipe[] {
  return plugins.flatMap((p) => {
    const dir = path.join(p.dir, "recipes")
    try {
      return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".md"))
        .sort()
        .map((f) => recipeFile(f.slice(0, -3), fs.readFileSync(path.join(dir, f), "utf8")))
    } catch {
      return []
    }
  })
}

// pluginComponents is the graphics the plugins bring.
export function pluginComponents(plugins: Plugin[]): CustomComponent[] {
  return plugins.flatMap((p) => {
    const dir = path.join(p.dir, "components")
    try {
      return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .flatMap((f) => {
          try {
            return [JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as CustomComponent]
          } catch {
            return []
          }
        })
    } catch {
      return []
    }
  })
}

// pluginAnalyzers is the lanes the plugins fill: the first plugin to name a
// lane has it.
export function pluginAnalyzers(plugins: Plugin[]): AnalyzerChoices {
  const out: AnalyzerChoices = {}
  for (const p of plugins) for (const [lane, s] of Object.entries(p.analyzers)) if (!(lane in out)) out[lane] = s
  return out
}
