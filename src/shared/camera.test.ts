import { describe, expect, it } from "vitest"
import { baseRect, cameraAt, cameraExpressions, ease, isWhole, zoomAmount, type CameraSetup } from "./camera"

const wide = { width: 1920, height: 1080 }
const tall = { width: 1080, height: 1920 }
const setup = (over: Partial<CameraSetup> = {}): CameraSetup => ({ framing: { mode: "fill", x: 0.5, y: 0.5 }, zooms: [], source: wide, output: wide, ...over })
const close = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => {
  for (const k of ["x", "y", "w", "h"] as const) expect(a[k]).toBeCloseTo(b[k], 4)
}

describe("the camera's frame", () => {
  it("shows the whole recording when the board has its shape", () => {
    expect(baseRect(setup())).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    expect(isWhole(setup())).toBe(true)
  })

  it("crops a 16:9 recording to 9:16 around the focus, kept inside", () => {
    const w = (9 / 16) / (16 / 9)
    close(baseRect(setup({ output: tall })), { x: (1 - w) / 2, y: 0, w, h: 1 })
    close(baseRect(setup({ output: tall, framing: { mode: "fill", x: 0, y: 0.5 } })), { x: 0, y: 0, w, h: 1 })
    close(baseRect(setup({ output: tall, framing: { mode: "fill", x: 1, y: 0.5 } })), { x: 1 - w, y: 0, w, h: 1 })
    expect(isWhole(setup({ output: tall }))).toBe(false)
  })

  it("crops a tall recording to 16:9 top to bottom, and fits it whole with fit", () => {
    const h = (9 / 16) / (16 / 9)
    close(baseRect(setup({ source: tall, framing: { mode: "fill", x: 0.5, y: 0.2 } })), { x: 0, y: 0.2 - h / 2, w: 1, h })
    expect(baseRect(setup({ source: tall, framing: { mode: "fit", x: 0.5, y: 0.5 } }))).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    expect(isWhole(setup({ source: tall, framing: { mode: "fit", x: 0.5, y: 0.5 } }))).toBe(false)
  })
})

describe("zooms", () => {
  const z = { id: "z1", atMs: 1000, durationMs: 2000, x: 0.8, y: 0.2, scale: 2 }

  it("ease in, hold, and ease out", () => {
    expect(zoomAmount(z, 999)).toBe(0)
    expect(zoomAmount(z, 1000)).toBe(0)
    expect(zoomAmount(z, 1225)).toBeCloseTo(0.5, 5) // half way through the 450 ms ramp
    expect(zoomAmount(z, 2000)).toBe(1)
    expect(zoomAmount(z, 3000)).toBe(0)
    expect(ease(0.5)).toBe(0.5)
  })

  it("move in on the point, kept inside the recording", () => {
    const c = setup({ zooms: [z] })
    close(cameraAt(c, 2000), { x: 0.5, y: 0, w: 0.5, h: 0.5 }) // (0.8, 0.2) is near the corner
    expect(cameraAt(c, 500)).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    const mid = cameraAt(c, 1225)
    expect(mid.w).toBeCloseTo(0.75, 5)
  })

  it("let the later one win where they overlap", () => {
    const c = setup({ zooms: [z, { ...z, id: "z2", atMs: 2500, x: 0.2, y: 0.8 }] })
    close(cameraAt(c, 2800), cameraAt(setup({ zooms: [{ ...z, id: "z2", atMs: 2500, x: 0.2, y: 0.8 }] }), 2800))
  })
})

// evaluate runs an ffmpeg expression (the subset cameraExpressions writes).
function evaluate(expr: string, t: number): number {
  const js = expr.replace(/\bif\(/g, "IF(").replace(/\blt\(/g, "LT(").replace(/\bbetween\(/g, "BETWEEN(")
  return new Function("t", "IF", "LT", "BETWEEN", `return ${js}`)(
    t,
    (c: number, a: number, b: number) => (c ? a : b),
    (a: number, b: number) => (a < b ? 1 : 0),
    (v: number, lo: number, hi: number) => (v >= lo && v <= hi ? 1 : 0),
  ) as number
}

describe("cameraExpressions", () => {
  it("give ffmpeg the same frame as the stage, at every moment", () => {
    const c = setup({ output: tall, framing: { mode: "fill", x: 0.3, y: 0.5 }, zooms: [{ id: "z1", atMs: 500, durationMs: 1500, x: 0.6, y: 0.4, scale: 2.5 }, { id: "z2", atMs: 1800, durationMs: 900, x: 0.1, y: 0.9, scale: 1.5 }] })
    const e = cameraExpressions(c, 1920, 1080, "t")
    for (let ms = 0; ms <= 3000; ms += 37) {
      const r = cameraAt(c, ms)
      expect(evaluate(e.x, ms / 1000)).toBeCloseTo(r.x * 1920, 0)
      expect(evaluate(e.y, ms / 1000)).toBeCloseTo(r.y * 1080, 0)
      expect(evaluate(e.w, ms / 1000)).toBeCloseTo(r.w * 1920, 0)
      expect(evaluate(e.h, ms / 1000)).toBeCloseTo(r.h * 1080, 0)
    }
  })
})
