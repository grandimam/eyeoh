// A lane filled by a program of the creator's own (or a plugin's): any
// command that follows the lane protocol, named in ~/.jovio/analyzers.json:
//
//   { "faces": { "command": "/usr/local/bin/my-faces", "version": 1 } }
//
// It's run as
//
//   <command> [args…] --lane faces --video <working copy> --duration <ms> --out <file>
//
// and writes the lane's items to --out as JSON: { "items": [...] } (or just
// the array), each with startMs and endMs and whatever the lane measures
// (label, value, box, ref; docs/media-index.md, "The files"). Progress, if
// it likes, goes to stderr as "progress 0.42" lines. It runs in its own
// process and sees only what it's handed.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { AnalyzerSetting } from "../../shared/lanes"
import { run } from "../run"
import { findTool } from "./tools"
import type { Analyzer } from "./index"
import { checkItems } from "./items"

export function commandAnalyzer(lane: string, s: Extract<AnalyzerSetting, { command: string }>): Analyzer {
  return {
    // The command's name is part of who made the lane, so changing the
    // program makes the lane again.
    id: `${lane}/command:${path.basename(s.command)}`,
    lane,
    version: s.version ?? 1,
    kind: s.kind ?? "fact",
    needs: s.needs ?? ["video"],
    available: () => findTool(s.command) !== null,
    async run({ video, durationMs, progress }) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jove-lane-"))
      const out = path.join(dir, `${lane}.json`)
      try {
        await run(findTool(s.command)!, [...(s.args ?? []), "--lane", lane, "--video", video, "--duration", String(durationMs), "--out", out], {
          onStderrLine: (line) => {
            const m = /^progress ([\d.]+)/.exec(line)
            if (m) progress(Number(m[1]))
          },
        })
        const parsed = JSON.parse(fs.readFileSync(out, "utf8")) as unknown
        return checkItems(Array.isArray(parsed) ? parsed : (parsed as { items?: unknown }).items)
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    },
  }
}
