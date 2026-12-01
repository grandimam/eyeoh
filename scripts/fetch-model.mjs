// `npm run fetch-model`: download the speech model eyeoh transcribes with
// (whisper.cpp's base English model, about 142 MB) into the folder the app
// reads it from. Run it once per machine. The app will download it on first
// run later; until then this is how it gets there.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"

const MODEL = process.env.EYEOH_MODEL_NAME || "ggml-base.en.bin"
const URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL}`

// The same folder as Electron's app.getPath("userData") for eyeoh.
function modelsDir() {
  if (process.env.EYEOH_MODELS_DIR) return process.env.EYEOH_MODELS_DIR
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", "eyeoh", "models")
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "eyeoh", "models")
}

const dir = modelsDir()
const dest = path.join(dir, MODEL)
if (fs.existsSync(dest) && looksLikeModel(dest)) {
  console.log(`already there: ${dest}`)
  process.exit(0)
}
fs.mkdirSync(dir, { recursive: true })
console.log(`downloading ${URL}`)
const res = await fetch(URL)
if (!res.ok || !res.body) {
  console.error(`download failed: ${res.status} ${res.statusText}`)
  process.exit(1)
}
const total = Number(res.headers.get("content-length")) || 0
let got = 0
let shown = -1
const body = Readable.fromWeb(res.body)
body.on("data", (chunk) => {
  got += chunk.length
  const pct = total ? Math.floor((got / total) * 100) : 0
  if (pct !== shown && pct % 10 === 0) {
    shown = pct
    process.stdout.write(`${pct}% `)
  }
})
const tmp = `${dest}.part`
await pipeline(body, fs.createWriteStream(tmp))
process.stdout.write("\n")
if (!looksLikeModel(tmp)) {
  fs.rmSync(tmp, { force: true })
  console.error("that doesn't look like a whisper.cpp model; nothing was saved")
  process.exit(1)
}
fs.renameSync(tmp, dest)
console.log(`saved ${dest} (${(fs.statSync(dest).size / 1e6).toFixed(0)} MB)`)

// A ggml model starts with the magic number 0x67676d6c, little-endian.
function looksLikeModel(file) {
  const fd = fs.openSync(file, "r")
  try {
    const head = Buffer.alloc(4)
    fs.readSync(fd, head, 0, 4, 0)
    return head.readUInt32LE(0) === 0x67676d6c && fs.statSync(file).size > 10e6
  } finally {
    fs.closeSync(fd)
  }
}
