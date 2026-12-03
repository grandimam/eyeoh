import { describe, expect, it } from "vitest"
import { encodeFor, fitPicture } from "./presets"

it("encodeFor scales the short side down to the preset's, never up", () => {
  expect(encodeFor({ width: 2880, height: 1800 }, "full")).toEqual({ width: 2880, height: 1800, crf: 19, audioKbps: 192 })
  expect(encodeFor({ width: 2880, height: 1800 }, "1080p")).toMatchObject({ width: 1728, height: 1080 })
  expect(encodeFor({ width: 1080, height: 1920 }, "720p")).toMatchObject({ width: 720, height: 1280 })
  expect(encodeFor({ width: 640, height: 360 }, "1080p")).toMatchObject({ width: 640, height: 360 })
  expect(encodeFor({ width: 1920, height: 1080 }, "small")).toEqual({ width: 1280, height: 720, crf: 27, audioKbps: 96 })
})

describe("a picture's file, within its target's limit", () => {
  // A stand-in encoder: a JPEG's size falls with its quality.
  const jpegAt = (q: number) => Buffer.alloc(q * 30_000)
  const png = Buffer.alloc(3_000_000)
  it("keeps the PNG when it fits, or when there's no limit", () => {
    expect(fitPicture(Buffer.alloc(1000), false, 2_097_152, jpegAt)).toMatchObject({ jpeg: false })
    expect(fitPicture(png, false, undefined, jpegAt).bytes).toBe(png)
  })
  it("goes to a JPEG at the best quality that fits", () => {
    expect(fitPicture(png, false, 2_097_152, jpegAt)).toMatchObject({ jpeg: true, quality: 62 }) // 70 × 30 kB is over 2 MB
    expect(fitPicture(png, false, 100, jpegAt)).toMatchObject({ jpeg: true, quality: 55 }) // the smallest tried
  })
})
