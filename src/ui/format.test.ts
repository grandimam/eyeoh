import { expect, it } from "vitest"
import { aspectLabel, formatBytes, formatDuration, formatTimecode } from "./format"

it("formatTimecode", () => {
  expect(formatTimecode(0)).toEqual(["00:00", ".0"])
  expect(formatTimecode(31_480)).toEqual(["00:31", ".4"])
  expect(formatTimecode(3_725_960)).toEqual(["01:02:05", ".9"])
  expect(formatTimecode(-5)).toEqual(["00:00", ".0"])
})

it("aspectLabel", () => {
  expect(aspectLabel(1920, 1080)).toBe("16:9")
  expect(aspectLabel(1080, 1920)).toBe("9:16")
  expect(aspectLabel(320, 240)).toBe("4:3")
  expect(aspectLabel(2880, 1800)).toBe("16:10")
  expect(aspectLabel(1998, 1080)).toBe("1.85:1")
  expect(aspectLabel(0, 1080)).toBe("")
})

it("formatDuration", () => {
  expect(formatDuration(0)).toBe("0:00")
  expect(formatDuration(61_500)).toBe("1:02")
  expect(formatDuration(3_725_000)).toBe("1:02:05")
})

it("formatBytes", () => {
  expect(formatBytes(512)).toBe("512 B")
  expect(formatBytes(48_211_334)).toBe("48 MB")
  expect(formatBytes(1_500_000_000)).toBe("1.5 GB")
})
