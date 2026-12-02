// Where jovio finds the tools it runs (ffmpeg, ffprobe, whisper-cli). A
// packaged app carries its own in Contents/Resources/bin; while developing,
// they may be in resources/bin/<arch>. Failing both, the tool's name, for the
// PATH to resolve.
import fs from "node:fs"
import path from "node:path"

// BIN_DIR_ENV passes the directory from the main process to the worker.
export const BIN_DIR_ENV = "EYEOH_BIN_DIR"

export function binPath(name: string, dir: string | undefined): string {
  if (dir) {
    const p = path.join(dir, name)
    if (isExecutable(p)) return p
  }
  return name
}

function isExecutable(p: string): boolean {
  try {
    fs.accessSync(p, fs.constants.X_OK)
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}
