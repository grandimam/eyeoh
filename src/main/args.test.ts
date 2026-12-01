import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, it } from "vitest"
import { videoFilesIn } from "./args"

it("videoFilesIn keeps existing video files and drops everything else", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-args-"))
  try {
    const mov = path.join(dir, "Demo.MOV")
    const mp4 = path.join(dir, "teaser.mp4")
    const txt = path.join(dir, "notes.txt")
    const folder = path.join(dir, "looks-like.mp4")
    for (const f of [mov, mp4, txt]) fs.writeFileSync(f, "x")
    fs.mkdirSync(folder)
    const argv = ["/Applications/eyeoh.app/Contents/MacOS/eyeoh", ".", "--inspect", mov, txt, folder, path.join(dir, "missing.webm"), mp4]
    expect(videoFilesIn(argv)).toEqual([mov, mp4])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
