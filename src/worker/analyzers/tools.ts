import fs from "node:fs"
import path from "node:path"

// findTool is where a program is: the path itself, if it's one and runs,
// or the first place on the PATH it's found by name. Null if it's nowhere.
export function findTool(cmd: string): string | null {
  const runs = (p: string) => {
    try {
      fs.accessSync(p, fs.constants.X_OK)
      return fs.statSync(p).isFile()
    } catch {
      return false
    }
  }
  if (cmd.includes("/")) return runs(cmd) ? cmd : null
  for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
    const p = path.join(dir, cmd)
    if (runs(p)) return p
  }
  return null
}
