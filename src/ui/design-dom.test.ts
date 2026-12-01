import { expect, it } from "vitest"
import { firstFamily, toHex } from "./design-dom"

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
