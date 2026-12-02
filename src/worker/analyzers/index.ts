// Analyzers: the programs that fill the index's lanes (docs/media-index.md,
// "Analyzers"). Each is an adapter behind one contract, so the part that
// fills a lane can be changed without touching anything else: a built-in
// adapter (faces through Apple's Vision), another built-in one, or a
// program of the creator's own, chosen in ~/.jovio/analyzers.json.
//
// The runner keeps each lane as a file in the recording's index folder
// (<lane>.json), made once: it's made again only when the analyzer filling
// it changes, or its version does.
import fs from "node:fs"
import path from "node:path"
import type { AnalyzerChoices, Lane, LaneItem } from "../../shared/lanes"
import { commandAnalyzer } from "./command"
import { visionFaces } from "./faces-vision"
import { loudnessFfmpeg, pictureFfmpeg } from "./ffmpeg-lanes"
import { visionText } from "./text-vision"
import { checkItems } from "./items"

export { checkItems }

export interface AnalyzerInput {
  video: string // the working copy: at most 720p, a constant frame rate, no rotation
  durationMs: number
  lanes: Record<string, Lane> // the lanes made so far, for an analyzer that reads others
  bin: (tool: string) => string // where a bundled tool is (or its bare name, for the PATH)
  progress: (fraction: number) => void
}

export interface Analyzer {
  id: string // "faces/vision": its lane, then which adapter; written into the lane as who made it
  lane: string
  version: number // raise it when what it finds changes, and every recording's lane is made again
  kind: "fact" | "judgement"
  needs: string[] // "video", or other lanes, made before it
  available(input: Pick<AnalyzerInput, "bin">): boolean // whether its tool is here to run
  run(input: AnalyzerInput): Promise<LaneItem[]>
}

// BUILT_IN is jove design's own analyzers, in the order a lane prefers them.
export const BUILT_IN: Analyzer[] = [pictureFfmpeg, loudnessFfmpeg, visionFaces, visionText]

// chosen is the analyzers to run: for each lane, the one the choices name,
// or the first built-in one that can run here. A lane set to false has
// none.
export function chosen(choices: AnalyzerChoices = {}, builtIn: Analyzer[] = BUILT_IN, input?: Pick<AnalyzerInput, "bin">): Analyzer[] {
  const lanes = [...new Set([...builtIn.map((a) => a.lane), ...Object.keys(choices)])]
  const out: Analyzer[] = []
  for (const lane of lanes) {
    const c = choices[lane]
    if (c === false) continue
    if (typeof c === "object" && c && typeof c.command === "string") {
      out.push(commandAnalyzer(lane, c))
      continue
    }
    const mine = builtIn.filter((a) => a.lane === lane)
    const named = typeof c === "string" ? mine.find((a) => a.id === c || a.id === `${lane}/${c}`) : undefined
    if (typeof c === "string" && !named) {
      process.stderr.write(`analyzers: there's no "${c}" for the ${lane} lane (there's ${mine.map((a) => a.id).join(", ") || "none"})\n`)
      continue
    }
    const pick = named ?? (input ? mine.find((a) => a.available(input)) : mine[0])
    if (pick) out.push(pick)
  }
  return out
}

function readLane(file: string): Lane | null {
  try {
    const l = JSON.parse(fs.readFileSync(file, "utf8")) as Lane
    return l && typeof l.lane === "string" && Array.isArray(l.items) ? l : null
  } catch {
    return null
  }
}

// runAnalyzers fills each lane the analyzers make, in the recording's index
// folder, and gives back every lane there is. An analyzer that fails is
// skipped (the import goes on without its lane); one that can't run here
// leaves the lane as it was.
export async function runAnalyzers(analyzers: Analyzer[], input: Omit<AnalyzerInput, "lanes" | "progress">, dir: string, progress: (fraction: number) => void = () => {}): Promise<Lane[]> {
  fs.mkdirSync(dir, { recursive: true })
  const lanes: Record<string, Lane> = {}
  for (const a of analyzers) {
    const l = readLane(path.join(dir, `${a.lane}.json`))
    if (l) lanes[a.lane] = l
  }
  // Those whose lanes are needed run first.
  const todo = [...analyzers]
  const order: Analyzer[] = []
  while (todo.length > 0) {
    const i = todo.findIndex((a) => a.needs.every((n) => n === "video" || !todo.some((b) => b.lane === n)))
    order.push(...todo.splice(i < 0 ? 0 : i, 1))
  }
  for (const [n, a] of order.entries()) {
    const file = path.join(dir, `${a.lane}.json`)
    const have = lanes[a.lane]
    const step = (f: number) => progress((n + Math.min(1, Math.max(0, f))) / order.length)
    if (have && have.made?.by === a.id && have.version === a.version) continue
    if (!a.available(input)) continue
    try {
      const items = checkItems(await a.run({ ...input, lanes, progress: step }))
      const lane: Lane = { format: 1, lane: a.lane, version: a.version, kind: a.kind, made: { by: a.id, at: new Date().toISOString() }, items }
      fs.writeFileSync(`${file}.part`, JSON.stringify(lane))
      fs.renameSync(`${file}.part`, file)
      lanes[a.lane] = lane
    } catch (e) {
      process.stderr.write(`analyzers: ${a.id} failed: ${e instanceof Error ? e.message : String(e)}\n`)
    }
    step(1)
  }
  progress(1)
  // And the judgement lanes jove saved (sections, highlights, …): kept until
  // it saves them again.
  const judged = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => {
      const l = readLane(path.join(dir, f))
      return l && l.kind === "judgement" && !analyzers.some((a) => a.lane === l.lane) ? [l] : []
    })
  return [...analyzers.flatMap((a) => (lanes[a.lane] ? [lanes[a.lane]!] : [])), ...judged]
}
