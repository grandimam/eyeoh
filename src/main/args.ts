// Which command-line arguments are videos to open: `eyeoh demo.mov`, Open
// With on macOS, a second launch while eyeoh is running.
import fs from "node:fs"
import path from "node:path"

export const VIDEO_EXTENSIONS = ["mov", "mp4", "m4v", "webm", "mkv"]

// videoFilesIn picks the existing video files out of arguments, by extension.
export function videoFilesIn(args: readonly string[]): string[] {
  return args.filter((a) => VIDEO_EXTENSIONS.includes(path.extname(a).slice(1).toLowerCase()) && isFile(a))
}

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

// projectFolderIn is the folder arguments ask to open as the project: a
// folder named (not eyeoh's own), or the folder a named file is in, as
// `claude` works in the folder it's started in.
export function projectFolderIn(args: readonly string[], appDir: string): string | null {
  for (const a of args) {
    if (a.startsWith("-")) continue
    try {
      const st = fs.statSync(a)
      const abs = path.resolve(a)
      if (st.isFile() && VIDEO_EXTENSIONS.includes(path.extname(a).slice(1).toLowerCase())) return path.dirname(abs)
      if (st.isDirectory() && abs !== path.resolve(appDir) && !abs.endsWith(".app")) return abs
    } catch {
      // not a path
    }
  }
  return null
}
