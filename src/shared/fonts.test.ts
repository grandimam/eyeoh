import { expect, it } from "vitest"
import { DESIGN_FONTS, fontFaces, fontsUsed } from "./fonts"

it("fontsUsed finds the bundled fonts a design names, whatever the case", () => {
  expect(fontsUsed('h1{font-family:"Fraunces"}', "<p style=\"font-family: inter\">").map((f) => f.family)).toEqual(["Inter", "Fraunces"])
  expect(fontsUsed("body{font-family:Helvetica}")).toEqual([])
})

it("fontFaces writes a rule per font, with its weight range", () => {
  const css = fontFaces(DESIGN_FONTS.filter((f) => f.family === "Inter"), (f) => `/fonts/${f.file}`)
  expect(css).toBe('@font-face{font-family:"Inter";src:url("/fonts/inter.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:block}')
})
