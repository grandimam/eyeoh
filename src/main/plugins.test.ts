import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { findPlugins, pluginAnalyzers, pluginComponents, pluginEffects, pluginRecipes } from "./plugins"

describe("plugins", () => {
  let home: string
  let project: string
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "jove-plugins-"))
    project = fs.mkdtempSync(path.join(os.tmpdir(), "jove-plugins-p-"))
  })
  afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true })
    fs.rmSync(project, { recursive: true, force: true })
  })
  const put = (root: string, file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text)
  }

  it("reads a plugin's looks, recipes, graphics and analyzers, each as its kind is read elsewhere", () => {
    const p = path.join(home, "retro-pack")
    put(p, "plugin.json", JSON.stringify({ name: "Retro pack", version: "1.2.0", description: "Looks from the 80s", analyzers: { speakers: { command: "bin/speakers", version: 2, needs: ["video"] }, escape: { command: "../../evil" } } }))
    put(p, "effects/neon.md", "---\nname: Neon\nkind: look\ndescription: Glowing\ncss: saturate(1.6)\nffmpeg: eq=saturation=1.6\n---\nFor nights.\n")
    put(p, "recipes/promo.md", "description: A 15-second promo\n\nMake a 15-second promo of $ARGUMENTS.\n")
    put(p, "components/badge.json", JSON.stringify({ kind: "badge", label: "Badge" }))
    put(home, "not-a-plugin/readme.txt", "no manifest")
    const plugins = findPlugins([{ dir: home, scope: "library" }])
    expect(plugins.map((x) => [x.name, x.version, x.scope])).toEqual([["Retro pack", "1.2.0", "library"]])
    expect(pluginEffects(plugins)).toEqual([expect.objectContaining({ slug: "neon", name: "Neon", kind: "look", origin: "plugin" })])
    expect(pluginRecipes(plugins)).toEqual([expect.objectContaining({ name: "promo" })])
    expect(pluginComponents(plugins)).toEqual([{ kind: "badge", label: "Badge" }])
    // Its command, inside the plugin; one reaching out of it is left out.
    expect(pluginAnalyzers(plugins)).toEqual({ speakers: { command: path.join(p, "bin", "speakers"), version: 2, needs: ["video"] } })
  })

  it("lets a project's plugin replace the creator's of the same name", () => {
    put(path.join(home, "pack"), "plugin.json", JSON.stringify({ name: "Pack", version: "1" }))
    put(path.join(project, "pack"), "plugin.json", JSON.stringify({ name: "Pack", version: "2" }))
    const plugins = findPlugins([{ dir: home, scope: "library" }, { dir: project, scope: "project" }])
    expect(plugins.map((x) => [x.name, x.version, x.scope])).toEqual([["Pack", "2", "project"]])
    expect(findPlugins([{ dir: path.join(home, "nowhere"), scope: "library" }])).toEqual([])
  })
})
