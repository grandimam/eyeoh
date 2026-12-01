import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, it } from "vitest"
import { binPath } from "./bins"

it("binPath prefers an executable in the bundled folder, else the PATH", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-bins-"))
  try {
    fs.writeFileSync(path.join(dir, "ffprobe"), "#!/bin/sh\n", { mode: 0o755 })
    fs.writeFileSync(path.join(dir, "ffmpeg"), "not executable", { mode: 0o644 })
    expect(binPath("ffprobe", dir)).toBe(path.join(dir, "ffprobe"))
    expect(binPath("ffmpeg", dir)).toBe("ffmpeg")
    expect(binPath("whisper-cli", dir)).toBe("whisper-cli")
    expect(binPath("ffprobe", undefined)).toBe("ffprobe")
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
