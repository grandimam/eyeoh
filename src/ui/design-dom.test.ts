import { expect, it } from "vitest"
import { firstFamily, snap, toHex } from "./design-dom"

it("toHex turns computed colours into colour-input values", () => {
  expect(toHex("rgb(242, 179, 61)")).toBe("#f2b33d")
  expect(toHex("rgba(0, 0, 0, 0.5)")).toBe("#000000")
  expect(toHex("rgba(0, 0, 0, 0)")).toBe("")
  expect(toHex("#abcdef")).toBe("#abcdef")
})

it("firstFamily is the first font in a list, unquoted", () => {
  expect(firstFamily('"Fraunces", sans-serif')).toBe("Fraunces")
  expect(firstFamily("Inter")).toBe("Inter")
})

it("snap pulls a dragged box onto the board's centre and edges, and onto other boxes", () => {
  const box = { left: 100, top: 100, width: 200, height: 100 }
  // Its centre lands 3 px from the board's centre (640): pulled onto it.
  expect(snap(box, 437, 0, [], 1280, 720, 6)).toEqual({ dx: 440, dy: 0, x: [640], y: [] })
  // Its left edge near the board's left, its top near another box's bottom.
  expect(snap(box, -96, 95, [{ left: 600, top: 0, width: 100, height: 198 }], 1280, 720, 6)).toEqual({ dx: -100, dy: 98, x: [0], y: [198] })
  // Out of reach: no change.
  expect(snap(box, 50, 50, [], 1280, 720, 6)).toEqual({ dx: 50, dy: 50, x: [], y: [] })
})
