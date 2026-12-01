import fs from "node:fs"
import path from "node:path"
import { expect, it } from "vitest"
import { IPC } from "../shared/ipc"

it("the preload uses the same channel names as the main process", () => {
  const preload = fs.readFileSync(path.join(__dirname, "preload.ts"), "utf8")
  for (const channel of Object.values(IPC)) expect(preload).toContain(`"${channel}"`)
})

it("the preload imports nothing but electron at run time", () => {
  // Sandboxed preloads can't load other files; type-only imports are erased.
  const preload = fs.readFileSync(path.join(__dirname, "preload.ts"), "utf8")
  const runtimeImports = [...preload.matchAll(/^import (?!type )[^"]*"([^"]+)"/gm)].map((m) => m[1])
  expect(runtimeImports).toEqual(["electron"])
})
