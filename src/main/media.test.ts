import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Access, contentType, fileFromMediaURL, mediaURL, parseRange, serveMedia } from "./media"

describe("Access", () => {
  it("allows exact files and anything inside allowed folders, nothing else", () => {
    const a = new Access()
    a.allowFile("/v/demo.mov")
    a.allowDir("/p/launch")
    expect(a.has("/v/demo.mov")).toBe(true)
    expect(a.has("/v/other.mov")).toBe(false)
    expect(a.has("/p/launch/media/x.mp4")).toBe(true)
    expect(a.has("/p/launch")).toBe(false)
    expect(a.has("/p/launch-2/media/x.mp4")).toBe(false)
    expect(a.has("/p/launch/../secret.txt")).toBe(false)
  })
})

describe("parseRange", () => {
  it("sends the whole file without a usable header", () => {
    expect(parseRange(null, 100)).toBeUndefined()
    expect(parseRange("bytes=-", 100)).toBeUndefined()
    expect(parseRange("bytes=0-1,5-6", 100)).toBeUndefined()
    expect(parseRange("items=0-1", 100)).toBeUndefined()
  })
  it("reads start and end, clamping the end to the file", () => {
    expect(parseRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 })
    expect(parseRange("bytes=10-", 100)).toEqual({ start: 10, end: 99 })
    expect(parseRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99 })
  })
  it("reads a suffix as the last bytes", () => {
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 })
    expect(parseRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 })
  })
  it("refuses ranges it can't satisfy", () => {
    expect(parseRange("bytes=100-", 100)).toBeNull()
    expect(parseRange("bytes=9-3", 100)).toBeNull()
    expect(parseRange("bytes=-0", 100)).toBeNull()
    expect(parseRange("bytes=0-", 0)).toBeNull()
  })
})

describe("media URLs", () => {
  it("round-trip paths with spaces, unicode and URL characters", () => {
    for (const p of ["/Users/a/My Movies/demo.mov", "/tmp/çé 日本/clip#1?.mp4", "/tmp/100%.mp4"]) {
      expect(fileFromMediaURL(mediaURL(p))).toBe(p)
    }
  })
  it("resolve dot segments, so they can't dodge the granted check", () => {
    const url = `eyeoh-media://file/${encodeURIComponent("/tmp/a/../secret.mov")}`
    expect(fileFromMediaURL(url)).toBe(path.resolve("/tmp/secret.mov"))
  })
  it("reject other schemes and hosts", () => {
    expect(fileFromMediaURL("https://file/%2Ftmp%2Fa.mov")).toBeNull()
    expect(fileFromMediaURL("eyeoh-media://other/%2Ftmp%2Fa.mov")).toBeNull()
    expect(fileFromMediaURL("eyeoh-media://file/")).toBeNull()
    expect(fileFromMediaURL("not a url")).toBeNull()
  })
})

describe("serveMedia", () => {
  let dir: string
  let file: string
  const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i))

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "eyeoh-media-"))
    file = path.join(dir, "clip.mp4")
    fs.writeFileSync(file, bytes)
  })
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  it("serves a granted file whole", async () => {
    const res = await serveMedia(mediaURL(file), null, new Set([file]))
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("video/mp4")
    expect(res.headers.get("accept-ranges")).toBe("bytes")
    expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes)
  })

  it("serves a range", async () => {
    const res = await serveMedia(mediaURL(file), "bytes=10-19", new Set([file]))
    expect(res.status).toBe(206)
    expect(res.headers.get("content-range")).toBe("bytes 10-19/256")
    expect(res.headers.get("content-length")).toBe("10")
    expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes.subarray(10, 20))
  })

  it("says 416 for a range past the end", async () => {
    const res = await serveMedia(mediaURL(file), "bytes=300-", new Set([file]))
    expect(res.status).toBe(416)
    expect(res.headers.get("content-range")).toBe("bytes */256")
  })

  it("won't serve files nobody opened", async () => {
    expect((await serveMedia(mediaURL(file), null, new Set())).status).toBe(404)
    expect((await serveMedia(mediaURL(path.join(dir, "missing.mp4")), null, new Set([path.join(dir, "missing.mp4")]))).status).toBe(404)
    const sneaky = `eyeoh-media://file/${encodeURIComponent(path.join(dir, "sub", "..", "..", "clip.mp4"))}`
    expect((await serveMedia(sneaky, null, new Set([file]))).status).toBe(404)
  })
})

it("knows the common video types", () => {
  expect(contentType("/a/b.MOV")).toBe("video/quicktime")
  expect(contentType("/a/b.webm")).toBe("video/webm")
  expect(contentType("/a/b.xyz")).toBe("application/octet-stream")
})
