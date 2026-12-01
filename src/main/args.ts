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
