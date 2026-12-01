import { expect, it } from "vitest"
import { encodeFor } from "./presets"

it("encodeFor scales the short side down to the preset's, never up", () => {
  expect(encodeFor({ width: 2880, height: 1800 }, "full")).toEqual({ width: 2880, height: 1800, crf: 19, audioKbps: 192 })
  expect(encodeFor({ width: 2880, height: 1800 }, "1080p")).toMatchObject({ width: 1728, height: 1080 })
  expect(encodeFor({ width: 1080, height: 1920 }, "720p")).toMatchObject({ width: 720, height: 1280 })
  expect(encodeFor({ width: 640, height: 360 }, "1080p")).toMatchObject({ width: 640, height: 360 })
  expect(encodeFor({ width: 1920, height: 1080 }, "small")).toEqual({ width: 1280, height: 720, crf: 27, audioKbps: 96 })
})
