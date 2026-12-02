import { describe, expect, it } from "vitest"
import { cssFilterOps, ffmpegForCss, previewFlip } from "./css-filter"

// apply runs an ffmpegForCss chain on an RGB pixel (0–255), as ffmpeg would.
function apply(chain: string, rgb: [number, number, number]): number[] {
  let [r, g, b] = rgb
  for (const f of chain.split(/,(?=[a-z])/)) {
    const m = /^colorchannelmixer=(.*)$/.exec(f)
    if (m) {
      const k = Object.fromEntries(m[1]!.split(":").map((kv) => kv.split("=")).map(([key, v]) => [key, Number(v)])) as Record<string, number>
      ;[r, g, b] = [r * k.rr! + g * k.rg! + b * k.rb!, r * k.gr! + g * k.gg! + b * k.gb!, r * k.br! + g * k.bg! + b * k.bb!]
      ;[r, g, b] = [r, g, b].map((v) => Math.min(255, Math.max(0, v))) as [number, number, number]
      continue
    }
    const l = /^lutrgb=r='clip\(val\*(-?[\d.]+)\+(-?[\d.]+),0,255\)'/.exec(f)
    if (l) {
      const [a, c] = [Number(l[1]), Number(l[2])]
      ;[r, g, b] = [r, g, b].map((v) => Math.min(255, Math.max(0, v * a + c))) as [number, number, number]
      continue
    }
    if (f !== "eq") throw new Error(`can't run ${f}`)
  }
  return [r, g, b].map((v) => Math.round(v))
}

describe("a look written once, in CSS", () => {
  it("reads CSS filter functions, and refuses what isn't one", () => {
    expect(cssFilterOps("sepia(0.18) saturate(1.15) hue-rotate(-6deg)")).toEqual([{ fn: "sepia", v: 0.18 }, { fn: "saturate", v: 1.15 }, { fn: "hue-rotate", v: -6 }])
    expect(cssFilterOps("contrast(110%)")).toEqual([{ fn: "contrast", v: 1.1 }])
    expect(cssFilterOps("url(#x)")).toBeNull()
    expect(cssFilterOps("")).toEqual([])
  })

  it("does to each pixel what the CSS does: grayscale, sepia, brightness, contrast, invert", () => {
    expect(apply(ffmpegForCss("grayscale(1)")!, [255, 0, 0])).toEqual([54, 54, 54]) // red's luminance, 0.2126
    expect(apply(ffmpegForCss("sepia(1)")!, [100, 100, 100])).toEqual([135, 120, 94]) // the spec's sepia matrix
    expect(apply(ffmpegForCss("brightness(0.5)")!, [200, 100, 50])).toEqual([100, 50, 25])
    expect(apply(ffmpegForCss("contrast(2)")!, [192, 64, 128])).toEqual([255, 1, 129]) // around the exact middle (127.5), clipped
    expect(apply(ffmpegForCss("invert(1)")!, [255, 10, 128])).toEqual([0, 245, 127])
    expect(ffmpegForCss("brightness(1)")).toBe("eq")
  })

  it("applies several in order, matrices multiplied into one between offsets", () => {
    const chain = ffmpegForCss("grayscale(1) contrast(1.25) brightness(0.8)")!
    expect(chain.split(/,(?=[a-z])/).map((f) => f.split("=")[0])).toEqual(["colorchannelmixer", "lutrgb", "colorchannelmixer"])
    // Grey first, then the contrast, then darker: not the other way round.
    const grey = apply(ffmpegForCss("grayscale(1)")!, [255, 0, 0])[0]!
    const expected = Math.round(Math.min(255, Math.max(0, (grey - 127.5) * 1.25 + 127.5)) * 0.8)
    expect(apply(chain, [255, 0, 0])).toEqual([expected, expected, expected])
  })

  it("leaves a look it can't do the same to its own chain", () => {
    expect(ffmpegForCss("blur(8px)")).toBeNull()
    expect(ffmpegForCss("drop-shadow(0 0 4px black)")).toBeNull()
  })

  it("mirrors the picture in the preview for an effect whose export flips it", () => {
    expect(previewFlip(["hflip"])).toEqual({ x: true, y: false })
    expect(previewFlip(["eq=contrast=1.1,vflip", "hflip", "hflip"])).toEqual({ x: false, y: true })
    expect(previewFlip(["eq=saturation=1.2"])).toEqual({ x: false, y: false })
  })
})
