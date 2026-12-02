// run starts a command-line tool (ffmpeg, whisper-cli) and waits for it,
// streaming its output line by line to callbacks for progress.
import { spawn } from "node:child_process"
import path from "node:path"

const MAX_KEEP = 16 << 20 // keep at most this much of each stream

export interface RunOptions {
  onStdoutLine?: (line: string) => void
  onStderrLine?: (line: string) => void
}

export interface RunResult {
  stdout: string
  stderr: string
}

// ToolMissing means the tool isn't installed where jovio looked.
export class ToolMissing extends Error {
  constructor(readonly tool: string) {
    super(`couldn't find ${tool}`)
  }
}

export function run(cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  const name = path.basename(cmd)
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] })
    const out = collect(opts.onStdoutLine)
    const err = collect(opts.onStderrLine)
    child.stdout.on("data", out.push)
    child.stderr.on("data", err.push)
    child.on("error", (e: NodeJS.ErrnoException) => reject(e.code === "ENOENT" ? new ToolMissing(name) : e))
    child.on("close", (code, signal) => {
      out.end()
      err.end()
      if (code === 0) resolve({ stdout: out.text(), stderr: err.text() })
      else {
        const tail = err.text().trim().split("\n").slice(-3).join(" ").trim()
        reject(new Error(`${name} ${signal ? `was stopped (${signal})` : `failed (exit ${code})`}${tail ? `: ${tail}` : ""}`))
      }
    })
  })
}

function collect(onLine?: (line: string) => void) {
  let kept = ""
  let partial = ""
  return {
    push: (chunk: Buffer) => {
      const s = chunk.toString("utf8")
      if (kept.length < MAX_KEEP) kept += s
      if (!onLine) return
      const lines = (partial + s).split(/\r?\n|\r/)
      partial = lines.pop() ?? ""
      for (const line of lines) onLine(line)
    },
    end: () => {
      if (onLine && partial) onLine(partial)
      partial = ""
    },
    text: () => kept,
  }
}
