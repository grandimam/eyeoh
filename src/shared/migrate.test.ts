import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { migrateProject, NewerProjectError } from "./migrate"
import { Project, PROJECT_FORMAT } from "./project"

const fixtures = path.join(__dirname, "fixtures")

describe("opening a project saved by another version", () => {
  it("opens a sample of every format there's been, with nothing lost", () => {
    const samples = fs.readdirSync(fixtures).filter((f) => /^project-format-\d+\.json$/.test(f))
    // A sample of the current format must be there: changing the schema so
    // old files can't be read means bumping the format and adding one.
    expect(samples).toContain(`project-format-${PROJECT_FORMAT}.json`)
    for (const f of samples) {
      const raw = JSON.parse(fs.readFileSync(path.join(fixtures, f), "utf8")) as Record<string, unknown>
      const { project, from } = migrateProject(raw)
      expect(from).toBe(Number(/\d+/.exec(f)![0]))
      const parsed = Project.safeParse(project)
      expect(parsed.success, `${f}: ${parsed.success ? "" : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`).toBe(true)
      if (from === PROJECT_FORMAT) expect(parsed.data).toEqual(raw) // read as saved: nothing dropped or changed
    }
  })

  it("brings an old file up step by step, and refuses one it has no step for", () => {
    const steps = {
      1: (p: Record<string, unknown>) => ({ ...p, title: p.name }),
      2: (p: Record<string, unknown>) => {
        const { title, ...rest } = p
        return { ...rest, heading: String(title).toUpperCase() }
      },
    }
    expect(migrateProject({ format: 1, name: "demo" }, steps, 3)).toEqual({ project: { format: 3, name: "demo", heading: "DEMO" }, from: 1 })
    expect(migrateProject({ format: 3, name: "demo" }, steps, 3).project).toEqual({ format: 3, name: "demo" })
    expect(() => migrateProject({ format: 1 }, { 2: steps[2] }, 3)).toThrow(/format 1 can't be opened/)
  })

  it("won't open one from a newer jove design, or something that isn't a project", () => {
    expect(() => migrateProject({ format: PROJECT_FORMAT + 1 })).toThrow(NewerProjectError)
    expect(() => migrateProject({ format: PROJECT_FORMAT + 1 })).toThrow(/newer jove design/)
    expect(() => migrateProject([])).toThrow(/isn't a project/)
    expect(() => migrateProject({ name: "x" })).toThrow(/no format/)
  })
})
