// eyeoh-media: is how footage reaches the player. It answers range requests,
// so the player can seek without reading the whole file, and it serves only
// files the person opened this session and what eyeoh made from them in the
// project folder. A URL names a file by its absolute path:
// eyeoh-media://file/<path, percent-encoded as one segment>.
import fs from "node:fs"
import path from "node:path"
import { Readable } from "node:stream"

export const MEDIA_SCHEME = "eyeoh-media"

export function mediaURL(file: string): string {
  return `${MEDIA_SCHEME}://file/${encodeURIComponent(path.resolve(file))}`
}

// fileFromMediaURL returns the absolute path a media URL names, or null if
// it isn't one.
export function fileFromMediaURL(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== `${MEDIA_SCHEME}:` || u.host !== "file") return null
  const encoded = u.pathname.replace(/^\//, "")
  if (!encoded) return null
  try {
    return path.resolve(decodeURIComponent(encoded))
  } catch {
    return null
  }
}

export interface ByteRange {
  start: number
  end: number // inclusive
}

// parseRange reads a Range header for a file of size bytes: undefined to
// send the whole file (no header, or one this doesn't handle, such as several
// ranges), null when the range can't be satisfied.
export function parseRange(header: string | null, size: number): ByteRange | null | undefined {
  if (!header) return undefined
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m) return undefined
  const [, from = "", to = ""] = m
  if (from === "" && to === "") return undefined
  let start: number
  let end: number
  if (from === "") {
    // The last `to` bytes.
    const n = Number(to)
    if (n === 0) return null
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = Number(from)
    end = to === "" ? size - 1 : Math.min(Number(to), size - 1)
  }
  if (start >= size || start > end) return null
  return { start, end }
}

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
}

export function contentType(file: string): string {
  return TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream"
}

// Access says which files eyeoh-media: may serve: exact files, and anything
// inside given folders.
export class Access {
  private readonly files = new Set<string>()
  private readonly dirs = new Set<string>()

  allowFile(file: string) {
    this.files.add(path.resolve(file))
  }

  allowDir(dir: string) {
    this.dirs.add(path.resolve(dir))
  }

  has(file: string): boolean {
    const p = path.resolve(file)
    if (this.files.has(p)) return true
    for (const d of this.dirs) if (p.startsWith(d + path.sep)) return true
    return false
  }
}

// serveMedia answers one eyeoh-media: request.
export async function serveMedia(url: string, rangeHeader: string | null, access: { has(file: string): boolean }): Promise<Response> {
  const file = fileFromMediaURL(url)
  if (!file || !access.has(file)) return new Response("not found", { status: 404 })
  let size: number
  try {
    const st = await fs.promises.stat(file)
    if (!st.isFile()) return new Response("not found", { status: 404 })
    size = st.size
  } catch {
    return new Response("not found", { status: 404 })
  }
  const range = parseRange(rangeHeader, size)
  if (range === null) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } })
  const { start, end } = range ?? { start: 0, end: size - 1 }
  const headers: Record<string, string> = {
    "content-type": contentType(file),
    "accept-ranges": "bytes",
    "content-length": String(end - start + 1),
  }
  if (range) headers["content-range"] = `bytes ${start}-${end}/${size}`
  const body = size === 0 ? null : (Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream<Uint8Array>)
  return new Response(body, { status: range ? 206 : 200, headers })
}
