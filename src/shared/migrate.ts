// Migrations (docs/program.md, "The format"): project.json says which
// version of the schema it was saved in, and an old one is brought up to
// date step by step when it's opened, so a project always opens in a newer
// jove design. One from a newer jove design than this one isn't opened at
// all, rather than read wrong and saved over.
//
// Changing the schema so an old file can't be read as it is (a field
// renamed, moved or made required): bump PROJECT_FORMAT, add the step from
// the format before here, and add a sample file of the new format to
// src/shared/fixtures; the samples of every format must keep opening
// (migrate.test.ts). A new optional field needs none of it.
import { PROJECT_FORMAT } from "./project"

type Json = Record<string, unknown>

// MIGRATIONS: the step from each format to the next, by the format it reads.
// Format 1 was before recordings were imported (no file of it was kept), so
// the steps start at 2.
export const MIGRATIONS: Record<number, (p: Json) => Json> = {}

export class NewerProjectError extends Error {
  constructor(readonly format: number) {
    super(`this project was saved by a newer jove design (format ${format}; this one reads up to ${PROJECT_FORMAT}): update jove design to open it`)
  }
}

// migrateProject brings a saved project.json up to the current format: the
// project as JSON (still to be checked by Project.parse), and the format it
// was saved in.
export function migrateProject(raw: unknown, steps: Record<number, (p: Json) => Json> = MIGRATIONS, current: number = PROJECT_FORMAT): { project: Json; from: number } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("project.json isn't a project")
  const from = (raw as Json).format
  if (typeof from !== "number" || !Number.isInteger(from) || from < 1) throw new Error("project.json says no format")
  if (from > current) throw new NewerProjectError(from)
  let p = raw as Json
  for (let f = from; f < current; f++) {
    const step = steps[f]
    if (!step) throw new Error(`a project of format ${f} can't be opened any more (there's no step from it to ${f + 1})`)
    p = { ...step(p), format: f + 1 }
  }
  return { project: p, from }
}
